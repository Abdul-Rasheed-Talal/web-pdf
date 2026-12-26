import React, { useEffect, useState, useRef, memo } from 'react';
import { ToolIcon } from './Icons.jsx';

// On-demand lazy thumbnail canvas powered by IntersectionObserver so even a
// 500-page document renders smoothly on phones without flooding memory.
const LazyGridThumb = memo(function LazyGridThumb({ pdfDoc, srcIndex, extraRot }) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
    const el = hostRef.current;
    if (!pdfDoc || !el) return undefined;
    let cancelled = false;
    let rendered = false;

    const renderNow = async () => {
      if (rendered || cancelled) return;
      rendered = true;
      try {
        const pdfjs = await import('pdfjs-dist');
        const annotMode = pdfjs.AnnotationMode?.ENABLE_FORMS ?? 2;
        const p = await pdfDoc.getPage(srcIndex + 1);
        if (cancelled) return;
        const vp = p.getViewport({ scale: 0.34 });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await p.render({ canvasContext: ctx, viewport: vp, annotationMode: annotMode }).promise;
        if (!cancelled) setReady(true);
      } catch { /* fallback placeholder remains visible */ }
    };

    if (typeof IntersectionObserver === 'undefined') {
      renderNow();
      return () => { cancelled = true; };
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        renderNow();
      }
    }, { rootMargin: '260px' });
    observer.observe(el);

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [pdfDoc, srcIndex]);

  return (
    <span ref={hostRef} className="grid-thumb-box">
      <canvas
        ref={canvasRef}
        className={`grid-thumb-canvas ${ready ? 'ready' : ''}`}
        style={{ transform: extraRot ? `rotate(${extraRot}deg)` : undefined }}
      />
      {!ready && <span className="grid-thumb-placeholder mono">Page {srcIndex + 1}</span>}
    </span>
  );
});

