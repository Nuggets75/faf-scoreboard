// Draws a layout onto a canvas: the editor's viewport, the OBS browser source
// and the PNG export all use this, so they always look the same.
import {
  CSCORE_DOT, CSCORE_OFFSET, cscoreValue, elementText, imageAsset, layoutElements, multiplyHex, param, resolveColor, VARIANT_SHAPES, WHITE,
} from '../model/model';
import type { Element, FieldDef, Layout, State } from '../model/types';
import { requestFont } from './fonts';

export interface Env {
  assetUrl: (id: string) => string | null;
  changed: () => void;      // an image or font finished loading: draw again
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ------------------------------------------------------------ images

const images = new Map<string, HTMLImageElement>();
const tinted = new Map<string, HTMLCanvasElement>();

function loadImage(url: string, env: Env | null): HTMLImageElement {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.onload = () => env && env.changed();
    img.onerror = () => env && env.changed();
    img.src = url;
    images.set(url, img);
  }
  return img;
}

function ready(img: HTMLImageElement): boolean {
  return img.complete && img.naturalWidth > 0;
}

// An uploaded image: 'none' when there is no such upload, 'loading' while it
// is on its way (nothing is drawn then: no placeholder flashing on the stream).
function assetImage(s: State, assetId: string | null | undefined, env: Env): HTMLImageElement | 'none' | 'loading' {
  if (!assetId || !s.assets[assetId]) return 'none';
  const url = env.assetUrl(assetId);
  if (!url) return 'loading';
  const img = loadImage(url, env);
  if (ready(img)) return img;
  // a broken file counts as none: the placeholder shows something is wrong
  return img.complete ? 'none' : 'loading';
}

// Every image and font of a project loaded, so what shows next is drawn
// whole at once. Gives up waiting after `ms`.
export function preload(s: State, env: Env, ms: number): Promise<void> {
  const waits: Promise<unknown>[] = [];
  for (const id of Object.keys(s.assets || {})) {
    const a = s.assets[id];
    const url = env.assetUrl(id);
    if (!a || a.kind !== 'image' || !url) continue;
    const img = loadImage(url, env);
    if (img.complete) continue;
    waits.push(new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
    }));
  }
  if (typeof document !== 'undefined' && document.fonts) {
    for (const l of Object.values((s.layouts && s.layouts.byId) || {})) {
      for (const e of layoutElements(l)) {
        const f = e.fieldId ? s.fields.byId[e.fieldId] : null;
        if (f && (f.type === 'atext' || f.type === 'text' || f.type === 'score' || f.type === 'time')) {
          waits.push(document.fonts.load(fontString(s, l, e), elementText(s, e) || 'A').catch(() => undefined));
        }
      }
    }
  }
  if (!waits.length) return Promise.resolve();
  return Promise.race([Promise.all(waits).then(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, ms))]);
}

// The image multiplied by a colour, its transparency kept.
function tint(img: HTMLImageElement, color: string): HTMLCanvasElement {
  const key = img.src + '|' + color;
  let c = tinted.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, 0, 0);
  tinted.set(key, c);
  return c;
}

// ------------------------------------------------------------ text

export function fontString(s: State, l: Layout | undefined, e: Element): string {
  const style = param(s, l, e, 'style') || { b: false, i: false, u: false, s: false };
  const size = param(s, l, e, 'size') || 40;
  const family = param(s, l, e, 'font') || 'Arial';
  return (style.i ? 'italic ' : '') + (style.b ? 'bold ' : '') + size + 'px "' + family + '", sans-serif';
}

interface TextLayout {
  text: string;
  font: string;
  left: number;     // left edge of the text
  top: number;
  width: number;
  ascent: number;
  descent: number;
}

function layoutText(g: CanvasRenderingContext2D, s: State, l: Layout | undefined, e: Element): TextLayout {
  const font = fontString(s, l, e);
  requestFont(font);
  g.font = font;
  const text = elementText(s, e);
  const m = g.measureText(text || ' ');
  const size = param(s, l, e, 'size') || 40;
  const probe = g.measureText('Hg');
  const ascent = probe.fontBoundingBoxAscent || size * 0.9;
  const descent = probe.fontBoundingBoxDescent || size * 0.25;
  const width = text ? m.width : 0;
  const align = param(s, l, e, 'align') || 'left';
  const left = align === 'center' ? e.x - width / 2 : align === 'right' ? e.x - width : e.x;
  return { text, font, left, top: e.y, width, ascent, descent };
}

