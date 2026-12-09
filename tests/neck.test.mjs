// Checks the camera coach's geometry: the calibrated neck and the finger check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { Chords, Neck } = new Function(`${read('theory.js')}\n${read('chords.js')}\n${read('neck.js')}\nreturn { Chords, Neck };`)();

// A neck seen at an angle: it runs from right (headstock) to left, and gets
// narrower and higher towards the nut, like a phone camera would see it.
const TAPS = [[0.82, 0.40], [0.80, 0.52], [0.52, 0.37], [0.50, 0.55]];
const cal = Neck.calibrate(TAPS);

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('the four taps map back to the nut and the 5th fret', () => {
  const at = TAPS.map(p => Neck.locate(cal, p));
  assert.ok(near(at[0].u, 0) && near(at[0].v, 0));
  assert.ok(near(at[1].u, 0) && near(at[1].v, 1));
  assert.ok(near(at[2].fretPos, 5) && near(at[2].v, 0));
  assert.ok(near(at[3].fretPos, 5) && near(at[3].v, 1));
});

test('a point between frets 2 and 3 on the D string is fret 3, D string', () => {
  const p = Neck.target(cal, 2, 3);
  const at = Neck.locate(cal, p);
  assert.equal(at.fret, 3);
  assert.equal(at.string, 2);
  assert.ok(at.fretPos > 2 && at.fretPos < 3);
});

test('three taps on a line are refused', () => {
  assert.equal(Neck.calibrate([[0.1, 0.1], [0.2, 0.2], [0.3, 0.3], [0.5, 0.9]]), null);
});

/** A hand whose fingertips sit at the given [string, fret] places (others far away). */
function hand(places, { flat = [] } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.1, y: 0.95, z: 0 }));
  const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  for (let k = 1; k <= 4; k++) {
    if (places[k]) { const [x, y] = Neck.target(cal, ...places[k]); lm[Neck.TIP[k]] = { x, y, z: 0 }; }
    // PIP → DIP → TIP in 3D: bent 40°, or straight when flat
    const t = Neck.TIP[k], bend = flat.includes(k) ? 0 : 40 * Math.PI / 180;
    world[t - 2] = { x: 0, y: 0, z: 0 };
    world[t - 1] = { x: 0.025, y: 0, z: 0 };
    world[t] = { x: 0.025 + 0.02 * Math.cos(bend), y: 0.02 * Math.sin(bend), z: 0 };
  }
  return { lm, world };
}

const C = Chords.getVoicings(0, '')[0];       // x32010: ring A3, middle D2, index B1
const F = Chords.getVoicings(5, '').find(v => v.barre); // barre F

test('the C chord played right is all ticks', () => {
  const { lm, world } = hand({ 1: [4, 1], 2: [2, 2], 3: [1, 3] });
  const r = Neck.check(cal, lm, world, C);
  assert.deepEqual(r.map(x => x.state), ['ok', 'ok', 'ok'], JSON.stringify(r));
});

test('a finger on the wrong string or fret is named, with where it belongs', () => {
  const wrongString = Neck.check(cal, ...Object.values(hand({ 1: [4, 1], 2: [2, 2], 3: [2, 3] })), C);
  const ring = wrongString.find(x => x.finger === 3);
  assert.equal(ring.state, 'string');
  assert.match(ring.msg, /Ring finger: it’s on the D string, fret 3 – it belongs on the A string, fret 3/);

  const wrongFret = Neck.check(cal, ...Object.values(hand({ 1: [4, 1], 2: [2, 3], 3: [1, 3] })), C);
  assert.equal(wrongFret.find(x => x.finger === 2).state, 'fret');
});

test('a flat finger next to a string that should ring is pointed out', () => {
  // C chord: the middle finger on the D string must not touch the open G string
  const { lm, world } = hand({ 1: [4, 1], 2: [2, 2], 3: [1, 3] }, { flat: [2] });
  const mid = Neck.check(cal, lm, world, C).find(x => x.finger === 2);
  assert.equal(mid.state, 'flat');
  assert.match(mid.msg, /G string can ring/);
});

test('a barre only needs the right fret', () => {
  const v = F, k = v.barre.finger;
  const places = {};
  v.fingers.forEach((f, s) => { if (f && f !== k) places[f] = [s, v.frets[s]]; });
  places[k] = [3, v.barre.fret]; // index tip somewhere along the barre
  const { lm, world } = hand(places);
  const r = Neck.check(cal, lm, world, v);
  assert.ok(r.every(x => x.state === 'ok'), JSON.stringify(r));
});

test('the fretting hand is the one on the neck', () => {
  const onNeck = hand({ 1: [4, 1], 2: [2, 2], 3: [1, 3] }).lm;
  const strumming = Array.from({ length: 21 }, () => ({ x: 0.15, y: 0.8, z: 0 }));
  assert.equal(Neck.frettingHand(cal, [strumming, onNeck]), 1);
  assert.equal(Neck.frettingHand(cal, [strumming]), -1);
});

test('the fret numbering is found from the hand holding a chord', () => {
  // The neck's outline is right but it was counted from fret 2 (what we call the nut is really fret 2)
  const wrongTaps = Neck.shiftTaps(TAPS, -2);
  // The hand plays C correctly on the real neck (TAPS)
  const { lm } = hand({ 1: [4, 1], 2: [2, 2], 3: [1, 3] });
  const r = Neck.bestOffset(wrongTaps, lm, C);
  assert.equal(r.shift, 2);
  assert.equal(r.score, 3);
  assert.ok(r.second < 3);
  // shifting back gives the real neck
  const fixed = Neck.shiftTaps(wrongTaps, 2);
  fixed.forEach((p, i) => assert.ok(Math.hypot(p[0] - TAPS[i][0], p[1] - TAPS[i][1]) < 1e-9));
});

test('fret counting only needs the right fret, not the right string', () => {
  const wrongTaps = Neck.shiftTaps(TAPS, -2);
  // C chord held right, but the camera puts every fingertip one string too thin
  const { lm } = hand({ 1: [5, 1], 2: [3, 2], 3: [2, 3] });
  const r = Neck.bestOffset(wrongTaps, lm, C);
  assert.equal(r.shift, 2);
  assert.equal(r.score, 3);
  assert.ok(r.second < 3);
});
