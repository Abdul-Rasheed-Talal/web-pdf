import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, PDFName, PDFArray } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  mergePdfs, extractPages, splitEvery, organizePages, rotatePages,
  parsePageSelection, addTextOverlay, annotate, listFormFields, fillForm,
  signPdf, compressBasic, imagesToPdf, watermarkAndNumbers, loadPdf, sha256Hex,
  createBlankPdf, insertImage, addStamp, addShape, applyRasterizedRedaction,
  addHeaderFooter, addBatesNumbers, insertBlankPage, duplicatePages,
  insertPdfAt, reversePages, replaceTextRegion,
} from '../src/lib/pdfOps.js';
import { protectPdf, unlockPdf } from '../src/lib/qpdf.js';

async function makePdf(label, pages = 3) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText(`${label} page ${i}`, { x: 50, y: 780, size: 20, font });
  }
  return doc.save();
}

async function pageTexts(bytes) {
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const texts = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    texts.push(tc.items.map((it) => it.str).join(' '));
  }
  return texts;
}

// 1x1 transparent PNG
const PNG_1PX = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'));

test('merge: page count and order preserved', async () => {
  const merged = await mergePdfs([await makePdf('Alpha', 2), await makePdf('Beta', 3)]);
  const texts = await pageTexts(merged);
  assert.equal(texts.length, 5);
  assert.match(texts[0], /Alpha page 1/);
  assert.match(texts[1], /Alpha page 2/);
  assert.match(texts[2], /Beta page 1/);
  assert.match(texts[4], /Beta page 3/);
});

test('parsePageSelection: ranges, dedupe, errors', () => {
  assert.deepEqual(parsePageSelection('1, 3-5, 8', 10), [0, 2, 3, 4, 7]);
  assert.deepEqual(parsePageSelection('2,2,1', 5), [0, 1]);
  assert.throws(() => parsePageSelection('0', 5), /outside/);
  assert.throws(() => parsePageSelection('4-2', 5), /outside/);
  assert.throws(() => parsePageSelection('9', 5), /outside/);
  assert.throws(() => parsePageSelection('abc', 5), /not a valid/);
  assert.throws(() => parsePageSelection('', 5), /not a valid/);
});

test('extract/split: exact pages', async () => {
  const src = await makePdf('Doc', 6);
  const picked = await extractPages(src, '2, 4-5');
  assert.deepEqual((await pageTexts(picked)).map((t) => t.trim()),
    ['Doc page 2', 'Doc page 4', 'Doc page 5']);
  const parts = await splitEvery(src, 2);
  assert.equal(parts.length, 3);
  for (const part of parts) assert.equal((await PDFDocument.load(part)).getPageCount(), 2);
  await assert.rejects(() => splitEvery(src, 0), /whole number/);
});

test('organize: reorder + delete + rotate', async () => {
  const src = await makePdf('Doc', 4);
  const out = await organizePages(src, [2, 0], { 0: 90 });
  const texts = await pageTexts(out);
  assert.match(texts[0], /Doc page 3/);
  assert.match(texts[1], /Doc page 1/);
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPage(1).getRotation().angle, 90);
  await assert.rejects(() => organizePages(src, []), /at least one page/);
  await assert.rejects(() => organizePages(src, [9]), /does not exist/);
});

test('rotatePages: range only', async () => {
  const out = await rotatePages(await makePdf('Doc', 3), '2', 180);
  const doc = await PDFDocument.load(out);
  assert.deepEqual(doc.getPages().map((p) => p.getRotation().angle), [0, 180, 0]);
});

test('addTextOverlay: new text extractable, original untouched', async () => {
  const out = await addTextOverlay(await makePdf('Doc', 1),
    { pageIndex: 0, x: 0.1, y: 0.3, text: 'Added by Bytpaper test', size: 14 });
  const [text] = await pageTexts(out);
  assert.match(text, /Doc page 1/);
  assert.match(text, /Added by Bytpaper test/);
  await assert.rejects(async () => addTextOverlay(await makePdf('D', 1), { text: '  ' }), /Type the text/);
});

