// Checks how the camera coach explains what the chord check hears.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Chords, Combine } = new Function(`${read('theory.js')}\n${read('chords.js')}\n${read('combine.js')}\nreturn { T, Chords, Combine };`)();

const C = Chords.getVoicings(0, '')[0];            // x32010: ring A3, middle D2, index B1
const F = Chords.getVoicings(5, '').find(v => v.barre);

const at = (string, fret) => ({ stringPos: string, fretPos: fret - 0.35, string, fret });
/** Finger places as the camera would report them: tip and last joint, and the bend. */
function hand(fingers) {
  return [1, 2, 3, 4].map(k => {
    const f = fingers[k] || { tip: [5.8, 9], dip: [5.8, 9] };
    return { finger: k, tip: at(...f.tip), dip: at(...f.dip), bend: f.bend ?? 35 };
  });
}
// C chord fingered correctly; each finger's last joint lies over the next thinner string
const cRight = { 1: { tip: [4, 1], dip: [5, 1] }, 2: { tip: [2, 2], dip: [3, 2] }, 3: { tip: [1, 3], dip: [2, 3] } };

/** An ear result for the C chord with some strings changed. */
function heard(changes) {
  const strings = C.frets.map((f, s) => (f == null ? { state: 'muted', midi: T.OPEN[s] } : { state: 'ok', midi: T.OPEN[s] + f }));
  for (const [s, st] of Object.entries(changes)) Object.assign(strings[s], st);
  return { strings, wrong: [] };
}

test('a silent open string is blamed on the finger lying over it', () => {
  // The G string (open in C) doesn't ring; the middle finger's last joint is over it
  const r = Combine.explain(heard({ 3: { state: 'missing' } }), C, hand(cRight));
  assert.deepEqual(r.explained, [3]);
  assert.match(r.tips[0], /G<\/b> string doesn’t ring – your <b>middle finger<\/b> is lying on it\. Arch that finger so it only touches the D string\./);
});

test('a silent fretted string: misplaced, flat, or not pressed hard enough', () => {
  const wrongPlace = Combine.explain(heard({ 1: { state: 'missing' } }),
    C, hand({ ...cRight, 3: { tip: [2, 3], dip: [3, 3] } }));
  assert.match(wrongPlace.tips[0], /ring finger<\/b> is on the D string, fret 3. It belongs on the A string, fret 3/);

  const flat = Combine.explain(heard({ 1: { state: 'missing' } }), C, hand({ ...cRight, 3: { ...cRight[3], bend: 3 } }));
  assert.match(flat.tips[0], /right place, but lies flat/);

  const soft = Combine.explain(heard({ 1: { state: 'missing' } }), C, hand(cRight));
  assert.match(soft.tips[0], /right place, but the <b>A<\/b> string doesn’t ring. Press a little harder/);
});

test('a wrong note is pinned to the finger and fret the camera sees', () => {
  // Ring finger one fret too high: A string plays D (midi 50) instead of C (48)
  const r = Combine.explain(heard({ 1: { state: 'wrong', heard: 50 } }), C, hand({ ...cRight, 3: { tip: [1, 5], dip: [2, 5] } }));
  assert.match(r.tips[0], /A<\/b> string plays D instead of C – your <b>ring finger<\/b> is at fret 5, it belongs at fret 3/);

  // A finger on a string that should ring open
  const open = Combine.explain(heard({ 3: { state: 'wrong', heard: 56 } }), C, hand({ ...cRight, 4: { tip: [3, 1], dip: [4, 1] } }));
  assert.match(open.tips[0], /G<\/b> string should ring open, but your <b>little finger<\/b> is pressing it at fret 1/);
});

test('a barre string that does not ring gets barre advice', () => {
  const strings = F.frets.map((f, s) => ({ state: 'ok', midi: T.OPEN[s] + f }));
  strings[4].state = 'missing';
  const places = hand({});
  places[F.barre.finger - 1].tip = at(3, F.barre.fret);
  const r = Combine.explain({ strings, wrong: [] }, F, places);
  assert.match(r.tips[0], /under your <b>index finger<\/b> \(the barre\)/);
});

test('without the camera nothing is explained, so the sound-only tips stay', () => {
  assert.deepEqual(Combine.explain(heard({ 3: { state: 'missing' } }), C, null), { tips: [], explained: [] });
});

test('a silent open string with no finger near it is left to the sound-only tip', () => {
  const far = { 1: { tip: [4, 1], dip: [5, 1] }, 2: { tip: [2, 2], dip: [2.2, 2] }, 3: { tip: [1, 3], dip: [1.2, 3] } };
  const r = Combine.explain(heard({ 3: { state: 'missing' } }), C, hand(far));
  assert.deepEqual(r.explained, []);
});
