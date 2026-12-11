import test from 'node:test';
import assert from 'node:assert/strict';

import { runFlight, CONTROL_DT } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { missionById } from '../src/sim/missions.js';
import { flyTrial } from '../src/sim/trials.js';
import { SOLUTIONS, SMOOTHED_RADAR, NAN_CHECK_ONLY, GUIDANCE, delayedFusion } from './solutions.mjs';

const fly = (mission, source) => compileAndFly(source, mission, runFlight);
const status = (mission, source) => fly(mission, source).outcome.status;

// Records what the program was given, tick by tick.
function recorder(command) {
  const seen = [];
  return { seen, tick: (sensors) => { seen.push({ ...sensors }); return command; } };
}

test('a late radar reading is exactly the truth from that many ticks ago', () => {
  const base = missionById('m4-sideways');
  const mission = { ...base, sensors: { ...base.sensors, lag: { radar: 0.4 } } };
  const { seen, tick } = recorder({ throttle: 0.3, pitch: 10 });
  const { tape } = runFlight(mission, tick);
  const ticks = 8;
  for (let n = 0; n < seen.length; n++) {
    const from = Math.max(0, n - ticks);
    assert.ok(Math.abs(seen[n].altitude - tape.altitude[from]) < 1e-3, `tick ${n}`);
    assert.ok(Math.abs(seen[n].drift - tape.drift[from]) < 1e-3, `tick ${n}`);
    assert.ok(Math.abs(seen[n].offset - tape.x[from]) < 1e-2, `tick ${n}`);
    assert.ok(Math.abs(seen[n].age - (n - from) * CONTROL_DT) < 1e-9);
    // The clock, the fuel gauge and (here) the gyros are prompt.
    assert.ok(Math.abs(seen[n].time - tape.time[n]) < 1e-4);
    assert.ok(Math.abs(seen[n].fuel - tape.fuel[n]) < 1e-3);
    assert.ok(Math.abs(seen[n].pitch - tape.pitch[n]) < 1e-3);
    assert.equal(seen[n].gyroAge, undefined);
  }
  // The tape shows what was reported.
  assert.ok(Math.abs(tape.sensedAltitude[100] - tape.altitude[92]) < 1e-3);
});

test('late gyros delay the angles and rates and nothing else', () => {
  const mission = missionById('m16-tail');
  const { seen, tick } = recorder({ throttle: 0.2, rcs: -0.5 });
  const { tape } = runFlight(mission, tick);
  for (let n = 0; n < Math.min(seen.length, 200); n++) {
    const from = Math.max(0, n - 20);
    assert.ok(Math.abs(seen[n].pitch - tape.pitch[from]) < 1e-3, `tick ${n}`);
    assert.ok(Math.abs(seen[n].altitude - tape.altitude[n]) < 1e-3);
    assert.ok(Math.abs(seen[n].gyroAge - (n - from) * CONTROL_DT) < 1e-9);
    assert.equal(seen[n].age, undefined);
  }
});

test('sensor noise has the configured spread and no bias', () => {
  const mission = missionById('m17-needles');
  const { seen, tick } = recorder({ throttle: 0.2, pitch: 5 });
  const { tape } = runFlight(mission, tick);
  const spreadOf = (name, truth, expected) => {
    const errors = seen.map((s, n) => s[name] - truth[n]);
    const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
    const sd = Math.sqrt(errors.reduce((a, b) => a + (b - mean) ** 2, 0) / errors.length);
    assert.ok(Math.abs(sd - expected) < 0.15 * expected, `${name} sd ${sd}`);
    assert.ok(Math.abs(mean) < 0.3 * expected, `${name} mean ${mean}`);
  };
  spreadOf('drift', tape.drift, 2.5);
  spreadOf('offset', tape.x, 6.5);
  spreadOf('velocity', tape.velocity, 0.7);
  // Altitude and the gyros are clean on this mission.
  assert.ok(seen.every((s, n) => Math.abs(s.altitude - tape.altitude[n]) < 1e-3));
  assert.ok(seen.every((s, n) => Math.abs(s.pitch - tape.pitch[n]) < 1e-3));
});

