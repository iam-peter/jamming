'use strict';
/* =====================================================================
   Chord shapes: open chords + movable shapes (E-, A- and D-shape),
   automatic finger numbers and chord-diagram drawing.
   Frets are listed low E → high e, null = don't play that string.
   ===================================================================== */
const Chords = (() => {
  const _ = null;

  // Classic open chords that are not covered by the movable shapes below
  const OPEN_SHAPES = {
    0: { '': [_, 3, 2, 0, 1, 0], '7': [_, 3, 2, 3, 1, 0], maj7: [_, 3, 2, 0, 0, 0], add9: [_, 3, 2, 0, 3, 0],
         '6': [_, 3, 2, 2, 1, 0], sus2: [_, 3, 0, 0, 1, _], sus4: [_, 3, 3, 0, 1, 1] },
    5: { maj7: [_, _, 3, 2, 1, 0] },
    7: { '': [3, 2, 0, 0, 0, 3], '7': [3, 2, 0, 0, 0, 1], maj7: [3, 2, 0, 0, 0, 2], '6': [3, 2, 0, 0, 0, 0],
         sus4: [3, 3, 0, 0, 1, 3], sus2: [3, 0, 0, 0, 3, 3] },
    11: { '7': [_, 2, 1, 2, 0, 2] },
  };

  // Movable shapes, offsets relative to the root fret on the given string
  const TEMPLATES = {
    E: { string: 0, shapes: {
      '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], '7': [0, 2, 0, 1, 0, 0], maj7: [0, 2, 1, 1, 0, 0],
      m7: [0, 2, 0, 0, 0, 0], '5': [0, 2, 2, _, _, _], sus4: [0, 2, 2, 2, 0, 0], sus2: [0, 2, 4, 4, _, _],
      '6': [0, 2, 2, 1, 2, 0], m6: [0, 2, 2, 0, 2, 0], add9: [0, 2, 2, 1, 0, 2], '9': [0, 2, 0, 1, 0, 2],
      m9: [0, 2, 0, 0, 0, 2], '13': [0, _, 0, 1, 2, _], '7sus4': [0, 2, 0, 2, 0, 0], dim: [0, 1, 2, 0, _, _],
      m7b5: [0, _, 0, 0, -1, _], dim7: [0, _, -1, 0, -1, _], aug: [0, 3, 2, 1, 1, 0] } },
    A: { string: 1, shapes: {
      '': [_, 0, 2, 2, 2, 0], m: [_, 0, 2, 2, 1, 0], '7': [_, 0, 2, 0, 2, 0], maj7: [_, 0, 2, 1, 2, 0],
      m7: [_, 0, 2, 0, 1, 0], '5': [_, 0, 2, 2, _, _], sus2: [_, 0, 2, 2, 0, 0], sus4: [_, 0, 2, 2, 3, 0],
      '6': [_, 0, 2, 2, 2, 2], m6: [_, 0, 2, 2, 1, 2], add9: [_, 0, 2, 4, 2, 0], '9': [_, 0, -1, 0, 0, 0],
      m9: [_, 0, -2, 0, 0, _], '13': [_, 0, -1, 0, 0, 2], '7sus4': [_, 0, 2, 0, 3, 0], dim: [_, 0, 1, 2, 1, _],
      m7b5: [_, 0, 1, 0, 1, _], dim7: [_, 0, 1, -1, 1, _], aug: [_, 0, -1, -2, -2, _] } },
    D: { string: 2, shapes: {
      '': [_, _, 0, 2, 3, 2], m: [_, _, 0, 2, 3, 1], '7': [_, _, 0, 2, 1, 2], maj7: [_, _, 0, 2, 2, 2],
      m7: [_, _, 0, 2, 1, 1], '5': [_, _, 0, 2, 3, _], sus2: [_, _, 0, 2, 3, 0], sus4: [_, _, 0, 2, 3, 3],
      '6': [_, _, 0, 2, 0, 2], m6: [_, _, 0, 2, 0, 1], dim: [_, _, 0, 1, 3, 1], m7b5: [_, _, 0, 1, 1, 1],
      dim7: [_, _, 0, 1, 0, 1], aug: [_, _, 0, 3, 3, 2], '7sus4': [_, _, 0, 2, 1, 3] } },
  };

  /** Work out which finger goes where (1 = index … 4 = pinky) and whether a barre is needed. */
  function fingerize(frets) {
    const fretted = [];
    frets.forEach((f, i) => { if (f != null && f > 0) fretted.push({ f, i }); });
    const fingers = frets.map(() => null);
    if (!fretted.length) return { ok: true, fingers, barre: null };
    const fs = fretted.map(o => o.f);
    const minF = Math.min(...fs), maxF = Math.max(...fs);
    if (maxF - minF > 4) return { ok: false };
    if (fretted.length <= 4) {
      fretted.slice().sort((a, b) => a.f - b.f || a.i - b.i).forEach((o, k) => { fingers[o.i] = k + 1; });
      return { ok: true, fingers, barre: null };
    }
    // Too many notes for 4 fingers: one finger has to lie flat across several strings (a barre).
    // The barre runs from the highest string at that fret downwards while no string is lower.
    for (const F of [...new Set(fs)].sort((a, b) => a - b)) {
      const atF = fretted.filter(o => o.f === F);
      if (atF.length < 2) continue;
      const to = Math.max(...atF.map(o => o.i));
      let lo = to;
      while (lo - 1 >= 0 && frets[lo - 1] != null && frets[lo - 1] >= F) lo--;
      const from = Math.min(...atF.filter(o => o.i >= lo).map(o => o.i));
      if (from === to) continue;
      const inBarre = o => o.f === F && o.i >= from && o.i <= to;
      const units = fretted.filter(o => !inBarre(o)).concat([{ f: F, i: from, barre: true }])
        .sort((a, b) => a.f - b.f || a.i - b.i);
      if (units.length > 4) continue;
      const barre = { fret: F, from, to, finger: 1 };
      units.forEach((u, k) => { if (u.barre) barre.finger = k + 1; else fingers[u.i] = k + 1; });
      fretted.filter(inBarre).forEach(o => { fingers[o.i] = barre.finger; });
      return { ok: true, fingers, barre };
    }
    return { ok: false };
  }

  const cache = new Map();

  /** All playable shapes for a chord, easiest first. */
  function getVoicings(root, type) {
    const key = root + ':' + type;
    if (cache.has(key)) return cache.get(key);
    const out = [], seen = new Set();
    const add = (frets, label) => {
      if (frets.some(f => f != null && (f < 0 || f > 17))) return;
      const k = frets.join(',');
      if (seen.has(k)) return;
      const fz = fingerize(frets);
      if (!fz.ok) return;
      seen.add(k);
      const played = frets.filter(f => f != null && f > 0);
      const maxF = played.length ? Math.max(...played) : 0;
      const muted = frets.filter(f => f == null).length;
      out.push({ frets, fingers: fz.fingers, barre: fz.barre, label,
        score: maxF + (fz.barre ? 3 : 0) + muted * 0.4 });
    };
    const open = OPEN_SHAPES[root] && OPEN_SHAPES[root][type];
    if (open) add(open, 'open chord');
    for (const [shape, { string, shapes }] of Object.entries(TEMPLATES)) {
      const tpl = shapes[type];
      if (!tpl) continue;
      const offs = tpl.filter(o => o != null);
      const mn = Math.min(...offs);
      let r = T.mod(root - T.OPEN[string]);
      if (r + mn < 0) r += 12;
      for (const rr of [r, r + 12]) {
        const frets = tpl.map(o => (o == null ? null : rr + o));
        add(frets, frets.includes(0) ? 'open chord' : `${shape}-shape`);
      }
    }
    out.sort((a, b) => a.score - b.score);
    cache.set(key, out);
    return out;
  }

  /** SVG chord diagram. v = voicing, root = pitch class of the chord root (highlighted). */
  function diagram(v, root) {
    const frets = v.frets;
    const played = frets.filter(f => f != null && f > 0);
    const maxF = played.length ? Math.max(...played) : 0;
    const minF = played.length ? Math.min(...played) : 0;
    const base = maxF <= 5 ? 1 : minF;
    const rows = 5, sx = 16, sy = 19, left = 24, top = 26;
    const W = left + sx * 5 + 14, H = top + sy * rows + 8;
    const xs = i => left + i * sx;
    const ys = f => top + (f - base + 0.5) * sy;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="cd" aria-hidden="true">`;
    if (base === 1) s += `<rect x="${left - 1.5}" y="${top - 4}" width="${sx * 5 + 3}" height="4.5" rx="1" class="cd-nut"/>`;
    else s += `<text x="${left - 7}" y="${top + sy * 0.5 + 4}" class="cd-base" text-anchor="end">${base}fr</text>`;
    for (let r = 0; r <= rows; r++) s += `<line x1="${left}" x2="${left + sx * 5}" y1="${top + r * sy}" y2="${top + r * sy}" class="cd-fret"/>`;
    for (let i = 0; i < 6; i++) s += `<line x1="${xs(i)}" x2="${xs(i)}" y1="${top}" y2="${top + rows * sy}" class="cd-str"/>`;
    frets.forEach((f, i) => {
      if (f == null) s += `<text x="${xs(i)}" y="${top - 9}" class="cd-x" text-anchor="middle">×</text>`;
      else if (f === 0) s += `<circle cx="${xs(i)}" cy="${top - 13}" r="3.6" class="cd-o ${T.mod(T.OPEN[i]) === root ? 'is-root' : ''}"/>`;
    });
    if (v.barre) {
      const b = v.barre, y = ys(b.fret);
      s += `<rect x="${xs(b.from) - 7}" y="${y - 7}" width="${(b.to - b.from) * sx + 14}" height="14" rx="7" class="cd-barre"/>`;
      s += `<text x="${xs(b.from)}" y="${y + 3.6}" class="cd-fn" text-anchor="middle">${b.finger}</text>`;
    }
    frets.forEach((f, i) => {
      if (f == null || f === 0) return;
      if (v.barre && f === v.barre.fret && i >= v.barre.from && i <= v.barre.to) {
        if (T.mod(T.OPEN[i] + f) === root && i !== v.barre.from) s += `<circle cx="${xs(i)}" cy="${ys(f)}" r="3" class="cd-rootmark"/>`;
        return;
      }
      const isRoot = T.mod(T.OPEN[i] + f) === root;
      s += `<circle cx="${xs(i)}" cy="${ys(f)}" r="7" class="cd-dot ${isRoot ? 'is-root' : ''}"/>`;
      if (v.fingers[i]) s += `<text x="${xs(i)}" y="${ys(f) + 3.6}" class="cd-fn" text-anchor="middle">${v.fingers[i]}</text>`;
    });
    return s + '</svg>';
  }

  /**
   * Which strings a picking pattern plucks for this chord shape.
   * Returns { B, b, 1, 2, 3 } as string indexes (0 = low E … 5 = high e).
   */
  function pickStrings(frets, root) {
    const played = frets.map((f, i) => (f == null ? -1 : i)).filter(i => i >= 0);
    const pc = i => (T.OPEN[i] + frets[i]) % 12;
    // Bass: the lowest string playing the root, otherwise simply the lowest string
    const B = played.find(i => i <= 2 && pc(i) === T.mod(root)) ?? played[0];
    // Alternate bass: from the low E jump to the D string (the classic Travis swap), otherwise the next string up
    const b = [B === 0 ? 2 : B + 1, B + 1, B + 2].find(i => i <= 3 && frets[i] != null) ?? B;
    // The thin strings; if one is muted in this shape, use the nearest played string above the bass
    const treble = want => (frets[want] != null ? want
      : played.filter(i => i > B).sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0] ?? B);
    return { B, b, 3: treble(3), 2: treble(4), 1: treble(5) };
  }

  return { getVoicings, diagram, fingerize, pickStrings };
})();
