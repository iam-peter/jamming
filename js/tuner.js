'use strict';
/* =====================================================================
   Tuner: listens through the microphone and shows whether a string is
   too low, too high or in tune. Standard tuning (E A D G B e) or one
   of a few common others.
   The microphone only runs while the Tuner page is open.
   ===================================================================== */
const Tuner = (() => {
  const $ = s => document.querySelector(s);
  const IN_TUNE = 5;      // cents either side that count as "in tune"
  const FAR = 50;         // cents: half a fret – "much too low/high"
  const HOLD_MS = 1500;   // keep the last reading this long after the sound stops
  const TUNED_MS = 600;   // in tune for this long = string ticked off

  // Thickest to thinnest, the way you look down at the guitar
  const LABELS = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
  // Each string's note, thickest first, as MIDI numbers. `flats` = how the notes are written.
  const TUNINGS = {
    standard: { name: 'Standard', midi: T.OPEN },
    dropD: { name: 'Drop D', midi: [38, 45, 50, 55, 59, 64], note: 'Only the thickest string goes down, from E to D.' },
    halfDown: { name: 'Half step down', midi: T.OPEN.map(m => m - 1), flats: true, note: 'Every string one fret lower.' },
    dadgad: { name: 'DADGAD', midi: [38, 45, 50, 55, 57, 62], note: 'Strings 6, 2 and 1 go down two frets.' },
    openG: { name: 'Open G', midi: [38, 43, 50, 55, 59, 62], note: 'Strings 6, 5 and 1 go down two frets.' },
    openD: { name: 'Open D', midi: [38, 45, 50, 54, 57, 62], flats: false, note: 'Strings 6, 2 and 1 go down two frets, string 3 one fret.' },
  };
  const STORE = 'jamming.tuning';
  let tuning = 'standard';
  try { const t = localStorage.getItem(STORE); if (TUNINGS[t]) tuning = t; } catch (e) { /* no storage */ }

  /** The six strings of a tuning: note, name and where to find the string. */
  function stringsOf(id) {
    const t = TUNINGS[id], std = id === 'standard';
    return t.midi.map((midi, i) => ({
      midi, freq: Pitch.freqOf(midi), ord: ORD[6 - i],
      name: std ? T.STRING_NAMES[i] : T.niceNote(midi, !!t.flats),
      // in standard tuning strings go by name; otherwise by number, since several may share a note
      label: std ? LABELS[i] : ORD[6 - i],
      where: ORD[6 - i] + ' string' + (i === 0 ? ' (thickest)' : i === 5 ? ' (thinnest)' : ''),
    }));
  }
  let STRINGS = stringsOf(tuning);

  let built = false, active = false, running = false, starting = false;
  let ctx = null, analyser = null, buf = null, timer = null;
  let lock = null;              // string index chosen by the user, or null = find it automatically
  let recent = [];              // last few readings, to steady the needle
  let lastHeard = 0, okSince = 0;
  const tuned = new Set();

  /* ---------------- page ---------------- */
  function build() {
    $('#tuner').innerHTML = `
      <div class="panel tn-card" id="tn-card">
        <div class="tn-note"><b id="tn-note">–</b><small id="tn-target">Tap Start, then play one string</small></div>
        <div class="tn-meter" aria-hidden="true">
          <div class="tn-scale"></div><div class="tn-zone"></div>
          <div class="tn-ticks"><span>−50</span><span>−25</span><span>0</span><span>+25</span><span>+50</span></div>
          <div class="tn-needle" id="tn-needle"></div>
        </div>
        <div class="tn-advice" id="tn-advice" aria-live="polite"></div>
        <div class="tn-hz" id="tn-hz"></div>
        <button class="btn primary tn-start" data-tn="toggle" id="tn-toggle"></button>
      </div>
      <div class="panel">
        <h2>Strings</h2>
        <p class="muted">The tuner finds the string by itself. Tap a string if you want to tune only that one.</p>
        <div class="tn-strings" id="tn-strings"></div>
      </div>
      <div class="panel">
        <h2>Tuning</h2>
        <div class="dr-pairs" id="tn-tunings"></div>
        <p class="muted" id="tn-tuning-note"></p>
      </div>
      <div class="panel">
        <h2>How to tune</h2>
        <ul class="tn-tips">
          <li>Play <b>one string</b> without pressing any fret and let it ring.</li>
          <li><b>Too low:</b> tighten the string – turn its tuning peg so the note goes up.
            <b>Too high:</b> loosen it.</li>
          <li>Turn the peg only a little, then play the string again.</li>
          <li>Tip: if you are too high, go a bit below the note and come back up to it. The string stays in tune better that way.</li>
        </ul>
      </div>`;
    $('#tuner').addEventListener('click', onClick);
    built = true;
    renderStrings();
    renderTunings();
    renderButton();
  }

  function renderStrings() {
    const auto = `<button class="tn-str${lock === null ? ' active' : ''}" data-tn="string" data-v="auto"><b>Auto</b><small>any</small></button>`;
    $('#tn-strings').innerHTML = auto + STRINGS.map((s, i) =>
      `<button class="tn-str${lock === i ? ' active' : ''}${tuned.has(i) ? ' done' : ''}" data-tn="string" data-v="${i}" title="${s.where}">
        <b>${s.name}</b><small>${s.ord}</small></button>`).join('');
  }

  function renderTunings() {
    $('#tn-tunings').innerHTML = Object.entries(TUNINGS).map(([id, t]) =>
      `<button class="dr-pair${id === tuning ? ' active' : ''}" data-tn="tuning" data-v="${id}"><b>${t.name}</b>
        <small>${stringsOf(id).map(s => s.name).join(' ')}</small></button>`).join('');
    $('#tn-tuning-note').textContent = tuning === 'standard' ? ''
      : `${TUNINGS[tuning].note} The chord diagrams, the chord check and the fretboard in this app stay in standard tuning.`;
  }

  function setTuning(id) {
    tuning = id;
    STRINGS = stringsOf(id);
    try { localStorage.setItem(STORE, id); } catch (e) { /* ignore */ }
    lock = null;
    recent = [];
    tuned.clear();
    renderStrings();
    renderTunings();
    if (!running) idle('Tap Start, then play one string');
  }

  function renderButton() {
    $('#tn-toggle').innerHTML = running
      ? '<svg class="ic"><use href="#i-mic_off"/></svg>Stop'
      : '<svg class="ic"><use href="#i-mic"/></svg>Start tuner';
  }

  function onClick(e) {
    const el = e.target.closest('[data-tn]');
    if (!el) return;
    if (el.dataset.tn === 'toggle') running ? stop() : start();
    if (el.dataset.tn === 'tuning') setTuning(el.dataset.v);
    if (el.dataset.tn === 'string') {
      lock = el.dataset.v === 'auto' ? null : Number(el.dataset.v);
      recent = [];
      renderStrings();
      if (!running) idle(lock === null ? 'Tap Start, then play one string' : `Tap Start, then play the ${STRINGS[lock].label} string`);
    }
  }

  /* ---------------- display ---------------- */
  function setCard(cls) { $('#tn-card').className = 'panel tn-card ' + cls; }
  function setText(id, text) { const el = $(id); if (el.textContent !== text) el.textContent = text; }

  function idle(msg) {
    setCard('');
    setText('#tn-note', lock === null ? '–' : STRINGS[lock].name);
    setText('#tn-target', msg);
    setText('#tn-advice', '');
    setText('#tn-hz', '');
    $('#tn-needle').style.left = '50%';
  }

  function showError(msg) {
    idle('');
    $('#tn-advice').innerHTML = `<span class="tn-error">${msg}</span>`;
  }

  function show(freq, idx, cents) {
    const s = STRINGS[idx], a = Math.abs(cents);
    const notString = lock === null && a > 150; // nowhere near an open string
    let cls, advice;
    if (notString) {
      const n = Math.round(Pitch.midiOf(freq));
      cls = 'far';
      advice = `That's ${T.niceNote(n, false)} – play an open string`;
    } else if (a <= IN_TUNE) { cls = 'ok'; advice = '✓ In tune'; }
    else if (cents < -FAR) { cls = 'far'; advice = 'Much too low – tighten the string'; }
    else if (cents > FAR) { cls = 'far'; advice = 'Much too high – loosen the string'; }
    else if (cents < 0) { cls = 'low'; advice = 'Too low – tighten a little'; }
    else { cls = 'high'; advice = 'Too high – loosen a little'; }

    setCard(cls);
    setText('#tn-note', s.name);
    setText('#tn-target', s.where);
    setText('#tn-advice', advice);
    setText('#tn-hz', `${freq.toFixed(1)} Hz · ${cents > 0 ? '+' : cents < 0 ? '−' : ''}${Math.abs(Math.round(cents))} cents`);
    $('#tn-needle').style.left = (50 + Math.max(-50, Math.min(50, cents))) + '%';

    // Ticked off once it has stayed in tune for a moment
    const now = performance.now();
    if (cls === 'ok') {
      if (!okSince) okSince = now;
      if (now - okSince > TUNED_MS && !tuned.has(idx)) { tuned.add(idx); renderStrings(); }
    } else okSince = 0;
  }

  /* ---------------- listening ---------------- */
  const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const nearest = f => STRINGS.reduce((best, s, i) =>
    Math.abs(Pitch.centsOff(f, s.freq)) < Math.abs(Pitch.centsOff(f, STRINGS[best].freq)) ? i : best, 0);

  function tick() {
    analyser.getFloatTimeDomainData(buf);
    const r = Pitch.detect(buf, ctx.sampleRate);
    const now = performance.now();
    if (!r) {
      if (now - lastHeard > HOLD_MS) { recent = []; okSince = 0; idle(lock === null ? 'Listening… play one string' : `Listening… play the ${STRINGS[lock].label} string`); }
      else $('#tn-card').classList.add('stale');
      return;
    }
    lastHeard = now;
    // A jump of more than half a fret = a new string: start over instead of averaging
    if (recent.length && Math.abs(Pitch.centsOff(r.freq, median(recent))) > 50) recent = [];
    recent.push(r.freq);
    if (recent.length > 5) recent.shift();
    const f = median(recent);
    const idx = lock ?? nearest(f);
    show(f, idx, Pitch.centsOff(f, STRINGS[idx].freq));
  }

  async function start() {
    if (running || starting) return;
    starting = true;
    idle('Starting the microphone…');
    try {
      // 4096 samples ≈ 85 ms of sound: several periods of the low E string
      ({ ctx, analyser } = await Mic.open(4096, stopped));
    } catch (err) {
      starting = false;
      showError(err.message);
      return;
    }
    starting = false;
    if (!active) { Mic.close(); return; } // the page was left while we waited
    buf = new Float32Array(analyser.fftSize);
    running = true;
    lastHeard = 0;
    recent = [];
    timer = setInterval(tick, 50);
    renderButton();
    idle(lock === null ? 'Listening… play one string' : `Listening… play the ${STRINGS[lock].label} string`);
  }

  /** The microphone was closed – by us, by the chord check, or because the app went to the background. */
  function stopped() {
    clearInterval(timer);
    timer = null;
    ctx = analyser = null;
    running = false;
    if (built) { renderButton(); idle('Tap Start, then play one string'); }
  }

  const stop = () => Mic.close();

  /** Called by the app whenever the page changes. */
  function setActive(on) {
    active = on;
    if (on && !built) build();
    if (!on && running) stop();
  }

  return { setActive, TUNINGS, stringsOf };
})();
