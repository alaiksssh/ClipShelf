// The music lane of the timeline: audio files laid under the tracks of the clip. A block moves when
// dragged, its edges choose the part of the file heard, and its menu sets the volume or removes it.
// Blocks snap to the playhead, the start and the end of the montage.
import { h, icon, button, call, toast } from './dom.js';
import { showMenu } from './menu.js';
import * as format from './format.js';
import { MAX_MUSIC, moveMusic, musicEnd, musicLength, nextMusicId } from '/shared/music.mjs';
import { totalLength } from '/shared/pieces.mjs';
import { t } from './i18n.js';

const EDGE = 7; // Pixels of a block that pull its edge.
const SNAP = 8; // Pixels.
const VOLUMES = [1.5, 1, 0.75, 0.5, 0.25];

export class MusicLane {
  constructor(timeline) {
    this.timeline = timeline;
    this.editor = timeline.editor;
    this.blocks = new Map();
    this.shown = '';
    this.lane = h('div', {
      class: 'lane music-lane',
      onContextmenu: (event) => {
        event.preventDefault();
        showMenu({
          x: event.clientX,
          y: event.clientY,
          items: [{ icon: 'plus', label: t('music.addHere'), run: () => this.add(this.timeline.timeAt(event.clientX)) }],
        });
      },
      onDblclick: (event) => {
        if (event.target === this.lane) this.add(this.timeline.timeAt(event.clientX));
      },
    });
    this.row = h('div', { class: 'row music' },
      h('div', { class: 'row-head' },
        h('div', { class: 'track-title' }, icon('music'), h('b', {}, t('music.track'))),
        button({ icon: 'plus', title: t('music.add'), class: 'ghost small add-music', onClick: () => this.add(this.editor.player.time) })),
      this.lane);
  }

  get music() {
    return this.editor.edit.music || [];
  }

  /** Asks for files and lays them one after the other from `time`. */
  async add(time) {
    if (this.music.length >= MAX_MUSIC) {
      toast(t('music.full', { n: MAX_MUSIC }), 'error');
      return;
    }
    const { ok, value, error } = await call('addMusic');
    if (!ok) {
      toast(error, 'error');
      return;
    }
    if (!value.length || !this.editor.clip) return;
    const music = [...this.music];
    let at = Math.max(0, time);
    for (const file of value.slice(0, MAX_MUSIC - music.length)) {
      music.push({ id: nextMusicId(music), ...file, at, from: 0, to: file.duration, volume: 1 });
      at += file.duration;
    }
    this.editor.change({ music });
  }

  set(id, patch, options) {
    const music = this.music.map((item) => (item.id === id ? { ...item, ...patch } : item));
    this.editor.change({ music }, options);
  }

  remove(id) {
    this.editor.change({ music: this.music.filter((item) => item.id !== id) });
  }

  menu(item, place) {
    showMenu({
      ...place,
      title: item.name || t('music.track'),
      items: [
        { icon: 'start', label: t('music.toPlayhead'), run: () => this.set(item.id, { at: this.editor.player.time }) },
        '-',
        ...VOLUMES.map((volume) => ({
          icon: 'volume',
          label: t('common.percent', { n: Math.round(volume * 100) }),
          checked: Math.abs(item.volume - volume) < 1e-3,
          run: () => this.set(item.id, { volume }),
        })),
        {
          icon: 'muted',
          label: t('music.silent'),
          checked: item.volume === 0,
          run: () => this.set(item.id, { volume: 0 }),
        },
        '-',
        { icon: 'trash', label: t('music.remove'), danger: true, run: () => this.remove(item.id) },
      ],
    });
  }

  /** Blocks are built again only when an item changes; their place follows the zoom in `place`. */
  update() {
    // While a block is dragged it stays the element the pointer holds; only its place changes.
    if (this.dragging) return;
    const shown = JSON.stringify(this.music);
    if (shown === this.shown) return;
    this.shown = shown;
    this.blocks = new Map(this.music.map((item) => [item.id, this.block(item)]));
    this.lane.replaceChildren(...this.blocks.values());
  }

  block(item) {
    const label = h('span', { class: 'music-name' }, icon('music'), h('span', {}, item.name || t('music.track')));
    const detail = h('small', {}, [format.duration(musicLength(item), 1), item.volume !== 1 ? t('common.percent', { n: Math.round(item.volume * 100) }) : '']
      .filter(Boolean).join(' · '));
    return h('div', {
      class: `music-block ${item.volume === 0 ? 'silent' : ''}`,
      'data-music': String(item.id),
      title: `${item.name}\n${t('music.blockTip')}`,
      onPointerdown: (event) => this.drag(event, item.id),
      onPointermove: (event) => {
        if (!this.dragging) event.currentTarget.style.cursor = this.edgeAt(event) ? 'ew-resize' : 'grab';
      },
      onContextmenu: (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.menu(item, { x: event.clientX, y: event.clientY });
      },
      onDblclick: (event) => event.stopPropagation(),
    }, label, detail);
  }

  edgeAt(event) {
    const box = event.currentTarget.getBoundingClientRect();
    if (event.clientX - box.left < EDGE) return 'start';
    if (box.right - event.clientX < EDGE) return 'end';
    return null;
  }

  /** Moves a block, or pulls one of its edges, until the button is released. */
  drag(event, id) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    const edge = this.edgeAt(event);
    const start = event.clientX;
    const before = this.music.find((item) => item.id === id);
    const { scale } = this.timeline;
    const length = totalLength(this.editor.edit.pieces);
    target.setPointerCapture(event.pointerId);
    this.dragging = true;

    const snapped = (item) => {
      // The edge that moves, or the nearer edge of a moved block, sticks to what is close by.
      const marks = [0, this.editor.player.time, length];
      const edges = edge === 'start' ? [item.at] : edge === 'end' ? [musicEnd(item)] : [item.at, musicEnd(item)];
      for (const mark of marks) {
        for (const at of edges) {
          if (Math.abs(at - mark) * scale >= SNAP) continue;
          return moveMusic(item, mark - at, edge);
        }
      }
      return item;
    };
    const move = (moveEvent) => {
      const delta = (moveEvent.clientX - start) / scale;
      this.set(id, snapped(moveMusic(before, delta, edge)), { live: true });
    };
    const end = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      this.dragging = false;
      this.editor.commit();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  /** In pixels of the montage, like the moment chips. */
  place(scale, offset) {
    for (const item of this.music) {
      const block = this.blocks.get(item.id);
      if (!block) continue;
      block.style.left = `${item.at * scale + offset}px`;
      block.style.width = `${Math.max(4, musicLength(item) * scale)}px`;
    }
  }
}
