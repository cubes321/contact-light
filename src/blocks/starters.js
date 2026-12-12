// Starter programs written as blocks, one per mission. Each mirrors that
// mission's text starter (see sim/missions.js) and fails in the same way.
//
// The helpers below build Blockly's saved-workspace JSON, so a program reads
// roughly like the arithmetic it represents.

const num = (n) => ({ type: 'math_number', fields: { NUM: n } });
const sensor = (name) => ({ type: 'lander_sensor', fields: { SENSOR: name } });
const constant = (name) => ({ type: 'lander_constant', fields: { CONSTANT: name } });
const mass = () => ({ type: 'lander_mass' });

const arithmetic = (OP) => (a, b) => ({
  type: 'math_arithmetic',
  fields: { OP },
  inputs: { A: { block: a }, B: { block: b } },
});
const add = arithmetic('ADD');
const sub = arithmetic('MINUS');
const mul = arithmetic('MULTIPLY');
const div = arithmetic('DIVIDE');
const neg = (a) => ({ type: 'math_single', fields: { OP: 'NEG' }, inputs: { NUM: { block: a } } });

const lessThan = (a, b) => ({ type: 'logic_compare', fields: { OP: 'LT' }, inputs: { A: { block: a }, B: { block: b } } });
const constrain = (value, low, high) => ({
  type: 'math_constrain',
  inputs: { VALUE: { block: value }, LOW: { block: low }, HIGH: { block: high } },
});

const getVar = (name) => ({ type: 'variables_get', fields: { VAR: { id: name } } });
const setVar = (name, value) => ({ type: 'variables_set', fields: { VAR: { id: name } }, inputs: { VALUE: { block: value } } });
const command = (what, value) => ({ type: 'lander_set_' + what, inputs: { VALUE: { block: value } } });

// Chain statement blocks one under another.
function sequence(blocks) {
  let head = null;
  for (let i = blocks.length - 1; i >= 0; i--) {
    head = head ? { ...blocks[i], next: { block: head } } : { ...blocks[i] };
  }
  return head;
}

const ifElse = (condition, then, otherwise) => ({
  type: 'controls_if',
  extraState: { hasElse: true },
  inputs: { IF0: { block: condition }, DO0: { block: sequence(then) }, ELSE: { block: sequence(otherwise) } },
});

function program({ variables = [], setup = null, tick }) {
  const blocks = [{ type: 'lander_tick', x: 16, y: setup ? 110 : 16, deletable: false, inputs: { DO: { block: sequence(tick) } } }];
  if (setup) blocks.unshift({ type: 'lander_setup', x: 16, y: 16, inputs: { DO: { block: sequence(setup) } } });
  return {
    blocks: { languageVersion: 0, blocks },
    variables: variables.map((name) => ({ name, id: name })),
  };
}

// A descent that slows as it nears the ground: target = -(0.5 + 0.1 x altitude),
// throttle = mass x (GRAVITY + 0.8 x (target - velocity)) / max thrust.
const gentleDescent = () => [
  setVar('target', neg(add(num(0.5), mul(num(0.1), sensor('altitude'))))),
  command(
    'throttle',
    div(
      mul(mass(), add(constant('GRAVITY'), mul(num(0.8), sub(getVar('target'), sensor('velocity'))))),
      constant('LANDER.maxThrust'),
    ),
  ),
];

const single = (OP, a) => ({ type: 'math_single', fields: { OP }, inputs: { NUM: { block: a } } });
const sign = (a) => ({ type: 'lander_sign', inputs: { NUM: { block: a } } });
const pick = (OP, a, b) => ({ type: 'lander_minmax', fields: { OP }, inputs: { A: { block: a }, B: { block: b } } });
const both = (a, b) => ({ type: 'logic_operation', fields: { OP: 'AND' }, inputs: { A: { block: a }, B: { block: b } } });
const trig = (OP, a) => ({ type: 'math_trig', fields: { OP }, inputs: { NUM: { block: a } } });
// Angle in degrees of the direction (x, y), as Blockly's atan2 block gives it.
const atan2 = (x, y) => ({ type: 'math_atan2', inputs: { X: { block: x }, Y: { block: y } } });

