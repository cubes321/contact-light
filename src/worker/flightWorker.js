// Runs one whole flight off the main thread and posts back the tape.
// A fresh worker is created per launch, so nothing leaks between flights and
// a runaway program can simply be terminated.

import { runFlight } from '../sim/sim.js';
import { compileAndFly } from '../sim/sandbox.js';
import { missionById } from '../sim/missions.js';
import { flyTrial } from '../sim/trials.js';

self.onmessage = (event) => {
  const { source, missionId } = event.data;
  const mission = missionById(missionId);
  // A trial flies every scenario and returns one tape per scenario.
  const result = mission.trial
    ? flyTrial(mission, source, compileAndFly, runFlight)
    : compileAndFly(source, mission, runFlight);
  const transfer = [];
  for (const tape of [result.tape, ...(result.runs ?? []).map((run) => run.tape)]) {
    if (!tape) continue;
    for (const value of Object.values(tape)) {
      if (value instanceof Float32Array) transfer.push(value.buffer);
    }
  }
  self.postMessage(result, transfer);
};
