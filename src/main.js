import '@fontsource/vt323';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';

import { MISSIONS, missionById } from './sim/missions.js';
import { TRIALS, CERTIFY_FRACTION } from './sim/trials.js';
import { TRAINING } from './sim/training.js';
import {
  CONTROL_DT,
  GRAVITY,
  LANDER,
  SOFT_LANDING_SPEED,
  HARD_LANDING_SPEED,
  MAX_LANDING_DRIFT,
  MAX_LANDING_TILT,
  startOrientation,
} from './sim/sim.js';
import { createScene } from './ui/scene.js';
import { drawChart, chartTimeAt } from './ui/charts.js';
import { createEditor } from './ui/editor.js';
import { createBlocksEditor, confirmDialog } from './ui/blocksEditor.js';
import { createGuide, prose } from './ui/guide.js';
import { createReference, commandsFor } from './ui/reference.js';
import { BLOCK_STARTERS } from './blocks/starters.js';
import { compileSavedBlocks, SENSOR_LABELS } from './blocks/definitions.js';
import { fly } from './ui/flightClient.js';

const $ = (id) => document.getElementById(id);
const SPEEDS = [0.25, 1, 4, 16];
const AMBER = '#ffb454';

// ---------------------------------------------------------------------
// State
// ---------------------------------------------------------------------

const state = {
  // A first visit starts on the training rig; after that, wherever it was left.
  mission: load('llc.mission') ? missionById(load('llc.mission')) : TRAINING[0],
  flight: null, // { tape, outcome, duration, ranges, mission } once a program has flown
  trial: null, // { runs, summary, selected } after a certification trial has run
  playT: 0, // playhead, seconds into the tape
  post: 0, // seconds of real time since the playhead reached the end
  playing: false,
  speed: 1,
  launching: false,
  mode: 'blocks', // which editor is showing, and therefore which program flies
};

let logLines = [];
let logShown = -1;

function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: carry on without persistence */
  }
}

// ---------------------------------------------------------------------
// Set-up
// ---------------------------------------------------------------------

const scene = createScene($('scene'));

const editor = createEditor($('editor'), {
  onChange: (text) => save('llc.code.' + state.mission.id, text),
  onLaunch: () => launch(),
});

const blocks = createBlocksEditor($('blocks'), {
  onChange: () => save('llc.blocks.' + state.mission.id, JSON.stringify(blocks.getState())),
});

for (const button of $('modes').children) {
  button.addEventListener('click', () => setMode(button.dataset.mode));
}

// The reference strip beside the code. In a wide panel it starts open and
// stays however the player last left it. In a narrow one it would squeeze
// the code, so it stays shut until asked for, takes the editor's place while
// open, and gets out of the way once an entry has been picked. (The width
// is the one in style.css.)
const narrowProgram = () => document.querySelector('.program').clientWidth <= 560;

const reference = createReference($('reference'), {
  onInsert(text) {
    if (narrowProgram()) showReference(false);
    editor.insert(text);
  },
});

function showReference(open) {
  $('reference').hidden = !open;
  $('reference-toggle').setAttribute('aria-pressed', String(open));
}

$('reference-toggle').addEventListener('click', () => {
  const open = $('reference').hidden;
  showReference(open);
  if (!narrowProgram()) save('llc.reference', open ? 'open' : 'closed');
});

// Strip-chart canvases, rebuilt per mission: { alt, vel, thr } always, plus
// { offset, pitch } on missions where the lander can move sideways.
let charts = {};

for (const speed of SPEEDS) {
  const button = document.createElement('button');
  button.className = 'btn';
  button.textContent = speed + '×';
  button.addEventListener('click', () => setSpeed(speed));
  button.dataset.speed = speed;
  $('speeds').append(button);
}

$('launch').addEventListener('click', () => launch());
$('play').addEventListener('click', () => togglePlay());
$('reset').addEventListener('click', async () => {
  const mission = state.mission;
  const mode = state.mode;
  if (mode === 'code' && editor.getText() === mission.starterCode) return;
  const what = mode === 'code' ? 'code' : 'blocks';
  const yes = await confirmDialog(`Replace your ${what} for ${mission.code} with the starter program?`);
  if (!yes || mission !== state.mission) return;
  if (mode === 'code') {
    editor.setText(mission.starterCode);
  } else {
    blocks.load(mission, blockStarter(mission));
    save('llc.blocks.' + mission.id, JSON.stringify(blocks.getState()));
  }
});
$('scrub').addEventListener('input', (event) => seek(Number(event.target.value)));

// A button clicked with the mouse keeps keyboard focus, and Space would then
// press it again instead of pausing. Drop focus after mouse clicks only, so
// keyboard users (whose clicks report detail 0) keep their place.
document.addEventListener('click', (event) => {
  if (event.detail > 0) event.target.closest?.('button')?.blur();
});

