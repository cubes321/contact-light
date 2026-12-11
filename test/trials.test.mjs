import test from 'node:test';
import assert from 'node:assert/strict';

import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { missionById } from '../src/sim/missions.js';
import { TRIALS, expandTrial, flyTrial } from '../src/sim/trials.js';
import { SOLUTIONS, SMOOTHING_ONLY, trueLeanGuidance } from './solutions.mjs';

const run = (trial, source) => flyTrial(trial, source, compileAndFly, runFlight);

function tally(runs) {
  const counts = {};
  for (const { outcome } of runs) counts[outcome.status] = (counts[outcome.status] ?? 0) + 1;
  return Object.entries(counts).map(([status, n]) => `${n} ${status}`).join(', ');
}

for (const trial of TRIALS) {
  test(`${trial.code}: scenarios are the same every time, and the first is the one shown`, () => {
    const a = expandTrial(trial);
    const b = expandTrial(trial);
    assert.equal(a.length, trial.scenarios);
    assert.deepEqual(a.map((s) => [s.start, s.engine, s.sensors, s.seed]), b.map((s) => [s.start, s.engine, s.sensors, s.seed]));
    assert.deepEqual(a[0].start, trial.start);
    assert.equal(a[0].engine.thrustScale, 1);
    assert.equal(missionById(trial.id), trial);
  });

  test(`${trial.code}: reference program certifies`, () => {
    const { runs, summary } = run(trial, SOLUTIONS[trial.id]);
    console.log(`  ${trial.code} reference: ${summary.landed}/${summary.total} (${tally(runs)})`);
    assert.ok(summary.certified, `${summary.landed}/${summary.total}: ${tally(runs)}`);
    assert.ok(runs.every((r) => r.outcome.fault === null && r.outcome.warnings.length === 0));
  });

  test(`${trial.code}: starter lands scenario 1 but does not certify`, () => {
    const { runs, summary } = run(trial, trial.starterCode);
    console.log(`  ${trial.code} starter: ${summary.landed}/${summary.total} (${tally(runs)})`);
    assert.equal(runs[0].outcome.status, 'landed', 'scenario 1: ' + runs[0].outcome.status);
    assert.ok(!summary.certified, `${summary.landed}/${summary.total}`);
    assert.ok(runs.every((r) => r.outcome.fault === null));
  });

  test(`${trial.code}: a trial gives identical results twice`, () => {
    const a = run(trial, SOLUTIONS[trial.id]);
    const b = run(trial, SOLUTIONS[trial.id]);
    assert.deepEqual(a.runs.map((r) => r.outcome), b.runs.map((r) => r.outcome));
  });
}

test('a program that does not compile fails the whole trial cleanly', () => {
  assert.ok(run(TRIALS[0], 'function tick( {').compileError);
});

test('program state does not leak from one scenario to the next', () => {
  const source = 'let ticks = 0; function tick(s) { ticks += 1; if (s.time === 0) log(ticks); return { throttle: 0 }; }';
  const { runs } = run(TRIALS[0], source);
  assert.ok(runs.every((r) => r.outcome.logs[0].message === '1'));
});

test('a weak engine really is weaker than the program is told', () => {
  const trial = TRIALS[0];
  const base = expandTrial(trial)[0];
  const full = () => ({ throttle: 1 });
  const strong = runFlight({ ...base, engine: { thrustScale: 1.06 } }, full).tape;
  const weak = runFlight({ ...base, engine: { thrustScale: 0.86 } }, full).tape;
  assert.ok(strong.velocity[40] > weak.velocity[40]);
});

test('trials ask for more than the mission answers give', () => {
  // The programs that solve the matching missions are not robust enough as they stand.
  const pairs = [['m2-fuel', 't1-vertical'], ['m3-noise', 't2-blind'], ['m4-sideways', 't3-pinpoint'], ['m7-two-axes', 't4-map'], ['m10-sensor-out', 't5-faults'], ['m13-east', 't6-worn']];
  for (const [missionId, trialId] of pairs) {
    const trial = TRIALS.find((t) => t.id === trialId);
    const { summary } = run(trial, SOLUTIONS[missionId]);
    console.log(`  ${missionId} answer on ${trial.code}: ${summary.landed}/${summary.total}`);
    assert.ok(!summary.certified, `${missionId} certifies ${trial.code} with ${summary.landed}`);
  }
});

test('references still certify on other draws of the scenarios', () => {
  for (const trial of TRIALS) {
    for (let k = 1; k <= 10; k++) {
      const { summary } = run({ ...trial, seed: trial.seed + 100 * k }, SOLUTIONS[trial.id]);
      assert.ok(summary.certified, `${trial.code} draw ${k}: ${summary.landed}/${summary.total}`);
    }
  }
});

test('CERT-A never releases faster than the weakest engine can stop', () => {
  const trial = TRIALS[0];
  for (let k = 0; k < 50; k++) {
    for (const s of expandTrial({ ...trial, seed: trial.seed + 100 * k })) {
      // Distance needed to stop at full throttle on an 80% engine, fully fuelled.
      const brake = (0.8 * 16000) / (2000 + s.start.fuel) - 1.62;
      const distance = (s.start.velocity * s.start.velocity) / (2 * brake);
      assert.ok(distance < 0.9 * s.start.altitude, JSON.stringify(s.start));
    }
  }
});

