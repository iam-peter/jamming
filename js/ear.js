'use strict';
/* =====================================================================
   Chord check: listens to one strum and works out, string by string,
   what rang and what didn't.

   The sound is split into its frequencies (FFT). Every string's note
   has a known frequency, so we look for it there. Two things make this
   tricky, and the code is honest about both:
   - A string an octave above another one shares all of its frequencies
     with the lower string, so by ear alone it can't be told apart.
     Those strings are reported as "unsure" instead of guessed.
   - Every note also sounds its overtones (2×, 3×, 4× … its frequency).
     An overtone is not a wrong note, so it's never reported as one.
   ===================================================================== */
const Ear = (() => {
  const PARTIALS = 12;       // overtones a string rings with (they get crowded high up)
  const MATCH = 35;          // cents: how close counts as "the same note"
  const TUNE_SEARCH = 60;    // cents: further off than this is a wrong note, not a tuning issue
  const OUT_OF_TUNE = 22;    // cents: more than this = tell the player to tune
  const LO_HZ = 60, HI_HZ = 2500;

  const freqOf = midi => 440 * 2 ** ((midi - 69) / 12);
  const OVERTONES = Array.from({ length: PARTIALS }, (_, j) => j + 1);
  const cents = (f, ref) => 1200 * Math.log2(f / ref);
  const db = x => 10 ** (x / 20);

  /* ---------------- spectrum ---------------- */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1, ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  /** Magnitude spectrum, Hann-windowed and zero-padded to twice the length for finer steps. */
  function spectrum(samples, sampleRate) {
    let n = 1;
    while (n < samples.length * 2) n <<= 1;
    const re = new Float64Array(n), im = new Float64Array(n), len = samples.length;
    for (let i = 0; i < len; i++) re[i] = samples[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (len - 1)));
    fft(re, im);
    const mag = new Float64Array(n >> 1);
    for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]);
    return { mag, binHz: sampleRate / n };
  }

  /** Strongest point within ±c cents of f: { mag, freq, real } – real = a true peak, not the slope of one outside. */
  function peakNear(spec, f, c) {
    const { mag, binHz } = spec;
    let lo = Math.floor(f * 2 ** (-c / 1200) / binHz), hi = Math.ceil(f * 2 ** (c / 1200) / binHz);
    lo = Math.max(1, lo); hi = Math.min(mag.length - 2, hi);
    let best = lo;
    for (let b = lo + 1; b <= hi; b++) if (mag[b] > mag[best]) best = b;
    const real = best > lo && best < hi && mag[best] >= mag[best - 1] && mag[best] >= mag[best + 1];
    return { mag: mag[best], freq: interp(spec, best), real };
  }

  /** Frequency of a peak between two bins (parabola through the log magnitudes). */
  function interp({ mag, binHz }, b) {
    const a = Math.log(mag[b - 1] + 1e-12), m = Math.log(mag[b] + 1e-12), c = Math.log(mag[b + 1] + 1e-12);
    const den = a - 2 * m + c;
    return (b + (den < 0 ? 0.5 * (a - c) / den : 0)) * binHz;
  }

  /* ---------------- the check ---------------- */
  /**
   * samples:   audio right after a strum (about a third of a second)
   * frets:     the chord shape, low E → high e, null = don't play
   * openMidi:  the open strings (standard tuning)
   * chordPcs:  the chord's notes as pitch classes (0 = C … 11 = B)
   *
   * Returns null if nothing was played, otherwise
   * { strings: [{ state, midi, cents, heard }], wrong: [{ pc, midi, freq }] }
   * state: 'ok'      rings as it should
   *        'missing' doesn't ring
   *        'wrong'   plays another note (`heard`, a MIDI number) – finger on the wrong fret
   *        'tune'    rings but out of tune by `cents`
   *        'unsure'  can't be told apart from another string an octave lower
   *        'muted'   not played, as it should be
   *        'extra'   should be silent but rings
   * wrong: notes that don't belong and couldn't be pinned to a string
   */
  function analyse(samples, sampleRate, frets, openMidi, chordPcs) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    if (Math.sqrt(sum / samples.length) < 0.003) return null;

    const spec = spectrum(samples, sampleRate);
    const { mag, binHz } = spec;
    const band = [];
    for (let b = Math.ceil(LO_HZ / binHz); b <= HI_HZ / binHz; b++) band.push(mag[b]);
    const sorted = Float64Array.from(band).sort();
    const floor = sorted[sorted.length >> 1];
    const top = sorted[sorted.length - 1];
    // "Heard" = clearly above the background and not lost far below the loudest note
    const heard = m => m > floor * db(14) && m > top * db(-38);

    const played = frets.map((f, i) => (f == null ? null : { i, midi: openMidi[i] + f, freq: freqOf(openMidi[i] + f) }))
      .filter(Boolean);
    // Is the k-th overtone of string s also an overtone of another played string?
    const shared = (s, k) => played.some(o => o !== s && OVERTONES.some(j => Math.abs(cents(k * s.freq, j * o.freq)) < MATCH));
    const isOvertone = (f, tol) => played.some(o => OVERTONES.some(j => Math.abs(cents(f, j * o.freq)) < tol));

    const strings = frets.map((f, i) => {
      if (f == null) {
        // A string that should stay silent: is it ringing anyway?
        const open = freqOf(openMidi[i]);
        const masked = isOvertone(open, MATCH);
        const p = peakNear(spec, open, MATCH);
        return { state: !masked && p.real && heard(p.mag) && p.mag > top * db(-20) ? 'extra' : 'muted', midi: openMidi[i] };
      }
      const s = played.find(o => o.i === i);
      // Its own note and first overtone only: higher up, other strings' overtones crowd in
      const evidence = [1, 2].filter(k => !shared(s, k));
      if (!evidence.length) return { state: 'unsure', midi: s.midi };
      if (evidence.some(k => { const p = peakNear(spec, k * s.freq, MATCH); return p.real && heard(p.mag); })) {
        // Ringing. If its own note stands alone, check the tuning too.
        if (evidence[0] === 1) {
          const p = peakNear(spec, s.freq, TUNE_SEARCH);
          const off = cents(p.freq, s.freq);
          if (p.real && heard(p.mag) && Math.abs(off) > OUT_OF_TUNE && Math.abs(off) <= TUNE_SEARCH) {
            return { state: 'tune', midi: s.midi, cents: off };
          }
        }
        return { state: 'ok', midi: s.midi };
      }
      // Not where it should be – maybe it's there but badly out of tune
      if (evidence[0] === 1) {
        const p = peakNear(spec, s.freq, TUNE_SEARCH);
        const off = cents(p.freq, s.freq);
        if (p.real && heard(p.mag) && Math.abs(off) <= TUNE_SEARCH) return { state: 'tune', midi: s.midi, cents: off };
      }
      return { state: 'missing', midi: s.midi };
    });

    // Strong notes that are neither part of the chord nor an overtone of a played string
    const wrong = [];
    // Up to 1000 Hz covers every fretted chord note; above that it's mostly overtones
    const loB = Math.ceil(75 / binHz), hiB = Math.floor(1000 / binHz);
    for (let b = loB; b <= hiB; b++) {
      const m = mag[b];
      if (m < top * db(-22) || m < floor * db(20)) continue;
      if (!(m >= mag[b - 1] && m >= mag[b + 1] && m >= mag[b - 2] && m >= mag[b + 2])) continue;
      const f = interp(spec, b);
      const midi = 69 + 12 * Math.log2(f / 440), near = Math.round(midi);
      if (Math.abs(midi - near) * 100 < MATCH && chordPcs.includes(((near % 12) + 12) % 12)) continue;
      if (isOvertone(f, MATCH + 10)) continue;
      // …nor an overtone of a wrong note found further down
      if (wrong.some(w => OVERTONES.slice(1).some(j => Math.abs(cents(f, j * w.freq)) < MATCH + 10))) continue;
      const pc = ((near % 12) + 12) % 12;
      if (!wrong.some(w => w.pc === pc)) wrong.push({ pc, midi: near, freq: f });
    }

    // A wrong note a fret or two away from a string that isn't heard: that string's finger is on the wrong fret
    for (const w of [...wrong]) {
      let best = -1;
      strings.forEach((st, i) => {
        if (!['missing', 'unsure'].includes(st.state)) return;
        const d = Math.abs(w.midi - st.midi);
        if (d >= 1 && d <= 2 && (best < 0 || d < Math.abs(w.midi - strings[best].midi))) best = i;
      });
      if (best >= 0) {
        strings[best] = { state: 'wrong', midi: strings[best].midi, heard: w.midi };
        wrong.splice(wrong.indexOf(w), 1);
      }
    }
    return { strings, wrong };
  }

  return { analyse, spectrum, fft };
})();