window.addEventListener('keydown', (event) => {
  // Typing in the code editor, or in a number or name field on a block.
  const inEditor = event.target.closest?.('.cm-editor') || event.target.matches?.('input, textarea');
  // Inside the guide, Space scrolls the page being read.
  const inGuide = event.target.closest?.('.guide');
  // Esc closes the guide, but only when the key was not meant for something
  // else: an editor, a field on a block, a menu or a dialog.
  const escFree = inGuide || event.target === document.body || event.target.id === 'guide-toggle';
  if (event.key === 'Escape' && guide.isOpen() && escFree && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    guide.close();
    return;
  }
  // While the guide is open it covers the replay, so Space must not start one.
  if (event.code === 'Space' && !inEditor && !inGuide && !guide.isOpen() && event.target.tagName !== 'BUTTON') {
    event.preventDefault();
    togglePlay();
  }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !inEditor) {
    event.preventDefault();
    launch();
  }
});

// Debug handle for the browser console and automated checks.
const guide = createGuide($('guide'), $('guide-toggle'), () => state.mode);

window.__llc = { state, editor, blocks, launch, setMode, guide };

buildMissionTabs();
setSpeed(1);

// Blocks are sized by measuring their text, so wait (briefly) for the font
// before laying out the first program; otherwise labels can overflow.
const fontsReady = Promise.all([
  document.fonts.load("500 13px 'IBM Plex Mono'"),
  document.fonts.load("16px 'VT323'"),
]).catch(() => {});
Promise.race([fontsReady, new Promise((resolve) => setTimeout(resolve, 1500))]).then(() => {
  selectMission(state.mission.id);
  requestAnimationFrame(frame);
});

// ---------------------------------------------------------------------
// Missions
// ---------------------------------------------------------------------

function buildMissionTabs() {
  const nav = $('missions');
  nav.textContent = '';
  for (const mission of [...TRAINING, ...MISSIONS, ...TRIALS]) {
    if (mission === MISSIONS[0] || mission === TRIALS[0]) {
      const gap = document.createElement('span');
      gap.className = 'missions-gap';
      nav.append(gap);
    }
    const tab = document.createElement('button');
    tab.className = mission.trial ? 'mission-tab trial-tab' : mission.training ? 'mission-tab training-tab' : 'mission-tab';
    tab.dataset.id = mission.id;
    tab.addEventListener('click', () => selectMission(mission.id));
    nav.append(tab);
  }
  refreshMissionTabs();
}

function refreshMissionTabs() {
  // For a mission "best" is a score; for a trial it is scenarios landed.
  for (const tab of $('missions').querySelectorAll('button')) {
    const mission = missionById(tab.dataset.id);
    const best = Number(load('llc.best.' + mission.id)) || 0;
    const done = mission.trial ? best >= neededToCertify(mission) : best > 0;
    // Only the open tab spells out its name, to keep the row to one line.
    const current = mission.id === state.mission.id;
    tab.textContent = mission.code + (current ? ' ' + mission.name.toUpperCase() : '') + (done ? ' ✓' : '');
    tab.title = mission.code + ' · ' + mission.name + (done ? (mission.trial ? ' (certified)' : mission.training ? ' (done)' : ' (landed)') : '');
    tab.setAttribute('aria-current', String(current));
  }
  const mission = state.mission;
  const best = Number(load('llc.best.' + mission.id)) || 0;
  $('best').textContent = best > 0 ? (mission.trial ? `BEST ${best}/${mission.scenarios}` : 'BEST ' + best) : '';
}

// A function declaration (not a const) because it is called during start-up,
// before execution reaches this point in the file.
function neededToCertify(trial) {
  return Math.ceil(trial.scenarios * CERTIFY_FRACTION);
}

function is3D(mission) {
  return mission.dims === 3;
}

function isTilt(mission) {
  return Boolean(mission.attitude);
}

function buildCharts(mission) {
  const container = $('charts');
  container.textContent = '';
  charts = {};
  const names = !isTilt(mission)
    ? ['alt', 'vel', 'thr']
    : is3D(mission)
      ? ['alt', 'vel', 'offset', 'pitch', 'yaw', 'thr']
      : ['alt', 'vel', 'offset', 'pitch', 'thr'];
  for (const name of names) {
    const canvas = document.createElement('canvas');
    const scrubTo = (event) => {
      if (state.flight) seek(chartTimeAt(canvas, event.clientX, state.flight.duration));
    };
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      scrubTo(event);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.buttons & 1) scrubTo(event);
    });
    container.append(canvas);
    charts[name] = canvas;
  }
}

function selectMission(id) {
  state.mission = missionById(id);
  buildCharts(state.mission);
  $('readouts-tilt').hidden = !isTilt(state.mission);
  document.querySelector('.left').classList.toggle('tilt', isTilt(state.mission));
  document.querySelector('.left').classList.toggle('three-d', is3D(state.mission));
  // A drill's steps are read while working, so its briefing gets more room.
  document.querySelector('.briefing').classList.toggle('roomy', Boolean(state.mission.steps));
  const threeD = is3D(state.mission);
  $('l-offset').textContent = threeD ? 'OFFSET X · Z · M' : 'OFFSET · M';
  $('l-drift').textContent = threeD ? 'DRIFT X · Z · M/S' : 'DRIFT · M/S';
  $('l-pitch').textContent = threeD ? 'PITCH · ROLL · DEG' : 'PITCH · DEG';
  state.flight = null;
  state.trial = null;
  state.playT = 0;
  state.post = 0;
  state.playing = false;
  save('llc.mission', state.mission.id);
  renderTrial();

  const mission = state.mission;
  const savedCode = load('llc.code.' + mission.id);
  editor.setText(savedCode ?? mission.starterCode);
  editor.setMission(mission);
  reference.render(mission);

  let savedBlocks = null;
  try {
    savedBlocks = JSON.parse(load('llc.blocks.' + mission.id));
  } catch {
    /* unreadable: fall back to the starter */
  }
  if (!savedBlocks || !blocks.load(mission, savedBlocks)) blocks.load(mission, blockStarter(mission));

  // Open the editor last used on this mission. Failing that, code if there
  // is hand-written code here already, else whichever was used most recently.
  const hasOwnCode = savedCode !== null && savedCode !== mission.starterCode;
  // Trials are where blocks hand over to code, so they open in code. The
  // training drills teach the blocks, so they open in blocks.
  const usual = mission.trial ? 'code' : mission.training ? 'blocks' : (load('llc.mode') ?? 'blocks');
  setMode(load('llc.mode.' + mission.id) ?? (hasOwnCode ? 'code' : usual), false);
  $('briefing').scrollTop = 0;
  refreshMissionTabs();
  setLog([{ kind: 'muted', text: 'Program loaded. Press LAUNCH to fly it.' }]);
  syncTransport();
}

