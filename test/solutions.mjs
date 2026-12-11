// Reference programs used by the tests to prove each mission can be landed.
// They are not shipped to the game.

export const SOLUTIONS = {
  // Proportional control on velocity, with a target that shrinks near the ground.
  'm1-hover': `
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  const target = -(0.5 + 0.2 * sensors.altitude);
  const push = (0.8 * mass * (target - sensors.velocity)) / LANDER.maxThrust;
  return { throttle: hover + push };
}
`,

  // Free fall, then brake late along a constant-deceleration profile.
  'm2-fuel': `
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const maxBrake = LANDER.maxThrust / mass - GRAVITY;
  const brake = 0.85 * maxBrake;
  const height = Math.max(sensors.altitude - 3, 0);
  const target = -Math.sqrt(0.64 + 2 * brake * height);
  const error = target - sensors.velocity;
  if (error < -3) return { throttle: 0 };
  const feedForward = sensors.velocity < -2 ? brake : 0;
  const accel = feedForward + 2 * error;
  return { throttle: (mass * (GRAVITY + accel)) / LANDER.maxThrust };
}
`,

  // Predict with the known engine model, correct gently with the altimeter.
  'm3-noise': `
let h = null;
let v = -8;
let lastThrottle = 0;

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  if (h === null) {
    h = sensors.altitude;
  } else {
    const accel = (lastThrottle * LANDER.maxThrust) / mass - GRAVITY;
    v += accel * DT;
    h += v * DT;
    const residual = sensors.altitude - h;
    h += 0.05 * residual;
    v += (0.0013 * residual) / DT;
  }
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  const target = -(0.5 + 0.2 * Math.max(h, 0));
  const push = (0.8 * mass * (target - v)) / LANDER.maxThrust;
  lastThrottle = Math.min(1, Math.max(0, hover + push));
  return { throttle: lastThrottle };
}
`,
};

// LM-3 without a model: low-pass filter the differentiated altimeter.
export const SMOOTHING_ONLY = `
let lastAltitude = null;
let smoothAltitude = null;
let velocity = -8;

function tick(sensors) {
  if (smoothAltitude === null) smoothAltitude = sensors.altitude;
  smoothAltitude += 0.1 * (sensors.altitude - smoothAltitude);
  if (lastAltitude !== null) {
    const raw = (smoothAltitude - lastAltitude) / DT;
    velocity += 0.1 * (raw - velocity);
  }
  lastAltitude = smoothAltitude;

  const targetVelocity = -(1 + 0.08 * Math.max(smoothAltitude, 0));
  const error = targetVelocity - velocity;
  return { throttle: 0.22 + 0.3 * error };
}
`;

// Shared by the tilt missions: pick a drift from the offset, a lean from the
// drift error, and a throttle that keeps the vertical part of thrust right.
export const GUIDANCE = `
function guide(sensors, brake, maxLean) {
  const mass = LANDER.dryMass + sensors.fuel;
  const far = Math.abs(sensors.offset);

  // Sideways: the fastest drift we can still stop in the distance left.
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(2 * brake * far));
  const wantAx = Math.max(-1.5 * brake, Math.min(1.5 * brake, 0.6 * (wantDrift - sensors.drift)));

  // Vertical: come down to a holding height, and only land once over the pad.
  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
  const wantVelocity = overPad
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : maxLean;
  const lean = Math.atan2(wantAx, wantAy) * 180 / Math.PI;
  const pitch = Math.max(-limit, Math.min(limit, lean));

  const upright = Math.max(0.3, Math.cos(sensors.pitch * Math.PI / 180));
  const throttle = (mass * wantAy) / upright / LANDER.maxThrust;
  return { throttle, pitch };
}
`;

SOLUTIONS['m4-sideways'] = GUIDANCE + `
function tick(sensors) {
  return guide(sensors, 0.6, 30);
}
`;

