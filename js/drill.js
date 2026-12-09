'use strict';
/* =====================================================================
   Chord changes: switch between two chords as often as you can in one
   minute. The app listens and counts the changes itself, so both hands
   stay on the guitar. The clock starts with the first chord it hears.
   Recognition is in follow.js (the same as the play-along), the scores
   are kept in log.js.
   ===================================================================== */
const Drill = (() => {
  const $ = s => document.querySelector(s);
  const SECS = 60;
  let data = null;            // { sub, chords: [{ name, color, root, voicing, shapes }] }
  let pair = [0, 1];          // the two chords, as indexes into data.chords
  let cur = 0;                // which of the two is to be played now (0 or 1)
  let phase = 'idle';         // idle → ready (listening, clock not started) → run → done
  let count = 0, startAt = 0, outcome = null, note = '';
  let active = false, starting = false;
  let ctx = null, analyser = null, buf = null, timer = null, tracker = null;

  const chord = k => data.chords[pair[k]];

  /** Every pair of chords in the progression, with its best score so far. */
  function pairs() {
    const out = [];
    data.chords.forEach((a, i) => data.chords.forEach((b, j) => {
      if (j > i) out.push({ i, j, best: Log.drill(a.name, b.name).best });
    }));
    return out;
  }

  /* ---------------- page ---------------- */
  function card(k) {
    const c = chord(k), on = (phase === 'ready' || phase === 'run') && k === cur;
    return `<div class="dr-card${on ? ' on' : ''}" data-k="${k}" style="--c:${c.color}">
      <div class="pl-name">${c.name}</div>
      <div class="pl-diagram">${Chords.diagram(c.voicing, c.root)}</div></div>`;
  }

  function render() {
    const el = $('#drill');
    if (!el || !data) return;
    if (data.chords.length < 2) {
      el.innerHTML = `<p class="pl-sub">${data.sub}</p>
        <div class="pl-status">This progression has only one chord. Pick another one on the Jam page to practise changes.</div>`;
      return;
    }
    const busy = phase === 'ready' || phase === 'run';
    const picks = pairs().map(p => {
      const a = data.chords[p.i], b = data.chords[p.j], on = p.i === pair[0] && p.j === pair[1];
      return `<button class="dr-pair${on ? ' active' : ''}" data-dr="pair" data-v="${p.i}:${p.j}"${busy ? ' disabled' : ''}>
        <b>${a.name} ↔ ${b.name}</b><small>${p.best ? 'best ' + p.best : 'new'}</small></button>`;
    }).join('');
    const hist = Log.drill(chord(0).name, chord(1).name);
    el.innerHTML = `
      <p class="pl-sub">${data.sub}</p>
      <div class="dr-pairs">${picks}</div>
      <div class="dr-stage">${card(0)}<div class="dr-arrow">↔</div>${card(1)}</div>
      <div class="dr-meter">
        <div><b id="dr-count">${count}</b><small>changes</small></div>
        <div><b id="dr-time">${clock(SECS)}</b><small>left</small></div>
        <div><b>${hist.best || '–'}</b><small>your best</small></div>
      </div>
      <div class="dr-bar"><i id="dr-fill"></i></div>
      <div class="pl-status${busy ? ' on' : ''}" id="dr-status" aria-live="polite">${statusText()}</div>
      <div class="pl-controls">${busy
        ? '<button class="btn primary pl-listen" data-dr="toggle"><svg class="ic"><use href="#i-mic_off"/></svg>Stop</button>'
        : `<button class="btn primary pl-listen" data-dr="toggle"><svg class="ic"><use href="#i-mic"/></svg>${phase === 'done' ? 'Again' : 'Start'}</button>`}</div>
      ${hist.list.length > 1 ? `<p class="dr-hist"><span class="mini-l">Last rounds</span> ${hist.list.slice(-8).map(r => `<span>${r.n}</span>`).join('')}</p>` : ''}
      <p class="pl-help">Strum each chord once, then change – as often as you can in one minute. The clock starts with your first chord.
        Clean beats fast: a change only counts when the app hears the other chord.
        Around 30 changes a minute is enough to play most songs; 60 is fluent.</p>`;
    paint();
  }

  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function statusText() {
    if (note) return note;
    const c = chord(cur), other = chord(1 - cur);
    switch (phase) {
      case 'ready': return `Listening… play <b>${c.name}</b> to start the clock.`;
      case 'run': return `Now <b style="color:${c.color}">${c.name}</b> – then back to ${other.name}.`;
      case 'done': {
        const o = outcome;
        const verdict = o.isBest && o.before ? `New best – ${o.n - o.before} more than before!`
          : o.isBest ? 'That’s your first score for this pair.'
            : o.n === o.best ? 'Same as your best.' : `Your best is ${o.best}.`;
        return `<b>${o.n} change${o.n === 1 ? '' : 's'}</b> in one minute. ${verdict}`;
      }
      default: return `Tap <b>Start</b>, then switch between <b>${c.name}</b> and <b>${other.name}</b> for one minute.`;
    }
  }

  /** The parts that change many times a second – without redrawing the page. */
  function paint() {
    const left = phase === 'run' ? Math.max(0, SECS - (performance.now() - startAt) / 1000) : phase === 'done' ? 0 : SECS;
    const t = $('#dr-time'), c = $('#dr-count'), f = $('#dr-fill'), s = $('#dr-status');
    if (!t) return;
    t.textContent = clock(Math.ceil(left));
    c.textContent = count;
    f.style.width = `${100 * (1 - left / SECS)}%`;
    const text = statusText();
    if (s.innerHTML !== text) s.innerHTML = text;
    document.querySelectorAll('.dr-card').forEach(el =>
      el.classList.toggle('on', (phase === 'ready' || phase === 'run') && Number(el.dataset.k) === cur));
  }

  /* ---------------- listening ---------------- */
  function tick() {
    analyser.getFloatTimeDomainData(buf);
    // scores for [the chord to play now, the other one]
    const sc = Follow.scores(buf, ctx.sampleRate, [chord(cur).shapes, chord(1 - cur).shapes], T.OPEN);
    step(sc, performance.now());
  }

  /** One reading of the sound. Separate from tick() so it can be tried without a microphone. */
  function step(sc, now) {
    if (phase === 'ready') {
      // either chord starts the clock
      if (sc && Math.max(sc[0], sc[1]) > 0.55) {
        if (sc[1] > sc[0]) cur = 1 - cur;
        phase = 'run';
        startAt = now;
        cur = 1 - cur; // that chord is done – the other one is next
        tracker.reset();
      }
    } else if (phase === 'run') {
      if (now - startAt >= SECS * 1000) { finish(); return; }
      // the tracker says true once the chord we were on has clearly given way to the one asked for
      if (tracker.step(sc && [sc[1], sc[0]])) { count++; cur = 1 - cur; tracker.reset(); flash(); }
    }
    paint();
  }

  function flash() {
    const el = $('#dr-count');
    if (!el) return;
    el.classList.remove('bump');
    void el.offsetWidth; // restart the animation
    el.classList.add('bump');
  }

  function finish() {
    const res = Log.addDrill(chord(0).name, chord(1).name, count);
    outcome = { n: count, ...res };
    phase = 'done';
    Mic.close();
  }

  async function start() {
    if (starting || phase === 'ready' || phase === 'run') return;
    starting = true;
    note = 'Starting the microphone…';
    paint();
    try {
      ({ ctx, analyser } = await Mic.open(16384, stopped));
    } catch (err) {
      starting = false;
      note = `<span class="ear-error">${err.message}</span>`;
      paint();
      return;
    }
    starting = false;
    note = '';
    if (!active) { Mic.close(); return; }
    buf = new Float32Array(analyser.fftSize);
    tracker = Follow.tracker();
    phase = 'ready';
    count = 0;
    cur = 0;
    outcome = null;
    timer = setInterval(tick, 120);
    render();
  }

  /** The microphone was closed – by us at the end, by the Stop button, or because the app went to the background. */
  function stopped() {
    clearInterval(timer);
    timer = null;
    ctx = analyser = null;
    if (phase === 'run') note = 'Stopped early – this round doesn’t count.';
    if (phase !== 'done') { phase = 'idle'; count = 0; }
    render();
    note = '';
  }

  function onClick(e) {
    const el = e.target.closest('[data-dr]');
    if (!el || !data) return;
    if (el.dataset.dr === 'toggle') { phase === 'ready' || phase === 'run' ? Mic.close() : start(); }
    else if (el.dataset.dr === 'pair') {
      pair = el.dataset.v.split(':').map(Number);
      phase = 'idle'; count = 0; cur = 0; outcome = null;
      render();
    }
  }

  /* ---------------- the app's side ---------------- */
  /** The chords to choose from. Starts on the pair with the lowest best score – the one that needs it most. */
  function load(d) {
    data = d;
    phase = 'idle'; count = 0; cur = 0; outcome = null; note = '';
    const all = d.chords.length > 1 ? pairs() : [];
    const weakest = all.reduce((w, p) => (!w || p.best < w.best ? p : w), null);
    pair = weakest ? [weakest.i, weakest.j] : [0, 1];
    render();
  }

  function setActive(on) {
    active = on;
    if (!on && (phase === 'ready' || phase === 'run')) Mic.close();
  }

  function init() { document.addEventListener('click', onClick); }

  return { init, load, setActive };
})();
