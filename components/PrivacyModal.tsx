import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Unlock,
  X,
  Loader2,
  Trash2,
  AlertTriangle,
  Sparkles,
  ServerOff,
} from 'lucide-react';
import { ClothingItem } from '../types';
import { VaultStatus } from '../hooks/useVault';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  vaultStatus: VaultStatus;
  rememberedOnDevice?: boolean;
  items: ClothingItem[];
  onOpenVault: () => void;
  onLockVault: () => void;
  onEncryptExisting: (onProgress: (done: number, total: number) => void) => Promise<void>;
  onDeleteAllData: () => Promise<void>;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({
  isOpen,
  onClose,
  vaultStatus,
  rememberedOnDevice = false,
  items,
  onOpenVault,
  onLockVault,
  onEncryptExisting,
  onDeleteAllData,
}) => {
  const [migrating, setMigrating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);

  if (!isOpen) return null;

  const encryptedCount = items.filter((i) => i.encrypted && i.storagePath).length;
  const legacyCount = items.filter((i) => !(i.encrypted && i.storagePath)).length;

  const handleMigrate = async () => {
    setMigrating(true);
    setProgress({ done: 0, total: legacyCount });
    try {
      await onEncryptExisting((done, total) => setProgress({ done, total }));
    } finally {
      setMigrating(false);
      setProgress(null);
    }
  };

  const handleDeleteAll = async () => {
    if (deleteText !== 'DELETE') return;
    setDeleting(true);
    try {
      await onDeleteAllData();
      onClose();
    } finally {
      setDeleting(false);
      setDeleteText('');
      setShowDeleteConfirm(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-medium text-white">Photo Privacy &amp; Encryption</h2>
              <p className="text-xs text-gray-400">How your wardrobe photos are protected</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors"
            aria-label="Close privacy settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Vault Status */}
        <div className="bg-gray-800/70 border border-gray-700 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-gray-400 font-semibold">
              Vault Status
            </span>
            {vaultStatus === 'UNLOCKED' ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                <Unlock className="w-3.5 h-3.5" />{' '}
                {rememberedOnDevice ? 'Unlocked (remembered on device)' : 'Unlocked (memory only)'}
              </span>
            ) : vaultStatus === 'LOCKED' ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-amber-400 font-medium">
                <Lock className="w-3.5 h-3.5" /> Locked
              </span>
            ) : vaultStatus === 'NEEDS_SETUP' ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-pink-400 font-medium">
                <AlertTriangle className="w-3.5 h-3.5" /> Setup required
              </span>
            ) : (
              <span className="text-xs text-gray-400">Offline mode (local only)</span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="bg-black/40 rounded-lg p-3 border border-gray-700/60">
              <div className="text-2xl font-mono text-emerald-400">{encryptedCount}</div>
              <div className="text-[11px] text-gray-400 mt-0.5">E2EE Photos</div>
            </div>
            <div className="bg-black/40 rounded-lg p-3 border border-gray-700/60">
              <div className={`text-2xl font-mono ${legacyCount > 0 ? 'text-amber-400' : 'text-gray-500'}`}>
                {legacyCount}
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5">Unencrypted Legacy</div>
            </div>
          </div>

          <div className="flex gap-2">
            {vaultStatus === 'UNLOCKED' ? (
              <button
                type="button"
                onClick={onLockVault}
                title="Clears the decryption key from this device"
                className="flex-1 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                Lock Vault Now
              </button>
            ) : vaultStatus !== 'DISABLED' ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenVault();
                }}
                className="flex-1 py-2 bg-pink-600 hover:bg-pink-500 text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {vaultStatus === 'NEEDS_SETUP' ? 'Set Up Vault' : 'Unlock Vault'}
              </button>
            ) : null}

            {legacyCount > 0 && vaultStatus === 'UNLOCKED' && (
              <button
                type="button"
                disabled={migrating}
                onClick={handleMigrate}
                className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                {migrating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Encrypting {progress ? `${progress.done}/${progress.total}` : '...'}
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Encrypt {legacyCount} Legacy
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Plain-English Trust Commitments */}
        <div className="space-y-3 text-xs text-gray-300 leading-relaxed">
          <div className="flex gap-3 p-3 rounded-xl bg-gray-800/40 border border-gray-800">
            <Lock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-white block">AES-256-GCM on your device</strong>
              New photos are encrypted in your browser before upload. Only unreadable ciphertext
              lives in cloud storage—not even the app owner can view them.
            </div>
          </div>

          <div className="flex gap-3 p-3 rounded-xl bg-gray-800/40 border border-gray-800">
            <ServerOff className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-white block">Zero public download URLs</strong>
              Encrypted photos are fetched strictly through your authenticated session and
              checked against owner-only Firebase Security Rules.
            </div>
          </div>

          <div className="flex gap-3 p-3 rounded-xl bg-gray-800/40 border border-gray-800">
            <Sparkles className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-white block">Honest note about AI features</strong>
              When you tap <em>Extract &amp; Analyze</em>, <em>Magic Edit</em>, or{' '}
              <em>Try-On</em>, that image is sent in memory over HTTPS through our proxy to Google
              Gemini to process your request. Our proxy never stores or logs image data.
            </div>
          </div>
        </div>

        {/* Danger Zone: Full Account & Data Deletion */}
        <div className="pt-3 border-t border-gray-800">
          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="w-full py-2.5 text-xs text-red-400 hover:text-red-300 hover:bg-red-950/30 rounded-xl border border-red-900/40 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete my account &amp; all data
            </button>
          ) : (
            <div className="bg-red-950/30 border border-red-500/40 rounded-xl p-4 space-y-3">
              <p className="text-xs text-red-200">
                This permanently deletes your wardrobe items, collections, encrypted photos, vault
                metadata, and account. Type <strong>DELETE</strong> to confirm.
              </p>
              <input
                type="text"
                value={deleteText}
                onChange={(e) => setDeleteText(e.target.value)}
                placeholder="Type DELETE"
                className="w-full bg-black/50 border border-red-500/40 rounded-lg px-3 py-2 text-xs text-white focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeleteText('');
                  }}
                  className="flex-1 py-2 bg-gray-800 text-gray-200 rounded-lg text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleteText !== 'DELETE' || deleting}
                  onClick={handleDeleteAll}
                  className="flex-1 py-2 bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded-lg text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Delete Everything
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
