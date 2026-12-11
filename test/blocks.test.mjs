import test from 'node:test';
import assert from 'node:assert/strict';

import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { MISSIONS, missionById } from '../src/sim/missions.js';
import { compileSavedBlocks, sensorsFor, toolboxFor } from '../src/blocks/definitions.js';
import { BLOCK_STARTERS, BLOCK_SOLUTION_M1, TILT_VARIABLES, tiltGuidance, build as b } from '../src/blocks/starters.js';

const compile = (state, mission) => compileSavedBlocks(mission, state);

for (const mission of MISSIONS) {
  test(`${mission.code}: block starter ends the same way as the text starter`, () => {
    // A mission may borrow the block starter of the mission before it.
    const code = compile(BLOCK_STARTERS[mission.blocksFrom ?? mission.id], mission);
    const blocks = compileAndFly(code, mission, runFlight);
    const text = compileAndFly(mission.starterCode, mission, runFlight);
    assert.equal(blocks.compileError, undefined, blocks.compileError + '\n' + code);
    assert.equal(blocks.outcome.fault, null, code);
    assert.equal(blocks.outcome.warnings.length, text.outcome.warnings.length, code);
    if (!mission.blocksFrom) assert.equal(blocks.outcome.status, text.outcome.status, code);
    assert.notEqual(blocks.outcome.status, 'landed');
  });

  test(`${mission.code}: toolbox only offers what the mission has fitted`, () => {
    const types = JSON.stringify(toolboxFor(mission));
    assert.equal(types.includes('lander_set_pitch'), mission.attitude === 'hold');
    assert.equal(types.includes('lander_set_rcs"'), mission.attitude === 'rcs');
    assert.equal(types.includes('lander_set_roll'), mission.attitude === 'hold' && mission.dims === 3);
    assert.equal(types.includes('lander_set_rcsYaw'), mission.attitude === 'rcs' && mission.dims === 3);
    const sensors = sensorsFor(mission).map(([, key]) => key);
    assert.equal(sensors.includes('velocity'), Boolean(mission.sensors.velocity));
    assert.equal(sensors.includes('offset'), Boolean(mission.sensors.horizontal));
    assert.equal(sensors.includes('pitch'), Boolean(mission.attitude));
    assert.equal(sensors.includes('cross'), mission.dims === 3);
    assert.equal(sensors.includes('yawRate'), mission.dims === 3);
    assert.equal(types.includes('lander_sensor_dead'), Boolean(mission.faults));
  });
}

test('a block program can land LM-1', () => {
  const mission = missionById('m1-hover');
  const code = compile(BLOCK_SOLUTION_M1, mission);
  console.log(code.replace(/^/gm, '    '));
  const { outcome } = compileAndFly(code, mission, runFlight);
  assert.equal(outcome.status, 'landed');
});

test('block variables keep their value between ticks, and setup runs once', () => {
  const mission = missionById('m1-hover');
  const state = {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: 'lander_setup',
          inputs: { DO: { block: { type: 'variables_set', fields: { VAR: { id: 'count' } }, inputs: { VALUE: { block: { type: 'math_number', fields: { NUM: 100 } } } } } } },
        },
        {
          type: 'lander_tick',
          inputs: {
            DO: {
              block: {
                type: 'variables_set',
                fields: { VAR: { id: 'count' } },
                inputs: {
                  VALUE: {
                    block: {
                      type: 'math_arithmetic',
                      fields: { OP: 'ADD' },
                      inputs: {
                        A: { block: { type: 'variables_get', fields: { VAR: { id: 'count' } } } },
                        B: { block: { type: 'math_number', fields: { NUM: 1 } } },
                      },
                    },
                  },
                },
                next: {
                  block: {
                    type: 'lander_log',
                    fields: { LABEL: 'count' },
                    inputs: { VALUE: { block: { type: 'variables_get', fields: { VAR: { id: 'count' } } } } },
                  },
                },
              },
            },
          },
        },
      ],
    },
    variables: [{ name: 'count', id: 'count' }],
  };
  const { outcome } = compileAndFly(compile(state, mission), mission, runFlight);
  assert.deepEqual(
    outcome.logs.slice(0, 3).map((entry) => entry.message),
    ['count 101', 'count 102', 'count 103'],
  );
});

