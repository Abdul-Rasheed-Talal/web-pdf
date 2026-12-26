# Bytpaper by Bytellia

> Repository: `Bytellia/bytpaper` (renamed from `web-pdf`, 2026-12-26). App source in `bytpaper/`.

Private-by-default, honest-by-design PDF tools. Every tool in this MVP runs
**entirely on the user's device**: no upload, no signup, no watermark.
Spec: `~/workspace/proactivity/webpdf-rebuild/SPEC-bytpaper-v1.md` (approved
2026-12-23, decisions D1–D21). Live at `bytpaper.bytellia.com` (Cloudflare Worker, static assets).
`pdf.bytellia.com` 301-redirects here (Cloudflare rule, verified 2026-12-24).

## Run it

```bash
cd ~/workspace/bytpaper
npm install
npm run dev        # editor dev server (Vite)
npm test           # 34 tests: core ops + Urdu overlay + hardening (crop/metadata/recents) + privacy gate (builds dist first)
npm run build      # production build + prerender + bundle-budget report
npm run preview    # serve dist/ at http://localhost:4173
npm run licences   # licence gate (fails on AGPL/GPL direct deps)
npx wrangler deploy --dry-run   # Cloudflare static-assets check, deploys nothing
```

Try it fast: open `/app/`, click **Try a sample PDF** (generated on-device,
includes a small AcroForm), then run any tool.

## Architecture

One Vite build + a prerender step (documented alternative to Astro, which
spec §8.1 also allows — chosen to avoid a second framework pipeline while
keeping every SEO requirement):

- **Marketing + 16 per-tool SEO pages** (`/merge-pdf/`, `/sign-pdf/`, …) are
  prerendered to static HTML by `scripts/prerender.mjs` from
  `src/lib/tools.js` (single source of truth, shared with the editor).
  Each has its own title, meta description, canonical, OpenGraph and
  JSON-LD (`WebApplication`). Zero framework JS — only a tiny inline theme
  toggle — so a tool landing page is ~4.7 KB gzip + 44.2 KB preloaded
  Geist Regular (counted in the budget below).
- **Editor SPA** at `/app/?tool=<id>` (React 19). Initial shell 133.1 KB
  gzip including the preloaded Geist font (budget ≤150 KB, enforced by
  `scripts/bundle-report.mjs` on every build; home 49.6 KB, tool landing
  48.8 KB, both including the font). Heavy engines are lazy
  chunks, loaded only when used: PDF.js viewer (~129 KB gz + 371 KB gz
  worker) on file open, pdf-lib (~172 KB gz) on first edit action,
  HarfBuzz/BiDi Urdu engine (19.3 KB gz JS + 177.2 KB gz wasm + Nastaliq
  font ~220 KB gz) only when Urdu/Arabic add-text is applied, qpdf-WASM
  (~440 KB gz wasm + 15.5 KB gz JS) only for protect/unlock.
- **Core ops** are pure byte-in/byte-out functions in `src/lib/pdfOps.js`
  (pdf-lib), unit-tested in Node. `src/lib/qpdf.js` does AES-256
  protect/unlock with real qpdf compiled to WASM. **pdf-lib is never used
  for encryption** — it has no encryption API and silently ignores password
  options (T03 spike finding); a test asserts protected output refuses to
  open without the password.
- **Urdu/Arabic add-text** (`src/lib/urduOverlay.js` + `src/lib/urdu/`)
  uses the T04 spike's PASS recipe: bidi-js BiDi segmentation → HarfBuzz-WASM
  shaping → glyph outlines as Form XObjects (visually exact, extraction-
  silent) + an invisible line-visual text layer (Tr 3, Tz-scaled,
  Helvetica + custom encoding/ToUnicode) wrapped in `/ActualText` +
  `/Lang (ur)`. PDF.js extraction is exact logical order on the spike
  corpus (8/9; ZWNJ stripped by PDF.js) and on the integrated tests.
  Honest limits, stated in UI: this *adds* text (never "edit"), copy order
  can vary by reader (poppler reverses RTL words; Acrobat/Chrome copy not
  yet manually checked), and one short line shape segment-flips in PDF.js
  extraction. Latin/digit runs reuse PDF.js's self-hosted Liberation Sans,
  so Nastaliq is the only extra font download. The old fontkit path is
  removed entirely (dependency deleted; EN add-text never used it).
