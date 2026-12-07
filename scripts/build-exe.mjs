// Packs FAF Scoreboard into one executable (Node's single executable
// applications): the server bundled into one script, the built editor and OBS
// pages (dist/) as embedded files, and Node itself. Run after `npm run build`.
// On Windows this makes FAF-Scoreboard.exe; elsewhere a binary for that system.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { inject } from 'postject';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build');
const DIST = path.join(ROOT, 'dist');
const win = process.platform === 'win32';
const exe = path.join(OUT, win ? 'FAF-Scoreboard.exe' : 'faf-scoreboard');

if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('Run npm run build first.');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1. the server as one CommonJS script
await build({
  entryPoints: [path.join(ROOT, 'server/desktop.js')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(OUT, 'server.cjs'),
  // import.meta.url is only read when not running as the app
  logOverride: { 'empty-import-meta': 'silent' },
});

// 2. every file of dist/, under its path relative to dist/
const assets = {};
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isDirectory()) walk(file);
    else assets[path.relative(DIST, file).split(path.sep).join('/')] = file;
  }
})(DIST);

const config = path.join(OUT, 'sea-config.json');
const blob = path.join(OUT, 'sea-prep.blob');
fs.writeFileSync(config, JSON.stringify({
  main: path.join(OUT, 'server.cjs'),
  output: blob,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  assets,
}, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

// 3. a copy of Node with the blob injected
fs.copyFileSync(process.execPath, exe);
if (win) {
  // the copy's signature no longer matches once the blob is in
  try {
    execFileSync('signtool', ['remove', '/s', exe], { stdio: 'ignore' });
  } catch (e) {
    // signtool not installed: the exe works the same
  }
}
await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(blob), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  machoSegmentName: process.platform === 'darwin' ? 'NODE_SEA' : undefined,
});
fs.chmodSync(exe, 0o755);
for (const f of ['server.cjs', 'sea-config.json', 'sea-prep.blob']) fs.rmSync(path.join(OUT, f));
console.log('Built ' + path.relative(ROOT, exe) + ' (' + Math.round(fs.statSync(exe).size / 1048576) + ' MB, ' + Object.keys(assets).length + ' embedded files)');
