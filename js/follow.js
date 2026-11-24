'use strict';
/* =====================================================================
   Play-along: which of two chords is the guitar playing right now?
   The sound is boiled down to "how loud is each note from low E to
   high E", and compared with what each chord shape should sound like
   (every string's note plus its overtones). The better match wins.
   Uses Ear.spectrum from ear.js.
   ===================================================================== */
const Follow = (() => {
  const LO = 40, HI = 88;            // MIDI range looked at: low E (E2) … E6
  const N = HI - LO + 1;
  const HARMONICS = 6;

  /** How strongly each note E2…E6 sounds, on a log scale, 0 = not above the background. */
  function profile(samples, sampleRate) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    if (Math.sqrt(sum / samples.length) < 0.004) return null;
    const { mag, binHz } = Ear.spectrum(samples, sampleRate);
    const raw = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      const f = 440 * 2 ** ((LO + n - 69) / 12);
      const lo = Math.max(1, Math.floor(f * 2 ** (-0.4 / 12) / binHz)), hi = Math.ceil(f * 2 ** (0.4 / 12) / binHz);
      let m = 0;
      for (let b = lo; b <= hi && b < mag.length; b++) m = Math.max(m, mag[b]);
      raw[n] = m;
    }
    const floor = Float64Array.from(raw).sort()[N >> 1] || 1e-12;
    return raw.map(m => Math.max(0, Math.log(m / floor)));
  }

  /** What a chord shape should sound like, in the same form as profile(). */
  function template(frets, openMidi) {
    const t = new Float64Array(N);
    frets.forEach((f, i) => {
      if (f == null) return;
      const midi = openMidi[i] + f;
      for (let k = 1; k <= HARMONICS; k++) {
        const n = Math.round(midi + 12 * Math.log2(k)) - LO;
        if (n >= 0 && n < N) t[n] += 1 / k;
      }
    });
    return t;
  }

  function similarity(a, b) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < N; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
    return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
  }

  /**
   * Scores (0…1) for each candidate chord, or null when it's quiet.
   * A candidate is one shape (frets) or a list of shapes of the same chord –
   * then the best-matching shape counts, so it doesn't matter which one is played.
   */
  function scores(samples, sampleRate, candidates, openMidi) {
    const p = profile(samples, sampleRate);
    return p && candidates.map(c => {
      const shapes = Array.isArray(c[0]) || c[0] === undefined ? c : [c];
      return Math.max(...shapes.map(frets => similarity(p, template(frets, openMidi))));
    });
  }

  /**
   * Decides when to move on to the next chord. Feed it the scores of
   * [current, next] a few times a second; it says true once the next chord
   * has clearly won `need` times in a row. One lucky reading while the old
   * chord is still ringing isn't enough.
   */
  function tracker({ margin = 0.04, need = 2, min = 0.45 } = {}) {
    let wins = 0;
    return {
      step(sc) {
        if (sc && sc[1] > min && sc[1] - sc[0] > margin) wins++;
        else wins = 0;
        if (wins >= need) { wins = 0; return true; }
        return false;
      },
      reset() { wins = 0; },
    };
  }

  return { profile, template, similarity, scores, tracker };
})();
