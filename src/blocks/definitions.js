// The lander's own blocks, and how each turns into JavaScript.
//
// Blocks are only another way of writing the same program the code editor
// holds: they compile to a tick(sensors) function and run through exactly
// the same sandbox and simulation. This module has no DOM dependencies, so
// the Node tests can generate and fly block programs too.

// The full 'blockly' entry point registers the standard blocks and English text.
import * as Blockly from 'blockly';
import { javascriptGenerator, Order } from 'blockly/javascript';

const ALL_SENSORS = [
  ['altitude', 'altitude'],
  ['vertical velocity', 'velocity'],
  ['offset from pad', 'offset'],
  ['cross offset (z)', 'cross'],
  ['drift', 'drift'],
  ['cross drift (z)', 'crossDrift'],
  ['pitch', 'pitch'],
  ['roll', 'roll'],
  ['yaw', 'yaw'],
  ['pitch rate', 'pitchRate'],
  ['roll rate', 'rollRate'],
  ['yaw rate', 'yawRate'],
  ['radar age', 'age'],
  ['gyro age', 'gyroAge'],
  ['fuel', 'fuel'],
  ['time', 'time'],
];

const CONSTANTS = [
  ['GRAVITY', 'GRAVITY'],
  ['DT (seconds per tick)', 'DT'],
  ['dry mass', 'LANDER.dryMass'],
  ['max thrust', 'LANDER.maxThrust'],
  ['exhaust velocity', 'LANDER.exhaustVelocity'],
  ['max pitch acceleration', 'LANDER.maxPitchAccel'],
];

// The sensor list offered depends on what the current mission has fitted.
let currentMission = null;

export function setBlockMission(mission) {
  currentMission = mission;
}

/**
 * Run something with every sensor on offer, whatever the current mission
 * has fitted. The guide's example blocks are loaded this way, so that an
 * example reading the velocity still says so on a mission without one.
 */
export function withAllSensors(work) {
  const previous = currentMission;
  currentMission = null;
  try {
    return work();
  } finally {
    currentMission = previous;
  }
}

export const SENSOR_LABELS = Object.fromEntries(ALL_SENSORS.map(([label, key]) => [key, label]));

export function sensorsFor(mission) {
  if (!mission) return ALL_SENSORS;
  const fitted = new Set(['altitude', 'fuel', 'time']);
  if (mission.sensors.velocity) fitted.add('velocity');
  const threeD = mission.dims === 3;
  if (mission.sensors.horizontal) ['offset', 'drift'].forEach((s) => fitted.add(s));
  if (mission.sensors.horizontal && threeD) ['cross', 'crossDrift'].forEach((s) => fitted.add(s));
  if (mission.attitude) ['pitch', 'pitchRate'].forEach((s) => fitted.add(s));
  if (mission.attitude && threeD) ['roll', 'rollRate', 'yaw', 'yawRate'].forEach((s) => fitted.add(s));
  if (mission.sensors.lag?.radar) fitted.add('age');
  if (mission.sensors.lag?.gyros) fitted.add('gyroAge');
  return ALL_SENSORS.filter(([, key]) => fitted.has(key));
}

// ---------------------------------------------------------------------
// Block shapes
// ---------------------------------------------------------------------

Blockly.Blocks['lander_tick'] = {
  init() {
    this.appendDummyInput().appendField('every tick (20 times a second)');
    this.appendStatementInput('DO');
    this.setStyle('hat_blocks');
    this.setTooltip('Runs over and over during the flight. Read the sensors and set the engine here.');
  },
};

Blockly.Blocks['lander_setup'] = {
  init() {
    this.appendDummyInput().appendField('on the first tick only');
    this.appendStatementInput('DO');
    this.setStyle('hat_blocks');
    this.setTooltip('Runs once, at release, before the first "every tick". Use it to give variables a starting value.');
  },
};

function commandBlock(type, label, tooltip) {
  Blockly.Blocks[type] = {
    init() {
      this.appendValueInput('VALUE').setCheck('Number').appendField(label);
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setStyle('lander_blocks');
      this.setTooltip(tooltip);
    },
  };
}