// A complete answer to a tilt mission along x: pick a drift from the offset,
// a lean from the drift still to gain or lose, and a throttle that keeps the
// vertical part of the thrust right. Hold 30 m until over the pad.
export const TILT_VARIABLES = ['far', 'wantDrift', 'wantAx', 'wantVy', 'wantAy', 'limit'];
export const tiltGuidance = () => [
  setVar('far', single('ABS', sensor('offset'))),
  setVar(
    'wantDrift',
    neg(mul(sign(sensor('offset')), pick('min', mul(num(0.15), getVar('far')), single('ROOT', mul(num(1.2), getVar('far')))))),
  ),
  setVar('wantAx', constrain(mul(num(0.6), sub(getVar('wantDrift'), sensor('drift'))), num(-0.9), num(0.9))),
  ifElse(
    both(lessThan(getVar('far'), num(6)), lessThan(single('ABS', sensor('drift')), num(1.5))),
    [setVar('wantVy', neg(add(num(0.5), mul(num(0.12), sensor('altitude')))))],
    [setVar('wantVy', pick('min', num(2), mul(num(0.12), sub(num(30), sensor('altitude')))))],
  ),
  setVar('wantAy', pick('max', num(0.8), add(constant('GRAVITY'), mul(num(0.8), sub(getVar('wantVy'), sensor('velocity')))))),
  ifElse(lessThan(sensor('altitude'), num(4)), [setVar('limit', num(4))], [setVar('limit', num(30))]),
  command('pitch', constrain(atan2(getVar('wantAy'), getVar('wantAx')), neg(getVar('limit')), getVar('limit'))),
  command(
    'throttle',
    div(div(mul(mass(), getVar('wantAy')), pick('max', num(0.3), trig('COS', sensor('pitch')))), constant('LANDER.maxThrust')),
  ),
];

// A complete answer to a 3D autopilot mission: the tilt guidance above, run
// on both horizontal axes at once.
const square = (a) => mul(a, a);
const hypot = (a, b) => single('ROOT', add(square(a), square(b)));
const steerAxis = (far, wantDrift, wantA, offset, drift) => [
  setVar(far, single('ABS', sensor(offset))),
  setVar(
    wantDrift,
    neg(mul(sign(sensor(offset)), pick('min', mul(num(0.15), getVar(far)), single('ROOT', mul(num(1.2), getVar(far)))))),
  ),
  setVar(wantA, constrain(mul(num(0.6), sub(getVar(wantDrift), sensor(drift))), num(-0.9), num(0.9))),
];
export const TWO_AXIS_VARIABLES = ['farX', 'wantDriftX', 'wantAx', 'farZ', 'wantDriftZ', 'wantAz', 'wantVy', 'wantAy', 'limit', 'upright'];
export const twoAxisGuidance = () => [
  ...steerAxis('farX', 'wantDriftX', 'wantAx', 'offset', 'drift'),
  ...steerAxis('farZ', 'wantDriftZ', 'wantAz', 'cross', 'crossDrift'),
  ifElse(
    both(
      lessThan(hypot(sensor('offset'), sensor('cross')), num(6)),
      lessThan(hypot(sensor('drift'), sensor('crossDrift')), num(1.5)),
    ),
    [setVar('wantVy', neg(add(num(0.5), mul(num(0.12), sensor('altitude')))))],
    [setVar('wantVy', pick('min', num(2), mul(num(0.12), sub(num(30), sensor('altitude')))))],
  ),
  setVar('wantAy', pick('max', num(0.8), add(constant('GRAVITY'), mul(num(0.8), sub(getVar('wantVy'), sensor('velocity')))))),
  ifElse(lessThan(sensor('altitude'), num(4)), [setVar('limit', num(4))], [setVar('limit', num(30))]),
  command('pitch', constrain(atan2(getVar('wantAy'), getVar('wantAx')), neg(getVar('limit')), getVar('limit'))),
  command('roll', constrain(atan2(getVar('wantAy'), getVar('wantAz')), neg(getVar('limit')), getVar('limit'))),
  // How much of the thrust still points up, given both leans.
  setVar(
    'upright',
    pick(
      'max',
      num(0.3),
      div(num(1), single('ROOT', add(num(1), add(square(trig('TAN', sensor('pitch'))), square(trig('TAN', sensor('roll'))))))),
    ),
  ),
  command('throttle', div(div(mul(mass(), getVar('wantAy')), getVar('upright')), constant('LANDER.maxThrust'))),
];

