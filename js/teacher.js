'use strict';
/* =====================================================================
   The coach's voice. The chord check and the camera measure exact facts
   (which string rang, which finger is where). Gemini Nano – the language
   model built into some Android phones – turns those facts into one or
   two friendly sentences, the way a teacher would say it: the most
   important thing first, and noticing when something got better.

   The model only ever sees the measured facts and is told not to add
   anything. The app's own tips stay visible underneath, so its words can
   always be checked. Everything runs on the phone (CoachPlugin.java).
   ===================================================================== */
const Teacher = (() => {
  const STORE = 'jamming.voice';
  const NAMES = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  let info = { status: 'web' };
  const previous = new Map(); // chord name → what was wrong last time

  const cap = () => globalThis.Capacitor;
  const native = () => !!cap()?.isNativePlatform?.() && (cap().PluginHeaders || []).some(h => h.name === 'Coach');
  const call = (method, opts = {}) => cap().nativePromise('Coach', method, opts);

  /* ---------------- facts and prompt (no phone needed) ---------------- */
  const plain = html => String(html).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const join = names => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

  /**
   * The measured facts about one strum, as short plain sentences.
   * ctx: { chord, shape, result (Ear.analyse), tips (the app's tips, HTML), fingers (camera lines),
   *        fingering ({ frets, fingers, barre } of the shape, so the model knows which finger goes where), noteName(midi) }
   */
  function facts({ chord, shape, result, tips = [], fingers = [], fingering = null, noteName = String }) {
    const out = [`Chord: ${chord} (shape ${shape}).`];
    if (fingering) out.push(`How to finger it: ${howToFinger(fingering)}.`);
    const by = st => result.strings.map((s, i) => (s.state === st ? NAMES[i] : null)).filter(Boolean);
    // Who is responsible for string i, straight from the diagram – so the model never has to work it out
    const owner = i => {
      if (!fingering) return '';
      const f = fingering.frets[i], k = fingering.fingers[i];
      return f === 0 ? ' (it should ring open, no finger on it)' : k ? ` (pressed by the ${FINGER[k]} finger at fret ${f})` : '';
    };
    if (by('ok').length) out.push(`Rang correctly: ${join(by('ok'))} string${by('ok').length > 1 ? 's' : ''}.`);
    result.strings.forEach((s, i) => {
      if (s.state === 'missing') out.push(`Did NOT ring: the ${NAMES[i]} string${owner(i)}.`);
      if (s.state === 'wrong') out.push(`Wrong note: the ${NAMES[i]} string${owner(i)} played ${noteName(s.heard)} instead of ${noteName(s.midi)}.`);
      if (s.state === 'tune') out.push(`Out of tune: the ${NAMES[i]} string, ${Math.abs(Math.round(s.cents))} cents too ${s.cents < 0 ? 'low' : 'high'}.`);
    });
    if (by('extra').length) out.push(`Should stay silent but rang: ${join(by('extra'))} string.`);
    if (result.wrong.length) out.push(`A note that does not belong to the chord was heard: ${result.wrong.map(w => noteName(w.pc)).join(', ')}.`);
    fingers.forEach(f => out.push(`Camera: ${plain(f)}`));
    tips.forEach(t => out.push(`App's advice: ${plain(t)}`));
    return out;
  }

  const FINGER = ['', 'index', 'middle', 'ring', 'little'];
  /** "index finger on the B string at fret 1, …" – from the chord diagram. */
  function howToFinger({ frets, fingers, barre }) {
    const parts = [];
    if (barre) parts.push(`${FINGER[barre.finger]} finger flat across fret ${barre.fret} from the ${NAMES[barre.from]} to the ${NAMES[barre.to]} string`);
    fingers.forEach((k, s) => {
      if (!k || (barre && k === barre.finger)) return;
      parts.push(`${FINGER[k]} finger on the ${NAMES[s]} string at fret ${frets[s]}`);
    });
    const open = frets.map((f, s) => (f === 0 ? NAMES[s] : null)).filter(Boolean);
    if (open.length) parts.push(`${join(open)} string${open.length > 1 ? 's' : ''} open`);
    return parts.join(', ') || 'all strings open';
  }

  /** What went wrong, in one line – remembered to notice progress next time. */
  function summary(result) {
    const bad = result.strings.map((s, i) => (['missing', 'wrong', 'tune', 'extra'].includes(s.state) ? `${NAMES[i]} string ${s.state === 'missing' ? 'did not ring' : s.state === 'wrong' ? 'played a wrong note' : s.state === 'tune' ? 'was out of tune' : 'rang but should be silent'}` : null)).filter(Boolean);
    if (result.wrong.length) bad.push('a wrong note was heard');
    return bad.length ? bad.join('; ') : 'everything was right';
  }

  function prompt({ facts: lines, before, next, ok = false }) {
    const clean_ = ok;
    return [
      'You are a warm, patient guitar teacher. Your student is a beginner who knows no music theory.',
      'The app measured the student\'s last strum with the microphone and the camera. These are the FACTS:',
      ...lines.map(l => `- ${l}`),
      before ? `- Their previous try at this chord: ${before}.` : '',
      next && clean_ ? `- Everything is right, so the next step is the next chord in the song: ${next}.` : '',
      '',
      'Write what you would say to the student, in at most 2 short sentences (under 35 words).',
      '- If something is wrong: name only the ONE most important problem and exactly what to do, with the finger and string exactly as the facts say.',
      '- If the previous try had a problem that is fixed now, praise that first.',
      '- If everything rang correctly: praise briefly and suggest the next step.',
      'Use only the facts above – never invent strings, fingers or frets. When you mention another chord, only say its name – never describe how to play it.',
      'No music theory words, no lists, no markdown.',
    ].filter(Boolean).join('\n');
  }

  /** Tidies the model's answer: plain text, no quotes or markdown, not too long. */
  function clean(text) {
    let t = String(text || '').replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim();
    const wrapped = t.match(/^["“]([^"“”]*)["”]$/); // the whole answer in quotes
    if (wrapped) t = wrapped[1].trim();
    if (t.length > 320) t = t.slice(0, 320).replace(/[^.!?]*$/, '') || t.slice(0, 320);
    return t;
  }

  /**
   * Does the answer only pair fingers with strings the way the facts do?
   * A sentence naming one finger and some strings must contain at least one
   * pairing that appears in the facts (diagram, camera or the app's advice).
   */
  function truthful(answer, factLines) {
    // "ring" is also a verb ("should ring open") – only count it as a finger when "finger" follows
    const fingerRe = /\b(index|middle|ring|little|pinky)(?=\s+fingers?\b)/gi;
    const stringRe = /\b(low e|high e|a|d|g|b)\s+string/gi;
    const norm = x => x.toLowerCase().replace('pinky', 'little');
    const allowed = new Set();
    for (const line of factLines) {
      // pairs in the facts: a finger and a string mentioned in the same clause
      for (const clause of line.split(/[,;–—]| and (?=\w+ finger)/)) {
        const fs = [...clause.matchAll(fingerRe)].map(m => norm(m[1]));
        const ss = [...clause.matchAll(stringRe)].map(m => norm(m[1]));
        fs.forEach(f => ss.forEach(st => allowed.add(f + '|' + st)));
      }
    }
    // The camera and the app's advice may also name a finger in one sentence and its string in the next part
    for (const line of factLines) {
      const fs = [...line.matchAll(fingerRe)].map(m => norm(m[1]));
      const ss = [...line.matchAll(stringRe)].map(m => norm(m[1]));
      if (/^(Camera|App's advice)/.test(line)) fs.forEach(f => ss.forEach(st => allowed.add(f + '|' + st)));
    }
    for (const sentence of answer.split(/(?<=[.!?])\s+/)) {
      const fs = [...sentence.matchAll(fingerRe)].map(m => ({ f: norm(m[1]), at: m.index }));
      const ss = [...sentence.matchAll(stringRe)].map(m => ({ s: norm(m[1]), at: m.index }));
      if (!fs.length || !ss.length) continue;
      // Each finger goes with the first string named after it (before the next finger) – that pair must be in the facts
      for (let i = 0; i < fs.length; i++) {
        const until = i + 1 < fs.length ? fs[i + 1].at : Infinity;
        const next = ss.find(x => x.at > fs[i].at && x.at < until);
        if (next && !allowed.has(fs[i].f + '|' + next.s)) return false;
      }
      // One finger and strings only before it ("the G string … your middle finger"): one of them must fit
      if (fs.length === 1 && !ss.some(x => x.at > fs[0].at) && !ss.some(x => allowed.has(fs[0].f + '|' + x.s))) return false;
    }
    return true;
  }

  /* ---------------- on the phone ---------------- */
  const enabled = () => localStorage.getItem(STORE) !== 'off';
  function setEnabled(on) { localStorage.setItem(STORE, on ? 'on' : 'off'); }
  const ready = () => info.status === 'available' && enabled();

  /** Asks the phone whether Gemini Nano is there: { status: web | available | downloadable | downloading | unavailable }. */
  async function refresh() {
    try { info = native() ? await call('status') : { status: 'web' }; } catch (e) { info = { status: 'unavailable', reason: String(e.message || e) }; }
    return info;
  }

  /** Starts the one-time download (Android's AICore does it). onProgress({ total } or { done }). */
  async function download(onProgress) {
    const handle = onProgress && cap().addListener('Coach', 'downloadProgress', onProgress);
    try { await call('download'); } finally { if (handle) cap().removeListener?.('Coach', handle, 'downloadProgress', onProgress); }
    return refresh();
  }

  /**
   * The coach's words for one strum, or null when the voice isn't available.
   * ctx: as for facts(), plus { next }.
   */
  async function say(ctx) {
    if (!ready()) return null;
    const before = previous.get(ctx.chord);
    previous.set(ctx.chord, summary(ctx.result));
    try {
      const lines = facts(ctx);
      const ok = summary(ctx.result) === 'everything was right';
      const { text } = await call('generate', { prompt: prompt({ facts: lines, before, next: ctx.next, ok }), temperature: 0.3, maxTokens: 90 });
      const t = clean(text);
      // Better silent than wrong: the app's own tips are on screen anyway
      return t && truthful(t, lines) ? t : null;
    } catch (e) {
      return null; // busy, quota, … – the app's own tips are still there
    }
  }

  /** The coach's words as a speech bubble; 'thinking' while the model writes. */
  function bubble(text) {
    if (!text) return '';
    return text === 'thinking'
      ? '<div class="coach-say thinking"><span class="who">Coach</span>is thinking…</div>'
      : `<div class="coach-say"><span class="who">Coach</span>${text.replace(/</g, '&lt;')}</div>`;
  }

  /* ---------------- settings ---------------- */
  let downloading = null;

  async function renderSettings(el) {
    if (!el) return;
    const st = (await refresh()).status;
    let body;
    if (st === 'web') body = '<small>Uses Gemini Nano, the language model built into some Android phones – only in the Android app.</small>';
    else if (st === 'unavailable') body = '<small>This phone doesn’t offer Gemini Nano, so you see the app’s own tips instead.</small>';
    else if (st === 'downloadable' || st === 'downloading') {
      body = `<small>Gemini Nano needs a one-time download. Android downloads and keeps it (it can be large – best on Wi-Fi). After that, everything runs on your phone.</small>
        ${downloading ? `<div class="voice-progress">${downloading}</div>` : `<div class="btn-row"><button class="btn primary" data-voice="download">Download Gemini Nano</button></div>`}`;
    } else {
      body = `<small>Ready – ${info.model ? `${info.model} ` : 'Gemini Nano '}runs on your phone. After each strum the coach says the one thing to fix next.</small>
        <label class="check"><input type="checkbox" data-voice="toggle"${enabled() ? ' checked' : ''}><span>Use the coach’s voice</span></label>`;
    }
    el.innerHTML = `<div class="setting-text"><b>Coach voice</b>${body}</div>`;
  }

  function initSettings(el) {
    el.addEventListener('click', async e => {
      if (e.target.closest('[data-voice="download"]')) {
        let total = 0;
        downloading = 'Starting the download…';
        renderSettings(el);
        try {
          await download(p => {
            if (p.total) total = p.total;
            if (p.done != null) {
              const mb = x => Math.round(x / 1e6);
              downloading = total ? `Downloading… ${mb(p.done)} of ${mb(total)} MB` : `Downloading… ${mb(p.done)} MB`;
              const box = el.querySelector('.voice-progress');
              if (box) box.textContent = downloading;
            }
          });
          downloading = null;
        } catch (err) {
          downloading = `The download didn’t work (${String(err.message || err)}). Try again later, on Wi-Fi.`;
        }
        renderSettings(el);
      }
    });
    el.addEventListener('change', e => {
      if (e.target.matches('[data-voice="toggle"]')) setEnabled(e.target.checked);
    });
    renderSettings(el);
  }

  /** Loads the model into memory ahead of the first answer. */
  function warmup() { if (ready()) call('warmup').catch(() => {}); }

  return { facts, howToFinger, summary, prompt, clean, truthful, refresh, download, say, warmup, bubble, renderSettings, initSettings, enabled, setEnabled, get info() { return info; } };
})();
