import { ClothingItem, Collection } from '../types';
import { encryptDataUrl } from './crypto';
import * as FirebaseService from './firebase';

export interface RepositoryUser {
  uid: string;
  email: string;
}

export interface WardrobeRepository {
  loadItems(user: RepositoryUser): Promise<ClothingItem[]>;
  addItem(user: RepositoryUser, item: ClothingItem, vaultKey?: CryptoKey | null): Promise<ClothingItem>;
  updateItem(user: RepositoryUser, itemId: string, updates: Partial<ClothingItem>): Promise<void>;
  replaceItemImage(
    user: RepositoryUser,
    item: ClothingItem,
    newDataUrl: string,
    vaultKey?: CryptoKey | null,
  ): Promise<ClothingItem>;
  deleteItem(user: RepositoryUser, item: ClothingItem): Promise<void>;
  migrateLegacyItem(
    user: RepositoryUser,
    item: ClothingItem,
    vaultKey: CryptoKey,
  ): Promise<ClothingItem>;

  loadCollections(user: RepositoryUser): Promise<Collection[]>;
  createCollection(user: RepositoryUser, name: string): Promise<Collection>;
  updateCollection(
    user: RepositoryUser,
    colId: string,
    updates: Partial<Collection>,
  ): Promise<void>;
  deleteCollection(user: RepositoryUser, colId: string): Promise<void>;
}

export interface CloudStorageAdapter {
  getItems(userId: string): Promise<ClothingItem[]>;
  saveItem(userId: string, item: ClothingItem): Promise<ClothingItem>;
  updateItem(itemId: string, updates: Partial<ClothingItem>): Promise<void>;
  deleteItem(itemId: string): Promise<void>;
  uploadEncryptedBlob(userId: string, cipherBytes: Uint8Array): Promise<string>;
  downloadBlob(storagePath: string): Promise<Uint8Array>;
  deleteStorageObject(pathOrUrl: string): Promise<void>;
  getCollections(userId: string): Promise<Collection[]>;
  saveCollection(userId: string, name: string): Promise<Collection>;
  updateCollection(colId: string, updates: Partial<Collection>): Promise<void>;
  deleteCollection(colId: string): Promise<void>;
  fetchLegacyImageBytes(url: string): Promise<{ bytes: Uint8Array; mimeType: string }>;
}

const defaultCloudAdapter: CloudStorageAdapter = {
  getItems: FirebaseService.getItemsFromCloud,
  saveItem: FirebaseService.saveItemToCloud,
  updateItem: FirebaseService.updateItemInCloud,
  deleteItem: FirebaseService.deleteItemFromCloud,
  uploadEncryptedBlob: FirebaseService.uploadEncryptedBlobToCloud,
  downloadBlob: FirebaseService.downloadBlobFromCloud,
  deleteStorageObject: FirebaseService.deleteStorageObjectFromCloud,
  getCollections: FirebaseService.getCollectionsFromCloud,
  saveCollection: FirebaseService.saveCollectionToCloud,
  updateCollection: FirebaseService.updateCollectionInCloud,
  deleteCollection: FirebaseService.deleteCollectionFromCloud,
  fetchLegacyImageBytes: async (url: string) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Could not download legacy image for encryption.');
    const blob = await res.blob();
    const buffer = await blob.arrayBuffer();
    return { bytes: new Uint8Array(buffer), mimeType: blob.type || 'image/jpeg' };
  },
};

/**
 * Cloud repository backed by Firebase Firestore + authenticated Cloud Storage.
 * Encrypts every new photo client-side with AES-256-GCM before upload and stores
 * ONLY the Storage path (never a public ?token= download URL).
 */
export class FirestoreWardrobeRepository implements WardrobeRepository {
  constructor(private readonly adapter: CloudStorageAdapter = defaultCloudAdapter) {}

  async loadItems(user: RepositoryUser): Promise<ClothingItem[]> {
    return this.adapter.getItems(user.uid);
  }

