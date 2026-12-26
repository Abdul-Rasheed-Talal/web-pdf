import React, { useEffect, useRef, useState, useCallback } from 'react';

// PDF.js interactive canvas viewer. Uses React state for the loaded PDF
// document (`pdfDoc` + `docRev`) so every edit immediately re-renders the
// active page canvas and thumbnails even when the page count stays identical.
function toHex(r, g, b) {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function sampleCanvasColors(canvas, rect) {
  try {
    if (!canvas || !canvas.width || !canvas.height) return { bgColor: '#FFFFFF', color: '#0A0A0A' };
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const W = canvas.width;
    const H = canvas.height;
    const x1 = Math.max(0, Math.floor(rect.x * W));
    const y1 = Math.max(0, Math.floor(rect.y * H));
    const x2 = Math.min(W - 1, Math.ceil((rect.x + rect.w) * W));
    const y2 = Math.min(H - 1, Math.ceil((rect.y + rect.h) * H));

    const pad = Math.max(3, Math.round(W * 0.004));
    const borderPts = [
      [Math.max(0, x1 - pad), y1],
      [Math.max(0, x1 - pad), Math.floor((y1 + y2) / 2)],
      [Math.max(0, x1 - pad), y2],
      [Math.min(W - 1, x2 + pad), y1],
      [Math.min(W - 1, x2 + pad), Math.floor((y1 + y2) / 2)],
      [Math.min(W - 1, x2 + pad), y2],
      [Math.floor((x1 + x2) / 2), Math.max(0, y1 - pad)],
      [Math.floor((x1 + x2) / 2), Math.min(H - 1, y2 + pad)],
    ];
    const rs = []; const gs = []; const bs = [];
    for (const [sx, sy] of borderPts) {
      const d = ctx.getImageData(sx, sy, 1, 1).data;
      rs.push(d[0]); gs.push(d[1]); bs.push(d[2]);
    }
    rs.sort((a, b) => a - b); gs.sort((a, b) => a - b); bs.sort((a, b) => a - b);
    const mid = Math.floor(rs.length / 2);
    const bg = [rs[mid], gs[mid], bs[mid]];

    // Sample interior pixels to pick the strongest contrasting text ink colour.
    const sw = Math.max(1, x2 - x1);
    const sh = Math.max(1, y2 - y1);
    const img = ctx.getImageData(x1, y1, sw, sh).data;
    let bestDist = 0;
    let bestRgb = null;
    const step = Math.max(1, Math.floor((sw * sh) / 600));
    for (let p = 0; p < sw * sh; p += step) {
      const i = p * 4;
      const dr = img[i] - bg[0];
      const dg = img[i + 1] - bg[1];
      const db = img[i + 2] - bg[2];
      const dist = dr * dr + dg * dg + db * db;
      if (dist > bestDist) {
        bestDist = dist;
        bestRgb = [img[i], img[i + 1], img[i + 2]];
      }
    }
    const bgLum = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];
    const ink = bestRgb && bestDist > 2200 ? bestRgb : (bgLum < 128 ? [250, 250, 249] : [10, 10, 10]);
    return { bgColor: toHex(bg[0], bg[1], bg[2]), color: toHex(ink[0], ink[1], ink[2]) };
  } catch {
    return { bgColor: '#FFFFFF', color: '#0A0A0A' };
  }
}

