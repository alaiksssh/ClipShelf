import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, actionFor, cleanShortcuts, comboOf, conflictOf, displayCombo, withBinding } from '../src/shared/keys.mjs';

const press = (key, mods = {}) => ({ key, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test('a key event gives its combination', () => {
  assert.equal(comboOf(press('b')), 'B');
  assert.equal(comboOf(press('B', { shiftKey: true })), 'Shift+B');
  assert.equal(comboOf(press('e', { ctrlKey: true })), 'Ctrl+E');
  assert.equal(comboOf(press(' ')), 'Space');
  assert.equal(comboOf(press('F2')), 'F2');
  assert.equal(comboOf(press('é')), 'É');
  // Digits need Shift on AZERTY: it does not count for them.
  assert.equal(comboOf(press('0', { shiftKey: true })), '0');
  assert.equal(comboOf(press('Shift', { shiftKey: true })), '');
  assert.equal(comboOf(press('MediaPlayPause')), '');
});

test('the defaults run their actions, each in its own place', () => {
  assert.equal(actionFor({}, 'editor', 'C'), 'toolRazor');
  assert.equal(actionFor({}, 'library', 'C'), 'category');
  assert.equal(actionFor({}, 'library', 'Ctrl+C'), 'discord');
  assert.equal(actionFor({}, 'editor', 'Ctrl+C'), null, 'copies pieces in the editor');
  assert.equal(actionFor({}, 'editor', 'F'), 'favorite');
  const ids = ACTIONS.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length);
  // No default is taken twice in one place.
  for (const action of ACTIONS) assert.equal(conflictOf({}, action.id, action.combo), null, action.id);
});

test('a changed key moves the action, and refuses what is taken', () => {
  const custom = withBinding({}, 'mark', 'K');
  assert.equal(actionFor(custom, 'editor', 'K'), 'mark');
  assert.equal(actionFor(custom, 'editor', 'B'), null);
  assert.deepEqual(conflictOf(custom, 'split', 'K'), { other: 'mark' });
  assert.deepEqual(conflictOf(custom, 'category', 'K'), null, 'the library has no K');
  assert.deepEqual(conflictOf({}, 'mark', 'Escape'), { fixed: true });
  assert.deepEqual(conflictOf({}, 'mark', 'Ctrl+C'), { fixed: true }, 'Ctrl+C copies in the editor');
  assert.deepEqual(withBinding(custom, 'mark', 'B'), {}, 'the default removes the change');
});

test('only known actions and typeable keys are kept', () => {
  assert.deepEqual(cleanShortcuts({ mark: 'K', split: 'Escape', nope: 'J', fit: 'B', undo: 'Ctrl+Banana', tags: 'T', rename: 'F3' }),
    { mark: 'K', fit: 'B', rename: 'F3' });
  assert.deepEqual(cleanShortcuts('x'), {});
});

test('a combination shows with the words of the interface', () => {
  assert.equal(displayCombo('Ctrl+Shift+K', { Shift: 'Maj' }), 'Ctrl + Maj + K');
  assert.equal(displayCombo('Space', { Space: 'Espace' }, '+'), 'Espace');
  assert.equal(displayCombo('Ctrl++', {}, '+'), 'Ctrl++');
});
