import { describe, it, expect, vi } from 'vitest';
import { CloudStorageAdapter, FirestoreWardrobeRepository } from '../repository';
import { bytesToDataUrl, decryptToDataUrl, generateVaultKey } from '../crypto';
import { ClothingCategory, ClothingItem, Collection } from '../../types';

function createMockCloudAdapter() {
  const blobs = new Map<string, Uint8Array>();
  const items = new Map<string, ClothingItem>();
  const collections = new Map<string, Collection>();
  const deletedObjects: string[] = [];
  let counter = 1;

  const adapter: CloudStorageAdapter = {
    getItems: async () => Array.from(items.values()),
    saveItem: async (_userId, item) => {
      const id = `doc-${counter++}`;
      const saved = { ...item, id };
      items.set(id, saved);
      return saved;
    },
    updateItem: async (itemId, updates) => {
      const existing = items.get(itemId);
      if (existing) items.set(itemId, { ...existing, ...updates });
    },
    deleteItem: async (itemId) => {
      items.delete(itemId);
    },
    uploadEncryptedBlob: async (userId, cipherBytes) => {
      const path = `${userId}/enc/blob-${counter++}.bin`;
      blobs.set(path, new Uint8Array(cipherBytes));
      return path;
    },
    downloadBlob: async (storagePath) => {
      const data = blobs.get(storagePath);
      if (!data) throw new Error('Blob not found');
      return new Uint8Array(data);
    },
    deleteStorageObject: async (pathOrUrl) => {
      deletedObjects.push(pathOrUrl);
      blobs.delete(pathOrUrl);
    },
    getCollections: async () => Array.from(collections.values()),
    saveCollection: async (userId, name) => {
      const id = `col-${counter++}`;
      const col = { id, userId, name, itemIds: [], createdAt: Date.now() };
      collections.set(id, col);
      return col;
    },
    updateCollection: async (colId, updates) => {
      const existing = collections.get(colId);
      if (existing) collections.set(colId, { ...existing, ...updates });
    },
    deleteCollection: async (colId) => {
      collections.delete(colId);
    },
    fetchLegacyImageBytes: vi.fn(async () => ({
      bytes: new Uint8Array([255, 216, 255, 224, 1, 2, 3, 4, 5]),
      mimeType: 'image/jpeg',
    })),
  };

  return { adapter, blobs, items, deletedObjects };
}

const user = { uid: 'user-123', email: 'owner@example.com' };

