'use strict';
/* =====================================================================
   Capo helper: would these chords be easier with a capo?
   A capo on fret n raises every string by n frets, so each chord can be
   played as the shape of the chord n frets lower. The helper looks for
   the fret where the most chords turn into plain open-position shapes.
   ===================================================================== */
const Capo = (() => {
  // Open-position chords a beginner learns first, as 'root:type' (root 0 = C)
  const EASY = new Set([
    '0:', '2:', '4:', '7:', '9:',            // C D E G A
    '2:m', '4:m', '9:m',                     // Dm Em Am
    '2:7', '4:7', '7:7', '9:7', '11:7', '0:7', // D7 E7 G7 A7 B7 C7
    '4:m7', '9:m7', '2:m7',                  // Em7 Am7 Dm7
    '0:maj7', '5:maj7', '2:sus2', '9:sus2', '2:sus4', '9:sus4', '4:sus4',
  ]);
  const MAX_FRET = 7; // higher up the shapes get cramped

  const mod = n => ((n % 12) + 12) % 12;
  const id = c => mod(c.root) + ':' + c.type;
  const isEasy = c => EASY.has(id(c));

  /** The chord shapes to finger with a capo on `fret`. */
  const shapes = (chords, fret) => chords.map(c => ({ root: mod(c.root - fret), type: c.type }));
  const easyCount = list => list.filter(isEasy).length;

  /**
   * chords: [{ root, type }] – each different chord once.
   * Returns { fret, shapes, easy, easyNow, total } for the best capo position,
   * or null when no capo makes more chords easy than playing without one.
   * Ties go to the lowest fret.
   */
  function suggest(chords) {
    const easyNow = easyCount(chords);
    let best = null;
    for (let fret = 1; fret <= MAX_FRET; fret++) {
      const sh = shapes(chords, fret), easy = easyCount(sh);
      if (easy > easyNow && (!best || easy > best.easy)) best = { fret, shapes: sh, easy, easyNow, total: chords.length };
    }
    return best;
  }

  return { suggest, shapes, isEasy, MAX_FRET };
})();
