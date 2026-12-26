import React, { useEffect, useState, useRef } from 'react';
import { ops, download, baseName, NeedDoc, FileList } from '../../lib/uiUtils.jsx';

export default function PagePanels(props) {
  switch (props.tool) {
    case 'organize': return <OrganizePanel {...props} />;
    case 'merge': return <MergePanel {...props} />;
    case 'split': return <SplitPanel {...props} />;
    case 'rotate': return <RotatePanel {...props} />;
    case 'crop': return <CropPanel {...props} />;
    default: return null;
  }
}

function OrganizePanel({ doc, page, pageCount, viewMode, setViewMode, replaceDoc, run, busy }) {
  const [order, setOrder] = useState(null);
  const [rotations, setRotations] = useState({});
  const spliceRef = useRef(null);
  useEffect(() => { setOrder(null); setRotations({}); }, [doc]);

  const current = order ?? Array.from({ length: pageCount }, (_, i) => i);
  const move = (pos, dir) => {
    const next = [...current];
    const j = pos + dir;
    if (j < 0 || j >= next.length) return;
    [next[pos], next[j]] = [next[j], next[pos]];
    setOrder(next);
  };

  return (
    <>
      <NeedDoc doc={doc} />
      {doc && (
        <button
          type="button"
          className="btn primary block"
          onClick={() => setViewMode(viewMode === 'grid' ? 'canvas' : 'grid')}
        >
          {viewMode === 'grid' ? 'Return to single-page canvas' : 'Open visual page grid'}
        </button>
      )}
      <div className="row" style={{ marginTop: 'var(--space-3)' }}>
        <button type="button" className="btn small" disabled={!doc || busy}
          onClick={() => run(async () => {
            const { insertBlankPage } = await ops();
            replaceDoc(await insertBlankPage(doc.bytes, { afterIndex: page }), doc.name,
              `Inserted blank page after page ${page + 1}.`, { nextPage: page + 1 });
          })}>
          + Blank page
        </button>
        <button type="button" className="btn small" disabled={!doc || busy}
          onClick={() => spliceRef.current?.click()}>
          + Insert PDF
        </button>
        <button type="button" className="btn small" disabled={!doc || busy || pageCount < 2}
          onClick={() => run(async () => {
            const { reversePages } = await ops();
            replaceDoc(await reversePages(doc.bytes), `${baseName(doc.name)}-reversed.pdf`, 'Reversed page order.');
          })}>
          Reverse
        </button>
      </div>
      <input
        ref={spliceRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        aria-label="Insert another PDF"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            run(async () => {
              const { insertPdfAt } = await ops();
              const extra = new Uint8Array(await f.arrayBuffer());
              replaceDoc(await insertPdfAt(doc.bytes, extra, page), doc.name,
                `Inserted ${f.name} after page ${page + 1}.`, { nextPage: page + 1 });
            });
          }
          e.target.value = '';
        }}
      />

      <h3>Page order ({current.length})</h3>
      <ul className="file-list compact-list">
        {current.map((srcIdx, pos) => (
          <li key={`${srcIdx}-${pos}`}>
            <span className="fname">Page {srcIdx + 1}{rotations[srcIdx] ? ` (+${rotations[srcIdx]} deg)` : ''}</span>
            <button type="button" aria-label={`Move page ${srcIdx + 1} earlier`} disabled={pos === 0} onClick={() => move(pos, -1)}>Up</button>
            <button type="button" aria-label={`Move page ${srcIdx + 1} later`} disabled={pos === current.length - 1} onClick={() => move(pos, 1)}>Dn</button>
            <button type="button" aria-label={`Rotate page ${srcIdx + 1}`}
              onClick={() => setRotations({ ...rotations, [srcIdx]: ((rotations[srcIdx] || 0) + 90) % 360 })}>90</button>
            <button type="button" aria-label={`Delete page ${srcIdx + 1}`} disabled={current.length <= 1}
              onClick={() => setOrder(current.filter((_, j) => j !== pos))}>x</button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn signal block" disabled={!doc || busy || !current.length}
        onClick={() => run(async () => {
          const { organizePages } = await ops();
          const out = await organizePages(doc.bytes, current, rotations);
          replaceDoc(out, `${baseName(doc.name)}-organized.pdf`, `Saved ${current.length} page(s) in the new order.`);
        })}>
        Apply page changes
      </button>
    </>
  );
}

function MergePanel({ doc, extraFiles, setExtraFiles, addExtra, replaceDoc, run, busy }) {
  return (
    <>
      <NeedDoc doc={doc} />
      <p>The open document comes first, followed by the PDFs listed below.</p>
      <FileList files={extraFiles} setFiles={setExtraFiles} firstName={doc?.name} />
      <button type="button" className="btn block" onClick={addExtra}>Add PDFs to merge</button>
      <button type="button" className="btn signal block" disabled={!doc || !extraFiles.length || busy}
        onClick={() => run(async () => {
          const { mergePdfs } = await ops();
          const merged = await mergePdfs([doc.bytes, ...extraFiles.map((f) => f.bytes)]);
          replaceDoc(merged, `${baseName(doc.name)}-merged.pdf`,
            `Merged ${extraFiles.length + 1} PDFs on your device. Download from the toolbar or keep editing.`);
          setExtraFiles([]);
        })}>
        Merge {extraFiles.length + (doc ? 1 : 0)} PDFs
      </button>
    </>
  );
}

function SplitPanel({ doc, page, pageCount, replaceDoc, run, busy, succeed }) {
  const [selection, setSelection] = useState('1');
  const [every, setEvery] = useState(1);

  return (
    <>
      <NeedDoc doc={doc} />
      <div className="row" style={{ marginTop: 'var(--space-2)' }}>
        <button type="button" className="btn small" onClick={() => setSelection(String(page + 1))}>This page</button>
        <button type="button" className="btn small" onClick={() => setSelection('odd')}>Odd</button>
        <button type="button" className="btn small" onClick={() => setSelection('even')}>Even</button>
      </div>
      <label className="field"><span>Pages to extract (of {pageCount || '...'})</span>
        <input type="text" value={selection} onChange={(e) => setSelection(e.target.value)} placeholder="1, 3-5, 8" />
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { extractPages } = await ops();
          const out = await extractPages(doc.bytes, selection);
          download(out, `${baseName(doc.name)}-pages-${selection.replace(/[^\da-z,-]/gi, '')}.pdf`);
          succeed(`Extracted "${selection}" and started download.`);
        })}>
        Extract &amp; download
      </button>
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { extractPages } = await ops();
          const out = await extractPages(doc.bytes, selection);
          replaceDoc(out, `${baseName(doc.name)}-extracted.pdf`, `Kept pages (${selection}) in editor.`, { nextPage: 0 });
        })}>
        Keep only selected pages here
      </button>

      <h3>Or split into equal parts</h3>
      <label className="field"><span>Pages per file</span>
        <input type="number" min="1" value={every} onChange={(e) => setEvery(Number(e.target.value))} />
      </label>
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { splitEvery } = await ops();
          const parts = await splitEvery(doc.bytes, every);
          parts.forEach((part, i) => setTimeout(() => download(part, `${baseName(doc.name)}-part-${i + 1}.pdf`), i * 350));
          succeed(`Split into ${parts.length} file(s). Your browser may ask permission for multiple downloads.`);
        })}>
        Split &amp; download all parts
      </button>
    </>
  );
}

