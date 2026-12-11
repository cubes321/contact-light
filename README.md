# Contact Light

A lunar lander game where you do not fly the lander: you write its descent
program, press LAUNCH, and watch what your code does.

So far: seventeen missions that grow from vertical-only, through sideways
motion and tilt, to full 3D with roll and yaw, and then to hardware that fails
or misleads: dead and stuck sensors, drifting gyros, dead thrusters, and radar
and gyro readings that are noisy or arrive late. Seven certification
trials fly one program through forty varied scenarios each. There is a flight
recorder, and two ways to write a program: blocks, or the JavaScript those
blocks compile to.

## Run

    npm install
    npm run dev

Then open the address Vite prints (http://localhost:5173 by default).

## Test

    npm test

The tests fly reference programs (in `test/solutions.mjs`) through every
mission, check that flights are repeatable, and compile and fly the block
starter programs.

## Balance tools

    node tools/fly.mjs m4-sideways --brief       # briefing, sensors and starter
    node tools/fly.mjs m4-sideways program.js    # fly a program from a file
    node tools/balance.mjs                       # every known program on every mission, with margins
    node tools/sweeps.mjs                        # how wide the passing window of each mission is

These measure how tolerant each mission is of different programs. They say
nothing about how hard a mission feels to a person.

## Layout

- `src/sim/` physics, sensors, missions, certification trials and the program
  sandbox. Pure
  JavaScript with no browser dependencies, so it also runs in Node.
- `src/blocks/` the lander's blocks (built on Blockly), how they compile to
  JavaScript, and a block starter program for each mission.
- `src/worker/` runs a whole flight off the main thread and returns a
  telemetry tape.
- `src/ui/` plays the tape back: three.js scene, strip charts, editor.