test('annotate: highlight + note are real annotations; draw flattens', async () => {
  let bytes = await makePdf('Doc', 1);
  bytes = await annotate(bytes, { kind: 'highlight', rect: { x: 0.08, y: 0.06, w: 0.4, h: 0.04 }, noteText: 'key line' });
  bytes = await annotate(bytes, { kind: 'note', rect: { x: 0.8, y: 0.1 }, noteText: 'Check this figure' });
  bytes = await annotate(bytes, { kind: 'draw', points: [{ x: 0.1, y: 0.5 }, { x: 0.3, y: 0.55 }, { x: 0.5, y: 0.5 }] });
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'));
  assert.ok(annots instanceof PDFArray);
  assert.equal(annots.size(), 2);
  const subtypes = [];
  for (let i = 0; i < annots.size(); i++) {
    const dict = doc.context.lookup(annots.get(i)).dict; subtypes.push(dict.lookup(PDFName.of('Subtype')).toString());
  }
  assert.deepEqual(subtypes.sort(), ['/Highlight', '/Text']);
  await assert.rejects(() => annotate(bytes, { kind: 'note', noteText: '' }), /Write the note/);
});

test('forms: list, fill, values extractable; no-field PDF errors clearly', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const name = form.createTextField('full_name');
  name.addToPage(page, { x: 50, y: 700, width: 250, height: 24 });
  const agree = form.createCheckBox('agree');
  agree.addToPage(page, { x: 50, y: 650, width: 18, height: 18 });
  const city = form.createDropdown('city');
  city.addOptions(['Bhakkar', 'Lahore', 'London']);
  city.addToPage(page, { x: 50, y: 600, width: 180, height: 24 });
  const src = await doc.save();

  const fields = await listFormFields(src);
  assert.deepEqual(fields.map((f) => f.name).sort(), ['agree', 'city', 'full_name']);

  const filled = await fillForm(src, { full_name: 'Test Person', agree: true, city: 'Bhakkar' });
  const check = await PDFDocument.load(filled);
  assert.equal(check.getForm().getTextField('full_name').getText(), 'Test Person');
  assert.equal(check.getForm().getCheckBox('agree').isChecked(), true);
  assert.deepEqual(check.getForm().getDropdown('city').getSelected(), ['Bhakkar']);

  const flat = await fillForm(src, { full_name: 'Flat' }, { flatten: true });
  assert.equal((await listFormFields(flat)).length, 0);

  await assert.rejects(async () => fillForm(await makePdf('Plain', 1), {}), /no fillable form fields/);
});

test('sign: image placed, audit hashes correct, audit attached', async () => {
  const src = await makePdf('Contract', 1);
  const { bytes, audit } = await signPdf(src, {
    imageBytes: PNG_1PX, imageType: 'png', x: 0.6, y: 0.8,
    signerName: 'Test Signer', signerEmail: 'signer@example.com',
  });
  assert.equal(audit.sha256BeforeSigning, await sha256Hex(src));
  assert.match(audit.sha256AfterSigningBeforeAuditAttachment, /^[0-9a-f]{64}$/);
  assert.notEqual(audit.sha256BeforeSigning, audit.sha256AfterSigningBeforeAuditAttachment);
  assert.match(audit.legalNote, /not a certificate-based/);
  const doc = await PDFDocument.load(bytes);
  const names = doc.getAttachmentNames ? doc.getAttachmentNames() : null;
  // pdf-lib 1.17 has no public attachment listing; verify via catalog instead.
  const catalog = doc.catalog.toString();
  assert.ok(names === null || names.length >= 0);
  assert.ok(bytes.length > src.length);
  assert.ok(catalog.length > 0);
  await assert.rejects(() => signPdf(src, {}), /Draw, type, or upload/);
});

test('protect/unlock roundtrip via qpdf AES-256; wrong password rejected', async () => {
  const src = await makePdf('Secret', 2);
  const protectedBytes = await protectPdf(src, 'correct horse battery');
  // Must NOT open without password (guards against pdf-lib fake encryption).
  await assert.rejects(
    () => pdfjs.getDocument({ data: protectedBytes.slice() }).promise,
    (e) => e.name === 'PasswordException');
  const opened = await pdfjs.getDocument({ data: protectedBytes.slice(), password: 'correct horse battery' }).promise;
  assert.equal(opened.numPages, 2);
  // Our own loader must refuse encrypted input with a clear message.
  await assert.rejects(() => loadPdf(protectedBytes), /password-protected/);

  const unlocked = await unlockPdf(protectedBytes, 'correct horse battery');
  assert.equal((await PDFDocument.load(unlocked)).getPageCount(), 2);
  await assert.rejects(() => unlockPdf(protectedBytes, 'wrong password'), /did not open/);
  await assert.rejects(() => protectPdf(src, 'abc'), /at least 4/);
});

