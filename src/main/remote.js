// Access from a phone, through HubStation (since 1.15.5; `..\HubStation`). HubStation is the one
// door of the phone: it pairs the phone, then relays the requests of ClipShelf's phone page to this
// server, which listens on 127.0.0.1 only. While ClipShelf runs, a "link" file in HubStation's data
// gives the port and a key made at each start; every request must carry that key (x-hub-key), so
// neither the network nor a web page open on this PC can reach the library. HubStation names the
// phone in x-hub-device. This is the way FileDeck does it (its remote.js), without the PIN lock,
// which ClipShelf does not have.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { WebFiles, sendJson } = require('./webFiles');
const { serveFile } = require('./protocol');
const { phoneMode } = require('./derived');

const DEFAULT_PORT = 47812; // Taken by another program: any free port, the link file says which.
const LINK_ID = 'clipshelf';
const BODY_LIMIT = 64 * 1024;
const PING_EVERY = 25e3; // Keeps the stream of changes open through HubStation and the phone.
const LINK_CHECK = 30e3; // HubStation installed while ClipShelf runs: the link is written within this.
const DEVICE = /^[0-9a-f]{16}$/;
const COPY_MODES = ['remux', 'encode'];

// What the phone page may load: its own files, the shared modules and the icons. Paths are relative
// to src/.
const STATIC_DIRS = ['ui/remote/', 'shared/'];
const STATIC_FILES = ['ui/js/icons.js', 'ui/icon.png'];
const PAGE_POLICY = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; "
  + "base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

// What a phone may change of a clip. The rest of a patch (the montage, the marks, the chosen
// picture) is the editor's, on the PC.
const PATCH_KEYS = ['favorite', 'seen', 'title', 'category', 'game', 'addTag', 'addTags', 'removeTag', 'removeTags'];
// What the phone page receives of each clip.
const CLIP_KEYS = ['id', 'key', 'name', 'size', 'date', 'mtime', 'duration', 'width', 'height', 'codec',
  'busy', 'broken', 'damaged', 'favorite', 'title', 'category', 'tags', 'game', 'isNew', 'thumb', 'exported', 'hideTallies', 'rounds'];

const sameText = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * HubStation's links folder: the check's own, or the one in the user's app data. A check run with
 * data of its own and no folder of its own links nowhere: it would take the place of the user's
 * running ClipShelf in HubStation.
 */
function linksDir() {
  if (process.env.HUBSTATION_LINKS) return process.env.HUBSTATION_LINKS;
  if (process.env.CLIPSHELF_DATA) return '';
  return path.join(process.env.APPDATA || '', 'HubStation', 'links');
}

class Remote {
  /**
   * `state()` gives what the page of the PC gets. `actions` holds what the PC does too: update,
   * rename, trash, the categories and tags, phoneCopy and cancelCopy. `onChange` tells the PC that
   * this access changed (linked to HubStation or not).
   */
  constructor({ settings, library, derived, icons, state, actions, language, t, version = '', onChange = () => {}, links = linksDir(), port = DEFAULT_PORT, background = () => false }) {
    Object.assign(this, { settings, library, derived, icons, state, actions, language, t, version, onChange, links, background });
    this.wantedPort = port;
    this.server = null;
    this.port = 0;
    this.error = '';
    // A new key at each start: a link file left by a crash opens nothing once ClipShelf runs again.
    this.key = randomBytes(32).toString('base64url');
    this.linked = false;
    this.web = new WebFiles({
      source: path.join(__dirname, '..'), dirs: STATIC_DIRS, files: STATIC_FILES, page: 'ui/remote/index.html', entry: 'ui/remote/phone.js',
    });
    // Counts the changes, so that a phone whose stream opens (again) knows whether it missed one.
    this.changes = 0;
    this.run = randomBytes(4).toString('hex');
    this.streams = new Set(); // { res, device } of the open streams of changes.
    this.changeTimer = null;
    this.ping = null;
    this.linkTimer = null;
    // What the phone pages do, for a ClipShelf started by HubStation without a window (--hub-serve): it
    // quits once no request is open (a stream of changes, a video being sent) and none came for a while.
    this.open = 0;
    this.lastAsk = Date.now();
  }

