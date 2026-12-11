// Code editor (CodeMirror 6) with a phosphor-terminal theme.

import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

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
  };
}
