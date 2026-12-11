// Parameter sweeps: how wide is the window of programs that pass each
// mission and trial? Run with `node tools/sweeps.mjs [section]`.

import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { missionById } from '../src/sim/missions.js';
import { flyTrial } from '../src/sim/trials.js';
import { GUIDANCE, GUIDANCE_3D, SOLUTIONS, trueLeanGuidance, delayedFusion } from '../test/solutions.mjs';

// Only run the tables when this file is the script, not when imported.
const section = process.argv[1]?.endsWith('sweeps.mjs') ? (process.argv[2] ?? 'all') : 'none';
const want = (name) => section === 'all' || section === name;
const M = missionById;

function cell(id, source) {
  const m = M(id);
  if (m.trial) {
    const r = flyTrial(m, source, compileAndFly, runFlight);
    return String(r.summary.landed).padStart(4);
  }
  const o = compileAndFly(source, m, runFlight).outcome;
  return (o.status === 'landed' ? `${Math.round(o.time)}s/${Math.round(o.fuelLeft)}` : o.status.slice(0, 5)).padStart(8);
}

function table(title, ids, rows) {
  console.log(`\n== ${title} ==`);
  console.log('param'.padEnd(22) + ids.map((id) => M(id).code.padStart(M(id).trial ? 7 : 9)).join(''));
  for (const [label, source] of rows) {
    console.log(label.padEnd(22) + ids.map((id) => (M(id).trial ? '   ' : ' ') + cell(id, source)).join(''));
  }
}

// --- vertical: descent speed in proportion to height ---------------------
export const proportional = (k) => `
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  const target = -(0.5 + ${k} * sensors.altitude);
  return { throttle: hover + (0.8 * mass * (target - sensors.velocity)) / LANDER.maxThrust };
}`;

// --- vertical: late burn at a fraction of full braking -------------------
export const lateBurn = (b) => `
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const brake = ${b} * (LANDER.maxThrust / mass - GRAVITY);
  const height = Math.max(sensors.altitude - 3, 0);
  const target = -Math.sqrt(0.64 + 2 * brake * height);
  const error = target - sensors.velocity;
  if (error < -3) return { throttle: 0 };
  const accel = (sensors.velocity < -2 ? brake : 0) + 2 * error;
  return { throttle: (mass * (GRAVITY + accel)) / LANDER.maxThrust };
}`;

if (want('vertical')) {
  table('descent speed = k x height', ['m1-hover', 'm2-fuel', 't1-vertical'],
    [0.03, 0.05, 0.07, 0.1, 0.13, 0.16, 0.2, 0.25, 0.3].map((k) => [`k=${k}`, proportional(k)]));
  table('late burn at fraction b of full braking', ['m1-hover', 'm2-fuel', 't1-vertical'],
    [0.5, 0.55, 0.6, 0.66, 0.7, 0.75, 0.8, 0.85, 0.9, 0.97].map((b) => [`b=${b}`, lateBurn(b)]));
}

// --- blind: model-based estimator and plain smoothing --------------------
export const estimator = (hGain, vGain, k, start) => `
let h = null, v = ${start}, n = 0, last = 0;
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  n += 1;
  if (h === null) h = sensors.altitude;
  else {
    v += ((last * LANDER.maxThrust) / mass - GRAVITY) * DT;
    h += v * DT;
    const miss = sensors.altitude - h;
    h += ${hGain} * miss;
    v += (${vGain} * miss) / DT;
  }
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  const target = -(0.5 + ${k} * Math.max(h, 0));
  last = Math.min(1, Math.max(0, hover + (0.8 * mass * (target - v)) / LANDER.maxThrust));
  return { throttle: last };
}`;

export const smoothing = (blend, k, base) => `
let lastAltitude = null, smooth = null, velocity = -8;
function tick(sensors) {
  if (smooth === null) smooth = sensors.altitude;
  smooth += ${blend} * (sensors.altitude - smooth);
  if (lastAltitude !== null) velocity += ${blend} * ((smooth - lastAltitude) / DT - velocity);
  lastAltitude = smooth;
  const target = -(1 + ${k} * Math.max(smooth, 0));
  return { throttle: ${base} + 0.3 * (target - velocity) };
}`;

