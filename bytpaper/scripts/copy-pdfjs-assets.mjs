// Self-host PDF.js standard fonts + cMaps (needed for correct rendering of
// non-embedded fonts and CJK/RTL docs). Copied from the pinned pdfjs-dist
// package at build time; fetched lazily by PDF.js only when a doc needs them.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const src = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));
const dest = fileURLToPath(new URL('../public/pdfjs/', import.meta.url));
mkdirSync(dest, { recursive: true });
for (const dir of ['standard_fonts', 'cmaps']) {
  if (existsSync(join(src, dir))) cpSync(join(src, dir), join(dest, dir), { recursive: true });
}
if (existsSync(join(src, 'LICENSE'))) cpSync(join(src, 'LICENSE'), join(dest, 'LICENSE-pdfjs.txt'));
console.log('pdfjs assets copied to public/pdfjs/');
