import React from 'react';

export const ops = () => import('./pdfOps.js');

export function download(bytes, name, type = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const baseName = (name) => (name || 'document.pdf').replace(/\.pdf$/i, '');

export const fmtSize = (n) => (
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`
);

export const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function NeedDoc({ doc }) {
  if (doc) return null;
  return (
    <p className="need-doc">
      <strong>Open a PDF first</strong> from the workspace, start a blank PDF, or try the built-in sample.
    </p>
  );
}

export function FileList({ files, setFiles, firstName }) {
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
          <span className="fname">{(firstName ? i + 2 : i + 1)}. {f.name} ({fmtSize(f.bytes.length)})</span>
          <button type="button" aria-label={`Move ${f.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>Up</button>
          <button type="button" aria-label={`Move ${f.name} down`} disabled={i === files.length - 1} onClick={() => move(i, 1)}>Dn</button>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>x</button>
        </li>
      ))}
    </ul>
  );
}
