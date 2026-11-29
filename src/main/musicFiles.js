// Music added to montages. Each file is copied into `music\` of the app data, named by its content:
// the montage keeps working when the original is moved or deleted, and a file added twice is kept
// once. Files no saved montage uses go after a day (the editor may hold one not saved yet).
const fs = require('node:fs/promises');
const { createReadStream, existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { ffmpeg, ffprobe } = require('./ffmpeg');
const { t } = require('./i18n');

const PLAYABLE = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.opus']);
const NAME = /^[0-9a-f]{40}\.(mp3|wav|ogg|flac|m4a|aac|opus)$/;
const KEEP_UNUSED = 24 * 3600e3;
const MAX_SIZE = 500e6; // A music file, not a film.

function hashOf(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1');
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

class MusicFiles {
  constructor(dir) {
    this.dir = dir;
  }

  /** Copies an audio file in. Resolves to { file, name, duration }. */
  async add(source) {
    const { size } = await fs.stat(source);
    if (size > MAX_SIZE) throw new Error(t('music.tooBig'));
    let info;
    try {
      info = JSON.parse(await ffprobe(['-show_format', '-show_streams', '-of', 'json', source]));
    } catch {
      throw new Error(t('music.unreadable'));
    }
    const duration = Number(info.format?.duration) || 0;
    if (!info.streams?.some((stream) => stream.codec_type === 'audio') || !(duration > 0.1)) throw new Error(t('music.unreadable'));

    await fs.mkdir(this.dir, { recursive: true });
    const hash = await hashOf(source);
    const extension = path.extname(source).toLowerCase();
    const playable = PLAYABLE.has(extension);
    const file = `${hash}${playable ? extension : '.m4a'}`;
    const target = path.join(this.dir, file);
    if (!existsSync(target)) {
      const part = `${target}.part`;
      try {
        if (playable) await fs.copyFile(source, part);
        else await ffmpeg(['-i', source, '-vn', '-map', '0:a:0', '-c:a', 'aac', '-b:a', '256k', '-f', 'mp4', '-y', part]);
        // A copy keeps the date of the original; the day before an unused file goes counts from now.
        const now = new Date();
        await fs.utimes(part, now, now);
        await fs.rename(part, target);
      } finally {
        await fs.rm(part, { force: true }).catch(() => {});
      }
    }
    return { file, name: path.parse(source).name.slice(0, 80), duration };
  }

  /** The path of a kept file, or null for any other name. */
  fileOf(name) {
    if (!NAME.test(name)) return null;
    const file = path.join(this.dir, name);
    return existsSync(file) ? file : null;
  }

  /** Removes the files that none of `used` names, once they are a day old. */
  async prune(used) {
    let names;
    try {
      names = await fs.readdir(this.dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (used.has(name)) continue;
      const file = path.join(this.dir, name);
      try {
        const { mtimeMs } = await fs.stat(file);
        if (Date.now() - mtimeMs > KEEP_UNUSED) await fs.rm(file, { force: true });
      } catch {
        // Gone meanwhile.
      }
    }
  }
}

module.exports = { MusicFiles };
