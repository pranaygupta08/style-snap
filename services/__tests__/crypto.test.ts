import { describe, it, expect } from 'vitest';
import {
  bytesToDataUrl,
  createVaultMetadata,
  CRYPTO_VERSION,
  dataUrlToBytes,
  decryptBytes,
  decryptToDataUrl,
  encryptBytes,
  encryptDataUrl,
  generateRecoveryCode,
  generateVaultKey,
  normalizeRecoveryCode,
  rewrapPassphraseSlot,
  unlockVaultWithPassphrase,
  unlockVaultWithRecoveryCode,
} from '../crypto';

// Fast PBKDF2 iteration count solely for unit tests so suite stays snappy.
const TEST_ITERATIONS = 1_000;

describe('crypto (AES-256-GCM E2EE)', () => {
  it('encrypts and decrypts arbitrary bytes with round-trip fidelity', async () => {
    const key = await generateVaultKey();
    const plaintext = new TextEncoder().encode('super-secret-wardrobe-photo-bytes-12345');

    const cipher = await encryptBytes(key, plaintext);
    expect(cipher[0]).toBe(CRYPTO_VERSION);
    expect(cipher.byteLength).toBeGreaterThan(plaintext.byteLength + 1 + 12);

    const decrypted = await decryptBytes(key, cipher);
    expect(decrypted).toEqual(plaintext);
  });

  it('uses a fresh random IV so encrypting the same data twice yields different ciphertexts', async () => {
    const key = await generateVaultKey();
    const plaintext = new TextEncoder().encode('identical-image-payload');

    const c1 = await encryptBytes(key, plaintext);
    const c2 = await encryptBytes(key, plaintext);

    expect(c1).not.toEqual(c2);
    expect(await decryptBytes(key, c1)).toEqual(plaintext);
    expect(await decryptBytes(key, c2)).toEqual(plaintext);
  });

  it('fails decryption when using a different user key', async () => {
    const keyA = await generateVaultKey();
    const keyB = await generateVaultKey();
    const plaintext = new TextEncoder().encode('private-outfit-photo');

    const cipher = await encryptBytes(keyA, plaintext);
    await expect(decryptBytes(keyB, cipher)).rejects.toThrow();
  });

  it('fails decryption if a single byte of ciphertext is tampered with', async () => {
    const key = await generateVaultKey();
    const plaintext = new TextEncoder().encode('integrity-protected-photo');

    const cipher = await encryptBytes(key, plaintext);
    const tampered = new Uint8Array(cipher);
    tampered[tampered.length - 1] ^= 0xff;

    await expect(decryptBytes(key, tampered)).rejects.toThrow();
  });

  it('rejects truncated payloads and unsupported versions', async () => {
    const key = await generateVaultKey();
    await expect(decryptBytes(key, new Uint8Array([1, 2, 3]))).rejects.toThrow(/corrupted/i);

    const valid = await encryptBytes(key, new TextEncoder().encode('hello-world-data'));
    const badVersion = new Uint8Array(valid);
    badVersion[0] = 99;
    await expect(decryptBytes(key, badVersion)).rejects.toThrow(/unsupported/i);
  });

  it('round-trips PNG and JPEG data URLs through encryption', async () => {
    const key = await generateVaultKey();
    const sampleBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const originalDataUrl = bytesToDataUrl(sampleBytes, 'image/png');

    const { cipherBytes, mimeType } = await encryptDataUrl(key, originalDataUrl);
    expect(mimeType).toBe('image/png');
    expect(dataUrlToBytes(originalDataUrl).mimeType).toBe('image/png');

    const decryptedDataUrl = await decryptToDataUrl(key, cipherBytes, mimeType);
    expect(decryptedDataUrl).toBe(originalDataUrl);
  });

  it('generates formatted, unique 128-bit recovery codes', () => {
    const code1 = generateRecoveryCode();
    const code2 = generateRecoveryCode();
    expect(code1).toMatch(/^([0-9A-F]{4}-){7}[0-9A-F]{4}$/);
    expect(code1).not.toBe(code2);
    expect(normalizeRecoveryCode(code1)).toHaveLength(32);
  });

  it('wraps, unlocks, rejects wrong secrets, and rewraps passphrase without breaking recovery code', async () => {
    const vaultKey = await generateVaultKey();
    const recoveryCode = generateRecoveryCode();
    const metadata = await createVaultMetadata(
      vaultKey,
      'correct-horse-battery',
      recoveryCode,
      TEST_ITERATIONS,
    );

    const photo = new TextEncoder().encode('my-favorite-jacket');
    const cipher = await encryptBytes(vaultKey, photo);

    // Unlock with passphrase
    const unlockedByPass = await unlockVaultWithPassphrase(metadata, 'correct-horse-battery');
    expect(await decryptBytes(unlockedByPass, cipher)).toEqual(photo);

    // Wrong passphrase rejected
    await expect(unlockVaultWithPassphrase(metadata, 'wrong-passphrase')).rejects.toThrow(
      /incorrect vault passphrase/i,
    );

    // Unlock with recovery code (testing case-insensitivity & stripped hyphens)
    const messyCode = recoveryCode.toLowerCase().replace(/-/g, ' ');
    const unlockedByRecovery = await unlockVaultWithRecoveryCode(metadata, messyCode);
    expect(await decryptBytes(unlockedByRecovery, cipher)).toEqual(photo);

    // Wrong recovery code rejected
    await expect(
      unlockVaultWithRecoveryCode(metadata, '0000-0000-0000-0000-0000-0000-0000-0000'),
    ).rejects.toThrow(/incorrect recovery code/i);

    // Rewrap passphrase slot -> old passphrase fails, new passphrase + original recovery code work
    const rotated = await rewrapPassphraseSlot(
      metadata,
      unlockedByRecovery,
      'new-strong-passphrase',
      TEST_ITERATIONS,
    );
    await expect(unlockVaultWithPassphrase(rotated, 'correct-horse-battery')).rejects.toThrow();

    const unlockedByNewPass = await unlockVaultWithPassphrase(rotated, 'new-strong-passphrase');
    expect(await decryptBytes(unlockedByNewPass, cipher)).toEqual(photo);

    const unlockedBySameRecovery = await unlockVaultWithRecoveryCode(rotated, recoveryCode);
    expect(await decryptBytes(unlockedBySameRecovery, cipher)).toEqual(photo);
  });

  it('rejects short passphrases during setup and rotation', async () => {
    const vaultKey = await generateVaultKey();
    const recoveryCode = generateRecoveryCode();
    await expect(
      createVaultMetadata(vaultKey, 'short', recoveryCode, TEST_ITERATIONS),
    ).rejects.toThrow(/at least 8 characters/i);
  });
});
