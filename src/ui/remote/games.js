// The games of the library, for the chips of the page and the sheet that gives a clip its game.
import { plain } from '../../shared/search.mjs';

// The same name as gameIcons.js gives to a logo (and gameBadge.js on the PC).
const slugOf = (name) => plain(String(name).normalize('NFKD')).replace(/[^\p{L}\p{N}]/gu, '');

/** The address of a game's logo, or null when the PC has none. */
export function logoOf(raw, game) {
  const slug = slugOf(game);
  return game && Object.hasOwn(raw.logos || {}, slug) ? `logo/${encodeURIComponent(slug)}?${raw.logos[slug]}` : null;
}

/** The games the clips have, most clips first, then those added by hand on the PC. */
export function gamesOf(raw) {
  const counts = new Map();
  for (const clip of raw.clips) if (clip.game) counts.set(clip.game, (counts.get(clip.game) || 0) + 1);
  for (const game of raw.games || []) if (!counts.has(game)) counts.set(game, 0);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([game]) => game);
}
