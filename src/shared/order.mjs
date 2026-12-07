// "Ordre perso": clips in the order the user dragged them, kept per page. The window (library.js)
// and the phone page (remote/phone.js) name a page the same way, so the phone shows the PC's order.
// Clips are known by their content key: "Un dossier par jeu" moves files, which changes their ids.

/**
 * The name of the order of a page: one game alone, one category alone or one tag alone has its own;
 * so do Favoris and Nouveaux; any other page shares that of all the clips.
 */
export function orderKey({ view = 'all', games = [], categories = [], tags = [] } = {}) {
  const filters = games.length + categories.length + tags.length;
  if (filters === 1 && games.length) return `game:${String(games[0]).toLowerCase()}`;
  if (filters === 1 && categories.length) return `category:${categories[0]}`;
  if (filters === 1 && tags.length) return `tag:${tags[0]}`;
  if (filters === 0 && (view === 'favorites' || view === 'new')) return `view:${view}`;
  return 'view:all';
}

/** A sort that puts first, in their order, the clips whose keys are listed; the others follow by `then`. */
export function byOrder(keys, then) {
  const rank = new Map((keys || []).map((key, i) => [key, i]));
  return (a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity) || then(a, b);
}

/**
 * The new order of a page once `moved` (keys, in the order they are shown) are dropped just before
 * `target`, or just after it with `after`. `shown` is every key of the page, in its order.
 */
export function placeBefore(shown, moved, target, after = false) {
  if (moved.includes(target)) return [...shown];
  const rest = shown.filter((key) => !moved.includes(key));
  const at = rest.indexOf(target) + (after ? 1 : 0);
  const placed = shown.filter((key) => moved.includes(key));
  return [...rest.slice(0, at), ...placed, ...rest.slice(at)];
}
