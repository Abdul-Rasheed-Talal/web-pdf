import React, { useEffect, useRef, useState } from 'react';
import { ops, download, baseName, NeedDoc } from '../../lib/uiUtils.jsx';

export default function FormSignPanels(props) {
  switch (props.tool) {
    case 'sign': return <SignPanel {...props} />;
    case 'forms': return <FormsPanel {...props} />;
    default: return null;
  }
}

function SignPanel({ doc, page, box, setLivePreview, replaceDoc, run, busy }) {
  const [tab, setTab] = useState('draw');
  const [inkColor, setInkColor] = useState('#101040');
  const [typed, setTyped] = useState('');
  const [uploaded, setUploaded] = useState(null);
  const [padPreviewUrl, setPadPreviewUrl] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [lastAudit, setLastAudit] = useState(null);
  const padRef = useRef(null);
  const drawing = useRef(false);

  const padPos = (e) => {
    const r = padRef.current.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (padRef.current.width / r.width),
      y: (e.clientY - r.top) * (padRef.current.height / r.height),
    };
  };

  const padDown = (e) => {
    drawing.current = true;
    const ctx = padRef.current.getContext('2d');
    const p = padPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    padRef.current.setPointerCapture?.(e.pointerId);
  };

  const padMove = (e) => {
    if (!drawing.current) return;
    const ctx = padRef.current.getContext('2d');
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = inkColor;
    const p = padPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const padUp = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (padRef.current) setPadPreviewUrl(padRef.current.toDataURL('image/png'));
  };

  const clearPad = () => {
    const c = padRef.current;
    if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setPadPreviewUrl('');
  };

  const padPng = () => new Promise((resolve) => {
    const src = padRef.current;
    if (!src) { resolve(null); return; }
    const ctx = src.getContext('2d');
    const data = ctx.getImageData(0, 0, src.width, src.height).data;
    let minX = src.width; let minY = src.height; let maxX = 0; let maxY = 0; let found = false;
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        if (data[(y * src.width + x) * 4 + 3] > 0) {
          found = true;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
    if (!found) { resolve(null); return; }
    const out = document.createElement('canvas');
    out.width = maxX - minX + 12;
    out.height = maxY - minY + 12;
    out.getContext('2d').drawImage(src, minX - 6, minY - 6, out.width, out.height, 0, 0, out.width, out.height);
    out.toBlob(async (blob) => resolve(new Uint8Array(await blob.arrayBuffer())), 'image/png');
  });

  useEffect(() => {
    if (tab === 'draw' && padPreviewUrl) {
      setLivePreview(<img src={padPreviewUrl} alt="Signature preview" className="preview-img" />);
    } else if (tab === 'upload' && uploaded?.previewUrl) {
      setLivePreview(<img src={uploaded.previewUrl} alt="Uploaded signature preview" className="preview-img" />);
    } else if (tab === 'type' && typed.trim()) {
      setLivePreview(<div className="preview-sig-typed">{typed}</div>);
    } else {
      setLivePreview(<div className="preview-placeholder">Signature box</div>);
    }
    return () => setLivePreview(null);
  }, [tab, padPreviewUrl, uploaded, typed, setLivePreview]);

  return (
    <>
      <NeedDoc doc={doc} />
      <p>Drag and resize the signature box directly on page {page + 1}.</p>
      <div className="tabs" role="group" aria-label="Signature method">
        {['draw', 'type', 'upload'].map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t === 'draw' ? 'Draw' : t === 'type' ? 'Type' : 'Upload'}
          </button>
        ))}
      </div>

      {tab === 'draw' && (
        <>
          <div className="row" style={{ marginTop: 'var(--space-3)' }}>
            {[['#0A0A0A', 'Black'], ['#101040', 'Navy'], ['#1D4ED8', 'Blue']].map(([c, lbl]) => (
              <button key={c} type="button" className="btn small" aria-pressed={inkColor === c} onClick={() => setInkColor(c)}>
                {lbl}
              </button>
            ))}
          </div>
          <label className="field"><span>Draw your signature</span></label>
          <canvas
            ref={padRef}
            className="sig-pad"
            width={560}
            height={240}
            aria-label="Signature drawing pad"
            onPointerDown={padDown}
            onPointerMove={padMove}
            onPointerUp={padUp}
          />
          <button type="button" className="btn small block" onClick={clearPad}>Clear pad</button>
        </>
      )}

      {tab === 'type' && (
        <label className="field"><span>Type your signature</span>
          <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your Name" />
        </label>
      )}

      {tab === 'upload' && (
        <label className="field"><span>Signature image (PNG with transparency works best)</span>
          <input
            type="file"
            accept="image/png,image/jpeg"
            style={{ minHeight: 44 }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const bytes = new Uint8Array(await f.arrayBuffer());
              const previewUrl = URL.createObjectURL(f);
              setUploaded({ bytes, type: f.type.includes('png') ? 'png' : 'jpg', name: f.name, previewUrl });
            }}
          />
          {uploaded && <span className="mono">{uploaded.name} ready (stays on this device).</span>}
        </label>
      )}

      <label className="field"><span>Signer name (for audit record, optional)</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Your Name" />
      </label>
      <label className="field"><span>Signer email (optional, audit file only)</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="email@example.com" />
      </label>

      <button type="button" className="btn signal block" disabled={!doc || busy}
        onClick={() => run(async () => {
          const { signPdf } = await ops();
          let imageBytes; let imageType = 'png'; let typedText = '';
          if (tab === 'draw') {
            imageBytes = await padPng();
            if (!imageBytes) throw new Error('Draw your signature in the pad first.');
          } else if (tab === 'upload') {
            if (!uploaded) throw new Error('Choose a signature image first.');
            imageBytes = uploaded.bytes;
            imageType = uploaded.type;
          } else {
            typedText = typed;
            if (!typedText.trim()) throw new Error('Type your signature first.');
          }
          const { bytes, auditJson } = await signPdf(doc.bytes, {
            pageIndex: page,
            x: box?.x ?? 0.6,
            y: box?.y ?? 0.78,
            widthFrac: box?.w ?? 0.28,
            imageBytes,
            imageType,
            typedText,
            signerName: name,
            signerEmail: email,
          });
          setLastAudit({ bytes: auditJson, name: `${baseName(doc.name)}-signature-audit.json` });
          replaceDoc(bytes, `${baseName(doc.name)}-signed.pdf`,
            `Signature placed on page ${page + 1} with embedded SHA-256 audit record.`);
        })}>
        Place signature on page {page + 1}
      </button>
      {lastAudit && (
        <button type="button" className="btn block" onClick={() => download(lastAudit.bytes, lastAudit.name, 'application/json')}>
          Download signature audit JSON
        </button>
      )}
    </>
  );
}

