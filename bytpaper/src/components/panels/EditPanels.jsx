import React, { useEffect, useState } from 'react';
import { ops, baseName, NeedDoc } from '../../lib/uiUtils.jsx';

export default function EditPanels(props) {
  switch (props.tool) {
    case 'edit-text': return <EditTextPanel {...props} />;
    case 'add-text': return <AddTextPanel {...props} />;
    case 'insert-image': return <InsertImagePanel {...props} />;
    case 'shapes': return <ShapesPanel {...props} />;
    case 'annotate': return <AnnotatePanel {...props} />;
    case 'redact': return <RedactPanel {...props} />;
    case 'header-footer': return <HeaderFooterPanel {...props} />;
    case 'watermark': return <WatermarkPanel {...props} />;
    default: return null;
  }
}

function EditTextPanel({
  doc, page, selectedLine, clearSelectedLine, detectedLineCount,
  setEditLinePreview, apiRef, replaceDoc, run, busy,
}) {
  const [text, setText] = useState('');
  const [size, setSize] = useState(12);
  const [family, setFamily] = useState('helvetica');
  const [bold, setBold] = useState(false);
  const [italic, setItalic] = useState(false);
  const [color, setColor] = useState('#0A0A0A');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [permanentErase, setPermanentErase] = useState(false);

  // Populate editor fields whenever user clicks a text line on the page.
  useEffect(() => {
    if (!selectedLine) {
      setEditLinePreview(null);
      return;
    }
    setText(selectedLine.text || '');
    setSize(selectedLine.fontSizePt || 12);
    setFamily(selectedLine.family || 'helvetica');
    setBold(!!selectedLine.bold);
    setItalic(!!selectedLine.italic);
    setColor(selectedLine.color || '#0A0A0A');
    setBgColor(selectedLine.bgColor || '#FFFFFF');
  }, [selectedLine, setEditLinePreview]);

  // Live in-place preview right over the selected line on the PDF canvas.
  useEffect(() => {
    if (!selectedLine) { setEditLinePreview(null); return undefined; }
    const cssFont = family === 'times' ? 'Georgia, Times, serif'
      : family === 'courier' ? 'var(--font-mono)' : 'var(--font-sans)';
    setEditLinePreview({ text, size, cssFont, bold, italic, color, bgColor });
    return () => setEditLinePreview(null);
  }, [selectedLine, text, size, family, bold, italic, color, bgColor, setEditLinePreview]);

  const applyEdit = (overrideText = null) => run(async () => {
    if (!selectedLine) throw new Error('Click an existing text line on the page first.');
    const finalText = overrideText !== null ? overrideText : text;
    const { replaceTextRegion, applyRasterizedRedaction } = await ops();
    let workingBytes = doc.bytes;
    let coverColor = bgColor;

    if (permanentErase) {
      if (!apiRef.current?.renderRedactedPagePng) {
        throw new Error('Viewer is still loading. Try again in a moment.');
      }
      const padFrac = 0.004;
      const eraseBox = {
        x: Math.max(0, selectedLine.rect.x - padFrac),
        y: Math.max(0, selectedLine.rect.y - padFrac),
        w: Math.min(1, selectedLine.rect.w + padFrac * 2),
        h: Math.min(1, selectedLine.rect.h + padFrac * 2),
      };
      const pngBytes = await apiRef.current.renderRedactedPagePng(page, [eraseBox], bgColor, 2.4);
      workingBytes = await applyRasterizedRedaction(workingBytes, [{ pageIndex: page, pngBytes }]);
      coverColor = ''; // Background is already burned clean on the rasterized page.
    }

    const out = await replaceTextRegion(workingBytes, {
      pageIndex: page,
      rect: selectedLine.rect,
      newText: finalText,
      size,
      family,
      bold,
      italic,
      color,
      bgColor: coverColor,
    });
    clearSelectedLine();
    replaceDoc(out, `${baseName(doc.name)}-edited.pdf`,
      finalText.trim()
        ? `Updated text on page ${page + 1}${permanentErase ? ' (old text permanently erased)' : ''}.`
        : `Deleted text line on page ${page + 1}${permanentErase ? ' (permanently erased)' : ''}.`);
  });

  return (
    <>
      <NeedDoc doc={doc} />
      {doc && detectedLineCount === 0 && (
        <p className="honest">
          No selectable text lines were detected on page {page + 1}. This page may be a scanned image; use Shapes &amp; cover + Add text, or Redact PDF instead.
        </p>
      )}
      {doc && detectedLineCount > 0 && !selectedLine && (
        <p className="need-doc">
          <strong>{detectedLineCount} editable text line(s) found on page {page + 1}.</strong> Click or tap any outlined line directly on the PDF to edit or delete it.
        </p>
      )}
      {selectedLine && (
        <>
          <p className="mono">Original: "{selectedLine.text.slice(0, 60)}{selectedLine.text.length > 60 ? '...' : ''}"</p>
          <label className="field"><span>Modified text (clear to delete line)</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="two-col">
            <label className="field"><span>Font</span>
              <select value={family} onChange={(e) => setFamily(e.target.value)}>
                <option value="helvetica">Sans (Helvetica)</option>
                <option value="times">Serif (Times)</option>
                <option value="courier">Mono (Courier)</option>
              </select>
            </label>
            <label className="field"><span>Size: {size}pt</span>
              <input type="number" min="6" max="72" value={size} onChange={(e) => setSize(Number(e.target.value) || 12)} />
            </label>
          </div>
          <div className="two-col">
            <label className="field"><span>Text colour</span>
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
            </label>
            <label className="field"><span>Background match</span>
              <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
            </label>
          </div>
          <div className="row" style={{ marginTop: 'var(--space-3)' }}>
            <label className="chip-check">
              <input type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} />
              <span>Bold</span>
            </label>
            <label className="chip-check">
              <input type="checkbox" checked={italic} onChange={(e) => setItalic(e.target.checked)} />
              <span>Italic</span>
            </label>
          </div>
          <div className="check-row">
            <input id="perm-erase" type="checkbox" checked={permanentErase} onChange={(e) => setPermanentErase(e.target.checked)} />
            <label htmlFor="perm-erase">
              Permanently erase original text underneath (rasterizes page {page + 1} so old text cannot be searched or extracted; new text stays selectable)
            </label>
          </div>
          <button type="button" className="btn signal block" disabled={busy} onClick={() => applyEdit()}>
            Apply text edit on page {page + 1}
          </button>
          <div className="row" style={{ marginTop: 'var(--space-2)' }}>
            <button type="button" className="btn small" disabled={busy} onClick={() => applyEdit('')}>
              Delete this line
            </button>
            <button type="button" className="btn small" onClick={clearSelectedLine}>
              Cancel selection
            </button>
          </div>
        </>
      )}
    </>
  );
}