SOLUTIONS['m5-hot'] = GUIDANCE + `
function tick(sensors) {
  return guide(sensors, 2.4, 65);
}
`;

SOLUTIONS['m6-rcs'] = GUIDANCE + `
function tick(sensors) {
  const want = guide(sensors, 0.6, 30);
  // PD attitude control: turn toward the wanted pitch, oppose the rate.
  const rcs = (4 * (want.pitch - sensors.pitch) - 4 * sensors.pitchRate) / LANDER.maxPitchAccel;
  return { throttle: want.throttle, rcs };
}
`;

// ---------------------------------------------------------------------
// Certification trials
// ---------------------------------------------------------------------

// CERT-A: the LM-2 burn, planned for a weak engine so a strong one has margin.
SOLUTIONS['t1-vertical'] = `
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const maxBrake = LANDER.maxThrust / mass - GRAVITY;
  const brake = 0.66 * maxBrake;
  const height = Math.max(sensors.altitude - 3, 0);
  const target = -Math.sqrt(0.64 + 2 * brake * height);
  const error = target - sensors.velocity;
  if (error < -3) return { throttle: 0 };
  // Feed the planned braking forward only while still moving fast, so the
  // program can never settle into a hover just above the ground.
  const accel = (sensors.velocity < -2 ? brake : 0) + 2 * error;
  return { throttle: (mass * (GRAVITY + accel)) / LANDER.maxThrust };
}
`;

// CERT-B: the LM-3 estimator, but it starts with no idea of its speed, leans
// hard on the altimeter at first, and goes on trusting it four times as much
// as on LM-3, because the engine model may be a fifth out.
SOLUTIONS['t2-blind'] = `
let h = null;
let v = -10;
let n = 0;
let lastThrottle = 0;

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  n += 1;
  if (h === null) {
    h = sensors.altitude;
  } else {
    const accel = (lastThrottle * LANDER.maxThrust) / mass - GRAVITY;
    v += accel * DT;
    h += v * DT;
    const miss = sensors.altitude - h;
    const trust = Math.max(1, 60 / n);
    h += Math.min(0.5, 0.2 * trust) * miss;
    v += (Math.min(0.05, 0.02 * trust) * miss) / DT;
  }
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  const height = Math.max(h - 2, 0);
  const target = -Math.min(0.35 + 0.15 * height, Math.sqrt(0.12 + 2 * 2.2 * height));
  const push = (0.8 * mass * (target - v)) / LANDER.maxThrust;
  lastThrottle = Math.min(1, Math.max(0, hover + push));
  return { throttle: lastThrottle };
}
`;

// CERT-C: the tilt guidance with a firmer brake and more lean available.
SOLUTIONS['t3-pinpoint'] = GUIDANCE + `
function tick(sensors) {
  return guide(sensors, 1.4, 50);
}
`;

// ---------------------------------------------------------------------
// Full 3D
// ---------------------------------------------------------------------

// The tilt guidance applied to both horizontal axes at once.
export const GUIDANCE_3D = `
function steer(offset, drift, brake) {
  const far = Math.abs(offset);
  const wantDrift = -Math.sign(offset) * Math.min(0.15 * far, Math.sqrt(2 * brake * far));
  return Math.max(-1.5 * brake, Math.min(1.5 * brake, 0.6 * (wantDrift - drift)));
}

function guide3(sensors, brake, maxLean) {
  const mass = LANDER.dryMass + sensors.fuel;
  const wantAx = steer(sensors.offset, sensors.drift, brake);
  const wantAz = steer(sensors.cross, sensors.crossDrift, brake);

  const far = Math.hypot(sensors.offset, sensors.cross);
  const slow = Math.hypot(sensors.drift, sensors.crossDrift) < 1.5;
  const wantVelocity = far < 6 && slow
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : maxLean;
  const lean = (a) => Math.max(-limit, Math.min(limit, Math.atan2(a, wantAy) * 180 / Math.PI));

  const tanP = Math.tan(sensors.pitch * Math.PI / 180);
  const tanR = Math.tan(sensors.roll * Math.PI / 180);
  const upright = Math.max(0.3, 1 / Math.sqrt(1 + tanP * tanP + tanR * tanR));
  return { throttle: (mass * wantAy) / upright / LANDER.maxThrust, pitch: lean(wantAx), roll: lean(wantAz) };
}
`;