function groupEditableLines(items, styles, cssWidth, cssHeight) {
  if (!items.length || !cssWidth || !cssHeight) return [];
  const sorted = [...items].sort((a, b) => (Math.abs(a.top - b.top) > 4 ? a.top - b.top : a.left - b.left));
  const groups = [];
  for (const it of sorted) {
    if (!it.str.trim()) continue;
    let target = null;
    for (const g of groups) {
      const tol = Math.max(g.height, it.height) * 0.5;
      const gap = it.left - g.right;
      if (Math.abs(it.top - g.top) <= tol && gap >= -it.height * 0.5 && gap <= Math.max(g.height, it.height) * 3.2) {
        target = g;
        break;
      }
    }
    if (target) {
      const needsSpace = (it.left - target.right) > Math.max(2, target.height * 0.16)
        && !target.text.endsWith(' ') && !it.str.startsWith(' ');
      target.text += (needsSpace ? ' ' : '') + it.str;
      target.left = Math.min(target.left, it.left);
      target.top = Math.min(target.top, it.top);
      target.right = Math.max(target.right, it.left + it.width);
      target.bottom = Math.max(target.bottom, it.top + it.height);
      target.height = target.bottom - target.top;
    } else {
      const styleInfo = styles?.[it.fontName] || {};
      const fname = `${it.fontName || ''} ${styleInfo.fontFamily || ''}`.toLowerCase();
      const family = /courier|mono|consola|code/.test(fname) ? 'courier'
        : /times|serif|georgia|garamond|palatino/.test(fname) && !/sans/.test(fname) ? 'times'
          : 'helvetica';
      const bold = /bold|black|heavy|semibold|demi|700|600/.test(fname);
      const italic = /italic|oblique/.test(fname);
      groups.push({
        id: groups.length,
        text: it.str,
        left: it.left,
        top: it.top,
        right: it.left + it.width,
        bottom: it.top + it.height,
        height: it.height,
        fontSizePt: it.fontSizePt,
        family,
        bold,
        italic,
      });
    }
  }
  return groups.map((g, idx) => ({
    id: idx,
    text: g.text.trim(),
    rect: {
      x: Math.max(0, Math.min(0.98, g.left / cssWidth)),
      y: Math.max(0, Math.min(0.98, g.top / cssHeight)),
      w: Math.max(0.02, Math.min(1 - g.left / cssWidth, (g.right - g.left) / cssWidth)),
      h: Math.max(0.012, Math.min(1 - g.top / cssHeight, (g.bottom - g.top) / cssHeight)),
    },
    fontSizePt: Math.max(7, Math.min(72, Math.round(g.fontSizePt || 12))),
    family: g.family,
    bold: g.bold,
    italic: g.italic,
  }));
}

