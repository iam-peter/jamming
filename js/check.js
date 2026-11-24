'use strict';
/* =====================================================================
   "Check my chord" on the Jam page: listens for a strum and tells the
   player, string by string, what to fix. The analysis is in ear.js.
   ===================================================================== */
const Check = (() => {
  const NAMES = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  const ORD = ['6th', '5th', '4th', '3rd', '2nd', '1st'];
  const SYMBOL = { ok: '✓', missing: '✗', wrong: '✗', tune: '~', unsure: '?', muted: '×', extra: '!' };
  const TITLE = {
    ok: 'rings', missing: 'not ringing', wrong: 'wrong note', tune: 'out of tune', unsure: 'can’t tell by ear',
    muted: 'not played', extra: 'should stay silent',
  };
  const PROBLEMS = ['missing', 'wrong', 'tune', 'extra'];

  let el = null, chord = null, key = '';
  let active = false, listening = false, starting = false;
  let ctx = null, analyser = null, buf = null, timer = null;
  let result = null, message = '', hearing = false;
  let levels = [], lastOnset = 0, captureAt = 0;

  /* ---------------- page ---------------- */
  /** Called by the app every time the chord card is drawn. */
  function mount(container, c) {
    el = container;
    const k = c.name + ':' + c.frets.join(',');
    if (k !== key) { result = null; message = ''; }
    key = k;
    chord = c;
    render();
  }

  function render() {
    if (!el || !el.isConnected) return;
    const btn = listening
      ? '<button class="btn ear-btn on" data-ear="toggle"><svg class="ic"><use href="#i-mic_off"/></svg>Stop listening</button>'
      : '<button class="btn ear-btn" data-ear="toggle"><svg class="ic"><use href="#i-mic"/></svg>Check my chord</button>';
    let body = '';
    if (message) body = `<p class="ear-msg">${message}</p>`;
    else if (result) body = resultHTML(result);
    else if (listening) body = `<p class="ear-msg">${hearing ? 'Listening…' : `Strum <b>${chord.name}</b> once and let it ring.`}</p>`;
    else body = '<p class="ear-msg muted">Play the chord and the app tells you which strings ring and what to fix.</p>';
    el.innerHTML = `<div class="ear-head">${btn}</div>${body}`;
  }

  function resultHTML(r) {
    const issues = r.strings.filter(s => PROBLEMS.includes(s.state));
    const good = !issues.length && !r.wrong.length;
    const cells = r.strings.map((s, i) => `<div class="ear-str ${s.state}" title="${NAMES[i]} string: ${TITLE[s.state]}">
        <b>${SYMBOL[s.state]}</b><small>${T.STRING_NAMES[i]}</small></div>`).join('');
    const unsure = r.strings.some(s => s.state === 'unsure');
    return `
      <div class="ear-verdict ${good ? 'good' : 'fix'}">${good ? `✓ That’s ${chord.name}!` : 'Almost – here’s what to fix'}</div>
      <div class="ear-strings">${cells}</div>
      ${good ? '' : `<ul class="ear-tips">${tips(r).map(t => `<li>${t}</li>`).join('')}</ul>`}
      <p class="ear-foot">✓ rings · ✗ not ringing or wrong note · ~ out of tune · × not played${unsure ? ' · ? can’t tell by ear (same note as another string, an octave apart)' : ''}</p>`;
  }

  const list = idx => {
    const names = idx.map(i => `<b>${NAMES[i]}</b>`);
    return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  };

  function tips(r) {
    const out = [];
    const idxOf = st => r.strings.map((s, i) => (s.state === st ? i : -1)).filter(i => i >= 0);
    const wrong = r.wrong.map(w => `<b>${T.niceNote(w.pc, chord.flats)}</b>`);
    if (wrong.length) {
      out.push(`I hear ${wrong.join(' and ')} – ${wrong.length > 1 ? 'they don’t' : 'that doesn’t'} belong to ${chord.name}. Check that every finger is on the right string and fret.`);
    }
    for (const i of idxOf('wrong')) {
      const s = r.strings[i], d = s.heard - s.midi, frets = Math.abs(d) === 1 ? 'one fret' : 'two frets';
      const heard = T.niceNote(s.heard, chord.flats), want = T.niceNote(s.midi, chord.flats);
      out.push(chord.frets[i] === 0 && d > 0
        ? `The <b>${NAMES[i]}</b> string plays ${heard} instead of ${want}. It should ring open – a finger is pressing or touching it.`
        : `The <b>${NAMES[i]}</b> string plays ${heard} instead of ${want} – move that finger ${frets} towards the ${d > 0 ? 'head' : 'body'} of the guitar.`);
    }
    const missing = idxOf('missing');
    if (missing.length) {
      out.push(`The ${list(missing)} string${missing.length > 1 ? 's don’t' : ' doesn’t'} ring. Press with the very tip of your finger, close to the fret, and make sure no other finger touches ${missing.length > 1 ? 'them' : 'it'}.`);
    }
    const extra = idxOf('extra');
    if (extra.length) {
      out.push(`The ${list(extra)} string should stay silent (×). Start your strum on the next string, or rest a finger lightly on it.`);
    }
    for (const i of idxOf('tune')) {
      const c = Math.round(r.strings[i].cents);
      out.push(`The <b>${NAMES[i]}</b> string is out of tune (${Math.abs(c)} cents ${c < 0 ? 'low' : 'high'}). <button class="link" data-act="view" data-v="tuner">Open the Tuner</button>`);
    }
    return out;
  }

  /* ---------------- listening ---------------- */
  function rmsTail(n) {
    let s = 0;
    for (let i = buf.length - n; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / n);
  }

  function tick() {
    const now = performance.now();
    analyser.getFloatTimeDomainData(buf);

    if (captureAt && now >= captureAt) {
      captureAt = 0;
      const r = Ear.analyse(buf, ctx.sampleRate, chord.frets, T.OPEN, chord.pcs);
      hearing = false;
      if (r) { result = r; message = ''; }
      render();
      return;
    }

    // A strum = the sound suddenly gets much louder than a moment ago
    const level = rmsTail(1024);
    const before = levels.length >= 4 ? levels[levels.length - 4] : level;
    levels.push(level);
    if (levels.length > 20) levels.shift();
    if (!captureAt && level > 0.01 && level > before * 3 && now - lastOnset > 700) {
      lastOnset = now;
      // Wait until the analyser's buffer holds only sound from after the strum
      captureAt = now + (1000 * buf.length) / ctx.sampleRate + 60;
      hearing = true;
      if (!result) render();
    }
  }

  async function start() {
    if (listening || starting) return;
    starting = true;
    message = 'Starting the microphone…';
    render();
    try {
      // 16384 samples ≈ a third of a second: fine enough to tell neighbouring notes apart
      ({ ctx, analyser } = await Mic.open(16384, stopped));
    } catch (err) {
      starting = false;
      message = `<span class="ear-error">${err.message}</span>`;
      render();
      return;
    }
    starting = false;
    if (!active) { Mic.close(); return; }
    buf = new Float32Array(analyser.fftSize);
    listening = true;
    message = '';
    levels = [];
    captureAt = 0;
    timer = setInterval(tick, 30);
    render();
  }

  /** The microphone was closed – by us, by the tuner, or because the app went to the background. */
  function stopped() {
    clearInterval(timer);
    timer = null;
    ctx = analyser = null;
    listening = hearing = false;
    captureAt = 0;
    render();
  }

  function setActive(on) {
    active = on;
    if (!on && listening) Mic.close();
  }

  document.addEventListener('click', e => {
    if (e.target.closest('[data-ear="toggle"]')) listening ? Mic.close() : start();
  });

  return { mount, setActive };
})();