function AddTextPanel({ doc, page, box, setLivePreview, replaceDoc, run, busy }) {
  const [text, setText] = useState('');
  const [size, setSize] = useState(14);
  const [family, setFamily] = useState('helvetica');
  const [color, setColor] = useState('#0A0A0A');
  const [bold, setBold] = useState(false);
  const [italic, setItalic] = useState(false);
  const [align, setAlign] = useState('left');
  const [opacity, setOpacity] = useState(1);
  const [useCoverBg, setUseCoverBg] = useState(false);
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [urdu, setUrdu] = useState(false);

  // Sync live WYSIWYG preview inside the draggable canvas box.
  useEffect(() => {
    const cssFont = urdu
      ? 'var(--font-urdu)'
      : family === 'times' ? 'Georgia, Times, serif'
        : family === 'courier' ? 'var(--font-mono)' : 'var(--font-sans)';
    setLivePreview(
      <div
        className="preview-text"
        dir={urdu ? 'rtl' : 'ltr'}
        style={{
          fontFamily: cssFont,
          fontSize: `${Math.max(11, Math.min(28, urdu ? Math.max(size, 16) : size))}px`,
          fontWeight: bold && !urdu ? 700 : 400,
          fontStyle: italic && !urdu ? 'italic' : 'normal',
          color,
          opacity,
          textAlign: urdu ? 'right' : align,
          background: useCoverBg && !urdu ? bgColor : 'transparent',
          lineHeight: urdu ? 2.0 : 1.35,
        }}
      >
        {text || (urdu ? 'اردو متن' : 'Type text to preview here')}
      </div>
    );
    return () => setLivePreview(null);
  }, [text, size, family, color, bold, italic, align, opacity, useCoverBg, bgColor, urdu, setLivePreview]);

  return (
    <>
      <NeedDoc doc={doc} />
      <p>Drag or resize the box on page {page + 1}, then type. This adds text on top and keeps original page content underneath unchanged.</p>
      <div className="check-row">
        <input id="urdu-toggle" type="checkbox" checked={urdu} onChange={(e) => setUrdu(e.target.checked)} />
        <label htmlFor="urdu-toggle">Urdu / Arabic text (Nastaliq)</label>
      </div>
      {urdu && (
        <p className="honest">
          Adds new Urdu/Arabic text in Nastaliq. Letters join properly and embedded English or digits keep their order. A searchable layer is included; copy order can still vary between PDF readers. Shaping engine and fonts (~500 KB) load only when applied.
        </p>
      )}
      <label className="field"><span>Text to add</span>
        <textarea
          className={urdu ? 'urdu' : ''}
          dir={urdu ? 'rtl' : 'ltr'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={urdu ? 'اردو متن یہاں لکھیں' : 'e.g. Approved on 26 Dec 2026'}
        />
      </label>

      {!urdu && (
        <div className="two-col">
          <label className="field"><span>Font</span>
            <select value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="helvetica">Sans (Helvetica)</option>
              <option value="times">Serif (Times)</option>
              <option value="courier">Mono (Courier)</option>
            </select>
          </label>
          <label className="field"><span>Align</span>
            <select value={align} onChange={(e) => setAlign(e.target.value)}>
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </label>
        </div>
      )}

      <div className="two-col">
        <label className="field"><span>Size: {urdu ? Math.max(size, 16) : size}pt</span>
          <input type="range" min="8" max="64" value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <label className="field"><span>Text colour</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
      </div>

      {!urdu && (
        <>
          <div className="row" style={{ marginTop: 'var(--space-3)' }}>
            <label className="chip-check">
              <input type="checkbox" checked={bold} onChange={(e) => setBold(e.target.checked)} />
              <span>Bold</span>
            </label>
            <label className="chip-check">
              <input type="checkbox" checked={italic} onChange={(e) => setItalic(e.target.checked)} />
              <span>Italic</span>
            </label>
            <label className="chip-check">
              <input type="checkbox" checked={useCoverBg} onChange={(e) => setUseCoverBg(e.target.checked)} />
              <span>Cover box</span>
            </label>
          </div>
          {useCoverBg && (
            <label className="field"><span>Cover background (visual only, not redaction)</span>
              <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
            </label>
          )}
          <label className="field"><span>Opacity: {Math.round(opacity * 100)}%</span>
            <input type="range" min="15" max="100" value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)} />
          </label>
        </>
      )}

      <button type="button" className="btn signal block" disabled={!doc || busy || !text.trim()}
        onClick={() => run(async () => {
          if (urdu) {
            const [fontRes, latinRes, { addUrduTextOverlay }] = await Promise.all([
              fetch('/fonts/NotoNastaliqUrdu-Regular.ttf'),
              fetch('/pdfjs/standard_fonts/LiberationSans-Regular.ttf'),
              import('../../lib/urduOverlay.js'),
            ]);
            if (!fontRes.ok || !latinRes.ok) {
              throw new Error('A font needed for Urdu text could not be loaded from this site. Check your connection and try again.');
            }
            const [fontBytes, latinFontBytes] = await Promise.all([
              fontRes.arrayBuffer().then((b) => new Uint8Array(b)),
              latinRes.arrayBuffer().then((b) => new Uint8Array(b)),
            ]);
            const anchorX = Math.min(0.96, (box?.x ?? 0.1) + (box?.w ?? 0.5));
            const result = await addUrduTextOverlay(doc.bytes, {
              pageIndex: page,
              x: anchorX,
              y: box?.y ?? 0.12,
              text,
              size: Math.max(size, 16),
              color,
              fontBytes,
              latinFontBytes,
            });
            replaceDoc(result.bytes, `${baseName(doc.name)}-urdu.pdf`,
              'Urdu text added on top of the page. Check copy/search order in your reader.' +
              (result.warnings.length ? ` ${result.warnings.join(' ')}` : ''));
          } else {
            const { addTextOverlay } = await ops();
            const out = await addTextOverlay(doc.bytes, {
              pageIndex: page,
              x: box?.x ?? 0.1,
              y: box?.y ?? 0.12,
              maxWidthFrac: box?.w ?? null,
              text,
              size,
              color,
              bold,
              italic,
              family,
              align,
              opacity,
              bgColor: useCoverBg ? bgColor : '',
            });
            replaceDoc(out, `${baseName(doc.name)}-text.pdf`, 'Text added to page ' + (page + 1) + '.');
          }
          setText('');
        })}>
        Add text to page {page + 1}
      </button>
    </>
  );
}

