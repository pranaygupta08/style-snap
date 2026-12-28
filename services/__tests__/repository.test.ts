import { describe, it, expect } from 'vitest';
import { LocalWardrobeRepository } from '../repository';
import { ClothingCategory, ClothingItem } from '../../types';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

const user = { uid: 'u1', email: 'test@example.com' };

const sampleItem: ClothingItem = {
  id: 'item-1',
  imageUrl: 'data:image/jpeg;base64,abc',
  category: ClothingCategory.TOP,
  color: 'Black',
  description: 'Black cotton tee',
  tags: ['casual'],
  dateAdded: 1_700_000_000_000,
  wearScore: 100,
};

describe('LocalWardrobeRepository', () => {
  it('supports adding, updating, and deleting items', async () => {
    const repo = new LocalWardrobeRepository(createMemoryStorage());

    await repo.addItem(user, sampleItem);
    expect(await repo.loadItems(user)).toHaveLength(1);

    await repo.updateItem(user, sampleItem.id, { wearScore: 0 });
    const [updated] = await repo.loadItems(user);
    expect(updated.wearScore).toBe(0);

    await repo.deleteItem(user, updated);
    expect(await repo.loadItems(user)).toHaveLength(0);
  });

  it('supports creating, updating, and deleting collections', async () => {
    const repo = new LocalWardrobeRepository(createMemoryStorage());

    const col = await repo.createCollection(user, 'Summer');
    expect(col.name).toBe('Summer');
    expect(col.itemIds).toEqual([]);

    await repo.updateCollection(user, col.id, { name: 'Spring', itemIds: [sampleItem.id] });
    const [loaded] = await repo.loadCollections(user);
    expect(loaded.name).toBe('Spring');
    expect(loaded.itemIds).toEqual([sampleItem.id]);

    await repo.deleteCollection(user, col.id);
    expect(await repo.loadCollections(user)).toHaveLength(0);
  });
});
