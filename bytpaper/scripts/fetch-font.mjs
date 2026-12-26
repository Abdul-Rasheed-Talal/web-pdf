// Fetch self-hosted fonts at build time so binary fonts are not stored in
// git (push route is text-only). Geist files are pinned to an exact
// upstream commit and verified by SHA-256; a mismatch fails the build
// instead of silently shipping a different font. Fonts are served
// same-origin from /fonts/ — no third-party font request at runtime.
//   - Noto Nastaliq Urdu (SIL OFL 1.1), googlefonts/noto-fonts
//   - Geist + Geist Mono (SIL OFL 1.1), vercel/geist-font @ d07fbc1
//     Static Regular/SemiBold + Mono Regular only (~45 KB each): the
//     variable fonts are ~70 KB each and would push initial page weight
//     over the 150 KB budget once the critical font is preloaded.
// Geist licence text ships at public/fonts/Geist-OFL.txt (committed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const GEIST_COMMIT = 'd07fbc10040381664adb11ca590ba9402ee1914c';
const FILES = [
  {
    name: 'NotoNastaliqUrdu-Regular.ttf',
    url: 'https://raw.githubusercontent.com/googlefonts/noto-fonts/main/hinted/ttf/NotoNastaliqUrdu/NotoNastaliqUrdu-Regular.ttf',
    sha256: null, // upstream tracks main; verified by Urdu tests instead
  },
  {
    name: 'Geist-Regular.woff2',
    url: `https://raw.githubusercontent.com/vercel/geist-font/${GEIST_COMMIT}/fonts/Geist/webfonts/Geist-Regular.woff2`,
    sha256: '12e7c80de776bc74044973a26bb96842ca4bfe9e16fc6128fa5c6420e8e1d8fc',
  },
  {
    name: 'Geist-SemiBold.woff2',
    url: `https://raw.githubusercontent.com/vercel/geist-font/${GEIST_COMMIT}/fonts/Geist/webfonts/Geist-SemiBold.woff2`,
    sha256: '162dcce19c895344a8eeee8482017d975f8e555d90da21d4343e31e8c9334d79',
  },
  {
    name: 'GeistMono-Regular.woff2',
    url: `https://raw.githubusercontent.com/vercel/geist-font/${GEIST_COMMIT}/fonts/GeistMono/webfonts/GeistMono-Regular.woff2`,
    sha256: '67b27e8a75395c074cc23656acf208ccd69e674da4cad2c7d6dfa254272ad7e8',
  },
];

const dir = fileURLToPath(new URL('../public/fonts/', import.meta.url));
mkdirSync(dir, { recursive: true });
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const file of FILES) {
  const dest = join(dir, file.name);
  if (existsSync(dest) && (!file.sha256 || sha256(readFileSync(dest)) === file.sha256)) {
    console.log(`${file.name} already present${file.sha256 ? ' (hash verified)' : ''}`);
    continue;
  }
  let res;
  for (let attempt = 1; attempt <= 3; attempt++) {
    res = await fetch(file.url);
    if (res.ok) break;
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
  }
  if (!res.ok) throw new Error(`font fetch failed after 3 attempts: ${res.status} ${file.url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (file.sha256 && sha256(buf) !== file.sha256) {
    throw new Error(`font hash mismatch for ${file.name}: got ${sha256(buf)}, expected ${file.sha256}. Refusing to ship an unverified font.`);
  }
  writeFileSync(dest, buf);
  console.log(`${file.name} fetched to public/fonts/${file.sha256 ? ' (hash verified)' : ''}`);
}
