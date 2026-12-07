// A clip watched over the library, opened with a double-click (or Enter) on its card, as in MediaDeck.
// It has two sizes: a 16:9 frame in the middle of the window with the library dimmed around it, where
// every clip opens, and the whole screen, kept until the viewer closes (F11, the button, or a
// double-click on the picture). Only clips go full screen, never the app (the user's choice).
//
// It plays the montage, as the editor and the hover preview do: cuts, speeds, every track that is
// heard, music and transitions, through the editor's Player. Kills, deaths and marks sit on the seek
// bar. The clip can be changed from here in both sizes: the buttons at the top (favourite, name,
// category, tags, game, Edit) and a right click, which opens the same menu as on its card.
// Arrows at the sides go to the clip before or after, in the order of the library or of a random
// queue; the next clip always starts playing at once.
import { h, icon, button, slider, setSlider, call, remember, store, toast } from './dom.js';
import * as format from './format.js';
import { clamp } from '/shared/geometry.mjs';
import { VIDEO, EPS, pieceAt, sourceAt } from '/shared/pieces.mjs';
import { loadEdit, defaultTracks } from '/shared/edit.mjs';
import { KINDS, colorOf, labelOf, placeMoments } from '/shared/moments.mjs';
import { stripIndex, nextClip } from '/shared/playback.mjs';
import { Player } from './player.js';
import { infoPanel } from './clipViews.js';
import { closeMenu } from './menu.js';
import { pickCategory } from './categories.js';
import { openDiscord } from './export.js';
import { actionOf } from './keys.js';
import { t } from './i18n.js';

// The controls hide once the pointer rests that long, while the clip plays.
const CONTROLS_DELAY = 2500;
const SKIP = 5; // Seconds, with the arrows and the buttons.
const LONG_SKIP = 10; // Seconds, with J and L.
const FLASH_SHOWN = 2500; // Milliseconds a word over the picture stays up.
const NEXT_DELAY = 5; // Seconds shown before the next clip plays by itself.

// The stage under them plays, pauses and goes full screen on clicks: controls keep their clicks.
const own = { onClick: (event) => event.stopPropagation(), onDblclick: (event) => event.stopPropagation() };
// A button given its own onClick loses the one of `own`: the stage also leaves clicks on these alone.
const CONTROLS = 'button, input, .viewer-top, .viewer-controls, .viewer-details, .viewer-upnext';
const onPicture = (event) => !event.target.closest(CONTROLS);

/** A clip the viewer can play. */
export const watchable = (clip) => Boolean(clip && clip.key && !clip.busy && !clip.broken);

export class Viewer {
  constructor(root, app) {
    this.root = root;
    this.app = app;
    this.clip = null;
    this.player = null;
    this.order = [];
    this.shuffled = false;
    this.mode = 'window';
    this.detailsOpen = Boolean(remember('viewerDetails', false));
    this.autoNext = Boolean(remember('viewerAutoNext', true));
    this.build();
    app.subscribe(() => this.refresh());
  }

  get on() {
    return Boolean(this.clip);
  }

