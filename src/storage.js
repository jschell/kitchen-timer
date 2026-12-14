const DB = 'family-kitchen-timer', STORE = 'gatherings';
export class StaleRevisionError extends Error { constructor() { super('This gathering changed in another tab. Export your edits or reload the saved version before continuing.'); } }
export function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => db.close(); resolve(db); };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Close other kitchen timer tabs to finish opening local storage.'));
  });
}
export async function listGatherings() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE), req = tx.objectStore(STORE).getAll();
    tx.oncomplete = () => { db.close(); resolve(req.result.sort((a, b) => b.updatedAt - a.updatedAt)); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
export async function saveGathering(g, expectedRevision = g.revision) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
    let error, saved;
    const req = store.get(g.id);
    req.onsuccess = () => {
      if ((req.result?.revision ?? 0) !== expectedRevision) { error = new StaleRevisionError(); tx.abort(); return; }
      saved = { ...structuredClone(g), revision: expectedRevision + 1, updatedAt: Date.now() };
      store.put(saved);
    };
    tx.oncomplete = () => { db.close(); resolve(saved); };
    tx.onabort = tx.onerror = () => { db.close(); reject(error ?? tx.error ?? Error('Local save failed.')); };
  });
}
export async function deleteGathering(id, revision) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE); let error;
    const req = store.get(id);
    req.onsuccess = () => {
      if (req.result?.revision !== revision) { error = new StaleRevisionError(); tx.abort(); } else store.delete(id);
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = tx.onerror = () => { db.close(); reject(error ?? tx.error); };
  });
}