// Push a thruster toward upright, and against the turn rate (PD control).
const rightWith = (thruster, angle, rate) =>
  command(
    thruster,
    div(sub(mul(num(4), sub(num(0), sensor(angle))), mul(num(4), sensor(rate))), constant('LANDER.maxPitchAccel')),
  );

// Lists.
const listVar = (name) => ({ id: name });
const emptyList = () => ({ type: 'lander_list_new' });
const addTo = (list, value) => ({ type: 'lander_list_add', fields: { LIST: listVar(list) }, inputs: { VALUE: { block: value } } });
const eachLast = (item, n, list, body) => ({
  type: 'lander_list_each_last',
  fields: { ITEM: listVar(item), LIST: listVar(list) },
  inputs: { N: { block: n }, DO: { block: sequence(body) } },
});
const fromEnd = (n, list) => ({ type: 'lander_list_get', fields: { LIST: listVar(list) }, inputs: { N: { block: n } } });
const lengthOf = (list) => ({ type: 'lander_list_length', fields: { LIST: listVar(list) } });
const trim = (n, list) => ({ type: 'lander_list_trim', fields: { LIST: listVar(list) }, inputs: { N: { block: n } } });

/** The builders, for writing other block programs (the tests use them). */
export const build = {
  emptyList, addTo, eachLast, fromEnd, lengthOf, trim, sequence,
  num, sensor, constant, mass, add, sub, mul, div, neg, lessThan, constrain,
  getVar, setVar, command, ifElse, program,
  single, sign, pick, both, trig, atan2,
  dead: (name) => ({ type: 'lander_sensor_dead', fields: { SENSOR: name } }),
  not: (a) => ({ type: 'logic_negate', inputs: { BOOL: { block: a } } }),
  ifThen: (condition, then) => ({ type: 'controls_if', inputs: { IF0: { block: condition }, DO0: { block: sequence(then) } } }),
};

