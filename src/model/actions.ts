// Every change an editor makes, as operations on the state.
import { normalizeOrder } from '../../shared/ops.js';
import {
  defaultParams, fieldLabel, ids, list, nextFieldNumber, nextNumber, param, sharedParam, syncableParams, uid, uniqueName,
} from './model';
import type { Asset, ColorRef, Element, FieldType, FontEntry, Layout, Op, ParamKey, Params, ScoreValue, State } from './types';

function clone<T>(x: T): T {
  return x === undefined ? x : JSON.parse(JSON.stringify(x));
}

// ------------------------------------------------------------ fields and teams

export function addField(s: State, type: FieldType, extra?: { elements?: number; variants?: number }): Op[] {
  const id = uid(8);
  const f = { id, type, n: nextFieldNumber(s, type), ...(extra || {}) };
  return [
    { p: ['fields', 'byId', id], v: f },
    { p: ['fields', 'order'], v: ids(s.fields).concat([id]) },
    // the shared values every synced instance reads; kept even with no instance
    { p: ['sync', id], v: defaultParams(f) },
  ];
}

export function addTeam(s: State): Op[] {
  const id = uid(8);
  const n = nextNumber(list(s.teams).map((t) => t.n));
  // keep teams sorted by number, so a re-added "Team 1" comes first again
  const order = ids(s.teams).concat([id]);
  const byN: Record<string, number> = { [id]: n };
  for (const t of list(s.teams)) byN[t.id] = t.n;
  order.sort((a, b) => byN[a] - byN[b]);
  return [
    { p: ['teams', 'byId', id], v: { id, n } },
    { p: ['teams', 'order'], v: order },
  ];
}

// A name of the user's own for a field ("Player Card"); empty gives it back
// its own ("Image 1"). Every score value and element keeps following it.
export function renameField(fieldId: string, name: string): Op[] {
  const clean = name.trim().slice(0, 40);
  return clean ? [{ p: ['fields', 'byId', fieldId, 'name'], v: clean }] : [{ p: ['fields', 'byId', fieldId, 'name'] }];
}

// Removes every element matching `match` from every layout.
function dropElements(s: State, match: (e: Element) => boolean): Op[] {
  const ops: Op[] = [];
  for (const l of list(s.layouts)) {
    const gone = Object.keys(l.elements).filter((id) => match(l.elements[id]));
    if (!gone.length) continue;
    for (const id of gone) ops.push({ p: ['layouts', 'byId', l.id, 'elements', id] });
    ops.push({ p: ['layouts', 'byId', l.id, 'order'], v: normalizeOrder(l.elements, l.order).filter((id: string) => gone.indexOf(id) < 0) });
  }
  return ops;
}

// The teams after it move up a number (Team 3 becomes Team 2): no gaps. Their
// elements, routing and names follow, as they hang on the team, not its number.
export function deleteTeam(s: State, teamId: string): Op[] {
  const ops = dropElements(s, (e) => e.teamId === teamId);
  // colours that followed this team's colour fields (free images): none / white
  for (const l of list(s.layouts)) {
    for (const id of Object.keys(l.elements)) {
      const e = l.elements[id];
      if (e.teamId === teamId) continue;
      if (e.p.tint && e.p.tint.team === teamId) ops.push({ p: ['layouts', 'byId', l.id, 'elements', id, 'p', 'tint'], v: null });
      if (e.p.color && e.p.color.team === teamId) ops.push({ p: ['layouts', 'byId', l.id, 'elements', id, 'p', 'color'], v: { hex: '#FFFFFF' } });
    }
  }
  ops.push({ p: ['teams', 'byId', teamId] });
  const rest = list(s.teams).filter((t) => t.id !== teamId).sort((a, b) => a.n - b.n);
  rest.forEach((t, i) => {
    if (t.n !== i + 1) ops.push({ p: ['teams', 'byId', t.id, 'n'], v: i + 1 });
  });
  ops.push({ p: ['teams', 'order'], v: rest.map((t) => t.id) });
  if (s.routing[teamId] !== undefined) ops.push({ p: ['routing', teamId] });
  return ops;
}

function refersTo(ref: ColorRef | null | undefined, fieldId: string): boolean {
  return !!ref && ref.field === fieldId;
}