/**
 * Switch between the blocks editor and the code editor. Each holds its own
 * program for the mission; the one showing is the one LAUNCH flies.
 */
function setMode(mode, remember = true) {
  const mission = state.mission;
  state.mode = mode === 'code' ? 'code' : 'blocks';
  if (remember) {
    save('llc.mode.' + mission.id, state.mode);
    if (!mission.trial && !mission.training) save('llc.mode', state.mode);
  }

  // Graduating: the first time the code editor is opened on a mission where
  // the blocks have been worked on, start from what those blocks compile to.
  if (remember && state.mode === 'code' && editor.getText() === mission.starterCode) {
    const generated = blocks.getCode();
    if (generated !== starterBlocksCode(mission)) editor.setText(generated);
  }

  $('blocks').hidden = state.mode !== 'blocks';
  $('code-pane').hidden = state.mode !== 'code';
  $('reference-toggle').hidden = state.mode !== 'code';
  showReference(!narrowProgram() && load('llc.reference') !== 'closed');
  $('from-blocks').hidden = state.mode !== 'code';
  for (const button of $('modes').children) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  }
  renderBriefing(); // its sensor and command tables name things as this editor does
}

// Trials reuse the block starter of the mission that taught their hardware.
function blockStarter(mission) {
  return BLOCK_STARTERS[mission.blocksFrom ?? mission.id];
}

// What the untouched block starter compiles to, to tell whether the player
// has changed their blocks.
function starterBlocksCode(mission) {
  return compileSavedBlocks(mission, blockStarter(mission));
}

function programSource() {
  return state.mode === 'blocks' ? blocks.getCode() : editor.getText();
}

function renderBriefing() {
  const mission = state.mission;
  $('mission-title').textContent = mission.code + ' · ' + mission.name.toUpperCase();
  const body = $('briefing');
  const scroll = body.scrollTop;
  body.textContent = '';

  for (const text of mission.briefing) {
    body.append(prose('p', text)); // `backticks` name things on screen
  }

  // Training drills say what to do, step by step.
  if (mission.steps) {
    const steps = document.createElement('ol');
    steps.className = 'steps';
    for (const text of mission.steps) steps.append(prose('li', text));
    body.append(steps);
  }

  const asBlocks = state.mode === 'blocks';

  const table = document.createElement('table');
  table.className = 'sensor-table';
  for (const [name, meaning] of mission.sensorNotes) {
    const key = name.replace('sensors.', '');
    const row = table.insertRow();
    row.insertCell().textContent = asBlocks ? `[${SENSOR_LABELS[key] ?? key}]` : name;
    row.insertCell().textContent = meaning;
  }
  body.append(table);

  const commands = commandsFor(mission);
  const commandTable = document.createElement('table');
  commandTable.className = 'sensor-table';
  for (const [name, meaning] of commands) {
    const row = commandTable.insertRow();
    row.insertCell().textContent = asBlocks ? `[set ${name} to]` : 'return ' + name;
    row.insertCell().textContent = meaning;
  }
  body.append(commandTable);

  const limits = isTilt(mission)
    ? `Touch down inside the ring (within ${mission.pad.radius} m of centre) at ${SOFT_LANDING_SPEED} m/s or slower, ` +
      `drifting no more than ${MAX_LANDING_DRIFT} m/s and leaning no more than ${MAX_LANDING_TILT} degrees.`
    : `Touch down at ${SOFT_LANDING_SPEED} m/s or slower.`;
  const note = document.createElement('div');
  note.className = 'api-note';
  if (asBlocks) {
    note.textContent =
      `Sensor and command blocks are in the Lander drawer, along with the constants (GRAVITY ${GRAVITY} m/s², ` +
      `max thrust ${LANDER.maxThrust} N, dry mass ${LANDER.dryMass} kg and others). ` +
      `Blocks under "every tick" run ${Math.round(1 / CONTROL_DT)} times a second; variables keep their value between ticks. ` +
      `Where the briefing says tick(sensors) or "return", read the "every tick" and "set ... to" blocks. ` +
      (mission.briefing.some((text) => text.includes('isNaN')) ? `Where it says Number.isNaN(...), use the "[sensor] is dead" block. ` : '') +
      limits;
  } else note.textContent =
    `Constants: LANDER.dryMass ${LANDER.dryMass} kg · LANDER.maxThrust ${LANDER.maxThrust} N · ` +
    `LANDER.exhaustVelocity ${LANDER.exhaustVelocity} m/s · ` +
    (isTilt(mission) ? `LANDER.maxPitchAccel ${LANDER.maxPitchAccel} deg/s² · ` : '') +
    `GRAVITY ${GRAVITY} m/s² · DT ${CONTROL_DT} s. ` +
    `Fuel burns at thrust ÷ exhaustVelocity kg/s. Use log(...) to write to the flight log. ` +
    limits;
  body.append(note);
  body.scrollTop = scroll;
}

