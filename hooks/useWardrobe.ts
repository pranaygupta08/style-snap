import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClothingItem, Collection } from '../types';
import { createWardrobeRepository, RepositoryUser } from '../services/repository';
import { calculateNextWearScore } from '../services/wearScore';
import { useToast } from '../components/Toast';

export function useWardrobe(user: RepositoryUser | null, isCloudEnabled: boolean) {
  const { showToast } = useToast();
  const repo = useMemo(() => createWardrobeRepository(isCloudEnabled), [isCloudEnabled]);

  const [wardrobe, setWardrobe] = useState<ClothingItem[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      if (!user) {
        setWardrobe([]);
        setCollections([]);
        setPermissionError(null);
        return;
      }

      setIsLoadingData(true);
      setPermissionError(null);
      try {
        const [items, cols] = await Promise.all([
          repo.loadItems(user),
          repo.loadCollections(user),
        ]);
        if (!cancelled) {
          setWardrobe(items);
          setCollections(cols);
        }
      } catch (e: unknown) {
        const err = e as { code?: string };
        console.error('Failed to load wardrobe data', e);
        if (!cancelled) {
          if (err.code === 'permission-denied' || err.code === 'storage/unauthorized') {
            setPermissionError('Missing Permissions: Check Firestore & Storage Rules');
          }
          showToast('Could not load your wardrobe from the cloud.', 'error');
        }
      } finally {
        if (!cancelled) setIsLoadingData(false);
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [user, repo, showToast]);

  /**
   * Adds an item optimistically, persists it, and links it to targetCollectionId
   * using the REAL persisted ID (fixing the v1 temp-ID collection bug).
   * Rolls back UI state if saving fails.
   */
  const addItem = useCallback(
    async (item: ClothingItem, targetCollectionId?: string): Promise<boolean> => {
      if (!user) return false;

      const tempId = item.id;
      setWardrobe((prev) => [item, ...prev]);
      setPermissionError(null);

      try {
        const savedItem = await repo.addItem(user, item);
        // Replace optimistic item with persisted item (real Firestore doc ID + Storage URL).
        setWardrobe((prev) => prev.map((i) => (i.id === tempId ? savedItem : i)));

        if (targetCollectionId) {
          const targetCol = collections.find((c) => c.id === targetCollectionId);
          if (targetCol) {
            const nextItemIds = targetCol.itemIds.includes(savedItem.id)
              ? targetCol.itemIds
              : [...targetCol.itemIds, savedItem.id];

            setCollections((prev) =>
              prev.map((c) =>
                c.id === targetCollectionId ? { ...c, itemIds: nextItemIds } : c,
              ),
            );

            try {
              await repo.updateCollection(user, targetCollectionId, { itemIds: nextItemIds });
            } catch (colErr) {
              console.error('Failed to link item to collection', colErr);
              showToast('Item saved, but could not add it to the selected collection.', 'error');
            }
          }
        }

        showToast('Item saved to your wardrobe.', 'success');
        return true;
      } catch (e: unknown) {
        const err = e as { code?: string; message?: string };
        console.error('Save item failed', e);
        // Roll back optimistic addition so UI never diverges from storage.
        setWardrobe((prev) => prev.filter((i) => i.id !== tempId));

        if (err.code === 'storage/unauthorized' || err.code === 'permission-denied') {
          setPermissionError('Permission Denied: Check Firebase Rules');
          showToast('Permission denied while saving item. Check Firebase Rules.', 'error');
        } else {
          showToast(err.message || 'Failed to save item. Please try again.', 'error');
        }
        return false;
      }
    },
    [user, repo, collections, showToast],
  );

  const updateItem = useCallback(
    async (itemId: string, updates: Partial<ClothingItem>) => {
      if (!user) return;
      const previous = wardrobe;
      setWardrobe((prev) =>
        prev.map((item) => (item.id === itemId ? { ...item, ...updates } : item)),
      );

      try {
        await repo.updateItem(user, itemId, updates);
      } catch (e) {
        console.error('Failed to update item', e);
        setWardrobe(previous);
        showToast('Failed to update item. Changes reverted.', 'error');
      }
    },
    [user, repo, wardrobe, showToast],
  );

  const deleteItem = useCallback(
    async (itemId: string) => {
      if (!user) return;
      const itemToDelete = wardrobe.find((i) => i.id === itemId);
      if (!itemToDelete) return;

      const prevWardrobe = wardrobe;
      const prevCollections = collections;

      setWardrobe((prev) => prev.filter((i) => i.id !== itemId));
      const affectedCols = collections.filter((c) => c.itemIds.includes(itemId));
      setCollections((prev) =>
        prev.map((col) => ({
          ...col,
          itemIds: col.itemIds.filter((id) => id !== itemId),
        })),
      );

      try {
        await Promise.all([
          repo.deleteItem(user, itemToDelete),
          ...affectedCols.map((c) =>
            repo.updateCollection(user, c.id, {
              itemIds: c.itemIds.filter((id) => id !== itemId),
            }),
          ),
        ]);
        showToast('Item deleted.', 'info');
      } catch (e) {
        console.error('Failed to delete item', e);
        setWardrobe(prevWardrobe);
        setCollections(prevCollections);
        showToast('Failed to delete item. Please try again.', 'error');
      }
    },
    [user, repo, wardrobe, collections, showToast],
  );

  const createCollection = useCallback(
    async (name: string) => {
      if (!user) return;
      const tempId = crypto.randomUUID();
      const optimistic: Collection = {
        id: tempId,
        userId: user.uid,
        name,
        itemIds: [],
        createdAt: Date.now(),
      };
      setCollections((prev) => [...prev, optimistic]);

      try {
        const saved = await repo.createCollection(user, name);
        setCollections((prev) => prev.map((c) => (c.id === tempId ? saved : c)));
      } catch (e) {
        console.error('Failed to create collection', e);
        setCollections((prev) => prev.filter((c) => c.id !== tempId));
        showToast('Failed to create collection.', 'error');
      }
    },
    [user, repo, showToast],
  );

  const renameCollection = useCallback(
    async (id: string, newName: string) => {
      if (!user) return;
      const prevCollections = collections;
      setCollections((prev) => prev.map((c) => (c.id === id ? { ...c, name: newName } : c)));

      try {
        await repo.updateCollection(user, id, { name: newName });
      } catch (e) {
        console.error('Failed to rename collection', e);
        setCollections(prevCollections);
        showToast('Failed to rename collection.', 'error');
      }
    },
    [user, repo, collections, showToast],
  );

  const deleteCollection = useCallback(
    async (id: string) => {
      if (!user) return;
      const prevCollections = collections;
      setCollections((prev) => prev.filter((c) => c.id !== id));

      try {
        await repo.deleteCollection(user, id);
      } catch (e) {
        console.error('Failed to delete collection', e);
        setCollections(prevCollections);
        showToast('Failed to delete collection.', 'error');
      }
    },
    [user, repo, collections, showToast],
  );

  const toggleItemCollection = useCallback(
    async (itemId: string, collectionId: string) => {
      if (!user) return;
      const col = collections.find((c) => c.id === collectionId);
      if (!col) return;

      const isPresent = col.itemIds.includes(itemId);
      const newItemIds = isPresent
        ? col.itemIds.filter((id) => id !== itemId)
        : [...col.itemIds, itemId];

      const prevCollections = collections;
      setCollections((prev) =>
        prev.map((c) => (c.id === collectionId ? { ...c, itemIds: newItemIds } : c)),
      );

      try {
        await repo.updateCollection(user, collectionId, { itemIds: newItemIds });
      } catch (e) {
        console.error('Failed to update collection membership', e);
        setCollections(prevCollections);
        showToast('Failed to update collection.', 'error');
      }
    },
    [user, repo, collections, showToast],
  );

  const acceptOutfit = useCallback(
    async (itemIds: string[]) => {
      if (!user) return;
      const now = Date.now();
      const prevWardrobe = wardrobe;
      const updates: { id: string; changes: Partial<ClothingItem> }[] = [];

      const nextWardrobe = wardrobe.map((item) => {
        if (!itemIds.includes(item.id)) return item;
        const wearScore = calculateNextWearScore(item.wearScore, item.lastWornDate, now);
        const changes = { wearScore, lastWornDate: now };
        updates.push({ id: item.id, changes });
        return { ...item, ...changes };
      });

      setWardrobe(nextWardrobe);

      try {
        await Promise.all(updates.map((u) => repo.updateItem(user, u.id, u.changes)));
      } catch (e) {
        console.error('Failed to persist wear scores', e);
        setWardrobe(prevWardrobe);
        showToast('Could not update wear scores. Changes reverted.', 'error');
      }
    },
    [user, repo, wardrobe, showToast],
  );

  return {
    wardrobe,
    collections,
    isLoadingData,
    permissionError,
    addItem,
    updateItem,
    deleteItem,
    createCollection,
    renameCollection,
    deleteCollection,
    toggleItemCollection,
    acceptOutfit,
  };
}
