import test from 'node:test';
import assert from 'node:assert/strict';

import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { MISSIONS, missionById } from '../src/sim/missions.js';
import { TRIALS } from '../src/sim/trials.js';
import { TRAINING } from '../src/sim/training.js';
import { compileSavedBlocks } from '../src/blocks/definitions.js';
import { BLOCK_STARTERS, TRAINING_SOLUTIONS } from '../src/blocks/starters.js';

const fly = (source, mission) => compileAndFly(source, mission, runFlight);
const lm1 = missionById('m1-hover');

// What the player ends up with after following the steps, as source text.
const answer = (drill) =>
  drill.id === 'tr5-code'
    ? drill.starterCode.replace('< -3)', '< -0.5)')
    : compileSavedBlocks(drill, TRAINING_SOLUTIONS[drill.id]);

test('training drills have ids and codes of their own, and can be looked up', () => {
  const others = [...MISSIONS, ...TRIALS];
  for (const drill of TRAINING) {
    assert.equal(missionById(drill.id), drill);
    assert.ok(!others.some((m) => m.id === drill.id || m.code === drill.code), drill.code);
    assert.ok(drill.steps.length > 0 && drill.briefing.length > 0 && drill.sensorNotes.length > 0);
  }
});

for (const drill of TRAINING) {
  test(`${drill.code}: both starters fail, by flying badly and in the same way`, () => {
    const code = compileSavedBlocks(drill, BLOCK_STARTERS[drill.id]);
    const blocks = fly(code, drill);
    const text = fly(drill.starterCode, drill);
    for (const result of [blocks, text]) {
      assert.equal(result.compileError, undefined, result.compileError);
      assert.equal(result.outcome.fault, null);
      assert.equal(result.outcome.warnings.length, 0);
      assert.equal(result.outcome.status, 'hard');
    }
    assert.equal(blocks.outcome.impactSpeed.toFixed(2), text.outcome.impactSpeed.toFixed(2), code);
  });

  test(`${drill.code}: following the steps lands it`, () => {
    const { outcome, compileError } = fly(answer(drill), drill);
    assert.equal(compileError, undefined);
    assert.equal(outcome.status, 'landed', `${outcome.status} at ${outcome.impactSpeed}`);
    assert.equal(outcome.fault, null);
    assert.equal(outcome.warnings.length, 0);
    assert.ok(outcome.time < 40, `a drill should be quick: ${outcome.time} s`);
  });

  test(`${drill.code}: its answer is not an answer to LM-1`, () => {
    assert.notEqual(fly(answer(drill), lm1).outcome.status, 'landed');
  });
}

test('TR-5: the code tab shows exactly what the blocks compile to', () => {
  const drill = missionById('tr5-code');
  assert.equal(compileSavedBlocks(drill, BLOCK_STARTERS[drill.id]), drill.starterCode);
});

test('training: the figures quoted in the steps are the real ones', () => {
  const speed = (id, source) => fly(source ?? missionById(id).starterCode, missionById(id)).outcome.impactSpeed;
  assert.equal(speed('tr1-number').toFixed(0), '4');
  assert.equal(speed('tr2-plug').toFixed(1), '2.9');
  assert.equal(speed('tr5-code').toFixed(2), '2.85');
  // "Eases down at a third of a metre a second."
  assert.ok(Math.abs(speed('tr2-plug', answer(missionById('tr2-plug'))) - 0.33) < 0.05);
  // TR-1: "try 0.1 and 0.3, to see both ways of getting it wrong".
  const constant = (t) => fly(`function tick() { return { throttle: ${t} }; }`, missionById('tr1-number')).outcome.status;
  assert.equal(constant(0.1), 'hard');
  assert.notEqual(constant(0.3), 'landed');
});

test('TR-4: setting fell after last, the mistake the steps warn about, does not land', () => {
  const drill = missionById('tr4-remember');
  const saved = structuredClone(TRAINING_SOLUTIONS[drill.id]);
  const tick = saved.blocks.blocks.find((block) => block.type === 'lander_tick');
  const setFell = tick.inputs.DO.block;
  const setLast = setFell.next.block;
  // Swap the first two statements.
  tick.inputs.DO.block = { ...setLast, next: { block: { ...setFell, next: setLast.next } } };
  assert.notEqual(fly(compileSavedBlocks(drill, saved), drill).outcome.status, 'landed');
});

test('reference: the readings listed for the code editor are the sensors the blocks offer', async () => {
  const { readingsFor, commandsFor, constantsFor } = await import('../src/ui/reference.js');
  const { sensorsFor, toolboxFor } = await import('../src/blocks/definitions.js');
  for (const mission of [...TRAINING, ...MISSIONS, ...TRIALS]) {
    const listed = readingsFor(mission).map(([name]) => name.replace('sensors.', '')).sort();
    const fitted = sensorsFor(mission).map(([, key]) => key).sort();
    assert.deepEqual(listed, fitted, mission.code);
    // Every command listed has a block, and the other way about.
    const toolbox = JSON.stringify(toolboxFor(mission));
    for (const [name] of commandsFor(mission)) {
      if (name === 'yaw') continue; // checked below: offered on 3D autopilot missions only
      assert.ok(toolbox.includes(`"lander_set_${name}"`), `${mission.code}: ${name}`);
    }
    assert.equal(commandsFor(mission).some(([name]) => name === 'yaw'), toolbox.includes('"lander_set_yaw"'), mission.code);
    assert.equal(constantsFor(mission).some(([name]) => name === 'LANDER.maxPitchAccel'), Boolean(mission.attitude));
  }
});
