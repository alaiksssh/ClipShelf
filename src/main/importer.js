// Videos dropped on the window from the Explorer, and the folder of a game opened in the Explorer.
// A dropped video is copied into a clip folder: the original stays where it was. A video that is
// already in the library is not copied again; it only takes the game or the category it was dropped on.
const fs = require('node:fs');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { EXTENSIONS, walk, freeName, fingerprint } = require('./library');
const { folderName, OTHER } = require('./gameFolders');
const { t } = require('./i18n');

const key = (dir) => path.resolve(dir).toLowerCase();
const samePath = (a, b) => key(a) === key(b);
const inside = (file, dir) => key(file).startsWith(`${key(dir)}${path.sep}`);
const sameGame = (a, b) => String(a || OTHER).toLowerCase() === String(b || OTHER).toLowerCase();

/** The folder named most often, or null. Ties go to the first one met. */
function mostCommon(dirs) {
  const counts = new Map();
  for (const dir of dirs) {
    const known = [...counts.keys()].find((other) => samePath(other, dir)) || dir;
    counts.set(known, (counts.get(known) || 0) + 1);
  }
  let best = null;
  for (const [dir, count] of counts) if (!best || count > counts.get(best)) best = dir;
  return best;
}

/**
 * The folder to open for a game, or for the whole library when `game` is null: the one that holds
 * most of its clips. A game without clips opens its folder in a clip folder sorted by game when there
 * is one, else the first clip folder that is there.
 */
function folderToShow(clips, { folders, sortRoots = [], game = null, exists = fs.existsSync }) {
  const online = folders.filter((dir) => exists(dir));
  const mine = clips.filter((clip) => !clip.exported && (game === null || sameGame(clip.game, game)));
  const found = mostCommon(mine.map((clip) => (game === null ? clip.root : path.dirname(clip.path))).filter(Boolean));
  if (found && exists(found)) return found;
  if (game !== null) {
    for (const root of sortRoots) {
      const dir = path.join(root, folderName(game));
      if (online.some((folder) => samePath(folder, root)) && exists(dir)) return dir;
    }
  }
  return online[0] || null;
}

/**
 * Where a dropped video goes: the clip folder that holds most clips of its game, else most clips,
 * else the first one. In a clip folder sorted by game, it goes straight into the folder of its game.
 */
function importDir(clips, { folders, sortRoots = [], game, exists = fs.existsSync }) {
  const online = folders.filter((dir) => exists(dir));
  if (!online.length) throw new Error(t('import.noFolder'));
  const rootOf = (clip) => online.find((root) => clip.root && samePath(root, clip.root));
  const mine = clips.filter((clip) => !clip.exported && rootOf(clip));
  const ofGame = game === undefined ? [] : mine.filter((clip) => sameGame(clip.game, game));
  const root = rootOf({ root: mostCommon(ofGame.map((clip) => clip.root)) || mostCommon(mine.map((clip) => clip.root)) || '' }) || online[0];
  const sorted = sortRoots.some((other) => samePath(other, root));
  // Sorting moves a clip without a game to "Other" on its own.
  return sorted && game ? path.join(root, folderName(game)) : root;
}

/** The videos among the dropped paths, in the order given. A folder gives the videos it holds. */
async function videosIn(paths) {
  const files = [];
  for (const file of paths) {
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch {
      continue; // Gone since the drop.
    }
    if (stat.isDirectory()) files.push(...await walk(file));
    else if (stat.isFile() && EXTENSIONS.has(path.extname(file).toLowerCase())) files.push(file);
  }
  return files.filter((file, i) => files.findIndex((other) => samePath(other, file)) === i);
}

/** Only the details a drop may give a clip. */
function cleanPatch(patch = {}) {
  const clean = {};
  if (typeof patch.game === 'string') clean.game = patch.game === OTHER ? '' : patch.game;
  if (typeof patch.category === 'string') clean.category = patch.category;
  if (Array.isArray(patch.addTags)) clean.addTags = patch.addTags.filter((tag) => typeof tag === 'string');
  if (patch.favorite === true) clean.favorite = true;
  return clean;
}

/**
 * Copies the dropped videos into the library and gives them the details of `patch` (game, category,
 * tags, favourite). The copy is written under a hidden name, then renamed once whole, so that a scan
 * never takes a half-written file for a clip. It keeps the time of the original, which dates the clip.
 * Returns { copied, known, failed: [{ file, reason }] }.
 */
async function importFiles(paths, { library, settings, patch = {}, signal, onProgress = () => {} }) {
  const files = await videosIn(paths);
  if (!files.length) throw new Error(t('import.noVideo'));
  const { folders, sortRoots = [] } = settings.data;
  const clips = library.list();
  const details = cleanPatch(patch);
  const keys = [];
  const copies = [];
  const failed = [];
  let known = 0;
  for (const file of files) {
    try {
      const { size } = await fs.promises.stat(file);
      const content = await fingerprint(file, size);
      const inLibrary = folders.some((root) => inside(file, root)) || clips.some((clip) => clip.key === content);
      if (inLibrary) {
        known += 1;
        keys.push(content);
      } else {
        copies.push({ file, size, content });
      }
    } catch (error) {
      failed.push({ file, reason: error.message });
    }
  }

  const total = copies.reduce((sum, { size }) => sum + size, 0) || 1;
  let done = 0;
  let copied = 0;
  for (const { file, content } of copies) {
    if (signal?.aborted) break;
    const dir = importDir(clips, { folders, sortRoots, game: details.game });
    const part = path.join(dir, `.${path.basename(file)}.part`);
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      const count = new Transform({
        transform(chunk, _, next) {
          done += chunk.length;
          onProgress(done / total);
          next(null, chunk);
        },
      });
      await pipeline(fs.createReadStream(file), count, fs.createWriteStream(part, { flags: 'wx' }), { signal });
      const source = await fs.promises.stat(file);
      if ((await fs.promises.stat(part)).size !== source.size) throw new Error(t('import.short'));
      await fs.promises.utimes(part, source.atime, source.mtime);
      const parsed = path.parse(file);
      await fs.promises.rename(part, freeName(dir, parsed.name, parsed.ext));
      copied += 1;
      keys.push(content);
    } catch (error) {
      await fs.promises.rm(part, { force: true }).catch(() => {});
      if (signal?.aborted) break;
      failed.push({ file, reason: error.message });
    }
  }

  if (keys.length && Object.keys(details).length) library.updateKeys(keys, details);
  if (copied) await library.scan();
  return { copied, known, failed };
}

module.exports = { folderToShow, importDir, videosIn, cleanPatch, importFiles, mostCommon };
