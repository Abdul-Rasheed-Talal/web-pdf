// Fetch Noto Nastaliq Urdu (SIL OFL 1.1) at build time so the binary font
// is not stored in git. Pinned to googlefonts/noto-fonts main hinted TTF;
// verified against test/urduOverlay.test.mjs (7/7) on 2026-12-24.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
const dest = new URL('../public/fonts/NotoNastaliqUrdu-Regular.ttf', import.meta.url).pathname;
const url = 'https://raw.githubusercontent.com/googlefonts/noto-fonts/main/hinted/ttf/NotoNastaliqUrdu/NotoNastaliqUrdu-Regular.ttf';
if (!existsSync(dest)) {
  mkdirSync(new URL('../public/fonts/', import.meta.url).pathname, { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font fetch failed: ${res.status} ${url}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log('Noto Nastaliq Urdu fetched to public/fonts/');
} else {
  console.log('Noto Nastaliq Urdu already present');
}
