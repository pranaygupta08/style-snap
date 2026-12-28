import { ClothingItem, Collection } from '../types';
import * as FirebaseService from './firebase';

export interface RepositoryUser {
  uid: string;
  email: string;
}

export interface WardrobeRepository {
  loadItems(user: RepositoryUser): Promise<ClothingItem[]>;
  addItem(user: RepositoryUser, item: ClothingItem): Promise<ClothingItem>;
  updateItem(user: RepositoryUser, itemId: string, updates: Partial<ClothingItem>): Promise<void>;
  deleteItem(user: RepositoryUser, item: ClothingItem): Promise<void>;

  loadCollections(user: RepositoryUser): Promise<Collection[]>;
  createCollection(user: RepositoryUser, name: string): Promise<Collection>;
  updateCollection(
    user: RepositoryUser,
    colId: string,
    updates: Partial<Collection>,
  ): Promise<void>;
  deleteCollection(user: RepositoryUser, colId: string): Promise<void>;
}

/**
 * Cloud repository backed by Firebase Firestore + Cloud Storage.
 */
export class FirestoreWardrobeRepository implements WardrobeRepository {
  async loadItems(user: RepositoryUser): Promise<ClothingItem[]> {
    return FirebaseService.getItemsFromCloud(user.uid);
  }

  async addItem(user: RepositoryUser, item: ClothingItem): Promise<ClothingItem> {
    let imageUrl = item.imageUrl;
    if (imageUrl.startsWith('data:')) {
      imageUrl = await FirebaseService.uploadImageToCloud(user.uid, imageUrl);
    }
    return FirebaseService.saveItemToCloud(user.uid, { ...item, imageUrl });
  }

  async updateItem(
    _user: RepositoryUser,
    itemId: string,
    updates: Partial<ClothingItem>,
  ): Promise<void> {
    await FirebaseService.updateItemInCloud(itemId, updates);
  }

  async deleteItem(_user: RepositoryUser, item: ClothingItem): Promise<void> {
    const tasks: Promise<unknown>[] = [FirebaseService.deleteItemFromCloud(item.id)];
    if (item.imageUrl && item.imageUrl.startsWith('http')) {
      tasks.push(FirebaseService.deleteImageFromCloud(item.imageUrl));
    }
    await Promise.allSettled(tasks);
  }

  async loadCollections(user: RepositoryUser): Promise<Collection[]> {
    return FirebaseService.getCollectionsFromCloud(user.uid);
  }

  async createCollection(user: RepositoryUser, name: string): Promise<Collection> {
    return FirebaseService.saveCollectionToCloud(user.uid, name);
  }

  async updateCollection(
    _user: RepositoryUser,
    colId: string,
    updates: Partial<Collection>,
  ): Promise<void> {
    await FirebaseService.updateCollectionInCloud(colId, updates);
  }

  async deleteCollection(_user: RepositoryUser, colId: string): Promise<void> {
    await FirebaseService.deleteCollectionFromCloud(colId);
  }
}

/**
 * Local fallback repository using a provided Storage-compatible API (defaults to localStorage).
 * Keeps offline mode working and testable in Node without browser globals.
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

  async updateItem(
    user: RepositoryUser,
    itemId: string,
    updates: Partial<ClothingItem>,
  ): Promise<void> {
    const items = await this.loadItems(user);
    const updated = items.map((item) => (item.id === itemId ? { ...item, ...updates } : item));
    this.writeJson(this.itemsKey(user), updated);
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