describe('FirestoreWardrobeRepository (E2EE)', () => {
  it('refuses to upload photos when vault is locked', async () => {
    const { adapter } = createMockCloudAdapter();
    const repo = new FirestoreWardrobeRepository(adapter);

    const item: ClothingItem = {
      id: 'temp-1',
      imageUrl: bytesToDataUrl(new Uint8Array([1, 2, 3, 4]), 'image/png'),
      category: ClothingCategory.TOP,
      color: 'Navy',
      description: 'Navy shirt',
      tags: [],
      dateAdded: Date.now(),
      wearScore: 100,
    };

    await expect(repo.addItem(user, item, null)).rejects.toThrow(/unlock your encryption vault/i);
  });

  it('encrypts before upload, stores zero public URLs, and decrypts only with the owner key', async () => {
    const { adapter, blobs } = createMockCloudAdapter();
    const repo = new FirestoreWardrobeRepository(adapter);
    const ownerKey = await generateVaultKey();
    const intruderKey = await generateVaultKey();

    const rawImageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 10, 20, 30, 40, 50]);
    const originalDataUrl = bytesToDataUrl(rawImageBytes, 'image/png');

    const saved = await repo.addItem(
      user,
      {
        id: 'temp-2',
        imageUrl: originalDataUrl,
        category: ClothingCategory.OUTERWEAR,
        color: 'Black',
        description: 'Leather jacket',
        tags: ['night'],
        dateAdded: Date.now(),
        wearScore: 100,
      },
      ownerKey,
    );

    // Zero public URL stored in Firestore
    expect(saved.imageUrl).toBe('');
    expect(saved.encrypted).toBe(true);
    expect(saved.imageMimeType).toBe('image/png');
    expect(saved.storagePath).toMatch(/^user-123\/enc\/.+\.bin$/);

    // Stored bytes must NOT match plaintext image header
    const storedCipher = blobs.get(saved.storagePath!)!;
    expect(storedCipher).not.toEqual(rawImageBytes);
    expect(storedCipher[0]).toBe(1); // envelope version

    // Owner key decrypts exact image
    const decrypted = await decryptToDataUrl(ownerKey, storedCipher, saved.imageMimeType!);
    expect(decrypted).toBe(originalDataUrl);

    // Intruder key fails
    await expect(
      decryptToDataUrl(intruderKey, storedCipher, saved.imageMimeType!),
    ).rejects.toThrow();
  });

  it('deletes encrypted items by authenticated storagePath', async () => {
    const { adapter, deletedObjects, blobs } = createMockCloudAdapter();
    const repo = new FirestoreWardrobeRepository(adapter);
    const key = await generateVaultKey();

    const saved = await repo.addItem(
      user,
      {
        id: 'temp-3',
        imageUrl: bytesToDataUrl(new Uint8Array([1, 2, 3, 4]), 'image/jpeg'),
        category: ClothingCategory.BOTTOM,
        color: 'Blue',
        description: 'Jeans',
        tags: [],
        dateAdded: Date.now(),
        wearScore: 100,
      },
      key,
    );

    await repo.deleteItem(user, saved);
    expect(deletedObjects).toContain(saved.storagePath);
    expect(blobs.size).toBe(0);
  });

  it('migrates legacy unencrypted ?token= URL items to E2EE and removes the old file', async () => {
    const { adapter, blobs, deletedObjects } = createMockCloudAdapter();
    const repo = new FirestoreWardrobeRepository(adapter);
    const key = await generateVaultKey();

    const legacyUrl = 'https://firebasestorage.googleapis.com/v0/b/test/o/legacy.jpg?alt=media&token=secret';
    const legacyItem: ClothingItem = {
      id: 'legacy-1',
      imageUrl: legacyUrl,
      category: ClothingCategory.SHOES,
      color: 'White',
      description: 'Sneakers',
      tags: [],
      dateAdded: Date.now(),
      wearScore: 90,
    };

    const migrated = await repo.migrateLegacyItem(user, legacyItem, key);

    expect(migrated.encrypted).toBe(true);
    expect(migrated.imageUrl).toBe('');
    expect(migrated.storagePath).toMatch(/^user-123\/enc\/.+\.bin$/);
    expect(deletedObjects).toContain(legacyUrl);

    const cipher = blobs.get(migrated.storagePath!)!;
    const decrypted = await decryptToDataUrl(key, cipher, migrated.imageMimeType!);
    expect(decrypted).toBe(bytesToDataUrl(new Uint8Array([255, 216, 255, 224, 1, 2, 3, 4, 5]), 'image/jpeg'));
  });

  it('replaces an encrypted item image with a new encrypted blob and removes the old one', async () => {
    const { adapter, blobs, deletedObjects } = createMockCloudAdapter();
    const repo = new FirestoreWardrobeRepository(adapter);
    const key = await generateVaultKey();

    const original = await repo.addItem(
      user,
      {
        id: 'temp-4',
        imageUrl: bytesToDataUrl(new Uint8Array([1, 2, 3, 4]), 'image/jpeg'),
        category: ClothingCategory.TOP,
        color: 'Yellow',
        description: 'Yellow polo shirt',
        tags: [],
        dateAdded: Date.now(),
        wearScore: 100,
      },
      key,
    );

    const newCutout = bytesToDataUrl(new Uint8Array([9, 8, 7, 6, 5]), 'image/png');
    const replaced = await repo.replaceItemImage(user, original, newCutout, key);

    expect(replaced.encrypted).toBe(true);
    expect(replaced.imageUrl).toBe('');
    expect(replaced.imageMimeType).toBe('image/png');
    expect(replaced.storagePath).not.toBe(original.storagePath);
    expect(deletedObjects).toContain(original.storagePath);

    const cipher = blobs.get(replaced.storagePath!)!;
    const decrypted = await decryptToDataUrl(key, cipher, replaced.imageMimeType!);
    expect(decrypted).toBe(newCutout);
  });
});
