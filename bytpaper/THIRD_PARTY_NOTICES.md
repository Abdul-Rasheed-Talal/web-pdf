# Third-party notices — Bytpaper

Shipped (browser) dependencies, all permissive; no AGPL/GPL is linked or
bundled (spec §8.4). Verify with `npm run licences`.

- React, React DOM 19.3.1 — MIT — © Meta Platforms, Inc. and affiliates.
- PDF.js (pdfjs-dist) 6.5.438 — Apache License 2.0 — © Mozilla Foundation.
  Includes standard fonts and CMaps; full licence shipped at
  `dist/pdfjs/LICENSE-pdfjs.txt`. Adobe CMap resources carry their own
  notices inside the cmaps distribution.
- pdf-lib 1.17.1 — MIT — © Andrew Dillon.
- harfbuzzjs 1.6.4 — MIT — HarfBuzz shaping engine (© HarfBuzz contributors)
  compiled to WASM; loaded lazily only for Urdu/Arabic add-text.
- bidi-js 1.1.0 — MIT — Unicode Bidirectional Algorithm implementation
  (© Jason Johnston); its require-from-string dependency is also MIT.
  Lazy, Urdu/Arabic add-text only.
- @neslinesli93/qpdf-wasm 0.3.1 — ISC (wrapper); the bundled qpdf engine is
  Apache License 2.0 (© Jay Berkenbilt / qpdf contributors). Pinned exact
  version, wasm self-hosted, loaded only for protect/unlock.
- Noto Nastaliq Urdu (font, `public/fonts/`) — SIL Open Font License 1.1 —
  © The Noto Project Authors. Fetched same-origin only when Urdu/Arabic
  add-text is applied; glyphs are rendered as outlines, the font program
  itself is not embedded in output PDFs.
- Geist and Geist Mono (fonts, `public/fonts/`) — SIL Open Font License
  1.1 — © The Geist Project Authors (vercel/geist-font, pinned commit
  d07fbc10040381664adb11ca590ba9402ee1914c). Static woff2 faces
  (Geist Regular/SemiBold, Geist Mono Regular) fetched at build time with
  SHA-256 verification; full licence shipped at
  `dist/fonts/Geist-OFL.txt`.
- Liberation Sans (font, shipped with PDF.js standard fonts) — SIL Open
  Font License 1.1. Reused as the Latin/digit font for Urdu add-text runs;
  licence text ships in `dist/pdfjs/standard_fonts/LICENSE_LIBERATION`.

Build-time only (not shipped): Vite, @vitejs/plugin-react (MIT), Wrangler
(MIT OR Apache-2.0). LGPL `@img/sharp-libvips-*` binaries appear in the
dev-tooling dependency tree on the build machine only; they are not part of
the shipped site and must never be bundled into it.
