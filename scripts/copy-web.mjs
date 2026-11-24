// Copies the web app into www/, the folder Capacitor packs into the Android app.
// The site itself stays at the repo root, so GitHub Pages keeps working unchanged.
//
// The app also gets MediaPipe hand tracking (the camera coach), so it works offline:
// the library comes from node_modules, the hand model is downloaded once from
// Google's model storage and kept in .cache/ (not committed – it's 8 MB).
// The website loads both from the internet instead (see js/hands.js).
import { cpSync, rmSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';

const FILES = ['index.html', 'css', 'js'];
const MP = 'node_modules/@mediapipe/tasks-vision';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL = '.cache/hand_landmarker.task';

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of FILES) cpSync(f, `www/${f}`, { recursive: true });

if (!existsSync(MODEL)) {
  console.log('Downloading the hand model (once)…');
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Hand model download failed: ${res.status}`);
  mkdirSync('.cache', { recursive: true });
  writeFileSync(MODEL, Buffer.from(await res.arrayBuffer()));
}
const out = 'www/vendor/mediapipe';
mkdirSync(`${out}/wasm`, { recursive: true });
cpSync(`${MP}/vision_bundle.mjs`, `${out}/vision_bundle.mjs`);
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cpSync(`${MP}/wasm/${f}`, `${out}/wasm/${f}`);
cpSync(MODEL, `${out}/hand_landmarker.task`);

console.log(`Copied ${FILES.join(', ')} and hand tracking to www/`);
