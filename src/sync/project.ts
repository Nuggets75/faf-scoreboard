// The open project: its state, kept in sync with the server and other editors.
//
// Every change is a list of operations. It applies here at once, then goes
// to the server one batch at a time; the server applies batches in the order
// they arrive and sends every one to every editor. So each editor holds
// `confirmed` (the server's state as far as heard) and its own `pending`
// batches on top: `state` = confirmed + pending. That way all editors end up
// with the same state whatever order they typed in.
import { applyOps } from '../../shared/ops.js';
import { emptyState, uid } from '../model/model';
import type { Asset, Op, State } from '../model/types';

export interface Published {
  rev: number;
  at: number;
  layoutId: string;
  state: State;
}

interface Batch {
  seq: number;
  ops: Op[];
  httpRev?: number;   // the server's revision once its POST came back
}

type Listener = () => void;

const BATCH_MS = 60;
// the server pings every 15 s; this long without any event = a stalled connection
const STALL_MS = 40000;
const RECENT_KEY = 'fafsb-recent';

export interface ProjectInfo { id: string; name: string; lastUsed: number; hasPassword?: boolean }

// Projects opened in this browser, last used first (on a PC other than the
// app's, and on a server, this is the project list).
export function recentProjects(): ProjectInfo[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function rememberProject(id: string, name: string): void {
  try {
    const list = recentProjects().filter((x) => x.id !== id);
    list.unshift({ id, name, lastUsed: Date.now() });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 50)));
  } catch (e) {
    // not kept, fine
  }
}

export function forgetProject(id: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentProjects().filter((x) => x.id !== id)));
  } catch (e) {
    // fine
  }
}

function stable(x: unknown): string {
  if (x === null || typeof x !== 'object') return JSON.stringify(x === undefined ? null : x);
  if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
  const o = x as Record<string, unknown>;
  return '{' + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
}

export function tokenKey(id: string): string {
  return 'fafsb-token-' + id;
}

export class Project {
  id: string;
  embedId = '';
  token = '';
  hasPassword = false;
  host = false;                 // this browser runs on the PC running the app
  name = '';
  state: State;
  confirmed: State;
  pub: Published | null = null;
  connected = false;
  needsPassword = false;
  error = '';
  rev = 0;

  private pending: Batch[] = [];
  private outbox: Op[] = [];
  private inFlight = false;
  private seq = 0;
  private client = Math.random().toString(36).slice(2, 12);
  private listeners = new Set<Listener>();
  private es: EventSource | null = null;
  private flushTimer: number | null = null;
  private version = 0;
  private lastEvent = 0;
  private watchdog: number | null = null;

  // The state arrives with the first snapshot (see connect).
  constructor(id: string) {
    this.id = id;
    this.state = { v: 1 } as State;
    this.confirmed = this.state;
  }

  // ------------------------------------------------------------ React

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  // ------------------------------------------------------------ changes

  apply(ops: Op[]): void {
    if (!ops.length) return;
    this.state = applyOps(this.state, ops);
    this.outbox.push(...ops);
    this.flushSoon();
    this.emit();
  }

