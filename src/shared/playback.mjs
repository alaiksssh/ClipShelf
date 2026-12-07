// Rules of the viewer that need no page: which picture of the film strip shows over the bar, the order
// of a random queue and the clip that plays next. The same rules as MediaDeck's viewer.

/**
 * The number of pictures in the editor's film strip, as main/derived.js makes it: one every 3 s,
 * between 14 and 80. The two must agree, or the picture over the bar would be of another time.
 */
export const filmFrames = (duration) => Math.round(Math.min(80, Math.max(14, duration / 3)));

/** The picture of the film strip nearest to `time`, a time of the file. */
export function stripIndex(time, duration) {
  if (!(duration > 0)) return 0;
  const count = filmFrames(duration);
  return Math.min(count - 1, Math.max(0, Math.floor((time / duration) * count)));
}

/** `ids` in a random order (Fisher–Yates), `first` at the head when given. */
export function shuffled(ids, first = null, random = Math.random) {
  const rest = ids.filter((id) => id !== first);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first !== null && ids.includes(first) ? [first, ...rest] : rest;
}

/** The first clip after place `at` of `order` that can be played (`playable(id)`), or null. */
export function nextClip(order, at, playable) {
  for (let i = at + 1; i < order.length; i += 1) if (playable(order[i])) return order[i];
  return null;
}
