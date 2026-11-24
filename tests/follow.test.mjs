// Checks the play-along: does it follow a strummed progression at the right moments?
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Chords, Follow } = new Function(
  `${read('theory.js')}\n${read('chords.js')}\n${read('ear.js')}\n${read('follow.js')}\nreturn { T, Chords, Follow };`)();

const SR = 48000, WIN = 16384, HOP = 0.12; // the app looks at the last third of a second, about 8 times a second

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/**
 * A recorded performance: each chord is strummed every `every` seconds for
 * `secs` seconds. On a change, the old chord's fretted strings stop at once
 * (the fingers lift) while its open strings keep ringing – like a real guitar.
 */
function perform(parts, { every = 0.5, seed = 1, noise = 0.006 } = {}) {
  const r = rng(seed);
  const total = parts.reduce((t, p) => t + p.secs, 0);
  const buf = new Float32Array(Math.ceil(total * SR));
  let t0 = 0;
  parts.forEach((part, pi) => {
    for (let ts = t0; ts < t0 + part.secs - 1e-9; ts += every) {
      part.frets.forEach((f, i) => {
        if (f == null) return;
        const f0 = 440 * 2 ** ((T.OPEN[i] + f - 69) / 12), loud = 0.5 + 0.5 * r();
        // a fretted note stops when the chord changes; an open string rings on
        const stop = f > 0 && pi < parts.length - 1 ? t0 + part.secs : total;
        for (let k = 1; k <= 8; k++) {
          const fk = k * f0 * Math.sqrt(1 + 0.00012 * k * k);
          const a = loud * (k === 1 ? 0.8 : 1 / k) * (0.5 + r()) / Math.sqrt(1 + (140 / fk) ** 2), ph = r() * 6.28, dec = 1.5 + 0.6 * k;
          // (after 2.5 s a strum has died away – no need to compute further)
          const n0 = Math.floor(ts * SR), n1 = Math.min(buf.length, Math.floor(stop * SR) + Math.floor(0.03 * SR), n0 + Math.floor(2.5 * SR));
          // A decaying sine, computed by rotating a point around a circle (fast: no sin/exp per sample)
          const w = 2 * Math.PI * fk / SR, cw = Math.cos(w), sw = Math.sin(w);
          const keep = Math.exp(-dec / SR), damp = Math.exp(-1 / (0.008 * SR)), stopN = stop * SR;
          let x = Math.cos(ph) * 0.12 * a, y = Math.sin(ph) * 0.12 * a;
          for (let n = n0; n < n1; n++) {
            buf[n] += y;
            const g = n > stopN ? keep * damp : keep;
            const nx = (x * cw - y * sw) * g;
            y = (x * sw + y * cw) * g;
            x = nx;
          }
        }
      });
    }
    t0 += part.secs;
  });
  for (let n = 0; n < buf.length; n++) buf[n] += noise * (r() * 2 - 1);
  return buf;
}

/** Runs the play-along over a performance; returns the times (s) it moved on. */
function follow(buf, changes) {
  const tr = Follow.tracker();
  const shapes = c => Chords.getVoicings(c.root, c.type).slice(0, 3).map(v => v.frets);
  let cur = 0;
  const moves = [];
  for (let end = WIN; end <= buf.length; end += Math.round(HOP * SR)) {
    const next = (cur + 1) % changes.length;
    const sc = Follow.scores(buf.subarray(end - WIN, end), SR, [shapes(changes[cur]), shapes(changes[next])], T.OPEN);
    if (tr.step(sc)) { cur = next; moves.push(end / SR); }
  }
  return moves;
}

const chord = (root, type = '') => ({ root, type, frets: Chords.getVoicings(root, type)[0].frets });

test('follows a 12-bar blues in A from change to change', () => {
  const A7 = chord(9, '7'), D7 = chord(2, '7'), E7 = chord(4, '7');
  const parts = [{ ...A7, secs: 2 }, { ...D7, secs: 2 }, { ...A7, secs: 2 }, { ...E7, secs: 1.5 }, { ...D7, secs: 1.5 }, { ...A7, secs: 2 }];
  for (const seed of [1, 2]) {
    const moves = follow(perform(parts, { seed }), [A7, D7, A7, E7, D7]);
    if (process.env.SHOW) console.log('moved at', moves.map(m => m.toFixed(2)).join(' '));
    const at = [2, 4, 6, 7.5, 9];
    assert.equal(moves.length, at.length, `seed ${seed}: moved at ${moves.map(m => m.toFixed(2))}`);
    moves.forEach((m, i) => {
      assert.ok(m > at[i] && m < at[i] + 0.9, `seed ${seed}: change ${i + 1} at ${at[i]}s, moved at ${m.toFixed(2)}s`);
    });
  }
});

test('follows a pop progression with slow, uneven changes', () => {
  const G = chord(7), D = chord(2), Em = chord(4, 'm'), C = chord(0);
  const parts = [{ ...G, secs: 3 }, { ...D, secs: 1.5 }, { ...Em, secs: 4 }, { ...C, secs: 2 }];
  const moves = follow(perform(parts, { every: 0.75, seed: 3 }), [G, D, Em, C]);
  const at = [3, 4.5, 8.5];
  assert.equal(moves.length, 3, `moved at ${moves.map(m => m.toFixed(2))}`);
  moves.forEach((m, i) => assert.ok(m > at[i] && m < at[i] + 1.2, `change ${i + 1} at ${at[i]}s, moved at ${m.toFixed(2)}s`));
});

test('stays put while the same chord keeps ringing, and in silence', () => {
  const G = chord(7), C = chord(0);
  assert.deepEqual(follow(perform([{ ...G, secs: 5 }]), [G, C]), []);
  assert.deepEqual(follow(new Float32Array(3 * SR), [G, C]), []);
});
