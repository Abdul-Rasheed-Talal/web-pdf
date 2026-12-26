// Hardening round (2026-12-25): crop, metadata editor, opt-in recents.
// Byte-in/byte-out ops verified by readback with pdf-lib (independent
// parse), recents logic verified against the in-memory backend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, degrees, PDFName } from 'pdf-lib';
import { cropPages, getMetadata, setMetadata, stripMetadata, createBlankPdf, addHeaderFooter, extractPages } from '../src/lib/pdfOps.js';
import { upsertRecent, createRecentsStore, memoryBackend, RECENT_LIMITS } from '../src/lib/recents.js';
import { createAutosaveStore, memoryAutosaveBackend, AUTOSAVE_MAX_BYTES } from '../src/lib/autosave.js';

async function makePdf(pages = 3, { rotatePage = -1, xmp = false } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([595, 842]); // A4 portrait points
    page.drawText(`Page ${i + 1} secret-margin-text`, { x: 20, y: 800, size: 12, font });
    if (i === rotatePage) page.setRotation(degrees(90));
  }
  doc.setTitle('Original Title');
  doc.setAuthor('Original Author');
  doc.setSubject('Original Subject');
  doc.setKeywords(['alpha, beta']); // comma convention, as Acrobat writes
  doc.setCreator('Original Creator');
  doc.setProducer('Original Producer');
  doc.setCreationDate(new Date('2020-01-02T03:04:05Z'));
  doc.setModificationDate(new Date('2021-06-07T08:09:10Z'));
  if (xmp) {
    const stream = doc.context.flateStream(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>',
      { Type: PDFName.of('Metadata'), Subtype: PDFName.of('XML') });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
  }
  return doc.save();
}

test('crop: all pages, CropBox and MediaBox both resized, readback exact', async () => {
  const src = await makePdf(3);
  const out = await cropPages(src, {
    selection: 'all', unit: 'frac',
    margins: { top: 0.1, bottom: 0.1, left: 0.2, right: 0.2 },
  });
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPageCount(), 3);
  for (const page of doc.getPages()) {
    const crop = page.getCropBox();
    const media = page.getMediaBox();
    assert.ok(Math.abs(crop.width - 595 * 0.6) < 0.5, `crop width ${crop.width}`);
    assert.ok(Math.abs(crop.height - 842 * 0.8) < 0.5, `crop height ${crop.height}`);
    assert.deepEqual(
      [media.x, media.y, media.width, media.height],
      [crop.x, crop.y, crop.width, crop.height]);
    assert.ok(Math.abs(crop.x - 595 * 0.2) < 0.5);
    assert.ok(Math.abs(crop.y - 842 * 0.1) < 0.5);
  }
});

test('crop: selected page only, points unit; other pages untouched', async () => {
  const src = await makePdf(3);
  const out = await cropPages(src, {
    selection: '2', unit: 'pt',
    margins: { top: 72, bottom: 0, left: 36, right: 36 },
  });
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPage(0).getCropBox().width, 595);
  const p2 = doc.getPage(1).getCropBox();
  assert.equal(p2.width, 595 - 72);
  assert.equal(p2.height, 842 - 72);
  assert.equal(p2.x, 36);
  assert.equal(doc.getPage(2).getCropBox().height, 842);
});

test('crop: rotated page margins follow display orientation', async () => {
  const src = await makePdf(1, { rotatePage: 0 });
  // Displayed page is landscape 842x595. Trim 10% off displayed left only:
  // unrotated inset must land on the bottom edge (B), shrinking height.
  const out = await cropPages(src, {
    selection: 'all', unit: 'frac',
    margins: { top: 0, bottom: 0, left: 0.1, right: 0 },
  });
  const page = (await PDFDocument.load(out)).getPage(0);
  const crop = page.getCropBox();
  assert.ok(Math.abs(crop.height - (842 - 84.2)) < 0.5, `height ${crop.height}`);
  assert.ok(Math.abs(crop.y - 84.2) < 0.5, `y ${crop.y}`);
  assert.equal(crop.width, 595);
});

