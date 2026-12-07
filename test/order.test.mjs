import test from 'node:test';
import assert from 'node:assert/strict';
import { orderKey, byOrder, placeBefore } from '../src/shared/order.mjs';

test('order: each page has its name, the same in the window and on the phone', () => {
  assert.equal(orderKey({}), 'view:all');
  assert.equal(orderKey({ games: ['Valorant'] }), 'game:valorant');
  assert.equal(orderKey({ view: 'favorites', games: ['VALORANT'] }), 'game:valorant');
  assert.equal(orderKey({ categories: ['Top'] }), 'category:Top');
  assert.equal(orderKey({ tags: ['ace'] }), 'tag:ace');
  assert.equal(orderKey({ view: 'favorites' }), 'view:favorites');
  assert.equal(orderKey({ view: 'new' }), 'view:new');
  assert.equal(orderKey({ games: ['A', 'B'] }), 'view:all');
  assert.equal(orderKey({ games: ['A'], tags: ['x'] }), 'view:all');
});

test('order: placed clips first in their order, the others after by the fallback', () => {
  const clips = [{ key: 'a', date: 1 }, { key: 'b', date: 3 }, { key: 'c', date: 2 }, { key: 'd', date: 4 }];
  const sorted = [...clips].sort(byOrder(['c', 'a'], (x, y) => y.date - x.date)).map((clip) => clip.key);
  assert.deepEqual(sorted, ['c', 'a', 'd', 'b']);
  assert.deepEqual([...clips].sort(byOrder(null, (x, y) => x.date - y.date)).map((clip) => clip.key), ['a', 'c', 'b', 'd']);
});

test('order: dropped before or after a clip, several at once, never onto themselves', () => {
  const shown = ['a', 'b', 'c', 'd'];
  assert.deepEqual(placeBefore(shown, ['d'], 'a'), ['d', 'a', 'b', 'c']);
  assert.deepEqual(placeBefore(shown, ['a'], 'd', true), ['b', 'c', 'd', 'a']);
  assert.deepEqual(placeBefore(shown, ['d', 'b'], 'a'), ['b', 'd', 'a', 'c']);
  assert.deepEqual(placeBefore(shown, ['b'], 'b'), shown);
});
