// The 3D descent camera feed. Purely a viewer: it is handed an altitude and
// a throttle each frame and draws them. It never runs physics.

import * as THREE from 'three';
import { mulberry32 } from '../sim/prng.js';

const SUN_DIRECTION = new THREE.Vector3(-0.62, 0.42, 0.38).normalize();
const TERRAIN_SIZE = 16000;
const TERRAIN_SEGMENTS = 256;
// The simulation's ground is flat, so the scenery is kept level along the
// whole approach corridor (the x axis) and only rises to hills beside it.
const CORRIDOR_HALF_LENGTH = 3300;
// ...and across a wide disc around the pad, for 3D approaches from any side.
const PAD_DISC_RADIUS = 1250;
const RAD = Math.PI / 180;

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.5, 60000);

  // --- Lighting: one harsh sun, almost no fill, as on the Moon ---------
  scene.add(new THREE.AmbientLight(0xffffff, 0.12));
  const sun = new THREE.DirectionalLight(0xffffff, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 6000;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  scene.add(buildStars());
  scene.add(buildTerrain());
  scene.add(buildBoulders());
  scene.add(buildPad());
  const beacon = buildBeacon();
  scene.add(beacon);

  const lander = buildLander();
  scene.add(lander.group);

  const debris = buildDebris();
  scene.add(debris.group);

  let width = 0;
  let height = 0;
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0 || (w === width && h === height)) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const orientation = new THREE.Quaternion();
  const extraTurn = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const upAxis = new THREE.Vector3();

  /**
   * @param s { x, z, altitude, q, drift, crossDrift, throttle, time, status,
   *            ended, post, impactSpeed, showBeacon }
   *   q is the lander's orientation [x, y, z, w] from the tape.
   *   status/ended describe how the flight finished and whether the playhead
   *   has reached the end; post is seconds elapsed since then.
   */
  function update(s) {
    resize();
    const crashed = s.ended && s.status === 'crashed';

    orientation.set(s.q[0], s.q[1], s.q[2], s.q[3]).normalize();
    lander.group.visible = !crashed;
    lander.group.position.set(s.x, s.altitude, s.z);

    // After a bad touchdown the lander leans further, away from upright
    // if it was already leaning, otherwise the way it was sliding.
    let over = 0; // extra lean in radians
    if (s.ended && s.status === 'hard') {
      const k = Math.min(1, s.post * 3);
      over = 0.24 * k;
      lander.group.position.y = -0.45 * k;
    }
    if (s.ended && s.status === 'tipped') {
      const k = Math.min(1, s.post * 0.9);
      over = 82 * RAD * k * k;
      lander.group.position.y = 1.2 * k * k;
    }
    if (over > 0) {
      upAxis.set(0, 1, 0).applyQuaternion(orientation);
      let tx = upAxis.x;
      let tz = upAxis.z;
      if (Math.hypot(tx, tz) < 0.035) {
        tx = s.drift;
        tz = s.crossDrift;
      }
      if (Math.hypot(tx, tz) < 1e-6) tx = 1;
      axis.set(tz, 0, -tx).normalize();
      extraTurn.setFromAxisAngle(axis, over);
      orientation.premultiply(extraTurn);
    }
    lander.group.quaternion.copy(orientation);
    beacon.visible = Boolean(s.showBeacon);

    // Engine plume: length follows throttle, with a deterministic flicker.
    const firing = s.throttle > 0.005 && !s.ended;
    lander.plume.visible = firing;
    lander.glow.intensity = 0;
    if (firing) {
      const flicker = 0.92 + 0.08 * Math.sin(s.time * 91) * Math.sin(s.time * 37);
      const length = Math.min((1.5 + 7 * s.throttle) * flicker, s.altitude + 0.6);
      lander.plume.scale.set(0.6 + 0.5 * s.throttle, Math.max(0.2, length), 0.6 + 0.5 * s.throttle);
      lander.glow.intensity = 400 * s.throttle * flicker;
    }

    debris.group.position.set(s.x, 0, s.z);
    debris.update(crashed, s.post, s.impactSpeed);

    // Chase camera: fixed bearing, pulls back a little when high. It looks
    // across the flight plane, so +x is to the right of the picture.
    const back = 1 + Math.min(s.altitude, 600) / 600;
    camera.position.set(s.x + 9 * back, Math.max(s.altitude + 6 * back, 3), s.z + 29 * back);
    camera.lookAt(s.x, s.altitude + 2.4, s.z);

    sun.position.copy(lander.group.position).addScaledVector(SUN_DIRECTION, 300);
    sun.target.position.copy(lander.group.position);

    renderer.render(scene, camera);
  }

  return { update };
}

// ---------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------

function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v - 0.5;
}

