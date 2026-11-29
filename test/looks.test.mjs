import test from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, CATEGORY_ICONS, categoryLook, tagColor, changeLook, renameIn, moveBefore } from '../src/shared/looks.mjs';
import fs from 'node:fs';
import { ICONS } from '../src/ui/js/icons.js';

test('a category takes the colour of its place and the folder, unless chosen', () => {
  const state = { categories: ['A', 'B'], categoryLooks: { B: { color: 'violet', icon: 'star' }, A: { color: 'nope', icon: 'nope' } } };
  assert.deepEqual(categoryLook(state, 'A'), { color: 'gpu', icon: 'category' }, 'unknown values are ignored');
  assert.deepEqual(categoryLook(state, 'B'), { color: 'violet', icon: 'star' });
  assert.deepEqual(categoryLook({}, 'toString'), { color: 'gpu', icon: 'category' }, 'names are not read from the prototype');
});

test('a tag is neutral unless a known colour was chosen', () => {
  assert.equal(tagColor({ tagColors: { ace: 'ok', bad: 'x' } }, 'ace'), 'ok');
  assert.equal(tagColor({ tagColors: { bad: 'x' } }, 'bad'), null);
  assert.equal(tagColor({}, 'ace'), null);
});

test('a change of look keeps the other field, and an empty value forgets it', () => {
  let looks = changeLook({}, 'A', { color: 'ok' });
  looks = changeLook(looks, 'A', { icon: 'fire' });
  assert.deepEqual(looks, { A: { color: 'ok', icon: 'fire' } });
  looks = changeLook(looks, 'A', { color: '', icon: '' });
  assert.deepEqual(looks, {});
  assert.throws(() => changeLook({}, 'A', { icon: '<svg>' }));
});

test('an entry follows a rename and stays on a merge', () => {
  assert.deepEqual(renameIn({ a: 1 }, 'a', 'b'), { b: 1 });
  assert.deepEqual(renameIn({ a: 1, b: 2 }, 'a', 'b'), { b: 2 });
  assert.deepEqual(renameIn({ a: 1 }, 'a', ''), {});
  assert.deepEqual(renameIn({ a: 1 }, 'a', 'a'), { a: 1 });
});

test('a dragged name lands before or after its target', () => {
  assert.deepEqual(moveBefore(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(moveBefore(['a', 'b', 'c'], 'a', 'c', true), ['b', 'c', 'a']);
  assert.deepEqual(moveBefore(['a', 'b', 'c'], 'a', 'b', true), ['b', 'a', 'c']);
  assert.deepEqual(moveBefore(['a', 'b'], 'a', 'a'), ['a', 'b']);
  assert.deepEqual(moveBefore(['a', 'b'], 'x', 'a'), ['a', 'b']);
});

test('every colour is a theme colour and every icon is drawn', () => {
  for (const icon of CATEGORY_ICONS) assert.ok(ICONS[icon], icon);
  const css = fs.readFileSync(new URL('../src/ui/css/theme.css', import.meta.url), 'utf8');
  for (const color of COLORS) assert.match(css, new RegExp(`--${color}:`), color);
});
