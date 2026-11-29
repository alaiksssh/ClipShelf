// Export presets: the choices of the Export dialog under a name. Some come with the app; the user's
// own are kept in the settings, so they follow a data export and the daily copies.

export const MODES = ['quality', 'size', 'copy'];
export const HEIGHTS = [0, 1440, 1080, 720, 480]; // 0 keeps the size of the clip.
export const RATES = [0, 60, 30]; // 0 keeps its frames.
export const SIZES = [10, 25, 50, 100, 500];
export const MAX_PRESETS = 30;

/** Built in. `key` names them in the dictionaries, so they follow the language. */
export const BUILT_IN = [
  { id: 'builtin:youtube', key: 'preset.youtube', mode: 'quality', height: 1080, fps: 60, targetMB: 10, separate: false },
  { id: 'builtin:light', key: 'preset.light', mode: 'quality', height: 720, fps: 30, targetMB: 10, separate: false },
  { id: 'builtin:discord', key: 'preset.discord', mode: 'size', height: 0, fps: 0, targetMB: 10, separate: false },
  { id: 'builtin:editing', key: 'preset.editing', mode: 'quality', height: 0, fps: 0, targetMB: 10, separate: true },
];

const pick = (list, value, fallback) => (list.includes(value) ? value : fallback);

/** One preset made safe: what the dialog can show, nothing else. */
export function cleanPreset(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 40) : '';
  if (!name) return null;
  return {
    id: typeof raw.id === 'string' && /^user:[\w-]{1,40}$/.test(raw.id) ? raw.id : `user:${Date.now().toString(36)}`,
    name,
    mode: pick(MODES, raw.mode, 'quality'),
    height: pick(HEIGHTS, Number(raw.height), 0),
    fps: pick(RATES, Number(raw.fps), 0),
    targetMB: pick(SIZES, Number(raw.targetMB), 10),
    separate: raw.separate === true,
  };
}

/** The user's presets: clean, one per name (the last wins), at most MAX_PRESETS. */
export function cleanPresets(list) {
  const byName = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const preset = cleanPreset(raw);
    if (preset) byName.set(preset.name.toLowerCase(), preset);
  }
  const ids = new Set();
  return [...byName.values()].filter((preset) => !ids.has(preset.id) && ids.add(preset.id)).slice(-MAX_PRESETS);
}

/** The preset whose choices are exactly these, or null. */
export function matchPreset(presets, choice) {
  const same = (preset) => preset.mode === choice.mode && preset.height === choice.height && preset.fps === choice.fps
    && (preset.mode !== 'size' || preset.targetMB === choice.targetMB) && preset.separate === choice.separate;
  return presets.find(same) || null;
}
