import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Architecture note (see README): a single Vite build produces the editor SPA
// at /app/. Marketing + per-tool SEO pages are prerendered to static HTML by
// scripts/prerender.mjs after the Vite build — zero JS on those pages except a
// tiny inline theme toggle, so initial page weight stays far under the
// 150 KB gzip budget. Astro was considered (spec §8.1 allows either); for this
// MVP the Vite+prerender route avoids a second framework/build pipeline while
// still giving every tool page its own URL, meta, canonical and JSON-LD.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      input: { app: resolve(import.meta.dirname, 'app/index.html') },
      output: {
        // Keep heavy PDF engines in their own lazy chunks: they must never
        // land in the editor shell's initial download.
        manualChunks(id) {
          if (id.includes('pdfjs-dist')) return 'pdfjs';
          // No manual chunk for harfbuzzjs/bidi-js: the dynamic import in
          // App.jsx already makes them lazy, and a manual chunk here made
          // Rolldown park Vite's shared preload helper in it, dragging the
          // Urdu engine into the editor shell's initial download.
          if (id.includes('pdf-lib')) return 'pdflib';
          if (id.includes('qpdf-wasm')) return 'qpdf';
          return undefined;
        },
      },
    },
  },
  preview: { port: 4173 },
});