SOLUTIONS['m7-two-axes'] = GUIDANCE_3D + `
function tick(sensors) {
  return guide3(sensors, 0.6, 30);
}
`;

// LM-8: stop the yaw spin and hold yaw at zero; meanwhile share each lean
// error between the pitch and roll thrusters according to the current yaw.
SOLUTIONS['m8-tumble'] = GUIDANCE_3D + `
function tick(sensors) {
  const want = guide3(sensors, 0.6, 30);
  const amax = LANDER.maxPitchAccel;
  const c = Math.cos(sensors.yaw * Math.PI / 180);
  const s = Math.sin(sensors.yaw * Math.PI / 180);
  const errPitch = want.pitch - sensors.pitch;
  const errRoll = want.roll - sensors.roll;
  return {
    throttle: want.throttle,
    rcs: (4 * (errPitch * c + errRoll * s) - 4 * sensors.pitchRate) / amax,
    rcsRoll: (4 * (-errPitch * s + errRoll * c) - 4 * sensors.rollRate) / amax,
    rcsYaw: (2 * (0 - sensors.yaw) - 3 * sensors.yawRate) / amax,
  };
}
`;

SOLUTIONS['t4-map'] = GUIDANCE_3D + `
function tick(sensors) {
  return guide3(sensors, 1.4, 65);
}
`;

// ---------------------------------------------------------------------
// Failing sensors
// ---------------------------------------------------------------------

// LM-9: dead-reckon altitude from velocity while the altimeter has no lock.
SOLUTIONS['m9-lost-lock'] = GUIDANCE + `
let h = null;
function tick(sensors) {
  if (!Number.isNaN(sensors.altitude)) h = sensors.altitude;
  else h += sensors.velocity * DT;
  return guide({ ...sensors, altitude: h }, 0.6, 30);
}
`;

// The least that solves LM-10: sensor while it reports a number, else an
// estimate. (This is also the starter for LM-11 and CERT-E.)
export const NAN_CHECK_ONLY = `
let h = null;
let v = 0;
let lastThrottle = 0;
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  if (h === null) {
    h = sensors.altitude;
  } else {
    v += ((lastThrottle * LANDER.maxThrust) / mass - GRAVITY) * DT;
    h += v * DT;
    const miss = sensors.altitude - h;
    h += 0.05 * miss;
    v += (0.0013 * miss) / DT;
  }
  if (!Number.isNaN(sensors.velocity)) v = sensors.velocity;
  const height = Math.max(h - 2, 0);
  const target = -Math.min(0.35 + 0.2 * height, Math.sqrt(0.12 + 4.4 * height));
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  lastThrottle = Math.min(1, Math.max(0, hover + (0.8 * mass * (target - v)) / LANDER.maxThrust));
  return { throttle: lastThrottle };
}
`;
SOLUTIONS['m10-sensor-out'] = NAN_CHECK_ONLY;

