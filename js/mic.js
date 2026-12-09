'use strict';
/* =====================================================================
   The microphone, shared by the tuner and the chord check.
   Only one of them listens at a time, and nothing listens while the
   app is in the background.
   ===================================================================== */
const Mic = (() => {
  let ctx = null, stream = null, analyser = null, onLost = null;

  /**
   * Starts listening. `fftSize` = how many samples the analyser keeps.
   * `lost` is called if the microphone is taken away (app hidden, or the
   * other part of the app starts listening).
   * Returns { ctx, analyser }; throws an Error with a friendly message.
   */
  async function open(fftSize, lost) {
    close();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t use the microphone.');
    let s;
    try {
      // Phone "voice" filters bend the pitch and fade out held notes – switch them off
      s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (err) {
      throw new Error(err.name === 'NotAllowedError'
        ? 'The microphone is blocked. Allow it for Jamming in your phone’s or browser’s settings, then try again.'
        : err.name === 'NotFoundError' ? 'No microphone found.' : 'The microphone could not be started.');
    }
    close(); // in case another open() finished while we waited
    stream = s;
    ctx = new AudioContext();
    await ctx.resume();
    analyser = ctx.createAnalyser();
    analyser.fftSize = fftSize;
    analyser.smoothingTimeConstant = 0;
    ctx.createMediaStreamSource(stream).connect(analyser);
    onLost = lost;
    if (typeof Log !== 'undefined') Log.listening(true); // the practice log counts this time
    return { ctx, analyser };
  }

  /** Stops listening and frees the microphone. */
  function close() {
    if (stream && typeof Log !== 'undefined') Log.listening(false);
    stream?.getTracks().forEach(t => t.stop());
    ctx?.close();
    stream = ctx = analyser = null;
    const cb = onLost;
    onLost = null;
    cb?.();
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });

  return { open, close };
})();
