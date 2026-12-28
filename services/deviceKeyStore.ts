import { toNonExtractableKey } from './crypto';

const DB_NAME = 'stylesnap_vault_keystore';
const STORE_NAME = 'keys';
const DB_VERSION = 1;

export interface KeyStoreAdapter {
  get(userId: string): Promise<CryptoKey | null>;
  set(userId: string, key: CryptoKey): Promise<void>;
  delete(userId: string): Promise<void>;
}

function openKeyStoreDB(): Promise<IDBDatabase> {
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

const indexedDbAdapter: KeyStoreAdapter = {
  async get(userId) {
    if (typeof indexedDB === 'undefined') return null;
    const db = await openKeyStoreDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(userId);
      req.onsuccess = () => resolve((req.result as CryptoKey | undefined) ?? null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  },
  async set(userId, key) {
    if (typeof indexedDB === 'undefined') return;
    const db = await openKeyStoreDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(key, userId);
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
    const db = await openKeyStoreDB();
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

/**
 * Saves the Vault Key for a user on this trusted device.
 * Always converts the key to NON-EXTRACTABLE before persisting so raw key bytes
 * cannot be read back out by JavaScript.
 */
export async function saveDeviceVaultKey(
  userId: string,
  key: CryptoKey,
  adapter: KeyStoreAdapter = indexedDbAdapter,
): Promise<void> {
  try {
    const safeKey = await toNonExtractableKey(key);
    await adapter.set(userId, safeKey);
  } catch (err) {
    console.warn('Could not persist device vault key:', err);
  }
}

export async function loadDeviceVaultKey(
  userId: string,
  adapter: KeyStoreAdapter = indexedDbAdapter,
): Promise<CryptoKey | null> {
  try {
    const key = await adapter.get(userId);
    if (!key) return null;
    // Defensive guarantee: only accept non-extractable keys from storage.
    if (key.extractable) {
      await adapter.delete(userId);
      return null;
    }
    return key;
  } catch (err) {
    console.warn('Could not load device vault key:', err);
    return null;
  }
}

export async function clearDeviceVaultKey(
  userId: string,
  adapter: KeyStoreAdapter = indexedDbAdapter,
): Promise<void> {
  try {
    await adapter.delete(userId);
  } catch (err) {
    console.warn('Could not clear device vault key:', err);
  }
}