const STAMP_PRESETS = [
  { label: 'APPROVED', color: '#3F6212' },
  { label: 'CONFIDENTIAL', color: '#B91C1C' },
  { label: 'DRAFT', color: '#525252' },
  { label: 'PAID', color: '#3F6212' },
  { label: 'REVIEWED', color: '#1D4ED8' },
  { label: 'VOID', color: '#B91C1C' },
];

function InsertImagePanel({ doc, page, box, setLivePreview, replaceDoc, run, busy }) {
  const [tab, setTab] = useState('image');
  const [img, setImg] = useState(null); // { bytes, type, name, previewUrl }
  const [opacity, setOpacity] = useState(1);
  const [stampText, setStampText] = useState('APPROVED');
  const [stampSub, setStampSub] = useState(() => new Date().toISOString().slice(0, 10));
  const [stampColor, setStampColor] = useState('#3F6212');

  useEffect(() => () => {
    if (img?.previewUrl) URL.revokeObjectURL(img.previewUrl);
  }, [img]);

  useEffect(() => {
    if (tab === 'image') {
      setLivePreview(
        img?.previewUrl ? (
          <img src={img.previewUrl} alt="Image placement preview" className="preview-img" style={{ opacity }} />
        ) : (
          <div className="preview-placeholder">Image box</div>
        )
      );
    } else {
      setLivePreview(
        <div className="preview-stamp" style={{ borderColor: stampColor, color: stampColor, opacity }}>
          <strong>{stampText || 'STAMP'}</strong>
          {stampSub && <span>{stampSub}</span>}
        </div>
      );
    }
    return () => setLivePreview(null);
  }, [tab, img, opacity, stampText, stampSub, stampColor, setLivePreview]);

  return (
    <>
      <NeedDoc doc={doc} />
      <div className="tabs" role="group" aria-label="Insert type">
        <button type="button" aria-pressed={tab === 'image'} onClick={() => setTab('image')}>Image</button>
        <button type="button" aria-pressed={tab === 'stamp'} onClick={() => setTab('stamp')}>Stamp</button>
      </div>

      {tab === 'image' ? (
        <>
          <label className="field"><span>Choose PNG or JPG image</span>
            <input
              type="file"
              accept="image/png,image/jpeg"
              style={{ minHeight: 44 }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const bytes = new Uint8Array(await f.arrayBuffer());
                const previewUrl = URL.createObjectURL(f);
                setImg({ bytes, type: f.type.includes('png') ? 'png' : 'jpg', name: f.name, previewUrl });
              }}
            />
          </label>
          {img && <p className="mono">{img.name} ready. Drag and resize on page {page + 1}.</p>}
          <label className="field"><span>Opacity: {Math.round(opacity * 100)}%</span>
            <input type="range" min="15" max="100" value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)} />
          </label>
          <button type="button" className="btn signal block" disabled={!doc || busy || !img}
            onClick={() => run(async () => {
              const { insertImage } = await ops();
              const out = await insertImage(doc.bytes, {
                pageIndex: page,
                imageBytes: img.bytes,
                imageType: img.type,
                rect: box,
                opacity,
              });
              replaceDoc(out, `${baseName(doc.name)}-image.pdf`, `Image placed on page ${page + 1}.`);
            })}>
            Place image on page {page + 1}
          </button>
        </>
      ) : (
        <>
          <div className="stamp-presets">
            {STAMP_PRESETS.map((s) => (
              <button
                key={s.label}
                type="button"
                className="btn small"
                aria-pressed={stampText === s.label}
                onClick={() => { setStampText(s.label); setStampColor(s.color); }}
              >
                {s.label}
              </button>
            ))}
          </div>
          <label className="field"><span>Stamp label</span>
            <input type="text" value={stampText} onChange={(e) => setStampText(e.target.value)} maxLength={28} />
          </label>
          <label className="field"><span>Date or subtext (optional)</span>
            <input type="text" value={stampSub} onChange={(e) => setStampSub(e.target.value)} placeholder="2026-12-26" maxLength={36} />
          </label>
          <div className="two-col">
            <label className="field"><span>Stamp colour</span>
              <input type="color" value={stampColor} onChange={(e) => setStampColor(e.target.value)} />
            </label>
            <label className="field"><span>Opacity: {Math.round(opacity * 100)}%</span>
              <input type="range" min="20" max="100" value={Math.round(opacity * 100)}
                onChange={(e) => setOpacity(Number(e.target.value) / 100)} />
            </label>
          </div>
          <button type="button" className="btn signal block" disabled={!doc || busy || !stampText.trim()}
            onClick={() => run(async () => {
              const { addStamp } = await ops();
              const out = await addStamp(doc.bytes, {
                pageIndex: page,
                text: stampText,
                subtext: stampSub,
                rect: box,
                color: stampColor,
                opacity,
              });
              replaceDoc(out, `${baseName(doc.name)}-stamped.pdf`, `Stamp "${stampText.toUpperCase()}" added to page ${page + 1}.`);
            })}>
            Place stamp on page {page + 1}
          </button>
        </>
      )}
    </>
  );
}

