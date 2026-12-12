// The code editor's reference strip: what this lander can read and command,
// and the JavaScript a flight program is most likely to need.
//
// The first three lists are worked out from the mission, so the strip, the
// briefing and the editor's completions can never disagree. Only the syntax
// crib is written by hand.

import { CONTROL_DT, GRAVITY, LANDER } from '../sim/sim.js';

/** The commands a program may return on this mission, as [name, meaning]. */
export function commandsFor(mission) {
  const threeD = mission.dims === 3;
  const commands = [['throttle', 'main engine, 0 (off) to 1 (full)']];
  if (mission.attitude === 'hold') {
    commands.push(['pitch', 'degrees to lean toward +x; the autopilot turns the lander to it (up to 75)']);
    if (threeD) {
      commands.push(['roll', 'degrees to lean toward +z (up to 75)']);
      commands.push(['yaw', 'heading to turn to, in degrees; leave it out to hold 0']);
    }
  }
  if (mission.attitude === 'rcs') {
    commands.push(['rcs', `pitch thrusters, -1 to 1; changes pitch rate by up to ${LANDER.maxPitchAccel} deg/s each second`]);
    if (threeD) {
      commands.push(['rcsRoll', 'roll thrusters, -1 to 1']);
      commands.push(['rcsYaw', 'yaw thrusters, -1 to 1']);
    }
  }
  return commands;
}

/** The fixed figures a program can use, as [name, value, meaning]. */
export function constantsFor(mission) {
  const constants = [
    ['GRAVITY', `${GRAVITY} m/s²`, 'the Moon’s pull'],
    ['DT', `${CONTROL_DT} s`, 'the length of one tick'],
    ['LANDER.dryMass', `${LANDER.dryMass} kg`, 'mass without fuel; add sensors.fuel for mass now'],
    ['LANDER.maxThrust', `${LANDER.maxThrust} N`, 'the engine’s push at throttle 1'],
    ['LANDER.exhaustVelocity', `${LANDER.exhaustVelocity} m/s`, 'fuel burns at thrust ÷ this, in kg/s'],
  ];
  if (mission.attitude) {
    constants.push(['LANDER.maxPitchAccel', `${LANDER.maxPitchAccel} deg/s²`, 'the most the attitude thrusters can do']);
  }
  return constants;
}

/** The readings fitted on this mission, as [name, meaning], e.g. sensors.altitude. */
export function readingsFor(mission) {
  return mission.sensorNotes.filter(([, meaning]) => !meaning.startsWith('not fitted'));
}

// [what to type, what it means]. Where a block does the same job, the
// meaning names it, so that a player coming from blocks can find their feet.
const SYNTAX = [
  ['return { throttle: 0.5 };', 'ends tick() and sets the engine. Every path through tick() must reach one. Blocks: set throttle to'],
  ['const mass = LANDER.dryMass + sensors.fuel;', 'gives a value a name, for use on later lines'],
  ['let count = 0;', 'a name whose value can change: count = count + 1; Written above tick() it keeps its value between ticks. Blocks: a variable'],
  ['if (a < b) {\n  \n} else {\n  \n}', 'runs the first part when the test is true, the second when it is not. Blocks: if / else'],
  ['<  >  <=  >=  ===  !==', 'comparisons. Three equals signs ask "is it equal?"; one stores a value'],
  ['&&  ||  !', 'and, or, not'],
  ['+  -  *  /  ( )', 'sums, with brackets as on a calculator'],
  ['Math.min(a, b)', 'the smaller of two numbers; Math.max(a, b) the larger'],
  ['Math.max(0, Math.min(1, x))', 'pins x between 0 and 1. Blocks: constrain'],
  ['Math.abs(x)', 'drops a minus sign. Also Math.sqrt(x), and Math.sign(x) for -1, 0 or 1'],
  ['Math.sin(degrees * Math.PI / 180)', 'sin, cos and tan take radians here. The blocks take degrees'],
  ['Math.atan2(y, x) * 180 / Math.PI', 'the angle of a direction, in degrees'],
  ['Number.isNaN(x)', 'true when x is not a number, as a failed sensor reads. Blocks: is dead'],
  ["log('speed', sensors.velocity);", 'writes a line to the flight log'],
  ['// a note to yourself', 'a comment: the computer ignores the rest of the line'],
  ['let sent = [];', 'an empty list. sent.push(x) adds to the end, sent.length counts, sent.slice(-20) is the last 20'],
  ['for (const each of sent) {\n  \n}', 'runs once for every item in a list, oldest first'],
];

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param panel     the strip's container element
 * @param onInsert  called with the text of an entry when it is clicked
 * @returns { render(mission) }
 */
export function createReference(panel, { onInsert }) {
  function section(title, entries) {
    panel.append(element('h3', 'reference-title', title));
    const list = element('ul', 'reference-list');
    for (const { code, insert = code, value, meaning } of entries) {
      const item = element('li');
      const button = element('button', 'reference-entry', code);
      button.type = 'button';
      button.title = 'Put this into the program at the cursor';
      button.addEventListener('click', () => onInsert(insert));
      item.append(button);
      if (value) item.append(element('span', 'reference-value', value));
      item.append(element('span', 'reference-meaning', meaning));
      list.append(item);
    }
    panel.append(list);
  }

  return {
    render(mission) {
      const scroll = panel.scrollTop;
      panel.textContent = '';
      panel.append(element('p', 'reference-note', 'Click an entry to put it in at the cursor.'));
      section('READINGS · this flight', readingsFor(mission).map(([code, meaning]) => ({ code, meaning })));
      section(
        'COMMANDS · what tick() returns',
        commandsFor(mission).map(([name, meaning]) => ({ code: name + ':', insert: name + ': ', meaning })),
      );
      section('FIXED FIGURES', constantsFor(mission).map(([code, value, meaning]) => ({ code, value, meaning })));
      section('JAVASCRIPT', SYNTAX.map(([code, meaning]) => ({ code, meaning })));
      panel.append(element('p', 'reference-note', 'GUIDE, beside LAUNCH, explains each of these with a program you can fly.'));
      panel.scrollTop = scroll;
    },
  };
}
