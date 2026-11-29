// Exporting and importing what the user made in ClipShelf: names, favourites, tags, categories,
// marks and montages of clips, added games, export presets and shortcuts. Clips are known by their
// content (the key of clips.json), so the same files on another PC or after a new install find
// their details again, wherever they are.
//
// An import only adds. What this PC already holds stays, and the file fills what is missing: a
// mistaken import can never lose work.

const FORMAT = 'clipshelf-data';
const VERSION = 1;
const MAX_CLIPS = 200000;

// What follows a clip. Paths of kept originals and the damage mark belong to this PC only.
const CLIP_FIELDS = ['favorite', 'hideTallies', 'game', 'title', 'category', 'tags', 'moments', 'edit', 'exported', 'thumb', 'capturedGame', 'capturedProcess'];
// What follows the settings. Folders, the window and the language belong to this PC.
const SETTING_FIELDS = ['categories', 'categoryLooks', 'tags', 'tagColors', 'games', 'programs', 'exportPresets', 'shortcuts', 'theme', 'accent'];

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const empty = (value) => value === undefined || value === null || value === '' || value === false
  || (Array.isArray(value) && !value.length);

function pickClip(raw) {
  if (!isObject(raw)) return null;
  const out = {};
  for (const field of CLIP_FIELDS) if (raw[field] !== undefined) out[field] = raw[field];
  return Object.keys(out).length ? out : null;
}

/** The file written by "Exporter mes données". */
function makeExport({ meta, settings, version }) {
  const clips = {};
  for (const [key, raw] of Object.entries(meta.data)) {
    const clip = pickClip(raw);
    if (clip) clips[key] = clip;
  }
  const kept = {};
  for (const field of SETTING_FIELDS) if (settings.data[field] !== undefined) kept[field] = settings.data[field];
  return { format: FORMAT, version: VERSION, app: version, at: new Date().toISOString(), clips, settings: kept };
}

/** Marks and other moments of both, each once; those of this PC first. */
function mergeMoments(mine, theirs) {
  if (!isObject(theirs) || !Array.isArray(theirs.items)) return mine;
  if (!isObject(mine) || !Array.isArray(mine.items) || !mine.items.length) return theirs;
  const same = (a, b) => a.kind === b.kind && Math.abs(a.time - b.time) < 0.05;
  const added = theirs.items.filter((item) => isObject(item) && Number.isFinite(item.time)
    && !mine.items.some((own) => own.id === item.id || same(own, item)));
  return added.length ? { ...mine, items: [...mine.items, ...added].sort((a, b) => a.time - b.time) } : mine;
}

function mergeClip(mine, theirs) {
  if (!mine) return { ...theirs };
  const out = { ...mine };
  for (const [field, value] of Object.entries(theirs)) {
    if (field === 'tags') out.tags = [...new Set([...(mine.tags || []), ...(Array.isArray(value) ? value : [])])];
    else if (field === 'moments') out.moments = mergeMoments(mine.moments, value);
    else if (empty(mine[field])) out[field] = value;
  }
  return out;
}

const union = (mine, theirs) => [...new Set([...(Array.isArray(mine) ? mine : []), ...(Array.isArray(theirs) ? theirs : [])])]
  .filter((item) => typeof item === 'string');

/** Lists of { name } objects: those of the file whose name is new here are added. */
function byName(mine, theirs) {
  const list = Array.isArray(mine) ? [...mine] : [];
  const known = new Set(list.map((item) => String(item?.name).toLowerCase()));
  for (const item of Array.isArray(theirs) ? theirs : []) {
    if (!isObject(item) || typeof item.name !== 'string' || known.has(item.name.toLowerCase())) continue;
    known.add(item.name.toLowerCase());
    list.push(item);
  }
  return list;
}

/**
 * Adds what `data` holds to `meta` and `settings`, without removing anything. Throws on a file that is
 * not a ClipShelf export. Returns { added, merged, settings } counts for the dialog.
 */
function mergeImport(data, { meta, settings, cleanPresets, cleanShortcuts }) {
  if (!isObject(data) || data.format !== FORMAT || !isObject(data.clips)) throw new Error('not a ClipShelf data file');
  const entries = Object.entries(data.clips).slice(0, MAX_CLIPS);
  let added = 0;
  let merged = 0;
  for (const [key, raw] of entries) {
    if (typeof key !== 'string' || key.length > 200 || key === '__proto__') continue;
    const theirs = pickClip(raw);
    if (!theirs) continue;
    const mine = Object.hasOwn(meta.data, key) ? meta.data[key] : null;
    const next = mergeClip(mine, theirs);
    if (JSON.stringify(next) === JSON.stringify(mine)) continue;
    meta.data[key] = next;
    if (mine) merged += 1;
    else added += 1;
  }

  const theirs = isObject(data.settings) ? data.settings : {};
  const own = settings.data;
  const before = JSON.stringify(SETTING_FIELDS.map((field) => own[field]));
  own.categories = union(own.categories, theirs.categories);
  own.tags = union(own.tags, theirs.tags);
  own.games = byName(own.games, theirs.games);
  if (isObject(theirs.programs)) own.programs = { ...theirs.programs, ...(isObject(own.programs) ? own.programs : {}) };
  // A look chosen on this PC wins over that of the file for the same category or tag.
  for (const field of ['categoryLooks', 'tagColors']) {
    if (isObject(theirs[field])) own[field] = { ...theirs[field], ...(isObject(own[field]) ? own[field] : {}) };
  }
  // Presets and shortcuts of this PC win over those of the file with the same name or action.
  own.exportPresets = cleanPresets([...(Array.isArray(theirs.exportPresets) ? theirs.exportPresets : []), ...(own.exportPresets || [])]);
  if (isObject(theirs.shortcuts)) own.shortcuts = cleanShortcuts({ ...theirs.shortcuts, ...(isObject(own.shortcuts) ? own.shortcuts : {}) });
  for (const field of ['theme', 'accent']) {
    if (own[field] === undefined && typeof theirs[field] === 'string') own[field] = theirs[field];
  }
  const changed = JSON.stringify(SETTING_FIELDS.map((field) => own[field])) !== before;
  return { added, merged, settings: changed };
}

module.exports = { makeExport, mergeImport, FORMAT };
