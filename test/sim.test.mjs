import test from 'node:test';
import assert from 'node:assert/strict';

import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { MISSIONS, missionById } from '../src/sim/missions.js';
import { SOLUTIONS, SMOOTHING_ONLY, NAN_CHECK_ONLY } from './solutions.mjs';

const fly = (source, missionId) => compileAndFly(source, missionById(missionId), runFlight);

const summary = ({ outcome }) =>
  `${outcome.status} at ${outcome.impactSpeed.toFixed(2)} m/s, t=${outcome.time.toFixed(1)} s, ` +
  `fuel ${outcome.fuelLeft.toFixed(1)} kg, offset ${outcome.offset.toFixed(1)} m, ` +
  `drift ${outcome.drift.toFixed(2)}, tilt ${outcome.tilt.toFixed(1)}, score ${outcome.score}`;

for (const mission of MISSIONS) {
  test(`${mission.code}: reference program lands`, () => {
    const result = fly(SOLUTIONS[mission.id], mission.id);
    console.log(`  ${mission.code} reference: ${summary(result)}`);
    assert.equal(result.outcome.status, 'landed', summary(result));
    assert.equal(result.outcome.fault, null);
    assert.equal(result.outcome.warnings.length, 0);
  });

  test(`${mission.code}: starter program does not land`, () => {
    const result = fly(mission.starterCode, mission.id);
    console.log(`  ${mission.code} starter: ${summary(result)}`);
    assert.notEqual(result.outcome.status, 'landed', summary(result));
    assert.equal(result.outcome.fault, null, 'starter code should fail by flying badly, not by throwing');
  });

  test(`${mission.code}: same program gives an identical tape twice`, () => {
    const a = fly(SOLUTIONS[mission.id], mission.id);
    const b = fly(SOLUTIONS[mission.id], mission.id);
    assert.deepEqual(a.outcome, b.outcome);
    assert.deepEqual(a.tape, b.tape);
  });
}

test('missions are distinct: the LM-1 answer fails LM-2 and LM-3', () => {
  for (const id of ['m2-fuel', 'm3-noise']) {
    const result = fly(SOLUTIONS['m1-hover'], id);
    console.log(`  LM-1 answer on ${id}: ${summary(result)}`);
    assert.notEqual(result.outcome.status, 'landed', summary(result));
  }
});

test('tilt missions are distinct', () => {
  // The cautious LM-4 answer cannot stop in time or afford LM-5.
  const hot = fly(SOLUTIONS['m4-sideways'], 'm5-hot');
  console.log(`  LM-4 answer on LM-5: ${summary(hot)}`);
  assert.notEqual(hot.outcome.status, 'landed', summary(hot));
  // An autopilot pitch command does nothing when only thrusters are fitted.
  const rcs = fly(SOLUTIONS['m4-sideways'], 'm6-rcs');
  console.log(`  LM-4 answer on LM-6: ${summary(rcs)}`);
  assert.notEqual(rcs.outcome.status, 'landed', summary(rcs));
});

test('the attitude-hold autopilot makes a large turn without overshooting', () => {
  // Hold altitude roughly and swing from +60 to -60 degrees.
  const source = `function tick(s) { return { throttle: 0.4, pitch: s.time < 6 ? 60 : -60 }; }`;
  const { tape } = fly(source, 'm5-hot');
  let max = -Infinity;
  let min = Infinity;
  for (let i = 0; i < tape.length; i++) {
    max = Math.max(max, tape.pitch[i]);
    min = Math.min(min, tape.pitch[i]);
  }
  assert.ok(max > 59 && max < 61.5, `peak lean ${max}`);
  assert.ok(min < -59 && min > -61.5, `peak lean ${min}`);
});

test('a full turn that ends upright counts as upright at touchdown', () => {
  const base = missionById('m6-rcs');
  const mission = { ...base, start: { ...base.start, altitude: 1, velocity: -0.5, x: 0, pitch: 362, pitchRate: 0 } };
  const { outcome } = runFlight(mission, () => ({ throttle: 0.2 }));
  assert.equal(outcome.status, 'landed');
  assert.ok(Math.abs(outcome.tilt - 2) < 1e-6);
});

test('a 2D mission stays in its plane whatever roll or yaw is commanded', () => {
  const hold = fly('function tick(s) { return { throttle: 0.3, pitch: 10, roll: 40, yaw: 90 }; }', 'm4-sideways');
  const rcs = fly('function tick(s) { return { throttle: 0.3, rcs: 0.1, rcsRoll: 1, rcsYaw: 1 }; }', 'm6-rcs');
  for (const { tape } of [hold, rcs]) {
    assert.ok(tape.z.every((v) => v === 0));
    assert.ok(tape.roll.every((v) => v === 0));
    assert.ok(tape.yaw.every((v) => v === 0));
  }
});

