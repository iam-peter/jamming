'use strict';
/* =====================================================================
   Find the note: the app names a note and a string, you play it, and it
   listens (the tuner's pitch detection). Ten notes are one round; the
   time is kept in log.js. A wrong note gets a hint – how many frets up
   or down – so the round teaches where the notes are.
   ===================================================================== */
const Notes = (() => {
  const $ = s => document.querySelector(s);
  const ROUND = 10, TOP_FRET = 12;
  const STRINGS = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  const PLAIN = [0, 2, 4, 5, 7, 9, 11]; // notes without ♯ or ♭

  let opts = { string: 'all', sharps: false };
  let phase = 'idle';                 // idle → run → done
  let target = null, done = 0, startAt = 0, outcome = null, shown = false;
  let feedback = '', okUntil = 0, last = null;
  let active = false, starting = false, built = false;
  let ctx = null, analyser = null, buf = null, timer = null, recent = [];

  /* ---------------- the questions (plain logic, also used by the tests) ---------------- */
  /** Every place a round may ask for: [{ string, fret, midi, pc }], frets 0…12. */
  function places(o, open = T.OPEN) {
    const out = [];
    open.forEach((m, si) => {
      if (o.string !== 'all' && Number(o.string) !== si) return;
      for (let fret = 0; fret < TOP_FRET; fret++) {
        const pc = T.mod(m + fret);
        if (o.sharps || PLAIN.includes(pc)) out.push({ string: si, fret, midi: m + fret, pc });
      }
    });
    return out;
  }

  /** The next question: never the same note twice in a row. `rnd` = Math.random. */
  function pick(o, prev, rnd = Math.random) {
    const all = places(o).filter(p => !prev || p.pc !== prev.pc);
    return all[Math.floor(rnd() * all.length)];
  }

  /**
   * What a heard note means for the question: 'ok', or how to get there.
   * The octave counts – the same note an octave up (fret + 12) is right as well.
   */
  function judge(midi, t) {
    if (midi === t.midi || midi === t.midi + 12) return { ok: true };
    const d = t.midi - midi; // + = the target is higher
    return { ok: false, frets: Math.abs(d), up: d > 0 };
  }

  const setKey = o => `${o.string}${o.sharps ? '#' : ''}`;
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  /* ---------------- page ---------------- */
  function render() {
    const el = $('#notes');
    if (!el) return;
    built = true;
    const busy = phase === 'run';
    const chip = (v, label) => `<button class="dr-pair${String(opts.string) === String(v) ? ' active' : ''}" data-nt="string" data-v="${v}"${busy ? ' disabled' : ''}><b>${label}</b></button>`;
    const best = Log.notes(setKey(opts)).best;
    el.innerHTML = `
      <div class="dr-pairs">${chip('all', 'All strings')}${STRINGS.map((s, i) => chip(i, s)).join('')}</div>
      <label class="check"><input type="checkbox" id="nt-sharps"${opts.sharps ? ' checked' : ''}${busy ? ' disabled' : ''}><span>With ♯ and ♭<small>all twelve notes, not just A to G</small></span></label>
      <div class="panel nt-card" id="nt-card">
        <small id="nt-top"></small>
        <b id="nt-note"></b>
        <small id="nt-where"></small>
        <div id="nt-hint"></div>
      </div>
      <div class="dr-meter">
        <div><b id="nt-done">0</b><small>of ${ROUND}</small></div>
        <div><b id="nt-time">0:00</b><small>time</small></div>
        <div><b>${best ? clock(best) : '–'}</b><small>your best</small></div>
      </div>
      <div class="pl-status${busy ? ' on' : ''}" id="nt-status" aria-live="polite"></div>
      <div class="pl-controls">
        ${busy ? '<button class="btn" data-nt="show">Show me</button>' : ''}
        ${busy
          ? '<button class="btn primary pl-listen" data-nt="toggle"><svg class="ic"><use href="#i-mic_off"/></svg>Stop</button>'
          : `<button class="btn primary pl-listen" data-nt="toggle"><svg class="ic"><use href="#i-mic"/></svg>${phase === 'done' ? 'Again' : 'Start'}</button>`}
      </div>
      <p class="pl-help">Play one note at a time and let it ring. The app says how many frets up or down you are, so guessing is fine.
        Start with one string – the low E and A strings matter most, because chords are named after the note on them.</p>`;
    paint();
  }

  function paint() {
    if (!$('#nt-card')) return;
    const now = performance.now(), ok = now < okUntil;
    const set = (id, html) => { const el = $(id); if (el.innerHTML !== html) el.innerHTML = html; };
    $('#nt-card').className = 'panel nt-card' + (ok ? ' ok' : '');
    if (phase === 'run' && target) {
      set('#nt-top', ok ? '✓' : 'Play');
      set('#nt-note', T.niceNote(target.pc, false));
      set('#nt-where', `on the <b>${STRINGS[target.string]}</b> string`);
      set('#nt-hint', shown ? (target.fret ? `fret ${target.fret}` : 'the open string') : '');
    } else {
      set('#nt-top', phase === 'done' ? 'Round finished' : 'Find the note');
      set('#nt-note', phase === 'done' ? clock(outcome.secs) : '?');
      set('#nt-where', phase === 'done' ? `for ${ROUND} notes` : 'a note and a string – you play it');
      set('#nt-hint', '');
    }
    set('#nt-done', String(done));
    set('#nt-time', clock(phase === 'run' ? (now - startAt) / 1000 : phase === 'done' ? outcome.secs : 0));
    set('#nt-status', statusText());
  }

  function statusText() {
    if (feedback) return feedback;
    if (phase === 'run') return 'Listening…';
    if (phase === 'done') {
      const o = outcome;
      return o.isBest && o.before ? `<b>New best</b> – ${Math.round(o.before - o.secs)} seconds faster than before!`
        : o.isBest ? 'That’s your first time for this choice of strings.' : `Your best is ${clock(o.best)}.`;
    }
    return 'Tap <b>Start</b>. Ten notes are one round.';
  }

  /* ---------------- listening ---------------- */
  function next() {
    last = target;
    target = pick(opts, target);
    shown = false;
    recent = [];
  }

  function tick() {
    analyser.getFloatTimeDomainData(buf);
    const r = Pitch.detect(buf, ctx.sampleRate);
    hear(r ? Pitch.midiOf(r.freq) : null, performance.now());
  }

  /** One reading of the pitch (a MIDI number with fraction, or null). Separate from tick() so it can be tried without a microphone. */
  function hear(m, now) {
    if (phase !== 'run') return;
    if (now < okUntil) { paint(); return; }           // the tick of a right answer stays up for a moment
    if (m == null || Math.abs(m - Math.round(m)) > 0.4) { recent = []; paint(); return; }
    const midi = Math.round(m);
    // the same note three times running: a played note, not a slip of the finger
    recent.push(midi);
    if (recent.length > 3) recent.shift();
    if (recent.length < 3 || recent.some(x => x !== midi)) { paint(); return; }
    const j = judge(midi, target);
    if (j.ok) {
      done++;
      feedback = '';
      okUntil = now + 700;
      if (done >= ROUND) { finish(now); return; }
      next();
    } else if (last && (midi === last.midi || midi === last.midi + 12)) {
      feedback = ''; // the note before is still ringing
    } else {
      const name = T.niceNote(midi, false);
      feedback = j.frets > 12
        ? `That’s <b>${name}</b> – on another string. Look for it on the <b>${STRINGS[target.string]}</b> string.`
        : `That’s <b>${name}</b> – go <b>${j.frets} fret${j.frets === 1 ? '' : 's'} ${j.up ? 'up' : 'down'}</b> (${j.up ? 'towards the body' : 'towards the head'}).`;
    }
    paint();
  }

  function finish(now) {
    const secs = Math.round((now - startAt) / 100) / 10;
    outcome = { secs, ...Log.addNotes(setKey(opts), secs) };
    phase = 'done';
    okUntil = 0;
    Mic.close();
  }

  async function start() {
    if (starting || phase === 'run') return;
    starting = true;
    feedback = 'Starting the microphone…';
    paint();
    try {
      ({ ctx, analyser } = await Mic.open(4096, stopped));
    } catch (err) {
      starting = false;
      feedback = `<span class="ear-error">${err.message}</span>`;
      paint();
      return;
    }
    starting = false;
    feedback = '';
    if (!active) { Mic.close(); return; }
    buf = new Float32Array(analyser.fftSize);
    phase = 'run';
    done = 0;
    outcome = null;
    target = last = null;
    next();
    startAt = performance.now();
    timer = setInterval(tick, 50);
    render();
  }

  function stopped() {
    clearInterval(timer);
    timer = null;
    ctx = analyser = null;
    feedback = phase === 'run' ? 'Stopped early – this round doesn’t count.' : '';
    if (phase !== 'done') { phase = 'idle'; done = 0; }
    render();
    feedback = '';
  }

  function onClick(e) {
    const el = e.target.closest('[data-nt]');
    if (!el) return;
    if (el.dataset.nt === 'toggle') phase === 'run' ? Mic.close() : start();
    else if (el.dataset.nt === 'show') { shown = true; paint(); }
    else if (el.dataset.nt === 'string') { opts.string = el.dataset.v; phase = 'idle'; done = 0; render(); }
  }

  /* ---------------- the app's side ---------------- */
  function setActive(on) {
    active = on;
    if (on && !built) render();
    if (!on && phase === 'run') Mic.close();
  }

  function init() {
    document.addEventListener('click', onClick);
    document.addEventListener('change', e => {
      if (e.target.id === 'nt-sharps') { opts.sharps = e.target.checked; phase = 'idle'; done = 0; render(); }
    });
  }

  return { init, setActive, places, pick, judge };
})();
