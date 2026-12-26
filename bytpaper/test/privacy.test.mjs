// Privacy gate (spec §16): the on-device promise is only real if CI fails
// when someone adds analytics or an external network call. This test scans
// our source strictly and the built dist/ for egress-shaped patterns.
//
// Allowed, deliberately:
//   - same-origin asset loads (fetch('/fonts/…'), PDF.js cMaps/standard
//     fonts, lazy WASM chunks) — that is how the engines load;
//   - canonical / OpenGraph / JSON-LD URLs and ordinary <a href> links to
//     bytellia.com / bytpaper.bytellia.com / schema.org in HTML — metadata
//     and navigation, not network calls by the page;
//   - variable-argument fetch/XHR inside bundled third-party engines
//     (PDF.js, Emscripten WASM loaders) where the URL is the same-origin
//     asset path passed in — literal external targets are what fail here,
//     and our own source (where a URL could be introduced) is scanned
//     strictly below.
//
// Run via `npm run test:privacy` (builds first, so dist/ is fresh) — it is
// included in `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

const ANALYTICS = [
  /googletagmanager\.com/i, /google-analytics\.com/i, /analytics\.google\.com/i,
  /\bgtag\s*\(/, /plausible\.io/i, /mixpanel\.com/i, /hotjar\.com/i,
  /connect\.facebook\.net/i, /clarity\.ms/i, /fullstory\.com/i,
  /posthog\.com/i, /sentry\.io/i, /bugsnag\.com/i, /logrocket\.com/i,
  /segment\.(com|io)\/analytics/i, /amplitude\.com/i, /heap\.io/i,
];

function walk(dir, exts) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, exts));
    else if (exts.some((e) => name.endsWith(e)) && statSync(path).size < 4 * 1024 * 1024) out.push(path);
  }
  return out;
}

const read = (path) => readFileSync(path, 'utf8');
const rel = (path) => relative(root, path).replaceAll('\\', '/');

test('privacy: source has no analytics and no external network calls', () => {
  const files = [...walk(join(root, 'src'), ['.js', '.jsx', '.css']),
    ...walk(join(root, 'app'), ['.html'])];
  assert.ok(files.length > 5, 'source files found');
  const problems = [];

  for (const file of files) {
    const text = read(file);
    for (const pattern of ANALYTICS) {
      if (pattern.test(text)) problems.push(`${rel(file)}: analytics pattern ${pattern}`);
    }
    // Network APIs that have no legitimate use in this app at all.
    for (const api of ['sendBeacon', 'WebSocket', 'EventSource', 'XMLHttpRequest']) {
      if (new RegExp(`\\b${api}\\b`).test(text)) problems.push(`${rel(file)}: uses ${api}`);
    }
    // fetch(): literal targets must be same-origin paths. The one
    // variable-argument fetch (App.jsx fetchBytes helper) is verified by
    // checking every fetchBytes('…') call site is a same-origin literal.
    for (const m of text.matchAll(/\bfetch\s*\(\s*(['"`])((?:(?!\1).)*)\1/g)) {
      const target = m[2];
      if (!target.startsWith('/') || target.startsWith('//')) {
        problems.push(`${rel(file)}: fetch to non-same-origin literal "${target}"`);
      }
    }
    for (const m of text.matchAll(/\bfetch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
      if (!(rel(file) === 'src/App.jsx' && m[1] === 'url')) {
        problems.push(`${rel(file)}: fetch(${m[1]}) — variable fetch target not allowlisted`);
      }
    }
    for (const m of text.matchAll(/\bfetchBytes\s*\(\s*(['"`])((?:(?!\1).)*)\1/g)) {
      const target = m[2];
      if (!target.startsWith('/') || target.startsWith('//')) {
        problems.push(`${rel(file)}: fetchBytes to non-same-origin literal "${target}"`);
      }
    }
    // External URL literals in source: only our own origin (canonical/OG)
    // and schema/w3 namespaces may appear at all.
    for (const m of text.matchAll(/https?:\/\/[^\s"'`)\\]+/g)) {
      const url = m[0];
      const allowed = [
        'https://bytpaper.bytellia.com', 'https://bytellia.com',
        'https://schema.org', 'http://www.w3.org', 'https://www.w3.org',
      ].some((prefix) => url.startsWith(prefix));
      if (!allowed) problems.push(`${rel(file)}: external URL literal ${url}`);
    }
  }
  assert.deepEqual(problems, [], `privacy violations in source:\n${problems.join('\n')}`);
});

test('privacy: built dist has no analytics, external resources, or external fetch targets', () => {
  const dist = join(root, 'dist');
  assert.ok(existsSync(join(dist, 'index.html')),
    'dist/ not built — run `npm run build` first (npm run test:privacy does this)');
  const problems = [];

  const textFiles = walk(dist, ['.js', '.mjs', '.html', '.css', '.json', '.txt', '.xml']);
  assert.ok(textFiles.length > 10, 'dist files found');
  for (const file of textFiles) {
    const text = read(file);
    for (const pattern of ANALYTICS) {
      if (pattern.test(text)) problems.push(`${rel(file)}: analytics pattern ${pattern}`);
    }
    if (/\.(js|mjs)$/.test(file)) {
      // Literal external targets for any egress-shaped call. Variable
      // targets in bundled engines (PDF.js/Emscripten same-origin asset
      // loaders) are covered by the strict source scan above.
      const egress = /\b(?:fetch|sendBeacon|WebSocket|EventSource|importScripts|Worker)\s*\(\s*['"`](?:https?:)?\/\//g;
      for (const m of text.matchAll(egress)) {
        problems.push(`${rel(file)}: external network call literal near "${text.slice(m.index, m.index + 60)}"`);
      }
      if (/\.open\s*\(\s*['"`](?:GET|POST)['"`]\s*,\s*['"`](?:https?:)?\/\//.test(text)) {
        problems.push(`${rel(file)}: XMLHttpRequest to external literal`);
      }
    }
    if (file.endsWith('.html')) {
      // External subresources (script/link/img/iframe/media). Plain <a>
      // links and canonical/OG/schema metadata are not page egress.
      const resource = /<(?:script|img|iframe|source|video|audio|embed|object|form)\b[^>]*\b(?:src|href|action|data)\s*=\s*["'](?:https?:)?\/\//gi;
      for (const m of text.matchAll(resource)) {
        problems.push(`${rel(file)}: external subresource "${m[0].slice(0, 80)}"`);
      }
      // <link>: canonical/alternate are metadata (allowed); stylesheet,
      // preload, icon etc. would fetch, so external hrefs there fail.
      for (const m of text.matchAll(/<link\b[^>]*>/gi)) {
        const tag = m[0];
        const relAttr = /\brel\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] || '';
        if (/\b(canonical|alternate)\b/i.test(relAttr)) continue;
        if (/\bhref\s*=\s*["'](?:https?:)?\/\//i.test(tag)) {
          problems.push(`${rel(file)}: external <link rel="${relAttr}"> "${tag.slice(0, 80)}"`);
        }
      }
      if (/http-equiv\s*=\s*["']refresh["']/i.test(text)) {
        problems.push(`${rel(file)}: meta refresh`);
      }
    }
  }
  assert.deepEqual(problems, [], `privacy violations in dist:\n${problems.join('\n')}`);
});
