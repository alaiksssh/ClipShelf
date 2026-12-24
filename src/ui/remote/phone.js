// The page of ClipShelf through HubStation: the clips as in the app on the PC, for a phone and for a
// browser on a PC: games, categories, tags, the clips by day with their kills, a player, the info panel,
// and sorting one clip or a choice of them. Only the editor stays on the PC. HubStation serves it under
// /t/clipshelf/ once the device is paired there, so every address here is relative. The state comes from
// the PC (api/state) and is read again each time the PC says something changed (api/events). It is
// FileDeck's page, with games in place of folders.
//
// A wide screen gets the layout of the app (phone.css); a mouse gets its clicks (kit.js `desk`): a click
// selects, a double-click plays, a right click shows the menu, a clip plays under the pointer. A finger
// taps to play and holds to choose several clips.
import {
  t, h, icon, button, toast, setLanguage, applyTheme, whenUnpaired, pushLayer, closeLast, openSheet, openMenu,
  row, duration, desk, bytes, words, shown,
} from './kit.js';
import { searcher } from '../../shared/search.mjs';
import { countMoments, multiKill } from '../../shared/moments.mjs';
import { categoryLook, tagColor } from '../../shared/looks.mjs';
import { orderKey, byOrder } from '../../shared/order.mjs';
import { gamesOf, logoOf } from './games.js';
import { createOrganizer } from './organize.js';
import { Viewer } from './viewer.js';

const BATCH = 90; // Cards added at a time while scrolling down.
const LONG_PRESS = 450;
const PREVIEW_DELAY = 350; // Before a clip plays under the pointer: passing over cards starts nothing.
const CARD_TAGS = 2; // Tags written on a card; the others are counted.
const CARD_SIZES = [150, 190, 230, 280, 340];

const counted = (clip) => countMoments(clip.moments, clip.rounds);
const byName = (a, b) => (a.title || a.name).localeCompare(b.title || b.name, undefined, { numeric: true, sensitivity: 'base' });

// Sorts as on the PC (library.js SORTS).
const SORTS = {
  newest: ['sort.newest', (a, b) => b.date - a.date],
  oldest: ['sort.oldest', (a, b) => a.date - b.date],
  favorites: ['sort.favorites', (a, b) => b.favorite - a.favorite || b.date - a.date],
  longest: ['sort.longest', (a, b) => (b.duration || 0) - (a.duration || 0)],
  shortest: ['sort.shortest', (a, b) => (a.duration || 0) - (b.duration || 0)],
  largest: ['sort.largest', (a, b) => b.size - a.size],
  kills: ['sort.kills', (a, b) => counted(b).best - counted(a).best || counted(b).kill - counted(a).kill || b.date - a.date],
  name: ['sort.name', byName],
  // The order dragged on the PC (listed() applies it); clips not placed yet follow, newest first.
  manual: ['sort.manual', (a, b) => b.date - a.date],
};

const remember = (name, fallback) => {
  try {
    return localStorage.getItem(`clipshelf.${name}`) ?? fallback;
  } catch {
    return fallback;
  }
};
const store = (name, value) => {
  try {
    localStorage.setItem(`clipshelf.${name}`, value);
  } catch {
    // Private browsing: the choice lasts this visit only.
  }
};

const listeners = new Set();
const wideScreen = matchMedia('(min-width: 900px)');

