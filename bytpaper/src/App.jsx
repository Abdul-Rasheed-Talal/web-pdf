import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { TOOLS, TOOL_CATEGORIES, toolById, toolsByCategory } from './lib/tools.js';
import { recentsStore, RECENT_LIMITS } from './lib/recents.js';
import { autosaveStore } from './lib/autosave.js';
import { ops, download, baseName, fmtSize } from './lib/uiUtils.jsx';
import { BrandMark, ToolIcon } from './components/Icons.jsx';

const Viewer = lazy(() => import('./components/Viewer.jsx'));
const PageGrid = lazy(() => import('./components/PageGrid.jsx'));
const CommandPalette = lazy(() => import('./components/CommandPalette.jsx'));
const EditPanels = lazy(() => import('./components/panels/EditPanels.jsx'));
const PagePanels = lazy(() => import('./components/panels/PagePanels.jsx'));
const FormSignPanels = lazy(() => import('./components/panels/FormSignPanels.jsx'));
const SecurityExportPanels = lazy(() => import('./components/panels/SecurityExportPanels.jsx'));

const MAX_BYTES = 100 * 1024 * 1024;
const WARN_BYTES = 50 * 1024 * 1024;
const MAX_HISTORY = 25;
const MAX_HISTORY_BYTES = 180 * 1024 * 1024; // Keeps RAM bounded on 50-100 MB PDFs

function pushHistory(stack, item) {
  const next = [...stack.slice(-(MAX_HISTORY - 1)), item];
  let total = next.reduce((sum, s) => sum + (s?.bytes?.length || 0), 0);
  while (next.length > 2 && total > MAX_HISTORY_BYTES) {
    total -= next.shift()?.bytes?.length || 0;
  }
  return next;
}