function ShapesPanel({ doc, page, box, setLivePreview, replaceDoc, run, busy }) {
  const [kind, setKind] = useState('rect');
  const [strokeColor, setStrokeColor] = useState('#0A0A0A');
  const [useFill, setUseFill] = useState(false);
  const [fillColor, setFillColor] = useState('#FFFFFF');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [opacity, setOpacity] = useState(1);

  useEffect(() => {
    const isWhiteout = kind === 'whiteout';
    setLivePreview(
      <svg className="preview-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {isWhiteout && <rect x="0" y="0" width="100" height="100" fill={fillColor || '#FFFFFF'} />}
        {kind === 'rect' && (
          <rect x="2" y="2" width="96" height="96" stroke={strokeColor} strokeWidth={strokeWidth * 1.4}
            fill={useFill ? fillColor : 'none'} opacity={opacity} />
        )}
        {kind === 'ellipse' && (
          <ellipse cx="50" cy="50" rx="47" ry="47" stroke={strokeColor} strokeWidth={strokeWidth * 1.4}
            fill={useFill ? fillColor : 'none'} opacity={opacity} />
        )}
        {(kind === 'line' || kind === 'arrow') && (
          <>
            <line x1="4" y1="4" x2="94" y2="94" stroke={strokeColor} strokeWidth={strokeWidth * 1.6} opacity={opacity} />
            {kind === 'arrow' && (
              <polyline points="72,94 94,94 94,72" fill="none" stroke={strokeColor} strokeWidth={strokeWidth * 1.6} opacity={opacity} />
            )}
          </>
        )}
      </svg>
    );
    return () => setLivePreview(null);
  }, [kind, strokeColor, useFill, fillColor, strokeWidth, opacity, setLivePreview]);

  return (
    <>
      <NeedDoc doc={doc} />
      <label className="field"><span>Shape type</span>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="rect">Rectangle</option>
          <option value="ellipse">Ellipse / circle</option>
          <option value="line">Line</option>
          <option value="arrow">Arrow</option>
          <option value="whiteout">Whiteout cover (visual only)</option>
        </select>
      </label>
      {kind === 'whiteout' ? (
        <>
          <p className="honest">Whiteout places an opaque cover box on top of the page. Underlying text can still be extracted. Use Redact PDF to permanently delete sensitive content.</p>
          <label className="field"><span>Cover colour</span>
            <input type="color" value={fillColor} onChange={(e) => setFillColor(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <div className="two-col">
            <label className="field"><span>Stroke colour</span>
              <input type="color" value={strokeColor} onChange={(e) => setStrokeColor(e.target.value)} />
            </label>
            <label className="field"><span>Stroke: {strokeWidth}pt</span>
              <input type="range" min="1" max="10" value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} />
            </label>
          </div>
          {(kind === 'rect' || kind === 'ellipse') && (
            <>
              <div className="check-row">
                <input id="shape-fill" type="checkbox" checked={useFill} onChange={(e) => setUseFill(e.target.checked)} />
                <label htmlFor="shape-fill">Fill inside shape</label>
              </div>
              {useFill && (
                <label className="field"><span>Fill colour</span>
                  <input type="color" value={fillColor} onChange={(e) => setFillColor(e.target.value)} />
                </label>
              )}
            </>
          )}
          <label className="field"><span>Opacity: {Math.round(opacity * 100)}%</span>
            <input type="range" min="15" max="100" value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)} />
          </label>
        </>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { addShape } = await ops();
          const out = await addShape(doc.bytes, {
            pageIndex: page,
            kind,
            rect: box,
            strokeColor,
            fillColor: kind === 'whiteout' ? fillColor : (useFill ? fillColor : ''),
            strokeWidth,
            opacity,
          });
          replaceDoc(out, `${baseName(doc.name)}-shape.pdf`, `Added ${kind} to page ${page + 1}.`);
        })}>
        Place {kind === 'whiteout' ? 'cover box' : kind} on page {page + 1}
      </button>
    </>
  );
}

