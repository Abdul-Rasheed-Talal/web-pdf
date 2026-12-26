import React, { useEffect, useState } from 'react';
import { ops, download, baseName, fmtSize, toLocalInput, NeedDoc, FileList } from '../../lib/uiUtils.jsx';

export default function SecurityExportPanels(props) {
  switch (props.tool) {
    case 'protect': return <ProtectPanel {...props} />;
    case 'unlock': return <UnlockPanel {...props} />;
    case 'compress': return <CompressPanel {...props} />;
    case 'images-to-pdf': return <ImagesPanel {...props} />;
    case 'pdf-to-images': return <PdfToImagesPanel {...props} />;
    case 'metadata': return <MetadataPanel {...props} />;
    default: return null;
  }
}

function ProtectPanel({ doc, run, busy, succeed }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [ownerPw, setOwnerPw] = useState('');
  const [printPerm, setPrintPerm] = useState('full');
  const [allowCopy, setAllowCopy] = useState(true);
  const [modifyPerm, setModifyPerm] = useState('all');

  return (
    <>
      <NeedDoc doc={doc} />
      <p>AES-256 encryption via qpdf running locally in your browser. Your password never leaves this tab.</p>
      <label className="field"><span>Open password (4+ characters)</span>
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      <label className="field"><span>Confirm password</span>
        <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </label>
      <label className="field"><span>Owner password (optional, defaults to open password)</span>
        <input type="password" autoComplete="new-password" value={ownerPw} onChange={(e) => setOwnerPw(e.target.value)} />
      </label>

      <h3>Advisory permissions</h3>
      <div className="two-col">
        <label className="field"><span>Printing</span>
          <select value={printPerm} onChange={(e) => setPrintPerm(e.target.value)}>
            <option value="full">Allow full</option>
            <option value="low">Low resolution</option>
            <option value="none">Disallow</option>
          </select>
        </label>
        <label className="field"><span>Editing</span>
          <select value={modifyPerm} onChange={(e) => setModifyPerm(e.target.value)}>
            <option value="all">Allow all</option>
            <option value="annotate">Comments &amp; forms</option>
            <option value="form">Forms only</option>
            <option value="none">Disallow</option>
          </select>
        </label>
      </div>
      <div className="check-row">
        <input id="allow-copy" type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />
        <label htmlFor="allow-copy">Allow text and image copying</label>
      </div>

      <button type="button" className="btn signal block" disabled={!doc || busy || pw.length < 4}
        onClick={() => run(async () => {
          if (pw !== pw2) throw new Error('The two passwords do not match.');
          const { protectPdf } = await import('../../lib/qpdf.js');
          const out = await protectPdf(doc.bytes, pw, ownerPw || pw, {
            print: printPerm, copy: allowCopy, modify: modifyPerm,
          });
          download(out, `${baseName(doc.name)}-protected.pdf`);
          setPw(''); setPw2(''); setOwnerPw('');
          succeed('Protected PDF downloaded (AES-256). Test opening it once to confirm the password.');
        })}>
        Protect &amp; download
      </button>
    </>
  );
}

function UnlockPanel({ doc, replaceDoc, run, busy }) {
  const [pw, setPw] = useState('');
  return (
    <>
      <NeedDoc doc={doc} />
      <p>Remove password protection when you know the correct password. Bytpaper does not crack passwords.</p>
      <label className="field"><span>Current password</span>
        <input type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy || !pw}
        onClick={() => run(async () => {
          const { unlockPdf } = await import('../../lib/qpdf.js');
          const out = await unlockPdf(doc.bytes, pw);
          download(out, `${baseName(doc.name)}-unlocked.pdf`);
          replaceDoc(out, `${baseName(doc.name)}-unlocked.pdf`, 'Unlocked copy downloaded and loaded in editor.');
          setPw('');
        })}>
        Unlock &amp; download
      </button>
    </>
  );
}

