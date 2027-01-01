// Starts the real server on a spare port with a throwaway data folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fafsb-'));
const PORT = 18000 + Math.floor(Math.random() * 2000);
const BASE = 'http://127.0.0.1:' + PORT;

// a project saved by the first version: folder <id>, files <assetId> + .type
const OLD = 'oldlayoutproject0001';
const OLD_PNG = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A4D00000000049454E44AE426082', 'hex');
fs.mkdirSync(path.join(DATA, 'projects', OLD, 'assets'), { recursive: true });
fs.writeFileSync(path.join(DATA, 'projects', OLD, 'assets', 'abc123xy'), OLD_PNG);
fs.writeFileSync(path.join(DATA, 'projects', OLD, 'assets', 'abc123xy.type'), 'image/png');
fs.writeFileSync(path.join(DATA, 'projects', OLD, 'project.json'), JSON.stringify({
  id: OLD, name: 'Old: Cup?', embedId: 'oldembed0001', created: 1, lastUsed: 2, pass: null, rev: 3,
  draft: { v: 1, layouts: { byId: {}, order: [] }, assets: { abc123xy: { id: 'abc123xy', kind: 'image', name: 'ZLO logo.png', mime: 'image/png' } } },
  published: null,
}));

let server;
test.before(async () => {
  server = spawn(process.execPath, [path.join(ROOT, 'server/index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ADMIN_PASSWORD: 'owner-pass' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(BASE + '/healthz')).ok) return;
    } catch (e) {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(() => {
  server.kill();
  fs.rmSync(DATA, { recursive: true, force: true });
});

function state() {
  return {
    v: 1, viewport: { w: 650, h: 150 },
    fields: { byId: {}, order: [] }, teams: { byId: {}, order: [] }, sync: {},
    layouts: { byId: { L1: { id: 'L1', name: 'Layout 01', order: [], elements: {} } }, order: ['L1'] },
    sets: { byId: {}, order: [] }, routing: {}, atext: {}, assets: {}, fonts: { byId: {}, order: [] },
    counters: { image: 0, inst: {} },
  };
}

const post = (url, body, headers = {}) => fetch(BASE + url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

// Reads server-sent events until `until` returns true.
async function events(url, until, ms = 3000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  let res;
  try {
    res = await fetch(BASE + url, { signal: ctrl.signal });
  } catch (e) {
    clearTimeout(timer);
    return { status: 0, out: [] };
  }
  const out = [];
  if (!res.ok) {
    clearTimeout(timer);
    return { status: res.status, out };
  }
  const reader = res.body.getReader();
  let buf = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += new TextDecoder().decode(value);
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = /^event: (.*)$/m.exec(chunk);
        const data = /^data: (.*)$/m.exec(chunk);
        if (ev && data) out.push({ event: ev[1], data: JSON.parse(data[1]) });
      }
      if (until(out)) break;
    }
  } catch (e) {
    // aborted
  }
  clearTimeout(timer);
  ctrl.abort();
  return { status: res.status, out };
}

test('projects saved by the first version are moved to named folders', async () => {
  const folder = path.join(DATA, 'projects', 'Old Cup');
  assert.equal(fs.existsSync(path.join(DATA, 'projects', OLD)), false);
  const saved = fs.readFileSync(path.join(folder, 'project.json'), 'utf8');
  assert.match(saved, /\n  "id": "oldlayoutproject0001",\n/);
  assert.deepEqual(JSON.parse(saved).files, { abc123xy: { file: 'ZLO logo.png', mime: 'image/png' } });
  assert.deepEqual(fs.readdirSync(path.join(folder, 'assets')), ['ZLO logo.png']);
  const r = await fetch(BASE + '/a/oldembed0001/abc123xy');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
});

test('create, edit, publish, OBS', async () => {
  const id = 'abcdefghijklmnop1234';
  let r = await post('/api/projects', { id, state: state() });
  assert.equal(r.status, 200);
  const created = await r.json();
  assert.ok(created.embedId);
  // twice is refused
  assert.equal((await post('/api/projects', { id, state: state() })).status, 409);

  // the stream sends a snapshot, then every batch
  const listen = events('/api/p/' + id + '/events', (o) => o.some((e) => e.event === 'ops'));
  await new Promise((res) => setTimeout(res, 400));
  r = await post('/api/p/' + id + '/ops', { client: 'c1', seq: 1, ops: [{ p: ['atext', 'f1'], v: 'SEMI' }] });
  assert.equal(r.status, 200);
  const got = await listen;
  assert.equal(got.out[0].event, 'snapshot');
  const ops = got.out.find((e) => e.event === 'ops');
  assert.deepEqual(ops.data.ops, [{ p: ['atext', 'f1'], v: 'SEMI' }]);
  assert.equal(ops.data.client, 'c1');

  // bad operations are refused
  assert.equal((await post('/api/p/' + id + '/ops', { ops: [{ p: ['__proto__', 'x'], v: 1 }] })).status, 400);

  // OBS shows nothing until a push, then the pushed state
  let obs = await (await fetch(BASE + '/api/obs/' + created.embedId)).json();
  assert.equal(obs.pub, null);
  assert.equal((await post('/api/p/' + id + '/publish', { layoutId: 'nope' })).status, 400);
  assert.equal((await post('/api/p/' + id + '/publish', { layoutId: 'L1' })).status, 200);
  obs = await (await fetch(BASE + '/api/obs/' + created.embedId)).json();
  assert.equal(obs.pub.layoutId, 'L1');
  assert.equal(obs.pub.state.atext.f1, 'SEMI');

  // a later edit does not reach OBS until pushed again
  await post('/api/p/' + id + '/ops', { client: 'c1', seq: 2, ops: [{ p: ['atext', 'f1'], v: 'FINAL' }] });
  obs = await (await fetch(BASE + '/api/obs/' + created.embedId)).json();
  assert.equal(obs.pub.state.atext.f1, 'SEMI');
});

test('password', async () => {
  const id = 'passwordprojectxyz12';
  await post('/api/projects', { id, state: state() });
  const { token } = await (await post('/api/p/' + id + '/password', { password: 'hunter2' })).json();
  assert.ok(token);
  assert.equal((await (await fetch(BASE + '/api/p/' + id + '/meta')).json()).hasPassword, true);
  // without the token: refused
  assert.equal((await post('/api/p/' + id + '/ops', { ops: [{ p: ['atext', 'a'], v: 'x' }] })).status, 401);
  assert.equal((await events('/api/p/' + id + '/events', () => true, 3000)).status, 401);
  // wrong password, right password
  assert.equal((await post('/api/p/' + id + '/auth', { password: 'nope' })).status, 403);
  const ok = await (await post('/api/p/' + id + '/auth', { password: 'hunter2' })).json();
  assert.equal(ok.token, token);
  assert.equal((await post('/api/p/' + id + '/ops', { ops: [{ p: ['atext', 'a'], v: 'x' }] }, { 'X-Editor-Token': token })).status, 200);
  // a new password locks the old token out
  const changed = await (await post('/api/p/' + id + '/password', { password: 'other' }, { 'X-Editor-Token': token })).json();
  assert.notEqual(changed.token, token);
  assert.equal((await post('/api/p/' + id + '/ops', { ops: [{ p: ['atext', 'a'], v: 'y' }] }, { 'X-Editor-Token': token })).status, 401);
});

test('uploads: images and fonts only, served safely', async () => {
  const id = 'uploadprojectabcdefg';
  const { embedId } = await (await post('/api/projects', { id, state: state() })).json();
  const png = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A4D00000000049454E44AE426082', 'hex');
  let r = await fetch(BASE + '/api/p/' + id + '/assets/img00001', { method: 'POST', body: png, headers: { 'X-Name': encodeURIComponent('Zlö logo.PNG') } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).kind, 'image');
  // kept under its own name, as what it really is; the same name again gets a number
  r = await fetch(BASE + '/api/p/' + id + '/assets/img00002', { method: 'POST', body: png, headers: { 'X-Name': encodeURIComponent('Zlö logo.jpg') } });
  assert.equal(r.status, 200);
  // the project's folder: the one whose project.json has this id
  const folder = fs.readdirSync(path.join(DATA, 'projects')).map((d) => path.join(DATA, 'projects', d))
    .find((d) => JSON.parse(fs.readFileSync(path.join(d, 'project.json'), 'utf8')).id === id);
  assert.deepEqual(fs.readdirSync(path.join(folder, 'assets')).sort(), ['Zlö logo-2.png', 'Zlö logo.png'].sort());
  r = await fetch(BASE + '/a/' + embedId + '/img00001');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  // a page pretending to be an image is refused
  r = await fetch(BASE + '/api/p/' + id + '/assets/evil0001', { method: 'POST', body: '<html><script>alert(1)</script>', headers: { 'X-Name': 'x.png' } });
  assert.equal(r.status, 415);
});

test('pages', async () => {
  for (const p of ['/', '/p/abcdefghijklmnop1234', '/obs/whatever']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-type'), /text\/html/);
  }
});

test('project folders follow the name; a server has no project list', async () => {
  const dirs = () => fs.readdirSync(path.join(DATA, 'projects'));
  const id = 'listprojectabcdefgh1';
  await post('/api/projects', { id, state: state() });
  // new projects are Project 1, Project 2...: no two share a name
  const named = dirs().filter((d) => /^Project \d+$/.test(d));
  assert.ok(named.length >= 1);
  // the list is only for the PC running the app: on a server every
  // request behind a reverse proxy would come from this machine
  assert.equal((await fetch(BASE + '/api/projects')).status, 403);
  assert.equal((await post('/api/p/' + id + '/name', { name: 'LOTS 2026: Finals?' })).status, 200);
  assert.equal(fs.existsSync(path.join(DATA, 'projects', 'LOTS 2026 Finals', 'project.json')), true);
  // a second project with the same name gets its own folder
  const id2 = 'listprojectabcdefgh2';
  await post('/api/projects', { id: id2, state: state() });
  await post('/api/p/' + id2 + '/name', { name: 'LOTS 2026 Finals' });
  assert.equal(fs.existsSync(path.join(DATA, 'projects', 'LOTS 2026 Finals-2', 'project.json')), true);
  // on a server editors only take a project off their own list: the
  // server's owner deletes it
  assert.equal((await fetch(BASE + '/api/p/' + id, { method: 'DELETE' })).status, 403);
  assert.equal((await (await fetch(BASE + '/api/p/' + id + '/meta')).json()).exists, true);
});

test('the server owner sees and deletes every project', async () => {
  const id = 'ownerprojectabcdefg1';
  await post('/api/projects', { id, state: state() });
  await post('/api/p/' + id + '/password', { password: 'secret' });
  // nothing without the owner's password
  assert.equal((await fetch(BASE + '/api/admin/projects')).status, 401);
  assert.equal((await fetch(BASE + '/api/admin/projects', { headers: { 'X-Admin-Token': 'nope' } })).status, 401);
  assert.equal((await post('/api/admin/login', { password: 'wrong' })).status, 403);
  const { token } = await (await post('/api/admin/login', { password: 'owner-pass' })).json();
  assert.ok(token);
  const list = (await (await fetch(BASE + '/api/admin/projects', { headers: { 'X-Admin-Token': token } })).json()).projects;
  const mine = list.find((p) => p.id === id);
  assert.ok(mine);
  assert.equal(mine.hasPassword, true);
  assert.ok(mine.size > 0);
  assert.ok(mine.created > 0);
  // every project, password or not
  assert.ok(list.length >= 2);
  const folder = path.join(DATA, 'projects', mine.name);
  assert.equal(fs.existsSync(folder), true);
  const del = await fetch(BASE + '/api/admin/projects/' + id, { method: 'DELETE', headers: { 'X-Admin-Token': token } });
  assert.equal(del.status, 200);
  assert.equal((await (await fetch(BASE + '/api/p/' + id + '/meta')).json()).exists, false);
  assert.equal(fs.existsSync(folder), false);
  assert.equal((await fetch(BASE + '/admin')).status, 200);
});

test('link info', async () => {
  const info = await (await fetch(BASE + '/api/info')).json();
  assert.equal(info.desktop, false);
  assert.equal(info.host, false);
  assert.equal(info.publicUrl, '');
});
