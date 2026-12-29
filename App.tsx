import React, { useEffect, useState } from 'react';
import { AppView } from './types';
import { CameraCapture } from './components/CameraCapture';
import { WardrobeGallery } from './components/WardrobeGallery';
import { LiveStylist } from './components/LiveStylist';
import { OccasionPlanner } from './components/OccasionPlanner';
import { Login } from './components/Login';
import { ToastProvider, useToast } from './components/Toast';
import { VaultModal } from './components/VaultModal';
import { PrivacyModal } from './components/PrivacyModal';
import { BootstrapWizard } from './components/BootstrapWizard';
import { useWardrobe } from './hooks/useWardrobe';
import { useVault } from './hooks/useVault';
import { useAiUsage } from './hooks/useAiUsage';
import { clearImageCache } from './services/imageCache';
import { clearReferencePhoto } from './services/referencePhotoStore';
import {
  LayoutGrid,
  Camera,
  Cloud,
  CloudOff,
  Loader2,
  AlertTriangle,
  LogOut,
  Calendar,
  Sparkles,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import * as FirebaseService from './services/firebase';
import { RepositoryUser } from './services/repository';

const DEFAULT_BRANDS = [
  'Adidas',
  'ASOS',
  'Burberry',
  'Calvin Klein',
  'Chanel',
  'Dior',
  'Forever 21',
  'Gap',
  'Gucci',
  'H&M',
  'Hermès',
  "Levi's",
  'Louis Vuitton',
  'Lululemon',
  'Mango',
  'Nike',
  'North Face',
  'Patagonia',
  'Prada',
  'Ralph Lauren',
  'Shein',
  'Under Armour',
  'Uniqlo',
  'Urban Outfitters',
  'Versace',
  'Zara',
];

function StyleSnapApp() {
  const { showToast } = useToast();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<RepositoryUser | null>(null);
  const [view, setView] = useState<AppView>(AppView.WARDROBE);
  const [isStylistOpen, setIsStylistOpen] = useState(false);
  const [isVaultModalOpen, setIsVaultModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isCreditsOpen, setIsCreditsOpen] = useState(false);
  const [isBootstrapOpen, setIsBootstrapOpen] = useState(false);
  const [brands, setBrands] = useState<string[]>(() => {
    try {
      const savedCustomBrands = localStorage.getItem('custom_brands');
      if (savedCustomBrands) {
        const custom = JSON.parse(savedCustomBrands) as string[];
        return Array.from(new Set([...DEFAULT_BRANDS, ...custom])).sort();
      }
    } catch (e) {
      console.error('Failed to parse custom brands', e);
    }
    return DEFAULT_BRANDS;
  });
  const [isCloudEnabled] = useState(() => FirebaseService.isCloudStorageEnabled());

  const vault = useVault(user, isCloudEnabled);
  const { usage: aiUsage, setUsage: setAiUsage } = useAiUsage(Boolean(user) && isCloudEnabled);
  const {
    wardrobe,
    collections,
    isLoadingData,
    permissionError,
    addItem,
    migrateLegacyPhotos,
    updateItem,
    replaceItemImage,
    deleteItem,
    createCollection,
    renameCollection,
    deleteCollection,
    toggleItemCollection,
    acceptOutfit,
  } = useWardrobe(user, isCloudEnabled, vault.vaultKey);

  const handleAddBrand = (newBrand: string) => {
    const trimmed = newBrand.trim();
    if (!trimmed) return;

    if (!brands.some((b) => b.toLowerCase() === trimmed.toLowerCase())) {
      setBrands((prev) => [...prev, trimmed].sort());
      try {
        const currentCustom = JSON.parse(localStorage.getItem('custom_brands') || '[]') as string[];
        localStorage.setItem('custom_brands', JSON.stringify([...currentCustom, trimmed]));
      } catch (e) {
        console.error('Failed to persist custom brand', e);
      }
    }
  };

  useEffect(() => {
    const unsubscribe = FirebaseService.subscribeToAuthChanges((currentUser) => {
      if (currentUser) {
        setUser({ uid: currentUser.uid, email: currentUser.email || '' });
        setIsLoggedIn(true);
      } else if (FirebaseService.isCloudStorageEnabled()) {
        setUser(null);
        setIsLoggedIn(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleAddItem = async (
    item: Parameters<typeof addItem>[0],
    targetCollectionId?: string,
  ) => {
    const saved = await addItem(item, targetCollectionId);
    if (saved) {
      setView(AppView.WARDROBE);
    }
  };

  const handleLogin = (uid: string, email: string) => {
    setUser({ uid, email });
    setIsLoggedIn(true);
  };

  const handleLogout = async () => {
    try {
      clearImageCache();
      await vault.lockVault();
      if (isCloudEnabled) await FirebaseService.logoutUser();
      else {
        setIsLoggedIn(false);
        setUser(null);
      }
    } catch (error) {
      console.error('Logout failed', error);
    }
  };

  const handleDeleteAllData = async () => {
    if (!user) return;
    try {
      clearImageCache();
      await clearReferencePhoto(user.uid);
      if (isCloudEnabled) {
        await FirebaseService.deleteAllUserDataFromCloud(user.uid);
      } else {
        localStorage.removeItem(`wardrobe_${user.email}`);
        localStorage.removeItem(`collections_${user.email}`);
      }
      showToast('All your data has been deleted.', 'info');
      await handleLogout();
    } catch (err) {
      console.error('Failed to delete account data', err);
      showToast('Could not delete all data. Please try again.', 'error');
    }
  };

  const shouldPromptVault =
    isCloudEnabled &&
    (vault.status === 'NEEDS_SETUP' ||
      vault.status === 'LOCKED' ||
      Boolean(vault.pendingRecoveryCode) ||
      vault.awaitingPassphraseReset);

  if (!isLoggedIn) {
    return <Login onLogin={handleLogin} />;
  }

  return (
    <div className="flex flex-col h-[100dvh] bg-black text-white font-sans animate-in fade-in duration-700">
      {/* Header */}
      <div className="bg-gray-900 border-b border-gray-800 px-4 py-3 flex justify-between items-center text-xs text-gray-400 shrink-0">
        <div className="flex items-center gap-4">
          <span className="font-mono text-gray-300 truncate max-w-[180px] sm:max-w-none">
            {user?.email}
          </span>
          <div className="flex items-center gap-2">
            {isLoadingData && <Loader2 className="w-3 h-3 animate-spin" />}
            {isCloudEnabled ? (
              <span className="flex items-center gap-1 text-green-500">
                <Cloud className="w-3 h-3" /> Online
              </span>
            ) : (
              <span className="flex items-center gap-1 text-orange-500">
                <CloudOff className="w-3 h-3" /> Offline
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isCloudEnabled && aiUsage && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsCreditsOpen((prev) => !prev)}
                className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors ${
                  aiUsage.globalCapReached || aiUsage.dailyImagesRemaining === 0
                    ? 'bg-red-950/50 border-red-500/30 text-red-300 hover:bg-red-900/40'
                    : aiUsage.dailyImagesRemaining <= 2
                      ? 'bg-amber-950/50 border-amber-500/30 text-amber-300 hover:bg-amber-900/40'
                      : 'bg-indigo-950/50 border-indigo-500/30 text-indigo-300 hover:bg-indigo-900/40'
                }`}
                title="AI Studio Cutout credits remaining today"
              >
                <Sparkles className="w-3 h-3" />
                <span>
                  {aiUsage.globalCapReached
                    ? '0 credits'
                    : `${aiUsage.dailyImagesRemaining}/${aiUsage.dailyImagesLimit}`}
                </span>
                {aiUsage.welcomeCutoutAvailable && !aiUsage.globalCapReached && (
                  <span className="hidden md:inline text-[10px] text-pink-300 font-semibold">
                    +1 free
                  </span>
                )}
              </button>

              {isCreditsOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsCreditsOpen(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-64 rounded-xl bg-gray-900 border border-gray-700 shadow-2xl p-3.5 z-50 text-left space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-pink-400" />
                        AI Credits
                      </span>
                      <span className="text-[10px] text-gray-500">Resets 00:00 UTC</span>
                    </div>
                    <div className="space-y-1.5 text-[11px]">
                      <div className="flex justify-between text-gray-300">
                        <span>Studio Cutouts / Edits</span>
                        <span className="font-mono text-white">
                          {aiUsage.globalCapReached
                            ? 'Monthly cap'
                            : `${aiUsage.dailyImagesRemaining}/${aiUsage.dailyImagesLimit} left`}
                        </span>
                      </div>
                      <div className="flex justify-between text-gray-300">
                        <span>AI Scans / Chat / Planner</span>
                        <span className="font-mono text-white">
                          {Math.max(0, aiUsage.dailyTextLimit - aiUsage.dailyTextUsed)}/
                          {aiUsage.dailyTextLimit} left
                        </span>
                      </div>
                      {aiUsage.welcomeCutoutAvailable && !aiUsage.globalCapReached && (
                        <div className="mt-2 p-2 rounded-lg bg-gradient-to-r from-pink-950/60 to-indigo-950/60 border border-pink-500/30 text-pink-200 text-[10px]">
                          <strong>1 free welcome Studio Cutout</strong> ready! Import photos to
                          try it automatically on your top item.
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-500 leading-relaxed">
                      Each ghost-mannequin cutout or magic edit uses 1 daily credit. Cropping &amp;
                      saving are always free.
                    </p>
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              vault.status === 'ERROR' ? vault.retryLoadVault() : setIsPrivacyModalOpen(true)
            }
            className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors ${
              vault.status === 'UNLOCKED'
                ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-400 hover:bg-emerald-900/40'
                : vault.status === 'ERROR'
                  ? 'bg-red-950/50 border-red-500/40 text-red-300 hover:bg-red-900/40'
                  : vault.status === 'LOCKED' || vault.status === 'NEEDS_SETUP'
                    ? 'bg-amber-950/50 border-amber-500/30 text-amber-300 hover:bg-amber-900/40'
                    : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-gray-200'
            }`}
            title={
              vault.status === 'ERROR'
                ? 'Could not load Encryption Vault — click to retry'
                : 'Photo Privacy & Encryption'
            }
          >
            {vault.status === 'UNLOCKED' ? (
              <ShieldCheck className="w-3 h-3" />
            ) : vault.status === 'ERROR' ? (
              <AlertTriangle className="w-3 h-3" />
            ) : (
              <Lock className="w-3 h-3" />
            )}
            <span className="hidden sm:inline">
              {vault.status === 'UNLOCKED'
                ? 'E2EE'
                : vault.status === 'ERROR'
                  ? 'Vault Error'
                  : vault.status === 'LOCKED'
                    ? 'Locked'
                    : vault.status === 'NEEDS_SETUP'
                      ? 'Setup Vault'
                      : 'Privacy'}
            </span>
          </button>

          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 text-red-400 hover:text-red-300 transition-colors bg-red-900/10 hover:bg-red-900/30 px-2 py-1 rounded"
          >
            <LogOut className="w-3 h-3" />
            <span>Logout</span>
          </button>
        </div>
      </div>

      {permissionError && (
        <div className="bg-orange-900/40 text-orange-200 text-xs p-2 text-center border-b border-orange-500/20 flex items-center justify-center gap-2 shrink-0">
          <AlertTriangle className="w-3 h-3" />
          {permissionError}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 overflow-hidden relative">
        {view === AppView.WARDROBE && (
          <WardrobeGallery
            items={wardrobe}
            collections={collections}
            brands={brands}
            vaultKey={vault.vaultKey}
            aiUsage={aiUsage}
            onUsageUpdate={setAiUsage}
            onRequestUnlock={() => setIsVaultModalOpen(true)}
            onOpenBootstrap={() => setIsBootstrapOpen(true)}
            onAddBrand={handleAddBrand}
            onDeleteItem={deleteItem}
            onUpdateItem={updateItem}
            onReplaceItemImage={replaceItemImage}
            onCreateCollection={createCollection}
            onRenameCollection={renameCollection}
            onDeleteCollection={deleteCollection}
            onToggleItemCollection={toggleItemCollection}
          />
        )}
        {view === AppView.CAMERA && (
          <CameraCapture
            onAddItem={handleAddItem}
            collections={collections}
            brands={brands}
            onAddBrand={handleAddBrand}
            aiUsage={aiUsage}
            onUsageUpdate={setAiUsage}
          />
        )}
        {view === AppView.PLANNER && (
          <OccasionPlanner
            wardrobeItems={wardrobe}
            vaultKey={vault.vaultKey}
            onRequestUnlock={() => setIsVaultModalOpen(true)}
            onAcceptOutfit={acceptOutfit}
          />
        )}

        {/* AI Stylist Overlay */}
        {isStylistOpen && (
          <div className="absolute inset-0 z-50 bg-black animate-in slide-in-from-bottom duration-300">
            <LiveStylist wardrobeItems={wardrobe} onClose={() => setIsStylistOpen(false)} />
          </div>
        )}
      </main>

      {/* Navigation */}
      <div className="relative">
        {!isStylistOpen && view !== AppView.CAMERA && (
          <button
            onClick={() => setIsStylistOpen(true)}
            className="absolute bottom-24 right-6 w-14 h-14 bg-gradient-to-r from-pink-600 to-indigo-600 rounded-full shadow-lg shadow-pink-900/40 flex items-center justify-center z-40 hover:scale-105 transition-transform animate-in zoom-in duration-300"
            title="Open AI Stylist"
          >
            <Sparkles className="w-6 h-6 text-white" />
          </button>
        )}

        <nav className="h-20 bg-gray-900 border-t border-gray-800 flex items-center px-4 pb-2 z-50 shrink-0">
          <div className="flex-1 flex justify-center">
            <NavButton
              isActive={view === AppView.WARDROBE}
              onClick={() => {
                setView(AppView.WARDROBE);
                setIsStylistOpen(false);
              }}
              icon={<LayoutGrid className="w-5 h-5" />}
              label="Wardrobe"
            />
          </div>

          <div className="shrink-0 w-20 flex justify-center relative -top-6">
            <button
              onClick={() => {
                setView(AppView.CAMERA);
                setIsStylistOpen(false);
              }}
              className={`w-16 h-16 rounded-full flex items-center justify-center shadow-lg shadow-pink-900/50 transition-all transform border-4 border-gray-900 ${
                view === AppView.CAMERA
                  ? 'bg-white text-black scale-110'
                  : 'bg-pink-600 text-white hover:scale-105'
              }`}
              aria-label="Add Clothing Item"
            >
              <Camera className="w-7 h-7" />
            </button>
          </div>

          <div className="flex-1 flex justify-center">
            <NavButton
              isActive={view === AppView.PLANNER}
              onClick={() => {
                setView(AppView.PLANNER);
                setIsStylistOpen(false);
              }}
              icon={<Calendar className="w-5 h-5" />}
              label="Planner"
            />
          </div>
        </nav>
      </div>

      {/* Vault Load Error Guard (prevents accidentally overwriting an existing vault) */}
      {isCloudEnabled && vault.status === 'ERROR' && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-gray-900 border border-red-500/40 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-medium text-white">Couldn&apos;t Verify Your Vault</h2>
                <p className="text-xs text-gray-400">
                  We blocked new vault setup to protect your existing encrypted photos.
                </p>
              </div>
            </div>
            <p className="text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-xl p-3">
              {vault.loadError || 'Temporary error loading vault metadata from Firestore.'}
            </p>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={handleLogout}
                className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-xl text-sm font-medium transition-colors"
              >
                Logout
              </button>
              <button
                type="button"
                onClick={vault.retryLoadVault}
                className="flex-[2] py-2.5 bg-pink-600 hover:bg-pink-500 text-white rounded-xl text-sm font-medium transition-colors"
              >
                Retry Loading Vault
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Zero-Knowledge Photo Encryption Vault Modal */}
      <VaultModal
        isOpen={isVaultModalOpen || shouldPromptVault}
        status={vault.status}
        pendingRecoveryCode={vault.pendingRecoveryCode}
        awaitingPassphraseReset={vault.awaitingPassphraseReset}
        onAcknowledgeRecovery={vault.acknowledgeRecoveryCode}
        onSkipPassphraseReset={vault.skipPassphraseReset}
        canDismiss={
          vault.status === 'UNLOCKED' &&
          !vault.pendingRecoveryCode &&
          !vault.awaitingPassphraseReset
        }
        onClose={() => setIsVaultModalOpen(false)}
        onSetup={vault.setupVault}
        onUnlock={vault.unlockWithPassphrase}
        onUnlockWithRecovery={vault.unlockWithRecovery}
        onUpdatePassphrase={vault.updatePassphrase}
      />

      {/* Privacy & Encryption Transparency Modal */}
      <PrivacyModal
        isOpen={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
        vaultStatus={vault.status}
        rememberedOnDevice={vault.rememberedOnDevice}
        items={wardrobe}
        onOpenVault={() => setIsVaultModalOpen(true)}
        onLockVault={vault.lockVault}
        onEncryptExisting={migrateLegacyPhotos}
        onDeleteAllData={handleDeleteAllData}
      />

      {/* Face-Matched Closet Bootstrap Wizard (max 5 photos) */}
      {user && (
        <BootstrapWizard
          isOpen={isBootstrapOpen}
          onClose={() => setIsBootstrapOpen(false)}
          userId={user.uid}
          existingItems={wardrobe}
          onSaveItem={(item) => addItem(item)}
          aiUsage={aiUsage}
          onUsageUpdate={setAiUsage}
          onOpenPlanner={() => setView(AppView.PLANNER)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <StyleSnapApp />
    </ToastProvider>
  );
}

interface NavButtonProps {
  isActive: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}

const NavButton: React.FC<NavButtonProps> = ({ isActive, onClick, icon, label }) => (
  <button
    onClick={onClick}
    className={`flex flex-col items-center gap-1 p-2 min-w-[60px] transition-colors ${
      isActive ? 'text-pink-500' : 'text-gray-500 hover:text-gray-300'
    }`}
  >
    {icon}
    <span className="text-[10px] font-medium">{label}</span>
  </button>
);