function CompressPanel({ doc, pageCount, apiRef, replaceDoc, run, busy }) {
  const [mode, setMode] = useState('lossless');
  const [strip, setStrip] = useState(true);
  const [dpiScale, setDpiScale] = useState(1.5);
  const [quality, setQuality] = useState(65);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState(null);

  return (
    <>
      <NeedDoc doc={doc} />
      {doc && <p className="mono">Current size: {fmtSize(doc.bytes.length)}</p>}
      <div className="tabs" role="group" aria-label="Compression mode">
        <button type="button" aria-pressed={mode === 'lossless'} onClick={() => setMode('lossless')}>Lossless</button>
        <button type="button" aria-pressed={mode === 'raster'} onClick={() => setMode('raster')}>Compact raster</button>
      </div>

      {mode === 'lossless' ? (
        <>
          <p>Re-saves with object streams and optional metadata removal. Keeps vector text selectable; embedded images are not recompressed.</p>
          <div className="check-row">
            <input id="strip" type="checkbox" checked={strip} onChange={(e) => setStrip(e.target.checked)} />
            <label htmlFor="strip">Strip document metadata and XMP packet</label>
          </div>
        </>
      ) : (
        <>
          <p className="honest">
            Renders pages to compressed JPEG images on your device for strong size reduction on scans and photo-heavy PDFs. Trade-off: pages become flat images and selectable text is removed.
          </p>
          <label className="field"><span>Resolution</span>
            <select value={dpiScale} onChange={(e) => setDpiScale(Number(e.target.value))}>
              <option value={1.1}>Screen (about 80 DPI, smallest)</option>
              <option value={1.5}>Balanced (about 108 DPI)</option>
              <option value={2.0}>Sharp (about 144 DPI)</option>
            </select>
          </label>
          <label className="field"><span>JPEG quality: {quality}%</span>
            <input type="range" min="35" max="90" value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
          </label>
        </>
      )}

      {progress && <p className="mono" role="status">{progress}</p>}
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          setResult(null);
          if (mode === 'lossless') {
            const { compressBasic } = await ops();
            const r = await compressBasic(doc.bytes, { stripMetadata: strip });
            setResult(r);
            if (r.shrunk) {
              const pct = Math.round((1 - r.afterBytes / r.beforeBytes) * 100);
              download(r.bytes, `${baseName(doc.name)}-compressed.pdf`);
              replaceDoc(r.bytes, `${baseName(doc.name)}-compressed.pdf`,
                `Compressed ${fmtSize(r.beforeBytes)} to ${fmtSize(r.afterBytes)} (${pct}% smaller). ${r.note}`);
            }
          } else {
            if (!apiRef.current?.renderJpeg) throw new Error('Viewer is still loading. Try again in a moment.');
            const pages = [];
            for (let i = 0; i < pageCount; i++) {
              setProgress(`Compressing page ${i + 1} of ${pageCount}...`);
              pages.push(await apiRef.current.renderJpeg(i, dpiScale, quality / 100));
            }
            setProgress('');
            const { buildPdfFromRasterPages } = await ops();
            const r = await buildPdfFromRasterPages(doc.bytes, pages);
            setResult(r);
            if (r.shrunk) {
              const pct = Math.round((1 - r.afterBytes / r.beforeBytes) * 100);
              download(r.bytes, `${baseName(doc.name)}-compact.pdf`);
              replaceDoc(r.bytes, `${baseName(doc.name)}-compact.pdf`,
                `Compressed ${fmtSize(r.beforeBytes)} to ${fmtSize(r.afterBytes)} (${pct}% smaller). ${r.note}`);
            }
          }
        })}>
        Compress &amp; download
      </button>
      {result && !result.shrunk && <p className="honest">{result.note}</p>}
    </>
  );
}