  build() {
    const { actions } = this.app;
    this.screen = h('div', { class: 'viewer-screen' });
    this.messageText = h('span');
    this.message = h('div', { class: 'viewer-message', hidden: true }, this.messageText);

    this.title = h('b', { class: 'viewer-title' });
    this.position = h('span', { class: 'viewer-position' });
    this.heart = button({ icon: 'heart', title: t('lib.favorite'), class: 'ghost', ...own, onClick: () => this.favorite() });
    this.top = h('header', { class: 'viewer-top', ...own },
      h('div', { class: 'viewer-name' }, this.title, this.position),
      this.heart,
      button({ icon: 'title', title: t('lib.nameKey'), class: 'ghost', ...own, onClick: () => actions.name(this.clip) }),
      button({
        icon: 'category',
        title: t('lib.categoryKey'),
        class: 'ghost viewer-category',
        ...own,
        onClick: (event) => pickCategory(this.app, [this.clip], { anchor: event.currentTarget, keyboard: event.detail === 0 }),
      }),
      button({ icon: 'tag', title: t('lib.tagsKey'), class: 'ghost', ...own, onClick: () => actions.tag([this.clip]) }),
      button({ icon: 'game', title: t('lib.chooseGame'), class: 'ghost', ...own, onClick: () => actions.game([this.clip]) }),
      button({ icon: 'discord', title: t('editor.discordTitle'), class: 'ghost', ...own, onClick: () => this.discord() }),
      button({ icon: 'more', title: t('editor.clipActions'), class: 'ghost viewer-more', ...own, onClick: (event) => this.menu(event) }),
      button({ icon: 'info', title: t('video.detailsTab'), class: 'ghost', ...own, onClick: () => this.setDetails(!this.detailsOpen) }),
      button({ icon: 'scissors', label: t('lib.edit'), title: t('viewer.edit'), class: 'primary viewer-edit', ...own, onClick: () => this.openEditor() }),
      button({ icon: 'close', title: t('viewer.close'), class: 'ghost viewer-close', ...own, onClick: () => this.close() }));

    this.previous = h('button', { class: 'viewer-side previous', title: t('editor.previous'), ...own, onClick: () => this.step(-1) }, icon('back'));
    this.next = h('button', { class: 'viewer-side next', title: t('editor.next'), ...own, onClick: () => this.step(1) }, icon('next'));

    const skip = (seconds) => h('button', {
      class: 'btn ghost skip',
      title: seconds < 0 ? t('viewer.back', { n: -seconds }) : t('viewer.forward', { n: seconds }),
      onClick: () => this.skip(seconds),
    }, icon(seconds < 0 ? 'rewind' : 'forward'), h('small', {}, seconds < 0 ? `−${-seconds} s` : `+${seconds} s`));
    this.play = button({ icon: 'play', title: t('tool.play'), class: 'play', onClick: () => this.toggle() });
    this.time = h('span', { class: 'viewer-time' });
    this.fill = h('div', { class: 'viewer-fill' });
    this.ticks = h('div', { class: 'viewer-ticks' });
    this.previewImage = h('img', { alt: '', draggable: 'false', onError: (event) => event.target.removeAttribute('src') });
    this.previewTime = h('span');
    this.preview = h('div', { class: 'viewer-preview', hidden: true }, this.previewImage, this.previewTime);
    this.seekBar = h('div', {
      class: 'viewer-seek',
      onPointerdown: (event) => this.dragSeek(event),
      onPointermove: (event) => this.hoverSeek(event),
      onPointerleave: () => { this.preview.hidden = true; },
    }, this.fill, this.ticks, this.preview);
    this.sound = button({ icon: 'volume', class: 'ghost sound', onClick: () => this.toggleSound() });
    this.volume = slider({
      class: 'volume',
      min: 0, max: 1, step: 0.01,
      value: remember('volume', 1),
      title: t('tool.volume'),
      onInput: (value) => {
        store('volume', value);
        // Moving the slider is a wish to hear: it ends a mute, as in the editor.
        store('muted', false);
        this.paintSound();
      },
    });
    this.controls = h('div', { class: 'viewer-controls', ...own },
      h('div', { class: 'viewer-transport' },
        button({ icon: 'toStart', title: t('tool.toStart'), class: 'ghost', onClick: () => this.seek(0) }),
        skip(-SKIP),
        this.play,
        skip(SKIP),
        button({ icon: 'toEnd', title: t('tool.toEnd'), class: 'ghost', onClick: () => this.seek(this.player?.length || 0) })),
      this.time,
      this.seekBar,
      h('div', { class: 'viewer-sound' }, this.sound, this.volume),
      h('div', { class: 'viewer-modes' },
        this.autoButton = button({ icon: 'queue', class: 'ghost auto-next', onClick: () => this.setAutoNext(!this.autoNext) }),
        button({ icon: 'flag', title: t('tool.mark'), class: 'ghost', onClick: () => this.markHere() }),
        this.modeButton = button({ icon: 'cornersOut', class: 'ghost viewer-mode', onClick: () => this.toggleFullScreen() })));

    this.flashIcon = h('span', { class: 'flash-icon' });
    this.flashText = h('span');
    this.flashBox = h('div', { class: 'viewer-flash', hidden: true }, this.flashIcon, this.flashText);
    this.upNextTitle = h('b');
    this.upNextCount = h('small');
    this.upNext = h('div', { class: 'viewer-upnext', hidden: true, ...own },
      h('span', { class: 'upnext-label' }, t('viewer.upNext')),
      this.upNextTitle,
      this.upNextCount,
      h('div', { class: 'upnext-actions' },
        button({ icon: 'play', label: t('viewer.playNow'), class: 'primary', onClick: () => this.playNext() }),
        button({ label: t('common.cancel'), class: 'ghost', onClick: () => this.cancelNext() })));

    this.details = h('aside', { class: 'viewer-details info-panel', ...own });
    this.stage = h('div', {
      class: 'viewer-stage',
      onClick: (event) => onPicture(event) && this.toggle(),
      // Two clicks also toggle playing twice, which leaves it as it was, as in video players.
      onDblclick: (event) => onPicture(event) && this.toggleFullScreen(),
      onPointermove: () => this.wake(),
      onContextmenu: (event) => this.menu(event),
    }, this.screen, this.message, this.flashBox, this.upNext, this.top, this.previous, this.next, this.controls, this.details);
    this.root.replaceChildren(this.stage);
    this.paintAutoNext();
    // In the frame, a click on the dimmed library around it leaves.
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    this.root.addEventListener('contextmenu', (event) => {
      if (event.target === this.root) event.preventDefault();
    });
  }

