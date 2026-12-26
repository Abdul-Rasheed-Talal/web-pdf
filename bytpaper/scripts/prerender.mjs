// Prerenders marketing + per-tool SEO pages as static HTML into dist/.
// Zero framework JS on these pages (only a tiny inline theme toggle),
// keeping initial page weight far under the 150 KB gzip budget.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { TOOLS, TOOL_CATEGORIES, SITE, toolsByCategory } from '../src/lib/tools.js';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const fonts = readFileSync(new URL('../src/styles/fonts.css', import.meta.url), 'utf8');

const brandMarkSvg = `<svg width="26" height="26" viewBox="0 0 64 64" aria-hidden="true" style="display:block;flex:none"><rect width="64" height="64" rx="12" fill="#0A0A0A"/><rect x="14" y="10" width="10" height="44" fill="#FAFAF9"/><rect x="30" y="10" width="20" height="16" fill="#A3E635"/><rect x="30" y="32" width="20" height="22" fill="#FAFAF9"/></svg>`;

const pageCss = `
*{box-sizing:border-box}html,body{margin:0;padding:0;overflow-x:clip}
body{background:var(--bg);color:var(--text);font-family:var(--font-sans);line-height:1.6;-webkit-font-smoothing:antialiased}
a{color:var(--signal-text)}a[href],button{cursor:pointer}
:focus-visible{outline:3px solid var(--focus-ring);outline-offset:2px;border-radius:4px}
.wrap{max-width:72rem;margin:0 auto;padding:0 1.25rem}
.topbar{display:flex;align-items:center;gap:1rem;flex-wrap:wrap;padding:.75rem 0;border-bottom:1px solid var(--border)}
.brand-lockup{display:flex;align-items:center;gap:.75rem}
.wordmark{display:inline-flex;align-items:center;gap:.5rem;font-weight:600;letter-spacing:-.03em;font-size:1.25rem;color:var(--text);text-decoration:none}
.wordmark .dot{color:var(--signal-text)}
.byline{font-family:var(--font-mono);font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.badge{margin-left:auto;display:inline-flex;align-items:center;gap:.5rem;font-family:var(--font-mono);font-size:.75rem;border:1px solid var(--border);border-radius:4px;padding:.25rem .75rem;min-height:32px;color:var(--muted)}
.badge i{width:8px;height:8px;border-radius:999px;background:var(--signal);display:inline-block}
.theme-btn{min-height:44px;padding:.25rem .85rem;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);font:inherit;font-size:.875rem;font-weight:500}
.theme-btn:hover{border-color:var(--text)}
.hero-split{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(260px,.85fr);gap:2.5rem;align-items:start;padding:3rem 0 2.5rem;border-bottom:1px solid var(--border)}
.hero{padding:2.75rem 0 2rem;max-width:46rem}
h1{font-size:clamp(1.9rem,4.5vw,3rem);line-height:1.12;letter-spacing:-.03em;margin:0 0 1rem;font-weight:600}
.lead{font-size:1.125rem;color:var(--muted);margin:0}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:.5rem 1.25rem;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-weight:500;text-decoration:none;font-size:.9375rem}
.btn:hover{border-color:var(--text)}
.btn.signal{background:var(--signal);color:var(--on-signal);border-color:var(--signal);font-weight:600}
.btn.primary{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
.cta-row{display:flex;gap:.75rem;flex-wrap:wrap;margin-top:1.5rem}
.spec-box{border:1px solid var(--border);border-radius:12px;background:var(--surface);padding:1.25rem}
.spec-box h2{font-family:var(--font-mono);font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0 0 .75rem;font-weight:500}
.spec-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:.65rem}
.spec-list li{display:flex;justify-content:space-between;gap:1rem;padding-bottom:.65rem;border-bottom:1px solid var(--border);font-size:.875rem}
.spec-list li:last-child{padding-bottom:0;border-bottom:none}
.spec-list span{color:var(--muted)}
.spec-list strong{font-family:var(--font-mono);font-size:.8125rem;color:var(--text);text-align:right}
.cat-section{padding:2rem 0 .5rem}
.cat-head{display:flex;align-items:baseline;justify-content:space-between;gap:1rem;border-bottom:1px solid var(--border);padding-bottom:.5rem;margin-bottom:1rem}
.cat-head h2{font-size:1.25rem;margin:0;font-weight:600;letter-spacing:-.02em}
.cat-head span{font-family:var(--font-mono);font-size:.75rem;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:.85rem}
.card{border:1px solid var(--border);border-radius:12px;padding:1.1rem;background:var(--surface);text-decoration:none;color:var(--text);display:flex;flex-direction:column;gap:.35rem;min-height:44px}
.card:hover{border-color:var(--signal)}
.card h3{margin:0;font-size:1rem;font-weight:600}
.card p{margin:0;color:var(--muted);font-size:.875rem;line-height:1.45}
.scope-band{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;margin:2.5rem 0 3rem;padding:1.5rem;border:1px solid var(--border);border-radius:16px;background:var(--surface)}
.scope-band h2{margin:0 0 .5rem;font-size:1.125rem}
.scope-band p{margin:0;color:var(--muted);font-size:.9375rem}
section.prose{max-width:42rem;padding:1rem 0 3rem}
section.prose h2{font-size:1.35rem;margin:2rem 0 .5rem}
.honest{border-left:3px solid var(--signal);padding-left:1rem;color:var(--text);font-size:.9375rem}
ol.steps{padding-left:1.25rem}
ol.steps li{margin-bottom:.5rem}
footer{border-top:1px solid var(--border);padding:1.5rem 0 2.5rem;color:var(--muted);font-size:.875rem}
footer nav{display:flex;gap:1.25rem;flex-wrap:wrap;margin-bottom:.75rem}
@media(max-width:900px){.hero-split{grid-template-columns:1fr;gap:1.5rem;padding:2rem 0}.scope-band{grid-template-columns:1fr}}
@media(max-width:640px){.badge,.byline{display:none}.hero{padding:1.75rem 0 1.25rem}.cta-row{flex-direction:column}.cta-row .btn{width:100%}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function shell({ title, description, path, body, jsonLd }) {
  const canonical = `${SITE.origin}${path}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Bytpaper by Bytellia">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta name="twitter:card" content="summary">
