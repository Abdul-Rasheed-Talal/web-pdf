// Prerenders marketing + per-tool SEO pages as static HTML into dist/.
// These pages ship zero framework JS (one tiny inline theme toggle), so
// initial page weight is a few KB gzip — far under the 150 KB budget.
// The editor SPA lives at /app/ (Vite build) and is linked with ?tool=<id>.
// No analytics is injected: GA placeholder stays OFF in this local build
// (spec: no analytics with filenames/content; consent + stream decision at
// launch). Canonical origin is the future bytpaper.bytellia.com.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { TOOLS, SITE } from '../src/lib/tools.js';

const dist = new URL('../dist/', import.meta.url).pathname;
const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const fonts = readFileSync(new URL('../src/styles/fonts.css', import.meta.url), 'utf8');

const pageCss = `
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--text);font-family:var(--font-sans);line-height:1.6;-webkit-font-smoothing:antialiased}
a{color:var(--signal-text)}:focus-visible{outline:3px solid var(--focus-ring);outline-offset:2px}
.wrap{max-width:72rem;margin:0 auto;padding:0 1.25rem}
.topbar{display:flex;align-items:center;gap:1rem;flex-wrap:wrap;padding:.75rem 0;border-bottom:1px solid var(--border)}
.wordmark{font-weight:600;letter-spacing:-.03em;font-size:1.25rem;color:var(--text);text-decoration:none}
.wordmark .dot{color:var(--signal-text)}
.byline{font-family:var(--font-mono);font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.badge{margin-left:auto;display:inline-flex;align-items:center;gap:.5rem;font-family:var(--font-mono);font-size:.75rem;border:1px solid var(--border);border-radius:999px;padding:.25rem .75rem;min-height:32px}
.badge i{width:8px;height:8px;border-radius:50%;background:var(--signal);display:inline-block}
.theme-btn{min-height:44px;padding:.25rem .75rem;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);cursor:pointer;font:inherit}
.hero{padding:3.5rem 0 2rem;max-width:46rem}
.eyebrow{font-family:var(--font-mono);font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;color:var(--signal-text)}
h1{font-size:clamp(2rem,5vw,3rem);line-height:1.15;letter-spacing:-.02em;margin:.5rem 0 1rem;font-weight:600}
.lead{font-size:1.125rem;color:var(--muted)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:.5rem 1.25rem;border-radius:8px;border:1px solid var(--border);background:var(--surface);color:var(--text);font-weight:500;text-decoration:none}
.btn.signal{background:var(--signal);color:var(--on-signal);border-color:var(--signal);font-weight:600}
.btn.primary{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
.cta-row{display:flex;gap:.75rem;flex-wrap:wrap;margin-top:1.5rem}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:1rem;padding:1rem 0 3rem}
.card{border:1px solid var(--border);border-radius:12px;padding:1.25rem;background:var(--surface);text-decoration:none;color:var(--text);display:block}
.card:hover{border-color:var(--signal)}
.card h3{margin:0 0 .5rem;font-size:1.125rem}
.card p{margin:0;color:var(--muted);font-size:.875rem}
section.prose{max-width:42rem;padding:1rem 0 3rem}
section.prose h2{font-size:1.5rem;margin:2rem 0 .5rem}
.honest{border-left:3px solid var(--signal);padding-left:1rem;color:var(--muted)}
ol.steps li{margin-bottom:.5rem}
footer{border-top:1px solid var(--border);padding:1.5rem 0 2.5rem;color:var(--muted);font-size:.875rem}
footer nav{display:flex;gap:1rem;flex-wrap:wrap;margin-bottom:.75rem}
@media(max-width:640px){.badge{margin-left:0}.hero{padding:2rem 0 1rem}}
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
  <a class="wordmark" href="/">bytpaper<span class="dot">.</span></a>
  <span class="byline">by bytellia</span>
  <span class="badge"><i aria-hidden="true"></i>On-device — files never uploaded</span>
  <button class="theme-btn" type="button" onclick="var d=document.documentElement,n=d.dataset.theme==='dark'?'light':'dark';d.dataset.theme=n;try{localStorage.setItem('bytpaper-theme',n)}catch(e){}">Theme</button>
</header>
${body}
<footer>
  <nav aria-label="Footer">
    <a href="/">All tools</a><a href="/app/">Open editor</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a>
    <a href="https://bytellia.com">Bytellia</a>
  </nav>
  <p>Bytpaper by Bytellia — private by default, honest by design. Core tools run entirely in your browser:
  no upload, no signup, no watermark. Bytellia is built by four co-founders in Bhakkar, Pakistan.</p>
</footer>
</div>
</body>
</html>
`;
}