const CRATERS = (() => {
  const random = mulberry32(77);
  const list = [];
  while (list.length < 46) {
    const x = (random() - 0.5) * TERRAIN_SIZE * 0.9;
    const z = (random() - 0.5) * TERRAIN_SIZE * 0.9;
    const radius = 90 + random() * random() * 700;
    // Keep the whole approach corridor clear of craters and their rims.
    if (Math.abs(z) < radius * 1.6 + 500 && Math.abs(x) < CORRIDOR_HALF_LENGTH + radius * 1.6 + 500) continue;
    if (Math.hypot(x, z) < PAD_DISC_RADIUS + radius * 1.6 + 300) continue;
    list.push({ x, z, radius });
  }
  return list;
})();

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function terrainHeight(x, z) {
  let h =
    valueNoise(x / 1100, z / 1100) * 220 +
    valueNoise(x / 260 + 9.1, z / 260 + 3.3) * 40 +
    valueNoise(x / 60 + 2.7, z / 60 + 5.9) * 5;
  for (const c of CRATERS) {
    const d = Math.hypot(x - c.x, z - c.z) / c.radius;
    if (d < 1.6) {
      if (d < 1) h -= c.radius * 0.22 * (1 - d * d);
      h += c.radius * 0.05 * Math.exp(-(((d - 1) / 0.18) ** 2));
    }
  }
  // Level ground along the corridor, so altitude 0 is always the surface.
  const beyondEnds = Math.max(0, Math.abs(x) - CORRIDOR_HALF_LENGTH);
  const corridor = smoothstep(70, 650, Math.hypot(beyondEnds, z));
  const disc = smoothstep(PAD_DISC_RADIUS, PAD_DISC_RADIUS + 900, Math.hypot(x, z));
  return h * corridor * disc;
}

function buildTerrain() {
  const geometry = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, terrainHeight(x, z));
    const shade = 0.5 + valueNoise(x / 400 + 40, z / 400 + 40) * 0.22 + hash(x, z) * 0.05;
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = shade;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildBoulders() {
  const random = mulberry32(42);
  const count = 900;
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({ color: 0x7c7c7c, flatShading: true, roughness: 1 });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    // A cluster around the pad, and the rest strewn along the corridor so
    // there is always something nearby to judge height and speed against.
    let x;
    let z;
    if (i < 140) {
      const angle = random() * Math.PI * 2;
      const distance = 14 + random() * random() * 380;
      x = Math.cos(angle) * distance;
      z = Math.sin(angle) * distance;
    } else if (i < 520) {
      x = (random() * 2 - 1) * CORRIDOR_HALF_LENGTH;
      z = (random() + random() - 1) * 260;
      if (Math.abs(z) < 8) z += 16;
    } else {
      // Across the disc around the pad.
      const angle = random() * Math.PI * 2;
      const distance = 30 + Math.sqrt(random()) * (PAD_DISC_RADIUS - 30);
      x = Math.cos(angle) * distance;
      z = Math.sin(angle) * distance;
    }
    const size = 0.25 + random() * random() * 2.2;
    e.set(random() * 3, random() * 3, random() * 3);
    q.setFromEuler(e);
    m.compose(
      new THREE.Vector3(x, terrainHeight(x, z) + size * 0.25, z),
      q,
      new THREE.Vector3(size, size * (0.6 + random() * 0.4), size),
    );
    mesh.setMatrixAt(i, m);
  }
  mesh.receiveShadow = true;
  return mesh;
}

function buildPad() {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0xd8d8d8 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(8.6, 9, 48), material);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  group.add(ring);
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 3), material);
    bar.rotation.x = -Math.PI / 2;
    bar.rotation.z = (i * Math.PI) / 2;
    bar.position.set(Math.sin((i * Math.PI) / 2) * 7, 0.03, Math.cos((i * Math.PI) / 2) * 7);
    group.add(bar);
  }
  return group;
}

// A thin column of light over the pad, so the target can be found from far
// away. Only shown on missions that have a target.
function buildBeacon() {
  const geometry = new THREE.CylinderGeometry(0.5, 0.5, 700, 8, 1, true);
  geometry.translate(0, 350, 0);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false }),
  );
}

function buildStars() {
  const random = mulberry32(7);
  const count = 1400;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = random() * Math.PI * 2;
    const y = random() * 0.95 + 0.02; // upper hemisphere only
    const r = Math.sqrt(1 - y * y);
    positions[i * 3] = Math.cos(theta) * r * 40000;
    positions[i * 3 + 1] = y * 40000;
    positions[i * 3 + 2] = Math.sin(theta) * r * 40000;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false });
  return new THREE.Points(geometry, material);
}

// ---------------------------------------------------------------------
// Lander. Origin is at foot-pad level, so position.y equals altitude.
// ---------------------------------------------------------------------

