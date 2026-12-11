// Regenerates the README screenshots in docs/screenshots/.
//
//   npm run dev                      (in another terminal)
//   node tools/screenshots.mjs
//
// Drives a headless Chrome over its DevTools protocol, with a throwaway
// profile, so nothing here touches programs saved in your own browser.
// Needs Chrome or Edge installed; set CHROME to its path if it is not found.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL = process.env.GAME_URL ?? 'http://localhost:5173/';
const OUT = join(import.meta.dirname, '..', 'docs', 'screenshots');
const PORT = 9333;
const SIZE = { width: 1440, height: 900 };

const candidates = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chromePath = candidates.find((path) => existsSync(path));
if (!chromePath) throw new Error('No Chrome or Edge found. Set CHROME to the browser executable.');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// What each picture shows. `storage` is written before the page loads;
// `at` is where to stop the replay (a fraction of the flight, or 'end').
const SHOTS = [
  {
    file: 'landing.png',
    storage: async () => ({ 'llc.mission': 'm5-hot', 'llc.mode.m5-hot': 'code', 'llc.code.m5-hot': await reference('m5-hot') }),
    at: 'end',
  },
  {
    file: 'crash.png',
    storage: async () => ({ 'llc.mission': 'm1-hover', 'llc.mode.m1-hover': 'code' }),
    at: 'end',
  },
  {
    file: 'blocks.png',
    storage: async () => ({ 'llc.mission': 'm4-sideways', 'llc.mode.m4-sideways': 'blocks' }),
    at: 0.45,
  },
  {
    file: 'tumbling.png',
    storage: async () => ({ 'llc.mission': 'm8-tumble', 'llc.mode.m8-tumble': 'code' }),
    at: 0.5,
  },
  {
    file: 'trial.png',
    storage: async () => ({ 'llc.mission': 't7-secondhand', 'llc.mode.t7-secondhand': 'code' }),
    at: 0.6,
    settle: 9000, // forty flights take a moment
  },
  {
    file: 'guide.png',
    storage: async () => ({ 'llc.mission': 'm1-hover', 'llc.mode.m1-hover': 'blocks' }),
    // No flight: open the guide and scroll to its first worked example.
    page: `window.__llc.guide.open('blocks'); document.querySelector('.guide-body').style.scrollBehavior = 'auto'; document.getElementById('guide-blocks-1').scrollIntoView(); 'guide'`,
  },
];

async function reference(id) {
  const { SOLUTIONS } = await import('../test/solutions.mjs');
  return `// Flight program for ${id}.\n${SOLUTIONS[id].trim()}\n`;
}

// --- a very small DevTools client ---------------------------------------
const profile = mkdtempSync(join(tmpdir(), 'contact-light-shots-'));
const chrome = spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  `--window-size=${SIZE.width},${SIZE.height}`, '--hide-scrollbars', '--no-first-run', '--mute-audio',
  '--enable-unsafe-swiftshader', 'about:blank',
], { stdio: 'ignore' });

async function connect() {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = pages.find((p) => p.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start.');
}

try {
  const socket = new WebSocket(await connect());
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      message.error ? reject(new Error(message.error.message)) : resolve(message.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'page error');
    return result.result.value;
  };

  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false });
  mkdirSync(OUT, { recursive: true });

  for (const shot of SHOTS) {
    await send('Page.navigate', { url: URL });
    await sleep(1500);
    const storage = await shot.storage();
    await evaluate(`localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(storage)})) localStorage.setItem(k, v); true`);
    await send('Page.navigate', { url: URL });
    await sleep(2500);
    if (shot.page) {
      const what = await evaluate(shot.page);
      await sleep(1200);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(OUT, shot.file), Buffer.from(data, 'base64'));
      console.log(`${shot.file}: ${what}`);
      continue;
    }
    await evaluate('window.__llc.launch(); true');
    await sleep(shot.settle ?? 2500);
    const status = await evaluate(`(async () => {
      const state = window.__llc.state;
      const end = state.flight.duration;
      if (${JSON.stringify(shot.at)} === 'end') {
        state.playT = end - 0.001;
        state.playing = true;
      } else {
        state.playT = end * ${Number(shot.at) || 0};
        state.playing = false;
      }
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return state.flight.outcome.status;
    })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, shot.file), Buffer.from(data, 'base64'));
    console.log(`${shot.file}: ${status}`);
  }
  socket.close();
} finally {
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
