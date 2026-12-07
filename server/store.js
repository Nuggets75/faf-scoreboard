// Projects on disk: DATA_DIR/projects/<id>/project.json plus assets/<assetId>.
// A project holds the editors' working state (draft), what OBS shows
// (published), its name and an optional password. Loaded projects stay in
// memory and are written back a moment after they change.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const PROJECTS = path.join(DATA_DIR, 'projects');
const SAVE_DELAY = 1000;
const TOUCH_EVERY = 3600 * 1000;   // lastUsed is written at most once an hour per project

fs.mkdirSync(PROJECTS, { recursive: true });

// tokens for password-protected projects are signed with this
const SECRET_FILE = path.join(DATA_DIR, 'secret');
export const SECRET = (() => {
  try {
    return fs.readFileSync(SECRET_FILE, 'utf8').trim();
  } catch (e) {
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, s);
    return s;
  }
})();

export const ID_RE = /^[A-Za-z0-9]{16,40}$/;
export const ASSET_RE = /^[A-Za-z0-9]{6,40}$/;

const loaded = new Map();     // id -> project
const byEmbed = new Map();    // embedId -> id
const timers = new Map();

function dir(id) {
  return path.join(PROJECTS, id);
}

export function randomId(len) {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += chars[bytes[i] % chars.length];
  return s;
}

// the embed index, built once from the files
for (const id of fs.readdirSync(PROJECTS)) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir(id), 'project.json'), 'utf8'));
    if (raw.embedId) byEmbed.set(raw.embedId, id);
  } catch (e) {
    // a broken or half-deleted project: ignored
  }
}

export function exists(id) {
  return ID_RE.test(id) && (loaded.has(id) || fs.existsSync(path.join(dir(id), 'project.json')));
}

export function load(id) {
  if (!ID_RE.test(id)) return null;
  if (loaded.has(id)) return loaded.get(id);
  try {
    const p = JSON.parse(fs.readFileSync(path.join(dir(id), 'project.json'), 'utf8'));
    p.clients = new Set();
    p.obs = new Set();
    loaded.set(id, p);
    return p;
  } catch (e) {
    return null;
  }
}

export function loadByEmbed(embedId) {
  const id = byEmbed.get(embedId);
  return id ? load(id) : null;
}

function serialize(p) {
  return JSON.stringify({
    id: p.id, name: p.name || '', embedId: p.embedId, created: p.created, lastUsed: p.lastUsed,
    pass: p.pass || null, rev: p.rev, draft: p.draft, published: p.published || null,
  });
}

function writeNow(p) {
  timers.delete(p.id);
  if (!fs.existsSync(dir(p.id))) return;
  const file = path.join(dir(p.id), 'project.json');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, serialize(p));
  fs.renameSync(tmp, file);
}

export function save(p) {
  if (timers.has(p.id)) return;
  timers.set(p.id, setTimeout(() => {
    try {
      writeNow(p);
    } catch (e) {
      console.error('saving project failed', p.id, e.message);
    }
  }, SAVE_DELAY));
}

export function flushAll() {
  for (const [id, t] of timers) {
    clearTimeout(t);
    const p = loaded.get(id);
    if (p) {
      try {
        writeNow(p);
      } catch (e) {
        console.error('saving project failed', id, e.message);
      }
    }
  }
}

// lastUsed orders the project list; `now` when an editor opens the project
export function touch(p, now) {
  const t = Date.now();
  if (now || t - (p.lastUsed || 0) > TOUCH_EVERY) {
    p.lastUsed = t;
    save(p);
  }
}

export function create(id, state) {
  const now = Date.now();
  let embedId = randomId(12);
  while (byEmbed.has(embedId)) embedId = randomId(12);
  // "Project 1", "Project 2"... the lowest free number
  const taken = list().map((x) => x.name);
  let n = 1;
  while (taken.indexOf('Project ' + n) >= 0) n++;
  const p = {
    id, name: 'Project ' + n, embedId, created: now, lastUsed: now, pass: null, rev: 0, draft: state, published: null,
    clients: new Set(), obs: new Set(),
  };
  fs.mkdirSync(path.join(dir(id), 'assets'), { recursive: true });
  loaded.set(id, p);
  byEmbed.set(embedId, id);
  writeNow(p);
  return p;
}

// ------------------------------------------------------------ passwords

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return { salt, hash };
}

export function checkPassword(p, password) {
  if (!p.pass) return true;
  const hash = crypto.scryptSync(String(password || ''), p.pass.salt, 32);
  const want = Buffer.from(p.pass.hash, 'hex');
  return hash.length === want.length && crypto.timingSafeEqual(hash, want);
}

// A token proves the password was given; a new password makes old ones invalid.
export function tokenFor(p) {
  if (!p.pass) return '';
  return crypto.createHmac('sha256', SECRET).update(p.id + ':' + p.pass.hash).digest('hex').slice(0, 40);
}

export function tokenOk(p, token) {
  if (!p.pass) return true;
  const want = tokenFor(p);
  const got = String(token || '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// ------------------------------------------------------------ assets

export function assetPath(p, assetId) {
  return path.join(dir(p.id), 'assets', assetId);
}

export function saveAsset(p, assetId, mime, data) {
  fs.mkdirSync(path.join(dir(p.id), 'assets'), { recursive: true });
  fs.writeFileSync(assetPath(p, assetId), data);
  fs.writeFileSync(assetPath(p, assetId) + '.type', mime);
}

export function readAssetType(p, assetId) {
  try {
    return fs.readFileSync(assetPath(p, assetId) + '.type', 'utf8');
  } catch (e) {
    return 'application/octet-stream';
  }
}

// ------------------------------------------------------------ the project list

// Every project on this PC, last used first.
export function list() {
  const out = [];
  for (const id of fs.readdirSync(PROJECTS)) {
    if (!ID_RE.test(id)) continue;
    let p = loaded.get(id);
    if (!p) {
      try {
        p = JSON.parse(fs.readFileSync(path.join(dir(id), 'project.json'), 'utf8'));
      } catch (e) {
        continue;
      }
    }
    out.push({ id: p.id, name: p.name || 'Project', lastUsed: p.lastUsed || p.created || 0, hasPassword: !!p.pass });
  }
  return out.sort((a, b) => b.lastUsed - a.lastUsed);
}

export function rename(p, name) {
  p.name = name;
  save(p);
}

// Deletes a project with its files. Open editors and OBS sources are closed.
export function remove(id) {
  const p = load(id);
  if (!p) return false;
  for (const c of p.clients) c.res.end();
  for (const c of p.obs) c.res.end();
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  loaded.delete(id);
  if (p.embedId) byEmbed.delete(p.embedId);
  fs.rmSync(dir(id), { recursive: true, force: true });
  return true;
}

// Projects with no open connection leave memory after an hour (saved first).
export function unloadIdle() {
  const limit = Date.now() - 3600 * 1000;
  for (const [id, p] of loaded) {
    if (p.clients.size || p.obs.size || timers.has(id)) continue;
    if ((p.lastActive || 0) < limit) loaded.delete(id);
  }
}
