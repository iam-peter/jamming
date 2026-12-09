'use strict';
/* =====================================================================
   My routine: a short list of timed steps for one practice session –
   tune up, chord changes, find the note, strumming, play along, solo.
   Starting a session opens each step's page in turn; a bar at the
   bottom shows the step and the time left and stays there on every
   page. It never moves on by itself – a round in progress is not cut
   off – it only says when the time is up.
   ===================================================================== */
const Routine = (() => {
  const $ = s => document.querySelector(s);
  const STORE = 'jamming.routine.v1';
  const MIN = 1, MAX = 30;

  // Every step a routine can have, in the order they are played
  const STEPS = [
    { id: 'tuner', name: 'Tune up', hint: 'Every string, thick to thin', mins: 1 },
    { id: 'drill', name: 'Chord changes', hint: 'One-minute rounds on your weakest pair', mins: 3 },
    { id: 'notes', name: 'Find the note', hint: 'One string at a time', mins: 2 },
    { id: 'check', name: 'Check each chord', hint: 'Strum every chord of the jam until it rings clean', mins: 2 },
    { id: 'strum', name: 'Strumming', hint: 'Follow the light, keep your hand moving', mins: 3 },
    { id: 'play', name: 'Play along', hint: 'The whole progression, round and round', mins: 4 },
    { id: 'solo', name: 'Solo', hint: 'Play the dots – end on the home note', mins: 3 },
  ];
  const DEFAULT_OFF = ['check']; // not in the routine until switched on

  /* ---------------- plain logic (also used by the tests) ---------------- */
  /** A stored routine made safe: every known step once, in order, minutes within limits. */
  function normalize(saved) {
    const by = new Map((Array.isArray(saved) ? saved : []).filter(s => s && typeof s === 'object').map(s => [s.id, s]));
    return STEPS.map(def => {
      const s = by.get(def.id);
      const mins = Math.min(MAX, Math.max(MIN, Math.round(Number(s?.mins) || def.mins)));
      return { id: def.id, mins, on: s ? !!s.on : !DEFAULT_OFF.includes(def.id) };
    });
  }
  const active = list => list.filter(s => s.on);
  const total = list => active(list).reduce((t, s) => t + s.mins, 0);
  const def = id => STEPS.find(s => s.id === id);
  const clock = secs => { const s = Math.max(0, Math.ceil(secs)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  /* ---------------- state ---------------- */
  let list = normalize(null);
  try { list = normalize(JSON.parse(localStorage.getItem(STORE) || 'null')); } catch (e) { /* no storage */ }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(list)); } catch (e) { /* ignore */ } };

  let card = null, editing = false;
  let run = null;       // { steps, i, endsAt, left (ms, while paused), buzzed }
  let timer = null, hooks = { open() {}, done() {} };

  /* ---------------- the card on the Practice page ---------------- */
  function mount(el) { card = el; renderCard(); }

  function renderCard() {
    if (!card || !card.isConnected) return;
    const on = active(list), done = Log.sessions();
    if (editing) {
      card.innerHTML = `
        <h2>My routine <small>${total(list)} min</small></h2>
        <div class="rt-edit">${list.map(s => `<div class="rt-row${s.on ? '' : ' off'}">
          <label class="check"><input type="checkbox" data-rt="toggle" data-v="${s.id}"${s.on ? ' checked' : ''}><span>${def(s.id).name}<small>${def(s.id).hint}</small></span></label>
          <span class="rt-mins"><button class="btn" data-rt="mins" data-v="${s.id}:-1" aria-label="Shorter"${s.on ? '' : ' disabled'}>−</button>
            <b>${s.mins}</b> min
            <button class="btn" data-rt="mins" data-v="${s.id}:1" aria-label="Longer"${s.on ? '' : ' disabled'}>+</button></span></div>`).join('')}</div>
        <div class="btn-row"><button class="btn primary" data-rt="edit">Done</button></div>`;
      return;
    }
    card.innerHTML = `
      <h2>My routine <small>${total(list)} min · ${on.length} step${on.length === 1 ? '' : 's'}</small></h2>
      <ol class="rt-steps">${on.map((s, i) => `<li class="${run && run.i === i ? 'on' : run && i < run.i ? 'past' : ''}">
        <b>${def(s.id).name}</b><span>${s.mins} min</span></li>`).join('')}</ol>
      <div class="btn-row">
        ${run
          ? '<button class="btn primary" data-rt="resume">Back to the step</button><button class="btn" data-rt="stop">End session</button>'
          : `<button class="btn primary pl-open" data-rt="start"${on.length ? '' : ' disabled'}><svg class="ic"><use href="#i-play_arrow"/></svg>Start session</button>
             <button class="btn" data-rt="edit">Change</button>`}
      </div>
      <p class="muted small">${done.today ? '✓ Done today. ' : ''}${done.count ? `${done.count} session${done.count === 1 ? '' : 's'} finished so far.` : 'One step after the other, with a timer. Nothing moves on until you tap Next.'}</p>`;
  }

  /* ---------------- the bar shown during a session ---------------- */
  function bar() {
    let el = $('#rt-bar');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rt-bar';
      el.className = 'rt-bar';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    return el;
  }

  function renderBar() {
    const el = bar();
    document.body.classList.toggle('has-session', !!run);
    el.hidden = !run;
    if (!run) return;
    const s = run.steps[run.i], d = def(s.id), last = run.i === run.steps.length - 1;
    el.innerHTML = `
      <div class="rt-bar-text"><small id="rt-sub"></small><b>${d.name}</b></div>
      <span class="rt-time" id="rt-time"></span>
      <button class="icon-btn" data-rt="pause" id="rt-pause"></button>
      <button class="btn primary" data-rt="next">${last ? 'Finish' : 'Next ›'}</button>
      <button class="icon-btn" data-rt="stop" aria-label="End session">×</button>`;
    paint();
  }

  const leftMs = () => (run.left != null ? run.left : run.endsAt - Date.now());

  function paint() {
    if (!run || !$('#rt-time')) return;
    const left = leftMs(), due = left <= 0, s = run.steps[run.i];
    $('#rt-time').textContent = clock(left / 1000);
    $('#rt-sub').textContent = due ? 'Time’s up'
      : `${run.i + 1} of ${run.steps.length} · ${def(s.id).hint}`;
    $('#rt-pause').textContent = run.left != null ? '▶' : 'Ⅱ';
    $('#rt-pause').setAttribute('aria-label', run.left != null ? 'Continue the timer' : 'Pause the timer');
    bar().classList.toggle('due', due);
    bar().classList.toggle('paused', run.left != null);
    if (due && !run.buzzed) { run.buzzed = true; try { navigator.vibrate?.(250); } catch (e) { /* no vibration */ } }
  }

  /* ---------------- a session ---------------- */
  function begin(i) {
    run.i = i;
    run.left = null;
    run.buzzed = false;
    run.endsAt = Date.now() + run.steps[i].mins * 60000;
    renderBar();
    renderCard();
    hooks.open(run.steps[i].id);
  }

  function start() {
    const steps = active(list).map(s => ({ ...s }));
    if (!steps.length || run) return;
    editing = false;
    run = { steps, i: 0 };
    timer = setInterval(paint, 500);
    begin(0);
  }

  function stop(finished) {
    if (!run) return;
    const mins = total(run.steps);
    clearInterval(timer);
    timer = null;
    run = null;
    renderBar();
    if (finished) Log.addSession(mins);
    renderCard();
    if (finished) hooks.done(mins);
  }

  function next() {
    if (!run) return;
    if (run.i >= run.steps.length - 1) stop(true);
    else begin(run.i + 1);
  }

  function pause() {
    if (!run) return;
    if (run.left != null) { run.endsAt = Date.now() + run.left; run.left = null; }
    else run.left = Math.max(0, run.endsAt - Date.now());
    paint();
  }

  function onClick(e) {
    const el = e.target.closest('[data-rt]');
    if (!el) return;
    const v = el.dataset.v;
    switch (el.dataset.rt) {
      case 'start': start(); break;
      case 'next': next(); break;
      case 'pause': pause(); break;
      case 'resume': hooks.open(run.steps[run.i].id); break;
      case 'stop': if (window.confirm('End this practice session? It won’t count as finished.')) stop(false); break;
      case 'edit': editing = !editing; renderCard(); break;
      case 'mins': {
        const [id, d] = v.split(':'), s = list.find(x => x.id === id);
        s.mins = Math.min(MAX, Math.max(MIN, s.mins + Number(d)));
        save(); renderCard();
        break;
      }
      default: break;
    }
  }

  function onChange(e) {
    if (e.target.dataset?.rt !== 'toggle') return;
    list.find(s => s.id === e.target.dataset.v).on = e.target.checked;
    save();
    renderCard();
  }

  function init(h) {
    hooks = { ...hooks, ...h };
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
  }

  return { init, mount, running: () => !!run, STEPS, normalize, total, clock, MIN, MAX };
})();
