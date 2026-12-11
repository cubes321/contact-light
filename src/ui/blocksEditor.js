// The blocks editor: a Blockly workspace themed to match the console.

import { Blockly, generateProgram, setBlockMission, toolboxFor, withAllSensors } from '../blocks/definitions.js';

const theme = Blockly.Theme.defineTheme('guidance-console', {
  name: 'guidance-console',
  base: Blockly.Themes.Classic,
  blockStyles: {
    hat_blocks: { colourPrimary: '#b07a1e', hat: 'cap' },
    lander_blocks: { colourPrimary: '#a35f1c' },
    sensor_blocks: { colourPrimary: '#1c7868' },
    logic_blocks: { colourPrimary: '#2a6788' },
    math_blocks: { colourPrimary: '#35764a' },
    variable_blocks: { colourPrimary: '#7a4c8c' },
    variable_dynamic_blocks: { colourPrimary: '#7a4c8c' },
    list_blocks: { colourPrimary: '#8a4a3c' },
  },
  categoryStyles: {
    lander_category: { colour: '#d39a35' },
    logic_category: { colour: '#3f8fba' },
    math_category: { colour: '#4fa56a' },
    list_category: { colour: '#c9705c' },
    variable_category: { colour: '#a66cbc' },
  },
  componentStyles: {
    workspaceBackgroundColour: '#07100a',
    toolboxBackgroundColour: '#0b160f',
    toolboxForegroundColour: '#b8f5c8',
    flyoutBackgroundColour: '#0f2016',
    flyoutForegroundColour: '#b8f5c8',
    flyoutOpacity: 0.96,
    scrollbarColour: '#1f4a2e',
    scrollbarOpacity: 0.8,
    insertionMarkerColour: '#eafff0',
    insertionMarkerOpacity: 0.4,
    cursorColour: '#7dffa4',
  },
  fontStyle: { family: "'IBM Plex Mono', ui-monospace, Consolas, monospace", size: 10, weight: '500' },
});

// Blockly asks for variable names and confirmations through the browser's
// built-in pop-ups by default. Those are jarring, and some embedded browsers
// do not provide them at all, so use a small dialog of our own instead.
function ask({ message, input, defaultValue = '' }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'console-dialog';
    const form = document.createElement('form');
    form.method = 'dialog';
    const text = document.createElement('p');
    text.textContent = message;
    form.append(text);
    let field = null;
    if (input) {
      field = document.createElement('input');
      field.type = 'text';
      field.value = defaultValue;
      field.setAttribute('aria-label', message);
      form.append(field);
    }
    const buttons = document.createElement('div');
    buttons.className = 'console-dialog-buttons';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-small';
    cancel.textContent = 'CANCEL';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'btn btn-small btn-primary';
    ok.textContent = 'OK';
    buttons.append(cancel, ok);
    form.append(buttons);
    dialog.append(form);
    document.body.append(dialog);

    let result = input ? null : false;
    form.addEventListener('submit', () => {
      result = input ? field.value : true;
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    dialog.showModal();
    if (field) field.select();
  });
}

Blockly.dialog.setPrompt((message, defaultValue, callback) => {
  ask({ message, input: true, defaultValue }).then(callback);
});
Blockly.dialog.setConfirm((message, callback) => {
  ask({ message }).then(callback);
});
Blockly.dialog.setAlert((message, callback) => {
  ask({ message }).then(() => callback?.());
});

/** The same dialog, for the page's own confirmations. */
export const confirmDialog = (message) => ask({ message });

/**
 * A read-only picture of a block program, for the guide. The element is
 * sized to fit the blocks. Returns { code, dispose }.
 */
export function createBlocksPreview(parent, saved) {
  const scale = 0.8;
  const pad = 10;
  const workspace = Blockly.inject(parent, {
    readOnly: true,
    theme,
    renderer: 'thrasos',
    media: import.meta.env.BASE_URL + 'blockly-media/',
    sounds: false,
    trashcan: false,
    zoom: { controls: false, wheel: false, startScale: scale },
    move: { scrollbars: false, drag: false, wheel: false },
  });
  const code = withAllSensors(() => {
    Blockly.Events.disable();
    try {
      Blockly.serialization.workspaces.load(saved, workspace);
    } finally {
      Blockly.Events.enable();
    }
    return generateProgram(workspace);
  });
  const box = workspace.getBlocksBoundingBox();
  parent.style.width = Math.ceil((box.right - box.left) * scale + 2 * pad) + 'px';
  parent.style.height = Math.ceil((box.bottom - box.top) * scale + 2 * pad) + 'px';
  Blockly.svgResize(workspace);
  workspace.translate(pad - box.left * scale, pad - box.top * scale);
  return { code, dispose: () => workspace.dispose() };
}

/**
 * @param parent    element to mount into
 * @param onChange  called after the player changes the program
 */
export function createBlocksEditor(parent, { onChange }) {
  const workspace = Blockly.inject(parent, {
    toolbox: { kind: 'categoryToolbox', contents: [] },
    theme,
    renderer: 'thrasos',
    media: import.meta.env.BASE_URL + 'blockly-media/',
    sounds: false,
    trashcan: true,
    grid: { spacing: 24, length: 1, colour: '#16301f', snap: false },
    zoom: { controls: false, wheel: true, startScale: 0.85, minScale: 0.4, maxScale: 1.6 },
    move: { scrollbars: true, drag: true, wheel: true },
    // One of each hat: a second "every tick" would have no meaning.
    maxInstances: { lander_tick: 1, lander_setup: 1 },
  });

  // Blocks not attached under a hat are greyed out and ignored.
  workspace.addChangeListener(Blockly.Events.disableOrphans);

  workspace.addChangeListener((event) => {
    if (event.isUiEvent || event.type === Blockly.Events.FINISHED_LOADING) return;
    onChange();
  });

  new ResizeObserver(() => Blockly.svgResize(workspace)).observe(parent);

  return {
    /** Show a mission's program. Returns false if the saved state would not load. */
    load(mission, saved) {
      setBlockMission(mission);
      workspace.updateToolbox(toolboxFor(mission));
      // Loading is not the player editing, so keep it out of change events
      // and out of the undo history.
      Blockly.Events.disable();
      let ok = true;
      try {
        Blockly.serialization.workspaces.load(saved, workspace);
      } catch (error) {
        console.warn('Saved blocks could not be loaded:', error);
        workspace.clear();
        ok = false;
      } finally {
        Blockly.Events.enable();
      }
      workspace.clearUndo();
      workspace.scroll(12, 12);
      return ok;
    },
    getState: () => Blockly.serialization.workspaces.save(workspace),
    getCode: () => generateProgram(workspace),
    workspace,
  };
}