// ---------------------------------------------------------------------
// Launch
// ---------------------------------------------------------------------

async function launch() {
  // The guide sits over the camera and tapes: get it out of the way.
  guide.close({ refocus: false });
  if (state.launching) return;
  state.launching = true;
  $('launch').disabled = true;
  const mission = state.mission;
  const result = await fly(programSource(), mission.id, Boolean(mission.trial));
  state.launching = false;
  $('launch').disabled = false;
  if (mission !== state.mission) return; // player switched mission meanwhile

  if (result.hung || result.compileError) {
    state.trial = null;
    renderTrial();
  }
  if (result.hung) {
    state.flight = null;
    setLog([
      { kind: 'error', text: 'COMPUTER HUNG. The program did not finish; the flight was scrubbed.' },
      { kind: 'muted', text: 'Look for a loop that never ends. tick() must return quickly, every time.' },
    ]);
    syncTransport();
    return;
  }
  if (result.compileError) {
    state.flight = null;
    setLog([
      { kind: 'error', text: 'PROGRAM REJECTED: ' + result.compileError },
      { kind: 'muted', text: 'The guidance computer could not load the program, so nothing was flown.' },
    ]);
    syncTransport();
    return;
  }

  if (result.runs) {
    state.trial = { runs: result.runs, summary: result.summary, selected: 0 };
    const previous = Number(load('llc.best.' + mission.id)) || 0;
    if (result.summary.landed > previous) save('llc.best.' + mission.id, String(result.summary.landed));
    refreshMissionTabs();
    // Open on the first failure, since that is the one worth watching.
    const firstFailure = result.runs.findIndex((run) => run.outcome.status !== 'landed');
    selectRun(firstFailure === -1 ? 0 : firstFailure);
    return;
  }

  const { tape, outcome } = result;
  showFlight(tape, outcome, mission);
  if (outcome.status === 'landed') {
    const previous = Number(load('llc.best.' + mission.id)) || 0;
    if (outcome.score > previous) save('llc.best.' + mission.id, String(outcome.score));
    refreshMissionTabs();
  }
  setLog(describeFlight(outcome));
}

/** Put one flight on the screen and start replaying it. */
function showFlight(tape, outcome, mission) {
  state.flight = {
    tape,
    outcome,
    mission, // the mission actually flown: for a trial, one scenario of it
    duration: tape.time[tape.length - 1],
    ranges: computeRanges(tape, mission),
    // On fault missions the tapes show what each sensor actually reported
    // instead, which is what the program had to work with.
    naiveVelocity: mission.sensors.altitudeNoise && !hasSensorFaults(mission) ? differentiate(tape) : null,
  };
  state.playT = 0;
  state.post = 0;
  state.playing = true;
  syncTransport();
  Object.assign(window.__llc, { mission, tape, outcome, trial: state.trial });
}

// ---------------------------------------------------------------------
// Certification trials
// ---------------------------------------------------------------------

const scenarioMission = (trial, scenario) => ({ ...trial, ...scenario });

function cellClass(status) {
  if (status === 'landed') return 'ok';
  return status === 'crashed' || status === 'lost' || status === 'timeout' ? 'bad' : 'warn';
}

/** Replay one scenario of the trial that has just been flown. */
function selectRun(index) {
  const trial = state.mission;
  const { runs, summary } = state.trial;
  const run = runs[index];
  state.trial.selected = index;
  showFlight(run.tape, run.outcome, scenarioMission(trial, run.scenario));

  const counts = {};
  for (const { outcome } of runs) {
    const [title] = VERDICTS[outcome.status](outcome);
    counts[title] = (counts[title] ?? 0) + 1;
  }
  const breakdown = Object.entries(counts)
    .map(([title, n]) => `${n} ${title.toLowerCase()}`)
    .join(' · ');
  setLog([
    {
      kind: summary.certified ? 'good' : 'error',
      text: `${summary.certified ? 'CERTIFIED' : 'NOT CERTIFIED'}: ${summary.landed} of ${summary.total} landed (${summary.needed} needed). ${breakdown}.`,
    },
    { kind: 'muted', text: `Scenario ${run.scenario.number}: ${trial.describe(run.scenario)}` },
    ...describeFlight(run.outcome),
  ]);
  renderTrial();
}