// Deleting a field takes its instances, its score data and links to it.
export function deleteField(s: State, fieldId: string): Op[] {
  const ops = dropElements(s, (e) => e.fieldId === fieldId);
  ops.push({ p: ['fields', 'byId', fieldId] });
  ops.push({ p: ['fields', 'order'], v: ids(s.fields).filter((id) => id !== fieldId) });
  ops.push({ p: ['sync', fieldId] });
  if (s.atext[fieldId] !== undefined) ops.push({ p: ['atext', fieldId] });
  for (const set of list(s.sets)) {
    if (set.values[fieldId] !== undefined) ops.push({ p: ['sets', 'byId', set.id, 'values', fieldId] });
  }
  // text colours and tints linked to a deleted colour field fall back to white / none
  for (const otherId of Object.keys(s.sync)) {
    if (otherId === fieldId) continue;
    const shared = s.sync[otherId];
    if (refersTo(shared.color, fieldId)) ops.push({ p: ['sync', otherId, 'color'], v: { hex: '#FFFFFF' } });
    if (refersTo(shared.tint, fieldId)) ops.push({ p: ['sync', otherId, 'tint'], v: null });
  }
  for (const l of list(s.layouts)) {
    const own = l.sync || {};
    if (own[fieldId]) ops.push({ p: ['layouts', 'byId', l.id, 'sync', fieldId] });
    for (const otherId of Object.keys(own)) {
      if (otherId === fieldId) continue;
      if (refersTo(own[otherId].color, fieldId)) ops.push({ p: ['layouts', 'byId', l.id, 'sync', otherId, 'color'], v: { hex: '#FFFFFF' } });
      if (refersTo(own[otherId].tint, fieldId)) ops.push({ p: ['layouts', 'byId', l.id, 'sync', otherId, 'tint'], v: null });
    }
    for (const id of Object.keys(l.elements)) {
      const e = l.elements[id];
      if (e.fieldId === fieldId) continue;
      if (refersTo(e.p.color, fieldId)) ops.push({ p: ['layouts', 'byId', l.id, 'elements', id, 'p', 'color'], v: { hex: '#FFFFFF' } });
      if (refersTo(e.p.tint, fieldId)) ops.push({ p: ['layouts', 'byId', l.id, 'elements', id, 'p', 'tint'], v: null });
    }
  }
  return ops;
}

// ------------------------------------------------------------ elements

function elementPath(layoutId: string, id: string): string[] {
  return ['layouts', 'byId', layoutId, 'elements', id];
}

// A new instance of a field, top left and on top of every layer, synced in
// every parameter that can be.
export function placeField(s: State, layoutId: string, fieldId: string, teamId?: string): { ops: Op[]; id: string } {
  const l = s.layouts.byId[layoutId];
  const f = s.fields.byId[fieldId];
  if (!l || !f) return { ops: [], id: '' };
  const key = layoutId + ':' + fieldId + ':' + (teamId || '');
  // the highest instance number in use in this layout, or the counter if higher
  let highest = s.counters.inst[key] || 0;
  for (const id in l.elements) {
    const e = l.elements[id];
    if (e.fieldId === fieldId && (e.teamId || '') === (teamId || '')) highest = Math.max(highest, e.inst || 0);
  }
  const inst = highest + 1;
  const id = uid(8);
  const sync: Element['sync'] = {};
  for (const k of syncableParams(f.type)) sync[k] = true;
  const e: Element = { id, kind: 'field', fieldId, teamId, inst, x: 0, y: 0, p: defaultParams(f), sync };
  if (!teamId) delete e.teamId;
  return {
    id,
    ops: [
      { p: elementPath(layoutId, id), v: e },
      { p: ['layouts', 'byId', layoutId, 'order'], v: [id].concat(normalizeOrder(l.elements, l.order)) },
      { p: ['counters', 'inst', key], v: inst },
    ],
  };
}

export function addImageElement(s: State, layoutId: string, asset: Asset): { ops: Op[]; id: string } {
  const l = s.layouts.byId[layoutId];
  if (!l) return { ops: [], id: '' };
  const n = (s.counters.image || 0) + 1;
  const id = uid(8);
  const w = asset.w || 100;
  const h = asset.h || 100;
  const e: Element = { id, kind: 'image', assetId: asset.id, imageN: n, x: 0, y: 0, p: { box: { w, h }, tint: null }, sync: {} };
  return {
    id,
    ops: [
      { p: elementPath(layoutId, id), v: e },
      { p: ['layouts', 'byId', layoutId, 'order'], v: [id].concat(normalizeOrder(l.elements, l.order)) },
      { p: ['counters', 'image'], v: n },
    ],
  };
}