  private flushSoon(): void {
    if (this.flushTimer !== null || this.inFlight) return;
    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, BATCH_MS);
  }

  private async flush(): Promise<void> {
    if (this.inFlight || !this.outbox.length) return;
    const batch: Batch = { seq: ++this.seq, ops: this.outbox };
    this.outbox = [];
    this.pending.push(batch);
    this.inFlight = true;
    try {
      const res = await fetch('/api/p/' + this.id + '/ops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Editor-Token': this.token },
        body: JSON.stringify({ client: this.client, seq: batch.seq, ops: batch.ops }),
      });
      if (res.status === 401) {
        this.dropPending(batch);
        this.needsPassword = true;
        this.emit();
      } else if (!res.ok) {
        // refused (too large, bad data): back to what the server has
        this.dropPending(batch);
        const body = await res.json().catch(() => ({}));
        this.error = body.error || 'The change was not saved (' + res.status + ').';
        this.emit();
      } else {
        const body = await res.json();
        batch.httpRev = body.rev;
        // the broadcast may have come first
        if (body.rev <= this.rev) this.dropPending(batch, true);
      }
    } catch (e) {
      // offline: try again shortly, same batch first
      this.pending = this.pending.filter((b) => b !== batch);
      this.outbox = batch.ops.concat(this.outbox);
      this.inFlight = false;
      window.setTimeout(() => this.flush(), 2000);
      return;
    }
    this.inFlight = false;
    if (this.outbox.length) this.flushSoon();
  }

  private dropPending(batch: Batch, alreadyApplied?: boolean): void {
    this.pending = this.pending.filter((b) => b !== batch);
    if (!alreadyApplied) this.rebase();
  }

  private rebase(): void {
    let s = this.confirmed;
    for (const b of this.pending) s = applyOps(s, b.ops);
    s = applyOps(s, this.outbox);
    this.state = s;
    this.emit();
  }

  // ------------------------------------------------------------ server events

  connect(): void {
    if (this.es) this.es.close();
    const url = '/api/p/' + this.id + '/events?client=' + this.client + (this.token ? '&token=' + encodeURIComponent(this.token) : '');
    const es = new EventSource(url);
    this.es = es;
    this.lastEvent = Date.now();
    // An event stream that stops delivering (a proxy or virus scanner holding
    // it back) shows as offline and is opened again.
    if (this.watchdog === null) {
      this.watchdog = window.setInterval(() => {
        if (this.es && Date.now() - this.lastEvent > STALL_MS) {
          this.connected = false;
          this.emit();
          this.connect();
        }
      }, 5000);
    }
    const seen = () => {
      this.lastEvent = Date.now();
      if (!this.connected && this.confirmed.layouts) {
        this.connected = true;
        this.emit();
      }
    };
    es.addEventListener('ping', seen);
    es.addEventListener('name', (ev) => {
      seen();
      this.name = JSON.parse((ev as MessageEvent).data).name;
      rememberProject(this.id, this.name);
      this.emit();
    });
    es.addEventListener('snapshot', (ev) => {
      this.lastEvent = Date.now();
      const d = JSON.parse((ev as MessageEvent).data);
      this.name = d.name || '';
      rememberProject(this.id, this.name);
      this.rev = d.rev;
      this.confirmed = d.state;
      this.embedId = d.embedId;
      this.hasPassword = !!d.hasPassword;
      this.pub = d.pub;
      // batches the server already had when it made the snapshot are in it
      this.pending = this.pending.filter((b) => b.httpRev === undefined || b.httpRev > d.rev);
      this.connected = true;
      this.rebase();
    });
    es.addEventListener('ops', (ev) => {
      seen();
      const d = JSON.parse((ev as MessageEvent).data);
      if (d.rev <= this.rev) return;
      this.rev = d.rev;
      this.confirmed = applyOps(this.confirmed, d.ops);
      if (d.client === this.client) this.pending = this.pending.filter((b) => b.seq !== d.seq);
      this.rebase();
    });
    es.addEventListener('pub', (ev) => {
      seen();
      this.pub = JSON.parse((ev as MessageEvent).data);
      this.emit();
    });
    es.addEventListener('pass', (ev) => {
      seen();
      this.hasPassword = !!JSON.parse((ev as MessageEvent).data).hasPassword;
      this.emit();
    });
    es.onerror = () => {
      this.connected = false;
      this.emit();
      // EventSource reconnects by itself; a closed one (401) needs the password again
      if (es.readyState === EventSource.CLOSED) {
        fetch('/api/p/' + this.id + '/meta').then((r) => r.json()).then((m) => {
          if (m.hasPassword) {
            this.needsPassword = true;
            this.emit();
          } else window.setTimeout(() => this.connect(), 3000);
        }).catch(() => window.setTimeout(() => this.connect(), 3000));
      }
    };
  }

  close(): void {
    if (this.es) this.es.close();
    this.es = null;
    if (this.watchdog !== null) window.clearInterval(this.watchdog);
    this.watchdog = null;
  }

  async rename(name: string): Promise<boolean> {
    const res = await fetch('/api/p/' + this.id + '/name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Editor-Token': this.token },
      body: JSON.stringify({ name }),
    });
    return res.ok;
  }

  // ------------------------------------------------------------ files

  private async uploadToServer(assetId: string, blob: Blob, name: string): Promise<{ kind: string; mime: string }> {
    const res = await fetch('/api/p/' + this.id + '/assets/' + assetId, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'application/octet-stream', 'X-Name': encodeURIComponent(name), 'X-Editor-Token': this.token },
      body: blob,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Upload failed');
    return body;
  }

  // Stores a file and returns its asset entry (added to the state by the caller).
  async upload(file: File, kind: 'image' | 'font'): Promise<Asset> {
    const id = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
    const r = await this.uploadToServer(id, file, file.name);
    if (r.kind !== kind) throw new Error(kind === 'font' ? 'That is not a font file.' : 'That is not an image file.');
    const asset: Asset = { id, kind, name: file.name, mime: r.mime };
    if (kind === 'image') {
      const dims = await imageSize(file);
      asset.w = dims.w;
      asset.h = dims.h;
    }
    return asset;
  }

  assetUrl(assetId: string): string | null {
    return this.embedId ? '/a/' + this.embedId + '/' + assetId : null;
  }

  // ------------------------------------------------------------ publish

  // True while the state (or the layout on screen) differs from what OBS shows.
  unpublished(layoutId: string): boolean {
    if (!this.pub) return true;
    return this.pub.layoutId !== layoutId || stable(this.pub.state) !== stable(this.state);
  }

  async publish(layoutId: string): Promise<boolean> {
    // what is still on its way goes first
    const until = Date.now() + 10000;
    while (this.outbox.length || this.inFlight) {
      if (Date.now() > until) {
        this.error = 'Not pushed: FAF Scoreboard cannot be reached.';
        this.emit();
        return false;
      }
      if (!this.inFlight) this.flush();
      await new Promise((r) => setTimeout(r, 50));
    }
    const res = await fetch('/api/p/' + this.id + '/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Editor-Token': this.token },
      body: JSON.stringify({ layoutId }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      this.error = body.error || 'Push failed.';
      this.emit();
      return false;
    }
    return true;
  }

  async setPassword(password: string): Promise<void> {
    const res = await fetch('/api/p/' + this.id + '/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Editor-Token': this.token },
      body: JSON.stringify({ password }),
    });
    if (res.ok) {
      const body = await res.json();
      this.token = body.token || '';
      this.hasPassword = !!body.hasPassword;
      if (this.token) localStorage.setItem(tokenKey(this.id), this.token);
      else localStorage.removeItem(tokenKey(this.id));
      // the event stream was opened with the old token
      this.connect();
      this.emit();
    }
  }

  clearError(): void {
    this.error = '';
    this.emit();
  }
}