function RotatePanel({ doc, page, pageCount, replaceDoc, run, busy }) {
  const [selection, setSelection] = useState('all');
  const [angle, setAngle] = useState(90);

  return (
    <>
      <NeedDoc doc={doc} />
      <div className="row" style={{ marginTop: 'var(--space-2)' }}>
        <button type="button" className="btn small" onClick={() => setSelection('all')}>All</button>
        <button type="button" className="btn small" onClick={() => setSelection(String(page + 1))}>This page</button>
        <button type="button" className="btn small" onClick={() => setSelection('odd')}>Odd</button>
        <button type="button" className="btn small" onClick={() => setSelection('even')}>Even</button>
      </div>
      <label className="field"><span>Pages ({pageCount || '...'})</span>
        <input type="text" value={selection} onChange={(e) => setSelection(e.target.value)} placeholder="all, odd, 2-4" />
      </label>
      <label className="field"><span>Rotate by</span>
        <select value={angle} onChange={(e) => setAngle(Number(e.target.value))}>
          <option value={90}>90 deg clockwise</option>
          <option value={180}>180 deg</option>
          <option value={270}>90 deg counter-clockwise</option>
        </select>
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { rotatePages } = await ops();
          const sel = selection.trim().toLowerCase() === 'all' ? 'all' : selection;
          replaceDoc(await rotatePages(doc.bytes, sel, angle), `${baseName(doc.name)}-rotated.pdf`, 'Rotation saved into the PDF.');
        })}>
        Rotate pages
      </button>
    </>
  );
}