<link rel="preload" href="/fonts/Geist-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script>try{var t=localStorage.getItem('bytpaper-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
<style>${fonts}\n${tokens}\n${pageCss}</style>
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ''}
</head>
<body>
<div class="wrap">
<header class="topbar">
  <div class="brand-lockup">
    <a class="wordmark" href="/" aria-label="Bytpaper home">${brandMarkSvg}<span>bytpaper<span class="dot">.</span></span></a>
    <span class="byline">by bytellia</span>
  </div>
  <span class="badge"><i aria-hidden="true"></i>On-device: files never uploaded</span>
  <button class="theme-btn" type="button" aria-label="Switch colour theme" onclick="var d=document.documentElement,n=d.dataset.theme==='dark'?'light':'dark';d.dataset.theme=n;try{localStorage.setItem('bytpaper-theme',n)}catch(e){}">Theme</button>
</header>
${body}
<footer>
  <nav aria-label="Footer">
    <a href="/">All tools</a>
    <a href="/app/">Open editor</a>
    <a href="/privacy/">Privacy</a>
    <a href="/terms/">Terms</a>
    <a href="https://bytellia.com">Bytellia</a>
  </nav>
  <p>Bytpaper by Bytellia. Core PDF tools run locally in your browser: no upload, no signup, and no watermark. Bytellia is a three-person software team in Bhakkar, Pakistan.</p>