test('crop: invalid margins and corrupt/encrypted inputs fail plainly', async () => {
  const src = await makePdf(1);
  await assert.rejects(() => cropPages(src, { margins: {} }), /at least one crop margin/);
  await assert.rejects(
    () => cropPages(src, { unit: 'frac', margins: { left: 0.49, right: 0.49 } }),
    /less than 36pt/);
  await assert.rejects(
    () => cropPages(src, { unit: 'pt', margins: { left: -5 } }), /zero or more/);
  await assert.rejects(() => cropPages(new Uint8Array([1, 2, 3]), { margins: { top: 0.1 } }));
});

test('metadata: read, edit, readback exact (incl. keywords + dates)', async () => {
  const src = await makePdf(2);
  const before = await getMetadata(src);
  assert.equal(before.title, 'Original Title');
  assert.deepEqual(before.keywords, ['alpha', 'beta']);
  assert.equal(before.creationDate, '2020-01-02T03:04:05.000Z');
  assert.equal(before.hasXmp, false);

  const { bytes, warning } = await setMetadata(src, {
    title: 'New Title', author: 'Abdul', subject: '', keywords: 'one, two ,three',
    creator: 'Bytpaper test', creationDate: '2026-12-25T10:00:00Z',
  });
  assert.equal(warning, '');
  const after = await getMetadata(bytes);
  assert.equal(after.title, 'New Title');
  assert.equal(after.author, 'Abdul');
  assert.equal(after.subject, '');
  assert.deepEqual(after.keywords, ['one', 'two', 'three']);
  assert.equal(after.creator, 'Bytpaper test');
  assert.equal(after.creationDate, '2026-12-25T10:00:00.000Z');
  assert.equal(after.modificationDate, '2021-06-07T08:09:10.000Z', 'untouched date preserved');
});

test('metadata: XMP removed by default on save, kept with warning if asked', async () => {
  const src = await makePdf(1, { xmp: true });
  assert.equal((await getMetadata(src)).hasXmp, true);

  const removed = await setMetadata(src, { title: 'T2' });
  assert.equal(removed.xmpRemoved, true);
  assert.match(removed.warning, /XMP metadata packet was removed/);
  assert.equal((await getMetadata(removed.bytes)).hasXmp, false);
  assert.equal((await getMetadata(removed.bytes)).title, 'T2');

  const kept = await setMetadata(src, { title: 'T3' }, { removeXmp: false });
  assert.equal(kept.xmpRemoved, false);
  assert.match(kept.warning, /left unchanged/);
  assert.equal((await getMetadata(kept.bytes)).hasXmp, true);
});

test('metadata: strip deletes info entries and XMP, no Bytpaper stamp', async () => {
  const src = await makePdf(1, { xmp: true });
  const { bytes, removed, xmpRemoved } = await stripMetadata(src);
  assert.equal(removed.title, 'Original Title');
  assert.equal(xmpRemoved, true);
  const after = await getMetadata(bytes);
  assert.deepEqual(
    [after.title, after.author, after.subject, after.creator, after.producer, after.hasXmp],
    ['', '', '', '', '', false]);
  assert.deepEqual(after.keywords, []);
  assert.equal(after.creationDate, null);
  assert.equal(after.modificationDate, null);
  // Raw bytes must not carry the old values in the info dictionary.
  const raw = Buffer.from(bytes).toString('latin1');
  assert.ok(!raw.includes('Original Author'), 'author string gone from file');
});

test('metadata: invalid date / overlong field rejected plainly', async () => {
  const src = await makePdf(1);
  await assert.rejects(() => setMetadata(src, { creationDate: 'not-a-date' }), /not a valid date/);
  await assert.rejects(() => setMetadata(src, { title: 'x'.repeat(1001) }), /too long/);
});

test('recents: upsert dedupes, sorts newest first, caps count', () => {
  let list = [];
  for (let i = 0; i < 10; i++) {
    list = upsertRecent(list, { name: `f${i}.pdf`, size: 1000, tool: 'merge', lastOpened: i }).list;
  }
  assert.equal(list.length, RECENT_LIMITS.maxItems);
  assert.equal(list[0].name, 'f9.pdf');
  const again = upsertRecent(list, { name: 'f9.pdf', size: 1000, tool: 'crop', lastOpened: 99 });
  assert.equal(again.list.length, RECENT_LIMITS.maxItems, 'reopen does not duplicate');
  assert.equal(again.list[0].tool, 'crop');
});

