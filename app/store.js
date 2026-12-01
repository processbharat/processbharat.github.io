// Tiny IndexedDB key-value store. Phones often reload the tab when you switch to the
// Claude app and back, so everything (text, audio, images) is saved here.

const DB = 'process-bharat-app';
const STORE = 'kv';
let dbp = null;

function open() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
  return dbp;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
  });
}

export async function get(key) {
  try { return await tx('readonly', (s) => s.get(key)); } catch { return undefined; }
}
export async function set(key, value) {
  try { await tx('readwrite', (s) => s.put(value, key)); } catch (e) { console.warn('save fail', key, e); }
}
export async function del(key) {
  try { await tx('readwrite', (s) => s.delete(key)); } catch { /* ignore */ }
}
export async function keys() {
  try { return (await tx('readonly', (s) => s.getAllKeys())) || []; } catch { return []; }
}
