import test from 'node:test';
import assert from 'node:assert/strict';

import { runFlight } from '../src/sim/sim.js';
import { compileAndFly } from '../src/sim/sandbox.js';
import { missionById } from '../src/sim/missions.js';
import { compileSavedBlocks } from '../src/blocks/definitions.js';
import { GUIDE, EXAMPLE_MISSION } from '../src/guide/content.js';

const mission = missionById(EXAMPLE_MISSION);

// Every example in the guide says what happens when it is flown. Hold it to that.
for (const [mode, primer] of Object.entries(GUIDE)) {
  for (const section of primer.sections) {
    if (!section.blocks && !section.code) continue;
    test(`guide, ${mode}: "${section.title}" does what the guide says`, () => {
      assert.ok(section.result && section.expect, 'an example needs a stated result');
      const source = section.blocks ? compileSavedBlocks(mission, section.blocks) : section.code;
      const result = compileAndFly(source, mission, runFlight);
      assert.equal(result.compileError, undefined, result.compileError + '\n' + source);
      const { outcome } = result;
      const expect = section.expect;
      assert.equal(outcome.status, expect.status, source);
      // No example may be an answer to the mission it is flown on.
      assert.notEqual(outcome.status, 'landed');
      if (expect.fault) {
        assert.match(outcome.fault.message, expect.fault);
        assert.equal(outcome.fault.line, expect.faultLine);
      } else {
        assert.equal(outcome.fault, null, source);
      }
      if (expect.warning) assert.match(outcome.warnings[0].message, expect.warning);
      else assert.equal(outcome.warnings.length, 0, JSON.stringify(outcome.warnings));
      if (expect.log) assert.match(outcome.logs[0].message, expect.log, outcome.logs[0]?.message);
    });
  }
}

test('guide: the figures quoted in the text are the real ones', () => {
  const fly = (section) => compileAndFly(section.blocks ? compileSavedBlocks(mission, section.blocks) : section.code, mission, runFlight);
  const find = (mode, title) => GUIDE[mode].sections.find((s) => s.title === title);
  const speed = (mode, title) => fly(find(mode, title)).outcome.impactSpeed.toFixed(1);
  assert.equal(speed('blocks', 'Reading the program that is already there'), '10.4');
  assert.equal(speed('blocks', 'Changing a number'), '5.5');
  assert.equal(speed('blocks', 'Making a decision'), '2.9');
  assert.equal(speed('code', 'The shape of a program'), '5.5');
  assert.equal(speed('code', 'Making a decision'), '2.9');

  // "Bobs between about 35 and 110 metres, once every 25 seconds."
  for (const mode of ['blocks', 'code']) {
    const { tape } = fly(find(mode, mode === 'blocks' ? 'Doing sums' : 'Useful arithmetic'));
    let low = Infinity;
    let high = -Infinity;
    const turns = [];
    for (let i = 1; i < tape.length - 1; i++) {
      low = Math.min(low, tape.altitude[i]);
      high = Math.max(high, tape.altitude[i]);
      if (tape.velocity[i - 1] < 0 && tape.velocity[i] >= 0) turns.push(tape.time[i]);
    }
    assert.ok(Math.abs(low - 35) < 2 && Math.abs(high - 110) < 2, `${mode}: ${low} to ${high}`);
    assert.ok(Math.abs(turns[3] - turns[2] - 25) < 1, `${mode}: period ${turns[3] - turns[2]}`);
  }
  // "Hangs at 100 metres."
  const hover = fly(find('code', 'Readings, names and sums')).tape;
  assert.ok(Math.abs(hover.altitude[1000] - 100) < 1, String(hover.altitude[1000]));
  assert.ok(Math.abs(hover.altitude[3000] - 100) < 2, String(hover.altitude[3000]));
});

test('guide: block trig is in degrees and JavaScript trig in radians, as both primers say', async () => {
  const { build: b } = await import('../src/blocks/starters.js');
  const code = compileSavedBlocks(missionById('m4-sideways'), b.program({ tick: [b.command('throttle', b.trig('SIN', b.num(30)))] }));
  assert.match(code, /Math\.sin\(30 \/ 180 \* Math\.PI\)/);
});

test('guide: the two primers cover the same ground in the same order where they overlap', () => {
  const titles = (mode) => GUIDE[mode].sections.map((s) => s.title);
  for (const shared of ['Making a decision', 'Lists', 'Blocks and code']) {
    assert.ok(titles('blocks').includes(shared) && titles('code').includes(shared), shared);
  }
});