function renderTrial() {
  const trial = state.mission;
  $('trial').hidden = !trial.trial;
  if (!trial.trial) return;

  const results = state.trial;
  const summary = $('trial-summary');
  if (results) {
    const { landed, total, needed, certified } = results.summary;
    summary.textContent = `${landed} / ${total} LANDED · ${certified ? 'CERTIFIED' : `NOT CERTIFIED, NEED ${needed}`}`;
    summary.className = certified ? 'pass' : 'fail';
    const run = results.runs[results.selected];
    $('trial-scenario').textContent = `#${run.scenario.number}: ${trial.describe(run.scenario)}`;
  } else {
    summary.textContent = `${trial.scenarios} SCENARIOS · LAND ${neededToCertify(trial)} TO CERTIFY`;
    summary.className = '';
    $('trial-scenario').textContent = 'Launch to fly them all. Scenario 1 is shown above.';
  }

  const grid = $('trial-grid');
  if (grid.children.length !== trial.scenarios) {
    grid.textContent = '';
    for (let i = 0; i < trial.scenarios; i++) {
      const cell = document.createElement('button');
      cell.textContent = String(i + 1);
      cell.addEventListener('click', () => state.trial && selectRun(i));
      grid.append(cell);
    }
  }
  [...grid.children].forEach((cell, i) => {
    const run = results?.runs[i];
    cell.className = 'trial-cell' + (run ? ' ' + cellClass(run.outcome.status) : '');
    cell.disabled = !run;
    cell.setAttribute('aria-pressed', String(Boolean(run) && results.selected === i));
    cell.title = run
      ? `Scenario ${i + 1}: ${VERDICTS[run.outcome.status](run.outcome)[0].toLowerCase()}. ${trial.describe(run.scenario)}`
      : `Scenario ${i + 1}`;
  });
}

// What a program gets if it estimates velocity as the change between two
// altimeter readings divided by the tick length. Shown on the velocity tape
// for noisy missions, so the player can see why that is not good enough.
function differentiate(tape) {
  const out = new Float32Array(tape.length);
  for (let i = 1; i < tape.length; i++) {
    out[i] = (tape.sensedAltitude[i] - tape.sensedAltitude[i - 1]) / CONTROL_DT;
  }
  out[0] = out[1] ?? 0;
  return out;
}

function computeRanges(tape, mission) {
  let altMax = mission.start.altitude;
  let velMin = -5;
  let velMax = 2;
  let offsetMax = (mission.pad?.radius ?? 0) * 2;
  let pitchMax = 15;
  for (let i = 0; i < tape.length; i++) {
    altMax = Math.max(altMax, tape.altitude[i]);
    velMin = Math.min(velMin, tape.velocity[i], tape.drift[i], tape.crossDrift[i]);
    velMax = Math.max(velMax, tape.velocity[i], tape.drift[i], tape.crossDrift[i]);
    offsetMax = Math.max(offsetMax, Math.abs(tape.x[i]), Math.abs(tape.z[i]));
    pitchMax = Math.max(pitchMax, Math.min(180, Math.abs(tape.pitch[i])), Math.min(180, Math.abs(tape.roll[i])));
  }
  const pad = (velMax - velMin) * 0.06;
  return {
    altMax: altMax * 1.06,
    velMin: velMin - pad,
    velMax: velMax + pad,
    offsetMax: offsetMax * 1.08,
    pitchMax: pitchMax * 1.1,
  };
}

const VERDICTS = {
  landed: (o) => [
    'TOUCHDOWN',
    `${o.impactSpeed.toFixed(2)} m/s · ` +
      (state.mission.pad ? `${o.miss.toFixed(1)} m from centre · ` : '') +
      `${o.fuelLeft.toFixed(1)} kg left · SCORE ${o.score}`,
  ],
  hard: (o) => ['HARD LANDING', `${o.impactSpeed.toFixed(2)} m/s · gear collapsed · limit ${SOFT_LANDING_SPEED.toFixed(1)}`],
  tipped: (o) =>
    o.tilt > MAX_LANDING_TILT
      ? ['TIPPED OVER', `leaning ${o.tilt.toFixed(1)}° at touchdown · limit ${MAX_LANDING_TILT}°`]
      : ['TIPPED OVER', `drifting ${o.drift.toFixed(2)} m/s at touchdown · limit ${MAX_LANDING_DRIFT.toFixed(1)}`],
  missed: (o) => [
    'OFF TARGET',
    `a soft landing ${o.miss.toFixed(0)} m from the pad · limit ${state.mission.pad.radius} m`,
  ],
  crashed: (o) => {
    if (o.tilt > 45) return ['LOSS OF VEHICLE', `hit the surface leaning ${Math.min(o.tilt, 180).toFixed(0)}°`];
    if (o.impactSpeed <= HARD_LANDING_SPEED) return ['LOSS OF VEHICLE', `hit the surface sliding at ${o.drift.toFixed(1)} m/s`];
    return ['LOSS OF VEHICLE', `impact at ${o.impactSpeed.toFixed(1)} m/s`];
  },
  timeout: () => ['MISSION CLOCK EXPIRED', 'the lander never reached the surface'],
  lost: () => ['LOSS OF SIGNAL', 'the lander left the descent corridor'],
};