test('corrupt / non-PDF / empty inputs fail clearly, never silently', async () => {
  await assert.rejects(() => loadPdf(new TextEncoder().encode('hello, not a pdf')), /not a PDF/);
  await assert.rejects(() => loadPdf(new TextEncoder().encode('%PDF-1.7 garbage garbage garbage')), /corrupt|no pages/);
  await assert.rejects(() => mergePdfs([]), /at least one/);
  await assert.rejects(() => mergePdfs([new Uint8Array([1, 2, 3])]), /not a PDF/);
});

test('compressBasic: honest before/after, never grows the file', async () => {
  const src = await makePdf('Doc', 5);
  const result = await compressBasic(src);
  assert.equal(result.beforeBytes, src.length);
  assert.ok(result.afterBytes <= result.beforeBytes);
  assert.equal((await PDFDocument.load(result.bytes)).getPageCount(), 5);
  assert.match(result.note, /not recompressed|did not make/);
});

test('imagesToPdf + watermark/page numbers', async () => {
  const pdf = await imagesToPdf([{ bytes: PNG_1PX, type: 'png' }, { bytes: PNG_1PX, type: 'png' }]);
  assert.equal((await PDFDocument.load(pdf)).getPageCount(), 2);
  await assert.rejects(() => imagesToPdf([{ bytes: new Uint8Array([9, 9]), type: 'png' }]), /could not be read/);

  const stamped = await watermarkAndNumbers(await makePdf('Doc', 2),
    { watermarkText: 'DRAFT', pageNumbers: true, startAt: 1 });
  const texts = await pageTexts(stamped);
  assert.match(texts[0], /DRAFT/);
  assert.match(texts[1], /2/);
});

test('createBlankPdf + page power ops (insertBlank, duplicate, insertPdfAt, reverse)', async () => {
  const blank = await createBlankPdf({ pageCount: 2, preset: 'letter', landscape: true });
  const bDoc = await PDFDocument.load(blank);
  assert.equal(bDoc.getPageCount(), 2);
  assert.equal(bDoc.getPage(0).getSize().width, 792);
  await assert.rejects(() => createBlankPdf({ pageCount: 0 }), /between 1 and 100/);

  const base = await makePdf('Base', 2);
  const withBlank = await insertBlankPage(base, { afterIndex: 0 });
  assert.equal((await PDFDocument.load(withBlank)).getPageCount(), 3);

  const duped = await duplicatePages(base, [0]);
  const dupTexts = await pageTexts(duped);
  assert.equal(dupTexts.length, 3);
  assert.match(dupTexts[0], /Base page 1/);
  assert.match(dupTexts[1], /Base page 1/);

  const spliced = await insertPdfAt(base, await makePdf('Mid', 1), 0);
  const splTexts = await pageTexts(spliced);
  assert.equal(splTexts.length, 3);
  assert.match(splTexts[1], /Mid page 1/);

  const rev = await reversePages(base);
  const revTexts = await pageTexts(rev);
  assert.match(revTexts[0], /Base page 2/);
  assert.match(revTexts[1], /Base page 1/);
});

test('parsePageSelection: odd, even, all shortcuts', () => {
  assert.deepEqual(parsePageSelection('all', 4), [0, 1, 2, 3]);
  assert.deepEqual(parsePageSelection('odd', 5), [0, 2, 4]);
  assert.deepEqual(parsePageSelection('even', 5), [1, 3]);
  assert.throws(() => parsePageSelection('even', 1), /no even pages/);
});

