// Checks the practice log: days in a row, the week view and chord-change scores.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
// A fresh log each time; there is no localStorage here, so it lives in memory only
const fresh = () => new Function(`${read('log.js')}\nreturn Log;`)();

const day = (y, m, d, h = 12) => new Date(y, m - 1, d, h);
const played = (...dates) => Object.fromEntries(dates.map(d => [fresh().dayKey(d), { secs: 600 }]));

test('a day is named by the date on the player’s own clock', () => {
  const Log = fresh();
  assert.equal(Log.dayKey(day(2026, 3, 5, 23)), '2026-03-05');
  assert.equal(Log.dayKey(day(2026, 12, 31, 0)), '2026-12-31');
});

test('streak counts days in a row up to today', () => {
  const Log = fresh(), now = day(2026, 12, 9);
  assert.equal(Log.streak({}, now), 0);
  assert.equal(Log.streak(played(day(2026, 12, 9)), now), 1);
  assert.equal(Log.streak(played(day(2026, 12, 7), day(2026, 12, 8), day(2026, 12, 9)), now), 3);
});

test('not having played yet today does not break the streak', () => {
  const Log = fresh(), now = day(2026, 12, 9, 8);
  assert.equal(Log.streak(played(day(2026, 12, 7), day(2026, 12, 8)), now), 2);
});

test('a missed day ends the streak', () => {
  const Log = fresh(), now = day(2026, 12, 9);
  assert.equal(Log.streak(played(day(2026, 12, 5), day(2026, 12, 6), day(2026, 12, 9)), now), 1);
  assert.equal(Log.streak(played(day(2026, 12, 5), day(2026, 12, 6)), now), 0);
});

test('a few seconds do not make a day count', () => {
  const Log = fresh(), now = day(2026, 12, 9);
  assert.equal(Log.streak({ [Log.dayKey(now)]: { secs: Log.DAY_MIN - 1 } }, now), 0);
  assert.equal(Log.streak({ [Log.dayKey(now)]: { secs: Log.DAY_MIN } }, now), 1);
});

test('streak runs across a month end and a clock change', () => {
  const Log = fresh();
  assert.equal(Log.streak(played(day(2026, 2, 27), day(2026, 2, 28), day(2026, 3, 1)), day(2026, 3, 1)), 3);
  // last Sunday of March and of October: the clocks change in Europe
  assert.equal(Log.streak(played(day(2026, 3, 28), day(2026, 3, 29), day(2026, 3, 30)), day(2026, 3, 30)), 3);
  assert.equal(Log.streak(played(day(2026, 10, 24), day(2026, 10, 25), day(2026, 10, 26)), day(2026, 10, 26)), 3);
});

test('the week is seven days, oldest first, ending today', () => {
  const Log = fresh(), now = day(2026, 12, 9); // a Wednesday
  const w = Log.week({ '2026-12-09': { secs: 630 }, '2026-12-03': { secs: 120 }, '2026-12-02': { secs: 999 } }, now);
  assert.equal(w.length, 7);
  assert.deepEqual(w.map(d => d.label), ['Th', 'Fr', 'Sa', 'Su', 'Mo', 'Tu', 'We']);
  assert.deepEqual(w.map(d => d.mins), [2, 0, 0, 0, 0, 0, 11]);
  assert.equal(w[6].today, true);
});

test('time adds up per day and shows in the summary', () => {
  const Log = fresh(), now = day(2026, 12, 9);
  Log.addTime(200, day(2026, 12, 8));
  Log.addTime(90, now);
  Log.addTime(150, now);
  const s = Log.summary(now);
  assert.equal(s.today, 4);
  assert.equal(s.streak, 2);
  assert.equal(s.total, 7);
});

test('a chord pair is the same whichever way round', () => {
  const Log = fresh();
  assert.equal(Log.pairKey('G', 'C'), Log.pairKey('C', 'G'));
  Log.addDrill('G', 'C', 12);
  assert.equal(Log.drill('C', 'G').best, 12);
});

test('a drill result reports whether it is a new best', () => {
  const Log = fresh();
  assert.deepEqual(Log.addDrill('A', 'D', 14), { best: 14, before: 0, isBest: true });
  assert.deepEqual(Log.addDrill('A', 'D', 11), { best: 14, before: 14, isBest: false });
  assert.deepEqual(Log.addDrill('A', 'D', 20), { best: 20, before: 14, isBest: true });
  assert.deepEqual(Log.drill('A', 'D').list.map(r => r.n), [14, 11, 20]);
});

test('pairs are listed weakest first', () => {
  const Log = fresh();
  Log.addDrill('A', 'D', 30);
  Log.addDrill('D', 'E', 8);
  Log.addDrill('A', 'E', 19);
  assert.deepEqual(Log.drills().map(d => d.best), [8, 19, 30]);
});

test('checked chords count clean strums', () => {
  const Log = fresh();
  Log.addChord('G', false);
  Log.addChord('G', true);
  Log.addChord('G', true);
  const g = Log.chords().find(c => c.name === 'G');
  assert.equal(g.tries, 3);
  assert.equal(g.clean, 2);
});
