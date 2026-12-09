'use strict';
/* =====================================================================
   Fretboard drawing + scale "boxes" (positions you can play without
   moving your hand much).
   ===================================================================== */
const Fretboard = (() => {
  /**
   * Boxes: start on each scale note on the low E string and climb the scale,
   * 2 notes per string for pentatonics (3 for 7-note scales).
   * 6-note scales (blues) use their pentatonic parent + the extra note.
   */
  function computeBoxes(key, scaleId, maxFret) {
    const sc = T.SCALES[scaleId];
    const base = sc.base ? T.SCALES[sc.base].iv : sc.iv;
    const nps = base.length >= 7 ? 3 : 2;
    const inBase = p => base.includes(T.mod(p - key));
    const inScale = p => sc.iv.includes(T.mod(p - key));
    const nextBase = p => { for (let q = p + 1; q < p + 13; q++) if (inBase(q)) return q; return p + 1; };

    function build(startFret) {
      let cur = T.OPEN[0] + startFret;
      const strings = [];
      for (let si = 0; si < 6; si++) {
        const frs = [];
        for (let n = 0; n < nps; n++) {
          const f = cur - T.OPEN[si];
          if (f < 0) return null;
          frs.push(f);
          cur = nextBase(cur);
        }
        const lo = Math.min(...frs), hi = Math.max(...frs);
        const all = [];
        for (let f = lo; f <= hi; f++) if (inScale(T.OPEN[si] + f)) all.push(f);
        strings.push(all);
      }
      return strings;
    }

    return base.map((deg, k) => {
      const a = T.mod(key + deg - 4);
      const versions = [];
      for (const start of [a, a + 12]) {
        const strs = build(start);
        if (!strs) continue;
        const fl = strs.flat();
        const mn = Math.min(...fl), mx = Math.max(...fl);
        if (mx > maxFret && versions.length) continue;
        versions.push({ strings: strs, min: mn, max: mx });
      }
      const set = new Set();
      versions.forEach(v => v.strings.forEach((frs, si) => frs.forEach(f => set.add(si + ':' + f))));
      const main = versions[0];
      return { num: k + 1, set, strings: main.strings, min: main.min, max: main.max,
        ranges: versions.map(v => [v.min, v.max]) };
    });
  }

  // Frets get narrower up the neck, but only half as much as on a real guitar,
  // so the high frets stay wide enough for big, readable dots.
  function fretX(n, F, x0, x1) {
    return x0 + (x1 - x0) * (1 - Math.pow(2, -n / 24)) / (1 - Math.pow(2, -F / 24));
  }

  /**
   * o = { key, scaleId, flats, frets, mode: 'scale'|'chord'|'both', labels: 'names'|'intervals'|'none',
   *       box: 0 (all) or number, chord: { root, pcs } | null }
   */
  function render(o) {
    const F = o.frets, W = 1240, x0 = 84, x1 = W - 14, top = 34, gap = 50, H = top + gap * 5 + 58;
    const X = n => fretX(n, F, x0, x1);
    const Y = si => top + (5 - si) * gap;
    const sc = T.SCALES[o.scaleId];
    const scaleSet = new Set(sc.iv.map(i => T.mod(o.key + i)));
    const chordSet = new Set(o.chord ? o.chord.pcs : []);
    const boxes = computeBoxes(o.key, o.scaleId, F);
    const box = o.box ? boxes[o.box - 1] : null;
    const mid = n => (X(n - 1) + X(n)) / 2;

    // dot size: as big as possible, but never wider than the narrowest fret
    const R = Math.min(19, (X(F) - X(F - 1)) / 2 - 2);
    const pad = 24; // wood above / below the outer strings

    let s = `<svg viewBox="0 0 ${W} ${H}" class="fb-svg" role="img" aria-label="Guitar fretboard">`;
    s += `<rect x="${x0}" y="${top - pad}" width="${x1 - x0}" height="${gap * 5 + pad * 2}" rx="4" class="fb-wood"/>`;
    if (box) box.ranges.forEach(([a, b]) => {
      if (a > F) return;
      const xa = a === 0 ? x0 - 54 : X(a - 1) + 4;
      const xb = X(Math.min(b, F)) - 4;
      s += `<rect x="${xa}" y="${top - pad - 4}" width="${xb - xa}" height="${gap * 5 + pad * 2 + 8}" rx="16" class="fb-box"/>`;
    });
    [3, 5, 7, 9, 15, 17, 19, 21].forEach(n => {
      if (n <= F) s += `<circle cx="${mid(n)}" cy="${top + gap * 2.5}" r="9" class="fb-inlay"/>`;
    });
    [12, 24].forEach(n => {
      if (n <= F) s += `<circle cx="${mid(n)}" cy="${top + gap * 1.5}" r="9" class="fb-inlay"/><circle cx="${mid(n)}" cy="${top + gap * 3.5}" r="9" class="fb-inlay"/>`;
    });
    for (let n = 1; n <= F; n++) s += `<line x1="${X(n)}" x2="${X(n)}" y1="${top - pad}" y2="${top + gap * 5 + pad}" class="fb-fret"/>`;
    s += `<rect x="${x0 - 8}" y="${top - pad}" width="9" height="${gap * 5 + pad * 2}" class="fb-nut"/>`;
    for (let n = 1; n <= F; n++) {
      const strong = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(n);
      s += `<text x="${mid(n)}" y="${H - 8}" class="fb-num${strong ? ' strong' : ''}" text-anchor="middle">${n}</text>`;
    }
    for (let si = 0; si < 6; si++) {
      s += `<line x1="${x0}" x2="${x1}" y1="${Y(si)}" y2="${Y(si)}" class="fb-string" stroke-width="${(1.1 + (5 - si) * 0.5).toFixed(2)}"/>`;
      s += `<text x="8" y="${Y(si) + 7}" class="fb-sname">${T.STRING_NAMES[si]}</text>`;
    }

    for (let si = 0; si < 6; si++) {
      for (let f = 0; f <= F; f++) {
        const midi = T.OPEN[si] + f, pc = T.mod(midi);
        const inScale = scaleSet.has(pc), inChord = chordSet.has(pc);
        const show = o.mode === 'scale' ? inScale : o.mode === 'chord' ? inChord : inScale || inChord;
        if (!show) continue;
        const cx = f === 0 ? x0 - 30 : mid(f), cy = Y(si);
        let cls = 'n';
        let title;
        if (o.mode === 'chord') {
          cls += pc === o.chord.root ? ' n-croot' : ' n-chord';
          title = pc === o.chord.root ? 'root of the chord' : 'chord note';
        } else {
          if (pc === o.key) { cls += ' n-root'; title = 'home note'; }
          else if (inScale) { cls += ' n-scale'; title = 'scale note'; }
          else { cls += ' n-out'; title = 'chord note (outside the scale)'; }
          if (inChord && o.chord) { cls += ' n-hit'; title += ' + in the current chord'; }
        }
        if (box && !box.set.has(si + ':' + f)) cls += ' n-dim';
        const ref = o.mode === 'chord' ? o.chord.root : o.key;
        // a chord note outside the scale is written the chord's way (C♯ in an A chord, not D♭)
        const name = (o.mode === 'chord' || !inScale) && o.chord?.names?.[pc] || T.niceNote(pc, o.flats);
        const label = o.labels === 'names' ? name
          : o.labels === 'intervals' ? T.INTERVAL[T.mod(pc - ref)] : '';
        s += `<g class="${cls}"><title>${name} – ${title}</title>` +
          `<circle cx="${cx.toFixed(1)}" cy="${cy}" r="${R.toFixed(1)}"/>` +
          (label ? `<text x="${cx.toFixed(1)}" y="${cy + R * 0.33}" text-anchor="middle" style="font-size:${(R * 0.88).toFixed(1)}px">${label}</text>` : '') + '</g>';
      }
    }
    return s + '</svg>';
  }

  return { render, computeBoxes };
})();
