import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, applyOps, normalizeOrder, validOp } from '../shared/ops.js';

test('set and delete by path, without touching the original', () => {
  const a = { x: { y: 1 } };
  const b = applyOp(a, { p: ['x', 'z'], v: 2 });
  assert.deepEqual(b, { x: { y: 1, z: 2 } });
  assert.deepEqual(a, { x: { y: 1 } });
  const c = applyOp(b, { p: ['x', 'y'] });
  assert.deepEqual(c, { x: { z: 2 } });
});

test('order lists are repaired against the items that exist', () => {
  assert.deepEqual(normalizeOrder({ a: 1, b: 1, c: 1 }, ['b', 'x', 'b']), ['b', 'a', 'c']);
});

test('dangerous or oversized paths are refused', () => {
  assert.equal(validOp({ p: ['__proto__', 'x'], v: 1 }), false);
  assert.equal(validOp({ p: ['a', 'constructor'], v: 1 }), false);
  assert.equal(validOp({ p: [], v: 1 }), false);
  assert.equal(validOp({ p: new Array(20).fill('a'), v: 1 }), false);
  assert.equal(validOp({ p: ['layouts', 'byId', 'x'], v: {} }), true);
});

// Two editors change the same project at the same time. Each applies its own
// batch at once and the other's when the server sends it; replaying the
// server's order over the confirmed state gives both the same result.
test('two editors end up with the same state', () => {
  const start = { sets: { a: { values: {} } } };
  const one = [{ p: ['sets', 'a', 'values', 'f1'], v: 'ZLO' }];
  const two = [{ p: ['sets', 'a', 'values', 'f1'], v: 'SHEN' }, { p: ['sets', 'a', 'values', 'f2'], v: 2 }];
  // the server took "two" first, then "one"
  const server = applyOps(applyOps(start, two), one);
  // editor one: had one pending, receives two, then its own confirmation
  let confirmed = start;
  confirmed = applyOps(confirmed, two);
  const editorOne = applyOps(confirmed, one);   // rebase: pending on top
  confirmed = applyOps(confirmed, one);
  assert.deepEqual(editorOne, server);
  assert.deepEqual(confirmed, server);
  // editor two: its own batch confirmed first, then one arrives
  const editorTwo = applyOps(applyOps(start, two), one);
  assert.deepEqual(editorTwo, server);
});

test('FAF tournaments import: players come along for a field without teams', async () => {
  const { normalizeFaf } = await import('../server/imports.js');
  const raw = {
    name: 'Solo cup', bracketType: 'single',
    players: [{ id: 7, name: 'Zlo ' }, { id: 9, name: 'Shen' }, { id: 11, name: '' }],
    teams: [],
    matches: [{ id: 1, bracket: 'upper', round: 1, team1: '7', team2: '9', status: 'ready', bo: 3 }],
  };
  const d = normalizeFaf(raw, 'u');
  assert.deepEqual(d.teams, []);
  assert.deepEqual(d.players, [{ id: '7', name: 'Zlo' }, { id: '9', name: 'Shen' }]);
  assert.equal(d.matches[0].team1, '7');
});
