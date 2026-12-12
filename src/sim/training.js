// Training drills: short flights on a lander hung a few metres up, each
// teaching one thing about building a program from blocks.
//
// A drill is shaped like a mission, and "landed" is what passes it, so the
// tick, the lamp and the score all work as they do everywhere else. On top
// of a mission's fields it has `steps`: what to do, in order, shown as a
// numbered list in the briefing. In them, `backticks` mark the names of
// things on screen.
//
// The drills go gently on purpose. Every answer here creeps down at half a
// metre a second or less, which is fine from six metres and hopeless from
// the hundred of LM-1: no drill hands over a mission (the tests check).

const RIG_SENSORS = [
  ['sensors.altitude', 'metres above the surface'],
  ['sensors.velocity', 'm/s, negative when descending'],
  ['sensors.fuel', 'kg of propellant left'],
  ['sensors.time', 'seconds since release'],
];

export const TRAINING = [
  {
    id: 'tr1-number',
    code: 'TR-1',
    name: 'Type A Number',
    training: true,
    seed: 101,
    start: { altitude: 5, velocity: 0, fuel: 50 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 90,
    parTime: 20,
    briefing: [
      'FLIGHT: Welcome to the training rig. The lander is hanging 5 metres up with a little fuel, and nothing you do here can hurt anyone. These five drills teach the blocks editor one skill at a time. Each takes a minute or two, and a drill is passed when the lander is down at 2 m/s or slower.',
      'The program is in the FLIGHT PROGRAM panel. Everything inside `every tick` runs 20 times a second, all the way down. At the moment that is one block, which sets the throttle to 0: engine off.',
    ],
    steps: [
      'Press `LAUNCH` and watch. With the engine off the lander drops and lands hard, at 4 m/s.',
      'Click the `0` in the `set throttle to` block, type `0.2`, and press Enter. Throttle runs from 0 (off) to 1 (full thrust), so this is one fifth.',
      'Press `LAUNCH` again. A fifth of full thrust is just under what it takes to hold the lander up, so it sinks slowly and settles.',
      'Now try `0.1` and `0.3`, to see both ways of getting it wrong. Changing the program and flying it again is all there is to this game.',
    ],
    sensorNotes: RIG_SENSORS,
    starterCode: `// Flight program for TR-1.
// The engine is off. Change the 0 to something that lets the lander down gently.

function tick(sensors) {
  return { throttle: 0 };
}
`,
  },
  {
    id: 'tr2-plug',
    code: 'TR-2',
    name: 'Plug In A Reading',
    training: true,
    seed: 102,
    start: { altitude: 8, velocity: 0, fuel: 50 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 90,
    parTime: 30,
    briefing: [
      'FLIGHT: A fixed throttle is a program that never looks at anything. Programs get interesting when the throttle depends on what the instruments say.',
      'There are two shapes of block. The ones with a notch along the top, like `set throttle to`, are instructions: they stack and run in order. The ones with a jigsaw tab on the left are values: a number, a sensor reading, or a sum. A value plugs into a socket in another block.',
      'The program here is a sum with a hole in it: 0.14 minus 0.2 times nothing at all. An empty socket counts as 0, so the throttle is a steady 0.14, which is too little.',
    ],
    steps: [
      'Press `LAUNCH` to see it fail: a hard landing at 2.9 m/s.',
      'Click `Lander` at the left of the editor to open that drawer. Drag the sensor block (it reads `altitude`) out onto the canvas.',
      'Click the little arrow on the block and choose `vertical velocity` from the menu.',
      'Drag the block by its left edge to the empty socket after the `×`, and let go when the socket lights up. It clicks into place.',
      'Press `LAUNCH`. Velocity is negative while the lander falls, so taking away 0.2 times the velocity adds throttle, and the faster it falls the more it adds. The lander eases down at a third of a metre a second.',
      'Dropped a block in the wrong place? Drag it out again, or press Ctrl+Z to undo. To get rid of a block, drag it to the bin, or click it and press Delete.',
    ],
    sensorNotes: RIG_SENSORS,
    starterCode: `// Flight program for TR-2.
// The sum is missing its reading, so the throttle never changes.

function tick(sensors) {
  const reading = 0; // put a sensor reading here
  return { throttle: 0.14 - 0.2 * reading };
}
`,
  },
  {
    id: 'tr3-decide',
    code: 'TR-3',
    name: 'Make A Decision',
    training: true,
    seed: 103,
    start: { altitude: 6, velocity: 0, fuel: 50 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 90,
    parTime: 20,
    briefing: [
      'FLIGHT: This time you build the program yourself. It will ask a question every tick: is the lander falling faster than half a metre a second? If so, full throttle. Otherwise, engine off.',
      'A question is a comparison block with a value in each of its two sockets. An `if` block runs what is inside it only when its question is true, and what is under `else` when it is not.',
    ],
    steps: [
      'Open the `Logic` drawer and drag out the second block, the `if` with an `else` under it. Leave it loose on the canvas for now.',
      'From `Logic`, drag the comparison block (two sockets with `=` between them) into the socket beside `if`.',
      'From `Lander`, drag a sensor block into the comparison’s first socket, and choose `vertical velocity` from its menu.',
      'Click the `=` and choose `<`. Click the `0` in the second socket and type `-0.5`. The question now reads: vertical velocity < -0.5.',
      'Drag the `set throttle to` block that is already in the program into the gap beside `do`, and type `1` into it.',
      'Take another `set throttle to` from `Lander`, put it in the gap beside `else`, and leave it at 0.',
      'Drag the whole `if` block, by the word `if`, up under `every tick` until it clicks in. Blocks left loose are grey, and grey blocks are ignored.',
      'Press `LAUNCH`, then look at the throttle tape under the camera: the engine snaps on and off many times a second to hold the speed.',
    ],
    sensorNotes: RIG_SENSORS,
    starterCode: `// Flight program for TR-3.
// The engine is off. Make it decide: full throttle when falling faster
// than half a metre a second, otherwise off.

function tick(sensors) {
  return { throttle: 0 };
}
`,
  },
  {
    id: 'tr4-remember',
    code: 'TR-4',
    name: 'Remember A Value',
    training: true,
    seed: 104,
    start: { altitude: 6, velocity: 0, fuel: 50 },
    sensors: { velocity: false, altitudeNoise: null },
    maxTime: 90,
    parTime: 20,
    briefing: [
      'FLIGHT: The velocity sensor has been unplugged from the rig. You can still tell how fast the lander is falling, by comparing its height now with its height a tick ago. For that the program has to remember something.',
      'A variable is a named box that holds a value, and it keeps that value from one tick to the next. This program already has one, called `last`. The hat block `on the first tick only` puts the starting height in it once, at release, and the first block under `every tick` refreshes it.',
      'What is missing is the use of it. The question in the `if` has an empty socket where "how far did we fall this tick" should be.',
    ],
    steps: [
      'Open the `Variables` drawer, press `Create variable`, and call it `fell`.',
      'The drawer now has a `set fell to` block. Drag it in directly under `every tick`, above `set last to`. The order matters: blocks run from the top down, and `fell` has to be worked out before `last` is overwritten.',
      'From `Math`, drag the sum block (two sockets with `+` between them) into `set fell to`, and choose `-` from its `+` menu.',
      'From `Variables`, drag the small `last` block into the sum’s first socket. From `Lander`, drag a sensor block, reading `altitude`, onto the second, where it takes the place of the number. Now fell = last − altitude.',
      'From `Variables`, drag the small `fell` block into the empty socket of the question, the one before the `>`, so that it reads: fell > 0.025. A fall of 0.025 metres in one tick is half a metre a second.',
      'Press `LAUNCH`. To watch a variable, take the `log` block from `Lander`, plug `fell` into it, stack it anywhere under `every tick`, and read the FLIGHT LOG.',
    ],
    sensorNotes: [
      ['sensors.altitude', 'metres above the surface'],
      ['sensors.velocity', 'not fitted on the rig today'],
      ['sensors.fuel', 'kg of propellant left'],
      ['sensors.time', 'seconds since release'],
    ],
    starterCode: `// Flight program for TR-4.
// No velocity sensor. This remembers the last altitude, and never uses it.
// Names declared out here keep their value between ticks.

let last = null;
let fell = 0;

function tick(sensors) {
  if (last === null) last = sensors.altitude;

  // Work out how far the lander fell this tick, here.

  last = sensors.altitude;
  if (fell > 0.025) {
    return { throttle: 1 };
  }
  return { throttle: 0 };
}
`,
  },
  {
    id: 'tr5-code',
    code: 'TR-5',
    name: 'Blocks Are Code',
    training: true,
    seed: 105,
    start: { altitude: 6, velocity: 0, fuel: 50 },
    sensors: { velocity: true, altitudeNoise: null },
    maxTime: 90,
    parTime: 20,
    briefing: [
      'FLIGHT: Last drill. Blocks are a way of writing JavaScript without typing it: every block program is turned into text before it flies. Reading that text beside the blocks that made it is the easiest way to learn the language.',
      'The program here is the decision from TR-3, with a careless number in it. It lets the lander fall at 3 m/s before it does anything about it.',
    ],
    steps: [
      'Press `LAUNCH`: a hard landing at 2.85 m/s.',
      'Press `CODE`, at the top of the FLIGHT PROGRAM panel. This is the same program as text. Find each block in it: `every tick` is `function tick(sensors)`, the `if` block is `if (…) { … } else { … }`, the sensor block is `sensors.velocity`, and `set throttle to` is `command.throttle =`.',
      'Click in the text, change `-3` to `-0.5`, and press `LAUNCH`. The program on screen is the one that flies.',
      '`HELP`, above the code, shows or hides a reference: every reading and command this lander has, and the JavaScript you are most likely to want. Click an entry to put it into your program. Typing `sensors.` in the code also offers the list.',
      'Press `BLOCKS`. Your blocks still say -3: the two tabs each keep their own program. On any mission, `FROM BLOCKS` on the `CODE` tab rewrites the code from whatever your blocks say now.',
      'That is the training. LM-1 is next. The `GUIDE` button beside `LAUNCH` covers all of this again, at more length.',
    ],
    sensorNotes: RIG_SENSORS,
    // Exactly what the block starter compiles to (the tests check), so that
    // the CODE tab shows the blocks' own text.
    starterCode: `function tick(sensors) {
  const command = { throttle: 0 };
  if (sensors.velocity < -3) {
    command.throttle = 1;
  } else {
    command.throttle = 0;
  }
  return command;
}
`,
  },
];
