// Statistics: totals of the library, clips per month, and a row per game. A game opens its clips.
import { h, icon, button } from './dom.js';
import { openDialog, dialogHead } from './dialogs.js';
import { gameBadge } from './gameBadge.js';
import * as format from './format.js';
import { libraryStats } from '/shared/stats.mjs';
import { t, language } from './i18n.js';

const MONTH = new Intl.DateTimeFormat(language, { month: 'short' });
const LONG_MONTH = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' });
const monthDate = (month) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1);

/** Minutes and seconds under an hour, then hours and minutes: totals can run into days. */
function hours(seconds) {
  if (seconds < 3600) return format.duration(seconds);
  const minutes = Math.round(seconds / 60);
  return t('stats.hours', { h: Math.floor(minutes / 60), m: String(minutes % 60).padStart(2, '0') });
}

const tile = (label, value, detail = '') => h('div', { class: 'stat-tile' },
  h('small', {}, label), h('b', {}, value), detail && h('span', {}, detail));

/** One bar per month, its count over it. The month of today ends the row. */
function monthBars(months, counts) {
  const most = Math.max(1, ...months.map((month) => counts[month]));
  return h('div', { class: 'stat-months', role: 'img', 'aria-label': t('stats.perMonth') },
    ...months.map((month) => {
      const n = counts[month];
      return h('div', {
        class: 'stat-month',
        title: t('stats.monthTip', { count: n, month: LONG_MONTH.format(monthDate(month)) }),
      },
      h('span', { class: 'stat-count' }, n ? String(n) : ''),
      h('span', { class: 'stat-bar', style: { height: `${(n / most) * 100}%` } }),
      h('small', {}, MONTH.format(monthDate(month)).replace('.', '')));
    }));
}

export function openStats(app) {
  const { clips, logos } = app.state;
  const { total, games, months } = libraryStats(clips);
  const longest = Math.max(1, ...games.map((row) => row.duration));
  const killed = total.kills + total.deaths > 0;

  const rows = games.map((row) => h('button', {
    class: 'stat-row',
    type: 'button',
    title: row.game ? t('stats.openGame', { game: row.game }) : t('stats.noGame'),
    onClick: () => {
      if (!row.game) return;
      dialog.close();
      if (app.editor.clip) app.closeClip();
      app.library.chooseGame(row.game);
    },
  },
  h('span', { class: 'storage-name' },
    row.game ? gameBadge(row.game, logos) : h('span', { class: 'badge-icon' }, icon('game')),
    h('span', { class: 'ellipsis' }, row.game || t('stats.noGame'))),
  h('span', { class: 'stat-time' },
    h('span', { class: 'meter' }, h('span', { style: { width: `${((row.duration / longest) * 100).toFixed(1)}%` } })),
    h('small', {}, hours(row.duration))),
  h('span', { class: 'stat-num' }, String(row.clips)),
  h('span', { class: 'stat-num' }, format.bytes(row.size)),
  killed && h('span', { class: 'stat-num' }, row.kills || row.deaths ? `${row.kills} / ${row.deaths}` : '–'),
  h('span', { class: 'stat-num dim' }, row.last ? format.day(row.last) : '')));

  const body = h('div', { class: 'stats' },
    h('div', { class: 'stat-tiles' },
      tile(t('stats.clips'), String(total.clips), t('stats.games', { count: games.filter((row) => row.game).length })),
      tile(t('stats.time'), hours(total.duration)),
      tile(t('stats.size'), format.bytes(total.size)),
      killed && tile(t('stats.kd'), `${total.kills} / ${total.deaths}`,
        total.deaths ? t('stats.ratio', { n: (total.kills / total.deaths).toFixed(2) }) : ''),
      tile(t('stats.favorites'), String(total.favorites))),
    h('h3', {}, t('stats.perMonth')),
    monthBars(months, total.months),
    h('h3', {}, t('stats.perGame')),
    h('div', { class: `stat-head ${killed ? 'killed' : ''}` },
      h('span', {}, t('stats.game')), h('span', {}, t('stats.time')), h('span', {}, t('stats.clips')),
      h('span', {}, t('stats.size')), killed && h('span', {}, t('stats.kd')), h('span', {}, t('stats.lastClip'))),
    h('div', { class: `stat-rows ${killed ? 'killed' : ''}` }, ...rows));

  const dialog = openDialog(dialogHead({ title: t('stats.title'), symbol: 'chart' }), body,
    h('div', { class: 'dialog-actions' },
      button({ label: t('common.close'), class: 'primary', autofocus: true, onClick: () => dialog.close() })));
  dialog.classList.add('storage', 'stats-dialog');
}
