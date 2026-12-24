// Urdu/Arabic "Add text" overlay — HarfBuzz shaping + BiDi + outline
// rendering + invisible searchable layer (T04 spike PASS recipe).
//
// Honest scope, stated in the UI with this exact note: this ADDS new text on
// top of the page; it does not edit text already printed there. The visible
// glyphs are vector outlines (not selectable text objects); a searchable
// invisible layer carries the exact logical string, and /ActualText + /Lang
// are included for readers/screen readers that honour them. Extraction was
// verified exact in PDF.js (Bytpaper's viewer); copy order in other readers
// can vary (poppler-based readers reverse RTL words; Acrobat/Chrome copy
// still needs a manual check) — do not market copy/search as identical in
// every reader.
//
// Lazy by construction: the editor dynamic-imports this module only when
// Urdu/Arabic add-text is actually applied, so harfbuzz.wasm (~179 KB gz),
// bidi-js and the Nastaliq font never load for other tools. Font bytes are
// passed in by the caller (same-origin fetch in the browser, files in tests)
// so this module itself performs no network access.
import { loadPdf } from './pdfOps.js';
import { HbFont, layoutLine } from './urdu/layout.js';
import {
  existingResourceNames, makeNameAllocator, registerGlyphXObjects,
  registerInvisibleSimpleFont, invisibleLineVisualOps,
  mergePageResources, appendContentStream,
} from './urdu/pdfwrite.js';

export const URDU_ADD_TEXT_NOTE =
  'Adds new Urdu/Arabic text on top of the page in Nastaliq — letters join correctly and ' +
  'digits or English inside the line keep their order. It does not edit text already on the page. ' +
  'A searchable text layer is included; how copy/paste orders Urdu can still vary between PDF ' +
  'readers, so check the downloaded file in the reader you will share it with.';

const MAX_CHARS = 4000; // outline output grows ~15-45 KB per few lines; cap abuse
const MAX_DISTINCT_PER_LINE = 190; // invisible-layer font holds <=200 distinct chars