function describeFlight(outcome) {
  const lines = [];
  for (const warning of outcome.warnings) {
    lines.push({ kind: 'warn', time: warning.time, text: 'WARNING: ' + warning.message });
  }
  // Things that broke in flight, as mission control would have seen them.
  for (const event of outcome.events ?? []) {
    lines.push({ kind: 'warn', time: event.time, text: event.message });
  }
  for (const entry of outcome.logs) lines.push({ time: entry.time, text: entry.message });
  if (outcome.logsDropped > 0) {
    lines.push({ kind: 'muted', text: `(${outcome.logsDropped} more log lines not shown)` });
  }
  if (outcome.fault) {
    const where = outcome.fault.line ? ` (line ${outcome.fault.line})` : '';
    lines.push({
      kind: 'error',
      time: outcome.fault.time,
      text: `PROGRAM FAULT${where}: ${outcome.fault.message}. Engine shut down.`,
    });
  }
  lines.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  const [title, detail] = VERDICTS[outcome.status](outcome);
  lines.push({
    kind: outcome.status === 'landed' ? 'good' : 'error',
    time: outcome.time,
    text: `${title}: ${detail}`,
  });
  return lines;
}

// Log lines that carry a time are revealed as the playhead reaches them, so
// the log never gives away the ending before the replay gets there.
function setLog(lines) {
  logLines = lines;
  logShown = -1;
  renderLog(true);
}

function renderLog(ended) {
  const visible = logLines.filter((line) => line.time === undefined || ended || line.time <= state.playT);
  if (visible.length === logShown) return;
  logShown = visible.length;
  const body = $('log');
  body.textContent = '';
  for (const line of visible) {
    const row = document.createElement('div');
    row.className = 'log-line ' + (line.kind ?? '');
    if (line.time !== undefined) {
      const stamp = document.createElement('span');
      stamp.className = 'stamp';
      stamp.textContent = 'T+' + line.time.toFixed(2).padStart(6, '0');
      row.append(stamp);
    }
    row.append(line.text);
    body.append(row);
  }
  if (visible.length === 0) {
    const row = document.createElement('div');
    row.className = 'log-line muted';
    row.textContent = 'Flight in progress...';
    body.append(row);
  }
  body.scrollTop = body.scrollHeight;
}

// ---------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------

function togglePlay() {
  if (!state.flight) return;
  if (!state.playing && state.playT >= state.flight.duration) {
    state.playT = 0; // replay from the top
    state.post = 0;
  }
  state.playing = !state.playing;
  syncTransport();
}

function setSpeed(speed) {
  state.speed = speed;
  for (const button of $('speeds').children) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === speed));
  }
}

function seek(t) {
  if (!state.flight) return;
  state.playT = Math.min(state.flight.duration, Math.max(0, t));
  state.post = 0;
  if (state.playT < state.flight.duration) state.playing = false;
  syncTransport();
}

function syncTransport() {
  const has = Boolean(state.flight);
  $('play').disabled = !has;
  $('scrub').disabled = !has;
  $('scrub').max = has ? state.flight.duration : 1;
  $('play').textContent = state.playing ? 'PAUSE' : has && state.playT >= state.flight.duration ? 'REPLAY' : 'PLAY';
}

// Read the tape at an arbitrary time by interpolating between samples.
function sample(tape, t) {
  const last = tape.length - 1;
  let i = Math.min(Math.floor(t / CONTROL_DT), last - 1);
  if (i < 0) i = 0;
  while (i < last - 1 && tape.time[i + 1] < t) i++;
  const t0 = tape.time[i];
  const t1 = tape.time[i + 1];
  const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
  const mix = (a) => a[i] + (a[i + 1] - a[i]) * f;
  return {
    altitude: mix(tape.altitude),
    velocity: mix(tape.velocity),
    fuel: mix(tape.fuel),
    x: mix(tape.x),
    drift: mix(tape.drift),
    pitch: mix(tape.pitch),
    z: mix(tape.z),
    crossDrift: mix(tape.crossDrift),
    roll: mix(tape.roll),
    yaw: mix(tape.yaw),
    // Blending the four numbers is close enough between samples a twentieth
    // of a second apart; the view normalises the result.
    q: [mix(tape.qx), mix(tape.qy), mix(tape.qz), mix(tape.qw)],
    // Throttle is a held command, not a continuous quantity: do not blend it.
    throttle: f >= 1 ? tape.throttle[i + 1] : tape.throttle[i],
  };
}

let lastFrame = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000 || 0);
  lastFrame = now;

  const flight = state.flight;
  let view;
  let ended = false;

  if (flight) {
    if (state.playing) {
      state.playT += dt * state.speed;
      if (state.playT >= flight.duration) {
        state.playT = flight.duration;
        state.playing = false;
        syncTransport();
      }
    }
    ended = state.playT >= flight.duration;
    if (ended) state.post += dt;
    view = sample(flight.tape, state.playT);
    $('scrub').value = state.playT;
  } else {
    const start = state.mission.start;
    view = {
      altitude: start.altitude,
      velocity: start.velocity,
      fuel: start.fuel,
      throttle: 0,
      x: start.x ?? 0,
      drift: start.drift ?? 0,
      pitch: start.pitch ?? 0,
      z: start.z ?? 0,
      crossDrift: start.crossDrift ?? 0,
      roll: start.roll ?? 0,
      yaw: start.yaw ?? 0,
      q: startOrientation(start),
    };
  }

  scene.update({
    x: view.x,
    z: view.z,
    altitude: view.altitude,
    q: view.q,
    drift: view.drift,
    crossDrift: view.crossDrift,
    showBeacon: Boolean(state.mission.pad),
    throttle: view.throttle,
    time: state.playT,
    status: flight?.outcome.status,
    ended,
    post: state.post,
    impactSpeed: flight?.outcome.impactSpeed ?? 0,
  });

  renderReadouts(view);
  renderVerdict(ended);
  renderLog(ended || !flight);
  renderCharts(view);
  requestAnimationFrame(frame);
}

