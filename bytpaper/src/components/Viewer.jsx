import React, { useEffect, useRef, useState, useCallback } from 'react';

// PDF.js interactive canvas viewer. pdfjs-dist is dynamically imported here
// so it lands in its own lazy chunk and never blocks the editor shell's initial paint.
// mode: 'view' | 'box' (draggable/resizable placement box with live preview)
//       | 'crop' (interactive 4-corner crop frame)
//       | 'rect' (drag selection for highlight/underline/strikeout/redact)
//       | 'draw' (freehand strokes)
export default function Viewer({
  bytes, password, page, onPageChange, zoom, fitMode = 'width', onResolvedZoom,
  mode = 'view', box, onBoxChange, cropRect, onCropChange,
  rect, onRect, stagedRects = [], onRemoveStagedRect,
  strokes = [], onDraw, drawColor = '#65A30D', drawWidth = 2,
  livePreview = null, searchQuery = '', showThumbs = true,
  onInfo, onError, apiRef,
}) {
  const canvasRef = useRef(null);
  const scrollRef = useRef(null);
  const thumbsRef = useRef(null);
  const pdfRef = useRef(null);
  const taskRef = useRef(null);
  const renderTaskRef = useRef(null);

  const [pageCount, setPageCount] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [pageViewport, setPageViewport] = useState(null);
  const [textItems, setTextItems] = useState([]);
  const [loadingDoc, setLoadingDoc] = useState(false);

  const [drag, setDrag] = useState(null);
  const [boxDrag, setBoxDrag] = useState(null);
  const [cropDrag, setCropDrag] = useState(null);
  const drawPoints = useRef([]);
  const [drawTick, setDrawTick] = useState(0);

  // Track viewport container dimensions for responsive Fit Width / Fit Page.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(Math.max(240, entry.contentRect.width - 28));
        setContainerHeight(Math.max(280, entry.contentRect.height - 28));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document via PDF.js lazy chunk.
  useEffect(() => {
    let cancelled = false;
    setLoadingDoc(true);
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
        // pdfjs-dist 6.x owns destroy() on the loading task, not PDFDocumentProxy.
        const prevTask = taskRef.current;
        taskRef.current = task;
        pdfRef.current = pdf;
        if (prevTask && prevTask !== task) prevTask.destroy().catch(() => {});
        setPageCount(pdf.numPages);
        setLoadingDoc(false);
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
              const vp = p.getViewport({ scale });
              const c = document.createElement('canvas');
              c.width = Math.round(vp.width);
              c.height = Math.round(vp.height);
              await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
              return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
            },
            async renderJpeg(pageIndex, scale, quality = 0.72) {
              const p = await pdf.getPage(pageIndex + 1);
              const baseVp = p.getViewport({ scale: 1 });
              const vp = p.getViewport({ scale });
              const c = document.createElement('canvas');
              c.width = Math.round(vp.width);
              c.height = Math.round(vp.height);
              const ctx = c.getContext('2d');
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, c.width, c.height);
              await p.render({ canvasContext: ctx, viewport: vp }).promise;
              const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
              return {
                jpegBytes: new Uint8Array(await blob.arrayBuffer()),
                widthPt: baseVp.width,
                heightPt: baseVp.height,
              };
            },
            async renderRedactedPagePng(pageIndex, boxes, fillColor = '#0A0A0A', scale = 2.2) {
              const p = await pdf.getPage(pageIndex + 1);
              const vp = p.getViewport({ scale });
              const c = document.createElement('canvas');
              c.width = Math.round(vp.width);
              c.height = Math.round(vp.height);
              const ctx = c.getContext('2d');
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, c.width, c.height);
              await p.render({ canvasContext: ctx, viewport: vp }).promise;
              ctx.fillStyle = fillColor || '#0A0A0A';
              for (const b of boxes) {
                ctx.fillRect(
                  Math.floor(b.x * c.width),
                  Math.floor(b.y * c.height),
                  Math.ceil(b.w * c.width),
                  Math.ceil(b.h * c.height)
                );
              }
              const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
              return new Uint8Array(await blob.arrayBuffer());
            },
            async renderThumbUrl(pageIndex, scale = 0.35) {
              const p = await pdf.getPage(pageIndex + 1);
              const vp = p.getViewport({ scale });
              const c = document.createElement('canvas');
              c.width = Math.round(vp.width);
              c.height = Math.round(vp.height);
              const ctx = c.getContext('2d');
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, c.width, c.height);
              await p.render({ canvasContext: ctx, viewport: vp }).promise;
              return c.toDataURL('image/jpeg', 0.8);
            },
            pageCount: pdf.numPages,
          };
        }
      } catch (e) {
        if (cancelled) return;
        setLoadingDoc(false);
        console.error('Bytpaper viewer could not open this PDF:', e?.name, e?.message);
        if (e?.name === 'PasswordException') {
          onError?.({
            code: e.code === 2 ? 'wrong-password' : 'encrypted',
            message: e.code === 2 ? 'That password did not open this PDF.' : 'This PDF is password-protected.',
          });
        } else {
          onError?.({
            code: 'corrupt',
            message: 'This PDF could not be opened. It may be corrupt or use features Bytpaper cannot read yet.',
          });
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes, password]);

  // Render active page at crisp HiDPI resolution + compute selectable text spans.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdf = pdfRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas || page < 0 || page >= pdf.numPages) return;
      const p = await pdf.getPage(page + 1);
      if (cancelled) return;
      const baseVp = p.getViewport({ scale: 1 });
      let scale = zoom;
      if (fitMode === 'width' && containerWidth > 0) {
        scale = Math.min(2.4, Math.max(0.35, containerWidth / baseVp.width));
      } else if (fitMode === 'page' && containerWidth > 0 && containerHeight > 0) {
        scale = Math.min(2.4, Math.max(0.35, Math.min(containerWidth / baseVp.width, containerHeight / baseVp.height)));
      }
      onResolvedZoom?.(scale);

      const cssVp = p.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const hiVp = p.getViewport({ scale: scale * dpr });

      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch { /* ignore */ }
      }
      canvas.width = Math.round(hiVp.width);
      canvas.height = Math.round(hiVp.height);
      canvas.style.width = `${Math.round(cssVp.width)}px`;
      canvas.style.height = `${Math.round(cssVp.height)}px`;

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const task = p.render({ canvasContext: ctx, viewport: hiVp });
      renderTaskRef.current = task;
      await task.promise;
      if (cancelled) return;
      setPageViewport({ width: cssVp.width, height: cssVp.height, scale });

      // Extract lightweight text spans for text selection and search highlighting.
      try {
        const tc = await p.getTextContent();
        if (cancelled) return;
        const pdfjs = await import('pdfjs-dist');
        const spans = [];
        for (const item of tc.items) {
          if (!item.str) continue;
          const tx = pdfjs.Util.transform(cssVp.transform, item.transform);
          const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height * scale) || 12;
          const left = tx[4];
          const top = tx[5] - fontHeight;
          const width = Math.max(4, (item.width || 0) * scale);
          spans.push({ str: item.str, left, top, width, height: fontHeight * 1.1 });
        }
        setTextItems(spans);
      } catch {
        if (!cancelled) setTextItems([]);
      }
    })().catch(() => { /* cancelled render race on fast navigation */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, zoom, fitMode, containerWidth, containerHeight, pageCount, bytes]);

  // Desktop sidebar thumbnails (capped at 100 renders; full Page Grid handles large docs).
  useEffect(() => {
    let cancelled = false;
    const host = thumbsRef.current;
    const pdf = pdfRef.current;
    if (!showThumbs || !pdf || !host) return;
    (async () => {
      host.innerHTML = '';
      const limit = Math.min(pdf.numPages, 100);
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
          const vp = p.getViewport({ scale: 0.17 });
          const c = document.createElement('canvas');
          c.width = Math.round(vp.width);
          c.height = Math.round(vp.height);
          await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
          if (!cancelled) btn.prepend(c);
        } catch { /* thumbnail failure never blocks viewer */ }
      }
      if (pdf.numPages > limit) {
        const note = document.createElement('span');
        note.className = 'mono thumb-more';
        note.textContent = `+${pdf.numPages - limit} more`;
        host.appendChild(note);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, bytes, showThumbs]);

  // Update active thumbnail marker cheaply without re-rendering canvases.
  useEffect(() => {
    const host = thumbsRef.current;
    if (!host) return;
    const btns = host.querySelectorAll('button.thumb');
    btns.forEach((btn, idx) => {
      if (idx === page) {
        btn.setAttribute('aria-current', 'true');
        btn.scrollIntoView?.({ block: 'nearest' });
      } else {
        btn.removeAttribute('aria-current');
      }
    });
  }, [page]);

  const fracFromEvent = useCallback((e, el) => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  }, []);

  // Layer pointer handlers for rect / draw / creating a new placement box.
  const onLayerDown = (e) => {
    if (mode === 'view') return;
    if (e.target !== e.currentTarget) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = fracFromEvent(e, e.currentTarget);
    if (mode === 'box') {
      setDrag({ start: p, end: p, kind: 'box' });
    } else if (mode === 'rect') {
      setDrag({ start: p, end: p, kind: 'rect' });
    } else if (mode === 'crop') {
      setDrag({ start: p, end: p, kind: 'crop' });
    } else if (mode === 'draw') {
      drawPoints.current = [p];
      setDrawTick((t) => t + 1);
    }
  };

  const onLayerMove = (e) => {
    if (drag) {
      setDrag({ ...drag, end: fracFromEvent(e, e.currentTarget) });
    } else if (mode === 'draw' && drawPoints.current.length) {
      drawPoints.current.push(fracFromEvent(e, e.currentTarget));
      setDrawTick((t) => t + 1);
    }
  };

  const onLayerUp = () => {
    if (drag) {
      const x = Math.min(drag.start.x, drag.end.x);
      const y = Math.min(drag.start.y, drag.end.y);
      const w = Math.abs(drag.end.x - drag.start.x);
      const h = Math.abs(drag.end.y - drag.start.y);
      if (drag.kind === 'box') {
        if (w > 0.02 && h > 0.015) {
          onBoxChange?.({ x, y, w, h });
        } else {
          // Single tap/click moves the existing box's top-left corner to the clicked spot.
          const bw = box?.w || 0.32;
          const bh = box?.h || 0.1;
          onBoxChange?.({
            x: Math.min(Math.max(0, drag.start.x), Math.max(0, 1 - bw)),
            y: Math.min(Math.max(0, drag.start.y), Math.max(0, 1 - bh)),
            w: bw,
            h: bh,
          });
        }
      } else if (drag.kind === 'rect') {
        if (w > 0.006 && h > 0.006) onRect?.({ x, y, w, h });
      } else if (drag.kind === 'crop') {
        if (w > 0.05 && h > 0.05) onCropChange?.({ x, y, w, h });
      }
      setDrag(null);
    } else if (mode === 'draw' && drawPoints.current.length > 1) {
      onDraw?.([...drawPoints.current]);
      drawPoints.current = [];
      setDrawTick((t) => t + 1);
    }
  };

  // Dragging / resizing the live placement box directly on the page.
  const startBoxTransform = (e, action) => {
    e.stopPropagation();
    const layer = e.currentTarget.closest('.pick-layer');
    if (!layer || !box) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const startPt = fracFromEvent(e, layer);
    setBoxDrag({ action, startPt, orig: { ...box }, layer });
  };

  const moveBoxTransform = (e) => {
    if (!boxDrag) return;
    e.stopPropagation();
    const p = fracFromEvent(e, boxDrag.layer);
    const dx = p.x - boxDrag.startPt.x;
    const dy = p.y - boxDrag.startPt.y;
    const o = boxDrag.orig;
    if (boxDrag.action === 'move') {
      onBoxChange?.({
        x: Math.min(1 - o.w, Math.max(0, o.x + dx)),
        y: Math.min(1 - o.h, Math.max(0, o.y + dy)),
        w: o.w,
        h: o.h,
      });
    } else if (boxDrag.action === 'se') {
      onBoxChange?.({
        x: o.x,
        y: o.y,
        w: Math.min(1 - o.x, Math.max(0.06, o.w + dx)),
        h: Math.min(1 - o.y, Math.max(0.03, o.h + dy)),
      });
    }
  };

  const endBoxTransform = (e) => {
    if (boxDrag) {
      e.stopPropagation();
      setBoxDrag(null);
    }
  };

  // Interactive 4-corner Crop frame dragging.
  const startCropTransform = (e, handle) => {
    e.stopPropagation();
    const layer = e.currentTarget.closest('.pick-layer');
    if (!layer || !cropRect) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setCropDrag({ handle, startPt: fracFromEvent(e, layer), orig: { ...cropRect }, layer });
  };

  const moveCropTransform = (e) => {
    if (!cropDrag) return;
    e.stopPropagation();
    const p = fracFromEvent(e, cropDrag.layer);
    const dx = p.x - cropDrag.startPt.x;
    const dy = p.y - cropDrag.startPt.y;
    const o = cropDrag.orig;
    let { x, y, w, h } = o;
    const minS = 0.08;
    if (cropDrag.handle === 'move') {
      x = Math.min(1 - w, Math.max(0, o.x + dx));
      y = Math.min(1 - h, Math.max(0, o.y + dy));
    } else {
      if (cropDrag.handle.includes('w')) {
        const nx = Math.min(o.x + o.w - minS, Math.max(0, o.x + dx));
        w = o.x + o.w - nx;
        x = nx;
      }
      if (cropDrag.handle.includes('e')) {
        w = Math.min(1 - o.x, Math.max(minS, o.w + dx));
      }
      if (cropDrag.handle.includes('n')) {
        const ny = Math.min(o.y + o.h - minS, Math.max(0, o.y + dy));
        h = o.y + o.h - ny;
        y = ny;
      }
      if (cropDrag.handle.includes('s')) {
        h = Math.min(1 - o.y, Math.max(minS, o.h + dy));
      }
    }
    onCropChange?.({ x, y, w, h });
  };

  const endCropTransform = (e) => {
    if (cropDrag) {
      e.stopPropagation();
      setCropDrag(null);
    }
  };

  const qLower = searchQuery.trim().toLowerCase();

  return (
    <div className="viewer-wrap">
      {showThumbs && (
        <div className="thumbs" ref={thumbsRef} aria-label="Page thumbnails" />
      )}
      <div className="page-scroll" ref={scrollRef}>
        {loadingDoc && (
          <div className="viewer-loading" role="status">Loading PDF pages on your device...</div>
        )}
        <div className="page-holder">
          <canvas ref={canvasRef} className="page" aria-label={`PDF page ${page + 1} of ${pageCount || '...'}`} />

          {/* Selectable text & search highlight layer */}
          {pageViewport && textItems.length > 0 && (
            <div
              className={`text-layer ${mode === 'view' ? 'selectable' : ''}`}
              style={{ width: pageViewport.width, height: pageViewport.height }}
              aria-hidden={mode !== 'view'}
            >
              {textItems.map((it, idx) => {
                const hit = qLower && it.str.toLowerCase().includes(qLower);
                if (mode !== 'view' && !hit) return null;
                return (
                  <span
                    key={idx}
                    className={hit ? 'search-hit' : undefined}
                    style={{
                      left: `${it.left}px`,
                      top: `${it.top}px`,
                      width: `${it.width}px`,
                      height: `${it.height}px`,
                      fontSize: `${Math.max(8, it.height * 0.82)}px`,
                    }}
                  >
                    {it.str}
                  </span>
                );
              })}
            </div>
          )}

          {/* Interactive overlay layer */}
          <div
            className={`pick-layer ${mode !== 'view' ? 'active-mode' : ''} ${mode === 'rect' || mode === 'draw' || mode === 'crop' ? 'crosshair' : ''}`}
            onPointerDown={onLayerDown}
            onPointerMove={onLayerMove}
            onPointerUp={onLayerUp}
          >
            {/* Committed freehand strokes + active stroke */}
            {(strokes.length > 0 || drawPoints.current.length > 1) && (
              <svg
                className="stroke-overlay"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {strokes.map((pts, idx) => (
                  <polyline
                    key={idx}
                    fill="none"
                    stroke={drawColor}
                    strokeWidth={Math.max(0.3, drawWidth * 0.25)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={pts.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                  />
                ))}
                {drawPoints.current.length > 1 && (
                  <polyline
                    fill="none"
                    stroke={drawColor}
                    strokeWidth={Math.max(0.3, drawWidth * 0.25)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={drawPoints.current.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                  />
                )}
              </svg>
            )}

            {/* Staged redaction boxes on current page */}
            {stagedRects.map((sr, i) => (
              <div
                key={i}
                className="staged-redact"
                style={{
                  left: `${sr.x * 100}%`,
                  top: `${sr.y * 100}%`,
                  width: `${sr.w * 100}%`,
                  height: `${sr.h * 100}%`,
                }}
              >
                <span className="staged-redact-tag">REDACT</span>
                {onRemoveStagedRect && (
                  <button
                    type="button"
                    className="staged-redact-rm"
                    aria-label={`Remove redaction area ${i + 1}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => { e.stopPropagation(); onRemoveStagedRect(i); }}
                  >
                    x
                  </button>
                )}
              </div>
            ))}

            {/* Selected annotation rectangle */}
            {mode === 'rect' && rect && !drag && (
              <div
                className="selected-rect"
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                  borderColor: drawColor,
                  background: `${drawColor}33`,
                }}
              />
            )}

            {/* Live draggable & resizable placement box */}
            {mode === 'box' && box && (
              <div
                className="live-box"
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                }}
                onPointerDown={(e) => startBoxTransform(e, 'move')}
                onPointerMove={moveBoxTransform}
                onPointerUp={endBoxTransform}
              >
                <div className="live-box-content">{livePreview}</div>
                <div
                  className="live-box-handle se"
                  title="Drag to resize"
                  onPointerDown={(e) => startBoxTransform(e, 'se')}
                  onPointerMove={moveBoxTransform}
                  onPointerUp={endBoxTransform}
                />
              </div>
            )}

            {/* Live interactive crop frame */}
            {mode === 'crop' && cropRect && (
              <>
                <div className="crop-mask" style={{ top: 0, left: 0, right: 0, height: `${cropRect.y * 100}%` }} />
                <div className="crop-mask" style={{ top: `${(cropRect.y + cropRect.h) * 100}%`, left: 0, right: 0, bottom: 0 }} />
                <div className="crop-mask" style={{ top: `${cropRect.y * 100}%`, left: 0, width: `${cropRect.x * 100}%`, height: `${cropRect.h * 100}%` }} />
                <div className="crop-mask" style={{ top: `${cropRect.y * 100}%`, left: `${(cropRect.x + cropRect.w) * 100}%`, right: 0, height: `${cropRect.h * 100}%` }} />
                <div
                  className="crop-frame"
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.w * 100}%`,
                    height: `${cropRect.h * 100}%`,
                  }}
                  onPointerDown={(e) => startCropTransform(e, 'move')}
                  onPointerMove={moveCropTransform}
                  onPointerUp={endCropTransform}
                >
                  {['nw', 'ne', 'sw', 'se'].map((corner) => (
                    <div
                      key={corner}
                      className={`crop-handle ${corner}`}
                      onPointerDown={(e) => startCropTransform(e, corner)}
                      onPointerMove={moveCropTransform}
                      onPointerUp={endCropTransform}
                    />
                  ))}
                </div>
              </>
            )}

            {/* Active drag rubber-band */}
            {drag && (
              <span
                className="drag-box"
                style={{
                  left: `${Math.min(drag.start.x, drag.end.x) * 100}%`,
                  top: `${Math.min(drag.start.y, drag.end.y) * 100}%`,
                  width: `${Math.abs(drag.end.x - drag.start.x) * 100}%`,
                  height: `${Math.abs(drag.end.y - drag.start.y) * 100}%`,
                }}
              />
            )}
            <span className="sr-only">{drawTick}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
