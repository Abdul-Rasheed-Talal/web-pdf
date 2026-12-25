// Recent files, local-only and opt-in (privacy decision, 2026-12-25):
// storing document bytes in the browser is useful but sensitive, so
// recents are OFF by default. When the user turns them on, the opened
// original (never edits) is stored in this browser's IndexedDB only —
// never uploaded, no account, no sync. Caps keep storage bounded:
// at most 8 files, 25 MB each, 50 MB total, oldest evicted first.
// Turning the toggle off or pressing "Clear recents" deletes everything.
// Pure list logic is separated from storage so caps/eviction are unit
// tested in Node; the IndexedDB backend is a thin wrapper.

export const RECENT_LIMITS = {
  maxItems: 8,
  maxItemBytes: 25 * 1024 * 1024,
  maxTotalBytes: 50 * 1024 * 1024,
};

export const recentId = (name, size) => `${String(name || 'document.pdf')}::${size}`;

/**
 * Insert/update one recent (metadata only here; bytes live in storage).
 * Returns { list, evictedIds, stored, reason } — stored:false when the
 * file is over the per-item cap (metadata is not kept either, so the list
 * never promises a reopen it cannot do).
 */
export function upsertRecent(list, item, limits = RECENT_LIMITS) {
  const entry = {
    id: item.id || recentId(item.name, item.size),
    name: String(item.name || 'document.pdf'),
    size: Number(item.size) || 0,
    tool: String(item.tool || ''),
    lastOpened: Number.isFinite(Number(item.lastOpened)) && item.lastOpened != null ? Number(item.lastOpened) : Date.now(),
  };
  if (entry.size > limits.maxItemBytes) {
    return { list: [...list], evictedIds: [], stored: false,
      reason: `Files over ${Math.round(limits.maxItemBytes / 1048576)} MB are not kept in recents.` };
  }
  let next = [entry, ...list.filter((r) => r.id !== entry.id)]
    .sort((a, b) => b.lastOpened - a.lastOpened);
  const evictedIds = [];
  while (next.length > limits.maxItems) evictedIds.push(next.pop().id);
  let total = next.reduce((sum, r) => sum + r.size, 0);
  while (total > limits.maxTotalBytes && next.length > 1) {
    const evicted = next.pop();
    evictedIds.push(evicted.id);
    total -= evicted.size;
  }
  return { list: next, evictedIds, stored: next.some((r) => r.id === entry.id), reason: '' };
}

/**
 * Store over a backend { getAll(), put(record), delete(id), clear() }.
 * Records hold metadata + bytes (Uint8Array/ArrayBuffer). list() strips
 * bytes so the UI never holds every file in memory.
 */
export function createRecentsStore(backend, limits = RECENT_LIMITS) {
  return {
    async list() {
      const all = await backend.getAll();
      return all
        .map(({ bytes, ...meta }) => meta)
        .sort((a, b) => b.lastOpened - a.lastOpened);
    },
    async save({ name, bytes, tool }) {
      const size = bytes?.length ?? bytes?.byteLength ?? 0;
      const current = await this.list();
      const { list, evictedIds, stored, reason } = upsertRecent(
        current, { name, size, tool, lastOpened: Date.now() }, limits);
      if (!stored) return { stored, reason, list: current };
      const entry = list.find((r) => r.id === recentId(name, size));
      await backend.put({ ...entry, bytes });
      for (const id of evictedIds) await backend.delete(id);
      return { stored, reason, list };
    },
    async getBytes(id) {
      const all = await backend.getAll();
      const record = all.find((r) => r.id === id);
      if (!record?.bytes) return null;
      return record.bytes instanceof Uint8Array ? record.bytes : new Uint8Array(record.bytes);
    },
    async remove(id) { await backend.delete(id); return this.list(); },
    async clear() { await backend.clear(); return []; },
  };
}

/** In-memory backend (tests, and fallback where IndexedDB is unavailable). */
export function memoryBackend() {
  const map = new Map();
  return {
    async getAll() { return [...map.values()]; },
    async put(record) { map.set(record.id, record); },
    async delete(id) { map.delete(id); },
    async clear() { map.clear(); },
  };
}

/** IndexedDB backend — this browser only, database "bytpaper-recents". */
export function indexedDbBackend() {
  if (typeof indexedDB === 'undefined') return null;
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open('bytpaper-recents', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('files', mode);
        const req = fn(tx.objectStore('files'));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  };
  return {
    getAll: () => run('readonly', (s) => s.getAll()),
    put: (record) => run('readwrite', (s) => s.put(record)),
    delete: (id) => run('readwrite', (s) => s.delete(id)),
    clear: () => run('readwrite', (s) => s.clear()),
  };
}

let sharedStore = null;
/** App-wide store; null when IndexedDB is unavailable (recents disabled). */
export function recentsStore() {
  if (!sharedStore) {
    const backend = indexedDbBackend();
    sharedStore = backend ? createRecentsStore(backend) : null;
  }
  return sharedStore;
}