  async addItem(
    user: RepositoryUser,
    item: ClothingItem,
    vaultKey?: CryptoKey | null,
  ): Promise<ClothingItem> {
    if (!vaultKey) {
      throw new Error('Unlock your Encryption Vault before uploading photos.');
    }

    const { cipherBytes, mimeType } = await encryptDataUrl(vaultKey, item.imageUrl);
    const storagePath = await this.adapter.uploadEncryptedBlob(user.uid, cipherBytes);

    const encryptedRecord: ClothingItem = {
      ...item,
      imageUrl: '', // Never store public download URLs or plaintext image data in Firestore.
      storagePath,
      imageMimeType: mimeType,
      encrypted: true,
    };

    return this.adapter.saveItem(user.uid, encryptedRecord);
  }

  async migrateLegacyItem(
    user: RepositoryUser,
    item: ClothingItem,
    vaultKey: CryptoKey,
  ): Promise<ClothingItem> {
    if (item.encrypted && item.storagePath) {
      return item;
    }

    const legacyUrl = item.imageUrl;
    if (!legacyUrl) {
      throw new Error(`Item "${item.description}" has no image to encrypt.`);
    }

    const { bytes, mimeType } = await this.adapter.fetchLegacyImageBytes(legacyUrl);
    const base64DataUrl = bytesToDataUrlSafe(bytes, mimeType);
    const { cipherBytes } = await encryptDataUrl(vaultKey, base64DataUrl);
    const storagePath = await this.adapter.uploadEncryptedBlob(user.uid, cipherBytes);

    const updates: Partial<ClothingItem> = {
      imageUrl: '',
      storagePath,
      imageMimeType: mimeType,
      encrypted: true,
    };

    await this.adapter.updateItem(item.id, updates);

    // Best-effort cleanup of old unencrypted file.
    if (legacyUrl.startsWith('http')) {
      await this.adapter.deleteStorageObject(legacyUrl);
    }

    return { ...item, ...updates };
  }

  async updateItem(
    _user: RepositoryUser,
    itemId: string,
    updates: Partial<ClothingItem>,
  ): Promise<void> {
    await this.adapter.updateItem(itemId, updates);
  }

  async replaceItemImage(
    user: RepositoryUser,
    item: ClothingItem,
    newDataUrl: string,
    vaultKey?: CryptoKey | null,
  ): Promise<ClothingItem> {
    if (!vaultKey) {
      throw new Error('Unlock your Encryption Vault before updating photos.');
    }

    const { cipherBytes, mimeType } = await encryptDataUrl(vaultKey, newDataUrl);
    const newStoragePath = await this.adapter.uploadEncryptedBlob(user.uid, cipherBytes);

    const updates: Partial<ClothingItem> = {
      imageUrl: '',
      storagePath: newStoragePath,
      imageMimeType: mimeType,
      encrypted: true,
    };

    await this.adapter.updateItem(item.id, updates);

    if (item.storagePath && item.storagePath !== newStoragePath) {
      await this.adapter.deleteStorageObject(item.storagePath);
    } else if (item.imageUrl && item.imageUrl.startsWith('http')) {
      await this.adapter.deleteStorageObject(item.imageUrl);
    }

    return { ...item, ...updates };
  }

  async deleteItem(_user: RepositoryUser, item: ClothingItem): Promise<void> {
    const tasks: Promise<unknown>[] = [this.adapter.deleteItem(item.id)];
    if (item.storagePath) {
      tasks.push(this.adapter.deleteStorageObject(item.storagePath));
    } else if (item.imageUrl && item.imageUrl.startsWith('http')) {
      tasks.push(this.adapter.deleteStorageObject(item.imageUrl));
    }
    await Promise.allSettled(tasks);
  }

  async loadCollections(user: RepositoryUser): Promise<Collection[]> {
    return this.adapter.getCollections(user.uid);
  }

  async createCollection(user: RepositoryUser, name: string): Promise<Collection> {
    return this.adapter.saveCollection(user.uid, name);
  }

