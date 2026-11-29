import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cleanPresets } from '../src/shared/presets.mjs';

const require = createRequire(import.meta.url);
const { makeExport, mergeImport } = require('../src/main/dataTransfer');

const same = (value) => value;

function pc(clips = {}, data = {}) {
  return { meta: { data: structuredClone(clips) }, settings: { data: { folders: ['D:/Clips'], categories: [], tags: [], games: [], ...structuredClone(data) } } };
}

test('an export holds what the user made, not what belongs to this PC', () => {
  const { meta, settings } = pc({
    k1: { title: 'Ace', tags: ['ace'], original: { file: 'D:/old.mp4' }, damaged: { problem: 'x' } },
    k2: { original: { file: 'D:/x.mp4' } },
  }, { categories: ['Top'], window: { x: 1 }, language: 'fr', exportPresets: [{ id: 'user:a', name: 'Pote' }] });
  const data = makeExport({ meta, settings, version: '1.14.0' });
  assert.equal(data.format, 'clipshelf-data');
  assert.deepEqual(data.clips, { k1: { title: 'Ace', tags: ['ace'] } });
  assert.deepEqual(Object.keys(data.settings).sort(), ['categories', 'exportPresets', 'games', 'tags']);
});

test('an import only adds: what this PC holds stays', () => {
  const home = pc({
    k1: { title: 'Mine', tags: ['a'], moments: { detected: 2, items: [{ id: 1, kind: 'mark', time: 4 }] } },
  }, { categories: ['Top'], categoryLooks: { Top: { color: 'ok' } }, tagColors: { a: 'low' }, games: [{ name: 'Valorant' }], exportPresets: [{ id: 'user:m', name: 'Pote', mode: 'size', targetMB: 25 }] });
  const file = {
    format: 'clipshelf-data',
    clips: {
      k1: { title: 'Theirs', favorite: true, tags: ['b'], moments: { items: [{ id: 1, kind: 'mark', time: 4 }, { id: 2, kind: 'mark', time: 9 }] }, damaged: { problem: 'no' } },
      k2: { title: 'New', original: { file: 'E:/x' } },
      __proto__: { title: 'bad' },
    },
    settings: { categories: ['Top', 'Fun'], categoryLooks: { Top: { color: 'low', icon: 'star' }, Fun: { color: 'violet' } }, tagColors: { a: 'ok', b: 'net' }, games: [{ name: 'valorant' }, { name: 'Minecraft' }], exportPresets: [{ id: 'user:t', name: 'pote', mode: 'quality' }, { id: 'user:u', name: 'Yt' }], folders: ['Z:/'] },
  };
  const counts = mergeImport(file, { ...home, cleanPresets, cleanShortcuts: same });
  assert.deepEqual(counts, { added: 1, merged: 1, settings: true });
  assert.deepEqual(home.meta.data.k1.title, 'Mine');
  assert.equal(home.meta.data.k1.favorite, true);
  assert.deepEqual(home.meta.data.k1.tags, ['a', 'b']);
  assert.deepEqual(home.meta.data.k1.moments.items.map((m) => m.time), [4, 9]);
  assert.equal(home.meta.data.k1.damaged, undefined);
  assert.deepEqual(home.meta.data.k2, { title: 'New' });
  assert.equal(Object.getPrototypeOf(home.meta.data), Object.prototype);
  assert.deepEqual(home.settings.data.categories, ['Top', 'Fun']);
  assert.deepEqual(home.settings.data.categoryLooks, { Top: { color: 'ok' }, Fun: { color: 'violet' } }, 'the look of this PC wins');
  assert.deepEqual(home.settings.data.tagColors, { a: 'low', b: 'net' });
  assert.deepEqual(home.settings.data.games.map((g) => g.name), ['Valorant', 'Minecraft']);
  assert.deepEqual(home.settings.data.folders, ['D:/Clips']);
  const pote = home.settings.data.exportPresets.find((p) => p.name.toLowerCase() === 'pote');
  assert.equal(pote.targetMB, 25, 'the preset of this PC wins');
  assert.equal(home.settings.data.exportPresets.length, 2);

  // The same file again brings nothing new.
  assert.deepEqual(mergeImport(file, { ...home, cleanPresets, cleanShortcuts: same }), { added: 0, merged: 0, settings: false });
});

test('a file that is not a ClipShelf export is refused', () => {
  const home = pc();
  for (const bad of [null, [], { clips: {} }, { format: 'clipshelf-data', clips: [] }]) {
    assert.throws(() => mergeImport(bad, { ...home, cleanPresets, cleanShortcuts: same }));
  }
});