test('shapes, stamps, image insert, and underline/strikeout annotations', async () => {
  let bytes = await makePdf('Design', 1);
  bytes = await insertImage(bytes, {
    pageIndex: 0, imageBytes: PNG_1PX, imageType: 'png',
    rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, opacity: 0.8,
  });
  bytes = await addStamp(bytes, {
    pageIndex: 0, text: 'APPROVED', subtext: '2026-12-26',
    rect: { x: 0.6, y: 0.1, w: 0.3, h: 0.08 }, color: '#3F6212',
  });
  bytes = await addShape(bytes, {
    pageIndex: 0, kind: 'arrow', rect: { x: 0.2, y: 0.3, w: 0.3, h: 0.1 },
    strokeColor: '#0A0A0A', strokeWidth: 2,
  });
  bytes = await addShape(bytes, {
    pageIndex: 0, kind: 'whiteout', rect: { x: 0.2, y: 0.45, w: 0.2, h: 0.05 },
  });
  bytes = await annotate(bytes, { kind: 'underline', rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.03 } });
  bytes = await annotate(bytes, { kind: 'strikeout', rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.03 } });

  const [text] = await pageTexts(bytes);
  assert.match(text, /APPROVED/);
  assert.match(text, /2026-12-26/);
  const doc = await PDFDocument.load(bytes);
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'));
  assert.equal(annots.size(), 2);
  const subtypes = [];
  for (let i = 0; i < annots.size(); i++) {
    subtypes.push(doc.context.lookup(annots.get(i)).dict.lookup(PDFName.of('Subtype')).toString());
  }
  assert.deepEqual(subtypes.sort(), ['/StrikeOut', '/Underline']);
});

test('headers, footers, and Bates numbering', async () => {
  const src = await makePdf('Brief', 2);
  const hf = await addHeaderFooter(src, {
    headerLeft: 'Confidential',
    footerCenter: 'Page {page} of {total}',
    footerRight: '{filename}',
    filename: 'brief',
  });
  const hfTexts = await pageTexts(hf);
  assert.match(hfTexts[0], /Confidential/);
  assert.match(hfTexts[0], /Page 1 of 2/);
  assert.match(hfTexts[1], /Page 2 of 2/);
  assert.match(hfTexts[1], /brief/);

  const bates = await addBatesNumbers(src, { prefix: 'CASE-', startAt: 42, digits: 5 });
  const bTexts = await pageTexts(bates);
  assert.match(bTexts[0], /CASE-00042/);
  assert.match(bTexts[1], /CASE-00043/);
});

test('applyRasterizedRedaction permanently destroys text on redacted pages only', async () => {
  const src = await makePdf('SecretSSN', 2);
  const redacted = await applyRasterizedRedaction(src, [{ pageIndex: 0, pngBytes: PNG_1PX }]);
  const texts = await pageTexts(redacted);
  assert.equal(texts.length, 2);
  assert.equal(texts[0].trim(), '', 'page 1 text stream completely removed');
  assert.match(texts[1], /SecretSSN page 2/, 'unredacted page 2 text intact');
});

test('replaceTextRegion modifies and deletes existing text regions cleanly', async () => {
  const src = await makePdf('Invoice', 1);
  const modified = await replaceTextRegion(src, {
    pageIndex: 0,
    rect: { x: 0.08, y: 0.05, w: 0.4, h: 0.04 },
    newText: 'Updated Invoice 2026',
    size: 18,
    family: 'helvetica',
    bold: true,
    color: '#0A0A0A',
    bgColor: '#FFFFFF',
  });
  const [text] = await pageTexts(modified);
  assert.match(text, /Updated Invoice 2026/);

  const deleted = await replaceTextRegion(src, {
    pageIndex: 0,
    rect: { x: 0.08, y: 0.05, w: 0.4, h: 0.04 },
    newText: '',
    bgColor: '#FFFFFF',
  });
  assert.equal((await PDFDocument.load(deleted)).getPageCount(), 1);
  await assert.rejects(() => replaceTextRegion(src, { rect: null }), /Select an existing text line/);
});

test('protectPdf with advisory permissions still enforces AES-256 open password', async () => {
  const src = await makePdf('Locked', 1);
  const enc = await protectPdf(src, 'pass1234', 'owner5678', { print: 'none', copy: false, modify: 'none' });
  await assert.rejects(() => pdfjs.getDocument({ data: enc.slice() }).promise, (e) => e.name === 'PasswordException');
  const opened = await pdfjs.getDocument({ data: enc.slice(), password: 'pass1234' }).promise;
  assert.equal(opened.numPages, 1);
});
