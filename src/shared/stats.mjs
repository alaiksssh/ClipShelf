// Statistics of the library: what each game holds, and how many clips each month brought.
import { countMoments } from './moments.mjs';

const monthOf = (time) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** The `count` months up to the one of `now`, oldest first, as "YYYY-MM". */
export function lastMonths(now, count = 12) {
  const date = new Date(now);
  return Array.from({ length: count }, (_, i) => monthOf(new Date(date.getFullYear(), date.getMonth() - (count - 1 - i), 1)));
}

/**
 * Totals of the clips, then of each game (most recorded time first), and clips per month over the
 * last `months` months. Exports are left out: they repeat clips. Clips without a game count under ''.
 */
export function libraryStats(clips, { now = Date.now(), months = 12 } = {}) {
  const shown = lastMonths(now, months);
  const empty = (game) => ({ game, clips: 0, duration: 0, size: 0, kills: 0, deaths: 0, favorites: 0, first: Infinity, last: 0, months: Object.fromEntries(shown.map((m) => [m, 0])) });
  const total = empty(null);
  const games = new Map();
  for (const clip of clips) {
    if (clip.busy || clip.broken || clip.exported) continue;
    const game = clip.game || '';
    if (!games.has(game.toLowerCase())) games.set(game.toLowerCase(), empty(game));
    const counts = countMoments(clip.moments || [], clip.rounds);
    for (const row of [total, games.get(game.toLowerCase())]) {
      row.clips += 1;
      row.duration += clip.duration || 0;
      row.size += clip.size || 0;
      row.kills += counts.kill;
      row.deaths += counts.death;
      row.favorites += clip.favorite ? 1 : 0;
      if (Number.isFinite(clip.date)) {
        row.first = Math.min(row.first, clip.date);
        row.last = Math.max(row.last, clip.date);
        const month = monthOf(clip.date);
        if (month in row.months) row.months[month] += 1;
      }
    }
  }
  const sorted = [...games.values()].sort((a, b) => b.duration - a.duration || b.clips - a.clips);
  return { total, games: sorted, months: shown };
}