test('in 3D the autopilot reaches the commanded pitch, roll and yaw together', () => {
  const source = 'function tick(s) { log(s.pitch, s.roll, s.yaw); return { throttle: 0.5, pitch: 20, roll: -15, yaw: 50 }; }';
  const { outcome } = fly(source, 'm7-two-axes');
  const [pitch, roll, yaw] = outcome.logs[160].message.split(' ').map(Number); // after 8 s
  assert.ok(Math.abs(pitch - 20) < 0.5, 'pitch ' + pitch);
  assert.ok(Math.abs(roll + 15) < 0.5, 'roll ' + roll);
  assert.ok(Math.abs(yaw - 50) < 0.5, 'yaw ' + yaw);
});

test('in 3D, leaning in roll moves the lander along z and pitch along x', () => {
  const base = missionById('m7-two-axes');
  const mission = { ...base, start: { ...base.start, x: 0, z: 0 } };
  const roll = compileAndFly('function tick(s) { return { throttle: 0.5, roll: 20 }; }', mission, runFlight).tape;
  const pitch = compileAndFly('function tick(s) { return { throttle: 0.5, pitch: 20 }; }', mission, runFlight).tape;
  assert.ok(roll.z[200] > 20 && Math.abs(roll.x[200]) < 1e-6);
  assert.ok(pitch.x[200] > 20 && Math.abs(pitch.z[200]) < 1e-6);
});

test('thrusters act about the lander\'s own axes: yawed a quarter turn, pitch thrusters lean it along z', () => {
  const base = missionById('m8-tumble');
  const still = { altitude: 400, velocity: 0, x: 0, z: 0, fuel: 100, yaw: 90 };
  const { outcome } = compileAndFly(
    'function tick(s) { if (s.time > 1.99 && s.time < 2.01) log(s.pitch, s.roll); return { throttle: 0, rcs: 1 }; }',
    { ...base, start: still },
    runFlight,
  );
  const [pitch, roll] = outcome.logs[0].message.split(' ').map(Number);
  assert.ok(Math.abs(pitch) < 0.5, 'pitch ' + pitch);
  assert.ok(roll > 30, 'roll ' + roll);
});

test('fault missions are distinct', () => {
  // The LM-4 answer has no idea the altimeter can go out.
  const lock = fly(SOLUTIONS['m4-sideways'], 'm9-lost-lock');
  console.log(`  LM-4 answer on LM-9: ${summary(lock)}`);
  assert.notEqual(lock.outcome.status, 'landed');
  // Checking for NaN handles a dead sensor but not a stuck one.
  assert.equal(fly(NAN_CHECK_ONLY, 'm10-sensor-out').outcome.status, 'landed');
  const stuck = fly(NAN_CHECK_ONLY, 'm11-lying');
  console.log(`  LM-10 answer on LM-11: ${summary(stuck)}`);
  assert.notEqual(stuck.outcome.status, 'landed');
});

test('failures happen when the mission says, and are reported', () => {
  const dead = fly('function tick(s) { log(s.velocity); return { throttle: 0.2 }; }', 'm10-sensor-out');
  assert.equal(dead.outcome.events.length, 1);
  assert.ok(Math.abs(dead.outcome.events[0].time - 9) < 0.06);
  assert.match(dead.outcome.logs[170].message, /^-?\d/); // 8.5 s: still a number
  assert.equal(dead.outcome.logs[190].message, 'NaN'); // 9.5 s
  assert.ok(Number.isNaN(dead.tape.sensedVelocity[190]));
  assert.ok(!Number.isNaN(dead.tape.velocity[190]), 'the true velocity is still on the tape');

  const stuck = fly('function tick(s) { log(s.velocity); return { throttle: 0.2 }; }', 'm11-lying');
  // What the program was shown stays frozen; the truth moves on.
  assert.equal(stuck.tape.sensedVelocity[160], stuck.tape.sensedVelocity[400]);
  assert.notEqual(stuck.tape.velocity[160], stuck.tape.velocity[400]);
});

test('an engine event weakens the engine from that moment', () => {
  const base = missionById('m1-hover');
  const full = () => ({ throttle: 1 });
  const healthy = runFlight({ ...base, maxTime: 6 }, full).tape;
  const failing = runFlight({ ...base, maxTime: 6, faults: { events: [{ time: 2, type: 'engine', thrustScale: 0.5 }] } }, full);
  assert.equal(failing.tape.velocity[30], healthy.velocity[30]); // 1.5 s: identical so far
  assert.ok(failing.tape.velocity[100] < healthy.velocity[100] - 5); // 5 s: well behind
  assert.match(failing.outcome.events[0].message, /ENGINE DEGRADED to 50%/);
});