function drawText(g: CanvasRenderingContext2D, s: State, l: Layout | undefined, e: Element): void {
  const t = layoutText(g, s, l, e);
  if (!t.text) return;
  const style = param(s, l, e, 'style') || { b: false, i: false, u: false, s: false };
  const size = param(s, l, e, 'size') || 40;
  const color = resolveColor(s, param(s, l, e, 'color'), e.teamId, WHITE) || WHITE;
  const baseline = t.top + t.ascent;
  g.font = t.font;
  g.fillStyle = color;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillText(t.text, t.left, baseline);
  const thick = Math.max(1, Math.round(size / 16));
  if (style.u) g.fillRect(t.left, baseline + Math.max(1, size * 0.08), t.width, thick);
  if (style.s) g.fillRect(t.left, baseline - size * 0.3, t.width, thick);
}

// ------------------------------------------------------------ boxes

function fieldOf(s: State, e: Element): FieldDef | null {
  return e.fieldId ? s.fields.byId[e.fieldId] || null : null;
}

interface Part { box: Box; img: HTMLImageElement | 'none' | 'loading'; variant: number }

function cscoreParts(s: State, l: Layout | undefined, e: Element, f: FieldDef, env: Env): Part[] {
  const off = param(s, l, e, 'offset') || CSCORE_OFFSET;
  const variants = param(s, l, e, 'variants') || [];
  const values = cscoreValue(s, e, f);
  const parts: Part[] = [];
  for (let i = 0; i < values.length; i++) {
    const img = assetImage(s, variants[values[i]] || null, env);
    const w = typeof img === 'object' ? img.naturalWidth : CSCORE_DOT;
    const h = typeof img === 'object' ? img.naturalHeight : CSCORE_DOT;
    parts.push({ box: { x: e.x + i * off.x, y: e.y + i * off.y, w, h }, img, variant: values[i] });
  }
  return parts;
}

// Which sub element ("round") of a CScore element is at a scoreboard point,
// or -1.
export function cscorePartAt(s: State, l: Layout | undefined, e: Element, env: Env, x: number, y: number): number {
  const f = fieldOf(s, e);
  if (!f || f.type !== 'cscore') return -1;
  const parts = cscoreParts(s, l, e, f, env);
  // the topmost (last drawn) first
  for (let i = parts.length - 1; i >= 0; i--) {
    const b = parts[i].box;
    if (x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 2 && y <= b.y + b.h + 2) return i;
  }
  return -1;
}