- **Privacy:** no network egress of file bytes, no analytics in this build
  (GA placeholder off), no filenames/content in any log — enforced by a CI
  test (`test/privacy.test.mjs`, spec §16, included in `npm test` via
  `npm run test:privacy`): source is scanned strictly (no analytics
  patterns, no beacon/WebSocket/XHR, fetch only to same-origin literals),
  and built `dist/` fails on analytics domains, external subresources, or
  literal external fetch/XHR targets (canonical/OG/schema URLs and plain
  links allowed). PDF.js standard fonts + cMaps are self-hosted under
  `/pdfjs/` (copied from the pinned package at build time, fetched lazily).
  Nastaliq font is self-hosted and fetched only when Urdu add-text is
  applied.
- **Design:** Signal Ink (`DESIGN.md`, `src/styles/tokens.css` copied from
  the Bytellia brand pack) + antislop skills in `.agents/skills/`, light and
  dark, AA contrast, ink-on-lime always, 44px targets, no emoji UI.

## Tools status vs spec MVP (§5)

| Tool | Status | Notes |
|---|---|---|
| Viewer: thumbnails, zoom, page nav, text search, extract text | ✅ | Thumbnails capped at 120 renders; search reports scanned/no-text honestly |
| Merge | ✅ | Order controls; encrypted inputs must be unlocked first |
| Split / extract pages | ✅ | Ranges `1, 3-5, 8` + split-every-N; invalid selections rejected clearly |
| Organize: reorder / delete / rotate | ✅ | Keyboard-friendly buttons (drag is a later polish) |
| Rotate | ✅ | All pages or range, 90/180/270 |
| Add text overlay (EN) | ✅ | Labelled "add text", not "edit text"; original underneath unchanged |
| Add text overlay (Urdu/Arabic) | ✅ | HarfBuzz+BiDi+outlines+invisible layer (T04 PASS); Nastaliq joining + digit order correct, PDF.js extraction exact logical; reader copy variance stated in UI; phone check 2026-12-24: selectable in Google Drive viewer (copy in visual/reversed order), TECNO stock viewer copied English only; Acrobat check pending |
| Annotate: highlight, sticky note, freehand | ✅ | Highlight/note are real PDF annotations; freehand is flattened (stated) |
| Fill AcroForm (+ optional flatten) | ✅ | Text/checkbox/dropdown/radio; XFA declared unsupported; PDF JS never executed |
| Sign (draw/type/upload) + audit JSON | ✅ | Simple signature, honestly labelled; SHA-256 before/after, UTC timestamp, signer name/email as entered; audit embedded as PDF attachment + separate download |
| Protect AES-256 / unlock with password | ✅ | qpdf-WASM lazy-loaded; no recovery, no cracking — stated in UI |
| Compress (basic) | ✅ basic | Object-stream re-save + optional metadata strip, real before/after sizes; images NOT recompressed (stated); returns original if not smaller. Strong compression = later labelled server tool |
| Images → PDF | ✅ | PNG/JPG → A4 pages |
| PDF → PNG images | ✅ | Current page or all pages, 1×/2×/3× |
| Watermark + page numbers | ✅ | Latin text; RTL watermark text not yet wired to the Urdu engine |
| Crop | ✅ | Current/all/range, margins in % or mm or dragged area, visual preview, display-rotation aware; CropBox+MediaBox resized — hidden, not deleted (stated; not redaction) |
| Header/footer, Bates | ⏳ not yet | Spec MVP; next candidates |
| Metadata view/edit/strip | ✅ | Title/author/subject/keywords/creator/dates; loads with `updateMetadata:false` so untouched fields and dates are not restamped; XMP packet removed on save by default (custom XMP not preserved, stated) or kept with warning; strip deletes info entries + XMP with no producer stamp |
| Recent files (IndexedDB) | ✅ opt-in | Off by default; when enabled, opened originals (not edits) stored in this browser only, max 8 files / 25 MB each / 50 MB total, oldest evicted; reopen/remove/clear in UI; turning off deletes stored copies; never uploaded |
| Edit existing text, OCR, e-sign requests, redaction, cloud | — | v1 per spec, not MVP; no fake buttons shipped |

Error handling: non-PDF, corrupt, encrypted (password prompt → unlocked
working copy via qpdf), wrong password, 0-page, >100 MB / >500 pages,
bad page ranges, XFA, no form fields — all produce plain-language errors,
never silent failure or fake success. Undo stack (10 steps) in the editor.

## Tests

