// The OBS browser source: only the scoreboard as last pushed, on a
// transparent background, redrawn on every push. A push shows once its
// images and fonts are loaded, so nothing half drawn flashes on the stream.
import { drawLayout, preload } from './render/renderer';
import { setFontListener, syncFonts } from './render/fonts';
import type { State } from './model/types';

const embedId = location.pathname.split('/').filter(Boolean)[1] || '';
const canvas = document.getElementById('board') as HTMLCanvasElement;
let state: State | null = null;
let layoutId = '';
let frame = 0;
let arriving = 0;   // the newest push; an older one still loading is dropped
const PRELOAD_MS = 3000;

const env = {
  assetUrl: (id: string) => '/a/' + embedId + '/' + id,
  changed: () => redraw(),
};

function redraw(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!state) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    const w = state.viewport.w;
    const h = state.viewport.h;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    syncFonts(state, env.assetUrl);
    drawLayout(canvas, state, layoutId, env, 1);
  });
}

setFontListener(redraw);

function connect(): void {
  const es = new EventSource('/api/obs/' + embedId + '/events');
  es.addEventListener('published', async (ev) => {
    const pub = JSON.parse((ev as MessageEvent).data);
    const mine = ++arriving;
    if (pub) {
      syncFonts(pub.state, env.assetUrl);
      await preload(pub.state, env, PRELOAD_MS);
      if (mine !== arriving) return;
    }
    state = pub ? pub.state : null;
    layoutId = pub ? pub.layoutId : '';
    redraw();
  });
  // EventSource reconnects by itself after a dropped connection
}

connect();