  async updateCollection(
    _user: RepositoryUser,
    colId: string,
    updates: Partial<Collection>,
  ): Promise<void> {
    await this.adapter.updateCollection(colId, updates);
  }

  async deleteCollection(_user: RepositoryUser, colId: string): Promise<void> {
    await this.adapter.deleteCollection(colId);
  }
}

function bytesToDataUrlSafe(bytes: Uint8Array, mimeType: string): string {
  if (typeof Buffer !== 'undefined') {
    return `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`;
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

/**
 * Local fallback repository using a Storage-compatible API (defaults to localStorage).
 */
export class LocalWardrobeRepository implements WardrobeRepository {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {}

  private itemsKey(user: RepositoryUser) {
    return `wardrobe_${user.email}`;
  }

  private collectionsKey(user: RepositoryUser) {
    return `collections_${user.email}`;
  }

  private readJson<T>(key: string, fallback: T): T {
    const raw = this.storage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson<T>(key: string, value: T): void {
    try {
      this.storage.setItem(key, JSON.stringify(value));
    } catch {
      throw new Error('Local storage quota exceeded. Please delete some items or sign in online.');
    }
  }

  async loadItems(user: RepositoryUser): Promise<ClothingItem[]> {
    return this.readJson<ClothingItem[]>(this.itemsKey(user), []);
  }

  async addItem(user: RepositoryUser, item: ClothingItem): Promise<ClothingItem> {
    const items = await this.loadItems(user);
    this.writeJson(this.itemsKey(user), [item, ...items]);
    return item;
  }

  async migrateLegacyItem(_user: RepositoryUser, item: ClothingItem): Promise<ClothingItem> {
    return item;
  }

  async updateItem(
    user: RepositoryUser,
    itemId: string,
    updates: Partial<ClothingItem>,
  ): Promise<void> {
    const items = await this.loadItems(user);
    const updated = items.map((item) => (item.id === itemId ? { ...item, ...updates } : item));
    this.writeJson(this.itemsKey(user), updated);
  }

  async replaceItemImage(
    user: RepositoryUser,
    item: ClothingItem,
    newDataUrl: string,
  ): Promise<ClothingItem> {
    const updatedItem: ClothingItem = { ...item, imageUrl: newDataUrl };
    await this.updateItem(user, item.id, { imageUrl: newDataUrl });
    return updatedItem;
  }

  async deleteItem(user: RepositoryUser, item: ClothingItem): Promise<void> {
    const items = await this.loadItems(user);
    this.writeJson(
      this.itemsKey(user),
      items.filter((i) => i.id !== item.id),
    );
  }

  async loadCollections(user: RepositoryUser): Promise<Collection[]> {
    return this.readJson<Collection[]>(this.collectionsKey(user), []);
  }

  async createCollection(user: RepositoryUser, name: string): Promise<Collection> {
    const collections = await this.loadCollections(user);
    const newCol: Collection = {
      id: crypto.randomUUID(),
      userId: user.uid,
      name,
      itemIds: [],
      createdAt: Date.now(),
    };
    this.writeJson(this.collectionsKey(user), [...collections, newCol]);
    return newCol;
  }

  async updateCollection(
    user: RepositoryUser,
    colId: string,
    updates: Partial<Collection>,
  ): Promise<void> {
    const collections = await this.loadCollections(user);
    const updated = collections.map((col) => (col.id === colId ? { ...col, ...updates } : col));
    this.writeJson(this.collectionsKey(user), updated);
  }

  async deleteCollection(user: RepositoryUser, colId: string): Promise<void> {
    const collections = await this.loadCollections(user);
    this.writeJson(
      this.collectionsKey(user),
      collections.filter((col) => col.id !== colId),
    );
  }
}

export function createWardrobeRepository(isCloudEnabled: boolean): WardrobeRepository {
  return isCloudEnabled ? new FirestoreWardrobeRepository() : new LocalWardrobeRepository();
}
