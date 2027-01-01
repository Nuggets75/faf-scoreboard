// FAF Scoreboard server: the editor and OBS pages, project storage, live sync
// between editors (Server-Sent Events down, POSTed operations up), pushing to
// OBS, uploads and tournament imports. Plain Node, no dependencies.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyOp, validOp } from '../shared/ops.js';
import * as store from './store.js';
import { importChallonge, importFaf } from './imports.js';

const PORT = Number(process.env.PORT || 8097);
// the Windows app: one exe started on the caster's PC (server/desktop.js)
const DESKTOP = process.env.FAFSB_DESKTOP === '1';
const ROOT = DESKTOP ? process.cwd() : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
// in the app the pages are inside the exe
const embedded = typeof globalThis.FAFSB_STATIC === 'function' ? globalThis.FAFSB_STATIC : null;
const MAX_STATE = 5 * 1024 * 1024;        // a project's state, as JSON
const MAX_OPS_BODY = 2 * 1024 * 1024;
const MAX_ASSET = 15 * 1024 * 1024;
const HEARTBEAT = 15000;   // a ping event, so editors notice a stalled connection
// the address in the share links: set by hand on a server, else this PC's
// public IP (found at start) when the app runs on a PC
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
let publicUrl = PUBLIC_URL;
// the server's owner: sees and deletes every project on /admin
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

// ------------------------------------------------------------ helpers

function send(res, status, body, headers) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }, headers || {}));
  res.end(data);
}

