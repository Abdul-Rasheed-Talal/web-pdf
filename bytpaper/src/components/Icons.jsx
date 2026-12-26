import React from 'react';

// Custom Signal Ink inline SVG icons: consistent 1.75px stroke, geometric
// square caps echoing the Bytellia byte-block identity, aria-hidden by default.
const base = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'square',
  strokeLinejoin: 'miter',
  'aria-hidden': 'true',
};

export function BrandMark({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="brand-mark">
      <rect width="64" height="64" rx="12" fill="#0A0A0A" />
      <rect x="14" y="10" width="10" height="44" fill="#FAFAF9" />
      <rect x="30" y="10" width="20" height="16" fill="#A3E635" />
      <rect x="30" y="32" width="20" height="22" fill="#FAFAF9" />
    </svg>
  );
}

export function ToolIcon({ name, size = 18 }) {
  const p = { ...base, width: size, height: size };
  switch (name) {
    case 'edit-text':
      return <svg {...p}><path d="M4 6h10M9 6v12M6 18h6M15 14l4.5-4.5 2 2L17 16h-2v-2z" /></svg>;
    case 'add-text':
      return <svg {...p}><path d="M5 6h14M12 6v13M8 19h8" /></svg>;
    case 'insert-image':
      return <svg {...p}><rect x="3" y="4" width="18" height="16" /><circle cx="9" cy="10" r="1.5" /><path d="M21 16l-5-5-4 4-2-2-5 5" /></svg>;
    case 'shapes':
      return <svg {...p}><rect x="3" y="4" width="10" height="10" /><circle cx="16" cy="15" r="5" /></svg>;
    case 'annotate':
      return <svg {...p}><path d="M4 20h16M7 15l9-9 3 3-9 9H7v-3z" /></svg>;
    case 'redact':
      return <svg {...p}><rect x="3" y="4" width="18" height="16" /><path d="M7 9h10M7 13h10M7 13v2h10v-2" fill="currentColor" /></svg>;
    case 'header-footer':
      return <svg {...p}><rect x="4" y="3" width="16" height="18" /><path d="M7 7h10M7 17h10" /></svg>;
    case 'watermark':
      return <svg {...p}><rect x="4" y="3" width="16" height="18" /><path d="M7 15l10-6" /></svg>;
    case 'organize':
      return <svg {...p}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg>;
    case 'merge':
      return <svg {...p}><path d="M6 4v7l6 4 6-4V4M12 15v5M9 17l3 3 3-3" /></svg>;
    case 'split':
      return <svg {...p}><path d="M12 4v16M4 9h5M4 15h5M15 9h5M15 15h5" /></svg>;
    case 'rotate':
      return <svg {...p}><path d="M20 12a8 8 0 1 1-2.3-5.6L20 9M20 4v5h-5" /></svg>;
    case 'crop':
      return <svg {...p}><path d="M6 2v16h16M2 6h16v16" /></svg>;
    case 'sign':
      return <svg {...p}><path d="M3 19h18M4 15c2-6 4-6 5 0 1-4 3-4 4 0 1-2 2-2 4 0" /></svg>;
    case 'forms':
      return <svg {...p}><rect x="3" y="4" width="18" height="16" /><path d="M7 9h10M7 14h6" /></svg>;
    case 'protect':
      return <svg {...p}><rect x="5" y="11" width="14" height="10" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
    case 'unlock':
      return <svg {...p}><rect x="5" y="11" width="14" height="10" /><path d="M8 11V7a4 4 0 0 1 7.6-1.5" /></svg>;
    case 'compress':
      return <svg {...p}><path d="M4 12h6m0 0-3-3m3 3-3 3M20 12h-6m0 0 3-3m-3 3 3 3" /></svg>;
    case 'images-to-pdf':
      return <svg {...p}><rect x="3" y="4" width="12" height="14" /><path d="M15 8h6v12H9v-2" /></svg>;
    case 'pdf-to-images':
      return <svg {...p}><rect x="3" y="4" width="14" height="16" /><path d="M17 12h5m0 0-2.5-2.5M22 12l-2.5 2.5" /></svg>;
    case 'metadata':
      return <svg {...p}><rect x="4" y="3" width="16" height="18" /><path d="M12 11v5M12 8h.01" /></svg>;
    case 'undo':
      return <svg {...p}><path d="M9 7H4v5M4 12a8 8 0 1 1 2 5.3" /></svg>;
    case 'redo':
      return <svg {...p}><path d="M15 7h5v5M20 12a8 8 0 1 0-2 5.3" /></svg>;
    case 'download':
      return <svg {...p}><path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16" /></svg>;
    case 'upload':
      return <svg {...p}><path d="M12 16V5m0 0-4 4m4-4 4 4M4 19h16" /></svg>;
    case 'search':
      return <svg {...p}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.2-4.2" /></svg>;
    case 'grid':
      return <svg {...p}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg>;
    case 'page':
      return <svg {...p}><path d="M6 3h9l4 4v14H6V3zM15 3v4h4" /></svg>;
    case 'sliders':
      return <svg {...p}><path d="M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M11 15v4" /></svg>;
    case 'menu':
      return <svg {...p}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
    case 'close':
      return <svg {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
    case 'sun':
      return <svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></svg>;
    case 'moon':
      return <svg {...p}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>;
    case 'plus':
      return <svg {...p}><path d="M12 5v14M5 12h14" /></svg>;
    case 'minus':
      return <svg {...p}><path d="M5 12h14" /></svg>;
    case 'chevron-left':
      return <svg {...p}><path d="M15 6l-6 6 6 6" /></svg>;
    case 'chevron-right':
      return <svg {...p}><path d="M9 6l6 6-6 6" /></svg>;
    case 'command':
      return <svg {...p}><path d="M6 6h12v12H6zM9 9h6M9 13h4" /></svg>;
    default:
      return <svg {...p}><rect x="4" y="4" width="16" height="16" /></svg>;
  }
}
