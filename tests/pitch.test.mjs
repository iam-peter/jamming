// Checks the tuner's pitch detection against synthetic guitar notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/pitch.js', import.meta.url), 'utf8');
const Pitch = new Function(`${src}; return Pitch;`)();

const SR = 48000, N = 4096;
const OPEN = [40, 45, 50, 55, 59, 64]; // low E … high e

// A plucked string: strong overtones (the 2nd often louder than the
// fundamental on a low E), a little noise, and a fixed random seed.
function pluck(freq, { level = 0.3, noise = 0.01, seed = 1 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const amps = [0.6, 1, 0.5, 0.35, 0.2, 0.12, 0.08];
  const buf = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let v = 0;
    amps.forEach((a, h) => { v += a * Math.sin(2 * Math.PI * freq * (h + 1) * i / SR + h); });
    buf[i] = level * v / 2.5 + noise * rnd();
  }
  return buf;
}

test('finds every open string within 1 cent, in tune and detuned', () => {
  for (const midi of OPEN) {
    for (const detune of [-40, -15, -3, 0, 4, 20, 45]) {
      const f = Pitch.freqOf(midi + detune / 100);
      const r = Pitch.detect(pluck(f, { seed: midi + detune + 100 }), SR);
      assert.ok(r, `no pitch for MIDI ${midi} ${detune}c`);
      const err = Pitch.centsOff(r.freq, f);
      assert.ok(Math.abs(err) < 1, `MIDI ${midi} ${detune}c: off by ${err.toFixed(2)} cents`);
    }
  }
});

test('works for quiet playing too', () => {
  const f = Pitch.freqOf(45);
  const r = Pitch.detect(pluck(f, { level: 0.02, noise: 0.002 }), SR);
  assert.ok(r && Math.abs(Pitch.centsOff(r.freq, f)) < 1);
});

test('returns null for silence and for plain noise', () => {
  assert.equal(Pitch.detect(new Float32Array(N), SR), null);
  let s = 7;
  const noise = Float32Array.from({ length: N }, () => ((s = (s * 16807) % 2147483647) / 2147483647) * 0.4 - 0.2);
  assert.equal(Pitch.detect(noise, SR), null);
});

test('cents and note helpers', () => {
  assert.equal(Math.round(Pitch.midiOf(440)), 69);
  assert.ok(Math.abs(Pitch.centsOff(Pitch.freqOf(45.1), Pitch.freqOf(45)) - 10) < 1e-9);
});
