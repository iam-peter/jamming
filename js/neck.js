'use strict';
/* =====================================================================
   The guitar neck in the camera picture, and where the fingers are on it.

   The player taps four points once: both ends of the nut, and the thickest
   and thinnest string at the 5th fret. From those a "homography" (a
   perspective mapping) turns any point in the picture into a position on
   the neck – along the neck (u: 0 at the nut, 1 at the bridge) and across
   it (v: 0 at the low E string, 1 at the high e string). Frets follow from
   the guitar's fret spacing rule, so one tap per corner is enough.
   ===================================================================== */
const Neck = (() => {
  /** Where fret n sits, as a fraction of the string length from the nut. */
  const U = n => 1 - 2 ** (-n / 12);
  const CAL_FRET = 5;
  const FINGER_NAMES = ['', 'index', 'middle', 'ring', 'little'];
  const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  // MediaPipe hand points: tip, DIP, PIP for index … little finger
  const TIP = [0, 8, 12, 16, 20], DIP = [0, 7, 11, 15, 19], PIP = [0, 6, 10, 14, 18];

  /* ---------------- perspective maths ---------------- */
  /** 3×3 matrix taking the 4 points `from` to the 4 points `to` (each [x, y]). */
  function homography(from, to) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = from[i], [X, Y] = to[i];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
    }
    const h = solve(A, b);
    return h && [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  }

  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null; // three taps on a line, or two on the same spot
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[n] / r[i]);
  }

  function apply(H, [x, y]) {
    const w = H[2][0] * x + H[2][1] * y + H[2][2];
    return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w];
  }

  /* ---------------- the calibrated neck ---------------- */
  /**
   * taps: picture points (x, y in 0…1) in this order:
   * nut at low E, nut at high e, 5th fret at low E, 5th fret at high e.
   * Returns null if the four points don't make a usable shape.
   */
  function calibrate(taps) {
    const neck = [[0, 0], [0, 1], [U(CAL_FRET), 0], [U(CAL_FRET), 1]];
    const toPic = homography(neck, taps), toNeck = homography(taps, neck);
    if (!toPic || !toNeck) return null;
    return { taps, toPic, toNeck };
  }

  /** A picture point → place on the neck: fret (0 = open / at the nut) and string (0 = low E … 5 = high e). */
  function locate(cal, p) {
    const [u, v] = apply(cal.toNeck, p);
    const fretPos = u <= 0 ? 0 : u >= 1 ? 99 : -12 * Math.log2(1 - u); // 2.6 = a bit more than halfway from fret 2 to 3
    return { u, v, fretPos, stringPos: v * 5, fret: Math.max(0, Math.ceil(fretPos - 0.25)), string: Math.round(v * 5) };
  }

  /** Picture points to draw the fretboard: fret lines 0…frets and the six strings. */
  function grid(cal, frets = 7) {
    const fretLines = [];
    for (let n = 0; n <= frets; n++) fretLines.push([apply(cal.toPic, [U(n), -0.06]), apply(cal.toPic, [U(n), 1.06])]);
    const strings = [];
    for (let s = 0; s < 6; s++) strings.push([apply(cal.toPic, [0, s / 5]), apply(cal.toPic, [U(frets), s / 5])]);
    return { fretLines, strings };
  }

  /** Where a finger should press string s at fret f: just behind the fret wire. */
  const target = (cal, s, f) => apply(cal.toPic, [U(f - 1) + 0.65 * (U(f) - U(f - 1)), s / 5]);

  /* ---------------- the hand ---------------- */
  /** Bend of a finger's last joint in degrees (0 = straight). Uses MediaPipe's 3D "world" points. */
  function tipBend(world, k) {
    const a = world[PIP[k]], b = world[DIP[k]], c = world[TIP[k]];
    const v1 = [b.x - a.x, b.y - a.y, b.z - a.z], v2 = [c.x - b.x, c.y - b.y, c.z - b.z];
    const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    const len = Math.hypot(...v1) * Math.hypot(...v2);
    return len ? Math.acos(Math.max(-1, Math.min(1, dot / len))) * 180 / Math.PI : 0;
  }

  /**
   * Of several detected hands, the one whose fingertips are on the neck (the fretting hand).
   * loose: the frets aren't counted yet, so the real nut may lie a few frets beyond the assumed one.
   */
  function frettingHand(cal, hands, loose = false) {
    let best = -1, bestScore = 0;
    hands.forEach((lm, h) => {
      const score = [1, 2, 3, 4].filter(k => {
        const p = locate(cal, [lm[TIP[k]].x, lm[TIP[k]].y]);
        return p.fretPos < 9 && p.v > -0.4 && p.v < 1.4 && p.u > (loose ? -0.35 : -0.03);
      }).length;
      if (score > bestScore) { best = h; bestScore = score; }
    });
    return best;
  }

  /**
   * Compares the fretting hand with a chord shape.
   * lm: the hand's 21 picture points, world: its 3D points (may be null),
   * voicing: { frets, fingers, barre } from chords.js.
   * Returns [{ finger, state, msg }], state 'ok' | 'string' | 'fret' | 'both' | 'flat'.
   */
  function check(cal, lm, world, voicing) {
    const { frets, fingers, barre } = voicing;
    const out = [];
    for (let k = 1; k <= 4; k++) {
      const strs = fingers.map((f, s) => (f === k ? s : -1)).filter(s => s >= 0);
      if (!strs.length) continue;
      const want = frets[strs[0]], isBarre = barre && barre.finger === k;
      const at = locate(cal, [lm[TIP[k]].x, lm[TIP[k]].y]);
      const name = FINGER_NAMES[k][0].toUpperCase() + FINGER_NAMES[k].slice(1) + ' finger';
      // A barre lies across several strings: only the fret matters for its tip
      const goal = isBarre ? null : strs[0];
      const okFret = at.fretPos > want - 1 - 0.15 && at.fretPos <= want + 0.3;
      const okString = isBarre || Math.abs(at.stringPos - goal) < 0.6;
      const where = `${STRING_NAMES[Math.max(0, Math.min(5, at.string))]} string, fret ${at.fret}`;
      if (okFret && okString) {
        const flat = world && !isBarre && tipBend(world, k) < 12;
        const nextOpen = goal != null && goal < 5 && frets[goal + 1] === 0;
        out.push(flat
          ? { finger: k, state: 'flat', msg: `${name}: right place, but it lies flat – arch it and press with the very tip${nextOpen ? `, so the ${STRING_NAMES[goal + 1]} string can ring` : ''}.` }
          : { finger: k, state: 'ok', msg: `${name} ✓` });
      } else if (isBarre) {
        out.push({ finger: k, state: 'fret', msg: `${name}: lay it flat across fret ${want} (it looks like fret ${at.fret}).` });
      } else {
        const state = !okFret && !okString ? 'both' : okFret ? 'string' : 'fret';
        out.push({ finger: k, state, msg: `${name}: it’s on the ${where} – it belongs on the ${STRING_NAMES[goal]} string, fret ${want}.` });
      }
    }
    return out;
  }

  /**
   * The same neck with the frets numbered `j` higher: what these taps called fret m is really fret m + j.
   * (Finding the neck automatically can get the outline right but count the frets from the wrong one.)
   */
  function shiftTaps(taps, j) {
    const cal = calibrate(taps);
    if (!cal || !j) return taps;
    return [apply(cal.toPic, [U(-j), 0]), apply(cal.toPic, [U(-j), 1]), apply(cal.toPic, [U(CAL_FRET - j), 0]), apply(cal.toPic, [U(CAL_FRET - j), 1])];
  }

  /**
   * Which numbering makes the fretting hand fit the chord? Tries shifts −5…+5 and counts the
   * fingers that sit in the chord's fret. Only the fret counts, not the string: along the neck the
   * camera is much more precise (a fret is 30–60 px wide, the strings are ~10 px apart).
   * Returns { shift, score, second, fingers } (score = fingers in the right fret with the best shift).
   */
  function bestOffset(taps, lm, voicing) {
    const fingers = new Set(voicing.fingers.filter(Boolean)).size;
    const scores = [];
    for (let j = -5; j <= 5; j++) {
      const cal = calibrate(shiftTaps(taps, j));
      if (!cal) continue;
      let score = 0;
      for (let k = 1; k <= 4; k++) {
        const s = voicing.fingers.indexOf(k);
        if (s < 0) continue;
        const want = voicing.frets[s], p = locate(cal, [lm[TIP[k]].x, lm[TIP[k]].y]);
        if (p.v > -0.3 && p.v < 1.3 && p.fretPos > want - 1.15 && p.fretPos <= want + 0.3) score++;
      }
      scores.push({ shift: j, score });
    }
    if (!scores.length) return null;
    scores.sort((a, b) => b.score - a.score || Math.abs(a.shift) - Math.abs(b.shift));
    return { ...scores[0], second: scores[1]?.score ?? 0, fingers };
  }

  /** Where each finger's tip and last joint are on the neck, and how bent it is: [{ finger, tip, dip, bend }]. */
  function places(cal, lm, world) {
    return [1, 2, 3, 4].map(k => ({
      finger: k,
      tip: locate(cal, [lm[TIP[k]].x, lm[TIP[k]].y]),
      dip: locate(cal, [lm[DIP[k]].x, lm[DIP[k]].y]),
      bend: world ? tipBend(world, k) : null,
    }));
  }

  return { U, calibrate, locate, grid, target, tipBend, frettingHand, check, places, shiftTaps, bestOffset, homography, apply, TIP, DIP, FINGER_NAMES, STRING_NAMES };
})();
