import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanMusic, moveMusic, musicInZone, nextMusicId, MAX_MUSIC } from '../src/shared/music.mjs';
import { createEdit, loadEdit, outputEdit } from '../src/shared/edit.mjs';

const require = createRequire(import.meta.url);
require('../src/main/i18n').setLanguage('fr');
const { ffmpeg } = require('../src/main/ffmpeg');
const { MusicFiles } = require('../src/main/musicFiles');

const FILE = `${'a'.repeat(40)}.mp3`;
const song = (patch = {}) => ({ id: 1, file: FILE, name: 'song', duration: 30, at: 5, from: 2, to: 12, volume: 1, ...patch });

test('saved music is made valid', () => {
  assert.deepEqual(cleanMusic('x'), []);
  const [item] = cleanMusic([song({ from: -4, to: 99, volume: 9, at: -1, name: 'n'.repeat(200) })]);
  assert.deepEqual([item.from, item.to, item.volume, item.at, item.name.length], [0, 30, 2, 0, 80]);
  assert.deepEqual(cleanMusic([song({ file: '../evil.mp3' }), song({ duration: 0 })]), []);
  assert.deepEqual(cleanMusic([song(), song()]).map((m) => m.id), [1, 2], 'ids stay apart');
  assert.equal(cleanMusic(Array.from({ length: MAX_MUSIC + 3 }, () => song())).length, MAX_MUSIC);
  assert.equal(nextMusicId([song({ id: 4 }), song({ id: 2 })]), 5);
});

test('an edit keeps its music, and a zone keeps the part of it heard there', () => {
  const clip = { duration: 60, audio: [{}], width: 1920, height: 1080 };
  assert.deepEqual(createEdit(clip).music, []);
  const edit = loadEdit({ ...createEdit(clip), music: [song()] }, clip);
  assert.equal(edit.music.length, 1);
  // Heard from 5 to 15 in the montage, from 2 to 12 in its file.
  assert.deepEqual(musicInZone(edit.music, [8, 20]).map(({ at, from, to }) => [at, from, to]), [[0, 5, 12]]);
  assert.deepEqual(musicInZone(edit.music, [0, 10]).map(({ at, from, to }) => [at, from, to]), [[5, 2, 7]]);
  assert.deepEqual(musicInZone(edit.music, [20, 30]), []);
  assert.deepEqual(outputEdit({ ...edit, zone: [8, 20] }).music.map((m) => m.at), [0]);
  assert.deepEqual(loadEdit({ version: 2, pieces: edit.pieces }, clip).music, [], 'older edits have none');
});

test('moving music and pulling its edges stay inside its file', () => {
  assert.equal(moveMusic(song(), -10).at, 0);
  assert.equal(moveMusic(song(), 3).at, 8);
  assert.equal(moveMusic(song(), 50, 'end').to, 30);
  assert.equal(moveMusic(song(), -50, 'end').to, 2.05);
  // The start: the sound stays in place, only less or more of it plays.
  const pulled = moveMusic(song(), 1, 'start');
  assert.deepEqual([pulled.at, pulled.from, pulled.to], [6, 3, 12]);
  const back = moveMusic(song(), -10, 'start');
  assert.deepEqual([back.at, back.from], [3, 0], 'not before the start of its file');
});

test('music files are copied once, by content, and unused ones go after a day', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipshelf-music-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'Ma chanson.wav');
  await ffmpeg(['-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=2', '-y', source]);
  const store = new MusicFiles(path.join(dir, 'music'));
  const first = await store.add(source);
  const again = await store.add(source);
  assert.equal(first.file, again.file);
  assert.match(first.file, /^[0-9a-f]{40}\.wav$/);
  assert.equal(first.name, 'Ma chanson');
  assert.ok(Math.abs(first.duration - 2) < 0.1);
  assert.ok(store.fileOf(first.file));
  assert.equal(store.fileOf('../../x.wav'), null);
  await assert.rejects(store.add(path.join(dir, 'none.mp3')));
  fs.writeFileSync(path.join(dir, 'text.mp3'), 'not music');
  await assert.rejects(store.add(path.join(dir, 'text.mp3')), /aucun son/);

  await store.prune(new Set());
  assert.ok(store.fileOf(first.file), 'kept for a day');
  const old = new Date(Date.now() - 2 * 24 * 3600e3);
  fs.utimesSync(path.join(store.dir, first.file), old, old);
  await store.prune(new Set([first.file]));
  assert.ok(store.fileOf(first.file), 'kept while a montage uses it');
  await store.prune(new Set());
  assert.equal(store.fileOf(first.file), null);
});
