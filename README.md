# Contact Light

A lunar lander game where you do not fly the lander. You write its descent
program, press LAUNCH, and watch what your code does. Once it is released,
your hands are off.

The console is 1960s mission control: a camera feed of the descent, phosphor
readouts, and strip-chart tapes of the whole flight that you can scrub back
through to see where it went wrong. The CONTACT lamp lights when your program
puts the lander down safely.

![A safe touchdown on LM-5: the CONTACT lamp is lit, the tapes show the whole descent, and the program that flew it is on the right](docs/screenshots/landing.png)

It is a game about control: about deciding what to do from what the
instruments say, when the instruments are noisy, late, drifting or broken.
Nothing in it needs more than school physics, and every mission tells you the
idea it is built around.

## Getting started

You need [Node.js](https://nodejs.org) 18 or newer (20 or newer recommended).
It includes `npm`.

1. Open a terminal in this folder.
2. Install the dependencies. This is needed once, and again only if
   `package.json` changes:

       npm install

3. Start the game:

       npm run dev

4. Open http://localhost:5173 in a browser.

Leave the terminal open while you play. Press Ctrl+C in it to stop the server.

If the terminal says port 5173 is already in use, the game is already running
in another terminal: just open the address above, or stop the other one first.

### A standalone build

To produce a version that does not need the dev server:

    npm run build
    npm run preview

`build` writes the finished site to `dist/`, and `preview` serves it locally
so you can check it. The contents of `dist/` can be put on any static web
host.

## How to play

1. Pick a mission from the tabs along the top. The game opens on TR-1, the
   first of five short training drills on building a program from blocks.
   LM-1 is the first mission proper.
2. Read the briefing. It says what the lander has fitted, what is wrong with
   the program already in the computer, and what idea will fix it.
3. Press LAUNCH (or Ctrl+Enter) to fly the program that is there and watch it
   fail. Then change it.
4. Watch the replay. Space pauses and resumes, the speed buttons run from
   quarter speed to sixteen times, and you can drag the tape position or click
   on any chart to jump to that moment.

Your program is one function, `tick(sensors)`. The guidance computer calls it
20 times a second and sets the engine (and, on later missions, the attitude)
to whatever it returns:

    function tick(sensors) {
      return { throttle: 0.5 };
    }

Variables declared outside `tick` keep their value from one tick to the next.
`log(...)` writes to the flight log.

There are two ways to write a program, switched with the BLOCKS and CODE
buttons above the editor. Blocks snap together and compile to JavaScript; CODE
is that JavaScript, to edit directly. Each mode keeps its own program, and the
one on screen is the one that flies. FROM BLOCKS copies a block program into
the code editor.

The GUIDE button beside LAUNCH opens a primer on the blocks and another on
JavaScript, with worked examples. Neither assumes you have programmed before.

Your programs and best scores are saved in the browser, on your own machine.

## Screenshots

Most first attempts end like this. The tapes show why: the engine came on far
too late.

![LM-1 with its starter program: loss of vehicle, impact at 10.4 metres per second](docs/screenshots/crash.png)

Programs can be built from blocks, which compile to the same JavaScript you
could type by hand.

![LM-4 in the blocks editor, part-way through a flight](docs/screenshots/blocks.png)

Later missions are in three dimensions. Here the lander has been released
tumbling, and a program that ignores its spin is losing control of it.

![LM-8: a tumbling lander, with tapes for pitch, roll and heading](docs/screenshots/tumbling.png)

If you have not programmed before, the built-in guide starts from nothing,
with worked examples and what each one does when flown.

![The guide open beside the editor, showing a block program and the JavaScript it makes](docs/screenshots/guide.png)

A certification trial flies one program through forty scenarios. Each square
is a flight you can open and replay; this program landed 14 and needed 36.

![CERT-G: a grid of forty flights, 14 landed, not certified](docs/screenshots/trial.png)

## What is in it

**Five training drills** (TR-1 to TR-5), a minute or two each, on a lander
hung a few metres up: type a number, plug a sensor reading into a sum, build
an if/else, remember a value in a variable, and read the JavaScript your
blocks turn into. Each gives numbered steps to follow in its briefing.

**Seventeen missions**, each adding one idea:

| Missions | What they teach |
|---|---|
| LM-1 to LM-3 | Straight down: throttle control, fuel, a noisy altimeter |
| LM-4 to LM-6 | Sideways: leaning to steer, braking from speed, attitude thrusters |
| LM-7, LM-8 | Three dimensions: two leans at once, and a tumbling lander |
| LM-9 to LM-11 | Failing sensors: lost lock, a dead sensor, a sensor that lies |
| LM-12 to LM-14 | Drifting gyros and dead thrusters |
| LM-15 to LM-17 | Readings that arrive late, and readings that shake |

**A reference beside the code.** In the code editor the HELP strip lists the
readings and commands the current lander has, the fixed figures, and the
JavaScript a flight program is most likely to need, with the block that does
the same job where there is one. Click an entry to put it in at the cursor. (In a narrow
window it stays shut until you press HELP.) Typing `sensors.` or `LANDER.` offers the same lists as you type.

**Seven certification trials** (CERT-A to CERT-G). A trial flies one program
through forty different scenarios, with engines that are a little stronger or
weaker than rated, and passes it only if at least 36 land. A program tuned by
trial and error for one mission does not survive them.

Every flight is repeatable: the same program on the same mission always gives
the same result.

## For developers

### Tests

    npm test

The tests fly a reference program through every mission and trial, check that
flights are repeatable, compile and fly the block starter programs, and pin
the shortcuts that must not work (for example, that the answer to a mission
does not certify its trial as it stands). The reference programs are in
`test/solutions.mjs`. They are spoilers.

### Balance tools

    node tools/fly.mjs m4-sideways --brief       # briefing, sensors and starter
    node tools/fly.mjs m4-sideways program.js    # fly a program from a file
    node tools/balance.mjs                       # every known program on every mission, with margins
    node tools/sweeps.mjs                        # how wide the passing window of each mission is

These measure how tolerant each mission is of different programs. They say
nothing about how hard a mission feels to a person.

### Screenshots

    node tools/screenshots.mjs

regenerates the pictures in `docs/screenshots/`. It needs the dev server
running and Chrome or Edge installed, and uses a throwaway browser profile.

### Layout

- `src/sim/` physics, sensors, missions, training drills, certification trials
  and the program sandbox. Pure JavaScript with no browser dependencies, so it also runs in
  Node.
- `src/blocks/` the lander's blocks (built on Blockly), how they compile to
  JavaScript, and a block starter program for each mission.
- `src/worker/` runs a whole flight off the main thread and returns a
  telemetry tape.
- `src/ui/` plays the tape back: three.js scene, strip charts, editors.
- `test/` the test suite and reference programs.
- `tools/` the balance and screenshot tools above.

A whole flight is computed before any of it is shown. The simulation runs to
touchdown in a web worker and hands back a tape of every reading; the page
only plays that tape. That is what makes pausing, scrubbing and running forty
trial scenarios at once possible.

The program sandbox hides clocks, timers, the network and real randomness so
that flights stay repeatable. It is not a security boundary: do not run
programs from people you do not trust.

## Licence

Copyright © 2026 Mark Killingback. All rights reserved. You are welcome to
read the source, but it is not currently licensed for reuse; see
[LICENSE](LICENSE). The Blockly media files in `public/blockly-media/` remain
under Blockly's Apache 2.0 licence.
