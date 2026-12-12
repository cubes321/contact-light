// Mission definitions. Each mission fixes the lander's starting state, the
// sensors fitted, and a starter program that fails in an instructive way.

import { TRIALS } from './trials.js';
import { TRAINING } from './training.js';

export const MISSIONS = [
  {
    id: 'm1-hover',
    code: 'LM-1',
    name: 'Down From The Hover',
    seed: 1001,
    start: { altitude: 100, velocity: 0, fuel: 200 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 180,
    parTime: 40,
    briefing: [
      'FLIGHT: Good morning. The lander is holding at 100 metres over the pad and the tanks are generous. All you have to do is put it down at 2 m/s or slower.',
      'Your program is one function, tick(sensors). The guidance computer calls it 20 times a second and sets the engine to whatever throttle you return, from 0 (off) to 1 (full).',
      'The program in the computer right now waits until the last moment and then slams the engine on. Launch it and read the tapes. Then ask yourself: what if throttle depended on how fast we are falling, instead of being all or nothing?',
      'New to this? The five TR tabs before this one are short training drills on building with blocks. The GUIDE button beside LAUNCH opens a primer on the blocks, and another on JavaScript.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'm/s, negative when descending'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-1.
// tick() is called 20 times a second. Return the throttle you want (0 to 1).

function tick(sensors) {
  // First attempt: fall freely, then brake hard near the ground.
  if (sensors.altitude < 15) {
    return { throttle: 1 };
  }
  return { throttle: 0 };
}
`,
  },
  {
    id: 'm2-fuel',
    code: 'LM-2',
    name: 'Bingo Fuel',
    seed: 2002,
    start: { altitude: 1500, velocity: -40, fuel: 85 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 240,
    parTime: 60,
    briefing: [
      'FLIGHT: Same lander, different day. You are released at 1500 metres, already falling at 40 m/s, with 85 kg of propellant. That is not much.',
      'Every second the engine spends holding you up against gravity is fuel that slows nothing down. A gentle descent all the way from the top will run the tanks dry long before the surface.',
      'The cheapest landing falls freely for as long as it dares and then brakes hard and late. To time that burn you need to know how hard you can brake: LANDER.maxThrust divided by your current mass, minus GRAVITY. And remember v² = 2·a·d.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'm/s, negative when descending'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-2.
// This is a careful, steady descent. It is safe, and far too thirsty.

function tick(sensors) {
  const targetVelocity = -3; // m/s, hold a slow descent
  const error = targetVelocity - sensors.velocity;
  return { throttle: 0.25 + 0.5 * error };
}
`,
  },
  {
    id: 'm3-noise',
    code: 'LM-3',
    name: 'Static On The Line',
    seed: 3003,
    start: { altitude: 250, velocity: -8, fuel: 90 },
    sensors: { velocity: false, altitudeNoise: { base: 0.6, perMetre: 0.004 } },
    maxTime: 240,
    parTime: 60,
    briefing: [
      'FLIGHT: Bad news from the pad. The velocity sensor failed checkout and was pulled, and the radar altimeter is noisy: every reading is off by a random amount, typically around a metre.',
      'You can still estimate velocity from how altitude changes between ticks. Try it, then look at the velocity tape: the line is the truth and the dots are what you get from the altimeter that way. Dividing a noisy difference by a twentieth of a second turns one metre of noise into tens of metres per second.',
      'Two ideas help. Smooth what you measure, blending each new reading into a running estimate. Better still, predict: you know your own throttle, your mass and gravity, so you can work out how velocity should have changed and use the altimeter only to correct the drift.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, NOISY'],
      ['sensors.velocity', 'not fitted on this flight'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-3.
// No velocity sensor, so estimate it from the change in altitude.
// Variables declared out here keep their value between ticks.

let lastAltitude = null;

function tick(sensors) {
  let velocity = 0;
  if (lastAltitude !== null) {
    velocity = (sensors.altitude - lastAltitude) / DT;
  }
  lastAltitude = sensors.altitude;

  // Descend faster when high, slower when low.
  const targetVelocity = -(1 + 0.15 * sensors.altitude);
  const error = targetVelocity - velocity;
  return { throttle: 0.25 + 0.5 * error };
}
`,
  },
  {
    id: 'm4-sideways',
    code: 'LM-4',
    name: 'Sideways',
    seed: 4004,
    start: { altitude: 300, velocity: -3, x: -400, drift: 0, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: New hardware today. The lander can now lean, and it has to: the pad is 400 metres off to one side. Land inside the ring, upright, with almost no sideways speed.',
      'There is one engine and it pushes along the lander\u2019s own axis. Lean toward the pad and part of the thrust pushes you sideways. An attitude-hold autopilot does the leaning: return a pitch in degrees along with your throttle and it will turn the lander to that angle, positive toward +x.',
      'Two things will catch you out. Lean, and less of the thrust is holding you up, so you sink unless you add throttle. And whatever sideways speed you build, you have to take off again by leaning the other way before you arrive. Try deciding what drift you want from how far away you are, then choosing a lean from the drift you still need to gain or lose.',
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
    starterCode: `// Flight program for LM-4.
// This descends gently and lands softly... 400 metres from the pad.
// Return a pitch (degrees) as well as a throttle to steer.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;

  const targetVelocity = -(0.5 + 0.1 * sensors.altitude);
  const push = (0.8 * mass * (targetVelocity - sensors.velocity)) / LANDER.maxThrust;

  return { throttle: hover + push, pitch: 0 };
}
`,
  },
  {
    id: 'm5-hot',
    code: 'LM-5',
    name: 'Coming In Hot',
    seed: 5005,
    start: { altitude: 1000, velocity: -15, x: -2400, drift: 70, fuel: 190 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 80,
    briefing: [
      'FLIGHT: This is how a real descent begins. You are 2.4 kilometres short of the pad, a kilometre up, and crossing the surface at 70 m/s. Nearly all of the job is getting rid of that sideways speed, and the fuel load assumes you do it efficiently.',
      'Dawdling is what costs fuel: gravity takes 1.62 m/s from you every second you are airborne, so a short, hard braking burn beats a long gentle one. Brake too early and you stop short and have to creep the rest of the way. Brake too late and you sail over the pad.',
      'You met the timing question on LM-2. At a steady deceleration a, the speed you can still shed in distance d is the square root of 2\u00b7a\u00b7d. Here it applies sideways as well as downward. The autopilot will lean as far as 75 degrees.',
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
    starterCode: `// Flight program for LM-5.
// This leans against the drift to slow down, and holds a gentle descent.
// It takes no notice of where the pad is.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;

  // Lean away from the direction of travel, up to 20 degrees.
  const pitch = Math.max(-20, Math.min(20, -1.5 * sensors.drift));

  const targetVelocity = -(0.5 + 0.1 * sensors.altitude);
  const push = (0.8 * mass * (targetVelocity - sensors.velocity)) / LANDER.maxThrust;

  return { throttle: hover + push, pitch: pitch };
}
`,
  },
  {
    id: 'm6-rcs',
    code: 'LM-6',
    name: 'Hands On The Thrusters',
    seed: 6006,
    start: { altitude: 400, velocity: -4, x: -150, drift: 0, pitch: 30, pitchRate: 15, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'rcs',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: The attitude-hold autopilot is out, and separation was rough: you are leaning 30 degrees and still rotating. You have the attitude thrusters directly. Return rcs between -1 and 1 and they will speed the rotation up or slow it down, at up to 20 degrees per second, per second.',
      'Notice what that means. The thrusters do not set your angle, and they do not set how fast you turn. They change how fast you turn. Push toward upright in proportion to how far you are leaning and you will arrive at upright still rotating, swing through, and come back the other way, for ever.',
      'The cure is to push against the rotation itself as well. Use sensors.pitchRate: command a turn toward the angle you want, minus a term that opposes the rate. Once the lander goes where you point it, everything from LM-4 applies. The pad is 150 metres away.',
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
    starterCode: `// Flight program for LM-6.
// No autopilot: rcs (-1 to 1) fires the attitude thrusters directly.
// This tries to stay upright by pushing against the lean. Watch the pitch tape.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;

  const wantPitch = 0;
  const rcs = 0.1 * (wantPitch - sensors.pitch);

  const targetVelocity = -(0.5 + 0.1 * sensors.altitude);
  const push = (0.8 * mass * (targetVelocity - sensors.velocity)) / LANDER.maxThrust;

  return { throttle: hover + push, rcs: rcs };
}
`,
  },
  {
    id: 'm7-two-axes',
    code: 'LM-7',
    name: 'Two Axes',
    seed: 7007,
    dims: 3,
    start: { altitude: 300, velocity: -3, x: -300, z: 250, drift: 0, crossDrift: 0, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: Until now the pad has always been dead ahead or dead behind. Today it is 300 metres off along x and 250 off along z, and the surface has stopped being a line.',
      'The autopilot now takes two leans: pitch toward +x, as before, and roll toward +z. There are matching sensors for the second direction: cross is your distance from the pad along z, and crossDrift your speed along it.',
      'The good news is that the two directions do not interfere. Whatever you worked out to close the distance along x works along z as well, with cross, crossDrift and roll in place of offset, drift and pitch. The one thing they share is the engine: leaning either way takes thrust away from holding you up, and leaning both ways takes more.',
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
    starterCode: `// Flight program for LM-7.
// A working program for the last kind of mission: it closes the distance
// along x by leaning in pitch, and lands. It knows nothing about z.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  // The fastest drift we can still stop in the distance left.
  const far = Math.abs(sensors.offset);
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  const wantAx = Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - sensors.drift)));

  // Hold 30 m until over the pad, then come down.
  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
  const wantVelocity = overPad
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : 30;
  const lean = (Math.atan2(wantAx, wantAy) * 180) / Math.PI;
  const pitch = Math.max(-limit, Math.min(limit, lean));

  const upright = Math.max(0.3, Math.cos((sensors.pitch * Math.PI) / 180));
  return { throttle: (mass * wantAy) / upright / LANDER.maxThrust, pitch: pitch, roll: 0 };
}
`,
  },
  {
    id: 'm8-tumble',
    code: 'LM-8',
    name: 'Tumbling',
    seed: 8008,
    dims: 3,
    start: {
      altitude: 450, velocity: -4, x: -120, z: 90, drift: 0, crossDrift: 0,
      pitch: 25, roll: -20, yaw: 30, pitchRate: 10, rollRate: -8, yawRate: 14, fuel: 160,
    },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    attitude: 'rcs',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: No autopilot, and a bad separation: you are leaning two ways at once and turning about all three axes. You have three sets of thrusters, rcs for pitch, rcsRoll for roll and rcsYaw for yaw, each from -1 to 1.',
      'Here is the catch. The thrusters are bolted to the lander, so they turn it about its own axes, and the lander is spinning in yaw. When it has turned a quarter of the way round, the thrusters you call "pitch" lean it along z, not x. A program that pushes the pitch thrusters against the pitch angle works at first, then pushes in the wrong direction, then makes things worse.',
      'There are two ways out. Stop the yaw spin and bring yaw back to zero, and the lander\u2019s axes line up with the world\u2019s again, so everything you know applies. Or leave yaw alone and do the trigonometry: use sensors.yaw to work out how much of each lean error belongs to each set of thrusters. Either way, damp every axis with its rate, as on LM-6. The pad is 150 metres away.',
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
    starterCode: `// Flight program for LM-8.