`npm test` — 34 tests, all passing: 13 core-op tests (merge order/count,
page-selection parsing + errors, extract/split exactness, organize
reorder/delete/rotate, rotate range, add-text overlay extraction,
highlight/note annotation objects, form list/fill/flatten + no-field error,
sign audit hashes + attachment, **protect/unlock AES-256 roundtrip
(including "must not open without password" and wrong-password rejection)**,
corrupt/non-PDF inputs, compress honesty, images→PDF, watermark/numbers);
8 Urdu overlay tests (mixed line extracts as the exact logical string in
PDF.js, pure Urdu, phone/parentheses, spike corpus lines, wrapping +
colour + rotation, second-overlay resource merge, missing-glyph warning,
invalid input, invisible-layer real widths so touch selection can hit it);
11 hardening tests (crop CropBox/MediaBox readback incl. rotated-page
display margins + invalid-margin errors, metadata edit/readback incl.
keywords/dates, XMP remove/keep, strip deletes entries with no stamp,
recents dedupe/caps/eviction/store roundtrip); 2 privacy-gate tests
(source + built dist). `npm test`
runs the unit tests, then `test:privacy` rebuilds and scans `dist/`.

## Licences (all deps checked, `npm run licences`)

| Package | Version | Licence | Shipped? |
|---|---|---|---|
| react / react-dom | 19.3.1 | MIT | yes (editor shell) |
| pdfjs-dist | 6.5.438 | Apache-2.0 | lazy chunk + worker + standard fonts/cMaps (notices in `dist/pdfjs/LICENSE-pdfjs.txt`) |
| pdf-lib | 1.17.1 | MIT | lazy chunk |
| harfbuzzjs | 1.6.4 | MIT | lazy (Urdu only): 19.3 KB gz JS chunk incl. bidi-js + overlay, 177.2 KB gz wasm |
| bidi-js | 1.1.0 | MIT | lazy (Urdu only); require-from-string transitive, MIT |
| @neslinesli93/qpdf-wasm | 0.3.1 | ISC wrapper; qpdf Apache-2.0 | lazy (protect/unlock only); pin exact, self-hosted wasm |
| vite / @vitejs/plugin-react | 8.4.5 / 5.2.0 | MIT | build-time only |
| wrangler | 4.177.0 | MIT OR Apache-2.0 | dev only |
| Noto Nastaliq Urdu font | — | SIL OFL 1.1 | self-hosted (570,552 B raw, ~220 KB gz), fetched on Urdu use; outlines only in output, font not embedded |
| Liberation Sans font | — | SIL OFL 1.1 | already shipped with PDF.js standard fonts; reused for Latin/digit runs in Urdu lines |
| Geist + Geist Mono fonts | pinned commit d07fbc1 | SIL OFL 1.1 | self-hosted woff2 (Regular 45,228 B preloaded, SemiBold 46,304 B, Mono Regular 50,764 B), fetched at build time with SHA-256 verification by `scripts/fetch-font.mjs`; licence at `public/fonts/Geist-OFL.txt`; font-display swap |

No AGPL/GPL in shipped code. The installed tree contains LGPL
`@img/sharp-libvips-*` binaries pulled in by dev tooling (wrangler/miniflare
chain); they are build-machine-only, never bundled into `dist/` (verified by
grep), and must stay that way. See `THIRD_PARTY_NOTICES.md`.

## Known gaps / next steps

1. Urdu overlay: renders correctly and is selectable/searchable, but do
   not market copy order as correct in every reader. Phone evidence
   2026-12-24: Google Drive viewer selects the layer but copies Urdu in
   visual (reversed) order; TECNO stock viewer copied English only;
   poppler reverses RTL words; PDF.js extraction is exact logical;
   Acrobat/Foxit checks still pending. Larger mixed-direction corpus
   (URLs, currency, %, Sindhi/Pashto, Quranic marks) still needed before
   broad RTL claims.
2. Header/footer/Bates. Geist weights 500/700 map to shipped 400/600
   faces (budget choice, stated in fonts.css).
4. Drag-to-reorder pages; virtualised thumbnail rendering for 500-page docs;
   low-end Android + Safari device testing (only headless Chromium checked).
5. qpdf-WASM wrapper is single-maintainer (0.3.1): pin, hash-check in CI,
   plan self-built qpdf-WASM or server qpdf before paid launch.
6. Privacy/Terms pages are honest MVP drafts — legal review still needed;
   no analytics shipped at launch (GA stream decision pending, spec §8.1).
7. Viewer bug fixed 2026-12-25: pdfjs-dist 6.x removed
   `PDFDocumentProxy.destroy()`; calling it threw on every document
   replacement and showed a false "corrupt PDF" error after any edit.
   The loading task is destroyed instead now.