  /**
   * Opens `clip` over the library, in the frame. `order` is the list it is in, a random queue when
   * `shuffled`: the arrows and the clip that follows at the end go through it.
   */
  open(clip, order = [clip.id], { shuffled = false } = {}) {
    this.order = order.includes(clip.id) ? order : [clip.id, ...order];
    this.shuffled = shuffled;
    this.mode = 'window';
    this.root.hidden = false;
    document.body.classList.add('viewing');
    closeMenu();
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    this.applyMode();
    this.show(clip);
  }

  /** Plays `clip` from its start, in place of the one shown. */
  show(clip, time = 0) {
    this.cancelNext();
    this.dropPlayer();
    this.clip = clip;
    this.edit = loadEdit(clip.edit, clip);
    this.shownDetails = '';
    this.shownTicks = '';
    this.flashBox.hidden = true;
    this.message.hidden = true;
    this.triedProxy = false;
    const player = new Player({
      clip,
      getEdit: () => this.edit,
      onFrame: (at) => this.frame(at),
      onPlayState: (playing) => this.showPlaying(playing),
      onError: (retry) => this.fallback(player, retry),
      onTrackError: (index) => toast(t('editor.trackError', { n: index + 1 }), 'error'),
    });
    this.player = player;
    this.screen.replaceChildren(...player.videos, player.veil);
    this.paintSound();
    // Watched, also when reached with the arrows: no longer new. And "Un dossier par jeu" leaves it in place.
    if (clip.isNew) call('update', [clip.id], { seen: true });
    call('watching', clip.id);
    this.tracksOf(clip, player);
    this.paint();
    if (time) player.seek(time);
    player.play();
    this.wake();
  }

  /**
   * A clip never edited hears the tracks the editor would turn on (the game, not a silent mic): the
   * analysis says which. It is cached, so only a clip opened for the first time waits for it.
   */
  async tracksOf(clip, player) {
    if (clip.edit || clip.audio.length < 2) return;
    const { ok, value } = await call('analysis', clip.id);
    if (!ok || this.player !== player) return;
    const defaults = defaultTracks(clip.audio.length, value);
    this.edit = { ...this.edit, tracks: this.edit.tracks.map((track, i) => ({ ...track, on: defaults[i].on })) };
  }

