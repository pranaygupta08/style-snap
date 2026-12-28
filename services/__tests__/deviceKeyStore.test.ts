import { describe, it, expect } from 'vitest';
import {
  decryptBytes,
  encryptBytes,
  generateVaultKey,
  toNonExtractableKey,
} from '../crypto';
import {
  clearDeviceVaultKey,
  KeyStoreAdapter,
  loadDeviceVaultKey,
  saveDeviceVaultKey,
} from '../deviceKeyStore';

function createMemoryKeyStore(): KeyStoreAdapter {
  const store = new Map<string, CryptoKey>();
  return {
    get: async (userId) => store.get(userId) ?? null,
    set: async (userId, key) => {
      store.set(userId, key);
    },
    delete: async (userId) => {
      store.delete(userId);
    },
  };
}

describe('deviceKeyStore (Smooth Zero-Knowledge)', () => {
  it('converts extractable keys to non-extractable keys that still encrypt/decrypt identically', async () => {
    const extractable = await generateVaultKey();
    expect(extractable.extractable).toBe(true);

    const nonExtractable = await toNonExtractableKey(extractable);
    expect(nonExtractable.extractable).toBe(false);

    // JS must NOT be able to export raw bytes from the device key.
    await expect(globalThis.crypto.subtle.exportKey('raw', nonExtractable)).rejects.toThrow();

    const plaintext = new TextEncoder().encode('coat-photo-bytes');
    const cipher = await encryptBytes(extractable, plaintext);
    const decrypted = await decryptBytes(nonExtractable, cipher);
    expect(decrypted).toEqual(plaintext);
  });

  it('persists only non-extractable keys, isolates per user, and clears on lock', async () => {
    const adapter = createMemoryKeyStore();
    const key = await generateVaultKey();

    await saveDeviceVaultKey('user-a', key, adapter);

    const loadedA = await loadDeviceVaultKey('user-a', adapter);
    expect(loadedA).not.toBeNull();
    expect(loadedA?.extractable).toBe(false);

    // Different user cannot access user-a's cached key
    const loadedB = await loadDeviceVaultKey('user-b', adapter);
    expect(loadedB).toBeNull();

    // Clearing on lock/logout removes the key
    await clearDeviceVaultKey('user-a', adapter);
    expect(await loadDeviceVaultKey('user-a', adapter)).toBeNull();
  });

  it('refuses and deletes any extractable key found unexpectedly in storage', async () => {
    const adapter = createMemoryKeyStore();
    const extractable = await generateVaultKey();

    // Simulate tampered/unexpected extractable key placed directly into the store
    await adapter.set('user-x', extractable);

    const result = await loadDeviceVaultKey('user-x', adapter);
    expect(result).toBeNull();
    expect(await adapter.get('user-x')).toBeNull();
  });
});
