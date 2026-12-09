'use strict';
/* =====================================================================
   "Check my chord" on the Jam page: listens for a strum and tells the
   player, string by string, what to fix. Strum detection is in strum.js,
   the analysis in ear.js. The camera coach reuses resultHTML() and tips().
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
  let result = null, message = '', hearing = false, voice = null, asked = 0;

  /* ---------------- page ---------------- */
  /** Called by the app every time the chord card is drawn. */
  function mount(container, c) {
    el = container;
    const k = c.name + ':' + c.frets.join(',');
    if (k !== key) { result = null; message = ''; voice = null; asked++; }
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
    else if (result) body = Teacher.bubble(voice) + resultHTML(result, chord, tips(result, chord));
    else if (listening) body = `<p class="ear-msg">${hearing ? 'Listening…' : `Strum <b>${chord.name}</b> once and let it ring.`}</p>`;
    else body = '<p class="ear-msg muted">Play the chord and the app tells you which strings ring and what to fix.</p>';
    el.innerHTML = `<div class="ear-head">${btn}</div>${body}`;
  }

  /** The verdict, one box per string and the list of tips. */
  function resultHTML(r, chord, tipList) {
    const issues = r.strings.filter(s => PROBLEMS.includes(s.state));
    const good = !issues.length && !r.wrong.length;
    const cells = r.strings.map((s, i) => `<div class="ear-str ${s.state}" title="${NAMES[i]} string: ${TITLE[s.state]}">
        <b>${SYMBOL[s.state]}</b><small>${T.STRING_NAMES[i]}</small></div>`).join('');
    const unsure = r.strings.some(s => s.state === 'unsure');
    return `
      <div class="ear-verdict ${good ? 'good' : 'fix'}">${good ? `✓ That’s ${chord.name}!` : 'Almost – here’s what to fix'}</div>
      <div class="ear-strings">${cells}</div>
      ${good || !tipList.length ? '' : `<ul class="ear-tips">${tipList.map(t => `<li>${t}</li>`).join('')}</ul>`}
      <p class="ear-foot">✓ rings · ✗ not ringing or wrong note · ~ out of tune · × not played${unsure ? ' · ? can’t tell by ear (same note as another string, an octave apart)' : ''}</p>`;
  }

  const list = idx => {
    const names = idx.map(i => `<b>${NAMES[i]}</b>`);
    return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  };

  /** What to fix, from the sound alone. chord: { name, frets, flats }. */
  function tips(r, chord) {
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

  /** The coach's voice (Gemini Nano, if the phone has it) about this strum. */
  function ask(r) {
    const token = ++asked;
    voice = Teacher.enabled() && Teacher.info.status === 'available' ? 'thinking' : null;
    Teacher.say({
      chord: chord.name, shape: chord.frets.map(f => f ?? 'x').join(''), next: chord.next, fingering: chord.voicing,
      result: r, tips: tips(r, chord), noteName: m => T.niceNote(m, chord.flats),
    }).then(text => { if (token === asked) { voice = text; render(); } });
  }

  /* ---------------- listening ---------------- */
  async function start() {
    if (listening || starting) return;
    starting = true;
    message = 'Starting the microphone…';
    render();
    try {
      await Strum.start({
        onHeard: () => { hearing = true; if (!result) render(); },
        onStrum: (buf, sampleRate) => {
          const r = Ear.analyse(buf, sampleRate, chord.frets, T.OPEN, chord.pcs);
          hearing = false;
          if (r) {
            result = r; message = ''; ask(r);
            Log.addChord(chord.name, !r.wrong.length && !r.strings.some(s => PROBLEMS.includes(s.state)));
          }
          render();
        },
        onStop: () => { listening = hearing = false; render(); },
      });
    } catch (err) {
      starting = false;
      message = `<span class="ear-error">${err.message}</span>`;
      render();
      return;
    }
    starting = false;
    if (!active) { Strum.stop(); return; }
    listening = true;
    message = '';
    render();
  }

  function setActive(on) {
    active = on;
    if (!on && listening) Strum.stop();
  }

  document.addEventListener('click', e => {
    if (e.target.closest('[data-ear="toggle"]')) listening ? Strum.stop() : start();
  });

  return { mount, setActive, resultHTML, tips, NAMES };
})();
