/**
 * Client-side End-to-End Encryption (E2EE) using the Web Crypto API.
 *
 * - Photos are encrypted in the browser with AES-256-GCM before upload.
 * - Each encryption generates a fresh random 96-bit IV.
 * - Binary envelope format: [version: 1B (0x01)] [iv: 12B] [ciphertext + 16B GCM tag]
 * - The random 256-bit Vault Key is wrapped twice using PBKDF2-SHA256 (310,000 iterations):
 *     1. passphraseSlot  (user-chosen Vault Passphrase)
 *     2. recoverySlot    (one-time 128-bit recovery code)
 * - Unwrapped keys live strictly in memory and are never persisted to disk/localStorage.
 */

export const CRYPTO_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 310_000;
const IV_LENGTH_BYTES = 12;
const SALT_LENGTH_BYTES = 16;

export interface WrappedKeyEnvelope {
  version: 1;
  salt: string; // base64
  iv: string; // base64
  wrappedKey: string; // base64
  iterations: number;
}

export interface VaultMetadata {
  version: 1;
  passphraseSlot: WrappedKeyEnvelope;
  recoverySlot: WrappedKeyEnvelope;
  createdAt: number;
  updatedAt: number;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates a 256-bit AES-GCM Vault Key (extractable so it can be wrapped for recovery).
 */
export async function generateVaultKey(): Promise<CryptoKey> {
  return getSubtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

/**
 * Converts an extractable CryptoKey into a non-extractable CryptoKey.
 * Safe to store in IndexedDB on a trusted device because raw key bytes
 * cannot be exported back out via JavaScript (`exportKey` will reject).
 */
export async function toNonExtractableKey(key: CryptoKey): Promise<CryptoKey> {
  if (!key.extractable) return key;
  const subtle = getSubtle();
  const raw = await subtle.exportKey('raw', key);
  return subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/**
 * Generates a 128-bit recovery code formatted as 8 groups of 4 uppercase hex characters.
 * Example: "A3F9-1C02-88DE-44B1-90FF-2A7E-6C13-D548"
 */
export function generateRecoveryCode(): string {
  const random = new Uint8Array(16);
  globalThis.crypto.getRandomValues(random);
  const hex = Array.from(random, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  return hex.match(/.{1,4}/g)?.join('-') ?? hex;
}

export function normalizeRecoveryCode(input: string): string {
  return input.replace(/[\s-]/g, '').toLowerCase();
}

async function deriveKeyFromSecret(
  secret: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const encoded = new TextEncoder().encode(secret);
  const baseKey = await subtle.importKey('raw', toArrayBuffer(encoded), 'PBKDF2', false, [
    'deriveKey',
  ]);

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBytes(key: CryptoKey, plainBytes: Uint8Array): Promise<Uint8Array> {
  const iv = new Uint8Array(IV_LENGTH_BYTES);
  globalThis.crypto.getRandomValues(iv);

  const encrypted = await getSubtle().encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(plainBytes),
  );
  const cipherBytes = new Uint8Array(encrypted);

  const output = new Uint8Array(1 + IV_LENGTH_BYTES + cipherBytes.byteLength);
  output[0] = CRYPTO_VERSION;
  output.set(iv, 1);
  output.set(cipherBytes, 1 + IV_LENGTH_BYTES);
  return output;
}

export async function decryptBytes(key: CryptoKey, payload: Uint8Array): Promise<Uint8Array> {
  if (payload.byteLength <= 1 + IV_LENGTH_BYTES + 16) {
    throw new Error('Encrypted payload is corrupted or truncated.');
  }
  const version = payload[0];
  if (version !== CRYPTO_VERSION) {
    throw new Error(`Unsupported encryption version: ${version}`);
  }

  const iv = payload.subarray(1, 1 + IV_LENGTH_BYTES);
  const cipherBytes = payload.subarray(1 + IV_LENGTH_BYTES);

  const decrypted = await getSubtle().decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipherBytes),
  );
  return new Uint8Array(decrypted);
}

async function wrapVaultKeyWithSecret(
  vaultKey: CryptoKey,
  secret: string,
  iterations: number,
): Promise<WrappedKeyEnvelope> {
  const subtle = getSubtle();
  const salt = new Uint8Array(SALT_LENGTH_BYTES);
  globalThis.crypto.getRandomValues(salt);

  const iv = new Uint8Array(IV_LENGTH_BYTES);
  globalThis.crypto.getRandomValues(iv);

  const kek = await deriveKeyFromSecret(secret, salt, iterations);
  const rawVaultKey = new Uint8Array(await subtle.exportKey('raw', vaultKey));
  const wrapped = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    kek,
    toArrayBuffer(rawVaultKey),
  );

  return {
    version: CRYPTO_VERSION,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    wrappedKey: bytesToBase64(new Uint8Array(wrapped)),
    iterations,
  };
}

async function unwrapVaultKeyWithSecret(
  envelope: WrappedKeyEnvelope,
  secret: string,
): Promise<CryptoKey> {
  if (envelope.version !== CRYPTO_VERSION) {
    throw new Error(`Unsupported vault envelope version: ${envelope.version}`);
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const wrappedKey = base64ToBytes(envelope.wrappedKey);

  const kek = await deriveKeyFromSecret(secret, salt, envelope.iterations);
  const rawKeyBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    kek,
    toArrayBuffer(wrappedKey),
  );

  return subtle.importKey('raw', rawKeyBuffer, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function createVaultMetadata(
  vaultKey: CryptoKey,
  passphrase: string,
  recoveryCode: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<VaultMetadata> {
  if (passphrase.length < 8) {
    throw new Error('Vault passphrase must be at least 8 characters.');
  }
  const normalizedRecovery = normalizeRecoveryCode(recoveryCode);
  if (normalizedRecovery.length < 16) {
    throw new Error('Invalid recovery code.');
  }

  const [passphraseSlot, recoverySlot] = await Promise.all([
    wrapVaultKeyWithSecret(vaultKey, passphrase, iterations),
    wrapVaultKeyWithSecret(vaultKey, normalizedRecovery, iterations),
  ]);

  const now = Date.now();
  return {
    version: CRYPTO_VERSION,
    passphraseSlot,
    recoverySlot,
    createdAt: now,
    updatedAt: now,
  };
}

export async function unlockVaultWithPassphrase(
  metadata: VaultMetadata,
  passphrase: string,
): Promise<CryptoKey> {
  try {
    return await unwrapVaultKeyWithSecret(metadata.passphraseSlot, passphrase);
  } catch {
    throw new Error('Incorrect vault passphrase.');
  }
}

export async function unlockVaultWithRecoveryCode(
  metadata: VaultMetadata,
  recoveryCode: string,
): Promise<CryptoKey> {
  const normalized = normalizeRecoveryCode(recoveryCode);
  try {
    return await unwrapVaultKeyWithSecret(metadata.recoverySlot, normalized);
  } catch {
    throw new Error('Incorrect recovery code.');
  }
}

export async function rewrapPassphraseSlot(
  metadata: VaultMetadata,
  vaultKey: CryptoKey,
  newPassphrase: string,
  iterations: number = metadata.passphraseSlot.iterations,
): Promise<VaultMetadata> {
  if (newPassphrase.length < 8) {
    throw new Error('New vault passphrase must be at least 8 characters.');
  }
  const passphraseSlot = await wrapVaultKeyWithSecret(vaultKey, newPassphrase, iterations);
  return {
    ...metadata,
    passphraseSlot,
    updatedAt: Date.now(),
  };
}

export function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mimeType: string } {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) {
    return { bytes: base64ToBytes(dataUrl), mimeType: 'image/jpeg' };
  }
  const mimeType = match[1] || 'image/jpeg';
  const payload = match[3] || '';
  return { bytes: base64ToBytes(payload), mimeType };
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

export async function encryptDataUrl(
  vaultKey: CryptoKey,
  dataUrl: string,
): Promise<{ cipherBytes: Uint8Array; mimeType: string }> {
  const { bytes, mimeType } = dataUrlToBytes(dataUrl);
  const cipherBytes = await encryptBytes(vaultKey, bytes);
  return { cipherBytes, mimeType };
}

export async function decryptToDataUrl(
  vaultKey: CryptoKey,
  cipherBytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  const plainBytes = await decryptBytes(vaultKey, cipherBytes);
  return bytesToDataUrl(plainBytes, mimeType);
}
