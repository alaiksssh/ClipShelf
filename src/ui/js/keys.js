// The shortcuts as the user set them, for the editor, the library, tooltips and the list of shortcuts.
import { ACTIONS, actionFor, bindingOf, comboOf, displayCombo } from '/shared/keys.mjs';
import { t } from './i18n.js';

let custom = {};
let tipKeys = null; // Text of a tooltip -> the action whose key it shows.

export const words = () => ({
  Space: t('key.space'), Delete: t('key.delete'), Enter: t('key.enter'), Escape: t('key.escape'),
  Shift: t('keys.shift'), ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
});

/** Called with each state: the changes are kept in the settings. */
export function setShortcuts(next) {
  custom = next && typeof next === 'object' ? next : {};
}

export const shortcuts = () => custom;

/** The action a key event runs in `scope` ('editor' or 'library'), or null. */
export const actionOf = (event, scope) => actionFor(custom, scope, comboOf(event));

/** The key of an action as shown in the list of shortcuts. */
export const keyOf = (id) => displayCombo(bindingOf(custom, id), words());

/** The same, as menus show it next to their items. */
export const hintOf = (id) => displayCombo(bindingOf(custom, id), words(), '+');

/**
 * The key a tooltip shows: the one the user set when the tooltip is that of a changed action. The
 * text of the tooltip names it, in brackets, with the default key.
 */
export function tipKey(text, key) {
  if (!key || !Object.keys(custom).length) return key;
  tipKeys ??= new Map(ACTIONS.flatMap((action) => (action.tips || []).map((tip) => [t(tip), action.id])));
  const id = tipKeys.get(String(text).split(/\r?\n/)[0]);
  return id && custom[id] ? displayCombo(custom[id], words(), '+') : key;
}
