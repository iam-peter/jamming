'use strict';
/* =====================================================================
   Camera coach: the phone watches the fretting hand and says which
   finger to move. The guitar neck is found and followed automatically
   (neckfind.js); the frets are counted from the player's hand once it
   holds the chord shown. Marking the neck with four taps (neck.js) is
   still there as a fallback. Then the chord's finger positions are drawn
   onto the picture and every fingertip is checked against them.
   Hand tracking: hands.js.
   With "Listen too" it also hears each strum (strum.js, ear.js) and
   explains what went wrong with the help of the picture (combine.js).
   ===================================================================== */
const Coach = (() => {
  const $ = s => document.querySelector(s);
  const STORE = 'jamming.neck'; // the neck as marked by hand (four taps), kept for the next visit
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
  // Automatic neck finding (the default) or the player's own marking (kept from last time, if any)
  let mode = cal ? 'manual' : 'auto', tracker = NeckFinder.tracker(), autoStatus = 'searching', counted = false, votes = [], smooth = null;
  // shaky: the neck was lost from sight for a moment since the frets were counted – only then
  // can the count have slipped
  let shaky = false;

  function loadCal() {
    try { const t = JSON.parse(localStorage.getItem(STORE)); return t ? Neck.calibrate(t) : null; } catch (e) { return null; }
  }
  const ready = () => !!cal && (mode === 'manual' || counted); // the frets are numbered correctly
  let hands = null, history = [], message = '', lastCheck = 0;
  let listening = false, listenStarting = false, hearing = false, sound = null, soundMsg = '', asked = 0;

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
          <li>The app finds the neck by itself and follows it when you move. Then put your fingers on the chord shown, like in the diagram – the app uses your hand to count the frets, and after that it shows coloured dots where each finger goes.</li>
          <li>If it can’t find the neck (dark room, busy background), tap <b>Mark the neck by hand</b> and tap the four points it asks for.</li>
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
        : mode === 'manual'
          ? `<button class="btn" data-cc="auto"${running ? '' : ' disabled'}>Find the neck by itself</button>`
          : `<button class="btn" data-cc="mark"${running ? '' : ' disabled'}>Mark the neck by hand</button>`}`;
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
    if (running && ready() && hands?.landmarks?.length) {
      const h = Neck.frettingHand(cal, hands.landmarks);
      if (h >= 0) places = Neck.places(cal, hands.landmarks[h], hands.worldLandmarks?.[h] || null);
    }
    const why = Combine.explain(r, chord.voicing, places, chord.flats);
    // Strings the camera explained don't need the general tip as well
    const rest = { strings: r.strings.map((st, i) => (why.explained.includes(i) ? { ...st, state: 'ok' } : st)), wrong: r.wrong };
    const tips = why.tips.concat(Check.tips(rest, checkChord()));
    const problem = r.wrong.length || r.strings.some(st => ['missing', 'wrong'].includes(st.state));
    if (problem && !places) {
      tips.push(running && ready()
        ? 'I couldn’t see your fretting hand on the neck, so I can’t tell which finger it is.'
        : running && cal ? `Hold <b>${chord.name}</b> in front of the camera until the coloured dots appear, and I can tell you which finger causes it.`
        : running ? 'Once the camera has found the guitar neck, I can tell you which finger causes it.'
        : 'Start the camera, and I can tell you which finger causes it.');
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
    resetAuto();
    if (mode === 'auto') cal = null;
    render();
  }

  function resetAuto() {
    tracker.reset(); autoStatus = 'searching'; counted = false; votes = []; smooth = null; shaky = false;
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const v = $('#cc-video');
    if (!v || v.readyState < 2) return;
    const now = performance.now();
    if (now - lastDetect < 66) return; // about 15 times a second is plenty and saves battery
    lastDetect = now;
    try { hands = Hands.detect(v, now); } catch (e) { return; }
    if (mode === 'auto' && !calTaps) followNeck(v);
    draw(v);
    if (now - lastFeedback > 400) { lastFeedback = now; feedback(); }
  }

  /* ---------------- finding the neck by itself ---------------- */
  let neckTurn = 0;
  function followNeck(v) {
    // While following, every second frame is enough for the neck – it leaves the phone time for
    // the hand tracking, which needs every frame
    if (autoStatus === 'following' && cal && neckTurn++ % 2) { if (hands) countFrets(); return; }
    const r = tracker.step(NeckFinder.shrink(v, v.videoWidth, v.videoHeight));
    const was = autoStatus;
    autoStatus = r.status;
    if (r.status === 'holding') shaky = true;
    if (!r.taps) { cal = null; counted = false; votes = []; smooth = null; if (was !== autoStatus) feedback(); return; }
    // Steady the drawing: blend with the last position, unless the neck really moved a lot
    const far = smooth && r.taps.some((p, i) => Math.hypot(p[0] - smooth[i][0], p[1] - smooth[i][1]) > 0.03);
    smooth = !smooth || far ? r.taps.map(p => [...p]) : smooth.map((p, i) => [p[0] + 0.5 * (r.taps[i][0] - p[0]), p[1] + 0.5 * (r.taps[i][1] - p[1])]);
    cal = Neck.calibrate(smooth);
    if (cal) countFrets();
  }

  /**
   * Which fret is which? The spacing of the frets looks the same from any fret, and the nut is often
   * hidden by the hand, so the app asks the player to hold the chord shown: only one numbering puts
   * every finger into the chord's fret. Once that has held for a moment the numbering is kept.
   * It is corrected later only if the neck was lost from sight in between (the count may have
   * slipped then) and the hand clearly fits another numbering. While the neck is followed without
   * a break, a hand in the wrong fret is the player's mistake – and is told so, not counted from.
   */
  function countFrets() {
    const need = new Set(chord.voicing.fingers.filter(Boolean)).size;
    if (need < 2 || !hands?.landmarks?.length || (counted && !shaky)) return;
    const h = Neck.frettingHand(cal, hands.landmarks, true);
    if (h < 0) return;
    const b = Neck.bestOffset(smooth, hands.landmarks[h], chord.voicing);
    votes.push(b && b.score === b.fingers && b.score > b.second ? b.shift : null);
    if (votes.length > 8) votes.shift();
    const tally = {};
    votes.forEach(j => { if (j != null) tally[j] = (tally[j] || 0) + 1; });
    const top = Object.entries(tally).sort((a, b2) => b2[1] - a[1])[0];
    // After a wobble the hand confirms the count as it is: the neck is steady again
    if (counted && top && top[1] >= 6 && Number(top[0]) === 0) { shaky = false; votes = []; return; }
    // first count: 5 of the last 8 frames agree; a later correction needs 6 of 8 and a real shift
    if (top && (counted ? top[1] >= 6 && Number(top[0]) !== 0 : top[1] >= 5)) {
      const j = Number(top[0]);
      smooth = j ? Neck.shiftTaps(smooth, j) : smooth;
      if (j) tracker.renumber(j, smooth);
      cal = Neck.calibrate(smooth);
      counted = true; shaky = false; votes = []; history = [];
      feedback();
    }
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
    // (not while marking by hand: the neck found so far stands still then and would be in the way)
    if (cal && !calTaps) {
      const grid = Neck.grid(cal, 7);
      // Before the frets are counted the outline is shown faintly, without the nut highlighted
      const sure = ready();
      grid.fretLines.forEach((l, n) => line(l[0], l[1], sure && n === 0 ? 'rgba(255,255,255,.9)' : `rgba(255,255,255,${sure ? 0.45 : 0.3})`, (sure && n === 0 ? 5 : 2) * unit));
      grid.strings.forEach(l => line(l[0], l[1], 'rgba(255,220,150,.35)', 1.5 * unit));
      if (sure) chord.voicing.frets.forEach((f, s) => {
        if (f == null || f === 0) return;
        const k = chord.voicing.fingers[s];
        dot(Neck.target(cal, s, f), 13 * unit, FINGER_COLOR[k] + 'cc', '#fff');
      });
    }
    // Taps so far while marking
    (calTaps || []).forEach(p => dot(p, 9 * unit, '#ffb95f', '#fff'));

    // The hands
    const status = ready() ? latestStatus() : {};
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
    if (!ready() || !hands?.landmarks?.length) return null;
    // the frets are counted, so the nut is known: a hand beyond it is not on the neck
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
    else if (mode === 'auto' && !cal) html = '<p>Looking for the guitar neck… Hold the guitar so the strings and the first frets are in the picture.</p>';
    else if (mode === 'manual' && !cal) html = '<p>Tap <b>Mark the neck by hand</b> so the app knows where the frets are.</p>';
    else if (!ready()) {
      html = new Set(chord.voicing.fingers.filter(Boolean)).size < 2
        ? `<p>Found the neck! To count the frets I need a chord with at least two fingers – step to one with ‹ ›.</p>`
        : `<p>Found the neck! Now put your fingers on <b>${chord.name}</b> like in the diagram – I’ll use your hand to count the frets.</p>`;
    } else {
      const r = checkNow(), now = performance.now();
      // The hand tracker loses the hand now and then for a few frames: keep the last feedback for
      // about a second instead of flashing "I can't see your hand"
      if (r) { history.push(r); if (history.length > 6) history.shift(); lastCheck = now; } else if (now - lastCheck > 1000) history = [];
      const s = steady();
      if (!s && !hands?.landmarks?.length) html = '<p>I can’t see a hand yet.</p>';
      else if (!s) html = `<p>I can’t see your fretting hand on the neck. Is the whole neck in the picture${mode === 'manual' ? ', and still where you marked it' : ''}?</p>`;
      else if (!s.length) html = `<p><b>${chord.name}</b> uses only open strings – no fingers needed. Just strum!</p>`;
      else if (s.every(x => x.state === 'ok')) html = `<p class="cc-good">✓ All fingers are in place – now strum ${chord.name}!</p>`;
      else html = `<ul>${s.map(x => `<li class="cc-${x.state === 'ok' ? 'ok' : x.state === 'flat' ? 'warn' : 'bad'}">${x.msg}</li>`).join('')}</ul>`;
      html += closerTip();
    }
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /**
   * With the phone far away the strings are only a few pixels apart in the picture, and a fingertip
   * can't be told to be on one string or the next. Suggest moving closer.
   */
  function closerTip() {
    const v = $('#cc-video');
    if (!cal || !v?.videoWidth) return '';
    const [a, b] = cal.taps, gap = Math.hypot((a[0] - b[0]) * v.videoWidth, (a[1] - b[1]) * v.videoHeight) / 5;
    return gap < 11 ? '<p class="muted small">Tip: move the phone a little closer to the neck – the strings are very close together in the picture, so I may mix them up.</p>' : '';
  }

  /* ---------------- events ---------------- */
  function onClick(e) {
    const b = e.target.closest('[data-cc]');
    if (b) {
      switch (b.dataset.cc) {
        case 'camera': running ? stop() : start(); break;
        case 'listen': listening ? Strum.stop() : listen(); break;
        case 'mark': calTaps = []; render(); break;
        case 'auto': mode = 'auto'; cal = null; resetAuto(); history = []; localStorage.removeItem(STORE); render(); break;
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
      if (c) { cal = c; mode = 'manual'; message = ''; localStorage.setItem(STORE, JSON.stringify(calTaps)); }
      calTaps = c ? null : [];
      history = [];
      render();
      if (!c) $('#cc-hint').innerHTML = 'Those points don’t make a neck shape – let’s try again. ' + STEPS[0];
    } else render();
  }

  /* ---------------- the app's side ---------------- */
  /** The chord to coach: { name, color, pcs, flats, voicing: { frets, fingers, barre } }. */
  function load(c) {
    if (chord && chord.name !== c.name) { sound = null; asked++; votes = []; }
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