export function deleteElement(s: State, layoutId: string, id: string): Op[] {
  return deleteElements(s, layoutId, [id]);
}

export function deleteElements(s: State, layoutId: string, elementIds: string[]): Op[] {
  const l = s.layouts.byId[layoutId];
  if (!l) return [];
  const gone = elementIds.filter((id) => !!l.elements[id]);
  if (!gone.length) return [];
  const ops: Op[] = gone.map((id) => ({ p: elementPath(layoutId, id) }));
  ops.push({ p: ['layouts', 'byId', layoutId, 'order'], v: normalizeOrder(l.elements, l.order).filter((x: string) => gone.indexOf(x) < 0) });
  return ops;
}

export function moveElement(layoutId: string, id: string, x: number, y: number): Op[] {
  return [
    { p: elementPath(layoutId, id).concat(['x']), v: Math.round(x) },
    { p: elementPath(layoutId, id).concat(['y']), v: Math.round(y) },
  ];
}

// A field's shared value in one layout.
function sharedPath(layoutId: string, fieldId: string, key: ParamKey): string[] {
  return ['layouts', 'byId', layoutId, 'sync', fieldId, key];
}

// Setting a synced param changes the layout's shared value, so every synced
// instance in this layout follows; an unsynced one changes only this element.
export function setParam<K extends ParamKey>(_s: State, layoutId: string, e: Element, key: K, value: Params[K]): Op[] {
  if (e.kind === 'field' && e.fieldId && e.sync[key]) {
    return [{ p: sharedPath(layoutId, e.fieldId, key), v: clone(value) }];
  }
  return [{ p: elementPath(layoutId, e.id).concat(['p', key]), v: clone(value) }];
}

// Upstream (up arrow): this element's value becomes the shared one; synced.
export function syncUp(s: State, layoutId: string, e: Element, key: ParamKey): Op[] {
  if (!e.fieldId) return [];
  const value = e.p[key] !== undefined ? e.p[key] : param(s, s.layouts.byId[layoutId], e, key);
  return [
    { p: sharedPath(layoutId, e.fieldId, key), v: clone(value) },
    { p: elementPath(layoutId, e.id).concat(['sync', key]), v: true },
  ];
}

// Downstream (down arrow): this element takes the shared value; synced.
export function syncDown(s: State, layoutId: string, e: Element, key: ParamKey): Op[] {
  if (!e.fieldId) return [];
  const shared = sharedParam(s, s.layouts.byId[layoutId], e.fieldId, key);
  const ops: Op[] = [{ p: elementPath(layoutId, e.id).concat(['sync', key]), v: true }];
  if (shared !== undefined) ops.push({ p: elementPath(layoutId, e.id).concat(['p', key]), v: clone(shared) });
  return ops;
}

// Unlinks a param: it keeps the value it shows now, as its own.
export function unsync(s: State, layoutId: string, e: Element, key: ParamKey): Op[] {
  return [
    { p: elementPath(layoutId, e.id).concat(['p', key]), v: clone(param(s, s.layouts.byId[layoutId], e, key)) },
    { p: elementPath(layoutId, e.id).concat(['sync', key]), v: false },
  ];
}

// Shows or hides elements, here and (once pushed) on the stream.
export function setHidden(layoutId: string, elementIds: string[], hidden: boolean): Op[] {
  return elementIds.map((id) => (hidden
    ? { p: elementPath(layoutId, id).concat(['hidden']), v: true }
    : { p: elementPath(layoutId, id).concat(['hidden']) }));
}

export function reorderLayers(layoutId: string, order: string[]): Op[] {
  return [{ p: ['layouts', 'byId', layoutId, 'order'], v: order }];
}

// ------------------------------------------------------------ layouts

function layoutName(s: State): string {
  const taken = list(s.layouts).map((l) => l.name);
  let n = 1;
  while (taken.indexOf('Layout ' + (n < 10 ? '0' + n : n)) >= 0) n++;
  return 'Layout ' + (n < 10 ? '0' + n : n);
}

export function newLayout(s: State): { ops: Op[]; id: string } {
  const id = uid(8);
  const l: Layout = { id, name: layoutName(s), order: [], elements: {} };
  return { id, ops: [{ p: ['layouts', 'byId', id], v: l }, { p: ['layouts', 'order'], v: ids(s.layouts).concat([id]) }] };
}