function toolCards() {
  return TOOLS.map((t) => `
    <a class="card" href="/${t.slug}/">
      <h3>${esc(t.name)}</h3>
      <p>${esc(t.description.split('. ')[0])}.</p>
    </a>`).join('');
}

// Home
writeFileSync(dist + 'index.html', shell({
  title: 'Bytpaper — PDF tools that never upload your file | Bytellia',
  description: 'Merge, split, crop, sign, annotate, edit metadata and password-protect PDFs entirely on your device. No upload, no signup, no watermark. Private by default, honest by design.',
  path: '/',
  jsonLd: {
    '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Bytpaper by Bytellia',
    url: SITE.origin + '/', applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any (web browser)',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    description: 'On-device PDF tools: merge, split, rotate, crop, annotate, add text, fill forms, sign, edit metadata, and AES-256 password protection without uploading files.',
  },
  body: `
<main>
  <div class="hero">
    <p class="eyebrow">Private by default · Honest by design</p>
    <h1>PDF tools that never upload your file.</h1>
    <p class="lead">Merge, split, rotate, annotate, fill forms, sign, and password-protect PDFs
    entirely in your browser. Your documents never leave your device — there is no server copy to leak,
    no account to create, and no watermark held hostage at download.</p>
    <div class="cta-row">
      <a class="btn signal" href="/app/?tool=merge">Open the editor</a>
      <a class="btn" href="#tools">Browse all ${TOOLS.length} tools</a>
    </div>
    <p class="honest" style="margin-top:1.5rem">Honest labels, always: “add text” adds text on top (it does not
    rewrite existing text), a signature here is a simple signature with an audit record (not a certificate
    signature), and unlocking needs the correct password. Urdu/Arabic text can be added in Nastaliq with a searchable layer; copy order can still vary between PDF readers, and we say so where it matters.</p>
  </div>
  <h2 id="tools">Tools</h2>
  <div class="grid">${toolCards()}</div>
</main>`,
}));

// Per-tool pages
for (const t of TOOLS) {
  const dir = `${dist}${t.slug}/`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'index.html', shell({
    title: t.title,
    description: t.description,
    path: `/${t.slug}/`,
    jsonLd: {
      '@context': 'https://schema.org', '@type': 'WebApplication', name: `Bytpaper ${t.name}`,
      url: `${SITE.origin}/${t.slug}/`, applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any (web browser)',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      description: t.description,
    },
    body: `
<main>
  <div class="hero">
    <p class="eyebrow">On-device · No upload · No signup · No watermark</p>
    <h1>${esc(t.verb)}</h1>
    <p class="lead">${esc(t.intro)}</p>
    <div class="cta-row">
      <a class="btn signal" href="/app/?tool=${t.id}">Open ${esc(t.name)} in the editor</a>
      <a class="btn" href="/">All tools</a>
    </div>
  </div>
  <section class="prose">
    <h2>How it works</h2>
    <ol class="steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <h2>Your file stays yours</h2>
    <p>${esc(t.name)} runs entirely in your browser using on-device PDF engines. File bytes are never sent
    to a server, so there is nothing for us to store, read, or leak. Limits are stated plainly:
    up to 100 MB and 500 pages on-device.</p>
    ${t.note ? `<p class="honest">${esc(t.note)}</p>` : ''}
    <h2>More tools</h2>
    <p>${[...TOOLS.slice(TOOLS.indexOf(t) + 1), ...TOOLS.slice(0, TOOLS.indexOf(t))].slice(0, 6).map((o) => `<a href="/${o.slug}/">${esc(o.name)}</a>`).join(' · ')}</p>
  </section>
</main>`,
  }));
}