function ImagesPanel({ extraFiles, setExtraFiles, addExtra, openBytes, run, busy }) {
  const [pageSize, setPageSize] = useState('a4');
  const [orientation, setOrientation] = useState('auto');
  const [marginPt, setMarginPt] = useState(36);

  return (
    <>
      <p>Combine PNG or JPG images into one PDF on your device.</p>
      <FileList files={extraFiles} setFiles={setExtraFiles} />
      <button type="button" className="btn block" onClick={addExtra}>Add PNG or JPG images</button>
      <div className="two-col">
        <label className="field"><span>Page size</span>
          <select value={pageSize} onChange={(e) => setPageSize(e.target.value)}>
            <option value="a4">A4</option>
            <option value="letter">US Letter</option>
            <option value="fit">Fit to image</option>
          </select>
        </label>
        <label className="field"><span>Orientation</span>
          <select value={orientation} onChange={(e) => setOrientation(e.target.value)} disabled={pageSize === 'fit'}>
            <option value="auto">Auto</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </label>
      </div>
      <label className="field"><span>Page margin</span>
        <select value={marginPt} onChange={(e) => setMarginPt(Number(e.target.value))}>
          <option value={0}>None (edge to edge)</option>
          <option value={18}>Small (6 mm)</option>
          <option value={36}>Standard (13 mm)</option>
        </select>
      </label>
      <button type="button" className="btn signal block" disabled={!extraFiles.length || busy}
        onClick={() => run(async () => {
          const { imagesToPdf } = await ops();
          const out = await imagesToPdf(
            extraFiles.map((f) => ({ bytes: f.bytes, type: f.type?.includes('png') ? 'png' : 'jpg' })),
            { pageSize, orientation, marginPt }
          );
          download(out, 'bytpaper-images.pdf');
          openBytes(out, 'bytpaper-images.pdf');
          setExtraFiles([]);
        })}>
        Create PDF from {extraFiles.length} image(s)
      </button>
    </>
  );
}

function PdfToImagesPanel({ doc, page, pageCount, apiRef, run, busy, succeed }) {
  const [format, setFormat] = useState('png');
  const [scale, setScale] = useState(2);
  const [quality, setQuality] = useState(85);
  const [extracted, setExtracted] = useState('');

  const exportOne = async (idx) => {
    if (format === 'png') {
      const blob = await apiRef.current.renderPng(idx, scale);
      download(new Uint8Array(await blob.arrayBuffer()), `${baseName(doc.name)}-page-${idx + 1}.png`, 'image/png');
    } else {
      const { jpegBytes } = await apiRef.current.renderJpeg(idx, scale, quality / 100);
      download(jpegBytes, `${baseName(doc.name)}-page-${idx + 1}.jpg`, 'image/jpeg');
    }
  };

  return (
    <>
      <NeedDoc doc={doc} />
      <div className="two-col">
        <label className="field"><span>Format</span>
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="png">PNG (lossless)</option>
            <option value="jpg">JPG (smaller)</option>
          </select>
        </label>
        <label className="field"><span>Scale</span>
          <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
            <option value={1}>1x (screen)</option>
            <option value={2}>2x (sharp)</option>
            <option value={3}>3x (high DPI)</option>
          </select>
        </label>
      </div>
      {format === 'jpg' && (
        <label className="field"><span>JPG quality: {quality}%</span>
          <input type="range" min="40" max="98" value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
        </label>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          if (!apiRef.current) throw new Error('Viewer is still loading. Try again in a moment.');
          await exportOne(page);
          succeed(`Page ${page + 1} exported as ${format.toUpperCase()}.`);
        })}>
        Download page {page + 1} as {format.toUpperCase()}
      </button>
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          if (!apiRef.current) throw new Error('Viewer is still loading. Try again in a moment.');
          for (let i = 0; i < pageCount; i++) {
            await exportOne(i);
            await new Promise((r) => setTimeout(r, 280));
          }
          succeed(`${pageCount} page(s) exported as ${format.toUpperCase()}.`);
        })}>
        Download all {pageCount || ''} pages
      </button>

      <h3>Extract text layer</h3>
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          if (!apiRef.current) throw new Error('Viewer is still loading. Try again in a moment.');
          const texts = await apiRef.current.extractText();
          const joined = texts.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join('\n\n');
          if (!joined.replace(/--- Page \d+ ---/g, '').trim()) {
            throw new Error('No extractable text found. This looks like a scanned image PDF.');
          }
          setExtracted(joined);
          succeed('Text extracted below. Copy or download as .txt.');
        })}>
        Extract text from PDF
      </button>
      {extracted && (
        <>
          <textarea readOnly value={extracted} aria-label="Extracted text" style={{ marginTop: 'var(--space-3)', minHeight: 110 }} />
          <div className="row" style={{ marginTop: 'var(--space-2)' }}>
            <button type="button" className="btn small"
              onClick={async () => {
                await navigator.clipboard?.writeText(extracted);
                succeed('Extracted text copied to clipboard.');
              }}>
              Copy text
            </button>
            <button type="button" className="btn small"
              onClick={() => {
                download(new TextEncoder().encode(extracted), `${baseName(doc.name)}.txt`, 'text/plain');
                succeed('Downloaded .txt file.');
              }}>
              Download .txt
            </button>
          </div>
        </>
      )}
    </>
  );
}

