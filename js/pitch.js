'use strict';
/* =====================================================================
   Pitch detection for the tuner.
   YIN (de Cheveigné & Kawahara, 2002): find the time shift after which
   the sound repeats itself best – that shift is one period of the note.
   ===================================================================== */
const Pitch = (() => {
  /**
   * Finds the main pitch in a buffer of audio samples (-1 … 1).
   * Returns { freq, clarity } or null when there is no clear note
   * (silence, noise, or two notes ringing at once).
   */
  function detect(buf, sampleRate, opts = {}) {
    const { minFreq = 60, maxFreq = 1200, threshold = 0.15, minLevel = 0.004 } = opts;
    const n = buf.length;

    // Too quiet: nothing is being played
    let sum = 0;
    for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
    if (Math.sqrt(sum / n) < minLevel) return null;

    const maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(n / 2));
    const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
    const win = n - maxTau - 1; // room for every shift up to maxTau + 1

    // How different is the sound from itself, shifted by tau samples?
    const d = new Float32Array(maxTau + 2);
    for (let tau = 1; tau <= maxTau + 1; tau++) {
      let s = 0;
      for (let i = 0; i < win; i++) {
        const x = buf[i] - buf[i + tau];
        s += x * x;
      }
      d[tau] = s;
    }
    // Normalise, so the threshold works for loud and soft notes alike
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= maxTau + 1; tau++) {
      running += d[tau];
      d[tau] = running ? (d[tau] * tau) / running : 1;
    }

    // The first shift where the sound clearly repeats = one period
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) {
      if (d[t] < threshold) {
        while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) return null;

    // Between two samples: fit a parabola through the dip for sub-sample accuracy
    const a = d[tau - 1], b = d[tau], c = d[tau + 1];
    const den = a + c - 2 * b;
    const shift = den > 0 ? (a - c) / (2 * den) : 0;
    return { freq: sampleRate / (tau + shift), clarity: 1 - b };
  }

  /** MIDI note number (A4 = 69) as a fraction, e.g. 45.1 = A2 plus 10 cents. */
  const midiOf = freq => 69 + 12 * Math.log2(freq / 440);
  const freqOf = midi => 440 * 2 ** ((midi - 69) / 12);
  /** How far `freq` is from `target`, in cents (100 cents = one fret). */
  const centsOff = (freq, target) => 1200 * Math.log2(freq / target);

  return { detect, midiOf, freqOf, centsOff };
})();