// Three thrusters: rcs (pitch), rcsRoll and rcsYaw, each -1 to 1.
// This rights the lander in pitch and roll, with damping, and leaves the
// yaw spin alone. Watch the pitch tape as the lander turns.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;

  const rcs = (4 * (0 - sensors.pitch) - 4 * sensors.pitchRate) / LANDER.maxPitchAccel;
  const rcsRoll = (4 * (0 - sensors.roll) - 4 * sensors.rollRate) / LANDER.maxPitchAccel;

  const targetVelocity = -(0.5 + 0.1 * sensors.altitude);
  const push = (0.8 * mass * (targetVelocity - sensors.velocity)) / LANDER.maxThrust;

  return { throttle: hover + push, rcs: rcs, rcsRoll: rcsRoll, rcsYaw: 0 };
}
`,
  },
  {
    id: 'm9-lost-lock',
    code: 'LM-9',
    name: 'Lost Lock',
    seed: 9009,
    start: { altitude: 300, velocity: -3, x: -400, drift: 0, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    faults: { altimeterMaxTilt: 12 },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: From here on, things break. This is LM-4 again, 400 metres to cross, with one difference: the radar altimeter looks straight down along the lander\u2019s axis, and when you lean more than 12 degrees it loses the ground.',
      'A sensor with nothing to report reads NaN, "not a number". NaN is contagious: add to it, multiply it, compare it, and the answer is NaN or false. So one bad reading turns your throttle into NaN and the engine shuts off. Test for it first with Number.isNaN(sensors.altitude).',
      'While the altimeter is out you still know how fast you are climbing or sinking, so you can keep your own running figure for altitude: take the last good reading and add velocity times DT every tick. That is dead reckoning. When lock comes back, take the real reading again. (You could also simply never lean past 12 degrees. It works, slowly, and it costs fuel you will not always have.)',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface; NaN while leaning more than 12 degrees'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad centre; negative means the pad is toward +x'],
      ['sensors.drift', 'horizontal m/s, positive toward +x'],
      ['sensors.pitch', 'degrees from upright, positive leaning toward +x'],
      ['sensors.pitchRate', 'degrees per second'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-9.
// A working LM-4 program. It trusts the altimeter completely.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  const far = Math.abs(sensors.offset);
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  const wantAx = Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - sensors.drift)));

  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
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
    id: 'm10-sensor-out',
    code: 'LM-10',
    name: 'Sensor Out',
    seed: 10010,
    start: { altitude: 600, velocity: -15, fuel: 120 },
    sensors: { velocity: true, altitudeNoise: { base: 0.4, perMetre: 0.003 } },
    faults: { events: [{ time: 9, type: 'velocityDead' }] },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: A straight descent from 600 metres. The velocity sensor on this lander has a history. Nine seconds after release it will fail, and read NaN for the rest of the flight.',
      'The altimeter keeps working, with a little noise on it. You have been here before, on LM-3: with no velocity sensor, you estimate velocity yourself, by predicting from your own throttle and correcting gently from the altimeter.',
      'The difference is that for nine seconds you do have a velocity sensor, and it is exact. Use it while it lasts, and make sure your own estimate is already running and already right at the moment it goes.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, slightly noisy'],
      ['sensors.velocity', 'm/s, negative when descending; NaN after it fails'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-10.
// Slows down as it nears the ground. It relies on the velocity sensor.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const target = -(1 + 0.06 * sensors.altitude);
  const accel = GRAVITY + 0.8 * (target - sensors.velocity);
  return { throttle: (mass * accel) / LANDER.maxThrust };
}
`,
  },
  {
    id: 'm11-lying',
    code: 'LM-11',
    name: 'A Sensor Is Lying',
    seed: 11011,
    start: { altitude: 600, velocity: -15, fuel: 120 },
    sensors: { velocity: true, altitudeNoise: { base: 0.4, perMetre: 0.003 } },
    faults: { events: [{ time: 7, type: 'velocityStuck' }] },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: The same descent, and a worse failure. Seven seconds in, the velocity sensor sticks. It does not read NaN. It goes on reporting the last speed it measured, as steady and plausible as before, for the rest of the flight.',
      'A program that checks for NaN and otherwise believes the sensor will believe this one. It will think it is falling at a constant speed no matter what the engine does, and it will keep adding throttle to fix a speed that never changes.',
      'You need a second opinion. The altimeter is still honest, so your own estimate from LM-10 can be the judge: if the sensor and the estimate disagree by several metres per second for more than a moment, stop trusting the sensor. There is also a cheap tell. A lander in flight is always accelerating a little, so a healthy velocity sensor never gives exactly the same reading twice running. (Or trust it never, and fly the whole way on your own estimate. That lands here. It will not be enough for certification.)',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, slightly noisy'],
      ['sensors.velocity', 'm/s, negative when descending; sticks at one value part-way down'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-11.
// A working LM-10 program: it uses the velocity sensor while the sensor
// reports a number, and its own estimate once the sensor reads NaN.

let h = null;
let v = 0;
let lastThrottle = 0;

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  // Own estimate: predict from the engine, correct from the altimeter.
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
    id: 'm12-slow-lie',
    code: 'LM-12',
    name: 'The Slow Lie',
    seed: 12012,
    blocksFrom: 'm9-lost-lock',
    start: { altitude: 300, velocity: -3, x: -400, drift: 0, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    faults: { gyroDrift: { pitch: 0.35 } },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: The gyros on this lander drift. Every second, the pitch they report creeps a little further from the truth, at a steady rate nobody has measured. A minute into the flight, a lander that believes it is standing upright is leaning badly.',
      'The autopilot is fooled too, because it flies by the same gyros: ask it for zero pitch and it will hold what the gyros call zero. So nothing you can read from sensors.pitch will show the error, and sensors.pitchRate comes from the same gyros and carries the same lie. Watch what the program in the computer does: it reaches the pad and cannot settle over it. It hangs a few metres short, leaning into a push it cannot see, and as the lean grows it is carried off across the surface until the tanks run dry.',
      'But the lander cannot lie about how it moves. The engine pushes along its true axis, so the way your speed changes from one tick to the next shows where that axis really points: the sideways acceleration divided by the upward one (vertical acceleration plus GRAVITY) is the tangent of the true lean. Compare that with what the gyros say, smooth the difference, and you have the drift. Add it to the pitch you command as the very last step, after any limit you put on the lean; and anywhere your program uses sensors.pitch, take the drift off first. (You could instead find the rate by trial and error on this one lander and write it into your program. Certification will hand you a different lander every time.)',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad centre; negative means the pad is toward +x'],
      ['sensors.drift', 'horizontal m/s, positive toward +x'],
      ['sensors.pitch', 'degrees from upright AS THE GYROS SEE IT; drifts steadily'],
      ['sensors.pitchRate', 'degrees per second, from the same drifting gyros'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-12.
// A working LM-4 program. It believes the gyros.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  const far = Math.abs(sensors.offset);
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  const wantAx = Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - sensors.drift)));

  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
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
    id: 'm13-east',
    code: 'LM-13',
    name: 'Which Way Is East',
    seed: 13013,
    dims: 3,
    start: { altitude: 300, velocity: -3, x: -300, z: 250, drift: 0, crossDrift: 0, fuel: 170 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    faults: { gyroDrift: { heading: 2 } },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: A different drift, and one that only exists in three dimensions. The lean gyros are fine. It is the heading reference that wanders, steadily, so the lander\u2019s idea of which way is +x slowly turns like the hand of a clock.',
      'The autopilot leans the way it thinks you asked. Before long, ask for a lean toward +x and you get a lean well off to one side. Your steering still roughly works for a while, in a widening spiral, and then it stops working: past a quarter turn, every correction pushes the wrong way. sensors.yaw will go on reading zero throughout, and sensors.yawRate with it.',
      'Again the motion tells the truth. Work out the true lean in x and in z from how drift and crossDrift change, as on LM-12. The gyros report a lean as well, in pitch and roll, and on this lander they report its size correctly: only its direction is wrong. The angle between the direction the gyros give and the direction the lander is really leaning is how far the heading has turned. Turn every command back by that angle before you send it. (Measure it only while the lander is leaning enough to have a direction.)',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad along x'],
      ['sensors.cross', 'metres from the pad along z'],
      ['sensors.drift', 'horizontal m/s along x'],
      ['sensors.crossDrift', 'horizontal m/s along z'],
      ['sensors.pitch', 'degrees of lean toward what the lander believes is +x'],
      ['sensors.roll', 'degrees of lean toward what the lander believes is +z'],
      ['sensors.yaw', 'degrees turned about its vertical axis AS THE GYROS SEE IT; reads 0 while the truth wanders'],
      ['sensors.pitchRate', 'deg/s about the lander\u2019s own pitch axis'],
      ['sensors.rollRate', 'deg/s about the lander\u2019s own roll axis'],
      ['sensors.yawRate', 'deg/s about its vertical axis'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-13.
// A working LM-7 program: it steers both axes and lands on the pad.
// It believes the lander knows which way is +x.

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
    id: 'm14-no-yaw',
    code: 'LM-14',
    name: 'No Yaw Thrusters',
    seed: 14014,
    dims: 3,
    blocksFrom: 'm8-tumble',
    start: {
      altitude: 450, velocity: -4, x: -120, z: 90, drift: 0, crossDrift: 0,
      pitch: 25, roll: -20, yaw: 30, pitchRate: 10, rollRate: -8, yawRate: 14, fuel: 160,
    },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true },
    faults: { deadThrusters: ['yaw'] },
    attitude: 'rcs',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: The tumbling separation from LM-8, with one more thing wrong: the yaw thrusters are dead. Whatever you send to rcsYaw, nothing happens. The lander is turning about its vertical axis at 14 degrees a second, and it will go on doing so all the way to the ground.',
      'On LM-8 there was an easy way out: stop the spin, bring yaw to zero, and the lander\u2019s axes line up with the world\u2019s. That way is closed. The thrusters you call pitch and roll will point somewhere new every tick.',
      'So do the trigonometry. You want a certain correction to the lean toward +x and a certain correction toward +z. With the lander turned by yaw, the pitch thrusters get the first times cos(yaw) plus the second times sin(yaw), and the roll thrusters get the second times cos(yaw) minus the first times sin(yaw). The gyros here are honest, so sensors.yaw is the angle to use. A spinning touchdown is allowed.',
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
    starterCode: `// Flight program for LM-14.
// A working LM-8 program, the easy way: stop the yaw spin, hold yaw at
// zero, then treat pitch and roll as if the lander faced +x.

function steer(offset, drift) {
  const far = Math.abs(offset);
  const wantDrift = -Math.sign(offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  return Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - drift)));
}

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const amax = LANDER.maxPitchAccel;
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

  const tanP = Math.tan((sensors.pitch * Math.PI) / 180);
  const tanR = Math.tan((sensors.roll * Math.PI) / 180);
  const upright = Math.max(0.3, 1 / Math.sqrt(1 + tanP * tanP + tanR * tanR));

  return {
    throttle: (mass * wantAy) / upright / LANDER.maxThrust,
    rcs: (4 * (lean(wantAx) - sensors.pitch) - 4 * sensors.pitchRate) / amax,
    rcsRoll: (4 * (lean(wantAz) - sensors.roll) - 4 * sensors.rollRate) / amax,
    rcsYaw: (2 * (0 - sensors.yaw) - 3 * sensors.yawRate) / amax,
  };
}
`,
  },
  {
    id: 'm15-old-news',
    code: 'LM-15',
    name: 'Old News',
    seed: 15015,
    start: { altitude: 1500, velocity: -40, fuel: 85 },
    engine: { thrustScale: 1.04 },
    sensors: { velocity: true, altitudeNoise: null, lag: { radar: 2 } },
    maxTime: 240,
    parTime: 60,
    briefing: [
      'FLIGHT: The radar on this lander is slow. It takes two seconds to work out each reading, so the altitude and velocity your program is given describe the lander as it was two seconds ago. sensors.age tells you how old they are. The clock and the fuel gauge are never late.',
      'This is the LM-2 descent again, with the same thin fuel load, and the program in the computer is a working LM-2 burn. Launch it and look at the tapes: the line is the truth and the dots are what the program was told. Falling at 60 m/s, a reading that is two seconds old is 120 metres out of date. The burn starts late, and the program is still correcting for where it used to be when it reaches the ground.',
      'Going gently is no cure, because there is no fuel for it. But you know something the radar does not: what your own engine has been doing since the reading was taken. Keep a list of the throttle you returned on every tick. Then start from the old reading and step it forward through the last sensors.age / DT entries of that list: on each step velocity changes by (throttle \u00d7 LANDER.maxThrust / mass \u2212 GRAVITY) \u00d7 DT, and altitude by velocity \u00d7 DT. What comes out is where you are now. Fly on that. (Why not ignore the radar altogether and reckon everything from the moment of release? Because this engine runs a few percent off its rated thrust, as engines do. Over two seconds that error is nothing. Over the whole descent it is a crash.)',
      'In blocks, the Lists drawer has what you need. On the first tick, set a variable to an empty list. Every tick, add the throttle you are about to command to the end of it. The block "for each \u2026 of the last \u2026 items" then walks through the newest entries, oldest first.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface, AS IT WAS sensors.age seconds ago'],
      ['sensors.velocity', 'm/s, negative when descending, as it was sensors.age seconds ago'],
      ['sensors.age', 'seconds: how old the altitude and velocity readings are'],
      ['sensors.fuel', 'kg of propellant left (never late)'],
      ['sensors.time', 'seconds since release (never late)'],
    ],
    starterCode: `// Flight program for LM-15.
// A working LM-2 program: fall freely, then brake late. It takes every
// reading to be the present moment.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const brake = 0.85 * (LANDER.maxThrust / mass - GRAVITY);

  // The fastest we may be falling at this height and still stop in time.
  const height = Math.max(sensors.altitude - 3, 0);
  const target = -Math.sqrt(0.64 + 2 * brake * height);
  const error = target - sensors.velocity;
  if (error < -3) return { throttle: 0 };

  const accel = (sensors.velocity < -2 ? brake : 0) + 2 * error;
  return { throttle: (mass * (GRAVITY + accel)) / LANDER.maxThrust };
}
`,
  },
  {
    id: 'm16-tail',
    code: 'LM-16',
    name: 'Chasing Your Tail',
    seed: 16016,
    start: { altitude: 400, velocity: -4, x: -150, drift: 0, pitch: 30, pitchRate: 15, fuel: 150 },
    engine: { rcsScale: 0.9 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true, lag: { gyros: 1 } },
    attitude: 'rcs',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: LM-6 again, thrusters in your hands and a rough separation, but this time it is the gyro package that is slow. The pitch and pitch rate you are given are one second old. sensors.gyroAge says so. The radar is prompt today.',
      'A delay does something to a control loop that noise never does. Your program sees a lean and pushes against it. A second later it is still seeing that lean, though the lander has long since come upright, so it goes on pushing, and by the time the gyros report upright the lander is leaning the other way and turning fast. Every correction arrives late and too large. Turning the gains down only slows the same dance, and there is not much room: gentle enough to be stable is too gentle to catch the tumble.',
      'The cure is the one from LM-15. You know every thruster command you have sent since the reading was taken, and you know what thrusters do: each tick the rate changes by rcs \u00d7 LANDER.maxPitchAccel \u00d7 DT and the angle by rate \u00d7 DT. Keep a list of your rcs commands, step the old reading forward through the last sensors.gyroAge / DT of them, and steer by the result. (The thrusters are not exactly as rated either, so reckoning the whole flight from release will not do; a second\u2019s worth is fine.)',
      'In blocks, the Lists drawer has what you need: an empty list set on the first tick, your rcs command added to it every tick, and "for each \u2026 of the last \u2026 items" to walk through the newest entries, oldest first.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'vertical m/s, negative when descending'],
      ['sensors.offset', 'metres from the pad centre; negative means the pad is toward +x'],
      ['sensors.drift', 'horizontal m/s, positive toward +x'],
      ['sensors.pitch', 'degrees from upright, AS IT WAS sensors.gyroAge seconds ago'],
      ['sensors.pitchRate', 'degrees per second, as it was sensors.gyroAge seconds ago'],
      ['sensors.gyroAge', 'seconds: how old the pitch and pitchRate readings are'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-16.
// A working LM-6 program: steer toward the pad, and turn the lander to the
// wanted pitch with the thrusters, damped by the pitch rate. It takes the
// gyro readings to be the present moment.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  const far = Math.abs(sensors.offset);
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  const wantAx = Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - sensors.drift)));

  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
  const wantVelocity = overPad
    ? -(0.5 + 0.12 * sensors.altitude)
    : Math.min(2, 0.12 * (30 - sensors.altitude));
  const wantAy = Math.max(0.8, GRAVITY + 0.8 * (wantVelocity - sensors.velocity));

  const limit = sensors.altitude < 4 ? 4 : 30;
  const lean = (Math.atan2(wantAx, wantAy) * 180) / Math.PI;
  const pitch = Math.max(-limit, Math.min(limit, lean));

  const upright = Math.max(0.3, Math.cos((sensors.pitch * Math.PI) / 180));
  const throttle = (mass * wantAy) / upright / LANDER.maxThrust;

  const rcs = (4 * (pitch - sensors.pitch) - 4 * sensors.pitchRate) / LANDER.maxPitchAccel;
  return { throttle: throttle, rcs: rcs };
}
`,
  },
  {
    id: 'm17-needles',
    code: 'LM-17',
    name: 'Every Needle Shakes',
    seed: 17017,
    blocksFrom: 'm9-lost-lock',
    start: { altitude: 300, velocity: -3, x: -400, drift: 0, fuel: 150 },
    sensors: { velocity: true, altitudeNoise: null, horizontal: true, noise: { velocity: 0.7, position: 6.5, drift: 2.5 } },
    attitude: 'hold',
    pad: { radius: 9 },
    maxTime: 240,
    parTime: 70,
    briefing: [
      'FLIGHT: On LM-3 one instrument was noisy. On this lander the whole radar is: drift is off by two or three metres a second on every reading, offset by six or seven metres, vertical velocity by rather less. The altimeter and the gyros are clean. It is the LM-4 crossing, 400 metres to the pad.',
      'The program in the computer is a working LM-4 program, and it believes every reading. Its lean is set from the drift it is told, so the lean shakes with the noise, and so does everything downstream. It gets to the pad, and then cannot make up its mind: it will only come down when the readings say it is over the pad and nearly still, and the readings never say so for long. It dithers overhead until the tanks are dry.',
      'You have two tools from LM-3, and both work sideways. Smooth each reading into a running figure, and steer by the figure. Or predict: the engine pushes the lander sideways by (throttle \u00d7 LANDER.maxThrust / mass) \u00d7 the sine of the pitch, so you can step your own drift and offset forward every tick and use the radar only to nudge them. Smoothing is enough here. Remember what it costs, though: a smoothed figure is always a little behind, and the faster things are changing the further behind it is. (There is a lazier way, too: loosen the program\u2019s rules for when it may come down, and let the lander\u2019s own weight do the smoothing. It usually lands here. At certification speeds it never does.)',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'vertical m/s, NOISY'],
      ['sensors.offset', 'metres from the pad centre, NOISY'],
      ['sensors.drift', 'horizontal m/s, NOISY'],
      ['sensors.pitch', 'degrees from upright, positive leaning toward +x'],
      ['sensors.pitchRate', 'degrees per second'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for LM-17.
// A working LM-4 program. It believes every reading it is given.

function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;

  const far = Math.abs(sensors.offset);
  const wantDrift = -Math.sign(sensors.offset) * Math.min(0.15 * far, Math.sqrt(1.2 * far));
  const wantAx = Math.max(-0.9, Math.min(0.9, 0.6 * (wantDrift - sensors.drift)));

  const overPad = far < 6 && Math.abs(sensors.drift) < 1.5;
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
];

/** Look up a mission, a certification trial or a training drill by id. */
export function missionById(id) {
  const known = [...MISSIONS, ...TRIALS, ...TRAINING];
  return known.find((m) => m.id === id) ?? MISSIONS[0];
}
