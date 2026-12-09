// Checks the chord map (Tonnetz): its triangles, neighbours, suggestions and walks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Explore } = new Function(`${read('theory.js')}\n${read('explore.js')}\nreturn { T, Explore };`)();

const sorted = a => [...a].sort((x, y) => x - y);
const triadOf = (root, type) => sorted(T.chordPcs(root, type));

test('every triangle on the map is the chord made of its three corners', () => {
  for (const key of [0, 4, 9]) {
    const { tris } = Explore.grid(key);
    for (const t of tris) assert.deepEqual(sorted(t.pts.map(p => p.pc)), triadOf(t.root, t.type));
  }
});

test('all 24 major and minor chords are on the map, also on the small phone map', () => {
  for (const [cols, rows] of [[9, 5], [6, 5], [5, 5]]) {
    for (let key = 0; key < 12; key++) {
      const ids = new Set(Explore.grid(key, cols, rows).tris.map(Explore.id));
      assert.equal(ids.size, 24, `${cols}×${rows} in key ${key}`);
    }
  }
});

test('neighbours share exactly two notes', () => {
  for (let r = 0; r < 12; r++) {
    for (const type of ['', 'm']) {
      const c = { root: r, type };
      const ns = Explore.neighbours(c);
      assert.equal(ns.length, 3);
      for (const n of ns) {
        const shared = Explore.triad(c).filter(p => Explore.triad(n).includes(p));
        assert.equal(shared.length, 2, `${r}${type} → ${n.root}${n.type}`);
      }
    }
  }
});

test('neighbours are adjacent triangles on the map', () => {
  const { tris } = Explore.grid(0);
  const C = tris.find(t => t.root === 0 && t.type === '' && Math.hypot(t.cx, t.cy) < 1);
  for (const n of Explore.neighbours(C)) {
    const adj = tris.some(t => Explore.same(t, n) && t.pts.filter(p => C.pts.includes(p)).length === 2);
    assert.ok(adj, `${n.root}${n.type} should touch C`);
  }
});

test('voice leading: C → Am keeps C and E, G goes up 2', () => {
  const vl = Explore.voiceLead([0, 4, 7], [9, 0, 4]);
  assert.deepEqual(sorted(vl.stay), [0, 4]);
  assert.deepEqual(vl.moves, [{ from: 7, to: 9, by: 2 }]);
});

test('voice leading: G → C takes the shortest way', () => {
  const vl = Explore.voiceLead(T.chordPcs(7, ''), T.chordPcs(0, ''));
  assert.deepEqual(vl.stay, [7]);
  assert.equal(vl.moves.reduce((s, m) => s + Math.abs(m.by), 0), 3); // B→C (1) and D→E (2)
});

test('roman numerals round-trip through the progression parser', () => {
  for (const key of [0, 9]) {
    for (let r = 0; r < 12; r++) {
      for (const type of ['', 'm']) {
        const p = T.parseRoman(Explore.roman({ root: r, type }, key));
        assert.equal(T.mod(key + p.deg), r);
        assert.equal(p.type, type);
      }
    }
  }
});

test('suggestions after G in C: smooth neighbours, then G → C as the strong pull', () => {
  const s = Explore.suggest({ root: 7, type: '' }, 0, false);
  assert.deepEqual(s.filter(x => x.tag === 'smooth').map(Explore.id), ['7:m', '4:m', '11:m']);
  const pull = s.filter(x => x.tag === 'pull');
  assert.equal(Explore.id(pull[0]), '0:'); // fall home: G → C
  assert.equal(Explore.id(pull[1]), '2:m'); // lift up: G → Dm, the chord of the key on D
  assert.ok(!s.some(x => Explore.same(x, { root: 7, type: '' })), 'never suggests the same chord');
  assert.equal(new Set(s.map(Explore.id)).size, s.length, 'no duplicates');
});

test('the key chords are coloured, nothing else', () => {
  assert.deepEqual(Explore.keyChords(9, true).map(Explore.id), ['9:m', '0:', '2:m', '4:m', '5:', '7:']);
  assert.ok(Explore.inKey({ root: 5, type: '' }, 0, false));
  assert.ok(!Explore.inKey({ root: 5, type: 'm' }, 0, false));
});

test('a walk starts at home, never repeats a chord and moves one step at a time', () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 50; k++) {
    const w = Explore.walk(4, k % 2 === 1, 4, rnd);
    assert.equal(w.length, 4);
    assert.deepEqual(w[0], { root: 4, type: k % 2 ? 'm' : '' });
    assert.equal(new Set(w.map(Explore.id)).size, 4);
    for (let i = 1; i < w.length; i++) {
      const ok = Explore.suggest(w[i - 1], 4, k % 2 === 1).some(x => x.tag !== 'key' && Explore.same(x, w[i]));
      assert.ok(ok);
    }
  }
});

test('the route puts each chord next to the one before', () => {
  const { tris } = Explore.grid(0);
  const r = Explore.route([{ root: 0, type: '' }, { root: 9, type: 'm' }, null, { root: 5, type: '' }], tris);
  assert.equal(r[2], null);
  assert.ok(Math.hypot(r[1].cx - r[0].cx, r[1].cy - r[0].cy) < 0.7); // C and Am share an edge
});
