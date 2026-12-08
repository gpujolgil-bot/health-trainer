// Prepara la carpeta www/ per a Capacitor a partir de l'app web, sense modificar-la.
import { mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
const out = 'www';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync('foods.js', `${out}/foods.js`);
copyFileSync('native/config.android.js', `${out}/config.js`);
copyFileSync('native/personal.js', `${out}/personal.js`);
copyFileSync('native/privacy.html', `${out}/privacypolicy.html`);
copyFileSync('node_modules/@capacitor/core/dist/capacitor.js', `${out}/capacitor.js`);
let html = readFileSync('index.html', 'utf8');
const tag = '<script src="capacitor.js"></script>\n<script src="personal.js"></script>\n</body>';
if (!html.includes('</body>')) throw new Error('index.html sense </body>');
html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, tag);
writeFileSync(`${out}/index.html`, html);
console.log('www/ preparat');
