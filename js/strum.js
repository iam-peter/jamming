'use strict';
/* =====================================================================
   Strum detection, shared by "Check my chord" and the camera coach.
   Listens through the microphone and hands over about a third of a
   second of sound from right after each strum, for ear.js to analyse.
   ===================================================================== */
const Strum = (() => {
  let ctx = null, analyser = null, buf = null, timer = null, handlers = null;
  let levels = [], lastOnset = 0, captureAt = 0;

  function rmsTail(n) {
    let s = 0;
    for (let i = buf.length - n; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / n);
  }

  function tick() {
    const now = performance.now();
    analyser.getFloatTimeDomainData(buf);
    if (captureAt && now >= captureAt) {
      captureAt = 0;
      handlers.onStrum(buf, ctx.sampleRate);
      return;
    }
    // A strum = the sound suddenly gets much louder than a moment ago
    const level = rmsTail(1024);
    const before = levels.length >= 4 ? levels[levels.length - 4] : level;
    levels.push(level);
    if (levels.length > 20) levels.shift();
    if (!captureAt && level > 0.01 && level > before * 3 && now - lastOnset > 700) {
      lastOnset = now;
      // Wait until the analyser's buffer holds only sound from after the strum
      captureAt = now + (1000 * buf.length) / ctx.sampleRate + 60;
      handlers.onHeard?.();
    }
  }

  /**
   * Starts listening. handlers:
   *   onStrum(samples, sampleRate) – the sound right after a strum
   *   onHeard()                    – a strum just started (optional)
   *   onStop()                     – listening ended, for whatever reason
   * Throws an Error with a friendly message if the microphone can't start.
   */
  async function start(h) {
    // 16384 samples ≈ a third of a second: fine enough to tell neighbouring notes apart
    ({ ctx, analyser } = await Mic.open(16384, stopped));
    handlers = h;
    buf = new Float32Array(analyser.fftSize);
    levels = [];
    captureAt = 0;
    timer = setInterval(tick, 30);
  }

  /** The microphone was closed – by us, by another page, or because the app went to the background. */
  function stopped() {
    clearInterval(timer);
    timer = null;
    ctx = analyser = null;
    captureAt = 0;
    const h = handlers;
    handlers = null;
    h?.onStop?.();
  }

  const stop = () => Mic.close();

  return { start, stop };
})();
