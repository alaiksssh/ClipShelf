// One clip over the whole screen of the phone, in the phone's own player. The arrows go through the
// clips of the grid it was opened from; a swipe down closes it. The bar at the bottom sorts the clip
// without leaving it, and lists its kills, deaths and marks to jump to.
//
// Safari reads only some files as they are (remote.js gives `play`): an MKV of OBS gets a quick copy
// made on the PC, the picture only copied; a file Safari still refuses gets one encoded again.
import { t, h, icon, button, act, api, pushLayer, shown, openSheet, row, duration } from './kit.js';
import { countMoments } from '../../shared/moments.mjs';

const CLOSE_SWIPE = 110; // Pixels down before a swipe closes the viewer.
const NEXT_MODE = { direct: 'remux', remux: 'encode', encode: null };
const MOMENT_ICONS = { kill: 'crosshair', death: 'skull', mark: 'flag' };

export class Viewer {
  constructor(app, organizer) {
    this.app = app;
    this.organizer = organizer;
    this.clip = null;
    this.order = [];
    this.mode = null; // How the clip shown is read: 'direct', or the kind of copy.
    this.waiting = false;
    this.closeLayer = null;

    this.video = h('video', {
      class: 'viewer-video', controls: true, playsinline: true, preload: 'metadata', onError: () => this.failed(),
    });
    this.messageText = h('p', {});
    this.cancel = button({ label: t('common.cancel'), onClick: () => this.stopWaiting() });
    this.message = h('div', { class: 'viewer-message', hidden: true }, this.messageText, this.cancel);
    this.stage = h('div', { class: 'viewer-stage' }, this.video, this.message);
    this.title = h('h2', {});
    this.counter = h('small', {});
    this.previous = button({ icon: 'back', title: t('phone.previous'), class: 'ghost', onClick: () => this.step(-1) });
    this.next = button({ icon: 'next', title: t('phone.next'), class: 'ghost', onClick: () => this.step(1) });
    this.favorite = button({ icon: 'heart', title: t('lib.favorites'), class: 'ghost', onClick: () => this.organizer.favorite([this.clip.id]) });
    this.moments = button({ icon: 'crosshair', title: t('info.moments'), class: 'ghost', onClick: () => this.openMoments() });
    this.badges = h('div', { class: 'viewer-badges' });

    this.root = h('div', { class: 'viewer', hidden: true },
      h('header', { class: 'viewer-top' },
        button({ icon: 'close', title: t('common.close'), class: 'ghost', onClick: () => this.closeLayer?.() }),
        h('div', { class: 'viewer-titles' }, this.title, this.counter),
        this.previous, this.next),
      this.stage,
      h('footer', { class: 'viewer-bar' },
        this.badges,
        h('div', { class: 'viewer-actions' },
          this.favorite,
          this.moments,
          button({ icon: 'category', title: t('info.category'), class: 'ghost', onClick: () => this.organizer.category([this.clip.id]) }),
          button({ icon: 'tag', title: t('lib.tags'), class: 'ghost', onClick: () => this.organizer.tags([this.clip.id]) }),
          button({ icon: 'game', title: t('phone.game'), class: 'ghost', onClick: () => this.organizer.game([this.clip.id]) }),
          button({ icon: 'more', title: t('phone.more'), class: 'ghost', onClick: () => this.organizer.more([this.clip.id], { onGone: () => this.gone() }) }))));
    document.body.append(this.root);

    // A swipe down closes the viewer; the clip follows the finger meanwhile, so the gesture can be
    // seen and given up by going back up. Not across: the timeline of the player is dragged across.
    let start = null;
    let downward = null; // Decided on the first moves: true down, false across, null not yet.
    const settle = () => {
      this.root.style.removeProperty('transform');
      this.root.style.removeProperty('opacity');
      this.root.classList.remove('dragging');
    };
    this.stage.addEventListener('touchstart', (event) => {
      start = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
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

  get on() {
    return Boolean(this.clip);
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
    this.clip = clip;
    this.waiting = false;
    this.message.hidden = true;
    if (clip.play === 'direct') {
      this.mode = 'direct';
      this.load(`media/${clip.id}?${clip.key}`);
    } else {
      this.prepare(clip.play || 'encode');
    }
    // Opened, it is no longer new.
    if (clip.isNew) api('update', { ids: [clip.id], patch: { seen: true } });
    this.paint();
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
  }

  /** The kills, deaths and marks of the clip: a tap plays from a little before. */
  openMoments() {
    const { clip } = this;
    if (!clip?.moments.length) return;
    const sheet = openSheet({ title: t('info.moments') });
    const label = { kill: t('phone.kill'), death: t('phone.death'), mark: t('phone.mark') };
    sheet.body.append(...[...clip.moments].sort((a, b) => a.time - b.time).map((moment) => row({
      icon: MOMENT_ICONS[moment.kind] || 'flag',
      label: moment.name || label[moment.kind] || moment.kind,
      detail: duration(moment.time),
      onClick: () => {
        sheet.close();
        // The phone's player may not have the file yet: the time is set once it can seek.
        const seek = () => {
          this.video.currentTime = Math.max(0, moment.time - 2);
          this.video.play().catch(() => {});
        };
        if (this.video.readyState >= 1) seek();
        else this.video.addEventListener('loadedmetadata', seek, { once: true });
      },
    })));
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

  /** The clip shown left (Recycle Bin, renamed): the next one, or back to the grid. */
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
    this.video.play().catch(() => {}); // The phone may want a tap first.
  }

  /** A copy the phone can read, made on the PC once and then kept a few days. */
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

  /** The phone refused the file: the next kind of copy, until the slow one; then it gives up. */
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

  /** Closed by the back button, the cross, or because nothing is left to show. */
  hide() {
    if (this.waiting && this.clip) api('cancelCopy', { id: this.clip.id });
    this.waiting = false;
    this.stopVideo();
    const last = this.clip?.id;
    this.clip = null;
    this.closeLayer = null;
    this.root.hidden = true;
    document.body.classList.remove('viewing');
    this.app.closedViewer(last);
  }
}