function renderReadouts(view) {
  $('r-alt').textContent = view.altitude.toFixed(1);
  $('r-vel').textContent = view.velocity.toFixed(1);
  $('r-fuel').textContent = view.fuel.toFixed(1);
  $('r-thr').textContent = Math.round(view.throttle * 100);
  $('r-fuel').classList.toggle('warn', view.fuel <= 0.05);
  $('r-vel').classList.toggle('warn', view.altitude < 30 && view.velocity < -SOFT_LANDING_SPEED);
  if (isTilt(state.mission)) {
    const low = view.altitude < 30;
    // On 3D missions each cell shows the x value then the z value.
    const pair = (a, b, digits) => (is3D(state.mission) ? `${a.toFixed(digits)}  ${b.toFixed(digits)}` : a.toFixed(1));
    $('r-offset').textContent = pair(view.x, view.z, 0);
    $('r-drift').textContent = pair(view.drift, view.crossDrift, 1);
    $('r-pitch').textContent = pair(view.pitch, view.roll, 0);
    $('r-offset').classList.toggle('warn', low && Math.hypot(view.x, view.z) > state.mission.pad.radius);
    $('r-drift').classList.toggle('warn', low && Math.hypot(view.drift, view.crossDrift) > MAX_LANDING_DRIFT);
    $('r-pitch').classList.toggle('warn', low && Math.max(Math.abs(view.pitch), Math.abs(view.roll)) > MAX_LANDING_TILT);
  }
  $('hud-clock').textContent = 'T+' + state.playT.toFixed(1).padStart(5, '0');
}

let verdictShownFor = null;

// The lamp the game is named for. On the real lander it lit when a probe
// under a footpad touched the surface; here it lights when the replay
// reaches a safe touchdown, and stays dark for anything else.
let lampLit = null;
function renderLamp(lit) {
  if (lit === lampLit) return;
  lampLit = lit;
  const lamp = $('contact-lamp');
  lamp.classList.toggle('lit', lit);
  lamp.setAttribute('aria-label', lit ? 'Contact light: on' : 'Contact light: off');
}

function renderVerdict(ended) {
  renderLamp(Boolean(ended && state.flight && state.flight.outcome.status === 'landed'));
  const box = $('verdict');
  const outcome = ended ? state.flight.outcome : null;
  if (outcome === verdictShownFor) return;
  verdictShownFor = outcome;
  box.hidden = !outcome;
  if (!outcome) return;
  const [title, detail] = VERDICTS[outcome.status](outcome);
  $('verdict-title').textContent = title;
  $('verdict-detail').textContent = detail;
  box.classList.toggle('bad', outcome.status !== 'landed');
}

// Does this mission make the altimeter or velocity sensor misreport? (As
// opposed to drifting gyros or dead thrusters, which the other tapes show.)
function hasSensorFaults(mission) {
  const faults = mission.faults;
  return Boolean(faults && ((faults.events?.length ?? 0) > 0 || faults.altimeterMaxTilt != null));
}

