'use strict';
/* =====================================================================
   The practice log: how long you played, how many days in a row, your
   chord-change scores and which chords rang clean. Kept on this device
   only (localStorage) – no account, nothing is sent anywhere.
   ===================================================================== */
const Log = (() => {
  const STORE = 'jamming.log.v1';
  const DAY_MIN = 60;   // seconds of playing that make a day count for the streak
  const KEEP = 30;      // drill results kept per chord pair
  const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  const blank = () => ({ days: {}, drills: {}, chords: {}, notes: {}, sessions: [] });
  let data = blank();

  /* ---------------- plain calculations (also used by the tests) ---------------- */
  const pad = n => String(n).padStart(2, '0');
  /** A day's name in the log: the date on the player's own clock. */
  const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const shift = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12);
  const counts = (days, key) => (days[key]?.secs || 0) >= DAY_MIN;

  /**
   * Days in a row with practice. Today not played yet doesn't break the
   * streak – it only ends when a whole day was missed.
   */
  function streak(days, now) {
    let d = counts(days, dayKey(now)) ? now : shift(now, -1), n = 0;
    while (counts(days, dayKey(d))) { n++; d = shift(d, -1); }
    return n;
  }

  /** The last seven days, oldest first: [{ key, label, mins, today }]. */
  function week(days, now) {
    return Array.from({ length: 7 }, (_, i) => {
      const d = shift(now, i - 6), key = dayKey(d);
      return { key, label: WEEKDAYS[d.getDay()], mins: Math.round((days[key]?.secs || 0) / 60), today: i === 6 };
    });
  }

  /** Two chords as one name, whichever way round they were picked. */
  const pairKey = (a, b) => [a, b].sort().join('|');
  const best = list => (list?.length ? Math.max(...list.map(r => r.n)) : 0);

  /* ---------------- storage ---------------- */
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s && typeof s === 'object') data = { ...blank(), ...s };
    } catch (e) { /* no storage – the log lasts until the page closes */ }
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(data)); } catch (e) { /* ignore */ } }

  const day = now => (data.days[dayKey(now)] ||= { secs: 0 });

  /* ---------------- what the app reports ---------------- */
  function addTime(secs, now = new Date()) {
    if (!(secs > 0)) return;
    day(now).secs += secs;
    save();
  }

  /** A finished chord-change round. Returns { best, before, isBest }. */
  function addDrill(a, b, n, now = new Date()) {
    const key = pairKey(a, b), list = (data.drills[key] ||= []);
    const before = best(list);
    list.push({ t: now.getTime(), n });
    if (list.length > KEEP) list.splice(0, list.length - KEEP);
    save();
    return { best: Math.max(before, n), before, isBest: n > before };
  }

  /** A finished "find the note" round: seconds for ten notes, less is better. Returns { best, before, isBest }. */
  function addNotes(key, secs, now = new Date()) {
    const list = (data.notes[key] ||= []);
    const before = list.length ? Math.min(...list.map(r => r.secs)) : 0;
    list.push({ t: now.getTime(), secs });
    if (list.length > KEEP) list.splice(0, list.length - KEEP);
    save();
    return { best: before ? Math.min(before, secs) : secs, before, isBest: !before || secs < before };
  }
  const notes = key => { const list = data.notes[key] || []; return { best: list.length ? Math.min(...list.map(r => r.secs)) : 0, list }; };
  /** The fastest round over every choice of strings, 0 = none yet. */
  const notesBest = () => Math.min(...Object.values(data.notes).flatMap(l => l.map(r => r.secs)), Infinity) % Infinity || 0;

  /** A routine played to the end. */
  function addSession(mins, now = new Date()) {
    data.sessions.push({ t: now.getTime(), mins });
    if (data.sessions.length > 400) data.sessions.splice(0, data.sessions.length - 400);
    save();
  }
  /** { count, today } – how many routines were finished, and whether one was today. */
  const sessions = (now = new Date()) => ({
    count: data.sessions.length,
    today: data.sessions.some(x => dayKey(new Date(x.t)) === dayKey(now)),
  });

  /** A strum heard by "Check my chord": did every string ring? */
  function addChord(name, clean, now = new Date()) {
    const c = (data.chords[name] ||= { clean: 0, tries: 0 });
    c.tries++;
    if (clean) c.clean++;
    c.last = now.getTime();
    save();
  }

  /* ---------------- time: counted while the app is listening ---------------- */
  let since = 0, timer = null;
  function flush() {
    if (!since) return;
    const now = Date.now();
    addTime((now - since) / 1000);
    since = now;
  }
  /** Called by the microphone: playing time runs while it is open. */
  function listening(on) {
    if (on && !since) { since = Date.now(); timer = setInterval(flush, 15000); }
    else if (!on && since) { flush(); since = 0; clearInterval(timer); }
  }

  /* ---------------- what the Practice page shows ---------------- */
  const summary = (now = new Date()) => ({
    streak: streak(data.days, now),
    today: Math.round((data.days[dayKey(now)]?.secs || 0) / 60),
    week: week(data.days, now),
    total: Math.round(Object.values(data.days).reduce((t, d) => t + (d.secs || 0), 0) / 60),
  });
  const drill = (a, b) => { const list = data.drills[pairKey(a, b)] || []; return { best: best(list), list }; };
  /** Every pair ever drilled, weakest first: [{ a, b, best, last, times }]. */
  const drills = () => Object.entries(data.drills).map(([k, list]) => {
    const [a, b] = k.split('|');
    return { a, b, best: best(list), last: list[list.length - 1].n, times: list.length };
  }).sort((x, y) => x.best - y.best);
  const chords = () => Object.entries(data.chords).map(([name, c]) => ({ name, ...c })).sort((x, y) => y.last - x.last);

  load();
  return { addTime, addDrill, addChord, addNotes, notes, notesBest, addSession, sessions, listening, summary, drill, drills, chords, streak, week, dayKey, pairKey, DAY_MIN };
})();