test('CERT-E cannot be certified by never trusting the velocity sensor, nor by always trusting the altimeter', () => {
  const trial = TRIALS.find((t) => t.id === 't5-faults');
  // The CERT-B answer: altimeter estimate only, coasting on the model when it reads NaN.
  const neverTrust = SOLUTIONS['t2-blind'].replace(
    'const miss = sensors.altitude - h;',
    'const miss = Number.isNaN(sensors.altitude) ? 0 : sensors.altitude - h;',
  );
  const a = run(trial, neverTrust);
  console.log(`  never trust velocity on CERT-E: ${a.summary.landed}/40`);
  assert.ok(!a.summary.certified, String(a.summary.landed));
  // The reference with its "is the altimeter alive?" check removed.
  const noGuard = SOLUTIONS['t5-faults'].replace('if (altimeterOk) {', 'if (true) {');
  const b = run(trial, noGuard);
  console.log(`  fusion without the altimeter check on CERT-E: ${b.summary.landed}/40`);
  assert.ok(!b.summary.certified, String(b.summary.landed));
});

// ---------------------------------------------------------------------
// Balance: the cheap way round each trial's lesson must not certify.
// (Measured with tools/balance.mjs and tools/sweeps.mjs.)
// ---------------------------------------------------------------------

test('CERT-A: slowing in proportion to height never certifies, a late burn at half thrust or better does', () => {
  const trial = TRIALS.find((t) => t.id === 't1-vertical');
  for (const k of [0.07, 0.1, 0.12, 0.13, 0.14, 0.15, 0.16, 0.18, 0.2]) {
    const { summary } = run(trial, `
function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const target = -(0.5 + ${k} * sensors.altitude);
  return { throttle: (mass * GRAVITY + 0.8 * mass * (target - sensors.velocity)) / LANDER.maxThrust };
}`);
    assert.ok(!summary.certified, `k=${k} certifies with ${summary.landed}`);
  }
  for (const fraction of [0.5, 0.6, 0.7]) {
    const { summary } = run(trial, SOLUTIONS['t1-vertical'].replace('0.66 * maxBrake', `${fraction} * maxBrake`));
    assert.ok(summary.certified, `late burn at ${fraction}: ${summary.landed}`);
  }
});

test('CERT-B: the starter cannot be certified just by descending more slowly', () => {
  const trial = TRIALS.find((t) => t.id === 't2-blind');
  for (const k of [0.05, 0.07, 0.1, 0.13, 0.15, 0.17]) {
    const source = trial.starterCode.replace('0.2 * Math.max(h, 0)', `${k} * Math.max(h, 0)`);
    assert.notEqual(source, trial.starterCode);
    const { summary } = run(trial, source);
    assert.ok(!summary.certified, `k=${k} certifies with ${summary.landed}`);
  }
});

test('CERT-F: never leaning far enough to lose the altimeter does not certify', () => {
  const trial = TRIALS.find((t) => t.id === 't6-worn');
  for (const brake of [0.15, 0.2, 0.25, 0.3]) {
    const { summary } = run(trial, trueLeanGuidance({ gyroDrift: true, deadReckon: false, brake, maxLean: 13 }));
    assert.ok(!summary.certified, `brake ${brake} certifies with ${summary.landed}`);
  }
});

test('CERT-B: the smoothing-only answer to LM-3 does not certify as it stands or with its obvious retunes', () => {
  // A carefully tuned filter (blend 0.15, slope 0.12) does certify, with 38.
  // The briefing says smoothing needs a lot of care, not that it cannot work.
  const trial = TRIALS.find((t) => t.id === 't2-blind');
  const smoothing = (blend, k) => SMOOTHING_ONLY
    .replaceAll('+= 0.1 *', `+= ${blend} *`)
    .replace('1 + 0.08 * Math.max', `1 + ${k} * Math.max`);
  assert.notEqual(smoothing(0.2, 0.15), SMOOTHING_ONLY);
  for (const [blend, k] of [[0.1, 0.08], [0.1, 0.15], [0.2, 0.08], [0.2, 0.15]]) {
    const { summary } = run(trial, smoothing(blend, k));
    assert.ok(!summary.certified, `blend ${blend} k ${k} certifies with ${summary.landed}`);
  }
});

test('LM-13: comparing the reported lean with the true lean directly lands, as the briefing says', () => {
  const mission = missionById('m13-east');
  const { outcome } = compileAndFly(trueLeanGuidance({ gyroDrift: false, deadReckon: false, direct: true }), mission, runFlight);
  assert.equal(outcome.status, 'landed');
});

test('CERT-F: the direct comparison needs the gyro drift taken off first', () => {
  const trial = TRIALS.find((t) => t.id === 't6-worn');
  const without = run(trial, trueLeanGuidance({ gyroDrift: false, deadReckon: true, direct: true }));
  assert.ok(!without.summary.certified, String(without.summary.landed));
  const withDrift = run(trial, trueLeanGuidance({ gyroDrift: true, deadReckon: true, direct: true }));
  assert.ok(withDrift.summary.certified, String(withDrift.summary.landed));
});