  /** How long no phone page has asked anything; 0 while a request or a stream is open. */
  idleFor() {
    return this.open > 0 ? 0 : Date.now() - this.lastAsk;
  }

  get linkFile() {
    return path.join(this.links, `${LINK_ID}.json`);
  }

  /** What the settings of the PC show. */
  view() {
    return { running: Boolean(this.server), linked: this.linked, error: this.error };
  }

  /**
   * Writes the link for HubStation, if HubStation is on this PC (its data folder exists): ClipShelf
   * alone creates nothing in another app's folder.
   */
  writeLink() {
    if (!this.server || !this.links) return;
    let ready = fs.existsSync(this.links);
    try {
      if (!ready && fs.existsSync(path.dirname(this.links))) {
        fs.mkdirSync(this.links, { recursive: true });
        ready = true;
      }
    } catch (error) {
      console.error('Cannot make the HubStation links folder:', error.message);
    }
    if (!ready) {
      if (this.linked) this.onChange();
      this.linked = false;
      return;
    }
    const data = JSON.stringify({
      id: LINK_ID, name: 'ClipShelf', version: this.version, port: this.port, key: this.key, pid: process.pid, exe: process.execPath,
      // Started by HubStation for a phone, without a window: HubStation shows it as in the background.
      background: Boolean(this.background()),
    });
    try {
      let current = '';
      try {
        current = fs.readFileSync(this.linkFile, 'utf8');
      } catch {
        // Not written yet.
      }
      if (current !== data) {
        fs.writeFileSync(`${this.linkFile}.tmp`, data);
        fs.renameSync(`${this.linkFile}.tmp`, this.linkFile);
      }
      if (!this.linked) {
        this.linked = true;
        this.onChange();
      }
    } catch (error) {
      console.error('Cannot write the HubStation link:', error.message);
    }
  }