test('loose blocks outside the hats are ignored, and no tick hat is a compile error', () => {
  const mission = missionById('m1-hover');
  const loose = { type: 'lander_set_throttle', x: 300, y: 300, inputs: { VALUE: { block: { type: 'math_number', fields: { NUM: 1 } } } } };
  const withLoose = structuredClone(BLOCK_SOLUTION_M1);
  withLoose.blocks.blocks.push(loose);
  assert.equal(compileAndFly(compile(withLoose, mission), mission, runFlight).outcome.status, 'landed');

  const onlyLoose = { blocks: { languageVersion: 0, blocks: [loose] } };
  assert.ok(compileAndFly(compile(onlyLoose, mission), mission, runFlight).compileError);
});

test('a player variable cannot collide with names the program uses', () => {
  const mission = missionById('m1-hover');
  const state = structuredClone(BLOCK_SOLUTION_M1);
  state.variables = [{ name: 'command', id: 'target' }];
  const code = compile(state, mission);
  assert.equal(compileAndFly(code, mission, runFlight).outcome.status, 'landed', code);
});

// The tilt reference program from solutions.mjs, rebuilt from toolbox blocks,
// to prove the blocks on offer are enough for the hardest kind of mission.
const TILT_SOLUTION = b.program({ variables: TILT_VARIABLES, tick: tiltGuidance() });

test('a block program can land a tilt mission (LM-4)', () => {
  const mission = missionById('m4-sideways');
  const code = compile(TILT_SOLUTION, mission);
  const { outcome, compileError } = compileAndFly(code, mission, runFlight);
  assert.equal(compileError, undefined, code);
  assert.equal(outcome.status, 'landed', `${outcome.status} offset ${outcome.offset} drift ${outcome.drift}\n${code}`);
});

// LM-9's answer in blocks: keep a running altitude, updated from the altimeter
// when it has lock and from velocity when it does not, and steer by that.
test('a block program can ride out a dead sensor (LM-9)', () => {
  const mission = missionById('m9-lost-lock');
  const swapAltitude = (block) =>
    JSON.parse(
      JSON.stringify(block).replaceAll(
        JSON.stringify(b.sensor('altitude')),
        JSON.stringify(b.getVar('height')),
      ),
    );
  const state = b.program({
    variables: [...TILT_VARIABLES, 'height'],
    tick: [
      b.ifElse(
        b.dead('altitude'),
        [b.setVar('height', b.add(b.getVar('height'), b.mul(b.sensor('velocity'), b.constant('DT'))))],
        [b.setVar('height', b.sensor('altitude'))],
      ),
      ...tiltGuidance().map(swapAltitude),
    ],
  });
  const code = compile(state, mission);
  const { outcome, compileError } = compileAndFly(code, mission, runFlight);
  assert.equal(compileError, undefined, code);
  assert.equal(outcome.status, 'landed', outcome.status + '\n' + code);
});

test('the LM-11 block starter is what it says: a block program that lands LM-10', () => {
  const mission = missionById('m10-sensor-out');
  const code = compile(BLOCK_STARTERS['m11-lying'], mission);
  const { outcome, compileError } = compileAndFly(code, mission, runFlight);
  assert.equal(compileError, undefined, code);
  assert.equal(outcome.status, 'landed', outcome.status + '\n' + code);
});

test('a block program can land a 3D mission (LM-7): the LM-13 block starter is a working LM-7 program', () => {
  const mission = missionById('m7-two-axes');
  const code = compile(BLOCK_STARTERS['m13-east'], mission);
  const { outcome, compileError } = compileAndFly(code, mission, runFlight);
  assert.equal(compileError, undefined, code);
  assert.equal(outcome.status, 'landed', outcome.status + '\n' + code);
});

