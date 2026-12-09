// Checks the practice routine: its default, how a stored one is read, and the log of finished sessions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const { Routine, Log } = new Function(
  `${read('log.js')}\nconst document = { querySelector: () => null, addEventListener() {} };\n${read('routine.js')}\nreturn { Routine, Log };`)();

const ids = list => list.map(s => s.id);

test('the default routine is about a quarter of an hour', () => {
  const r = Routine.normalize(null);
  assert.deepEqual(ids(r), Routine.STEPS.map(s => s.id), 'every step, in playing order');
  assert.equal(r.find(s => s.id === 'check').on, false, 'the chord check is an extra');
  assert.equal(r.filter(s => s.on).length, 6);
  assert.equal(Routine.total(r), 16);
  assert.equal(r[0].id, 'tuner', 'tuning comes first');
});

test('a stored routine keeps its choices', () => {
  const r = Routine.normalize([{ id: 'drill', mins: 10, on: true }, { id: 'tuner', mins: 1, on: false }, { id: 'solo', mins: 5, on: true }]);
  assert.equal(r.find(s => s.id === 'drill').mins, 10);
  assert.equal(r.find(s => s.id === 'tuner').on, false);
  assert.deepEqual(ids(r), Routine.STEPS.map(s => s.id), 'the order is the playing order, not the stored one');
  // steps the stored routine doesn't mention come with their defaults
  assert.equal(r.find(s => s.id === 'play').on, true);
  assert.equal(r.find(s => s.id === 'play').mins, 4);
});

test('broken storage falls back to something playable', () => {
  for (const bad of [undefined, 'x', 42, {}, [null, 7, { id: 'nope', mins: 3, on: true }], [{ id: 'drill', mins: 'abc', on: true }]]) {
    const r = Routine.normalize(bad);
    assert.equal(r.length, Routine.STEPS.length);
    assert.ok(r.every(s => Number.isInteger(s.mins) && s.mins >= Routine.MIN && s.mins <= Routine.MAX));
    assert.ok(Routine.total(r) > 0);
  }
  assert.equal(Routine.normalize([{ id: 'drill', mins: 999, on: true }]).find(s => s.id === 'drill').mins, Routine.MAX);
  assert.equal(Routine.normalize([{ id: 'drill', mins: -4, on: true }]).find(s => s.id === 'drill').mins, Routine.MIN);
});

test('only the steps switched on count towards the time', () => {
  const r = Routine.normalize(Routine.STEPS.map(s => ({ id: s.id, mins: 2, on: s.id === 'drill' || s.id === 'play' })));
  assert.equal(Routine.total(r), 4);
});

test('the timer reads minutes and seconds, never below zero', () => {
  assert.equal(Routine.clock(180), '3:00');
  assert.equal(Routine.clock(59.2), '1:00');
  assert.equal(Routine.clock(9), '0:09');
  assert.equal(Routine.clock(-30), '0:00');
});

test('finished sessions are counted, and today is noticed', () => {
  const now = new Date(2026, 11, 9, 18);
  assert.deepEqual(Log.sessions(now), { count: 0, today: false });
  Log.addSession(15, new Date(2026, 11, 8, 20));
  assert.deepEqual(Log.sessions(now), { count: 1, today: false });
  Log.addSession(15, new Date(2026, 11, 9, 7));
  assert.deepEqual(Log.sessions(now), { count: 2, today: true });
});
