// The guide panel: a primer on the blocks and one on the JavaScript.
//
// It opens over the camera and tapes, which are not needed while writing,
// and leaves the briefing and the editor in view so a step can be read and
// then tried. The words and examples are in guide/content.js.

import { GUIDE } from '../guide/content.js';
import { createBlocksPreview } from './blocksEditor.js';

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// `backticks` in the guide's text mark code and the names of things on screen.
export function prose(tag, text, className) {
  const node = element(tag, className);
  text.split('`').forEach((part, i) => {
    if (part) node.append(i % 2 ? element('code', null, part) : document.createTextNode(part));
  });
  return node;
}

/**
 * @param panel    the guide's container element
 * @param button   the button that opens and closes it
 * @param getMode  returns 'blocks' or 'code', whichever editor is showing
 */
export function createGuide(panel, button, getMode) {
  let previews = [];
  let shown = null;

  const head = element('div', 'panel-head');
  const title = element('span', 'guide-title', 'GUIDE');
  const tabs = element('div', 'modes');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Which primer');
  const tabFor = {};
  for (const [mode, primer] of Object.entries(GUIDE)) {
    const tab = element('button', 'btn btn-small', primer.label);
    tab.addEventListener('click', () => show(mode));
    tabFor[mode] = tab;
    tabs.append(tab);
  }
  const close = element('button', 'btn btn-small', 'CLOSE');
  close.title = 'Close the guide (Esc)';
  close.addEventListener('click', () => api.close());
  head.append(title, tabs, close);

  const body = element('div', 'panel-body guide-body');
  body.tabIndex = 0; // so the arrow keys and Page Down scroll it
  panel.append(head, body);

  function clear() {
    for (const preview of previews) preview.dispose();
    previews = [];
    body.replaceChildren();
  }

  function show(mode) {
    clear();
    shown = mode;
    const primer = GUIDE[mode];
    for (const [key, tab] of Object.entries(tabFor)) tab.setAttribute('aria-pressed', String(key === mode));

    const page = element('div', 'guide-page');
    page.append(element('h2', null, primer.title));

    const contents = element('ol', 'guide-contents');
    page.append(contents);

    primer.sections.forEach((section, index) => {
      const heading = element('h3', null, section.title);
      heading.id = `guide-${mode}-${index}`;
      heading.tabIndex = -1;
      const item = element('li');
      const link = element('button', 'guide-link', section.title);
      link.addEventListener('click', () => {
        heading.scrollIntoView({ block: 'start' });
        heading.focus({ preventScroll: true });
      });
      item.append(link);
      contents.append(item);

      page.append(heading);
      for (const text of section.text ?? []) page.append(prose('p', text));
      if (section.list) {
        const list = element('ul');
        for (const text of section.list) list.append(prose('li', text));
        page.append(list);
      }
      for (const text of section.after ?? []) page.append(prose('p', text));

      if (section.blocks || section.code) {
        const example = element('div', 'guide-example');
        let code = section.code;
        if (section.blocks) {
          const scroller = element('div', 'guide-blocks');
          const canvas = element('div', 'guide-blocks-canvas');
          scroller.append(canvas);
          example.append(scroller);
          page.append(example); // must be in the page before Blockly measures it
          body.append(page);
          const preview = createBlocksPreview(canvas, section.blocks);
          previews.push(preview);
          code = preview.code;
          example.append(element('div', 'guide-caption', 'THE SAME PROGRAM AS JAVASCRIPT'));
        } else {
          page.append(example);
        }
        example.append(element('pre', 'guide-code', code.trimEnd()));
        const result = prose('p', section.result, 'guide-result');
        result.prepend(element('span', 'guide-caption', 'WHAT HAPPENS'), document.createTextNode(' '));
        example.append(result);
      }
    });

    body.append(page);
    body.scrollTop = 0;
  }

  const api = {
    isOpen: () => !panel.hidden,
    open(mode = getMode()) {
      // The panel covers the column it sits in; that column may be scrolled.
      panel.parentElement.scrollTop = 0;
      panel.parentElement.classList.add('guide-open');
      panel.hidden = false;
      button.setAttribute('aria-pressed', 'true');
      show(GUIDE[mode] ? mode : 'blocks');
      body.focus({ preventScroll: true });
    },
    close({ refocus = true } = {}) {
      if (panel.hidden) return;
      panel.hidden = true;
      panel.parentElement.classList.remove('guide-open');
      button.setAttribute('aria-pressed', 'false');
      clear();
      shown = null;
      if (refocus) button.focus();
    },
    toggle() {
      if (api.isOpen()) api.close();
      else api.open();
    },
    shown: () => shown,
  };

  button.addEventListener('click', () => api.toggle());
  return api;
}
