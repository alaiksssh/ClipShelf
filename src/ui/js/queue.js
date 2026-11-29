// Exporting several clips at once: each clip gives its whole montage, or an extract around each of
// its moments. The choices are those of the Export dialog, presets included.
import { h, icon, button, call, remember, store } from './dom.js';
import { openDialog, dialogHead } from './dialogs.js';
import { dropdown } from './menu.js';
import { exportChoices, jobLog } from './export.js';
import * as format from './format.js';
import { createEdit, loadEdit, outputEdit } from '/shared/edit.mjs';
import { AROUND, momentSpans, partName } from '/shared/queue.mjs';
import { t } from './i18n.js';

let report = null;
window.bridge.onProgress((value) => report?.(value));

// Written out, so that the check of the dictionaries sees each key.
const KINDS = { mark: 'queue.kind.mark', kill: 'queue.kind.kill', death: 'queue.kind.death' };

/** The montage a clip exports from the library: the saved one, else the clip with the tracks the editor would turn on. */
async function montageOf(clip) {
  if (clip.edit) return loadEdit(clip.edit, clip);
  const answer = await call('analysis', clip.id);
  return createEdit(clip, answer.ok ? answer.value : null);
}

export function openQueue(app, ids) {
  const clips = ids.map((id) => app.clip(id)).filter((clip) => clip && !clip.busy && !clip.broken);
  if (!clips.length) return;

  let what = remember('queueWhat', 'whole');
  const kinds = new Set(remember('queueKinds', ['mark']));
  const before = dropdown({
    title: t('queue.before'),
    value: remember('queueBefore', 10),
    options: AROUND.map((value) => ({ value, label: t('unit.seconds', { n: value }) })),
    onChange: () => count(),
  });
  const after = dropdown({
    title: t('queue.after'),
    value: remember('queueAfter', 10),
    options: AROUND.map((value) => ({ value, label: t('unit.seconds', { n: value }) })),
    onChange: () => count(),
  });
  const spansOf = (clip) => momentSpans(clip.moments, {
    kinds: [...kinds], before: before.value, after: after.value, duration: clip.duration,
  });

  const total = h('p', { class: 'queue-total' });
  const count = () => {
    const files = what === 'whole' ? clips.length : clips.reduce((sum, clip) => sum + spansOf(clip).length, 0);
    total.textContent = t('queue.files', { count: files });
    go.disabled = files === 0;
    around.hidden = what !== 'moments';
  };

  const kindBoxes = Object.entries(KINDS).map(([kind, key]) => h('label', { class: 'queue-kind' },
    h('input', {
      type: 'checkbox',
      checked: kinds.has(kind),
      onChange: (event) => {
        if (event.target.checked) kinds.add(kind);
        else kinds.delete(kind);
        count();
      },
    }),
    t(key)));
  const around = h('div', { class: 'queue-around' },
    h('div', { class: 'queue-kinds' }, ...kindBoxes),
    h('div', { class: 'export-picture' },
      h('div', { class: 'stack' }, t('queue.before'), before),
      h('div', { class: 'stack' }, t('queue.after'), after)));

  const whatChoice = (id, symbol, name, text) => h('label', { class: 'choice', style: { '--tint': 'var(--accent)' } },
    h('input', {
      type: 'radio',
      name: 'queue-what',
      checked: what === id,
      onChange: () => {
        what = id;
        count();
      },
    }),
    icon(symbol), h('span', {}, h('b', {}, name), h('small', {}, text)));

  const choices = exportChoices({ canCopy: true, count: 0, app });
  const body = h('div', {},
    h('p', {}, t('queue.text', { count: clips.length })),
    whatChoice('whole', 'film', t('queue.whole'), t('queue.wholeText')),
    whatChoice('moments', 'flag', t('queue.moments'), t('queue.momentsText')),
    around,
    h('h3', { class: 'queue-heading' }, t('queue.how')),
    choices.body,
    total);
  const actions = h('div', { class: 'dialog-actions' });
  const dialog = openDialog(dialogHead({ title: t('queue.title'), symbol: 'queue' }), body, actions);
  dialog.classList.add('queue');
  const go = button({ icon: 'output', label: t('queue.go'), class: 'primary', onClick: () => start() });
  actions.append(button({ label: t('common.cancel'), onClick: () => dialog.close() }), go);
  count();

  let running = false;
  dialog.addEventListener('cancel', (event) => {
    if (running) event.preventDefault();
  });

  async function start() {
    running = true;
    choices.remember();
    store('queueWhat', what);
    store('queueKinds', [...kinds]);
    store('queueBefore', before.value);
    store('queueAfter', after.value);

    const bar = h('progress', { max: 1, value: 0 });
    const status = h('p', {}, t('queue.preparing'));
    const log = jobLog();
    body.replaceChildren(status, bar, log.list);
    let stopped = false;
    actions.replaceChildren(button({
      label: t('export.cancel'),
      onClick: () => {
        stopped = true;
        call('cancelExport');
      },
    }));

    // Each montage is read before the job starts: the main process exports what it is given.
    const items = [];
    for (const clip of clips) {
      if (stopped) break;
      const montage = await montageOf(clip);
      if (what === 'whole') items.push({ id: clip.id, edit: outputEdit(montage) });
      else {
        // Moments are times of the file: the extracts come from the clip as recorded, with the
        // tracks and volumes of its montage.
        const raw = { ...createEdit(clip, null), tracks: montage.tracks };
        for (const span of spansOf(clip)) {
          items.push({ id: clip.id, edit: outputEdit({ ...raw, zone: [span.start, span.end] }), part: partName(span.time) });
        }
      }
    }
    if (stopped) {
      running = false;
      dialog.close();
      return;
    }
    report = (value) => {
      bar.value = value;
      status.textContent = t('queue.progress', { percent: Math.round(value * 100), count: items.length });
    };
    const { ok, value, error } = await call('exportQueue', items, choices.value());
    running = false;
    report = null;
    log.end(ok && !value.skipped.length);
    if (ok && value.canceled && !value.done.length) {
      dialog.close();
      return;
    }
    const close = button({ label: t('common.close'), onClick: () => dialog.close() });
    if (!ok) {
      body.replaceChildren(h('p', {}, error), log.list);
      actions.replaceChildren(close);
      return;
    }
    const size = value.done.reduce((sum, item) => sum + item.size, 0);
    body.replaceChildren(h('section', { class: 'storage-block' },
      h('h3', {}, value.canceled ? t('queue.stopped') : t('queue.finished')),
      h('p', {}, value.done.length ? t('queue.result', { count: value.done.length, size: format.bytes(size), dir: value.dir }) : t('queue.none')),
      value.skipped.length > 0 && h('div', { class: 'storage-skipped' },
        h('b', {}, t('queue.failed')),
        ...value.skipped.map((item) => h('div', {}, h('span', { class: 'ellipsis' }, item.name), h('small', {}, item.reason))))),
    log.list);
    actions.replaceChildren(close, ...(value.done.length ? [button({
      icon: 'folder',
      label: t('queue.reveal'),
      class: 'primary',
      onClick: () => call('revealExportDir'),
    })] : []));
  }
}
