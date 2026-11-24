// Checks what the coach's voice is told – the facts must be exact and complete.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
global.localStorage = { getItem: () => null, setItem: () => {} };
const { T, Teacher } = new Function(`${read('theory.js')}\n${read('teacher.js')}\nreturn { T, Teacher };`)();

const name = m => T.niceNote(m, false);
// C chord x32010: B string silent, G string out of tune, a stray C#
const result = {
  strings: [
    { state: 'muted', midi: 40 }, { state: 'ok', midi: 48 }, { state: 'ok', midi: 52 },
    { state: 'tune', midi: 55, cents: -27.4 }, { state: 'missing', midi: 60 }, { state: 'unsure', midi: 64 },
  ],
  wrong: [{ pc: 1, midi: 61 }],
};

test('the facts list every measured problem, in plain words', () => {
  const f = Teacher.facts({
    chord: 'C', shape: 'x32010', result, noteName: name,
    tips: ['The <b>B</b> string doesn’t ring – your <b>middle finger</b> is lying on it.'],
    fingers: ['Ring finger ✓'],
  });
  assert.deepEqual(f, [
    'Chord: C (shape x32010).',
    'Rang correctly: A and D strings.',
    'Out of tune: the G string, 27 cents too low.',
    'Did NOT ring: the B string.',
    'A note that does not belong to the chord was heard: C♯.',
    'Camera: Ring finger ✓',
    'App\'s advice: The B string doesn’t ring – your middle finger is lying on it.',
  ]);
});

test('the fingering comes from the chord diagram, so the voice can name fingers truthfully', () => {
  assert.equal(Teacher.howToFinger({ frets: [null, 3, 2, 0, 1, 0], fingers: [null, 3, 2, null, 1, null], barre: null }),
    'ring finger on the A string at fret 3, middle finger on the D string at fret 2, index finger on the B string at fret 1, G and high e strings open');
  assert.equal(Teacher.howToFinger({ frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1], barre: { fret: 1, from: 0, to: 5, finger: 1 } }),
    'index finger flat across fret 1 from the low E to the high e string, ring finger on the A string at fret 3, little finger on the D string at fret 3, middle finger on the G string at fret 2');
  const f = Teacher.facts({ chord: 'C', shape: 'x32010', result, fingering: { frets: [null, 3, 2, 0, 1, 0], fingers: [null, 3, 2, null, 1, null], barre: null } });
  assert.match(f[1], /^How to finger it: ring finger on the A string at fret 3/);
});

test('the prompt carries the facts, the last try and the next chord, and the rules', () => {
  const p = Teacher.prompt({ facts: ['Chord: C (shape x32010).', 'Did NOT ring: the B string.'], before: 'B string did not ring', next: 'G' });
  assert.match(p, /- Did NOT ring: the B string\./);
  assert.match(p, /previous try at this chord: B string did not ring\./);
  // with a problem, the next chord stays out of it – it got mixed into corrections
  assert.doesNotMatch(p, /next chord/);
  assert.match(Teacher.prompt({ facts: [], next: 'G', ok: true }), /next chord in the song: G\./);
  assert.match(p, /never invent strings, fingers or frets/);
  assert.match(p, /at most 2 short sentences/);
});

test('progress is remembered as a one-line summary', () => {
  assert.equal(Teacher.summary(result), 'G string was out of tune; B string did not ring; a wrong note was heard');
  assert.equal(Teacher.summary({ strings: [{ state: 'ok' }, { state: 'unsure' }], wrong: [] }), 'everything was right');
});

test('the answer is tidied: no markdown, quotes or runaway length', () => {
  assert.equal(Teacher.clean('**Nice!** "Now arch your ring finger."\n'), 'Nice! "Now arch your ring finger."');
  assert.equal(Teacher.clean('“Great job.”'), 'Great job.');
  const long = 'Keep going. '.repeat(40);
  assert.ok(Teacher.clean(long).length <= 320);
  assert.match(Teacher.clean(long), /\.$/);
});

