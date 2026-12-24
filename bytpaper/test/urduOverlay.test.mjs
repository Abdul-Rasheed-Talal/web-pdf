// Urdu/Arabic add-text overlay (HarfBuzz + BiDi + outlines + invisible
// line-visual layer). Extraction assertions use PDF.js — the same engine as
// Bytpaper's viewer, and the extractor the T04 spike verified exact logical
// order in. Other readers can differ (poppler reverses RTL words on copy;
// Acrobat/Chrome copy is a manual check) — these tests must not be read as
// a claim about every reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, PDFName, PDFDict, PDFArray, PDFNumber } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addUrduTextOverlay } from '../src/lib/urduOverlay.js';

const fontBytes = new Uint8Array(readFileSync(new URL('../public/fonts/NotoNastaliqUrdu-Regular.ttf', import.meta.url)));
const latinFontBytes = new Uint8Array(readFileSync(new URL('../public/pdfjs/standard_fonts/LiberationSans-Regular.ttf', import.meta.url)));
const fonts = { fontBytes, latinFontBytes };

async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('Bytellia invoice INV-2026-123', { x: 50, y: 780, size: 16, font });
  page.drawText('Total due: Rs 125,000', { x: 50, y: 750, size: 12, font });
  return doc.save();
}

async function pageText(bytes, pageIndex = 0) {
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const tc = await (await pdf.getPage(pageIndex + 1)).getTextContent();
  return tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
}

test('urdu overlay: mixed Urdu + English + digits extracts as exact logical string', async () => {
  const line = 'میرا نام Abdul ہے، نمبر 123';
  const { bytes, warnings, lineCount } = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.25, text: line, size: 20, ...fonts,
  });
  assert.equal(lineCount, 1);
  assert.deepEqual(warnings, []);
  const text = await pageText(bytes);
  // Existing page content survives the resource/content merge…
  assert.match(text, /Bytellia invoice INV-2026-123/);
  assert.match(text, /Total due: Rs 125,000/);
  // …and the overlay extracts character-for-character in logical order,
  // digits after نمبر reading 123 (not 321, not moved to the other end).
  assert.ok(text.includes(line), `expected exact logical line in extraction, got: ${text}`);
  const at = text.indexOf(line);
  assert.ok(text.indexOf('123', at) > text.indexOf('نمبر', at), 'digits stay after the Urdu word they follow');
});

test('urdu overlay: pure Urdu line and phone number token extract exactly', async () => {
  const pure = 'پاکستان کا دارالحکومت اسلام آباد ہے۔';
  // Spike corpus L5: parentheses, price and phone in one line.
  const phone = 'قیمت (500 روپے) ہے، فون: 0300-1234567';
  const { bytes } = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.3, text: `${pure}\n${phone}`, size: 20, ...fonts,
  });
  const text = await pageText(bytes);
  assert.ok(text.includes(pure), `pure Urdu line exact, got: ${text}`);
  assert.ok(text.includes(phone), `phone token not segment-flipped, got: ${text}`);

  // Known extractor variance, documented not hidden: a short line that is a
  // single RTL word + colon + trailing number ("فون: 0300-1234567") comes
  // back from PDF.js segment-flipped ("0300-1234567 :فون") even though the
  // visual order and /ActualText are exact. The digit token itself must
  // never flip segments — that is the guarantee asserted here.
  const short = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.3, text: 'فون: 0300-1234567', size: 20, ...fonts,
  });
  const shortText = await pageText(short.bytes);
  assert.ok(shortText.includes('0300-1234567'), `phone digits intact, got: ${shortText}`);
  assert.ok(!shortText.includes('1234567-0300'), 'phone segments never flip');
  assert.match(shortText, /فون/);
});

test('urdu overlay: spike corpus lines extract exactly (PDF.js)', async () => {
  const corpus = [
    'یہ پیج بائٹ کا اردو ٹیسٹ ہے 123',
    'نمبر ۱۲۳۴۵ اور تاریخ ۲۳ دسمبر ۲۰۲۶',
    'السلام عليكم، الرقم 456 والاسم Abdul',
    'نمبر 123',
  ];
  const { bytes } = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.95, y: 0.2, text: corpus.join('\n'), size: 20, ...fonts,
  });
  const text = await pageText(bytes);
  for (const line of corpus) {
    assert.ok(text.includes(line), `exact: ${line} — got: ${text}`);
  }
});

