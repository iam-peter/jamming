'use strict';
/* =====================================================================
   Play-along: the progression on one big screen. The app listens and
   moves on when it hears the next chord – no fixed tempo, so playing
   slowly is fine. Chords that last several bars count as one step:
   identical bars sound identical, so the app can't count them for you.
   Recognition is in follow.js.
   ===================================================================== */
const Play = (() => {
  const $ = s => document.querySelector(s);
  let data = null;          // { title, sub, steps: [{ name, color, roman, voicing, root, shapes, bars, first }] }
  let at = 0, round = 1;
  let active = false, listening = false, starting = false;
  let ctx = null, analyser = null, buf = null, timer = null, wake = null;
  let tracker = null, status = '', onMove = () => {};

  const fmtBars = b => (b === 0.5 ? '½ bar' : b === 1 ? '1 bar' : `${b} bars`);

  /** The next step; a step with the same chord as this one (at the loop) is skipped – it would sound the same. */
  function nextOf(i) {
    const n = data.steps.length;
    let j = (i + 1) % n;
    if (data.steps[j].name === data.steps[i].name) j = (j + 1) % n;
    return j;
  }

  /** Only one chord in the whole progression: nothing to follow, just confirm it. */
  const single = () => new Set(data.steps.map(s => s.name)).size < 2;

  /* ---------------- page ---------------- */
  function render() {
    const el = $('#play');
    if (!el || !data) return;
    const steps = data.steps, one = single();
    const cur = steps[at], nx = one ? null : steps[nextOf(at)];
    el.innerHTML = `
      <p class="pl-sub">${data.sub}${round > 1 ? ` · round ${round}` : ''}</p>
      <div class="pl-stage">
        <div class="pl-now" id="pl-now" style="--c:${cur.color}">
          <span class="tag">NOW</span>
          <div class="pl-name">${cur.name}</div>
          <div class="pl-meta">${cur.roman} · ${fmtBars(cur.bars)}</div>
          <div class="pl-diagram">${Chords.diagram(cur.voicing, cur.root)}</div>
        </div>
        ${nx ? `<div class="pl-next" style="--c:${nx.color}">
          <span class="tag ghost">NEXT</span>
          <div class="pl-name">${nx.name}</div>
          <div class="pl-meta">${nx.roman}</div>
          <div class="pl-diagram">${Chords.diagram(nx.voicing, nx.root)}</div>
        </div>` : ''}
      </div>
      <div class="pl-status${listening ? ' on' : ''}" aria-live="polite">${statusText()}</div>
      <div class="pl-controls">
        ${one ? '' : '<button class="btn" data-pl="back" aria-label="Previous chord">‹ Back</button>'}
        ${listening
          ? '<button class="btn primary pl-listen" data-pl="listen"><svg class="ic"><use href="#i-mic_off"/></svg>Stop</button>'
          : '<button class="btn primary pl-listen" data-pl="listen"><svg class="ic"><use href="#i-mic"/></svg>Start listening</button>'}
        ${one ? '' : '<button class="btn" data-pl="skip" aria-label="Next chord">Skip ›</button>'}
      </div>
      <div class="pl-strip">${steps.map((s, i) =>
        `<button class="pl-step${i === at ? ' on' : ''}" data-pl="go" data-v="${i}" style="--c:${s.color}"><b>${s.name}</b><small>${fmtBars(s.bars)}</small></button>`).join('')}</div>
      <p class="pl-help">The app moves on when it hears you change to the next chord – take your time.
        A chord that lasts several bars is one step: identical bars sound the same, so count them yourself.
        Tap any chord above to jump there.</p>`;
  }

  function statusText() {
    if (status) return status;
    if (single()) return 'This progression has only one chord – just keep playing it.';
    const cur = data.steps[at], nx = data.steps[nextOf(at)];
    return listening ? `Listening… play <b>${cur.name}</b>, then change to <b>${nx.name}</b>.` : 'Tap <b>Start listening</b> and play along.';
  }

  function setStatus(html) {
    status = html;
    const el = $('.pl-status');
    const text = html || statusText();
    if (el && el.innerHTML !== text) el.innerHTML = text;
  }

  function moveTo(i, { wrapped = false } = {}) {
    if (wrapped) round++;
    at = i;
    tracker?.reset();
    status = '';
    render();
    const now = $('#pl-now');
    now?.classList.add('flash');
    onMove(data.steps[at].first);
  }

  function onClick(e) {
    const el = e.target.closest('[data-pl]');
    if (!el || !data) return;
    const n = data.steps.length;
    switch (el.dataset.pl) {
      case 'listen': listening ? Mic.close() : start(); break;
      case 'skip': { const j = nextOf(at); moveTo(j, { wrapped: j <= at }); break; }
      case 'back': moveTo((at - 1 + n) % n); break;
      case 'go': moveTo(Number(el.dataset.v)); break;
      default: break;
    }
  }

  /* ---------------- listening ---------------- */
  function tick() {
    analyser.getFloatTimeDomainData(buf);
    const steps = data.steps, j = nextOf(at), one = single();
    const sc = Follow.scores(buf, ctx.sampleRate, [steps[at].shapes, steps[j].shapes], T.OPEN);
    if (!one && tracker.step(sc)) { moveTo(j, { wrapped: j <= at }); return; }
    const ok = `<b style="color:${steps[at].color}">✓ ${steps[at].name}</b> – sounds right.`;
    if (!sc) setStatus('');
    else if (sc[0] > 0.55 && (one || sc[0] >= sc[1])) setStatus(one ? `${ok} Keep going!` : `${ok} Change to <b>${steps[j].name}</b> when you’re ready.`);
    else setStatus(`Listening… play <b>${steps[at].name}</b>.`);
  }

  async function start() {
    if (listening || starting) return;
    starting = true;
    setStatus('Starting the microphone…');
    try {
      ({ ctx, analyser } = await Mic.open(16384, stopped));
    } catch (err) {
      starting = false;
      setStatus(`<span class="ear-error">${err.message}</span>`);
      return;
    }
    starting = false;
    if (!active) { Mic.close(); return; }
    buf = new Float32Array(analyser.fftSize);
    tracker = Follow.tracker();
    listening = true;
    status = '';
    timer = setInterval(tick, 120);
    // Keep the screen on while playing, where the browser allows it
    try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { wake = null; }
    render();
  }

  /** The microphone was closed – by us, by another page, or because the app went to the background. */
  function stopped() {
    clearInterval(timer);
    timer = null;
    ctx = analyser = null;
    listening = false;
    status = '';
    wake?.release().catch(() => {});
    wake = null;
    render();
  }

  /* ---------------- the app's side ---------------- */
  /** New progression to play; `startChord` = chord index to begin at. */
  function load(d, startChord) {
    data = d;
    at = Math.max(0, d.steps.findIndex((s, i) => startChord >= s.first && (i === d.steps.length - 1 || startChord < d.steps[i + 1].first)));
    round = 1;
    status = '';
    render();
  }

  function setActive(on) {
    active = on;
    if (!on && listening) Mic.close();
  }

  function init(opts) {
    onMove = opts.onMove || onMove;
    document.addEventListener('click', onClick);
  }

  return { init, load, setActive };
})();
