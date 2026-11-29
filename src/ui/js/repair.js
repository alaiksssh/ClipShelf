// Damaged clips: decoding them whole to find the damage, and repairing them. A repair hides the
// damaged pictures, encodes the readable rest again, and sends the original to the Recycle Bin.
import { h, icon, button, call } from './dom.js';
import { openDialog, dialogHead } from './dialogs.js';
import * as format from './format.js';
import { t } from './i18n.js';

let report = null;
window.bridge.onProgress((value, phase) => report?.(value, phase));

/** A bar with the clip being read, for both jobs. */
function progress(clips, step) {
  const bar = h('progress', { max: 1, value: 0 });
  const status = h('p', {}, t('storage.preparing'));
  report = (value, phase) => {
    bar.value = value;
    const i = Math.min(clips.length - 1, Math.floor(value * clips.length));
    status.textContent = t('storage.progress', {
      n: i + 1, count: clips.length, name: format.title(clips[i]), step: step(value, phase),
    });
  };
  return h('section', { class: 'storage-block' }, status, bar);
}

const list = (title, items) => items.length > 0 && h('div', { class: 'storage-skipped' },
  h('b', {}, title),
  ...items.map((item) => h('div', {}, h('span', { class: 'ellipsis' }, item.name), h('small', {}, item.reason || ''))));

/** Runs `method` with the ids of `clips` in a dialog that cannot be closed meanwhile. */
function runIn(dialog, body, actions, clips, method, step) {
  let running = true;
  dialog.addEventListener('cancel', (event) => {
    if (running) event.preventDefault();
  });
  body.replaceChildren(progress(clips, step));
  actions.replaceChildren(button({ label: t('storage.stop'), onClick: () => call('cancelExport') }));
  return call(method, clips.map((clip) => clip.id)).then((answer) => {
    running = false;
    report = null;
    actions.replaceChildren(button({ label: t('common.close'), class: 'primary', autofocus: true, onClick: () => dialog.close() }));
    return answer;
  });
}

/** Decodes the clips whole. Damaged ones get their mark, and can be repaired from the result. */
export async function openCheck(app, ids) {
  const clips = ids.map((id) => app.clip(id)).filter((clip) => clip && !clip.busy && !clip.broken);
  if (!clips.length) return;
  const length = clips.reduce((sum, clip) => sum + clip.duration, 0);
  const body = h('div', {}, h('p', {}, t('check.text', { count: clips.length, length: format.duration(length) })));
  const actions = h('div', { class: 'dialog-actions' });
  const dialog = openDialog(dialogHead({ title: t('check.title'), symbol: 'check' }), body, actions);
  dialog.classList.add('storage');
  const start = async () => {
    const { ok, value, error } = await runIn(dialog, body, actions, clips, 'checkClips',
      (value) => t('common.percent', { n: Math.round(value * 100) }));
    if (!ok) {
      body.replaceChildren(h('p', {}, error));
      return;
    }
    body.replaceChildren(h('section', { class: 'storage-block' },
      h('h3', {}, value.canceled ? t('check.stopped') : t('check.finished')),
      h('p', {}, value.damaged.length
        ? t('check.someDamaged', { count: value.damaged.length, fine: value.fine.length })
        : t('check.allFine', { count: value.fine.length })),
      list(t('check.damagedList'), value.damaged),
      list(t('check.notRead'), value.skipped)));
    if (value.damaged.length) {
      actions.prepend(button({
        icon: 'wrench',
        label: t('repair.go'),
        onClick: () => {
          dialog.close();
          openRepair(app, value.damaged.map((item) => item.id));
        },
      }));
    }
  };
  actions.append(
    button({ label: t('common.cancel'), onClick: () => dialog.close() }),
    button({ icon: 'check', label: t('check.go'), class: 'primary', autofocus: true, onClick: start }),
  );
}

/** Asks first: the repaired clip loses the damaged pictures, and the original goes to the bin. */
export function openRepair(app, ids) {
  const clips = ids.map((id) => app.clip(id)).filter((clip) => clip && clip.damaged && !clip.busy && !clip.broken);
  if (!clips.length) return;
  const size = clips.reduce((sum, clip) => sum + clip.size, 0);
  const body = h('div', {},
    h('p', {}, t('repair.text', { count: clips.length })),
    h('div', { class: 'notice' }, icon('trash'),
      h('span', {}, h('b', {}, t('repair.bin')), t('repair.binText', { size: format.bytes(size) }))));
  const actions = h('div', { class: 'dialog-actions' });
  const dialog = openDialog(dialogHead({ title: t('repair.title'), symbol: 'wrench' }), body, actions);
  dialog.classList.add('storage');
  const start = async () => {
    const { ok, value, error } = await runIn(dialog, body, actions, clips, 'repairClips',
      (value, phase) => (phase === 'check' ? t('storage.checking') : t('common.percent', { n: Math.round(value * 100) })));
    if (!ok) {
      body.replaceChildren(h('p', {}, error));
      return;
    }
    const left = value.done.filter((item) => !item.trashed);
    body.replaceChildren(h('section', { class: 'storage-block' },
      h('h3', {}, value.canceled ? t('repair.stopped') : t('repair.finished')),
      h('p', {}, value.done.length ? t('repair.result', { count: value.done.length }) : t('repair.none')),
      value.done.length > left.length && h('div', { class: 'notice' }, icon('trash'),
        h('span', {}, h('b', {}, t('storage.binned')), t('repair.binnedText'))),
      left.length > 0 && h('div', { class: 'notice warn' }, icon('trash'),
        h('span', {}, h('b', {}, t('storage.aside')), left.map((item) => item.aside).join('\n'))),
      list(t('storage.kept'), value.skipped)));
  };
  actions.append(
    button({ label: t('common.cancel'), autofocus: true, onClick: () => dialog.close() }),
    button({ icon: 'wrench', label: t('repair.go'), class: 'primary', onClick: start }),
  );
}
