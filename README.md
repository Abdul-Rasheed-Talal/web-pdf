# Bytpaper by Bytellia

> Repository: `Bytellia/bytpaper` (renamed from `web-pdf` on transfer to the Bytellia organization, 2026-12-26).

Private-by-default, browser-based PDF editor — core tools run on-device, no upload, no signup, no watermark. Live at [bytpaper.bytellia.com](https://bytpaper.bytellia.com); `pdf.bytellia.com` redirects here.

## Layout

- `bytpaper/` — the Bytpaper app (React + Vite, prerendered tool pages). Cloudflare Worker `bytpaper` builds from this folder on pushes touching `bytpaper/*`.
- Root `index.html` — legacy Web PDF demo, served by the `bytellia-pdf` redirect worker.

## Develop

```bash
cd bytpaper
npm install
npm run dev
npm test
npm run build
```