commandBlock('lander_set_throttle', 'set throttle to', 'Main engine: 0 is off, 1 is full thrust.');
commandBlock('lander_set_pitch', 'set pitch to', 'Degrees to lean. The autopilot turns the lander to this angle.');
commandBlock('lander_set_rcs', 'set rcs to', 'Pitch thrusters, -1 to 1. Speeds the rotation up or slows it down.');
commandBlock('lander_set_roll', 'set roll to', 'Degrees to lean toward +z. The autopilot turns the lander to this angle.');
commandBlock('lander_set_yaw', 'set yaw to', 'Heading in degrees for the autopilot to turn the lander to.');
commandBlock('lander_set_rcsRoll', 'set rcsRoll to', 'Roll thrusters, -1 to 1.');
commandBlock('lander_set_rcsYaw', 'set rcsYaw to', 'Yaw thrusters, -1 to 1.');

Blockly.Blocks['lander_sensor'] = {
  init() {
    this.appendDummyInput().appendField(new Blockly.FieldDropdown(() => sensorsFor(currentMission)), 'SENSOR');
    this.setOutput(true, 'Number');
    this.setStyle('sensor_blocks');
    this.setTooltip('A sensor reading, fresh every tick.');
  },
};

// Fault missions only: has this sensor stopped reporting (is it NaN)?
Blockly.Blocks['lander_sensor_dead'] = {
  init() {
    this.appendDummyInput()
      .appendField(new Blockly.FieldDropdown(() => sensorsFor(currentMission)), 'SENSOR')
      .appendField('is dead');
    this.setOutput(true, 'Boolean');
    this.setStyle('sensor_blocks');
    this.setTooltip('True when the sensor has nothing to report. A dead sensor reads NaN, which poisons any sum it is used in.');
  },
};

Blockly.Blocks['lander_constant'] = {
  init() {
    this.appendDummyInput().appendField(new Blockly.FieldDropdown(CONSTANTS), 'CONSTANT');
    this.setOutput(true, 'Number');
    this.setStyle('sensor_blocks');
    this.setTooltip('A fixed fact about the lander or the Moon.');
  },
};

Blockly.Blocks['lander_mass'] = {
  init() {
    this.appendDummyInput().appendField('mass now');
    this.setOutput(true, 'Number');
    this.setStyle('sensor_blocks');
    this.setTooltip('Dry mass plus the fuel still on board, in kg.');
  },
};

Blockly.Blocks['lander_minmax'] = {
  init() {
    this.appendValueInput('A')
      .setCheck('Number')
      .appendField(
        new Blockly.FieldDropdown([
          ['smaller of', 'min'],
          ['larger of', 'max'],
        ]),
        'OP',
      );
    this.appendValueInput('B').setCheck('Number').appendField('and');
    this.setInputsInline(true);
    this.setOutput(true, 'Number');
    this.setStyle('math_blocks');
  },
};

Blockly.Blocks['lander_sign'] = {
  init() {
    this.appendValueInput('NUM').setCheck('Number').appendField('sign of');
    this.setOutput(true, 'Number');
    this.setStyle('math_blocks');
    this.setTooltip('-1 for a negative number, 1 for a positive one, 0 for zero.');
  },
};

Blockly.Blocks['lander_log'] = {
  init() {
    this.appendValueInput('VALUE').appendField('log').appendField(new Blockly.FieldTextInput('value'), 'LABEL');
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setStyle('lander_blocks');
    this.setTooltip('Writes a line to the flight log.');
  },
};

// Lists. A deliberately small set: enough to keep a record of what the
// program has commanded or believed and to step back through it. A list
// lives in an ordinary variable, set to "an empty list" on the first tick.
const listField = (name) => new Blockly.FieldVariable(name);

Blockly.Blocks['lander_list_new'] = {
  init() {
    this.appendDummyInput().appendField('an empty list');
    this.setOutput(true, null);
    this.setStyle('list_blocks');
    this.setTooltip('A list with nothing in it. Set a variable to this in "on the first tick only", then add to it every tick.');
  },
};

