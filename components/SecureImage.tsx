import React, { useEffect, useState } from 'react';
import { Lock, Loader2, ImageOff } from 'lucide-react';
import { ClothingItem } from '../types';
import { decryptBytes } from '../services/crypto';
import * as FirebaseService from '../services/firebase';
import {
  getCachedObjectUrl,
  getInFlightDecryption,
  setCachedObjectUrl,
  setInFlightDecryption,
} from '../services/imageCache';

interface SecureImageProps {
  item: ClothingItem;
  vaultKey: CryptoKey | null;
  alt?: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  onRequestUnlock?: () => void;
}

export const SecureImage: React.FC<SecureImageProps> = ({
  item,
  vaultKey,
  alt,
  className = '',
  loading = 'lazy',
  onRequestUnlock,
}) => {
  const isEncrypted = Boolean(item.encrypted && item.storagePath);
  const cacheKey = item.storagePath || '';
  const cachedUrl = isEncrypted && vaultKey ? getCachedObjectUrl(cacheKey) : undefined;

  const [fetched, setFetched] = useState<{ key: string; url: string } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isEncrypted || !vaultKey || !item.storagePath || cachedUrl) {
      return;
    }

    let cancelled = false;
    const existingPromise = getInFlightDecryption(cacheKey);
    const decryptPromise =
      existingPromise ??
      (async () => {
        const cipherBytes = await FirebaseService.downloadBlobFromCloud(item.storagePath!);
        const plainBytes = await decryptBytes(vaultKey, cipherBytes);
        return setCachedObjectUrl(cacheKey, plainBytes, item.imageMimeType || 'image/jpeg');
      })();

    if (!existingPromise) {
      setInFlightDecryption(cacheKey, decryptPromise);
    }

    decryptPromise
      .then((url) => {
        if (!cancelled) {
          setFetched({ key: cacheKey, url });
        }
      })
      .catch((err) => {
        console.error('Failed to decrypt image', err);
        if (!cancelled) {
          setFailedKey(cacheKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isEncrypted, cacheKey, cachedUrl, item.storagePath, item.imageMimeType, vaultKey]);

  const effectiveUrl = isEncrypted
    ? cachedUrl ?? (fetched?.key === cacheKey ? fetched.url : null)
    : item.imageUrl || null;
  const error = isEncrypted && failedKey === cacheKey && !cachedUrl;

  if (isEncrypted && !vaultKey) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRequestUnlock?.();
        }}
        className={`flex flex-col items-center justify-center bg-gray-900 text-gray-400 hover:text-pink-400 transition-colors ${className}`}
        title="Unlock Vault to view photo"
      >
        <Lock className="w-6 h-6 mb-1" />
        <span className="text-[10px] font-medium">Locked</span>
      </button>
    );
  }

  if (error) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gray-900 text-gray-500 ${className}`}
      >
        <ImageOff className="w-6 h-6 mb-1" />
        <span className="text-[10px]">Decrypt failed</span>
      </div>
    );
  }

  if (!effectiveUrl) {
    return (
      <div
        className={`flex items-center justify-center bg-gray-900 text-gray-600 ${className}`}
      >
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <img
      src={effectiveUrl}
      alt={alt ?? item.description}
      loading={loading}
      className={className}
    />
  );
};
