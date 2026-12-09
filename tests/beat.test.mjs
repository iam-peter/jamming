// Checks the silent beat (which stroke is lit when) and the tuner's other tunings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Beat, Tuner } = new Function(
  `${read('theory.js')}\n${read('pitch.js')}\nconst document = { querySelector: () => null };\n` +
  `${read('beat.js')}\n${read('tuner.js')}\nreturn { T, Beat, Tuner };`)();

test('at 120 BPM a bar lasts two seconds: eight strokes, a quarter second each', () => {
  for (let i = 0; i < 8; i++) {
    assert.equal(Beat.cell(i * 250 + 1, 120, 8, false), i);
    assert.equal(Beat.cell(i * 250 + 249, 120, 8, false), i);
  }
  assert.equal(Beat.cell(2000 + 1, 120, 8, false), 0, 'the bar starts over');
  assert.equal(Beat.cell(7 * 2000 + 600, 120, 8, false), 2, 'and keeps time many bars later');
});

test('sixteen strokes go twice as fast as eight', () => {
  assert.equal(Beat.cell(130, 120, 16, false), 1);
  assert.equal(Beat.cell(130, 120, 8, false), 0);
  assert.equal(Beat.cell(1999, 120, 16, false), 15);
});

test('half the tempo, twice the time per stroke', () => {
  assert.equal(Beat.cell(400, 60, 8, false), 0);
  assert.equal(Beat.cell(600, 60, 8, false), 1);
});

test('swing: the down stroke lasts twice as long as the up stroke', () => {
  // 120 BPM: a beat is 500 ms – long 333 ms, short 167 ms
  assert.equal(Beat.cell(300, 120, 8, true), 0);
  assert.equal(Beat.cell(340, 120, 8, true), 1);
  assert.equal(Beat.cell(499, 120, 8, true), 1);
  assert.equal(Beat.cell(501, 120, 8, true), 2, 'the beats themselves stay on time');
  assert.equal(Beat.cell(1000 + 320, 120, 8, true), 4);
  assert.equal(Beat.cell(1000 + 340, 120, 8, true), 5);
});

test('swing never runs backwards and ends where the bar ends', () => {
  let prev = -1;
  for (let i = 0; i <= 1000; i++) {
    const p = Beat.swung(i / 1000);
    assert.ok(p >= prev - 1e-12);
    prev = p;
  }
  assert.ok(Math.abs(Beat.swung(0.25) - 0.25) < 1e-9);
  assert.ok(Math.abs(Beat.swung(0.999999) - 1) < 1e-4);
});

test('the tempo stays in a playable range', () => {
  assert.equal(Beat.clamp(10), Beat.MIN);
  assert.equal(Beat.clamp(999), Beat.MAX);
  assert.equal(Beat.clamp(92.4), 92);
});

const names = id => Tuner.stringsOf(id).map(s => s.name).join(' ');

test('standard tuning is unchanged', () => {
  assert.equal(names('standard'), 'E A D G B e');
  assert.deepEqual(Tuner.stringsOf('standard').map(s => s.midi), T.OPEN);
  assert.ok(Math.abs(Tuner.stringsOf('standard')[1].freq - 110) < 1e-6, 'the A string is 110 Hz');
});

test('the other tunings have the right notes', () => {
  assert.equal(names('dropD'), 'D A D G B E');
  assert.equal(names('halfDown'), 'E♭ A♭ D♭ G♭ B♭ E♭');
  assert.equal(names('dadgad'), 'D A D G A D');
  assert.equal(names('openG'), 'D G D G B D');
  assert.equal(names('openD'), 'D A D F♯ A D');
});

test('every tuning has six strings, low to high, within reach of standard', () => {
  for (const id of Object.keys(Tuner.TUNINGS)) {
    const s = Tuner.stringsOf(id);
    assert.equal(s.length, 6, id);
    s.forEach((x, i) => {
      if (i) assert.ok(x.midi > s[i - 1].midi, `${id}: strings rise`);
      assert.ok(Math.abs(x.midi - T.OPEN[i]) <= 2, `${id}: string ${i} is at most two frets from standard`);
    });
  }
});

test('in another tuning strings are called by number, not by note', () => {
  assert.deepEqual(Tuner.stringsOf('dadgad').map(s => s.label), ['6th', '5th', '4th', '3rd', '2nd', '1st']);
  assert.equal(Tuner.stringsOf('standard')[0].label, 'low E');
});