const app = {
  raw: null,
  view: { type: 'all' },
  game: remember('game', ''),
  sort: Object.hasOwn(SORTS, remember('sort', 'newest')) ? remember('sort', 'newest') : 'newest',
  layout: remember('layout', 'grid') === 'list' ? 'list' : 'grid',
  size: Math.min(CARD_SIZES.length - 1, Math.max(0, Number(remember('cardSize', 2)) || 0)),
  info: remember('info', 'on') !== 'off',
  query: '',
  touchSelecting: false,
  selected: new Set(),
  anchor: null,
  language: null,

  clip(id) {
    return this.byId?.get(id) || null;
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Clips are being chosen: by a long press on a phone, or by clicks with a mouse. */
  get selecting() {
    return this.touchSelecting || (desk && this.selected.size > 0);
  },

  /** The stream said where the PC is: the page reads the state again only if it missed a change. */
  catchUp() {
    if (app.raw && app.revision && app.raw.revision !== app.revision) app.refresh();
  },

  async refresh() {
    try {
      // The first state was asked with the page (boot), without waiting for its language.
      const asked = early;
      early = null;
      const response = (asked && await asked) || await fetch('api/state', { cache: 'no-store' });
      // HubStation no longer knows this device: its page pairs it again.
      if (response.status === 401) {
        location.assign('/');
        return;
      }
      // ClipShelf stopped on the PC: HubStation answers in its place.
      if (!response.ok) {
        offline(true);
        return;
      }
      const { value } = await response.json();
      receive(value);
    } catch {
      offline(true);
    }
  },

  /** The player closed: the clip it showed last is in sight, and chosen with a mouse, as in the app. */
  closedViewer(id) {
    const el = ui.content.querySelector(`[data-id="${CSS.escape(id || '')}"]`);
    el?.scrollIntoView({ block: 'nearest' });
    if (desk && el) {
      select([id]);
      el.focus({ preventScroll: true });
    }
  },
};

let organizer;
let viewer;
let events = null;
let early = null; // The answer to come of the first state asked.
const ui = {};

function offline(on) {
  document.body.classList.toggle('offline', on);
}

/** The state of the PC arrived: the page follows it. */
function receive(raw) {
  offline(false);
  // The PC changed its language: the page is built again in it.
  if (app.language && raw.language !== app.language) {
    location.reload();
    return;
  }
  app.raw = raw;
  app.byId = new Map(raw.clips.map((clip) => [clip.id, clip]));
  applyTheme(raw.theme, raw.accent);
  for (const id of [...app.selected]) if (!app.byId.has(id)) app.selected.delete(id);
  // Every clip chosen left (binned, renamed away): the choice ends with them.
  if (app.touchSelecting && !app.selected.size) endSelection();
  if (!viewExists(app.view)) app.view = { type: 'all' };
  if (app.game && !gamesOf(raw).includes(app.game)) app.game = '';
  render();
  viewer.update();
  for (const fn of listeners) fn();
}

function viewExists(view) {
  const { raw } = app;
  if (view.type === 'category') return raw.categories.includes(view.name);
  if (view.type === 'tag') return raw.tags.includes(view.name) || raw.clips.some((clip) => clip.tags.includes(view.name));
  return true;
}

/** The clips of a view, before the game, the search and the sort. */
function clipsOf(view) {
  const all = app.raw.clips;
  switch (view.type) {
    case 'favorites': return all.filter((clip) => clip.favorite);
    case 'new': return all.filter((clip) => clip.isNew);
    case 'category': return all.filter((clip) => clip.category === view.name);
    case 'tag': return all.filter((clip) => clip.tags.includes(view.name));
    default: return all;
  }
}

const inGame = (clips) => clips.filter((clip) => !app.game || clip.game === app.game);

function listed() {
  const test = searcher(app.query);
  return inGame(clipsOf(app.view)).filter(test).sort(sortOf());
}

/** How the clips are sorted; "Ordre perso" is the PC's for the same page (shared/order.mjs). */
function sortOf() {
  const [, by] = SORTS[app.sort];
  if (app.sort !== 'manual') return by;
  const { type, name } = app.view;
  const page = orderKey({
    view: type === 'favorites' || type === 'new' ? type : 'all',
    games: app.game ? [app.game] : [],
    categories: type === 'category' ? [name] : [],
    tags: type === 'tag' ? [name] : [],
  });
  return byOrder(app.raw.fileOrder?.[page], by);
}

function titleOf(view) {
  switch (view.type) {
    case 'favorites': return t('lib.favorites');
    case 'new': return t('lib.new');
    case 'category': return view.name;
    case 'tag': return `#${view.name}`;
    default: return app.game || t('lib.allClips');
  }
}

/** Another view, chosen in the column or the drawer. */
function goTo(view) {
  app.view = view;
  app.query = '';
  ui.search.value = '';
  endSelection();
  render();
  ui.content.scrollTop = 0;
}

/** The clips of one game only, or of every game (''): the chips of the phone, the column of a PC. */
function setGame(game) {
  app.game = game;
  store('game', game);
  endSelection();
  render();
  ui.content.scrollTop = 0;
}

function render() {
  if (!app.raw) return;
  document.body.classList.toggle('selecting', app.selecting);
  document.body.classList.toggle('info-off', !app.info);
  setCardSize();
  renderTop();
  renderHead();
  renderGames();
  renderRails();
  renderContent();
  renderSelectionBar();
  renderInfo();
}

/** The size of the cards chosen with the slider, on a wide screen; a phone keeps two cards a row. */
function setCardSize() {
  if (wideScreen.matches) document.documentElement.style.setProperty('--card', `${CARD_SIZES[app.size]}px`);
  else document.documentElement.style.removeProperty('--card');
}

function renderTop() {
  ui.title.textContent = app.touchSelecting ? t('lib.selected', { count: app.selected.size }) : titleOf(app.view);
  ui.count.textContent = app.touchSelecting ? '' : t('lib.clipCount', { count: listed().length });
  ui.version.textContent = `v${app.raw.version}`;
  ui.menu.hidden = app.touchSelecting;
  ui.done.hidden = !app.touchSelecting;
  ui.viewMenu.hidden = app.touchSelecting || !['category', 'tag'].includes(app.view.type);
  ui.select.hidden = app.touchSelecting;
  ui.random.hidden = app.touchSelecting;
  ui.selectAll.hidden = !app.touchSelecting;
}

/** The title of the view with its sum, and the tools beside it (wide screens), or the chips (phone). */
function renderHead() {
  const clips = listed();
  const total = clips.reduce((sum, clip) => sum + (clip.duration || 0), 0);
  const size = clips.reduce((sum, clip) => sum + (clip.size || 0), 0);
  ui.heading.textContent = titleOf(app.view);
  ui.summary.textContent = shown(t('lib.clipCount', { count: clips.length }), total > 0 && duration(total), bytes(size)).join(' · ');
  ui.headMenu.hidden = !['category', 'tag'].includes(app.view.type);
  ui.sortButton.querySelector('span').textContent = t(SORTS[app.sort][0]);
  ui.sortPicker.value = app.sort;
  ui.size.value = String(app.size);
  ui.size.hidden = app.layout === 'list';
  ui.gridButton.classList.toggle('on', app.layout === 'grid');
  ui.listButton.classList.toggle('on', app.layout === 'list');
  ui.infoButton.classList.toggle('on', app.info);
  // On a phone one button swaps the two, showing the one it gives.
  const other = app.layout === 'list' ? 'grid' : 'list';
  ui.layoutButton.replaceChildren(icon(other));
  ui.layoutButton.title = t(other === 'list' ? 'lib.listView' : 'lib.gridView');
  ui.layoutButton.setAttribute('aria-label', ui.layoutButton.title);
}

const gameLogo = (game, fallback = 'game') => {
  const logo = game && logoOf(app.raw, game);
  return logo ? h('img', { src: logo, alt: '', onError: (event) => event.target.replaceWith(icon(fallback)) }) : icon(fallback);
};

/** The chips of the games on a phone, and the game picker on a wide screen. Built again when the games change. */
function renderGames() {
  const games = gamesOf(app.raw);
  const signature = JSON.stringify([games, app.raw.logos]);
  if (ui.games.dataset.signature !== signature) {
    ui.games.dataset.signature = signature;
    const chip = (game, label) => h('button', {
      type: 'button',
      class: 'chip',
      role: 'radio',
      'data-game': game,
      onClick: () => setGame(game),
    }, game && logoOf(app.raw, game) && gameLogo(game), label);
    ui.games.replaceChildren(chip('', t('lib.all')), ...games.map((game) => chip(game, game)));
    ui.gamePicker.replaceChildren(h('option', { value: '' }, t('phone.allGames')), ...games.map((game) => h('option', { value: game }, game)));
  }
  for (const el of ui.games.children) {
    const on = el.dataset.game === app.game;
    el.classList.toggle('on', on);
    el.setAttribute('aria-checked', String(on));
  }
  ui.games.hidden = !games.length;
  ui.gamePicker.hidden = !games.length;
  ui.gamePicker.value = app.game;
}

let observer = null;

/** The day of a clip, as the app writes it above its cards: today, yesterday, or the whole date. */
function dayOf(time) {
  const date = new Date(time).toDateString();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date === new Date().toDateString()) return t('day.today');
  if (date === yesterday.toDateString()) return t('day.yesterday');
  const text = new Intl.DateTimeFormat(words.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(time);
  return text[0].toUpperCase() + text.slice(1);
}

const shortDate = (time) => new Intl.DateTimeFormat(words.language, { day: 'numeric', month: 'short', year: 'numeric' }).format(time);

function renderContent() {
  const clips = listed();
  const scroll = ui.content.scrollTop;
  observer?.disconnect();
  stopPreview();

  if (!clips.length) {
    let text = t('lib.nothing');
    if (!app.raw.scanned) text = t('lib.reading');
    else if (app.query) text = t('lib.nothingFor', { query: app.query });
    else if (!app.raw.clips.length) text = t('lib.noClips');
    ui.content.replaceChildren(h('p', { class: 'empty' }, text));
    return;
  }

  const order = clips.map((clip) => clip.id);
  const list = app.layout === 'list';
  const holder = h('div', { class: list ? 'list' : 'days' });
  if (list) holder.append(listHead());
  ui.content.replaceChildren(holder);
  const byDay = app.sort === 'newest' || app.sort === 'oldest';
  let group = null;
  let shelf = null;
  let count = 0;
  const more = () => {
    const next = clips.slice(count, count + BATCH);
    count += next.length;
    for (const clip of next) {
      if (list) {
        holder.append(listRow(clip, order));
        continue;
      }
      // A heading at each new day, as in the app.
      const key = byDay ? dayOf(clip.date) : '';
      if (!shelf || key !== group) {
        group = key;
        shelf = h('div', { class: 'shelf' });
        holder.append(h('section', { class: 'day' }, key && h('h3', {}, key), shelf));
      }
      shelf.append(card(clip, order));
    }
    if (count < clips.length) {
      const sentinel = h('div', { class: 'sentinel' });
      holder.append(sentinel);
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        sentinel.remove();
        more();
      }, { root: ui.content, rootMargin: '600px' });
      observer.observe(sentinel);
    }
  };
  more();
  // Drawn again after a change: as many cards as before, at the same place.
  while (count < clips.length && holder.scrollHeight < scroll + ui.content.clientHeight) {
    holder.querySelector('.sentinel')?.remove();
    observer?.disconnect();
    more();
  }
  ui.content.scrollTop = scroll;
}

