'use strict';
/* =====================================================================
   Jamming – an interactive guitar book: notes, chords and what fits.
   ===================================================================== */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const STORE = 'jamming.v1';
  const VERSION = '0.1.0';

  // Pages, the bottom-navigation destination each belongs to, and its app bar title
  const PAGES = {
    jam: { nav: 'jam', title: 'Jam' },
    tabs: { nav: 'tabs', title: 'Tabs & Licks' },
    practice: { nav: 'practice', title: 'Practice' },
    tuner: { nav: 'tuner', title: 'Tuner' },
    learn: { nav: 'learn', title: 'Learn' },
    circle: { nav: 'learn', title: 'Learn' },
    explore: { nav: 'learn', title: 'Learn' },
    chords: { nav: 'learn', title: 'Learn' },
    settings: { nav: null, title: 'Settings' },
    play: { nav: null, title: 'Play along' },
    drill: { nav: null, title: 'Chord changes' },
    notes: { nav: null, title: 'Find the note' },
    coach: { nav: null, title: 'Camera coach' },
  };

  // Jam on a phone shows one of these parts at a time (wide screens show them all)
  const JAM_TABS = ['chord', 'fretboard', 'rhythm', 'solo'];

  const DEFAULT = {
    view: 'jam', jamTab: 'chord', learnPage: 'learn', genreId: 'blues', key: 9, progIndex: 0, scaleId: 'minorPent', easy: false, sel: 0,
    fb: { mode: 'both', labels: 'names', box: 0, frets: 15 },
    pick: '', tabMode: 'strum', // picking pattern ('' = the one the style suggests), Tabs page: strum or pick
    voicing: {}, custom: { tokens: [], minor: false }, circleMinor: false,
    saved: [],   // progressions kept for later: [{ tokens, minor, key }]
    tempo: {},   // the beat's speed per style, where it was changed: { blues: 80 }
    explore: { sel: '' }, // the chord picked on the chord map ('root:type'), '' = the home chord
    lib: { mode: 'type', type: '', root: 0 },
    fav: [],          // favourite chords, as 'root:type'
    theme: 'dark',    // 'dark', 'light' or 'auto' (follow the phone)
    lefty: false,     // mirror the diagrams and the fretboard for left-handed players
    uiScale: 100, // page size in %, set by the slider in the header
  };

  const state = load();
  let R = null; // the current progression, resolved into real chords

  /* ---------------- state ---------------- */
  function load() {
    const d = JSON.parse(JSON.stringify(DEFAULT));
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s && typeof s === 'object') {
        for (const k of Object.keys(d)) {
          if (!(k in s)) continue;
          const isObj = d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]);
          d[k] = isObj ? { ...d[k], ...s[k] } : s[k];
        }
      }
    } catch (e) { /* storage unavailable – use defaults */ }
    if (!T.GENRES.some(g => g.id === d.genreId)) d.genreId = 'blues';
    if (!T.SCALES[d.scaleId]) d.scaleId = 'minorPent';
    if (!(d.lib.type in T.CHORD_TYPES)) d.lib.type = '';
    if (!['type', 'root', 'fav'].includes(d.lib.mode)) d.lib.mode = 'type';
    d.fav = Array.isArray(d.fav) ? d.fav.filter(k => typeof k === 'string') : [];
    if (!['dark', 'light', 'auto'].includes(d.theme)) d.theme = 'dark';
    if (!Array.isArray(d.custom.tokens)) d.custom = { tokens: [], minor: false };
    d.saved = Array.isArray(d.saved) ? d.saved.filter(p => p && Array.isArray(p.tokens) && p.tokens.length) : [];
    d.uiScale = Math.min(160, Math.max(60, Number(d.uiScale) || 100));
    if (!PAGES[d.view]?.nav) d.view = 'jam'; // pages on top (Settings, Play along) aren't reopened
    if (PAGES[d.learnPage]?.nav !== 'learn') d.learnPage = 'learn';
    if (!JAM_TABS.includes(d.jamTab)) d.jamTab = 'chord';
    if (d.pick && !T.PICKING[d.pick]) d.pick = '';
    if (!['strum', 'pick'].includes(d.tabMode)) d.tabMode = 'strum';
    return d;
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* ignore */ } }

  const genre = () => T.GENRES.find(g => g.id === state.genreId) || T.GENRES[0];
  const customScales = minor => (minor ? ['minorPent', 'minor', 'dorian', 'blues'] : ['majorPent', 'major', 'mixolydian', 'minorPent']);

  function progDef() {
    const g = genre();
    if (state.progIndex === 'custom' && state.custom.tokens.length) {
      return { name: 'My progression', bars: state.custom.tokens.join(' '), minor: state.custom.minor,
        scales: customScales(state.custom.minor), note: 'Your own progression – built on the Circle of Fifths page.' };
    }
    return g.progressions[state.progIndex] || g.progressions[0];
  }

  /* ---------------- saved progressions ---------------- */
  const MAX_SAVED = 30;
  const sameProg = (a, b) => a.minor === b.minor && a.key === b.key && a.tokens.join(' ') === b.tokens.join(' ');
  const currentProg = () => ({ tokens: [...state.custom.tokens], minor: state.custom.minor, key: state.key });
  /** Where the progression being built is in the saved list, or -1. */
  const savedIndex = () => (state.custom.tokens.length ? state.saved.findIndex(p => sameProg(p, currentProg())) : -1);
  /** A saved progression is called by its chords: "Am – F – C – G". */
  function progName(p) {
    const flats = T.useFlats(p.key, p.minor);
    const names = p.tokens.map(r => { const c = T.parseRoman(r); return T.chordName(T.mod(p.key + c.deg), c.type, flats); });
    return names.slice(0, 6).join(' – ') + (names.length > 6 ? ' …' : '');
  }
  /** Loading replaces the progression being built – ask first if that one isn't saved. */
  function loadSaved(i) {
    const p = state.saved[i];
    if (!p) return false;
    if (state.custom.tokens.length && savedIndex() < 0
      && !window.confirm('Replace the progression you are building? It isn’t saved.')) return false;
    state.custom = { tokens: [...p.tokens], minor: p.minor };
    state.key = p.key;
    state.circleMinor = p.minor;
    state.progIndex = 'custom';
    return true;
  }
  /** The "Save" button and the list of saved progressions, shown under both builders. */
  function savedHTML() {
    const at = savedIndex(), can = state.custom.tokens.length && at < 0 && state.saved.length < MAX_SAVED;
    const rows = state.saved.map((p, i) => `<div class="sv-row${i === at ? ' on' : ''}">
        <span class="sv-name"><b>${progName(p)}</b><small>${p.tokens.length} bars · key of ${T.niceNote(p.key, T.useFlats(p.key, p.minor))}${p.minor ? ' minor' : ''}</small></span>
        <button class="btn" data-act="saved-open" data-v="${i}">Open in Jam</button>
        <button class="icon-btn" data-act="saved-del" data-v="${i}" aria-label="Delete ${progName(p)}">×</button></div>`).join('');
    return `<div class="sv">
      <div class="panel-head"><h3>Saved progressions</h3>
        ${state.custom.tokens.length ? `<button class="btn" data-act="saved-add"${can ? '' : ' disabled'}>${at >= 0 ? '✓ Saved' : 'Save this one'}</button>` : ''}</div>
      ${rows || '<p class="muted">None yet. Build a progression and tap <b>Save this one</b> to keep it.</p>'}</div>`;
  }

  /* ---------------- the silent beat ---------------- */
  const bpm = () => state.tempo[state.genreId] || genre().bpm;
  let beatAt = 0, beatRaf = 0; // start time, 0 = off
  /** Start/stop and speed, shown under every strumming and picking pattern. */
  const beatCtl = () => `<div class="beat-ctl">
      <button class="btn${beatAt ? ' primary' : ''}" data-act="beat">${beatAt ? '■ Stop' : '▶ Show the beat'}</button>
      <span class="beat-speed"><button class="btn" data-act="beat-bpm" data-v="-5" aria-label="Slower">−</button>
        <span class="beat-bpm"><b>${bpm()}</b> BPM</span>
        <button class="btn" data-act="beat-bpm" data-v="5" aria-label="Faster">+</button></span>
      <span class="muted small">a light, no sound</span></div>`;
  const paintBeatCtl = () => $$('.beat-ctl').forEach(el => { el.outerHTML = beatCtl(); });
  function beatFrame(now) {
    if (!beatAt) return;
    const swing = !!genre().groove.swing;
    $$('.strum-row, .pick-row').forEach(row => {
      if (!row.offsetParent) return; // not on screen
      const on = Beat.cell(now - beatAt, bpm(), row.children.length, swing);
      [...row.children].forEach((c, i) => c.classList.toggle('now', i === on));
    });
    beatRaf = requestAnimationFrame(beatFrame);
  }
  function setBeat(on) {
    cancelAnimationFrame(beatRaf);
    beatAt = on ? performance.now() : 0;
    if (on) beatRaf = requestAnimationFrame(beatFrame);
    else $$('.strum-cell.now, .pick-cell.now').forEach(c => c.classList.remove('now'));
    paintBeatCtl();
  }

  const voicingList = (root, type) => Chords.getVoicings(root, type);
  function voicingIndex(root, type) {
    const n = voicingList(root, type).length;
    return n ? (state.voicing[root + ':' + type] || 0) % n : 0;
  }
  const voicingFor = (root, type) => voicingList(root, type)[voicingIndex(root, type)];

  function resolve() {
    const g = genre(), p = progDef();
    const minor = p.minor ?? g.minor;
    const flats = T.useFlats(state.key, minor);
    const parsed = T.parseProgression(p.bars);
    const chords = parsed.chords.map(c => {
      const type = state.easy ? T.simplify(c.type) : c.type;
      const root = T.mod(state.key + c.deg);
      return { ...c, type, root, name: T.chordName(root, type, flats), names: T.chordSpelling(root, type, flats), color: T.DEGREE_COLOR[c.deg],
        pcs: T.chordPcs(root, type), frets: voicingFor(root, type).frets };
    });
    return { def: p, minor, flats, chords, bars: parsed.bars, scales: p.scales || g.scales };
  }

  const keyName = () => T.niceNote(state.key, R.flats) + (R.minor ? 'm' : '');
  const selIdx = () => Math.max(0, Math.min(state.sel, R.chords.length - 1));

  function refresh() {
    R = resolve();
    renderAll();
    save();
  }

  function onProgChange() {
    R = resolve();
    state.scaleId = R.scales[0];
    state.circleMinor = R.minor;
    state.sel = 0;
    clampBox();
    refresh();
  }

  function clampBox() {
    const sc = T.SCALES[state.scaleId];
    const n = (sc.base ? T.SCALES[sc.base] : sc).iv.length;
    if (state.fb.box > n) state.fb.box = 0;
  }

  function setGenre(id) {
    state.genreId = id;
    state.key = genre().key;
    state.progIndex = 0;
    onProgChange();
  }

  function selectChord(i) {
    state.sel = T.mod(i, R.chords.length);
    renderSelection();
    save();
  }

  /** The next chord in the progression that is actually different. */
  function nextChange(idx) {
    const c = R.chords[idx], N = R.chords.length;
    for (let k = 1; k < N; k++) {
      const n = R.chords[(idx + k) % N];
      if (n.name !== c.name) return n;
    }
    return null;
  }

  /* ---------------- small builders ---------------- */
  const seg = (act, items, cur) => `<div class="seg">${items.map(([v, l, title]) =>
    `<button class="${String(v) === String(cur) ? 'active' : ''}" data-act="${act}" data-v="${v}"${title ? ` title="${title}"` : ''}>${l}</button>`).join('')}</div>`;

  function voiceNav(root, type) {
    const list = voicingList(root, type), vi = voicingIndex(root, type);
    if (list.length < 2) return `<span>1 shape</span>`;
    return `<button data-act="voice" data-v="${root}:${type}:-1" aria-label="Previous shape">‹</button>
      <span title="${list[vi].label}">shape ${vi + 1}/${list.length}</span>
      <button data-act="voice" data-v="${root}:${type}:1" aria-label="Next shape">›</button>`;
  }

  /** A chord diagram card. `pick` (optional) = progression index to select on click. */
  function chordCard(root, type, flats, color, extra = '', pick = null) {
    const v = voicingFor(root, type);
    const diagram = pick != null
      ? `<button class="cd-btn" data-act="chord" data-v="${pick}" title="Select this chord">${Chords.diagram(v, root)}</button>`
      : `<div class="cd-btn">${Chords.diagram(v, root)}</div>`;
    return `<div class="cd-card" style="--c:${color || 'var(--accent)'}">
      <div class="cd-name">${T.chordName(root, type, flats)}</div>${diagram}
      <div class="cd-foot">${voiceNav(root, type)}</div>${extra}</div>`;
  }

  const STRUM_SYM = { D: '↓', U: '↑', X: '↓', x: '✕', P: '↓', B: 'B', b: 'b', '-': '' };
  const STRUM_INFO = {
    D: '↓ strum down', U: '↑ strum up', X: '<span class="stab">↓</span> short stab (stop the sound right away)',
    x: '✕ muted scratch (fretting hand lightly touches the strings)', P: '<span class="pm">↓</span> palm-muted chug (low strings only)',
    B: 'B bass note (lowest string of the chord)', b: 'b alternate bass note (next string up)',
  };
  function strumHTML(pattern) {
    const has16 = [...pattern].some((c, i) => i % 2 === 1 && c !== '-');
    const step = has16 ? 1 : 2;
    const counts = ['1', 'e', '&', 'a'];
    let cells = '';
    for (let i = 0; i < 16; i += step) {
      const c = pattern[i];
      const cnt = i % 4 === 0 ? String(i / 4 + 1) : counts[i % 4];
      const cls = { X: 'stab', P: 'pm', x: 'mute', B: 'bass', b: 'bass' }[c] || '';
      cells += `<div class="strum-cell ${cls}${i % 4 === 0 ? ' beat' : ''}"><span class="sym">${STRUM_SYM[c] ?? ''}</span><span class="cnt">${cnt}</span></div>`;
    }
    const used = [...new Set(pattern.replace(/-/g, ''))];
    return `<div class="strum-row ${has16 ? 'sixteen' : ''}">${cells}</div>
      <div class="strum-legend">${used.map(c => `<span>${STRUM_INFO[c]}</span>`).join('')}
        <span>Count out loud: “${has16 ? '1 e & a 2 e & a …' : '1 & 2 & 3 & 4 &'}”</span></div>${beatCtl()}`;
  }

  /* ---------------- play-along ---------------- */
  function playData() {
    const steps = [];
    R.chords.forEach((c, i) => {
      const bars = c.beats / 4;
      const last = steps[steps.length - 1];
      if (last && last.name === c.name) { last.bars += bars; return; }
      const v = voicingFor(c.root, c.type);
      const shapes = [v.frets, ...voicingList(c.root, c.type).slice(0, 3).map(x => x.frets)]
        .filter((f, k, all) => all.findIndex(o => o.join() === f.join()) === k);
      steps.push({ name: c.name, color: c.color, roman: T.prettyRoman(c.roman), root: c.root, voicing: v, shapes, bars, first: i });
    });
    return { sub: `${R.def.name} · ${keyName()}`, steps };
  }

  /* ---------------- practice ---------------- */
  /** The different chords of the progression, for the chord-change drill. */
  function drillData() {
    const chords = [];
    R.chords.forEach(c => {
      if (chords.some(o => o.name === c.name)) return;
      const v = voicingFor(c.root, c.type);
      const shapes = [v.frets, ...voicingList(c.root, c.type).slice(0, 3).map(x => x.frets)]
        .filter((f, k, all) => all.findIndex(o => o.join() === f.join()) === k);
      chords.push({ name: c.name, color: c.color, root: c.root, voicing: v, shapes });
    });
    return { sub: `${R.def.name} · ${keyName()}`, chords };
  }

  function renderPractice() {
    const sum = Log.summary(), drills = Log.drills(), checked = Log.chords();
    const top = Math.max(10, ...sum.week.map(d => d.mins));
    const names = [...new Set(R.chords.map(c => c.name))];
    $('#practice').innerHTML = `
      <div class="panel pr-today">
        <div class="pr-stats">
          <div><b>${sum.streak}</b><small>day${sum.streak === 1 ? '' : 's'} in a row</small></div>
          <div><b>${sum.today}</b><small>min today</small></div>
          <div><b>${sum.total}</b><small>min in all</small></div>
        </div>
        <div class="pr-week" aria-label="Minutes played in the last seven days">${sum.week.map(d =>
          `<div class="pr-day${d.today ? ' today' : ''}" title="${d.mins} min"><span class="pr-col"><i style="height:${Math.round(100 * d.mins / top)}%"></i></span><small>${d.label}</small></div>`).join('')}</div>
        <p class="muted small">Time counts while the app is listening to you. A day joins the row from one minute.</p>
      </div>

      <div class="panel pr-card rt-card" id="routine-card"></div>

      <div class="panel pr-card">
        <h2>Chord changes <small>one minute</small></h2>
        <p>Switch between two chords as often as you can. The app counts for you – the best exercise for getting through a song without stopping.</p>
        <p class="muted">${names.length > 1 ? `From your jam: ${names.join(' · ')}` : 'Your jam has only one chord – pick another progression on the Jam page.'}</p>
        <div class="btn-row"><button class="btn primary pl-open" data-act="drill"${names.length > 1 ? '' : ' disabled'}><svg class="ic"><use href="#i-play_arrow"/></svg>Start</button></div>
        ${drills.length ? `<div class="pr-list">${drills.map(d =>
          `<div class="pr-row"><b>${d.a} ↔ ${d.b}</b><span>best <b>${d.best}</b></span><span class="muted">last ${d.last} · ${d.times}×</span></div>`).join('')}</div>` : ''}
      </div>

      <div class="panel pr-card">
        <h2>Find the note <small>ten notes</small></h2>
        <p>The app names a note and a string, you play it. Learn where the notes are on the neck – one string at a time.</p>
        ${Log.notesBest() ? `<p class="muted">Fastest round: ${Math.floor(Log.notesBest() / 60)}:${String(Math.floor(Log.notesBest() % 60)).padStart(2, '0')}</p>` : ''}
        <div class="btn-row"><button class="btn pl-open" data-act="view" data-v="notes"><svg class="ic"><use href="#i-play_arrow"/></svg>Start</button></div>
      </div>

      <div class="panel pr-card">
        <h2>Play along <small>${R.def.name} · ${keyName()}</small></h2>
        <p>The whole progression on one big screen. It moves on when it hears you change chords – no fixed speed.</p>
        <div class="btn-row"><button class="btn pl-open" data-act="play-along"><svg class="ic"><use href="#i-play_arrow"/></svg>Play along</button></div>
      </div>

      <div class="panel pr-card">
        <h2>Camera coach <small>${R.chords[selIdx()].name}</small></h2>
        <p>Watches your fretting hand and says which finger to move.</p>
        <div class="btn-row"><button class="btn pl-open" data-act="coach"><svg class="ic"><use href="#i-videocam"/></svg>Camera coach</button></div>
      </div>

      <div class="panel pr-card">
        <h2>Chords you checked <small>with “Check my chord” on Jam</small></h2>
        ${checked.length ? `<div class="pr-list">${checked.map(c =>
          `<div class="pr-row"><b>${c.name}</b><span>${c.clean ? `rang clean <b>${c.clean}</b>×` : 'not clean yet'}</span><span class="muted">${c.tries} strum${c.tries === 1 ? '' : 's'}</span></div>`).join('')}</div>`
          : '<p class="muted">Nothing yet. Open a chord on Jam, tap <b>Check my chord</b> and strum – every chord you try is listed here.</p>'}
      </div>`;
    Routine.mount($('#routine-card'));
  }

  /** Opens the page a routine step is practised on. */
  function openStep(id) {
    switch (id) {
      case 'tuner': go('tuner'); break;
      case 'drill': Drill.load(drillData()); go('drill'); break;
      case 'notes': go('notes'); break;
      case 'play': Play.load(playData(), selIdx()); go('play'); break;
      case 'check': state.jamTab = 'chord'; renderNav(); go('jam'); break;
      case 'strum': state.jamTab = 'rhythm'; renderNav(); go('jam'); break;
      case 'solo': state.jamTab = 'fretboard'; renderNav(); go('jam'); break;
      default: break;
    }
    window.scrollTo({ top: 0 });
    save();
  }

  /* ---------------- camera coach ---------------- */
  function coachData() {
    const c = R.chords[selIdx()];
    const n = nextChange(selIdx());
    return { name: c.name, color: c.color, pcs: c.pcs, flats: R.flats, next: n?.name, voicing: voicingFor(c.root, c.type) };
  }

  /* ---------------- picking ---------------- */
  const pickId = () => state.pick || T.GENRE_PICK[genre().id] || 'arp';
  const pickSteps = () => T.PICKING[pickId()].steps.split(' ');
  const FINGER = { B: 'T', b: 'T', 3: 'i', 2: 'm', 1: 'a' };
  const PICK_LABEL = { B: 'B', b: 'b', 3: '3', 2: '2', 1: '1' };

  function pickHTML() {
    const steps = pickSteps();
    const cells = steps.map((tok, k) => {
      const parts = tok === '-' ? [] : tok.split('+');
      return `<div class="pick-cell${k % 2 === 0 ? ' beat' : ''}${parts.length ? '' : ' rest'}">
        <span class="pk">${parts.map(t => PICK_LABEL[t]).join('<i>+</i>') || '·'}</span>
        <span class="fg">${parts.map(t => FINGER[t]).join('+')}</span>
        <span class="cnt">${k % 2 ? '&' : k / 2 + 1}</span></div>`;
    }).join('');
    return `<div class="pick-row">${cells}</div>
      <div class="strum-legend"><span><b>B</b> bass · <b>b</b> other bass</span><span><b>3 2 1</b> = G, B, high e string</span><span><b>+</b> together</span></div>
      <div class="strum-legend"><span>Fingers: <b>T</b> thumb · <b>i</b> index · <b>m</b> middle · <b>a</b> ring</span>
        ${genre().groove.swing ? '<span>Swing it: long – short, long – short</span>' : ''}</div>${beatCtl()}`;
  }

  /** One tab column per step: the fret to pluck on each string ('' = nothing). */
  function pickColumns(c, steps) {
    const map = Chords.pickStrings(c.frets, c.root);
    return steps.map(tok => {
      const cell = ['', '', '', '', '', ''];
      if (tok !== '-') tok.split('+').forEach(t => { const si = map[t]; cell[si] = String(c.frets[si]); });
      return cell;
    });
  }
  const col = v => ('-' + v).padEnd(3, '-');

  /** The picking pattern written out for one chord, as tab. */
  function pickTab(c) {
    const steps = pickSteps(), cols = pickColumns(c, steps);
    let out = `  ${steps.map((_, k) => ' ' + String(k % 2 ? '&' : k / 2 + 1).padEnd(2)).join('')}\n`;
    for (let si = 5; si >= 0; si--) out += T.STRING_NAMES[si] + '|' + cols.map(cl => col(cl[si])).join('') + '-|\n';
    return out;
  }

  function renderPickTab() {
    const c = R.chords[selIdx()];
    $('#pick-tab-name').innerHTML = `<b style="color:${c.color}">${c.name}</b>`;
    $('#pick-tab').innerHTML = pickTab(c);
  }

  function renderPicking() {
    const pid = pickId(), g = genre();
    const opts = Object.entries(T.PICKING).map(([id, pt]) =>
      [id, pt.name + (id === T.GENRE_PICK[g.id] ? ' ★' : ''), id === T.GENRE_PICK[g.id] ? `Suggested for ${g.name}` : '']);
    $('#picking').innerHTML = `
      <div class="panel-head"><h2>Picking <small>pluck the strings one by one instead of strumming</small></h2></div>
      <div class="chips">${seg('pick', opts, pid)}</div>
      <p class="pick-desc">${T.PICKING[pid].desc}</p>
      ${pickHTML()}
      <h3>For this chord: <span id="pick-tab-name"></span></h3>
      <pre class="tab" id="pick-tab"></pre>
      <p class="muted small">It repeats for every bar. Step through the chords above and the tab follows.</p>`;
    renderPickTab();
  }

  /* ---------------- render: navigation ---------------- */
  function renderNav() {
    const page = PAGES[state.view], onTop = !page.nav; // Settings and Play along sit on top of a section
    $$('.nav-item').forEach(b => {
      const on = b.dataset.v === page.nav;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + state.view));
    $$('#subtabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === state.view)));
    $('#subtabs').hidden = page.nav !== 'learn';
    $$('#jamtabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === state.jamTab)));
    $('#jamtabs').hidden = state.view !== 'jam';
    $('#view-jam').dataset.tab = state.jamTab;
    $('#appbar-title').textContent = page.title;
    $('#back-btn').hidden = !onTop;
    $('#settings-btn').hidden = onTop;
    document.body.classList.toggle('subpage', onTop);
    document.title = state.view === 'jam' ? 'Jamming' : page.title + ' · Jamming';
    if (typeof Tuner !== 'undefined') Tuner.setActive(state.view === 'tuner');
    if (typeof Check !== 'undefined') Check.setActive(state.view === 'jam');
    if (typeof Play !== 'undefined') Play.setActive(state.view === 'play');
    if (typeof Drill !== 'undefined') Drill.setActive(state.view === 'drill');
    if (typeof Notes !== 'undefined') Notes.setActive(state.view === 'notes');
    if (typeof Coach !== 'undefined') Coach.setActive(state.view === 'coach');
    if (state.view === 'settings' && typeof Teacher !== 'undefined') Teacher.renderSettings($('#voice-setting'));
  }

  /* ---------------- moving between pages ----------------
     Browser history mirrors Android's back button:
     - Settings, Play along and the Camera coach are pages on top: back closes them.
     - Jam is the start page: back from any other section returns to Jam,
       back from Jam leaves the app. */
  function show(view) {
    state.view = view;
    if (PAGES[view].nav === 'learn') state.learnPage = view;
    if (view === 'practice') renderPractice(); // the log may have grown since it was drawn
    if (beatAt) setBeat(false);
    renderNav();
    if (PAGES[view].nav) save();
    window.scrollTo({ top: 0 });
  }

  let pendingView = null; // where to go once Settings has closed
  function go(view) {
    if (!PAGES[view] || view === state.view) return;
    const cur = history.state?.view || 'jam';
    if (!PAGES[view].nav) history.pushState({ view }, '');
    else if (!PAGES[cur]?.nav) { pendingView = view; history.back(); return; }
    else if (view === 'jam') { if (cur !== 'jam') { history.back(); return; } }
    else if (cur === 'jam') history.pushState({ view }, '');
    else history.replaceState({ view }, '');
    show(view);
  }

  window.addEventListener('popstate', e => {
    show(e.state?.view || 'jam');
    if (pendingView) { const v = pendingView; pendingView = null; go(v); }
  });

  function initHistory() {
    history.replaceState({ view: 'jam' }, '');
    if (state.view !== 'jam') history.pushState({ view: state.view }, '');
  }

  // The app bar gets a tinted background once the page is scrolled (Material 3)
  const onScroll = () => $('#appbar').classList.toggle('scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true });

  function setJamTab(tab) {
    state.jamTab = tab;
    renderNav();
    save();
    window.scrollTo({ top: 0 });
  }

  /* ---------------- render: jam ---------------- */
  function renderGenres() {
    $('#genres').innerHTML = T.GENRES.map(g =>
      `<button class="genre${g.id === state.genreId ? ' active' : ''}" style="--c:${g.color}" data-act="genre" data-v="${g.id}">
        <b>${g.name}</b><small>${g.tag}</small></button>`).join('');
  }

  function renderSettings() {
    const g = genre(), minor = R.minor;
    const keys = Array.from({ length: 12 }, (_, pc) =>
      `<button class="key${pc === state.key ? ' active' : ''}" data-act="key" data-v="${pc}">${T.niceNote(pc, T.useFlats(pc, minor))}${minor ? '<i>m</i>' : ''}</button>`).join('');
    const progOpts = g.progressions.map((p, i) => `<option value="${i}"${state.progIndex === i ? ' selected' : ''}>${p.name}</option>`).join('') +
      (state.custom.tokens.length && savedIndex() < 0 ? `<option value="custom"${state.progIndex === 'custom' ? ' selected' : ''}>★ My progression (${state.custom.tokens.length} bars)</option>` : '') +
      (state.saved.length ? `<optgroup label="Saved">${state.saved.map((p, i) =>
        `<option value="saved:${i}"${state.progIndex === 'custom' && i === savedIndex() ? ' selected' : ''}>★ ${progName(p)}</option>`).join('')}</optgroup>` : '');
    const opt = k => `<option value="${k}"${k === state.scaleId ? ' selected' : ''}>${T.SCALES[k].name}</option>`;
    const others = Object.keys(T.SCALES).filter(k => !R.scales.includes(k));
    // The whole setup in one line – all a phone shows until it is tapped
    $('#setup-sum').innerHTML = `<span class="setup-dot" style="--c:${g.color}"></span>
      <span class="setup-text"><b>${g.name} · ${keyName()}</b><small>${R.def.name} · ${T.SCALES[state.scaleId].name}</small></span>
      <span class="setup-act"></span>`;
    $('#settings').innerHTML = `
      <div class="field key-field"><label>Key <span class="hint">= the home note</span></label><div class="keys">${keys}</div></div>
      <div class="field"><label for="progSel">Chord progression</label><select id="progSel">${progOpts}</select></div>
      <div class="field"><label for="scaleSel">Solo scale</label><select id="scaleSel">
        <optgroup label="Recommended for this">${R.scales.map(opt).join('')}</optgroup>
        <optgroup label="Other scales">${others.map(opt).join('')}</optgroup></select></div>
      <label class="check"><input type="checkbox" id="easy"${state.easy ? ' checked' : ''}><span>Easy chords<small>turn 7ths etc. into plain chords</small></span></label>`;
  }

  function renderNow() {
    const idx = selIdx(), c = R.chords[idx], n = nextChange(idx);
    const v = voicingFor(c.root, c.type);
    const scalePcs = T.SCALES[state.scaleId].iv.map(i => T.mod(state.key + i));
    const notes = T.CHORD_TYPES[c.type].iv.map(i => {
      const pc = T.mod(c.root + i);
      return `<span class="note-chip ${i === 0 ? 'croot' : scalePcs.includes(pc) ? '' : 'outside'}">${c.names[pc]}<small>${T.INTERVAL[T.mod(i)]}</small></span>`;
    }).join('');
    $('#now').innerHTML = `
      <div class="now-top">
        <span class="tag">CHORD ${idx + 1} / ${R.chords.length}</span>
        <div class="stepper">
          <button class="btn" data-act="step" data-v="-1" aria-label="Previous chord">‹ Prev</button>
          <button class="btn" data-act="step" data-v="1" aria-label="Next chord">Next ›</button>
        </div>
      </div>
      <div class="now-main">
        <div class="now-info">
          <div class="now-chord" style="--c:${c.color}">${c.name}</div>
          <div class="now-role"><b>${T.prettyRoman(c.roman)}</b> · ${T.ROLE[c.deg]}</div>
          <div class="now-mood">${T.CHORD_TYPES[c.type].name} – ${T.CHORD_TYPES[c.type].mood.toLowerCase()}</div>
        </div>
        <div class="now-fig">
          <div class="now-diagram">${Chords.diagram(v, c.root)}</div>
          <div class="cd-foot big">${voiceNav(c.root, c.type)}</div>
        </div>
      </div>
      <div class="ear" id="ear"></div>
      <div class="now-tools"><button class="btn" data-act="coach"><svg class="ic"><use href="#i-videocam"/></svg>Camera coach</button></div>
      <div class="now-notes"><span class="mini-l">Notes in this chord</span><div class="note-chips">${notes}</div></div>
      <div class="now-next"><span class="tag ghost">THEN</span>
        ${n ? `<b style="color:${n.color}">${n.name}</b>` : '<span class="muted">same chord all the way</span>'}</div>
      <p class="hint">Step with the <b>← →</b> keys, or click a chord in the progression.</p>`;
    if (typeof Check !== 'undefined') Check.mount($('#ear'), { name: c.name, frets: v.frets, pcs: c.pcs, flats: R.flats, next: n?.name, voicing: v });
  }

  function renderProgression() {
    const g = genre(), cur = selIdx();
    $('#progression').innerHTML = `
      <div class="panel-head"><h2>${R.def.name} <small>${keyName()} · ${R.bars.length} bars, then repeat · around ${bpm()} BPM</small></h2>
        <button class="btn primary pl-open" data-act="play-along"><svg class="ic"><use href="#i-play_arrow"/></svg>Play along</button></div>
      ${R.def.note ? `<p class="muted">${R.def.note}</p>` : ''}
      <div class="bars">${R.bars.map((bar, bi) => `<div class="bar"><span class="bar-n">${bi + 1}</span>${bar.map(ci => {
        const c = R.chords[ci];
        return `<button class="bar-chord${ci === cur ? ' on' : ''}" data-act="chord" data-v="${ci}" style="--c:${c.color}"><b>${c.name}</b><small>${T.prettyRoman(c.roman)}</small></button>`;
      }).join('')}</div>`).join('')}</div>
      <p class="genre-feel"><b style="color:${g.color}">${g.name}:</b> ${g.feel}</p>`;
  }

  function renderFB() {
    const chord = state.fb.mode === 'scale' ? null : R.chords[selIdx()];
    const sc = T.SCALES[state.scaleId];
    const boxes = Fretboard.computeBoxes(state.key, state.scaleId, state.fb.frets);
    $('#fb-sub').textContent = `${T.niceNote(state.key, R.flats)} ${sc.name}${chord ? ' · chord: ' + chord.name : ''}`;
    $('#fb-controls').innerHTML =
      `<span class="ctl-l">Show</span>${seg('fb-mode', [['scale', 'Scale'], ['chord', 'Chord'], ['both', 'Both']], state.fb.mode)}` +
      `<span class="ctl-l">Labels</span>${seg('fb-labels', [['names', 'Notes'], ['intervals', 'Steps'], ['none', 'Off']], state.fb.labels)}` +
      `<span class="ctl-l">Box</span>${seg('fb-box', [[0, 'All'], ...boxes.map(b => [b.num, b.num, `Frets ${b.min}–${b.max}`])], state.fb.box)}` +
      `<span class="ctl-l">Frets</span>${seg('fb-frets', [[12, 12], [15, 15], [22, 22]], state.fb.frets)}`;
    $('#fretboard').innerHTML = Fretboard.render({ key: state.key, scaleId: state.scaleId, flats: R.flats, frets: state.fb.frets,
      mode: state.fb.mode, labels: state.fb.labels, box: state.fb.box, chord });
    $('#fb-legend').innerHTML = state.fb.mode === 'chord'
      ? `<span><i class="lg croot"></i>root of the chord</span><span><i class="lg chord"></i>other chord notes – any of them fit while this chord is played</span>`
      : `<span><i class="lg root"></i>home note – sounds “finished”</span><span><i class="lg scale"></i>safe scale notes</span>
         ${state.fb.mode === 'both' ? `<span><i class="lg hit"></i>also in the selected chord (${chord.name}) – extra sweet over it</span>
         <span><i class="lg out"></i>chord note outside the scale</span>` : ''}
         ${state.fb.labels === 'intervals' ? '<span class="muted">Steps: 1 = home, ♭3 = minor 3rd, 5 = fifth …</span>' : ''}`;
  }

  function renderRhythm() {
    const g = genre(), seen = new Set(), unique = [];
    R.chords.forEach((c, i) => { const k = c.root + ':' + c.type; if (!seen.has(k)) { seen.add(k); unique.push([c, i]); } });
    $('#rhythm').innerHTML = `
      <div class="panel-head"><h2>Strumming <small>${g.name} pattern · one bar</small></h2></div>
      <div class="strum">${strumHTML(g.groove.strum)}</div>
      <h3>The chords you need</h3>
      <div class="chord-row">${unique.map(([c, i]) => chordCard(c.root, c.type, R.flats, c.color, `<div class="cd-mood">${T.prettyRoman(c.roman)} · ${T.ROLE[c.deg]}</div>`, i)).join('')}</div>
      <p class="muted small">‹ › shows other ways to play a chord. Orange dots = root note. Hard chord? Tick “Easy chords” above.</p>`;
  }

  /** Would a capo turn these chords into easier shapes? Shown only when it would. */
  function renderCapo() {
    const el = $('#capo'), unique = [];
    R.chords.forEach(c => { if (!unique.some(o => o.root === c.root && o.type === c.type)) unique.push(c); });
    const best = Capo.suggest(unique);
    el.hidden = !best;
    if (!best) return;
    const rows = unique.map((c, i) => {
      const sh = best.shapes[i], same = Capo.isEasy(sh);
      return `<div class="capo-row"><b style="color:${c.color}">${c.name}</b><span class="muted">play as</span>
        <b>${T.chordName(sh.root, sh.type, T.useFlats(sh.root, sh.type.startsWith('m') && !sh.type.startsWith('maj')))}</b>${same ? '<span class="capo-easy">easy</span>' : ''}</div>`;
    }).join('');
    el.innerHTML = `
      <div class="panel-head"><h2>Easier with a capo <small>fret ${best.fret}</small></h2></div>
      <p>Clamp a capo on <b>fret ${best.fret}</b> and finger these shapes instead – it sounds the same, but
        ${best.easy} of ${best.total} chords become plain open chords${best.easyNow ? ` (without a capo: ${best.easyNow})` : ''}.
        Count the frets of a shape from the capo, as if it were the nut.</p>
      <div class="capo-list">${rows}</div>
      <p class="muted small">The diagrams, Check my chord and the camera coach still show the shapes without a capo.</p>`;
  }

  function renderLead() {
    const g = genre(), sc = T.SCALES[state.scaleId], kn = T.niceNote(state.key, R.flats);
    const b1 = Fretboard.computeBoxes(state.key, state.scaleId, 22)[0];
    const notes = sc.iv.map(i => `<span class="note-chip${i === 0 ? ' root' : ''}">${T.niceNote(state.key + i, R.flats)}<small>${T.INTERVAL[i]}</small></span>`).join('');
    $('#lead').innerHTML = `
      <div class="panel-head"><h2>Soloing <small>which notes fit</small></h2></div>
      <div class="lead-grid">
        <div>
          <div class="scale-name"><b>${kn} ${sc.name}</b> <span class="muted">– ${sc.short}</span></div>
          <p>${sc.desc}</p>
          <div class="note-chips">${notes}</div>
          <p><b>Home note: ${kn}</b> – end a phrase on it and it sounds finished.</p>
          <div class="btn-row">
            <button class="btn" data-act="fb-box" data-v="1">Show Box 1 on the fretboard (frets ${b1.min}–${b1.max})</button>
            <button class="btn" data-act="view" data-v="tabs">Licks for ${g.name} →</button>
          </div>
        </div>
        <div>
          <h3>Tips for ${g.name}</h3>
          <ul class="tips">${g.tips.map(t => `<li>${t}</li>`).join('')}</ul>
        </div>
      </div>`;
  }

  /* ---------------- render: tabs ---------------- */
  function progTab() {
    const BAR = 16, cur = selIdx();
    let out = '';
    for (let b0 = 0; b0 < R.bars.length; b0 += 4) {
      const row = R.bars.slice(b0, b0 + 4);
      const head = [], strs = [[], [], [], [], [], []];
      row.forEach(bar => {
        const w = BAR / bar.length, on = bar.includes(cur) ? ' on' : '';
        let hs = '';
        const ss = ['', '', '', '', '', ''];
        bar.forEach(ci => {
          const c = R.chords[ci];
          const name = c.name.length > w - 2 ? c.name.slice(0, w - 2) : c.name;
          hs += ' ' + `<b style="color:${c.color}">${name}</b>` + ' '.repeat(Math.max(0, w - 1 - name.length));
          for (let si = 0; si < 6; si++) {
            const f = c.frets[si];
            ss[si] += ('-' + (f == null ? 'x' : f)).padEnd(w, '-');
          }
        });
        head.push(`<span class="tb${on}">${hs}</span>`);
        for (let si = 0; si < 6; si++) strs[si].push(`<span class="tb${on}">${ss[si]}</span>`);
      });
      out += '  ' + head.join(' ') + '\n';
      for (let si = 5; si >= 0; si--) out += T.STRING_NAMES[si] + '|' + strs[si].join('|') + '|\n';
      out += '\n';
    }
    return out;
  }

  /** The whole progression with the picking pattern: one block per bar, the blocks wrap to the screen width. */
  function progPickTab() {
    const steps = pickSteps(), cur = selIdx();
    return R.bars.map(bar => {
      const per = Math.max(1, Math.floor(steps.length / bar.length));
      let head = '  ';
      const lines = ['', '', '', '', '', ''];
      bar.forEach((ci, n) => {
        const c = R.chords[ci];
        head += ' ' + `<b style="color:${c.color}">${c.name}</b>` + ' '.repeat(Math.max(0, per * 3 - 1 - c.name.length));
        // A chord that starts mid-bar starts on its root, even where the pattern would swap to the other bass
        const part = steps.slice(n * per, (n + 1) * per);
        const first = part.findIndex(t => /[Bb]/.test(t));
        if (n > 0 && first >= 0) part[first] = part[first].replace('b', 'B');
        pickColumns(c, part).forEach(cl => { for (let si = 0; si < 6; si++) lines[si] += col(cl[si]); });
      });
      let out = head + '\n';
      for (let si = 5; si >= 0; si--) out += T.STRING_NAMES[si] + '|' + lines[si] + '-|\n';
      return `<span class="pk-bar${bar.includes(cur) ? ' on' : ''}">${out}</span>`;
    }).join('');
  }

  function scaleTab(box) {
    const asc = [];
    box.strings.forEach((frs, si) => frs.forEach(f => asc.push({ si, f })));
    // Two blocks (up, then back down) so the tab stays narrow enough to read without scrolling
    const block = (label, seq) => {
      const lines = ['', '', '', '', '', ''];
      seq.forEach(n => { for (let si = 0; si < 6; si++) lines[si] += (si === n.si ? String(n.f) : '').padEnd(4, '-'); });
      let out = `<b class="tab-label">${label}</b>\n`;
      for (let si = 5; si >= 0; si--) out += T.STRING_NAMES[si] + '|-' + lines[si] + '|\n';
      return out;
    };
    return block('↑ up', asc) + '\n' + block('↓ back down', asc.slice(0, -1).reverse());
  }

  function lickTab(steps) {
    const cols = steps.map(st => {
      const cell = Array(6).fill('');
      (st.notes || []).forEach(n => { cell[n.str] = n.fret + (n.bend ? 'b' : '') + (n.pull ? 'p' : '') + (n.hammer ? 'h' : ''); });
      return { cell, w: Math.max(1, ...cell.map(c => c.length)) + 2, pm: !!st.palm };
    });
    let out = '';
    if (cols.some(c => c.pm)) out += '   ' + cols.map(c => (c.pm ? 'PM' : '').padEnd(c.w, ' ')).join('') + '\n';
    for (let si = 5; si >= 0; si--) out += T.STRING_NAMES[si] + '|-' + cols.map(c => c.cell[si].padEnd(c.w, '-')).join('') + '|\n';
    return out;
  }

  function renderTabsView() {
    const g = genre(), sc = T.SCALES[state.scaleId], kn = T.niceNote(state.key, R.flats);
    $('#tab-prog-sub').textContent = `${R.def.name} · ${keyName()}`;
    const picking = state.tabMode === 'pick';
    $('#tab-mode').innerHTML = seg('tab-mode', [['strum', 'Strum'], ['pick', 'Pick']], state.tabMode);
    $('#tab-strum').innerHTML = picking
      ? `<p class="pick-desc"><b>${T.PICKING[pickId()].name}:</b> ${T.PICKING[pickId()].desc} <button class="link" data-act="view" data-v="jam">Choose another pattern on the Jam page</button></p>${pickHTML()}`
      : `<div class="strum">${strumHTML(g.groove.strum)}</div>`;
    $('#tab-prog').innerHTML = picking ? progPickTab() : progTab();
    $('#tab-prog').classList.toggle('bars', picking);
    const boxes = Fretboard.computeBoxes(state.key, state.scaleId, 22);
    const box = boxes[state.fb.box ? Math.min(state.fb.box, boxes.length) - 1 : 0];
    $('#tab-box-btns').innerHTML = boxes.map(b => `<button class="${b.num === box.num ? 'active' : ''}" data-act="fb-box" data-v="${b.num}" title="Frets ${b.min}–${b.max}">Box ${b.num}</button>`).join('');
    $('#tab-scale-sub').textContent = `${kn} ${sc.name} · Box ${box.num}, frets ${box.min}–${box.max}`;
    $('#tab-scale').innerHTML = scaleTab(box);
    $('#tab-licks-sub').textContent = `${g.name} in ${kn}`;
    $('#tab-licks').innerHTML = g.licks.map(l => `
      <div class="lick">
        <b>${l.name}</b>
        <p class="muted">${l.note}</p>
        <pre class="tab">${lickTab(T.parseLick(l.s, state.key))}</pre>
      </div>`).join('') +
      `<p class="muted small">b = bend the string up, p = pull-off, PM = palm mute. Every number is one 8th note (“1 & 2 & …”); a gap means let the note ring.</p>`;
  }

  /* ---------------- render: chord library ---------------- */
  const libFlats = pc => [3, 8, 10].includes(pc);
  let libQuery = ''; // what is typed into the chord search (not kept between visits)
  const favKey = (root, type) => root + ':' + type;
  const favBtn = (root, type) => {
    const on = state.fav.includes(favKey(root, type));
    return `<button class="cd-fav${on ? ' on' : ''}" data-act="fav" data-v="${favKey(root, type)}" aria-pressed="${on}"
      aria-label="${on ? 'Remove from' : 'Add to'} favourites">${on ? '★' : '☆'}</button>`;
  };
  const typeInfo = t => `<div class="cd-type">${T.CHORD_TYPES[t].name}</div><div class="cd-mood">${T.CHORD_TYPES[t].mood}</div>`;

  function renderLibrary() {
    const L = state.lib, types = T.TYPE_ORDER;
    const typeLabel = t => (t === '' ? 'Major' : t === 'm' ? 'Minor' : (t === 'm7b5' ? 'm7♭5' : t));
    const colour = pc => T.DEGREE_COLOR[T.mod(pc - state.key)];

    // A typed chord name wins over the chips
    const q = libQuery.trim() ? T.parseChordName(libQuery) : null;
    if (libQuery.trim()) {
      const flats = q && (q.flats || libFlats(q.root));
      const note = q && T.niceNote(q.root, flats);
      $('#library-controls').innerHTML = !q
        ? `<p class="lib-info">Start with a note from <b>A</b> to <b>G</b> – for example <b>Am7</b>, <b>F♯m</b> or <b>B♭</b>.</p>`
        : q.type === null
          ? `<p class="lib-info">${q.unknown ? `I don’t know that kind of chord – here is everything on <b>${note}</b>.` : `Every chord type with <b>${note}</b> as its root.`}</p>`
          : `<p class="lib-info"><b>${T.chordName(q.root, q.type, flats)}</b> – ${T.CHORD_TYPES[q.type].name}. ${T.CHORD_TYPES[q.type].mood}.
              Notes: ${(n => T.CHORD_TYPES[q.type].iv.map(i => n[T.mod(q.root + i)]).join(' · '))(T.chordSpelling(q.root, q.type, flats))}</p>`;
      $('#library').innerHTML = !q ? ''
        : (q.type === null ? types : [q.type]).map(t => chordCard(q.root, t, flats, colour(q.root), typeInfo(t) + favBtn(q.root, t))).join('');
      $('#library').classList.toggle('single', !!q && q.type !== null);
      return;
    }
    $('#library').classList.remove('single');

    const chips = L.mode === 'type'
      ? seg('lib-type', types.map(t => [t, typeLabel(t), T.CHORD_TYPES[t].name]), L.type)
      : L.mode === 'root' ? seg('lib-root', Array.from({ length: 12 }, (_, pc) => [pc, T.niceNote(pc, libFlats(pc))]), L.root) : '';
    const info = L.mode === 'type'
      ? `<p class="lib-info"><b>${T.CHORD_TYPES[L.type].name}</b> – ${T.CHORD_TYPES[L.type].mood}. Notes: ${T.CHORD_TYPES[L.type].iv.map(i => T.INTERVAL[i]).join(' · ')}</p>`
      : L.mode === 'root' ? `<p class="lib-info">Every chord type with <b>${T.niceNote(L.root, libFlats(L.root))}</b> as its root.</p>`
        : `<p class="lib-info">${state.fav.length ? 'The chords you marked with ★.' : 'No favourites yet – tap the ☆ on any chord to keep it here.'}</p>`;
    $('#library-controls').innerHTML = `
      <div class="lib-row">${seg('lib-mode', [['type', 'By type'], ['root', 'By note'], ['fav', `★ Favourites${state.fav.length ? ' ' + state.fav.length : ''}`]], L.mode)}</div>
      ${chips ? `<div class="lib-row chips">${chips}</div>` : ''}${info}`;
    $('#library').innerHTML = L.mode === 'type'
      ? Array.from({ length: 12 }, (_, pc) => chordCard(pc, L.type, libFlats(pc), colour(pc), favBtn(pc, L.type))).join('')
      : L.mode === 'root' ? types.map(t => chordCard(L.root, t, libFlats(L.root), null, typeInfo(t) + favBtn(L.root, t))).join('')
        : state.fav.map(k => { const [r, t] = [Number(k.split(':')[0]), k.slice(k.indexOf(':') + 1)];
          return t in T.CHORD_TYPES ? chordCard(r, t, libFlats(r), colour(r), typeInfo(t) + favBtn(r, t)) : ''; }).join('');
  }

  /* ---------------- display: theme and left-handed ---------------- */
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)');
  const isLight = () => state.theme === 'light' || (state.theme === 'auto' && prefersLight.matches);
  function applyDisplay() {
    const root = document.documentElement, light = isLight();
    root.dataset.theme = light ? 'light' : 'dark';
    root.classList.toggle('lefty', !!state.lefty);
    $('#theme-color').content = light ? '#fff8f4' : '#18130e';
    // In the Android app the status bar icons must turn dark on a light page (ThemePlugin.java)
    const cap = globalThis.Capacitor;
    if (cap?.isNativePlatform?.() && (cap.PluginHeaders || []).some(h => h.name === 'Theme')) {
      cap.nativePromise('Theme', 'set', { light }).catch(() => {});
    }
  }
  prefersLight.addEventListener('change', applyDisplay);

  function renderDisplaySettings() {
    $('#display-setting').innerHTML = `
      <div class="setting-text"><b>Theme</b><small>Light is easier to read in daylight</small></div>
      ${seg('theme', [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Like the phone']], state.theme)}
      <label class="check"><input type="checkbox" id="lefty"${state.lefty ? ' checked' : ''}><span>Left-handed
        <small>mirrors the chord diagrams and the fretboard</small></span></label>`;
  }

  /* ---------------- render: circle of fifths ---------------- */
  const ORDER = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
  const SIG = ['no ♯/♭', '1♯', '2♯', '3♯', '4♯', '5♯', '6♯', '5♭', '4♭', '3♭', '2♭', '1♭'];

  function renderCircle() {
    const minor = state.circleMinor;
    const majPc = minor ? T.mod(state.key + 3) : state.key;
    const ti = ORDER.indexOf(majPc);
    const C = 220, R1 = 205, R2 = 145, R3 = 92;
    const P = (r, a) => [(C + r * Math.cos(a)).toFixed(2), (C + r * Math.sin(a)).toFixed(2)];
    const arc = (ro, ri, i) => {
      const a0 = (i * 30 - 105) * Math.PI / 180, a1 = (i * 30 - 75) * Math.PI / 180;
      const [x0, y0] = P(ro, a0), [x1, y1] = P(ro, a1), [x2, y2] = P(ri, a1), [x3, y3] = P(ri, a0);
      return `M${x0},${y0} A${ro},${ro} 0 0 1 ${x1},${y1} L${x2},${y2} A${ri},${ri} 0 0 0 ${x3},${y3} Z`;
    };
    const outerRoles = minor ? { '-1': '♭VI', 0: '♭III', 1: '♭VII' } : { '-1': 'IV', 0: 'I', 1: 'V' };
    const innerRoles = minor ? { '-1': 'iv', 0: 'i', 1: 'v' } : { '-1': 'ii', 0: 'vi', 1: 'iii' };
    let s = `<svg viewBox="0 0 440 440" class="circle-svg" role="img" aria-label="Circle of fifths">`;
    ORDER.forEach((pc, i) => {
      const off = ((i - ti + 18) % 12) - 6;
      const fam = Math.abs(off) <= 1;
      const am = (i * 30 - 90) * Math.PI / 180;
      const mpc = T.mod(pc + 9);
      const oc = fam ? T.DEGREE_COLOR[T.mod(pc - state.key)] : '';
      const ic = fam ? T.DEGREE_COLOR[T.mod(mpc - state.key)] : '';
      const [ox, oy] = P((R1 + R2) / 2, am), [ix, iy] = P((R2 + R3) / 2, am), [sx, sy] = P(R1 - 9, am);
      s += `<g class="cseg outer${fam ? ' fam' : ''}${!minor && off === 0 ? ' tonic' : ''}" data-act="circle" data-v="maj:${pc}" style="--c:${oc}">
        <path d="${arc(R1, R2, i)}"/><title>${T.niceNote(pc, T.useFlats(pc, false))} major (${SIG[i]})</title>
        <text x="${ox}" y="${+oy + (fam ? -1 : 7)}" class="seg-name" text-anchor="middle">${T.niceNote(pc, T.useFlats(pc, false))}</text>
        ${fam ? `<text x="${ox}" y="${+oy + 18}" class="seg-role" text-anchor="middle">${outerRoles[off]}</text>` : `<text x="${sx}" y="${+sy + 3}" class="seg-sig" text-anchor="middle">${SIG[i]}</text>`}</g>`;
      s += `<g class="cseg inner${fam ? ' fam' : ''}${minor && off === 0 ? ' tonic' : ''}" data-act="circle" data-v="min:${mpc}" style="--c:${ic}">
        <path d="${arc(R2, R3, i)}"/><title>${T.niceNote(mpc, T.useFlats(mpc, true))} minor</title>
        <text x="${ix}" y="${+iy + (fam ? -3 : 6)}" class="seg-name small" text-anchor="middle">${T.niceNote(mpc, T.useFlats(mpc, true))}m</text>
        ${fam ? `<text x="${ix}" y="${+iy + 13.5}" class="seg-role" text-anchor="middle">${innerRoles[off]}</text>` : ''}</g>`;
    });
    const flats = T.useFlats(state.key, minor);
    s += `<circle cx="${C}" cy="${C}" r="${R3 - 5}" class="circle-center"/>
      <text x="${C}" y="${C}" class="center-key" text-anchor="middle">${T.niceNote(state.key, flats)}${minor ? 'm' : ''}</text>
      <text x="${C}" y="${C + 24}" class="center-sub" text-anchor="middle">${minor ? 'minor key' : 'major key'}</text>
      <text x="${C}" y="${C + 43}" class="center-sub dim" text-anchor="middle">click any slice</text></svg>`;
    $('#circle').innerHTML = s + `
      <ul class="circle-help">
        <li>Clockwise = 5 notes up each step (C → G → D …). That’s why it’s called “of fifths”.</li>
        <li>Each key and its two neighbours, outer + inner ring, make the 6 main chords of that key.</li>
        <li>Inner minor key = the “sad twin” of the major key next to it (same notes!).</li>
      </ul>`;
  }

  function famCard(f, minor) {
    const p = T.parseRoman(f.r);
    const root = T.mod(state.key + p.deg);
    const flats = T.useFlats(state.key, minor);
    const v = voicingFor(root, p.type);
    return `<div class="fam" style="--c:${T.DEGREE_COLOR[p.deg]}">
      <span class="fam-roman">${T.prettyRoman(f.r)}</span><b class="fam-name">${T.chordName(root, p.type, flats)}</b>
      ${Chords.diagram(v, root)}
      <small>${f.mood}</small>
      <button class="fam-add" data-act="add" data-v="${f.r}">+ add</button></div>`;
  }

  function renderFamily() {
    const minor = state.circleMinor;
    const kn = T.niceNote(state.key, T.useFlats(state.key, minor)) + (minor ? ' minor' : ' major');
    $('#family').innerHTML = `
      <div class="panel-head"><h2>Chord family of ${kn}</h2></div>
      <p class="muted">These 7 chords belong together – any order sounds OK. <b>+ add</b> puts a chord into your own progression below.</p>
      <div class="fam-grid">${(minor ? T.FAMILY.minor : T.FAMILY.major).map(f => famCard(f, minor)).join('')}</div>
      <h3>Spicy extras <small class="muted">“borrowed” chords that also work</small></h3>
      <div class="fam-grid">${(minor ? T.FAMILY.minorExtra : T.FAMILY.majorExtra).map(f => famCard(f, minor)).join('')}</div>`;
  }

  function renderBuilder() {
    const t = state.custom.tokens, flats = T.useFlats(state.key, state.custom.minor);
    const chips = t.map((r, i) => {
      const p = T.parseRoman(r), root = T.mod(state.key + p.deg);
      return `<div class="b-chip" style="--c:${T.DEGREE_COLOR[p.deg]}"><b>${T.chordName(root, p.type, flats)}</b><small>${T.prettyRoman(r)}</small>
        <button data-act="remove" data-v="${i}" aria-label="Remove chord">×</button></div>`;
    }).join('');
    $('#builder').innerHTML = `
      <div class="panel-head"><h2>Build your own progression <small>${t.length ? t.length + ' bars · 1 bar per chord' : ''}</small></h2>
        ${t.length ? `<div class="btn-row"><button class="btn primary" data-act="jam-custom">Open in Jam →</button><button class="btn" data-act="clear">Clear</button></div>` : ''}</div>
      <div class="b-chips">${chips || '<p class="muted">Empty – add chords from the family above, or start from a famous progression:</p>'}</div>
      <h3>Famous progressions <small class="muted">click to load, works in any key</small></h3>
      <div class="famous">${T.FAMOUS.map((f, i) => `<button class="famous-btn" data-act="famous" data-v="${i}"><b>${f.name}</b><small>${f.note}</small></button>`).join('')}</div>
      ${savedHTML()}`;
  }

  /* ---------------- render: chord map (Tonnetz) ---------------- */
  const tzFlats = () => T.useFlats(state.key, state.circleMinor);
  const tzName = c => T.chordName(c.root, c.type, tzFlats());
  const tzHome = () => ({ root: state.key, type: state.circleMinor ? 'm' : '' });
  const tzSel = () => (state.explore.sel ? Explore.fromId(state.explore.sel) : tzHome());
  const tzColor = c => (Explore.inKey(c, state.key, state.circleMinor) ? T.DEGREE_COLOR[T.mod(c.root - state.key)] : '');
  /** The chords of my progression as they sit on the map (null for chords that have no triangle). */
  const tzPath = () => state.custom.tokens.map(r => { const p = T.parseRoman(r); return Explore.asTriad(state.key + p.deg, p.type); });

  /** "C, E stay · G → A (2 frets up)" */
  function vlText(a, b) {
    const n = pc => T.niceNote(pc, tzFlats());
    const { stay, moves } = Explore.voiceLead(a, b);
    const parts = [];
    if (stay.length) parts.push(`<b>${stay.map(n).join(', ')}</b> stay${stay.length === 1 ? 's' : ''}`);
    moves.forEach(m => parts.push(`${n(m.from)} → ${n(m.to)} <small>(${Math.abs(m.by)} fret${Math.abs(m.by) === 1 ? '' : 's'} ${m.by > 0 ? 'up' : 'down'})</small>`));
    return parts.join(' · ');
  }

  // A smaller map on phones, so each triangle is big enough to tap
  const tzNarrow = matchMedia('(max-width: 640px)');
  tzNarrow.addEventListener('change', () => renderTzMap());

  function renderTzMap() {
    const flats = tzFlats();
    $('#tz-map').innerHTML = Explore.svg({
      key: state.key, sel: tzSel(), path: tzPath(), color: tzColor, cols: tzNarrow.matches ? 6 : 9, rows: 5,
      name: pc => T.niceNote(pc, flats), chordName: tzName,
    }) + `
      <div class="legend tz-legend">
        <span><i class="tz-sw key"></i>in the key of ${T.niceNote(state.key, flats)}${state.circleMinor ? ' minor' : ' major'}</span>
        <span><i class="tz-sw sel"></i>picked chord</span>
        <span><i class="tz-sw near"></i>its neighbours – one note moves</span>
        <span><i class="tz-sw route"></i>your progression</span>
      </div>
      <ul class="circle-help tz-help">
        <li>Tap a triangle to pick it, then try its neighbours. Walk a path of 4 chords and you have a progression.</li>
        <li>Left / right = the root moves 5 notes, like on the circle of fifths. That’s the strong “pull home” move.</li>
        <li>The map repeats: the same chord shows up in several places – they’re all the same chord.</li>
      </ul>`;
  }

  function renderTzChord() {
    const c = tzSel(), inKey = Explore.inKey(c, state.key, state.circleMinor);
    const r = Explore.roman(c, state.key), deg = T.mod(c.root - state.key);
    const isHome = Explore.same(c, tzHome());
    const notes = Explore.triad(c).map(pc => `<span class="note-chip">${T.niceNote(pc, tzFlats())}</span>`).join('');
    $('#tz-chord').innerHTML = `
      <div class="tz-now" style="--c:${T.DEGREE_COLOR[deg]}">
        <div class="now-chord">${tzName(c)}</div>
        <div class="now-role"><b>${T.prettyRoman(r)}</b> · ${inKey ? T.ROLE[deg] : 'outside the key – a “borrowed” colour'}</div>
        <div class="now-mood">${T.CHORD_TYPES[c.type].name} – ${T.CHORD_TYPES[c.type].mood.toLowerCase()}</div>
        <div class="now-diagram">${Chords.diagram(voicingFor(c.root, c.type), c.root)}</div>
        <div class="cd-foot big">${voiceNav(c.root, c.type)}</div>
        <div class="note-chips">${notes}</div>
        <div class="btn-row">
          <button class="btn primary" data-act="tz-add" data-v="${Explore.id(c)}">+ Add to my progression</button>
          ${isHome ? '' : `<button class="btn" data-act="tz-home" data-v="${Explore.id(c)}" title="Use this chord as the key">Make it home</button>`}
        </div>
      </div>`;
  }

  function renderTzNext() {
    const c = tzSel();
    const all = Explore.suggest(c, state.key, state.circleMinor);
    const card = x => {
      const deg = T.mod(x.root - state.key), r = Explore.roman(x, state.key);
      return `<div class="fam tz-card${x.inKey ? '' : ' out'}" style="--c:${T.DEGREE_COLOR[deg]}">
        <span class="fam-roman">${T.prettyRoman(r)}${x.inKey ? '' : ' <i>borrowed</i>'}</span>
        <button class="tz-go" data-act="tz" data-v="${Explore.id(x)}" title="Go to this chord"><b class="fam-name">${tzName(x)}</b></button>
        ${Chords.diagram(voicingFor(x.root, x.type), x.root)}
        <b class="tz-label">${x.label}</b>
        <small>${x.why}</small>
        <small class="tz-vl">${vlText(Explore.triad(c), Explore.triad(x))}</small>
        <button class="fam-add" data-act="tz-add" data-v="${Explore.id(x)}">+ add</button></div>`;
    };
    const group = (tag, title, sub) => {
      const xs = all.filter(x => x.tag === tag);
      return xs.length ? `<h3>${title} <small class="muted">${sub}</small></h3><div class="fam-grid">${xs.map(card).join('')}</div>` : '';
    };
    $('#tz-next').innerHTML = `
      <div class="panel-head"><h2>What could come after ${tzName(c)}?</h2></div>
      <p class="muted">Tap a chord name to walk there on the map, <b>+ add</b> to put it into your progression.</p>
      ${group('smooth', 'Smoothest', 'the 3 neighbours on the map – 2 notes stay, 1 moves')}
      ${group('pull', 'Strongest pull', 'the root jumps by 5 notes')}
      ${group('key', 'Also in the key', 'the rest of the family')}`;
  }

  function renderTzBuilder() {
    const t = state.custom.tokens, flats = T.useFlats(state.key, state.custom.minor);
    const path = tzPath();
    const chips = t.map((r, i) => {
      const p = T.parseRoman(r), root = T.mod(state.key + p.deg);
      const vl = i && path[i - 1] && path[i] ? `<div class="tz-link" title="What stays, what moves">${vlText(Explore.triad(path[i - 1]), Explore.triad(path[i]))}</div>` : '';
      return `${vl}<div class="b-chip" style="--c:${T.DEGREE_COLOR[p.deg]}"><b>${T.chordName(root, p.type, flats)}</b><small>${i + 1} · ${T.prettyRoman(r)}</small>
        <button data-act="remove" data-v="${i}" aria-label="Remove chord">×</button></div>`;
    }).join('');
    $('#tz-builder').innerHTML = `
      <div class="panel-head"><h2>My progression <small>${t.length ? t.length + ' bars · 1 bar per chord' : ''}</small></h2>
        <div class="btn-row">
          <button class="btn" data-act="tz-walk" title="A random walk over the map, starting at home">🎲 Surprise me</button>
          ${t.length ? `<button class="btn" data-act="clear">Clear</button><button class="btn primary" data-act="jam-custom">Open in Jam →</button>` : ''}
        </div></div>
      <div class="b-chips tz-chips">${chips || '<p class="muted">Empty – add chords from the map, or let “Surprise me” walk a path for you. Same progression as on the Circle of Fifths page.</p>'}</div>
      ${savedHTML()}`;
  }

  function renderExplore() { renderTzMap(); renderTzChord(); renderTzNext(); renderTzBuilder(); }

  /** Move a progression token to a new key so it still names the same chord. */
  function rebase(tok, oldKey, newKey) {
    const m = tok.match(/^([b#]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/);
    const deg = T.mod(T.parseRoman(tok).deg + oldKey - newKey);
    const base = Explore.roman({ root: deg, type: '' }, 0);
    return (m[2] === m[2].toLowerCase() ? base.toLowerCase() : base) + m[3];
  }

  /* ---------------- render: learn ---------------- */
  function renderLearn() {
    $$('[data-chords]').forEach(el => {
      el.innerHTML = el.dataset.chords.split(',').map(item => {
        const [r, t = ''] = item.split(':');
        return chordCard(Number(r), t, libFlats(Number(r)), null, `<div class="cd-mood">${T.CHORD_TYPES[t].mood}</div>`);
      }).join('');
    });
    $$('[data-scale]').forEach(el => {
      const [k, s] = el.dataset.scale.split(':');
      el.innerHTML = `<div class="fb-wrap">${Fretboard.render({ key: Number(k), scaleId: s, flats: false, frets: 15,
        mode: 'scale', labels: 'names', box: 1, chord: null })}</div>`;
    });
  }

  /** Re-render everything that depends on the selected chord. */
  function renderSelection() {
    renderNow();
    $$('.bar-chord').forEach(el => el.classList.toggle('on', Number(el.dataset.v) === selIdx()));
    renderFB();
    $('#tab-prog').innerHTML = state.tabMode === 'pick' ? progPickTab() : progTab();
    renderPickTab();
  }

  function renderAll() {
    renderNav();
    renderGenres(); renderSettings(); renderNow(); renderProgression(); renderFB(); renderRhythm(); renderCapo(); renderPicking(); renderLead();
    renderTabsView();
    renderLibrary();
    renderCircle(); renderFamily(); renderBuilder();
    renderExplore();
    renderLearn();
    renderPractice();
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const a = el.dataset.act, v = el.dataset.v;
    switch (a) {
      case 'view': go(v); break;
      case 'nav': go(v === 'learn' ? state.learnPage : v); break;
      case 'back': history.back(); break;
      case 'genre': setGenre(v); break;
      case 'goto-genre': go('jam'); setGenre(v); break;
      case 'key': state.key = Number(v); state.circleMinor = R.minor; refresh(); break;
      case 'chord': selectChord(Number(v)); break;
      case 'step': selectChord(selIdx() + Number(v)); break;
      case 'voice': {
        const [r, t, d] = v.split(':'), k = r + ':' + t, n = voicingList(Number(r), t).length;
        state.voicing[k] = T.mod((state.voicing[k] || 0) + Number(d), n);
        refresh();
        break;
      }
      case 'pick': state.pick = v === T.GENRE_PICK[genre().id] ? '' : v; renderPicking(); renderTabsView(); save(); break;
      case 'tab-mode': state.tabMode = v; renderTabsView(); save(); break;
      case 'fb-mode': state.fb.mode = v; renderFB(); save(); break;
      case 'fb-labels': state.fb.labels = v; renderFB(); save(); break;
      case 'jam-tab': setJamTab(v); break;
      case 'jam-setup': el.setAttribute('aria-expanded', String($('#view-jam').classList.toggle('setup-open'))); break;
      case 'fb-box': if (el.closest('#lead')) setJamTab('fretboard'); state.fb.box = Number(v); renderFB(); renderTabsView(); save(); break;
      case 'fb-frets': state.fb.frets = Number(v); renderFB(); save(); break;
      case 'lib-mode': state.lib.mode = v; renderLibrary(); save(); break;
      case 'fav': {
        const i = state.fav.indexOf(v);
        if (i < 0) state.fav.push(v); else state.fav.splice(i, 1);
        renderLibrary();
        save();
        break;
      }
      case 'theme': state.theme = v; applyDisplay(); renderDisplaySettings(); save(); break;
      case 'lib-type': state.lib.type = v; renderLibrary(); save(); break;
      case 'lib-root': state.lib.root = Number(v); renderLibrary(); save(); break;
      case 'circle': {
        const [m, pc] = v.split(':');
        state.key = Number(pc); state.circleMinor = m === 'min';
        refresh();
        break;
      }
      case 'add':
        if (state.custom.tokens.length >= 16) break;
        if (!state.custom.tokens.length) state.custom.minor = state.circleMinor;
        state.custom.tokens.push(v);
        refresh();
        break;
      case 'remove':
        state.custom.tokens.splice(Number(v), 1);
        if (!state.custom.tokens.length && state.progIndex === 'custom') state.progIndex = 0;
        refresh();
        break;
      case 'clear':
        state.custom.tokens = [];
        if (state.progIndex === 'custom') state.progIndex = 0;
        refresh();
        break;
      case 'famous': {
        const f = T.FAMOUS[Number(v)];
        state.custom = { tokens: f.p.split(' '), minor: !!f.minor };
        state.circleMinor = !!f.minor;
        refresh();
        break;
      }
      case 'tz': state.explore.sel = v; renderExplore(); save(); break;
      case 'tz-add': {
        if (state.custom.tokens.length >= 16) break;
        if (!state.custom.tokens.length) state.custom.minor = state.circleMinor;
        state.custom.tokens.push(Explore.roman(Explore.fromId(v), state.key));
        state.explore.sel = v; // keep walking from the chord just added
        refresh();
        break;
      }
      case 'tz-home': {
        const c = Explore.fromId(v);
        state.custom.tokens = state.custom.tokens.map(tok => rebase(tok, state.key, c.root));
        if (state.custom.tokens.length) state.custom.minor = c.type === 'm';
        state.key = c.root; state.circleMinor = c.type === 'm'; state.explore.sel = '';
        refresh();
        break;
      }
      case 'tz-walk': {
        const w = Explore.walk(state.key, state.circleMinor);
        state.custom = { tokens: w.map(c => Explore.roman(c, state.key)), minor: state.circleMinor };
        state.explore.sel = Explore.id(w[w.length - 1]);
        refresh();
        break;
      }
      case 'saved-add':
        if (state.custom.tokens.length && savedIndex() < 0 && state.saved.length < MAX_SAVED) state.saved.push(currentProg());
        refresh();
        break;
      case 'saved-open':
        if (loadSaved(Number(v))) { go('jam'); onProgChange(); }
        break;
      case 'saved-del':
        if (window.confirm(`Delete “${progName(state.saved[Number(v)])}” from your saved progressions?`)) {
          state.saved.splice(Number(v), 1);
          refresh();
        }
        break;
      case 'beat': setBeat(!beatAt); break;
      case 'beat-bpm':
        state.tempo[state.genreId] = Beat.clamp(bpm() + Number(v));
        if (beatAt) beatAt = performance.now(); // start the bar again at the new speed
        paintBeatCtl();
        renderProgression();
        save();
        break;
      case 'jam-custom':
        state.progIndex = 'custom';
        go('jam');
        onProgChange();
        break;
      case 'ui-scale-reset': setScale(100); break;
      case 'play-along': Play.load(playData(), selIdx()); go('play'); break;
      case 'coach': Coach.load(coachData()); go('coach'); break;
      case 'drill': Drill.load(drillData()); go('drill'); break;
      default: break;
    }
  });

  document.addEventListener('change', e => {
    const id = e.target.id;
    if (id === 'progSel') {
      const val = e.target.value;
      if (val.startsWith('saved:')) { if (!loadSaved(Number(val.slice(6)))) { renderSettings(); return; } }
      else state.progIndex = val === 'custom' ? 'custom' : Number(val);
      onProgChange();
    }
    else if (id === 'scaleSel') { state.scaleId = e.target.value; clampBox(); refresh(); }
    else if (id === 'easy') { state.easy = e.target.checked; refresh(); }
    else if (id === 'lefty') { state.lefty = e.target.checked; applyDisplay(); save(); }
  });

  /* ---------------- page size slider ---------------- */
  // Every size on the page is in rem, so changing the root font size scales all of it.
  function setScale(pct) {
    state.uiScale = Math.min(160, Math.max(60, Math.round(pct)));
    document.documentElement.style.setProperty('--ui-scale', state.uiScale / 100);
    const slider = $('#ui-scale');
    if (slider) slider.value = state.uiScale;
    $('#ui-scale-val').textContent = state.uiScale + '%';
    save();
  }
  document.addEventListener('input', e => {
    if (e.target.id === 'ui-scale') setScale(Number(e.target.value));
    else if (e.target.id === 'lib-q') { libQuery = e.target.value; renderLibrary(); }
  });

  document.addEventListener('keydown', e => {
    if (state.view !== 'jam' || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); selectChord(selIdx() + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); selectChord(selIdx() - 1); }
  });

  /* ---------------- keep the screen on ---------------- */
  // Both hands are on the guitar, so the screen must not dim while the page is open.
  // The Android app does this natively (MainActivity); in a browser the Screen Wake
  // Lock API does it. The browser drops the lock whenever the page is hidden, so it
  // is asked for again each time the page comes back.
  let wakeLock = null, wakeAsking = false;
  async function keepAwake() {
    if (wakeAsking || !('wakeLock' in navigator) || document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
    wakeAsking = true; // one request at a time: a tap while the first is still open must not ask again
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* not allowed here – the screen may dim */ }
    wakeAsking = false;
  }
  document.addEventListener('visibilitychange', keepAwake);
  // Some browsers only grant it after the first tap
  document.addEventListener('pointerdown', keepAwake, { passive: true });

  /* ---------------- go ---------------- */
  if (state.progIndex === 'custom' && !state.custom.tokens.length) state.progIndex = 0;
  keepAwake();
  $('#app-version').textContent = VERSION;
  // The play-along moves through the progression: keep the Jam page on the same chord
  Play.init({ onMove: ci => { state.sel = ci; renderSelection(); save(); } });
  Drill.init();
  Routine.init({ open: openStep, done: () => go('practice') });
  Notes.init();
  Coach.init({ onStep: d => { selectChord(selIdx() + d); Coach.load(coachData()); } });
  // The coach's voice: find out whether Gemini Nano is on this phone, and load it early
  Teacher.initSettings($('#voice-setting'));
  Teacher.refresh().then(() => Teacher.warmup());
  // The "how to read this" boxes: folded away on a phone, always open on wide screens
  const phone = window.matchMedia('(max-width: 599px)');
  const foldIntros = () => $$('details.intro').forEach(d => { d.open = !phone.matches; });
  phone.addEventListener('change', foldIntros);
  foldIntros();
  applyDisplay();
  renderDisplaySettings();
  initHistory();
  setScale(state.uiScale);
  refresh();
  onScroll();
})();