function buildLander() {
  // The outer group carries position and pitch; the inner one only turns the
  // model to a pleasing angle, so leaning always happens in the flight plane.
  const outer = new THREE.Group();
  const group = new THREE.Group();
  group.rotation.y = 0.5;
  outer.add(group);
  const foil = new THREE.MeshStandardMaterial({ color: 0xb9953a, flatShading: true, roughness: 0.55, metalness: 0.5 });
  const hull = new THREE.MeshStandardMaterial({ color: 0xcfcfcf, flatShading: true, roughness: 0.7, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c2c2c, flatShading: true, roughness: 0.8, side: THREE.DoubleSide });

  const add = (mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const descent = add(new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 1.3, 8), foil));
  descent.position.y = 1.85;

  const ascent = add(new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.65, 1.6, 6), hull));
  ascent.position.y = 3.3;

  const cabin = add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.9), hull));
  cabin.position.set(0, 3.25, 1.25);

  const mast = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 5), hull));
  mast.position.set(0.6, 4.7, -0.3);
  const dish = add(new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.25, 10, 1, true), dark));
  dish.position.set(0.6, 5.4, -0.3);
  dish.rotation.x = Math.PI;

  const bell = add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.95, 1.0, 12, 1, true), dark));
  bell.position.y = 0.8;

  for (let i = 0; i < 4; i++) {
    const angle = Math.PI / 4 + (i * Math.PI) / 2;
    const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const top = dir.clone().multiplyScalar(1.9).setY(1.9);
    const knee = dir.clone().multiplyScalar(1.9).setY(1.3);
    const foot = dir.clone().multiplyScalar(3.4).setY(0.12);
    add(strut(top, foot, 0.09, hull));
    add(strut(knee, foot, 0.06, hull));
    const pad = add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.12, 10), foil));
    pad.position.copy(foot).setY(0.06);
  }

  // Plume: a cone with its base at the nozzle and its tip pointing down.
  const plumeGeometry = new THREE.ConeGeometry(0.85, 1, 18, 1, true);
  plumeGeometry.rotateX(Math.PI);
  plumeGeometry.translate(0, -0.5, 0);
  const plume = new THREE.Mesh(
    plumeGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xfff4d0,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  plume.position.y = 0.35;
  group.add(plume);

  const glow = new THREE.PointLight(0xfff0c8, 0, 90, 1.6);
  glow.position.y = -0.5;
  group.add(glow);

  return { group: outer, plume, glow };
}

function strut(from, to, radius, material) {
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 6), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return mesh;
}

// ---------------------------------------------------------------------
// Crash debris. Positions are a closed-form function of time since impact,
// so scrubbing the tape back and forth replays it exactly.
// ---------------------------------------------------------------------

function buildDebris() {
  const group = new THREE.Group();
  group.visible = false;
  const random = mulberry32(1969);
  const material = new THREE.MeshStandardMaterial({ color: 0xbdb49a, flatShading: true, roughness: 0.7, metalness: 0.3 });
  const pieces = [];
  for (let i = 0; i < 16; i++) {
    const size = 0.3 + random() * 0.9;
    const mesh = new THREE.Mesh(new THREE.TetrahedronGeometry(size, 0), material);
    mesh.castShadow = true;
    const angle = random() * Math.PI * 2;
    const out = 1.5 + random() * 5;
    pieces.push({
      mesh,
      vx: Math.cos(angle) * out,
      vz: Math.sin(angle) * out,
      vy: 2 + random() * 6,
      spin: new THREE.Vector3(random() * 6 - 3, random() * 6 - 3, random() * 6 - 3),
      rest: size * 0.3,
    });
    group.add(mesh);
  }

  const flash = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }),
  );
  group.add(flash);
  const light = new THREE.PointLight(0xffffff, 0, 400, 1.5);
  light.position.y = 3;
  group.add(light);

  function update(active, post, impactSpeed) {
    group.visible = active;
    if (!active) return;
    const energy = Math.min(3, Math.max(0.7, impactSpeed / 12));
    for (const p of pieces) {
      const vy = p.vy * energy;
      const airtime = (2 * vy) / 1.62;
      const t = Math.min(post, airtime);
      p.mesh.position.set(p.vx * energy * t, Math.max(p.rest, vy * t - 0.81 * t * t + p.rest), p.vz * energy * t);
      p.mesh.rotation.set(p.spin.x * t, p.spin.y * t, p.spin.z * t);
    }
    const fade = Math.max(0, 1 - post * 1.8);
    flash.visible = fade > 0;
    flash.scale.setScalar(2 + post * 30 * energy);
    flash.material.opacity = fade * 0.9;
    light.intensity = fade * 6000 * energy;
  }

  return { group, update };
}
