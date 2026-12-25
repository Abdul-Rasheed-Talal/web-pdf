import React, { useEffect, useRef, useState, useCallback } from 'react';

// PDF.js viewer. pdfjs-dist is dynamically imported here so it lands in its
// own lazy chunk and never blocks the editor shell's first paint.
// mode: 'view' | 'pick' (click sets a point) | 'rect' (drag a box) | 'draw'
export default function Viewer({
  bytes, password, page, onPageChange, zoom, mode = 'view',
  pick, onPick, onRect, onDraw, onInfo, onError, apiRef,
}) {
  const canvasRef = useRef(null);
  const thumbsRef = useRef(null);
  const pdfRef = useRef(null);
  const taskRef = useRef(null); // PDF.js loading task (owns destroy() in pdfjs 6.x)
  const [pageCount, setPageCount] = useState(0);
  const [drag, setDrag] = useState(null);
  const drawPoints = useRef([]);
  const [drawTick, setDrawTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        const task = pdfjs.getDocument({
          data: bytes.slice(),
          password: password || undefined,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
        });
        const pdf = await task.promise;
        if (cancelled) { task.destroy().catch(() => {}); return; }
        // pdfjs-dist 6.x: PDFDocumentProxy has no destroy(); the loading
        // task does. Calling pdf.destroy() threw on every document
        // replacement and surfaced as a false "corrupt PDF" error.
        const prevTask = taskRef.current;
        taskRef.current = task;
        pdfRef.current = pdf;
        if (prevTask && prevTask !== task) prevTask.destroy().catch(() => {});
        setPageCount(pdf.numPages);
        onInfo?.({ pageCount: pdf.numPages });
        if (apiRef) {
          apiRef.current = {
            async extractText() {
              const out = [];
              for (let i = 1; i <= pdf.numPages; i++) {
                const tc = await (await pdf.getPage(i)).getTextContent();
                out.push(tc.items.map((it) => it.str).join(' '));
              }
              return out;
            },
            async renderPng(pageIndex, scale) {
              const p = await pdf.getPage(pageIndex + 1);
              const viewport = p.getViewport({ scale });
              const canvas = document.createElement('canvas');
              canvas.width = viewport.width; canvas.height = viewport.height;
              await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
              return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            },
            pageCount: pdf.numPages,
          };
        }
      } catch (e) {
        if (cancelled) return;
        // Keep the real error visible in devtools; the UI message stays plain.
        console.error('Bytpaper viewer could not open this PDF:', e?.name, e?.message);
        if (e?.name === 'PasswordException') {
          onError?.({ code: e.code === 2 ? 'wrong-password' : 'encrypted', message: e.code === 2 ? 'That password did not open this PDF.' : 'This PDF is password-protected.' });
        } else {
          onError?.({ code: 'corrupt', message: 'This PDF could not be opened. It may be corrupt or use features Bytpaper cannot read yet.' });
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes, password]);

  // Render current page.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdf = pdfRef.current;
      if (!pdf || !canvasRef.current || page >= pdf.numPages) return;
      const p = await pdf.getPage(page + 1);
      if (cancelled) return;
      const viewport = p.getViewport({ scale: zoom });
      const canvas = canvasRef.current;
      canvas.width = viewport.width; canvas.height = viewport.height;
      await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    })().catch(() => { /* render race on fast page change: next effect wins */ });
    return () => { cancelled = true; };
  }, [page, zoom, pageCount, bytes]);

  // Thumbnails (capped render count; large docs still navigable by page box).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdf = pdfRef.current;
      const host = thumbsRef.current;
      if (!pdf || !host) return;
      host.innerHTML = '';
      const limit = Math.min(pdf.numPages, 120);
      for (let i = 0; i < limit; i++) {
        if (cancelled) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'thumb';
        btn.setAttribute('aria-label', `Go to page ${i + 1}`);
        if (i === page) btn.setAttribute('aria-current', 'true');
        btn.onclick = () => onPageChange(i);
        const label = document.createElement('span');
        label.textContent = String(i + 1);
        btn.appendChild(label);
        host.appendChild(btn);
        try {
          const p = await pdf.getPage(i + 1);
          const viewport = p.getViewport({ scale: 0.16 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width; canvas.height = viewport.height;
          await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          if (!cancelled) btn.prepend(canvas);
        } catch { /* thumbnail failure never blocks the document */ }
      }
      if (pdf.numPages > limit) {
        const note = document.createElement('span');
        note.className = 'mono';
        note.textContent = `+${pdf.numPages - limit} more pages — use the page box`;
        host.appendChild(note);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, bytes, page]);

  const frac = useCallback((e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }, []);

  const onPointerDown = (e) => {
    if (mode === 'view') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = frac(e);
    if (mode === 'pick') onPick?.(p);
    else if (mode === 'rect') setDrag({ start: p, end: p });
    else if (mode === 'draw') { drawPoints.current = [p]; setDrawTick((t) => t + 1); }
  };
  const onPointerMove = (e) => {
    if (mode === 'rect' && drag) setDrag({ ...drag, end: frac(e) });
    else if (mode === 'draw' && drawPoints.current.length) {
      drawPoints.current.push(frac(e)); setDrawTick((t) => t + 1);
    }
  };
  const onPointerUp = () => {
    if (mode === 'rect' && drag) {
      const x = Math.min(drag.start.x, drag.end.x), y = Math.min(drag.start.y, drag.end.y);
      const w = Math.abs(drag.end.x - drag.start.x), h = Math.abs(drag.end.y - drag.start.y);
      if (w > 0.005 && h > 0.005) onRect?.({ x, y, w, h });
      setDrag(null);
    } else if (mode === 'draw' && drawPoints.current.length > 1) {
      onDraw?.([...drawPoints.current]);
      drawPoints.current = [];
    }
  };

  return (
    <div className="viewer-wrap">
      <div className="thumbs" ref={thumbsRef} aria-label="Page thumbnails" />
      <div className="page-scroll">
        <div className="page-holder">
          <canvas ref={canvasRef} className="page" aria-label={`PDF page ${page + 1} of ${pageCount || '…'}`} />
          <div
            className={`pick-layer ${mode !== 'view' ? 'crosshair' : ''}`}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
            role={mode === 'pick' ? 'button' : undefined}
            aria-label={mode === 'pick' ? 'Click on the page to choose where to place it' : undefined}
          >
            {pick && mode === 'pick' && (
              <span className="pick-marker" style={{ left: `${pick.x * 100}%`, top: `${pick.y * 100}%` }} />
            )}
            {drag && (
              <span className="drag-box" style={{
                left: `${Math.min(drag.start.x, drag.end.x) * 100}%`,
                top: `${Math.min(drag.start.y, drag.end.y) * 100}%`,
                width: `${Math.abs(drag.end.x - drag.start.x) * 100}%`,
                height: `${Math.abs(drag.end.y - drag.start.y) * 100}%`,
              }} />
            )}
            {mode === 'draw' && drawPoints.current.length > 1 && (
              <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polyline fill="none" stroke="#65A30D" strokeWidth="0.6"
                  points={drawPoints.current.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')} />
              </svg>
            )}
            <span className="sr-only">{drawTick}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