if (want('blind')) {
  const rows = [];
  for (const k of [0.05, 0.1, 0.2, 0.3]) {
    for (const [hg, vg] of [[0.02, 0.0005], [0.05, 0.0013], [0.1, 0.005], [0.2, 0.02]]) {
      rows.push([`est k=${k} ${hg}/${vg}`, estimator(hg, vg, k, -8)]);
    }
  }
  for (const blend of [0.05, 0.1, 0.2, 0.4]) {
    for (const k of [0.04, 0.08, 0.15]) rows.push([`smooth ${blend} k=${k}`, smoothing(blend, k, 0.22)]);
  }
  table('no velocity sensor', ['m3-noise', 't2-blind', 'm10-sensor-out', 'm11-lying', 't5-faults'], rows);
}

// --- pinpoint: brake and lean limit --------------------------------------
if (want('pinpoint')) {
  const rows = [];
  for (const brake of [0.3, 0.6, 1.0, 1.4, 1.8, 2.4, 3.0]) {
    for (const lean of [20, 30, 45, 65]) rows.push([`brake=${brake} lean=${lean}`, GUIDANCE + `function tick(s){return guide(s, ${brake}, ${lean});}`]);
  }
  table('2D guidance', ['m4-sideways', 'm5-hot', 't3-pinpoint'], rows);
  const rows3 = [];
  for (const brake of [0.3, 0.6, 1.0, 1.4, 1.8, 2.4, 3.0]) {
    for (const lean of [20, 30, 45, 65]) rows3.push([`brake=${brake} lean=${lean}`, GUIDANCE_3D + `function tick(s){return guide3(s, ${brake}, ${lean});}`]);
  }
  table('3D guidance', ['m7-two-axes', 't4-map'], rows3);
}

// --- thrusters: PD gains ---------------------------------------------------
if (want('rcs')) {
  const rows = [];
  for (const p of [0.5, 1, 2, 4, 8, 16]) {
    for (const d of [0.5, 1, 2, 4, 8]) {
      rows.push([`P=${p} D=${d}`, GUIDANCE + `function tick(s){const w=guide(s,0.6,30);return{throttle:w.throttle,rcs:(${p}*(w.pitch-s.pitch)-${d}*s.pitchRate)/LANDER.maxPitchAccel};}`]);
    }
  }
  table('LM-6 attitude gains', ['m6-rcs'], rows);
  const rows8 = [];
  for (const p of [1, 2, 4, 8]) {
    for (const d of [1, 2, 4, 8]) {
      rows8.push([`P=${p} D=${d}`, SOLUTIONS['m8-tumble'].replaceAll('4 * (', `${p} * (`).replaceAll('- 4 * sensors', `- ${d} * sensors`)]);
    }
  }
  table('LM-8 / LM-14 attitude gains', ['m8-tumble', 'm14-no-yaw'], rows8);
}

// --- drift ---------------------------------------------------------------
if (want('drift')) {
  const rows12 = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5].map((g) => [`bias gain ${g}`, SOLUTIONS['m12-slow-lie'].replace('bias += 0.05', `bias += ${g}`)]);
  for (const r of [0.2, 0.3, 0.35, 0.4, 0.5]) {
    rows12.push([`hard-coded ${r}`, GUIDANCE + `function tick(s){const b=${r}*s.time;const w=guide({...s,pitch:s.pitch-b},0.6,30);return{throttle:w.throttle,pitch:w.pitch+b};}`]);
  }
  table('LM-12', ['m12-slow-lie'], rows12);

  const rows = [];
  for (const window of [3, 10, 30]) {
    for (const forget of [0.95, 0.985, 0.995]) {
      rows.push([`win=${window} forget=${forget}`, trueLeanGuidance({ gyroDrift: true, deadReckon: true, window, forget })]);
    }
  }
  for (const biasGain of [0.01, 0.1, 0.3]) rows.push([`biasGain=${biasGain}`, trueLeanGuidance({ gyroDrift: true, deadReckon: true, biasGain })]);
  for (const brake of [0.4, 0.6, 1.2, 1.8]) rows.push([`brake=${brake}`, trueLeanGuidance({ gyroDrift: true, deadReckon: true, brake })]);
  for (const maxLean of [14, 20, 45]) rows.push([`maxLean=${maxLean}`, trueLeanGuidance({ gyroDrift: true, deadReckon: true, maxLean })]);
  rows.push(['lean 14, no reckoning', trueLeanGuidance({ gyroDrift: true, deadReckon: false, maxLean: 14 })]);
  rows.push(['lean 11, no reckoning', trueLeanGuidance({ gyroDrift: true, deadReckon: false, maxLean: 11 })]);
  table('LM-13 / CERT-F', ['m13-east', 't6-worn'], rows);
}

