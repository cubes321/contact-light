// Fly a program from a file without the browser.
//
//   node tools/fly.mjs <mission-or-trial-id> --brief        print the briefing, sensors and starter
//   node tools/fly.mjs <mission-or-trial-id> program.js     fly it and print the result
//   node tools/fly.mjs <id> program.js --tape 5             also print the tape every 5 seconds

import { readFileSync } from 'node:fs';
import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { MISSIONS } from '../src/sim/missions.js';
import { TRIALS, flyTrial } from '../src/sim/trials.js';
import { TRAINING } from '../src/sim/training.js';

const [id, file, flag, flagValue] = process.argv.slice(2);
const mission = [...TRAINING, ...MISSIONS, ...TRIALS].find((m) => m.id === id || m.code === id);
if (!mission) {
  console.log('Known ids: ' + [...TRAINING, ...MISSIONS, ...TRIALS].map((m) => m.id).join(', '));
  process.exit(1);
}

if (file === '--brief') {
  console.log(`${mission.code}  ${mission.name}\n`);
  console.log(mission.briefing.join('\n\n'));
  console.log('\nSENSORS');
  for (const [name, note] of mission.sensorNotes) console.log(`  ${name.padEnd(22)} ${note}`);
  console.log(`\nStart: ${JSON.stringify(mission.start)}  attitude control: ${mission.attitude ?? 'none'}`);
  console.log('\nSTARTER PROGRAM\n' + mission.starterCode);
  process.exit(0);
}

const source = readFileSync(file, 'utf8');
const n = (value, digits = 1) => (value == null || Number.isNaN(value) ? '-' : value.toFixed(digits));

function describe(o) {
  const bits = [o.status.toUpperCase(), `T+${n(o.time)}s`, `touchdown ${n(o.impactSpeed)} m/s`, `fuel left ${n(o.fuelLeft)} kg`];
  if (mission.pad) bits.push(`miss ${n(o.miss)} m`, `drift ${n(o.drift)} m/s`, `tilt ${n(o.tilt)} deg`);
  if (o.status === 'landed') bits.push(`score ${o.score}`);
  return bits.join(' · ');
}

if (mission.trial) {
  const result = flyTrial(mission, source, compileAndFly, runFlight);
  if (result.compileError) { console.log('COMPILE ERROR: ' + result.compileError); process.exit(0); }
  result.runs.forEach((run, i) => console.log(`${String(i + 1).padStart(2)} ${describe(run.outcome)}${run.outcome.fault ? ' · PROGRAM FAULT: ' + run.outcome.fault.message : ''}`));
  const s = result.summary;
  console.log(`\n${s.landed}/${s.total} landed, ${s.needed} needed: ${s.certified ? 'CERTIFIED' : 'NOT CERTIFIED'}`);
} else {
  const result = compileAndFly(source, mission, runFlight);
  if (result.compileError) { console.log('COMPILE ERROR: ' + result.compileError); process.exit(0); }
  const { outcome, tape } = result;
  if (flag === '--tape') {
    const every = Math.max(1, Math.round(Number(flagValue ?? 5) / 0.05));
    console.log('time   alt    vel    x      z      drift  cross  pitch  roll   yaw    thr   fuel   (true values)');
    for (let i = 0; i < tape.time.length; i += every) {
      console.log([tape.time[i], tape.altitude[i], tape.velocity[i], tape.x[i], tape.z[i], tape.drift[i], tape.crossDrift[i],
        tape.pitch[i], tape.roll[i], tape.yaw[i], tape.throttle[i], tape.fuel[i]].map((v) => n(v).padEnd(6)).join(' '));
    }
  }
  for (const entry of outcome.logs.slice(0, 40)) console.log(`  [T+${n(entry.time)}] ${entry.message}`);
  if (outcome.fault) console.log(`PROGRAM FAULT${outcome.fault.line ? ` (line ${outcome.fault.line})` : ''} at T+${n(outcome.fault.time)}: ${outcome.fault.message}`);
  for (const warning of outcome.warnings) console.log(`WARNING at T+${n(warning.time)}: ${warning.message}`);
  console.log(describe(outcome));
}
