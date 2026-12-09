// Checks chord note spelling, the note-finding trainer's questions and the capo helper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { T, Notes, Capo, Log } = new Function(
  `${read('theory.js')}\n${read('pitch.js')}\n${read('log.js')}\nconst document = { querySelector: () => null, addEventListener() {} };\n` +
  `${read('notes.js')}\n${read('capo.js')}\nreturn { T, Notes, Capo, Log };`)();

const spell = (root, type, flats) => Object.values(T.chordSpelling(root, type, flats)).sort().join(' ');
const C = 0, D = 2, E = 4, F = 5, G = 7, A = 9, B = 11;

test('a chord’s notes are spelled from its root, whatever the key', () => {
  // A major inside D minor (a flat key): the third is C♯, not D♭
  assert.equal(spell(A, '', true), 'A C♯ E');
  assert.equal(spell(E, '', true), 'B E G♯');
  assert.equal(spell(D, '', false), 'A D F♯');
  assert.equal(spell(C, 'm', false), 'C E♭ G');
  assert.equal(spell(F, 'm', false), 'A♭ C F');
  assert.equal(spell(C, '7', false), 'B♭ C E G');
  assert.equal(spell(G, '7', false), 'B D F G');
  assert.equal(spell(E, 'dim', false), 'B♭ E G');
  assert.equal(spell(B, 'm7b5', false), 'A B D F');
});

test('the root keeps the name the key gave it', () => {
  assert.equal(T.chordSpelling(3, '', true)[3], 'E♭');
  assert.equal(spell(3, '', true), 'B♭ E♭ G');
  assert.equal(T.chordSpelling(6, 'm', false)[6], 'F♯');
  assert.equal(spell(6, 'm', false), 'A C♯ F♯');
});

test('no spelling a beginner would trip over', () => {
  for (const type of Object.keys(T.CHORD_TYPES)) {
    for (let root = 0; root < 12; root++) {
      for (const flats of [false, true]) {
        const names = T.chordSpelling(root, type, flats);
        assert.equal(Object.keys(names).length, T.CHORD_TYPES[type].iv.length);
        for (const [pc, n] of Object.entries(names)) {
          assert.match(n, /^[A-G][♯♭]?$/, `${root}:${type} → ${n}`);
          assert.ok(!['E♯', 'B♯', 'C♭', 'F♭'].includes(n), `${root}:${type} → ${n}`);
          // whatever the spelling, it is still the same note
          assert.ok([T.niceNote(Number(pc), true), T.niceNote(Number(pc), false)].includes(n), `${root}:${type} → ${n}`);
        }
      }
    }
  }
});

test('one string without sharps asks for the seven plain notes', () => {
  const p = Notes.places({ string: 0, sharps: false });
  assert.deepEqual(p.map(x => T.niceNote(x.pc, false)), ['E', 'F', 'G', 'A', 'B', 'C', 'D']);
  assert.deepEqual(p.map(x => x.fret), [0, 1, 3, 5, 7, 8, 10]);
  assert.ok(p.every(x => x.midi === T.OPEN[0] + x.fret));
});

test('with sharps a string has twelve places, all strings six times as many', () => {
  assert.equal(Notes.places({ string: 4, sharps: true }).length, 12);
  assert.equal(Notes.places({ string: 'all', sharps: true }).length, 72);
  assert.equal(Notes.places({ string: 'all', sharps: false }).length, 42);
});

test('the same note is never asked twice in a row', () => {
  let seed = 7, prev = null;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const q = Notes.pick({ string: 1, sharps: false }, prev, rnd);
    assert.ok(q && q.string === 1);
    if (prev) assert.notEqual(q.pc, prev.pc);
    prev = q;
  }
});

