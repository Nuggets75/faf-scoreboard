// Settings for the Windows app, applied before the server starts (desktop.js
// imports this first).
import os from 'node:os';
import path from 'node:path';
import * as sea from 'node:sea';

process.env.FAFSB_DESKTOP = '1';
if (!process.env.DATA_DIR) {
  const base = process.env.APPDATA || path.join(os.homedir(), '.config');
  process.env.DATA_DIR = path.join(base, 'FAF Scoreboard');
}

// The editor and OBS pages are packed into the exe as assets.
if (sea.isSea()) {
  const cache = new Map();
  globalThis.FAFSB_STATIC = (rel) => {
    if (cache.has(rel)) return cache.get(rel);
    let data = null;
    try {
      data = Buffer.from(sea.getAsset(rel));
    } catch (e) {
      data = null;
    }
    cache.set(rel, data);
    return data;
  };
}
