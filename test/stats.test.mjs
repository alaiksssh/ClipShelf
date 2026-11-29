import test from 'node:test';
import assert from 'node:assert/strict';
import { lastMonths, libraryStats } from '../src/shared/stats.mjs';

const at = (y, m, d = 10) => new Date(y, m - 1, d).getTime();

test('the last months end with the current one', () => {
  assert.deepEqual(lastMonths(at(2026, 2), 4), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('each game gets its time, size, kills and clips per month', () => {
  const clips = [
    { game: 'Valorant', duration: 60, size: 100, date: at(2026, 11), favorite: true, moments: [{ kind: 'kill', time: 1 }, { kind: 'death', time: 2 }] },
    { game: 'VALORANT', duration: 30, size: 50, date: at(2026, 10), moments: [{ kind: 'kill', time: 1 }] },
    { game: 'Minecraft', duration: 200, size: 400, date: at(2020, 1) },
    { game: '', duration: 10, size: 5, date: at(2026, 11) },
    { game: 'Valorant', duration: 999, size: 999, date: at(2026, 11), exported: true },
    { game: 'Valorant', busy: true, duration: 0, size: 1 },
  ];
  const stats = libraryStats(clips, { now: at(2026, 11, 29), months: 3 });
  assert.deepEqual(stats.months, ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(stats.games.map((g) => [g.game, g.clips, g.duration]), [['Minecraft', 1, 200], ['Valorant', 2, 90], ['', 1, 10]]);
  const valorant = stats.games[1];
  assert.deepEqual([valorant.kills, valorant.deaths, valorant.favorites, valorant.size], [2, 1, 1, 150]);
  assert.deepEqual(valorant.months, { '2026-09': 0, '2026-10': 1, '2026-11': 1 });
  assert.deepEqual([stats.total.clips, stats.total.duration, stats.total.months['2026-11']], [4, 300, 2]);
  assert.equal(stats.games[0].months['2026-11'], 0, 'a clip older than the months shown counts in the totals only');
});
