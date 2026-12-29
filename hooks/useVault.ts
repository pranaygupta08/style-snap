import { useCallback, useEffect, useState } from 'react';
import {
  createVaultMetadata,
  generateRecoveryCode,
  generateVaultKey,
  rewrapPassphraseSlot,
  unlockVaultWithPassphrase,
  unlockVaultWithRecoveryCode,
  VaultMetadata,
} from '../services/crypto';
import {
  clearDeviceVaultKey,
  loadDeviceVaultKey,
  saveDeviceVaultKey,
} from '../services/deviceKeyStore';
import * as FirebaseService from '../services/firebase';
import { clearImageCache } from '../services/imageCache';
import { RepositoryUser } from '../services/repository';

export type VaultStatus = 'DISABLED' | 'LOADING' | 'NEEDS_SETUP' | 'LOCKED' | 'UNLOCKED' | 'ERROR';

export function useVault(user: RepositoryUser | null, isCloudEnabled: boolean) {
  const [status, setStatus] = useState<VaultStatus>(isCloudEnabled ? 'LOADING' : 'DISABLED');
  const [metadata, setMetadata] = useState<VaultMetadata | null>(null);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [rememberedOnDevice, setRememberedOnDevice] = useState(false);
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string | null>(null);
  const [awaitingPassphraseReset, setAwaitingPassphraseReset] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadVault = async () => {
      if (!isCloudEnabled || !user) {
        clearImageCache();
        setVaultKey(null);
        setMetadata(null);
        setLoadError(null);
        setRememberedOnDevice(false);
        setStatus(isCloudEnabled ? 'LOADING' : 'DISABLED');
        return;
      }

      setStatus('LOADING');
      setLoadError(null);
      try {
        const loaded = await FirebaseService.getVaultMetadataFromCloud(user.uid);
        if (cancelled) return;
        setMetadata(loaded);

        if (!loaded) {
          setVaultKey(null);
          setRememberedOnDevice(false);
          setStatus('NEEDS_SETUP');
          return;
        }

        // Smooth Zero-Knowledge: auto-unlock if a non-extractable key is cached on this device.
        const cachedKey = await loadDeviceVaultKey(user.uid);
        if (cancelled) return;

        if (cachedKey) {
          setVaultKey(cachedKey);
          setRememberedOnDevice(true);
          setStatus('UNLOCKED');
        } else {
          setVaultKey(null);
          setRememberedOnDevice(false);
          setStatus('LOCKED');
        }
      } catch (err) {
        console.error('Failed to load vault metadata', err);
        if (!cancelled) {
          // CRITICAL: Never fall back to NEEDS_SETUP on a transient cloud error,
          // otherwise creating a "new" vault would overwrite existing key slots.
          setVaultKey(null);
          setRememberedOnDevice(false);
          setLoadError(
            err instanceof Error
              ? err.message
              : 'Could not reach your Encryption Vault. Please check your connection and retry.',
          );
          setStatus('ERROR');
        }
      }
    };

    loadVault();
    return () => {
      cancelled = true;
    };
  }, [user, isCloudEnabled, loadAttempt]);

  const retryLoadVault = useCallback(() => {
    setLoadAttempt((prev) => prev + 1);
  }, []);

  const setupVault = useCallback(
    async (
      passphrase: string,
      rememberDevice: boolean = true,
    ): Promise<{ recoveryCode: string }> => {
      if (!user) throw new Error('Must be signed in to set up your encryption vault.');
      if (status !== 'NEEDS_SETUP' || metadata) {
        throw new Error(
          'An encryption vault already exists or could not be verified. Please unlock or retry loading.',
        );
      }

      const key = await generateVaultKey();
      const recoveryCode = generateRecoveryCode();
      const newMetadata = await createVaultMetadata(key, passphrase, recoveryCode);
      await FirebaseService.saveVaultMetadataToCloud(user.uid, newMetadata);

      if (rememberDevice) {
        await saveDeviceVaultKey(user.uid, key);
        setRememberedOnDevice(true);
      } else {
        await clearDeviceVaultKey(user.uid);
        setRememberedOnDevice(false);
      }

      setMetadata(newMetadata);
      setVaultKey(key);
      setPendingRecoveryCode(recoveryCode);
      setStatus('UNLOCKED');
      return { recoveryCode };
    },
    [user, status, metadata],
  );

  const unlockWithPassphrase = useCallback(
    async (passphrase: string, rememberDevice: boolean = true): Promise<void> => {
      if (!user || !metadata) throw new Error('Vault is not initialized yet.');
      const key = await unlockVaultWithPassphrase(metadata, passphrase);

      if (rememberDevice) {
        await saveDeviceVaultKey(user.uid, key);
        setRememberedOnDevice(true);
      } else {
        await clearDeviceVaultKey(user.uid);
        setRememberedOnDevice(false);
      }

      setVaultKey(key);
      setStatus('UNLOCKED');
    },
    [user, metadata],
  );

  const unlockWithRecovery = useCallback(
    async (recoveryCode: string, rememberDevice: boolean = true): Promise<CryptoKey> => {
      if (!user || !metadata) throw new Error('Vault is not initialized yet.');
      const key = await unlockVaultWithRecoveryCode(metadata, recoveryCode);

      if (rememberDevice) {
        await saveDeviceVaultKey(user.uid, key);
        setRememberedOnDevice(true);
      } else {
        await clearDeviceVaultKey(user.uid);
        setRememberedOnDevice(false);
      }

      setVaultKey(key);
      setAwaitingPassphraseReset(true);
      setStatus('UNLOCKED');
      return key;
    },
    [user, metadata],
  );

  const updatePassphrase = useCallback(
    async (newPassphrase: string, activeKey?: CryptoKey): Promise<void> => {
      if (!user || !metadata) throw new Error('Vault is not initialized.');
      const keyToWrap = activeKey ?? vaultKey;
      if (!keyToWrap) throw new Error('Vault must be unlocked first.');

      const updated = await rewrapPassphraseSlot(metadata, keyToWrap, newPassphrase);
      await FirebaseService.saveVaultMetadataToCloud(user.uid, updated);
      setMetadata(updated);
      setAwaitingPassphraseReset(false);
    },
    [user, metadata, vaultKey],
  );

  const acknowledgeRecoveryCode = useCallback(() => {
    setPendingRecoveryCode(null);
  }, []);

  const skipPassphraseReset = useCallback(() => {
    setAwaitingPassphraseReset(false);
  }, []);

  const lockVault = useCallback(async () => {
    clearImageCache();
    if (user) {
      await clearDeviceVaultKey(user.uid);
    }
    setVaultKey(null);
    setRememberedOnDevice(false);
    setPendingRecoveryCode(null);
    setAwaitingPassphraseReset(false);
    if (metadata) {
      setStatus('LOCKED');
    } else if (isCloudEnabled) {
      setStatus('NEEDS_SETUP');
    }
  }, [user, metadata, isCloudEnabled]);

  return {
    status,
    metadata,
    vaultKey,
    loadError,
    rememberedOnDevice,
    pendingRecoveryCode,
    awaitingPassphraseReset,
    retryLoadVault,
    acknowledgeRecoveryCode,
    skipPassphraseReset,
    setupVault,
    unlockWithPassphrase,
    unlockWithRecovery,
    updatePassphrase,
    lockVault,
  };
}