const thumbSrc = (clip) => `thumb/${clip.id}?${clip.key}${clip.thumb === null || clip.thumb === undefined ? '' : `-${clip.thumb}`}`;

const openable = (clip) => Boolean(clip.key) && !clip.busy && !clip.broken && Boolean(clip.play);
const pictured = (clip) => Boolean(clip.key) && !clip.busy && !clip.broken;

/**
 * A clip picked at random among those listed (the view, game and search chosen), in the player.
 * Never the one just picked again, while there are others.
 */
let lastRandom = null;
function randomClip() {
  const clips = listed();
  const playable = clips.filter(openable);
  const others = playable.length > 1 ? playable.filter((clip) => clip.id !== lastRandom) : playable;
  if (!others.length) {
    toast(t('phone.noClipHere'));
    return;
  }
  const clip = others[Math.floor(Math.random() * others.length)];
  lastRandom = clip.id;
  viewer.open(clip.id, clips.map((item) => item.id));
}

/** Kills of the clip on its card, as on the PC: "3K" or "ACE" for the best round, else the count. */
function tally(clip) {
  if (clip.hideTallies) return null;
  const counts = counted(clip);
  if (!counts.kill) return null;
  return h('span', { class: 'badge kills' }, icon('crosshair'), h('b', {}, multiKill(counts.best) || String(counts.kill)));
}