export function duplicateLayout(s: State, layoutId: string): { ops: Op[]; id: string } {
  const src = s.layouts.byId[layoutId];
  if (!src) return { ops: [], id: '' };
  const id = uid(8);
  const taken = list(s.layouts).map((l) => l.name);
  const copy: Layout = { ...clone(src), id, name: uniqueName(src.name + ' copy', taken) };
  const order = ids(s.layouts);
  order.splice(order.indexOf(layoutId) + 1, 0, id);
  const ops: Op[] = [{ p: ['layouts', 'byId', id], v: copy }, { p: ['layouts', 'order'], v: order }];
  // instance numbering carries over
  for (const key of Object.keys(s.counters.inst)) {
    if (key.indexOf(layoutId + ':') === 0) ops.push({ p: ['counters', 'inst', id + key.slice(layoutId.length)], v: s.counters.inst[key] });
  }
  return { ops, id };
}

export function renameLayout(layoutId: string, name: string): Op[] {
  return [{ p: ['layouts', 'byId', layoutId, 'name'], v: name }];
}

export function deleteLayout(s: State, layoutId: string): Op[] {
  if (ids(s.layouts).length <= 1) return [];
  return [{ p: ['layouts', 'byId', layoutId] }, { p: ['layouts', 'order'], v: ids(s.layouts).filter((id) => id !== layoutId) }];
}

// ------------------------------------------------------------ score sets

export function addSet(s: State): { ops: Op[]; id: string } {
  const id = uid(8);
  const taken = list(s.sets).map((x) => x.name);
  let name = '';
  for (let i = 0; i < 26 && !name; i++) {
    const candidate = 'Score Set ' + String.fromCharCode(65 + i);
    if (taken.indexOf(candidate) < 0) name = candidate;
  }
  if (!name) name = uniqueName('Score Set', taken);
  return { id, ops: [{ p: ['sets', 'byId', id], v: { id, name, values: {} } }, { p: ['sets', 'order'], v: ids(s.sets).concat([id]) }] };
}

export function renameSet(setId: string, name: string): Op[] {
  return [{ p: ['sets', 'byId', setId, 'name'], v: name }];
}

export function deleteSet(s: State, setId: string): Op[] {
  const ops: Op[] = [{ p: ['sets', 'byId', setId] }, { p: ['sets', 'order'], v: ids(s.sets).filter((id) => id !== setId) }];
  for (const teamId of Object.keys(s.routing)) if (s.routing[teamId] === setId) ops.push({ p: ['routing', teamId] });
  return ops;
}

export function setValue(setId: string, fieldId: string, value: ScoreValue): Op[] {
  return [{ p: ['sets', 'byId', setId, 'values', fieldId], v: value }];
}

// A score set fills one team at a time: picking one that another team shows
// swaps the two teams' sets.
export function route(s: State, teamId: string, setId: string | null): Op[] {
  if (!setId) return [{ p: ['routing', teamId] }];
  const ops: Op[] = [{ p: ['routing', teamId], v: setId }];
  const mine = s.routing[teamId];
  for (const other of Object.keys(s.routing)) {
    if (other === teamId || s.routing[other] !== setId) continue;
    ops.push(mine && s.sets.byId[mine] ? { p: ['routing', other], v: mine } : { p: ['routing', other] });
  }
  return ops;
}

export function setAText(fieldId: string, text: string): Op[] {
  return [{ p: ['atext', fieldId], v: text }];
}

// ------------------------------------------------------------ project

export function setViewport(w: number, h: number): Op[] {
  return [{ p: ['viewport'], v: { w: Math.max(1, Math.min(7680, Math.round(w))), h: Math.max(1, Math.min(4320, Math.round(h))) } }];
}

export function addAsset(a: Asset): Op[] {
  return [{ p: ['assets', a.id], v: a }];
}

export function addFont(s: State, font: FontEntry): Op[] {
  return [{ p: ['fonts', 'byId', font.id], v: font }, { p: ['fonts', 'order'], v: ids(s.fonts).concat([font.id]) }];
}

export function deleteFont(s: State, fontId: string): Op[] {
  return [{ p: ['fonts', 'byId', fontId] }, { p: ['fonts', 'order'], v: ids(s.fonts).filter((id) => id !== fontId) }];
}

export { fieldLabel };
