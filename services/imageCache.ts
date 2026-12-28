/**
 * In-memory cache of decrypted object URLs so encrypted photos are fetched
 * and decrypted at most once per session and cleanly revoked on vault lock/logout.
 */

const objectUrlCache = new Map<string, string>();
const inFlightCache = new Map<string, Promise<string>>();

export function getCachedObjectUrl(key: string): string | undefined {
  return objectUrlCache.get(key);
}

export function setCachedObjectUrl(key: string, bytes: Uint8Array, mimeType: string): string {
  const existing = objectUrlCache.get(key);
  if (existing) return existing;

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(key, url);
  return url;
}

export function getInFlightDecryption(key: string): Promise<string> | undefined {
  return inFlightCache.get(key);
}

export function setInFlightDecryption(key: string, promise: Promise<string>): void {
  inFlightCache.set(key, promise);
  promise.finally(() => {
    inFlightCache.delete(key);
  });
}

export function revokeCachedObjectUrl(key: string): void {
  const url = objectUrlCache.get(key);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrlCache.delete(key);
  }
}

export function clearImageCache(): void {
  for (const url of objectUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  objectUrlCache.clear();
  inFlightCache.clear();
}