/** The category and the first tags of a clip, under its name, in their colours. */
function labels(clip) {
  if (!clip.category && !clip.tags.length) return null;
  const look = clip.category ? categoryLook(app.raw, clip.category) : null;
  const more = clip.tags.slice(CARD_TAGS);
  const tint = (color) => (color ? { '--tint': `var(--${color})` } : {});
  return h('div', { class: 'card-labels' },
    look && h('span', { class: 'card-category', style: tint(look.color) }, icon(look.icon), h('span', {}, clip.category)),
    ...clip.tags.slice(0, CARD_TAGS).map((tag) => h('span', { class: 'card-tag', style: tint(tagColor(app.raw, tag)) }, `#${tag}`)),
    more.length > 0 && h('span', { class: 'card-more', title: more.join(', ') }, `+${more.length}`));
}

function card(clip, order) {
  const marks = (clip.moments || []).filter((moment) => moment.kind === 'mark').length;
  const picture = pictured(clip)
    ? h('img', {
      src: thumbSrc(clip),
      alt: '',
      loading: 'lazy',
      decoding: 'async',
      onError: (event) => event.target.replaceWith(h('span', { class: 'no-thumb' }, icon('film'))),
    })
    : h('span', { class: 'no-thumb' }, icon(clip.busy ? 'refresh' : 'warning'));
  const kills = tally(clip);
  const thumb = h('div', { class: 'thumb' },
    picture,
    clip.duration > 0 && h('span', { class: 'badge length' }, duration(clip.duration)),
    (clip.isNew || clip.damaged || kills || marks > 0) && h('span', { class: 'badges' },
      clip.isNew && h('span', { class: 'badge fresh' }, icon('sparkle'), t('lib.newBadge')),
      clip.damaged && h('span', { class: 'badge damaged', title: t('card.damaged') }, icon('warning')),
      kills,
      marks > 0 && h('span', { class: 'badge marks' }, icon('flag'), String(marks))),
    h('button', {
      type: 'button',
      class: `heart ${clip.favorite ? 'on' : ''}`,
      title: t('lib.favorite'),
      'aria-label': t('lib.favorite'),
      tabindex: -1,
      onClick: (event) => {
        event.stopPropagation();
        organizer.favorite([clip.id]);
      },
      onDblclick: (event) => event.stopPropagation(),
    }, icon(clip.favorite ? 'heartOn' : 'heart')),
    h('span', { class: 'check-mark' }, icon('tick')));
  const quality = clip.height ? `${clip.height}p` : '';
  const el = h('article', {
    class: `card ${app.selected.has(clip.id) ? 'selected' : ''}`,
    tabindex: 0,
    'data-id': clip.id,
    'aria-label': clip.title || clip.name,
  },
  thumb,
  h('div', { class: 'label' },
    h('b', { title: `${clip.name}.${clip.ext}` }, clip.title || clip.name),
    h('small', {},
      h('span', {}, bytes(clip.size)),
      quality && h('span', {}, quality),
      // The game of the clip, unless one game only is shown.
      clip.game && !app.game && h('span', { class: 'card-game', title: clip.game }, gameLogo(clip.game), clip.game)),
    labels(clip)));
  handlers(el, clip, order, thumb);
  return el;
}

function listHead() {
  return h('div', { class: 'list-row list-head' },
    h('span', {}),
    h('span', {}, t('list.title')),
    h('span', { class: 'wide-col' }, t('phone.game')),
    h('span', {}, t('list.duration')),
    h('span', { class: 'wide-col' }, t('list.size')),
    h('span', { class: 'wide-col' }, t('list.date')));
}

function listRow(clip, order) {
  const el = h('div', { class: `list-row ${app.selected.has(clip.id) ? 'selected' : ''}`, tabindex: 0, 'data-id': clip.id },
    h('span', { class: 'list-thumb' }, pictured(clip)
      ? h('img', { src: thumbSrc(clip), alt: '', loading: 'lazy', onError: (event) => event.target.remove() })
      : icon('film')),
    h('b', {}, clip.favorite && icon('heartOn'), clip.title || clip.name),
    h('span', { class: 'dim wide-col' }, clip.game || ''),
    h('span', { class: 'dim' }, duration(clip.duration)),
    h('span', { class: 'dim wide-col' }, bytes(clip.size)),
    h('span', { class: 'dim wide-col' }, shortDate(clip.date)));
  el.querySelector('b .icon')?.classList.add('liked');
  handlers(el, clip, order, null);
  return el;
}

/** The clicks of a card or a row: those of the app with a mouse, taps and a long press with a finger. */
function handlers(el, clip, order, thumb) {
  const open = () => {
    if (openable(clip)) {
      stopPreview();
      viewer.open(clip.id, order);
    } else if (clip.busy) toast(t('phone.recording'));
  };
  if (desk) {
    el.addEventListener('click', (event) => {
      if (event.target.closest('.heart')) return;
      clickSelect(clip.id, event, order);
    });
    el.addEventListener('dblclick', open);
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open();
    });
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (!app.selected.has(clip.id)) select([clip.id]);
      clipMenu(event, order);
    });
    if (thumb) {
      el.addEventListener('pointerenter', () => startPreview(clip, thumb));
      el.addEventListener('pointerleave', stopPreview);
    }
    return;
  }
  // A long press starts choosing several clips; a tap plays the clip, or adds it to the choice.
  let timer = null;
  let pressed = false;
  let origin = null;
  el.addEventListener('pointerdown', (event) => {
    pressed = false;
    origin = { x: event.clientX, y: event.clientY };
    clearTimeout(timer);
    timer = setTimeout(() => {
      pressed = true;
      navigator.vibrate?.(15);
      if (!app.touchSelecting) startSelection();
      toggle(clip.id);
    }, LONG_PRESS);
  });
  const cancel = () => clearTimeout(timer);
  el.addEventListener('pointerup', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointermove', (event) => {
    if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancel();
  });
  el.addEventListener('contextmenu', (event) => event.preventDefault());
  el.addEventListener('click', () => {
    if (pressed) return;
    if (app.touchSelecting) toggle(clip.id);
    else open();
  });
}