Blockly.Blocks['lander_list_add'] = {
  init() {
    this.appendValueInput('VALUE').appendField('add');
    this.appendDummyInput().appendField('to the end of').appendField(listField('list'), 'LIST');
    this.setInputsInline(true);
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setStyle('list_blocks');
    this.setTooltip('Puts a value on the end of a list. The variable must already hold a list.');
  },
};

Blockly.Blocks['lander_list_length'] = {
  init() {
    this.appendDummyInput().appendField('length of').appendField(listField('list'), 'LIST');
    this.setOutput(true, 'Number');
    this.setStyle('list_blocks');
    this.setTooltip('How many items the list holds.');
  },
};

Blockly.Blocks['lander_list_get'] = {
  init() {
    this.appendValueInput('N').setCheck('Number').appendField('item');
    this.appendDummyInput().appendField('from the end of').appendField(listField('list'), 'LIST');
    this.setInputsInline(true);
    this.setOutput(true, null);
    this.setStyle('list_blocks');
    this.setTooltip('Item 1 from the end is the newest, item 2 the one before it, and so on. Asking for more items than the list holds gives nothing, and arithmetic on nothing gives NaN.');
  },
};

Blockly.Blocks['lander_list_each_last'] = {
  init() {
    this.appendDummyInput().appendField('for each').appendField(listField('item'), 'ITEM').appendField('of the last');
    this.appendValueInput('N').setCheck('Number');
    this.appendDummyInput().appendField('items of').appendField(listField('list'), 'LIST').appendField('oldest first');
    this.appendStatementInput('DO');
    this.setInputsInline(true);
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setStyle('list_blocks');
    this.setTooltip('Runs the blocks inside once for each of the newest items in the list, starting with the oldest of them. If the list is shorter, it uses what there is.');
  },
};

Blockly.Blocks['lander_list_trim'] = {
  init() {
    this.appendValueInput('N').setCheck('Number').appendField('keep only the last');
    this.appendDummyInput().appendField('items of').appendField(listField('list'), 'LIST');
    this.setInputsInline(true);
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setStyle('list_blocks');
    this.setTooltip('Throws away the oldest items so the list never grows past this length.');
  },
};

// ---------------------------------------------------------------------
// Code generation
// ---------------------------------------------------------------------

// Names the generated program uses itself; player variables must avoid them.
javascriptGenerator.addReservedWords('tick,sensors,command,firstTick,LANDER,GRAVITY,DT,log');

const HATS = new Set(['lander_tick', 'lander_setup']);

javascriptGenerator.forBlock['lander_tick'] = (block, generator) => {
  // "On the first tick only" is folded into the top of tick(), so it can
  // read sensors and set commands like any other block.
  const setupBlock = block.workspace.getTopBlocks(true).find((b) => b.type === 'lander_setup' && b.isEnabled());
  const setup = setupBlock ? generator.statementToCode(setupBlock, 'DO') : '';
  const body = generator.statementToCode(block, 'DO');
  const indent = generator.INDENT;

  let code = '';
  if (setup) code += 'let firstTick = true;\n\n';
  code += 'function tick(sensors) {\n';
  code += indent + 'const command = { throttle: 0 };\n';
  if (setup) {
    code += indent + 'if (firstTick) {\n';
    code += indent + indent + 'firstTick = false;\n';
    code += generator.prefixLines(setup, indent);
    code += indent + '}\n';
  }
  code += body;
  code += indent + 'return command;\n}\n';
  return code;
};

javascriptGenerator.forBlock['lander_setup'] = () => ''; // emitted by lander_tick

for (const name of ['throttle', 'pitch', 'rcs', 'roll', 'yaw', 'rcsRoll', 'rcsYaw']) {
  javascriptGenerator.forBlock['lander_set_' + name] = (block, generator) => {
    const value = generator.valueToCode(block, 'VALUE', Order.ASSIGNMENT) || '0';
    return `command.${name} = ${value};\n`;
  };
}

