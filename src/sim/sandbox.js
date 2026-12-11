// Turns the player's source text into a tick function.
//
// The source is compiled once per launch, so variables declared at the top
// level of the program persist between ticks. Anything that could make a
// flight non-repeatable (real randomness, clocks, timers, the network) is
// hidden behind a same-named parameter that is left undefined.

import { GRAVITY, CONTROL_DT, LANDER } from './sim.js';
import { mulberry32 } from './prng.js';

const HIDDEN = [
  'self', 'globalThis', 'window', 'document', 'postMessage', 'onmessage',
  'fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'indexedDB',
  'caches', 'navigator', 'close', 'Date', 'performance', 'setTimeout',
  'setInterval', 'requestAnimationFrame', 'process', 'require',
];

/**
 * @param source  the player's program text
 * @param mission used for the program's private random seed
 * @param io      { logs: [], now: number } shared with the simulation
 */
export function compileProgram(source, mission, io) {
  const math = {};
  for (const key of Object.getOwnPropertyNames(Math)) math[key] = Math[key];
  math.random = mulberry32(mission.seed ^ 0x9e3779b9);
  Object.freeze(math);

  const log = (...parts) => {
    if (io.logs.length < 1000) {
      io.logs.push({ time: io.now ?? 0, message: parts.map(format).join(' ') });
    }
  };

  const names = ['LANDER', 'GRAVITY', 'DT', 'log', 'Math', ...HIDDEN];
  const body = source + "\n;return typeof tick === 'function' ? tick : null;";
  const factory = new Function(...names, body);
  const tick = factory({ ...LANDER }, GRAVITY, CONTROL_DT, log, math);
  if (!tick) {
    throw new Error('Your program must define a function named tick(sensors).');
  }
  return tick;
}

function format(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(3);
  }
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/** Compile and fly in one call. Compile errors are returned, not thrown. */
export function compileAndFly(source, mission, runFlight) {
  const io = { logs: [], now: 0 };
  let tick;
  try {
    tick = compileProgram(source, mission, io);
  } catch (error) {
    return { compileError: String(error?.message ?? error) };
  }
  return runFlight(mission, tick, io);
}