test('in the browser (no phone) the voice stays quiet', async () => {
  assert.equal((await Teacher.refresh()).status, 'web');
  assert.equal(await Teacher.say({ chord: 'C', shape: 'x32010', result }), null);
});

test('each problem string names its own finger, from the diagram', () => {
  const fingering = { frets: [null, 3, 2, 0, 1, 0], fingers: [null, 3, 2, null, 1, null], barre: null };
  const r = { strings: [{ state: 'muted' }, { state: 'wrong', midi: 48, heard: 49 }, { state: 'ok' }, { state: 'missing', midi: 55 }, { state: 'missing', midi: 60 }, { state: 'ok' }], wrong: [] };
  const f = Teacher.facts({ chord: 'C', shape: 'x32010', result: r, fingering, noteName: name });
  assert.ok(f.includes('Wrong note: the A string (pressed by the ring finger at fret 3) played C♯ instead of C.'), f.join('\n'));
  assert.ok(f.includes('Did NOT ring: the G string (it should ring open, no finger on it).'));
  assert.ok(f.includes('Did NOT ring: the B string (pressed by the index finger at fret 1).'));
});

test('an answer that pairs a finger with the wrong string is caught', () => {
  // The real Gemini Nano mistake on a G chord: the A string belongs to the index finger
  const G = { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, null, null, null, 3], barre: null };
  const r = { strings: [{ state: 'ok' }, { state: 'wrong', midi: 47, heard: 48 }, { state: 'ok' }, { state: 'unsure' }, { state: 'unsure' }, { state: 'unsure' }], wrong: [] };
  const lines = Teacher.facts({ chord: 'G', shape: '320003', result: r, fingering: G, noteName: name,
    tips: ['The <b>A</b> string plays C instead of B – move that finger one fret towards the head of the guitar.'] });
  assert.equal(Teacher.truthful('Great job! Now, your middle finger on the A string is playing a C instead of a B – move it one fret back.', lines), false);
  assert.equal(Teacher.truthful('Nice! Your index finger on the A string plays C – move it one fret towards the head.', lines), true);
  assert.equal(Teacher.truthful('Great job getting the low strings to ring clearly!', lines), true);
});

test('a sentence naming several fingers is checked finger by finger', () => {
  // The real Gemini Nano answer that invented a D7 fingering after a clean A7
  const A7 = { frets: [null, 0, 2, 0, 2, 0], fingers: [null, null, 1, null, 2, null], barre: null };
  const r = { strings: [{ state: 'muted' }, { state: 'ok' }, { state: 'ok' }, { state: 'ok' }, { state: 'ok' }, { state: 'unsure' }], wrong: [] };
  const lines = Teacher.facts({ chord: 'A7', shape: 'x02020', result: r, fingering: A7, noteName: name });
  assert.equal(Teacher.truthful('Now, let’s try D7. For the D7, put your index finger on the G string at fret 2, your middle finger on the high e string at fret 2, and your ring finger on the B string at fret 2.', lines), false);
  assert.equal(Teacher.truthful('Great job with the A7! Keep your index finger on the D string and your middle finger on the B string.', lines), true);
});

test('a finger the camera saw on a string is allowed to be named with it', () => {
  const C = { frets: [null, 3, 2, 0, 1, 0], fingers: [null, 3, 2, null, 1, null], barre: null };
  const r = { strings: [{ state: 'muted' }, { state: 'ok' }, { state: 'ok' }, { state: 'missing', midi: 55 }, { state: 'ok' }, { state: 'unsure' }], wrong: [] };
  const lines = Teacher.facts({ chord: 'C', shape: 'x32010', result: r, fingering: C, noteName: name,
    tips: ['The <b>G</b> string doesn’t ring – your <b>middle finger</b> is lying on it.'] });
  assert.equal(Teacher.truthful('Almost! Arch your middle finger so the G string can ring.', lines), true);
  assert.equal(Teacher.truthful('Almost! Arch your ring finger so the G string can ring.', lines), false);
});