function FormsPanel({ doc, replaceDoc, run, busy }) {
  const [fields, setFields] = useState(null);
  const [scanError, setScanError] = useState('');
  const [values, setValues] = useState({});
  const [flatten, setFlatten] = useState(false);
  const lastCommittedRef = useRef('');
  const autoApplyRef = useRef(null);

  // Auto-detect form fields whenever a document is open.
  useEffect(() => {
    let live = true;
    setScanError('');
    if (!doc) { setFields(null); setValues({}); lastCommittedRef.current = ''; return undefined; }
    ops().then(({ listFormFields }) => listFormFields(doc.bytes))
      .then((found) => {
        if (!live) return;
        const map = Object.fromEntries(found.map((f) => [f.name, f.value]));
        setFields(found);
        setValues(map);
        lastCommittedRef.current = JSON.stringify(map);
      })
      .catch((e) => {
        if (live) setScanError(e?.message || 'Could not inspect form fields.');
      });
    return () => { live = false; };
  }, [doc]);

  // Debounced auto-save for non-flattened form edits so typing updates the PDF live.
  useEffect(() => {
    clearTimeout(autoApplyRef.current);
    if (!doc || !fields?.length || flatten || busy) return undefined;
    const serialized = JSON.stringify(values);
    if (!serialized || serialized === lastCommittedRef.current) return undefined;
    autoApplyRef.current = setTimeout(() => {
      ops().then(({ fillForm }) => fillForm(doc.bytes, values, { flatten: false }))
        .then((out) => {
          lastCommittedRef.current = serialized;
          replaceDoc(out, doc.name.endsWith('-filled.pdf') ? doc.name : `${baseName(doc.name)}-filled.pdf`,
            'Form changes auto-saved to PDF.');
        })
        .catch(() => { /* manual button surfaces any validation error */ });
    }, 700);
    return () => clearTimeout(autoApplyRef.current);
  }, [values, doc, fields, flatten, busy, replaceDoc]);

  return (
    <>
      <NeedDoc doc={doc} />
      {doc && fields === null && !scanError && <p>Scanning document for form fields...</p>}
      {scanError && <p className="honest">{scanError}</p>}
      {fields && fields.length === 0 && (
        <p className="honest">
          No interactive AcroForm fields were found in this PDF. Use Add text to type directly onto the page instead.
        </p>
      )}
      {fields && fields.length > 0 && (
        <>
          <p className="mono">{fields.length} fillable field(s) found.</p>
          {fields.map((f) => (
            <div key={f.name}>
              {f.type === 'checkbox' ? (
                <div className="check-row">
                  <input
                    id={`f-${f.name}`}
                    type="checkbox"
                    checked={!!values[f.name]}
                    onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })}
                  />
                  <label htmlFor={`f-${f.name}`}>{f.name}</label>
                </div>
              ) : f.options ? (
                <label className="field"><span>{f.name}</span>
                  <select value={values[f.name] || ''} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                    <option value="">Select an option</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
              ) : (
                <label className="field"><span>{f.name}</span>
                  <input
                    type="text"
                    value={values[f.name] || ''}
                    onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
                  />
                </label>
              )}
            </div>
          ))}
          <div className="check-row">
            <input id="flatten" type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} />
            <label htmlFor="flatten">Flatten fields after saving (fields become fixed text and can no longer be edited)</label>
          </div>
          <button type="button" className="btn signal block" disabled={busy}
            onClick={() => run(async () => {
              const { fillForm } = await ops();
              replaceDoc(await fillForm(doc.bytes, values, { flatten }),
                `${baseName(doc.name)}-filled.pdf`,
                flatten ? 'Form filled and flattened.' : 'Form filled. Fields remain editable.');
            })}>
            Save filled form
          </button>
        </>
      )}
    </>
  );
}