test('urdu overlay: long paragraph wraps on spaces, colour + rotation keep extraction', async () => {
  const para = 'محنت اور ایمانداری کامیابی کی کنجی ہے، علم روشنی ہے اور جہالت اندھیرا۔ ' +
    'یہ ایک لمبا پیراگراف ہے جو صفحے کی چوڑائی کے مطابق خود بخود اگلی سطر پر چلا جائے گا۔';
  const { bytes, lineCount } = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.35, text: para, size: 18, color: '#B91C1C', ...fonts,
  });
  assert.ok(lineCount >= 2, `expected wrapping, got ${lineCount} line(s)`);
  const text = await pageText(bytes);
  assert.match(text, /محنت/);
  assert.match(text, /جہالت/);
  assert.ok(!/[\u0000-\u0008\u000e-\u001f]/.test(text), 'no control-character pollution');

  const rotated = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.5, y: 0.5, text: 'میرا نام Abdul ہے، نمبر 123',
    size: 20, rotation: 90, ...fonts,
  });
  assert.ok((await pageText(rotated.bytes)).includes('میرا نام Abdul ہے، نمبر 123'));
});

test('urdu overlay: second overlay merges into page that already has overlay resources', async () => {
  const first = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.25, text: 'پہلی سطر یہ ہے', size: 20, ...fonts,
  });
  const second = await addUrduTextOverlay(first.bytes, {
    pageIndex: 0, x: 0.9, y: 0.45, text: 'دوسری سطر نمبر 456', size: 20, ...fonts,
  });
  const text = await pageText(second.bytes);
  assert.match(text, /Bytellia invoice/);
  assert.ok(text.includes('پہلی سطر یہ ہے'), `first overlay intact, got: ${text}`);
  assert.ok(text.includes('دوسری سطر نمبر 456'), `second overlay exact, got: ${text}`);
});

test('urdu overlay: missing glyphs warn instead of silently drawing .notdef', async () => {
  const { bytes, warnings } = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.25, text: 'سلام 中文', size: 20, ...fonts,
  });
  assert.ok(warnings.some((w) => w.includes('not in the Nastaliq/Latin fonts')),
    `expected missing-glyph warning, got: ${JSON.stringify(warnings)}`);
  // Characters remain in the searchable layer even though not drawn.
  assert.ok((await pageText(bytes)).includes('中文'));
});

test('urdu overlay: invalid input rejected plainly', async () => {
  const base = await makePdf();
  await assert.rejects(
    () => addUrduTextOverlay(base, { text: '   ', ...fonts }), /Type the Urdu/);
  await assert.rejects(
    () => addUrduTextOverlay(base, { text: 'سلام', fontBytes, latinFontBytes: null }), /Latin font/);
  await assert.rejects(
    () => addUrduTextOverlay(base, { pageIndex: 9, text: 'سلام', ...fonts }), /does not exist/);
});

test('urdu overlay: invisible layer has real widths so touch selection can hit it', async () => {
  // Regression (Abdul's phone, 2026-12-24): the invisible font originally
  // had no /Widths and fake glyph names, so poppler/pdfium-class readers
  // gave every character ~zero width — the line's selection box collapsed
  // to ~3pt and long-press copy failed, while PDF.js substituted widths
  // and extraction tests passed. Guard both structure and geometry.
  const line = 'میرا نام Abdul ہے، نمبر 123';
  const { bytes } = await addUrduTextOverlay(await makePdf(), {
    pageIndex: 0, x: 0.9, y: 0.25, text: line, size: 20, ...fonts,
  });
  const doc = await PDFDocument.load(bytes);
  let invFonts = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    if (obj.get(PDFName.of('Subtype'))?.toString() !== '/Type1') continue;
    if (!obj.get(PDFName.of('ToUnicode'))) continue;
    invFonts += 1;
    const first = obj.get(PDFName.of('FirstChar'))?.asNumber();
    const last = obj.get(PDFName.of('LastChar'))?.asNumber();
    const widths = obj.get(PDFName.of('Widths'));
    assert.ok(widths instanceof PDFArray, 'invisible font declares /Widths');
    assert.equal(widths.size(), last - first + 1, 'one width per character code');
    for (let i = 0; i < widths.size(); i++) {
      assert.ok(widths.get(i) instanceof PDFNumber && widths.get(i).asNumber() > 0,
        'every character width is positive');
    }
    assert.ok(obj.get(PDFName.of('FontDescriptor')), 'invisible font declares /FontDescriptor');
    const diffs = obj.get(PDFName.of('Encoding'))?.get(PDFName.of('Differences'));
    const names = [];
    for (let i = 1; i < diffs.size(); i++) names.push(diffs.get(i).toString());
    assert.ok(names.every((n) => n === '/space' || /^\/uni[0-9A-F]{4,6}$/.test(n)),
      `glyph names are uniXXXX, got: ${names.join(' ')}`);
  }
  assert.ok(invFonts >= 1, 'found the invisible-layer font');

  // Geometry: the Urdu item must span the visible line (~203pt at 20pt),
  // not collapse. Pre-fix PDF.js reported 158pt, poppler ~3pt.
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const tc = await (await pdf.getPage(1)).getTextContent();
  const item = tc.items.find((it) => it.str === line);
  assert.ok(item, 'Urdu line is one extraction item');
  assert.ok(item.width > 185 && item.width < 220,
    `selection geometry spans the line, got width ${item.width}`);
});
