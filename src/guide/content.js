// The in-game guide: a primer on the blocks and a primer on the JavaScript.
//
// This file is data only (no page code), so the tests can import it and fly
// every example. Each example says what happens when it is flown on LM-1,
// and test/guide.test.mjs holds it to that.
//
// In the text, `backticks` mark code and names of things on screen.
//
// The examples teach how to say things, not what to say. None of them lands.

import { BLOCK_STARTERS, build as b } from '../blocks/starters.js';

const log = (label, value) => ({ type: 'lander_log', fields: { LABEL: label }, inputs: { VALUE: { block: value } } });

export const EXAMPLE_MISSION = 'm1-hover';

export const GUIDE = {
  blocks: {
    label: 'BLOCKS',
    title: 'Programming with blocks',
    sections: [
      {
        title: 'What a program is',
        text: [
          'Your program does not fly the lander once. It is asked the same question 20 times a second, all the way down: given what the instruments say right now, what should the engine do?',
          'Everything inside the `every tick` block is your answer. It runs from top to bottom, 20 times a second. The one thing it must do is set the throttle, a number from 0 (engine off) to 1 (full thrust). If a tick goes by without setting it, the engine is off for that tick.',
          'You cannot steer once you press LAUNCH. You change the program and launch again.',
        ],
      },
      {
        title: 'Reading the program that is already there',
        text: [
          'Every mission starts with a program in the computer. This is the one on LM-1. Read it as a sentence: if the altitude is less than 15, set the throttle to 1; otherwise set it to 0.',
          'Underneath is the same program as JavaScript. The blocks are a way of writing that text without typing it.',
        ],
        blocks: BLOCK_STARTERS['m1-hover'],
        result: 'Flown on LM-1, this falls freely and lights the engine 15 metres up, far too late. It hits at 10.4 m/s.',
        expect: { status: 'crashed' },
      },
      {
        title: 'Finding and joining blocks',
        text: [
          'Blocks live in the drawers down the left of the editor. Click a drawer to open it and drag a block out.',
        ],
        list: [
          '`Lander`: set the throttle (and, on later missions, the lean or the thrusters), read a sensor, the lander’s mass, constants such as GRAVITY, and a block that writes to the flight log.',
          '`Logic`: if and if-else, comparisons such as less than, and, or, not.',
          '`Math`: numbers, sums, square root, absolute value, smaller-of and larger-of, constrain, sine and cosine.',
          '`Lists`: for remembering many values. You will not need them until late on.',
          '`Variables`: names for values you want to keep. Make one with `Create variable`.',
        ],
        after: [
          'Blocks with a notch along the top stack under one another and run in order. Blocks with a jigsaw tab on their left side are values: the tab plugs into a matching socket in another block. A number already sitting in a socket can be typed over, or replaced by dropping another block on it.',
          'A block only counts if it is joined, directly or through other blocks, under `every tick` (or under `on the first tick only`). Blocks left loose on the canvas turn grey and are ignored, which makes the canvas a handy place to park something you may want back.',
          'To delete a block, drag it to the bin, or click it and press Delete; anything plugged into it goes too. Ctrl+Z undoes. Right-click a block for a menu that includes Duplicate. Drag the background or turn the mouse wheel to move around, and hold Ctrl while turning the wheel to zoom.',
        ],
      },
      {
        title: 'Changing a number',
        text: [
          'The smallest possible program sets the throttle to a fixed number. Try this on LM-1: drag the `if` block out of the way, take `set throttle to` from the `Lander` drawer, put it under `every tick` and type 0.2 into it.',
        ],
        blocks: b.program({ tick: [b.command('throttle', b.num(0.2))] }),
        result: 'On LM-1 a steady 20% is slightly too little to hold the lander up. It sinks, gathering speed slowly, and lands hard at 5.5 m/s. Now you know roughly what hovering costs.',
        expect: { status: 'hard' },
      },
      {
        title: 'Making a decision',
        text: [
          'An `if` block does one thing when its question is true and, with an `else`, another when it is not. The question is built from a comparison block in the `Logic` drawer with a value plugged into each of its sockets.',
          'Here the starter’s question has been changed. It no longer asks how high the lander is. It asks how fast it is falling. Velocity is negative on the way down, so "less than -3" means "falling faster than 3 m/s".',
        ],
        blocks: b.program({
          tick: [b.ifElse(b.lessThan(b.sensor('velocity'), b.num(-3)), [b.command('throttle', b.num(1))], [b.command('throttle', b.num(0))])],
        }),
        result: 'On LM-1 this lands hard at 2.9 m/s, close to the 2 m/s limit. Look at the throttle tape after flying it: the engine snaps on and off all the way down. Then try other numbers in place of -3.',
        expect: { status: 'hard' },
      },
      {
        title: 'Doing sums',
        text: [
          'The arithmetic block in the `Math` drawer has two sockets and a menu for + − × ÷. Any value block fits in a socket, including another arithmetic block, so sums are built from the inside out.',
          'This one sets the throttle to 0.9 minus a hundredth of the altitude: gentle when high, firmer near the ground. Throttle below 0 counts as 0 and above 1 as 1, so there is no harm in a sum that overshoots.',
        ],
        blocks: b.program({ tick: [b.command('throttle', b.sub(b.num(0.9), b.mul(b.num(0.01), b.sensor('altitude'))))] }),
        result: 'On LM-1 this never lands. The lander bobs between about 35 and 110 metres, once every 25 seconds, like a weight on a spring, until the flight is called off. A throttle that depends only on height has nothing to calm the bounce. That takes the velocity.',
        expect: { status: 'timeout' },
      },
      {
        title: 'Remembering things',
        text: [
          'A variable is a named box that holds a value. Open the `Variables` drawer, press `Create variable` and give it a name. You then get a `set` block to put a value in the box and a small block bearing the variable’s name to read it back.',
          'A variable keeps its value from one tick to the next. That is what makes it useful: a program can compare now with a twentieth of a second ago.',
          'To give a variable its starting value, use the second hat block, `on the first tick only`, from the `Lander` drawer. It runs once, at release, before the first `every tick`.',
          'This program remembers the last altitude it saw, and writes how far the lander fell during each tick to the flight log.',
        ],
        blocks: b.program({
          variables: ['last', 'fell'],
          setup: [b.setVar('last', b.sensor('altitude'))],
          tick: [
            b.setVar('fell', b.sub(b.getVar('last'), b.sensor('altitude'))),
            b.setVar('last', b.sensor('altitude')),
            log('fell', b.getVar('fell')),
            b.command('throttle', b.num(0.2)),
          ],
        }),
        result: 'It flies exactly like the steady 20% program, but the flight log fills with lines such as "fell 0.012".',
        expect: { status: 'hard', log: /^fell 0/ },
      },
      {
        title: 'Finding out what went wrong',
        text: [
          'Three things tell you what your program did.',
        ],
        list: [
          'The tapes under the camera show the whole flight. Click or drag on one to move the replay to that moment. Read the throttle tape against the velocity tape: was the engine on when it needed to be?',
          'The `log` block writes a value to the flight log each time it runs. Lines appear as the replay reaches them.',
          'Warnings in the flight log. If a sum produces something that is not a number, the log says the throttle was not usable and the engine was set to 0.',
        ],
      },
      {
        title: 'Blocks and code',
        text: [
          'The `BLOCKS` and `CODE` tabs each hold their own program, and the one on screen is the one that flies. The first time you open `CODE` on a mission it starts from whatever your blocks make. After that the two go their own ways: changing your blocks does not change the code.',
          '`FROM BLOCKS`, on the `CODE` tab, replaces the code with the JavaScript your blocks make now. It is a good way to move to typing once the blocks feel slow. It goes one way only: code cannot be turned back into blocks.',
          '`RESET` puts the mission’s starter program back.',
          'One difference to know about: the sine, cosine and tangent blocks work in degrees, like the lander’s pitch sensor. In JavaScript, `Math.sin` and its relatives work in radians.',
        ],
      },
      {
        title: 'Lists',
        text: [
          'A list holds many values in order. The late missions use one to keep a record of every command sent. Set a variable to `an empty list` on the first tick, `add` a value to the end of it every tick, and use `for each … of the last … items` to walk back through the newest entries.',
        ],
        blocks: b.program({
          variables: ['heights', 'each', 'total'],
          setup: [b.setVar('heights', b.emptyList())],
          tick: [
            b.addTo('heights', b.sensor('altitude')),
            b.setVar('total', b.num(0)),
            b.eachLast('each', b.num(20), 'heights', [b.setVar('total', b.add(b.getVar('total'), b.getVar('each')))]),
            log('average height over the last second', b.div(b.getVar('total'), b.num(20))),
            b.command('throttle', b.num(0.2)),
          ],
        }),
        result: 'Flies like the steady 20% program, and logs the average of the last 20 altitudes. For the first second the list is still short, so the average comes out low.',
        expect: { status: 'hard', log: /^average height over the last second 5$/ },
      },
    ],
  },

  code: {
    label: 'JAVASCRIPT',
    title: 'Programming in JavaScript',
    sections: [
      {
        title: 'The shape of a program',
        text: [
          'A flight program is one function called `tick`. The guidance computer calls it 20 times a second, all the way down, and each time hands it the current instrument readings. Whatever it returns is what the engine does until the next call.',
          'It returns an object: a pair of curly brackets holding named values. `throttle` runs from 0 (engine off) to 1 (full thrust). Lines starting with `//` are comments, ignored by the computer.',
        ],
        code: `// The smallest program there is: a steady 20% throttle.
function tick(sensors) {
  return { throttle: 0.2 };
}
`,
        result: 'On LM-1 a steady 20% is slightly too little to hold the lander up. It sinks, gathering speed slowly, and lands hard at 5.5 m/s.',
        expect: { status: 'hard' },
      },
      {
        title: 'Readings, names and sums',
        text: [
          'The readings arrive in `sensors`: `sensors.altitude`, `sensors.velocity` and so on. The briefing for each mission lists what is fitted. A few fixed figures are always available: `GRAVITY`, `DT` (the length of one tick, 0.05 seconds) and `LANDER.dryMass`, `LANDER.maxThrust`.',
          '`const` gives a name to a value so you can use it on later lines. Sums use `+ - * /` and brackets, as on a calculator.',
          'This works out the throttle that exactly balances the lander’s weight: its mass times gravity, as a share of the engine’s full thrust.',
        ],
        code: `function tick(sensors) {
  const mass = LANDER.dryMass + sensors.fuel;
  const hover = (mass * GRAVITY) / LANDER.maxThrust;
  return { throttle: hover };
}
`,
        result: 'On LM-1, which starts at rest, this hangs at 100 metres burning fuel until the flight is called off at 180 seconds. Hovering gets you nowhere, but the hover throttle is a useful starting point for everything else.',
        expect: { status: 'timeout' },
      },
      {
        title: 'Making a decision',
        text: [
          '`if` runs the lines in its curly brackets only when the test in its round brackets is true. The comparisons are `<`, `>`, `<=`, `>=`, and `===` for "equals" (three equals signs: a single one means "store this value"). Join tests with `&&` for "and" and `||` for "or".',
          'A `return` ends the function there and then, so the last line below is only reached when the test was false. Velocity is negative on the way down, so `< -3` means "falling faster than 3 m/s".',
        ],
        code: `function tick(sensors) {
  if (sensors.velocity < -3) {
    return { throttle: 1 };
  }
  return { throttle: 0 };
}
`,
        result: 'On LM-1 this lands hard at 2.9 m/s, close to the 2 m/s limit. The throttle tape shows the engine snapping on and off all the way down. Try other numbers in place of -3.',
        expect: { status: 'hard' },
      },
      {
        title: 'Useful arithmetic',
        text: [
          'JavaScript’s `Math` has the helpers you will want: `Math.min(a, b)` and `Math.max(a, b)` for the smaller and larger of two numbers, `Math.abs(x)` to drop a minus sign, `Math.sqrt(x)` for a square root, `Math.sign(x)` for -1, 0 or 1.',
          'A name made with `let` can be given a new value later; one made with `const` cannot. The second line below is a common trick: it pins a number between 0 and 1. (The engine does that to the throttle anyway, so here it is only for show.)',
          '`Math.sin`, `Math.cos` and `Math.atan2` work in radians, while the lander’s angles are in degrees. Multiply degrees by `Math.PI / 180` to get radians, and radians by `180 / Math.PI` to get degrees.',
        ],
        code: `function tick(sensors) {
  let throttle = 0.9 - 0.01 * sensors.altitude;
  throttle = Math.max(0, Math.min(1, throttle));
  return { throttle: throttle };
}
`,
        result: 'On LM-1 this never lands. The lander bobs between about 35 and 110 metres, once every 25 seconds, like a weight on a spring, until the flight is called off. A throttle that depends only on height has nothing to calm the bounce. That takes the velocity.',
        expect: { status: 'timeout' },
      },
      {
        title: 'Remembering between ticks',
        text: [
          'Names made inside `tick` are forgotten when it returns. Names made outside it, at the top of the program, are created once at release and keep their value from one tick to the next. That is how a program compares now with a moment ago, or counts.',
          '`log(...)` writes its values to the flight log, which is the quickest way to see what your program is thinking. Log sparingly: 20 lines a second is a lot to read.',
        ],
        code: `let ticks = 0;
let last = null;

function tick(sensors) {
  ticks = ticks + 1;
  if (last !== null && ticks % 20 === 0) {
    log('fell this tick:', last - sensors.altitude);
  }
  last = sensors.altitude;
  return { throttle: 0.2 };
}
`,
        result: 'Flies like the steady 20% program, and once a second writes a line such as "fell this tick: 0.012" to the flight log.',
        expect: { status: 'hard', log: /^fell this tick: 0\.0/ },
      },
      {
        title: 'When a number is not a number',
        text: [
          'Some sums have no answer: the square root of a negative number, or zero divided by zero. JavaScript gives the result `NaN`, "not a number". Later missions use the same value for a sensor that has failed.',
          '`NaN` spreads. Any sum that includes it comes out as `NaN`, and every comparison with it is false, so `x === NaN` never works. Test with `Number.isNaN(x)`.',
          'If your throttle turns out to be `NaN` the engine is set to 0 and the flight log tells you so.',
        ],
        code: `function tick(sensors) {
  const impossible = Math.sqrt(-1);
  return { throttle: 0.5 + impossible };
}
`,
        result: 'On LM-1 the engine never lights and the lander crashes. The log reads: "tick() did not return a usable throttle (got { throttle: NaN }). Engine commanded to 0."',
        expect: { status: 'crashed', warning: /did not return a usable throttle \(got \{ throttle: NaN \}\)/ },
      },
      {
        title: 'Lists',
        text: [
          'A list (JavaScript calls it an array) holds many values in order. `[]` is an empty one, `list.push(x)` adds to the end, `list.length` is how many it holds, and `list[list.length - 1]` is the newest. `list.slice(-20)` is a new list of the last 20, and `for (const x of list)` walks through a list from the start.',
          'The late missions use a list to keep a record of every command sent.',
        ],
        code: `let heights = [];

function tick(sensors) {
  heights.push(sensors.altitude);

  let total = 0;
  const recent = heights.slice(-20);
  for (const height of recent) {
    total = total + height;
  }
  if (heights.length % 20 === 0) {
    log('average height over the last second:', total / recent.length);
  }
  return { throttle: 0.2 };
}
`,
        result: 'Flies like the steady 20% program, and once a second logs the average of the last 20 altitudes.',
        expect: { status: 'hard', log: /^average height over the last second: 99\.9/ },
      },
      {
        title: 'When it goes wrong',
        text: [
          'There are three ways a program can fail before the lander does, and the flight log names each.',
        ],
        list: [
          '`PROGRAM REJECTED`: the text is not valid JavaScript, usually a missing bracket or a stray character, so nothing was flown. The message is the computer’s best guess at what it tripped over, which is often just after the real mistake.',
          '`PROGRAM FAULT`: the program started, then hit something it could not do, most often a misspelt name. The log gives the line. The engine shuts down and the lander falls.',
          '`COMPUTER HUNG`: `tick` never returned, almost always because of a loop that cannot end. The flight is scrubbed.',
        ],
        code: `function tick(sensors) {
  const speed = Math.abs(sensors.velocity);
  return { throttle: sped / 50 };
}
`,
        result: 'On LM-1 the log reads "PROGRAM FAULT (line 3): sped is not defined. Engine shut down." and the lander crashes. The name on line 2 is `speed`.',
        expect: { status: 'crashed', fault: /sped is not defined/, faultLine: 3 },
      },
      {
        title: 'Blocks and code',
        text: [
          'The `BLOCKS` and `CODE` tabs each hold their own program, and the one on screen is the one that flies. The first time you open `CODE` on a mission it starts from whatever your blocks make; after that the two go their own ways.',
          '`FROM BLOCKS` replaces your code with the JavaScript the blocks make, which is a quick way to get a working skeleton to edit. `RESET` puts the mission’s starter program back.',
          'The program runs sealed off from the page: it has no clock, no timers and no network. `Math.random()` is available and gives the same sequence on every flight, so a flight can always be repeated exactly.',
        ],
      },
    ],
  },
};
