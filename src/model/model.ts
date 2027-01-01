import { normalizeOrder } from '../../shared/ops.js';
import type {
  Coll, ColorRef, Element, FieldDef, FieldType, FontStyle, Layout, Params, ParamKey, ScoreSet, ScoreValue, State, Team,
} from './types';

export const TYPE_LABEL: Record<FieldType, string> = {
  atext: 'AText', text: 'Text', score: 'Score', time: 'Time', image: 'Image', color: 'Color', cscore: 'CScore',
};

export const TEAM_TYPES: FieldType[] = ['text', 'score', 'time', 'cscore', 'image', 'color'];
export const TEXT_TYPES: FieldType[] = ['atext', 'text', 'score', 'time'];

// Defaults for a newly placed element (the design document's list).
export const DEFAULT_FONT = 'Arial';
export const DEFAULT_SIZE = 40;
export const PLAIN: FontStyle = { b: false, i: false, u: false, s: false };
export const WHITE = '#FFFFFF';
export const IMAGE_BOX = 50;
export const CSCORE_DOT = 24;
export const CSCORE_OFFSET = { x: 30, y: 0 };
// What a CScore variant shows until an image is uploaded for it: variant 0 a
// ring, 1 white, 2 red, 3 yellow (the design's defaults), then more colours.
export const VARIANT_SHAPES: string[] = [
  'ring', '#FFFFFF', '#D92B2B', '#F6D229', '#40BF40', '#436EEE', '#9161FF', '#FF873E', '#FF88FF', '#66FFCC', '#616D7E', '#B76518',
];

export function uid(len = 10): string {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = '';
  for (let i = 0; i < len; i++) s += chars[bytes[i] % chars.length];
  return s;
}

export function emptyState(): State {
  const layoutId = uid(8);
  return {
    v: 1,
    viewport: { w: 650, h: 150 },
    fields: { byId: {}, order: [] },
    teams: { byId: {}, order: [] },
    sync: {},
    layouts: { byId: { [layoutId]: { id: layoutId, name: 'Layout 01', order: [], elements: {} } }, order: [layoutId] },
    sets: { byId: {}, order: [] },
    routing: {},
    atext: {},
    assets: {},
    fonts: { byId: {}, order: [] },
    counters: { image: 0, inst: {} },
  };
}

export function list<T>(c: Coll<T> | undefined): T[] {
  if (!c) return [];
  return normalizeOrder(c.byId, c.order).map((id: string) => c.byId[id]);
}

export function ids<T>(c: Coll<T> | undefined): string[] {
  if (!c) return [];
  return normalizeOrder(c.byId, c.order);
}

// ------------------------------------------------------------ names

// "Text 1", or the name the user gave the field.
export function fieldLabel(f: FieldDef): string {
  const own = f.name ? f.name.trim() : '';
  return own || defaultFieldLabel(f);
}

export function defaultFieldLabel(f: FieldDef): string {
  return TYPE_LABEL[f.type] + ' ' + f.n;
}

// The field's type in words, for hover texts: "Image field",
// "CScore field: 3 elements, 4 variants".
export function fieldTypeText(f: FieldDef): string {
  let t = TYPE_LABEL[f.type] + ' field';
  if (f.type === 'cscore') t += ': ' + plural(f.elements || 1, 'element', 'elements') + ', ' + plural(f.variants || 2, 'variant', 'variants');
  return t;
}

// What a hover over a field's name shows: "Player Card (Image field)".
export function fieldTip(f: FieldDef): string {
  return fieldLabel(f) + ' (' + fieldTypeText(f) + ')';
}

export function teamLabel(t: Team): string {
  return 'Team ' + t.n;
}

// "Team 1 - Text 1.1", "AText 2.1", "Image 3"
export function elementLabel(s: State, e: Element): string {
  if (e.kind === 'image') return 'Image ' + (e.imageN || 0);
  const f = e.fieldId ? s.fields.byId[e.fieldId] : undefined;
  if (!f) return 'Element';
  const name = fieldLabel(f) + '.' + (e.inst || 1);
  if (f.type === 'atext') return name;
  const t = e.teamId ? s.teams.byId[e.teamId] : undefined;
  return (t ? teamLabel(t) : 'Team ?') + ' - ' + name;
}

// A details panel's title: the element's name and its field's type,
// "Team 1 - Player Card.1 (image)".
export function elementTitle(s: State, e: Element): string {
  const f = e.kind === 'field' && e.fieldId ? s.fields.byId[e.fieldId] : undefined;
  return elementLabel(s, e) + (f ? ' (' + TYPE_LABEL[f.type].toLowerCase() + ')' : '');
}

// The lowest number not in use: a deleted "Team 1" comes back as "Team 1".
export function nextNumber(used: number[]): number {
  let n = 1;
  while (used.indexOf(n) >= 0) n++;
  return n;
}