// Privacy + terms (MVP-honest drafts for local build; legal review before launch)
const legal = [
  {
    slug: 'privacy', title: 'Privacy — Bytpaper by Bytellia',
    description: 'Bytpaper core tools process PDFs entirely on your device. No file upload, no account, no document analytics.',
    body: `<main><section class="prose"><h1>Privacy</h1>
    <p class="honest">Draft for the MVP build — final legal review happens before public launch.</p>
    <h2>Your documents</h2>
    <p>Core Bytpaper tools run entirely in your browser. Files you open are processed in your device’s
    memory and are never uploaded to Bytellia servers. We cannot read, store, or recover your documents,
    and closing the tab discards the working copy.</p>
    <h2>Passwords and signatures</h2>
    <p>Passwords you type to protect or unlock a PDF, and signature images you draw or upload, are used
    only in your browser tab. Signer name/email you optionally enter is written only into the audit
    record you download (and embedded in your signed PDF).</p>
    <h2>Analytics</h2>
    <p>This build contains no analytics on your documents — no filenames, no content, no file metadata
    is collected. If privacy-respecting page analytics are added at launch, this page will say exactly
    what is collected and ask consent where required.</p>
    <h2>Local storage</h2>
    <p>Your light/dark theme choice is stored in your browser (localStorage). Recent files are
    <strong>off by default</strong>: only if you turn on “Remember recent files on this device” in the
    editor does Bytpaper store the PDFs you open (at most 8 files, 25 MB each, 50 MB total) in this
    browser’s IndexedDB so you can reopen them. They are never uploaded or synced, edits are not
    stored, and turning the toggle off or pressing “Clear recents” deletes them. Anyone with access
    to this browser profile could reopen them, so leave it off on shared devices.</p>
    <h2>Contact</h2><p>Questions: <a href="mailto:hello@bytellia.com">hello@bytellia.com</a></p>
    </section></main>`,
  },
  {
    slug: 'terms', title: 'Terms — Bytpaper by Bytellia',
    description: 'Plain terms for Bytpaper on-device PDF tools: simple signatures, no password recovery, your files remain yours.',
    body: `<main><section class="prose"><h1>Terms</h1>
    <p class="honest">Draft for the MVP build — final legal review happens before public launch.</p>
    <h2>The service</h2>
    <p>Bytpaper provides browser-based PDF tools that process files on your device. Keep your own copies:
    because files never reach us, we cannot recover a document or a forgotten password for you.</p>
    <h2>Signatures</h2>
    <p>Bytpaper signatures are simple electronic signatures (an image placed on the page plus a local
    audit record). They are not certificate-based digital signatures (PAdES/QES) and not notarisation.
    Whether a simple signature is legally effective depends on your jurisdiction and document type;
    some documents (for example certain deeds, wills, or court filings) may require other formalities.</p>
    <h2>Passwords</h2>
    <p>Password protection uses AES-256 encryption. If you forget the password, the file cannot be opened.
    Unlocking works only with the correct password; Bytpaper does not crack or bypass protection.</p>
    <h2>Your responsibilities</h2>
    <p>Only process documents you have the right to use. Added text and watermarks sit on top of a page
    and must not be used to misrepresent a document or to hide information — covered text may still be
    extractable.</p>
    <h2>Contact</h2><p><a href="mailto:hello@bytellia.com">hello@bytellia.com</a></p>
    </section></main>`,
  },
];
for (const page of legal) {
  mkdirSync(`${dist}${page.slug}/`, { recursive: true });
  writeFileSync(`${dist}${page.slug}/index.html`,
    shell({ title: page.title, description: page.description, path: `/${page.slug}/`, body: page.body }));
}

writeFileSync(dist + '404.html', shell({
  title: 'Page not found — Bytpaper',
  description: 'That page does not exist. Browse Bytpaper on-device PDF tools instead.',
  path: '/404',
  body: `<main><div class="hero"><h1>That page does not exist.</h1>
  <p class="lead">The tool you are looking for may have moved. Everything here runs on your device.</p>
  <div class="cta-row"><a class="btn signal" href="/">Browse all tools</a><a class="btn" href="/app/">Open editor</a></div>
  </div></main>`,
}));

const urls = ['/', ...TOOLS.map((t) => `/${t.slug}/`), '/privacy/', '/terms/'];
writeFileSync(dist + 'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map((u) => `  <url><loc>${SITE.origin}${u}</loc></url>`).join('\n') + '\n</urlset>\n');
writeFileSync(dist + 'robots.txt', `User-agent: *\nAllow: /\nDisallow: /app/\nSitemap: ${SITE.origin}/sitemap.xml\n`);

console.log(`prerendered home + ${TOOLS.length} tool pages + privacy/terms/404/sitemap/robots`);
