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
import * as FirebaseService from '../services/firebase';
import { clearImageCache } from '../services/imageCache';
import { RepositoryUser } from '../services/repository';

export type VaultStatus = 'DISABLED' | 'LOADING' | 'NEEDS_SETUP' | 'LOCKED' | 'UNLOCKED';

export function useVault(user: RepositoryUser | null, isCloudEnabled: boolean) {
  const [status, setStatus] = useState<VaultStatus>(isCloudEnabled ? 'LOADING' : 'DISABLED');
  const [metadata, setMetadata] = useState<VaultMetadata | null>(null);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string | null>(null);
  const [awaitingPassphraseReset, setAwaitingPassphraseReset] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadVault = async () => {
      if (!isCloudEnabled || !user) {
        clearImageCache();
        setVaultKey(null);
        setMetadata(null);
        setStatus(isCloudEnabled ? 'LOADING' : 'DISABLED');
        return;
      }

      setStatus('LOADING');
      try {
        const loaded = await FirebaseService.getVaultMetadataFromCloud(user.uid);
        if (cancelled) return;
        setMetadata(loaded);
        setVaultKey(null);
        setStatus(loaded ? 'LOCKED' : 'NEEDS_SETUP');
      } catch (err) {
        console.error('Failed to load vault metadata', err);
        if (!cancelled) {
          setStatus('NEEDS_SETUP');
        }
      }
    };

    loadVault();
    return () => {
      cancelled = true;
    };
  }, [user, isCloudEnabled]);

  const setupVault = useCallback(
    async (passphrase: string): Promise<{ recoveryCode: string }> => {
      if (!user) throw new Error('Must be signed in to set up your encryption vault.');

      const key = await generateVaultKey();
      const recoveryCode = generateRecoveryCode();
      const newMetadata = await createVaultMetadata(key, passphrase, recoveryCode);
      await FirebaseService.saveVaultMetadataToCloud(user.uid, newMetadata);

      setMetadata(newMetadata);
      setVaultKey(key);
      setPendingRecoveryCode(recoveryCode);
      setStatus('UNLOCKED');
      return { recoveryCode };
    },
    [user],
  );

  const unlockWithPassphrase = useCallback(
    async (passphrase: string): Promise<void> => {
      if (!metadata) throw new Error('Vault is not initialized yet.');
      const key = await unlockVaultWithPassphrase(metadata, passphrase);
      setVaultKey(key);
      setStatus('UNLOCKED');
    },
    [metadata],
  );

  const unlockWithRecovery = useCallback(
    async (recoveryCode: string): Promise<CryptoKey> => {
      if (!metadata) throw new Error('Vault is not initialized yet.');
      const key = await unlockVaultWithRecoveryCode(metadata, recoveryCode);
      setVaultKey(key);
      setAwaitingPassphraseReset(true);
      setStatus('UNLOCKED');
      return key;
    },
    [metadata],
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

  const lockVault = useCallback(() => {
    clearImageCache();
    setVaultKey(null);
    setPendingRecoveryCode(null);
    setAwaitingPassphraseReset(false);
    if (metadata) {
      setStatus('LOCKED');
    } else if (isCloudEnabled) {
      setStatus('NEEDS_SETUP');
    }
  }, [metadata, isCloudEnabled]);

  return {
    status,
    metadata,
    vaultKey,
    pendingRecoveryCode,
    awaitingPassphraseReset,
    acknowledgeRecoveryCode,
    skipPassphraseReset,
    setupVault,
    unlockWithPassphrase,
    unlockWithRecovery,
    updatePassphrase,
    lockVault,
  };
}
