// Copies the web app into www/, the folder Capacitor packs into the Android app.
// The site itself stays at the repo root, so GitHub Pages keeps working unchanged.
import { cpSync, rmSync, mkdirSync } from 'node:fs';

const FILES = ['index.html', 'css', 'js'];

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of FILES) cpSync(f, `www/${f}`, { recursive: true });
console.log(`Copied ${FILES.join(', ')} to www/`);