</footer>
</div>
</body>
</html>
`;
}

function categorizedToolSections() {
  return TOOL_CATEGORIES.map((cat) => {
    const list = toolsByCategory(cat.id);
    const cards = list.map((t) => `
      <a class="card" href="/${t.slug}/">
        <h3>${esc(t.name)}</h3>
        <p>${esc(t.shortDesc || t.description.split('. ')[0] + '.')}</p>
      </a>`).join('');
    return `
    <section class="cat-section" aria-labelledby="cat-${cat.id}">
      <div class="cat-head">
        <h2 id="cat-${cat.id}">${esc(cat.label)}</h2>
        <span>${list.length} tools</span>
      </div>
      <div class="grid">${cards}</div>
    </section>`;
  }).join('');
}

// Home
writeFileSync(join(dist, 'index.html'), shell({
  title: 'Bytpaper: PDF editor that never uploads your file | Bytellia',
  description: 'Full on-device PDF editor: add English and Urdu text, insert images and stamps, annotate, permanently redact, organize pages, sign, fill forms, compress, and AES-256 protect PDFs in your browser.',
  path: '/',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Bytpaper by Bytellia',
    url: `${SITE.origin}/`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any (web browser)',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    description: 'On-device browser PDF editor with 20 tools: add text, Urdu Nastaliq overlay, stamps, shapes, annotations, permanent raster redaction, headers/Bates, visual page grid, forms, simple signatures, and AES-256 encryption.',
  },
  body: `
<main>
  <div class="hero-split">
    <div>
      <h1>Edit PDFs directly in your browser without uploading a byte.</h1>
      <p class="lead">Add text (including Urdu Nastaliq), place images and stamps, draw shapes, annotate, permanently redact, organize pages in a visual grid, fill forms, sign, compress, and encrypt with AES-256. No account and no watermark.</p>
      <div class="cta-row">
        <a class="btn signal" href="/app/?tool=edit-text">Open the PDF editor</a>
        <a class="btn" href="#tools">Browse all ${TOOLS.length} tools</a>
      </div>
    </div>
    <aside class="spec-box" aria-label="Editor technical specifications">
      <h2>How Bytpaper runs</h2>
      <ul class="spec-list">
        <li><span>File upload</span><strong>0 bytes (local only)</strong></li>
        <li><span>Available tools</span><strong>${TOOLS.length} on-device tools</strong></li>
        <li><span>Encryption</span><strong>AES-256 (qpdf-WASM)</strong></li>
        <li><span>Limits</span><strong>100 MB / 500 pages</strong></li>
        <li><span>Account or watermark</span><strong>None</strong></li>
      </ul>
    </aside>
  </div>

  <div id="tools">${categorizedToolSections()}</div>

  <section class="scope-band" aria-label="Honest scope and limits">
    <div>
      <h2>Direct manipulation, built for desktop and phones</h2>
      <p>Drag and resize text, stamps, shapes, signatures, and live crop handles directly on the PDF page, switch to a multi-select visual page grid, or jump between tools with Ctrl+K. On phones, tools and options slide up cleanly without burying your page.</p>
    </div>
    <div>
      <h2>Honest labels, always</h2>
      <p>Add text places a new layer on top without rewriting existing PDF text. Signatures are simple visual signatures with a SHA-256 audit JSON, not PAdES certificates. Permanent redaction rasterizes only the redacted pages so hidden text cannot be extracted.</p>
    </div>
  </section>
</main>`,
}));

// Per-tool pages
for (const t of TOOLS) {
  const dir = join(dist, t.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), shell({
    title: t.title,
    description: t.description,
    path: `/${t.slug}/`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: `Bytpaper ${t.name}`,
      url: `${SITE.origin}/${t.slug}/`,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any (web browser)',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      description: t.description,
    },
    body: `
<main>
  <div class="hero">
    <h1>${esc(t.verb)}</h1>
    <p class="lead">${esc(t.intro)}</p>
    <div class="cta-row">
      <a class="btn signal" href="/app/?tool=${t.id}">Open ${esc(t.name)} in the editor</a>
      <a class="btn" href="/">All ${TOOLS.length} tools</a>
    </div>
  </div>
  <section class="prose">
    <h2>How it works</h2>
    <ol class="steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <h2>Your file stays on your device</h2>
    <p>${esc(t.name)} runs locally in your browser using on-device PDF engines. Document bytes are never sent to a server, so nothing is stored or logged remotely. Limits are 100 MB and 500 pages on-device.</p>
    ${t.note ? `<p class="honest">${esc(t.note)}</p>` : ''}
    <h2>Related tools</h2>
    <p>${[...TOOLS.slice(TOOLS.indexOf(t) + 1), ...TOOLS.slice(0, TOOLS.indexOf(t))].slice(0, 6).map((o) => `<a href="/${o.slug}/">${esc(o.name)}</a>`).join(' | ')}</p>
  </section>