  /** The player refused the file: a preview copy is made once, as in the editor; then it gives up. */
  async fallback(player, retry) {
    if (this.player !== player) return;
    this.messageText.textContent = this.triedProxy ? t('editor.unreadable') : t('editor.makingProxy');
    this.message.hidden = false;
    if (this.triedProxy) return;
    this.triedProxy = true;
    const { ok, error } = await call('proxy', this.clip.id);
    if (this.player !== player) return;
    if (!ok) {
      this.messageText.textContent = error;
      return;
    }
    player.useProxy();
    retry();
    this.message.hidden = true;
  }

  dropPlayer() {
    this.player?.dispose();
    this.player = null;
    this.screen.replaceChildren();
  }

  close() {
    if (!this.clip) return;
    this.cancelNext();
    this.dropPlayer();
    this.lastId = this.clip.id;
    this.clip = null;
    call('watching', null);
    clearTimeout(this.flashTimer);
    clearTimeout(this.sleepTimer);
    this.root.hidden = true;
    this.root.classList.remove('windowed');
    document.body.classList.remove('viewing');
    window.bridge.fullScreen(false);
    this.app.closeViewer();
  }

  /** The frame inside the window, or the whole screen; the button offers the other one. */
  applyMode() {
    const full = this.mode === 'full';
    this.root.classList.toggle('windowed', !full);
    window.bridge.fullScreen(full);
    this.modeButton.replaceChildren(icon(full ? 'cornersIn' : 'cornersOut'));
    const tip = full ? t('viewer.smaller') : t('viewer.fullScreen');
    this.modeButton.dataset.tip = tip;
    this.modeButton.setAttribute('aria-label', tip);
  }

  toggleFullScreen() {
    this.mode = this.mode === 'full' ? 'window' : 'full';
    this.applyMode();
    this.wake();
  }

  /**
   * The clip may have changed in the library: a name, a favourite, a category. A file renamed or
   * moved to its game folder gets a new id but keeps its content key: it plays on where it was.
   */
  refresh() {
    if (!this.clip) return;
    const { clips } = this.app.state;
    const fresh = this.app.clip(this.clip.id) || clips.find((clip) => clip.key && clip.key === this.clip.key);
    if (!fresh) {
      // Sent to the Recycle Bin, from here or elsewhere: the next clip, or back to the library.
      const next = this.order.slice(this.order.indexOf(this.clip.id) + 1).find((id) => watchable(this.app.clip(id)));
      if (next) this.show(this.app.clip(next));
      else this.close();
      return;
    }
    if (fresh.id !== this.clip.id) {
      this.order = this.order.map((id) => (id === this.clip.id ? fresh.id : id));
      const { time, playing } = this.player;
      this.show(fresh, time);
      if (!playing) this.player.pause();
      return;
    }
    const montage = JSON.stringify(this.clip.edit) !== JSON.stringify(fresh.edit);
    this.clip = fresh;
    if (montage) this.edit = loadEdit(fresh.edit, fresh);
    this.paint();
  }

  paint() {
    const { clip } = this;
    this.title.textContent = format.title(clip);
    const at = this.order.indexOf(clip.id);
    const count = this.order.length > 1 ? `${at + 1} / ${this.order.length}` : '';
    // A random queue says so next to its place in it.
    this.position.replaceChildren(...[this.shuffled && icon('shuffle'), count].filter(Boolean));
    this.position.classList.toggle('shuffled', this.shuffled);
    this.position.dataset.tip = this.shuffled ? t('viewer.shuffled') : '';
    this.previous.hidden = at <= 0;
    this.next.hidden = at < 0 || at >= this.order.length - 1;
    this.heart.replaceChildren(icon(clip.favorite ? 'heartOn' : 'heart'));
    this.heart.classList.toggle('loved', clip.favorite);
    this.paintTicks();
    this.stage.classList.toggle('details-open', this.detailsOpen);
    if (this.detailsOpen) {
      const shown = JSON.stringify([clip, this.app.state.logos]);
      if (shown !== this.shownDetails) {
        this.shownDetails = shown;
        this.details.replaceChildren(...infoPanel(this.app, [clip]).filter(Boolean));
      }
    }
  }

  setDetails(open) {
    this.detailsOpen = open;
    store('viewerDetails', open);
    this.shownDetails = '';
    this.paint();
    this.wake();
  }

