// The phone page of ClipShelf: the clips as on the PC: games, categories, tags, a grid, a player,
// and sorting one clip or a selection. HubStation serves it under /t/clipshelf/ once the phone is
// paired there, so every address here is relative. The state comes from the PC (api/state) and is
// read again each time the PC says something changed (api/events). It is MediaDeck's phone page,
// with games in place of folders.
import {
  t, h, icon, button, toast, setLanguage, applyTheme, whenUnpaired, pushLayer, openSheet, row, duration,
} from './kit.js';
import { searcher } from '../../shared/search.mjs';
import { countMoments, multiKill } from '../../shared/moments.mjs';
import { categoryLook, tagColor } from '../../shared/looks.mjs';
import { gamesOf, logoOf } from './games.js';
import { createOrganizer } from './organize.js';
import { Viewer } from './viewer.js';

const BATCH = 90; // Cards added at a time while scrolling down.
const LONG_PRESS = 450;

const counted = (clip) => countMoments(clip.moments, clip.rounds);

// Sorts as on the PC (library.js SORTS), without those a phone hardly needs.
const SORTS = {
  newest: ['sort.newest', (a, b) => b.date - a.date],
  oldest: ['sort.oldest', (a, b) => a.date - b.date],
  kills: ['sort.kills', (a, b) => counted(b).best - counted(a).best || counted(b).kill - counted(a).kill || b.date - a.date],
  longest: ['sort.longest', (a, b) => (b.duration || 0) - (a.duration || 0)],
  largest: ['sort.largest', (a, b) => b.size - a.size],
  name: ['sort.name', (a, b) => (a.title || a.name).localeCompare(b.title || b.name, undefined, { numeric: true, sensitivity: 'base' })],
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

const app = {
  raw: null,
  view: { type: 'all' },
  game: remember('game', ''),
  sort: SORTS[remember('sort', 'newest')] ? remember('sort', 'newest') : 'newest',
  query: '',
  selecting: false,
  selected: new Set(),
  language: null,

  clip(id) {
    return this.byId?.get(id) || null;
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async refresh() {
    try {
      const response = await fetch('api/state', { cache: 'no-store' });
      // HubStation no longer knows this phone: its page pairs it again.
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

  closedViewer(id) {
    document.querySelector(`.card[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  },
};

let organizer;
let viewer;
let events = null;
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
  if (app.selecting && !app.selected.size) endSelection();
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

function listed() {
  const test = searcher(app.query);
  return clipsOf(app.view)
    .filter((clip) => !app.game || clip.game === app.game)
    .filter(test)
    .sort(SORTS[app.sort][1]);
}

function titleOf(view) {
  switch (view.type) {
    case 'favorites': return t('lib.favorites');
    case 'new': return t('lib.new');
    case 'category': return view.name;
    case 'tag': return `#${view.name}`;
    default: return t('lib.allClips');
  }
}

/** Another view, chosen in the drawer. */
function goTo(view) {
  app.view = view;
  app.query = '';
  ui.search.value = '';
  endSelection();
  render();
  ui.content.scrollTop = 0;
}

function render() {
  if (!app.raw) return;
  renderTop();
  renderGames();
  renderContent();
  renderSelectionBar();
}

function renderTop() {
  const clips = listed();
  ui.title.textContent = app.selecting ? t('lib.selected', { count: app.selected.size }) : titleOf(app.view);
  ui.count.textContent = app.selecting ? '' : t('lib.clipCount', { count: clips.length });
  ui.menu.hidden = app.selecting;
  ui.done.hidden = !app.selecting;
  ui.viewMenu.hidden = app.selecting || !['category', 'tag'].includes(app.view.type);
  ui.select.hidden = app.selecting;
  ui.random.hidden = app.selecting;
  ui.selectAll.hidden = !app.selecting;
  ui.sort.querySelector('span').textContent = t(SORTS[app.sort][0]);
}

/** The chips of the games, to show the clips of one. Built again only when the games change. */
function renderGames() {
  const games = gamesOf(app.raw);
  const signature = JSON.stringify([games, app.raw.logos]);
  if (ui.games.dataset.signature !== signature) {
    ui.games.dataset.signature = signature;
    const chip = (game, label, logo) => h('button', {
      type: 'button',
      class: 'chip',
      role: 'radio',
      'data-game': game,
      onClick: () => {
        app.game = game;
        store('game', game);
        endSelection();
        render();
        ui.content.scrollTop = 0;
      },
    }, logo ? h('img', { src: logo, alt: '', onError: (event) => event.target.replaceWith(icon('game')) }) : null, label);
    ui.games.replaceChildren(chip('', t('lib.all'), null), ...games.map((game) => chip(game, game, logoOf(app.raw, game) || null)));
  }
  for (const el of ui.games.children) {
    const on = el.dataset.game === app.game;
    el.classList.toggle('on', on);
    el.setAttribute('aria-checked', String(on));
  }
  ui.games.hidden = !games.length;
}

let observer = null;

function renderContent() {
  const clips = listed();
  const scroll = ui.content.scrollTop;
  observer?.disconnect();

  if (!clips.length) {
    let text = t('lib.nothing');
    if (!app.raw.scanned) text = t('lib.reading');
    else if (app.query) text = t('lib.nothingFor', { query: app.query });
    else if (!app.raw.clips.length) text = t('lib.noClips');
    ui.content.replaceChildren(h('p', { class: 'empty' }, text));
    return;
  }

  const grid = h('div', { class: 'grid' });
  ui.content.replaceChildren(grid);
  const order = clips.map((clip) => clip.id);
  let shown = 0;
  const more = () => {
    const next = clips.slice(shown, shown + BATCH);
    shown += next.length;
    grid.append(...next.map((clip) => card(clip, order)));
    if (shown < clips.length) {
      const sentinel = h('div', { class: 'sentinel' });
      grid.append(sentinel);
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
  while (shown < clips.length && grid.scrollHeight < scroll + ui.content.clientHeight) {
    grid.querySelector('.sentinel')?.remove();
    observer?.disconnect();
    more();
  }
  ui.content.scrollTop = scroll;
}

const thumbSrc = (clip) => `thumb/${clip.id}?${clip.key}${clip.thumb === null || clip.thumb === undefined ? '' : `-${clip.thumb}`}`;

const openable = (clip) => Boolean(clip.key) && !clip.busy && !clip.broken && Boolean(clip.play);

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
  return h('span', { class: 'badge' }, icon('crosshair'), h('b', {}, multiKill(counts.best) || String(counts.kill)));
}

function card(clip, order) {
  const ready = openable(clip);
  const picture = clip.key && !clip.busy && !clip.broken
    ? h('img', {
      src: thumbSrc(clip),
      alt: '',
      loading: 'lazy',
      decoding: 'async',
      onError: (event) => event.target.replaceWith(h('span', { class: 'no-thumb' }, icon('film'))),
    })
    : h('span', { class: 'no-thumb' }, icon(clip.busy ? 'refresh' : 'warning'));
  const look = clip.category ? categoryLook(app.raw, clip.category) : null;
  const el = h('button', {
    type: 'button',
    class: `card ${app.selected.has(clip.id) ? 'selected' : ''}`,
    'data-id': clip.id,
    'aria-pressed': app.selecting ? String(app.selected.has(clip.id)) : null,
  },
  picture,
  h('span', { class: 'card-badges' },
    clip.favorite && h('span', { class: 'badge liked' }, icon('heartOn')),
    clip.isNew && h('span', { class: 'badge new' }, t('lib.newBadge')),
    clip.damaged && h('span', { class: 'badge damaged' }, icon('warning')),
    tally(clip)),
  clip.duration > 0 && h('span', { class: 'card-time' }, duration(clip.duration)),
  h('span', { class: 'card-name' },
    look && h('span', { class: `card-dot look-${look.color}` }),
    h('span', { class: 'card-title' }, clip.title || clip.name)),
  h('span', { class: 'card-check' }, icon('tick')));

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
      if (!app.selecting) startSelection();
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
    if (app.selecting) toggle(clip.id);
    else if (ready) viewer.open(clip.id, order);
    else if (clip.busy) toast(t('phone.recording'));
  });
  return el;
}

function toggle(id) {
  if (app.selected.has(id)) app.selected.delete(id);
  else app.selected.add(id);
  const el = ui.content.querySelector(`.card[data-id="${id}"]`);
  el?.classList.toggle('selected', app.selected.has(id));
  el?.setAttribute('aria-pressed', String(app.selected.has(id)));
  if (!app.selected.size) endSelection();
  else {
    renderTop();
    renderSelectionBar();
  }
}

let closeSelection = null;

function startSelection() {
  app.selecting = true;
  document.body.classList.add('selecting');
  // The back button of the phone ends the choice.
  closeSelection = pushLayer(() => {
    closeSelection = null;
    endSelection();
  });
  render();
}

function endSelection() {
  if (!app.selecting) return;
  app.selecting = false;
  app.selected.clear();
  document.body.classList.remove('selecting');
  const close = closeSelection;
  closeSelection = null;
  close?.();
  render();
}

function renderSelectionBar() {
  ui.selectionBar.hidden = !app.selecting;
  for (const el of ui.selectionBar.querySelectorAll('button')) el.disabled = !app.selected.size;
}

/** The left drawer: the views, the categories and the tags. */
function openDrawer() {
  const { raw } = app;
  const inGame = raw.clips.filter((clip) => !app.game || clip.game === app.game);
  const count = (list) => h('small', {}, String(list.length));
  const entry = (view, iconName, label, list, extra = {}) => h('button', {
    type: 'button',
    class: `drawer-row ${JSON.stringify(view) === JSON.stringify(app.view) ? 'on' : ''} ${extra.class || ''}`,
    onClick: () => {
      close();
      goTo(view);
    },
  }, icon(iconName), h('span', {}, label), list && count(list));
  const tags = [...new Set([...raw.tags, ...raw.clips.flatMap((clip) => clip.tags)])].sort((a, b) => a.localeCompare(b));
  const heading = (label, onAdd) => h('div', { class: 'drawer-heading' }, h('h3', {}, label),
    onAdd && button({ icon: 'plus', title: label, class: 'ghost small', onClick: onAdd }));

  const panel = h('nav', { class: 'drawer', 'aria-label': t('lib.categories') },
    h('div', { class: 'drawer-head' }, h('img', { src: 'ui/icon.png', alt: '' }), h('b', {}, 'ClipShelf')),
    entry({ type: 'all' }, 'grid', t('lib.allClips'), inGame),
    entry({ type: 'favorites' }, 'heart', t('lib.favorites'), inGame.filter((clip) => clip.favorite)),
    inGame.some((clip) => clip.isNew) && entry({ type: 'new' }, 'sparkle', t('lib.new'), inGame.filter((clip) => clip.isNew)),
    heading(t('lib.categories'), () => {
      close();
      organizer.newLabel('category');
    }),
    ...raw.categories.map((name) => {
      const look = categoryLook(raw, name);
      return entry({ type: 'category', name }, look.icon, name, inGame.filter((clip) => clip.category === name), { class: `look-${look.color}` });
    }),
    heading(t('lib.tags'), () => {
      close();
      organizer.newLabel('tag');
    }),
    ...tags.map((tag) => entry({ type: 'tag', name: tag }, 'tag', `#${tag}`, inGame.filter((clip) => clip.tags.includes(tag)),
      { class: `look-${tagColor(raw, tag) || 'none'}` })),
    h('div', { class: 'drawer-foot' },
      h('small', {}, t('phone.version', { version: raw.version })),
      // Back to HubStation, the page of every tool (the root of the same address).
      h('a', { class: 'btn ghost small', href: '/' }, icon('back'), h('span', {}, 'HubStation'))),
  );
  const layer = h('div', { class: 'drawer-layer' }, h('div', { class: 'sheet-dim', onClick: () => close() }), panel);
  document.body.append(layer);
  requestAnimationFrame(() => layer.classList.add('open'));
  const close = pushLayer(() => layer.remove());
}

/** The menu of the category or tag shown. */
function viewMenu() {
  const { view } = app;
  organizer.labelMenu(view.type, view.name, {
    onGone: () => goTo({ type: 'all' }),
    onRenamed: (name) => {
      app.view = { type: view.type, name };
      render();
    },
  });
}

function openSort() {
  const sheet = openSheet({ title: t('lib.sort') });
  sheet.body.append(...Object.entries(SORTS).map(([id, [label]]) => row({
    label: t(label),
    after: app.sort === id ? icon('tick') : null,
    onClick: () => {
      app.sort = id;
      store('sort', id);
      sheet.close();
      render();
    },
  })));
}

function build() {
  ui.title = h('h1', {});
  ui.count = h('small', {});
  ui.menu = button({ icon: 'list', title: t('lib.categories'), class: 'ghost', onClick: openDrawer });
  ui.done = button({ icon: 'close', title: t('lib.deselect'), class: 'ghost', onClick: endSelection });
  ui.random = button({ icon: 'shuffle', title: t('phone.random'), class: 'ghost', onClick: randomClip });
  ui.viewMenu = button({ icon: 'more', title: t('phone.more'), class: 'ghost', onClick: viewMenu });
  ui.select = button({ icon: 'check', title: t('phone.select'), class: 'ghost', onClick: startSelection });
  ui.selectAll = button({
    label: t('lib.all'),
    class: 'ghost small',
    onClick: () => {
      for (const clip of listed()) app.selected.add(clip.id);
      render();
    },
  });
  ui.search = h('input', {
    class: 'field search',
    type: 'search',
    placeholder: t('lib.searchHint'),
    'aria-label': t('lib.find'),
    enterkeyhint: 'search',
    onInput: () => {
      app.query = ui.search.value;
      renderTop();
      renderContent();
    },
  });
  ui.games = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': t('lib.games') });
  ui.sort = h('button', { type: 'button', class: 'btn ghost small sort', 'aria-label': t('lib.sort'), onClick: openSort }, icon('sort'), h('span', {}));
  ui.content = h('main', { class: 'content' });
  const ids = () => [...app.selected];
  ui.selectionBar = h('footer', { class: 'selection-bar', hidden: true },
    button({ icon: 'heart', label: t('lib.favorite'), class: 'ghost', onClick: () => organizer.favorite(ids()) }),
    button({ icon: 'category', label: t('info.category'), class: 'ghost', onClick: () => organizer.category(ids()) }),
    button({ icon: 'tag', label: t('lib.tags'), class: 'ghost', onClick: () => organizer.tags(ids()) }),
    button({ icon: 'game', label: t('phone.game'), class: 'ghost', onClick: () => organizer.game(ids()) }),
    button({ icon: 'more', label: t('phone.more'), class: 'ghost', onClick: () => organizer.more(ids(), { onGone: endSelection }) }));

  document.querySelector('#app').replaceChildren(
    h('header', { class: 'top' },
      ui.menu, ui.done,
      h('div', { class: 'titles' }, ui.title, ui.count),
      ui.selectAll, ui.random, ui.viewMenu, ui.select),
    // The games get a line of their own: a library often has many of them.
    h('div', { class: 'tools' }, h('div', { class: 'tool-row' }, ui.search, ui.sort), ui.games),
    h('p', { class: 'offline-note' }, t('phone.offline')),
    ui.content,
    ui.selectionBar,
  );
}

/** The changes of the PC, as they happen. The browser opens the stream again by itself when cut. */
function listen() {
  events?.close();
  events = new EventSource('api/events');
  events.addEventListener('changed', () => app.refresh());
  events.addEventListener('copyProgress', (event) => viewer.progress(JSON.parse(event.data)));
  events.addEventListener('open', () => app.refresh());
  events.addEventListener('error', () => offline(true));
}

async function start() {
  build();
  organizer = createOrganizer(app);
  viewer ||= new Viewer(app, organizer);
  await app.refresh();
  listen();
}

async function boot() {
  let hello;
  try {
    hello = (await (await fetch('api/hello', { cache: 'no-store' })).json()).value;
  } catch {
    // The PC did not answer: the phone's language, as the PC's is not known.
    setLanguage(navigator.language.slice(0, 2));
    document.querySelector('#app').replaceChildren(h('p', { class: 'empty' }, t('phone.offline')));
    return;
  }
  setLanguage(hello.language);
  app.language = hello.language;
  applyTheme(hello.theme, hello.accent);
  // HubStation no longer knows this phone: its own page pairs it again.
  whenUnpaired(() => location.assign('/'));
  start();
}

boot();
