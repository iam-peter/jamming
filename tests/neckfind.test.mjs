// Checks the automatic neck finder on drawn fretboards (a stand-in for camera pictures).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { NeckFinder } = new Function(`${read('neckfind.js')}\nreturn { NeckFinder };`)();
const U = n => 1 - 2 ** (-n / 12);

const W = 640, H = 360;
function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

/**
 * A guitar neck seen from the front, like the camera coach sees it: the headstock to the right,
 * the neck rising slightly, low E at the top. nut = [x, y] in pixels, angle in degrees,
 * D = string length in pixels, span = distance between the outer strings.
 * hide = [fromFret, toFret] covered by a hand-coloured blob.
 */
function neckPicture({ nut = [560, 150], angle = -10, D = 1100, span = 40, seed = 1, hide = null, rim = false, persp = 0, faint = false } = {}) {
  const r = rng(seed), a = angle * Math.PI / 180;
  const along = [-Math.cos(a), -Math.sin(a)];          // from the nut towards the body
  const across = [along[1], -along[0]];                 // downwards: towards the high e string
  const data = new Uint8ClampedArray(W * H * 4);
  // persp > 0: the neck is tilted, its far end (towards the body) further from the camera – frets bunch up there
  const along_ = n => D * U(n) / (1 + persp * U(n));
  const lines = []; for (let n = 1; n <= 17; n++) lines.push(along_(n));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - nut[0], dy = y - nut[1];
    const t = dx * along[0] + dy * along[1], q = dx * across[0] + dy * across[1];
    let v = 95 + 30 * r();                                       // room
    const half = span / 2 + 6;
    if (Math.abs(q) < half) {
      if (t > 0 && t < along_(19)) {
        v = 55 + 8 * r();                                        // fretboard wood
        for (const ft of lines) if (Math.abs(t - ft) < 1) v = 205;          // frets
        if (t < 2.5) v = 235;                                    // the nut (bone)
      } else if (t <= 0 && t > -90) v = 45 + 8 * r();             // headstock
    }
    for (let s = 0; s < 6; s++) {                                  // strings, low E (s = 0) at the top
      const qs = -span / 2 + s * span / 5;
      // faint: at night the nylon treble strings (G, B, e) all but vanish on the dark board
      if (Math.abs(q - qs) < 0.7 && t > -90 && t < along_(19)) v = Math.max(v, faint && s >= 3 ? 66 : 165);
    }
    // a light rim along the fretboard's top edge, with a bright room behind it – looks like a string
    if (rim && t > 0 && t < along_(19)) {
      if (Math.abs(q - (-span / 2 - 6)) < 0.7) v = 190;
      else if (q < -span / 2 - 7) v = 175 + 15 * r();
    }
    // a hand: fingers come from the high e side and press down; their tips make a bumpy edge
    if (hide && t > along_(hide[0] - 1) && t < along_(hide[1]) && q > -span / 2 + 5 + 6 * Math.sin(t / 7)) v = 175 + 10 * r();
    const i = 4 * (y * W + x);
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  // where the four points truly are: nut and 5th fret on the low E and high e string
  const pt = (t, q) => [(nut[0] + t * along[0] + q * across[0]) / W, (nut[1] + t * along[1] + q * across[1]) / H];
  const truth = [pt(0, -span / 2), pt(0, span / 2), pt(along_(5), -span / 2), pt(along_(5), span / 2)];
  return { img: { data, width: W, height: H }, truth };
}

const off = (a, b) => Math.max(...a.map((p, i) => Math.hypot((p[0] - b[i][0]) * W, (p[1] - b[i][1]) * H)));

test('finds the strings, the frets and the nut on a clear neck', () => {
  for (const [angle, seed] of [[-10, 1], [-4, 2], [-16, 3]]) {
    const { img, truth } = neckPicture({ angle, seed });
    const r = NeckFinder.find(img);
    assert.ok(r?.taps, `angle ${angle}: nothing found`);
    assert.ok(r.nutSeen, `angle ${angle}: nut not seen`);
    assert.ok(off(r.taps, truth) < 4, `angle ${angle}: off by ${off(r.taps, truth).toFixed(1)} px`);
  }
});