export default function App() {
  const initialTool = new URLSearchParams(location.search).get('tool');
  const [tool, setTool] = useState(toolById(initialTool) ? initialTool : 'edit-text');
  const [doc, setDoc] = useState(null); // { bytes, name }
  const [page, setPage] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState(1.15);
  const [fitMode, setFitMode] = useState('width'); // 'width' | 'page' | 'manual'
  const [resolvedZoom, setResolvedZoom] = useState(1);
  const [viewMode, setViewMode] = useState('canvas'); // 'canvas' | 'grid'
  const [showThumbs, setShowThumbs] = useState(true);
  const [railCollapsed, setRailCollapsed] = useState(() => (
    typeof window !== 'undefined' && window.innerWidth >= 768 && window.innerWidth < 960
  ));
  const [toolFilter, setToolFilter] = useState('');

  // Mobile / tablet drawers: null | 'tools' | 'options' | 'pages'
  const [sheet, setSheet] = useState(null);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [editCount, setEditCount] = useState(0);
  const [autoSaveState, setAutoSaveState] = useState({ status: 'idle', savedAt: null, note: '' });
  const [toast, setToast] = useState(null); // { id, msg, canUndo }
  const toastTimerRef = useRef(null);

  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);

  // Interactive canvas state shared across tools
  const [box, setBox] = useState({ x: 0.12, y: 0.14, w: 0.36, h: 0.1 });
  const [cropRect, setCropRect] = useState({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  const [rect, setRect] = useState(null);
  const [strokes, setStrokes] = useState([]);
  const [drawColor, setDrawColor] = useState('#65A30D');
  const [drawWidth, setDrawWidth] = useState(2);
  const [annotateMode, setAnnotateMode] = useState('rect');
  const [markupStyle, setMarkupStyle] = useState('highlight');
  const [redactionsByPage, setRedactionsByPage] = useState({});
  const [livePreview, setLivePreview] = useState(null);
  const [pageOverlay, setPageOverlay] = useState(null);
  const [selectedLine, setSelectedLine] = useState(null);
  const [detectedLineCount, setDetectedLineCount] = useState(0);
  const [editLinePreview, setEditLinePreview] = useState(null);
  const [extraFiles, setExtraFiles] = useState([]);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchProgress, setSearchProgress] = useState('');
  const searchCancelRef = useRef(false);

  // Opt-in local recents
  const [remember, setRemember] = useState(() => {
    try { return localStorage.getItem('bytpaper-remember-recents') === '1'; } catch { return false; }
  });
  const [recents, setRecents] = useState([]);
  const rememberRef = useRef(remember);
  const toolRef = useRef(tool);
  toolRef.current = tool;

  const apiRef = useRef(null);
  const fileInputRef = useRef(null);
  const extraInputRef = useRef(null);
  const unlockedForRef = useRef(null);
  const sheetTriggerRef = useRef(null);

  useEffect(() => {
    if (!remember) return;
    recentsStore()?.list().then(setRecents).catch(() => setRecents([]));
  }, [remember]);

  useEffect(() => {
    setSelectedLine(null);
    setEditLinePreview(null);
  }, [page]);

  // Restore any locally auto-saved draft on page reload so work is never lost.
  useEffect(() => {
    let live = true;
    const store = autosaveStore();
    if (!store) return undefined;
    store.load().then((draft) => {
      if (!live || !draft?.bytes?.length) return;
      setDoc({ bytes: draft.bytes, name: draft.name });
      if (toolById(draft.tool) && !new URLSearchParams(location.search).get('tool')) {
        setTool(draft.tool);
      }
      setPage(draft.page || 0);
      setEditCount(draft.editCount || 0);
      setAutoSaveState({ status: 'saved', savedAt: draft.savedAt, note: '' });
      const timeStr = new Date(draft.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setNotice(`Restored auto-saved draft "${draft.name}" from ${timeStr} (stored on this device only). Close the document to clear it.`);
    }).catch(() => { /* IndexedDB blocked in private mode */ });
    return () => { live = false; };
  }, []);

  // Automatically save the active working PDF locally as soon as it changes.
  useEffect(() => {
    let cancelled = false;
    const store = autosaveStore();
    if (!doc?.bytes || !store) {
      setAutoSaveState({ status: 'idle', savedAt: null, note: '' });
      return undefined;
    }
    setAutoSaveState((prev) => ({ ...prev, status: 'saving' }));
    store.save({
      bytes: doc.bytes,
      name: doc.name,
      tool: toolRef.current,
      page,
      editCount,
    }).then((res) => {
      if (cancelled) return;
      if (res.saved) {
        setAutoSaveState({ status: 'saved', savedAt: res.savedAt, note: '' });
      } else {
        setAutoSaveState({ status: 'skipped', savedAt: null, note: res.reason });
      }
    }).catch(() => {
      if (!cancelled) {
        setAutoSaveState({ status: 'skipped', savedAt: null, note: 'Browser storage unavailable; use Save PDF.' });
      }
    });
    return () => { cancelled = true; };
  }, [doc, page, editCount]);

  const showToast = useCallback((msg, canUndo = false) => {
    clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), msg, canUndo });
    toastTimerRef.current = setTimeout(() => setToast(null), 5000);
  }, []);

  const fail = useCallback((e) => { setError(e?.message || String(e)); setNotice(''); }, []);
  const succeed = useCallback((msg, canUndo = false) => {
    setNotice(msg);
    setError('');
    showToast(msg, canUndo);
  }, [showToast]);

  const openSheet = (name, triggerEl) => {
    sheetTriggerRef.current = triggerEl || document.activeElement;
    setSheet((cur) => (cur === name ? null : name));
  };
  const closeSheet = useCallback(() => {
    setSheet(null);
    setTimeout(() => sheetTriggerRef.current?.focus?.(), 20);
  }, []);

  const selectTool = useCallback((id) => {
    setTool(id);
    setError('');
    setRect(null);
    setSelectedLine(null);
    setEditLinePreview(null);
    if (id === 'organize' && doc) setViewMode('grid');
    else if (viewMode === 'grid' && id !== 'organize') setViewMode('canvas');
    if (id === 'sign') setBox({ x: 0.56, y: 0.74, w: 0.3, h: 0.1 });
    else if (id === 'insert-image') setBox({ x: 0.58, y: 0.1, w: 0.3, h: 0.1 });
    else if (id === 'add-text') setBox({ x: 0.12, y: 0.14, w: 0.42, h: 0.1 });
    else if (id === 'shapes') setBox({ x: 0.15, y: 0.2, w: 0.32, h: 0.14 });
    history.replaceState(null, '', `/app/?tool=${id}`);
  }, [doc, viewMode]);

  const toggleRemember = async (on) => {
    setRemember(on);
    rememberRef.current = on;
    try { localStorage.setItem('bytpaper-remember-recents', on ? '1' : '0'); } catch { /* private mode */ }
    if (!on) {
      try { await recentsStore()?.clear(); } catch { /* already cleared */ }
      setRecents([]);
      succeed('Recent files turned off and stored copies deleted from this browser.');
    } else {
      succeed('Recent files enabled: opened originals are stored only in this browser. Never uploaded.');
    }
  };

  const replaceDoc = useCallback((bytes, name, msg, { nextPage } = {}) => {
    setDoc((prev) => {
      if (prev) setUndoStack((s) => pushHistory(s, prev));
      return { bytes, name };
    });
    setRedoStack([]);
    setEditCount((c) => c + 1);
    if (typeof nextPage === 'number') setPage(Math.max(0, nextPage));
    setRect(null);
    setStrokes([]);
    setSelectedLine(null);
    setEditLinePreview(null);
    if (window.innerWidth < 1120) setSheet(null);
    if (msg) succeed(msg, true);
  }, [succeed]);

  const undo = useCallback(() => {
    if (!undoStack.length || !doc || busy) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => pushHistory(s, doc));
    setEditCount((c) => Math.max(0, c - 1));
    setDoc(prev);
    succeed('Undone.');
  }, [undoStack, doc, busy, succeed]);

  const redo = useCallback(() => {
    if (!redoStack.length || !doc || busy) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => pushHistory(s, doc));
    setEditCount((c) => c + 1);
    setDoc(next);
    succeed('Redone.');
  }, [redoStack, doc, busy, succeed]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y, Escape).
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
        return;
      }
      if (e.key === 'Escape') {
        if (cmdOpen) { setCmdOpen(false); return; }
        if (sheet) { closeSheet(); return; }
      }
      if (mod && !inField && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && !inField && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cmdOpen, sheet, closeSheet, undo, redo]);

  const openBytes = useCallback((bytes, name, { remember: keep = true } = {}) => {
    if (bytes.length > MAX_BYTES) {
      fail(new Error(`That file is ${fmtSize(bytes.length)}. The on-device limit is 100 MB so your browser stays responsive.`));
      return;
    }
    const head = String.fromCharCode(...bytes.slice(0, 5));
    if (head !== '%PDF-') {
      fail(new Error('That file is not a PDF. Choose a file that starts with the PDF header (%PDF-).'));
      return;
    }
    setDoc({ bytes, name });
    setPage(0);
    setEditCount(0);
    setUndoStack([]);
    setRedoStack([]);
    setRedactionsByPage({});
    setStrokes([]);
    setRect(null);
    setSearchHits(null);
    setPassword('');
    setNeedsPassword(false);
    unlockedForRef.current = null;
    setError('');
    setNotice(bytes.length > WARN_BYTES
      ? `Large file (${fmtSize(bytes.length)}). Processed locally on this device; heavy operations may take longer on phones.`
      : `Opened ${name} on this device only. Files are never uploaded.`);
    if (keep && rememberRef.current) {
      recentsStore()?.save({ name, bytes, tool: toolRef.current })
        .then((r) => { if (r?.list) setRecents(r.list); })
        .catch(() => { /* storage blocked: editing still works */ });
    }
  }, [fail]);

  const onPickFiles = async (fileList, { extra = false } = {}) => {
    const files = [...fileList];
    if (!files.length) return;
    try {
      if (extra) {
        const loaded = [];
        for (const f of files) {
          loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), type: f.type });
        }
        setExtraFiles((prev) => [...prev, ...loaded]);
        succeed(`${loaded.length} file(s) added locally.`);
      } else {
        const f = files[0];
        openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
      }
    } catch (e) { fail(e); }
  };

  const makeBlank = async () => {
    setBusy(true);
    try {
      const { createBlankPdf } = await ops();
      const bytes = await createBlankPdf({ pageCount: 1, preset: 'a4' });
      openBytes(bytes, 'untitled.pdf', { remember: false });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const makeSample = async () => {
    setBusy(true);
    try {
      const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
      const d = await PDFDocument.create();
      const font = await d.embedFont(StandardFonts.Helvetica);
      const bold = await d.embedFont(StandardFonts.HelveticaBold);
      for (let i = 1; i <= 3; i++) {
        const p = d.addPage([595, 842]);
        p.drawText(`Bytpaper sample, page ${i}`, { x: 56, y: 770, size: 22, font: bold });
        p.drawText('Generated entirely on your device. No file was uploaded.', { x: 56, y: 735, size: 12, font });
        p.drawText('Try adding text, redacting a line, cropping, signing, or protecting this PDF.', { x: 56, y: 715, size: 12, font });
        p.drawRectangle({ x: 56, y: 640, width: 220, height: 44, color: rgb(0.64, 0.9, 0.21) });
        p.drawText('Signal Ink lime block', { x: 68, y: 656, size: 12, font: bold, color: rgb(0.04, 0.04, 0.04) });
      }
      const form = d.getForm();
      const field = form.createTextField('sample_name');
      field.addToPage(d.getPage(0), { x: 56, y: 560, width: 260, height: 26 });
      const check = form.createCheckBox('sample_agree');
      check.addToPage(d.getPage(0), { x: 56, y: 520, width: 18, height: 18 });
      d.getPage(0).drawText('Sample AcroForm: name field above, checkbox below.', { x: 56, y: 595, size: 11, font });
      openBytes(await d.save(), 'bytpaper-sample.pdf', { remember: false });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const onViewerInfo = useCallback(async ({ pageCount: pc }) => {
    setPageCount(pc);
    setPage((cur) => Math.min(cur, Math.max(0, pc - 1)));
    if (password && doc && unlockedForRef.current !== doc.bytes) {
      unlockedForRef.current = doc.bytes;
      try {
        const { unlockPdf } = await import('./lib/qpdf.js');
        const unlocked = await unlockPdf(doc.bytes, password);
        setDoc({ bytes: unlocked, name: doc.name });
        setNeedsPassword(false);
        succeed('Password accepted. Working on an unlocked copy on this device.');
      } catch { /* viewer already reported wrong password */ }
    }
  }, [password, doc, succeed]);

  const onViewerError = useCallback(({ code, message }) => {
    if (code === 'encrypted' || code === 'wrong-password') setNeedsPassword(true);
    setError(code === 'encrypted'
      ? 'This PDF is password-protected. Enter its password below to open an unlocked working copy.'
      : message);
  }, []);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const runSearch = async () => {
    if (!searchQuery.trim() || !apiRef.current) { setSearchHits(null); return; }
    searchCancelRef.current = false;
    setSearchProgress('Searching...');
    try {
      const texts = await apiRef.current.extractText(
        (done, total) => setSearchProgress(`Searching ${done}/${total}...`),
        () => searchCancelRef.current
      );
      setSearchProgress('');
      if (searchCancelRef.current) return;
      const q = searchQuery.trim().toLowerCase();
      const hits = texts
        .map((t, i) => ({ page: i, count: t.toLowerCase().split(q).length - 1 }))
        .filter((h) => h.count > 0);
      setSearchHits(hits);
      if (hits.length) {
        setPage(hits[0].page);
        succeed(`Found "${searchQuery}" on ${hits.length} page(s).`);
      } else {
        succeed('No matches in extractable text. Scanned pages have no text layer to search.');
      }
    } catch (e) { setSearchProgress(''); fail(e); }
  };

  // Determine canvas interaction mode from active tool.
  const canvasMode = (
    tool === 'edit-text'
      ? 'edit-text'
      : tool === 'add-text' || tool === 'sign' || tool === 'insert-image' || tool === 'shapes'
        ? 'box'
        : tool === 'crop'
          ? 'crop'
          : tool === 'redact'
            ? 'rect'
            : tool === 'annotate'
              ? annotateMode
              : 'view'
  );

  const handleSelectTextLine = useCallback((line) => {
    setSelectedLine(line);
    // On tablet/mobile where inspector is a drawer, open Options right away so the user can type immediately.
    if (window.innerWidth < 1120) setSheet('options');
  }, []);

  const handleRectSelect = (r) => {
    if (tool === 'redact') {
      setRedactionsByPage((prev) => ({
        ...prev,
        [page]: [...(prev[page] || []), r],
      }));
    } else {
      setRect(r);
    }
  };

  const removeRedaction = (pIdx, idx) => {
    setRedactionsByPage((prev) => ({
      ...prev,
      [pIdx]: (prev[pIdx] || []).filter((_, i) => i !== idx),
    }));
  };

  const current = toolById(tool) || TOOLS[0];

  const panelProps = {
    tool, doc, page, pageCount, box, cropRect, onCropChange: setCropRect,
    rect, strokes, clearStrokes: () => setStrokes([]),
    drawColor, setDrawColor, drawWidth, setDrawWidth,
    annotateMode, setAnnotateMode, markupStyle, setMarkupStyle,
    redactionsByPage, clearRedactions: () => setRedactionsByPage({}), removeRedaction,
    selectedLine, clearSelectedLine: () => { setSelectedLine(null); setEditLinePreview(null); },
    detectedLineCount, setEditLinePreview,
    setLivePreview, setPageOverlay, viewMode, setViewMode,
    extraFiles, setExtraFiles, addExtra: () => extraInputRef.current?.click(),
    replaceDoc, run, busy, fail, succeed, apiRef,
    openBytes: (b, n) => openBytes(b, n, { remember: false }),
  };

  const renderPanelContent = () => (
    <Suspense fallback={<p className="mono">Loading tool controls...</p>}>
      {current.category === 'edit' && <EditPanels {...panelProps} />}
      {current.category === 'pages' && <PagePanels {...panelProps} />}
      {current.category === 'sign' && <FormSignPanels {...panelProps} />}
      {current.category === 'security' && <SecurityExportPanels {...panelProps} />}
    </Suspense>
  );

  const quickActions = [
    { id: 'open', label: 'Open PDF file', sub: 'Choose a PDF from your device', icon: 'upload', run: () => fileInputRef.current?.click() },
    { id: 'blank', label: 'Create new blank PDF', sub: 'Start from an empty A4 page', icon: 'plus', run: makeBlank },
    { id: 'sample', label: 'Load sample PDF', sub: '3-page test PDF with form fields', icon: 'page', run: makeSample },
    ...(doc ? [
      { id: 'download', label: 'Download current PDF', sub: doc.name, icon: 'download', run: () => download(doc.bytes, doc.name) },
      { id: 'grid', label: viewMode === 'grid' ? 'Switch to single-page view' : 'Switch to visual page grid', sub: 'Organize and inspect all pages', icon: 'grid', run: () => setViewMode((m) => (m === 'grid' ? 'canvas' : 'grid')) },
      { id: 'undo', label: 'Undo last edit', sub: `${undoStack.length} step(s) in history`, icon: 'undo', run: undo },
      { id: 'redo', label: 'Redo edit', sub: `${redoStack.length} step(s) available`, icon: 'redo', run: redo },
    ] : []),
  ];

  const renderToolNav = (inSheet = false) => {
    const q = inSheet ? toolFilter.trim().toLowerCase() : '';
    return (
      <div className="tool-groups">
        {inSheet && (
          <label className="field" style={{ marginTop: 0 }}>
            <span className="sr-only">Filter PDF tools</span>
            <input
              type="search"
              value={toolFilter}
              onChange={(e) => setToolFilter(e.target.value)}
              placeholder="Filter tools (e.g. redact, sign, crop)..."
            />
          </label>
        )}
        {TOOL_CATEGORIES.map((cat) => {
          const list = toolsByCategory(cat.id).filter(
            (t) => !q || `${t.name} ${t.shortDesc || ''}`.toLowerCase().includes(q)
          );
          if (!list.length) return null;
          return (
            <div key={cat.id} className="tool-group">
              {(!railCollapsed || inSheet) && <h3 className="tool-group-label">{cat.label}</h3>}
              {list.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="tool-btn"
                  title={railCollapsed && !inSheet ? t.name : undefined}
                  aria-label={t.name}
                  aria-current={tool === t.id ? 'true' : undefined}
                  onClick={() => {
                    selectTool(t.id);
                    if (inSheet) { setToolFilter(''); closeSheet(); }
                  }}
                >
                  <ToolIcon name={t.id} size={18} />
                  {(!railCollapsed || inSheet) && <span className="tool-btn-label">{t.name}</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="app-shell">
      <a href="#main-stage" className="skip-link">Skip to editor canvas</a>

      <header className="topbar">
        <div className="brand-lockup">
          <a className="wordmark" href="/" aria-label="Bytpaper home">
            <BrandMark size={26} />
            <span>bytpaper<span className="dot">.</span></span>
          </a>
          <span className="byline">by bytellia</span>
        </div>

        <span className="privacy-badge" title="All PDF processing stays inside your browser">
          <span className="signal-dot" aria-hidden="true" />
          <span className="privacy-text">On-device: never uploaded</span>
        </span>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn small cmd-trigger"
            onClick={() => setCmdOpen(true)}
            aria-label="Find a tool (Ctrl+K)"
          >
            <ToolIcon name="search" size={16} />
            <span className="hide-xs">Find tool</span>
            <kbd className="kbd hide-sm">Ctrl+K</kbd>
          </button>

          {doc && (
            <button
              type="button"
              className="btn signal small top-save"
              onClick={() => { download(doc.bytes, doc.name); setEditCount(0); succeed(`Downloaded ${doc.name}.`); }}
              aria-label="Download edited PDF"
            >
              <ToolIcon name="download" size={16} />
              <span>{editCount > 0 ? `Save PDF (${editCount})` : 'Save PDF'}</span>
            </button>
          )}
          <ThemeToggle />
        </div>
      </header>

      <div className={`workspace ${railCollapsed ? 'rail-collapsed' : ''}`}>
        <aside className="tools-rail" aria-label="PDF tools">
          <div className="rail-head">
            {!railCollapsed && <h2>Tools</h2>}
            <button
              type="button"
              className="icon-btn"
              aria-expanded={!railCollapsed}
              aria-label={railCollapsed ? 'Expand tool sidebar' : 'Collapse tool sidebar'}
              onClick={() => setRailCollapsed((c) => !c)}
            >
              <ToolIcon name={railCollapsed ? 'chevron-right' : 'chevron-left'} size={16} />
            </button>
          </div>
          {renderToolNav(false)}
        </aside>

        <main id="main-stage" className="stage">
          {error && (
            <div className="alert error" role="alert">
              <div><strong>Action needed</strong> {error}</div>
              <button type="button" className="icon-btn" aria-label="Dismiss error" onClick={() => setError('')}>
                <ToolIcon name="close" size={16} />
              </button>
            </div>
          )}
          {notice && !error && (
            <div className="alert" role="status">
              <div>{notice}</div>
              <button type="button" className="icon-btn" aria-label="Dismiss status" onClick={() => setNotice('')}>
                <ToolIcon name="close" size={16} />
              </button>
            </div>
          )}

          {!doc ? (
            <div className="empty-wrap">
              <div
                className={`dropzone ${dragging ? 'dragging' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); onPickFiles(e.dataTransfer.files); }}
              >
                <p className="mono drop-kicker">{current.name}</p>
                <h1>{current.verb}</h1>
                <p className="drop-lead">{current.intro}</p>
                <div className="drop-actions">
                  <button type="button" className="btn signal" onClick={() => fileInputRef.current?.click()}>
                    <ToolIcon name="upload" size={17} /> Choose a PDF
                  </button>
                  <button type="button" className="btn primary" onClick={makeBlank} disabled={busy}>
                    <ToolIcon name="plus" size={17} /> New blank PDF
                  </button>
                  <button type="button" className="btn" onClick={makeSample} disabled={busy}>
                    Try sample PDF
                  </button>
                </div>
                <p className="mono drop-meta">
                  Drop a PDF here | 100% in your browser | No watermark | Up to 100 MB / 500 pages
                </p>
              </div>

              <RecentsPanel
                recents={recents}
                remember={remember}
                busy={busy}
                onToggle={toggleRemember}
                onOpen={(item) => run(async () => {
                  const store = recentsStore();
                  const bytes = store && await store.getBytes(item.id);
                  if (!bytes) {
                    setRecents(await store.remove(item.id));
                    throw new Error('That recent file is no longer in browser storage and was removed.');
                  }
                  openBytes(bytes, item.name, { remember: false });
                  const r = await store.save({ name: item.name, bytes, tool: toolRef.current });
                  if (r?.list) setRecents(r.list);
                })}
                onRemove={(item) => run(async () => setRecents(await recentsStore().remove(item.id)))}
                onClear={() => run(async () => { await recentsStore()?.clear(); setRecents([]); succeed('Recent files cleared.'); })}
              />
            </div>
          ) : (
            <div className="editor-canvas-shell">
              {/* Unified document toolbar */}
              <div className="doc-toolbar" role="toolbar" aria-label="Document controls">
                <div className="doc-meta-block">
                  <span className="doc-name" title={doc.name}>{doc.name}</span>
                  <span className="mono doc-stats">
                    {fmtSize(doc.bytes.length)} | {pageCount || '...'}p
                    {editCount > 0 && <span className="edit-pill"> | {editCount} edit{editCount > 1 ? 's' : ''}</span>}
                    {autoSaveState.status === 'saving' && <span className="autosave-pill"> | Saving...</span>}
                    {autoSaveState.status === 'saved' && (
                      <span
                        className="autosave-pill saved"
                        title={autoSaveState.savedAt ? `Auto-saved locally at ${new Date(autoSaveState.savedAt).toLocaleTimeString()}` : 'Auto-saved in this browser'}
                      >
                        {' '}| Auto-saved
                      </span>
                    )}
                    {autoSaveState.status === 'skipped' && (
                      <span className="autosave-pill" title={autoSaveState.note}> | Download to save</span>
                    )}
                  </span>
                </div>

                <div className="toolbar-group">
                  <button type="button" className="icon-btn" disabled={!undoStack.length || busy} onClick={undo} aria-label="Undo (Ctrl+Z)" title="Undo">
                    <ToolIcon name="undo" size={16} />
                  </button>
                  <button type="button" className="icon-btn" disabled={!redoStack.length || busy} onClick={redo} aria-label="Redo (Ctrl+Y)" title="Redo">
                    <ToolIcon name="redo" size={16} />
                  </button>
                </div>

                <div className="toolbar-group">
                  <button
                    type="button"
                    className={`btn small ${viewMode === 'canvas' ? 'primary' : ''}`}
                    aria-pressed={viewMode === 'canvas'}
                    onClick={() => setViewMode('canvas')}
                  >
                    <ToolIcon name="page" size={15} /> <span className="hide-sm">Page</span>
                  </button>
                  <button
                    type="button"
                    className={`btn small ${viewMode === 'grid' ? 'primary' : ''}`}
                    aria-pressed={viewMode === 'grid'}
                    onClick={() => setViewMode('grid')}
                  >
                    <ToolIcon name="grid" size={15} /> <span className="hide-sm">Grid</span>
                  </button>
                </div>

                {viewMode === 'canvas' && (
                  <>
                    <div className="toolbar-group">
                      <button type="button" className="icon-btn" disabled={page <= 0} onClick={() => setPage(page - 1)} aria-label="Previous page">
                        <ToolIcon name="chevron-left" size={16} />
                      </button>
                      <label className="page-jump">
                        <span className="sr-only">Current page</span>
                        <input
                          type="number"
                          min="1"
                          max={pageCount || 1}
                          value={page + 1}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (v >= 1 && v <= pageCount) setPage(v - 1);
                          }}
                        />
                        <span className="mono">/{pageCount || '...'}</span>
                      </label>
                      <button type="button" className="icon-btn" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)} aria-label="Next page">
                        <ToolIcon name="chevron-right" size={16} />
                      </button>
                    </div>

                    <div className="toolbar-group hide-xs">
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Zoom out"
                        onClick={() => { setFitMode('manual'); setZoom(Math.max(0.4, +(resolvedZoom - 0.2).toFixed(2))); }}
                      >
                        <ToolIcon name="minus" size={15} />
                      </button>
                      <button
                        type="button"
                        className="btn small zoom-pill"
                        onClick={() => setFitMode((m) => (m === 'width' ? 'page' : 'width'))}
                        title="Toggle Fit Width / Fit Page"
                      >
                        <span className="mono">{Math.round(resolvedZoom * 100)}%</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Zoom in"
                        onClick={() => { setFitMode('manual'); setZoom(Math.min(3, +(resolvedZoom + 0.2).toFixed(2))); }}
                      >
                        <ToolIcon name="plus" size={15} />
                      </button>
                    </div>
                  </>
                )}

                <div className="toolbar-group toolbar-end">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-expanded={searchOpen}
                    aria-label="Search text in PDF"
                    onClick={() => setSearchOpen((o) => !o)}
                  >
                    <ToolIcon name="search" size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn small tablet-options-btn"
                    aria-expanded={sheet === 'options'}
                    onClick={(e) => openSheet('options', e.currentTarget)}
                  >
                    <ToolIcon name="sliders" size={15} /> Options
                  </button>
                  <button
                    type="button"
                    className="btn small hide-sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="icon-btn hide-sm"
                    aria-label="Close document"
                    title="Close document and clear local auto-save"
                    onClick={() => {
                      autosaveStore()?.clear().catch(() => {});
                      setDoc(null);
                      setPageCount(0);
                      setEditCount(0);
                      setExtraFiles([]);
                      setViewMode('canvas');
                      setAutoSaveState({ status: 'idle', savedAt: null, note: '' });
                      succeed(remember ? 'Document closed and auto-saved draft cleared. Opened originals stay in local recents until cleared.' : 'Document closed and auto-saved draft cleared from this browser.');
                    }}
                  >
                    <ToolIcon name="close" size={16} />
                  </button>
                </div>
              </div>

              {searchOpen && (
                <div className="search-bar">
                  <label htmlFor="doc-search" className="sr-only">Search text in document</label>
                  <input
                    id="doc-search"
                    type="search"
                    value={searchQuery}
                    placeholder="Find text across all pages..."
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
                  />
                  <button type="button" className="btn small primary" onClick={runSearch} disabled={!!searchProgress}>
                    {searchProgress || 'Search'}
                  </button>
                  {searchProgress && (
                    <button type="button" className="btn small" onClick={() => { searchCancelRef.current = true; setSearchProgress(''); }}>
                      Cancel
                    </button>
                  )}
                  {searchHits && searchHits.length > 0 && (
                    <div className="search-chips">
                      {searchHits.slice(0, 10).map((h) => (
                        <button
                          key={h.page}
                          type="button"
                          className={`btn small ${page === h.page ? 'signal' : ''}`}
                          onClick={() => { setViewMode('canvas'); setPage(h.page); }}
                        >
                          p{h.page + 1} ({h.count})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {needsPassword && (
                <form className="alert password-prompt" onSubmit={(e) => { e.preventDefault(); setNeedsPassword(false); setError(''); }}>
                  <div>
                    <strong>This PDF is password-protected</strong>
                    <label className="field"><span>Document password</span>
                      <input type="password" autoComplete="off" value={password}
                        onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" />
                    </label>
                    <button type="submit" className="btn primary block" disabled={!password}>Unlock working copy</button>
                  </div>
                </form>
              )}

              {viewMode === 'grid' ? (
                <Suspense fallback={<div className="viewer-loading">Loading page grid...</div>}>
                  <PageGrid
                    doc={doc}
                    pageCount={pageCount}
                    activePage={page}
                    busy={busy}
                    onPageCount={setPageCount}
                    onJumpToPage={(idx) => { setPage(idx); setViewMode('canvas'); }}
                    onApplyOrder={(order, rotations) => run(async () => {
                      const { organizePages } = await ops();
                      const out = await organizePages(doc.bytes, order, rotations);
                      replaceDoc(out, `${baseName(doc.name)}-organized.pdf`, `Updated document to ${order.length} page(s).`);
                    })}
                    onInsertBlank={(afterIdx) => run(async () => {
                      const { insertBlankPage } = await ops();
                      replaceDoc(await insertBlankPage(doc.bytes, { afterIndex: afterIdx }), doc.name,
                        `Inserted blank page after page ${afterIdx + 1}.`);
                    })}
                    onInsertPdf={(extraBytes, afterIdx) => run(async () => {
                      const { insertPdfAt } = await ops();
                      replaceDoc(await insertPdfAt(doc.bytes, extraBytes, afterIdx), doc.name,
                        `Inserted PDF after page ${afterIdx + 1}.`);
                    })}
                    onExtractSelected={(indices) => run(async () => {
                      const { extractPages } = await ops();
                      const out = await extractPages(doc.bytes, indices);
                      download(out, `${baseName(doc.name)}-extracted.pdf`);
                      succeed(`Extracted ${indices.length} page(s).`);
                    })}
                    onReverseAll={() => run(async () => {
                      const { reversePages } = await ops();
                      replaceDoc(await reversePages(doc.bytes), `${baseName(doc.name)}-reversed.pdf`, 'Reversed all pages.');
                    })}
                  />
                </Suspense>
              ) : (
                <>
                  <Suspense fallback={<div className="viewer-loading">Loading PDF viewer...</div>}>
                    <Viewer
                      bytes={doc.bytes}
                      password={password}
                      page={page}
                      onPageChange={setPage}
                      zoom={zoom}
                      fitMode={fitMode}
                      onResolvedZoom={setResolvedZoom}
                      mode={canvasMode}
                      box={box}
                      onBoxChange={setBox}
                      cropRect={cropRect}
                      onCropChange={setCropRect}
                      rect={rect}
                      onRect={handleRectSelect}
                      stagedRects={tool === 'redact' ? (redactionsByPage[page] || []) : []}
                      onRemoveStagedRect={tool === 'redact' ? (idx) => removeRedaction(page, idx) : undefined}
                      strokes={strokes}
                      onDraw={(pts) => setStrokes((s) => [...s, pts])}
                      drawColor={drawColor}
                      drawWidth={drawWidth}
                      markupStyle={markupStyle}
                      selectedLineId={selectedLine?.id ?? null}
                      onSelectTextLine={handleSelectTextLine}
                      onLinesDetected={setDetectedLineCount}
                      editLinePreview={editLinePreview}
                      livePreview={livePreview}
                      pageOverlay={pageOverlay}
                      searchQuery={searchQuery}
                      showThumbs={showThumbs}
                      onInfo={onViewerInfo}
                      onError={onViewerError}
                      apiRef={apiRef}
                    />
                  </Suspense>
                  <div className="canvas-hint-bar">
                    <span className="mono">
                      {canvasMode === 'edit-text' && 'Click or tap any outlined text line on the page to edit or delete it.'}
                      {canvasMode === 'box' && 'Drag or resize the live box on the page, or tap anywhere to reposition.'}
                      {canvasMode === 'crop' && 'Drag the crop corners directly on the page to set margins.'}
                      {canvasMode === 'rect' && (tool === 'redact' ? 'Drag over sensitive areas to mark them for permanent redaction.' : 'Drag over text on the page to select an area.')}
                      {canvasMode === 'draw' && 'Draw directly on the page with mouse, stylus, or finger.'}
                      {canvasMode === 'view' && 'Select text directly on the page, or pick a tool to edit.'}
                    </span>
                    <button
                      type="button"
                      className="btn small hide-md"
                      onClick={() => setShowThumbs((s) => !s)}
                    >
                      {showThumbs ? 'Hide thumbnails' : 'Show thumbnails'}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            aria-label="Choose a PDF file"
            onChange={(e) => { onPickFiles(e.target.files); e.target.value = ''; }}
          />
          <input
            ref={extraInputRef}
            type="file"
            multiple
            className="sr-only"
            accept={tool === 'images-to-pdf' ? 'image/png,image/jpeg' : 'application/pdf,.pdf'}
            aria-label="Add more files"
            onChange={(e) => { onPickFiles(e.target.files, { extra: true }); e.target.value = ''; }}
          />
        </main>

        {/* Desktop docked right inspector */}
        <aside className="inspector" aria-label={`${current.name} options`}>
          <div className="inspector-head">
            <ToolIcon name={current.id} size={18} />
            <h2>{current.name}</h2>
          </div>
          <p className="inspector-intro">{current.intro}</p>
          {current.note && <p className="honest">{current.note}</p>}
          {renderPanelContent()}
        </aside>
      </div>

      {/* Mobile bottom action bar (fixed, 44px+ targets, safe-area inset aware) */}
      <nav className="mobile-bar" aria-label="Mobile editor controls">
        <button
          type="button"
          className={`mobile-bar-btn ${sheet === 'tools' ? 'active' : ''}`}
          aria-expanded={sheet === 'tools'}
          onClick={(e) => openSheet('tools', e.currentTarget)}
        >
          <ToolIcon name="menu" size={18} />
          <span>Tools</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${sheet === 'options' ? 'active' : ''}`}
          aria-expanded={sheet === 'options'}
          onClick={(e) => openSheet('options', e.currentTarget)}
        >
          <ToolIcon name="sliders" size={18} />
          <span>{current.name}</span>
        </button>
        <button
          type="button"
          className={`mobile-bar-btn ${sheet === 'pages' ? 'active' : ''}`}
          disabled={!doc}
          aria-expanded={sheet === 'pages'}
          onClick={(e) => openSheet('pages', e.currentTarget)}
        >
          <ToolIcon name="grid" size={18} />
          <span>{doc ? `${page + 1}/${pageCount || 1}` : 'Pages'}</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn save-btn"
          disabled={!doc}
          onClick={() => { if (doc) { download(doc.bytes, doc.name); setEditCount(0); succeed(`Downloaded ${doc.name}.`); } }}
        >
          <ToolIcon name="download" size={18} />
          <span>{editCount > 0 ? `Save (${editCount})` : 'Save'}</span>
        </button>
      </nav>

      {toast && (
        <div className="toast-bar" role="status" aria-live="polite">
          <span className="toast-dot" aria-hidden="true" />
          <span className="toast-msg">{toast.msg}</span>
          {toast.canUndo && undoStack.length > 0 && (
            <button type="button" className="btn small toast-undo" onClick={() => { undo(); setToast(null); }}>
              Undo
            </button>
          )}
          <button type="button" className="icon-btn toast-close" aria-label="Dismiss notification" onClick={() => setToast(null)}>
            <ToolIcon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Mobile & Tablet slide-up / slide-over drawers */}
      {sheet && (
        <div className="sheet-backdrop" onClick={closeSheet} role="presentation">
          <div
            className={`sheet sheet-${sheet}`}
            role="dialog"
            aria-modal="true"
            aria-label={sheet === 'tools' ? 'Choose PDF tool' : sheet === 'pages' ? 'Jump to page' : `${current.name} options`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-header">
              <h2>
                {sheet === 'tools' && 'All PDF tools'}
                {sheet === 'options' && current.name}
                {sheet === 'pages' && `Pages (${pageCount})`}
              </h2>
              <button type="button" className="btn small" onClick={closeSheet} aria-label="Close panel">Done</button>
            </div>
            <div className="sheet-body">
              {sheet === 'tools' && renderToolNav(true)}
              {sheet === 'options' && (
                <>
                  <p className="inspector-intro">{current.intro}</p>
                  {current.note && <p className="honest">{current.note}</p>}
                  {renderPanelContent()}
                </>
              )}
              {sheet === 'pages' && doc && (
                <div className="mobile-pages-list">
                  <div className="row" style={{ marginBottom: 'var(--space-3)' }}>
                    <button type="button" className="btn small" onClick={() => { setViewMode('grid'); closeSheet(); }}>
                      Visual page grid
                    </button>
                    <button type="button" className="btn small" onClick={() => { fileInputRef.current?.click(); closeSheet(); }}>
                      Open PDF
                    </button>
                    <button type="button" className="btn small" onClick={() => {
                      autosaveStore()?.clear().catch(() => {});
                      setDoc(null);
                      setPageCount(0);
                      setEditCount(0);
                      setExtraFiles([]);
                      setViewMode('canvas');
                      setAutoSaveState({ status: 'idle', savedAt: null, note: '' });
                      closeSheet();
                      succeed('Document closed and auto-saved draft cleared.');
                    }}>
                      Close draft
                    </button>
                  </div>
                  {pageCount > 24 && (
                    <label className="field" style={{ marginBottom: 'var(--space-3)' }}>
                      <span>Jump directly to page (1 to {pageCount})</span>
                      <input
                        type="number"
                        min="1"
                        max={pageCount}
                        value={page + 1}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (v >= 1 && v <= pageCount) { setViewMode('canvas'); setPage(v - 1); }
                        }}
                      />
                    </label>
                  )}
                  <div className="page-pill-grid">
                    {Array.from({ length: Math.min(pageCount, 60) }, (_, idx) => {
                      // For large documents (>60 pages), center the pill window around the active page.
                      const start = pageCount > 60 ? Math.max(0, Math.min(pageCount - 60, page - 29)) : 0;
                      const i = start + idx;
                      return (
                        <button
                          key={i}
                          type="button"
                          className={`btn small ${page === i ? 'signal' : ''}`}
                          onClick={() => { setViewMode('canvas'); setPage(i); closeSheet(); }}
                        >
                          Page {i + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        <CommandPalette
          open={cmdOpen}
          onClose={() => setCmdOpen(false)}
          onSelectTool={selectTool}
          actions={quickActions}
        />
      </Suspense>

      <footer className="footer-note">
        <span>Bytpaper by Bytellia. Core PDF tools run locally in your browser with no upload, no account, and no watermark.</span>
        <nav aria-label="Footer">
          <a href="/">All tools</a>
          <a href="/privacy/">Privacy</a>
          <a href="/terms/">Terms</a>
          <a href="https://bytellia.com">Bytellia</a>
        </nav>
      </footer>
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || '');
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="btn small theme-toggle"
      aria-label={`Switch to ${next} theme`}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem('bytpaper-theme', next); } catch { /* private mode */ }
        setTheme(next);
      }}
    >
      <ToolIcon name={next === 'dark' ? 'moon' : 'sun'} size={16} />
      <span className="hide-xs">{next === 'dark' ? 'Dark' : 'Light'}</span>
    </button>
  );
}

function RecentsPanel({ recents, remember, busy, onToggle, onOpen, onRemove, onClear }) {
  const supported = !!recentsStore();
  return (
    <section className="recents" aria-label="Recent files on this device">
      <h2>Recent files</h2>
      {!supported ? (
        <p>This browser does not offer local storage for recents, so nothing is kept between visits.</p>
      ) : (
        <>
          <div className="check-row">
            <input
              id="remember-recents"
              type="checkbox"
              checked={remember}
              onChange={(e) => onToggle(e.target.checked)}
            />
            <label htmlFor="remember-recents">
              Remember recent files <strong>on this device only</strong> (up to {RECENT_LIMITS.maxItems} files, {Math.round(RECENT_LIMITS.maxItemBytes / 1048576)} MB each, {Math.round(RECENT_LIMITS.maxTotalBytes / 1048576)} MB total). Never uploaded or synced; turning this off deletes stored copies.
            </label>
          </div>
          {remember && !recents.length && (
            <p className="mono" style={{ marginTop: 'var(--space-3)' }}>No recent files saved yet. Open a PDF to see it here.</p>
          )}
          {recents.length > 0 && (
            <>
              <ul className="file-list">
                {recents.map((r) => (
                  <li key={r.id}>
                    <span className="fname">
                      {r.name} ({fmtSize(r.size)})
                      <span className="recent-meta">
                        {new Date(r.lastOpened).toLocaleString()}
                        {r.tool ? ` | ${toolById(r.tool)?.name || r.tool}` : ''}
                      </span>
                    </span>
                    <button type="button" className="btn small" disabled={busy} onClick={() => onOpen(r)}>Reopen</button>
                    <button type="button" aria-label={`Remove ${r.name} from recents`} onClick={() => onRemove(r)}>x</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn block" disabled={busy} onClick={onClear}>
                Clear recents (delete stored copies)
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
