// The player of the page, as that of the app: the clip with the controls of the app (play, 5 s back and
// forward, the time, a seek bar with the kills, deaths and marks of the clip, the volume, the speed,
// full screen) and the next clip counted down at the end. The list of its moments jumps to one. On a
// phone it fills the screen; on a wide screen it opens in a frame over the clips (phone.css), and full
// screen on request.
//
// Safari reads only some files as they are (remote.js gives `play`): an MKV of OBS gets a quick copy
// made on the PC, the picture only copied; a file Safari still refuses gets one encoded again.
import { t, h, icon, button, act, api, pushLayer, closeLast, shown, openSheet, row, duration, desk } from './kit.js';
import { countMoments, colorOf } from '../../shared/moments.mjs';
import { nextClip } from '../../shared/playback.mjs';

const CLOSE_SWIPE = 110; // Pixels down before a swipe closes the player.
const NEXT_MODE = { direct: 'remux', remux: 'encode', encode: null };
const MOMENT_ICONS = { kill: 'crosshair', death: 'skull', mark: 'flag' };
const CONTROLS_DELAY = 2500; // Milliseconds without a move before the bars hide over a playing clip.
const SKIP = 5; // Seconds, with the arrows and the buttons.
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const NEXT_DELAY = 5; // Seconds shown before the next clip plays by itself.
const BEFORE_MOMENT = 2; // Seconds played before a moment jumped to, to see it come.