function MetadataPanel({ doc, replaceDoc, run, busy }) {
  const [meta, setMeta] = useState(null);
  const [fields, setFields] = useState({});
  const [removeXmp, setRemoveXmp] = useState(true);

  useEffect(() => {
    let live = true;
    setMeta(null);
    if (doc) {
      ops().then(({ getMetadata }) => getMetadata(doc.bytes))
        .then((m) => {
          if (!live) return;
          setMeta(m);
          setFields({
            title: m.title, author: m.author, subject: m.subject,
            keywords: m.keywords.join(', '), creator: m.creator,
            creationDate: toLocalInput(m.creationDate),
            modificationDate: toLocalInput(m.modificationDate),
          });
        })
        .catch(() => { if (live) setMeta({ error: true }); });
    }
    return () => { live = false; };
  }, [doc]);

  const set = (k) => (e) => setFields({ ...fields, [k]: e.target.value });

  return (
    <>
      <NeedDoc doc={doc} />
      {doc && !meta && <p>Reading metadata...</p>}
      {meta?.error && <p className="honest">Metadata could not be read. Unlock the PDF first if it has a password.</p>}
      {meta && !meta.error && (
        <>
          <p className="mono">
            {meta.pageCount} page(s) | Producer: {meta.producer || 'None'} | XMP: {meta.hasXmp ? 'Present' : 'None'}
          </p>
          {[['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'],
            ['keywords', 'Keywords (comma separated)'], ['creator', 'Creator']].map(([k, label]) => (
            <label key={k} className="field"><span>{label}</span>
              <input type="text" value={fields[k] || ''} onChange={set(k)} />
            </label>
          ))}
          <label className="field"><span>Creation date</span>
            <input type="datetime-local" value={fields.creationDate || ''} onChange={set('creationDate')} />
          </label>
          <label className="field"><span>Modification date</span>
            <input type="datetime-local" value={fields.modificationDate || ''} onChange={set('modificationDate')} />
          </label>
          {meta.hasXmp && (
            <div className="check-row">
              <input id="remove-xmp" type="checkbox" checked={removeXmp} onChange={(e) => setRemoveXmp(e.target.checked)} />
              <label htmlFor="remove-xmp">Remove XMP packet on save so readers display these fields</label>
            </div>
          )}
          <button type="button" className="btn signal block" disabled={busy}
            onClick={() => run(async () => {
              const { setMetadata } = await ops();
              const dates = {};
              if (fields.creationDate && fields.creationDate !== toLocalInput(meta.creationDate)) {
                dates.creationDate = new Date(fields.creationDate).toISOString();
              }
              if (fields.modificationDate && fields.modificationDate !== toLocalInput(meta.modificationDate)) {
                dates.modificationDate = new Date(fields.modificationDate).toISOString();
              }
              const r = await setMetadata(doc.bytes, { ...fields, ...dates, creationDate: dates.creationDate, modificationDate: dates.modificationDate }, { removeXmp });
              replaceDoc(r.bytes, `${baseName(doc.name)}-metadata.pdf`,
                `Metadata saved.${r.warning ? ` ${r.warning}` : ''}`);
            })}>
            Save metadata
          </button>
          <h3>Strip all metadata</h3>
          <p>Deletes title, author, subject, keywords, creator, producer, dates, and the XMP packet.</p>
          <button type="button" className="btn block" disabled={busy}
            onClick={() => run(async () => {
              const { stripMetadata } = await ops();
              const r = await stripMetadata(doc.bytes);
              replaceDoc(r.bytes, `${baseName(doc.name)}-stripped.pdf`,
                `Metadata stripped${r.xmpRemoved ? ' including the XMP packet' : ''}.`);
            })}>
            Strip all metadata
          </button>
        </>
      )}
    </>
  );
}
