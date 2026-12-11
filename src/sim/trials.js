// Certification trials: one program, many scenarios.
//
// A trial is shaped like a mission (same hardware, sensors, briefing and
// starter program) plus a recipe for varying the conditions. Expanding a
// trial gives a fixed list of scenarios, each an ordinary mission the
// simulation can fly. The list comes from a seeded generator, so everyone
// faces the same scenarios and a program's result never changes between runs.

import { mulberry32 } from './prng.js';

export const CERTIFY_FRACTION = 0.9; // share of scenarios that must land

const between = (random, low, high) => low + random() * (high - low);
const round = (value, step) => Math.round(value / step) * step;

// CERT-G fuel, by distance to the pad, release drift and release height.
const FUEL_G = (distance, drift, altitude) => round(105 + 0.046 * distance + 0.87 * drift + 0.033 * altitude, 1);

const VERTICAL_SENSORS = [
  ['sensors.altitude', 'metres above the surface'],
  ['sensors.velocity', 'm/s, negative when descending'],
  ['sensors.fuel', 'kg of propellant left'],
  ['sensors.time', 'seconds since release'],
];

export const TRIALS = [
  {
    id: 't1-vertical',
    code: 'CERT-A',
    name: 'Any Height, Any Speed',
    trial: true,
    scenarios: 40,
    seed: 11000,
    blocksFrom: 'm2-fuel',
    start: { altitude: 800, velocity: -20, fuel: 54 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 240,
    parTime: 60,
    vary(random) {
      const altitude = round(between(random, 200, 1500), 10);
      // Never faster than even the weakest engine could stop from that height.
      const stoppable = Math.sqrt(2 * 3 * altitude);
      const velocity = -round(Math.min(between(random, 0, 50), stoppable), 1);
      const thrustScale = round(between(random, 0.8, 1.06), 0.01);
      // Enough for a late braking burn at half thrust or better, and no more.
      // A descent that slows in proportion to its height runs dry.
      const impact = Math.sqrt(velocity * velocity + 2 * 1.62 * altitude);
      const fuel = round(6 + 0.87 * impact, 1);
      return { start: { altitude, velocity, fuel }, engine: { thrustScale } };
    },
    describe: (s) =>
      `release at ${s.start.altitude} m, ${s.start.velocity} m/s · ${s.start.fuel} kg fuel · engine ${Math.round(s.engine.thrustScale * 100)}%`,
    briefing: [
      'FLIGHT: Certification. So far your program has flown one descent that you could tune by trial and error. Now the same program flies forty, and it is cleared for service only if it lands at least nine in every ten.',
      'Release height runs from 200 to 1500 metres and release speed from a standstill to 50 m/s downward. Fuel is loaded to suit each descent, and the margin is thin: enough for a late braking burn like the one on LM-2, even a cautious one at half thrust, and not enough for a descent that slows down gradually all the way.',
      'One more thing. No two engines are alike: yours may deliver anywhere from 80 to 106 percent of the thrust in LANDER.maxThrust, and nobody will tell you which. A burn timed for a perfect engine arrives too fast on a weak one. Leave margin, or better, watch how the lander actually responds.',
    ],
    sensorNotes: VERTICAL_SENSORS,
    starterCode: `// Flight program for CERT-A.
// A late braking burn, timed for an engine that gives exactly its rated
// thrust. It lands the first scenario. See how it does on the other 39.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const maxBrake = LANDER.maxThrust / mass - GRAVITY;
  const brake = 0.97 * maxBrake;

  // The fastest we may be falling at this height and still stop in time.
  const height = Math.max(sensors.altitude - 3, 0);
  const target = -Math.sqrt(0.64 + 2 * brake * height);
  const error = target - sensors.velocity;
  if (error < -3) return { throttle: 0 };

  // Plan on that braking while still moving fast; near the end, just track.
  const accel = (sensors.velocity < -2 ? brake : 0) + 2 * error;
  return { throttle: (mass * (GRAVITY + accel)) / LANDER.maxThrust };
}
`,
  },
  {
    id: 't2-blind',
    code: 'CERT-B',
    name: 'Flying Blind',
    trial: true,
    scenarios: 40,
    seed: 12000,
    blocksFrom: 'm3-noise',
    start: { altitude: 250, velocity: -8, fuel: 58 },
    sensors: { velocity: false, altitudeNoise: { base: 0.6, perMetre: 0.004 } },
    maxTime: 240,
    parTime: 60,
    vary(random) {
      const altitude = round(between(random, 150, 500), 10);
      const velocity = -round(between(random, 0, 30), 1);
      const thrustScale = round(between(random, 0.8, 1.06), 0.01);
      const base = round(between(random, 0.6, 2.8), 0.1);
      const perMetre = round(between(random, 0.004, 0.014), 0.001);
      // Enough for a brisk descent. Creeping down to give a slow estimate
      // time to settle runs the tanks dry.
      const impact = Math.sqrt(velocity * velocity + 2 * 1.62 * altitude);
      const fuel = round(20 + 1.3 * impact, 1);
      return {
        start: { altitude, velocity, fuel },
        engine: { thrustScale },
        sensors: { velocity: false, altitudeNoise: { base, perMetre } },
      };
    },
    describe: (s) =>
      `release at ${s.start.altitude} m, ${s.start.velocity} m/s · altimeter noise ${s.sensors.altitudeNoise.base.toFixed(1)} m ` +
      `+ ${(s.sensors.altitudeNoise.perMetre * 100).toFixed(1)}% · engine ${Math.round(s.engine.thrustScale * 100)}%`,
    briefing: [
      'FLIGHT: Certification without a velocity sensor. Forty descents on the noisy altimeter alone, nine in ten to pass.',
      'On LM-3 you knew you were released at 8 m/s, and you could start your velocity estimate there. Here the release speed is anywhere from zero to 30 m/s down, the height from 150 to 500 metres, and some altimeters are several times noisier than the one on LM-3. Smoothing that was good enough there will not be good enough here without a lot of care; predicting from the engine and correcting from the altimeter copes far better. Your estimate has to find the truth by itself, quickly, before it is needed. Fuel is loaded for a brisk descent, so creeping down to give a slow estimate time to settle is not an option.',
      'Engines vary too, from 80 to 106 percent of rated thrust, so a prediction built on LANDER.maxThrust can be badly wrong, and wrong the whole way down. That is what the altimeter correction is for, and the gentle correction that served on LM-3 is too gentle here. The less you can trust the model, the more weight the altimeter has to carry.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, NOISY'],
      ['sensors.velocity', 'not fitted on this flight'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for CERT-B.
// Predicts velocity from the engine model and nudges it with the altimeter.
// It lands LM-3. It also assumes LM-3's release speed and a full-strength
// engine, and it corrects so gently that a wrong guess never wears off.

let h = null;
let v = -8; // the release speed on LM-3
let lastThrottle = 0;

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  if (h === null) {
    h = sensors.altitude;
  } else {
    const accel = (lastThrottle * LANDER.maxThrust) / mass - GRAVITY;
    v += accel * DT;
    h += v * DT;
    const miss = sensors.altitude - h;
    h += 0.05 * miss;
    v += (0.0013 * miss) / DT;
  }

  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  const target = -(0.5 + 0.2 * Math.max(h, 0));
  const push = (0.8 * mass * (target - v)) / LANDER.maxThrust;
  lastThrottle = Math.min(1, Math.max(0, hover + push));
  return { throttle: lastThrottle };
}
`,
  },
  {
    id: 't3-pinpoint',
    code: 'CERT-C',
    name: 'From Anywhere',
    trial: true,
    scenarios: 40,
    seed: 13000,
    blocksFrom: 'm4-sideways',
    start: { altitude: 500, velocity: -5, x: -600, drift: 10, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 300,
    parTime: 90,
    vary(random) {
      const side = random() < 0.5 ? -1 : 1;
      const x = side * round(between(random, 150, 1500), 10);
      const drift = round(between(random, -30, 30), 1);
      const altitude = round(between(random, 300, 900), 10);
      const velocity = -round(between(random, 0, 15), 1);
      const thrustScale = round(between(random, 0.9, 1.06), 0.01);
      const fuel = round(78 + 0.046 * Math.abs(x) + 0.87 * Math.abs(drift) + 0.033 * altitude, 1);
      return { start: { altitude, velocity, x, drift, fuel }, engine: { thrustScale } };
    },
    describe: (s) =>
      `release ${Math.abs(s.start.x)} m ${s.start.x < 0 ? 'short of' : 'beyond'} the pad at ${s.start.altitude} m · ` +
      `drift ${s.start.drift} m/s · engine ${Math.round(s.engine.thrustScale * 100)}%`,
    briefing: [
      'FLIGHT: Pinpoint certification, with the attitude-hold autopilot. Forty releases, nine in ten on the pad to pass.',
      'You may be released on either side of the pad, from 150 metres to a kilometre and a half away, drifting toward it or away from it at up to 30 m/s, between 300 and 900 metres up. A program that only ever leans one way, or that assumes it starts from rest, will not get far.',
      'Fuel is loaded for the distance, with a margin that a slow, cautious crossing will use up. Engines deliver 90 to 106 percent of rated thrust. Far out, the drift you can afford is limited by how hard you can brake, not by how far you have to go.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad centre; negative means the pad is toward +x'],
      ['sensors.drift', 'horizontal m/s, positive toward +x'],
      ['sensors.pitch', 'degrees from upright, positive leaning toward +x'],
      ['sensors.pitchRate', 'degrees per second'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for CERT-C.
// Steers toward the pad with a drift in proportion to the distance, and
// comes down once it is overhead. Fine from close in. From far out it asks
// for more speed than it can ever get rid of.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  const wantDrift = -0.15 * sensors.offset;
  const wantAx = 0.6 * (wantDrift - sensors.drift);

  const overPad = Math.abs(sensors.offset) < 6 && Math.abs(sensors.drift) < 1.5;
  const wantVelocity = overPad
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : 30;
  const lean = (Math.atan2(wantAx, wantAy) * 180) / Math.PI;
  const pitch = Math.max(-limit, Math.min(limit, lean));

  const upright = Math.max(0.3, Math.cos((sensors.pitch * Math.PI) / 180));
  return { throttle: (mass * wantAy) / upright / LANDER.maxThrust, pitch: pitch };
}
`,
  },
  {
    id: 't4-map',
    code: 'CERT-D',
    name: 'Anywhere On The Map',
    trial: true,
    scenarios: 40,
    seed: 14000,
    dims: 3,
    blocksFrom: 'm7-two-axes',
    start: { altitude: 500, velocity: -5, x: -400, z: 300, drift: 8, crossDrift: -4, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 300,
    parTime: 90,
    vary(random) {
      const bearing = between(random, 0, 2 * Math.PI);
      const distance = between(random, 150, 1000);
      const heading = between(random, 0, 2 * Math.PI);
      const speed = between(random, 0, 25);
      const x = round(distance * Math.cos(bearing), 10);
      const z = round(distance * Math.sin(bearing), 10);
      const drift = round(speed * Math.cos(heading), 1);
      const crossDrift = round(speed * Math.sin(heading), 1);
      const altitude = round(between(random, 300, 800), 10);
      const velocity = -round(between(random, 0, 15), 1);
      const thrustScale = round(between(random, 0.9, 1.06), 0.01);
      const fuel = round(70 + 0.043 * Math.hypot(x, z) + 0.77 * Math.hypot(drift, crossDrift) + 0.03 * altitude, 1);
      return { start: { altitude, velocity, x, z, drift, crossDrift, fuel }, engine: { thrustScale } };
    },
    describe: (s) =>
      `release at x ${s.start.x} m, z ${s.start.z} m, ${s.start.altitude} m up · ` +
      `drift ${s.start.drift}, ${s.start.crossDrift} m/s · engine ${Math.round(s.engine.thrustScale * 100)}%`,
    briefing: [
      'FLIGHT: The full certification. Forty releases anywhere within a kilometre of the pad, in any direction, drifting any way at up to 25 m/s, between 300 and 800 metres up. Nine in ten on the pad to pass.',
      'You have the attitude-hold autopilot, with pitch and roll. Engines deliver 90 to 106 percent of rated thrust, and fuel is loaded for the distance with a margin that a cautious crossing will use up.',
      'Remember that both leans draw on one engine. If each axis asks for all the lean it wants, the two together can ask for more than the engine has to spare while still holding you up.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad along x'],
      ['sensors.cross', 'metres from the pad along z'],
      ['sensors.drift', 'horizontal m/s along x'],
      ['sensors.crossDrift', 'horizontal m/s along z'],
      ['sensors.pitch', 'degrees of lean toward +x'],
      ['sensors.roll', 'degrees of lean toward +z'],
      ['sensors.yaw', 'degrees turned about its own vertical axis'],
      ['sensors.pitchRate', 'deg/s about the lander\u2019s own pitch axis'],
      ['sensors.rollRate', 'deg/s about the lander\u2019s own roll axis'],
      ['sensors.yawRate', 'deg/s about its vertical axis'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for CERT-D.
// Steers each axis toward the pad with a drift in proportion to the distance.
// Fine from close in. From far out it asks for more speed than it can stop.

function steer(offset, drift) {
  return 0.6 * (-0.15 * offset - drift);
}

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const wantAx = steer(sensors.offset, sensors.drift);
  const wantAz = steer(sensors.cross, sensors.crossDrift);

  const far = Math.hypot(sensors.offset, sensors.cross);
  const slow = Math.hypot(sensors.drift, sensors.crossDrift) < 1.5;
  const wantVelocity = far < 6 && slow
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : 30;
  const lean = (a) => Math.max(-limit, Math.min(limit, (Math.atan2(a, wantAy) * 180) / Math.PI));

  // How much of the thrust is still pointing up, given both leans.
  const tanP = Math.tan((sensors.pitch * Math.PI) / 180);
  const tanR = Math.tan((sensors.roll * Math.PI) / 180);
  const upright = Math.max(0.3, 1 / Math.sqrt(1 + tanP * tanP + tanR * tanR));

  return {
    throttle: (mass * wantAy) / upright / LANDER.maxThrust,
    pitch: lean(wantAx),
    roll: lean(wantAz),
  };
}
`,
  },
  {
    id: 't5-faults',
    code: 'CERT-E',
    name: 'Anything Can Break',
    trial: true,
    scenarios: 40,
    seed: 15000,
    blocksFrom: 'm11-lying',
    start: { altitude: 600, velocity: -15, fuel: 120 },
    sensors: { velocity: true, altitudeNoise: { base: 0.4, perMetre: 0.003 } },
    faults: { events: [] },
    maxTime: 240,
    parTime: 70,
    vary(random) {
      const altitude = round(between(random, 300, 1200), 10);
      const velocity = -round(Math.min(between(random, 0, 30), Math.sqrt(2 * 3 * altitude)), 1);
      const thrustScale = round(between(random, 0.9, 1.06), 0.01);
      const base = round(between(random, 0.3, 1), 0.1);
      const perMetre = round(between(random, 0.002, 0.005), 0.001);
      const impact = Math.sqrt(velocity * velocity + 2 * 1.62 * altitude);
      const fuel = round(60 + 1.1 * impact, 1);

      // One failure per descent, or occasionally none.
      const kind = random();
      const time = round(between(random, 3, 16), 0.5);
      const events = [];
      if (kind < 0.3) events.push({ time, type: 'velocityDead' });
      else if (kind < 0.6) events.push({ time, type: 'velocityStuck' });
      else if (kind < 0.9) events.push({ below: round(between(random, 60, 200), 10), type: 'altimeterDead' });

      return {
        start: { altitude, velocity, fuel },
        engine: { thrustScale },
        sensors: { velocity: true, altitudeNoise: { base, perMetre } },
        faults: { events },
      };
    },
    describe: (s) => {
      const event = s.faults.events[0];
      const failure = !event
        ? 'nothing fails'
        : event.type === 'velocityDead'
          ? `velocity sensor dies at T+${event.time}`
          : event.type === 'velocityStuck'
            ? `velocity sensor sticks at T+${event.time}`
            : `altimeter blinded below ${event.below} m`;
      return `release at ${s.start.altitude} m, ${s.start.velocity} m/s · ${failure} · engine ${Math.round(s.engine.thrustScale * 100)}%`;
    },
    briefing: [
      'FLIGHT: The last certification. Forty straight descents, and on almost every one something fails: the velocity sensor dies, or the velocity sensor sticks, or the engine\u2019s own dust blinds the altimeter for the last stretch of the descent. You are not told which, or when. Nine in ten to pass.',
      'Each failure alone you have beaten. The trouble is that the cure for one is the disease in another. Fly on your altimeter estimate and ignore the velocity sensor, and when the dust comes up you are left predicting the final approach from an engine whose true thrust you do not know. Fly on the velocity sensor, and the stuck one takes you into the ground.',
      'So decide every tick which instruments you believe. A reading that is NaN is out. A velocity that repeats itself exactly is stuck. Whatever is left, use: the velocity sensor to carry your altitude down through the dust, the altimeter to keep your velocity honest when the sensor is gone. Engines vary from 90 to 106 percent, as ever.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, noisy; NaN once blinded'],
      ['sensors.velocity', 'm/s; may read NaN, or stick at one value'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for CERT-E.
// A working LM-10 program: the velocity sensor while it reports a number,
// its own altimeter-based estimate otherwise. One failure covered of three.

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
`,
  },
  {
    id: 't6-worn',
    code: 'CERT-F',
    name: 'Worn Out',
    trial: true,
    scenarios: 40,
    seed: 16000,
    dims: 3,
    blocksFrom: 'm13-east',
    start: { altitude: 400, velocity: -5, x: -300, z: 200, drift: 5, crossDrift: -3, fuel: 165 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    faults: { gyroDrift: { pitch: 0, roll: 0, heading: 0 } },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 300,
    parTime: 90,
    vary(random) {
      const bearing = between(random, 0, 2 * Math.PI);
      const distance = between(random, 150, 600);
      const heading = between(random, 0, 2 * Math.PI);
      const speed = between(random, 0, 15);
      const x = round(distance * Math.cos(bearing), 10);
      const z = round(distance * Math.sin(bearing), 10);
      const drift = round(speed * Math.cos(heading), 1);
      const crossDrift = round(speed * Math.sin(heading), 1);
      const altitude = round(between(random, 300, 700), 10);
      const velocity = -round(between(random, 0, 12), 1);
      const thrustScale = round(between(random, 0.92, 1.06), 0.01);
      const fuel = round(95 + 0.07 * distance + 1.1 * speed + 0.04 * altitude, 1);
      const gyroDrift = {
        pitch: round(between(random, -0.4, 0.4), 0.05),
        roll: round(between(random, -0.4, 0.4), 0.05),
        heading: round(between(random, -2.5, 2.5), 0.1),
      };
      // On about half the landers the altimeter also loses lock when leaning.
      const faults = random() < 0.5 ? { gyroDrift, altimeterMaxTilt: 15 } : { gyroDrift };
      return { start: { altitude, velocity, x, z, drift, crossDrift, fuel }, engine: { thrustScale }, faults };
    },
    describe: (s) =>
      `release at x ${s.start.x} m, z ${s.start.z} m, ${s.start.altitude} m up · gyro drift ` +
      `${s.faults.gyroDrift.pitch.toFixed(2)}, ${s.faults.gyroDrift.roll.toFixed(2)} deg/s · ` +
      `heading drift ${s.faults.gyroDrift.heading.toFixed(1)} deg/s` +
      (s.faults.altimeterMaxTilt ? ' · altimeter loses lock past 15°' : '') +
      ` · engine ${Math.round(s.engine.thrustScale * 100)}%`,
    briefing: [
      'FLIGHT: The last one. A tired lander, forty releases, nine in ten on the pad. Every instrument that tells it which way up it is and which way it faces has started to wander.',
      'On each release the pitch and roll gyros drift at up to 0.4 degrees a second, each its own way, and the heading reference turns at up to 2.5 degrees a second in either direction. You are not told the rates. On about half the landers the altimeter also loses lock when the lander truly leans past 15 degrees, whatever the gyros think. Engines give 92 to 106 percent. Fuel is loaded for a crossing at an ordinary lean: a lander that never leans far enough to lose its altimeter will take too long and run dry.',
      'You have beaten each of these alone. Together they tangle: a lean you did not ask for could be a drifting gyro or a turned heading, and the two need different cures. One way to separate them is to look at changes: a steady error between the true lean and the lean the gyros report is gyro drift, and a change in one that comes out pointing a different way in the other is heading. Another is to estimate both at once: take your current figure for the gyro drift off the reported lean before you compare directions, and let each estimate correct the other.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface; on some landers NaN while truly leaning more than 15 degrees'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad along x'],
      ['sensors.cross', 'metres from the pad along z'],
      ['sensors.drift', 'horizontal m/s along x'],
      ['sensors.crossDrift', 'horizontal m/s along z'],
      ['sensors.pitch', 'degrees of lean toward what the lander believes is +x; drifts'],
      ['sensors.roll', 'degrees of lean toward what the lander believes is +z; drifts'],
      ['sensors.yaw', 'degrees turned about its vertical axis as the gyros see it'],
      ['sensors.pitchRate', 'deg/s about the lander\u2019s own pitch axis'],
      ['sensors.rollRate', 'deg/s about the lander\u2019s own roll axis'],
      ['sensors.yawRate', 'deg/s about its vertical axis'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for CERT-F.
// A working LM-7 program. It believes every instrument it has.

function steer(offset, drift) {
  const far = Math.abs(offset);
  const wantDrift = -Math.sign(offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  return Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - drift)));
}

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const wantAx = steer(sensors.offset, sensors.drift);
  const wantAz = steer(sensors.cross, sensors.crossDrift);

  // Hold 30 m until over the pad and nearly still, then come down.
  const far = Math.hypot(sensors.offset, sensors.cross);
  const slow = Math.hypot(sensors.drift, sensors.crossDrift) < 1.5;
  const wantVelocity = far < 6 && slow
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : 30;
  const lean = (a) => Math.max(-limit, Math.min(limit, (Math.atan2(a, wantAy) * 180) / Math.PI));

  // How much of the thrust is still pointing up, given both leans.
  const tanP = Math.tan((sensors.pitch * Math.PI) / 180);
  const tanR = Math.tan((sensors.roll * Math.PI) / 180);
  const upright = Math.max(0.3, 1 / Math.sqrt(1 + tanP * tanP + tanR * tanR));

  return {
    throttle: (mass * wantAy) / upright / LANDER.maxThrust,
    pitch: lean(wantAx),
    roll: lean(wantAz),
  };
}
`,
  },
  {
    id: 't7-secondhand',
    code: 'CERT-G',
    name: 'Second-Hand News',
    trial: true,
    scenarios: 40,
    seed: 17000,
    blocksFrom: 'm9-lost-lock',
    start: { altitude: 700, velocity: -8, x: -1200, drift: 35, fuel: FUEL_G(1200, 35, 700) },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true, noise: { velocity: 0.5, position: 2.5, drift: 1 }, lag: { radar: 0.5 } },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 300,
    parTime: 90,
    vary(random) {
      const side = random() < 0.5 ? -1 : 1;
      const x = side * round(between(random, 600, 2000), 10);
      // Mostly released flying toward the pad, sometimes fast.
      const drift = -side * round(between(random, -5, 60), 1);
      const altitude = round(between(random, 500, 1000), 10);
      const velocity = -round(between(random, 0, 15), 1);
      const thrustScale = round(between(random, 0.92, 1.06), 0.01);
      const level = between(random, 1, 3);
      const noise = { velocity: round(0.5 * level, 0.1), position: round(2.5 * level, 0.5), drift: round(level, 0.1) };
      const radar = round(between(random, 0.3, 4), 0.05);
      const fuel = FUEL_G(Math.abs(x), Math.abs(drift), altitude);
      return {
        start: { altitude, velocity, x, drift, fuel },
        engine: { thrustScale },
        sensors: { velocity: true, altitudeNoise: null, horizontal: true, noise, lag: { radar } },
      };
    },
    describe: (s) =>
      `release ${Math.abs(s.start.x)} m ${s.start.x < 0 ? 'short of' : 'beyond'} the pad at ${s.start.altitude} m · drift ${s.start.drift} m/s · ` +
      `radar ${s.sensors.lag.radar.toFixed(2)} s late, drift noise ${s.sensors.noise.drift.toFixed(1)} m/s · engine ${Math.round(s.engine.thrustScale * 100)}%`,
    briefing: [
      'FLIGHT: Certification on a lander whose radar is both noisy and late. Forty fast approaches from up to two kilometres out, crossing the surface at up to 60 m/s. Nine in ten on the pad to pass.',
      'Every radar reading, altitude, velocity, offset and drift, is old: by a third of a second on the best landers and by four seconds on the worst. sensors.age tells you which you have. Offset, drift and velocity are noisy as well, some landers three times worse than others. The gyros are clean and prompt. Engines give 92 to 106 percent.',
      'Smoothing will not carry you here: at these speeds a smoothed figure is too far behind to brake by. Predicting from the engine will, but a late reading must be compared with what you believed when it was taken, not with what you believe now. So keep a list of your past beliefs. When a reading arrives, find the belief from sensors.age ago, see how far out it was, and move that belief and every one since, including the present one, by a small share of the difference. A delay written into the program as a fixed number will suit a few landers and wreck the rest.',
      'The Lists drawer in blocks has the pieces for this, but it makes a very large block program. CODE is the easier place to write it.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, as it was sensors.age seconds ago'],
      ['sensors.velocity', 'vertical m/s, NOISY, and sensors.age seconds old'],
      ['sensors.offset', 'metres from the pad centre, NOISY, and sensors.age seconds old'],
      ['sensors.drift', 'horizontal m/s, NOISY, and sensors.age seconds old'],
      ['sensors.age', 'seconds: how old the four radar readings are; differs from lander to lander'],
      ['sensors.pitch', 'degrees from upright, positive leaning toward +x (prompt and clean)'],
      ['sensors.pitchRate', 'degrees per second (prompt and clean)'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for CERT-G.
// A working LM-17 program of the better kind: it keeps its own figures for
// offset, drift, altitude and velocity, steps them forward from the engine
// every tick, and nudges them toward the radar. It lands the first scenario.
// It takes every radar reading to be the present moment.

let est = null;
let lastThrottle = 0;

function guide(sensors, brake, maxLean) {
  const mass = LANDER.dryMass + sensors.fuel;
  const far = Math.abs(sensors.offset);
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(2 * brake * far));
  const wantAx = Math.max(-1.5 * brake, Math.min(1.5 * brake, 0.6 * (wantDrift - sensors.drift)));

  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
  const wantVelocity = overPad
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : maxLean;
  const lean = (Math.atan2(wantAx, wantAy) * 180) / Math.PI;
  const upright = Math.max(0.3, Math.cos((sensors.pitch * Math.PI) / 180));
  return {
    throttle: (mass * wantAy) / upright / LANDER.maxThrust,
    pitch: Math.max(-limit, Math.min(limit, lean)),
  };
}

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  if (est === null) {
    est = { x: sensors.offset, d: sensors.drift, h: sensors.altitude, v: sensors.velocity };
  } else {
    // Predict from the engine...
    const push = (lastThrottle * LANDER.maxThrust) / mass;
    const lean = (sensors.pitch * Math.PI) / 180;
    est.d += push * Math.sin(lean) * DT;
    est.x += est.d * DT;
    est.v += (push * Math.cos(lean) - GRAVITY) * DT;
    est.h += est.v * DT;
    // ...and nudge toward the radar.
    est.x += 0.02 * (sensors.offset - est.x);
    est.d += 0.02 * (sensors.drift - est.d);
    est.h += 0.2 * (sensors.altitude - est.h);
    est.v += 0.05 * (sensors.velocity - est.v);
  }

  const want = guide({ ...sensors, offset: est.x, drift: est.d, altitude: est.h, velocity: est.v }, 1.4, 55);
  lastThrottle = Math.min(1, Math.max(0, want.throttle));
  return want;
}
`,
  },
];

/**
 * The scenarios of a trial, as missions the simulation can fly. Scenario 1
 * is always the nominal case shown before launch; the rest are drawn from
 * the trial's seeded generator.
 */
export function expandTrial(trial) {
  const random = mulberry32(trial.seed);
  const scenarios = [];
  for (let i = 0; i < trial.scenarios; i++) {
    const varied = i === 0 ? { start: trial.start, engine: { thrustScale: 1 } } : trial.vary(random);
    scenarios.push({
      ...trial,
      seed: trial.seed + i,
      start: varied.start,
      engine: varied.engine,
      sensors: varied.sensors ?? trial.sensors,
      faults: varied.faults ?? trial.faults,
      scenarioNumber: i + 1,
    });
  }
  return scenarios;
}

/** Fly every scenario of a trial with one program. */
export function flyTrial(trial, source, compileAndFly, runFlight) {
  const runs = [];
  for (const scenario of expandTrial(trial)) {
    const result = compileAndFly(source, scenario, runFlight);
    if (result.compileError) return { compileError: result.compileError };
    runs.push({
      // Plain data only, so it can be posted from the worker.
      scenario: {
        number: scenario.scenarioNumber,
        start: scenario.start,
        engine: scenario.engine,
        sensors: scenario.sensors,
        faults: scenario.faults,
      },
      tape: result.tape,
      outcome: result.outcome,
    });
  }
  return { runs, summary: summarise(trial, runs) };
}

export function summarise(trial, runs) {
  const landed = runs.filter((run) => run.outcome.status === 'landed').length;
  const needed = Math.ceil(trial.scenarios * CERTIFY_FRACTION);
  return { landed, total: runs.length, needed, certified: landed >= needed };
}
