import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { filmFrames, stripIndex, shuffled, nextClip } from '../src/shared/playback.mjs';

const require = createRequire(import.meta.url);

test('the viewer counts the pictures of the film strip as the main process makes them', () => {
  const derived = require('../src/main/derived.js');
  for (const duration of [1, 20, 42, 100, 239.9, 240, 600, 3600]) {
    assert.equal(filmFrames(duration), derived.filmFrames(duration), `duration ${duration}`);
  }
});

test('the picture over the seek bar is the one of the time under the pointer, inside the strip', () => {
  assert.equal(stripIndex(0, 60), 0);
  assert.equal(stripIndex(60, 60), filmFrames(60) - 1);
  assert.equal(stripIndex(30, 60), Math.floor(filmFrames(60) / 2));
  assert.equal(stripIndex(-5, 60), 0);
  assert.equal(stripIndex(5, 0), 0);
});

test('a random queue holds every clip once, the one picked first at its head', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const queue = shuffled(ids, 'c');
  assert.equal(queue[0], 'c');
  assert.deepEqual([...queue].sort(), ids);
  // Always the last one drawn: the order is reversed, which proves the draws are used.
  assert.deepEqual(shuffled(['a', 'b', 'c'], null, () => 0), ['b', 'c', 'a']);
});

test('the next clip skips those that cannot play, and there is none after the last', () => {
  const playable = (id) => id !== 'b';
  assert.equal(nextClip(['a', 'b', 'c'], 0, playable), 'c');
  assert.equal(nextClip(['a', 'b', 'c'], 2, playable), null);
  assert.equal(nextClip(['a', 'b'], 0, playable), null);
});