test('a heard note is right, or says how many frets to move', () => {
  const g = { string: 0, fret: 3, midi: 43, pc: 7 }; // G on the low E string
  assert.deepEqual(Notes.judge(43, g), { ok: true });
  assert.deepEqual(Notes.judge(55, g), { ok: true });            // the same G at fret 15
  assert.deepEqual(Notes.judge(41, g), { ok: false, frets: 2, up: true });
  assert.deepEqual(Notes.judge(45, g), { ok: false, frets: 2, up: false });
  assert.equal(Notes.judge(67, g).ok, false);                    // two octaves up is another string
});

test('note rounds: the shortest time is the best', () => {
  assert.deepEqual(Log.addNotes('0', 40), { best: 40, before: 0, isBest: true });
  assert.deepEqual(Log.addNotes('0', 55), { best: 40, before: 40, isBest: false });
  assert.deepEqual(Log.addNotes('0', 31.5), { best: 31.5, before: 40, isBest: true });
  Log.addNotes('all#', 90);
  assert.equal(Log.notes('0').best, 31.5);
  assert.equal(Log.notesBest(), 31.5);
});

test('capo: A – D – E has no easier shapes, nothing is suggested', () => {
  assert.equal(Capo.suggest([{ root: A, type: '' }, { root: D, type: '' }, { root: E, type: '' }]), null);
});

test('capo: B♭ – E♭ – F becomes A – D – E on fret 1', () => {
  const s = Capo.suggest([{ root: 10, type: '' }, { root: 3, type: '' }, { root: F, type: '' }]);
  assert.equal(s.fret, 1);
  assert.deepEqual(s.shapes.map(c => c.root), [A, D, E]);
  assert.equal(s.easy, 3);
  assert.equal(s.easyNow, 0);
});

test('capo: the lowest fret wins a tie, and types are kept', () => {
  // F♯m – B – C♯: on fret 2 Em – A – B (2 easy), on fret 4 Dm – G – A (3 easy)
  const s = Capo.suggest([{ root: 6, type: 'm' }, { root: B, type: '' }, { root: 1, type: '' }]);
  assert.equal(s.fret, 4);
  assert.deepEqual(s.shapes, [{ root: D, type: 'm' }, { root: G, type: '' }, { root: A, type: '' }]);
  // F – B♭ – C: fret 1 gives E – A – B (2), fret 3 D – G – A (3), fret 5 C – F – G (2), fret 8 is out of reach
  assert.equal(Capo.suggest([{ root: F, type: '' }, { root: 10, type: '' }, { root: C, type: '' }]).fret, 3);
});

test('a typed chord name is understood', () => {
  const p = t => { const r = T.parseChordName(t); return r && [r.root, r.type]; };
  assert.deepEqual(p('Am7'), [9, 'm7']);
  assert.deepEqual(p('f#m'), [6, 'm']);
  assert.deepEqual(p('F♯m'), [6, 'm']);
  assert.deepEqual(p('Bb'), [10, null]);
  assert.deepEqual(p(' c  maj7 '), [0, 'maj7']);
  assert.deepEqual(p('CM7'), [0, 'maj7']);
  assert.deepEqual(p('Cm7'), [0, 'm7']);
  assert.deepEqual(p('Dmin'), [2, 'm']);
  assert.deepEqual(p('E7sus4'), [4, '7sus4']);
  assert.deepEqual(p('Bm7b5'), [11, 'm7b5']);
  assert.deepEqual(p('G+'), [7, 'aug']);
  assert.deepEqual(p('Gdim'), [7, 'dim']);
  assert.deepEqual(p('g'), [7, null]);
});

test('a flat in the name is kept, nonsense is not a chord', () => {
  assert.equal(T.parseChordName('Ebm').flats, true);
  assert.equal(T.parseChordName('D#m').flats, false);
  assert.equal(T.parseChordName('hello'), null);
  assert.equal(T.parseChordName(''), null);
  const odd = T.parseChordName('Cxyz');
  assert.equal(odd.type, null);
  assert.equal(odd.unknown, true);
});

test('every chord type the book knows can be typed by its own name', () => {
  for (const type of Object.keys(T.CHORD_TYPES)) {
    if (!type) continue;
    assert.equal(T.parseChordName('A' + type).type, type, type);
  }
});
