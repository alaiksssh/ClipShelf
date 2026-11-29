// Shortcuts the user can change. Each action has a default combination, the places it works in
// ('editor', 'library'), its words, and the tooltips that show its key. Keys that move, select or
// leave (arrows, Escape, Delete, Ctrl+A/C/V/D…) stay fixed: they work as in every program.
//
// A combination is written "Ctrl+Alt+Shift+K": modifiers in that order, then the key, a letter in
// capitals. Shift only counts with letters and named keys: on an AZERTY keyboard, digits and signs
// need it to be typed at all.

export const ACTIONS = [
  { id: 'playPause', combo: 'Space', scopes: ['editor'], label: 'sc.playPause' },
  { id: 'mark', combo: 'B', scopes: ['editor'], label: 'sc.mark', tips: ['tool.mark'] },
  { id: 'split', combo: 'S', scopes: ['editor'], label: 'sc.split', tips: ['tool.split'] },
  { id: 'zoneStart', combo: 'I', scopes: ['editor'], label: 'keys.zoneStart' },
  { id: 'zoneEnd', combo: 'O', scopes: ['editor'], label: 'keys.zoneEnd' },
  { id: 'mute', combo: 'M', scopes: ['editor'], label: 'sc.mute', tips: ['piece.muteTitle', 'range.muteTitle'] },
  { id: 'toolSelect', combo: 'V', scopes: ['editor'], label: 'keys.toolSelect', tips: ['tool.select'] },
  { id: 'toolRazor', combo: 'C', scopes: ['editor'], label: 'keys.toolRazor', tips: ['tool.razor'] },
  { id: 'toolRazorTrack', combo: 'X', scopes: ['editor'], label: 'sc.razorTrack', tips: ['tool.razorTrack'] },
  { id: 'toolRange', combo: 'R', scopes: ['editor'], label: 'keys.toolRange', tips: ['tool.range'] },
  { id: 'magnet', combo: 'N', scopes: ['editor'], label: 'keys.magnet', tips: ['tool.magnet'] },
  { id: 'link', combo: 'L', scopes: ['editor'], label: 'keys.link', tips: ['tool.link'] },
  { id: 'fit', combo: '0', scopes: ['editor'], label: 'lib.showAll', tips: ['tool.fit'] },
  { id: 'transition', combo: 'Ctrl+T', scopes: ['editor'], label: 'sc.transition' },
  { id: 'sound', combo: 'Ctrl+M', scopes: ['editor'], label: 'sc.muteAll' },
  { id: 'undo', combo: 'Ctrl+Z', scopes: ['editor'], label: 'keys.undo' },
  { id: 'redo', combo: 'Ctrl+Y', scopes: ['editor'], label: 'keys.redo' },
  { id: 'export', combo: 'Ctrl+E', scopes: ['editor'], label: 'export.title' },
  { id: 'overwrite', combo: 'Ctrl+S', scopes: ['editor'], label: 'sc.overwrite' },
  { id: 'favorite', combo: 'F', scopes: ['editor', 'library'], label: 'sc.favorite', tips: ['lib.favorite', 'lib.favoritesTitle'] },
  { id: 'tags', combo: 'T', scopes: ['editor', 'library'], label: 'lib.tags', tips: ['lib.tagsKey', 'editor.addTags'] },
  { id: 'rename', combo: 'F2', scopes: ['editor', 'library'], label: 'actions.nameTitle', tips: ['lib.nameKey'] },
  { id: 'category', combo: 'C', scopes: ['library'], label: 'sc.category', tips: ['lib.categoryKey'] },
  { id: 'discord', combo: 'Ctrl+C', scopes: ['library'], label: 'sc.discord' },
];

// Taken for good, in every place. Changing an action to one of these is refused.
const FIXED = new Set([
  'Ctrl+K', 'Ctrl+I', 'Ctrl+F', 'F11', 'Alt+Enter', 'Escape', 'Enter', 'Tab', 'Delete', 'Backspace',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight',
  'Ctrl+ArrowLeft', 'Ctrl+ArrowRight', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown', 'Home', 'End',
  'Ctrl+A', 'Ctrl+V', 'Ctrl+D', 'Ctrl+Shift+Z', 'Ctrl+Shift+X', '+', '=', '-',
]);
// Ctrl+C copies pieces in the editor, where the Discord export has no key.
const FIXED_IN = { editor: new Set(['Ctrl+C']), library: new Set() };

const NAMED = new Set(['Space', 'Enter', 'Escape', 'Tab', 'Delete', 'Backspace', 'Home', 'End', 'Insert',
  'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)]);
const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'Process']);

/** The combination of a key event, or '' for a modifier alone or a key that cannot be bound. */
export function comboOf(event) {
  let key = event.key === ' ' ? 'Space' : event.key;
  if (!key || MODIFIERS.has(key)) return '';
  const letter = /^\p{L}$/u.test(key);
  if (letter) key = key.toUpperCase();
  else if (key.length !== 1 && !NAMED.has(key)) return '';
  const shift = event.shiftKey && (letter || key.length > 1);
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', shift && 'Shift', key].filter(Boolean).join('+');
}

const VALID = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(\S|[A-Z][A-Za-z0-9]+)$/u;

/** Only known actions with a combination that can be typed and is not taken for good. */
export function cleanShortcuts(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const action of ACTIONS) {
    const combo = raw[action.id];
    if (typeof combo !== 'string' || combo === action.combo || !VALID.test(combo) || FIXED.has(combo)) continue;
    const key = combo.split('+').filter(Boolean).at(-1) || '+';
    if (key.length > 1 && !NAMED.has(key)) continue;
    if (action.scopes.some((scope) => FIXED_IN[scope].has(combo))) continue;
    out[action.id] = combo;
  }
  return out;
}

export const bindingOf = (custom, id) => custom?.[id] || ACTIONS.find((action) => action.id === id)?.combo || '';

/** The action of `scope` that `combo` runs with these changes, or null. */
export function actionFor(custom, scope, combo) {
  if (!combo) return null;
  return ACTIONS.find((action) => action.scopes.includes(scope) && bindingOf(custom, action.id) === combo)?.id || null;
}

/**
 * Why `combo` cannot go to the action `id`: { fixed: true } for a key taken for good, { other: id }
 * when an action sharing a place already has it, or null when it is free.
 */
export function conflictOf(custom, id, combo) {
  const action = ACTIONS.find((item) => item.id === id);
  if (!action || !combo) return { fixed: true };
  if (FIXED.has(combo) || action.scopes.some((scope) => FIXED_IN[scope].has(combo))) return { fixed: true };
  const other = ACTIONS.find((item) => item.id !== id && bindingOf(custom, item.id) === combo
    && item.scopes.some((scope) => action.scopes.includes(scope)));
  return other ? { other: other.id } : null;
}

/** The changes with `id` set to `combo`; the default combination removes the change. */
export function withBinding(custom, id, combo) {
  const next = { ...custom };
  const action = ACTIONS.find((item) => item.id === id);
  if (!combo || combo === action?.combo) delete next[id];
  else next[id] = combo;
  return next;
}

/**
 * A combination as the keyboard shows it. `words` names keys in the language of the interface;
 * tooltips join the parts without spaces, the list of shortcuts with them.
 */
export function displayCombo(combo, words = {}, joiner = ' + ') {
  const parts = String(combo).split('+').filter(Boolean);
  if (String(combo).endsWith('+')) parts.push('+');
  return parts.map((part) => words[part] || part).join(joiner);
}
