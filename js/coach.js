'use strict';
/* =====================================================================
   Camera coach: the phone watches the fretting hand and says which
   finger to move. The guitar neck is marked once with four taps (see
   neck.js), then the chord's finger positions are drawn onto the picture
   and every fingertip is checked against them. Hand tracking: hands.js.
   With "Listen too" it also hears each strum (strum.js, ear.js) and
   explains what went wrong with the help of the picture (combine.js).
   ===================================================================== */
const Coach = (() => {
  const $ = s => document.querySelector(s);
  const STORE = 'jamming.neck';
  const FINGER_COLOR = ['', '#4b8bf5', '#34d17a', '#f5a524', '#f06aa8'];
  const STEPS = [
    'Tap where the <b>thickest string</b> (low E) crosses the <b>nut</b>.',
    'Tap where the <b>thinnest string</b> (high e) crosses the <b>nut</b>.',
    'Tap the <b>thickest string</b> on the <b>5th fret</b> – the metal fret just past the single dot.',
    'Tap the <b>thinnest string</b> on the same <b>5th fret</b>.',
  ];
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

  let chord = null, onStep = () => {};
  let active = false, running = false, starting = false;
  let stream = null, raf = 0, lastDetect = 0, lastFeedback = 0;
  let cal = loadCal(), calTaps = null; // calTaps = points so far while marking the neck
  let hands = null, history = [], message = '';
  let listening = false, listenStarting = false, hearing = false, sound = null, soundMsg = '', asked = 0;

  function loadCal() {
    try { const t = JSON.parse(localStorage.getItem(STORE)); return t ? Neck.calibrate(t) : null; } catch (e) { return null; }
  }

  /* ---------------- page ---------------- */
  // The page is built once (so the video keeps playing); its parts are updated in place.
  function build() {
    $('#coach').innerHTML = `
      <div class="cc-head" id="cc-head"></div>
      <div class="cc-stage" id="cc-stage">
        <video id="cc-video" playsinline muted></video>
        <canvas id="cc-canvas"></canvas>
        <div class="cc-off" id="cc-off"></div>
        <div class="cc-hint" id="cc-hint" hidden></div>
      </div>
      <div class="cc-controls" id="cc-controls"></div>
      <div class="cc-feedback" id="cc-feedback" aria-live="polite"></div>
      <div class="panel cc-sound" id="cc-sound"></div>
      <div class="panel cc-setup">
        <h2>How to set it up</h2>
        <ol>
          <li>Put the phone on a stand or shelf about an arm’s length away, <b>sideways</b>, with the screen facing you.</li>
          <li>Hold the guitar so the <b>first five frets</b> are well inside the picture. Good light helps.</li>
          <li>Tap <b>Mark the neck</b> and tap the four points it asks for. If you move the guitar a lot, mark it again – the drawn frets show you when they no longer fit.</li>
          <li>Put your fingers on the coloured dots. The app names each finger that needs to move.</li>
          <li>Tap <b>Listen too</b> and strum: if a string doesn’t ring, the app looks at the picture to tell you which finger is in the way.</li>
        </ol>
        <p class="muted small">Everything is worked out on your phone – no picture leaves it.</p>
      </div>`;
  }

  function render() {
    if (!$('#coach') || !chord) return;
    if (!$('#cc-stage')) build();
    $('#cc-head').innerHTML = `
      <button class="btn" data-cc="step" data-v="-1" aria-label="Previous chord">‹</button>
      <div class="cc-chord" style="color:${chord.color}">${chord.name}</div>
      <button class="btn" data-cc="step" data-v="1" aria-label="Next chord">›</button>`;
    $('#cc-controls').innerHTML = `
      ${running
        ? '<button class="btn primary" data-cc="camera"><svg class="ic"><use href="#i-videocam_off"/></svg>Stop camera</button>'
        : '<button class="btn primary" data-cc="camera"><svg class="ic"><use href="#i-videocam"/></svg>Start camera</button>'}
      ${listening
        ? '<button class="btn on" data-cc="listen"><svg class="ic"><use href="#i-mic_off"/></svg>Stop listening</button>'
        : '<button class="btn" data-cc="listen"><svg class="ic"><use href="#i-mic"/></svg>Listen too</button>'}
      ${calTaps
        ? '<button class="btn" data-cc="cancel">Cancel marking</button>'
        : `<button class="btn" data-cc="mark"${running ? '' : ' disabled'}>${cal ? 'Mark the neck again' : 'Mark the neck'}</button>`}`;
    const off = $('#cc-off');
    off.hidden = running;
    off.innerHTML = `<svg class="ic"><use href="#i-videocam"/></svg><span>${message || 'The camera is off'}</span>`;
    const hint = $('#cc-hint');
    hint.hidden = !calTaps;
    if (calTaps) hint.innerHTML = `${calTaps.length + 1}/4 · ${STEPS[calTaps.length]}`;
    const v = $('#cc-video');
    if (running && v.srcObject !== stream) { v.srcObject = stream; v.play().catch(() => {}); }
    if (!running) { v.srcObject = null; $('#cc-canvas').getContext('2d').clearRect(0, 0, 1e5, 1e5); }
    feedback();
    renderSound();
  }

  /* ---------------- sound ---------------- */
  const checkChord = () => ({ name: chord.name, frets: chord.voicing.frets, flats: chord.flats });

  function renderSound() {
    const el = $('#cc-sound');
    if (!el) return;
    let html;
    if (soundMsg) html = `<p class="ear-msg">${soundMsg}</p>`;
    else if (sound) html = Teacher.bubble(sound.voice) + Check.resultHTML(sound.r, checkChord(), sound.tips);
    else if (listening) html = `<p class="ear-msg">${hearing ? 'Listening…' : `Strum <b>${chord.name}</b> once and let it ring – I’ll listen and look at the same time.`}</p>`;
    else html = '<p class="ear-msg muted">Tap <b>Listen too</b>: when a string doesn’t ring, the picture shows which finger is in the way.</p>';
    el.innerHTML = `<h2>Sound check</h2>${html}`;
  }

  /** A strum was heard: what's wrong with the sound, explained with what the camera sees right now. */
  function onStrum(buf, sampleRate) {
    hearing = false;
    const r = Ear.analyse(buf, sampleRate, chord.voicing.frets, T.OPEN, chord.pcs);
    if (!r) { renderSound(); return; }
    let places = null;
    if (running && cal && hands?.landmarks?.length) {
      const h = Neck.frettingHand(cal, hands.landmarks);
      if (h >= 0) places = Neck.places(cal, hands.landmarks[h], hands.worldLandmarks?.[h] || null);
    }
    const why = Combine.explain(r, chord.voicing, places, chord.flats);
    // Strings the camera explained don't need the general tip as well
    const rest = { strings: r.strings.map((st, i) => (why.explained.includes(i) ? { ...st, state: 'ok' } : st)), wrong: r.wrong };
    const tips = why.tips.concat(Check.tips(rest, checkChord()));
    const problem = r.wrong.length || r.strings.some(st => ['missing', 'wrong'].includes(st.state));
    if (problem && !places) {
      tips.push(running && cal
        ? 'I couldn’t see your fretting hand on the neck, so I can’t tell which finger it is.'
        : 'Start the camera and mark the neck, and I can tell you which finger causes it.');
    }
    sound = { r, tips, voice: Teacher.enabled() && Teacher.info.status === 'available' ? 'thinking' : null };
    soundMsg = '';
    renderSound();
    // The coach's voice: the same facts, plus what the camera sees finger by finger
    const token = ++asked, mine = sound;
    Teacher.say({
      chord: chord.name, shape: chord.voicing.frets.map(f => f ?? 'x').join(''), next: chord.next, fingering: chord.voicing,
      result: r, tips, fingers: (steady() || []).map(x => x.msg), noteName: m => T.niceNote(m, chord.flats),
    }).then(text => { if (token === asked && sound === mine) { sound.voice = text; renderSound(); } });
  }

  async function listen() {
    if (listening || listenStarting) return;
    listenStarting = true;
    soundMsg = 'Starting the microphone…';
    renderSound();
    try {
      await Strum.start({
        onHeard: () => { hearing = true; if (!sound) renderSound(); },
        onStrum,
        onStop: () => { listening = hearing = false; render(); },
      });
    } catch (err) {
      listenStarting = false;
      soundMsg = `<span class="ear-error">${err.message}</span>`;
      renderSound();
      return;
    }
    listenStarting = false;
    if (!active) { Strum.stop(); return; }
    listening = true;
    soundMsg = '';
    render();
  }

  /* ---------------- camera ---------------- */
  async function start() {
    if (running || starting) return;
    starting = true;
    message = 'Loading hand tracking…';
    render();
    try {
      await Hands.load();
      message = 'Starting the camera…';
      render();
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
      });
    } catch (err) {
      starting = false;
      message = err.name === 'NotAllowedError'
        ? 'The camera is blocked. Allow it for Jamming in your phone’s or browser’s settings.'
        : err.name === 'NotFoundError' ? 'No camera found.'
        : 'Hand tracking could not be started. On the website it needs an internet connection the first time.';
      render();
      return;
    }
    starting = false;
    if (!active) { stop(); return; }
    running = true;
    message = '';
    render();
    loop();
  }

  function stop() {
    cancelAnimationFrame(raf);
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    running = false;
    calTaps = null;
    hands = null;
    history = [];
    render();
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const v = $('#cc-video');
    if (!v || v.readyState < 2) return;
    const now = performance.now();
    if (now - lastDetect < 66) return; // about 15 times a second is plenty and saves battery
    lastDetect = now;
    try { hands = Hands.detect(v, now); } catch (e) { return; }
    draw(v);
    if (now - lastFeedback > 400) { lastFeedback = now; feedback(); }
  }

  /* ---------------- drawing ---------------- */
  function draw(v) {
    const c = $('#cc-canvas');
    if (!c) return;
    const W = v.videoWidth, H = v.videoHeight;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    const px = ([x, y]) => [x * W, y * H];
    const line = (a, b, color, width) => {
      g.strokeStyle = color; g.lineWidth = width; g.beginPath();
      g.moveTo(...px(a)); g.lineTo(...px(b)); g.stroke();
    };
    const dot = (p, r, fill, stroke) => {
      g.beginPath(); g.arc(...px(p), r, 0, Math.PI * 2);
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = 3; g.stroke(); }
    };
    const unit = Math.max(W, H) / 1280;

    // The marked neck: frets, strings, and where the chord's fingers go
    if (cal) {
      const grid = Neck.grid(cal, 7);
      grid.fretLines.forEach((l, n) => line(l[0], l[1], n === 0 ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.45)', (n === 0 ? 5 : 2) * unit));
      grid.strings.forEach(l => line(l[0], l[1], 'rgba(255,220,150,.35)', 1.5 * unit));
      chord.voicing.frets.forEach((f, s) => {
        if (f == null || f === 0) return;
        const k = chord.voicing.fingers[s];
        dot(Neck.target(cal, s, f), 13 * unit, FINGER_COLOR[k] + 'cc', '#fff');
      });
    }
    // Taps so far while marking
    (calTaps || []).forEach(p => dot(p, 9 * unit, '#ffb95f', '#fff'));

    // The hands
    const status = cal ? latestStatus() : {};
    (hands?.landmarks || []).forEach(lm => {
      BONES.forEach(([a, b]) => line([lm[a].x, lm[a].y], [lm[b].x, lm[b].y], 'rgba(255,255,255,.55)', 2 * unit));
      [1, 2, 3, 4].forEach(k => {
        const t = lm[Neck.TIP[k]], st = status[k];
        dot([t.x, t.y], 7 * unit, st === 'ok' ? '#34d17a' : st === 'flat' ? '#ffb95f' : st ? '#ef6b6b' : 'rgba(255,255,255,.8)');
      });
    });
  }

  /* ---------------- feedback ---------------- */
  /** The fretting hand's check right now, or null. */
  function checkNow() {
    if (!cal || !hands?.landmarks?.length) return null;
    const h = Neck.frettingHand(cal, hands.landmarks);
    if (h < 0) return null;
    return Neck.check(cal, hands.landmarks[h], hands.worldLandmarks?.[h] || null, chord.voicing);
  }

  /** Each finger's most common state over the last few checks – steadier than a single frame. */
  function steady() {
    if (!history.length) return null;
    const out = [];
    history[history.length - 1].forEach(({ finger }) => {
      const seen = history.map(r => r.find(x => x.finger === finger)).filter(Boolean);
      const count = {};
      seen.forEach(x => { count[x.state] = (count[x.state] || 0) + 1; });
      const state = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
      out.push(seen.slice().reverse().find(x => x.state === state));
    });
    return out;
  }

  function latestStatus() {
    const s = steady() || [];
    return Object.fromEntries(s.map(x => [x.finger, x.state]));
  }

  function feedback() {
    const el = $('#cc-feedback');
    if (!el) return;
    let html;
    if (!running) html = '';
    else if (calTaps) html = '<p>Mark the neck: tap the points one after the other on the picture above.</p>';
    else if (!cal) html = '<p>Tap <b>Mark the neck</b> so the app knows where the frets are.</p>';
    else {
      const r = checkNow();
      if (r) { history.push(r); if (history.length > 6) history.shift(); } else history = [];
      const s = steady();
      if (!hands?.landmarks?.length) html = '<p>I can’t see a hand yet.</p>';
      else if (!s) html = '<p>I can’t see your fretting hand on the neck. Is the whole neck in the picture, and still where you marked it?</p>';
      else if (!s.length) html = `<p><b>${chord.name}</b> uses only open strings – no fingers needed. Just strum!</p>`;
      else if (s.every(x => x.state === 'ok')) html = `<p class="cc-good">✓ All fingers are in place – now strum ${chord.name}!</p>`;
      else html = `<ul>${s.map(x => `<li class="cc-${x.state === 'ok' ? 'ok' : x.state === 'flat' ? 'warn' : 'bad'}">${x.msg}</li>`).join('')}</ul>`;
    }
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /* ---------------- events ---------------- */
  function onClick(e) {
    const b = e.target.closest('[data-cc]');
    if (b) {
      switch (b.dataset.cc) {
        case 'camera': running ? stop() : start(); break;
        case 'listen': listening ? Strum.stop() : listen(); break;
        case 'mark': calTaps = []; render(); break;
        case 'cancel': calTaps = null; render(); break;
        case 'step': onStep(Number(b.dataset.v)); break;
        default: break;
      }
      return;
    }
    // Taps on the picture while marking the neck
    const stage = e.target.closest('#cc-stage');
    if (!stage || !calTaps) return;
    const r = $('#cc-video').getBoundingClientRect();
    // The picture is shown mirrored (like a mirror), the hand points are not
    const p = [1 - (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    calTaps.push(p);
    if (calTaps.length === 4) {
      const c = Neck.calibrate(calTaps);
      if (c) { cal = c; localStorage.setItem(STORE, JSON.stringify(calTaps)); message = ''; }
      calTaps = c ? null : [];
      history = [];
      render();
      if (!c) $('#cc-hint').innerHTML = 'Those points don’t make a neck shape – let’s try again. ' + STEPS[0];
    } else render();
  }

  /* ---------------- the app's side ---------------- */
  /** The chord to coach: { name, color, pcs, flats, voicing: { frets, fingers, barre } }. */
  function load(c) {
    if (chord && chord.name !== c.name) { sound = null; asked++; }
    chord = c;
    history = [];
    render();
  }

  function setActive(on) {
    active = on;
    if (!on && (running || starting)) stop();
    if (!on && listening) Strum.stop();
  }

  function init(opts) {
    onStep = opts.onStep || onStep;
    document.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', () => { if (document.hidden && running) stop(); });
  }

  return { init, load, setActive };
})();
