// Music added to a montage: audio files laid on a lane of their own, under the tracks of the clip.
// An item is { id, file, name, duration, at, from, to, volume }: `file` is the copy kept in the app
// data (named by its content), `at` its place in the montage, `from`–`to` the part of the file heard.
// Cuts of the montage do not move it: music is a bed under the picture, placed by hand.

export const MAX_MUSIC = 8;
export const MAX_MUSIC_VOLUME = 2;
// What the file picker offers. Kept as they are, except WMA, which Chromium cannot play: it becomes M4A.
export const MUSIC_EXTENSIONS = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus', 'wma'];
export const MUSIC_FILE = /^[0-9a-f]{40}\.(mp3|wav|ogg|flac|m4a|aac|opus)$/;
const MIN = 0.05;

export const musicLength = (item) => item.to - item.from;
export const musicEnd = (item) => item.at + musicLength(item);

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Anything saved or received, made a valid list. */
export function cleanMusic(raw) {
  if (!Array.isArray(raw)) return [];
  const ids = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || !MUSIC_FILE.test(item.file)) continue;
    const duration = Number(item.duration);
    if (!(duration > MIN)) continue;
    const from = clamp(Number(item.from) || 0, 0, duration - MIN);
    const to = clamp(Number.isFinite(item.to) ? item.to : duration, from + MIN, duration);
    let id = Number.isSafeInteger(item.id) && item.id > 0 ? item.id : 1;
    while (ids.has(id)) id += 1;
    ids.add(id);
    out.push({
      id,
      file: item.file,
      name: typeof item.name === 'string' ? item.name.slice(0, 80) : '',
      duration,
      at: Math.max(0, Number(item.at) || 0),
      from,
      to,
      volume: Number.isFinite(item.volume) ? clamp(item.volume, 0, MAX_MUSIC_VOLUME) : 1,
    });
    if (out.length === MAX_MUSIC) break;
  }
  return out;
}

/** What a zone [start, end] of the montage keeps of the music, starting at zero. */
export function musicInZone(music, [start, end]) {
  return music.flatMap((item) => {
    const a = Math.max(start, item.at);
    const b = Math.min(end, musicEnd(item));
    if (b - a < MIN) return [];
    return [{ ...item, at: a - start, from: item.from + (a - item.at), to: item.from + (b - item.at) }];
  });
}

/** A new id for an item added to `music`. */
export const nextMusicId = (music) => Math.max(0, ...music.map((item) => item.id)) + 1;

/**
 * An item moved by `delta` seconds, or an edge of it ('start' or 'end') pulled by `delta`, kept
 * inside its file and the montage start.
 */
export function moveMusic(item, delta, edge = null) {
  if (!edge) return { ...item, at: Math.max(0, item.at + delta) };
  if (edge === 'end') return { ...item, to: clamp(item.to + delta, item.from + MIN, item.duration) };
  // The start: the sound stays where it is in the montage, only less or more of it plays.
  const shift = clamp(delta, Math.max(-item.from, -item.at), musicLength(item) - MIN);
  return { ...item, at: item.at + shift, from: item.from + shift };
}