test('LM-15, LM-16 and LM-17 block starters are the working earlier programs the briefings describe', () => {
  const lands = (starterId, missionId) => {
    const mission = missionById(missionId);
    const result = compileAndFly(compile(BLOCK_STARTERS[starterId], mission), mission, runFlight);
    assert.equal(result.outcome.status, 'landed', `${starterId} on ${missionId}: ${result.outcome.status}`);
  };
  lands('m15-old-news', 'm2-fuel');
  lands('m16-tail', 'm6-rcs');
  lands(missionById('m17-needles').blocksFrom, 'm4-sideways');
  // The age readings are on offer where there is a delay, and only there.
  const names = (id) => sensorsFor(missionById(id)).map(([, key]) => key);
  assert.ok(names('m15-old-news').includes('age') && !names('m15-old-news').includes('gyroAge'));
  assert.ok(names('m16-tail').includes('gyroAge') && !names('m16-tail').includes('age'));
  assert.ok(!names('m4-sideways').includes('age'));
});

test('list blocks: LM-15 and LM-16 can be solved in blocks', async () => {
  const { BLOCK_SOLUTION_M15, BLOCK_SOLUTION_M16 } = await import('../src/blocks/starters.js');
  for (const [id, saved] of [['m15-old-news', BLOCK_SOLUTION_M15], ['m16-tail', BLOCK_SOLUTION_M16]]) {
    const mission = missionById(id);
    const code = compile(saved, mission);
    const result = compileAndFly(code, mission, runFlight);
    assert.equal(result.compileError, undefined, result.compileError + '\n' + code);
    assert.equal(result.outcome.fault, null, result.outcome.fault + '\n' + code);
    assert.equal(result.outcome.status, 'landed', code);
  }
  console.log(compile(BLOCK_SOLUTION_M15, missionById('m15-old-news')));
});

test('list blocks generate plain JavaScript and behave at the edges', () => {
  const mission = missionById('m1-hover');
  const saved = b.program({
    variables: ['seen', 'each', 'total'],
    setup: [b.setVar('seen', b.emptyList())],
    tick: [
      b.addTo('seen', b.sensor('time')),
      b.trim(b.num(3), 'seen'),
      b.setVar('total', b.num(0)),
      // Asking for more items than there are uses what there is.
      b.eachLast('each', b.num(50), 'seen', [b.setVar('total', b.add(b.getVar('total'), b.num(1)))]),
      { type: 'lander_log', fields: { LABEL: 'n' }, inputs: { VALUE: { block: b.getVar('total') } } },
      { type: 'lander_log', fields: { LABEL: 'len' }, inputs: { VALUE: { block: b.lengthOf('seen') } } },
      { type: 'lander_log', fields: { LABEL: 'newest' }, inputs: { VALUE: { block: b.fromEnd(b.num(1), 'seen') } } },
      b.command('throttle', b.num(0)),
    ],
  });
  const code = compile(saved, mission);
  assert.match(code, /seen\.push\(sensors\.time\);/);
  assert.match(code, /for \(each of seen\.slice\(Math\.max\(0, seen\.length - 50\)\)\)/);
  const { outcome } = compileAndFly(code, mission, runFlight);
  assert.equal(outcome.fault, null, outcome.fault + '\n' + code);
  const at = (i) => outcome.logs[i].message;
  assert.equal(at(0), 'n 1');       // first tick: one item
  assert.equal(at(1), 'len 1');
  assert.equal(at(3 * 4), 'n 3');   // fifth tick: trimmed to three
  assert.equal(at(3 * 4 + 1), 'len 3');
  assert.equal(at(3 * 4 + 2), 'newest 0.200');
  // The Lists drawer is offered on every mission.
  assert.ok(JSON.stringify(toolboxFor(mission)).includes('lander_list_each_last'));
});
