// The project state is one JSON object, changed only by operations:
//   { p: ['path', 'to', 'key'], v: value }   sets the value (objects are replaced whole)
//   { p: [...] }                              (no v) deletes the key
// Collections are objects keyed by id plus an `order` array, so two editors
// adding things at the same time touch different keys. Order arrays are set
// whole; `normalizeOrder` repairs one that lost an id in a race.
//
// Shared by the server (plain Node) and the editor (bundled by Vite).

export const MAX_DEPTH = 10;

function isObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

// A copy of `state` with the op applied; untouched branches are shared.
export function applyOp(state, op) {
  const path = op.p;
  if (!Array.isArray(path) || path.length === 0) return state;
  const del = !('v' in op) || op.v === undefined;
  return setIn(state, path, 0, op.v, del);
}

function setIn(node, path, i, value, del) {
  const key = path[i];
  const base = isObject(node) ? node : {};
  if (i === path.length - 1) {
    if (del) {
      if (!(key in base)) return node;
      const copy = { ...base };
      delete copy[key];
      return copy;
    }
    return { ...base, [key]: value };
  }
  const child = setIn(base[key], path, i + 1, value, del);
  if (child === base[key]) return node;
  return { ...base, [key]: child };
}

export function applyOps(state, ops) {
  let s = state;
  for (const op of ops) s = applyOp(s, op);
  return s;
}

export function getIn(node, path) {
  let n = node;
  for (const key of path) {
    if (!isObject(n)) return undefined;
    n = n[key];
  }
  return n;
}

// Every id of `byId` exactly once: ids in `order` that still exist, in that
// order, then any missing ones (added in a race) at the end.
export function normalizeOrder(byId, order) {
  const out = [];
  const seen = {};
  for (const id of order || []) {
    if (byId && byId[id] && !seen[id]) {
      out.push(id);
      seen[id] = true;
    }
  }
  for (const id of Object.keys(byId || {})) {
    if (!seen[id]) out.push(id);
  }
  return out;
}

// Server-side check of an op from an editor: a path of plain keys, not too
// deep, and no key that could reach an object prototype.
export function validOp(op) {
  if (!op || typeof op !== 'object' || !Array.isArray(op.p)) return false;
  if (op.p.length === 0 || op.p.length > MAX_DEPTH) return false;
  for (const key of op.p) {
    if (typeof key !== 'string' || key.length === 0 || key.length > 64) return false;
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') return false;
  }
  return true;
}