javascriptGenerator.forBlock['lander_sensor'] = (block) => ['sensors.' + block.getFieldValue('SENSOR'), Order.MEMBER];

javascriptGenerator.forBlock['lander_sensor_dead'] = (block) => [
  `Number.isNaN(sensors.${block.getFieldValue('SENSOR')})`,
  Order.FUNCTION_CALL,
];

javascriptGenerator.forBlock['lander_constant'] = (block) => {
  const name = block.getFieldValue('CONSTANT');
  return [name, name.includes('.') ? Order.MEMBER : Order.ATOMIC];
};

javascriptGenerator.forBlock['lander_mass'] = () => ['LANDER.dryMass + sensors.fuel', Order.ADDITION];

javascriptGenerator.forBlock['lander_minmax'] = (block, generator) => {
  const a = generator.valueToCode(block, 'A', Order.NONE) || '0';
  const b = generator.valueToCode(block, 'B', Order.NONE) || '0';
  return [`Math.${block.getFieldValue('OP')}(${a}, ${b})`, Order.FUNCTION_CALL];
};

javascriptGenerator.forBlock['lander_sign'] = (block, generator) => {
  const value = generator.valueToCode(block, 'NUM', Order.NONE) || '0';
  return [`Math.sign(${value})`, Order.FUNCTION_CALL];
};

javascriptGenerator.forBlock['lander_log'] = (block, generator) => {
  const value = generator.valueToCode(block, 'VALUE', Order.NONE) || "''";
  return `log(${JSON.stringify(block.getFieldValue('LABEL'))}, ${value});\n`;
};

const listName = (block, generator, field = 'LIST') => generator.getVariableName(block.getFieldValue(field));
const count = (block, generator) => {
  const n = generator.valueToCode(block, 'N', Order.NONE) || '0';
  return /^\d+$/.test(n) ? n : `Math.round(${n})`; // whole numbers need no rounding
};

javascriptGenerator.forBlock['lander_list_new'] = () => ['[]', Order.ATOMIC];

javascriptGenerator.forBlock['lander_list_add'] = (block, generator) => {
  const value = generator.valueToCode(block, 'VALUE', Order.NONE) || '0';
  return `${listName(block, generator)}.push(${value});\n`;
};

javascriptGenerator.forBlock['lander_list_length'] = (block, generator) => [`${listName(block, generator)}.length`, Order.MEMBER];

javascriptGenerator.forBlock['lander_list_get'] = (block, generator) => {
  const list = listName(block, generator);
  return [`${list}[${list}.length - ${count(block, generator)}]`, Order.MEMBER];
};

javascriptGenerator.forBlock['lander_list_each_last'] = (block, generator) => {
  const list = listName(block, generator);
  const item = listName(block, generator, 'ITEM');
  const body = generator.statementToCode(block, 'DO');
  return `for (${item} of ${list}.slice(Math.max(0, ${list}.length - ${count(block, generator)}))) {\n${body}}\n`;
};

javascriptGenerator.forBlock['lander_list_trim'] = (block, generator) => {
  const list = listName(block, generator);
  return `${list}.splice(0, Math.max(0, ${list}.length - ${count(block, generator)}));\n`;
};

/**
 * Compile a workspace to a flight program. Only blocks under one of the two
 * hat blocks count; loose blocks lying on the workspace are ignored.
 */
export function generateProgram(workspace) {
  javascriptGenerator.init(workspace);
  const tickBlock = workspace.getTopBlocks(true).find((b) => b.type === 'lander_tick' && b.isEnabled());
  let body = tickBlock ? javascriptGenerator.blockToCode(tickBlock) : '';
  if (Array.isArray(body)) body = body[0];
  const code = javascriptGenerator.finish(body);
  return code.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Compile a saved workspace without showing it (used for starters and tests). */
export function compileSavedBlocks(mission, saved) {
  const previous = currentMission;
  currentMission = mission;
  const workspace = new Blockly.Workspace();
  try {
    Blockly.serialization.workspaces.load(saved, workspace);
    return generateProgram(workspace);
  } finally {
    workspace.dispose();
    currentMission = previous;
  }
}

export function isHat(block) {
  return HATS.has(block.type);
}

// ---------------------------------------------------------------------
// Toolbox
// ---------------------------------------------------------------------

const number = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });

export function toolboxFor(mission) {
  const commands = [{ kind: 'block', type: 'lander_set_throttle', inputs: { VALUE: number(0) } }];
  const threeD = mission.dims === 3;
  const offer = (name) => commands.push({ kind: 'block', type: 'lander_set_' + name, inputs: { VALUE: number(0) } });
  if (mission.attitude === 'hold') {
    offer('pitch');
    if (threeD) ['roll', 'yaw'].forEach(offer);
  }
  if (mission.attitude === 'rcs') {
    offer('rcs');
    if (threeD) ['rcsRoll', 'rcsYaw'].forEach(offer);
  }

  return {
    kind: 'categoryToolbox',
    contents: [
      {
        kind: 'category',
        name: 'Lander',
        categorystyle: 'lander_category',
        contents: [
          ...commands,
          { kind: 'block', type: 'lander_sensor' },
          ...(mission.faults ? [{ kind: 'block', type: 'lander_sensor_dead' }] : []),
          { kind: 'block', type: 'lander_mass' },
          { kind: 'block', type: 'lander_constant' },
          { kind: 'block', type: 'lander_log', inputs: { VALUE: { shadow: { type: 'lander_sensor' } } } },
          { kind: 'block', type: 'lander_setup' },
        ],
      },
      {
        kind: 'category',
        name: 'Logic',
        categorystyle: 'logic_category',
        contents: [
          { kind: 'block', type: 'controls_if' },
          { kind: 'block', type: 'controls_if', extraState: { hasElse: true } },
          { kind: 'block', type: 'logic_compare', inputs: { B: number(0) } },
          { kind: 'block', type: 'logic_operation' },
          { kind: 'block', type: 'logic_negate' },
        ],
      },
      {
        kind: 'category',
        name: 'Math',
        categorystyle: 'math_category',
        contents: [
          { kind: 'block', type: 'math_number', fields: { NUM: 0 } },
          { kind: 'block', type: 'math_arithmetic', inputs: { A: number(1), B: number(1) } },
          { kind: 'block', type: 'math_single', fields: { OP: 'NEG' }, inputs: { NUM: number(1) } },
          { kind: 'block', type: 'math_single', fields: { OP: 'ROOT' }, inputs: { NUM: number(9) } },
          { kind: 'block', type: 'math_single', fields: { OP: 'ABS' }, inputs: { NUM: number(1) } },
          { kind: 'block', type: 'lander_sign', inputs: { NUM: number(1) } },
          { kind: 'block', type: 'math_constrain', inputs: { VALUE: number(0), LOW: number(0), HIGH: number(1) } },
          { kind: 'block', type: 'lander_minmax', inputs: { A: number(0), B: number(1) } },
          { kind: 'block', type: 'math_trig', inputs: { NUM: number(45) } },
          { kind: 'block', type: 'math_atan2', inputs: { X: number(1), Y: number(1) } },
        ],
      },
      {
        kind: 'category',
        name: 'Lists',
        categorystyle: 'list_category',
        contents: [
          { kind: 'block', type: 'lander_list_new' },
          { kind: 'block', type: 'lander_list_add', inputs: { VALUE: number(0) } },
          { kind: 'block', type: 'lander_list_each_last', inputs: { N: number(10) } },
          { kind: 'block', type: 'lander_list_get', inputs: { N: number(1) } },
          { kind: 'block', type: 'lander_list_length' },
          { kind: 'block', type: 'lander_list_trim', inputs: { N: number(100) } },
        ],
      },
      { kind: 'category', name: 'Variables', categorystyle: 'variable_category', custom: 'VARIABLE' },
    ],
  };
}

export { Blockly };