// Where an element is on the scoreboard (for selection, snapping, highlights).
export function elementBox(g: CanvasRenderingContext2D, s: State, l: Layout | undefined, e: Element, env: Env): Box {
  const f = fieldOf(s, e);
  if (e.kind === 'image' || (f && f.type === 'image')) {
    const box = param(s, l, e, 'box') || { w: 50, h: 50 };
    return { x: e.x, y: e.y, w: box.w, h: box.h };
  }
  if (f && f.type === 'cscore') {
    const parts = cscoreParts(s, l, e, f, env);
    if (!parts.length) return { x: e.x, y: e.y, w: CSCORE_DOT, h: CSCORE_DOT };
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of parts) {
      x0 = Math.min(x0, p.box.x);
      y0 = Math.min(y0, p.box.y);
      x1 = Math.max(x1, p.box.x + p.box.w);
      y1 = Math.max(y1, p.box.y + p.box.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  const t = layoutText(g, s, l, e);
  return { x: t.left, y: t.top, w: Math.max(t.width, 4), h: t.ascent + t.descent };
}

// ------------------------------------------------------------ drawing

function drawImageBox(g: CanvasRenderingContext2D, s: State, l: Layout | undefined, e: Element, env: Env): void {
  const box = param(s, l, e, 'box') || { w: 50, h: 50 };
  const color = resolveColor(s, param(s, l, e, 'tint'), e.teamId, null);
  const img = assetImage(s, imageAsset(s, e), env);
  if (img === 'loading') return;
  if (img === 'none') {
    // no image uploaded: a white box (tinted like an image would be)
    g.fillStyle = color || WHITE;
    g.fillRect(e.x, e.y, box.w, box.h);
    return;
  }
  // the whole image inside the box, never stretched
  const scale = Math.min(box.w / img.naturalWidth, box.h / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  const src = color ? tint(img, color) : img;
  g.drawImage(src, e.x + (box.w - w) / 2, e.y + (box.h - h) / 2, w, h);
}

// A variant without an image: its default shape (a ring, or a dot of the
// variant's colour), multiplied by the tint like an image would be.
export function drawShape(g: CanvasRenderingContext2D, variant: number, x: number, y: number, size: number, tintColor: string | null): void {
  const shape = VARIANT_SHAPES[variant] || WHITE;
  const r = size / 2;
  g.beginPath();
  if (shape === 'ring') {
    g.strokeStyle = tintColor || WHITE;
    g.lineWidth = size / 8;
    g.arc(x + r, y + r, r - size / 16, 0, Math.PI * 2);
    g.stroke();
  } else {
    g.fillStyle = tintColor ? multiplyHex(shape, tintColor) : shape;
    g.arc(x + r, y + r, r, 0, Math.PI * 2);
    g.fill();
  }
}

// A CScore variant's picture in a square canvas (the score sets' lists):
// its image fitted in, or its default shape.
export function drawVariant(c: HTMLCanvasElement, s: State, assetId: string | null, variant: number, tintColor: string | null, env: Env, dpr: number): void {
  const g = c.getContext('2d');
  if (!g) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  const img = assetImage(s, assetId, env);
  if (img === 'loading') return;
  if (img === 'none') {
    drawShape(g, variant, dpr, dpr, c.width - 2 * dpr, tintColor);
    return;
  }
  const k = Math.min(c.width / img.naturalWidth, c.height / img.naturalHeight);
  const w = img.naturalWidth * k;
  const h = img.naturalHeight * k;
  g.drawImage(tintColor ? tint(img, tintColor) : img, (c.width - w) / 2, (c.height - h) / 2, w, h);
}

function drawCScore(g: CanvasRenderingContext2D, s: State, l: Layout | undefined, e: Element, f: FieldDef, env: Env): void {
  const color = resolveColor(s, param(s, l, e, 'tint'), e.teamId, null);
  for (const part of cscoreParts(s, l, e, f, env)) {
    if (part.img === 'loading') continue;
    if (part.img === 'none') drawShape(g, part.variant, part.box.x, part.box.y, CSCORE_DOT, color);
    else g.drawImage(color ? tint(part.img, color) : part.img, part.box.x, part.box.y);
  }
}

export function drawElement(g: CanvasRenderingContext2D, s: State, l: Layout | undefined, e: Element, env: Env): void {
  const f = fieldOf(s, e);
  if (e.kind === 'image') return drawImageBox(g, s, l, e, env);
  if (!f || f.type === 'color') return;
  if (f.type === 'image') return drawImageBox(g, s, l, e, env);
  if (f.type === 'cscore') return drawCScore(g, s, l, e, f, env);
  drawText(g, s, l, e);
}

// The whole layout, bottom layer first. `scale` maps scoreboard pixels to canvas pixels.
// Draws a layout at `scale`, its top left corner at (ox, oy) canvas pixels,
// cut to the scoreboard's size as OBS shows it.
export function drawLayout(canvas: HTMLCanvasElement, s: State, layoutId: string, env: Env, scale: number, ox = 0, oy = 0): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  const l = s.layouts && s.layouts.byId[layoutId];
  if (!l) return;
  // the clip is undone afterwards: a clip left on the context would cut every
  // later frame (and its clearRect) to where the scoreboard was before
  g.save();
  g.setTransform(scale, 0, 0, scale, ox, oy);
  if (s.viewport) {
    g.beginPath();
    g.rect(0, 0, s.viewport.w, s.viewport.h);
    g.clip();
  }
  const els = layoutElements(l);
  for (let i = els.length - 1; i >= 0; i--) {
    if (els[i].hidden) continue;
    g.save();
    try {
      drawElement(g, s, l, els[i], env);
    } catch (err) {
      // one broken element must not blank the scoreboard
    }
    g.restore();
  }
  g.restore();
}

// The scoreboard as a PNG with a transparent background.
export function exportPng(s: State, layoutId: string, env: Env): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = s.viewport.w;
  c.height = s.viewport.h;
  drawLayout(c, s, layoutId, env, 1);
  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
}

let measureCanvas: HTMLCanvasElement | null = null;
export function measureContext(): CanvasRenderingContext2D {
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  return measureCanvas.getContext('2d')!;
}
