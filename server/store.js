// Projects on disk: DATA_DIR/projects/<project name>/project.json plus
// assets/<file name>. A project holds the editors' working state (draft), what
// OBS shows (published), its name, an optional password and the uploaded files.
// Loaded projects stay in memory and are written back a moment after they
// change. The folder follows the project's name; the project's id (in its
// links) lives inside project.json.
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
const folders = new Map();    // id -> folder name
const byEmbed = new Map();    // embedId -> id
const timers = new Map();

export function randomId(len) {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += chars[bytes[i] % chars.length];
  return s;
}

// ------------------------------------------------------------ names on disk

// A name that works as a folder or file name on Windows and in a URL.
export function safeName(name, fallback) {
  let s = String(name || '').normalize('NFC')
    .replace(/[<>:"/\\|?*#%&{}$!'@+`=;[\]^~\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 60)
    .trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s += '_';
  return s || fallback;
}

// "Name", then "Name-2", "Name-3"... among the names already taken.
function unique(base, ext, taken) {
  const low = new Set([...taken].map((t) => t.toLowerCase()));
  let n = 1;
  let name = base + ext;
  while (low.has(name.toLowerCase())) name = base + '-' + ++n + ext;
  return name;
}

function dir(id) {
  return path.join(PROJECTS, folders.get(id) || id);
}

function folderFor(name, id) {
  const taken = fs.readdirSync(PROJECTS).filter((f) => f !== folders.get(id));
  return unique(safeName(name, 'Project'), '', taken);
}

const EXT = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg',
  'font/woff': '.woff', 'font/woff2': '.woff2', 'font/otf': '.otf', 'font/ttf': '.ttf',
};
const SAME = { '.jpeg': '.jpg' };

// The file name an upload is kept under: its own name, with the extension of
// what it really is.
function assetFileName(p, original, mime) {
  const want = EXT[mime] || '';
  let base = String(original || '');
  let ext = path.extname(base).toLowerCase();
  if (ext && (ext === want || SAME[ext] === want)) base = base.slice(0, -ext.length);
  else {
    if (ext) base = base.slice(0, -ext.length);
    ext = want;
  }
  const taken = Object.values(p.files || {}).filter(Boolean).map((f) => f.file);
  try {
    taken.push(...fs.readdirSync(path.join(dir(p.id), 'assets')));
  } catch (e) {
    // no assets yet
  }
  return unique(safeName(base, 'file'), ext, taken);
}

// ------------------------------------------------------------ the index

function readProjectFile(folder) {
  return JSON.parse(fs.readFileSync(path.join(PROJECTS, folder, 'project.json'), 'utf8'));
}

// Projects saved before folders were named after the project: folder <id>,
// files assets/<assetId> + <assetId>.type. Moved to the current layout.
function migrate(folder, raw) {
  const assets = path.join(PROJECTS, folder, 'assets');
  if (!raw.files) {
    raw.files = {};
    let names = [];
    try {
      names = fs.readdirSync(assets);
    } catch (e) {
      names = [];
    }
    const known = Object.assign({}, (raw.published && raw.published.state && raw.published.state.assets) || {},
      (raw.draft && raw.draft.assets) || {});
    const taken = [];
    for (const assetId of names) {
      if (!ASSET_RE.test(assetId)) continue;
      let mime = 'application/octet-stream';
      try {
        mime = fs.readFileSync(path.join(assets, assetId + '.type'), 'utf8');
      } catch (e) {
        // no type: kept as it is
      }
      const original = known[assetId] ? known[assetId].name : assetId;
      const p = { id: raw.id, files: raw.files };
      let file = assetFileName(Object.assign(p, { files: {} }), original, mime);
      file = unique(path.basename(file, path.extname(file)), path.extname(file), taken.concat(names));
      fs.renameSync(path.join(assets, assetId), path.join(assets, file));
      fs.rmSync(path.join(assets, assetId + '.type'), { force: true });
      taken.push(file);
      raw.files[assetId] = { file, mime };
    }
  }
  return raw;
}

for (const folder of fs.readdirSync(PROJECTS)) {
  try {
    let raw = readProjectFile(folder);
    if (!raw.id || !ID_RE.test(raw.id) || folders.has(raw.id)) continue;
    let where = folder;
    if (!raw.files || folder === raw.id) {
      raw = migrate(folder, raw);
      folders.set(raw.id, folder);
      const better = folderFor(raw.name || 'Project', raw.id);
      if (better !== folder) {
        fs.renameSync(path.join(PROJECTS, folder), path.join(PROJECTS, better));
        where = better;
      }
      fs.writeFileSync(path.join(PROJECTS, where, 'project.json'), serialize(raw));
    }
    folders.set(raw.id, where);
    if (raw.embedId) byEmbed.set(raw.embedId, raw.id);
  } catch (e) {
    // a broken or half-deleted project: ignored
  }
}

export function exists(id) {
  return ID_RE.test(id) && folders.has(id);
}

export function load(id) {
  if (!exists(id)) return null;
  if (loaded.has(id)) return loaded.get(id);
  try {
    const p = readProjectFile(folders.get(id));
    p.files = p.files || {};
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

export function folderOf(p) {
  return dir(p.id);
}

// readable: one value per line
function serialize(p) {
  return JSON.stringify({
    id: p.id, name: p.name || '', embedId: p.embedId, created: p.created, lastUsed: p.lastUsed,
    pass: p.pass || null, rev: p.rev, files: p.files || {}, draft: p.draft, published: p.published || null,
  }, null, 2);
}

function writeNow(p) {
  timers.delete(p.id);
  if (!folders.has(p.id) || !fs.existsSync(dir(p.id))) return;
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
      console.error('Saving ' + (p.name || p.id) + ' failed: ' + e.message);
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
        console.error('Saving ' + (p.name || id) + ' failed: ' + e.message);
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
  const name = 'Project ' + n;
  const p = {
    id, name, embedId, created: now, lastUsed: now, pass: null, rev: 0, files: {}, draft: state, published: null,
    clients: new Set(), obs: new Set(),
  };
  const folder = folderFor(name, id);
  fs.mkdirSync(path.join(PROJECTS, folder, 'assets'), { recursive: true });
  folders.set(id, folder);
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

// The file and type of an uploaded asset, or null.
export function asset(p, assetId) {
  const f = p.files && p.files[assetId];
  if (!f) return null;
  return { path: path.join(dir(p.id), 'assets', f.file), mime: f.mime };
}

export function saveAsset(p, assetId, mime, data, original) {
  fs.mkdirSync(path.join(dir(p.id), 'assets'), { recursive: true });
  const old = p.files[assetId];
  if (old) fs.rmSync(path.join(dir(p.id), 'assets', old.file), { force: true });
  const file = assetFileName(Object.assign({}, p, { files: Object.assign({}, p.files, { [assetId]: undefined }) }), original, mime);
  fs.writeFileSync(path.join(dir(p.id), 'assets', file), data);
  p.files[assetId] = { file, mime };
  save(p);
  return file;
}

// ------------------------------------------------------------ the project list

// Every project, last used first.
export function list() {
  const out = [];
  for (const id of folders.keys()) {
    let p = loaded.get(id);
    if (!p) {
      try {
        p = readProjectFile(folders.get(id));
      } catch (e) {
        continue;
      }
    }
    out.push({ id: p.id, name: p.name || 'Project', created: p.created || 0, lastUsed: p.lastUsed || p.created || 0, hasPassword: !!p.pass });
  }
  return out.sort((a, b) => b.lastUsed - a.lastUsed);
}

// Every project with what it takes on disk, for the server's owner.
export function details() {
  return list().map((x) => {
    let size = 0;
    let files = 0;
    const walk = (d) => {
      let names = [];
      try {
        names = fs.readdirSync(d, { withFileTypes: true });
      } catch (e) {
        return;
      }
      for (const n of names) {
        const f = path.join(d, n.name);
        if (n.isDirectory()) walk(f);
        else {
          try {
            size += fs.statSync(f).size;
          } catch (e) {
            // gone meanwhile
          }
          if (path.basename(d) === 'assets') files++;
        }
      }
    };
    walk(dir(x.id));
    const p = loaded.get(x.id);
    return Object.assign({}, x, { size, files, editors: p ? p.clients.size : 0, obs: p ? p.obs.size : 0 });
  });
}

// Renames the project and its folder (the folder keeps its old name if
// Windows refuses, for example while a file in it is open elsewhere).
export function rename(p, name) {
  p.name = name;
  const t = timers.get(p.id);
  if (t) clearTimeout(t);
  const want = folderFor(name, p.id);
  if (want !== folders.get(p.id)) {
    try {
      fs.renameSync(dir(p.id), path.join(PROJECTS, want));
      folders.set(p.id, want);
    } catch (e) {
      console.error('Renaming the folder of ' + name + ' failed: ' + e.message);
    }
  }
  try {
    writeNow(p);
  } catch (e) {
    console.error('Saving ' + name + ' failed: ' + e.message);
  }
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
  fs.rmSync(dir(id), { recursive: true, force: true });
  loaded.delete(id);
  folders.delete(id);
  if (p.embedId) byEmbed.delete(p.embedId);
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
