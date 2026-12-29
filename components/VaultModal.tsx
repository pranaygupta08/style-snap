import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  KeyRound,
  Copy,
  Check,
  Download,
  AlertTriangle,
  Loader2,
  X,
} from 'lucide-react';
import { VaultStatus } from '../hooks/useVault';

interface VaultModalProps {
  isOpen: boolean;
  status: VaultStatus;
  pendingRecoveryCode?: string | null;
  awaitingPassphraseReset?: boolean;
  onAcknowledgeRecovery?: () => void;
  onSkipPassphraseReset?: () => void;
  onClose?: () => void;
  canDismiss?: boolean;
  onSetup: (passphrase: string, rememberDevice: boolean) => Promise<{ recoveryCode: string }>;
  onUnlock: (passphrase: string, rememberDevice: boolean) => Promise<void>;
  onUnlockWithRecovery: (code: string, rememberDevice: boolean) => Promise<CryptoKey>;
  onUpdatePassphrase: (newPassphrase: string, activeKey?: CryptoKey) => Promise<void>;
}

export const VaultModal: React.FC<VaultModalProps> = ({
  isOpen,
  status,
  pendingRecoveryCode = null,
  awaitingPassphraseReset = false,
  onAcknowledgeRecovery,
  onSkipPassphraseReset,
  onClose,
  canDismiss = false,
  onSetup,
  onUnlock,
  onUnlockWithRecovery,
  onUpdatePassphrase,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);

  const [savedRecoveryAck, setSavedRecoveryAck] = useState(false);
  const [copied, setCopied] = useState(false);

  const [recoveredKey, setRecoveredKey] = useState<CryptoKey | null>(null);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [confirmNewPassphrase, setConfirmNewPassphrase] = useState('');

  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || status === 'ERROR' || status === 'LOADING') return null;

  const isSetup = status === 'NEEDS_SETUP';

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passphrase.length < 8) {
      setError('Passphrase must be at least 8 characters.');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.');
      return;
    }

    setIsBusy(true);
    try {
      await onSetup(passphrase, rememberDevice);
      setPassphrase('');
      setConfirmPassphrase('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create encryption vault.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsBusy(true);
    try {
      if (useRecoveryMode) {
        const key = await onUnlockWithRecovery(recoveryInput, rememberDevice);
        setRecoveredKey(key);
        setRecoveryInput('');
      } else {
        await onUnlock(passphrase, rememberDevice);
        setPassphrase('');
        onClose?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock vault.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleResetPassphraseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassphrase.length < 8) {
      setError('New passphrase must be at least 8 characters.');
      return;
    }
    if (newPassphrase !== confirmNewPassphrase) {
      setError('Passphrases do not match.');
      return;
    }
    setIsBusy(true);
    try {
      await onUpdatePassphrase(newPassphrase, recoveredKey ?? undefined);
      setRecoveredKey(null);
      setNewPassphrase('');
      setConfirmNewPassphrase('');
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update passphrase.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!pendingRecoveryCode) return;
    try {
      await navigator.clipboard.writeText(pendingRecoveryCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically—please select and copy the code manually.');
    }
  };

  const handleDownloadCode = () => {
    if (!pendingRecoveryCode) return;
    const content = [
      'StyleSnapbyPG — Vault Recovery Code',
      '===================================',
      '',
      pendingRecoveryCode,
      '',
      'Keep this code somewhere safe (e.g., your password manager).',
      'StyleSnapbyPG uses zero-knowledge AES-256-GCM encryption.',
      'If you lose both your Vault Passphrase and this Recovery Code,',
      'your encrypted photos cannot be recovered by anyone.',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'stylesnap-recovery-code.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  // Screen 1: Show one-time recovery code immediately after creating vault
  if (pendingRecoveryCode) {
    return (
      <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
        <div className="bg-gray-900 border border-emerald-500/40 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-medium text-white">Save Your Recovery Code</h2>
              <p className="text-xs text-gray-400">Shown once — store it in a safe place</p>
            </div>
          </div>

          <div className="bg-black/60 border border-gray-700 rounded-xl p-4 font-mono text-sm text-emerald-300 tracking-wider text-center select-all break-all">
            {pendingRecoveryCode}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCopyCode}
              className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={handleDownloadCode}
              className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download .txt
            </button>
          </div>

          <div className="bg-amber-950/40 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-200 flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>
              Because your photos are end-to-end encrypted, losing both your passphrase and this
              recovery code means stored photos cannot be recovered by anyone—including us.
            </span>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-gray-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={savedRecoveryAck}
              onChange={(e) => setSavedRecoveryAck(e.target.checked)}
              className="mt-0.5 accent-emerald-500"
            />
            <span>I have saved my recovery code somewhere safe.</span>
          </label>

          <button
            type="button"
            disabled={!savedRecoveryAck}
            onClick={() => {
              setSavedRecoveryAck(false);
              onAcknowledgeRecovery?.();
              onClose?.();
            }}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl font-medium transition-colors"
          >
            Continue to My Encrypted Closet
          </button>
        </div>
      </div>
    );
  }

  // Screen 2: After unlocking with recovery code, optionally set a new passphrase
  if (awaitingPassphraseReset || recoveredKey) {
    return (
      <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
        <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-5">
          <div>
            <h2 className="text-lg font-medium text-white">Vault Recovered!</h2>
            <p className="text-xs text-gray-400 mt-1">
              Set a new Vault Passphrase (your existing recovery code remains valid).
            </p>
          </div>

          {error && (
            <div className="p-3 bg-red-950/60 border border-red-500/40 rounded-xl text-xs text-red-200">
              {error}
            </div>
          )}

          <form onSubmit={handleResetPassphraseSubmit} className="space-y-3">
            <input
              type="password"
              value={newPassphrase}
              onChange={(e) => setNewPassphrase(e.target.value)}
              placeholder="New passphrase (min 8 characters)"
              className="w-full bg-black/50 border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-pink-500"
              required
              minLength={8}
            />
            <input
              type="password"
              value={confirmNewPassphrase}
              onChange={(e) => setConfirmNewPassphrase(e.target.value)}
              placeholder="Confirm new passphrase"
              className="w-full bg-black/50 border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-pink-500"
              required
              minLength={8}
            />
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setRecoveredKey(null);
                  onSkipPassphraseReset?.();
                  onClose?.();
                }}
                className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-xl text-sm"
              >
                Skip for now
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="flex-[2] py-2.5 bg-pink-600 hover:bg-pink-500 text-white rounded-xl text-sm font-medium flex items-center justify-center gap-2"
              >
                {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                Save New Passphrase
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Screen 3: Setup or Unlock
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-5 relative">
        {canDismiss && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 text-gray-500 hover:text-white transition-colors"
            aria-label="Close vault modal"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className="flex items-center gap-3 pr-6">
          <div className="w-11 h-11 rounded-xl bg-pink-500/15 text-pink-400 flex items-center justify-center shrink-0">
            {isSetup ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
          </div>
          <div>
            <h2 className="text-lg font-medium text-white">
              {isSetup ? 'Set Up Photo Encryption Vault' : 'Unlock Photo Vault'}
            </h2>
            <p className="text-xs text-gray-400">
              {isSetup
                ? 'Encrypt every photo on your device before upload'
                : 'Enter your passphrase to decrypt your wardrobe photos'}
            </p>
          </div>
        </div>

        <p className="text-xs text-gray-400 leading-relaxed bg-gray-800/60 border border-gray-700/60 rounded-xl p-3">
          Photos are encrypted with <strong className="text-gray-200">AES-256-GCM</strong> in your
          browser before reaching cloud storage. Your key never leaves your device in plaintext—not
          even StyleSnapbyPG can view your stored photos.
        </p>

        {error && (
          <div className="p-3 bg-red-950/60 border border-red-500/40 rounded-xl text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isSetup ? (
          <form onSubmit={handleSetupSubmit} className="space-y-3">
            <div>
              <label className="text-xs text-gray-400 ml-1 mb-1 block">Vault Passphrase</label>
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full bg-black/50 border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-pink-500"
                required
                minLength={8}
                autoFocus
              />
            </div>
            <div>
              <label className="text-xs text-gray-400 ml-1 mb-1 block">Confirm Passphrase</label>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Re-enter passphrase"
                className="w-full bg-black/50 border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-pink-500"
                required
                minLength={8}
              />
            </div>
            <label className="flex items-start gap-2.5 text-xs text-gray-300 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
                className="mt-0.5 accent-pink-500"
              />
              <span>
                <strong className="text-gray-200">Remember this device</strong> — stores a
                non-extractable key locally so you won&apos;t need your passphrase on reload.
                (Uncheck on shared computers.)
              </span>
            </label>
            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-3 mt-2 bg-pink-600 hover:bg-pink-500 disabled:opacity-60 text-white rounded-xl font-medium flex items-center justify-center gap-2 transition-colors"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating Vault...
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  Create Encrypted Vault
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockSubmit} className="space-y-3">
            {useRecoveryMode ? (
              <div>
                <label className="text-xs text-gray-400 ml-1 mb-1 block">Recovery Code</label>
                <input
                  type="text"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  placeholder="XXXX-XXXX-XXXX-XXXX-..."
                  className="w-full bg-black/50 border border-gray-700 rounded-xl px-4 py-3 text-sm font-mono text-white focus:outline-none focus:border-pink-500"
                  required
                  autoFocus
                />
              </div>
            ) : (
              <div>
                <label className="text-xs text-gray-400 ml-1 mb-1 block">Vault Passphrase</label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Enter your Vault Passphrase"
                  className="w-full bg-black/50 border border-gray-700 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-pink-500"
                  required
                  autoFocus
                />
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-gray-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
                className="mt-0.5 accent-pink-500"
              />
              <span>
                <strong className="text-gray-200">Remember this device</strong> (only enter your
                passphrase once on this device)
              </span>
            </label>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-3 bg-pink-600 hover:bg-pink-500 disabled:opacity-60 text-white rounded-xl font-medium flex items-center justify-center gap-2 transition-colors"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Decrypting Key...
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  Unlock Vault
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setUseRecoveryMode((prev) => !prev);
                setError(null);
              }}
              className="w-full text-xs text-gray-400 hover:text-pink-400 py-1 transition-colors"
            >
              {useRecoveryMode ? 'Use Vault Passphrase instead' : 'Forgot passphrase? Use Recovery Code'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
