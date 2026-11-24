'use strict';
/* =====================================================================
   Hand tracking with Google MediaPipe – runs on the device, nothing is
   uploaded. The Android app carries the library and the hand model
   (copied in by scripts/copy-web.mjs), so it works offline; the website
   fetches them from the internet the first time (about 23 MB).
   ===================================================================== */
const Hands = (() => {
  const VERSION = '1.2.3'; // keep in step with @mediapipe/tasks-vision in package.json
  const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  let landmarker = null, loading = null;

  const inApp = () => !!window.Capacitor?.isNativePlatform?.();

  /** Loads the tracker once; resolves when it's ready. */
  function load() {
    loading ??= (async () => {
      const base = inApp() ? new URL('vendor/mediapipe', location.href).href : CDN;
      const vision = await import(`${base}/vision_bundle.mjs`);
      const files = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
      const options = delegate => ({
        baseOptions: { modelAssetPath: inApp() ? `${base}/hand_landmarker.task` : MODEL, delegate },
        runningMode: 'VIDEO', numHands: 2,
      });
      // The graphics chip is faster; fall back to the processor where it isn't available
      try { landmarker = await vision.HandLandmarker.createFromOptions(files, options('GPU')); }
      catch (e) { landmarker = await vision.HandLandmarker.createFromOptions(files, options('CPU')); }
    })().catch(err => { loading = null; throw err; });
    return loading;
  }

  /** Hands in the current video frame: { landmarks: [21 points per hand], worldLandmarks: [...] }. */
  const detect = (video, time) => landmarker.detectForVideo(video, time);

  return { load, detect };
})();
