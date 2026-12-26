// Reports gzip sizes and enforces the initial-page budget (≤150 KB gzip for
// a tool landing page and for the editor shell's initial JS+CSS).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const gz = (path) => gzipSync(readFileSync(path)).length;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

function walk(dir, prefix = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, `${prefix}${name}/`));
    else out.push({ rel: prefix + name, path, size: statSync(path).size });
  }
  return out;
}

const files = walk(dist).filter((f) => /\.(js|mjs|css|html|wasm)$/.test(f.rel));
console.log('\nBundle report (gzip):');
for (const f of files.sort((a, b) => gz(b.path) - gz(a.path)).slice(0, 25)) {
  console.log(`  ${kb(gz(f.path)).padStart(10)} gz  ${kb(f.size).padStart(10)} raw  ${f.rel}`);
}

// Landing page initial weight = its HTML (CSS inline, no framework JS).
const landing = gz(join(dist, 'merge-pdf/index.html'));
const home = gz(join(dist, 'index.html'));
// Preloaded critical font (Geist Regular woff2, already compressed — count
// raw bytes, not gzip) is part of initial weight on every page.
const criticalFont = statSync(join(dist, 'fonts/Geist-Regular.woff2')).size;
// Editor shell initial = app HTML + JS/CSS it references directly (lazy
// pdfjs/pdflib/qpdf chunks are excluded — they load on demand).
const appHtml = readFileSync(join(dist, 'app/index.html'), 'utf8');
const refs = [...appHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1].slice(1));
const editorInitial = criticalFont + gz(join(dist, 'app/index.html')) +
  refs.reduce((sum, r) => sum + gz(join(dist, r)), 0);

console.log(`\nInitial weight vs 150 KB gzip budget:`);
console.log(`  home page:        ${kb(home + criticalFont)} gz (incl. ${kb(criticalFont)} preloaded Geist)`);
console.log(`  tool landing:     ${kb(landing + criticalFont)} gz (incl. preloaded Geist)`);
console.log(`  editor shell:     ${kb(editorInitial)} gz  (refs: ${refs.join(', ') || 'none'})`);
const over = [home + criticalFont, landing + criticalFont, editorInitial].filter((n) => n > 150 * 1024);
if (over.length) {
  console.error('BUDGET EXCEEDED: initial page weight over 150 KB gzip');
  process.exit(1);
}
console.log('  budget: PASS');