export const BLOCK_STARTERS = {
  // Fall freely, then full throttle below 15 m. Too late.
  'm1-hover': program({
    tick: [ifElse(lessThan(sensor('altitude'), num(15)), [command('throttle', num(1))], [command('throttle', num(0))])],
  }),

  // Hold a steady -3 m/s all the way down. Safe, and far too thirsty.
  'm2-fuel': program({
    tick: [command('throttle', add(num(0.25), mul(num(0.5), sub(num(-3), sensor('velocity')))))],
  }),

  // Estimate velocity from the change in a noisy altimeter. Garbage in.
  'm3-noise': program({
    variables: ['lastAltitude', 'velocity', 'target'],
    setup: [setVar('lastAltitude', sensor('altitude'))],
    tick: [
      setVar('velocity', div(sub(sensor('altitude'), getVar('lastAltitude')), constant('DT'))),
      setVar('lastAltitude', sensor('altitude')),
      setVar('target', neg(add(num(1), mul(num(0.15), sensor('altitude'))))),
      command('throttle', add(num(0.25), mul(num(0.5), sub(getVar('target'), getVar('velocity'))))),
    ],
  }),

  // A soft landing with no steering: 400 m from the pad.
  'm4-sideways': program({
    variables: ['target'],
    tick: [...gentleDescent(), command('pitch', num(0))],
  }),

  // Lean against the drift, ignoring where the pad is.
  'm5-hot': program({
    variables: ['target'],
    tick: [...gentleDescent(), command('pitch', constrain(mul(num(-1.5), sensor('drift')), num(-20), num(20)))],
  }),

  // Push against the lean only. It swings for ever.
  'm6-rcs': program({
    variables: ['target'],
    tick: [...gentleDescent(), command('rcs', mul(num(0.1), sub(num(0), sensor('pitch'))))],
  }),

  // A working tilt program along x. It knows nothing about z.
  'm7-two-axes': program({
    variables: TILT_VARIABLES,
    tick: [...tiltGuidance(), command('roll', num(0))],
  }),

  // A working LM-4 program. It trusts the altimeter completely.
  'm9-lost-lock': program({ variables: TILT_VARIABLES, tick: tiltGuidance() }),

  // Slows down as it nears the ground. It relies on the velocity sensor.
  'm10-sensor-out': program({
    variables: ['target'],
    tick: [
      setVar('target', neg(add(num(1), mul(num(0.06), sensor('altitude'))))),
      command(
        'throttle',
        div(
          mul(mass(), add(constant('GRAVITY'), mul(num(0.8), sub(getVar('target'), sensor('velocity'))))),
          constant('LANDER.maxThrust'),
        ),
      ),
    ],
  }),

  // A working LM-10 program: the velocity sensor while it reports a number,
  // its own estimate (predict from the engine, correct from the altimeter)
  // once the sensor is dead. It believes a stuck sensor.
  'm11-lying': program({
    variables: ['h', 'v', 'lastThrottle', 'miss', 'height', 'target'],
    setup: [setVar('h', sensor('altitude')), setVar('v', num(0)), setVar('lastThrottle', num(0))],
    tick: [
      setVar(
        'v',
        add(
          getVar('v'),
          mul(sub(div(mul(getVar('lastThrottle'), constant('LANDER.maxThrust')), mass()), constant('GRAVITY')), constant('DT')),
        ),
      ),
      setVar('h', add(getVar('h'), mul(getVar('v'), constant('DT')))),
      setVar('miss', sub(sensor('altitude'), getVar('h'))),
      setVar('h', add(getVar('h'), mul(num(0.05), getVar('miss')))),
      setVar('v', add(getVar('v'), div(mul(num(0.0013), getVar('miss')), constant('DT')))),
      {
        type: 'controls_if',
        inputs: {
          IF0: { block: { type: 'logic_negate', inputs: { BOOL: { block: { type: 'lander_sensor_dead', fields: { SENSOR: 'velocity' } } } } } },
          DO0: { block: setVar('v', sensor('velocity')) },
        },
      },
      setVar('height', pick('max', sub(getVar('h'), num(2)), num(0))),
      setVar(
        'target',
        neg(
          pick(
            'min',
            add(num(0.35), mul(num(0.2), getVar('height'))),
            single('ROOT', add(num(0.12), mul(num(4.4), getVar('height')))),
          ),
        ),
      ),
      setVar(
        'lastThrottle',
        constrain(
          div(
            mul(mass(), add(constant('GRAVITY'), mul(num(0.8), sub(getVar('target'), getVar('v'))))),
            constant('LANDER.maxThrust'),
          ),
          num(0),
          num(1),
        ),
      ),
      command('throttle', getVar('lastThrottle')),
    ],
  }),

  // A working LM-7 program. It believes the lander knows which way is +x.
  'm13-east': program({ variables: TWO_AXIS_VARIABLES, tick: twoAxisGuidance() }),

  // Right the lander in pitch and roll, with damping; leave the yaw spin alone.
  'm8-tumble': program({
    variables: ['target'],
    tick: [...gentleDescent(), rightWith('rcs', 'pitch', 'pitchRate'), rightWith('rcsRoll', 'roll', 'rollRate')],
  }),
};