// Decides every tick which instruments to believe, and fuses what is left.
const FUSION = `
let h = null;
let v = 0;
let lastThrottle = 0;
let lastReading = null;
let repeats = 0;
let velocityTrusted = true;

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const altimeterOk = !Number.isNaN(sensors.altitude);

  // A healthy velocity sensor never repeats itself exactly.
  if (sensors.velocity === lastReading) repeats += 1; else repeats = 0;
  lastReading = sensors.velocity;
  if (repeats >= 2) velocityTrusted = false;
  const velocityOk = velocityTrusted && !Number.isNaN(sensors.velocity);

  if (h === null) {
    h = sensors.altitude;
    if (velocityOk) v = sensors.velocity;
  } else {
    v += ((lastThrottle * LANDER.maxThrust) / mass - GRAVITY) * DT;
    h += v * DT;
    if (velocityOk) v = sensors.velocity;
    if (altimeterOk) {
      const miss = sensors.altitude - h;
      h += 0.05 * miss;
      if (!velocityOk) v += (0.0013 * miss) / DT;
    }
  }

  const height = Math.max(h - 2, 0);
  const target = -Math.min(0.35 + 0.2 * height, Math.sqrt(0.12 + 4.4 * height));
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  lastThrottle = Math.min(1, Math.max(0, hover + (0.8 * mass * (target - v)) / LANDER.maxThrust));
  return { throttle: lastThrottle };
}
`;
SOLUTIONS['m11-lying'] = FUSION;
SOLUTIONS['t5-faults'] = FUSION;

// ---------------------------------------------------------------------
// Drift and 3D faults
// ---------------------------------------------------------------------

// LM-12: read the true lean off the accelerations, compare with the gyro,
// and add the smoothed difference to every pitch command.
SOLUTIONS['m12-slow-lie'] = GUIDANCE + `
let lastDrift = null;
let lastVelocity = 0;
let lastPitch = 0;
let bias = 0;

function tick(sensors) {
  if (lastDrift !== null) {
    const ax = (sensors.drift - lastDrift) / DT;
    const ay = (sensors.velocity - lastVelocity) / DT + GRAVITY;
    if (ay > 0.5) {
      const trueLean = Math.atan2(ax, ay) * 180 / Math.PI;
      bias += 0.05 * (lastPitch - trueLean - bias);
    }
  }
  lastDrift = sensors.drift;
  lastVelocity = sensors.velocity;
  lastPitch = sensors.pitch;

  const want = guide({ ...sensors, pitch: sensors.pitch - bias }, 0.6, 30);
  return { throttle: want.throttle, pitch: want.pitch + bias };
}
`;

