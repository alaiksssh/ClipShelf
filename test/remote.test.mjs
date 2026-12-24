import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Remote } = require('../src/main/remote');
const { phoneMode } = require('../src/main/derived');

const fakeStore = (data = {}) => ({ data, saves: 0, save() { this.saves += 1; } });

const PHONE = '0123456789abcdef';

/** A server on a free port of this PC, with a library of three clips, one still being recorded. */
async function setup({ links = '' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipshelf-remote-'));
  const root = path.join(dir, 'Clips');
  fs.mkdirSync(root, { recursive: true });
  const write = (file, text) => {
    fs.writeFileSync(file, text);
    return file;
  };
  const clips = [
    {
      id: 'a1', key: 'ka', name: 'Ace', root, path: write(path.join(root, 'Ace.mkv'), '0123456789'), codec: 'h264',
      audio: [{ codec: 'aac' }], tags: [], game: 'Valorant', duration: 30,
      moments: [{ kind: 'kill', time: 1 }, { kind: 'kill', time: 2 }, { kind: 'death', time: 3 }, { kind: 'mark', time: 4 }],
      edit: { pieces: [] },
    },
    { id: 'b2', key: 'kb', name: 'Clutch', root, path: write(path.join(root, 'Clutch.mp4'), 'clutch'), codec: 'h264', audio: [{ codec: 'aac' }], tags: [], game: 'Valorant', duration: 20, moments: [] },
    { id: 'c3', key: '', name: 'Live', root, path: write(path.join(root, 'Live.mkv'), ''), busy: true, audio: [], tags: [], game: '', duration: 0, moments: [] },
  ];
  const thumb = write(path.join(dir, 'thumb.jpg'), 'thumb');
  const logo = write(path.join(dir, 'valorant.png'), 'logo');
  const copy = write(path.join(dir, 'copy.mp4'), 'copy');
  const settings = fakeStore({ folders: [root] });
  const library = {
    get(id) {
      const clip = clips.find((item) => item.id === id);
      if (!clip) throw new Error('clip.notFound');
      return clip;
    },
    thumbOf: () => null,
  };
  const calls = [];
  const record = (name) => async (...args) => {
    calls.push([name, ...args]);
    if (name === 'phoneCopy') args[2](0.5);
    return null;
  };
  const actions = Object.fromEntries(['update', 'rename', 'trash', 'addCategory', 'renameCategory', 'removeCategory', 'addTag',
    'renameTag', 'removeTag', 'phoneCopy', 'cancelCopy'].map((name) => [name, record(name)]));
  const remote = new Remote({
    settings,
    library,
    derived: { thumb: async () => thumb, readyPhoneCopy: async (clip, mode) => (clip.id === 'a1' && mode === 'remux' ? copy : null) },
    icons: { fileOf: (slug) => (slug === 'valorant' ? logo : null) },
    state: () => ({
      version: '9.9.9', scanned: true, theme: 'grey', accent: 'cyan', categories: [], categoryLooks: {}, tagColors: {}, tags: [],
      games: [{ name: 'Valorant', source: 'user' }], logos: { valorant: 1 }, clips, exportDir: 'C:\\secret',
    }),
    actions,
    language: () => 'fr',
    t: (key) => key,
    version: '9.9.9',
    links,
    port: 0,
  });
  await remote.start();
  const base = `http://127.0.0.1:${remote.server.address().port}`;
  // What HubStation adds to every request of the phone: the key of this run and the phone's id.
  let hub = { 'x-hub-key': remote.key, 'x-hub-device': PHONE };
  const get = (url, headers = {}) => fetch(base + url, { headers: { ...hub, ...headers } });
  const post = (name, body, headers = { 'X-Shelf': '1' }) => fetch(`${base}/api/${name}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...hub, ...headers }, body: JSON.stringify(body),
  });
  const as = (headers) => { hub = headers; };
  const done = async () => {
    await remote.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { remote, clips, calls, get, post, as, done };
}

test('only HubStation, with the key of this run, gets anything: the page included', async () => {
  const { remote, get, as, done } = await setup();
  try {
    assert.equal(remote.server.address().address, '127.0.0.1', 'never on the network');
    for (const headers of [{}, { 'x-hub-key': 'x'.repeat(43), 'x-hub-device': PHONE }, { 'x-hub-key': remote.key }, { 'x-hub-key': remote.key, 'x-hub-device': 'phone' }]) {
      as(headers);
      for (const url of ['/', '/api/hello', '/api/state', '/media/a1', '/thumb/a1', '/logo/valorant', '/ui/remote/phone.js']) {
        assert.equal((await get(url)).status, 403, `${url} with ${JSON.stringify(headers)}`);
      }
    }
    as({ 'x-hub-key': remote.key, 'x-hub-device': PHONE });
    assert.equal((await get('/api/state')).status, 200);
    assert.deepEqual((await (await get('/api/hello')).json()).value, { language: 'fr', paired: true });
  } finally {
    await done();
  }
});

test('the link for HubStation: written only when HubStation is on this PC, removed at the end', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipshelf-link-'));
  const links = path.join(dir, 'HubStation', 'links');
  const absent = await setup({ links });
  try {
    assert.equal(fs.existsSync(links), false, 'no HubStation: nothing written');
    assert.equal(absent.remote.view().linked, false);
  } finally {
    await absent.done();
  }
  fs.mkdirSync(path.dirname(links), { recursive: true });
  const { remote, done } = await setup({ links });
  const file = path.join(links, 'clipshelf.json');
  try {
    const link = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([link.id, link.port, link.key, link.pid, link.version], ['clipshelf', remote.server.address().port, remote.key, process.pid, '9.9.9']);
    assert.equal(remote.view().linked, true);
    assert.equal(JSON.stringify(remote.view()).includes(remote.key), false, 'the settings page never gets the key');
  } finally {
    await done();
  }
  assert.equal(fs.existsSync(file), false, 'removed when ClipShelf stops');
  // Another run's link is left alone.
  fs.writeFileSync(file, JSON.stringify({ id: 'clipshelf', pid: process.pid + 1 }));
  const other = await setup({ links });
  fs.writeFileSync(file, JSON.stringify({ id: 'clipshelf', pid: process.pid + 1 }));
  await other.done();
  assert.equal(fs.existsSync(file), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the phone gets the clips trimmed: no paths, no montage, the moments, how to play them', async () => {
  const { get, done } = await setup();
  try {
    const state = (await (await get('/api/state')).json()).value;
    assert.equal(JSON.stringify(state).includes('Clips'), false, 'no folder of the PC');
    assert.equal('exportDir' in state, false);
    assert.deepEqual(state.games, ['Valorant']);
    const [ace, clutch, live] = state.clips;
    assert.equal('path' in ace || 'edit' in ace || 'audio' in ace, false);
    assert.deepEqual([ace.ext, ace.play], ['mkv', 'remux']);
    assert.deepEqual(ace.moments.map((item) => item.kind), ['kill', 'kill', 'death', 'mark']);
    assert.equal(clutch.play, 'direct');
    assert.equal('play' in live, false, 'a clip being recorded cannot be played yet');
  } finally {
    await done();
  }
});

test('what Safari on an iPhone plays as it is, and what needs a copy', () => {
  const clip = (file, codec, sound) => ({ path: file, codec, audio: sound ? [{ codec: sound }] : [] });
  assert.equal(phoneMode(clip('a.mp4', 'h264', 'aac')), 'direct');
  assert.equal(phoneMode(clip('a.MOV', 'hevc', null)), 'direct');
  assert.equal(phoneMode(clip('a.mkv', 'h264', 'aac')), 'remux', 'OBS records MKV by default');
  assert.equal(phoneMode(clip('a.mp4', 'h264', 'opus')), 'remux');
  assert.equal(phoneMode(clip('a.mp4', 'av1', 'aac')), 'encode');
  assert.equal(phoneMode(clip('a.webm', 'vp9', 'opus')), 'encode');
});

test('clips, pictures, logos and copies are served by id, with ranges', async () => {
  const { get, done } = await setup();
  try {
    const part = await get('/media/a1', { range: 'bytes=2-5' });
    assert.equal(part.status, 206);
    assert.equal(await part.text(), '2345');
    assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
    const saved = await get('/media/b2?download');
    assert.match(saved.headers.get('content-disposition'), /attachment; filename\*=UTF-8''Clutch\.mp4/);
    const thumb = await get('/thumb/a1?ka');
    assert.equal(await thumb.text(), 'thumb');
    assert.match(thumb.headers.get('cache-control'), /private/);
    assert.equal(await (await get('/logo/valorant?1')).text(), 'logo');
    assert.equal((await get('/logo/minecraft')).status, 404);
    assert.equal(await (await get('/play/a1/remux')).text(), 'copy');
    assert.equal((await get('/play/b2/remux')).status, 404, 'no copy made yet');
    assert.equal((await get('/play/a1/other')).status, 404);
    assert.equal((await get('/media/c3')).status, 404, 'still being recorded');
    assert.equal((await get('/thumb/c3')).status, 404);
    assert.equal((await get('/media/zz')).status, 404);
  } finally {
    await done();
  }
});

test('changes need the header no other site can send, and only allowed details of a clip change', async () => {
  const { post, calls, done } = await setup();
  try {
    assert.equal((await post('update', { ids: ['a1'], patch: { favorite: true } }, {})).status, 403);
    await post('update', { ids: ['a1'], patch: { favorite: true, edit: { pieces: [] }, thumb: 3, category: 'Été', game: 'Minecraft' } });
    assert.deepEqual(calls.at(-1), ['update', ['a1'], { favorite: true, category: 'Été', game: 'Minecraft' }]);
    assert.equal((await (await post('update', { ids: ['zz'], patch: { favorite: true } })).json()).error, 'clip.notFound');
    assert.equal((await (await post('trash', { ids: 'a1' })).json()).error, 'clip.notFound');
    assert.equal((await (await post('export', { id: 'a1' })).json()).error, 'main.denied');
    assert.equal((await (await post('overwrite', { id: 'a1' })).json()).error, 'main.denied');
    // A copy for the phone: only the two kinds there are, and its progress goes to that phone.
    assert.equal((await (await post('phoneCopy', { id: 'a1', mode: 'rm -rf' })).json()).value, 'remux');
    assert.equal((await (await post('phoneCopy', { id: 'a1', mode: 'encode' })).json()).value, 'encode');
    assert.deepEqual(calls.at(-1).slice(0, 3), ['phoneCopy', 'a1', 'encode']);
  } finally {
    await done();
  }
});

test('the page and its modules are served, nothing else of the app or the disk', async () => {
  const { get, done } = await setup();
  try {
    const page = await get('/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal((await get('/ui/remote/phone.js')).status, 200);
    assert.equal((await get('/shared/i18n.mjs')).status, 200);
    assert.equal((await get('/ui/js/icons.js')).status, 200);
    // Refused: not found, never the file.
    for (const url of ['/ui/js/library.js', '/main/main.js', '/ui/remote/../../main/main.js', '/ui/remote/..%2f..%2fmain%2fmain.js',
      '/ui/remote/..%5c..%5cmain%5cmain.js', '/logo/..%2f..%2fmain%2fmain.js']) {
      const response = await get(url);
      assert.equal(response.status, 404, url);
      assert.equal((await response.text()).includes('require('), false, url);
    }
  } finally {
    await done();
  }
});

test('stopped, the server closes', async () => {
  const { remote, done } = await setup();
  try {
    await remote.stop();
    assert.equal(remote.server, null);
    assert.equal(remote.view().running, false);
  } finally {
    await done();
  }
});

test('the page is quick to load again: modules listed, compressed, and kept by the phone for good', async () => {
  const { remote, get, done } = await setup();
  try {
    const html = await (await get('/')).text();
    const [, mark] = /src="v\/([0-9a-f]{12})\/ui\/remote\/phone\.js"/.exec(html);
    for (const name of ['ui/remote/viewer.js', 'shared/i18n.mjs', 'shared/locales/fr.mjs', 'ui/js/icons.js']) {
      assert.ok(html.includes(`<link rel="modulepreload" href="v/${mark}/${name}">`), name);
    }
    const kept = await get(`/v/${mark}/ui/remote/phone.js`, { 'accept-encoding': 'gzip' });
    assert.match(kept.headers.get('cache-control'), /immutable/);
    assert.equal(kept.headers.get('content-encoding'), 'gzip');
    assert.equal(await kept.text(), fs.readFileSync(new URL('../src/ui/remote/phone.js', import.meta.url), 'utf8'));
    const old = await get('/v/000000000000/ui/remote/phone.js', { 'accept-encoding': 'identity' });
    assert.deepEqual([old.status, old.headers.get('cache-control'), old.headers.get('content-encoding')], [200, 'no-cache', null]);
    for (const url of [`/v/${mark}/main/main.js`, `/v/${mark}/ui/remote/..%2f..%2fmain%2fmain.js`]) assert.equal((await get(url)).status, 404, url);

    // The stream says where the PC is, so that a phone only reads the state again after a change.
    const { revision } = (await (await get('/api/state')).json()).value;
    const hello = async () => {
      const response = await get('/api/events');
      const reader = response.body.getReader();
      const text = Buffer.from((await reader.read()).value).toString();
      await reader.cancel();
      return JSON.parse(/event: hello\ndata: (.*)/.exec(text)[1]).revision;
    };
    assert.equal(await hello(), revision);
    remote.changed();
    assert.notEqual(await hello(), revision);
  } finally {
    await done();
  }
});
