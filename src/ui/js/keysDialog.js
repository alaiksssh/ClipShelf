// "Personnaliser les raccourcis": each action with its key. A click on the key waits for the next
// one pressed; Escape leaves it as it was. A key taken by another action of the same place, or kept
// for good (arrows, Escape, Delete…), is refused with the reason.
import { h, button, call } from './dom.js';
import { openDialog, dialogHead } from './dialogs.js';
import { ACTIONS, bindingOf, comboOf, conflictOf, displayCombo, withBinding } from '/shared/keys.mjs';
import { shortcuts, setShortcuts, words } from './keys.js';
import { t } from './i18n.js';

const PLACES = { editor: 'keys.inEditor', library: 'keys.inLibrary', both: 'keys.inBoth' };
const placeOf = (action) => (action.scopes.length > 1 ? 'both' : action.scopes[0]);
const labelOf = (id) => t(ACTIONS.find((action) => action.id === id).label);

export function openKeys(app) {
  let waiting = null; // The action whose key is being typed.
  const note = h('p', { class: 'keys-note', hidden: true });
  const list = h('div', { class: 'keys-list' });

  const save = async (next) => {
    setShortcuts(next); // At once: the state comes back a moment later.
    await call('setShortcuts', next);
    render();
  };

  const render = () => {
    const custom = shortcuts();
    list.replaceChildren(...ACTIONS.map((action) => {
      const changed = Object.hasOwn(custom, action.id);
      return h('div', { class: `keys-row ${changed ? 'changed' : ''}`, 'data-action': action.id },
        h('span', { class: 'keys-label' }, labelOf(action.id), h('small', {}, t(PLACES[placeOf(action)]))),
        h('button', {
          type: 'button',
          class: `field keys-key ${waiting === action.id ? 'waiting' : ''}`,
          onClick: () => {
            waiting = waiting === action.id ? null : action.id;
            note.hidden = true;
            render();
          },
        }, waiting === action.id ? t('keys.press') : h('kbd', {}, displayCombo(bindingOf(custom, action.id), words()))),
        button({
          icon: 'reset',
          title: t('keys.reset'),
          class: 'ghost',
          disabled: !changed,
          onClick: () => save(withBinding(custom, action.id, null)),
        }));
    }));
    // The key being typed keeps the focus, so that Escape and the keyboard stay in the dialog.
    list.querySelector('.keys-key.waiting')?.focus();
  };

  const dialog = openDialog(
    dialogHead({ title: t('keys.title'), symbol: 'keyboard' }),
    h('p', { class: 'settings-text' }, t('keys.text')),
    list,
    note,
    h('div', { class: 'dialog-actions' },
      button({ label: t('keys.resetAll'), class: 'ghost', onClick: () => save({}) }),
      button({ label: t('common.close'), class: 'primary', autofocus: true, onClick: () => dialog.close() })));
  dialog.classList.add('keys-dialog');

  // Escape while a key is awaited leaves that key alone, and the dialog open.
  dialog.addEventListener('cancel', (event) => {
    if (!waiting) return;
    event.preventDefault();
    waiting = null;
    render();
  });
  // On the window: the row is built again on a click, and the focus leaves the dialog with it.
  const listen = (event) => {
    if (!waiting) return;
    if (event.key === 'Escape') return; // The cancel event above.
    const combo = comboOf(event);
    if (!combo) return; // A modifier alone: the key comes next.
    event.preventDefault();
    event.stopPropagation();
    const id = waiting;
    waiting = null;
    const custom = shortcuts();
    const conflict = conflictOf(custom, id, combo);
    const shown = displayCombo(combo, words());
    if (conflict) {
      note.hidden = false;
      note.textContent = conflict.fixed ? t('keys.fixed', { key: shown }) : t('keys.taken', { key: shown, action: labelOf(conflict.other) });
      render();
      return;
    }
    note.hidden = true;
    save(withBinding(custom, id, combo));
  };
  addEventListener('keydown', listen, true);
  dialog.addEventListener('close', () => removeEventListener('keydown', listen, true));
  render();
}
