// IndexedDB storage. Everything (trips, documents as Blobs, settings) stays in this browser.
const DB_NAME = 'perdiem-pwa';
const DB_VERSION = 1;
let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) {
        const s = db.createObjectStore('files', { keyPath: 'id' });
        s.createIndex('tripId', 'tripId', { unique: false });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('schedules')) db.createObjectStore('schedules', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  });
}

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// Trips
export const getTrips = () => tx('trips', 'readonly', (t) => wrap(t.objectStore('trips').getAll()));
export const getTrip = (id) => tx('trips', 'readonly', (t) => wrap(t.objectStore('trips').get(id)));
export const putTrip = (trip) => {
  trip.updatedAt = new Date().toISOString();
  return tx('trips', 'readwrite', (t) => wrap(t.objectStore('trips').put(trip)));
};
export const deleteTrip = (id) => tx(['trips', 'files'], 'readwrite', async (t) => {
  t.objectStore('trips').delete(id);
  const idx = t.objectStore('files').index('tripId');
  const keys = await wrap(idx.getAllKeys(id));
  keys.forEach((k) => t.objectStore('files').delete(k));
});

// Files (documents)
export const getFiles = (tripId) => tx('files', 'readonly', (t) => wrap(t.objectStore('files').index('tripId').getAll(tripId)));
export const getAllFiles = () => tx('files', 'readonly', (t) => wrap(t.objectStore('files').getAll()));
export const getFile = (id) => tx('files', 'readonly', (t) => wrap(t.objectStore('files').get(id)));
export const putFile = (file) => tx('files', 'readwrite', (t) => wrap(t.objectStore('files').put(file)));
/** Merge a patch into a stored document (keeps its blob). */
export const updateFile = (id, patch) => tx('files', 'readwrite', async (t) => {
  const store = t.objectStore('files');
  const rec = await wrap(store.get(id));
  if (!rec) return null;
  Object.assign(rec, patch);
  store.put(rec);
  const { blob, thumb, ...meta } = rec;
  return meta;
});
export const deleteFile = (id) => tx('files', 'readwrite', (t) => wrap(t.objectStore('files').delete(id)));
/** File metadata without loading blobs into the UI layer. */
export async function getFileMeta(tripId) {
  const files = await getFiles(tripId);
  return files.map(({ blob, thumb, ...meta }) => ({ ...meta, hasThumb: !!thumb }));
}

// Key-value settings
export const getKV = async (key, fallback = null) => {
  const row = await tx('kv', 'readonly', (t) => wrap(t.objectStore('kv').get(key)));
  return row ? row.value : fallback;
};
export const setKV = (key, value) => tx('kv', 'readwrite', (t) => wrap(t.objectStore('kv').put({ key, value })));

// User-imported rate schedules
export const getSchedules = () => tx('schedules', 'readonly', (t) => wrap(t.objectStore('schedules').getAll()));
export const putSchedule = (s) => tx('schedules', 'readwrite', (t) => wrap(t.objectStore('schedules').put(s)));
export const deleteSchedule = (id) => tx('schedules', 'readwrite', (t) => wrap(t.objectStore('schedules').delete(id)));

export async function clearAll() {
  await tx(['trips', 'files', 'schedules', 'kv'], 'readwrite', (t) => {
    ['trips', 'files', 'schedules'].forEach((s) => t.objectStore(s).clear());
    // keep kv except calculator scratch & fx cache
    t.objectStore('kv').clear();
  });
}

export async function storageInfo() {
  const out = { persisted: null, usage: null, quota: null };
  if (navigator.storage?.persisted) out.persisted = await navigator.storage.persisted();
  if (navigator.storage?.estimate) {
    const e = await navigator.storage.estimate();
    out.usage = e.usage; out.quota = e.quota;
  }
  return out;
}

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      return await navigator.storage.persist();
    }
    return true;
  } catch { return false; }
}
