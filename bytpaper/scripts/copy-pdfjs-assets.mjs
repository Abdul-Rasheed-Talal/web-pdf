// Self-host PDF.js standard fonts + cMaps (needed for correct rendering of
// non-embedded fonts and CJK/RTL docs). Copied from the pinned pdfjs-dist
// package at build time; fetched lazily by PDF.js only when a doc needs them.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
const src = new URL('../node_modules/pdfjs-dist/', import.meta.url).pathname;
const dest = new URL('../public/pdfjs/', import.meta.url).pathname;
mkdirSync(dest, { recursive: true });
for (const dir of ['standard_fonts', 'cmaps']) {
  if (existsSync(src + dir)) cpSync(src + dir, dest + dir, { recursive: true });
}
if (existsSync(src + 'LICENSE')) cpSync(src + 'LICENSE', dest + 'LICENSE-pdfjs.txt');
console.log('pdfjs assets copied to public/pdfjs/');