test('follows the neck as it moves, and keeps the numbering with the nut area covered', () => {
  const tr = NeckFinder.tracker();
  let last;
  // first second: the neck in view, a few small moves – it locks on
  for (let i = 0; i < 6; i++) last = tr.step(neckPicture({ nut: [560 + i, 150 + i], seed: 10 + i }).img);
  assert.equal(last.status, 'following');
  // then the guitar moves and a hand covers frets 1–3: still the same numbering
  for (let i = 0; i < 6; i++) {
    const p = neckPicture({ nut: [566 - 3 * i, 156 + 2 * i], angle: -10 + 0.3 * i, seed: 30 + i, hide: [1, 3] });
    last = tr.step(p.img);
    assert.ok(last.taps, `frame ${i}: lost`);
    if (process.env.SHOW) console.log('frame', i, off(last.taps, p.truth).toFixed(1), 'px', last.status);
    assert.ok(off(last.taps, p.truth) < 5, `frame ${i}: off by ${off(last.taps, p.truth).toFixed(1)} px (${last.status})`);
  }
});

test('a numbering corrected from the hand stays corrected', () => {
  const tr = NeckFinder.tracker();
  for (let i = 0; i < 6; i++) tr.step(neckPicture({ seed: 50 + i }).img);
  // pretend the hand showed that the frets were counted one too low
  tr.renumber(1);
  const p = neckPicture({ nut: [558, 151], seed: 70 });
  const r = tr.step(p.img);
  // now the "nut" sits where the 1st fret... no: what was fret 0 is now fret 1, so the nut moved one fret towards the headstock
  const truthShifted = (() => {
    const a = -10 * Math.PI / 180, along = [-Math.cos(a), -Math.sin(a)], across = [along[1], -along[0]];
    const D = 1100, Dr = D * 2 ** (1 / 12), nutT = D - Dr; // see NeckFinder: nut_r = nut + (D − D_r)
    const pt = (t, q) => [(558 + t * along[0] + q * across[0]) / W, (151 + t * along[1] + q * across[1]) / H];
    return [pt(nutT, -20), pt(nutT, 20), pt(nutT + Dr * U(5), -20), pt(nutT + Dr * U(5), 20)];
  })();
  assert.ok(off(r.taps, truthShifted) < 5, `off by ${off(r.taps, truthShifted).toFixed(1)} px`);
});

test('a light rim along the fretboard edge is not taken for a string', () => {
  for (const seed of [1, 2, 3]) {
    const { img, truth } = neckPicture({ rim: true, seed });
    const r = NeckFinder.find(img);
    assert.ok(r?.taps, 'nothing found');
    assert.ok(off(r.taps, truth) < 4, `seed ${seed}: off by ${off(r.taps, truth).toFixed(1)} px`);
  }
});

test('a neck tilted towards the camera: perspective is allowed for', () => {
  for (const persp of [0.25, 0.5]) {
    const { img, truth } = neckPicture({ persp, seed: 7 });
    const r = NeckFinder.find(img);
    assert.ok(r?.taps, 'nothing found');
    assert.ok(off(r.taps, truth) < 4, `persp ${persp}: off by ${off(r.taps, truth).toFixed(1)} px`);
  }
});

test('nothing that looks like a neck: nothing found', () => {
  const r = rng(5), data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = 80 + 60 * r(); data[i + 3] = 255; }
  const res = NeckFinder.find({ data, width: W, height: H });
  assert.ok(!res?.taps, 'found a neck in noise');
});

test('finds the whole board when only the bass strings show (nylon trebles at night)', () => {
  for (const [angle, seed] of [[-10, 81], [-6, 82]]) {
    const { img, truth } = neckPicture({ angle, seed, faint: true });
    const r = NeckFinder.find(img);
    assert.ok(r?.taps, `angle ${angle}: nothing found`);
    assert.ok(off(r.taps, truth) < 5, `angle ${angle}: off by ${off(r.taps, truth).toFixed(1)} px`);
  }
});
