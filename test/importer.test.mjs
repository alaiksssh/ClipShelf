import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { folderToShow, importDir, videosIn, cleanPatch, importFiles, mostCommon } = require('../src/main/importer');
const { fingerprint } = require('../src/main/library');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'clipshelf-import-'));
const there = () => true;
const clip = (root, sub, game, extra = {}) => ({ root, path: path.join(root, sub, `${game || 'clip'}.mp4`), game, ...extra });

test('the folder named most often wins, whatever its case', () => {
  assert.equal(mostCommon(['C:\\A', 'c:\\b', 'C:\\B']), 'c:\\b');
  assert.equal(mostCommon([]), null);
});

test('a game opens the folder holding most of its clips', () => {
  const root = 'I:\\Clips';
  const clips = [clip(root, 'Valorant', 'Valorant'), clip(root, 'Valorant', 'valorant'), clip(root, '', 'Valorant'), clip(root, 'Repo', 'R.E.P.O.')];
  assert.equal(folderToShow(clips, { folders: [root], game: 'Valorant', exists: there }), path.join(root, 'Valorant'));
  // Clips without a game are the game "Other".
  const loose = [clip(root, 'Other', ''), clip(root, 'Other', '')];
  assert.equal(folderToShow(loose, { folders: [root], game: 'Other', exists: there }), path.join(root, 'Other'));
});

test('the whole library opens the clip folder holding most clips, exports aside', () => {
  const clips = [clip('I:\\Clips', '', 'A'), clip('D:\\Old', '', 'B'), clip('D:\\Old', '', 'C', { exported: true })];
  assert.equal(folderToShow(clips, { folders: ['D:\\Old', 'I:\\Clips'], game: null, exists: there }), 'I:\\Clips');
  assert.equal(folderToShow([], { folders: ['D:\\Old', 'I:\\Clips'], game: null, exists: (dir) => dir !== 'D:\\Old' }), 'I:\\Clips');
  assert.equal(folderToShow([], { folders: [], game: null, exists: there }), null);
});

test('a game without clips opens its folder in a sorted clip folder, else the clip folder', () => {
  const root = 'I:\\Clips';
  const exists = (dir) => dir === root || dir === path.join(root, 'Elden Ring');
  assert.equal(folderToShow([], { folders: [root], sortRoots: [root], game: 'Elden Ring', exists }), path.join(root, 'Elden Ring'));
  assert.equal(folderToShow([], { folders: [root], sortRoots: [root], game: 'Minecraft', exists }), root);
});

test('a dropped video goes to the clip folder of its game, into the game folder when sorted', () => {
  const clips = [clip('I:\\Clips', 'Valorant', 'Valorant'), clip('D:\\Old', '', 'Minecraft'), clip('D:\\Old', '', 'Minecraft')];
  const folders = ['D:\\Old', 'I:\\Clips'];
  assert.equal(importDir(clips, { folders, game: 'Valorant', exists: there }), 'I:\\Clips');
  assert.equal(importDir(clips, { folders, sortRoots: ['I:\\Clips'], game: 'Valorant', exists: there }), path.join('I:\\Clips', 'Valorant'));
  // No game: the clip folder with most clips, and sorting gives it its folder later.
  assert.equal(importDir(clips, { folders, sortRoots: ['D:\\Old'], exists: there }), 'D:\\Old');
  // A game with no clip yet: the clip folder with most clips.
  assert.equal(importDir(clips, { folders, game: 'Genshin Impact', exists: there }), 'D:\\Old');
  assert.throws(() => importDir(clips, { folders, exists: () => false }));
});

test('only the details a drop may give are kept', () => {
  assert.deepEqual(cleanPatch({ game: 'Other', category: 'Clips', addTags: ['xd', 3], favorite: true, title: 'no', edit: {} }),
    { game: '', category: 'Clips', addTags: ['xd'], favorite: true });
  assert.deepEqual(cleanPatch({ favorite: 'yes' }), {});
});

test('dropped folders give their videos, once each', async () => {
  const dir = temp();
  try {
    fs.mkdirSync(path.join(dir, 'sub'));
    for (const name of ['a.mp4', 'sub/b.MKV', 'notes.txt']) fs.writeFileSync(path.join(dir, name), 'x');
    const found = await videosIn([dir, path.join(dir, 'a.mp4'), path.join(dir, 'notes.txt'), path.join(dir, 'gone.mp4')]);
    assert.deepEqual(found.map((file) => path.relative(dir, file)).sort(), ['a.mp4', path.join('sub', 'b.MKV')]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a dropped video is copied whole with its time, and known ones only take the details', async () => {
  const dir = temp();
  try {
    const outside = path.join(dir, 'Downloads');
    const root = path.join(dir, 'Clips');
    fs.mkdirSync(outside);
    fs.mkdirSync(path.join(root, 'Valorant'), { recursive: true });
    const fresh = path.join(outside, 'ace.mp4');
    fs.writeFileSync(fresh, Buffer.alloc(300000, 7));
    const old = new Date('2026-11-03T10:00:00Z');
    fs.utimesSync(fresh, old, old);
    // Already in the clip folder: not copied.
    const inside = path.join(root, 'Valorant', 'clutch.mp4');
    fs.writeFileSync(inside, Buffer.alloc(1000, 1));
    // The same content as a clip of the library, somewhere else: not copied either.
    const twin = path.join(outside, 'twin.mp4');
    fs.writeFileSync(twin, Buffer.alloc(2000, 2));
    const twinKey = await fingerprint(twin, 2000);
    // Taken name in the target folder: the copy gets a free one.
    fs.writeFileSync(path.join(root, 'Valorant', 'ace.mp4'), 'other');

    const updates = [];
    let scans = 0;
    const library = {
      list: () => [{ root, path: path.join(root, 'Valorant', 'x.mp4'), game: 'Valorant', key: twinKey }],
      updateKeys: (keys, patch) => updates.push({ keys, patch }),
      scan: async () => { scans += 1; },
    };
    const settings = { data: { folders: [root], sortRoots: [root] } };
    const shares = [];
    const result = await importFiles([fresh, inside, twin], {
      library, settings, patch: { game: 'Valorant', title: 'ignored' }, onProgress: (share) => shares.push(share),
    });
    assert.deepEqual(result, { copied: 1, known: 2, failed: [] });
    const copy = path.join(root, 'Valorant', 'ace (2).mp4');
    assert.deepEqual(fs.readFileSync(copy), fs.readFileSync(fresh));
    assert.equal(fs.statSync(copy).mtimeMs, old.getTime());
    assert.ok(fs.existsSync(fresh), 'the original stays');
    assert.deepEqual(fs.readdirSync(path.join(root, 'Valorant')).filter((name) => name.endsWith('.part')), []);
    assert.equal(shares.at(-1), 1);
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].patch, { game: 'Valorant' });
    assert.equal(updates[0].keys.length, 3);
    assert.ok(updates[0].keys.includes(await fingerprint(fresh, 300000)));
    assert.equal(scans, 1);
    await assert.rejects(importFiles([path.join(outside, 'none.txt')], { library, settings }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
