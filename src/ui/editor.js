// Code editor (CodeMirror 6) with a phosphor-terminal theme.

import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { commandsFor, constantsFor, readingsFor } from './reference.js';

const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: '#b8f5c8',
      backgroundColor: '#07100a',
      fontSize: '13px',
    },
    '.cm-scroller': {
      fontFamily: "'IBM Plex Mono', ui-monospace, Consolas, monospace",
      lineHeight: '1.55',
    },
    '.cm-content': { caretColor: '#7dffa4' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#7dffa4', borderLeftWidth: '2px' },
    '&.cm-focused': { outline: 'none' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      { backgroundColor: '#1d5a34' },
    '.cm-gutters': {
      backgroundColor: '#07100a',
      color: '#3d7a52',
      border: 'none',
      borderRight: '1px solid #16301f',
    },
    '.cm-activeLine': { backgroundColor: '#0c1a11' },
    '.cm-activeLineGutter': { backgroundColor: '#0c1a11', color: '#7dffa4' },
    '.cm-matchingBracket': { backgroundColor: '#1d5a34', outline: 'none' },
    '.cm-tooltip': { backgroundColor: '#0c1a11', border: '1px solid #1f4a2e', color: '#b8f5c8' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#1d5a34', color: '#eafff0' },
    '.cm-panels': { backgroundColor: '#0c1a11', color: '#b8f5c8' },
    '.cm-textfield': { backgroundColor: '#07100a', color: '#b8f5c8', border: '1px solid #1f4a2e' },
    '.cm-button': { backgroundImage: 'none', backgroundColor: '#16301f', color: '#b8f5c8', border: '1px solid #1f4a2e' },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: t.comment, color: '#4f8f66', fontStyle: 'italic' },
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword], color: '#ffb454' },
  { tag: [t.number, t.bool, t.null], color: '#ffe08a' },
  { tag: t.string, color: '#e8d9a0' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#eafff0' },
  { tag: t.propertyName, color: '#8fe3ff' },
  { tag: [t.operator, t.punctuation], color: '#79c890' },
]);

// Completions for the names only a flight program has. Type "sensors." and
// the editor offers the readings fitted on the current mission, each with
// what it means; likewise LANDER. and, inside the braces of a return, the
// commands. They sit alongside the editor's own JavaScript completions.
let completionMission = null;

const option = (label, type, detail, info) => ({ label, type, detail, info });

function landerCompletions(context) {
  const mission = completionMission;
  if (!mission) return null;

  const member = context.matchBefore(/\b(sensors|LANDER)\.\w*$/);
  if (member) {
    const object = member.text.slice(0, member.text.indexOf('.'));
    const options =
      object === 'sensors'
        ? readingsFor(mission).map(([name, meaning]) => option(name.replace('sensors.', ''), 'property', '', meaning))
        : constantsFor(mission)
            .filter(([name]) => name.startsWith('LANDER.'))
            .map(([name, value, meaning]) => option(name.replace('LANDER.', ''), 'constant', value, meaning));
    return { from: member.from + object.length + 1, options, validFor: /^\w*$/ };
  }

  const word = context.matchBefore(/\w+$/);
  if (!word && !context.explicit) return null;
  const from = word ? word.from : context.pos;
  if (context.state.sliceDoc(from - 1, from) === '.') return null; // a property of something else
  const globals = constantsFor(mission).filter(([name]) => !name.includes('.'));
  return {
    from,
    validFor: /^\w*$/,
    options: [
      option('sensors', 'variable', '', 'this tick’s readings: type a dot after it for the list'),
      option('LANDER', 'constant', '', 'fixed facts about the lander: type a dot after it for the list'),
      ...globals.map(([name, value, meaning]) => option(name, 'constant', value, meaning)),
      option('log', 'function', '(label, value)', 'writes a line to the flight log'),
      ...commandsFor(mission).map(([name, meaning]) => option(name, 'property', 'command', meaning)),
    ],
  };
}

/**
 * @param parent    element to mount into
 * @param onChange  called with the full text after every edit
 * @param onLaunch  called on Ctrl/Cmd+Enter
 */
export function createEditor(parent, { onChange, onLaunch }) {
  const view = new EditorView({
    parent,
    doc: '',
    extensions: [
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onLaunch();
              return true;
            },
          },
        ]),
      ),
      basicSetup,
      javascript(),
      javascriptLanguage.data.of({ autocomplete: landerCompletions }),
      theme,
      syntaxHighlighting(highlight),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange(update.state.doc.toString());
      }),
    ],
  });

  return {
    getText: () => view.state.doc.toString(),
    setText(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    },
    /** Which mission the completions should describe. */
    setMission(mission) {
      completionMission = mission;
    },
    /** Put text in at the cursor (replacing any selection) and take focus. */
    insert(text) {
      view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' });
      view.focus();
    },
  };
}
