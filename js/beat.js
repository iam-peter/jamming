'use strict';
/* =====================================================================
   The silent beat: a light that walks through a strumming or picking
   pattern at the style's tempo, so you can see when each stroke falls.
   No sound – this book has none on purpose.
   ===================================================================== */
const Beat = (() => {
  const MIN = 40, MAX = 200;
  const clamp = bpm => Math.min(MAX, Math.max(MIN, Math.round(bpm)));

  /**
   * Swing: the first half of every beat lasts twice as long as the second
   * ("long – short"). Maps a position inside the bar (0…1) on the clock to
   * the position in the written pattern.
   */
  function swung(barPos) {
    const b = barPos * 4, whole = Math.floor(b), f = b - whole;
    const g = f < 2 / 3 ? f * 0.75 : 0.5 + (f - 2 / 3) * 1.5;
    return (whole + g) / 4;
  }

  /**
   * Which cell of a one-bar pattern is lit `elapsed` ms after the start.
   * cells = how many steps the bar is written in (8 or 16); a bar is 4 beats.
   */
  function cell(elapsed, bpm, cells, swing) {
    const bar = 4 * 60000 / bpm;
    let pos = (((elapsed % bar) + bar) % bar) / bar;
    if (swing) pos = swung(pos);
    return Math.min(cells - 1, Math.floor(pos * cells + 1e-9));
  }

  return { cell, swung, clamp, MIN, MAX };
})();