export class Viewer {
  constructor(app, organizer) {
    this.app = app;
    this.organizer = organizer;
    this.clip = null;
    this.order = [];
    this.mode = null; // How the clip shown is read: 'direct', or the kind of copy.
    this.waiting = false;
    this.closeLayer = null;

    this.video = h('video', { class: 'viewer-media viewer-video', playsinline: true, preload: 'metadata', onError: () => this.failed() });
    this.messageText = h('p', {});
    this.cancel = button({ label: t('common.cancel'), onClick: () => this.stopWaiting() });
    this.message = h('div', { class: 'viewer-message', hidden: true }, this.messageText, this.cancel);

    this.upNextTitle = h('b', {});
    this.upNextCount = h('small', {});
    this.upNext = h('div', { class: 'viewer-upnext', hidden: true },
      h('small', {}, t('viewer.upNext')), this.upNextTitle, this.upNextCount,
      h('div', {},
        button({ label: t('viewer.playNow'), class: 'primary small', onClick: () => this.playNext() }),
        button({ label: t('common.cancel'), class: 'ghost small', onClick: () => this.cancelNext() })));

    this.title = h('h2', {});
    this.counter = h('small', {});
    this.badges = h('div', { class: 'viewer-badges' });
    this.favorite = button({ icon: 'heart', title: t('lib.favorite'), class: 'ghost', onClick: () => this.organizer.favorite([this.clip.id]) });
    this.moments = button({ icon: 'crosshair', title: t('info.moments'), class: 'ghost', onClick: () => this.openMoments() });
    this.top = h('header', { class: 'viewer-top' },
      h('div', { class: 'viewer-name' }, this.title, this.counter, this.badges),
      h('div', { class: 'viewer-actions' },
        this.favorite,
        this.moments,
        button({ icon: 'category', title: t('info.category'), class: 'ghost', onClick: () => this.organizer.category([this.clip.id]) }),
        button({ icon: 'tag', title: t('lib.tags'), class: 'ghost', onClick: () => this.organizer.tags([this.clip.id]) }),
        button({ icon: 'game', title: t('phone.game'), class: 'ghost', onClick: () => this.organizer.game([this.clip.id]) }),
        button({ icon: 'more', title: t('phone.more'), class: 'ghost', onClick: () => this.organizer.more([this.clip.id], { onGone: () => this.gone() }) }),
        button({ icon: 'close', title: t('common.close'), class: 'ghost', onClick: () => this.closeLayer?.() })));
    this.previous = h('button', { type: 'button', class: 'viewer-side previous', title: t('phone.previous'), 'aria-label': t('phone.previous'), onClick: () => this.step(-1) }, icon('back'));
    this.next = h('button', { type: 'button', class: 'viewer-side next', title: t('phone.next'), 'aria-label': t('phone.next'), onClick: () => this.step(1) }, icon('next'));

    // The controls of the app.
    this.play = h('button', { type: 'button', class: 'play', 'aria-label': t('phone.play'), onClick: () => this.toggle() }, icon('play'));
    const skip = (seconds, name) => {
      const label = seconds > 0 ? t('viewer.forward', { n: SKIP }) : t('viewer.back', { n: SKIP });
      return h('button', { type: 'button', class: 'btn ghost skip', title: label, 'aria-label': label, onClick: () => this.skip(seconds) },
        icon(name), h('span', {}, `${seconds > 0 ? '+' : '−'}${Math.abs(seconds)}`));
    };
    this.time = h('span', { class: 'video-time' });
    this.fill = h('span', { class: 'seek-fill' });
    this.knob = h('span', { class: 'seek-knob' });
    this.marksBar = h('span', {});
    this.seek = h('div', { class: 'seek', role: 'slider', 'aria-label': t('phone.seek'), tabindex: -1 }, this.fill, this.marksBar, this.knob);
    this.mute = button({ icon: 'volume', title: t('editor.mute'), class: 'ghost', onClick: () => this.setMuted(!this.video.muted) });
    this.volume = h('input', {
      class: 'volume', type: 'range', min: '0', max: '1', step: '0.05', 'aria-label': t('phone.volume'),
      onInput: (event) => {
        this.video.volume = Number(event.target.value);
        this.setMuted(this.video.volume === 0);
        store('volume', this.video.volume);
      },
    });
    this.speed = button({ label: '1×', title: t('phone.speed'), class: 'ghost speed', onClick: () => this.changeSpeed(1, true) });
    this.fullButton = button({ icon: 'cornersOut', title: t('viewer.fullScreen'), class: 'ghost', onClick: () => this.toggleFull() });
    this.controls = h('div', { class: 'viewer-controls' },
      this.seek,
      h('div', { class: 'video-transport' }, skip(-SKIP, 'rewind'), this.play, skip(SKIP, 'forward')),
      this.time,
      h('div', { class: 'viewer-modes' },
        h('div', { class: 'viewer-sound' }, this.mute, this.volume),
        this.speed,
        this.fullButton));

    this.stage = h('div', { class: 'viewer-stage' },
      this.video, this.message, this.upNext, this.top, this.previous, this.next, this.controls);
    this.root = h('div', {
      class: 'viewer',
      hidden: true,
      role: 'dialog',
      'aria-modal': 'true',
      // On a wide screen, a click beside the frame closes the player, as in the app.
      onClick: (event) => event.target === this.root && this.closeLayer?.(),
    }, this.stage);
    document.body.append(this.root);

    const saved = Number(remember('volume', 1));
    this.video.volume = Number.isFinite(saved) ? Math.min(1, Math.max(0, saved)) : 1;
    this.volume.value = String(this.video.volume);
    this.wireVideo();
    this.wireSeek();
    this.wireTouch();
    // The bars show while the pointer moves, and hide after a while over a playing clip.
    this.stage.addEventListener('pointermove', (event) => event.pointerType === 'mouse' && this.wake());
    this.stage.addEventListener('pointerleave', () => desk && !this.video.paused && this.sleep());
    document.addEventListener('fullscreenchange', () => this.paintFull());
    document.addEventListener('webkitfullscreenchange', () => this.paintFull());
  }

  get on() {
    return Boolean(this.clip);
  }