function AnnotatePanel({
  doc, page, rect, strokes, clearStrokes, replaceDoc, run, busy,
  annotateMode, setAnnotateMode, drawColor, setDrawColor, drawWidth, setDrawWidth,
  markupStyle, setMarkupStyle,
}) {
  const [note, setNote] = useState('');

  const apply = (kind, extra = {}) => run(async () => {
    const { annotate } = await ops();
    let bytes = doc.bytes;
    if (kind === 'draw') {
      bytes = await annotate(bytes, { pageIndex: page, kind: 'draw', strokes, color: drawColor, strokeWidth: drawWidth });
      clearStrokes();
    } else {
      bytes = await annotate(bytes, { pageIndex: page, kind, color: drawColor, noteText: note, ...extra });
    }
    replaceDoc(bytes, `${baseName(doc.name)}-annotated.pdf`,
      kind === 'draw' ? 'Freehand drawing applied to page ' + (page + 1) + '.' : `Applied ${kind} annotation to page ${page + 1}.`);
    setNote('');
  });

  return (
    <>
      <NeedDoc doc={doc} />
      <div className="tabs" role="group" aria-label="Annotation mode">
        <button type="button" aria-pressed={annotateMode === 'rect'} onClick={() => setAnnotateMode('rect')}>Markup &amp; note</button>
        <button type="button" aria-pressed={annotateMode === 'draw'} onClick={() => setAnnotateMode('draw')}>Freehand</button>
      </div>

      <div className="two-col">
        <label className="field"><span>Colour</span>
          <input type="color" value={drawColor} onChange={(e) => setDrawColor(e.target.value)} />
        </label>
        {annotateMode === 'draw' && (
          <label className="field"><span>Pen: {drawWidth}pt</span>
            <input type="range" min="1" max="10" value={drawWidth} onChange={(e) => setDrawWidth(Number(e.target.value))} />
          </label>
        )}
      </div>

      {annotateMode === 'rect' ? (
        <>
          <label className="field"><span>Markup style</span>
            <select value={markupStyle} onChange={(e) => setMarkupStyle(e.target.value)}>
              <option value="highlight">Highlight</option>
              <option value="underline">Underline</option>
              <option value="strikeout">Strikeout</option>
            </select>
          </label>
          <p>{rect ? 'Area selected on page ' + (page + 1) + '.' : 'Drag across text on page ' + (page + 1) + ' to select an area.'}</p>
          <label className="field"><span>Comment or sticky note text</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Confirm this total" />
          </label>
          <button type="button" className="btn signal block" disabled={!doc || busy || !rect}
            onClick={() => apply(markupStyle, { rect })}>
            Apply {markupStyle}
          </button>
          <button type="button" className="btn block" disabled={!doc || busy || !note.trim()}
            onClick={() => apply('note', { rect: rect || { x: 0.85, y: 0.08 } })}>
            Add sticky note
          </button>
        </>
      ) : (
        <>
          <p>Draw directly on page {page + 1}. {strokes.length} stroke(s) staged. Freehand strokes are flattened onto the page when applied.</p>
          <button type="button" className="btn signal block" disabled={!doc || busy || !strokes.length}
            onClick={() => apply('draw')}>
            Save drawing to page {page + 1}
          </button>
          <button type="button" className="btn block" disabled={!strokes.length} onClick={clearStrokes}>
            Clear strokes
          </button>
        </>
      )}
    </>
  );
}