export function nextFieldNumber(s: State, type: FieldType): number {
  return nextNumber(list(s.fields).filter((f) => f.type === type).map((f) => f.n));
}

export function uniqueName(base: string, taken: string[]): string {
  if (taken.indexOf(base) < 0) return base;
  let i = 2;
  while (taken.indexOf(base + ' ' + i) >= 0) i++;
  return base + ' ' + i;
}

// ------------------------------------------------------------ params

export function syncableParams(type: FieldType | 'image-free'): ParamKey[] {
  if (type === 'cscore') return ['offset', 'variants', 'tint'];
  if (type === 'image') return ['box', 'tint'];
  if (type === 'image-free' || type === 'color') return [];
  return ['align', 'font', 'size', 'style', 'color'];
}

export function defaultParams(f: FieldDef | null): Params {
  if (!f) return { box: { w: IMAGE_BOX, h: IMAGE_BOX }, tint: null };
  if (f.type === 'cscore') {
    const variants: (string | null)[] = [];
    for (let i = 0; i < (f.variants || 1); i++) variants.push(null);
    return { offset: { ...CSCORE_OFFSET }, variants, tint: null };
  }
  if (f.type === 'image') return { box: { w: IMAGE_BOX, h: IMAGE_BOX }, tint: null };
  return { align: 'left', font: DEFAULT_FONT, size: DEFAULT_SIZE, style: { ...PLAIN }, color: { hex: WHITE } };
}

// A field's shared value in a layout: the layout's own, else the one every
// layout starts from.
export function sharedParam<K extends ParamKey>(s: State, l: Layout | undefined, fieldId: string, key: K): Params[K] | undefined {
  const own = l && l.sync ? l.sync[fieldId] : undefined;
  if (own && own[key] !== undefined) return own[key];
  const base = s.sync ? s.sync[fieldId] : undefined;
  return base ? base[key] : undefined;
}

// The value an element of layout `l` uses for a param: the field's shared
// value in that layout when synced.
export function param<K extends ParamKey>(s: State, l: Layout | undefined, e: Element, key: K): Params[K] {
  if (e.kind === 'field' && e.fieldId && e.sync[key]) {
    const shared = sharedParam(s, l, e.fieldId, key);
    if (shared !== undefined) return shared;
  }
  if (e.p[key] !== undefined) return e.p[key];
  const f = e.fieldId ? s.fields.byId[e.fieldId] : null;
  return defaultParams(f || null)[key];
}

// ------------------------------------------------------------ values

export function routedSet(s: State, teamId: string | undefined): ScoreSet | null {
  if (!teamId) return null;
  const setId = s.routing[teamId];
  return setId ? s.sets.byId[setId] || null : null;
}

export function teamValue(s: State, teamId: string | undefined, fieldId: string): ScoreValue | undefined {
  const set = routedSet(s, teamId);
  if (!set) return undefined;
  return set.values[fieldId];
}

// The text a text-like element shows, placeholders included.
export function elementText(s: State, e: Element): string {
  const f = e.fieldId ? s.fields.byId[e.fieldId] : undefined;
  if (!f) return '';
  if (f.type === 'atext') {
    const v = s.atext[f.id];
    return v ? v : fieldLabel(f);
  }
  const v = teamValue(s, e.teamId, f.id);
  if (f.type === 'score') {
    return typeof v === 'number' && isFinite(v) ? String(v) : '0';
  }
  if (typeof v === 'string' && v !== '') return v;
  if (f.type === 'time') return '0:00';
  return fieldLabel(f);
}

// A colour field's value for a team: white until one is set.
export function colorValue(v: ScoreValue | undefined): string {
  return typeof v === 'string' && /^#[0-9A-F]{6}$/i.test(v) ? v.toUpperCase() : WHITE;
}

// A colour reference resolved for a team: hex, or the colour field's value
// for the team it names, else for the element's own team.
export function resolveColor(s: State, ref: ColorRef | null | undefined, teamId: string | undefined, fallback: string | null): string | null {
  if (!ref) return fallback;
  if (ref.field) return colorValue(teamValue(s, ref.team || teamId, ref.field));
  if (ref.hex && /^#[0-9A-F]{6}$/i.test(ref.hex)) return ref.hex.toUpperCase();
  return fallback;
}

export function cscoreValue(s: State, e: Element, f: FieldDef): number[] {
  const v = teamValue(s, e.teamId, f.id);
  const out: number[] = [];
  const n = f.elements || 1;
  for (let i = 0; i < n; i++) {
    const x = Array.isArray(v) ? Number(v[i]) : 0;
    out.push(isFinite(x) && x >= 0 && x < (f.variants || 1) ? Math.floor(x) : 0);
  }
  return out;
}

export function imageAsset(s: State, e: Element): string | null {
  if (e.kind === 'image') return e.assetId || null;
  if (!e.fieldId) return null;
  const v = teamValue(s, e.teamId, e.fieldId);
  return typeof v === 'string' && s.assets[v] ? v : null;
}

export function sameColorRef(a: ColorRef | null | undefined, b: ColorRef | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.field || b.field) return a.field === b.field && (a.team || '') === (b.team || '');
  return (a.hex || '').toUpperCase() === (b.hex || '').toUpperCase();
}

