// Fonts for the scoreboard: the usual system fonts, uploaded font files and
// Google Fonts. The canvas draws with whatever is loaded, so every font in
// use is requested and the scoreboard redrawn once it arrives.
import type { FontEntry, State } from '../model/types';
import { list } from '../model/model';

export const SYSTEM_FONTS = [
  'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Consolas', 'Courier New', 'Georgia', 'Impact',
  'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
];

const registered = new Map<string, FontFace>();   // assetId -> face
const sheets = new Set<string>();                 // google stylesheet hrefs
const requested = new Set<string>();
let onLoaded: (() => void) | null = null;

export function setFontListener(fn: () => void): void {
  onLoaded = fn;
  if (typeof document !== 'undefined' && document.fonts) {
    document.fonts.addEventListener('loadingdone', () => onLoaded && onLoaded());
  }
}

// Every font the project lists, ready to be drawn with.
export function syncFonts(s: State, assetUrl: (id: string) => string | null): void {
  for (const f of list(s.fonts)) {
    if (f.kind === 'upload' && f.assetId && !registered.has(f.assetId)) {
      const url = assetUrl(f.assetId);
      if (!url) continue;
      try {
        const face = new FontFace(f.family, 'url(' + JSON.stringify(url) + ')');
        registered.set(f.assetId, face);
        document.fonts.add(face);
        face.load().then(() => onLoaded && onLoaded()).catch(() => undefined);
      } catch (e) {
        // a broken font file: the text falls back to the default font
      }
    }
    if (f.kind === 'google' && f.href && !sheets.has(f.href) && googleHref(f.href)) {
      sheets.add(f.href);
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = f.href;
      link.onload = () => onLoaded && onLoaded();
      document.head.appendChild(link);
    }
  }
}

// Asks the browser for a font before it is drawn; the canvas redraws when it lands.
export function requestFont(font: string): void {
  if (requested.has(font) || typeof document === 'undefined' || !document.fonts) return;
  requested.add(font);
  document.fonts.load(font).then(() => onLoaded && onLoaded()).catch(() => undefined);
}

// The families an editor can choose from, in the element manager's order.
export function fontChoices(s: State): string[] {
  const own = list(s.fonts).map((f: FontEntry) => f.family);
  return own.concat(SYSTEM_FONTS.filter((f) => own.indexOf(f) < 0));
}

// Only stylesheets from Google Fonts are loaded.
export function googleHref(href: string): boolean {
  try {
    const u = new URL(href);
    return u.protocol === 'https:' && u.hostname === 'fonts.googleapis.com';
  } catch (e) {
    return false;
  }
}

// The stylesheet link and family names in a Google Fonts embed code: the
// <link> tag, an @import, or the bare URL.
export function parseGoogleEmbed(code: string): { href: string; families: string[] } | null {
  const m = code.match(/https:\/\/fonts\.googleapis\.com\/[^"'\s)<>]+/);
  if (!m) return null;
  const href = m[0].replace(/&amp;/g, '&');
  if (!googleHref(href)) return null;
  const families: string[] = [];
  try {
    const u = new URL(href);
    for (const fam of u.searchParams.getAll('family')) {
      for (const part of fam.split('|')) {
        const name = part.split(':')[0].replace(/\+/g, ' ').trim();
        if (name && families.indexOf(name) < 0) families.push(name);
      }
    }
  } catch (e) {
    return null;
  }
  return families.length ? { href, families } : null;
}

// A family name from an uploaded file's name: "Teko-Bold.ttf" -> "Teko Bold".
export function familyFromFile(name: string, taken: string[]): string {
  let base = name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/[^A-Za-z0-9 ]/g, '').trim() || 'Custom font';
  if (taken.indexOf(base) >= 0) {
    let i = 2;
    while (taken.indexOf(base + ' ' + i) >= 0) i++;
    base = base + ' ' + i;
  }
  return base;
}
