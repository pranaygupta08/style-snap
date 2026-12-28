/**
 * On-device-only storage for the user's reference selfie (IndexedDB).
 * The selfie is NEVER uploaded to Firebase Storage and can be deleted anytime.
 * It is only sent transiently in memory to `/api/detect-items` during import.
 */

const DB_NAME = 'stylesnap_local_media';
const STORE_NAME = 'reference_photos';
const DB_VERSION = 1;

export interface ReferencePhotoAdapter {
  get(userId: string): Promise<string | null>;
  set(userId: string, dataUrl: string): Promise<void>;
  delete(userId: string): Promise<void>;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const indexedDbAdapter: ReferencePhotoAdapter = {
  async get(userId) {
    if (typeof indexedDB === 'undefined') return null;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(userId);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  },
  async set(userId, dataUrl) {
    if (typeof indexedDB === 'undefined') return;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(dataUrl, userId);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    });
  },
  async delete(userId) {
    if (typeof indexedDB === 'undefined') return;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).delete(userId);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    });
  },
};

export async function saveReferencePhoto(
  userId: string,
  dataUrl: string,
  adapter: ReferencePhotoAdapter = indexedDbAdapter,
): Promise<void> {
  await adapter.set(userId, dataUrl);
}

export async function loadReferencePhoto(
  userId: string,
  adapter: ReferencePhotoAdapter = indexedDbAdapter,
): Promise<string | null> {
  try {
    return await adapter.get(userId);
  } catch {
    return null;
  }
}

export async function clearReferencePhoto(
  userId: string,
  adapter: ReferencePhotoAdapter = indexedDbAdapter,
): Promise<void> {
  try {
    await adapter.delete(userId);
  } catch {
    // Ignore storage errors when clearing optional local media.
  }
}