/** A click of the mouse, as in the app: alone it chooses one clip, Ctrl adds or takes one, Shift a run. */
function clickSelect(id, event, order) {
  if (event.ctrlKey || event.metaKey) {
    const next = new Set(app.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    app.anchor = id;
    select([...next], { keepAnchor: true });
    return;
  }
  if (event.shiftKey && app.anchor && order.includes(app.anchor)) {
    const [a, b] = [order.indexOf(app.anchor), order.indexOf(id)].sort((x, y) => x - y);
    select(order.slice(a, b + 1), { keepAnchor: true });
    return;
  }
  app.anchor = id;
  select([id], { keepAnchor: true });
}

/** The choice of clips changes: the cards say so, and the bar and the info panel follow. */
function select(ids, { keepAnchor = false } = {}) {
  app.selected = new Set(ids);
  if (!keepAnchor) app.anchor = ids.at(-1) || null;
  for (const el of ui.content.querySelectorAll('[data-id]')) el.classList.toggle('selected', app.selected.has(el.dataset.id));
  document.body.classList.toggle('selecting', app.selecting);
  renderTop();
  renderSelectionBar();
  renderInfo();
}

function toggle(id) {
  if (app.selected.has(id)) app.selected.delete(id);
  else app.selected.add(id);
  ui.content.querySelector(`[data-id="${CSS.escape(id)}"]`)?.classList.toggle('selected', app.selected.has(id));
  if (!app.selected.size) {
    endSelection();
    return;
  }
  renderTop();
  renderSelectionBar();
  renderInfo();
}

let closeSelection = null;

function startSelection() {
  app.touchSelecting = true;
  // The back button of the phone ends the choice.
  closeSelection = pushLayer(() => {
    closeSelection = null;
    endSelection();
  });
  render();
}

function endSelection() {
  if (!app.touchSelecting && !app.selected.size) return;
  app.touchSelecting = false;
  app.selected.clear();
  const close = closeSelection;
  closeSelection = null;
  close?.();
  render();
}

function renderSelectionBar() {
  ui.selectionBar.hidden = !app.selecting;
  const ids = [...app.selected];
  const single = ids.length === 1 ? app.clip(ids[0]) : null;
  ui.selectionCount.textContent = t('lib.selected', { count: ids.length });
  ui.openButton.hidden = !single || !openable(single);
  const liked = ids.length > 0 && ids.every((id) => app.clip(id)?.favorite);
  ui.favoriteButton.replaceChildren(icon(liked ? 'heartOn' : 'heart'), h('span', {}, t('lib.favorite')));
  for (const el of ui.selectionBar.querySelectorAll('button')) if (el !== ui.closeSelection) el.disabled = !ids.length;
}

// A clip plays, muted, under the pointer, as in the app: from a third of its length, in a loop. Only a
// file the browser reads as it is: the copies are made when a clip is played, not for a glance.
let preview = null;
function startPreview(clip, thumb) {
  stopPreview();
  if (!openable(clip) || clip.play !== 'direct') return;
  const timer = setTimeout(() => {
    const video = h('video', { src: `media/${clip.id}?${clip.key}`, loop: true, playsinline: true });
    video.muted = true;
    video.addEventListener('loadedmetadata', () => { video.currentTime = (video.duration || 0) * 0.3; }, { once: true });
    video.addEventListener('error', () => video.remove());
    thumb.querySelector('img')?.after(video);
    video.play().catch(() => {});
    preview.video = video;
  }, PREVIEW_DELAY);
  preview = { timer, video: null };
}

function stopPreview() {
  if (!preview) return;
  clearTimeout(preview.timer);
  if (preview.video) {
    preview.video.removeAttribute('src');
    preview.video.load();
    preview.video.remove();
  }
  preview = null;
}

/** The menu of the right click on the clips chosen, as in the app. */
function clipMenu(event, order) {
  const ids = [...app.selected];
  const clips = ids.map((id) => app.clip(id)).filter(Boolean);
  const one = clips.length === 1 ? clips[0] : null;
  openMenu({
    x: event.clientX,
    y: event.clientY,
    title: one ? one.title || one.name : t('lib.selected', { count: clips.length }),
    items: [
      one && openable(one) && { icon: 'play', label: t('lib.watch'), hint: t('key.enter'), run: () => viewer.open(one.id, order) },
      { icon: 'heart', label: clips.every((item) => item.favorite) ? t('lib.unfavorite') : t('lib.addFavorite'), run: () => organizer.favorite(ids) },
      one && { icon: 'pencil', label: t('lib.renameFile'), hint: 'F2', run: () => organizer.rename(one) },
      '-',
      { icon: 'category', label: t('info.category'), run: () => organizer.category(ids) },
      { icon: 'tag', label: t('lib.tags'), run: () => organizer.tags(ids) },
      { icon: 'game', label: t('phone.game'), run: () => organizer.game(ids) },
      '-',
      one && !one.busy && { icon: 'download', label: t('phone.downloadHere'), run: () => organizer.download(one) },
      { icon: 'trash', label: t('lib.trash'), hint: t('key.delete'), danger: true, run: () => organizer.trash(ids, endSelection) },
    ],
  });
}

/** The info panel of the app: the clip chosen in detail, or the sum of several. */
function renderInfo() {
  if (!wideScreen.matches || !app.info) return;
  const clips = [...app.selected].map((id) => app.clip(id)).filter(Boolean);
  if (!clips.length) {
    ui.info.replaceChildren(h('p', { class: 'info-empty' }, icon('info'), t('info.none')));
    return;
  }
  const pair = (label, value) => (value === '' || value === null || value === undefined ? [] : [h('dt', {}, label), h('dd', {}, value)]);
  if (clips.length > 1) {
    const total = clips.reduce((sum, clip) => sum + (clip.duration || 0), 0);
    ui.info.replaceChildren(h('h2', {}, t('lib.selected', { count: clips.length })),
      h('dl', {},
        ...pair(t('list.duration'), total > 0 ? duration(total) : ''),
        ...pair(t('list.size'), bytes(clips.reduce((sum, clip) => sum + clip.size, 0)))));
    return;
  }
  const [clip] = clips;
  const counts = counted(clip);
  ui.info.replaceChildren(
    pictured(clip) ? h('img', { class: 'info-thumb', src: thumbSrc(clip), alt: '' }) : h('div', { class: 'info-icon' }, icon('film')),
    h('h2', {}, clip.title || clip.name),
    h('p', { class: 'info-file' }, `${clip.name}.${clip.ext}`),
    h('dl', {},
      ...pair(t('phone.game'), clip.game || ''),
      ...pair(t('list.date'), shortDate(clip.date)),
      ...pair(t('list.duration'), duration(clip.duration)),
      ...pair(t('list.size'), bytes(clip.size)),
      ...pair(t('info.picture'), clip.width ? `${clip.width}×${clip.height}` : ''),
      ...pair(t('info.codec'), (clip.codec || '').toUpperCase()),
      ...pair(t('info.moments'), clip.hideTallies || !(counts.kill || counts.death) ? ''
        : shown(counts.kill > 0 && t('info.kills', { count: counts.kill }), counts.death > 0 && t('info.deaths', { count: counts.death })).join(', ')),
      ...pair(t('info.category'), clip.category || ''),
      ...pair(t('lib.tags'), clip.tags.map((tag) => `#${tag}`).join(' '))),
    h('div', { class: 'info-actions' },
      !clip.busy && button({ icon: 'download', label: t('phone.downloadHere'), class: 'ghost small', onClick: () => organizer.download(clip) })));
}

/**
 * The rows of the column of the app (or of the drawer on a phone): the views, the games, the categories
 * and the tags. `onPick` runs before a view is shown (the drawer closes).
 */
function railBody({ onPick = () => {} }) {
  const { raw } = app;
  const isOn = (view) => JSON.stringify(view) === JSON.stringify(app.view);
  const clips = inGame(raw.clips);
  const entry = ({ view, game, iconEl, label, list, look = null, on }) => h('button', {
    type: 'button',
    class: `rail-row ${on ? 'on' : ''} ${look ? `look-${look}` : ''}`,
    onClick: () => {
      onPick();
      if (view) goTo(view);
      else setGame(game);
    },
    onContextmenu: (event) => {
      event.preventDefault();
      if (view?.type === 'category' || view?.type === 'tag') labelMenu(view);
    },
  }, h('span', { class: 'badge-icon' }, iconEl), h('span', { class: 'name' }, label), h('span', { class: 'count' }, String(list.length)));
  const view = (type, iconName, label, list, look, extra = {}) => entry({ view: { type, ...extra }, iconEl: icon(iconName), label, list, look, on: isOn({ type, ...extra }) });
  const tags = [...new Set([...raw.tags, ...raw.clips.flatMap((clip) => clip.tags)])].sort((a, b) => a.localeCompare(b));
  const caption = (label, onAdd) => h('div', { class: 'caption' }, h('h3', {}, label),
    onAdd && button({ icon: 'plus', title: label, class: 'ghost small', onClick: onAdd }));
  const games = gamesOf(raw);

  return shown(
    h('div', { class: 'rail-head' }, h('img', { src: 'ui/icon.png', alt: '' }), h('b', {}, 'ClipShelf')),
    view('all', 'grid', t('lib.allClips'), clips),
    view('favorites', 'heart', t('lib.favorites'), clips.filter((clip) => clip.favorite), 'ram'),
    clips.some((clip) => clip.isNew) && view('new', 'sparkle', t('lib.new'), clips.filter((clip) => clip.isNew), 'ok'),
    games.length > 0 && caption(t('lib.games')),
    games.length > 0 && entry({ game: '', iconEl: icon('stack'), label: t('phone.allGames'), list: raw.clips, on: !app.game }),
    ...games.map((game) => entry({ game, iconEl: gameLogo(game), label: game, list: raw.clips.filter((clip) => clip.game === game), on: app.game === game })),
    caption(t('lib.categories'), () => {
      onPick();
      organizer.newLabel('category');
    }),
    ...raw.categories.map((name) => {
      const look = categoryLook(raw, name);
      return view('category', look.icon, name, clips.filter((clip) => clip.category === name), look.color, { name });
    }),
    caption(t('lib.tags'), () => {
      onPick();
      organizer.newLabel('tag');
    }),
    tags.length > 0 && h('div', { class: 'tags' }, ...tags.map((tag) => {
      const color = tagColor(raw, tag);
      const tagView = { type: 'tag', name: tag };
      return h('button', {
        type: 'button',
        class: `tag ${color ? `tinted look-${color}` : ''} ${isOn(tagView) ? 'on' : ''}`,
        onClick: () => {
          onPick();
          goTo(tagView);
        },
        onContextmenu: (event) => {
          event.preventDefault();
          labelMenu(tagView);
        },
      }, `#${tag} (${clips.filter((clip) => clip.tags.includes(tag)).length})`);
    })),
    h('div', { class: 'rail-foot' },
      h('small', {}, t('phone.version', { version: raw.version })),
      // Back to HubStation, the page of every tool (the root of the same address).
      h('a', { class: 'btn ghost small', href: '/' }, icon('back'), h('span', {}, 'HubStation'))),
  );
}

let drawer = null;
function renderRails() {
  if (wideScreen.matches) {
    const scroll = ui.rail.scrollTop;
    ui.rail.replaceChildren(...railBody({}));
    ui.rail.scrollTop = scroll;
  }
  drawer?.refresh();
}

/** The column as a drawer from the left, on a phone. */
function openDrawer() {
  const panel = h('nav', { class: 'drawer rail-body', 'aria-label': t('lib.categories') });
  let close = null;
  const layer = h('div', { class: 'drawer-layer' }, h('div', { class: 'sheet-dim', onClick: () => close() }), panel);
  const fill = () => panel.replaceChildren(...railBody({ onPick: () => close() }));
  fill();
  document.body.append(layer);
  requestAnimationFrame(() => layer.classList.add('open'));
  drawer = { refresh: fill };
  close = pushLayer(() => {
    layer.remove();
    drawer = null;
  });
}

function labelMenu(view) {
  organizer.labelMenu(view.type, view.name, {
    onGone: () => goTo({ type: 'all' }),
    onRenamed: (name) => {
      if (app.view.type === view.type && app.view.name === view.name) app.view = { type: view.type, name };
      render();
    },
  });
}

/** The menu of the category or tag shown. */
function viewMenu() {
  if (['category', 'tag'].includes(app.view.type)) labelMenu(app.view);
}

function openSort() {
  const sheet = openSheet({ title: t('lib.sort') });
  sheet.body.append(...Object.entries(SORTS).map(([id, [label]]) => row({
    label: t(label),
    after: app.sort === id ? icon('tick') : null,
    onClick: () => {
      setSort(id);
      sheet.close();
    },
  })));
}

function setSort(id) {
  app.sort = id;
  store('sort', id);
  render();
}

function build() {
  document.body.classList.toggle('desk', desk);
  ui.title = h('h1', {});
  ui.count = h('small', {});
  ui.version = h('small', {});
  ui.menu = button({ icon: 'list', title: t('lib.categories'), class: 'ghost phone-only', onClick: openDrawer });
  ui.done = button({ icon: 'close', title: t('lib.deselect'), class: 'ghost phone-only', onClick: endSelection });
  ui.random = button({ icon: 'shuffle', title: t('phone.random'), class: 'ghost phone-only', onClick: randomClip });
  ui.viewMenu = button({ icon: 'more', title: t('phone.more'), class: 'ghost phone-only', onClick: viewMenu });
  ui.select = button({ icon: 'check', title: t('phone.select'), class: 'ghost phone-only', onClick: startSelection });
  ui.selectAll = button({
    label: t('lib.all'),
    class: 'ghost small phone-only',
    onClick: () => {
      for (const clip of listed()) app.selected.add(clip.id);
      render();
    },
  });

  ui.heading = h('h2', {});
  ui.summary = h('small', {});
  ui.headMenu = button({ icon: 'more', title: t('phone.more'), class: 'ghost small', onClick: viewMenu });
  ui.search = h('input', {
    class: 'field search',
    type: 'search',
    placeholder: t('lib.searchHint'),
    'aria-label': t('lib.find'),
    enterkeyhint: 'search',
    onInput: () => {
      app.query = ui.search.value;
      renderTop();
      renderHead();
      renderContent();
    },
  });
  ui.games = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': t('lib.games') });
  ui.sortButton = h('button', { type: 'button', class: 'btn ghost small sort', 'aria-label': t('lib.sort'), onClick: openSort }, icon('sort'), h('span', {}));
  ui.gamePicker = h('select', { class: 'picker', 'aria-label': t('lib.games'), onChange: (event) => setGame(event.target.value) });
  ui.sortPicker = h('select', { class: 'picker', 'aria-label': t('lib.sort'), onChange: (event) => setSort(event.target.value) },
    ...Object.entries(SORTS).map(([id, [label]]) => h('option', { value: id }, t(label))));
  ui.size = h('input', {
    class: 'size',
    type: 'range',
    min: '0',
    max: String(CARD_SIZES.length - 1),
    step: '1',
    title: t('lib.cardSize'),
    'aria-label': t('lib.cardSize'),
    onInput: (event) => {
      app.size = Number(event.target.value);
      store('cardSize', app.size);
      setCardSize();
    },
  });
  const layout = (value) => () => {
    app.layout = value;
    store('layout', value);
    render();
  };
  ui.gridButton = button({ icon: 'grid', title: t('lib.gridView'), class: 'ghost', onClick: layout('grid') });
  ui.listButton = button({ icon: 'list', title: t('lib.listView'), class: 'ghost', onClick: layout('list') });
  ui.layoutButton = button({ icon: 'list', title: t('lib.listView'), class: 'ghost small', onClick: () => layout(app.layout === 'list' ? 'grid' : 'list')() });
  ui.infoButton = button({
    icon: 'info',
    title: t('info.title'),
    class: 'ghost small',
    onClick: () => {
      app.info = !app.info;
      store('info', app.info ? 'on' : 'off');
      render();
    },
  });

  ui.content = h('main', { class: 'content' });
  ui.rail = h('nav', { class: 'rail rail-body', 'aria-label': t('lib.categories') });
  ui.info = h('aside', { class: 'info-panel', 'aria-label': t('info.title') });
  const ids = () => [...app.selected];
  ui.selectionCount = h('b', { class: 'count-text' });
  ui.openButton = button({
    icon: 'play',
    label: t('lib.watch'),
    class: 'primary wide-only',
    onClick: () => viewer.open(ids()[0], listed().map((clip) => clip.id)),
  });
  ui.favoriteButton = button({ icon: 'heart', label: t('lib.favorite'), class: 'ghost', onClick: () => organizer.favorite(ids()) });
  ui.closeSelection = button({ icon: 'close', title: t('lib.deselect'), class: 'ghost wide-only', onClick: endSelection });
  ui.selectionBar = h('footer', { class: 'selection-bar', hidden: true },
    ui.selectionCount,
    ui.openButton,
    ui.favoriteButton,
    button({ icon: 'category', label: t('info.category'), title: t('info.category'), class: 'ghost', onClick: () => organizer.category(ids()) }),
    button({ icon: 'tag', label: t('lib.tags'), title: t('lib.tags'), class: 'ghost', onClick: () => organizer.tags(ids()) }),
    button({ icon: 'game', label: t('phone.game'), title: t('phone.game'), class: 'ghost', onClick: () => organizer.game(ids()) }),
    button({ icon: 'more', label: t('phone.more'), title: t('phone.more'), class: 'ghost', onClick: () => organizer.more(ids(), { onGone: endSelection }) }),
    ui.closeSelection);

  document.querySelector('#app').replaceChildren(
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('img', { src: 'ui/icon.png', alt: '' }), h('b', {}, 'ClipShelf'), ui.version),
      ui.menu, ui.done,
      h('div', { class: 'titles' }, ui.title, ui.count),
      h('span', { class: 'top-space' }),
      ui.selectAll, ui.random, ui.viewMenu, ui.select,
      h('a', { class: 'btn ghost small wide-only', href: '/' }, icon('back'), h('span', {}, 'HubStation'))),
    h('div', { class: 'frame' },
      ui.rail,
      h('section', { class: 'main' },
        h('div', { class: 'view-head' },
          h('div', { class: 'heading' }, ui.heading, ui.summary, ui.headMenu),
          h('div', { class: 'controls' },
            h('div', { class: 'search-box' }, icon('search'), ui.search),
            h('div', { class: 'wide-tools' },
              ui.gamePicker,
              button({ icon: 'shuffle', title: t('phone.random'), class: 'ghost small', onClick: randomClip }),
              ui.sortPicker,
              ui.size,
              h('div', { class: 'switch' }, ui.gridButton, ui.listButton),
              ui.infoButton),
            // The games get a line of their own on a phone: a library often has many of them.
            h('div', { class: 'tool-row' }, ui.games, ui.sortButton, ui.layoutButton))),
        h('p', { class: 'offline-note' }, t('phone.offline')),
        ui.content),
      ui.info),
    ui.selectionBar,
  );
  // A phone turned, or a window made wider: the column and the info panel come and go.
  wideScreen.addEventListener('change', () => render());

  // The keys of the app, with a keyboard.
  addEventListener('keydown', (event) => {
    if (viewer.on) {
      viewer.key(event);
      return;
    }
    if (event.key === 'Escape') {
      if (closeLast()) return;
      if (app.selected.size) endSelection();
      return;
    }
    if (event.target.closest?.('input, textarea, select') || document.querySelector('.sheet-layer, .menu-layer, .drawer-layer')) return;
    const ids = [...app.selected];
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (ctrl && key === 'a') {
      event.preventDefault();
      select(listed().map((clip) => clip.id));
    } else if (ctrl && key === 'f') {
      event.preventDefault();
      ui.search.focus();
    } else if (ctrl && key === 'i') {
      event.preventDefault();
      ui.infoButton.click();
    } else if (event.key === 'Delete' && ids.length) {
      organizer.trash(ids, endSelection);
    } else if (!ctrl && key === 'f' && ids.length) {
      organizer.favorite(ids);
    } else if (event.key === 'F2' && ids.length === 1) {
      event.preventDefault();
      organizer.rename(app.clip(ids[0]));
    }
  });
}

