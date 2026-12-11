// Main-thread side of the flight worker.

const HANG_TIMEOUT_MS = 4000; // one flight
const TRIAL_HANG_TIMEOUT_MS = 15000; // a whole trial of scenarios

/**
 * Fly a program. Resolves with { tape, outcome } (a mission), { runs, summary }
 * (a certification trial: one tape and outcome per scenario), { compileError } or
 * { hung: true }. The wall-clock timeout only decides whether we give up on
 * a runaway program; it never influences a flight that completes.
 */
export function fly(source, missionId, isTrial = false) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('../worker/flightWorker.js', import.meta.url), {
      type: 'module',
    });
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ hung: true });
    }, isTrial ? TRIAL_HANG_TIMEOUT_MS : HANG_TIMEOUT_MS);

    worker.onmessage = (event) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = (event) => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ compileError: event.message || 'The flight computer failed to start.' });
    };
    worker.postMessage({ source, missionId });
  });
}
