// Balance report: flies every known program on every mission and trial and
// prints margins. Run with `node tools/balance.mjs [section]`.
//
// This measures how tolerant each mission is of different programs. It says
// nothing about how hard a mission feels to a person.

import { runFlight, SOFT_LANDING_SPEED, MAX_LANDING_DRIFT, MAX_LANDING_TILT } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { MISSIONS } from '../src/sim/missions.js';
import { TRIALS, flyTrial } from '../src/sim/trials.js';
import { SOLUTIONS, SMOOTHING_ONLY, NAN_CHECK_ONLY } from '../test/solutions.mjs';

const section = process.argv[2] ?? 'all';
const want = (name) => section === 'all' || section === name;

export const fly = (mission, source) => compileAndFly(source, mission, runFlight);
export const trial = (t, source) => flyTrial(t, source, compileAndFly, runFlight);

const f = (n, d = 1) => (n == null || Number.isNaN(n) ? '-' : n.toFixed(d));

function line(o) {
  if (!o) return 'COMPILE ERROR';
  const bits = [o.status.padEnd(8), `t=${f(o.time, 0)}s`, `v=${f(o.impactSpeed)}`, `fuel=${f(o.fuelLeft, 0)}`, `score=${o.score}`];
  if (o.miss != null) bits.push(`miss=${f(o.miss)}`, `drift=${f(o.drift)}`, `tilt=${f(o.tilt)}`);
  if (o.fault) bits.push('FAULT ' + String(o.fault).slice(0, 50));
  return bits.join(' ');
}

function tally(runs) {
  const counts = {};
  for (const { outcome } of runs) counts[outcome.status] = (counts[outcome.status] ?? 0) + 1;
  return Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(', ');
}

// --- 1. baseline: reference and starter on their own mission -------------
if (want('baseline')) {
  console.log('== BASELINE ==');
  for (const m of MISSIONS) {
    console.log(`${m.code.padEnd(6)} ref     ${line(fly(m, SOLUTIONS[m.id]).outcome)}`);
    console.log(`${m.code.padEnd(6)} starter ${line(fly(m, m.starterCode).outcome)}`);
  }
  for (const t of TRIALS) {
    for (const [label, src] of [['ref', SOLUTIONS[t.id]], ['starter', t.starterCode]]) {
      const r = trial(t, src);
      console.log(`${t.code.padEnd(6)} ${label.padEnd(7)} ${r.summary.landed}/40 (${tally(r.runs)})`);
    }
  }
}

// --- 2. margins of the reference programs --------------------------------
if (want('margins')) {
  console.log('\n== REFERENCE MARGINS (mission) ==');
  console.log('code    time/par   fuel left      touchdown v/2.0  drift/1.0  tilt/8  miss/9   score');
  for (const m of MISSIONS) {
    const o = fly(m, SOLUTIONS[m.id]).outcome;
    console.log(
      `${m.code.padEnd(7)} ${f(o.time, 0).padStart(4)}/${String(m.parTime).padEnd(4)} ` +
      `${f(o.fuelLeft, 0).padStart(4)}/${String(m.start.fuel).padEnd(4)} (${f((100 * o.fuelLeft) / m.start.fuel, 0)}%)`.padEnd(18) +
      `  ${f(o.impactSpeed).padStart(5)}        ${f(o.drift).padStart(5)}     ${f(o.tilt).padStart(5)}  ${f(o.miss).padStart(5)}   ${o.score}`,
    );
  }
  console.log('\n== REFERENCE MARGINS (trial, worst landed scenario and all failures) ==');
  for (const t of TRIALS) {
    const { runs, summary } = trial(t, SOLUTIONS[t.id]);
    const landed = runs.filter((r) => r.outcome.status === 'landed');
    const min = (fn) => Math.min(...landed.map(fn));
    const max = (fn) => Math.max(...landed.map(fn));
    const overPar = landed.filter((r) => r.outcome.time > t.parTime).length;
    console.log(
      `${t.code} ${summary.landed}/40  min fuel left ${f(min((r) => r.outcome.fuelLeft))} kg ` +
      `(${f(min((r) => (100 * r.outcome.fuelLeft) / r.scenario.start.fuel), 0)}%)  max v ${f(max((r) => r.outcome.impactSpeed))} ` +
      `max drift ${f(max((r) => r.outcome.drift ?? 0))} max tilt ${f(max((r) => r.outcome.tilt ?? 0))} ` +
      `max miss ${f(max((r) => r.outcome.miss ?? 0))}  time ${f(min((r) => r.outcome.time), 0)}-${f(max((r) => r.outcome.time), 0)}s ` +
      `(par ${t.parTime}; ${overPar} over)  mean score ${f(landed.reduce((a, r) => a + r.outcome.score, 0) / landed.length, 0)}`,
    );
  }
}

// --- 3. cross matrix ------------------------------------------------------
if (want('cross')) {
  const programs = { ...SOLUTIONS, 'x-smoothing': SMOOTHING_ONLY, 'x-nancheck': NAN_CHECK_ONLY };
  for (const m of MISSIONS) programs['s-' + m.id] = m.starterCode;
  console.log('\n== CROSS MATRIX: which programs land which missions (other than their own reference) ==');
  for (const m of MISSIONS) {
    const landers = [];
    for (const [name, src] of Object.entries(programs)) {
      if (name === m.id) continue;
      const r = fly(m, src);
      if (r.outcome?.status === 'landed') landers.push(`${name}(${r.outcome.score})`);
    }
    const own = fly(m, SOLUTIONS[m.id]).outcome.score;
    console.log(`${m.code.padEnd(6)} own ${own}  also landed by: ${landers.join(' ') || 'nothing'}`);
  }
  console.log('\n== CROSS MATRIX: trials ==');
  for (const t of TRIALS) {
    const rows = [];
    for (const [name, src] of Object.entries(programs)) {
      const r = trial(t, src);
      if (r.compileError) continue;
      if (r.summary.landed >= 20 && name !== t.id) rows.push(`${name}:${r.summary.landed}`);
    }
    console.log(`${t.code}  20 or more landed by: ${rows.join(' ') || 'nothing'}`);
  }
}

// --- 4. where trial failures fall ----------------------------------------
if (want('failures')) {
  console.log('\n== STARTER FAILURES BY TRIAL ==');
  for (const t of TRIALS) {
    const { runs } = trial(t, t.starterCode);
    console.log(`${t.code} starter: ${tally(runs)}`);
  }
}