function fail(res, status, message) {
  send(res, status, { error: message });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJSON(req, limit) {
  const buf = await readBody(req, limit || MAX_OPS_BODY);
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch (e) {
    throw Object.assign(new Error('Bad JSON'), { status: 400 });
  }
}

function validState(s) {
  return s && typeof s === 'object' && !Array.isArray(s) && s.v === 1 &&
    s.layouts && typeof s.layouts === 'object' && JSON.stringify(s).length <= MAX_STATE;
}

function sseOpen(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write('retry: 2000\n\n');
}

function sseSend(res, event, data) {
  res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
}

function broadcast(set, event, data) {
  const msg = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
  for (const c of set) c.res.write(msg);
}

function editorToken(req, url) {
  return req.headers['x-editor-token'] || url.searchParams.get('token') || '';
}

// The project for an editor request, or an error response.
function editorProject(req, res, url, id) {
  const p = store.load(id);
  if (!p) {
    fail(res, 404, 'Project not found');
    return null;
  }
  if (!store.tokenOk(p, editorToken(req, url))) {
    fail(res, 401, 'Password required');
    return null;
  }
  p.lastActive = Date.now();
  store.touch(p);
  return p;
}

function fromThisPC(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

// The PC running the app sees its project list. A server has no such PC:
// behind a reverse proxy every request would come from this machine.
function isHost(req) {
  return DESKTOP && fromThisPC(req);
}

// ------------------------------------------------------------ the owner

function adminToken() {
  return crypto.createHmac('sha256', store.SECRET).update('admin:' + ADMIN_PASSWORD).digest('hex').slice(0, 40);
}

function sameText(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function isAdmin(req) {
  return !!ADMIN_PASSWORD && sameText(req.headers['x-admin-token'], adminToken());
}

function pubView(p) {
  return p.published ? { rev: p.published.rev, at: p.published.at, layoutId: p.published.layoutId, state: p.published.state } : null;
}

// What an uploaded file really is, from its first bytes; nothing else is stored.
function sniff(buf, name) {
  const b = buf;
  const ascii = (i, n) => b.slice(i, i + n).toString('latin1');
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return { kind: 'image', mime: 'image/png' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' };
  if (ascii(0, 4) === 'GIF8') return { kind: 'image', mime: 'image/gif' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return { kind: 'image', mime: 'image/webp' };
  if (ascii(0, 4) === 'wOFF') return { kind: 'font', mime: 'font/woff' };
  if (ascii(0, 4) === 'wOF2') return { kind: 'font', mime: 'font/woff2' };
  if (ascii(0, 4) === 'OTTO') return { kind: 'font', mime: 'font/otf' };
  if (b.length >= 4 && b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) return { kind: 'font', mime: 'font/ttf' };
  if (ascii(0, 4) === 'true' || ascii(0, 4) === 'ttcf') return { kind: 'font', mime: 'font/ttf' };
  const head = b.slice(0, 512).toString('utf8').trimStart();
  if (/\.svg$/i.test(name || '') && (head.startsWith('<svg') || head.startsWith('<?xml'))) return { kind: 'image', mime: 'image/svg+xml' };
  return null;
}

// ------------------------------------------------------------ static files

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.json': 'application/json',
};

function readStatic(rel, cb) {
  if (embedded) {
    const data = embedded(rel);
    return data ? cb(null, data) : cb(new Error('missing'));
  }
  const file = path.normalize(path.join(DIST, rel));
  if (!file.startsWith(DIST + path.sep)) return cb(new Error('outside'));
  fs.readFile(file, cb);
}

function serveFile(res, rel, immutable) {
  readStatic(rel, (err, data) => {
    if (err) return fail(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(rel)] || 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(data);
  });
}

function serveStatic(req, res, url) {
  const p = url.pathname;
  if (p === '/' || p === '/admin' || /^\/p\/[A-Za-z0-9]+\/?$/.test(p)) return serveFile(res, 'index.html');
  if (/^\/obs\/[A-Za-z0-9]+\/?$/.test(p)) return serveFile(res, 'obs.html');
  const rel = path.posix.normalize(p).replace(/^\/+/, '');
  if (!rel || rel.startsWith('..')) return fail(res, 404, 'Not found');
  return serveFile(res, rel, p.startsWith('/assets/'));
}

// ------------------------------------------------------------ API

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean);   // ['api', ...]
  const method = req.method;

  // a new, empty project
  if (parts[1] === 'projects' && parts.length === 2 && method === 'POST') {
    const b = await readJSON(req, MAX_STATE + 65536);
    const id = String(b.id || '');
    if (!store.ID_RE.test(id)) return fail(res, 400, 'Bad project id');
    if (store.exists(id)) return fail(res, 409, 'Project exists');
    if (!validState(b.state)) return fail(res, 400, 'Bad project data');
    const p = store.create(id, b.state);
    return send(res, 200, { id: p.id, embedId: p.embedId, rev: p.rev });
  }

  // The project list is only for the PC the app runs on: other PCs get the
  // editor link of one project, not the others.
  if (parts[1] === 'projects' && parts.length === 2 && method === 'GET') {
    if (!isHost(req)) return fail(res, 403, 'Only on the PC running FAF Scoreboard');
    return send(res, 200, { projects: store.list() });
  }

  // where the share links point, and whether this browser runs on the app's PC
  if (parts[1] === 'info' && method === 'GET') {
    return send(res, 200, { desktop: DESKTOP, host: isHost(req), publicUrl, fixed: !!PUBLIC_URL, lan: lanAddresses() });
  }

  // The server's owner: every project, to delete the ones nobody needs.
  if (parts[1] === 'admin') {
    if (parts[2] === 'login' && method === 'POST') {
      if (!ADMIN_PASSWORD) return fail(res, 404, 'Not set up: start the server with ADMIN_PASSWORD set');
      const b = await readJSON(req, 4096);
      if (!sameText(b.password, ADMIN_PASSWORD)) {
        await new Promise((r) => setTimeout(r, 800));
        return fail(res, 403, 'Wrong password');
      }
      return send(res, 200, { token: adminToken() });
    }
    if (!isAdmin(req)) return fail(res, ADMIN_PASSWORD ? 401 : 404, ADMIN_PASSWORD ? 'Password required' : 'Not set up');
    if (parts[2] === 'projects' && parts.length === 3 && method === 'GET') {
      return send(res, 200, { projects: store.details() });
    }
    if (parts[2] === 'projects' && parts.length === 4 && method === 'DELETE') {
      return store.remove(parts[3]) ? send(res, 200, { ok: true }) : fail(res, 404, 'Project not found');
    }
    return fail(res, 404, 'Not found');
  }

  if (parts[1] === 'p' && parts.length >= 3) {
    const id = parts[2];
    const sub = parts[3] || '';

    if (sub === 'meta' && method === 'GET') {
      const p = store.load(id);
      if (!p) return send(res, 200, { exists: false, host: isHost(req) });
      return send(res, 200, { exists: true, hasPassword: !!p.pass, host: isHost(req) });
    }

    // On a PC only that PC deletes its projects; on a server only its owner
    // (the admin page): everyone else takes a project off their own list.
    if (!sub && method === 'DELETE') {
      if (!isHost(req)) return fail(res, 403, DESKTOP ? 'Only on the PC running FAF Scoreboard' : 'Only the server\'s owner deletes projects');
      return store.remove(id) ? send(res, 200, { ok: true }) : fail(res, 404, 'Project not found');
    }

    if (sub === 'name' && method === 'POST') {
      const p = editorProject(req, res, url, id);
      if (!p) return;
      const b = await readJSON(req, 4096);
      const name = String(b.name || '').trim().slice(0, 60);
      if (!name) return fail(res, 400, 'Empty name');
      store.rename(p, name);
      broadcast(p.clients, 'name', { name });
      return send(res, 200, { ok: true, name });
    }

    if (sub === 'auth' && method === 'POST') {
      const p = store.load(id);
      if (!p) return fail(res, 404, 'Project not found');
      const b = await readJSON(req, 4096);
      // a wrong password costs a moment, so guessing is slow
      if (!store.checkPassword(p, b.password)) {
        await new Promise((r) => setTimeout(r, 800));
        return fail(res, 403, 'Wrong password');
      }
      return send(res, 200, { token: store.tokenFor(p) });
    }

    if (sub === 'events' && method === 'GET') {
      const p = editorProject(req, res, url, id);
      if (!p) return;
      sseOpen(res);
      const client = { res, id: url.searchParams.get('client') || '' };
      p.clients.add(client);
      store.touch(p, true);
      sseSend(res, 'snapshot', { rev: p.rev, state: p.draft, embedId: p.embedId, hasPassword: !!p.pass, pub: pubView(p), name: p.name });
      const beat = setInterval(() => sseSend(res, 'ping', { rev: p.rev }), HEARTBEAT);
      req.on('close', () => {
        clearInterval(beat);
        p.clients.delete(client);
      });
      return;
    }

    if (sub === 'ops' && method === 'POST') {
      const p = editorProject(req, res, url, id);
      if (!p) return;
      const b = await readJSON(req, MAX_OPS_BODY);
      const ops = Array.isArray(b.ops) ? b.ops : [];
      if (!ops.length || ops.length > 2000 || !ops.every(validOp)) return fail(res, 400, 'Bad operations');
      let next = p.draft;
      for (const op of ops) next = applyOp(next, op);
      if (!validState(next)) return fail(res, 413, 'The project would be too large');
      p.draft = next;
      p.rev += 1;
      store.save(p);
      broadcast(p.clients, 'ops', { rev: p.rev, client: String(b.client || ''), seq: b.seq || 0, ops });
      return send(res, 200, { rev: p.rev });
    }

    if (sub === 'publish' && method === 'POST') {
      const p = editorProject(req, res, url, id);
      if (!p) return;
      const b = await readJSON(req, 4096);
      const layoutId = String(b.layoutId || '');
      if (!p.draft.layouts.byId || !p.draft.layouts.byId[layoutId]) return fail(res, 400, 'Unknown layout');
      p.published = {
        rev: (p.published ? p.published.rev : 0) + 1,
        at: Date.now(),
        layoutId,
        state: JSON.parse(JSON.stringify(p.draft)),
      };
      store.save(p);
      const view = pubView(p);
      broadcast(p.obs, 'published', view);
      broadcast(p.clients, 'pub', view);
      return send(res, 200, { rev: p.published.rev });
    }

    if (sub === 'password' && method === 'POST') {
      const p = editorProject(req, res, url, id);
      if (!p) return;
      const b = await readJSON(req, 4096);
      const pw = String(b.password || '');
      p.pass = pw ? store.hashPassword(pw) : null;
      store.save(p);
      broadcast(p.clients, 'pass', { hasPassword: !!p.pass });
      return send(res, 200, { token: store.tokenFor(p), hasPassword: !!p.pass });
    }

    if (sub === 'assets' && parts.length === 5 && method === 'POST') {
      const p = editorProject(req, res, url, id);
      if (!p) return;
      const assetId = parts[4];
      if (!store.ASSET_RE.test(assetId)) return fail(res, 400, 'Bad asset id');
      const data = await readBody(req, MAX_ASSET);
      let name = String(req.headers['x-name'] || '');
      try {
        name = decodeURIComponent(name);
      } catch (e) {
        // sent as it is
      }
      const kind = sniff(data, name);
      if (!kind) return fail(res, 415, 'Only PNG, JPEG, GIF, WebP and SVG images, and TTF, OTF, WOFF and WOFF2 fonts can be uploaded.');
      store.saveAsset(p, assetId, kind.mime, data, name);
      return send(res, 200, { id: assetId, kind: kind.kind, mime: kind.mime, url: '/a/' + p.embedId + '/' + assetId });
    }
  }

  // OBS: what was pushed, and every push after
  if (parts[1] === 'obs' && parts.length >= 3) {
    const p = store.loadByEmbed(parts[2]);
    if (!p) return fail(res, 404, 'Not found');
    p.lastActive = Date.now();
    store.touch(p);
    if (parts[3] === 'events' && method === 'GET') {
      sseOpen(res);
      const client = { res };
      p.obs.add(client);
      sseSend(res, 'published', pubView(p));
      const beat = setInterval(() => sseSend(res, 'ping', {}), HEARTBEAT);
      req.on('close', () => {
        clearInterval(beat);
        p.obs.delete(client);
      });
      return;
    }
    if (!parts[3] && method === 'GET') return send(res, 200, { pub: pubView(p) });
  }

  if (parts[1] === 'import' && method === 'POST') {
    const b = await readJSON(req, 8192);
    try {
      if (parts[2] === 'challonge') return send(res, 200, await importChallonge(b.url, b.apiKey));
      if (parts[2] === 'faf') return send(res, 200, await importFaf(b.url));
    } catch (e) {
      return fail(res, 502, e.message || 'Import failed');
    }
  }

  return fail(res, 404, 'Not found');
}

// Uploaded files, by the project's embed id (that link is public anyway: OBS
// needs it). Served so a file can never run as a page of this site.
function serveAsset(req, res, url) {
  const [, , embedId, assetId] = url.pathname.split('/');
  const p = store.loadByEmbed(embedId || '');
  const a = p && store.ASSET_RE.test(assetId || '') ? store.asset(p, assetId) : null;
  if (!a) return fail(res, 404, 'Not found');
  fs.readFile(a.path, (err, data) => {
    if (err) return fail(res, 404, 'Not found');
    res.writeHead(200, {
      'Content-Type': a.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/healthz') return send(res, 200, 'ok');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/a/')) return serveAsset(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
    return serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'Server error');
    if (!e.status) console.error(e);
  }
});

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const child = spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => undefined);
    child.unref();
  } catch (e) {
    // no browser to open: the address is in the window
  }
}