  wireVideo() {
    const { video } = this;
    video.addEventListener('loadedmetadata', () => {
      if (this.startAt > 0 && this.startAt < video.duration) video.currentTime = this.startAt;
      this.startAt = null;
      this.paintTime();
      this.paintMarks();
    });
    video.addEventListener('timeupdate', () => this.paintTime());
    video.addEventListener('play', () => {
      this.paintPlay();
      this.wake();
    });
    video.addEventListener('pause', () => {
      this.paintPlay();
      this.wake(true);
    });
    video.addEventListener('ended', () => this.offerNext());
    video.addEventListener('volumechange', () => this.paintSound());
    video.addEventListener('ratechange', () => {
      this.speed.querySelector('span').textContent = `${video.playbackRate}×`;
    });
    // A click on the picture plays or pauses, as in the app; on a phone a tap shows or hides the bars.
    video.addEventListener('click', () => {
      if (desk) this.toggle();
      else if (this.stage.classList.contains('awake')) this.sleep();
      else this.wake();
    });
    video.addEventListener('dblclick', () => desk && this.toggleFull());
  }

  /** The seek bar: a click or a drag goes there; a click on a moment goes a little before it. */
  wireSeek() {
    const timeAt = (event) => {
      const box = this.seek.getBoundingClientRect();
      return Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * this.length();
    };
    let dragging = false;
    this.seek.addEventListener('pointerdown', (event) => {
      if (!this.length()) return;
      const mark = event.target.closest('.seek-mark');
      if (mark) {
        this.goTo(Number(mark.dataset.time));
        return;
      }
      dragging = true;
      this.seek.setPointerCapture(event.pointerId);
      this.video.currentTime = timeAt(event);
      this.paintTime();
    });
    this.seek.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      this.video.currentTime = timeAt(event);
      this.paintTime();
    });
    const stop = () => {
      dragging = false;
    };
    this.seek.addEventListener('pointerup', stop);
    this.seek.addEventListener('pointercancel', stop);
    this.seek.addEventListener('lostpointercapture', stop);
  }

  // A swipe down closes the player; the clip follows the finger meanwhile, so the gesture can be seen and
  // given up by going back up. Not across: the seek bar is dragged across.
  wireTouch() {
    let start = null;
    let downward = null; // Decided on the first moves: true down, false across, null not yet.
    const settle = () => {
      this.root.style.removeProperty('transform');
      this.root.style.removeProperty('opacity');
      this.root.classList.remove('dragging');
    };
    this.stage.addEventListener('touchstart', (event) => {
      const inside = event.target.closest('.viewer-controls, .viewer-top, .viewer-upnext');
      start = event.touches.length === 1 && !inside ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
      downward = null;
    }, { passive: true });
    this.stage.addEventListener('touchmove', (event) => {
      if (!start) return;
      if (event.touches.length !== 1) {
        // A second finger means a pinch: no swipe at all.
        start = null;
        settle();
        return;
      }
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (downward === null && Math.hypot(dx, dy) > 12) downward = dy > 0 && dy > Math.abs(dx) * 1.5;
      if (!downward) return;
      const pulled = Math.max(0, dy);
      this.root.classList.add('dragging');
      this.root.style.transform = `translateY(${pulled}px)`;
      this.root.style.opacity = String(Math.max(0.35, 1 - pulled / 500));
    }, { passive: true });
    this.stage.addEventListener('touchcancel', () => {
      start = null;
      settle();
    });
    this.stage.addEventListener('touchend', (event) => {
      if (!start) return;
      const dy = event.changedTouches[0].clientY - start.y;
      const wasDownward = downward;
      start = null;
      downward = null;
      settle();
      if (wasDownward && dy > CLOSE_SWIPE) this.closeLayer?.();
    });
  }

  open(id, order) {
    this.order = order;
    if (!this.closeLayer) {
      this.root.hidden = false;
      document.body.classList.add('viewing');
      this.closeLayer = pushLayer(() => this.hide());
    }
    this.show(id);
  }

  show(id) {
    const clip = this.app.clip(id);
    if (!clip) return;
    if (this.waiting && this.clip) api('cancelCopy', { id: this.clip.id });
    this.cancelNext();
    this.clip = clip;
    this.waiting = false;
    this.message.hidden = true;
    this.shownMarks = null;
    this.startAt = null;
    if (clip.play === 'direct') {
      this.mode = 'direct';
      this.load(`media/${clip.id}?${clip.key}`);
    } else {
      this.prepare(clip.play || 'encode');
    }
    // Opened, it is no longer new.
    if (clip.isNew) api('update', { ids: [clip.id], patch: { seen: true } });
    this.paint();
    this.wake(true);
  }

  paint() {
    const { clip } = this;
    if (!clip) return;
    const at = this.order.indexOf(clip.id);
    this.title.textContent = clip.title || clip.name;
    this.counter.textContent = at >= 0 ? `${at + 1} / ${this.order.length}` : '';
    this.previous.disabled = at <= 0;
    this.next.disabled = at < 0 || at >= this.order.length - 1;
    this.favorite.replaceChildren(icon(clip.favorite ? 'heartOn' : 'heart'));
    this.favorite.classList.toggle('liked', clip.favorite);
    this.moments.disabled = !clip.moments.length;
    const counts = countMoments(clip.moments, clip.rounds);
    this.badges.replaceChildren(...shown(
      clip.game && h('span', { class: 'chip' }, icon('game'), clip.game),
      !clip.hideTallies && counts.kill > 0 && h('span', { class: 'chip' }, icon('crosshair'), t('info.kills', { count: counts.kill })),
      !clip.hideTallies && counts.death > 0 && h('span', { class: 'chip' }, icon('skull'), t('info.deaths', { count: counts.death })),
      clip.category && h('span', { class: 'chip' }, icon('category'), clip.category),
      ...clip.tags.map((tag) => h('span', { class: 'chip' }, `#${tag}`)),
    ));
    this.paintMarks();
  }

  momentLabel(moment) {
    const label = { kill: t('phone.kill'), death: t('phone.death'), mark: t('phone.mark') };
    return moment.name || label[moment.kind] || moment.kind;
  }

  /** The kills, deaths and marks of the clip: a tap plays from a little before. */
  openMoments() {
    const { clip } = this;
    if (!clip?.moments.length) return;
    const sheet = openSheet({ title: t('info.moments') });
    sheet.body.append(...[...clip.moments].sort((a, b) => a.time - b.time).map((moment) => row({
      icon: MOMENT_ICONS[moment.kind] || 'flag',
      label: this.momentLabel(moment),
      detail: duration(moment.time),
      onClick: () => {
        sheet.close();
        this.goTo(moment.time);
      },
    })));
  }

  /** Plays from a little before a moment. The player may not have the file yet: the time waits for it. */
  goTo(time) {
    const at = Math.max(0, time - BEFORE_MOMENT);
    if (this.video.readyState >= 1) this.video.currentTime = at;
    else this.startAt = at;
    this.video.play().catch(() => {});
  }

  /** The state changed on the PC or here: the clip shown may have new details, a new id, or be gone. */
  update() {
    if (!this.clip) return;
    this.order = this.order.filter((id) => this.app.clip(id));
    const fresh = this.app.clip(this.clip.id);
    if (!fresh) {
      this.gone();
      return;
    }
    this.clip = fresh;
    this.paint();
  }

  /** The clip shown left (Recycle Bin, renamed): the next one, or back to the clips. */
  gone() {
    const at = this.order.indexOf(this.clip?.id);
    const order = this.order.filter((id) => id !== this.clip?.id && this.app.clip(id));
    this.order = order;
    if (!order.length) {
      this.closeLayer?.();
      return;
    }
    this.show(order[Math.min(Math.max(0, at), order.length - 1)]);
  }

  step(delta) {
    const at = this.order.indexOf(this.clip?.id);
    const id = this.order[at + delta];
    if (id) this.show(id);
  }

  load(src) {
    this.video.src = src;
    this.video.play().catch(() => this.paintPlay()); // The phone may want a tap first.
  }

  /** A copy the browser can read, made on the PC once and then kept a few days. */
  async prepare(mode) {
    const { clip } = this;
    this.stopVideo();
    this.mode = mode;
    this.waiting = true;
    // The state is read again meanwhile (the clip is no longer new, a change on the PC), which gives
    // the clip a new object: what tells this copy is still wanted is this ticket, and the same clip
    // still on screen.
    this.ticket = (this.ticket || 0) + 1;
    const ticket = this.ticket;
    this.showMessage(t('phone.preparing', { n: 0 }), true);
    const { ok } = await act('phoneCopy', { id: clip.id, mode });
    if (ticket !== this.ticket || this.clip?.id !== clip.id || !this.waiting) return;
    this.waiting = false;
    if (!ok) {
      this.showMessage(t('phone.cannotPlay'));
      return;
    }
    this.message.hidden = true;
    this.load(`play/${clip.id}/${mode}?${clip.key}`);
  }

  /** The share of the copy made so far, sent by the PC. */
  progress({ id, share }) {
    if (this.waiting && this.clip?.id === id) this.messageText.textContent = t('phone.preparing', { n: Math.round(share * 100) });
  }

  stopWaiting() {
    if (!this.waiting) return;
    this.waiting = false;
    api('cancelCopy', { id: this.clip.id });
    this.showMessage(t('phone.canceled'));
  }

  /** The browser refused the file: the next kind of copy, until the slow one; then it gives up. */
  failed() {
    if (!this.clip || !this.video.getAttribute('src')) return;
    const next = NEXT_MODE[this.mode];
    if (next) this.prepare(next);
    else this.showMessage(t('phone.cannotPlay'));
  }

  showMessage(text, cancellable = false) {
    this.messageText.textContent = text;
    this.cancel.hidden = !cancellable;
    this.message.hidden = false;
  }

  stopVideo() {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  // ---- The controls ----

  length() {
    return Number.isFinite(this.video.duration) && this.video.duration > 0 ? this.video.duration : this.clip?.duration || 0;
  }

  toggle() {
    if (this.video.paused) this.video.play().catch(() => {});
    else this.video.pause();
  }

  skip(seconds) {
    if (!this.length()) return;
    this.video.currentTime = Math.min(this.length(), Math.max(0, this.video.currentTime + seconds));
    this.paintTime();
    this.wake();
  }

  setMuted(on) {
    this.video.muted = on;
    if (!on && this.video.volume === 0) this.video.volume = 0.5;
    this.paintSound();
  }

  /** One speed slower or faster; the button goes round them all. */
  changeSpeed(delta, round = false) {
    const at = Math.max(0, SPEEDS.indexOf(this.video.playbackRate));
    const next = at + delta;
    this.video.playbackRate = round ? SPEEDS[next % SPEEDS.length] : SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, next))];
  }

  /** Full screen: the whole frame on a PC; on an iPhone only its own player can. */
  toggleFull() {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
      return;
    }
    const ask = this.root.requestFullscreen || this.root.webkitRequestFullscreen;
    if (ask) ask.call(this.root)?.catch?.(() => {});
    else this.video.webkitEnterFullscreen?.();
  }

  paintFull() {
    const full = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    this.root.classList.toggle('full', full);
    this.fullButton.replaceChildren(icon(full ? 'cornersIn' : 'cornersOut'));
  }

  paintPlay() {
    const paused = this.video.paused;
    this.play.replaceChildren(icon(paused ? 'play' : 'pause'));
    this.play.title = paused ? t('phone.play') : t('viewer.pause');
    this.play.setAttribute('aria-label', this.play.title);
  }

  paintSound() {
    const silent = this.video.muted || this.video.volume === 0;
    this.mute.replaceChildren(icon(silent ? 'muted' : 'volume'));
    this.mute.title = silent ? t('phone.unmute') : t('editor.mute');
    this.volume.value = String(this.video.muted ? 0 : this.video.volume);
  }

  paintTime() {
    const length = this.length();
    const time = Math.min(length, this.video.currentTime || 0);
    const share = length ? `${(time / length) * 100}%` : '0%';
    this.fill.style.width = share;
    this.knob.style.left = share;
    this.time.textContent = `${duration(time)} / ${duration(length)}`;
  }

  /** The kills, deaths and marks on the seek bar, in their colours, as in the app. */
  paintMarks() {
    const length = this.length();
    const moments = length ? [...(this.clip.moments || [])].filter((moment) => moment.time <= length) : [];
    const key = JSON.stringify([length, moments]);
    if (key === this.shownMarks) return;
    this.shownMarks = key;
    this.marksBar.replaceChildren(...moments.map((moment) => h('span', {
      class: 'seek-mark',
      'data-time': String(moment.time),
      style: { left: `${(moment.time / length) * 100}%`, '--tint': `var(--${colorOf(moment)})` },
      title: `${this.momentLabel(moment)} · ${duration(moment.time)}`,
    })));
  }

  // ---- The next clip, at the end ----

  offerNext() {
    const at = this.order.indexOf(this.clip?.id);
    const id = nextClip(this.order, at, (other) => {
      const clip = this.app.clip(other);
      return Boolean(clip?.key) && !clip.busy && !clip.broken && Boolean(clip.play);
    });
    if (!id) return;
    let left = NEXT_DELAY;
    this.nextId = id;
    this.upNextTitle.textContent = this.app.clip(id).title || this.app.clip(id).name;
    this.upNextCount.textContent = t('viewer.upNextIn', { n: left });
    this.upNext.hidden = false;
    this.nextTimer = setInterval(() => {
      left -= 1;
      if (left > 0) this.upNextCount.textContent = t('viewer.upNextIn', { n: left });
      else this.playNext();
    }, 1000);
  }

  playNext() {
    const id = this.nextId;
    this.cancelNext();
    if (id && this.app.clip(id)) this.show(id);
  }

  cancelNext() {
    clearInterval(this.nextTimer);
    this.nextTimer = null;
    this.nextId = null;
    this.upNext.hidden = true;
  }

  // ---- The bars ----

  wake(stay = false) {
    this.stage.classList.add('awake');
    clearTimeout(this.sleepTimer);
    if (stay || this.video.paused) return;
    this.sleepTimer = setTimeout(() => this.sleep(), CONTROLS_DELAY);
  }

  sleep() {
    clearTimeout(this.sleepTimer);
    if (this.video.paused) return;
    this.stage.classList.remove('awake');
  }

  /** The keys of the app's player, with a keyboard. */
  key(event) {
    if (event.target.closest?.('input, textarea, select') && event.target !== this.volume) return;
    // A sheet or a menu over the player: Escape closes it, and the other keys are its own.
    if (document.querySelector('.sheet-layer, .menu-layer')) {
      if (event.key === 'Escape') closeLast();
      return;
    }
    const keys = {
      Escape: () => {
        if (document.fullscreenElement) this.toggleFull();
        else this.closeLayer?.();
      },
      ' ': () => this.toggle(),
      k: () => this.toggle(),
      f: () => this.organizer.favorite([this.clip.id]),
      F11: () => this.toggleFull(),
      m: () => this.setMuted(!this.video.muted),
      '<': () => this.changeSpeed(-1),
      '>': () => this.changeSpeed(1),
      ArrowLeft: () => (event.shiftKey ? this.step(-1) : this.skip(-SKIP)),
      ArrowRight: () => (event.shiftKey ? this.step(1) : this.skip(SKIP)),
      PageUp: () => this.step(-1),
      PageDown: () => this.step(1),
      Home: () => this.skip(-this.length()),
      End: () => this.skip(this.length()),
    };
    const run = keys[event.key] || keys[event.key.toLowerCase()];
    if (!run) return;
    event.preventDefault();
    run();
  }

  /** Closed by the back button, Escape, the cross, or because nothing is left to show. */
  hide() {
    if (this.waiting && this.clip) api('cancelCopy', { id: this.clip.id });
    this.waiting = false;
    this.cancelNext();
    clearTimeout(this.sleepTimer);
    this.stopVideo();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const last = this.clip?.id;
    this.clip = null;
    this.closeLayer = null;
    this.root.hidden = true;
    document.body.classList.remove('viewing');
    this.app.closedViewer(last);
  }
}

// The volume chosen is kept on this device.
function remember(name, fallback) {
  try {
    return localStorage.getItem(`clipshelf.${name}`) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(name, value) {
  try {
    localStorage.setItem(`clipshelf.${name}`, String(value));
  } catch {
    // Private browsing: the choice lasts this visit only.
  }
}