// Lazy-loaded full visual Page Grid for dragging, multi-selecting, rotating,
// duplicating, inserting blank pages/PDFs, extracting, and deleting pages.
export default function PageGrid({
  doc, pageCount, activePage, busy,
  onPageCount, onJumpToPage, onApplyOrder, onInsertBlank, onInsertPdf, onExtractSelected, onReverseAll,
}) {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [localCount, setLocalCount] = useState(pageCount || 0);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [dragPos, setDragPos] = useState(null);
  const [overPos, setOverPos] = useState(null);
  const insertPdfRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let loadingTask = null;
    if (!doc?.bytes) return undefined;
    setSelected(new Set());

    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        loadingTask = pdfjs.getDocument({
          data: doc.bytes.slice(),
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
        });
        const pdf = await loadingTask.promise;
        if (cancelled) { loadingTask.destroy().catch(() => {}); return; }
        const count = pdf.numPages;
        setPdfDoc(pdf);
        setLocalCount(count);
        onPageCount?.(count);
        setItems(Array.from({ length: count }, (_, i) => ({
          uid: `p-${i}-${count}`,
          srcIndex: i,
          extraRot: 0,
        })));
      } catch { /* keep fallback count */ }
    })();

    return () => {
      cancelled = true;
      loadingTask?.destroy?.().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  const effectiveCount = localCount || pageCount;
  const dirty = items.length !== effectiveCount
    || items.some((it, pos) => it.srcIndex !== pos || it.extraRot !== 0);

  const toggleSelect = (uid) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const moveItem = (from, to) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setItems(next);
  };

  const rotateItem = (pos, delta = 90) => {
    setItems((prev) => prev.map((it, i) => (
      i === pos ? { ...it, extraRot: ((it.extraRot + delta) % 360 + 360) % 360 } : it
    )));
  };

  const duplicateItem = (pos) => {
    setItems((prev) => {
      const target = prev[pos];
      const copy = { ...target, uid: `dup-${target.srcIndex}-${Date.now()}-${Math.random()}` };
      return [...prev.slice(0, pos + 1), copy, ...prev.slice(pos + 1)];
    });
  };

  const deleteItem = (pos) => {
    if (items.length <= 1) return;
    const removed = items[pos];
    setItems((prev) => prev.filter((_, i) => i !== pos));
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(removed.uid);
      return next;
    });
  };

  const rotateSelected = () => {
    setItems((prev) => prev.map((it) => (
      selected.has(it.uid) ? { ...it, extraRot: (it.extraRot + 90) % 360 } : it
    )));
  };

  const deleteSelected = () => {
    const remaining = items.filter((it) => !selected.has(it.uid));
    if (!remaining.length) return;
    setItems(remaining);
    setSelected(new Set());
  };

  const commitChanges = () => {
    const order = items.map((it) => it.srcIndex);
    const rotations = {};
    items.forEach((it) => {
      if (it.extraRot) rotations[it.srcIndex] = it.extraRot;
    });
    onApplyOrder(order, rotations);
  };

  const selectedIndices = items
    .filter((it) => selected.has(it.uid))
    .map((it) => it.srcIndex);

  return (
    <div className="page-grid-shell">
      <div className="page-grid-bar">
        <div className="row">
          <button type="button" className="btn small" disabled={busy}
            onClick={() => setSelected(selected.size === items.length ? new Set() : new Set(items.map((it) => it.uid)))}>
            {selected.size === items.length ? 'Clear selection' : `Select all (${items.length})`}
          </button>
          <button type="button" className="btn small" disabled={busy}
            onClick={() => onInsertBlank(activePage)}>
            <ToolIcon name="plus" size={15} /> Blank page
          </button>
          <button type="button" className="btn small" disabled={busy}
            onClick={() => insertPdfRef.current?.click()}>
            <ToolIcon name="upload" size={15} /> Insert PDF
          </button>
          <button type="button" className="btn small" disabled={busy || effectiveCount < 2}
            onClick={onReverseAll}>
            Reverse order
          </button>
        </div>

        <div className="row">
          {selected.size > 0 && (
            <>
              <button type="button" className="btn small" disabled={busy} onClick={rotateSelected}>
                Rotate ({selected.size})
              </button>
              <button type="button" className="btn small" disabled={busy || selected.size >= items.length} onClick={deleteSelected}>
                Delete ({selected.size})
              </button>
              <button type="button" className="btn small" disabled={busy}
                onClick={() => onExtractSelected(selectedIndices)}>
                Extract ({selected.size})
              </button>
            </>
          )}
          {dirty && (
            <>
              <button type="button" className="btn small" disabled={busy}
                onClick={() => setItems(Array.from({ length: effectiveCount }, (_, i) => ({ uid: `r-${i}`, srcIndex: i, extraRot: 0 })))}>
                Reset
              </button>
              <button type="button" className="btn signal small" disabled={busy} onClick={commitChanges}>
                Apply page changes
              </button>
            </>
          )}
        </div>
      </div>

      <input
        ref={insertPdfRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        aria-label="Choose PDF to insert"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) onInsertPdf(new Uint8Array(await f.arrayBuffer()), activePage);
          e.target.value = '';
        }}
      />

      <div className="page-grid" role="list" aria-label="Document pages">
        {items.map((it, pos) => {
          const isSel = selected.has(it.uid);
          const isActive = it.srcIndex === activePage;
          return (
            <div
              key={it.uid}
              role="listitem"
              draggable
              onDragStart={() => setDragPos(pos)}
              onDragOver={(e) => { e.preventDefault(); setOverPos(pos); }}
              onDragLeave={() => setOverPos(null)}
              onDrop={(e) => {
                e.preventDefault();
                if (dragPos !== null && dragPos !== pos) moveItem(dragPos, pos);
                setDragPos(null);
                setOverPos(null);
              }}
              onDragEnd={() => { setDragPos(null); setOverPos(null); }}
              className={`grid-card ${isSel ? 'selected' : ''} ${isActive ? 'active' : ''} ${overPos === pos ? 'drop-target' : ''}`}
            >
              <div className="grid-card-top">
                <label className="grid-check">
                  <input
                    type="checkbox"
                    checked={isSel}
                    onChange={() => toggleSelect(it.uid)}
                    aria-label={`Select page ${pos + 1}`}
                  />
                  <span className="mono">#{pos + 1}</span>
                </label>
                {it.extraRot > 0 && <span className="mono grid-rot">+{it.extraRot} deg</span>}
              </div>

              <button
                type="button"
                className="grid-thumb-btn"
                aria-label={`Open page ${it.srcIndex + 1} in canvas`}
                onClick={() => onJumpToPage(it.srcIndex)}
              >
                <LazyGridThumb pdfDoc={pdfDoc} srcIndex={it.srcIndex} extraRot={it.extraRot} />
              </button>

              <div className="grid-card-actions">
                <button type="button" aria-label={`Move page ${pos + 1} left`} disabled={pos === 0} onClick={() => moveItem(pos, pos - 1)}>
                  <ToolIcon name="chevron-left" size={14} />
                </button>
                <button type="button" aria-label={`Move page ${pos + 1} right`} disabled={pos === items.length - 1} onClick={() => moveItem(pos, pos + 1)}>
                  <ToolIcon name="chevron-right" size={14} />
                </button>
                <button type="button" aria-label={`Rotate page ${pos + 1} clockwise`} onClick={() => rotateItem(pos, 90)}>
                  <ToolIcon name="rotate" size={14} />
                </button>
                <button type="button" aria-label={`Duplicate page ${pos + 1}`} onClick={() => duplicateItem(pos)}>
                  <ToolIcon name="plus" size={14} />
                </button>
                <button type="button" aria-label={`Delete page ${pos + 1}`} disabled={items.length <= 1} onClick={() => deleteItem(pos)}>
                  <ToolIcon name="close" size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
