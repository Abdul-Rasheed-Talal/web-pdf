// Licence gate: list direct dependencies and fail on AGPL/GPL in the
// shipped tree (spec §8.4 — permissive only; GPL separate-process only).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const banned = /\b(AGPL|GPL|LGPL|SSPL|BUSL)\b/i;
let failed = false;

console.log('Direct dependencies:');
for (const section of ['dependencies', 'devDependencies']) {
  for (const [name, range] of Object.entries(pkg[section] || {})) {
    const p = join(root, 'node_modules', name, 'package.json');
    const meta = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
    const licence = typeof meta.license === 'string' ? meta.license : JSON.stringify(meta.license || meta.licenses || 'UNKNOWN');
    console.log(`  ${name}@${meta.version || range}  ${licence}  (${section})`);
    if (banned.test(licence)) { console.error(`  BANNED LICENCE: ${name} ${licence}`); failed = true; }
  }
}

// Scan the full installed tree for copyleft licences (build tooling included
// is reported, shipped code must be clean; wrangler/miniflare are dev-only).
const nm = join(root, 'node_modules');
const flagged = [];
for (const name of readdirSync(nm)) {
  const dirs = name.startsWith('@')
    ? readdirSync(join(nm, name)).map((n) => `${name}/${n}`)
    : [name];
  for (const dir of dirs) {
    const p = join(nm, dir, 'package.json');
    if (!existsSync(p)) continue;
    try {
      const meta = JSON.parse(readFileSync(p, 'utf8'));
      const licence = typeof meta.license === 'string' ? meta.license : '';
      if (banned.test(licence)) flagged.push(`${dir}@${meta.version} ${licence}`);
    } catch { /* unreadable package.json: not a licence signal */ }
  }
}
console.log(flagged.length
  ? `\nCopyleft-licensed packages in installed tree (verify dev-only / separate-process):\n  ${flagged.join('\n  ')}`
  : '\nNo AGPL/GPL/LGPL packages found in the installed tree.');
if (failed) process.exit(1);
console.log('Licence gate: PASS for direct dependencies');