test('dust blinds the altimeter for good below the given height', () => {
  const base = missionById('m10-sensor-out');
  const mission = { ...base, faults: { events: [{ below: 500, type: 'altimeterDead' }] } };
  const { tape, outcome } = runFlight(mission, () => ({ throttle: 0 }));
  const first = tape.sensedAltitude.findIndex((v) => Number.isNaN(v));
  assert.ok(tape.altitude[first] < 500 && tape.altitude[first - 1] >= 500);
  assert.ok(tape.sensedAltitude.slice(first, tape.length - 1).every((v) => Number.isNaN(v)));
  assert.match(outcome.events[0].message, /BLINDED BY DUST below 500 m/);
});

test('the altimeter loses lock past its tilt limit and gets it back', () => {
  const source = 'function tick(s) { return { throttle: 0.3, pitch: s.time < 4 ? 20 : 0 }; }';
  const { outcome, tape } = fly(source, 'm9-lost-lock');
  assert.ok(Number.isNaN(tape.sensedAltitude[60])); // 3 s: leaning 20 degrees
  assert.ok(!Number.isNaN(tape.sensedAltitude[200])); // 10 s: upright again
  assert.match(outcome.events[0].message, /LOST LOCK/);
  assert.match(outcome.events[1].message, /regained/);
});

test('gyro drift: the autopilot holds what the gyros call upright, which is not', () => {
  const { tape } = fly('function tick(s) { return { throttle: 0.25, pitch: 0 }; }', 'm12-slow-lie');
  const i = 400; // 20 s: 0.35 deg/s of drift has built up to 7 degrees
  assert.ok(Math.abs(tape.sensedPitch[i]) < 0.3, 'gyro reads ' + tape.sensedPitch[i]);
  assert.ok(Math.abs(tape.pitch[i] + 7) < 0.3, 'truly leaning ' + tape.pitch[i]);
});

test('gyro drift cannot be undone by adding up the rate gyro: the rates drift too', () => {
  const guidance = SOLUTIONS['m4-sideways'].replace(/function tick[\s\S]*$/, '');
  // Sum pitchRate to get a "true" angle, and correct commands by the difference.
  const integrate = guidance + `
    let turned = 0;
    function tick(s) {
      turned += s.pitchRate * DT;
      const bias = s.pitch - turned;
      const want = guide({ ...s, pitch: turned }, 0.6, 30);
      return { throttle: want.throttle, pitch: want.pitch + bias };
    }`;
  const result = fly(integrate, 'm12-slow-lie');
  assert.notEqual(result.outcome.status, 'landed', summary(result));
  // In 3D the yaw rate gyro agrees with the (wrong) yaw angle.
  const source = 'function tick(s) { if (s.time > 29.99 && s.time < 30.01) log(s.yaw, s.yawRate); return { throttle: 0.3 }; }';
  const [yaw, yawRate] = fly(source, 'm13-east').outcome.logs[0].message.split(' ').map(Number);
  assert.ok(Math.abs(yaw) < 1.5 && Math.abs(yawRate) < 0.2, `yaw ${yaw}, rate ${yawRate}`);
});

test('heading drift: after a quarter turn, a lean asked for along x comes out along z', () => {
  const source = 'function tick(s) { if (s.time > 44.99 && s.time < 45.01) log(s.pitch, s.roll, s.yaw); return { throttle: 0.2, pitch: 15 }; }';
  const base = missionById('m13-east');
  const high = { ...base, start: { ...base.start, altitude: 3000 } };
  const { tape, outcome } = compileAndFly(source, high, runFlight);
  const i = 900; // 45 s at 2 deg/s is 90 degrees
  assert.ok(Math.abs(tape.pitch[i]) < 0.5, 'true pitch ' + tape.pitch[i]);
  assert.ok(Math.abs(tape.roll[i] - 15) < 0.5, 'true roll ' + tape.roll[i]);
  const [pitch, roll, yaw] = outcome.logs[0].message.split(' ').map(Number);
  // The gyros still report what was asked, bar the autopilot's lag chasing a moving target.
  assert.ok(Math.abs(pitch - 15) < 0.5 && Math.abs(roll) < 0.5 && Math.abs(yaw) < 1.5, `gyros report ${pitch} ${roll} ${yaw}`);
});

