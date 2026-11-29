// How categories and tags look: a colour and, for a category, an icon. The user may choose them;
// otherwise a category takes a colour by its place, and a tag takes the neutral one.
// Kept in the settings as { name: { color, icon } } for categories and { tag: color } for tags.

/** Colours given in turn to categories by their place. */
const BY_PLACE = ['gpu', 'ram', 'warn', 'ok', 'cpu', 'net', 'charge', 'disk', 'low'];

/** Every colour a category or a tag may be given: names of CSS variables of the themes. */
export const COLORS = [...BY_PLACE, 'violet'];

/** Icons a category may show, from ui/js/icons.js; the folder comes first, as the default. */
export const CATEGORY_ICONS = [
  'category', 'star', 'trophy', 'fire', 'lightning', 'crown', 'medal', 'target', 'crosshair', 'sword',
  'skull', 'ghost', 'smiley', 'users', 'heart', 'rocket', 'sparkle', 'game', 'film', 'calendar',
];

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const own = (map, key) => (isObject(map) && Object.hasOwn(map, key) ? map[key] : undefined);

/** The colour and icon of a category: its own when chosen, else the colour of its place and the folder. */
export function categoryLook({ categories = [], categoryLooks } = {}, name) {
  const chosen = own(categoryLooks, name);
  const color = COLORS.includes(chosen?.color) ? chosen.color : BY_PLACE[Math.max(0, categories.indexOf(name)) % BY_PLACE.length];
  const icon = CATEGORY_ICONS.includes(chosen?.icon) ? chosen.icon : 'category';
  return { color, icon };
}

/** The colour chosen for a tag, or null for the neutral look. */
export function tagColor({ tagColors } = {}, tag) {
  const chosen = own(tagColors, tag);
  return COLORS.includes(chosen) ? chosen : null;
}

/**
 * The looks of categories with `change` ({ color, icon }, an empty value going back to the default)
 * applied to `name`. Unknown colours and icons are refused, so that nothing else reaches the CSS.
 */
export function changeLook(looks, name, change = {}) {
  const next = { ...(isObject(looks) ? looks : {}) };
  const look = { ...(isObject(own(next, name)) ? next[name] : {}) };
  for (const [field, allowed] of [['color', COLORS], ['icon', CATEGORY_ICONS]]) {
    if (!(field in change)) continue;
    const value = change[field];
    if (value && !allowed.includes(value)) throw new Error(`Unknown ${field}: ${value}`);
    if (value) look[field] = value;
    else delete look[field];
  }
  if (Object.keys(look).length) next[name] = look;
  else delete next[name];
  return next;
}

/**
 * A map by name after `from` was renamed `to`: the entry follows the name. Merged into a name that has
 * its own entry, that one stays. With `to` empty, the entry of `from` goes.
 */
export function renameIn(map, from, to) {
  const next = { ...(isObject(map) ? map : {}) };
  if (to && Object.hasOwn(next, from) && !Object.hasOwn(next, to)) next[to] = next[from];
  if (from !== to) delete next[from];
  return next;
}

/** `list` with `name` moved just before `target`, or just after it with `after`. */
export function moveBefore(list, name, target, after = false) {
  if (name === target || !list.includes(name) || !list.includes(target)) return [...list];
  const rest = list.filter((other) => other !== name);
  const at = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, at), name, ...rest.slice(at)];
}
