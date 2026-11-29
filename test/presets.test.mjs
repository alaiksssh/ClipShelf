import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN, cleanPreset, cleanPresets, matchPreset, MAX_PRESETS } from '../src/shared/presets.mjs';

test('a preset keeps only what the export dialog can show', () => {
  assert.equal(cleanPreset(null), null);
  assert.equal(cleanPreset({ name: '   ' }), null);
  const preset = cleanPreset({ id: 'user:abc', name: ' Pote ', mode: 'nope', height: 999, fps: '30', targetMB: 25, separate: 'yes', extra: 1 });
  assert.deepEqual(preset, { id: 'user:abc', name: 'Pote', mode: 'quality', height: 0, fps: 30, targetMB: 25, separate: false });
  assert.match(cleanPreset({ id: 'builtin:youtube', name: 'X' }).id, /^user:/);
});

test('one preset per name, the last one wins, and the list is bounded', () => {
  const list = cleanPresets([
    { id: 'user:a', name: 'Pote', mode: 'size', targetMB: 25 },
    { id: 'user:b', name: 'pote', mode: 'size', targetMB: 50 },
    'junk',
  ]);
  assert.deepEqual(list.map((p) => [p.id, p.targetMB]), [['user:b', 50]]);
  const many = Array.from({ length: MAX_PRESETS + 5 }, (_, i) => ({ id: `user:${i}`, name: `P${i}` }));
  assert.equal(cleanPresets(many).length, MAX_PRESETS);
  assert.equal(cleanPresets('nope').length, 0);
});

test('the dialog finds the preset its choices match', () => {
  const youtube = { mode: 'quality', height: 1080, fps: 60, targetMB: 25, separate: false };
  assert.equal(matchPreset(BUILT_IN, youtube).id, 'builtin:youtube');
  // The size only matters in the size mode.
  assert.equal(matchPreset(BUILT_IN, { ...youtube, targetMB: 500 }).id, 'builtin:youtube');
  assert.equal(matchPreset(BUILT_IN, { ...youtube, fps: 30 }), null);
  assert.equal(matchPreset(BUILT_IN, { mode: 'size', height: 0, fps: 0, targetMB: 10, separate: false }).id, 'builtin:discord');
});