function parseColor(color) {
  if (color && typeof color === 'object') {
    const clamp = (v) => Math.min(1, Math.max(0, Number(v) || 0));
    return { r: clamp(color.r), g: clamp(color.g), b: clamp(color.b) };
  }
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return { r: 0.04, g: 0.04, b: 0.04 };
  const n = parseInt(m[1], 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

const distinctChars = (s) => new Set([...s]).size;

/**
 * Wrap text into laid-out lines: explicit newlines are paragraphs, wrapping
 * breaks on spaces by measured width. A single word wider than the line is
 * broken by character (joining breaks at that point, unavoidably) and
 * reported in warnings. No justification/kashida: lines are right-aligned
 * (RTL) or left-aligned (LTR) only.
 */
function wrapText(text, { fonts, baseDir, fontSize, maxWidth }) {
  const layouts = [];
  const warnings = [];
  const fits = (candidate) => {
    if (distinctChars(candidate) > MAX_DISTINCT_PER_LINE) return null;
    const layout = layoutLine(candidate, { fonts, baseDir, fontSize });
    return layout.width <= maxWidth ? layout : null;
  };

  for (const paragraph of String(text).split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { layouts.push(null); continue; } // blank line spacer
    let line = '';
    let lineLayout = null;
    const flush = () => { if (lineLayout) layouts.push(lineLayout); line = ''; lineLayout = null; };

    for (let word of words) {
      // Break an over-wide word by characters so nothing runs off the page.
      while (word && !fits(word)) {
        let cut = 1;
        while (cut < word.length && fits(word.slice(0, cut + 1))) cut++;
        if (line) flush();
        layouts.push(layoutLine(word.slice(0, cut), { fonts, baseDir, fontSize }));
        warnings.push('A very long word was split across lines, so its letters disconnect at the split.');
        word = word.slice(cut);
      }
      if (!word) continue;
      const candidate = line ? `${line} ${word}` : word;
      const candidateLayout = fits(candidate);
      if (candidateLayout) {
        line = candidate; lineLayout = candidateLayout;
      } else {
        flush();
        line = word; lineLayout = fits(word);
      }
    }
    flush();
  }
  while (layouts.length && layouts[0] === null) layouts.shift();
  while (layouts.length && layouts[layouts.length - 1] === null) layouts.pop();
  return { layouts, warnings: [...new Set(warnings)] };
}

/**
 * Add Urdu/Arabic text on top of one page.
 * x/y: anchor as fractions of page width/height from the top-left (the
 * editor's click point). For RTL text the block's right edge sits at x and
 * lines are right-aligned; the block is clamped inside 24pt page margins.
 * rotation: degrees counter-clockwise around the anchor (default 0).
 * fontBytes: Noto Nastaliq Urdu TTF; latinFontBytes: a Latin TTF for
 * English/digit runs (the editor reuses PDF.js's self-hosted Liberation
 * Sans, so there is no extra font download beyond Nastaliq).
 * Returns { bytes, warnings, lineCount, uniqueGlyphs }.
 */
export async function addUrduTextOverlay(bytes, {
  pageIndex = 0, x = 0.1, y = 0.1, text, size = 20, color = '#0A0A0A',
  rotation = 0, fontBytes, latinFontBytes, maxWidth,
} = {}) {
  if (!text?.trim()) throw new Error('Type the Urdu/Arabic text to add first.');
  if (String(text).length > MAX_CHARS) {
    throw new Error(`That text is ${String(text).length} characters. Urdu add-text is limited to ${MAX_CHARS} characters at a time so the file does not balloon — add it in parts.`);
  }
  if (!fontBytes?.length) throw new Error('The Nastaliq font could not be loaded, so Urdu text was not added.');
  if (!latinFontBytes?.length) throw new Error('The Latin font for English/digits could not be loaded, so Urdu text was not added.');

  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();

  const fonts = {
    arabic: new HbFont('arabic', fontBytes, { script: 'Arab', lang: 'ur' }),
    latin: new HbFont('latin', latinFontBytes, { script: 'Latn', lang: 'en' }),
  };
  const hasArabic = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/.test(text);
  const baseDir = hasArabic ? 'rtl' : 'ltr';
  const fontSize = Math.min(96, Math.max(8, Number(size) || 20));
  const wrapWidth = Math.max(72, Math.min(maxWidth || width - 48, width - 48));

  const { layouts, warnings } = wrapText(text, { fonts, baseDir, fontSize, maxWidth: wrapWidth });
  const drawn = layouts.filter(Boolean);
  if (!drawn.length) throw new Error('Type the Urdu/Arabic text to add first.');

  const missingChars = [...new Set(drawn.flatMap((l) => l.missing.map((m) => m.char)))]
    .filter((ch) => ch && !/\s/.test(ch));
  if (missingChars.length) {
    warnings.push(
      `These characters are not in the Nastaliq/Latin fonts and were left blank in the visible text: ${missingChars.join(' ')}. ` +
      'They are still present in the searchable layer.');
  }

  // Block geometry. Nastaliq: 2.5em line box, 2.2em leading (ascenders and
  // descenders interlock without overlap — spike sample). Latin-only: 1.35em.
  const leading = fontSize * (hasArabic ? 2.2 : 1.35);
  const blockWidth = Math.max(...drawn.map((l) => l.width));
  const firstAscent = drawn[0].ascent;
  const blockHeight = firstAscent + leading * (layouts.length - 1) + Math.abs(drawn[drawn.length - 1].descent);

  let blockLeft;
  if (baseDir === 'rtl') {
    const rightEdge = Math.min(Math.max(x * width, 24 + blockWidth), width - 24);
    blockLeft = rightEdge - blockWidth;
  } else {
    blockLeft = Math.min(Math.max(x * width, 24), Math.max(24, width - 24 - blockWidth));
  }
  let firstBaseline = height - y * height - firstAscent;
  if (blockHeight <= height - 48) {
    firstBaseline = Math.min(firstBaseline, height - 24 - firstAscent);
    firstBaseline = Math.max(firstBaseline, 24 + blockHeight - firstAscent);
  }

  const taken = existingResourceNames(doc, page);
  const allocXObject = makeNameAllocator(taken.xobject);
  const allocFont = makeNameAllocator(taken.font);
  const glyphX = registerGlyphXObjects(doc, drawn, fonts, allocXObject);

  const rgb = parseColor(color);
  const fontAdditions = new Map();
  let ops = '';
  layouts.forEach((layout, i) => {
    if (!layout) return; // blank-line spacer
    const baselineY = firstBaseline - i * leading;
    const xLeft = baseDir === 'rtl' ? blockLeft + (blockWidth - layout.width) : blockLeft;
    ops += glyphX.opsFor(layout, { xLeft, baselineY, color: rgb });
    // Per-character advances (thousandths of an em) from the shaped
    // carriers, averaged where a character repeats, so the invisible
    // layer's /Widths place selection boxes on the visible words.
    const advanceAcc = new Map();
    for (const g of layout.glyphs) {
      if (!g.clusterText) continue;
      const clusterChars = [...g.clusterText];
      for (const ch of clusterChars) {
        const acc = advanceAcc.get(ch) ?? { sum: 0, n: 0 };
        acc.sum += ((g.advance / clusterChars.length) / layout.fontSize) * 1000;
        acc.n += 1;
        advanceAcc.set(ch, acc);
      }
    }
    const invFont = registerInvisibleSimpleFont(
      doc, [...new Set([...layout.visualText])], allocFont('BytInv'),
      (ch) => {
        const acc = advanceAcc.get(ch);
        return acc ? acc.sum / acc.n : 600;
      });
    fontAdditions.set(invFont.resourceName, invFont.ref);
    ops += invisibleLineVisualOps(layout, invFont, { xLeft, baselineY });
  });

  if (rotation) {
    const rad = (Number(rotation) * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const ax = baseDir === 'rtl' ? blockLeft + blockWidth : blockLeft;
    const ay = firstBaseline;
    const e = ax - cos * ax + sin * ay;
    const f = ay - sin * ax - cos * ay;
    const n = (v) => v.toFixed(6).replace(/\.?0+$/, '') || '0';
    ops = `q ${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(e)} ${n(f)} cm\n${ops}Q\n`;
  }

  mergePageResources(doc, page, { fonts: fontAdditions, xobjects: glyphX.xobjects });
  appendContentStream(doc, page, ops);

  return {
    bytes: await doc.save({ useObjectStreams: true }),
    warnings,
    lineCount: drawn.length,
    uniqueGlyphs: glyphX.uniqueGlyphs,
  };
}