  favorite() {
    if (this.clip) this.app.actions.favorite([this.clip]);
  }

  discord() {
    if (!this.clip) return;
    this.player.pause();
    openDiscord(this.clip, null);
  }

  /** The clip goes into the editor, which takes the place of the library; the viewer closes. */
  openEditor() {
    if (!this.clip) return;
    const { id } = this.clip;
    const order = this.shuffled ? this.app.library.watchableIds() : this.order;
    this.app.editClip(id, order);
  }

  /** The menu of the clip's card, here too: everything that changes the clip, in both sizes. */
  menu(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!this.clip) return;
    this.wake();
    this.app.library.menu(this.clip, event, { viewer: true });
  }

  step(direction) {
    this.goTo(this.order[this.order.indexOf(this.clip.id) + direction]);
  }

  /** Another clip of the list: it starts playing at once, whether this one played or not. */
  goTo(id) {
    const next = id && this.app.clip(id);
    if (!watchable(next)) return;
    this.show(next);
  }

  nextId() {
    return nextClip(this.order, this.order.indexOf(this.clip?.id), (id) => watchable(this.app.clip(id)));
  }

  /** At the end of a clip, the next one plays after a few seconds, unless that was turned off. */
  ended() {
    this.wake();
    const id = this.autoNext && this.nextId();
    if (!id) return;
    let left = NEXT_DELAY;
    this.upNextTitle.textContent = format.title(this.app.clip(id));
    this.upNextCount.textContent = t('viewer.upNextIn', { n: left });
    this.upNext.hidden = false;
    this.nextTimer = setInterval(() => {
      left -= 1;
      if (left > 0) this.upNextCount.textContent = t('viewer.upNextIn', { n: left });
      else this.playNext();
    }, 1000);
  }

  playNext() {
    const id = this.nextId();
    this.cancelNext();
    if (id) this.goTo(id);
  }

  cancelNext() {
    clearInterval(this.nextTimer);
    this.nextTimer = 0;
    this.upNext.hidden = true;
  }

  setAutoNext(on) {
    this.autoNext = on;
    store('viewerAutoNext', on);
    if (!on) this.cancelNext();
    this.paintAutoNext();
    this.wake();
  }

  paintAutoNext() {
    const tip = this.autoNext ? t('viewer.autoNextOn') : t('viewer.autoNextOff');
    this.autoButton.classList.toggle('on', this.autoNext);
    this.autoButton.dataset.tip = tip;
    this.autoButton.setAttribute('aria-label', tip);
    this.autoButton.setAttribute('aria-pressed', String(this.autoNext));
  }

  toggle() {
    if (!this.player || !this.message.hidden) return;
    this.player.toggle();
  }

  seek(time) {
    if (!this.player) return;
    this.player.seek(time);
    this.cancelNext();
    this.frame(this.player.time);
    // Taken to the end while paused, it has ended too; playing, the player stops there by itself.
    if (!this.player.playing && this.player.time >= this.player.length - 0.01) this.ended();
  }

  skip(seconds) {
    if (!this.player) return;
    this.seek(this.player.time + seconds);
    this.wake();
  }

  frame(time) {
    if (!this.player) return;
    const { length } = this.player;
    this.time.textContent = `${format.duration(time)} / ${format.duration(length)}`;
    this.fill.style.width = `${length ? clamp(time / length, 0, 1) * 100 : 0}%`;
    this.paintTicks();
  }

  showPlaying(playing) {
    this.play.replaceChildren(icon(playing ? 'pause' : 'play'));
    this.play.dataset.tip = playing ? t('viewer.pause') : t('tool.play');
    if (playing) this.cancelNext();
    // The player stops by itself at the end of the montage.
    else if (this.player && this.player.time >= this.player.length - 0.01) this.ended();
    this.wake();
  }

  /** Kills, deaths and marks where they are in the montage, numbered as in the editor. */
  placed() {
    if (!this.clip) return [];
    return placeMoments(this.clip.moments, this.edit.pieces, this.clip.rounds);
  }

  paintTicks() {
    const length = this.player?.length || 0;
    const placed = length ? this.placed().filter(({ at }) => at <= length) : [];
    const shown = JSON.stringify([length, placed.map(({ id, at, moment, number }) => [id, at, moment.kind, moment.name, moment.color, number])]);
    if (shown === this.shownTicks) return;
    this.shownTicks = shown;
    this.ticks.replaceChildren(...placed.map((item) => {
      const label = labelOf(item, t) || t(KINDS[item.moment.kind].name);
      return h('span', {
        class: `viewer-tick ${item.moment.kind}`,
        'data-at': String(item.at),
        style: { left: `${(item.at / length) * 100}%`, '--tint': `var(--${colorOf(item.moment)})` },
        title: `${label} · ${format.duration(item.at)}\n${t('viewer.momentKeys')}`,
      });
    }));
  }

  /** Goes to the moment before or after the time reached. Just after one, back goes to the one before. */
  jumpMoment(direction) {
    const { time } = this.player;
    const placed = this.placed();
    const item = direction > 0
      ? placed.find((other) => other.at > time + 0.05)
      : placed.filter((other) => other.at < time - 0.75).pop();
    if (!item) return;
    this.seek(item.at);
    this.flash({ symbol: KINDS[item.moment.kind].icon, label: labelOf(item, t) || t(KINDS[item.moment.kind].name), tint: `var(--${colorOf(item.moment)})` });
  }

  /** A short word over the picture, at the top left: a moment reached, or a mark placed. */
  flash({ symbol, label, tint = 'var(--accent)' }) {
    this.flashIcon.replaceChildren(icon(symbol));
    this.flashText.textContent = label;
    this.flashBox.style.setProperty('--tint', tint);
    this.flashBox.hidden = false;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => { this.flashBox.hidden = true; }, FLASH_SHOWN);
  }

  /** A mark at the time of the file shown, as B does in the editor. */
  async markHere() {
    const { clip, player } = this;
    if (!clip || !player) return;
    const time = Math.max(0, Math.min(player.time, player.length - EPS * 2));
    const piece = pieceAt(this.edit.pieces, VIDEO, time);
    if (!piece) {
      toast(t('moments.markOnVideo'));
      return;
    }
    const at = Math.min(clip.duration, sourceAt(piece, time));
    const { ok } = await call('moments', clip.id, { add: { time: at } });
    if (ok && this.clip?.id === clip.id) this.flash({ symbol: 'flag', label: t('viewer.markAdded') });
  }

  /** Over the bar, a picture of the clip at the time under the pointer, from the editor's film strip. */
  hoverSeek(event) {
    const { clip, player } = this;
    const length = player?.length || 0;
    const { left, width } = this.seekBar.getBoundingClientRect();
    const x = clamp(event.clientX - left, 0, width);
    const time = width ? (x / width) * length : 0;
    const piece = length && pieceAt(this.edit.pieces, VIDEO, Math.min(time, length - EPS * 2));
    if (!piece) {
      this.preview.hidden = true;
      return;
    }
    const src = `/strip/${clip.id}/${stripIndex(sourceAt(piece, time), clip.duration)}?${clip.key}`;
    if (this.previewImage.getAttribute('src') !== src) this.previewImage.src = src;
    this.previewTime.textContent = format.duration(time);
    // The picture stays inside the bar at both ends.
    const half = (this.preview.offsetWidth || 160) / 2;
    this.preview.style.left = `${clamp(x, half, Math.max(half, width - half))}px`;
    this.preview.hidden = false;
  }

  dragSeek(event) {
    if (event.button !== 0 || !this.player) return;
    const tick = event.target.closest('.viewer-tick');
    if (tick) {
      this.seek(Number(tick.dataset.at));
      return;
    }
    const bar = event.currentTarget;
    const go = (at) => {
      const { left, width } = bar.getBoundingClientRect();
      this.seek(clamp((at.clientX - left) / width, 0, 1) * this.player.length);
    };
    bar.setPointerCapture(event.pointerId);
    go(event);
    const end = () => {
      bar.removeEventListener('pointermove', go);
      bar.removeEventListener('lostpointercapture', end);
    };
    bar.addEventListener('pointermove', go);
    bar.addEventListener('lostpointercapture', end);
  }

  /** The volume and the mute are those of the editor: kept from one clip to the next. */
  paintSound() {
    const volume = remember('volume', 1);
    const muted = Boolean(remember('muted', false));
    this.player?.setVolume(muted ? 0 : volume);
    setSlider(this.volume, muted ? 0 : volume);
    const silent = muted || volume === 0;
    const tip = `${silent ? t('sound.unmute') : t('sound.mute')} (M)`;
    this.sound.replaceChildren(icon(silent ? 'muted' : 'volume'));
    this.sound.dataset.tip = tip;
    this.sound.setAttribute('aria-label', tip);
    this.sound.classList.toggle('off', silent);
  }

  toggleSound() {
    const silent = remember('muted', false) || remember('volume', 1) === 0;
    if (silent && remember('volume', 1) === 0) store('volume', 1);
    store('muted', !silent);
    this.paintSound();
  }

  changeVolume(change) {
    store('volume', Math.round(clamp(remember('volume', 1) + change, 0, 1) * 100) / 100);
    store('muted', false);
    this.paintSound();
  }

  /** Shows the controls, and hides them later if the clip plays and the pointer is not on them. */
  wake() {
    if (!this.clip) return;
    this.stage.classList.add('awake');
    clearTimeout(this.sleepTimer);
    this.sleepTimer = setTimeout(() => {
      const held = [this.controls, this.top, this.details, this.previous, this.next, this.upNext].some((el) => el.matches(':hover'));
      if (this.player?.playing && !held && !document.querySelector('.menu, dialog[open]')) this.stage.classList.remove('awake');
      else this.wake();
    }, CONTROLS_DELAY);
  }

  key(event) {
    if (event.target.matches('input:not([type="range"])')) return;
    const key = event.key.toLowerCase();
    this.wake();
    const plain = !event.ctrlKey && !event.altKey;
    if (key === 'f11' || (event.altKey && key === 'enter')) {
      event.preventDefault();
      this.toggleFullScreen();
      return;
    }
    if (event.ctrlKey && !event.altKey && (key === 'arrowleft' || key === 'arrowright')) {
      event.preventDefault();
      this.jumpMoment(key === 'arrowright' ? 1 : -1);
      return;
    }
    if (event.ctrlKey && key === 'i') {
      event.preventDefault();
      this.setDetails(!this.detailsOpen);
      return;
    }
    if (event.ctrlKey && key === 'm') {
      event.preventDefault();
      this.toggleSound();
      return;
    }
    // The keys of the library work on the clip shown: favourite, name, tags, category, Discord.
    const action = actionOf(event, 'library');
    const run = {
      favorite: () => this.favorite(),
      rename: () => this.app.actions.name(this.clip),
      tags: () => this.app.actions.tag([this.clip]),
      category: () => pickCategory(this.app, [this.clip], { anchor: this.top.querySelector('.viewer-category'), keyboard: true }),
      discord: () => this.discord(),
    }[action];
    if (run) {
      event.preventDefault();
      run();
      return;
    }
    if (actionOf(event, 'editor') === 'mark') {
      event.preventDefault();
      this.markHere();
      return;
    }
    const actions = {
      escape: () => this.close(),
      e: () => this.openEditor(),
      ' ': () => this.toggle(),
      k: () => this.toggle(),
      arrowleft: () => (event.shiftKey ? this.step(-1) : this.skip(-SKIP)),
      arrowright: () => (event.shiftKey ? this.step(1) : this.skip(SKIP)),
      j: () => this.skip(-LONG_SKIP),
      l: () => this.skip(LONG_SKIP),
      pageup: () => this.step(-1),
      pagedown: () => this.step(1),
      home: () => this.seek(0),
      end: () => this.seek(this.player?.length || 0),
      arrowup: () => this.changeVolume(0.05),
      arrowdown: () => this.changeVolume(-0.05),
      m: () => this.toggleSound(),
    };
    if (!plain || !Object.hasOwn(actions, key)) return;
    event.preventDefault();
    actions[key]();
  }
}
