// Checks that picking patterns land on sensible strings for every chord shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Chords } = new Function(`${read('theory.js')}\n${read('chords.js')}\nreturn { T, Chords };`)();

const shapes = [];
for (const type of Object.keys(T.CHORD_TYPES)) {
  for (let root = 0; root < 12; root++) {
    for (const v of Chords.getVoicings(root, type)) shapes.push({ name: T.chordName(root, type, false), root, frets: v.frets });
  }
}

test('every pattern step plucks a string the shape actually plays', () => {
  for (const { name, root, frets } of shapes) {
    const map = Chords.pickStrings(frets, root);
    for (const [id, p] of Object.entries(T.PICKING)) {
      for (const tok of p.steps.split(' ')) {
        if (tok === '-') continue;
        for (const t of tok.split('+')) {
          assert.ok(t in map, `${id}: unknown step "${t}"`);
          assert.notEqual(frets[map[t]], null, `${name} ${frets.join(',')}: ${id} step ${t} is on a muted string`);
        }
      }
    }
  }
});

test('the bass note is the root of the chord', () => {
  for (const { name, root, frets } of shapes) {
    const { B } = Chords.pickStrings(frets, root);
    assert.equal((T.OPEN[B] + frets[B]) % 12, root, `${name} ${frets.join(',')}`);
  }
});

test('the familiar open chords use the textbook strings', () => {
  const S = (frets, root) => Chords.pickStrings(frets, root);
  assert.deepEqual(S([3, 2, 0, 0, 0, 3], 7), { B: 0, b: 2, 3: 3, 2: 4, 1: 5 }); // G: thumb low E ↔ D string
  assert.deepEqual(S([null, 3, 2, 0, 1, 0], 0), { B: 1, b: 2, 3: 3, 2: 4, 1: 5 }); // C: A ↔ D string
  assert.deepEqual(S([null, null, 0, 2, 3, 2], 2), { B: 2, b: 3, 3: 3, 2: 4, 1: 5 }); // D: D ↔ G string
});

test('every style suggests a pattern that exists', () => {
  for (const g of T.GENRES) assert.ok(T.PICKING[T.GENRE_PICK[g.id]], g.id);
});
