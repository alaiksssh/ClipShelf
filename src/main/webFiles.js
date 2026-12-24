// The files of the phone page, sent once and kept by the phone. The page is some twenty small modules
// that import each other: asked one after the other and again at every visit, they made most of the wait
// away from home. Their address now holds a mark of their content (v/<mark>/...): the phone keeps them for
// good, and a new version has new addresses. The page lists every module at once, so they come together,
// and all of them travel compressed.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json',
};
const PACKED = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.json']);
const PREFIX = /^v\/([0-9a-f]{12})\//;
const IMPORT = /^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*'(\.[^']+)'/gm;

const takesGzip = (req) => /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));

class WebFiles {
  /** `source` is src/; `dirs` and `files` are what the phone may load of it; `page` and `entry` its page and first module. */
  constructor({ source, dirs, files, page, entry }) {
    Object.assign(this, { source, dirs, files, pageFile: page, entry });
    this.kept = new Map();
    this.built = null;
  }

  allows(relative) {
    return !relative.includes('..') && (this.files.includes(relative) || this.dirs.some((dir) => relative.startsWith(dir)));
  }

  /** A file read once: { type, body, gzip }, or null when there is none. */
  read(relative) {
    if (this.kept.has(relative)) return this.kept.get(relative);
    let body;
    try {
      body = fs.readFileSync(path.join(this.source, relative));
    } catch {
      return null;
    }
    const extension = path.extname(relative).toLowerCase();
    const file = { type: TYPES[extension] || 'application/octet-stream', body, gzip: PACKED.has(extension) ? zlib.gzipSync(body) : null };
    this.kept.set(relative, file);
    return file;
  }

  /** The modules the page needs, the first one included, by following their imports. */
  modules() {
    const found = [];
    const visit = (relative) => {
      if (found.includes(relative)) return;
      const file = this.allows(relative) && this.read(relative);
      if (!file) return;
      found.push(relative);
      for (const [, target] of file.body.toString('utf8').matchAll(IMPORT)) visit(path.posix.join(path.posix.dirname(relative), target));
    };
    visit(this.entry);
    return found;
  }

  /** The page with the marked addresses, and the mark. Made at the first request. */
  build() {
    if (this.built) return this.built;
    const hash = createHash('sha256');
    const add = (relative) => hash.update(relative).update(this.read(relative)?.body || '');
    this.files.forEach(add);
    for (const dir of this.dirs) {
      const names = fs.readdirSync(path.join(this.source, dir), { recursive: true }).map((name) => dir + String(name).split(path.sep).join('/'));
      for (const name of names.sort()) if (TYPES[path.extname(name).toLowerCase()]) add(name);
    }
    const mark = hash.digest('hex').slice(0, 12);
    const preloads = this.modules().map((name) => `  <link rel="modulepreload" href="v/${mark}/${name}">\n`).join('');
    const html = this.read(this.pageFile).body.toString('utf8')
      .replace(/(href|src)="ui\//g, `$1="v/${mark}/ui/`)
      .replace('</head>', () => `${preloads}</head>`);
    this.built = { mark, html };
    return this.built;
  }

  sendPage(req, res, headers = {}) {
    // Sent plain: HubStation adds its switcher of tools to it.
    const body = Buffer.from(this.build().html);
    res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Content-Length': body.length, 'Cache-Control': 'no-cache', ...headers });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  /** Sends the file at `relative` (its address without the first slash). False when it is not one of the page's. */
  send(req, res, relative) {
    const mark = PREFIX.exec(relative)?.[1] || '';
    const name = relative.replace(PREFIX, '');
    const file = this.allows(name) && this.read(name);
    if (!file) return false;
    const gzip = file.gzip && takesGzip(req);
    const body = gzip ? file.gzip : file.body;
    res.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': body.length,
      Vary: 'Accept-Encoding',
      // A page of the version before may still ask with the old mark: it gets the file, but does not keep it.
      'Cache-Control': mark && mark === this.build().mark ? 'private, max-age=31536000, immutable' : 'no-cache',
      ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }
}

/** A JSON answer, compressed when the phone takes it: the list of a whole library is mostly repeated words. */
async function sendJson(req, res, data) {
  let body = Buffer.from(JSON.stringify(data));
  const gzip = body.length > 2048 && takesGzip(req);
  if (gzip) body = await new Promise((resolve, reject) => { zlib.gzip(body, { level: 5 }, (error, out) => (error ? reject(error) : resolve(out))); });
  if (res.destroyed) return;
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
    'Content-Length': body.length,
    ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
  });
  res.end(body);
}

module.exports = { WebFiles, sendJson };
