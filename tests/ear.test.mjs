// Checks the chord check against synthetic strums.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Ear } = new Function(`${read('theory.js')}\n${read('ear.js')}\nreturn { T, Ear };`)();

const SR = 48000, N = 16384;
const freqOf = m => 440 * 2 ** ((m - 69) / 12);

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/**
 * A strum: every played string with overtones (a bit stretched, as on a
 * real string), its own loudness, decay, some noise, and optionally the
 * bass cut of a phone microphone.
 * `strings` = [{ midi, gain }]
 */
function strum(strings, { seed = 1, noise = 0.004, phoneMic = true } = {}) {
  const r = rng(seed), buf = new Float32Array(N);
  for (const { midi, gain = 1 } of strings) {
    const f0 = freqOf(midi), B = 0.00012; // inharmonicity
    const loud = gain * (0.6 + 0.4 * r());
    for (let k = 1; k <= 10; k++) {
      const fk = k * f0 * Math.sqrt(1 + B * k * k);
      if (fk > SR / 2.2) break;
      let a = loud * (k === 1 ? 0.8 : 1 / k) * (0.6 + 0.8 * r());
      if (phoneMic) a *= 1 / Math.sqrt(1 + (140 / fk) ** 2); // gentle cut below ~140 Hz
      const ph = r() * 2 * Math.PI, decay = 1.5 + k * 0.6;
      for (let i = 0; i < N; i++) buf[i] += a * Math.exp(-decay * i / SR) * Math.sin(2 * Math.PI * fk * i / SR + ph);
    }
  }
  let peak = 0;
  for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(buf[i]));
  for (let i = 0; i < N; i++) buf[i] = 0.3 * buf[i] / peak + noise * (r() * 2 - 1);
  return buf;
}

/** The notes a chord shape produces, with optional changes per string. */
function play(frets, changes = {}) {
  return frets.map((f, i) => {
    const c = changes[i];
    if (c === 'silent') return null;
    if (c && c.fret !== undefined) return c.fret == null ? null : { midi: T.OPEN[i] + c.fret };
    if (f == null) return null;
    return { midi: T.OPEN[i] + f + (c?.cents || 0) / 100, gain: c?.gain };
  }).filter(Boolean);
}

const SHAPES = {
  C: { frets: [null, 3, 2, 0, 1, 0], pcs: T.chordPcs(0, '') },
  G: { frets: [3, 2, 0, 0, 0, 3], pcs: T.chordPcs(7, '') },
  D: { frets: [null, null, 0, 2, 3, 2], pcs: T.chordPcs(2, '') },
  Em: { frets: [0, 2, 2, 0, 0, 0], pcs: T.chordPcs(4, 'm') },
  Am: { frets: [null, 0, 2, 2, 1, 0], pcs: T.chordPcs(9, 'm') },
  A7: { frets: [null, 0, 2, 0, 2, 0], pcs: T.chordPcs(9, '7') },
  F: { frets: [1, 3, 3, 2, 1, 1], pcs: T.chordPcs(5, '') },
};
const check = (name, notes) => Ear.analyse(notes, SR, SHAPES[name].frets, T.OPEN, SHAPES[name].pcs);
const states = r => r.strings.map(s => s.state).join(' ');

test('a clean strum of common chords passes', () => {
  for (const [name, { frets }] of Object.entries(SHAPES)) {
    for (const seed of [1, 2, 3]) {
      const r = check(name, strum(play(frets), { seed }));
      assert.ok(r, `${name}: nothing heard`);
      assert.ok(!r.strings.some(s => ['missing', 'tune', 'extra'].includes(s.state)), `${name} seed ${seed}: ${states(r)}`);
      assert.deepEqual(r.wrong, [], `${name} seed ${seed}: wrong ${JSON.stringify(r.wrong)}`);
    }
  }
});

test('a string that does not ring is found', () => {
  // C chord: the G string (open G) and the D string (E) have notes of their own
  for (const [i, seed] of [[3, 1], [2, 2], [3, 5]]) {
    const r = check('C', strum(play(SHAPES.C.frets, { [i]: 'silent' }), { seed }));
    assert.equal(r.strings[i].state, 'missing', states(r));
  }
  // A7: the B string's note sits close to overtones of the low A string
  const r = check('A7', strum(play(SHAPES.A7.frets, { 4: 'silent' }), { seed: 7 }));
  assert.equal(r.strings[4].state, 'missing', states(r));
});

test('a finger on the wrong fret is pinned to its string', () => {
  // C chord with the B-string finger one fret too high: C# instead of C
  const r = check('C', strum(play(SHAPES.C.frets, { 4: { fret: 2 } })));
  assert.equal(r.strings[4].state, 'wrong', states(r));
  assert.equal(r.strings[4].heard % 12, 1);
  // Em with one finger on the 3rd fret of the A string: C instead of B
  const r2 = check('Em', strum(play(SHAPES.Em.frets, { 1: { fret: 3 } }), { seed: 4 }));
  assert.equal(r2.strings[1].state, 'wrong', states(r2));
  assert.equal(r2.strings[1].heard % 12, 0);
  // A7 with a finger on the open G string (G# instead of G): not "out of tune", and
  // G#'s own overtones are not reported as more wrong notes
  for (const seed of [1, 2, 3]) {
    const r3 = check('A7', strum(play(SHAPES.A7.frets, { 3: { fret: 1 } }), { seed }));
    assert.equal(r3.strings[3].state, 'wrong', states(r3));
    assert.deepEqual(r3.wrong, [], JSON.stringify(r3.wrong));
  }
});

test('an out-of-tune string is noticed', () => {
  const r = check('C', strum(play(SHAPES.C.frets, { 3: { cents: -35 } })));
  assert.equal(r.strings[3].state, 'tune', states(r));
  assert.ok(r.strings[3].cents < -25);
});

test('a string that should be muted but rings is noticed', () => {
  const r = check('D', strum(play(SHAPES.D.frets, { 0: { fret: 0 } })));
  assert.equal(r.strings[0].state, 'extra', states(r));
});

test('silence is not a strum', () => {
  assert.equal(check('C', new Float32Array(N)), null);
});
