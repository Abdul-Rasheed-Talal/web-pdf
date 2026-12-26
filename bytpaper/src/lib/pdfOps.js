// Core on-device PDF operations (pdf-lib). Pure byte-in / byte-out functions
// so they are unit-testable in Node and reusable from the editor UI.
// Never use pdf-lib for encryption: protect and unlock live in qpdf.js (AES-256).
import {
  PDFDocument, StandardFonts, degrees, rgb,
  PDFName, PDFString, PDFArray, PDFDict, PDFNumber,
} from 'pdf-lib';
import { ERR, LIMITS, assertPdfHeader, assertSize } from './errors.js';

export const PAGE_PRESETS = {
  a4: { label: 'A4 (210 x 297 mm)', width: 595.28, height: 841.89 },
  letter: { label: 'US Letter (8.5 x 11 in)', width: 612, height: 792 },
  legal: { label: 'US Legal (8.5 x 14 in)', width: 612, height: 1008 },
  square: { label: 'Square (600 x 600 pt)', width: 600, height: 600 },
};

export async function loadPdf(bytes, { allowEncrypted = false, updateMetadata = true } = {}) {
  // updateMetadata:false stops pdf-lib restamping Producer/ModDate on load.
  assertPdfHeader(bytes);
  assertSize(bytes);
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: allowEncrypted, updateMetadata });
  } catch (e) {
    if (/encrypt/i.test(e.message)) throw ERR.encrypted();
    throw ERR.corrupt(e.message?.slice(0, 120));
  }
  if (!allowEncrypted && doc.isEncrypted) throw ERR.encrypted();
  let pages;
  try { pages = doc.getPageCount(); } catch (e) { throw ERR.corrupt(e.message?.slice(0, 120)); }
  if (pages === 0) throw ERR.empty();
  if (pages > LIMITS.maxPages) {
    throw new Error(`This PDF has ${pages} pages. The on-device limit is ${LIMITS.maxPages} pages. Split it first.`);
  }
  return doc;
}

export async function createBlankPdf({ pageCount = 1, preset = 'a4', landscape = false } = {}) {
  const count = Number(pageCount);
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error('Choose between 1 and 100 blank pages.');
  }
  const spec = PAGE_PRESETS[preset] || PAGE_PRESETS.a4;
  const w = landscape ? spec.height : spec.width;
  const h = landscape ? spec.width : spec.height;
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) doc.addPage([w, h]);
  return doc.save({ useObjectStreams: true });
}

export async function inspectPdf(bytes) {
  const doc = await loadPdf(bytes, { updateMetadata: false });
  return {
    pageCount: doc.getPageCount(),
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    pageSizes: doc.getPages().map((p) => {
      const s = p.getSize();
      return { width: s.width, height: s.height, rotation: p.getRotation().angle };
    }),
  };
}

export async function mergePdfs(listOfBytes) {
  if (!listOfBytes?.length) throw new Error('Add at least one PDF to merge.');
  const out = await PDFDocument.create();
  for (const bytes of listOfBytes) {
    const src = await loadPdf(bytes);
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  }
  if (out.getPageCount() === 0) throw ERR.empty();
  return out.save({ useObjectStreams: true });
}

/** Parse "1, 3-5, 8", "all", "odd", or "even" into sorted unique 0-based indices. */
export function parsePageSelection(input, pageCount) {
  if (typeof input !== 'string' || !input.trim()) throw ERR.badRange(input ?? '');
  const trimmed = input.trim().toLowerCase();
  if (trimmed === 'all') return Array.from({ length: pageCount }, (_, i) => i);
  if (trimmed === 'odd') return Array.from({ length: pageCount }, (_, i) => i).filter((i) => i % 2 === 0);
  if (trimmed === 'even') {
    const evens = Array.from({ length: pageCount }, (_, i) => i).filter((i) => i % 2 === 1);
    if (!evens.length) throw new Error('This document has only 1 page, so there are no even pages.');
    return evens;
  }
  const picked = new Set();
  for (const rawPart of input.split(',')) {
    const part = rawPart.trim();
    const m = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) throw ERR.badRange(input);
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a || b > pageCount) {
      throw new Error(`Page selection "${input}" is outside this document (1-${pageCount}).`);
    }
    for (let p = a; p <= b; p++) picked.add(p - 1);
  }
  return [...picked].sort((x, y) => x - y);
}

function resolveIndices(selection, pageCount) {
  if (selection === 'all') return Array.from({ length: pageCount }, (_, i) => i);
  if (Array.isArray(selection)) return selection;
  return parsePageSelection(selection, pageCount);
}

export async function extractPages(bytes, selection) {
  const src = await loadPdf(bytes);
  const indices = resolveIndices(selection, src.getPageCount());
  if (!indices.length) throw ERR.badRange(String(selection));
  const out = await PDFDocument.create();
  (await out.copyPages(src, indices)).forEach((p) => out.addPage(p));
  return out.save({ useObjectStreams: true });
}

export async function splitEvery(bytes, every) {
  if (!Number.isInteger(every) || every < 1) {
    throw new Error('Split size must be a whole number of pages (1 or more).');
  }
  const src = await loadPdf(bytes);
  const total = src.getPageCount();
  const parts = [];
  for (let start = 0; start < total; start += every) {
    const idx = [];
    for (let i = start; i < Math.min(start + every, total); i++) idx.push(i);
    const out = await PDFDocument.create();
    (await out.copyPages(src, idx)).forEach((p) => out.addPage(p));
    parts.push(await out.save({ useObjectStreams: true }));
  }
  return parts;
}

/**
 * Reorder, duplicate, delete, or rotate pages in one pass.
 * order: array of 0-based source indices in desired output order.
 * rotations: map of source index (or output position via posRotations) -> extra degrees.
 */