// Steers by the true lean (from accelerations), working out the heading
// error from how changes in the reported lean show up in the true lean, and
// optionally the gyro drift from what is left over.
export const trueLeanGuidance = ({ gyroDrift, deadReckon, window = 10, forget = 0.985, biasGain = 0.04, brake = 0.8, maxLean = 30, direct = false }) => `
const WINDOW = ${window};
let heading = 0;            // estimated heading error, radians
let biasX = 0, biasZ = 0;   // estimated gyro drift, as tangents
let last = null;
let trueLean = [0, 0];
let history = [];
let cross = 0, dot = 0;
let altitude = null;

function steer(offset, drift, brake) {
  const far = Math.abs(offset);
  const wantDrift = -Math.sign(offset) * Math.min(0.15 * far, Math.sqrt(2 * brake * far));
  return Math.max(-1.5 * brake, Math.min(1.5 * brake, 0.6 * (wantDrift - drift)));
}

function tick(sensors) {
  const rad = Math.PI / 180;
  const mass = LANDER.dryMass + sensors.fuel;
  if (${deadReckon} && Number.isNaN(sensors.altitude)) altitude += sensors.velocity * DT;
  else altitude = sensors.altitude;

  // Where the engine really points, from how the speeds changed.
  if (last) {
    const ay = (sensors.velocity - last.velocity) / DT + GRAVITY;
    if (ay > 0.5) {
      trueLean = [(sensors.drift - last.drift) / DT / ay, (sensors.crossDrift - last.crossDrift) / DT / ay];
    }
  }
  last = { velocity: sensors.velocity, drift: sensors.drift, crossDrift: sensors.crossDrift };
  const seen = [Math.tan(sensors.pitch * rad), Math.tan(sensors.roll * rad)];

  // Heading: the angle between a change in the reported lean and the same
  // change in the true lean.
  history.push({ seen, trueLean });
  if (history.length > WINDOW) {
    const old = history.shift();
    // (The direct variant compares the two leans themselves, less any known drift.)
    const ds = ${direct} ? [seen[0] - biasX, seen[1] - biasZ] : [seen[0] - old.seen[0], seen[1] - old.seen[1]];
    const dt = ${direct} ? trueLean : [trueLean[0] - old.trueLean[0], trueLean[1] - old.trueLean[1]];
    cross = ${forget} * cross + (ds[0] * dt[1] - ds[1] * dt[0]);
    dot = ${forget} * dot + (ds[0] * dt[0] + ds[1] * dt[1]);
    if (cross * cross + dot * dot > 1e-7) heading = Math.atan2(cross, dot);
  }
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  // Turn a true direction into the lander's drifted frame.
  const toLander = (v) => [v[0] * c + v[1] * s, -v[0] * s + v[1] * c];

  // Gyro drift: what the gyros report beyond the (turned) true lean.
  if (${gyroDrift}) {
    const expected = toLander(trueLean);
    biasX += ${biasGain} * (seen[0] - expected[0] - biasX);
    biasZ += ${biasGain} * (seen[1] - expected[1] - biasZ);
  }

  // Guidance, in true directions.
  const brake = ${brake};
  const wantAx = steer(sensors.offset, sensors.drift, brake);
  const wantAz = steer(sensors.cross, sensors.crossDrift, brake);
  const far = Math.hypot(sensors.offset, sensors.cross);
  const slow = Math.hypot(sensors.drift, sensors.crossDrift) < 1.5;
  const wantVelocity = far < 6 && slow
    ? -(0.5 + 0.12 * altitude)
    : Math.min(2, 0.12 * (30 - altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));
  const limit = Math.tan((altitude < 4 ? 4 : ${maxLean}) * rad);
  let want = [wantAx / wantAy, wantAz / wantAy];
  const size = Math.hypot(want[0], want[1]);
  if (size > limit) want = [want[0] * limit / size, want[1] * limit / size];

  const command = toLander(want);
  const upright = 1 / Math.sqrt(1 + trueLean[0] * trueLean[0] + trueLean[1] * trueLean[1]);
  return {
    throttle: (mass * wantAy) / Math.max(0.3, upright) / LANDER.maxThrust,
    pitch: Math.atan(command[0] + biasX) / rad,
    roll: Math.atan(command[1] + biasZ) / rad,
  };
}
`;

SOLUTIONS['m13-east'] = trueLeanGuidance({ gyroDrift: false, deadReckon: false });
SOLUTIONS['m14-no-yaw'] = SOLUTIONS['m8-tumble'];
SOLUTIONS['t6-worn'] = trueLeanGuidance({ gyroDrift: true, deadReckon: true });

// ---------------------------------------------------------------------
// Noise and lag
// ---------------------------------------------------------------------

// LM-15: step the old radar reading forward through the throttle commands
// sent since it was taken, then fly the LM-2 burn on the result.
SOLUTIONS['m15-old-news'] = `
let sent = [];
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  let h = sensors.altitude;
  let v = sensors.velocity;
  const steps = Math.round(sensors.age / DT);
  for (const throttle of sent.slice(sent.length - steps)) {
    v += ((throttle * LANDER.maxThrust) / mass - GRAVITY) * DT;
    h += v * DT;
  }

  const brake = 0.85 * (LANDER.maxThrust / mass - GRAVITY);
  const height = Math.max(h - 3, 0);
  const target = -Math.sqrt(0.64 + 2 * brake * height);
  const error = target - v;
  let throttle = 0;
  if (error >= -3) throttle = (mass * (GRAVITY + (v < -2 ? brake : 0) + 2 * error)) / LANDER.maxThrust;
  throttle = Math.min(1, Math.max(0, throttle));
  sent.push(throttle);
  return { throttle };
}
`;