test('switching on noise elsewhere leaves the altimeter noise sequence unchanged', () => {
  const base = missionById('m10-sensor-out');
  const tick = () => ({ throttle: 0.2 });
  const a = runFlight(base, tick).tape;
  const b = runFlight({ ...base, sensors: { ...base.sensors, noise: { velocity: 2 } } }, tick).tape;
  for (let n = 0; n < 300; n++) assert.equal(a.sensedAltitude[n], b.sensedAltitude[n]);
  assert.notEqual(a.sensedVelocity[50], b.sensedVelocity[50]);
});

test('each starter is the working earlier answer it claims to be', () => {
  assert.equal(status(missionById('m2-fuel'), missionById('m15-old-news').starterCode), 'landed');
  assert.equal(status(missionById('m6-rcs'), missionById('m16-tail').starterCode), 'landed');
  assert.equal(status(missionById('m4-sideways'), missionById('m17-needles').starterCode), 'landed');
  assert.equal(status(missionById('m17-needles'), missionById('t7-secondhand').starterCode), 'landed');
});

// The models the programs are given are deliberately a little wrong on
// LM-15 and LM-16, so that reckoning the whole flight from the release state
// (which needs no list and no radar) does not land.
test('LM-15 and LM-16: dead reckoning from release does not land', () => {
  const vertical = `
let h = null, v = null, last = 0;
function tick(s) {
  const mass = LANDER.dryMass + s.fuel;
  if (h === null) { h = s.altitude; v = s.velocity; }
  else { v += ((last * LANDER.maxThrust) / mass - GRAVITY) * DT; h += v * DT; }
  const brake = 0.85 * (LANDER.maxThrust / mass - GRAVITY);
  const target = -Math.sqrt(0.64 + 2 * brake * Math.max(h - 3, 0));
  const error = target - v;
  last = error < -3 ? 0 : Math.min(1, Math.max(0, (mass * (GRAVITY + (v < -2 ? brake : 0) + 2 * error)) / LANDER.maxThrust));
  return { throttle: last };
}`;
  const m15 = missionById('m15-old-news');
  assert.notEqual(status(m15, vertical), 'landed');
  assert.equal(status({ ...m15, engine: { thrustScale: 1 } }, vertical), 'landed', 'it would land with an exact engine');

  const turning = GUIDANCE + `
let pitch = null, rate = null, last = 0;
function tick(s) {
  if (pitch === null) { pitch = s.pitch; rate = s.pitchRate; }
  else { rate += last * LANDER.maxPitchAccel * DT; pitch += rate * DT; }
  const w = guide({ ...s, pitch }, 0.6, 30);
  last = Math.max(-1, Math.min(1, (4 * (w.pitch - pitch) - 4 * rate) / LANDER.maxPitchAccel));
  return { throttle: w.throttle, rcs: last };
}`;
  const m16 = missionById('m16-tail');
  assert.notEqual(status(m16, turning), 'landed');
  assert.equal(status({ ...m16, engine: { rcsScale: 1 } }, turning), 'landed', 'it would land with exact thrusters');
});

test('LM-15: nothing lands without predicting forward', () => {
  const mission = missionById('m15-old-news');
  for (const b of [0.4, 0.5, 0.7, 0.85]) {
    for (const gain of [0.2, 0.5, 2]) {
      const source = SOLUTIONS['m2-fuel'].replace('0.85 * maxBrake', `${b} * maxBrake`).replace('2 * error', `${gain} * error`);
      assert.notEqual(status(mission, source), 'landed', `b=${b} gain=${gain}`);
    }
  }
  assert.notEqual(status(mission, NAN_CHECK_ONLY), 'landed');
  // A predictor with no list: assume the present throttle was held for the whole delay.
  const noList = SOLUTIONS['m15-old-news']
    .replace('for (const throttle of sent.slice(sent.length - steps)) {', 'for (let i = 0; i < steps; i++) { const throttle = sent.length ? sent[sent.length - 1] : 0;');
  console.log('  LM-15 predictor without a history list: ' + status(mission, noList));
});