// Used by the tests: a block program that actually lands LM-1.
// A working LM-2 program: fall freely, then brake late.
const lateBurn = () => [
  setVar('brake', mul(num(0.85), sub(div(constant('LANDER.maxThrust'), mass()), constant('GRAVITY')))),
  setVar('height', pick('max', sub(sensor('altitude'), num(3)), num(0))),
  setVar('target', neg(single('ROOT', add(num(0.64), mul(mul(num(2), getVar('brake')), getVar('height')))))),
  setVar('error', sub(getVar('target'), sensor('velocity'))),
  ifElse(
    lessThan(sensor('velocity'), num(-2)),
    [setVar('accel', add(getVar('brake'), mul(num(2), getVar('error'))))],
    [setVar('accel', mul(num(2), getVar('error')))],
  ),
  ifElse(
    lessThan(getVar('error'), num(-3)),
    [command('throttle', num(0))],
    [command('throttle', div(mul(mass(), add(constant('GRAVITY'), getVar('accel'))), constant('LANDER.maxThrust')))],
  ),
];
BLOCK_STARTERS['m15-old-news'] = program({ variables: ['brake', 'height', 'target', 'error', 'accel'], tick: lateBurn() });

// A working LM-6 program: the tilt guidance, with the thrusters turning the
// lander to the pitch it asks for.
BLOCK_STARTERS['m16-tail'] = program({
  variables: [...TILT_VARIABLES, 'wantPitch'],
  tick: tiltGuidance().flatMap((block) =>
    block.type !== 'lander_set_pitch'
      ? [block]
      : [
          setVar('wantPitch', block.inputs.VALUE.block),
          command(
            'rcs',
            div(
              sub(mul(num(4), sub(getVar('wantPitch'), sensor('pitch'))), mul(num(4), sensor('pitchRate'))),
              constant('LANDER.maxPitchAccel'),
            ),
          ),
        ],
  ),
});

// Answers to the two delay missions, in blocks: step the late reading
// forward through the list of commands sent since it was taken.
const stepsBack = (age) => div(sensor(age), constant('DT'));
export const BLOCK_SOLUTION_M15 = program({
  variables: ['sent', 'each', 'h', 'v', 'brake', 'height', 'target', 'error', 'accel', 'throttle'],
  setup: [setVar('sent', emptyList())],
  tick: [
    setVar('h', sensor('altitude')),
    setVar('v', sensor('velocity')),
    eachLast('each', stepsBack('age'), 'sent', [
      setVar(
        'v',
        add(getVar('v'), mul(sub(div(mul(getVar('each'), constant('LANDER.maxThrust')), mass()), constant('GRAVITY')), constant('DT'))),
      ),
      setVar('h', add(getVar('h'), mul(getVar('v'), constant('DT')))),
    ]),
    setVar('brake', mul(num(0.85), sub(div(constant('LANDER.maxThrust'), mass()), constant('GRAVITY')))),
    setVar('height', pick('max', sub(getVar('h'), num(3)), num(0))),
    setVar('target', neg(single('ROOT', add(num(0.64), mul(mul(num(2), getVar('brake')), getVar('height')))))),
    setVar('error', sub(getVar('target'), getVar('v'))),
    ifElse(
      lessThan(getVar('v'), num(-2)),
      [setVar('accel', add(getVar('brake'), mul(num(2), getVar('error'))))],
      [setVar('accel', mul(num(2), getVar('error')))],
    ),
    ifElse(
      lessThan(getVar('error'), num(-3)),
      [setVar('throttle', num(0))],
      [setVar('throttle', constrain(div(mul(mass(), add(constant('GRAVITY'), getVar('accel'))), constant('LANDER.maxThrust')), num(0), num(1)))],
    ),
    addTo('sent', getVar('throttle')),
    command('throttle', getVar('throttle')),
  ],
});