  /** Removes the link, if it is still this run's (another ClipShelf may have written its own). */
  removeLink() {
    if (!this.links) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.linkFile, 'utf8'));
      if (data.pid === process.pid) fs.rmSync(this.linkFile, { force: true });
    } catch {
      // No link, or not readable: nothing to remove.
    }
    this.linked = false;
  }

  /** Starts the server on 127.0.0.1, on the usual port or any free one. */
  async start() {
    if (this.server) return;
    const server = http.createServer((req, res) => {
      this.open += 1;
      this.lastAsk = Date.now();
      res.once('close', () => {
        this.open -= 1;
        this.lastAsk = Date.now();
      });
      this.handle(req, res).catch((error) => {
        console.error('Remote request failed:', error.message);
        if (!res.headersSent) this.json(res, 500, { error: error.message });
        else res.destroy();
      });
    });
    // Phones keep connections open; they must not hold the app when it quits.
    server.keepAliveTimeout = 10e3;
    const listen = (port) => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    try {
      await listen(this.wantedPort).catch((error) => {
        if (error.code !== 'EADDRINUSE') throw error;
        return listen(0);
      });
      this.server = server;
      this.port = server.address().port;
      this.error = '';
      this.ping = setInterval(() => this.broadcast('ping'), PING_EVERY);
      this.ping.unref?.();
      this.writeLink();
      this.linkTimer = setInterval(() => this.writeLink(), LINK_CHECK);
      this.linkTimer.unref?.();
    } catch (error) {
      this.error = error.message;
      server.close();
    }
  }

  async stop() {
    clearInterval(this.ping);
    clearInterval(this.linkTimer);
    this.ping = null;
    this.removeLink();
    for (const { res } of this.streams) res.end();
    this.streams.clear();
    const { server } = this;
    this.server = null;
    if (!server) return;
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  /** The library or the settings changed: the phones read the state again, once for many changes. */
  changed() {
    this.changes += 1;
    if (this.changeTimer || !this.streams.size) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      this.broadcast('changed');
    }, 250);
    this.changeTimer.unref?.();
  }

  /** What the page of a phone was made from: another value means it has to be read again. */
  revision() {
    return `${this.run}.${this.changes}`;
  }

  broadcast(event, data = {}, device = null) {
    for (const stream of this.streams) {
      if (device && stream.device !== device) continue;
      stream.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  }

  /** The phone behind a request, as HubStation names it, or null for a request without the key. */
  deviceOf(req) {
    const key = req.headers['x-hub-key'];
    if (typeof key !== 'string' || !sameText(key, this.key)) return null;
    const id = String(req.headers['x-hub-device'] || '');
    return DEVICE.test(id) ? { id } : null;
  }

  /** What the phone page shows: the state of the PC, trimmed. */
  phoneState() {
    const state = this.state();
    const pick = (clip) => {
      const kept = Object.fromEntries(CLIP_KEYS.filter((key) => key in clip).map((key) => [key, clip[key]]));
      kept.ext = path.extname(clip.path || '').slice(1).toLowerCase();
      // How the phone plays it: the file itself, or a copy the PC makes first.
      if (!clip.busy && !clip.broken && clip.key) kept.play = phoneMode(clip);
      // Kills, deaths and marks, for the search ("3k"), the sort, the card and the seek bar. The phone
      // does not edit them.
      kept.moments = (Array.isArray(clip.moments) ? clip.moments : [])
        .map(({ kind, time, name }) => ({ kind, time, ...(name ? { name } : {}) }));
      return kept;
    };
    return {
      version: state.version,
      revision: this.revision(),
      scanned: state.scanned,
      language: this.language(),
      theme: state.theme,
      accent: state.accent,
      categories: state.categories,
      categoryLooks: state.categoryLooks,
      tagColors: state.tagColors,
      tags: state.tags,
      games: state.games.map((game) => game.name),
      logos: state.logos,
      clips: state.clips.map(pick),
      // "Ordre perso" of the PC, by content key (ClipShelf has no PIN: every clip is the phone's).
      fileOrder: state.fileOrder || {},
    };
  }

  /** Each id is a clip of the library; returns the ids. */
  knownIds(ids) {
    if (!Array.isArray(ids) || !ids.length || !ids.every((id) => typeof id === 'string')) throw new Error(this.t('clip.notFound'));
    for (const id of ids) this.library.get(id);
    return ids;
  }

  /** The changes a phone may make: the same functions as the window's, with what it sent checked. */
  async act(name, body, device) {
    const { actions } = this;
    const text = (value) => (typeof value === 'string' ? value : '');
    switch (name) {
      case 'update': {
        const ids = this.knownIds(body.ids);
        const patch = Object.fromEntries(PATCH_KEYS.filter((key) => body.patch && key in body.patch).map((key) => [key, body.patch[key]]));
        return actions.update(ids, patch);
      }
      case 'rename': return actions.rename(this.knownIds([body.id])[0], text(body.name));
      case 'trash': return actions.trash(this.knownIds(body.ids));
      case 'addCategory': return actions.addCategory(text(body.name));
      case 'renameCategory': return actions.renameCategory(text(body.from), text(body.to));
      case 'removeCategory': return actions.removeCategory(text(body.name));
      case 'addTag': return actions.addTag(text(body.name));
      case 'renameTag': return actions.renameTag(text(body.from), text(body.to));
      case 'removeTag': return actions.removeTag(text(body.name));
      case 'phoneCopy': {
        const [id] = this.knownIds([body.id]);
        const mode = COPY_MODES.includes(body.mode) ? body.mode : 'remux';
        await actions.phoneCopy(id, mode, (share) => this.broadcast('copyProgress', { id, share }, device.id));
        return mode;
      }
      case 'cancelCopy': return actions.cancelCopy(this.knownIds([body.id])[0]);
      default: throw new Error(this.t('main.denied'));
    }
  }

  json(res, status, data, headers = {}) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
      ...headers,
    });
    res.end(body);
  }

  async readBody(req) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > BODY_LIMIT) throw new Error('Too large');
      chunks.push(chunk);
    }
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  }

  /** A Response of protocol.js (a file, with ranges for videos) written to a Node response. */
  async send(req, res, response, headers = {}) {
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...headers });
    if (!response.body || req.method === 'HEAD') {
      await response.body?.cancel().catch(() => {});
      res.end();
      return;
    }
    const stream = Readable.fromWeb(response.body);
    // A phone that seeks drops the request: the file stops being read at once.
    res.on('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  /**
   * The file behind `/<kind>/<id>[/<mode>]`: the clip, its card picture, or the copy made for the
   * phone. Null when there is none.
   */
  async fileOf(kind, id, mode) {
    if (kind === 'logo') return this.icons?.fileOf(id) || null;
    const clip = this.library.get(id);
    if (kind === 'media') return clip.busy ? null : clip.path;
    if (!clip.key || clip.broken) return null;
    if (kind === 'thumb') return this.derived.thumb(clip, this.library.thumbOf(clip));
    if (kind === 'play' && COPY_MODES.includes(mode)) return this.derived.readyPhoneCopy(clip, mode);
    return null;
  }

  async handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Only HubStation, with this run's key, gets anything: not even the page.
    const device = this.deviceOf(req);
    if (!device) {
      this.json(res, 403, { error: this.t('main.denied') });
      return;
    }
    const url = new URL(req.url, 'http://phone');
    const parts = url.pathname.split('/').filter(Boolean);
    const reading = req.method === 'GET' || req.method === 'HEAD';

    if (reading) {
      // The page, and what it loads: it holds nothing of the library.
      if (url.pathname === '/' || url.pathname === '/index.html') {
        return this.web.sendPage(req, res, { 'Content-Security-Policy': PAGE_POLICY });
      }
      let relative;
      try {
        relative = path.normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '').split(path.sep).join('/');
      } catch {
        return this.json(res, 404, { error: 'Not found' });
      }
      if (this.web.send(req, res, relative)) return undefined;
    }

    // The language and colours of the page.
    if (url.pathname === '/api/hello' && req.method === 'GET') {
      const { theme, accent } = this.settings.data;
      return this.json(res, 200, { value: { language: this.language(), theme, accent, paired: true } });
    }

    // The clips and the logos, by id only, as the page of the PC gets them.
    if (reading && ['media', 'thumb', 'play', 'logo'].includes(parts[0]) && parts.length >= 2 && parts.length <= 3) {
      let file;
      try {
        file = await this.fileOf(parts[0], decodeURIComponent(parts[1]), parts[2]);
      } catch {
        file = null;
      }
      if (!file) return this.json(res, 404, { error: 'Not found' });
      // A picture's address changes with the clip and with the picture chosen: it can be kept.
      const headers = ['thumb', 'logo'].includes(parts[0]) ? { 'Cache-Control': 'private, max-age=86400' } : {};
      // Saved to the phone under the clip's own name.
      if (parts[0] === 'media' && url.searchParams.has('download')) {
        headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`;
      }
      return this.send(req, res, await serveFile(file, req.headers.range), headers);
    }

    if (url.pathname === '/api/state' && req.method === 'GET') return sendJson(req, res, { value: this.phoneState() });

    if (url.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`retry: 3000\n\nevent: hello\ndata: ${JSON.stringify({ revision: this.revision() })}\n\n`);
      const stream = { res, device: device.id };
      this.streams.add(stream);
      res.on('close', () => this.streams.delete(stream));
      return undefined;
    }

    if (parts[0] === 'api' && parts.length === 2 && req.method === 'POST') {
      // A page of another site cannot add this header without the browser asking first, which this
      // server never answers: no other site can make the phone act here.
      if (req.headers['x-shelf'] !== '1') return this.json(res, 403, { error: this.t('main.denied') });
      try {
        const body = await this.readBody(req);
        const value = await this.act(parts[1], body && typeof body === 'object' ? body : {}, device);
        return this.json(res, 200, { value: value === undefined ? null : value });
      } catch (error) {
        return this.json(res, 200, { error: error.message || String(error) });
      }
    }

    return this.json(res, 404, { error: 'Not found' });
  }
}

module.exports = { Remote, linksDir, DEFAULT_PORT, PATCH_KEYS };
