// Puts the page together in dist/site: the page itself, plus the same monsters the game uses.
import { cpSync, copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
cpSync(at('site'), at('dist/site'), { recursive: true });
mkdirSync(at('dist/site/src'), { recursive: true });
for (const name of ['monsters.js', 'render.js', 'words.js']) copyFileSync(at(`src/${name}`), at(`dist/site/src/${name}`));
copyFileSync(at('assets/icon.png'), at('dist/site/icon.png'));
console.log('Made dist/site');
