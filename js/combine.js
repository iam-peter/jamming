'use strict';
/* =====================================================================
   Sound + camera together. The chord check (ear.js) hears WHAT is wrong
   – a string that doesn't ring, a wrong note. The camera (neck.js) sees
   WHERE the fingers are. Put together, the app can say WHY:
   "The G string doesn't ring – your middle finger is lying on it."

   The camera can't see whether a finger touches a string or just passes
   over it. That's exactly what the sound tells: if the string is silent
   and a finger is over it, the finger is touching it.
   ===================================================================== */
const Combine = (() => {
  const NAMES = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  const FINGER = ['', 'index', 'middle', 'ring', 'little'];
  const FLAT = 12; // degrees: a last joint bent less than this is "flat"

  /**
   * r:      Ear.analyse() result
   * voicing: { frets, fingers, barre } – the shape the player is meant to play
   * pl:     Neck.places() for the fretting hand, or null if the camera can't help
   * Returns { tips: [html], explained: [string indexes the camera explained] }
   */
  function explain(r, voicing, pl, flats = false) {
    const tips = [], explained = [];
    if (!pl) return { tips, explained };
    const { frets, fingers, barre } = voicing;
    const played = frets.filter(f => f != null && f > 0);
    const maxFret = played.length ? Math.max(...played) : 3;
    // Is a point of the hand over string s, in the part of the neck where the chord is played?
    const over = (p, s) => Math.abs(p.stringPos - s) < 0.55 && p.fretPos > 0.2 && p.fretPos < maxFret + 1.5;
    const tipOn = s => pl.filter(f => Math.abs(f.tip.stringPos - s) < 0.55 && f.tip.fretPos > 0.2);
    const name = k => `your <b>${FINGER[k]} finger</b>`;
    const note = m => T.niceNote(m, flats);

    r.strings.forEach((st, s) => {
      const want = frets[s], k = fingers[s];
      if (st.state === 'missing' && want === 0) {
        // An open string that doesn't ring: which finger lies on it?
        const culprit = pl.filter(f => over(f.tip, s) || over(f.dip, s))
          .sort((a, b) => Math.abs(a.dip.stringPos - s) - Math.abs(b.dip.stringPos - s))[0];
        if (culprit) {
          const own = fingers.map((f, i) => (f === culprit.finger ? NAMES[i] : null)).filter(Boolean);
          const where = own.length ? `only touches the ${own.join(' and ')} string${own.length > 1 ? 's' : ''}` : 'stays off this string';
          tips.push(`The <b>${NAMES[s]}</b> string doesn’t ring – ${name(culprit.finger)} is lying on it. Arch that finger so it ${where}.`);
          explained.push(s);
        }
      } else if (st.state === 'missing' && want > 0 && k) {
        const f = pl[k - 1];
        const inPlace = Math.abs(f.tip.stringPos - s) < 0.6 && f.tip.fretPos > want - 1.15 && f.tip.fretPos <= want + 0.3;
        if (barre && barre.finger === k) {
          tips.push(`The <b>${NAMES[s]}</b> string doesn’t ring under ${name(k)} (the barre). Press a bit harder and roll the finger slightly onto its bony side.`);
        } else if (!inPlace) {
          tips.push(`The <b>${NAMES[s]}</b> string doesn’t ring – ${name(k)} is on the ${NAMES[Math.max(0, Math.min(5, f.tip.string))]} string, fret ${f.tip.fret}. It belongs on the ${NAMES[s]} string, fret ${want}.`);
        } else if (f.bend != null && f.bend < FLAT) {
          tips.push(`${name(k)[0].toUpperCase() + name(k).slice(1)} is in the right place, but lies flat, so the <b>${NAMES[s]}</b> string doesn’t ring. Press with the very tip.`);
        } else {
          tips.push(`${name(k)[0].toUpperCase() + name(k).slice(1)} is in the right place, but the <b>${NAMES[s]}</b> string doesn’t ring. Press a little harder, right behind the fret wire.`);
        }
        explained.push(s);
      } else if (st.state === 'wrong') {
        // The string plays another note: which finger is pressing it, and where?
        const pressing = (k ? [pl[k - 1]] : []).concat(tipOn(s)).find(f => Math.abs(f.tip.stringPos - s) < 0.55);
        if (!pressing) return;
        if (want === 0) {
          tips.push(`The <b>${NAMES[s]}</b> string should ring open, but ${name(pressing.finger)} is pressing it at fret ${pressing.tip.fret} (it sounds ${note(st.heard)}). Lift it off that string.`);
        } else if (pressing.finger === k) {
          tips.push(`The <b>${NAMES[s]}</b> string plays ${note(st.heard)} instead of ${note(st.midi)} – ${name(k)} is at fret ${pressing.tip.fret}, it belongs at fret ${want}.`);
        } else {
          tips.push(`The <b>${NAMES[s]}</b> string plays ${note(st.heard)} – ${name(pressing.finger)} is pressing it at fret ${pressing.tip.fret}. That string is the ${FINGER[k]} finger’s, at fret ${want}.`);
        }
        explained.push(s);
      }
    });
    return { tips, explained };
  }

  return { explain };
})();