export async function organizePages(bytes, order, rotations = {}) {
  const src = await loadPdf(bytes);
  const total = src.getPageCount();
  if (!order?.length) throw new Error('Keep at least one page. Deleting every page would produce an empty file.');
  for (const i of order) {
    if (!Number.isInteger(i) || i < 0 || i >= total) {
      throw new Error(`Page ${i + 1} does not exist in this document.`);
    }
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, order);
  copied.forEach((page, pos) => {
    const extra = rotations[order[pos]] || 0;
    if (extra % 90 !== 0) throw new Error('Rotation must be a multiple of 90 degrees.');
    page.setRotation(degrees(((page.getRotation().angle + extra) % 360 + 360) % 360));
    out.addPage(page);
  });
  return out.save({ useObjectStreams: true });
}

export async function rotatePages(bytes, selection, deltaDegrees) {
  const src = await loadPdf(bytes);
  const indices = resolveIndices(selection, src.getPageCount());
  const rotations = {};
  indices.forEach((i) => { rotations[i] = deltaDegrees; });
  return organizePages(bytes, src.getPageIndices(), rotations);
}

export async function insertBlankPage(bytes, { afterIndex = -1, preset = null, landscape = false } = {}) {
  const doc = await loadPdf(bytes);
  const total = doc.getPageCount();
  const insertAt = Math.max(0, Math.min(total, afterIndex + 1));
  let width;
  let height;
  if (preset && PAGE_PRESETS[preset]) {
    width = landscape ? PAGE_PRESETS[preset].height : PAGE_PRESETS[preset].width;
    height = landscape ? PAGE_PRESETS[preset].width : PAGE_PRESETS[preset].height;
  } else {
    const refPage = doc.getPage(Math.max(0, Math.min(total - 1, afterIndex >= 0 ? afterIndex : 0)));
    const size = refPage.getSize();
    width = size.width;
    height = size.height;
  }
  doc.insertPage(insertAt, [width, height]);
  return doc.save({ useObjectStreams: true });
}

export async function duplicatePages(bytes, indices) {
  const src = await loadPdf(bytes);
  const total = src.getPageCount();
  const targets = new Set(resolveIndices(indices, total));
  if (!targets.size) throw new Error('Choose at least one page to duplicate.');
  const order = [];
  for (let i = 0; i < total; i++) {
    order.push(i);
    if (targets.has(i)) order.push(i);
  }
  return organizePages(bytes, order);
}

export async function insertPdfAt(baseBytes, insertBytes, afterIndex = -1) {
  const base = await loadPdf(baseBytes);
  const extra = await loadPdf(insertBytes);
  const total = base.getPageCount();
  const insertAt = Math.max(0, Math.min(total, afterIndex + 1));
  const out = await PDFDocument.create();
  const beforeIdx = Array.from({ length: insertAt }, (_, i) => i);
  const afterIdx = Array.from({ length: total - insertAt }, (_, i) => i + insertAt);
  if (beforeIdx.length) (await out.copyPages(base, beforeIdx)).forEach((p) => out.addPage(p));
  (await out.copyPages(extra, extra.getPageIndices())).forEach((p) => out.addPage(p));
  if (afterIdx.length) (await out.copyPages(base, afterIdx)).forEach((p) => out.addPage(p));
  return out.save({ useObjectStreams: true });
}