/** The changes of the PC, as they happen. The browser opens the stream again by itself when cut. */
function listen() {
  events?.close();
  events = new EventSource('api/events');
  events.addEventListener('changed', () => app.refresh());
  events.addEventListener('copyProgress', (event) => viewer.progress(JSON.parse(event.data)));
  events.addEventListener('hello', (event) => {
    offline(false);
    app.revision = JSON.parse(event.data).revision;
    app.catchUp();
  });
  events.addEventListener('error', () => offline(true));
}

async function start() {
  build();
  organizer = createOrganizer(app);
  viewer ||= new Viewer(app, organizer);
  listen();
  await app.refresh();
  app.catchUp();
}

async function boot() {
  let hello;
  early = fetch('api/state', { cache: 'no-store' }).catch(() => null);
  try {
    hello = (await (await fetch('api/hello', { cache: 'no-store' })).json()).value;
  } catch {
    // The PC did not answer: the device's language, as the PC's is not known.
    setLanguage(navigator.language.slice(0, 2));
    document.querySelector('#app').replaceChildren(h('p', { class: 'empty' }, t('phone.offline')));
    return;
  }
  setLanguage(hello.language);
  app.language = hello.language;
  applyTheme(hello.theme, hello.accent);
  // HubStation no longer knows this device: its own page pairs it again.
  whenUnpaired(() => location.assign('/'));
  start();
}

boot();