export const BLOCK_SOLUTION_M16 = program({
  variables: [...TILT_VARIABLES, 'sent', 'each', 'pitchNow', 'rateNow', 'wantPitch', 'rcs'],
  setup: [setVar('sent', emptyList())],
  tick: [
    setVar('pitchNow', sensor('pitch')),
    setVar('rateNow', sensor('pitchRate')),
    eachLast('each', stepsBack('gyroAge'), 'sent', [
      setVar('rateNow', add(getVar('rateNow'), mul(mul(getVar('each'), constant('LANDER.maxPitchAccel')), constant('DT')))),
      setVar('pitchNow', add(getVar('pitchNow'), mul(getVar('rateNow'), constant('DT')))),
    ]),
    ...tiltGuidance().flatMap((block) =>
      block.type !== 'lander_set_pitch'
        ? [block]
        : [
            setVar('wantPitch', block.inputs.VALUE.block),
            setVar(
              'rcs',
              constrain(
                div(
                  sub(mul(num(4), sub(getVar('wantPitch'), getVar('pitchNow'))), mul(num(4), getVar('rateNow'))),
                  constant('LANDER.maxPitchAccel'),
                ),
                num(-1),
                num(1),
              ),
            ),
            addTo('sent', getVar('rcs')),
            command('rcs', getVar('rcs')),
          ],
    ),
  ],
});

export const BLOCK_SOLUTION_M1 = program({
  variables: ['target'],
  tick: [
    setVar('target', neg(add(num(0.5), mul(num(0.2), sensor('altitude'))))),
    command(
      'throttle',
      div(
        mul(mass(), add(constant('GRAVITY'), mul(num(0.8), sub(getVar('target'), sensor('velocity'))))),
        constant('LANDER.maxThrust'),
      ),
    ),
  ],
});

// ---------------------------------------------------------------------
// Training drills (see sim/training.js). Each starter is one step short of
// working; the answer beside it is what the drill's steps build.
// ---------------------------------------------------------------------

// A sum or a question with a socket left empty, for the player to fill.
// An empty socket compiles to 0.
const timesNothing = (a) => ({ type: 'math_arithmetic', fields: { OP: 'MULTIPLY' }, inputs: { A: { block: a } } });
const nothingMoreThan = (b) => ({ type: 'logic_compare', fields: { OP: 'GT' }, inputs: { B: { block: b } } });
const moreThan = (a, b) => ({ type: 'logic_compare', fields: { OP: 'GT' }, inputs: { A: { block: a }, B: { block: b } } });

const fullOrOff = (question) => ifElse(question, [command('throttle', num(1))], [command('throttle', num(0))]);

Object.assign(BLOCK_STARTERS, {
  // Engine off.
  'tr1-number': program({ tick: [command('throttle', num(0))] }),

  // 0.14 - 0.2 x (nothing): a steady throttle that is too low.
  'tr2-plug': program({ tick: [command('throttle', sub(num(0.14), timesNothing(num(0.2))))] }),

  // Engine off; the player builds the decision.
  'tr3-decide': program({ tick: [command('throttle', num(0))] }),

  // Remembers the last altitude and never uses it.
  'tr4-remember': program({
    variables: ['last'],
    setup: [setVar('last', sensor('altitude'))],
    tick: [setVar('last', sensor('altitude')), fullOrOff(nothingMoreThan(num(0.025)))],
  }),

  // The TR-3 decision with a careless number.
  'tr5-code': program({ tick: [fullOrOff(lessThan(sensor('velocity'), num(-3)))] }),
});

/** What each drill's steps build, for the tests. */
export const TRAINING_SOLUTIONS = {
  'tr1-number': program({ tick: [command('throttle', num(0.2))] }),
  'tr2-plug': program({ tick: [command('throttle', sub(num(0.14), mul(num(0.2), sensor('velocity'))))] }),
  'tr3-decide': program({ tick: [fullOrOff(lessThan(sensor('velocity'), num(-0.5)))] }),
  'tr4-remember': program({
    variables: ['last', 'fell'],
    setup: [setVar('last', sensor('altitude'))],
    tick: [
      setVar('fell', sub(getVar('last'), sensor('altitude'))),
      setVar('last', sensor('altitude')),
      fullOrOff(moreThan(getVar('fell'), num(0.025))),
    ],
  }),
  // TR-5 is answered in the code editor: the starter's text with -0.5 for -3.
};