</main>`,
  }));
}

// Privacy + Terms
const legal = [
  {
    slug: 'privacy',
    title: 'Privacy | Bytpaper by Bytellia',
    description: 'Bytpaper core tools process PDFs entirely on your device. No file upload, no account, and no document analytics.',
    body: `<main><section class="prose"><h1>Privacy</h1>
    <h2>Your documents</h2>
    <p>All Bytpaper tools run locally in your browser. Files you open stay in device memory and are never uploaded to Bytellia servers. Closing the tab clears the working copy.</p>
    <h2>Passwords and signatures</h2>
    <p>Passwords entered to protect or unlock a PDF, and signature images you draw or upload, are processed only inside your browser tab. Optional signer name and email are written only into the audit JSON embedded in your signed PDF.</p>
    <h2>Analytics</h2>
    <p>This build includes no analytics on your documents: no filenames, content, or metadata are collected or transmitted.</p>
    <h2>Local storage</h2>
    <p>Your light/dark theme preference is stored in localStorage. While you edit a PDF (up to 50 MB), Bytpaper auto-saves your active draft locally in this browser's IndexedDB so an accidental reload does not lose your changes; closing the document deletes that local draft immediately. Recent files are <strong>off by default</strong>. Only if you enable "Remember recent files on this device" does Bytpaper store opened originals (up to 8 files, 25 MB each, 50 MB total) in this browser's IndexedDB. Nothing is ever uploaded or synced.</p>
    <h2>Contact</h2><p>Questions: <a href="mailto:hello@bytellia.com">hello@bytellia.com</a></p>
    </section></main>`,
  },
  {
    slug: 'terms',
    title: 'Terms | Bytpaper by Bytellia',
    description: 'Plain terms for Bytpaper on-device PDF tools: simple signatures, no password recovery, and local processing.',
    body: `<main><section class="prose"><h1>Terms</h1>
    <h2>The service</h2>
    <p>Bytpaper provides browser-based PDF tools that process files on your device. Keep backups of important documents: because files never leave your device, Bytellia cannot recover lost documents or forgotten passwords.</p>
    <h2>Signatures</h2>
    <p>Bytpaper signatures are simple electronic signatures (an image placed on the page plus a local SHA-256 audit record), not certificate-based digital signatures (PAdES/QES) and not notarisation. Legal effect depends on your jurisdiction and document type.</p>
    <h2>Passwords and redaction</h2>
    <p>Password protection uses AES-256 encryption. Forgotten passwords cannot be recovered, and Unlock PDF works only with the real password. Permanent redaction rasterizes redacted pages; always inspect your exported PDF before sharing.</p>
    <h2>Contact</h2><p><a href="mailto:hello@bytellia.com">hello@bytellia.com</a></p>
    </section></main>`,
  },
];

for (const page of legal) {
  const dir = join(dist, page.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), shell({
    title: page.title, description: page.description, path: `/${page.slug}/`, body: page.body,
  }));
}

writeFileSync(join(dist, '404.html'), shell({
  title: 'Page not found | Bytpaper',
  description: 'That page does not exist. Browse Bytpaper on-device PDF tools instead.',
  path: '/404',
  body: `<main><div class="hero"><h1>That page does not exist.</h1>
  <p class="lead">The tool you are looking for may have moved. Every Bytpaper tool runs directly on your device.</p>
  <div class="cta-row"><a class="btn signal" href="/">Browse all tools</a><a class="btn" href="/app/">Open editor</a></div>
  </div></main>`,
}));

const urls = ['/', ...TOOLS.map((t) => `/${t.slug}/`), '/privacy/', '/terms/'];
writeFileSync(join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map((u) => `  <url><loc>${SITE.origin}${u}</loc></url>`).join('\n') + '\n</urlset>\n');
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /app/\nSitemap: ${SITE.origin}/sitemap.xml\n`);

console.log(`prerendered home + ${TOOLS.length} tool pages + privacy/terms/404/sitemap/robots`);