export function imageSize(blob: Blob): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({ w: img.naturalWidth || 100, h: img.naturalHeight || 100 });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve({ w: 100, h: 100 });
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

// Opens /p/<id>, password permitting.
export async function openProject(id: string): Promise<Project | 'password' | 'missing'> {
  const meta = await fetch('/api/p/' + id + '/meta').then((r) => r.json()).catch(() => ({ exists: false }));
  if (!meta.exists) return 'missing';
  const token = localStorage.getItem(tokenKey(id)) || '';
  if (meta.hasPassword && !token) return 'password';
  const p = new Project(id);
  p.token = token;
  p.host = !!meta.host;
  return p;
}

// A new, empty project; returns its id.
export async function createProject(): Promise<string> {
  const id = uid(20);
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, state: emptyState() }),
  });
  if (!res.ok) throw new Error('The project could not be created.');
  return id;
}

export interface LinkInfo { desktop: boolean; host: boolean; publicUrl: string; fixed: boolean; lan: string[] }

let infoCache: Promise<LinkInfo> | null = null;

// Where the share links point (see linkBase) and what kind of install this is.
export function linkInfo(): Promise<LinkInfo> {
  if (!infoCache) {
    infoCache = fetch('/api/info').then((r) => r.json()).catch(() => ({ desktop: false, host: false, publicUrl: '', fixed: false, lan: [] }));
  }
  return infoCache;
}

// The address share links start with. A server with PUBLIC_URL: that. The
// app's own PC: its public IP (people reach it through port forwarding), else
// its network address. Anywhere else the address this page was opened with
// already works for others.
export function linkBase(info: LinkInfo | null): string {
  if (info && info.fixed && info.publicUrl) return info.publicUrl;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (info && local && info.desktop) return info.publicUrl || info.lan[0] || location.origin;
  return location.origin;
}

// The projects on this PC, last used first (only answered on that PC).
export async function listProjects(): Promise<ProjectInfo[] | null> {
  try {
    const res = await fetch('/api/projects');
    if (!res.ok) return null;
    return (await res.json()).projects;
  } catch (e) {
    return null;
  }
}

export async function login(id: string, password: string): Promise<string | null> {
  const res = await fetch('/api/p/' + id + '/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) return null;
  const body = await res.json();
  localStorage.setItem(tokenKey(id), body.token || '');
  return body.token || '';
}