// --- noise and lag ----------------------------------------------------------
if (want('lag')) {
  const burn = (b, gain) => SOLUTIONS['m2-fuel'].replace('0.85 * maxBrake', `${b} * maxBrake`).replace('2 * error', `${gain} * error`);
  const rows15 = [];
  for (const b of [0.4, 0.5, 0.7, 0.85]) for (const g of [0.2, 0.5, 2]) rows15.push([`no prediction b=${b} g=${g}`, burn(b, g)]);
  for (const k of [0.1, 0.13, 0.16]) rows15.push([`proportional k=${k}`, proportional(k)]);
  for (const b of [0.5, 0.7, 0.85]) rows15.push([`PREDICT b=${b}`, SOLUTIONS['m15-old-news'].replace('0.85 *', `${b} *`)]);
  table('LM-15 (radar 2 s late)', ['m15-old-news'], rows15);

  const rows16 = [];
  for (const p of [0.25, 0.5, 1, 2, 4]) for (const d of [0.5, 1, 2, 4]) {
    rows16.push([`no prediction P=${p} D=${d}`, SOLUTIONS['m6-rcs'].replace('4 * (want', `${p} * (want`).replace('- 4 * sensors', `- ${d} * sensors`)]);
  }
  for (const [p, d] of [[1, 1], [2, 2], [4, 4], [8, 6]]) rows16.push([`PREDICT P=${p} D=${d}`, SOLUTIONS['m16-tail'].replace('4 * (want', `${p} * (want`).replace('- 4 * rate', `- ${d} * rate`)]);
  table('LM-16 (gyros 1 s late)', ['m16-tail'], rows16);

  const rows17 = [['believe everything', GUIDANCE + 'function tick(s){return guide(s,0.6,30);}']];
  const smooth = (a, brake, lean) => GUIDANCE + `
let d = null, o = null, v = null;
function tick(s) {
  if (d === null) { d = s.drift; o = s.offset; v = s.velocity; }
  d += ${a} * (s.drift - d); o += ${a} * (s.offset - o); v += ${a} * (s.velocity - v);
  return guide({ ...s, drift: d, offset: o, velocity: v }, ${brake}, ${lean});
}`;
  for (const a of [0.5, 0.3, 0.1, 0.05, 0.02]) rows17.push([`smooth ${a}`, smooth(a, 0.6, 30)]);
  for (const a of [0.3, 0.1, 0.05]) rows17.push([`smooth ${a} brake 1.4`, smooth(a, 1.4, 55)]);
  for (const useAge of ['0', '1', '2', '3']) rows17.push([`fusion, age fixed ${useAge}`, delayedFusion({ useAge })]);
  for (const gain of [0.005, 0.01, 0.02, 0.05, 0.1]) rows17.push([`fusion gain ${gain}`, delayedFusion({ gain })]);
  for (const [brake, maxLean] of [[0.8, 40], [1, 45], [1.8, 60], [2.4, 65]]) rows17.push([`fusion brake ${brake}`, delayedFusion({ brake, maxLean })]);
  table('LM-17 / CERT-G', ['m17-needles', 't7-secondhand'], rows17);
}
