import { describe, it, expect } from 'vitest';
import {
  clearReferencePhoto,
  loadReferencePhoto,
  ReferencePhotoAdapter,
  saveReferencePhoto,
} from '../referencePhotoStore';

function createMemoryAdapter(): ReferencePhotoAdapter {
  const store = new Map<string, string>();
  return {
    get: async (uid) => store.get(uid) ?? null,
    set: async (uid, dataUrl) => {
      store.set(uid, dataUrl);
    },
    delete: async (uid) => {
      store.delete(uid);
    },
  };
}

describe('referencePhotoStore (on-device selfie)', () => {
  it('saves, loads, isolates per user, and deletes cleanly', async () => {
    const adapter = createMemoryAdapter();
    const selfie = 'data:image/jpeg;base64,selfie123';

    await saveReferencePhoto('user-1', selfie, adapter);
    expect(await loadReferencePhoto('user-1', adapter)).toBe(selfie);
    expect(await loadReferencePhoto('user-2', adapter)).toBeNull();

    await clearReferencePhoto('user-1', adapter);
    expect(await loadReferencePhoto('user-1', adapter)).toBeNull();
  });
});