// Two colours multiplied, as a tint does to an image: white takes the tint.
export function multiplyHex(a: string, b: string): string {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  let out = '#';
  for (const shift of [16, 8, 0]) {
    const v = Math.round((((x >> shift) & 255) * ((y >> shift) & 255)) / 255);
    out += (v < 16 ? '0' : '') + v.toString(16).toUpperCase();
  }
  return out;
}

// ------------------------------------------------------------ hex codes

// What the hex input accepts: 0-9 and A-F, capitalised, at most 6, '#' added.
export function cleanHexInput(raw: string): string {
  const body = raw.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 6);
  return '#' + body;
}

// The colour a typed code stands for: 6 digits as is, 3 doubled, else white.
export function hexValue(typed: string): string {
  const body = typed.replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(body)) return '#' + body;
  if (/^[0-9A-F]{3}$/.test(body)) return '#' + body[0] + body[0] + body[1] + body[1] + body[2] + body[2];
  return WHITE;
}

// The 19 FAF player colours, in the picker's 4 x 5 grid (the 20th is custom).
export const FAF_COLORS: { hex: string; name: string }[] = [
  { hex: '#E80A0A', name: 'Cybran red' }, { hex: '#901427', name: 'Dark red' }, { hex: '#FF873E', name: 'Nomads orange' },
  { hex: '#B76518', name: 'New brown' }, { hex: '#FAFA00', name: 'New yellow' },
  { hex: '#436EEE', name: 'New blue' }, { hex: '#2929E1', name: 'UEF blue' }, { hex: '#66FFCC', name: 'Aqua' },
  { hex: '#9161FF', name: 'Purple' }, { hex: '#5F01A7', name: 'Dark purple' },
  { hex: '#9FD802', name: 'Order green' }, { hex: '#40BF40', name: 'Mid green' }, { hex: '#2E8B57', name: 'New green' },
  { hex: '#FF88FF', name: 'Pink' }, { hex: '#FF32FF', name: 'New fuchsia' },
  { hex: '#A79602', name: 'Sera golden' }, { hex: '#2F4F4F', name: 'Olive' }, { hex: '#616D7E', name: 'Grey' },
  { hex: '#FFFFFF', name: 'White' },
];

// ------------------------------------------------------------ queries

export function layoutElements(l: Layout): Element[] {
  return normalizeOrder(l.elements, l.order).map((id: string) => l.elements[id]);
}

export function placedInLayout(l: Layout | undefined, fieldId: string, teamId?: string): boolean {
  if (!l) return false;
  for (const id in l.elements) {
    const e = l.elements[id];
    if (e.fieldId === fieldId && (teamId === undefined || e.teamId === teamId)) return true;
  }
  return false;
}

// What deleting a field takes with it: element instances and their layouts,
// and the score sets holding a value for it.
export function fieldConsequences(s: State, fieldId: string): { elements: number; layouts: number; sets: number } {
  let elements = 0;
  let layouts = 0;
  for (const l of list(s.layouts)) {
    let here = 0;
    for (const id in l.elements) if (l.elements[id].fieldId === fieldId) here++;
    elements += here;
    if (here) layouts++;
  }
  const f = s.fields.byId[fieldId];
  let sets = 0;
  if (f && f.type === 'atext') {
    sets = s.atext[fieldId] ? 1 : 0;
  } else {
    for (const set of list(s.sets)) if (set.values[fieldId] !== undefined && set.values[fieldId] !== null) sets++;
  }
  return { elements, layouts, sets };
}

// Score sets routed to a team come first, in team order, then the rest.
export function orderedSets(s: State): ScoreSet[] {
  const routed: string[] = [];
  for (const t of list(s.teams)) {
    const id = s.routing[t.id];
    if (id && s.sets.byId[id] && routed.indexOf(id) < 0) routed.push(id);
  }
  const rest = ids(s.sets).filter((id) => routed.indexOf(id) < 0);
  return routed.concat(rest).map((id) => s.sets.byId[id]);
}

export function isRouted(s: State, setId: string): boolean {
  for (const teamId in s.routing) if (s.routing[teamId] === setId && s.teams.byId[teamId]) return true;
  return false;
}

export function plural(n: number, one: string, many: string): string {
  return n + ' ' + (n === 1 ? one : many);
}
