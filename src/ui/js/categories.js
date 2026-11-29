// Categories are shown, picked and managed the same way in the library and in the editor.
import { showMenu } from './menu.js';
import { t } from './i18n.js';
import { h, icon, button, call } from './dom.js';
import { openDialog, dialogHead } from './dialogs.js';
import { COLORS, CATEGORY_ICONS, categoryLook, tagColor } from '/shared/looks.mjs';

/** The colour of a category: the one chosen for it, else the one of its place. */
export function categoryColor(state, name) {
  return categoryLook(state, name).color;
}

/** The icon of a category: the one chosen for it, else the folder. */
export function categoryIcon(state, name) {
  return categoryLook(state, name).icon;
}

export { tagColor };

/**
 * The colour (and for a category the icon) of `name`, chosen in a small window. Each choice is
 * saved at once, so the rail and the cards show it behind the window.
 */
export function openLook(app, { name, tag = false }) {
  const head = dialogHead({ title: tag ? `#${name}` : name, symbol: tag ? 'tag' : 'category' });
  const colors = h('div', { class: 'accents look-colors', role: 'radiogroup', 'aria-label': t('look.color') });
  const icons = tag ? null : h('div', { class: 'look-icons', role: 'radiogroup', 'aria-label': t('look.icon') });
  const dialog = openDialog(head,
    h('h3', { class: 'look-caption' }, t('look.color')), colors,
    icons && h('h3', { class: 'look-caption' }, t('look.icon')), icons,
    h('div', { class: 'dialog-actions' }, button({ label: t('common.ok'), class: 'primary', autofocus: true, onClick: () => dialog.close() })));
  dialog.classList.add('look-dialog');

  // What is shown is kept here too: the state comes back from the main process a moment later.
  let color = tag ? tagColor(app.state, name) : categoryColor(app.state, name);
  let symbol = tag ? null : categoryIcon(app.state, name);
  const chosen = () => (tag ? app.state.tagColors?.[name] : app.state.categoryLooks?.[name]?.color) || null;
  let own = chosen();

  const save = (change) => (tag ? call('setTagColor', name, change.color ?? '') : call('setCategoryLook', name, change));
  const render = () => {
    head.style.setProperty('--tint', color ? `var(--${color})` : 'var(--dim)');
    head.querySelector('.badge-icon').replaceChildren(icon(tag ? 'tag' : symbol));
    const swatch = (value, label) => {
      const on = value === own;
      return h('button', {
        class: `accent ${value ? '' : 'look-default'} ${on ? 'active' : ''}`,
        role: 'radio',
        'aria-checked': String(on),
        'aria-label': label,
        'data-color': value || '',
        title: label,
        style: value ? { '--swatch': `var(--${value})` } : {},
        onClick: async () => {
          own = value;
          color = value || (tag ? null : categoryLook({ ...app.state, categoryLooks: {} }, name).color);
          render();
          await save({ color: value || '' });
        },
      }, !value && icon('close'));
    };
    colors.replaceChildren(swatch(null, t('look.default')), ...COLORS.map((value) => swatch(value, t(`color.${value}`))));
    icons?.replaceChildren(...CATEGORY_ICONS.map((name_) => {
      const on = name_ === symbol;
      return h('button', {
        class: `look-icon ${on ? 'active' : ''}`,
        role: 'radio',
        'aria-checked': String(on),
        'aria-label': t(`look.icons.${name_}`),
        'data-icon': name_,
        title: t(`look.icons.${name_}`),
        style: { '--tint': `var(--${color})` },
        onClick: async () => {
          symbol = name_;
          render();
          // The folder is the default: choosing it again forgets the choice.
          await save({ icon: name_ === 'category' ? '' : name_ });
        },
      }, icon(name_));
    }));
  };
  render();
  return dialog;
}

/** `place` is { x, y } or { anchor }. */
export function pickCategory(app, clips, place) {
  const { categories = [] } = app.state;
  const { actions } = app;
  const current = clips.every((clip) => clip.category === clips[0].category) ? clips[0].category : null;

  showMenu({
    ...place,
    title: t('categories.title'),
    selectable: true,
    items: [
      ...categories.map((name) => ({
        label: name,
        icon: categoryIcon(app.state, name),
        tint: categoryColor(app.state, name),
        checked: name === current,
        run: () => actions.setCategory(clips, name),
      })),
      categories.length > 0 && '-',
      { label: t('categories.new'), icon: 'plus', tint: 'accent', run: () => actions.newCategory(clips) },
      current && { label: t('categories.none'), icon: 'close', run: () => actions.setCategory(clips, '') },
    ],
  });
}