export default function Viewer({
  bytes, password, page, onPageChange, zoom, fitMode = 'width', onResolvedZoom,
  mode = 'view', box, onBoxChange, cropRect, onCropChange,
  rect, onRect, stagedRects = [], onRemoveStagedRect,
  strokes = [], onDraw, drawColor = '#65A30D', drawWidth = 2, markupStyle = 'highlight',
  selectedLineId = null, onSelectTextLine, onLinesDetected, editLinePreview = null,
  livePreview = null, pageOverlay = null, searchQuery = '', showThumbs = true,
  onInfo, onError, apiRef,
}) {
  const canvasRef = useRef(null);
  const scrollRef = useRef(null);
  const thumbsRef = useRef(null);
  const taskRef = useRef(null);
  const renderTaskRef = useRef(null);
  const prevRevRef = useRef(0);

  const [pdfDoc, setPdfDoc] = useState(null);
  const [docRev, setDocRev] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [pageViewport, setPageViewport] = useState(null);
  const [textItems, setTextItems] = useState([]);
  const [editableLines, setEditableLines] = useState([]);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [justUpdated, setJustUpdated] = useState(false);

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

  // Load PDF document via PDF.js lazy chunk. Increments docRev on every load so
  // the canvas and thumbnails always re-render even when pageCount is unchanged.
  useEffect(() => {
    let cancelled = false;
    if (!pdfDoc) setLoadingDoc(true);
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
        const prevTask = taskRef.current;
        taskRef.current = task;
        if (prevTask && prevTask !== task) prevTask.destroy().catch(() => {});

        setPdfDoc(pdf);
        setPageCount(pdf.numPages);
        setDocRev((r) => r + 1);
        setLoadingDoc(false);
        onInfo?.({ pageCount: pdf.numPages });

        const annotMode = pdfjs.AnnotationMode?.ENABLE_FORMS ?? 2;
        if (apiRef) {
          apiRef.current = {
            async extractText(onProgress, shouldCancel) {
              const out = [];
              for (let i = 1; i <= pdf.numPages; i++) {
                if (shouldCancel?.()) break;
                const tc = await (await pdf.getPage(i)).getTextContent();
                out.push(tc.items.map((it) => it.str).join(' '));
                if (onProgress && (i % 5 === 0 || i === pdf.numPages)) {
                  onProgress(i, pdf.numPages);
                }
              }
              return out;
            },
            async getPageSizePt(pageIndex) {
              const p = await pdf.getPage(Math.min(pdf.numPages, Math.max(1, pageIndex + 1)));
              const vp = p.getViewport({ scale: 1 });
              return { width: vp.width, height: vp.height, rotation: p.rotate || 0 };
            },
            async renderPng(pageIndex, scale) {
              const p = await pdf.getPage(pageIndex + 1);
              const vp = p.getViewport({ scale });
              const c = document.createElement('canvas');
              c.width = Math.round(vp.width);
              c.height = Math.round(vp.height);
              await p.render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: annotMode }).promise;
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
              await p.render({ canvasContext: ctx, viewport: vp, annotationMode: annotMode }).promise;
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
              await p.render({ canvasContext: ctx, viewport: vp, annotationMode: annotMode }).promise;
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

  // Render active page at crisp HiDPI resolution with annotations & form fields enabled.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const canvas = canvasRef.current;
      if (!pdfDoc || !canvas || page < 0 || page >= pdfDoc.numPages) return;
      const pdfjs = await import('pdfjs-dist');
      const p = await pdfDoc.getPage(page + 1);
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

      // Render into an offscreen buffer first so edits swap onto screen cleanly with zero flicker.
      const off = document.createElement('canvas');
      off.width = Math.round(hiVp.width);
      off.height = Math.round(hiVp.height);
      const offCtx = off.getContext('2d');
      offCtx.fillStyle = '#FFFFFF';
      offCtx.fillRect(0, 0, off.width, off.height);

      const annotMode = pdfjs.AnnotationMode?.ENABLE_FORMS ?? 2;
      const task = p.render({ canvasContext: offCtx, viewport: hiVp, annotationMode: annotMode });
      renderTaskRef.current = task;
      await task.promise;
      if (cancelled) return;

      canvas.width = off.width;
      canvas.height = off.height;
      canvas.style.width = `${Math.round(cssVp.width)}px`;
      canvas.style.height = `${Math.round(cssVp.height)}px`;
      canvas.getContext('2d').drawImage(off, 0, 0);
      setPageViewport({ width: cssVp.width, height: cssVp.height, scale });

      if (prevRevRef.current > 0 && docRev !== prevRevRef.current) {
        setJustUpdated(true);
        setTimeout(() => setJustUpdated(false), 650);
      }
      prevRevRef.current = docRev;

      try {
        const tc = await p.getTextContent();
        if (cancelled) return;
        const spans = [];
        for (const item of tc.items) {
          if (!item.str) continue;
          const tx = pdfjs.Util.transform(cssVp.transform, item.transform);
          const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(item.height * scale) || 12;
          const fontSizePt = Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.height) || 12;
          const left = tx[4];
          const top = tx[5] - fontHeight;
          const width = Math.max(4, (item.width || 0) * scale);
          spans.push({
            str: item.str, left, top, width, height: fontHeight * 1.15,
            fontName: item.fontName || '', fontSizePt,
          });
        }
        setTextItems(spans);
        const lines = groupEditableLines(spans, tc.styles, cssVp.width, cssVp.height);
        setEditableLines(lines);
        onLinesDetected?.(lines.length);
      } catch {
        if (!cancelled) { setTextItems([]); setEditableLines([]); onLinesDetected?.(0); }
      }
    })().catch(() => { /* cancelled render race on fast navigation */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfDoc, docRev, page, zoom, fitMode, containerWidth, containerHeight]);

  // Virtualized desktop thumbnails: builds lightweight buttons for all pages
  // (up to 500) and renders canvases lazily via IntersectionObserver only when
  // scrolled into view so large documents open and edit instantaneously.
  useEffect(() => {
    let cancelled = false;
    const host = thumbsRef.current;
    if (!showThumbs || !pdfDoc || !host) return undefined;
    host.innerHTML = '';

    const rendered = new Set();
    const queue = [];
    let pumping = false;

    const pump = async () => {
      if (pumping || cancelled) return;
      pumping = true;
      const pdfjs = await import('pdfjs-dist');
      const annotMode = pdfjs.AnnotationMode?.ENABLE_FORMS ?? 2;
      while (queue.length && !cancelled) {
        const { idx, btn } = queue.shift();
        if (rendered.has(idx)) continue;
        rendered.add(idx);
        try {
          const p = await pdfDoc.getPage(idx + 1);
          if (cancelled) break;
          const vp = p.getViewport({ scale: 0.17 });
          const c = document.createElement('canvas');
          c.width = Math.round(vp.width);
          c.height = Math.round(vp.height);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, c.width, c.height);
          await p.render({ canvasContext: ctx, viewport: vp, annotationMode: annotMode }).promise;
          if (!cancelled) {
            const ph = btn.querySelector('.thumb-ph');
            if (ph) ph.replaceWith(c);
            else btn.prepend(c);
          }
        } catch { /* thumbnail failure never blocks viewer */ }
      }
      pumping = false;
    };

    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number(entry.target.dataset.pageIdx);
          if (!rendered.has(idx)) {
            queue.push({ idx, btn: entry.target });
            observer.unobserve(entry.target);
          }
        }
        if (queue.length) pump();
      }, { root: host, rootMargin: '220px 0px' })
      : null;

    const frag = document.createDocumentFragment();
    for (let i = 0; i < pdfDoc.numPages; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb';
      btn.dataset.pageIdx = String(i);
      btn.setAttribute('aria-label', `Go to page ${i + 1}`);
      if (i === page) btn.setAttribute('aria-current', 'true');
      btn.onclick = () => onPageChange(i);
      const ph = document.createElement('span');
      ph.className = 'thumb-ph';
      ph.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = String(i + 1);
      btn.appendChild(ph);
      btn.appendChild(label);
      frag.appendChild(btn);
      if (observer) observer.observe(btn);
      else if (i < 24) queue.push({ idx: i, btn });
    }
    host.appendChild(frag);
    if (!observer && queue.length) pump();

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfDoc, docRev, showThumbs]);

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

  const onLayerDown = (e) => {
    if (mode === 'view') return;
    if (e.target !== e.currentTarget) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = fracFromEvent(e, e.currentTarget);
    if (mode === 'box') setDrag({ start: p, end: p, kind: 'box' });
    else if (mode === 'rect') setDrag({ start: p, end: p, kind: 'rect' });
    else if (mode === 'crop') setDrag({ start: p, end: p, kind: 'crop' });
    else if (mode === 'draw') { drawPoints.current = [p]; setDrawTick((t) => t + 1); }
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

  const startBoxTransform = (e, action) => {
    e.stopPropagation();
    const layer = e.currentTarget.closest('.pick-layer');
    if (!layer || !box) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setBoxDrag({ action, startPt: fracFromEvent(e, layer), orig: { ...box }, layer });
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
        <div className={`page-holder ${justUpdated ? 'canvas-updated' : ''}`} data-doc-rev={docRev}>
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

          {/* Full-page live preview overlay (watermark, headers, footers, Bates) */}
          {pageOverlay && (
            <div className="page-live-overlay" aria-hidden="true">
              {pageOverlay}
            </div>
          )}

          {/* Interactive overlay layer */}
          <div
            className={`pick-layer ${mode !== 'view' && mode !== 'edit-text' ? 'active-mode' : ''} ${mode === 'edit-text' ? 'edit-text-mode' : ''} ${mode === 'rect' || mode === 'draw' || mode === 'crop' ? 'crosshair' : ''}`}
            onPointerDown={onLayerDown}
            onPointerMove={onLayerMove}
            onPointerUp={onLayerUp}
          >
            {/* Clickable existing text lines for Edit text mode */}
            {mode === 'edit-text' && editableLines.map((line) => {
              const isSelected = selectedLineId === line.id;
              return (
                <button
                  key={line.id}
                  type="button"
                  className={`editable-line ${isSelected ? 'selected' : ''}`}
                  aria-label={`Edit text: ${line.text}`}
                  aria-pressed={isSelected}
                  style={{
                    left: `${line.rect.x * 100}%`,
                    top: `${line.rect.y * 100}%`,
                    width: `${line.rect.w * 100}%`,
                    height: `${line.rect.h * 100}%`,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    const sampled = sampleCanvasColors(canvasRef.current, line.rect);
                    onSelectTextLine?.({ ...line, ...sampled });
                  }}
                >
                  {isSelected && editLinePreview && (
                    <span className="edit-line-preview" style={{
                      background: editLinePreview.bgColor,
                      color: editLinePreview.color,
                      fontFamily: editLinePreview.cssFont,
                      fontWeight: editLinePreview.bold ? 700 : 400,
                      fontStyle: editLinePreview.italic ? 'italic' : 'normal',
                      fontSize: `${Math.max(9, Math.round(editLinePreview.size * (pageViewport?.scale || 1)))}px`,
                    }}>
                      {editLinePreview.text || '\u00A0'}
                    </span>
                  )}
                </button>
              );
            })}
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

            {mode === 'rect' && rect && !drag && (
              <div
                className={`selected-rect markup-${markupStyle}`}
                style={{
                  left: `${rect.x * 100}%`,
                  top: `${rect.y * 100}%`,
                  width: `${rect.w * 100}%`,
                  height: `${rect.h * 100}%`,
                  borderColor: drawColor,
                  background: markupStyle === 'highlight' ? `${drawColor}55` : 'transparent',
                }}
              >
                {markupStyle === 'underline' && <span className="markup-line underline" style={{ background: drawColor }} />}
                {markupStyle === 'strikeout' && <span className="markup-line strikeout" style={{ background: drawColor }} />}
              </div>
            )}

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