function RedactPanel({
  doc, page, redactionsByPage, clearRedactions, removeRedaction, apiRef, replaceDoc, run, busy,
}) {
  const [fillColor, setFillColor] = useState('#0A0A0A');
  const currentBoxes = redactionsByPage[page] || [];
  const totalBoxes = Object.values(redactionsByPage).reduce((sum, list) => sum + list.length, 0);
  const affectedPages = Object.entries(redactionsByPage).filter(([, list]) => list.length > 0);

  return (
    <>
      <NeedDoc doc={doc} />
      <p>Drag over sensitive regions on any page to queue them for permanent redaction.</p>
      <label className="field"><span>Redaction bar colour</span>
        <select value={fillColor} onChange={(e) => setFillColor(e.target.value)}>
          <option value="#0A0A0A">Solid black</option>
          <option value="#FFFFFF">Solid white</option>
        </select>
      </label>
      <p className="mono">
        Page {page + 1}: {currentBoxes.length} box(es) · Total queued: {totalBoxes} across {affectedPages.length} page(s)
      </p>
      {currentBoxes.length > 0 && (
        <ul className="file-list">
          {currentBoxes.map((b, i) => (
            <li key={i}>
              <span className="fname mono">Area {i + 1} ({Math.round(b.w * 100)}% x {Math.round(b.h * 100)}%)</span>
              <button type="button" aria-label={`Remove area ${i + 1}`} onClick={() => removeRedaction(page, i)}>x</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy || totalBoxes === 0}
        onClick={() => run(async () => {
          if (!apiRef.current?.renderRedactedPagePng) {
            throw new Error('Viewer is still loading. Try again in a moment.');
          }
          const rendered = [];
          for (const [pIdxStr, boxes] of affectedPages) {
            const pIdx = Number(pIdxStr);
            const pngBytes = await apiRef.current.renderRedactedPagePng(pIdx, boxes, fillColor, 2.2);
            rendered.push({ pageIndex: pIdx, pngBytes });
          }
          const { applyRasterizedRedaction } = await ops();
          const out = await applyRasterizedRedaction(doc.bytes, rendered);
          clearRedactions();
          replaceDoc(out, `${baseName(doc.name)}-redacted.pdf`,
            `Permanently redacted ${totalBoxes} region(s) across ${rendered.length} page(s). Redacted pages were rasterized so covered text cannot be extracted.`);
        })}>
        Apply permanent redaction ({totalBoxes})
      </button>
      <button type="button" className="btn block" disabled={totalBoxes === 0 || busy} onClick={clearRedactions}>
        Clear queued areas
      </button>
    </>
  );
}

function HeaderFooterPanel({ doc, page, pageCount, setPageOverlay, replaceDoc, run, busy }) {
  const [tab, setTab] = useState('hf');
  const [hl, setHl] = useState('');
  const [hc, setHc] = useState('');
  const [hr, setHr] = useState('{date}');
  const [fl, setFl] = useState('{filename}');
  const [fc, setFc] = useState('Page {page} of {total}');
  const [fr, setFr] = useState('');
  const [selection, setSelection] = useState('all');
  const [fontSize, setFontSize] = useState(9);
  const [marginPt, setMarginPt] = useState(28);
  const [color, setColor] = useState('#525252');

  const [prefix, setPrefix] = useState('DOC-');
  const [suffix, setSuffix] = useState('');
  const [startAt, setStartAt] = useState(1);
  const [digits, setDigits] = useState(6);
  const [batesPos, setBatesPos] = useState('bottom-right');

  const sampleBates = `${prefix}${String(Math.max(0, startAt + page)).padStart(Math.max(1, digits), '0')}${suffix}`;

  // Live preview of headers, footers, or Bates stamp directly on the PDF canvas.
  useEffect(() => {
    if (!doc) { setPageOverlay(null); return undefined; }
    const dateStr = new Date().toISOString().slice(0, 10);
    const fname = baseName(doc.name);
    const expand = (s) => String(s || '')
      .replaceAll('{page}', String(page + 1))
      .replaceAll('{total}', String(pageCount || 1))
      .replaceAll('{date}', dateStr)
      .replaceAll('{filename}', fname);
    const padPct = `${Math.max(2, Math.min(14, (marginPt / 842) * 100))}%`;
    const style = { color, fontSize: `${Math.max(9, Math.min(18, fontSize))}px` };

    if (tab === 'hf') {
      setPageOverlay(
        <div className="hf-preview-layer" style={{ padding: padPct }}>
          <div className="hf-row" style={style}>
            <span>{expand(hl)}</span>
            <span>{expand(hc)}</span>
            <span>{expand(hr)}</span>
          </div>
          <div className="hf-row" style={style}>
            <span>{expand(fl)}</span>
            <span>{expand(fc)}</span>
            <span>{expand(fr)}</span>
          </div>
        </div>
      );
    } else {
      const isTop = batesPos.startsWith('top');
      const align = batesPos.endsWith('left') ? 'flex-start' : batesPos.endsWith('center') ? 'center' : 'flex-end';
      setPageOverlay(
        <div className="hf-preview-layer" style={{ padding: padPct, justifyContent: isTop ? 'flex-start' : 'flex-end' }}>
          <div className="hf-bates-line mono" style={{ ...style, justifyContent: align }}>
            <span>{sampleBates}</span>
          </div>
        </div>
      );
    }
    return () => setPageOverlay(null);
  }, [doc, tab, hl, hc, hr, fl, fc, fr, fontSize, marginPt, color, batesPos, sampleBates, page, pageCount, setPageOverlay]);

  return (
    <>
      <NeedDoc doc={doc} />
      <div className="tabs" role="group" aria-label="Header footer or Bates">
        <button type="button" aria-pressed={tab === 'hf'} onClick={() => setTab('hf')}>Headers &amp; footers</button>
        <button type="button" aria-pressed={tab === 'bates'} onClick={() => setTab('bates')}>Bates numbers</button>
      </div>

      {tab === 'hf' ? (
        <>
          <p className="mono">Tokens: {'{page}'}, {'{total}'}, {'{date}'}, {'{filename}'}</p>
          <h3>Header (top)</h3>
          <label className="field"><span>Top left</span><input type="text" value={hl} onChange={(e) => setHl(e.target.value)} /></label>
          <label className="field"><span>Top center</span><input type="text" value={hc} onChange={(e) => setHc(e.target.value)} /></label>
          <label className="field"><span>Top right</span><input type="text" value={hr} onChange={(e) => setHr(e.target.value)} /></label>
          <h3>Footer (bottom)</h3>
          <label className="field"><span>Bottom left</span><input type="text" value={fl} onChange={(e) => setFl(e.target.value)} /></label>
          <label className="field"><span>Bottom center</span><input type="text" value={fc} onChange={(e) => setFc(e.target.value)} /></label>
          <label className="field"><span>Bottom right</span><input type="text" value={fr} onChange={(e) => setFr(e.target.value)} /></label>
        </>
      ) : (
        <>
          <p className="mono">First stamp preview: <strong>{sampleBates}</strong></p>
          <div className="two-col">
            <label className="field"><span>Prefix</span><input type="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} /></label>
            <label className="field"><span>Suffix</span><input type="text" value={suffix} onChange={(e) => setSuffix(e.target.value)} /></label>
          </div>
          <div className="two-col">
            <label className="field"><span>Start at</span><input type="number" min="0" value={startAt} onChange={(e) => setStartAt(Number(e.target.value))} /></label>
            <label className="field"><span>Digits</span><input type="number" min="1" max="10" value={digits} onChange={(e) => setDigits(Number(e.target.value))} /></label>
          </div>
          <label className="field"><span>Position</span>
            <select value={batesPos} onChange={(e) => setBatesPos(e.target.value)}>
              <option value="bottom-right">Bottom right</option>
              <option value="bottom-center">Bottom center</option>
              <option value="bottom-left">Bottom left</option>
              <option value="top-right">Top right</option>
              <option value="top-center">Top center</option>
              <option value="top-left">Top left</option>
            </select>
          </label>
        </>
      )}

      <div className="two-col">
        <label className="field"><span>Pages ({pageCount || '...'})</span>
          <input type="text" value={selection} onChange={(e) => setSelection(e.target.value)} placeholder="all, odd, 2-5" />
        </label>
        <label className="field"><span>Font size (pt)</span>
          <input type="number" min="6" max="20" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
        </label>
      </div>
      <div className="two-col">
        <label className="field"><span>Margin (pt)</span>
          <input type="number" min="14" max="96" value={marginPt} onChange={(e) => setMarginPt(Number(e.target.value))} />
        </label>
        <label className="field"><span>Colour</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
      </div>

      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { addHeaderFooter, addBatesNumbers } = await ops();
          const sel = selection.trim().toLowerCase() === 'all' ? 'all' : selection;
          if (tab === 'hf') {
            const out = await addHeaderFooter(doc.bytes, {
              headerLeft: hl, headerCenter: hc, headerRight: hr,
              footerLeft: fl, footerCenter: fc, footerRight: fr,
              selection: sel, fontSize, marginPt, color, filename: baseName(doc.name),
            });
            replaceDoc(out, `${baseName(doc.name)}-headers.pdf`, 'Headers and footers applied.');
          } else {
            const out = await addBatesNumbers(doc.bytes, {
              prefix, suffix, startAt, digits, position: batesPos,
              selection: sel, fontSize, marginPt, color,
            });
            replaceDoc(out, `${baseName(doc.name)}-bates.pdf`, `Bates numbers starting at ${sampleBates} applied.`);
          }
        })}>
        {tab === 'hf' ? 'Apply headers & footers' : 'Apply Bates numbers'}
      </button>
    </>
  );
}

function WatermarkPanel({ doc, page, pageCount, setPageOverlay, replaceDoc, run, busy }) {
  const [text, setText] = useState('DRAFT');
  const [fontSize, setFontSize] = useState(42);
  const [opacity, setOpacity] = useState(18);
  const [angle, setAngle] = useState(35);
  const [color, setColor] = useState('#525252');
  const [tiled, setTiled] = useState(false);
  const [numbers, setNumbers] = useState(true);
  const [startAt, setStartAt] = useState(1);
  const [numPos, setNumPos] = useState('bottom-center');
  const [numFmt, setNumFmt] = useState('Page {page} of {total}');

  // Live watermark and page-number preview directly over the PDF page.
  useEffect(() => {
    if (!doc) { setPageOverlay(null); return undefined; }
    const numLabel = String(numFmt || '{page}')
      .replaceAll('{page}', String(startAt + page))
      .replaceAll('{total}', String(pageCount || 1));
    const isTop = numPos.startsWith('top');
    const align = numPos.endsWith('left') ? 'flex-start' : numPos.endsWith('right') ? 'flex-end' : 'center';
    setPageOverlay(
      <div className="wm-preview-layer">
        {text.trim() && (
          tiled ? (
            <div className="wm-tiled-grid" style={{ color, opacity: opacity / 100 }}>
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} style={{ transform: `rotate(${-angle}deg)`, fontSize: `${Math.max(12, fontSize * 0.55)}px` }}>
                  {text.trim()}
                </span>
              ))}
            </div>
          ) : (
            <span
              className="wm-center-text"
              style={{
                color,
                opacity: opacity / 100,
                fontSize: `${Math.max(16, fontSize * 0.85)}px`,
                transform: `rotate(${-angle}deg)`,
              }}
            >
              {text.trim()}
            </span>
          )
        )}
        {numbers && (
          <div className="wm-num-preview" style={{ justifyContent: align, [isTop ? 'top' : 'bottom']: '3%' }}>
            <span>{numLabel}</span>
          </div>
        )}
      </div>
    );
    return () => setPageOverlay(null);
  }, [doc, text, fontSize, opacity, angle, color, tiled, numbers, startAt, numPos, numFmt, page, pageCount, setPageOverlay]);

  return (
    <>
      <NeedDoc doc={doc} />
      <label className="field"><span>Watermark text (leave empty for none)</span>
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="two-col">
        <label className="field"><span>Size: {fontSize}pt</span>
          <input type="range" min="16" max="80" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
        </label>
        <label className="field"><span>Opacity: {opacity}%</span>
          <input type="range" min="5" max="75" value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
        </label>
      </div>
      <div className="two-col">
        <label className="field"><span>Angle: {angle} deg</span>
          <input type="range" min="-60" max="60" value={angle} onChange={(e) => setAngle(Number(e.target.value))} />
        </label>
        <label className="field"><span>Colour</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
      </div>
      <div className="check-row">
        <input id="wm-tiled" type="checkbox" checked={tiled} onChange={(e) => setTiled(e.target.checked)} />
        <label htmlFor="wm-tiled">Tile watermark across entire page</label>
      </div>
      <div className="check-row">
        <input id="numbers" type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} />
        <label htmlFor="numbers">Add page numbers</label>
      </div>
      {numbers && (
        <>
          <div className="two-col">
            <label className="field"><span>Start at</span>
              <input type="number" min="0" value={startAt} onChange={(e) => setStartAt(Number(e.target.value))} />
            </label>
            <label className="field"><span>Position</span>
              <select value={numPos} onChange={(e) => setNumPos(e.target.value)}>
                <option value="bottom-center">Bottom center</option>
                <option value="bottom-right">Bottom right</option>
                <option value="bottom-left">Bottom left</option>
                <option value="top-right">Top right</option>
              </select>
            </label>
          </div>
          <label className="field"><span>Format</span>
            <select value={numFmt} onChange={(e) => setNumFmt(e.target.value)}>
              <option value="{page}">1, 2, 3</option>
              <option value="Page {page} of {total}">Page 1 of N</option>
              <option value="{page} / {total}">1 / N</option>
            </select>
          </label>
        </>
      )}
      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { watermarkAndNumbers } = await ops();
          const out = await watermarkAndNumbers(doc.bytes, {
            watermarkText: text,
            pageNumbers: numbers,
            startAt,
            opacity: opacity / 100,
            angle,
            fontSize,
            color,
            tiled,
            numberPosition: numPos,
            numberFormat: numFmt,
          });
          replaceDoc(out, `${baseName(doc.name)}-watermarked.pdf`, 'Watermark and page numbers applied.');
        })}>
        Apply to all pages
      </button>
    </>
  );
}