export async function reversePages(bytes) {
  const src = await loadPdf(bytes);
  const order = src.getPageIndices().reverse();
  return organizePages(bytes, order);
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return rgb(0.04, 0.04, 0.04);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function pickStandardFont(family = 'helvetica', bold = false, italic = false) {
  const f = String(family || 'helvetica').toLowerCase();
  if (f === 'times') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (f === 'courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

function wrapFontLines(text, font, size, maxWidthPt) {
  const rawLines = String(text).split('\n');
  if (!maxWidthPt || maxWidthPt <= 0) return rawLines;
  const out = [];
  for (const para of rawLines) {
    if (!para) { out.push(''); continue; }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || font.widthOfTextAtSize(candidate, size) <= maxWidthPt) {
        current = candidate;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

/**
 * Add a text overlay on top of a page (not editing existing PDF text).
 * x/y are fractions of page width/height from the top-left.
 */
export async function addTextOverlay(bytes, {
  pageIndex = 0, x = 0.1, y = 0.1, text, size = 14, color = '#0A0A0A',
  bold = false, italic = false, family = 'helvetica', opacity = 1,
  align = 'left', maxWidthFrac = null, bgColor = '', padding = 4,
} = {}) {
  if (!text?.trim()) throw new Error('Type the text to add first.');
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const font = await doc.embedFont(pickStandardFont(family, bold, italic));
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const boxW = maxWidthFrac ? Math.max(24, maxWidthFrac * width) : null;
  const lines = wrapFontLines(text, font, size, boxW ? boxW - padding * 2 : null);
  const lineHeight = size * 1.35;
  const measuredW = Math.max(...lines.map((l) => font.widthOfTextAtSize(l || ' ', size)), 10);
  const blockW = boxW || measuredW + padding * 2;
  const blockH = lines.length * lineHeight + padding * 2;
  const originX = x * width;
  const topY = height - y * height;

  if (bgColor) {
    page.drawRectangle({
      x: originX - padding,
      y: topY - blockH + padding,
      width: blockW,
      height: blockH,
      color: hexToRgb(bgColor),
      opacity: Math.min(1, Math.max(0.05, Number(opacity) || 1)),
    });
  }

  lines.forEach((line, i) => {
    const lw = font.widthOfTextAtSize(line, size);
    let drawX = originX;
    if (align === 'center' && boxW) drawX = originX + Math.max(0, (boxW - padding * 2 - lw) / 2);
    else if (align === 'right' && boxW) drawX = originX + Math.max(0, boxW - padding * 2 - lw);
    page.drawText(line, {
      x: drawX,
      y: topY - size - i * lineHeight,
      size,
      font,
      color: hexToRgb(color),
      opacity: Math.min(1, Math.max(0.05, Number(opacity) || 1)),
    });
  });
  return doc.save({ useObjectStreams: true });
}

/**
 * Modify or delete an existing text line region on a page.
 * Draws an opaque background-matched cover over the original line bounding
 * box (when bgColor is provided) and renders replacement text at the matched
 * baseline. Leaving newText empty cleanly removes the visual line.
 * For permanent removal from the PDF text layer, combine with
 * applyRasterizedRedaction first, then call replaceTextRegion with bgColor=''.
 */
export async function replaceTextRegion(bytes, {
  pageIndex = 0, rect, newText = '', size = 12, color = '#0A0A0A',
  bgColor = '#FFFFFF', family = 'helvetica', bold = false, italic = false,
  align = 'left', padPt = 2,
} = {}) {
  if (!rect || rect.w <= 0 || rect.h <= 0) {
    throw new Error('Select an existing text line on the page first.');
  }
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const pad = Math.max(0, Number(padPt) || 0);

  const rx = Math.max(0, rect.x * width - pad);
  const rw = Math.min(width - rx, rect.w * width + pad * 2);
  const rh = rect.h * height + pad * 2;
  const ry = Math.max(0, height - (rect.y + rect.h) * height - pad);

  if (bgColor) {
    page.drawRectangle({
      x: rx,
      y: ry,
      width: rw,
      height: rh,
      color: hexToRgb(bgColor),
      opacity: 1,
    });
  }

  const textStr = String(newText ?? '');
  if (textStr.trim()) {
    const font = await doc.embedFont(pickStandardFont(family, bold, italic));
    const fontSize = Math.max(6, Math.min(96, Number(size) || 12));
    const lines = textStr.split('\n');
    const lineHeight = fontSize * 1.25;
    const baseY = height - (rect.y + rect.h * 0.78) * height;
    const origX = rect.x * width;
    const origW = rect.w * width;

    lines.forEach((line, i) => {
      const lw = font.widthOfTextAtSize(line, fontSize);
      let drawX = origX;
      if (align === 'center') drawX = origX + (origW - lw) / 2;
      else if (align === 'right') drawX = origX + (origW - lw);
      page.drawText(line, {
        x: Math.max(4, drawX),
        y: baseY - i * lineHeight,
        size: fontSize,
        font,
        color: hexToRgb(color),
      });
    });
  }
  return doc.save({ useObjectStreams: true });
}

export async function insertImage(bytes, {
  pageIndex = 0, imageBytes, imageType = 'png', rect, opacity = 1, rotation = 0,
} = {}) {
  if (!imageBytes?.length) throw new Error('Choose an image (PNG or JPG) first.');
  if (!rect || rect.w <= 0 || rect.h <= 0) throw new Error('Choose where the image goes on the page.');
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  let img;
  try {
    img = (imageType === 'jpg' || imageType === 'jpeg')
      ? await doc.embedJpg(imageBytes)
      : await doc.embedPng(imageBytes);
  } catch {
    throw new Error('That image could not be read. Use a PNG or JPG file.');
  }
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const w = rect.w * width;
  const h = rect.h * height;
  const x = rect.x * width;
  const y = height - (rect.y + rect.h) * height;
  page.drawImage(img, {
    x,
    y,
    width: w,
    height: h,
    opacity: Math.min(1, Math.max(0.05, Number(opacity) || 1)),
    rotate: degrees(Number(rotation) || 0),
  });
  return doc.save({ useObjectStreams: true });
}

export async function addStamp(bytes, {
  pageIndex = 0, text = 'APPROVED', subtext = '', rect = { x: 0.62, y: 0.08, w: 0.28, h: 0.08 },
  color = '#3F6212', opacity = 0.9, rotation = 0,
} = {}) {
  const label = String(text || '').trim().toUpperCase();
  if (!label) throw new Error('Enter stamp text first.');
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const c = hexToRgb(color);
  const op = Math.min(1, Math.max(0.1, Number(opacity) || 0.9));

  const w = Math.max(72, (rect?.w || 0.26) * width);
  const h = Math.max(32, (rect?.h || 0.07) * height);
  const x = (rect?.x ?? 0.62) * width;
  const y = height - ((rect?.y ?? 0.08) * height) - h;
  const rot = degrees(Number(rotation) || 0);

  page.drawRectangle({
    x, y, width: w, height: h,
    borderColor: c, borderWidth: 2.2, borderOpacity: op,
    color: c, opacity: op * 0.08, rotate: rot,
  });
  page.drawRectangle({
    x: x + 3, y: y + 3, width: w - 6, height: h - 6,
    borderColor: c, borderWidth: 0.8, borderOpacity: op, rotate: rot,
  });

  const maxLabelW = w - 16;
  let fontSize = Math.min(20, Math.max(9, h * (subtext ? 0.36 : 0.48)));
  while (fontSize > 8 && bold.widthOfTextAtSize(label, fontSize) > maxLabelW) fontSize -= 0.5;
  const tw = bold.widthOfTextAtSize(label, fontSize);
  const labelY = subtext ? y + h * 0.48 : y + (h - fontSize) / 2 + 1;
  page.drawText(label, {
    x: x + (w - tw) / 2, y: labelY, size: fontSize, font: bold, color: c, opacity: op, rotate: rot,
  });

  if (subtext?.trim()) {
    const sub = subtext.trim();
    const subSize = Math.min(10, Math.max(7, fontSize * 0.58));
    const sw = regular.widthOfTextAtSize(sub, subSize);
    page.drawText(sub, {
      x: x + (w - sw) / 2, y: y + h * 0.18, size: subSize, font: regular, color: c, opacity: op * 0.9, rotate: rot,
    });
  }
  return doc.save({ useObjectStreams: true });
}

export async function addShape(bytes, {
  pageIndex = 0, kind = 'rect', rect, strokeColor = '#0A0A0A', fillColor = '',
  strokeWidth = 2, opacity = 1,
} = {}) {
  if (!rect || rect.w <= 0 || rect.h <= 0) throw new Error('Drag on the page to place the shape first.');
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const x = rect.x * width;
  const y = height - (rect.y + rect.h) * height;
  const w = rect.w * width;
  const h = rect.h * height;
  const op = Math.min(1, Math.max(0.05, Number(opacity) || 1));
  const sw = Math.max(0.5, Number(strokeWidth) || 2);

  if (kind === 'whiteout') {
    page.drawRectangle({
      x, y, width: w, height: h,
      color: hexToRgb(fillColor || '#FFFFFF'),
      opacity: 1,
    });
  } else if (kind === 'rect') {
    page.drawRectangle({
      x, y, width: w, height: h,
      borderColor: hexToRgb(strokeColor),
      borderWidth: sw,
      borderOpacity: op,
      ...(fillColor ? { color: hexToRgb(fillColor), opacity: op } : {}),
    });
  } else if (kind === 'ellipse') {
    page.drawEllipse({
      x: x + w / 2,
      y: y + h / 2,
      xScale: w / 2,
      yScale: h / 2,
      borderColor: hexToRgb(strokeColor),
      borderWidth: sw,
      borderOpacity: op,
      ...(fillColor ? { color: hexToRgb(fillColor), opacity: op } : {}),
    });
  } else if (kind === 'line' || kind === 'arrow') {
    const start = { x, y: y + h };
    const end = { x: x + w, y };
    const c = hexToRgb(strokeColor);
    page.drawLine({ start, end, thickness: sw, color: c, opacity: op });
    if (kind === 'arrow') {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = Math.max(10, sw * 4.5);
      for (const delta of [Math.PI * 0.82, -Math.PI * 0.82]) {
        page.drawLine({
          start: end,
          end: { x: end.x + Math.cos(angle + delta) * headLen, y: end.y + Math.sin(angle + delta) * headLen },
          thickness: sw,
          color: c,
          opacity: op,
        });
      }
    }
  } else {
    throw new Error(`Unknown shape kind: ${kind}`);
  }
  return doc.save({ useObjectStreams: true });
}

function addAnnotation(doc, page, dictEntries) {
  const ctx = doc.context;
  const annot = ctx.flateStream('', dictEntries);
  const ref = ctx.register(annot);
  const existing = page.node.lookup(PDFName.of('Annots'));
  if (existing instanceof PDFArray) existing.push(ref);
  else page.node.set(PDFName.of('Annots'), ctx.obj([ref]));
  return ref;
}

// Build a standard PDF Normal Appearance (/AP -> /N) Form XObject so
// PDF.js, Chrome, Safari, Preview, and Acrobat all render markup annotations
// identically without baking them permanently into the page content stream.
function makeMarkupAppearance(doc, kind, width, height, c, opacity) {
  const ctx = doc.context;
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const n = (v) => Number(v).toFixed(3);
  let opsStr = '';
  if (kind === 'highlight') {
    opsStr = `q /GS0 gs ${n(c.red)} ${n(c.green)} ${n(c.blue)} rg 0 0 ${n(w)} ${n(h)} re f Q\n`;
  } else if (kind === 'underline') {
    const lw = Math.max(1.2, Math.min(3, h * 0.12));
    opsStr = `q /GS0 gs ${n(c.red)} ${n(c.green)} ${n(c.blue)} RG ${n(lw)} w 0 ${n(lw)} m ${n(w)} ${n(lw)} l S Q\n`;
  } else if (kind === 'strikeout') {
    const lw = Math.max(1.2, Math.min(3, h * 0.12));
    const midY = h * 0.5;
    opsStr = `q /GS0 gs ${n(c.red)} ${n(c.green)} ${n(c.blue)} RG ${n(lw)} w 0 ${n(midY)} m ${n(w)} ${n(midY)} l S Q\n`;
  }
  const gsDict = ctx.obj({
    Type: PDFName.of('ExtGState'),
    ca: PDFNumber.of(opacity),
    CA: PDFNumber.of(opacity),
  });
  const resources = ctx.obj({
    ExtGState: ctx.obj({ GS0: gsDict }),
  });
  const apStream = ctx.flateStream(opsStr, {
    Type: PDFName.of('XObject'),
    Subtype: PDFName.of('Form'),
    BBox: ctx.obj([0, 0, w, h]),
    Resources: resources,
  });
  const apRef = ctx.register(apStream);
  return ctx.obj({ N: apRef });
}

/**
 * Annotations:
 * - highlight / underline / strikeout: real PDF markup annotations with /AP appearance
 * - note: real /Text sticky-note annotation with contents
 * - draw: freehand polyline drawn onto the page (flattened by design)
 */
export async function annotate(bytes, {
  pageIndex = 0, kind, rect, points, strokes, noteText = '', color = '#A3E635', strokeWidth = 2,
} = {}) {
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const c = hexToRgb(color);
  const ctx = doc.context;

  if (kind === 'highlight' || kind === 'underline' || kind === 'strikeout') {
    if (!rect || rect.w <= 0 || rect.h <= 0) throw new Error('Drag over the text area on the page first.');
    const x1 = rect.x * width;
    const x2 = (rect.x + rect.w) * width;
    const yTop = height - rect.y * height;
    const yBot = height - (rect.y + rect.h) * height;
    const subtype = kind === 'highlight' ? 'Highlight' : kind === 'underline' ? 'Underline' : 'StrikeOut';
    const alpha = kind === 'highlight' ? 0.38 : 0.95;
    const ap = makeMarkupAppearance(doc, kind, x2 - x1, yTop - yBot, c, alpha);
    addAnnotation(doc, page, {
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of(subtype),
      Rect: ctx.obj([x1, yBot, x2, yTop]),
      QuadPoints: ctx.obj([x1, yTop, x2, yTop, x1, yBot, x2, yBot]),
      C: ctx.obj([c.red, c.green, c.blue]),
      CA: PDFNumber.of(alpha),
      AP: ap,
      Contents: PDFString.of(noteText || `${subtype} (Bytpaper)`),
      F: PDFNumber.of(4),
    });
  } else if (kind === 'note') {
    if (!noteText.trim()) throw new Error('Write the note text first.');
    const px = (rect?.x ?? 0.1) * width;
    const py = height - (rect?.y ?? 0.1) * height;
    addAnnotation(doc, page, {
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Text'),
      Rect: ctx.obj([px, py - 20, px + 20, py]),
      Contents: PDFString.of(noteText),
      C: ctx.obj([c.red, c.green, c.blue]),
      Open: ctx.obj(false),
      F: PDFNumber.of(4),
    });
    page.drawRectangle({ x: px, y: py - 14, width: 14, height: 14, color: c, opacity: 0.9 });
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    page.drawText('!', { x: px + 5, y: py - 11, size: 10, font, color: rgb(0.04, 0.04, 0.04) });
  } else if (kind === 'draw') {
    const list = Array.isArray(strokes) && strokes.length ? strokes : (points ? [points] : []);
    if (!list.length || list.every((s) => !s || s.length < 2)) throw new Error('Draw on the page first.');
    const thickness = Math.max(0.5, Number(strokeWidth) || 2);
    for (const stroke of list) {
      for (let i = 1; i < stroke.length; i++) {
        page.drawLine({
          start: { x: stroke[i - 1].x * width, y: height - stroke[i - 1].y * height },
          end: { x: stroke[i].x * width, y: height - stroke[i].y * height },
          thickness,
          color: c,
          opacity: 0.95,
        });
      }
    }
  } else {
    throw new Error(`Unknown annotation kind: ${kind}`);
  }
  return doc.save({ useObjectStreams: true });
}

/**
 * Permanent rasterized redaction: replaces redacted pages with flattened
 * raster images (which already have redaction bars burned in) so underlying
 * text and vector content on those pages are genuinely deleted and cannot be
 * extracted. Non-redacted pages keep their original vectors.
 */
export async function applyRasterizedRedaction(bytes, pageRedactions) {
  if (!Array.isArray(pageRedactions) || !pageRedactions.length) {
    throw new Error('Mark at least one area to redact first.');
  }
  const src = await loadPdf(bytes);
  const total = src.getPageCount();
  const byPage = new Map();
  for (const item of pageRedactions) {
    if (!Number.isInteger(item.pageIndex) || item.pageIndex < 0 || item.pageIndex >= total) {
      throw new Error(`Page ${(item.pageIndex ?? 0) + 1} does not exist.`);
    }
    if (!item.pngBytes?.length) throw new Error('Redacted page image is empty.');
    byPage.set(item.pageIndex, item.pngBytes);
  }
  const out = await PDFDocument.create();
  for (let i = 0; i < total; i++) {
    if (byPage.has(i)) {
      const orig = src.getPage(i);
      const { width, height } = orig.getSize();
      const rot = ((orig.getRotation().angle % 360) + 360) % 360;
      const swapped = rot === 90 || rot === 270;
      const dispW = swapped ? height : width;
      const dispH = swapped ? width : height;
      const img = await out.embedPng(byPage.get(i));
      const newPage = out.addPage([dispW, dispH]);
      newPage.drawImage(img, { x: 0, y: 0, width: dispW, height: dispH });
    } else {
      const [copied] = await out.copyPages(src, [i]);
      out.addPage(copied);
    }
  }
  return out.save({ useObjectStreams: true });
}

function expandTokens(tpl, { pageNum, total, dateStr, filename }) {
  return String(tpl || '')
    .replaceAll('{page}', String(pageNum))
    .replaceAll('{total}', String(total))
    .replaceAll('{date}', dateStr)
    .replaceAll('{filename}', filename);
}

export async function addHeaderFooter(bytes, {
  headerLeft = '', headerCenter = '', headerRight = '',
  footerLeft = '', footerCenter = '', footerRight = '',
  selection = 'all', fontSize = 9, marginPt = 28, color = '#525252',
  filename = '', startNumber = 1,
} = {}) {
  const anyText = [headerLeft, headerCenter, headerRight, footerLeft, footerCenter, footerRight]
    .some((s) => String(s || '').trim());
  if (!anyText) throw new Error('Enter at least one header or footer field.');
  const doc = await loadPdf(bytes);
  const total = doc.getPageCount();
  const indices = resolveIndices(selection, total);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const c = hexToRgb(color);
  const size = Math.max(6, Math.min(24, Number(fontSize) || 9));
  const margin = Math.max(12, Math.min(120, Number(marginPt) || 28));
  const dateStr = new Date().toISOString().slice(0, 10);

  for (const idx of indices) {
    const page = doc.getPage(idx);
    const { width, height } = page.getSize();
    const vars = { pageNum: startNumber + idx, total, dateStr, filename };
    const topY = height - margin;
    const botY = margin - size * 0.3;

    const slots = [
      { text: headerLeft, align: 'left', y: topY },
      { text: headerCenter, align: 'center', y: topY },
      { text: headerRight, align: 'right', y: topY },
      { text: footerLeft, align: 'left', y: botY },
      { text: footerCenter, align: 'center', y: botY },
      { text: footerRight, align: 'right', y: botY },
    ];
    for (const slot of slots) {
      const value = expandTokens(slot.text, vars).trim();
      if (!value) continue;
      const tw = font.widthOfTextAtSize(value, size);
      let x = margin;
      if (slot.align === 'center') x = (width - tw) / 2;
      else if (slot.align === 'right') x = width - margin - tw;
      page.drawText(value, { x, y: slot.y, size, font, color: c });
    }
  }
  return doc.save({ useObjectStreams: true });
}

export async function addBatesNumbers(bytes, {
  prefix = 'DOC-', suffix = '', startAt = 1, digits = 6,
  position = 'bottom-right', selection = 'all', fontSize = 9, marginPt = 28, color = '#0A0A0A',
} = {}) {
  const start = Number(startAt);
  const pad = Math.max(1, Math.min(12, Number(digits) || 6));
  if (!Number.isInteger(start) || start < 0) throw new Error('Starting Bates number must be 0 or higher.');
  const doc = await loadPdf(bytes);
  const indices = resolveIndices(selection, doc.getPageCount());
  const font = await doc.embedFont(StandardFonts.Courier);
  const c = hexToRgb(color);
  const size = Math.max(6, Math.min(24, Number(fontSize) || 9));
  const margin = Math.max(12, Math.min(120, Number(marginPt) || 28));

  indices.forEach((idx, seq) => {
    const page = doc.getPage(idx);
    const { width, height } = page.getSize();
    const label = `${prefix}${String(start + seq).padStart(pad, '0')}${suffix}`;
    const tw = font.widthOfTextAtSize(label, size);
    const isTop = position.startsWith('top');
    const y = isTop ? height - margin : margin - size * 0.3;
    let x = width - margin - tw;
    if (position.endsWith('left')) x = margin;
    else if (position.endsWith('center')) x = (width - tw) / 2;
    page.drawText(label, { x, y, size, font, color: c });
  });
  return doc.save({ useObjectStreams: true });
}

export async function listFormFields(bytes) {
  const doc = await loadPdf(bytes);
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'));
  if (acro instanceof PDFDict && acro.lookup(PDFName.of('XFA'))) throw ERR.xfa();
  const form = doc.getForm();
  return form.getFields().map((f) => {
    const type = f.constructor.name.replace(/^PDF/, '').replace(/Field$/, '').toLowerCase();
    let value = '';
    let options;
    try {
      if (type === 'textfield') value = f.getText() || '';
      else if (type === 'checkbox') value = f.isChecked();
      else if (type === 'dropdown' || type === 'optionlist') { value = f.getSelected()?.[0] || ''; options = f.getOptions(); }
      else if (type === 'radiogroup') { value = f.getSelected() || ''; options = f.getOptions(); }
    } catch { /* unreadable field value: show empty, filling may still work */ }
    return { name: f.getName(), type, value, options };
  });
}

export async function fillForm(bytes, values, { flatten = false } = {}) {
  const fields = await listFormFields(bytes);
  if (!fields.length) throw ERR.noFields();
  const doc = await loadPdf(bytes);
  const form = doc.getForm();
  for (const [name, value] of Object.entries(values || {})) {
    const field = form.getFieldMaybe(name);
    if (!field) continue;
    const type = field.constructor.name;
    if (type === 'PDFTextField') field.setText(String(value ?? ''));
    else if (type === 'PDFCheckBox') { if (value) field.check(); else field.uncheck(); }
    else if (type === 'PDFDropdown' || type === 'PDFOptionList') { if (value) field.select(String(value)); }
    else if (type === 'PDFRadioGroup') { if (value) field.select(String(value)); }
  }
  try { form.updateFieldAppearances(); } catch { /* some fonts cannot regenerate; values still stored */ }
  if (flatten) form.flatten();
  return doc.save({ useObjectStreams: true });
}

/**
 * Place a simple visual signature on a page plus a local audit record
 * embedded as an attachment. Not a certificate-based PAdES/QES signature.
 */
export async function signPdf(bytes, {
  pageIndex = 0, x = 0.6, y = 0.8, widthFrac = 0.28,
  imageBytes, imageType = 'png', signerName = '', signerEmail = '', typedText = '',
} = {}) {
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const hashBefore = await sha256Hex(bytes);

  if (imageBytes?.length) {
    const img = imageType === 'jpg' || imageType === 'jpeg'
      ? await doc.embedJpg(imageBytes)
      : await doc.embedPng(imageBytes);
    const w = widthFrac * width;
    const h = w * (img.height / img.width);
    page.drawImage(img, { x: x * width, y: height - y * height - h, width: w, height: h });
  } else if (typedText.trim()) {
    const font = await doc.embedFont(StandardFonts.TimesRomanItalic);
    page.drawText(typedText.trim(), { x: x * width, y: height - y * height - 22, size: 22, font, color: rgb(0.05, 0.05, 0.2) });
  } else {
    throw new Error('Draw, type, or upload a signature first.');
  }

  const signedAt = new Date().toISOString();
  const signedBytes = await doc.save({ useObjectStreams: true });
  const hashAfterSigning = await sha256Hex(signedBytes);
  const audit = {
    tool: 'Bytpaper by Bytellia: simple (visual) signature',
    signatureType: 'simple-electronic-signature-image',
    legalNote: 'This is a simple electronic signature (an image placed on the page) with a local audit record. It is not a certificate-based digital signature (PAdES/QES) and Bytpaper does not claim notarised or qualified status. Whether it is legally binding depends on your jurisdiction and document type.',
    signerName: signerName || null,
    signerEmail: signerEmail || null,
    signedAtUtc: signedAt,
    page: pageIndex + 1,
    sha256BeforeSigning: hashBefore,
    sha256AfterSigningBeforeAuditAttachment: hashAfterSigning,
    processedOnDevice: true,
  };
  const auditJson = new TextEncoder().encode(JSON.stringify(audit, null, 2));
  const finalDoc = await PDFDocument.load(signedBytes);
  await finalDoc.attach(auditJson, 'bytpaper-signature-audit.json', {
    mimeType: 'application/json',
    description: 'Bytpaper simple-signature audit record (hashes, timestamp, signer as entered)',
    creationDate: new Date(signedAt),
    modificationDate: new Date(signedAt),
  });
  const finalBytes = await finalDoc.save({ useObjectStreams: true });
  return { bytes: finalBytes, audit, auditJson };
}

export async function sha256Hex(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(buf).digest('hex');
}

export async function compressBasic(bytes, { stripMetadata = true } = {}) {
  const doc = await loadPdf(bytes, { updateMetadata: false });
  if (stripMetadata) {
    const info = infoDict(doc);
    if (info) {
      for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']) {
        info.delete(PDFName.of(key));
      }
    }
    if (hasXmp(doc)) doc.catalog.delete(PDFName.of('Metadata'));
  }
  const out = await doc.save({ useObjectStreams: true });
  const shrunk = out.length < bytes.length;
  return {
    bytes: shrunk ? out : bytes,
    beforeBytes: bytes.length,
    afterBytes: shrunk ? out.length : bytes.length,
    shrunk,
    note: shrunk
      ? 'Lossless on-device re-save (object streams' + (stripMetadata ? ' + metadata stripped' : '') + '). Embedded images were not recompressed.'
      : 'Lossless re-save did not make this file smaller, so your original file is unchanged. Try Compact raster mode for scanned or photo-heavy PDFs.',
  };
}

/**
 * Build a compact PDF from JPEG-rasterized pages rendered on-device.
 * Honest trade-off: pages become flat images (text selection is removed),
 * often cutting scanned or photo-heavy PDFs significantly.
 */
export async function buildPdfFromRasterPages(originalBytes, rasterPages) {
  if (!rasterPages?.length) throw new Error('No pages were rasterized.');
  const doc = await PDFDocument.create();
  for (const p of rasterPages) {
    const img = await doc.embedJpg(p.jpegBytes);
    const page = doc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(img, { x: 0, y: 0, width: p.widthPt, height: p.heightPt });
  }
  const out = await doc.save({ useObjectStreams: true });
  const shrunk = out.length < originalBytes.length;
  return {
    bytes: shrunk ? out : originalBytes,
    beforeBytes: originalBytes.length,
    afterBytes: shrunk ? out.length : originalBytes.length,
    shrunk,
    note: shrunk
      ? 'Compact rasterized PDF created on your device. Pages are now JPEG images, so selectable text was removed.'
      : 'Rasterized re-encoding did not make this file smaller, so your original file is unchanged.',
  };
}

export async function imagesToPdf(images, { pageSize = 'a4', orientation = 'auto', marginPt = 36 } = {}) {
  if (!images?.length) throw new Error('Add at least one image (PNG or JPG).');
  const doc = await PDFDocument.create();
  const margin = Math.max(0, Math.min(144, Number(marginPt) || 0));
  for (const { bytes, type } of images) {
    let img;
    try {
      img = (type === 'jpg' || type === 'jpeg') ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    } catch {
      throw new Error('One of those images could not be read. Use PNG or JPG files.');
    }
    if (pageSize === 'fit') {
      const page = doc.addPage([img.width + margin * 2, img.height + margin * 2]);
      page.drawImage(img, { x: margin, y: margin, width: img.width, height: img.height });
      continue;
    }
    const spec = PAGE_PRESETS[pageSize] || PAGE_PRESETS.a4;
    const isLandscape = orientation === 'landscape'
      || (orientation === 'auto' && img.width > img.height);
    const pw = isLandscape ? spec.height : spec.width;
    const ph = isLandscape ? spec.width : spec.height;
    const page = doc.addPage([pw, ph]);
    const availW = Math.max(36, pw - margin * 2);
    const availH = Math.max(36, ph - margin * 2);
    const scale = Math.min(availW / img.width, availH / img.height, 1);
    const w = img.width * scale;
    const h = img.height * scale;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return doc.save({ useObjectStreams: true });
}

export async function watermarkAndNumbers(bytes, {
  watermarkText = '', pageNumbers = false, startAt = 1,
  opacity = 0.18, angle = 35, fontSize = 42, color = '#666666',
  tiled = false, numberPosition = 'bottom-center', numberFormat = '{page}',
  selection = 'all',
} = {}) {
  if (!watermarkText.trim() && !pageNumbers) throw new Error('Enter watermark text or turn on page numbers.');
  const doc = await loadPdf(bytes);
  const total = doc.getPageCount();
  const indices = resolveIndices(selection, total);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);
  const wmColor = hexToRgb(color);
  const wmOp = Math.min(0.85, Math.max(0.05, Number(opacity) || 0.18));
  const wmSize = Math.max(12, Math.min(96, Number(fontSize) || 42));
  const wmAngle = Number(angle) || 0;

  for (const i of indices) {
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    if (watermarkText.trim()) {
      const text = watermarkText.trim();
      const tw = font.widthOfTextAtSize(text, wmSize);
      if (tiled) {
        const stepX = Math.max(tw + 60, 180);
        const stepY = Math.max(wmSize * 3.2, 130);
        for (let y = 40; y < height + stepY; y += stepY) {
          for (let x = -40; x < width + stepX; x += stepX) {
            page.drawText(text, {
              x, y, size: wmSize * 0.72, font, color: wmColor, opacity: wmOp, rotate: degrees(wmAngle),
            });
          }
        }
      } else {
        page.drawText(text, {
          x: (width - tw) / 2, y: height / 2, size: wmSize, font,
          color: wmColor, opacity: wmOp, rotate: degrees(wmAngle),
        });
      }
    }
    if (pageNumbers) {
      const label = String(numberFormat || '{page}')
        .replaceAll('{page}', String(startAt + i))
        .replaceAll('{total}', String(total));
      const tw = plain.widthOfTextAtSize(label, 10);
      const isTop = numberPosition.startsWith('top');
      const y = isTop ? height - 28 : 28;
      let x = (width - tw) / 2;
      if (numberPosition.endsWith('left')) x = 32;
      else if (numberPosition.endsWith('right')) x = width - 32 - tw;
      page.drawText(label, { x, y, size: 10, font: plain, color: rgb(0.2, 0.2, 0.2) });
    }
  }
  return doc.save({ useObjectStreams: true });
}

export async function scrubMetadata(bytes) {
  return stripMetadata(bytes);
}

/**
 * Crop pages by resizing CropBox and MediaBox (plus Trim/Bleed/ArtBox if present).
 * Content outside the crop box is hidden, not deleted; use Redact for sensitive data.
 */
export async function cropPages(bytes, { selection = 'all', margins = {}, unit = 'frac' } = {}) {
  const doc = await loadPdf(bytes);
  const indices = resolveIndices(selection, doc.getPageCount());
  if (!indices.length) throw new Error('Choose at least one page to crop.');
  const m = { top: 0, right: 0, bottom: 0, left: 0, ...margins };
  for (const [k, v] of Object.entries(m)) {
    if (!Number.isFinite(v) || v < 0) throw new Error(`Crop margin "${k}" must be zero or more.`);
    if (unit === 'frac' && v >= 1) throw new Error('Crop margins as a fraction must be under 100% of the page.');
  }
  if (m.top + m.bottom === 0 && m.left + m.right === 0) {
    throw new Error('Set at least one crop margin above zero, or drag an area on the page.');
  }
  for (const i of indices) {
    const page = doc.getPage(i);
    const box = page.getCropBox();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const swapped = rotation === 90 || rotation === 270;
    const dispW = swapped ? box.height : box.width;
    const dispH = swapped ? box.width : box.height;
    const d = unit === 'frac'
      ? { left: m.left * dispW, right: m.right * dispW, top: m.top * dispH, bottom: m.bottom * dispH }
      : { ...m };
    if (dispW - d.left - d.right < 36 || dispH - d.top - d.bottom < 36) {
      throw new Error(`Those margins leave less than 36pt (about 13mm) of page ${i + 1}. Reduce the margins.`);
    }
    let L; let R; let T; let B;
    if (rotation === 90) { L = d.top; T = d.right; R = d.bottom; B = d.left; }
    else if (rotation === 180) { L = d.right; R = d.left; T = d.bottom; B = d.top; }
    else if (rotation === 270) { L = d.bottom; T = d.left; R = d.top; B = d.right; }
    else { L = d.left; R = d.right; T = d.top; B = d.bottom; }
    const x = box.x + L;
    const y = box.y + B;
    const width = box.width - L - R;
    const height = box.height - T - B;
    page.setCropBox(x, y, width, height);
    page.setMediaBox(x, y, width, height);
    for (const key of ['TrimBox', 'BleedBox', 'ArtBox']) {
      if (page.node.lookup(PDFName.of(key))) {
        page.node.set(PDFName.of(key), doc.context.obj([x, y, x + width, y + height]));
      }
    }
  }
  return doc.save({ useObjectStreams: true });
}

function infoDict(doc) {
  const info = doc.context.trailerInfo?.Info;
  const dict = info ? doc.context.lookup(info) : null;
  return dict instanceof PDFDict ? dict : null;
}
const hasXmp = (doc) => !!doc.catalog.lookup(PDFName.of('Metadata'));

export async function getMetadata(bytes) {
  const doc = await loadPdf(bytes, { updateMetadata: false });
  const iso = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null);
  return {
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: doc.getKeywords() ? doc.getKeywords().split(/[,;]\s*/).filter(Boolean) : [],
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    creationDate: iso(doc.getCreationDate()),
    modificationDate: iso(doc.getModificationDate()),
    hasXmp: hasXmp(doc),
    pageCount: doc.getPageCount(),
  };
}

export async function setMetadata(bytes, fields = {}, { removeXmp = true } = {}) {
  const doc = await loadPdf(bytes, { updateMetadata: false });
  const text = (v, label) => {
    const s = String(v ?? '').trim();
    if (s.length > 1000) throw new Error(`${label} is too long (1000 characters maximum).`);
    return s;
  };
  if ('title' in fields) doc.setTitle(text(fields.title, 'Title'));
  if ('author' in fields) doc.setAuthor(text(fields.author, 'Author'));
  if ('subject' in fields) doc.setSubject(text(fields.subject, 'Subject'));
  if ('creator' in fields) doc.setCreator(text(fields.creator, 'Creator'));
  if ('keywords' in fields) {
    const list = (Array.isArray(fields.keywords) ? fields.keywords : String(fields.keywords).split(','))
      .map((k) => String(k).trim()).filter(Boolean);
    if (list.length > 50) throw new Error('At most 50 keywords.');
    if (list.some((k) => k.length > 200)) throw new Error('Each keyword must be 200 characters or fewer.');
    const info = infoDict(doc);
    if (info) info.set(PDFName.of('Keywords'), PDFString.of(list.join(', ')));
    else doc.setKeywords(list);
  }
  for (const [key, setter, label] of [
    ['creationDate', 'setCreationDate', 'Creation date'],
    ['modificationDate', 'setModificationDate', 'Modification date'],
  ]) {
    if (fields[key] != null && fields[key] !== '') {
      const d = fields[key] instanceof Date ? fields[key] : new Date(fields[key]);
      if (Number.isNaN(d.getTime())) throw new Error(`${label} is not a valid date.`);
      doc[setter](d);
    }
  }
  const xmpPresent = hasXmp(doc);
  const xmpRemoved = xmpPresent && removeXmp;
  if (xmpRemoved) doc.catalog.delete(PDFName.of('Metadata'));
  return {
    bytes: await doc.save({ useObjectStreams: true }),
    xmpRemoved,
    warning: xmpPresent && !removeXmp
      ? 'This PDF also has XMP metadata, which was left unchanged. Some readers show XMP values instead of the fields you edited.'
      : xmpRemoved
        ? 'The XMP metadata packet was removed so readers show the fields you edited. Custom XMP fields, if any, are gone.'
        : '',
  };
}

export async function stripMetadata(bytes) {
  const before = await getMetadata(bytes);
  const doc = await loadPdf(bytes, { updateMetadata: false });
  const info = infoDict(doc);
  if (info) {
    for (const key of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']) {
      info.delete(PDFName.of(key));
    }
  }
  const xmpRemoved = hasXmp(doc);
  if (xmpRemoved) doc.catalog.delete(PDFName.of('Metadata'));
  return { bytes: await doc.save({ useObjectStreams: true }), removed: before, xmpRemoved };
}
