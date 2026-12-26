import React, { useEffect, useRef, useState } from 'react';
import { TOOLS, TOOL_CATEGORIES } from '../lib/tools.js';
import { ToolIcon } from './Icons.jsx';

export default function CommandPalette({ open, onClose, onSelectTool, actions }) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const catLabel = Object.fromEntries(TOOL_CATEGORIES.map((c) => [c.id, c.label]));
  const items = [
    ...TOOLS.map((t) => ({
      id: `tool:${t.id}`,
      label: t.name,
      sub: `${catLabel[t.category] || ''} | ${t.shortDesc}`,
      icon: t.id,
      run: () => { onSelectTool(t.id); onClose(); },
    })),
    ...actions.map((a) => ({
      id: `act:${a.id}`,
      label: a.label,
      sub: a.sub || 'Action',
      icon: a.icon || 'command',
      run: () => { a.run(); onClose(); },
    })),
  ].filter((it) => !q || `${it.label} ${it.sub}`.toLowerCase().includes(q));

  const clampedIdx = Math.min(activeIdx, Math.max(0, items.length - 1));

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && items[clampedIdx]) { e.preventDefault(); items[clampedIdx].run(); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Quick tool finder"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="cmd-head">
          <ToolIcon name="search" size={18} />
          <label htmlFor="cmd-search" className="sr-only">Search tools and actions</label>
          <input
            id="cmd-search"
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActiveIdx(0); }}
            placeholder="Jump to any tool or action (e.g. redact, sign, crop, blank)..."
          />
          <button type="button" className="btn small" onClick={onClose} aria-label="Close quick finder">Esc</button>
        </div>
        <ul className="cmd-list" role="listbox" aria-label="Matching tools">
          {items.length === 0 ? (
            <li className="cmd-empty">No matching tools or actions for "{query}".</li>
          ) : (
            items.slice(0, 12).map((it, i) => (
              <li key={it.id} role="option" aria-selected={i === clampedIdx}>
                <button
                  type="button"
                  className={`cmd-item ${i === clampedIdx ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIdx(i)}
                  onClick={it.run}
                >
                  <ToolIcon name={it.icon} size={17} />
                  <span className="cmd-item-text">
                    <strong>{it.label}</strong>
                    <small>{it.sub}</small>
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