// Addresses other PCs can use, for editors on the same network.
// Home networks (192.168.x, 10.x) first; 172.x is mostly WSL, Hyper-V and VPNs.
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
  }
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b)).map((ip) => 'http://' + ip + ':' + PORT);
}

server.on('error', (e) => {
  if (DESKTOP && e.code === 'EADDRINUSE') {
    // already running: show it instead
    console.log('FAF Scoreboard is already running on port ' + PORT + '. Opening it.');
    openBrowser('http://localhost:' + PORT + '/');
    setTimeout(() => process.exit(0), 3000);
    return;
  }
  throw e;
});

// This PC's public IPv4 address, as the internet sees it.
async function findPublicIp() {
  for (const u of ['https://api.ipify.org', 'https://checkip.amazonaws.com', 'https://ipv4.icanhazip.com']) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(4000) });
      const ip = (await res.text()).trim();
      if (res.ok && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;
    } catch (e) {
      // next one
    }
  }
  return '';
}

server.listen(PORT, async () => {
  if (!DESKTOP) {
    console.log('FAF Scoreboard on port ' + PORT + ', data in ' + store.DATA_DIR + (PUBLIC_URL ? ', links ' + PUBLIC_URL : ''));
    console.log(ADMIN_PASSWORD ? 'Every project: /admin' : 'Set ADMIN_PASSWORD to see and delete every project on /admin.');
    return;
  }
  if (!PUBLIC_URL) {
    const ip = await findPublicIp();
    if (ip) publicUrl = 'http://' + ip + ':' + PORT;
  }
  const lan = lanAddresses();
  console.log('FAF Scoreboard is running.');
  console.log('');
  console.log('  On this PC:        http://localhost:' + PORT);
  if (lan.length) console.log('  Your network:      ' + lan.join('   '));
  if (publicUrl) console.log('  Internet (links):  ' + publicUrl);
  console.log('');
  if (publicUrl) {
    console.log('The share links use ' + publicUrl + '. For other people to reach it,');
    console.log('forward TCP port ' + PORT + ' on your router to this PC.');
  } else {
    console.log('Your public IP could not be found: the share links use this network\'s address.');
  }
  console.log('');
  console.log('Keep this window open while you use it; close it to stop.');
  console.log('Projects are saved in ' + store.DATA_DIR);
  openBrowser('http://localhost:' + PORT + '/');
});

// idle projects leave memory
setInterval(() => store.unloadIdle(), 3600 * 1000).unref();

function shutdown() {
  store.flushAll();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
// Windows: the console window was closed
process.on('SIGHUP', shutdown);
process.on('SIGBREAK', shutdown);
