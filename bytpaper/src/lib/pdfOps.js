// Core on-device PDF operations (pdf-lib). Pure byte-in / byte-out functions
// so they are unit-testable in Node and reusable from the editor UI.
// NEVER use pdf-lib for encryption: it has no encryption API and silently
// ignores password options (proven in T03 spike). Protect/unlock lives in
// qpdf.js (real qpdf compiled to WASM, AES-256).
import {
  PDFDocument, StandardFonts, degrees, rgb,
  PDFName, PDFString, PDFArray, PDFDict, PDFNumber,
} from 'pdf-lib';
import { ERR, LIMITS, assertPdfHeader, assertSize } from './errors.js';

export async function loadPdf(bytes, { allowEncrypted = false, updateMetadata = true } = {}) {
  // updateMetadata:false stops pdf-lib restamping Producer/ModDate on load —
  // required for honest metadata read/edit/strip (see below).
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

export async function inspectPdf(bytes) {
  const doc = await loadPdf(bytes);
  return {
    pageCount: doc.getPageCount(),
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    pageSizes: doc.getPages().map((p) => { const s = p.getSize(); return { width: s.width, height: s.height, rotation: p.getRotation().angle }; }),
  };
}

/** Merge PDFs in the given order. Returns Uint8Array. */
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

/** Parse "1, 3-5, 8" into sorted unique 0-based indices. Throws on bad input. */
export function parsePageSelection(input, pageCount) {
  if (typeof input !== 'string' || !input.trim()) throw ERR.badRange(input ?? '');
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

/** Extract the selected pages into a new PDF (also used for split-by-range). */
export async function extractPages(bytes, selection) {
  const src = await loadPdf(bytes);
  const indices = Array.isArray(selection) ? selection : parsePageSelection(selection, src.getPageCount());
  if (!indices.length) throw ERR.badRange(String(selection));
  const out = await PDFDocument.create();
  (await out.copyPages(src, indices)).forEach((p) => out.addPage(p));
  return out.save({ useObjectStreams: true });
}

/** Split into chunks of `every` pages. Returns array of Uint8Array. */
export async function splitEvery(bytes, every) {
  if (!Number.isInteger(every) || every < 1) throw new Error('Split size must be a whole number of pages (1 or more).');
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
 * Reorder / delete / rotate pages in one pass.
 * order: array of 0-based source indices in the desired output order
 *        (omit an index to delete that page).
 * rotations: map of source index -> additional degrees (multiple of 90).
 */
export async function organizePages(bytes, order, rotations = {}) {
  const src = await loadPdf(bytes);
  const total = src.getPageCount();
  if (!order?.length) throw new Error('Keep at least one page — deleting every page would produce an empty file.');
  for (const i of order) if (!Number.isInteger(i) || i < 0 || i >= total) throw new Error(`Page ${i + 1} does not exist in this document.`);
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
  const indices = selection === 'all'
    ? src.getPageIndices()
    : parsePageSelection(selection, src.getPageCount());
  const rotations = {};
  indices.forEach((i) => { rotations[i] = deltaDegrees; });
  return organizePages(bytes, src.getPageIndices(), rotations);
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return rgb(0.04, 0.04, 0.04);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * Add a text overlay. This is "add text", NOT editing existing text:
 * original page content underneath is unchanged (honest label, spec §7.1).
 * x/y are fractions of page width/height from the TOP-left (UI coordinates).
 */
export async function addTextOverlay(bytes, { pageIndex = 0, x = 0.1, y = 0.1, text, size = 14, color = '#0A0A0A', bold = false } = {}) {
  if (!text?.trim()) throw new Error('Type the text to add first.');
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const font = await doc.embedFont(bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const lines = String(text).split('\n');
  lines.forEach((line, i) => {
    page.drawText(line, {
      x: x * width,
      y: height - y * height - size - i * size * 1.35,
      size, font, color: hexToRgb(color),
    });
  });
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

/**
 * Annotations:
 * - highlight: real /Highlight annotation (visible in Acrobat/Chrome)
 * - note: real /Text sticky-note annotation with contents
 * - draw: freehand polyline drawn onto the page (flattened by design)
 * Coordinates are fractions from top-left; rect = {x,y,w,h}, points=[{x,y}].
 */
export async function annotate(bytes, { pageIndex = 0, kind, rect, points, noteText = '', color = '#A3E635' } = {}) {
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const c = hexToRgb(color);
  const ctx = doc.context;

  if (kind === 'highlight') {
    if (!rect || rect.w <= 0 || rect.h <= 0) throw new Error('Drag over the text area to highlight first.');
    const x1 = rect.x * width, x2 = (rect.x + rect.w) * width;
    const yTop = height - rect.y * height, yBot = height - (rect.y + rect.h) * height;
    addAnnotation(doc, page, {
      Type: PDFName.of('Annot'), Subtype: PDFName.of('Highlight'),
      Rect: ctx.obj([x1, yBot, x2, yTop]),
      QuadPoints: ctx.obj([x1, yTop, x2, yTop, x1, yBot, x2, yBot]),
      C: ctx.obj([c.red, c.green, c.blue]), CA: PDFNumber.of(0.45),
      Contents: PDFString.of(noteText || 'Highlight (Bytpaper)'),
      F: PDFNumber.of(4),
    });
  } else if (kind === 'note') {
    if (!noteText.trim()) throw new Error('Write the note text first.');
    const px = (rect?.x ?? 0.1) * width, py = height - (rect?.y ?? 0.1) * height;
    addAnnotation(doc, page, {
      Type: PDFName.of('Annot'), Subtype: PDFName.of('Text'),
      Rect: ctx.obj([px, py - 20, px + 20, py]),
      Contents: PDFString.of(noteText),
      C: ctx.obj([c.red, c.green, c.blue]), Open: ctx.obj(false), F: PDFNumber.of(4),
    });
    // Small visible marker so the note is findable in every viewer.
    page.drawRectangle({ x: px, y: py - 14, width: 14, height: 14, color: c, opacity: 0.9 });
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    page.drawText('!', { x: px + 5, y: py - 11, size: 10, font, color: rgb(0.04, 0.04, 0.04) });
  } else if (kind === 'draw') {
    if (!points || points.length < 2) throw new Error('Draw on the page first.');
    for (let i = 1; i < points.length; i++) {
      page.drawLine({
        start: { x: points[i - 1].x * width, y: height - points[i - 1].y * height },
        end: { x: points[i].x * width, y: height - points[i].y * height },
        thickness: 2, color: c, opacity: 0.95,
      });
    }
  } else {
    throw new Error(`Unknown annotation kind: ${kind}`);
  }
  return doc.save({ useObjectStreams: true });
}

/** List AcroForm fields. Throws a clear error for XFA or no-field PDFs. */
export async function listFormFields(bytes) {
  const doc = await loadPdf(bytes);
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'));
  if (acro instanceof PDFDict && acro.lookup(PDFName.of('XFA'))) throw ERR.xfa();
  const form = doc.getForm();
  const fields = form.getFields().map((f) => {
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
  return fields;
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
 * Place a signature image (PNG/JPG bytes) on a page. This is a SIMPLE
 * (visual) signature — an image placed on the page plus an audit record.
 * It is not a certificate/PAdES digital signature and Bytpaper never claims
 * otherwise (spec D9/§7.5). Audit JSON is embedded as a file attachment and
 * also returned for separate download.
 */
export async function signPdf(bytes, { pageIndex = 0, x = 0.6, y = 0.8, widthFrac = 0.28, imageBytes, imageType = 'png', signerName = '', signerEmail = '', typedText = '' } = {}) {
  const doc = await loadPdf(bytes);
  if (pageIndex < 0 || pageIndex >= doc.getPageCount()) throw new Error('That page does not exist.');
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const hashBefore = await sha256Hex(bytes);

  if (imageBytes?.length) {
    const img = imageType === 'jpg' || imageType === 'jpeg'
      ? await doc.embedJpg(imageBytes) : await doc.embedPng(imageBytes);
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
  // Save once to hash the signed document, then attach the audit record.
  // The attachment itself changes the final bytes, so the audit records the
  // hash of the signed content before the audit file was attached, and says
  // so explicitly. No overclaim.
  const signedBytes = await doc.save({ useObjectStreams: true });
  const hashAfterSigning = await sha256Hex(signedBytes);
  const audit = {
    tool: 'Bytpaper by Bytellia — simple (visual) signature',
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
    creationDate: new Date(signedAt), modificationDate: new Date(signedAt),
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

/**
 * Basic on-device compression: re-save with object streams and optionally
 * strip metadata. Honest limits: this does NOT recompress embedded images,
 * so image-heavy PDFs may barely shrink (strong compression is a later,
 * clearly-labelled server tool in the spec). If the result is not smaller,
 * the original bytes are returned and `shrunk:false` says so.
 */
export async function compressBasic(bytes, { stripMetadata = true } = {}) {
  const doc = await loadPdf(bytes);
  if (stripMetadata) {
    doc.setTitle(''); doc.setAuthor(''); doc.setSubject('');
    doc.setKeywords([]); doc.setProducer('Bytpaper'); doc.setCreator('Bytpaper');
  }
  const out = await doc.save({ useObjectStreams: true });
  const shrunk = out.length < bytes.length;
  return {
    bytes: shrunk ? out : bytes,
    beforeBytes: bytes.length,
    afterBytes: shrunk ? out.length : bytes.length,
    shrunk,
    note: shrunk
      ? 'Basic on-device re-save (object streams' + (stripMetadata ? ' + metadata stripped' : '') + '). Embedded images were not recompressed.'
      : 'Basic re-save did not make this file smaller, so your original file is unchanged. Image-heavy PDFs need strong compression, which is not in this MVP.',
  };
}

export async function imagesToPdf(images) {
  if (!images?.length) throw new Error('Add at least one image (PNG or JPG).');
  const doc = await PDFDocument.create();
  for (const { bytes, type } of images) {
    let img;
    try {
      img = (type === 'jpg' || type === 'jpeg') ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    } catch {
      throw new Error('One of those images could not be read. Use PNG or JPG files.');
    }
    const page = doc.addPage([595.28, 841.89]); // A4
    const scale = Math.min((595.28 - 72) / img.width, (841.89 - 72) / img.height, 1);
    const w = img.width * scale, h = img.height * scale;
    page.drawImage(img, { x: (595.28 - w) / 2, y: (841.89 - h) / 2, width: w, height: h });
  }
  return doc.save({ useObjectStreams: true });
}

export async function watermarkAndNumbers(bytes, { watermarkText = '', pageNumbers = false, startAt = 1 } = {}) {
  if (!watermarkText.trim() && !pageNumbers) throw new Error('Enter watermark text or turn on page numbers.');
  const doc = await loadPdf(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);
  doc.getPages().forEach((page, i) => {
    const { width, height } = page.getSize();
    if (watermarkText.trim()) {
      const size = 42;
      const tw = font.widthOfTextAtSize(watermarkText, size);
      page.drawText(watermarkText, {
        x: (width - tw) / 2, y: height / 2, size, font,
        color: rgb(0.4, 0.4, 0.4), opacity: 0.18, rotate: degrees(35),
      });
    }
    if (pageNumbers) {
      const label = String(startAt + i);
      const tw = plain.widthOfTextAtSize(label, 10);
      page.drawText(label, { x: (width - tw) / 2, y: 28, size: 10, font: plain, color: rgb(0.2, 0.2, 0.2) });
    }
  });
  return doc.save({ useObjectStreams: true });
}

export async function scrubMetadata(bytes) {
  const doc = await loadPdf(bytes);
  const before = { title: doc.getTitle() || '', author: doc.getAuthor() || '', subject: doc.getSubject() || '' };
  doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]);
  doc.setProducer('Bytpaper'); doc.setCreator('Bytpaper');
  return { bytes: await doc.save({ useObjectStreams: true }), removed: before };
}

/**
 * Crop pages by setting CropBox AND MediaBox (plus Trim/Bleed/ArtBox when
 * present) to the cropped rectangle. Honest limit: cropping changes the
 * visible page box — content outside it is hidden, not deleted, and can
 * still be extracted by other tools. It is not redaction.
 * margins are DISPLAY margins (what the reader sees, rotation applied):
 * unit 'frac' = fraction of displayed width/height, 'pt' = PDF points.
 * selection: 'all', a range string like "1,3-5", or 0-based index array.
 */
export async function cropPages(bytes, { selection = 'all', margins = {}, unit = 'frac' } = {}) {
  const doc = await loadPdf(bytes);
  const indices = selection === 'all'
    ? doc.getPageIndices()
    : Array.isArray(selection) ? selection : parsePageSelection(selection, doc.getPageCount());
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
    // Display margins in points.
    const d = unit === 'frac'
      ? { left: m.left * dispW, right: m.right * dispW, top: m.top * dispH, bottom: m.bottom * dispH }
      : { ...m };
    if (dispW - d.left - d.right < 36 || dispH - d.top - d.bottom < 36) {
      throw new Error(`Those margins leave less than 36pt (about 13mm) of page ${i + 1}. Reduce the margins.`);
    }
    // Map display margins to unrotated box insets (L/R/T/B from each edge).
    let L, R, T, B;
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

/** Read document information dictionary + XMP presence. */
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

/**
 * Edit the document information dictionary. Honest XMP limit: pdf-lib does
 * not rewrite XMP metadata, and some readers prefer XMP over the info
 * dictionary — so by default an existing XMP packet is REMOVED on save
 * (removeXmp) and the result says so. Dates: pass ISO string/Date to set,
 * null/undefined to leave unchanged. Empty text clears that field.
 */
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
    // pdf-lib joins keywords with spaces, losing phrase boundaries;
    // store comma-separated (Acrobat convention) in the info dict directly.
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

/**
 * Strip metadata for real: deletes info-dictionary entries (title, author,
 * subject, keywords, creator, producer, dates) and the XMP packet, instead
 * of blanking values or stamping "Bytpaper" as producer. Note: metadata
 * inside embedded files/attachments and page content is not touched.
 */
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