// LM-16: the same, for the gyros and the thruster commands.
SOLUTIONS['m16-tail'] = GUIDANCE + `
let sent = [];
function tick(sensors) {
  let pitch = sensors.pitch;
  let rate = sensors.pitchRate;
  const steps = Math.round(sensors.gyroAge / DT);
  for (const rcs of sent.slice(sent.length - steps)) {
    rate += rcs * LANDER.maxPitchAccel * DT;
    pitch += rate * DT;
  }
  const want = guide({ ...sensors, pitch }, 0.6, 30);
  const rcs = Math.max(-1, Math.min(1, (4 * (want.pitch - pitch) - 4 * rate) / LANDER.maxPitchAccel));
  sent.push(rcs);
  return { throttle: want.throttle, rcs };
}
`;

// LM-17, the simple way: a running average of each noisy reading.
export const SMOOTHED_RADAR = GUIDANCE + `
let drift = null, offset = null, velocity = null;
function tick(sensors) {
  if (drift === null) { drift = sensors.drift; offset = sensors.offset; velocity = sensors.velocity; }
  drift += 0.1 * (sensors.drift - drift);
  offset += 0.1 * (sensors.offset - offset);
  velocity += 0.1 * (sensors.velocity - velocity);
  return guide({ ...sensors, drift, offset, velocity }, 0.6, 30);
}
`;

// LM-17, the better way: predict from the engine, nudge from the radar.
SOLUTIONS['m17-needles'] = GUIDANCE + `
let x = null, d = 0, v = 0, lastThrottle = 0;
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  if (x === null) {
    x = sensors.offset; d = sensors.drift; v = sensors.velocity;
  } else {
    const push = (lastThrottle * LANDER.maxThrust) / mass;
    const lean = sensors.pitch * Math.PI / 180;
    d += push * Math.sin(lean) * DT;
    x += d * DT;
    v += (push * Math.cos(lean) - GRAVITY) * DT;
    x += 0.02 * (sensors.offset - x);
    d += 0.02 * (sensors.drift - d);
    v += 0.05 * (sensors.velocity - v);
  }
  const want = guide({ ...sensors, offset: x, drift: d, velocity: v }, 0.6, 30);
  lastThrottle = Math.min(1, Math.max(0, want.throttle));
  return want;
}
`;

// CERT-G: predict from the engine; compare each late reading with the belief
// held when it was taken, and move every belief since by the same correction.
export const delayedFusion = ({ useAge = 'sensors.age', gain = 0.02, brake = 1.4, maxLean = 55 } = {}) => GUIDANCE + `
let est = null, past = [], lastThrottle = 0;
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  if (est === null) {
    est = { x: sensors.offset, d: sensors.drift, h: sensors.altitude, v: sensors.velocity };
  } else {
    const push = (lastThrottle * LANDER.maxThrust) / mass;
    const lean = sensors.pitch * Math.PI / 180;
    est.d += push * Math.sin(lean) * DT;
    est.x += est.d * DT;
    est.v += (push * Math.cos(lean) - GRAVITY) * DT;
    est.h += est.v * DT;
  }
  past.push({ ...est });
  const steps = Math.min(past.length - 1, Math.round(${useAge} / DT));
  const then = past[past.length - 1 - steps];
  const fix = {
    x: ${gain} * (sensors.offset - then.x),
    d: ${gain} * (sensors.drift - then.d),
    h: 0.2 * (sensors.altitude - then.h),
    v: ${2.5 * gain} * (sensors.velocity - then.v),
  };
  for (const belief of [est, ...past.slice(past.length - 1 - steps)]) {
    belief.x += fix.x; belief.d += fix.d; belief.h += fix.h; belief.v += fix.v;
  }
  if (past.length > 100) past.shift();
  const want = guide({ ...sensors, offset: est.x, drift: est.d, altitude: est.h, velocity: est.v }, ${brake}, ${maxLean});
  lastThrottle = Math.min(1, Math.max(0, want.throttle));
  return want;
}
`;
SOLUTIONS['t7-secondhand'] = delayedFusion();