function CropPanel({ doc, page, pageCount, apiRef, cropRect, onCropChange, replaceDoc, run, busy }) {
  const [unit, setUnit] = useState('%');
  const [scope, setScope] = useState('current');
  const [range, setRange] = useState('1');
  const [pageSize, setPageSize] = useState(null);

  // Use the already-loaded PDF.js page size (instant on 500-page docs) instead
  // of re-parsing the full PDF with pdf-lib on every page turn.
  useEffect(() => {
    let live = true;
    if (!doc) return undefined;
    if (apiRef?.current?.getPageSizePt) {
      apiRef.current.getPageSizePt(page)
        .then((sz) => { if (live) setPageSize(sz); })
        .catch(() => { if (live) setPageSize(null); });
    } else {
      ops().then(({ inspectPdf }) => inspectPdf(doc.bytes))
        .then((info) => { if (live) setPageSize(info.pageSizes[page] || info.pageSizes[0] || null); })
        .catch(() => { if (live) setPageSize(null); });
    }
    return () => { live = false; };
  }, [doc, page, apiRef]);

  const widthMm = pageSize ? pageSize.width * 25.4 / 72 : 210;
  const heightMm = pageSize ? pageSize.height * 25.4 / 72 : 297;

  const cr = cropRect || { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  const pct = {
    top: +(cr.y * 100).toFixed(1),
    left: +(cr.x * 100).toFixed(1),
    bottom: +((1 - cr.y - cr.h) * 100).toFixed(1),
    right: +((1 - cr.x - cr.w) * 100).toFixed(1),
  };
  const displayVals = unit === '%'
    ? pct
    : {
      top: +(cr.y * heightMm).toFixed(1),
      bottom: +((1 - cr.y - cr.h) * heightMm).toFixed(1),
      left: +(cr.x * widthMm).toFixed(1),
      right: +((1 - cr.x - cr.w) * widthMm).toFixed(1),
    };

  const updateSide = (side, rawVal) => {
    const val = Math.max(0, Number(rawVal) || 0);
    const dim = (side === 'left' || side === 'right') ? widthMm : heightMm;
    const frac = unit === '%' ? Math.min(0.92, val / 100) : Math.min(0.92, val / dim);
    let { x, y, w, h } = cr;
    if (side === 'left') {
      const rightEdge = x + w;
      x = Math.min(rightEdge - 0.08, frac);
      w = rightEdge - x;
    } else if (side === 'right') {
      w = Math.max(0.08, 1 - x - frac);
    } else if (side === 'top') {
      const botEdge = y + h;
      y = Math.min(botEdge - 0.08, frac);
      h = botEdge - y;
    } else if (side === 'bottom') {
      h = Math.max(0.08, 1 - y - frac);
    }
    onCropChange({ x, y, w, h });
  };

  return (
    <>
      <NeedDoc doc={doc} />
      <p>Drag the corner handles directly on page {page + 1}, or enter exact margins below.</p>
      <label className="field"><span>Margin unit</span>
        <select value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="%">Percent of page</option>
          <option value="mm">Millimetres</option>
        </select>
      </label>
      <div className="margin-grid">
        {['top', 'right', 'bottom', 'left'].map((k) => (
          <label key={k} className="field"><span>{k[0].toUpperCase() + k.slice(1)} ({unit})</span>
            <input type="number" min="0" step="0.5" value={displayVals[k]} onChange={(e) => updateSide(k, e.target.value)} />
          </label>
        ))}
      </div>
      <p className="mono">
        Current: {widthMm.toFixed(0)} x {heightMm.toFixed(0)} mm | Cropped: {(widthMm * cr.w).toFixed(0)} x {(heightMm * cr.h).toFixed(0)} mm
      </p>
      <label className="field"><span>Apply to</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="current">Current page ({page + 1})</option>
          <option value="all">All {pageCount || ''} pages</option>
          <option value="odd">Odd pages</option>
          <option value="even">Even pages</option>
          <option value="range">Page range</option>
        </select>
      </label>
      {scope === 'range' && (
        <label className="field"><span>Pages (like 1, 3-5)</span>
          <input type="text" value={range} onChange={(e) => setRange(e.target.value)} />
        </label>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { cropPages } = await ops();
          const sel = scope === 'current' ? [page] : scope === 'range' ? range : scope;
          const out = await cropPages(doc.bytes, {
            selection: sel,
            unit: 'frac',
            margins: {
              top: cr.y,
              left: cr.x,
              bottom: Math.max(0, 1 - cr.y - cr.h),
              right: Math.max(0, 1 - cr.x - cr.w),
            },
          });
          onCropChange({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
          replaceDoc(out, `${baseName(doc.name)}-cropped.pdf`,
            'Cropped live. Page box resized; content outside it is hidden, not deleted.');
        })}>
        Crop {scope === 'current' ? `page ${page + 1}` : scope === 'range' ? 'selected pages' : `${scope} pages`}
      </button>
    </>
  );
}
