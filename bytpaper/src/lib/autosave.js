// Local-only on-device auto-save for the active working PDF draft.
// Stored strictly in this browser's IndexedDB ("bytpaper-autosave"), never
// uploaded or synced, capped at 50 MB, and deleted when the user closes
// the document or clicks Discard draft.

export const AUTOSAVE_MAX_BYTES = 50 * 1024 * 1024;

export function createAutosaveStore(backend, maxBytes = AUTOSAVE_MAX_BYTES) {
  return {
    async save({ bytes, name, tool = 'edit-text', page = 0, editCount = 0 }) {
      if (!bytes?.length) return { saved: false, reason: 'Empty document.' };
      if (bytes.length > maxBytes) {
        return {
          saved: false,
          reason: `Over ${Math.round(maxBytes / 1048576)} MB; use Save PDF to download.`,
        };
      }
      const record = {
        id: 'current',
        bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
        name: String(name || 'document.pdf'),
        tool: String(tool || 'edit-text'),
        page: Math.max(0, Number(page) || 0),
        editCount: Math.max(0, Number(editCount) || 0),
        savedAt: Date.now(),
      };
      await backend.put(record);
      return { saved: true, savedAt: record.savedAt, reason: '' };
    },
    async load() {
      const rec = await backend.get('current');
      if (!rec?.bytes) return null;
      const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
      return {
        bytes,
        name: rec.name || 'document.pdf',
        tool: rec.tool || 'edit-text',
        page: Math.max(0, Number(rec.page) || 0),
        editCount: Math.max(0, Number(rec.editCount) || 0),
        savedAt: Number(rec.savedAt) || Date.now(),
      };
    },
    async clear() {
      await backend.delete('current');
    },
  };
}

export function memoryAutosaveBackend() {
  const map = new Map();
  return {
    async get(id) { return map.get(id) || null; },
    async put(record) { map.set(record.id, record); },
    async delete(id) { map.delete(id); },
  };
}

export function indexedDbAutosaveBackend() {
  if (typeof indexedDB === 'undefined') return null;
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open('bytpaper-autosave', 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('drafts')) {
        req.result.createObjectStore('drafts', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('drafts', mode);
        const req = fn(tx.objectStore('drafts'));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  };
  return {
    get: (id) => run('readonly', (s) => s.get(id)),
    put: (record) => run('readwrite', (s) => s.put(record)),
    delete: (id) => run('readwrite', (s) => s.delete(id)),
  };
}

let sharedAutosave = null;
export function autosaveStore() {
  if (!sharedAutosave) {
    const backend = indexedDbAutosaveBackend();
    sharedAutosave = backend ? createAutosaveStore(backend) : null;
  }
  return sharedAutosave;
}