function renderCharts(view) {
  const flight = state.flight;
  const mission = flight?.mission ?? state.mission;
  const tape = flight?.tape;
  const common = {
    time: tape?.time,
    count: tape?.length ?? 0,
    duration: flight?.duration ?? 0,
    playT: state.playT,
  };
  const ranges = flight?.ranges ?? {
    altMax: mission.start.altitude * 1.06,
    velMin: Math.min(-10, (mission.start.velocity ?? 0) * 1.1),
    velMax: Math.max(2, (mission.start.drift ?? 0) * 1.1),
    offsetMax: Math.max(20, Math.abs(mission.start.x ?? 0) * 1.08, Math.abs(mission.start.z ?? 0) * 1.08),
    pitchMax: Math.max(15, Math.abs(mission.start.pitch ?? 0) * 1.1, Math.abs(mission.start.roll ?? 0) * 1.1),
  };
  const tilt = isTilt(mission);
  const threeD = is3D(mission);
  const gyros = Boolean(mission.faults?.gyroDrift || mission.sensors.lag?.gyros);
  const sensorFaults = hasSensorFaults(mission);
  // Noisy or late radar: plot what the program was told over the truth.
  const lateRadar = Boolean(mission.sensors.lag?.radar);
  const reported = lateRadar || Boolean(mission.sensors.noise);
  const REPORTED = '   (DOTS = WHAT THE RADAR REPORTED)';
  const LIMIT = '#c9803a';
  const CYAN = '#7fd8ff';
  const CYAN_DIM = '#1f4f66';
  // On 3D missions the z-axis twin of each quantity is drawn in blue.
  const withCross = (main, cross) =>
    !tape ? [] : threeD ? [{ data: cross, color: CYAN, dim: CYAN_DIM }, { data: main }] : [{ data: main }];

  drawChart(charts.alt, {
    ...common,
    label: sensorFaults ? 'ALTITUDE  M   (DOTS = ALTIMETER, RED = NO READING)' : lateRadar ? 'ALTITUDE  M' + REPORTED : 'ALTITUDE  M',
    gaps: tape && sensorFaults ? tape.sensedAltitude : null,
    value: view.altitude.toFixed(1),
    yMin: 0,
    yMax: ranges.altMax,
    traces: !tape
      ? []
      : sensorFaults || lateRadar
        ? [{ data: tape.sensedAltitude, dots: true, color: AMBER }, { data: tape.altitude }]
        : [{ data: tape.altitude }],
  });

  const velTraces = [];
  if (tape) {
    if (flight.naiveVelocity) velTraces.push({ data: flight.naiveVelocity, dots: true, color: AMBER });
    if (sensorFaults && mission.sensors.velocity && !tilt) {
      velTraces.push({ data: tape.sensedVelocity, dots: true, color: AMBER });
    }
    if (reported && mission.sensors.velocity && !tilt) velTraces.push({ data: tape.sensedVelocity, dots: true, color: AMBER });
    if (reported && tilt) velTraces.push({ data: tape.sensedDrift, dots: true, color: AMBER });
    if (threeD) velTraces.push({ data: tape.crossDrift, color: CYAN, dim: CYAN_DIM });
    if (tilt) velTraces.push({ data: tape.drift, color: AMBER, dim: '#6b4a1c' });
    velTraces.push({ data: tape.velocity });
  }
  drawChart(charts.vel, {
    ...common,
    gaps: tape && sensorFaults && mission.sensors.velocity && !tilt ? tape.sensedVelocity : null,
    label: sensorFaults && !tilt
      ? 'VELOCITY  M/S   (DOTS = SENSOR, RED = NO READING)'
      : reported
      ? tilt ? 'VELOCITY  M/S   (AMBER = DRIFT, DOTS = DRIFT AS REPORTED)' : 'VELOCITY  M/S' + REPORTED
      : mission.sensors.altitudeNoise
      ? 'VELOCITY  M/S   (DOTS = ALTIMETER CHANGE / DT)'
      : threeD
        ? 'VELOCITY  M/S   (AMBER = DRIFT X, BLUE = Z)'
        : tilt
        ? 'VELOCITY  M/S   (AMBER = DRIFT)'
        : 'VELOCITY  M/S',
    value: view.velocity.toFixed(1),
    yMin: ranges.velMin,
    yMax: ranges.velMax,
    traces: velTraces,
    refLines: [{ y: -SOFT_LANDING_SPEED, color: LIMIT, label: 'SAFE TOUCHDOWN LIMIT' }],
  });

  if (tilt) {
    drawChart(charts.offset, {
      ...common,
      label: threeD ? 'OFFSET FROM PAD  M   (GREEN = X, BLUE = Z)' : 'OFFSET FROM PAD  M',
      value: threeD ? `${view.x.toFixed(0)}  ${view.z.toFixed(0)}` : view.x.toFixed(1),
      yMin: -ranges.offsetMax,
      yMax: ranges.offsetMax,
      traces: withCross(tape?.x, tape?.z),
      refLines: [{ y: 0, color: LIMIT, label: 'PAD' }],
    });
    drawChart(charts.pitch, {
      ...common,
      label: gyros
        ? threeD
          ? 'TRUE PITCH  DEG   (BLUE = ROLL, DOTS = GYROS)'
          : 'TRUE PITCH  DEG   (DOTS = WHAT THE GYROS REPORT)'
        : threeD
          ? 'PITCH  DEG   (BLUE = ROLL)'
          : 'PITCH  DEG',
      value: threeD ? `${view.pitch.toFixed(0)}  ${view.roll.toFixed(0)}` : view.pitch.toFixed(1),
      yMin: -ranges.pitchMax,
      yMax: ranges.pitchMax,
      // Where the gyros drift, plot their readings over the truth.
      traces: [
        ...withCross(tape?.pitch, tape?.roll),
        ...(tape && gyros ? [{ data: tape.sensedPitch, dots: true, color: AMBER }] : []),
        ...(tape && gyros && threeD ? [{ data: tape.sensedRoll, dots: true, color: '#c8a8ff' }] : []),
      ],
      refLines: [{ y: 0, color: LIMIT, label: 'UPRIGHT' }],
    });
  }

  if (threeD) {
    let yawMax = 30;
    if (tape) for (let i = 0; i < tape.length; i++) yawMax = Math.max(yawMax, Math.abs(tape.yaw[i]));
    drawChart(charts.yaw, {
      ...common,
      label: 'TRUE HEADING (YAW)  DEG',
      value: view.yaw.toFixed(0),
      yMin: -yawMax * 1.1,
      yMax: yawMax * 1.1,
      traces: tape ? [{ data: tape.yaw }] : [],
      refLines: [{ y: 0, color: LIMIT, label: 'FACING +X' }],
    });
  }

  drawChart(charts.thr, {
    ...common,
    label: 'THROTTLE  %   (AMBER = FUEL %)',
    value: Math.round(view.throttle * 100) + '%',
    yMin: 0,
    yMax: 105,
    traces: tape
      ? [
          { data: tape.fuel, scale: 100 / mission.start.fuel, color: AMBER, dim: '#6b4a1c' },
          { data: tape.throttle, scale: 100 },
        ]
      : [],
  });
}