test('dead yaw thrusters ignore their commands and say so', () => {
  const source = 'function tick(s) { log(s.yawRate); return { throttle: 0.2, rcsYaw: -1 }; }';
  const { outcome } = fly(source, 'm14-no-yaw');
  assert.equal(outcome.logs[100].message, '14');
  assert.match(outcome.events[0].message, /YAW THRUSTERS OFFLINE/);
  assert.equal(fly(source, 'm8-tumble').outcome.logs[100].message === '14', false);
});

test('drift and 3D fault missions: starters are the working programs they claim to be', () => {
  // Each starter solves the earlier mission it names, and each earlier answer fails here.
  assert.equal(fly(missionById('m12-slow-lie').starterCode, 'm4-sideways').outcome.status, 'landed');
  assert.equal(fly(missionById('m9-lost-lock').starterCode, 'm4-sideways').outcome.status, 'landed');
  assert.equal(fly(missionById('m13-east').starterCode, 'm7-two-axes').outcome.status, 'landed');
  assert.equal(fly(missionById('m14-no-yaw').starterCode, 'm8-tumble').outcome.status, 'landed');
  assert.equal(fly(missionById('m7-two-axes').starterCode, 'm4-sideways').outcome.status, 'landed');
  assert.notEqual(fly(SOLUTIONS['m4-sideways'], 'm12-slow-lie').outcome.status, 'landed');
  assert.notEqual(fly(SOLUTIONS['m7-two-axes'], 'm13-east').outcome.status, 'landed');
});

test('a vertical-only mission cannot be tilted', () => {
  const { tape } = fly('function tick(s) { return { throttle: 0.3, pitch: 40, rcs: 1 }; }', 'm1-hover');
  assert.ok(tape.pitch.every((v) => v === 0));
  assert.ok(tape.x.every((v) => v === 0));
});

test('LM-3 noise is what breaks the starter: with a clean altimeter it lands', () => {
  const base = missionById('m3-noise');
  const clean = { ...base, sensors: { ...base.sensors, altitudeNoise: null } };
  const result = compileAndFly(base.starterCode, clean, runFlight);
  console.log(`  LM-3 starter without noise: ${summary(result)}`);
  assert.equal(result.outcome.status, 'landed', summary(result));
});

test('LM-3 can be landed by smoothing alone, as the briefing suggests', () => {
  const result = fly(SMOOTHING_ONLY, 'm3-noise');
  console.log(`  LM-3 smoothing only: ${summary(result)}`);
  assert.equal(result.outcome.status, 'landed', summary(result));
});

test('a program that throws cuts the engine and reports the fault', () => {
  const source = 'function tick(s) { if (s.time > 1) { missing.thing = 1; } return { throttle: 0.5 }; }';
  const { outcome } = fly(source, 'm1-hover');
  assert.ok(outcome.fault);
  assert.ok(outcome.fault.time > 1 && outcome.fault.time < 1.2);
  assert.equal(outcome.fault.line, 1);
  assert.equal(outcome.status, 'crashed');
});

test('a NaN throttle becomes zero and raises one warning', () => {
  const { outcome } = fly('function tick(s) { return { throttle: s.nothing * 2 }; }', 'm1-hover');
  assert.equal(outcome.warnings.length, 1);
  assert.equal(outcome.status, 'crashed');
});

test('a program without tick() is a compile error', () => {
  assert.ok(fly('const x = 1;', 'm1-hover').compileError);
  assert.ok(fly('function tick( {', 'm1-hover').compileError);
});

test('player code cannot reach real randomness or clocks', () => {
  const source = `
    let seen = [];
    function tick(s) {
      if (s.time === 0) log(typeof Date, typeof performance, typeof setTimeout, Math.random());
      return { throttle: 0 };
    }`;
  const a = fly(source, 'm1-hover');
  const b = fly(source, 'm1-hover');
  assert.match(a.outcome.logs[0].message, /^undefined undefined undefined 0\.\d+$/);
  assert.deepEqual(a.outcome.logs, b.outcome.logs);
});

test('impact speed does not depend on where the timestep falls', () => {
  // Free fall from two heights a hair apart should give near-identical speeds.
  const base = missionById('m1-hover');
  const speeds = [100, 100.004].map((altitude) => {
    const mission = { ...base, start: { ...base.start, altitude } };
    return runFlight(mission, () => ({ throttle: 0 })).outcome.impactSpeed;
  });
  const expected = Math.sqrt(2 * 1.62 * 100);
  assert.ok(Math.abs(speeds[0] - expected) < 0.02, `got ${speeds[0]}, expected ${expected}`);
  assert.ok(Math.abs(speeds[0] - speeds[1]) < 0.001);
});
