'use strict';
/* =====================================================================
   Explore – a map for finding chord progressions (the "Tonnetz").

   Every dot is a note. Going right = 5 notes up (a fifth, like on the
   circle of fifths), going up-right = 4 notes up (a major third), going
   up-left = 3 notes down (a minor third). Each little triangle is a chord
   made of its three corner notes: triangles pointing up are major, the
   ones pointing down are minor. Triangles that share an edge share two
   notes, so moving between them is the smoothest change there is.

   A chord here is { root, type } with type '' (major) or 'm' (minor),
   roots as pitch classes 0..11 like in theory.js.
   ===================================================================== */
const Explore = (() => {
  const mod = (n, m = 12) => ((n % m) + m) % m;
  const H = Math.sqrt(3) / 2;

  const triad = c => (c.type === 'm' ? [0, 3, 7] : [0, 4, 7]).map(i => mod(c.root + i));
  const same = (a, b) => a.root === b.root && a.type === b.type;
  const id = c => c.root + ':' + c.type;
  const fromId = s => { const [r, t = ''] = String(s).split(':'); return { root: mod(Number(r)), type: t === 'm' ? 'm' : '' }; };

  /** Major / minor triad to stand in for any chord type, or null (dim, sus, power chords …). */
  const MAJORISH = ['', '7', 'maj7', '6', 'add9', '9', '13'], MINORISH = ['m', 'm7', 'm6', 'm9'];
  function asTriad(root, type) {
    if (MAJORISH.includes(type)) return { root: mod(root), type: '' };
    if (MINORISH.includes(type)) return { root: mod(root), type: 'm' };
    return null;
  }

  /* ---------- the three neighbours: one note moves, two stay ---------- */
  // Named after what you hear, not the textbook letters (P, R, L).
  function neighbours(c) {
    const r = c.root;
    return c.type === ''
      ? [
          { root: r, type: 'm', move: 'flip', label: 'Same root, sad', why: 'The middle note drops 1 fret – happy turns sad.' },
          { root: mod(r + 9), type: 'm', move: 'twin', label: 'Its sad twin', why: 'Top note goes up 2 frets – the minor chord that shares most notes.' },
          { root: mod(r + 4), type: 'm', move: 'slide', label: 'Slide up', why: 'The root drops 1 fret – a dreamy, floating change.' },
        ]
      : [
          { root: r, type: '', move: 'flip', label: 'Same root, happy', why: 'The middle note goes up 1 fret – sad turns happy.' },
          { root: mod(r + 3), type: '', move: 'twin', label: 'Its happy twin', why: 'The bottom note drops 2 frets – the major chord that shares most notes.' },
          { root: mod(r + 8), type: '', move: 'slide', label: 'Slide down', why: 'The top note goes up 1 fret – a warm, cinematic change.' },
        ];
  }

  /* ---------- the chords of a key that sit on the map ---------- */
  // vii° / ii° are left out: they are not major or minor, so they have no triangle.
  const MAJOR_KEY = [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [9, 'm']];
  const MINOR_KEY = [[0, 'm'], [3, ''], [5, 'm'], [7, 'm'], [8, ''], [10, '']];
  const keyChords = (key, minor) => (minor ? MINOR_KEY : MAJOR_KEY).map(([d, t]) => ({ root: mod(key + d), type: t }));
  const inKey = (c, key, minor) => keyChords(key, minor).some(k => same(k, c));

  /** Roman numeral for any major/minor chord, as theory.js parses it. */
  const ROMAN = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
  function roman(c, key) {
    const r = ROMAN[mod(c.root - key)];
    return c.type === 'm' ? r.toLowerCase() : r;
  }

  /* ---------- what stays and what moves between two chords ---------- */
  /**
   * Pairs every note of `a` with a note of `b` so that the fingers move as
   * little as possible. Returns { stay: [pc], moves: [{ from, to, by }] },
   * `by` in frets (semitones), negative = down.
   */
  function voiceLead(aPcs, bPcs) {
    const A = [...new Set(aPcs)], B = [...new Set(bPcs)];
    const stay = A.filter(p => B.includes(p));
    const restA = A.filter(p => !stay.includes(p)), restB = B.filter(p => !stay.includes(p));
    const step = (x, y) => { const d = mod(y - x); return d > 6 ? d - 12 : d; };
    let best = null;
    // Try every way of pairing the leftover notes (at most 4 of them – tiny search)
    const perms = arr => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map(p => [x, ...p])));
    for (const p of perms(restB)) {
      const moves = restA.map((from, i) => (p[i] === undefined ? null : { from, to: p[i], by: step(from, p[i]) })).filter(Boolean);
      const cost = moves.reduce((s, m) => s + Math.abs(m.by), 0);
      if (!best || cost < best.cost) best = { moves, cost };
    }
    return { stay, moves: best ? best.moves : [] };
  }

  /* ---------- ideas for the next chord ---------- */
  function suggest(c, key, minor) {
    const out = [];
    const push = (x, tag, label, why) => {
      if (same(x, c) || out.some(o => same(o, x))) return;
      out.push({ ...x, tag, label, why, inKey: inKey(x, key, minor) });
    };
    neighbours(c).forEach(n => push(n, 'smooth', n.label, n.why));
    // The root moving by a fifth – the strongest move in music (V → I).
    // Take the chord of the key on that root when there is one, otherwise major.
    const onRoot = r => keyChords(key, minor).find(k => k.root === r) || { root: r, type: '' };
    push(onRoot(mod(c.root + 5)), 'pull', 'Fall home', 'The root jumps 5 notes up – the strongest pull there is, like V → I.');
    push(onRoot(mod(c.root + 7)), 'pull', 'Lift up', 'The root jumps 5 notes down – opens things up, like I → V.');
    // Everything else in the key, least movement first
    keyChords(key, minor)
      .map(k => ({ k, n: voiceLead(triad(c), triad(k)).stay.length }))
      .sort((a, b) => b.n - a.n)
      .forEach(({ k, n }) => push(k, 'key', n ? `Shares ${n} note${n > 1 ? 's' : ''}` : 'Fresh start', n ? 'Also in the key.' : 'Also in the key – no notes in common, a clear change.'));
    return out;
  }

  /* ---------- a random walk: a progression nobody planned ---------- */
  function walk(key, minor, len = 4, rnd = Math.random) {
    const home = { root: key, type: minor ? 'm' : '' };
    const path = [home];
    while (path.length < len) {
      const cur = path[path.length - 1];
      const opts = suggest(cur, key, minor).filter(o => o.tag !== 'key' && !path.some(p => same(p, o)));
      // Mostly stay in the key, sometimes step outside for colour
      const weighted = opts.flatMap(o => Array(o.inKey ? 4 : 1).fill(o));
      if (!weighted.length) break;
      const n = weighted[Math.floor(rnd() * weighted.length)];
      path.push({ root: n.root, type: n.type });
    }
    return path;
  }

  /* ---------- the map itself ---------- */
  /**
   * Dots: grid position (i fifths right, j thirds up) → note and x/y on the page (1 = dot spacing).
   * With 5 columns and 5 rows or more, every major and minor chord is on the map.
   */
  function grid(key, COLS = 9, ROWS = 5) {
    const nodes = [];
    const mid = Math.floor(ROWS / 2), cmid = Math.floor(COLS / 2);
    for (let r = 0; r < ROWS; r++) {
      const j = r - mid;
      for (let c = 0; c < COLS; c++) {
        const i = c - cmid - Math.floor(j / 2);
        nodes.push({ i, j, pc: mod(key + 7 * i + 4 * j), x: i + j / 2, y: -j * H });
      }
    }
    const at = new Map(nodes.map(n => [n.i + ',' + n.j, n]));
    const get = (i, j) => at.get(i + ',' + j);
    const tris = [];
    for (const n of nodes) {
      const a = get(n.i + 1, n.j), b = get(n.i, n.j + 1), d = get(n.i + 1, n.j + 1);
      if (a && b) tris.push({ root: n.pc, type: '', pts: [n, a, b] });
      if (a && b && d) tris.push({ root: b.pc, type: 'm', pts: [a, b, d] });
    }
    tris.forEach(t => {
      t.cx = (t.pts[0].x + t.pts[1].x + t.pts[2].x) / 3;
      t.cy = (t.pts[0].y + t.pts[1].y + t.pts[2].y) / 3;
    });
    return { nodes, tris };
  }

  /** Where a progression goes on the map: each chord at the copy nearest to the one before. */
  function route(chords, tris) {
    const out = [];
    let prev = { cx: 0, cy: 0 };
    for (const c of chords) {
      if (!c) { out.push(null); continue; }
      const cands = tris.filter(t => same(t, c));
      if (!cands.length) { out.push(null); continue; }
      const t = cands.reduce((b, x) => (Math.hypot(x.cx - prev.cx, x.cy - prev.cy) < Math.hypot(b.cx - prev.cx, b.cy - prev.cy) ? x : b));
      out.push(t);
      prev = t;
    }
    return out;
  }

  /**
   * The map as SVG.
   * opts: key, sel (chord or null), path ([chord|null]), color(c) → css colour or '',
   * name(pc), chordName(c), cols / rows (optional map size)
   */
  function svg(o) {
    const U = 66, PAD = 30;
    const { nodes, tris } = grid(o.key, o.cols, o.rows);
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    const W = (Math.max(...xs) - x0) * U + 2 * PAD, Hh = (Math.max(...ys) - y0) * U + 2 * PAD;
    const X = x => ((x - x0) * U + PAD).toFixed(1), Y = y => ((y - y0) * U + PAD).toFixed(1);
    const note = pc => o.name(pc);
    const near = o.sel ? neighbours(o.sel) : [];
    const selPcs = o.sel ? triad(o.sel) : [];

    let s = `<svg viewBox="0 0 ${W.toFixed(0)} ${Hh.toFixed(0)}" class="tz-svg" role="img" aria-label="Chord map (Tonnetz)">`;
    for (const t of tris) {
      const col = o.color(t);
      const isSel = o.sel && same(t, o.sel), isNear = near.some(n => same(n, t));
      const cls = ['tz-tri', t.type === 'm' ? 'min' : 'maj', col ? 'key' : '', isSel ? 'sel' : '', isNear ? 'near' : ''].filter(Boolean).join(' ');
      const pts = t.pts.map(p => `${X(p.x)},${Y(p.y)}`).join(' ');
      s += `<g class="${cls}" data-act="tz" data-v="${id(t)}"${col ? ` style="--c:${col}"` : ''}>
        <polygon points="${pts}"/><title>${o.chordName(t)}</title></g>`;
    }
    // Outlines on top, so the next triangle doesn't paint over them
    for (const t of tris) {
      const isSel = o.sel && same(t, o.sel), isNear = near.some(n => same(n, t));
      if (isSel || isNear) s += `<polygon class="tz-edge${isSel ? ' sel' : ' near'}" points="${t.pts.map(p => `${X(p.x)},${Y(p.y)}`).join(' ')}"/>`;
    }
    // The route of the progression, numbered.
    // Numbers sit near the tip of the triangle: clear of the chord name and of the next step
    const r = route(o.path || [], tris).filter(Boolean).map(t => ({ x: X(t.cx), y: (+Y(t.cy) + (t.type === 'm' ? 20 : -20)).toFixed(1) }));
    if (r.length > 1) s += `<polyline class="tz-route" points="${r.map(p => `${p.x},${p.y}`).join(' ')}"/>`;
    r.forEach((p, k) => {
      s += `<g class="tz-step"><circle cx="${p.x}" cy="${p.y}" r="7.5"/>
        <text x="${p.x}" y="${(+p.y + 3.6).toFixed(1)}" text-anchor="middle">${k + 1}</text></g>`;
    });
    // Chord names on top of the route, so the line never hides them
    for (const t of tris) {
      const cls = ['tz-name', o.color(t) ? 'key' : '', o.sel && same(t, o.sel) ? 'sel' : '', near.some(n => same(n, t)) ? 'near' : ''].filter(Boolean).join(' ');
      s += `<text class="${cls}" x="${X(t.cx)}" y="${(+Y(t.cy) + 4).toFixed(1)}" text-anchor="middle">${o.chordName(t)}</text>`;
    }
    for (const n of nodes) {
      const on = selPcs.includes(n.pc), home = n.pc === o.key;
      s += `<g class="tz-dot${on ? ' on' : ''}${home ? ' home' : ''}"><circle cx="${X(n.x)}" cy="${Y(n.y)}" r="12"/>
        <text x="${X(n.x)}" y="${(+Y(n.y) + 4).toFixed(1)}" text-anchor="middle">${note(n.pc)}</text></g>`;
    }
    return s + '</svg>';
  }

  return { triad, asTriad, neighbours, keyChords, inKey, roman, voiceLead, suggest, walk, grid, route, svg, id, fromId, same };
})();