test('LM-16: turning the gains down does not replace prediction', () => {
  const mission = missionById('m16-tail');
  let landed = 0;
  for (const p of [0.25, 0.5, 1, 2, 4]) {
    for (const d of [0.5, 1, 2, 4]) {
      const source = SOLUTIONS['m6-rcs'].replace('4 * (want', `${p} * (want`).replace('- 4 * sensors', `- ${d} * sensors`);
      if (status(mission, source) === 'landed') landed += 1;
    }
  }
  assert.ok(landed <= 1, `${landed} of 20 gain settings land`); // one fluke is known (P 0.25, D 1)
  for (const [p, d] of [[1, 1], [2, 2], [8, 6]]) {
    const source = SOLUTIONS['m16-tail'].replace('4 * (want', `${p} * (want`).replace('- 4 * rate', `- ${d} * rate`);
    assert.equal(status(mission, source), 'landed', `predicting, P=${p} D=${d}`);
  }
});

test('LM-17: smoothing lands, as the briefing says, on other noise draws too', () => {
  const mission = missionById('m17-needles');
  for (let seed = 1; seed <= 10; seed++) {
    const m = { ...mission, seed };
    assert.equal(status(m, SMOOTHED_RADAR), 'landed', `smoothing, seed ${seed}`);
    assert.equal(status(m, SOLUTIONS[mission.id]), 'landed', `fusion, seed ${seed}`);
    assert.notEqual(status(m, mission.starterCode), 'landed', `starter, seed ${seed}`);
  }
});

test('LM-17: loosening the landing rules usually lands there, as the briefing admits, and never on CERT-G', () => {
  const mission = missionById('m17-needles');
  const loose = (far, drift) => mission.starterCode.replace('far < 6', `far < ${far}`).replace('< 1.5', `< ${drift}`);
  let landed = 0;
  for (let seed = 17017; seed < 17047; seed++) if (status({ ...mission, seed }, loose(12, 5)) === 'landed') landed += 1;
  console.log(`  LM-17 starter with a loosened gate: ${landed}/30 noise draws`);
  assert.ok(landed > 15 && landed < 30);
  const trial = missionById('t7-secondhand');
  for (const [far, drift] of [[9, 2.5], [12, 5], [20, 10]]) {
    const source = loose(far, drift).replace('Math.sqrt(1.2 * far)', 'Math.sqrt(2.8 * far)').replace('-0.9, Math.min(0.9', '-2.1, Math.min(2.1').replace(': 30;', ': 55;');
    const { summary } = flyTrial(trial, source, compileAndFly, runFlight);
    assert.ok(summary.landed < 10, `gate ${far}/${drift} lands ${summary.landed}`);
  }
});

test('CERT-G: smoothing, ignoring the delay, and a delay written in as a number all fail to certify', () => {
  const trial = missionById('t7-secondhand');
  const landed = (source) => flyTrial(trial, source, compileAndFly, runFlight).summary;
  for (const blend of [0.3, 0.1, 0.05]) {
    const source = SMOOTHED_RADAR.replaceAll('+= 0.1 *', `+= ${blend} *`).replace('0.6, 30)', '1.4, 55)');
    assert.ok(!landed(source).certified, `smoothing ${blend}`);
  }
  for (const useAge of ['0', '1', '1.5', '2', '2.5', '3']) {
    const s = landed(delayedFusion({ useAge }));
    assert.ok(!s.certified, `age fixed at ${useAge} certifies with ${s.landed}`);
  }
  for (const gain of [0.01, 0.02]) assert.ok(landed(delayedFusion({ gain })).certified, `gain ${gain}`);
  for (const [brake, maxLean] of [[0.8, 40], [1, 45], [2.4, 65]]) assert.ok(landed(delayedFusion({ brake, maxLean })).certified, `brake ${brake}`);
});
