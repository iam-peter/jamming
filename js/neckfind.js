'use strict';
/* =====================================================================
   Finds the guitar neck in a camera picture by itself – no tapping.

   What makes a fretboard recognisable:
   - the strings: up to six long, thin, bright, (nearly) parallel lines,
     packed into a band about as wide as a neck;
   - the frets: bright lines across that band, whose gaps shrink by the
     same factor (2^(-1/12) ≈ 0.944) from one fret to the next;
   - the nut: a bright bar where the frets stop and the headstock starts.

   Steps: thin bright lines are picked out ("ridges"), the longest straight
   ones are found with a Hough transform, the tightest bundle of parallel
   lines is taken as the strings, the picture is read along that bundle to
   find the frets, and the fret-spacing rule says which fret is which.
   The result is the same four points the player used to tap: nut and
   5th fret on the low E and the high e string (see neck.js).
   ===================================================================== */
const NeckFinder = (() => {
  const WORK = 640;                    // pictures are analysed at this width
  const RATIO = 2 ** (-1 / 12);        // fret gap shrink factor
  const U = n => 1 - 2 ** (-n / 12);   // fret n as a fraction of the string length

  /* ---------------- picture helpers ---------------- */
  function grayOf(img) {
    const { data, width: w, height: h } = img, g = new Float32Array(w * h);
    for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    return { g, w, h };
  }

  /**
   * Bright thin lines (strings, frets): how much brighter a pixel is than the pixels 2 px away on
   * BOTH sides, in the best of four directions. An edge – dark wood next to a light wall – is
   * brighter on one side only, so it doesn't count.
   */
  function ridges({ g, w, h }) {
    const out = new Float32Array(w * h), k = 2;
    const dirs = [[k, 0], [0, k], [k, k], [k, -k]];
    for (let y = k; y < h - k; y++) for (let x = k; x < w - k; x++) {
      const i = y * w + x, c = g[i];
      let best = 0;
      for (const [dx, dy] of dirs) {
        const a = g[i + dy * w + dx], b = g[i - dy * w - dx];
        const v = Math.min(c - a, c - b);
        if (v > best) best = v;
      }
      out[i] = best;
    }
    return out;
  }

  const sample = ({ g, w, h }, x, y) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return NaN;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy;
  };

  /* ---------------- 1. the strings ---------------- */
  /** Straight lines through the brightest ridge pixels: votes per (angle, distance). */
  function hough(R, w, h, angles = null, keep = 0.05) {
    // Only the strongest ridge pixels vote: find that level with a histogram (no sorting)
    const hist = new Uint32Array(256);
    for (let i = 0; i < R.length; i++) hist[Math.min(255, R[i] | 0)]++;
    let need = R.length * keep, thr = 255;
    while (thr > 0 && need > 0) need -= hist[thr--];
    thr = Math.max(6, thr);
    const diag = Math.ceil(Math.hypot(w, h)), nr = 2 * diag + 1;
    const cos = [], sin = [];
    for (let t = 0; t < 180; t++) { cos.push(Math.cos(t * Math.PI / 180)); sin.push(Math.sin(t * Math.PI / 180)); }
    // Following a neck we already know: only angles near the last one
    const ts = angles || Array.from({ length: 180 }, (_, t) => t);
    const acc = new Float32Array(180 * nr);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (R[y * w + x] < thr) continue;
      for (const t of ts) acc[t * nr + Math.round(x * cos[t] + y * sin[t]) + diag]++;
    }
    return { acc, nr, diag, cos, sin, ts, thr };
  }

  /**
   * The strings: at one angle, the tightest group of several strong, roughly evenly spaced lines
   * that is about as wide as a neck. Returns { theta, rhos: [outer, …, outer], score } or null.
   */
  function strings({ acc, nr, diag, ts }, w) {
    const minVotes = w * 0.18, maxWidth = w * 0.16, minGap = 3;
    let best = null;
    for (const t of ts) {
      // strings converge slightly, so the neighbouring angles count too
      const row = new Float32Array(nr);
      // (past 0°/179° the same line has the opposite distance: read that row mirrored)
      for (let dt = -1; dt <= 1; dt++) {
        const tt = (t + dt + 180) % 180, flip = tt !== t + dt;
        for (let r = 0; r < nr; r++) row[r] = Math.max(row[r], acc[tt * nr + (flip ? nr - 1 - r : r)]);
      }
      const peaks = [];
      for (let r = 1; r < nr - 1; r++) if (row[r] >= minVotes && row[r] >= row[r - 1] && row[r] > row[r + 1]) peaks.push({ r, v: row[r] });
      for (let i = 0; i < peaks.length; i++) {
        const group = [peaks[i]];
        for (let j = i + 1; j < peaks.length && peaks[j].r - peaks[i].r <= maxWidth; j++) {
          if (peaks[j].r - group[group.length - 1].r >= minGap) group.push(peaks[j]);
          else if (peaks[j].v > group[group.length - 1].v) group[group.length - 1] = peaks[j];
        }
        if (group.length < 4) continue;
        const top = group.slice().sort((a, b) => b.v - a.v).slice(0, 6).sort((a, b) => a.r - b.r);
        // strings are evenly spaced: penalise uneven gaps
        const gaps = top.slice(1).map((p, k) => p.r - top[k].r), mean = gaps.reduce((a, b) => a + b) / gaps.length;
        const unevenness = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length) / mean;
        const score = top.reduce((a, p) => a + p.v, 0) * Math.min(1, top.length / 5) / (1 + 2 * unevenness);
        if (!best || score > best.score) best = { theta: t, rhos: top.map(p => p.r - diag), score, idx: top.map(p => p.r) };
      }
    }
    if (!best) return null;
    // The three neighbouring angles were merged; report the one these lines really belong to
    let bt = best.theta, bs = -1, flipped = false;
    for (let dt = -1; dt <= 1; dt++) {
      const tt = (best.theta + dt + 180) % 180, flip = tt !== best.theta + dt;
      const sum = best.idx.reduce((a, r) => a + acc[tt * nr + (flip ? nr - 1 - r : r)], 0);
      if (sum > bs) { bs = sum; bt = tt; flipped = flip; }
    }
    // at an angle from the other side of 0°/179° the distances are mirrored
    const rhos = flipped ? best.rhos.map(r => -r).reverse() : best.rhos;
    return { theta: bt, rhos, score: best.score };
  }

  /**
   * The Hough search works in whole degrees – over a long neck, 1° off puts the strings several
   * pixels off. Refine in 0.1° steps: the angle at which the ridge pixels pile up into the
   * sharpest lines, then measure the string positions again at half-pixel precision.
   */
  function refine(R, G, s, thr) {
    const { w, h } = G;
    // look a string and a half beyond the first guess on each side: it may have taken an edge for a string
    const g1 = (s.rhos[s.rhos.length - 1] - s.rhos[0]) / (s.rhos.length - 1);
    const lo = s.rhos[0] - 1.5 * g1 - 2, hi = s.rhos[s.rhos.length - 1] + 1.5 * g1 + 2, BIN = 0.5, nb = Math.ceil((hi - lo) / BIN) + 1;
    const pts = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (R[y * w + x] >= thr) pts.push(x, y);
    let best = null;
    for (let a = s.theta - 1.5; a <= s.theta + 1.5001; a += 0.1) {
      const c = Math.cos(a * Math.PI / 180), sn = Math.sin(a * Math.PI / 180), hist = new Float32Array(nb);
      for (let i = 0; i < pts.length; i += 2) {
        const b = Math.round((pts[i] * c + pts[i + 1] * sn - lo) / BIN);
        if (b >= 0 && b < nb) hist[b]++;
      }
      let score = 0;
      for (let b = 0; b < nb; b++) score += hist[b] * hist[b];
      if (!best || score > best.score) best = { a, score, hist };
    }
    // String positions: fine-tune the coarse ones with an evenly spaced six-tooth comb. The strings
    // lie on the dark fretboard, which goes on a little beyond the outer strings. The neck's edge
    // often has a thin light rim that looks just like a string – but beyond it is the room, not wood.
    // So the comb is checked just outside its outer teeth: still fretboard there?
    const sm = best.hist.map((v, b, Hh) => (Hh[b - 1] || 0) * 0.25 + v * 0.5 + (Hh[b + 1] || 0) * 0.25);
    const at = r => { const b = Math.round((r - lo) / BIN); return Math.max(sm[b - 1] || 0, sm[b] || 0, sm[b + 1] || 0); };
    // where the coarse first string lies at the refined angle: same line, measured through the neck's middle
    let cx = 0, cy = 0, cn = 0;
    const c0 = Math.cos(s.theta * Math.PI / 180), s0 = Math.sin(s.theta * Math.PI / 180);
    for (let i = 0; i < pts.length; i += 2) {
      const r = pts[i] * c0 + pts[i + 1] * s0;
      if (r > s.rhos[0] - g1 && r < s.rhos[s.rhos.length - 1] + g1) { cx += pts[i]; cy += pts[i + 1]; cn++; }
    }
    if (!cn) return { ...s, theta: best.a };
    cx /= cn; cy /= cn;
    const ca = Math.cos(best.a * Math.PI / 180), sa = Math.sin(best.a * Math.PI / 180);
    const first = s.rhos[0] + cx * (ca - c0) + cy * (sa - s0);
    // Where along the lines the neck actually is: from the string pixels near the first guess.
    // (A line across the whole picture also crosses the body, the shirt and the room.)
    const dn = [-sa, ca], tAlong = [];
    for (let i = 0; i < pts.length; i += 2) {
      const r = pts[i] * ca + pts[i + 1] * sa;
      if (r > first - g1 && r < first + s.rhos.length * g1) tAlong.push(pts[i] * dn[0] + pts[i + 1] * dn[1]);
    }
    tAlong.sort((p, q) => p - q);
    const tFrom = tAlong[Math.floor(tAlong.length * 0.1)] ?? -Math.hypot(w, h), tTo = tAlong[Math.floor(tAlong.length * 0.9)] ?? Math.hypot(w, h);
    // Brightness along the neck at each distance r across it (median, so a hand or a fret doesn't
    // sway it) – measured once, in half-pixel steps, for the whole search area.
    const gLo = lo - 2 * g1, gN = Math.ceil((hi + 2 * g1 - gLo) / BIN) + 1, grayAt = new Float32Array(gN).fill(NaN);
    for (let b = 0; b < gN; b++) {
      const r = gLo + b * BIN, v = [];
      for (let t = tFrom; t < tTo; t += 3) {
        const x = r * ca + t * dn[0], y = r * sa + t * dn[1];
        if (x >= 0 && y >= 0 && x < w - 1 && y < h - 1) v.push(G.g[(y | 0) * w + (x | 0)]);
      }
      if (v.length >= 20) { v.sort((p, q) => p - q); grayAt[b] = v[v.length >> 1]; }
    }
    const gray = r => { const b = Math.round((r - gLo) / BIN); return b >= 0 && b < gN ? grayAt[b] : NaN; };
    // The first guess may have the spacing wrong too (it may have counted lines off the fretboard):
    // try a wide range of spacings and positions; the fretboard check decides.
    // Always six teeth: the first guess may have found only four or five of the strings, and its
    // outer lines would otherwise pass for the low E and high e string.
    const n = 6;
    let comb = null;
    for (let g = Math.max(3, 0.55 * g1); g <= 1.25 * g1; g += 0.05) {
      for (let r0 = lo; r0 + (n - 1) * g <= hi; r0 += BIN / 2) {
        let score = 0;
        for (let k = 0; k < n; k++) score += at(r0 + k * g);
        if (!comb || score > comb.score * 0.6) {
          // wood between the strings, and is there wood just outside the outer strings too?
          const gaps = Array.from({ length: n - 1 }, (_, k) => gray(r0 + (k + 0.5) * g));
          const known = gaps.filter(x => !Number.isNaN(x));
          const darkest = known.length ? Math.min(...known) : NaN;
          // the darkest gap is surely wood; anything clearly lighter is not fretboard
          const off = x => !Number.isNaN(darkest) && !Number.isNaN(x) && x > darkest + 28;
          const lightGaps = gaps.filter(off).length;
          score *= (off(gray(r0 - 0.35 * g)) ? 0.55 : 1) * (off(gray(r0 + (n - 1) * g + 0.35 * g)) ? 0.55 : 1) * 0.5 ** lightGaps;
        }
        if (!comb || score > comb.score) comb = { score, r0, g };
      }
    }
    if (!comb) return { ...s, theta: best.a, tFrom, tTo };
    const rhos = Array.from({ length: n }, (_, k) => comb.r0 + k * comb.g);
    return { ...s, theta: best.a, rhos, tFrom, tTo };
  }

  /**
   * The strings are not really parallel: a neck is narrower at the nut, and seen at an angle the far
   * end looks smaller still. One straight comb fits one end and is a string or more off at the other.
   * So the comb is fitted again piece by piece along the neck, near the overall one, and straight
   * lines through the pieces give each string's own line. Adds s.at(k, t): string k's distance r
   * across the neck at position t along it.
   */
  function fan(R, G, s) {
    const { w, h } = G, N = s.rhos.length;
    const flat = { ...s, at: (k, t) => s.rhos[0] + k * (s.rhos[N - 1] - s.rhos[0]) / (N - 1) };
    if (s.tFrom == null || s.tTo - s.tFrom < 60) return flat;
    const th = s.theta * Math.PI / 180, n = [Math.cos(th), Math.sin(th)], d = [-n[1], n[0]];
    const g0 = (s.rhos[N - 1] - s.rhos[0]) / (N - 1), BIN = 0.5;
    const lo = s.rhos[0] - 1.6 * g0, hi = s.rhos[N - 1] + 1.6 * g0, nb = Math.ceil((hi - lo) / BIN) + 1;
    const RG = { g: R, w, h }, len = Math.max(40, (s.tTo - s.tFrom) / 5);
    const pieces = [];
    for (let a = s.tFrom; a + len <= s.tTo + 1; a += len / 2) {
      // how much string-like brightness there is at each distance r, along this piece
      const hist = new Float32Array(nb), gr = [];
      for (let b = 0; b < nb; b++) {
        const r = lo + b * BIN, v = [];
        for (let t = a; t < a + len; t += 1) {
          const x = r * n[0] + t * d[0], y = r * n[1] + t * d[1];
          const q = sample(RG, x, y);
          if (Number.isNaN(q)) continue;
          hist[b] += q;
          if (((t - a) | 0) % 3 === 0) v.push(G.g[(y | 0) * w + (x | 0)]);
        }
        v.sort((p, q) => p - q);
        gr.push(v.length >= 8 ? v[v.length >> 1] : NaN);
      }
      const val = r => { const b = Math.round((r - lo) / BIN); return Math.max(hist[b - 1] || 0, hist[b] || 0, hist[b + 1] || 0); };
      const gray = r => { const b = Math.round((r - lo) / BIN); return b >= 0 && b < nb ? gr[b] : NaN; };
      let best = null;
      for (let g = 0.75 * g0; g <= 1.25 * g0; g += 0.05 * g0) {
        for (let r0 = s.rhos[0] - 1.2 * g0; r0 <= s.rhos[0] + 1.2 * g0; r0 += BIN / 2) {
          if (r0 < lo || r0 + (N - 1) * g > hi) continue;
          let on = 0, between = 0;
          for (let k = 0; k < N; k++) on += val(r0 + k * g);
          for (let k = 0; k < N - 1; k++) between += val(r0 + (k + 0.5) * g);
          let score = on - 0.5 * between;
          // off the fretboard just outside the outer strings? (a light rim is not a string)
          const mids = Array.from({ length: N - 1 }, (_, k) => gray(r0 + (k + 0.5) * g)).filter(x => !Number.isNaN(x));
          mids.sort((p, q) => p - q);
          const darkest = mids.length ? mids[0] : NaN;
          const off = x => !Number.isNaN(darkest) && !Number.isNaN(x) && x > darkest + 28;
          score *= (off(gray(r0 - 0.35 * g)) ? 0.55 : 1) * (off(gray(r0 + (N - 1) * g + 0.35 * g)) ? 0.55 : 1);
          if (!best || score > best.score) best = { score, r0, g, on, between, wood: mids[mids.length >> 1] };
        }
      }
      // a clear comb: strings clearly brighter than the gaps between them (not covered by a hand)
      if (best && best.on > 1.6 * best.between * N / (N - 1) && best.on > 0) pieces.push({ t: a + len / 2, r0: best.r0, r1: best.r0 + (N - 1) * best.g, wgt: best.score, wood: best.wood });
    }
    // a hand over the board: the "wood" between the strings is much lighter there – leave that piece out
    const woods = pieces.map(p => p.wood).filter(x => !Number.isNaN(x)).sort((p, q) => p - q);
    if (woods.length) { const wm = woods[woods.length >> 1]; pieces.splice(0, pieces.length, ...pieces.filter(p => !(p.wood > wm + 25))); }
    if (pieces.length < 2 || pieces[pieces.length - 1].t - pieces[0].t < len) return flat;
    // straight lines through the pieces (weighted), once more without the pieces far off them
    const line = (ps, key) => {
      const W = ps.reduce((a, p) => a + p.wgt, 0), mt = ps.reduce((a, p) => a + p.wgt * p.t, 0) / W, mr = ps.reduce((a, p) => a + p.wgt * p[key], 0) / W;
      const vt = ps.reduce((a, p) => a + p.wgt * (p.t - mt) ** 2, 0);
      const k = vt > 1 ? ps.reduce((a, p) => a + p.wgt * (p.t - mt) * (p[key] - mr), 0) / vt : 0;
      return t => mr + k * (t - mt);
    };
    let l0 = line(pieces, 'r0'), l1 = line(pieces, 'r1');
    const good = pieces.filter(p => Math.abs(l0(p.t) - p.r0) < 0.5 * g0 && Math.abs(l1(p.t) - p.r1) < 0.5 * g0);
    if (good.length >= 2 && good[good.length - 1].t - good[0].t >= len) { l0 = line(good, 'r0'); l1 = line(good, 'r1'); }
    // sanity: the strings stay in order and don't spread or squeeze too much over the picture
    const span = Math.hypot(w, h);
    for (const t of [s.tFrom - span / 2, s.tTo + span / 2]) {
      const wd = l1(t) - l0(t);
      if (!(wd > 0.4 * (N - 1) * g0 && wd < 2 * (N - 1) * g0)) return flat;
    }
    return { ...s, at: (k, t) => l0(t) + k * (l1(t) - l0(t)) / (N - 1), pieces };
  }

  /* ---------------- 2. the frets ---------------- */
  /**
   * Reads the picture along the strings: at each step, how strongly a bright line
   * crosses the string band there. Frets show up as peaks.
   */
  function profile(G, s, from = t => s.at(0, t), to = t => s.at(s.rhos.length - 1, t)) {
    const th = s.theta * Math.PI / 180, n = [Math.cos(th), Math.sin(th)], d = [-n[1], n[0]];
    const k = 2.5;
    const L = Math.ceil(Math.hypot(G.w, G.h));
    // fw: the same with a wider reach – the nut is a bar of bone, often wider than a fret
    const f = new Float32Array(2 * L + 1), fw = new Float32Array(2 * L + 1), cover = new Float32Array(2 * L + 1);
    for (let t = -L; t <= L; t++) {
      let sum = 0, sumW = 0, cnt = 0;
      const r0 = from(t), r1 = to(t);
      for (let r = r0; r <= r1; r += 1) {
        const x = r * n[0] + t * d[0], y = r * n[1] + t * d[1];
        const c = sample(G, x, y), a = sample(G, x - k * d[0], y - k * d[1]), b = sample(G, x + k * d[0], y + k * d[1]);
        if (Number.isNaN(c) || Number.isNaN(a) || Number.isNaN(b)) continue;
        sum += Math.max(0, Math.min(c - a, c - b)); cnt++; // brighter than both sides: a fret, not an edge
        const aw = sample(G, x - 2.4 * k * d[0], y - 2.4 * k * d[1]), bw = sample(G, x + 2.4 * k * d[0], y + 2.4 * k * d[1]);
        if (!Number.isNaN(aw) && !Number.isNaN(bw)) sumW += Math.max(0, Math.min(c - aw, c - bw));
      }
      f[t + L] = cnt ? sum / (r1 - r0 + 1) : 0;
      fw[t + L] = cnt ? sumW / (r1 - r0 + 1) : 0;
      cover[t + L] = cnt / (r1 - r0 + 1);
    }
    return { f, fw, cover, L, n, d };
  }

  /** Local maxima of the profile that stand out from their surroundings. */
  function fretPeaks({ f, cover, L }) {
    const sm = new Float32Array(f.length);
    for (let i = 1; i < f.length - 1; i++) sm[i] = (f[i - 1] + 2 * f[i] + f[i + 1]) / 4;
    const vals = Array.from(sm).filter((_, i) => cover[i] > 0.9).sort((a, b) => a - b);
    if (vals.length < 50) return [];
    const floor = vals[Math.floor(vals.length * 0.5)], high = vals[Math.floor(vals.length * 0.98)];
    const thr = floor + 0.25 * (high - floor);
    const peaks = [];
    for (let i = 3; i < sm.length - 3; i++) {
      if (cover[i] < 0.9 || sm[i] < thr) continue;
      if (sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1] && sm[i] >= sm[i - 2] && sm[i] >= sm[i + 2] && sm[i] > sm[i - 3] && sm[i] > sm[i + 3]) {
        // sub-pixel position
        const a = sm[i - 1], b = sm[i], c = sm[i + 1], den = a - 2 * b + c;
        peaks.push({ t: i - L + (den < 0 ? 0.5 * (a - c) / den : 0), v: sm[i] });
      }
    }
    // merge peaks closer than 4 px
    const out = [];
    for (const p of peaks) { const q = out[out.length - 1]; if (q && p.t - q.t < 4) { if (p.v > q.v) out[out.length - 1] = p; } else out.push(p); }
    return out;
  }

  /* ---------------- 3. which fret is which ---------------- */
  /**
   * A fret model: where fret n sits along the neck (t). Normally the plain rule
   * t = nut + m·U(n). With the neck tilted towards the camera the near end looks bigger and the gaps
   * no longer shrink by exactly 2^(-1/12); a perspective line t = (a·u + b) / (c·u + 1), u = U(n),
   * fits that. The perspective one is used only when it fits clearly better.
   * pairs = [[fret number, t], …]. Returns { at(n), inv(t) → fret number (fractional), D, dir } or null.
   */
  function model(pairs) {
    if (pairs.length < 2) return null;
    // plain rule by least squares: t = b + m·U(n)
    const m0 = pairs.length, su = pairs.reduce((a, [n]) => a + U(n), 0) / m0, stt = pairs.reduce((a, [, t]) => a + t, 0) / m0;
    const vu = pairs.reduce((a, [n]) => a + (U(n) - su) ** 2, 0);
    if (vu < 1e-9) return null;
    const m = pairs.reduce((a, [n, t]) => a + (U(n) - su) * (t - stt), 0) / vu, b = stt - m * su;
    const plain = { at: n => b + m * U(n), inv: t => -12 * Math.log2(1 - (t - b) / m), D: Math.abs(m), dir: Math.sign(m) || 1 };
    const rms = mdl => Math.sqrt(pairs.reduce((a, [n, t]) => a + (mdl.at(n) - t) ** 2, 0) / pairs.length);
    if (pairs.length < 5 || Math.max(...pairs.map(q => q[0])) - Math.min(...pairs.map(q => q[0])) < 4) return plain;
    // perspective line by least squares: a·u + b − c·u·t = t
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0];
    for (const [n, t] of pairs) {
      const u = U(n), row = [u, 1, -u * t];
      for (let i = 0; i < 3; i++) { y[i] += row[i] * t; for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j]; }
    }
    const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const D0 = det(A);
    if (Math.abs(D0) < 1e-9) return plain;
    const [pa, pb, pc] = [0, 1, 2].map(i => det(A.map((r, k) => r.map((v, j) => (j === i ? y[k] : v)))) / D0);
    // sensible: no blow-up and frets in order between fret −3 and 19
    for (let n = -3; n <= 19; n++) if (pc * U(n) + 1 <= 0.25) return plain;
    const persp = { at: n => (pa * U(n) + pb) / (pc * U(n) + 1), inv: t => -12 * Math.log2(1 - (t - pb) / (pa - pc * t)) };
    const dir = Math.sign(persp.at(5) - persp.at(0)) || 1;
    for (let n = -3; n < 19; n++) if (Math.sign(persp.at(n + 1) - persp.at(n)) !== dir) return plain;
    persp.D = Math.abs(pa - pb * pc); // the plain rule's string length that matches at the nut
    persp.dir = dir;
    return rms(persp) < 0.8 * rms(plain) || rms(plain) > 1.5 && rms(persp) < rms(plain) ? persp : plain;
  }

  /** The perspective line through exactly three numbered frets, or null. */
  function threePoint(pts) {
    const M = pts.map(([n, t]) => [U(n), 1, -U(n) * t]), y = pts.map(([, t]) => t);
    const det = A => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
    const D0 = det(M);
    if (Math.abs(D0) < 1e-12) return null;
    const [a, b, c] = [0, 1, 2].map(i => det(M.map((r, k) => r.map((v, j) => (j === i ? y[k] : v)))) / D0);
    for (let n = -3; n <= 19; n++) if (c * U(n) + 1 <= 0.25) return null;
    const at = n => (a * U(n) + b) / (c * U(n) + 1);
    const dir = Math.sign(at(5) - at(0)) || 1;
    for (let n = -3; n < 19; n++) if (Math.sign(at(n + 1) - at(n)) !== dir) return null;
    return { at, inv: t => -12 * Math.log2(1 - (t - b) / (a - c * t)), D: Math.abs(a - b * c), dir };
  }

  /** Numbers the peaks with a model: [[fret, t], …] for peaks close to a whole fret, and the total misfit. */
  function number(peaks, mdl, tol = 0.12) {
    const byFret = new Map();
    for (const p of peaks) {
      const nf = mdl.inv(p.t);
      if (!Number.isFinite(nf)) continue;
      const k = Math.round(nf), e = Math.abs(nf - k);
      if (k < -1 || k > 19 || e >= tol) continue;
      if (!byFret.has(k) || e < byFret.get(k).e) byFret.set(k, { t: p.t, e });
    }
    const pairs = [...byFret].map(([k, v]) => [k, v.t]).sort((a, b) => a[0] - b[0]);
    return { pairs, err: [...byFret.values()].reduce((a, v) => a + v.e, 0) };
  }

  /**
   * Fits the fret model to the peaks. Rough guesses come from the plain rule through pairs of
   * peaks; the best few dozen are then refined – number the peaks, fit (with perspective if it
   * helps), number again – and the one that explains the most peaks wins. The numbers are only
   * relative here; which fret is really which is settled by anchor().
   */
  function fit(peaks, width, hint = null) {
    if (peaks.length < 4) return null;
    const ts = peaks.map(p => p.t), guesses = [];
    // Following: the last frame already says roughly where the frets are – start from there only
    if (hint) {
      const { nut, D, dir } = hint;
      guesses.push({ g: { at: n => nut + dir * D * U(n), inv: t => -12 * Math.log2(1 - dir * (t - nut) / D), D, dir }, score: 0, nut, D });
    }
    if (!hint) for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < Math.min(ts.length, i + 5); j++) {
      for (const dir of [1, -1]) for (let na = 1; na <= 12; na++) for (let nb = na + 1; nb <= na + 5 && nb <= 19; nb++) {
        const D = (ts[j] - ts[i]) / (dir * (U(nb) - U(na)));
        if (!(D > 0)) continue;
        const nut = ts[i] - dir * D * U(na);
        const g = { at: n => nut + dir * D * U(n), inv: t => -12 * Math.log2(1 - dir * (t - nut) / D), D, dir };
        const { pairs, err } = number(peaks, g, 0.15);
        if (pairs.length >= 4) guesses.push({ g, score: pairs.length - err, nut, D });
      }
    }
    // With a strongly tilted neck the plain rule fits nowhere for long: also guess from three
    // neighbouring lines at a time, as frets n, n+1, n+2 seen in perspective
    if (!hint) for (let i = 0; i + 2 < ts.length; i++) for (let n = 1; n <= 16; n++) {
      const exact = threePoint([[n, ts[i]], [n + 1, ts[i + 1]], [n + 2, ts[i + 2]]]);
      if (!exact) continue;
      const { pairs, err } = number(peaks, exact, 0.15);
      if (pairs.length >= 4) guesses.push({ g: exact, score: pairs.length - err, nut: exact.at(0), D: exact.D });
    }
    guesses.sort((a, b) => b.score - a.score);
    const tried = [];
    let best = null;
    for (const { g, nut, D } of guesses) {
      if (tried.length >= 40) break;
      if (tried.some(q => Math.abs(q.nut - nut) < 3 && Math.abs(Math.log(q.D / D)) < 0.02)) continue;
      tried.push({ nut, D });
      let mdl = g, num = number(peaks, g, 0.15);
      for (let it = 0; it < 3; it++) {
        const m2 = model(num.pairs);
        if (!m2) break;
        mdl = m2; num = number(peaks, mdl, it < 2 ? 0.15 : 0.12);
      }
      if (num.pairs.length < 4) continue;
      // a neck is about 11–19 times as long (string length) as the strings are wide
      const ratio = mdl.D / width, prior = ratio < 10 || ratio > 21 ? 0.5 : 1;
      // frets come one after another: lines left unexplained between numbered frets count against it
      const tlo = Math.min(...num.pairs.map(q => q[1])), thi = Math.max(...num.pairs.map(q => q[1]));
      const used = new Set(num.pairs.map(q => q[1]));
      const skipped = ts.filter(t => t > tlo && t < thi && !used.has(t)).length;
      const score = (num.pairs.length - num.err - 0.7 * skipped) * prior;
      if (!best || score > best.score) best = { score, mdl, pairs: num.pairs, inliers: num.pairs.length };
    }
    return best;
  }

  /**
   * The spacing alone can't tell fret 3 from fret 5 (every stretch of frets looks alike, only
   * bigger or smaller). Renumbering by k – fret n becomes fret n + k – and refitting gives each
   * candidate numbering. Searching: the nut settles it (the last strong peak before the frets stop,
   * on the wide-gap side). Following: the numbering that keeps the nut where it was and the neck
   * the same size.
   */
  function anchor(f, peaks, prof, prev = null) {
    const renumber = k => {
      const mdl = model(f.pairs.map(([n, t]) => [n + k, t]));
      return mdl && { k, mdl, nut: mdl.at(0), D: mdl.D };
    };
    const cands = [];
    for (let k = -8; k <= 8; k++) { const c = renumber(k); if (c) cands.push(c); }
    if (!cands.length) return null;
    const dir = f.mdl.dir;
    if (prev) {
      const prevNutT = prev.nutPx[0] * prof.d[0] + prev.nutPx[1] * prof.d[1];
      // the neck's size in the picture: nut to 5th fret (steadier than the fitted string length)
      const span = c => Math.abs(c.mdl.at(5) - c.nut), prevSpan = prev.span5 || prev.D * U(5);
      for (const c of cands) c.cost = Math.abs(c.nut - prevNutT) / (span(c) / 4.5) + 4 * Math.abs(Math.log(span(c) / prevSpan));
      const keep = cands.reduce((a, c) => (c.cost < a.cost ? c : a));
      const jump = Math.abs(keep.nut - prevNutT) / (span(keep) / 4.5), dS = Math.log(span(keep) / prevSpan);
      // More than half a fret in one frame, or the neck suddenly a quarter bigger or smaller: don't
      // trust this frame. (The size wobbles when a hand hides the first frets; a numbering slip of
      // one fret changes it by only 6 % – the nut's jump catches that.)
      const plausible = jump < 0.5 && Math.abs(dS) < 0.25;
      return { ...f, ...keep, dir, followed: true, plausible, evidence: 0, why: { jump: +jump.toFixed(2), dD: +dS.toFixed(3) } };
    }
    let best = null;
    // the nut may be wider than a fret: look for it with the wide-reach profile too
    const bars = fretPeaks({ f: prof.fw, cover: prof.cover, L: prof.L });
    const lines = [];
    for (const p of [...peaks, ...bars].sort((p, q) => p.t - q.t)) {
      const q = lines[lines.length - 1];
      if (q && p.t - q.t < 3) { if (p.v > q.v) lines[lines.length - 1] = p; } else lines.push({ ...p });
    }
    for (const c of cands) {
      // a line close to where this numbering puts the nut: take it as the nut, and fit again with it
      const gap1 = Math.abs(c.mdl.at(1) - c.nut);
      c.pred = c.nut;
      const close = lines.filter(p => Math.abs(p.t - c.nut) < 0.35 * gap1).sort((p, q) => Math.abs(p.t - c.nut) - Math.abs(q.t - c.nut))[0];
      if (close && Math.abs(close.t - c.nut) > 1) {
        const pairs = f.pairs.map(([n, t]) => [n + c.k, t]).filter(([n]) => n !== 0);
        const m2 = model([...pairs, [0, close.t]]);
        if (m2 && m2.dir === c.mdl.dir) Object.assign(c, { mdl: m2, nut: close.t, D: m2.D });
      }
      const near = lines.filter(p => Math.abs(p.t - c.nut) < Math.max(3, 0.12 * gap1)).sort((p, q) => q.v - p.v);
      const nearV = near.length ? near[0].v : 0;
      // the nut is a wide bar: it stands out much more to the wide look than to the thin one
      const at = (arr, t) => Math.max(...[-1, 0, 1].map(o => arr[Math.round(t) + prof.L + o] || 0));
      const bar = near.length && at(prof.fw, near[0].t) > 1.5 * at(prof.f, near[0].t) + 1;
      // the frets stop at the nut: no lines just where frets −1, −2, −3 would be (a headstock may
      // have bright lines too, but not in the frets' rhythm)
      // (the strongest line at each such place; a faint one counts too – a hand dims frets)
      const byFret = new Map();
      for (const p of lines) {
        if (near.includes(p)) continue;
        const nf = c.mdl.inv(p.t), k = Math.round(nf);
        if (nf > -3.5 && nf < -0.5 && Math.abs(nf - k) < (nf > -1.5 ? 0.25 : 0.15) && !(byFret.get(k)?.v >= p.v)) byFret.set(k, p);
      }
      const beyond = [...byFret.values()];
      // nor a much brighter bar between it and the 1st fret, or as the 1st fret: then this "nut" is
      // a line on the headstock, and the real nut is that bar (a fingertip at the 1st fret makes
      // only faint lines)
      const inside = lines.filter(p => { const nf = c.mdl.inv(p.t); return nf > 0.25 && nf < 1.25 && p.v > 1.75 * nearV; });
      const inImage = prof.cover[Math.round(c.nut) + prof.L] > 0.9;
      c.s = nearV * (bar ? 1.5 : 1) - 0.8 * [...beyond, ...inside].reduce((a, p) => a + Math.max(p.v, 0.5 * nearV), 0) + (inImage ? 0 : -1e9);
      // seen: nothing past it that could be a fret as bright as this (a faint headstock line is fine)
      c.seen = near.length > 0 && !inside.length && !beyond.some(p => p.v > 0.6 * nearV);
      // a nut that is seen beats any that isn't
      if (!best || (c.seen && !best.seen) || (c.seen === best.seen && c.s > best.s)) best = c;
    }
    return { ...f, ...best, dir, nutSeen: !!best.seen, evidence: best.s, plausible: true };
  }

  /**
   * The camera sees the neck at an angle, so the frets don't cross the strings at a right angle in
   * the picture – and with perspective the angle changes along the neck. Measured by reading the
   * picture in two narrow strips, next to the low E and next to the high e string: how far along the
   * neck each fret shows up in each strip. Returns a function: shift along the neck per pixel across
   * it, at position t.
   */
  function slant(G, s, frets) {
    const N = s.rhos.length, g = t => (s.at(N - 1, t) - s.at(0, t)) / (N - 1);
    const top = fretPeaks(profile(G, s, t => s.at(0, t), t => s.at(0, t) + g(t)));
    const bot = fretPeaks(profile(G, s, t => s.at(N - 1, t) - g(t), t => s.at(N - 1, t)));
    const pts = [];
    frets.forEach((t, i) => {
      const gap = Math.min(...[frets[i - 1], frets[i + 1]].filter(x => x != null).map(x => Math.abs(x - t)), 40);
      const near = list => list.reduce((b, q) => (Math.abs(q.t - t) < Math.abs(b.t - t) ? q : b), { t: Infinity });
      const a = near(top), c = near(bot);
      const span = (N - 2) * g(t);
      if (Math.abs(a.t - t) < 0.35 * gap && Math.abs(c.t - t) < 0.35 * gap) pts.push([t, (c.t - a.t) / span]);
    });
    if (pts.length < 3) return () => 0;
    // straight line through (t, slope): the slant may change along the neck
    const m = pts.length, st = pts.reduce((a, p) => a + p[0], 0) / m, ss = pts.reduce((a, p) => a + p[1], 0) / m;
    const vt = pts.reduce((a, p) => a + (p[0] - st) ** 2, 0);
    const k = pts.length >= 4 && vt > 1 ? pts.reduce((a, p) => a + (p[0] - st) * (p[1] - ss), 0) / vt : 0;
    return t => ss + k * (t - st);
  }

  /**
   * Where the fretboard really is, from the frets: a fret wire runs right across the board and stops
   * at its edges. Needed when the strings themselves are hard to see – nylon treble strings on a
   * dark board vanish at night, and the bright wound bass strings plus the neck's edge then pass
   * for all six. For each numbered fret: follow the wire from the strings found outwards, both
   * ways, until it stops; straight lines through those ends are the board's edges. Returns a new
   * strings object (s.at from the board) or null if the frets don't say anything clear.
   */
  function board(G, s, frets, prevEdges = null, nut = null) {
    if (frets.length < 4) return null;
    const N = s.rhos.length, th = s.theta * Math.PI / 180, n = [Math.cos(th), Math.sin(th)], d = [-n[1], n[0]];
    // how much the picture at (t, r) looks like a bright line across the neck: a fret wire (k = 2),
    // or the nut, a wider bar of bone (k = 5)
    const wire = (t, r, k = 2) => {
      let best = 0;
      for (let dt = -1; dt <= 1; dt++) {
        const x = r * n[0] + (t + dt) * d[0], y = r * n[1] + (t + dt) * d[1];
        const c = sample(G, x, y), a = sample(G, x - k * d[0], y - k * d[1]), b = sample(G, x + k * d[0], y + k * d[1]);
        if (Number.isNaN(c) || Number.isNaN(a) || Number.isNaN(b)) return NaN;
        best = Math.max(best, Math.min(c - a, c - b));
      }
      return best;
    };
    const ends = [];
    // The nut spans the board right where the strings start, and a hand rarely hides it: its ends
    // count three times
    const list = frets.map(t => ({ t, k: 2, times: 1 }));
    if (nut != null && !frets.some(t => Math.abs(t - nut) < 3)) list.push({ t: nut, k: 5, times: 3 });
    for (const { t: tf, k, times } of list) {
      const r0 = s.at(0, tf), r1 = s.at(N - 1, tf), W = r1 - r0, rc = (r0 + r1) / 2;
      if (!(W > 3)) continue;
      // the fret's own slant across the neck: the one along which the wire is brightest
      let sl = 0, bestSum = -1;
      for (let q = -0.6; q <= 0.6001; q += 0.04) {
        let sum = 0;
        for (let r = r0; r <= r1; r += 1) { const v = wire(tf + q * (r - rc), r, k); if (!Number.isNaN(v)) sum += v; }
        if (sum > bestSum) { bestSum = sum; sl = q; }
      }
      const inBand = [];
      for (let r = r0; r <= r1; r += 1) { const v = wire(tf + sl * (r - rc), r, k); if (!Number.isNaN(v)) inBand.push(v); }
      if (inBand.length < 4) continue;
      inBand.sort((a, b) => a - b);
      const thr = 0.2 * inBand[inBand.length >> 1];
      if (!(thr > 1)) continue;
      // Walk outwards until the wire is gone for 5 px in a row (it can be dim in a shadow, and where
      // a string crosses it, it doesn't stand out from its sides). The tilt measured over the
      // strings is only roughly right over the whole board, so the walk keeps re-centring on the wire.
      const walk = step => {
        let r = rc, lastOn = rc, miss = 0, drift = 0;
        while (Math.abs(r - rc) < 2.5 * W) {
          r += step;
          const at = tf + sl * (r - rc) + drift;
          const vs = [-1, 0, 1].map(o => wire(at + o, r, k));
          if (vs.some(Number.isNaN)) return null;
          const best = vs.indexOf(Math.max(...vs)), v = vs[best];
          if (v > thr) { lastOn = r; miss = 0; drift += 0.5 * (best - 1); } else if (++miss >= 5) return lastOn;
        }
        return null;
      };
      const lo = walk(-1), hi = walk(1);
      if (lo != null && hi != null) for (let i = 0; i < times; i++) ends.push({ t: tf, lo, hi });
    }
    if (ends.length < 4) return null;
    // straight lines through the ends. A hand over the board cuts some wires short (or carries a
    // bright edge on beyond them): the median of the slopes between all pairs of ends, and the
    // median offset, aren't pulled by a few such ends.
    const med = v => { const q = v.slice().sort((x, y) => x - y); return q[q.length >> 1]; };
    const fitLine = val => {
      const sl = [];
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
        const dt = ends[j].t - ends[i].t;
        if (Math.abs(dt) > 5) sl.push((val(ends[j]) - val(ends[i])) / dt);
      }
      const m = sl.length ? med(sl) : 0, c0 = med(ends.map(p => val(p) - m * p.t));
      return { m, c0 };
    };
    // the board's middle, and its width – which changes only a little along the neck (it is a bit
    // wider towards the body, and perspective makes the near end look bigger)
    const mid = fitLine(p => (p.lo + p.hi) / 2), wid = fitLine(p => p.hi - p.lo);
    const tLo = Math.min(...frets), tHi = Math.max(...frets), wMid = wid.c0 + wid.m * (tLo + tHi) / 2;
    if (!(wMid > 6)) return null;
    const maxM = 0.35 * wMid / Math.max(1, tHi - tLo);
    if (Math.abs(wid.m) > maxM) { wid.m = Math.sign(wid.m) * maxM; wid.c0 = med(ends.map(p => p.hi - p.lo - wid.m * p.t)); }
    let eLo = t => mid.c0 + mid.m * t - (wid.c0 + wid.m * t) / 2, eHi = t => mid.c0 + mid.m * t + (wid.c0 + wid.m * t) / 2;
    // Following: the ends move a little from frame to frame as the hand covers different wires.
    // Blend with the last frame's edges (kept in picture coordinates, so they survive a small turn).
    const toPic = (f, t) => [f(t) * n[0] + t * d[0], f(t) * n[1] + t * d[1]];
    const fromPic = ([[x1, y1], [x2, y2]]) => {
      const ta = x1 * d[0] + y1 * d[1], ra = x1 * n[0] + y1 * n[1], tb = x2 * d[0] + y2 * d[1], rb = x2 * n[0] + y2 * n[1];
      const k = Math.abs(tb - ta) > 1 ? (rb - ra) / (tb - ta) : 0;
      return t => ra + k * (t - ta);
    };
    const tA = frets[0], tB = frets[frets.length - 1], tm = (tA + tB) / 2, W = eHi(tm) - eLo(tm);
    if (prevEdges && W > 0) {
      let [pLo, pHi] = prevEdges.map(fromPic);
      if (Math.abs(pLo(tm) - eLo(tm)) > Math.abs(pHi(tm) - eLo(tm))) [pLo, pHi] = [pHi, pLo]; // the angle flipped
      // close to last time: mostly last time's edge; far off (the neck moved): the new one
      const blend = (e, p) => (Math.abs(e(tm) - p(tm)) < 0.3 * W && Math.abs(e(tA) - p(tA)) < 0.3 * W ? (t => 0.6 * p(t) + 0.4 * e(t)) : e);
      const lo = blend(eLo, pLo), hi = blend(eHi, pHi);
      eLo = lo; eHi = hi;
    }
    // the outer strings sit a little inside the board's edges
    const inset = 0.085;
    const at = (kk, t) => { const a = eLo(t), b = eHi(t), m = inset * (b - a); return a + m + kk * (b - a - 2 * m) / (N - 1); };
    for (const t of [tA, tB]) if (!(eHi(t) - eLo(t) > 6)) return null;
    const edges = [[toPic(eLo, tA), toPic(eLo, tB)], [toPic(eHi, tA), toPic(eHi, tB)]];
    return { ...s, at, ends, edges };
  }

  /* ---------------- all together ---------------- */
  /**
   * Looks for the neck in one picture (ImageData). `prev` = the locked neck from earlier
   * frames ({ theta, nutPx, D }), to follow it instead of searching from scratch.
   * Returns { taps: [nutLowE, nutHighE, fret5LowE, fret5HighE] in 0…1 picture coordinates,
   *           nutSeen, plausible, state, debug } or null.
   */
  function find(img, prev = null) {
    const G = grayOf(img);
    const R = ridges(G);
    // Following: only search angles near the last neck angle (about 11× less work)
    const angles = prev ? Array.from({ length: 17 }, (_, i) => (Math.round(prev.theta) + i - 8 + 180) % 180) : null;
    const H = hough(R, G.w, G.h, angles);
    const coarse = strings(H, G.w);
    if (!coarse) return null;
    let s = fan(R, G, refine(R, G, coarse, H.thr));
    const N = s.rhos.length;
    // the frets along the strings: read the picture, find the fret lines, number them
    const frets = s => {
      const prof = profile(G, s), peaks = fretPeaks(prof);
      const width = s.at(N - 1, 0) - s.at(0, 0);
      // (if the angle crossed 0°/179° since the last frame, "along the neck" now points the other way)
      const turned = prev?.axis && prev.axis[0] * prof.d[0] + prev.axis[1] * prof.d[1] < 0;
      const hint = prev && { nut: prev.nutPx[0] * prof.d[0] + prev.nutPx[1] * prof.d[1], D: prev.D, dir: turned ? -prev.dir : prev.dir };
      let f = fit(peaks, width, hint) || (prev && fit(peaks, width));
      if (f) f = anchor(f, peaks, prof, prev);
      return { prof, peaks, f };
    };
    let { prof, peaks, f } = frets(s);
    if (!f) return { debug: { s, peaks } };
    // The strings seen may not span the board (see board()): the fret wires show where it really
    // is. Used whenever they say something clear, so that frame after frame the same rule applies.
    const b = board(G, s, f.pairs.map(q => q[1]).sort((x, y) => x - y), prev?.edges, f.nut);
    let usedBoard = false;
    if (b) {
      const again = frets(b);
      if (again.f) { ({ prof, peaks, f } = again); s = b; usedBoard = true; }
    }
    const mid = t => (s.at(0, t) + s.at(N - 1, t)) / 2;
    const fretT = f.mdl.at;
    const pairs = f.pairs.map(([n, t]) => [n + f.k, t]);
    const sk = slant(G, s, pairs.map(q => q[1]).sort((x, y) => x - y));
    // a fret's position along the neck, on the line r across it
    const at = (t, r) => t + sk(t) * (r - mid(t));
    const point = (t, r) => { const tt = at(t, r); return [(r * prof.n[0] + tt * prof.d[0]) / G.w, (r * prof.n[1] + tt * prof.d[1]) / G.h]; };
    // Low E is the string nearer the top of the picture (the player's face)
    const yOf = k => point(f.nut, s.at(k, f.nut))[1];
    const [kE, ke] = yOf(0) < yOf(N - 1) ? [0, N - 1] : [N - 1, 0];
    const t5 = fretT(5);
    const onNeck = t => [mid(t) * prof.n[0] + t * prof.d[0], mid(t) * prof.n[1] + t * prof.d[1]];
    const f5Px = onNeck(t5);
    // Following: the 5th fret must stay put too (a slow slip of the numbering moves it by a whole fret)
    let plausible = f.plausible && f.inliers >= 5, f5moved = false;
    if (prev?.f5Px && plausible) {
      const gap5 = Math.abs(fretT(5) - fretT(4));
      if (Math.hypot(f5Px[0] - prev.f5Px[0], f5Px[1] - prev.f5Px[1]) > 0.75 * gap5) { plausible = false; f5moved = true; }
    }
    return {
      taps: [point(f.nut, s.at(kE, f.nut)), point(f.nut, s.at(ke, f.nut)), point(t5, s.at(kE, t5)), point(t5, s.at(ke, t5))],
      nutSeen: !!f.nutSeen, plausible, evidence: f.evidence,
      // what the next frame needs to follow this one (the numbering correction travels with it)
      state: { theta: s.theta, nutPx: onNeck(f.nut), D: f.D, dir: f.dir, axis: prof.d, f5Px, span5: Math.abs(t5 - f.nut), edges: s.edges },
      debug: { s, peaks, fit: f, prof, slant: sk, why: { anchor: f.plausible, inliers: f.inliers, f5moved, usedBoard, ...f.why } },
    };
  }

  /**
   * Finds the neck, then follows it from frame to frame.
   * - Searching: each frame is searched from scratch; once several frames agree on where the
   *   nut is (and so which fret is which), the neck is locked.
   * - Following: each frame only has to confirm a small move; a frame that disagrees sharply
   *   is ignored and the last good position is kept.
   * - Lost for about a second (hand in front, guitar out of the picture): search again.
   * step() returns { status: 'searching' | 'following' | 'holding', taps (or null) }.
   */
  function tracker({ agree = 4, window = 10, lostAfter = 15 } = {}) {
    let locked = null, last = null, lost = 0, cands = [];
    function step(img) {
      if (!locked) {
        const r = find(img);
        if (r?.taps && r.nutSeen) cands.push({ ...r.state, taps: r.taps });
        if (cands.length > window) cands.shift();
        // the biggest group of frames that put the nut in the same place, with the same neck size
        let bestGroup = [];
        for (const c of cands) {
          const g = cands.filter(o => Math.hypot(o.nutPx[0] - c.nutPx[0], o.nutPx[1] - c.nutPx[1]) < 12 && Math.abs(Math.log(o.span5 / c.span5)) < 0.1);
          if (g.length > bestGroup.length) bestGroup = g;
        }
        if (bestGroup.length >= agree) {
          const c = bestGroup[bestGroup.length - 1];
          locked = { theta: c.theta, nutPx: c.nutPx, D: c.D, dir: c.dir, axis: c.axis, span5: c.span5, edges: c.edges };
          last = c.taps; lost = 0; cands = [];
          return { status: 'following', taps: last };
        }
        return { status: 'searching', taps: null };
      }
      const r = find(img, locked);
      if (r?.taps && r.plausible) {
        locked = r.state; last = r.taps; lost = 0;
        return { status: 'following', taps: last };
      }
      if (++lost > lostAfter) { locked = null; last = null; cands = []; return { status: 'searching', taps: null }; }
      return { status: 'holding', taps: last, why: !r ? 'no strings' : !r.taps ? 'no frets' : r.debug?.why };
    }
    /**
     * The fret numbering is off by `shift` frets (from matching the player's hand to a chord):
     * what was called fret n is really fret n + shift. Applies from the next frame on.
     * taps: the four points in the new numbering – kept as the last good position, so a frame
     * that can't be trusted right afterwards doesn't bring the old numbering back.
     */
    function renumber(shift, taps = null) {
      if (!locked || !shift) return;
      if (taps) last = taps.map(p => [...p]);
      // Move the remembered nut and string length to the new numbering (see find(): nut_r = nut + dir·(D − D_r))
      const Dr = locked.D * 2 ** (shift / 12), move = locked.dir * (locked.D - Dr);
      locked = { ...locked, D: Dr, f5Px: null, span5: null,
        nutPx: [locked.nutPx[0] + move * locked.axis[0], locked.nutPx[1] + move * locked.axis[1]] };
    }
    return { step, renumber, reset() { locked = null; last = null; lost = 0; cands = []; }, get locked() { return !!locked; } };
  }

  let canvas = null;
  /** A video frame (or canvas) scaled down to the working size, as ImageData. */
  function shrink(source, sw, sh) {
    const scale = WORK / sw, w = WORK, h = Math.round(sh * scale);
    canvas ??= (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  }

  return { find, tracker, shrink, U, RATIO, _internals: { grayOf, ridges, hough, strings, refine, profile, fretPeaks, model, number, fit, anchor, slant, fan } };
})();