test('recents: per-item and total caps evict oldest; oversize not stored', () => {
  const big = upsertRecent([], { name: 'huge.pdf', size: RECENT_LIMITS.maxItemBytes + 1 });
  assert.equal(big.stored, false);
  assert.match(big.reason, /not kept in recents/);
  assert.equal(big.list.length, 0);

  let list = [];
  const chunk = 20 * 1024 * 1024; // 3 x 20MB > 50MB total cap
  for (let i = 0; i < 3; i++) {
    list = upsertRecent(list, { name: `big${i}.pdf`, size: chunk, lastOpened: i }).list;
  }
  assert.equal(list.length, 2, 'oldest evicted to fit total cap');
  assert.deepEqual(list.map((r) => r.name), ['big2.pdf', 'big1.pdf']);
});

test('recents store: save/list/reopen bytes/remove/clear roundtrip', async () => {
  const store = createRecentsStore(memoryBackend());
  const bytes = new Uint8Array([37, 80, 68, 70, 45]); // %PDF-
  const saved = await store.save({ name: 'a.pdf', bytes, tool: 'crop' });
  assert.equal(saved.stored, true);
  await store.save({ name: 'b.pdf', bytes: new Uint8Array([1, 2]), tool: 'merge' });

  const list = await store.list();
  assert.equal(list.length, 2);
  assert.ok(!('bytes' in list[0]), 'list never carries file bytes');
  assert.deepEqual([...await store.getBytes(list.find((r) => r.name === 'a.pdf').id)], [...bytes]);

  const afterRemove = await store.remove(list.find((r) => r.name === 'a.pdf').id);
  assert.deepEqual(afterRemove.map((r) => r.name), ['b.pdf']);
  assert.equal(await store.getBytes('missing::1'), null);

  assert.deepEqual(await store.clear(), []);
  assert.deepEqual(await store.list(), []);
});

test('large document: 200-page PDF builds, stamps headers, crops, and extracts cleanly', async () => {
  const half = await createBlankPdf({ pageCount: 100, preset: 'a4' });
  const { mergePdfs } = await import('../src/lib/pdfOps.js');
  const doc200 = await mergePdfs([half, half]);
  assert.equal((await PDFDocument.load(doc200)).getPageCount(), 200);

  const stamped = await addHeaderFooter(doc200, {
    footerCenter: 'Page {page} of {total}',
    selection: 'all',
  });
  assert.equal((await PDFDocument.load(stamped)).getPageCount(), 200);

  const cropped = await cropPages(stamped, {
    selection: '1, 100, 200',
    unit: 'frac',
    margins: { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 },
  });
  const sub = await extractPages(cropped, '1, 200');
  assert.equal((await PDFDocument.load(sub)).getPageCount(), 2);
});

test('autosave store: saves, restores, rejects oversize, and clears draft cleanly', async () => {
  const store = createAutosaveStore(memoryAutosaveBackend(), 1024);
  assert.equal(await store.load(), null);

  const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const res = await store.save({ bytes, name: 'contract.pdf', tool: 'edit-text', page: 2, editCount: 3 });
  assert.equal(res.saved, true);

  const restored = await store.load();
  assert.equal(restored.name, 'contract.pdf');
  assert.equal(restored.tool, 'edit-text');
  assert.equal(restored.page, 2);
  assert.equal(restored.editCount, 3);
  assert.deepEqual([...restored.bytes], [...bytes]);

  const tooBig = await store.save({ bytes: new Uint8Array(2048), name: 'huge.pdf' });
  assert.equal(tooBig.saved, false);
  assert.match(tooBig.reason, /Save PDF/);

  await store.clear();
  assert.equal(await store.load(), null);
  assert.equal(AUTOSAVE_MAX_BYTES, 50 * 1024 * 1024);
});
