// Sorting clips from the phone: favourites, a category, tags, the game, the name, the Recycle Bin.
// The same sheets serve one clip in the viewer and a selection in the grid. Every change goes through
// the PC (remote.js), which does it as the window would.
import { t, h, icon, act, openSheet, row, askText, confirmAction, toast, shown } from './kit.js';
import { categoryLook, tagColor } from '../../shared/looks.mjs';
import { gamesOf, logoOf } from './games.js';

/** `app` gives the state (app.raw, app.clip) and reads it again after a change (app.refresh). */
export function createOrganizer(app) {
  const clipsOf = (ids) => ids.map((id) => app.clip(id)).filter(Boolean);
  const done = () => app.refresh();

  async function update(ids, patch) {
    const result = await act('update', { ids, patch });
    await done();
    return result;
  }

  async function favorite(ids) {
    const on = !clipsOf(ids).every((clip) => clip.favorite);
    const { ok } = await update(ids, { favorite: on });
    if (ok) toast(on ? t('lib.favorited') : t('phone.unfavorited'));
  }

  /** Every tag: those made ahead, and those clips have. */
  const allTags = () => [...new Set([...(app.raw.tags || []), ...app.raw.clips.flatMap((clip) => clip.tags)])]
    .sort((a, b) => a.localeCompare(b));

  function category(ids) {
    const sheet = openSheet({ title: t('info.category') });
    const choose = async (name) => {
      sheet.close();
      const { ok } = await update(ids, { category: name });
      if (ok && name) toast(t('lib.filed', { count: ids.length, name }));
    };
    const current = clipsOf(ids).map((clip) => clip.category);
    const same = current.every((name) => name === current[0]) ? current[0] : null;
    sheet.body.append(
      ...app.raw.categories.map((name) => row({
        label: name,
        icon: categoryLook(app.raw, name).icon,
        class: `look-${categoryLook(app.raw, name).color}`,
        after: same === name ? icon('tick') : null,
        onClick: () => choose(name),
      })),
      row({ icon: 'close', label: t('phone.noCategory'), after: same === '' ? icon('tick') : null, onClick: () => choose('') }),
      row({
        icon: 'plus',
        label: t('lib.newCategory'),
        class: 'accent',
        onClick: async () => {
          sheet.close();
          const name = await askText({ title: t('lib.newCategory'), label: t('phone.name'), action: t('common.create') });
          if (!name) return;
          const made = await act('addCategory', { name });
          if (made.ok) {
            const { ok } = await update(ids, { category: made.value });
            if (ok) toast(t('lib.filed', { count: ids.length, name: made.value }));
          }
        },
      }),
    );
  }

  function tags(ids) {
    // The sheet stays open between taps, for several tags in a row, and follows the changes until closed.
    let off = null;
    const sheet = openSheet({ title: ids.length > 1 ? t('tags.of', { count: ids.length }) : t('lib.tags'), onClose: () => off?.() });
    const list = h('div', {});
    const render = () => {
      const clips = clipsOf(ids);
      list.replaceChildren(...allTags().map((tag) => {
        const having = clips.filter((clip) => clip.tags.includes(tag)).length;
        const all = having === clips.length && having > 0;
        return row({
          icon: 'tag',
          label: `#${tag}`,
          detail: having > 0 && !all ? t('tags.some') : null,
          class: `look-${tagColor(app.raw, tag) || 'none'} ${all ? 'on' : ''}`,
          'aria-pressed': String(all),
          after: h('span', { class: `check ${all ? 'on' : having ? 'some' : ''}` }, all ? icon('tick') : null),
          onClick: async () => {
            await update(ids, all ? { removeTag: tag } : { addTag: tag });
            render();
          },
        });
      }));
    };
    off = app.subscribe(render);
    sheet.body.append(list, row({
      icon: 'plus',
      label: t('lib.newTag'),
      class: 'accent',
      onClick: async () => {
        const name = await askText({ title: t('lib.newTag'), label: t('phone.name'), action: t('common.create') });
        if (!name) return;
        const { ok } = await update(ids, { addTags: name.split(',') });
        if (ok) render();
      },
    }));
    render();
  }

  /** The game of the clips: one the library knows, or another typed. */
  function game(ids) {
    const sheet = openSheet({ title: t('lib.chooseGame') });
    const choose = async (name) => {
      sheet.close();
      const { ok } = await update(ids, { game: name });
      if (ok) toast(t('lib.gameChanged', { count: ids.length, game: name }));
    };
    const current = clipsOf(ids).map((clip) => clip.game);
    const same = current.every((name) => name === current[0]) ? current[0] : null;
    sheet.body.append(
      ...gamesOf(app.raw).map((name) => {
        const logo = logoOf(app.raw, name);
        return h('button', { type: 'button', class: 'row', onClick: () => choose(name) },
          logo ? h('img', { class: 'row-logo', src: logo, alt: '' }) : icon('game'),
          h('span', { class: 'row-label' }, name),
          same === name ? icon('tick') : null);
      }),
      row({
        icon: 'plus',
        label: t('phone.otherGame'),
        class: 'accent',
        onClick: async () => {
          sheet.close();
          const name = (await askText({ title: t('phone.otherGame'), label: t('phone.gameName'), action: t('common.ok') }))?.trim();
          if (!name) return;
          const { ok } = await update(ids, { game: name });
          if (ok) toast(t('lib.gameChanged', { count: ids.length, game: name }));
        },
      }),
    );
  }

  async function trash(ids, onGone) {
    const yes = await confirmAction({
      title: t('phone.trashTitle', { count: ids.length }),
      text: t('phone.trashText'),
      action: t('lib.trash'),
      danger: true,
    });
    if (!yes) return;
    const { ok, value } = await act('trash', { ids });
    if (ok) {
      if (value.length) toast(t('phone.notTrashed', { count: value.length, name: value[0] }), 'error');
      else toast(t('phone.trashed', { count: ids.length }));
      onGone?.();
    }
    await done();
  }

  /** The name of the file on the disk. */
  async function rename(clip) {
    const name = await askText({ title: t('lib.renameFile'), label: t('phone.name'), value: clip.name, action: t('common.rename') });
    if (name && name !== clip.name) {
      await act('rename', { id: clip.id, name });
      await done();
    }
  }

  /** The file itself, saved on this device by the browser. */
  function download(clip) {
    const link = h('a', { href: `media/${clip.id}?download`, download: `${clip.name}.${clip.ext}`, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
  }

  /** The other actions on clips: the title, the file's name, saving to the phone, the Recycle Bin. */
  function more(ids, { onGone } = {}) {
    const clips = clipsOf(ids);
    if (!clips.length) return;
    const single = clips.length === 1 ? clips[0] : null;
    const sheet = openSheet({ title: single ? single.title || single.name : t('lib.selected', { count: clips.length }) });
    const then = (fn) => () => {
      sheet.close();
      fn();
    };
    sheet.body.append(...shown(
      single && row({
        icon: 'title',
        label: t('phone.title'),
        detail: single.title || null,
        onClick: then(async () => {
          const title = await askText({ title: t('phone.title'), label: t('phone.title'), value: single.title || single.name, action: t('common.save') });
          if (title !== null && title !== single.title) await update([single.id], { title });
        }),
      }),
      single && row({
        icon: 'pencil',
        label: t('lib.renameFile'),
        onClick: then(async () => {
          const name = await askText({ title: t('lib.renameFile'), label: t('phone.name'), value: single.name, action: t('common.rename') });
          if (name && name !== single.name) {
            await act('rename', { id: single.id, name });
            await done();
          }
        }),
      }),
      single && !single.busy && h('a', {
        class: 'row',
        href: `media/${single.id}?download`,
        download: `${single.name}.${single.ext}`,
        onClick: () => sheet.close(),
      }, icon('download'), h('span', { class: 'row-label' }, t('phone.download'), h('small', {}, t('phone.downloadText')))),
      row({ icon: 'trash', label: t('lib.trash'), class: 'danger', onClick: then(() => trash(ids, onGone)) }),
    ));
  }

  /** A category or a tag: its name, or away. */
  function labelMenu(kind, name, { onGone, onRenamed }) {
    const category = kind === 'category';
    const sheet = openSheet({ title: category ? name : `#${name}` });
    const then = (fn) => () => {
      sheet.close();
      fn();
    };
    sheet.body.append(
      row({
        icon: 'pencil',
        label: t('common.rename'),
        onClick: then(async () => {
          const to = await askText({ title: t('common.rename'), label: t('phone.name'), value: name, action: t('common.rename') });
          if (!to || to === name) return;
          const { ok, value } = await act(category ? 'renameCategory' : 'renameTag', { from: name, to });
          await done();
          if (ok) onRenamed?.(value);
        }),
      }),
      row({
        icon: 'trash',
        label: category ? t('lib.deleteCategory') : t('lib.deleteTag'),
        class: 'danger',
        onClick: then(async () => {
          const yes = await confirmAction({
            title: category ? t('lib.deleteCategory') : t('lib.deleteTag'),
            text: t('phone.deleteLabelText'),
            action: t('common.delete'),
            danger: true,
          });
          if (!yes) return;
          const { ok } = await act(category ? 'removeCategory' : 'removeTag', { name });
          await done();
          if (ok) onGone?.();
        }),
      }),
    );
  }

  async function newLabel(kind) {
    const category = kind === 'category';
    const name = await askText({ title: category ? t('lib.newCategory') : t('lib.newTag'), label: t('phone.name'), action: t('common.create') });
    if (!name) return;
    await act(category ? 'addCategory' : 'addTag', { name });
    await done();
  }

  return { favorite, category, tags, game, more, rename, download, trash, labelMenu, newLabel };
}
