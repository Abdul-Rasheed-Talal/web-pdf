import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { TOOLS, toolById } from './lib/tools.js';
import { recentsStore, RECENT_LIMITS } from './lib/recents.js';

const Viewer = lazy(() => import('./components/Viewer.jsx'));
const ops = () => import('./lib/pdfOps.js');
const MAX_BYTES = 100 * 1024 * 1024;
const WARN_BYTES = 50 * 1024 * 1024;

function download(bytes, name, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const baseName = (name) => (name || 'document.pdf').replace(/\.pdf$/i, '');
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);

export default function App() {
  const initialTool = new URLSearchParams(location.search).get('tool');
  const [tool, setTool] = useState(toolById(initialTool) ? initialTool : 'merge');
  const [doc, setDoc] = useState(null); // {bytes, name}
  const [page, setPage] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState(1.25);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [pick, setPick] = useState({ x: 0.12, y: 0.12 });
  const [rect, setRect] = useState(null);
  const [strokes, setStrokes] = useState([]);
  const [extraFiles, setExtraFiles] = useState([]); // merge / images
  const [remember, setRemember] = useState(() => {
    try { return localStorage.getItem('bytpaper-remember-recents') === '1'; } catch { return false; }
  });
  const [recents, setRecents] = useState([]);
  const rememberRef = useRef(remember);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  useEffect(() => {
    if (!remember) return;
    recentsStore()?.list().then(setRecents).catch(() => setRecents([]));
  }, [remember]);
  const toggleRemember = async (on) => {
    setRemember(on); rememberRef.current = on;
    try { localStorage.setItem('bytpaper-remember-recents', on ? '1' : '0'); } catch { /* private mode */ }
    if (!on) { // turning off deletes stored recents, not just future saves
      try { await recentsStore()?.clear(); } catch { /* already gone */ }
      setRecents([]);
      succeed('Recent files turned off and stored copies deleted from this browser.');
    } else {
      succeed('Recent files on: PDFs you open will be stored only in this browser so you can reopen them. Never uploaded.');
    }
  };
  const apiRef = useRef(null);
  const fileInputRef = useRef(null);
  const extraInputRef = useRef(null);
  const unlockedForRef = useRef(null);

  const fail = (e) => { setError(e?.message || String(e)); setNotice(''); };
  const succeed = (msg) => { setNotice(msg); setError(''); };

  const replaceDoc = useCallback((bytes, name, msg) => {
    setDoc((prev) => {
      if (prev) setUndoStack((s) => [...s.slice(-9), prev]);
      return { bytes, name };
    });
    setPage(0); setRect(null); setStrokes([]);
    if (msg) succeed(msg);
  }, []);

  const openBytes = useCallback((bytes, name, { remember: keep = true } = {}) => {
    if (bytes.length > MAX_BYTES) {
      fail(new Error(`That file is ${fmtSize(bytes.length)}. The on-device limit is 100 MB so your browser does not run out of memory.`));
      return;
    }
    const head = String.fromCharCode(...bytes.slice(0, 5));
    if (head !== '%PDF-') { fail(new Error('That file is not a PDF. Choose a file that starts with the PDF header (%PDF-).')); return; }
    setDoc({ bytes, name }); setPage(0); setUndoStack([]);
    setPassword(''); setNeedsPassword(false); unlockedForRef.current = null;
    setError('');
    setNotice(bytes.length > WARN_BYTES
      ? `Large file (${fmtSize(bytes.length)}). It stays on your device, but tools may be slow on phones.`
      : `Opened ${name} — processed on this device only, never uploaded.`);
    if (keep && rememberRef.current) {
      // Opt-in recents: store the opened original in this browser only.
      recentsStore()?.save({ name, bytes, tool: toolRef.current })
        .then((r) => { if (r?.list) setRecents(r.list); })
        .catch(() => { /* storage full/blocked: editing still works */ });
    }
  }, []);

  const onPickFiles = async (fileList, { extra = false } = {}) => {
    const files = [...fileList];
    if (!files.length) return;
    try {
      if (extra) {
        const loaded = [];
        for (const f of files) loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), type: f.type });
        setExtraFiles((prev) => [...prev, ...loaded]);
        succeed(`${loaded.length} file(s) added. Nothing was uploaded.`);
      } else {
        const f = files[0];
        openBytes(new Uint8Array(await f.arrayBuffer()), f.name);
      }
    } catch (e) { fail(e); }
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
        p.drawText(`Bytpaper sample — page ${i}`, { x: 56, y: 770, size: 22, font: bold });
        p.drawText('This sample was generated on your device.', { x: 56, y: 735, size: 12, font });
        p.drawText('Try merging, rotating, adding text, signing, or protecting it.', { x: 56, y: 715, size: 12, font });
        p.drawRectangle({ x: 56, y: 640, width: 220, height: 44, color: rgb(0.64, 0.9, 0.21) });
        p.drawText('Signal Ink lime block', { x: 68, y: 656, size: 12, font: bold, color: rgb(0.04, 0.04, 0.04) });
      }
      const form = d.getForm();
      const field = form.createTextField('sample_name');
      field.addToPage(d.getPage(0), { x: 56, y: 560, width: 260, height: 26 });
      const check = form.createCheckBox('sample_agree');
      check.addToPage(d.getPage(0), { x: 56, y: 520, width: 18, height: 18 });
      d.getPage(0).drawText('Sample form: name field above, checkbox left.', { x: 56, y: 595, size: 11, font });
      openBytes(await d.save(), 'bytpaper-sample.pdf', { remember: false });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  // When a password successfully opens an encrypted doc in the viewer,
  // replace the working copy with a decrypted one (qpdf, on-device) so the
  // other tools can operate. The original file on disk is untouched.
  const onViewerInfo = useCallback(async ({ pageCount: pc }) => {
    setPageCount(pc);
    if (password && doc && unlockedForRef.current !== doc.bytes) {
      unlockedForRef.current = doc.bytes;
      try {
        const { unlockPdf } = await import('./lib/qpdf.js');
        const unlocked = await unlockPdf(doc.bytes, password);
        setDoc({ bytes: unlocked, name: doc.name });
        setNeedsPassword(false);
        succeed('Password accepted. Working on an unlocked copy on this device; your original file is unchanged.');
      } catch { /* viewer already reported wrong password */ }
    }
  }, [password, doc]);

  const onViewerError = useCallback(({ code, message }) => {
    if (code === 'encrypted' || code === 'wrong-password') setNeedsPassword(true);
    setError(code === 'encrypted'
      ? 'This PDF is password-protected. Enter its password below to open an unlocked working copy. Bytpaper cannot remove a password you do not know.'
      : message);
  }, []);

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const annotateModeRef = useRef('rect');
  const mode = tool === 'add-text' || tool === 'sign' ? 'pick'
    : tool === 'crop' ? 'rect'
    : tool === 'annotate' ? annotateModeRef.current : 'view';
  const [, forceTick] = useState(0);
  const setAnnotateMode = (m) => { annotateModeRef.current = m; forceTick((t) => t + 1); };

  const current = toolById(tool);

  return (
    <>
      <header className="topbar">
        <a className="wordmark" href="/">bytpaper<span className="dot">.</span></a>
        <span className="byline">by bytellia</span>
        <span className="privacy-badge"><span className="signal-dot" aria-hidden="true" />On-device — files never uploaded</span>
        <ThemeToggle />
      </header>

      <div className="layout">
        <nav className="tools-nav" aria-label="PDF tools">
          <h2>Tools</h2>
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="tool-btn"
              aria-current={tool === t.id ? 'true' : undefined}
              onClick={() => { setTool(t.id); setError(''); history.replaceState(null, '', `/app/?tool=${t.id}`); }}>
              {t.name}
            </button>
          ))}
        </nav>

        <main className="stage">
          {error && <div className="alert error" role="alert"><strong>Something needs attention</strong>{error}</div>}
          {notice && !error && <div className="alert" role="status">{notice}</div>}

          {!doc ? (
            <>
            <div
              className={`dropzone ${dragging ? 'dragging' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); onPickFiles(e.dataTransfer.files); }}
            >
              <h1>{current.verb} — without uploading your file</h1>
              <p>Drop a PDF here, or choose one from your device. {current.intro}</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn signal" onClick={() => fileInputRef.current?.click()}>Choose a PDF</button>
                <button type="button" className="btn" onClick={makeSample} disabled={busy}>Try a sample PDF</button>
              </div>
              <p className="mono" style={{ marginTop: '1rem' }}>No signup · No watermark · 100 MB / 500-page on-device limit</p>
            </div>
            <RecentsPanel recents={recents} remember={remember} busy={busy}
              onToggle={toggleRemember}
              onOpen={(item) => run(async () => {
                const store = recentsStore();
                const bytes = store && await store.getBytes(item.id);
                if (!bytes) {
                  setRecents(await store.remove(item.id));
                  throw new Error('That recent file is no longer stored in this browser, so it was removed from the list.');
                }
                openBytes(bytes, item.name, { remember: false });
                const r = await store.save({ name: item.name, bytes, tool: toolRef.current });
                if (r?.list) setRecents(r.list);
              })}
              onRemove={(item) => run(async () => setRecents(await recentsStore().remove(item.id)))}
              onClear={() => run(async () => { await recentsStore()?.clear(); setRecents([]); succeed('Recent files cleared from this browser.'); })} />
            </>
          ) : (
            <>
              <div className="docbar">
                <span className="name">{doc.name}</span>
                <span className="meta">{fmtSize(doc.bytes.length)} · {pageCount || '…'} pages · on this device only</span>
                <span style={{ flex: 1 }} />
                <button type="button" className="btn small" disabled={!undoStack.length || busy}
                  onClick={() => { const prev = undoStack[undoStack.length - 1]; setUndoStack(undoStack.slice(0, -1)); setDoc(prev); setPage(0); succeed('Undone.'); }}>
                  Undo
                </button>
                <button type="button" className="btn small" onClick={() => download(doc.bytes, doc.name)}>Download current</button>
                <button type="button" className="btn small" onClick={() => fileInputRef.current?.click()}>Open another</button>
                <button type="button" className="btn small" onClick={() => { setDoc(null); setPageCount(0); setExtraFiles([]); succeed(remember ? 'Closed. If recents are on, the opened original stays in this browser until you clear it.' : 'Closed. The file was only ever in this tab’s memory.'); }}>Close</button>
              </div>

              {needsPassword && (
                <form className="alert" onSubmit={(e) => { e.preventDefault(); setNeedsPassword(false); setError(''); }}>
                  <strong>This PDF is password-protected</strong>
                  <label className="field"><span>PDF password</span>
                    <input type="password" autoComplete="off" value={password}
                      onChange={(e) => setPassword(e.target.value)} placeholder="Enter the document password" />
                  </label>
                  <button type="submit" className="btn primary block" disabled={!password}>Open with password</button>
                  <p style={{ color: 'var(--muted)', fontSize: 'var(--text-sm)' }}>
                    The password is used only in this tab to unlock a working copy. It is never sent anywhere.
                  </p>
                </form>
              )}

              <ViewerControls page={page} pageCount={pageCount} setPage={setPage}
                zoom={zoom} setZoom={setZoom} apiRef={apiRef} fail={fail} succeed={succeed} />
              <Suspense fallback={<p>Loading viewer…</p>}>
                <Viewer bytes={doc.bytes} password={password} page={page} onPageChange={setPage}
                  zoom={zoom} mode={mode} pick={pick} onPick={setPick}
                  onRect={setRect} onDraw={(pts) => setStrokes((s) => [...s, pts])}
                  onInfo={onViewerInfo} onError={onViewerError} apiRef={apiRef} />
              </Suspense>
              <p className="mono" style={{ color: 'var(--muted)' }}>
                {mode === 'pick' && 'Click on the page to choose the position.'}
                {mode === 'rect' && 'Drag on the page to select an area.'}
                {mode === 'draw' && 'Draw on the page with mouse or finger.'}
              </p>
            </>
          )}
          <input ref={fileInputRef} type="file" accept="application/pdf,.pdf" className="sr-only"
            aria-label="Choose a PDF file"
            onChange={(e) => { onPickFiles(e.target.files); e.target.value = ''; }} />
          <input ref={extraInputRef} type="file" multiple className="sr-only"
            accept={tool === 'images-to-pdf' ? 'image/png,image/jpeg' : 'application/pdf,.pdf'}
            aria-label="Add more files"
            onChange={(e) => { onPickFiles(e.target.files, { extra: true }); e.target.value = ''; }} />
        </main>

        <aside className="panel" aria-label={`${current.name} options`}>
          <h2>{current.name}</h2>
          <p>{current.intro}</p>
          {current.note && <p className="honest">{current.note}</p>}
          <ToolPanel tool={tool} doc={doc} page={page} pageCount={pageCount} pick={pick}
            rect={rect} strokes={strokes} clearStrokes={() => setStrokes([])}
            extraFiles={extraFiles} setExtraFiles={setExtraFiles}
            addExtra={() => extraInputRef.current?.click()}
            replaceDoc={replaceDoc} run={run} busy={busy} fail={fail} succeed={succeed}
            apiRef={apiRef} annotateMode={annotateModeRef.current} setAnnotateMode={setAnnotateMode}
            openBytes={(b, n) => openBytes(b, n, { remember: false })} />
        </aside>
      </div>

      <footer className="footer-note">
        Bytpaper by Bytellia — private by default, honest by design. On-device tools send no file bytes anywhere;
        there is no account, no watermark, and no analytics on your documents in this build.
        {' '}<a href="/">All tools</a> · <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a>
      </footer>
    </>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || '');
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className="btn small" aria-label={`Switch to ${next} theme`}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem('bytpaper-theme', next); } catch { /* private mode */ }
        setTheme(next);
      }}>
      {next === 'dark' ? 'Dark' : 'Light'}
    </button>
  );
}

function ViewerControls({ page, pageCount, setPage, zoom, setZoom, apiRef, fail, succeed }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const search = async () => {
    if (!query.trim() || !apiRef.current) return;
    try {
      const texts = await apiRef.current.extractText();
      const q = query.toLowerCase();
      const hits = texts.map((t, i) => ({ page: i, count: t.toLowerCase().split(q).length - 1 }))
        .filter((h) => h.count > 0);
      setResults(hits);
      succeed(hits.length ? `Found on ${hits.length} page(s).` : 'No matches in the extractable text. Scanned pages have no text layer to search.');
    } catch (e) { fail(e); }
  };
  return (
    <div className="viewer-controls">
      <button type="button" className="btn small" disabled={page <= 0} onClick={() => setPage(page - 1)}>Previous</button>
      <label>Page{' '}
        <input type="number" min="1" max={pageCount || 1} value={page + 1} aria-label="Page number"
          style={{ width: '5rem', minHeight: 44 }}
          onChange={(e) => { const v = Number(e.target.value); if (v >= 1 && v <= pageCount) setPage(v - 1); }} />
        {' '}of {pageCount || '…'}
      </label>
      <button type="button" className="btn small" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)}>Next</button>
      <button type="button" className="btn small" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.4, +(zoom - 0.25).toFixed(2)))}>−</button>
      <span className="mono">{Math.round(zoom * 100)}%</span>
      <button type="button" className="btn small" aria-label="Zoom in" onClick={() => setZoom(Math.min(3, +(zoom + 0.25).toFixed(2)))}>+</button>
      <button type="button" className="btn small" onClick={() => setZoom(1)}>Fit</button>
      <span className="spacer" />
      <input type="search" value={query} placeholder="Search text" aria-label="Search text in document"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') search(); }} />
      <button type="button" className="btn small" onClick={search}>Search</button>
      {results?.length > 0 && (
        <span className="row">{results.slice(0, 12).map((h) => (
          <button key={h.page} type="button" className="btn small" onClick={() => setPage(h.page)}>
            p{h.page + 1} ({h.count})
          </button>
        ))}</span>
      )}
    </div>
  );
}

function NeedDoc({ doc }) {
  if (doc) return null;
  return <p><strong>Open a PDF first</strong> using the panel on the left — or try the sample.</p>;
}

function ToolPanel(props) {
  const { tool } = props;
  switch (tool) {
    case 'merge': return <MergePanel {...props} />;
    case 'split': return <SplitPanel {...props} />;
    case 'organize': return <OrganizePanel {...props} />;
    case 'rotate': return <RotatePanel {...props} />;
    case 'add-text': return <AddTextPanel {...props} />;
    case 'annotate': return <AnnotatePanel {...props} />;
    case 'forms': return <FormsPanel {...props} />;
    case 'sign': return <SignPanel {...props} />;
    case 'protect': return <ProtectPanel {...props} />;
    case 'unlock': return <UnlockPanel {...props} />;
    case 'compress': return <CompressPanel {...props} />;
    case 'images-to-pdf': return <ImagesPanel {...props} />;
    case 'pdf-to-images': return <PdfToImagesPanel {...props} />;
    case 'crop': return <CropPanel {...props} />;
    case 'metadata': return <MetadataPanel {...props} />;
    case 'watermark': return <WatermarkPanel {...props} />;
    default: return null;
  }
}

function FileList({ files, setFiles, firstName }) {
  const move = (i, dir) => {
    const next = [...files];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setFiles(next);
  };
  return (
    <ul className="file-list">
      {firstName && <li><span className="fname">1. {firstName} (open document)</span></li>}
      {files.map((f, i) => (
        <li key={`${f.name}-${i}`}>
          <span className="fname">{(firstName ? i + 2 : i + 1)}. {f.name} · {fmtSize(f.bytes.length)}</span>
          <button type="button" aria-label={`Move ${f.name} up`} onClick={() => move(i, -1)}>↑</button>
          <button type="button" aria-label={`Move ${f.name} down`} onClick={() => move(i, 1)}>↓</button>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
        </li>
      ))}
    </ul>
  );
}

function MergePanel({ doc, extraFiles, setExtraFiles, addExtra, replaceDoc, run, busy }) {
  return (
    <>
      <NeedDoc doc={doc} />
      <p>The open document comes first, then the files below in order.</p>
      <FileList files={extraFiles} setFiles={setExtraFiles} firstName={doc?.name} />
      <button type="button" className="btn block" onClick={addExtra}>Add PDFs to merge</button>
      <button type="button" className="btn signal block" disabled={!doc || !extraFiles.length || busy}
        onClick={() => run(async () => {
          const { mergePdfs } = await ops();
          const merged = await mergePdfs([doc.bytes, ...extraFiles.map((f) => f.bytes)]);
          replaceDoc(merged, `${baseName(doc.name)}-merged.pdf`, `Merged ${extraFiles.length + 1} PDFs on your device. Download it from the bar above, or keep editing.`);
          setExtraFiles([]);
        })}>
        Merge {extraFiles.length + (doc ? 1 : 0)} PDFs
      </button>
    </>
  );
}

function SplitPanel({ doc, pageCount, replaceDoc, run, busy }) {
  const [selection, setSelection] = useState('1');
  const [every, setEvery] = useState(1);
  return (
    <>
      <NeedDoc doc={doc} />
      <label className="field"><span>Pages to extract (of {pageCount || '…'})</span>
        <input type="text" value={selection} onChange={(e) => setSelection(e.target.value)} placeholder="1, 3-5, 8" />
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { extractPages } = await ops();
          const out = await extractPages(doc.bytes, selection);
          download(out, `${baseName(doc.name)}-pages-${selection.replace(/[^\d,-]/g, '')}.pdf`);
        })}>
        Extract pages &amp; download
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
        })}>
        Split &amp; download all parts
      </button>
      <p>Your browser may ask permission for multiple downloads.</p>
    </>
  );
}

function OrganizePanel({ doc, pageCount, replaceDoc, run, busy }) {
  const [order, setOrder] = useState(null);
  const [rotations, setRotations] = useState({});
  useEffect(() => { setOrder(null); setRotations({}); }, [doc]);
  const current = order ?? Array.from({ length: pageCount }, (_, i) => i);
  const move = (pos, dir) => {
    const next = [...current]; const j = pos + dir;
    if (j < 0 || j >= next.length) return;
    [next[pos], next[j]] = [next[j], next[pos]]; setOrder(next);
  };
  return (
    <>
      <NeedDoc doc={doc} />
      <p>Reorder, rotate, or delete pages, then apply. Thumbnails on the left show the current saved order.</p>
      <ul className="file-list">
        {current.map((srcIdx, pos) => (
          <li key={`${srcIdx}-${pos}`}>
            <span className="fname">Page {srcIdx + 1}{rotations[srcIdx] ? ` · rotated ${rotations[srcIdx]}°` : ''}</span>
            <button type="button" aria-label={`Move page ${srcIdx + 1} earlier`} onClick={() => move(pos, -1)}>↑</button>
            <button type="button" aria-label={`Move page ${srcIdx + 1} later`} onClick={() => move(pos, 1)}>↓</button>
            <button type="button" aria-label={`Rotate page ${srcIdx + 1}`}
              onClick={() => setRotations({ ...rotations, [srcIdx]: ((rotations[srcIdx] || 0) + 90) % 360 })}>⟳</button>
            <button type="button" aria-label={`Delete page ${srcIdx + 1}`}
              onClick={() => setOrder(current.filter((_, j) => j !== pos))}>×</button>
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

function RotatePanel({ doc, pageCount, replaceDoc, run, busy }) {
  const [selection, setSelection] = useState('all');
  const [angle, setAngle] = useState(90);
  return (
    <>
      <NeedDoc doc={doc} />
      <label className="field"><span>Pages (all, or like 2-4)</span>
        <input type="text" value={selection} onChange={(e) => setSelection(e.target.value)} />
      </label>
      <label className="field"><span>Rotate by</span>
        <select value={angle} onChange={(e) => setAngle(Number(e.target.value))}>
          <option value={90}>90° clockwise</option>
          <option value={180}>180°</option>
          <option value={270}>90° counter-clockwise</option>
        </select>
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { rotatePages } = await ops();
          const sel = selection.trim().toLowerCase() === 'all' ? 'all' : selection;
          replaceDoc(await rotatePages(doc.bytes, sel, angle), `${baseName(doc.name)}-rotated.pdf`, 'Rotation saved into the file.');
        })}>
        Rotate pages
      </button>
      <p>Document has {pageCount || '…'} page(s).</p>
    </>
  );
}

function AddTextPanel({ doc, page, pick, replaceDoc, run, busy }) {
  const [text, setText] = useState('');
  const [size, setSize] = useState(14);
  const [color, setColor] = useState('#0A0A0A');
  const [bold, setBold] = useState(false);
  const [urdu, setUrdu] = useState(false);
  return (
    <>
      <NeedDoc doc={doc} />
      <p>Click on page {page + 1} to choose the position, then type. This <strong>adds</strong> text on top —
        it does not edit or remove text already on the page.</p>
      <div className="check-row">
        <input id="urdu-toggle" type="checkbox" checked={urdu} onChange={(e) => setUrdu(e.target.checked)} />
        <label htmlFor="urdu-toggle">Urdu / Arabic text (Nastaliq)</label>
      </div>
      {urdu && (
        <p className="honest">Adds new Urdu/Arabic text on top of the page in Nastaliq — letters join
          correctly and digits or English inside the line keep their order. A searchable text layer is
          included; how copy/paste orders Urdu can still vary between PDF readers, so check the
          downloaded file in the reader you will share it with. Urdu uses at least 16pt so Nastaliq
          stays legible. The shaping engine and fonts (about 500 KB) load only when you apply Urdu text.</p>
      )}
      <label className="field"><span>Text to add</span>
        <textarea className={urdu ? 'urdu' : ''} dir={urdu ? 'rtl' : 'ltr'} value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={urdu ? 'اردو متن یہاں لکھیں' : 'e.g. Paid on 23 Dec 2026'} />
      </label>
      <label className="field"><span>Size: {urdu ? Math.max(size, 16) : size}pt</span>
        <input type="range" min="8" max="48" value={size} onChange={(e) => setSize(Number(e.target.value))} />
      </label>
      <label className="field"><span>Colour</span>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      {!urdu && (
        <div className="check-row">
          <input id="bold-toggle" type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} />
          <label htmlFor="bold-toggle">Bold</label>
        </div>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy || !text.trim()}
        onClick={() => run(async () => {
          if (urdu) {
            // Lazy + same-origin only: Nastaliq font, the Latin font PDF.js
            // already self-hosts (for English/digit runs), and the
            // HarfBuzz/BiDi engine chunk load only on this click.
            const fetchBytes = async (url) => {
              const res = await fetch(url);
              if (!res.ok) throw new Error('A font needed for Urdu text could not be loaded from this site, so nothing was added. Check your connection and try again.');
              return new Uint8Array(await res.arrayBuffer());
            };
            const [fontBytes, latinFontBytes, { addUrduTextOverlay }] = await Promise.all([
              fetchBytes('/fonts/NotoNastaliqUrdu-Regular.ttf'),
              fetchBytes('/pdfjs/standard_fonts/LiberationSans-Regular.ttf'),
              import('./lib/urduOverlay.js'),
            ]);
            const result = await addUrduTextOverlay(doc.bytes, {
              pageIndex: page, x: pick.x, y: pick.y, text,
              size: Math.max(size, 16), color, fontBytes, latinFontBytes,
            });
            replaceDoc(result.bytes, `${baseName(doc.name)}-urdu.pdf`,
              'Urdu text added on top of the page. Check copy/search order in your reader — it can vary between readers.' +
              (result.warnings.length ? ` ${result.warnings.join(' ')}` : ''));
          } else {
            const { addTextOverlay } = await ops();
            replaceDoc(await addTextOverlay(doc.bytes, { pageIndex: page, x: pick.x, y: pick.y, text, size, color, bold }),
              `${baseName(doc.name)}-added-text.pdf`, 'Text added on top of the page. Original content underneath is unchanged.');
          }
          setText('');
        })}>
        Add text to page {page + 1}
      </button>
    </>
  );
}

function AnnotatePanel({ doc, page, rect, strokes, clearStrokes, replaceDoc, run, busy, annotateMode, setAnnotateMode }) {
  const [note, setNote] = useState('');
  const [color, setColor] = useState('#A3E635');
  const apply = (kind, extra) => run(async () => {
    const { annotate } = await ops();
    let bytes = doc.bytes;
    if (kind === 'draw') {
      for (const points of strokes) bytes = await annotate(bytes, { pageIndex: page, kind, points, color });
      clearStrokes();
    } else {
      bytes = await annotate(bytes, { pageIndex: page, kind, color, noteText: note, ...extra });
    }
    replaceDoc(bytes, `${baseName(doc.name)}-annotated.pdf`,
      kind === 'draw' ? 'Drawing flattened onto the page.' : 'Annotation saved into the PDF (visible in Acrobat and Chrome).');
    setNote('');
  });
  return (
    <>
      <NeedDoc doc={doc} />
      <div className="tabs" role="group" aria-label="Annotation type">
        <button type="button" aria-pressed={annotateMode === 'rect'} onClick={() => setAnnotateMode('rect')}>Highlight / note</button>
        <button type="button" aria-pressed={annotateMode === 'draw'} onClick={() => setAnnotateMode('draw')}>Draw</button>
      </div>
      <label className="field"><span>Colour</span>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      {annotateMode === 'rect' ? (
        <>
          <p>{rect ? 'Area selected. Add an optional note, then apply.' : 'Drag on the page to select the area to highlight.'}</p>
          <label className="field"><span>Note text (for sticky note)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Check this figure" />
          </label>
          <button type="button" className="btn signal block" disabled={!doc || busy || !rect}
            onClick={() => apply('highlight', { rect })}>Apply highlight</button>
          <button type="button" className="btn block" disabled={!doc || busy || !note.trim()}
            onClick={() => apply('note', { rect: rect || { x: 0.85, y: 0.08 } })}>Add sticky note</button>
        </>
      ) : (
        <>
          <p>Draw on page {page + 1}. {strokes.length} stroke(s) ready. Freehand drawing is flattened onto the page.</p>
          <button type="button" className="btn signal block" disabled={!doc || busy || !strokes.length}
            onClick={() => apply('draw')}>Apply drawing</button>
          <button type="button" className="btn block" disabled={!strokes.length} onClick={clearStrokes}>Clear strokes</button>
        </>
      )}
    </>
  );
}

function FormsPanel({ doc, replaceDoc, run, busy, fail }) {
  const [fields, setFields] = useState(null);
  const [values, setValues] = useState({});
  const [flatten, setFlatten] = useState(false);
  useEffect(() => { setFields(null); setValues({}); }, [doc]);
  return (
    <>
      <NeedDoc doc={doc} />
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { listFormFields } = await ops();
          const found = await listFormFields(doc.bytes);
          setFields(found);
          setValues(Object.fromEntries(found.map((f) => [f.name, f.value])));
          if (!found.length) fail(new Error('This PDF has no fillable form fields. Use Add text to type on top of the page instead.'));
        })}>
        Find form fields
      </button>
      {fields?.map((f) => (
        <div key={f.name}>
          {f.type === 'checkbox' ? (
            <div className="check-row">
              <input id={`f-${f.name}`} type="checkbox" checked={!!values[f.name]}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })} />
              <label htmlFor={`f-${f.name}`}>{f.name}</label>
            </div>
          ) : f.options ? (
            <label className="field"><span>{f.name}</span>
              <select value={values[f.name] || ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                <option value="">— choose —</option>
                {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          ) : (
            <label className="field"><span>{f.name}</span>
              <input type="text" value={values[f.name] || ''}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            </label>
          )}
        </div>
      ))}
      {fields?.length > 0 && (
        <>
          <div className="check-row">
            <input id="flatten" type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} />
            <label htmlFor="flatten">Flatten after filling (fields become fixed text and can no longer be edited)</label>
          </div>
          <button type="button" className="btn signal block" disabled={busy}
            onClick={() => run(async () => {
              const { fillForm } = await ops();
              replaceDoc(await fillForm(doc.bytes, values, { flatten }),
                `${baseName(doc.name)}-filled.pdf`, flatten ? 'Form filled and flattened.' : 'Form filled. Fields remain editable.');
            })}>
            Fill form
          </button>
        </>
      )}
      <p>XFA forms are not supported and will say so. PDF JavaScript in forms is never executed.</p>
    </>
  );
}

function SignPanel({ doc, page, pick, replaceDoc, run, busy, succeed }) {
  const [tab, setTab] = useState('draw');
  const [typed, setTyped] = useState('');
  const [uploaded, setUploaded] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [widthFrac, setWidthFrac] = useState(0.28);
  const padRef = useRef(null);
  const drawing = useRef(false);

  const padPos = (e) => {
    const r = padRef.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (padRef.current.width / r.width), y: (e.clientY - r.top) * (padRef.current.height / r.height) };
  };
  const padDown = (e) => {
    drawing.current = true;
    const ctx = padRef.current.getContext('2d');
    const p = padPos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y);
    padRef.current.setPointerCapture?.(e.pointerId);
  };
  const padMove = (e) => {
    if (!drawing.current) return;
    const ctx = padRef.current.getContext('2d');
    ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.strokeStyle = '#101040';
    const p = padPos(e); ctx.lineTo(p.x, p.y); ctx.stroke();
  };
  const clearPad = () => {
    const c = padRef.current; c.getContext('2d').clearRect(0, 0, c.width, c.height);
  };
  const padPng = () => new Promise((resolve) => {
    // Trim to ink bounds so placement size is predictable.
    const src = padRef.current;
    const ctx = src.getContext('2d');
    const data = ctx.getImageData(0, 0, src.width, src.height).data;
    let minX = src.width, minY = src.height, maxX = 0, maxY = 0, found = false;
    for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
      if (data[(y * src.width + x) * 4 + 3] > 0) {
        found = true; minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    if (!found) { resolve(null); return; }
    const out = document.createElement('canvas');
    out.width = maxX - minX + 8; out.height = maxY - minY + 8;
    out.getContext('2d').drawImage(src, minX - 4, minY - 4, out.width, out.height, 0, 0, out.width, out.height);
    out.toBlob(async (blob) => resolve(new Uint8Array(await blob.arrayBuffer())), 'image/png');
  });

  return (
    <>
      <NeedDoc doc={doc} />
      <p className="honest">Simple signature: an image placed on the page plus an audit record with document
        hashes. Not a certificate digital signature (PAdES/QES), not notarisation.</p>
      <div className="tabs" role="group" aria-label="Signature method">
        {['draw', 'type', 'upload'].map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t === 'draw' ? 'Draw' : t === 'type' ? 'Type' : 'Upload'}
          </button>
        ))}
      </div>
      {tab === 'draw' && (
        <>
          <label className="field"><span>Draw your signature</span></label>
          <canvas ref={padRef} className="sig-pad" width={560} height={280}
            aria-label="Signature drawing pad"
            onPointerDown={padDown} onPointerMove={padMove}
            onPointerUp={() => { drawing.current = false; }} />
          <button type="button" className="btn small block" onClick={clearPad}>Clear signature</button>
        </>
      )}
      {tab === 'type' && (
        <label className="field"><span>Type your signature</span>
          <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your name" />
        </label>
      )}
      {tab === 'upload' && (
        <label className="field"><span>Signature image (PNG with transparency works best)</span>
          <input type="file" accept="image/png,image/jpeg" style={{ minHeight: 44 }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setUploaded({ bytes: new Uint8Array(await f.arrayBuffer()), type: f.type.includes('png') ? 'png' : 'jpg', name: f.name });
            }} />
          {uploaded && <span className="mono">{uploaded.name} ready — it stays on this device.</span>}
        </label>
      )}
      <label className="field"><span>Signer name (for audit record, optional)</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </label>
      <label className="field"><span>Signer email (optional, recorded only in your audit file)</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </label>
      <label className="field"><span>Signature width: {Math.round(widthFrac * 100)}% of page</span>
        <input type="range" min="10" max="60" value={widthFrac * 100}
          onChange={(e) => setWidthFrac(Number(e.target.value) / 100)} />
      </label>
      <p>Click on page {page + 1} to choose where the signature goes.</p>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { signPdf } = await ops();
          let imageBytes; let imageType = 'png'; let typedText = '';
          if (tab === 'draw') {
            imageBytes = await padPng();
            if (!imageBytes) throw new Error('Draw your signature in the pad first.');
          } else if (tab === 'upload') {
            if (!uploaded) throw new Error('Choose a signature image first.');
            imageBytes = uploaded.bytes; imageType = uploaded.type;
          } else {
            typedText = typed;
            if (!typedText.trim()) throw new Error('Type your signature first.');
          }
          const { bytes, auditJson } = await signPdf(doc.bytes, {
            pageIndex: page, x: pick.x, y: pick.y, widthFrac,
            imageBytes, imageType, typedText, signerName: name, signerEmail: email,
          });
          download(bytes, `${baseName(doc.name)}-signed.pdf`);
          download(auditJson, `${baseName(doc.name)}-signature-audit.json`, 'application/json');
          replaceDoc(bytes, `${baseName(doc.name)}-signed.pdf`,
            'Signed PDF and audit JSON downloaded. The audit record is also embedded in the PDF as an attachment.');
        })}>
        Sign page {page + 1} &amp; download
      </button>
    </>
  );
}

function ProtectPanel({ doc, run, busy, succeed }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  return (
    <>
      <NeedDoc doc={doc} />
      <p>AES-256 encryption with qpdf running in your browser. The password never leaves this tab.</p>
      <p className="honest">There is no password recovery. If you forget it, nobody can open the file — including us.
        Keep the unprotected original somewhere safe until you have tested the protected copy.</p>
      <label className="field"><span>Password (at least 4 characters; longer is stronger)</span>
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </label>
      <label className="field"><span>Type it again</span>
        <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy || pw.length < 4}
        onClick={() => run(async () => {
          if (pw !== pw2) throw new Error('The two passwords do not match.');
          const { protectPdf } = await import('./lib/qpdf.js');
          const out = await protectPdf(doc.bytes, pw);
          download(out, `${baseName(doc.name)}-protected.pdf`);
          setPw(''); setPw2('');
          succeed('Protected PDF downloaded (AES-256). Open it once to confirm it asks for your password.');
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
          const { unlockPdf } = await import('./lib/qpdf.js');
          const out = await unlockPdf(doc.bytes, pw);
          download(out, `${baseName(doc.name)}-unlocked.pdf`);
          replaceDoc(out, `${baseName(doc.name)}-unlocked.pdf`, 'Unlocked copy downloaded and loaded here. Your protected original is unchanged.');
          setPw('');
        })}>
        Unlock &amp; download
      </button>
      <p>Tip: opening a protected PDF in Bytpaper and entering its password already gives you an unlocked working copy.</p>
    </>
  );
}

function CompressPanel({ doc, replaceDoc, run, busy }) {
  const [strip, setStrip] = useState(true);
  const [result, setResult] = useState(null);
  return (
    <>
      <NeedDoc doc={doc} />
      <p>Basic on-device compression: efficient re-save{strip ? ' plus metadata removal' : ''}.
        Embedded images are <strong>not</strong> recompressed in this version, so photo-heavy PDFs may barely shrink.
        Strong compression is planned as a clearly-labelled later tool.</p>
      {doc && <p className="mono">Current size: {fmtSize(doc.bytes.length)}</p>}
      <div className="check-row">
        <input id="strip" type="checkbox" checked={strip} onChange={(e) => setStrip(e.target.checked)} />
        <label htmlFor="strip">Also remove document metadata (title, author, subject)</label>
      </div>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { compressBasic } = await ops();
          const r = await compressBasic(doc.bytes, { stripMetadata: strip });
          setResult(r);
          if (r.shrunk) {
            download(r.bytes, `${baseName(doc.name)}-compressed.pdf`);
            replaceDoc(r.bytes, `${baseName(doc.name)}-compressed.pdf`,
              `Compressed ${fmtSize(r.beforeBytes)} → ${fmtSize(r.afterBytes)}. ${r.note}`);
          }
        })}>
        Compress &amp; download
      </button>
      {result && !result.shrunk && <p className="honest">{result.note}</p>}
    </>
  );
}

function ImagesPanel({ extraFiles, setExtraFiles, addExtra, openBytes, run, busy }) {
  return (
    <>
      <p>Add PNG or JPG images in order; each becomes one A4 page. Images stay on your device.</p>
      <FileList files={extraFiles} setFiles={setExtraFiles} />
      <button type="button" className="btn block" onClick={addExtra}>Add images</button>
      <button type="button" className="btn signal block" disabled={!extraFiles.length || busy}
        onClick={() => run(async () => {
          const { imagesToPdf } = await ops();
          const out = await imagesToPdf(extraFiles.map((f) => ({
            bytes: f.bytes, type: f.type?.includes('png') ? 'png' : 'jpg',
          })));
          download(out, 'bytpaper-images.pdf');
          openBytes(out, 'bytpaper-images.pdf');
          setExtraFiles([]);
        })}>
        Create PDF from {extraFiles.length} image(s)
      </button>
      <p>Text inside images stays picture-only (no OCR in this tool).</p>
    </>
  );
}

function PdfToImagesPanel({ doc, page, pageCount, apiRef, run, busy, succeed }) {
  const [scale, setScale] = useState(2);
  const saveBlob = async (blob, name) => download(new Uint8Array(await blob.arrayBuffer()), name, 'image/png');
  return (
    <>
      <NeedDoc doc={doc} />
      <label className="field"><span>Scale (higher = sharper, larger files)</span>
        <select value={scale} onChange={(e) => setScale(Number(e.target.value))}>
          <option value={1}>1× (screen)</option>
          <option value={2}>2× (sharp)</option>
          <option value={3}>3× (print-ish)</option>
        </select>
      </label>
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          if (!apiRef.current) throw new Error('Viewer is still loading — try again in a moment.');
          await saveBlob(await apiRef.current.renderPng(page, scale), `${baseName(doc.name)}-page-${page + 1}.png`);
          succeed(`Page ${page + 1} downloaded as PNG.`);
        })}>
        Download page {page + 1} as PNG
      </button>
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          if (!apiRef.current) throw new Error('Viewer is still loading — try again in a moment.');
          for (let i = 0; i < pageCount; i++) {
            await saveBlob(await apiRef.current.renderPng(i, scale), `${baseName(doc.name)}-page-${i + 1}.png`);
            await new Promise((r) => setTimeout(r, 300));
          }
          succeed(`${pageCount} page image(s) downloaded. Your browser may ask permission for multiple downloads.`);
        })}>
        Download all {pageCount || ''} pages as PNGs
      </button>
      <h3>Extract text instead</h3>
      <button type="button" className="btn block" disabled={!doc || busy}
        onClick={() => run(async () => {
          if (!apiRef.current) throw new Error('Viewer is still loading — try again in a moment.');
          const texts = await apiRef.current.extractText();
          const joined = texts.map((t, i) => `--- Page ${i + 1} ---\n${t}`).join('\n\n');
          if (!joined.replace(/--- Page \d+ ---/g, '').trim()) {
            throw new Error('No extractable text found. This looks like a scanned PDF; OCR is a later, clearly-labelled tool.');
          }
          download(new TextEncoder().encode(joined), `${baseName(doc.name)}.txt`, 'text/plain');
          succeed('Extracted text downloaded. Reading order follows the PDF text layer; complex layouts and Urdu may need checking.');
        })}>
        Download extracted text (.txt)
      </button>
    </>
  );
}

function WatermarkPanel({ doc, replaceDoc, run, busy }) {
  const [text, setText] = useState('DRAFT');
  const [numbers, setNumbers] = useState(true);
  const [startAt, setStartAt] = useState(1);
  return (
    <>
      <NeedDoc doc={doc} />
      <label className="field"><span>Watermark text (leave empty for none)</span>
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="check-row">
        <input id="numbers" type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} />
        <label htmlFor="numbers">Add page numbers (bottom centre)</label>
      </div>
      {numbers && (
        <label className="field"><span>Start numbering at</span>
          <input type="number" min="0" value={startAt} onChange={(e) => setStartAt(Number(e.target.value))} />
        </label>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { watermarkAndNumbers } = await ops();
          replaceDoc(await watermarkAndNumbers(doc.bytes, { watermarkText: text, pageNumbers: numbers, startAt }),
            `${baseName(doc.name)}-stamped.pdf`, 'Watermark / page numbers applied to every page.');
        })}>
        Apply to all pages
      </button>
      <p>A watermark is a visual mark, not copy protection.</p>
    </>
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
            <input id="remember-recents" type="checkbox" checked={remember}
              onChange={(e) => onToggle(e.target.checked)} />
            <label htmlFor="remember-recents">
              Remember recent files <strong>on this device only</strong> — PDFs you open are stored in
              this browser (at most {RECENT_LIMITS.maxItems} files, {Math.round(RECENT_LIMITS.maxItemBytes / 1048576)} MB
              each, {Math.round(RECENT_LIMITS.maxTotalBytes / 1048576)} MB total) so you can reopen them.
              Never uploaded or synced; edits are not stored. Anyone using this browser profile could
              reopen them, so leave this off on shared devices. Turning it off deletes stored copies.
            </label>
          </div>
          {remember && !recents.length && (
            <p>No recent files yet. Open a PDF and it will appear here for reopening.</p>
          )}
          {recents.length > 0 && (
            <>
              <ul className="file-list">
                {recents.map((r) => (
                  <li key={r.id}>
                    <span className="fname">
                      {r.name} · {fmtSize(r.size)}
                      <span className="recent-meta">
                        {new Date(r.lastOpened).toLocaleString()}
                        {r.tool ? ` · opened in ${toolById(r.tool)?.name || r.tool}` : ''}
                      </span>
                    </span>
                    <button type="button" className="btn small" disabled={busy} onClick={() => onOpen(r)}>Reopen</button>
                    <button type="button" aria-label={`Remove ${r.name} from recents`} onClick={() => onRemove(r)}>×</button>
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

function CropPanel({ doc, page, pageCount, rect, replaceDoc, run, busy }) {
  const [unit, setUnit] = useState('%');
  const [margins, setMargins] = useState({ top: 5, right: 5, bottom: 5, left: 5 });
  const [scope, setScope] = useState('current');
  const [range, setRange] = useState('1');
  const [pageSize, setPageSize] = useState(null); // points, current page
  useEffect(() => {
    let live = true;
    if (doc) ops().then(({ inspectPdf }) => inspectPdf(doc.bytes))
      .then((info) => { if (live) setPageSize(info.pageSizes[page] || info.pageSizes[0] || null); })
      .catch(() => { if (live) setPageSize(null); });
    return () => { live = false; };
  }, [doc, page]);
  const widthMm = pageSize ? pageSize.width * 25.4 / 72 : 210;
  const heightMm = pageSize ? pageSize.height * 25.4 / 72 : 297;
  const inset = unit === '%'
    ? margins
    : { top: margins.top / heightMm * 100, bottom: margins.bottom / heightMm * 100,
        left: margins.left / widthMm * 100, right: margins.right / widthMm * 100 };
  const set = (k) => (e) => setMargins({ ...margins, [k]: Math.max(0, Number(e.target.value) || 0) });
  return (
    <>
      <NeedDoc doc={doc} />
      <p>Drag on page {page + 1} to mark the area to keep, or type margins below.</p>
      <button type="button" className="btn block" disabled={!rect}
        onClick={() => {
          setUnit('%');
          setMargins({
            top: +(rect.y * 100).toFixed(1), left: +(rect.x * 100).toFixed(1),
            bottom: +((1 - rect.y - rect.h) * 100).toFixed(1),
            right: +((1 - rect.x - rect.w) * 100).toFixed(1),
          });
        }}>
        Use dragged area as margins
      </button>
      <label className="field"><span>Margin unit</span>
        <select value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="%">Percent of page</option>
          <option value="mm">Millimetres</option>
        </select>
      </label>
      <div className="margin-grid">
        {['top', 'right', 'bottom', 'left'].map((k) => (
          <label key={k} className="field"><span>{k[0].toUpperCase() + k.slice(1)} ({unit})</span>
            <input type="number" min="0" step="0.5" value={margins[k]} onChange={set(k)} />
          </label>
        ))}
      </div>
      <div className="crop-preview" role="img"
        aria-label={`Crop preview: keeping the middle of the page with ${inset.top.toFixed(0)} percent trimmed from the top, ${inset.bottom.toFixed(0)} from the bottom, ${inset.left.toFixed(0)} from the left and ${inset.right.toFixed(0)} from the right`}
        style={{ aspectRatio: `${widthMm} / ${heightMm}` }}>
        <div className="crop-keep" style={{
          top: `${Math.min(inset.top, 95)}%`, bottom: `${Math.min(inset.bottom, 95)}%`,
          left: `${Math.min(inset.left, 95)}%`, right: `${Math.min(inset.right, 95)}%`,
        }} />
      </div>
      <p className="mono">
        Page {page + 1} is about {widthMm.toFixed(0)} × {heightMm.toFixed(0)} mm;
        after crop about {Math.max(0, widthMm * (1 - (inset.left + inset.right) / 100)).toFixed(0)} ×{' '}
        {Math.max(0, heightMm * (1 - (inset.top + inset.bottom) / 100)).toFixed(0)} mm.
      </p>
      <label className="field"><span>Apply to</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="current">Current page ({page + 1})</option>
          <option value="all">All {pageCount || ''} pages</option>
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
          const toFrac = (v, dimMm) => unit === '%' ? v / 100 : v / dimMm;
          const out = await cropPages(doc.bytes, {
            selection: scope === 'current' ? [page] : scope === 'all' ? 'all' : range,
            unit: 'frac',
            margins: {
              top: toFrac(margins.top, heightMm), bottom: toFrac(margins.bottom, heightMm),
              left: toFrac(margins.left, widthMm), right: toFrac(margins.right, widthMm),
            },
          });
          replaceDoc(out, `${baseName(doc.name)}-cropped.pdf`,
            'Cropped. The page box is smaller; content outside it is hidden, not deleted. Undo is available above.');
        })}>
        Crop {scope === 'all' ? 'all pages' : scope === 'range' ? 'selected pages' : `page ${page + 1}`}
      </button>
    </>
  );
}

const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function MetadataPanel({ doc, replaceDoc, run, busy }) {
  const [meta, setMeta] = useState(null);
  const [fields, setFields] = useState({});
  const [removeXmp, setRemoveXmp] = useState(true);
  useEffect(() => {
    let live = true;
    setMeta(null);
    if (doc) ops().then(({ getMetadata }) => getMetadata(doc.bytes))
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
    return () => { live = false; };
  }, [doc]);
  const set = (k) => (e) => setFields({ ...fields, [k]: e.target.value });
  return (
    <>
      <NeedDoc doc={doc} />
      {doc && !meta && <p>Reading metadata…</p>}
      {meta?.error && <p className="honest">Metadata could not be read — the file may be encrypted or damaged. Unlock it first if it has a password.</p>}
      {meta && !meta.error && (
        <>
          <p className="mono">{meta.pageCount} page(s) · Producer: {meta.producer || '—'} (read-only) ·
            XMP packet: {meta.hasXmp ? 'present' : 'none'}</p>
          {meta.hasXmp && (
            <p className="honest">This PDF also carries XMP metadata. Bytpaper edits the document
              information fields below and cannot rewrite custom XMP fields; some readers prefer XMP,
              so saving removes the XMP packet unless you untick that option.</p>
          )}
          {[['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'],
            ['keywords', 'Keywords (comma separated)'], ['creator', 'Creator (app that made it)']].map(([k, label]) => (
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
          <p>Clearing a text field removes that value. Dates are shown in your local time;
            leave a date empty to keep the original.</p>
          {meta.hasXmp && (
            <div className="check-row">
              <input id="remove-xmp" type="checkbox" checked={removeXmp}
                onChange={(e) => setRemoveXmp(e.target.checked)} />
              <label htmlFor="remove-xmp">Remove XMP packet on save so readers show these fields
                (custom XMP fields will be lost)</label>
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
                `Metadata saved. Download from the bar above.${r.warning ? ` ${r.warning}` : ''}`);
            })}>
            Save metadata
          </button>
          <h3>Strip all metadata</h3>
          <p>Deletes title, author, subject, keywords, creator, producer, dates and the XMP packet.
            Metadata inside attachments or page content is not touched.</p>
          <button type="button" className="btn block" disabled={busy}
            onClick={() => run(async () => {
              const { stripMetadata } = await ops();
              const r = await stripMetadata(doc.bytes);
              replaceDoc(r.bytes, `${baseName(doc.name)}-no-metadata.pdf`,
                `Metadata stripped${r.xmpRemoved ? ' including the XMP packet' : ''}. Download from the bar above.`);
            })}>
            Strip metadata
          </button>
        </>
      )}
    </>
  );
}
