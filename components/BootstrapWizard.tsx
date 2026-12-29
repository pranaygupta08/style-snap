import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  X,
  Sparkles,
  Check,
  AlertTriangle,
  Loader2,
  UserCheck,
  ShieldCheck,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Calendar,
  LayoutGrid,
  CheckCircle,
} from 'lucide-react';
import { ClothingCategory, ClothingItem } from '../types';
import {
  AiApiError,
  AiUsageStatus,
  detectItemsInPhoto,
  extractClothingImage,
} from '../services/aiClient';
import { convertAndCompressImage } from '../services/imageResize';
import { cropDataUrlToBox } from '../services/cropUtils';
import { DedupeCandidate, findDuplicateMatch } from '../services/dedupe';
import {
  clearReferencePhoto,
  loadReferencePhoto,
  saveReferencePhoto,
} from '../services/referencePhotoStore';
import { useToast } from './Toast';

const MAX_PHOTOS = 5;

interface BootstrapWizardProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  existingItems: ClothingItem[];
  onSaveItem: (item: ClothingItem) => Promise<boolean>;
  aiUsage?: AiUsageStatus | null;
  onUsageUpdate?: (usage: AiUsageStatus) => void;
  onOpenPlanner?: () => void;
}

type WizardStep = 'SELFIE' | 'PHOTOS' | 'SCANNING' | 'REVIEW' | 'DONE';

interface SelectedPhoto {
  id: string;
  dataUrl: string;
  name: string;
}

interface ReviewItem {
  id: string;
  photoId: string;
  croppedUrl: string;
  upgradedUrl?: string;
  isUpgrading?: boolean;
  isWelcomeBonus?: boolean;
  category: ClothingCategory;
  color: string;
  description: string;
  tags: string[];
  confidence: 'high' | 'medium' | 'low';
  duplicateOf?: string;
  selected: boolean;
}

interface PhotoScanResult {
  photo: SelectedPhoto;
  userFound: boolean;
  matchConfidence: 'high' | 'medium' | 'low';
  error?: string;
}

export const BootstrapWizard: React.FC<BootstrapWizardProps> = ({
  isOpen,
  onClose,
  userId,
  existingItems,
  onSaveItem,
  aiUsage,
  onUsageUpdate,
  onOpenPlanner,
}) => {
  const { showToast } = useToast();
  const [step, setStep] = useState<WizardStep>('SELFIE');

  // Step 1: On-device reference selfie
  const [selfieUrl, setSelfieUrl] = useState<string | null>(null);
  const [useSelfie, setUseSelfie] = useState(true);
  const [isLoadingSelfie, setIsLoadingSelfie] = useState(false);

  // Step 2: Up to 5 outfit/group photos
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const [isConvertingPhotos, setIsConvertingPhotos] = useState(false);

  // Step 3: Scanning progress
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [isAutoPolishing, setIsAutoPolishing] = useState(false);

  // Step 4: Review tray
  const [scanResults, setScanResults] = useState<PhotoScanResult[]>([]);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isPolishingAll, setIsPolishingAll] = useState(false);
  const [savedCount, setSavedCount] = useState(0);

  const selfieCameraRef = useRef<HTMLInputElement>(null);
  const selfieFileRef = useRef<HTMLInputElement>(null);
  const photosInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen || !userId) return;
    let cancelled = false;
    loadReferencePhoto(userId).then((stored) => {
      if (!cancelled && stored) {
        setSelfieUrl(stored);
        setUseSelfie(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId]);

  const selectedItems = useMemo(() => reviewItems.filter((i) => i.selected), [reviewItems]);

  const readinessCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of existingItems) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    for (const item of selectedItems) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [existingItems, selectedItems]);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep('SELFIE');
    setPhotos([]);
    setScanResults([]);
    setReviewItems([]);
    setSavedCount(0);
    onClose();
  };

  // --- STEP 1: SELFIE HANDLERS ---
  const handleSelfieSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsLoadingSelfie(true);
    try {
      const compressed = await convertAndCompressImage(file, 768, 0.82);
      await saveReferencePhoto(userId, compressed);
      setSelfieUrl(compressed);
      setUseSelfie(true);
      showToast('Reference selfie saved on this device only.', 'success');
    } catch (err) {
      console.error('Selfie load failed', err);
      showToast('Could not process selfie. Try JPG or PNG.', 'error');
    } finally {
      setIsLoadingSelfie(false);
    }
  };

  const handleDeleteSelfie = async () => {
    await clearReferencePhoto(userId);
    setSelfieUrl(null);
    setUseSelfie(false);
    showToast('Reference selfie deleted from this device.', 'info');
  };

  // --- STEP 2: PHOTO PICKER HANDLERS (MAX 5) ---
  const handlePhotosSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = MAX_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      showToast(`You can upload up to ${MAX_PHOTOS} photos per batch.`, 'info');
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      showToast(`Added first ${remainingSlots} photo(s) (max ${MAX_PHOTOS} per batch).`, 'info');
    }

    setIsConvertingPhotos(true);
    try {
      const converted: SelectedPhoto[] = [];
      for (const file of toProcess) {
        const dataUrl = await convertAndCompressImage(file, 1024, 0.82);
        converted.push({
          id: crypto.randomUUID(),
          dataUrl,
          name: file.name,
        });
      }
      setPhotos((prev) => [...prev, ...converted]);
    } catch (err) {
      console.error('Photo processing failed', err);
      showToast('One or more photos could not be processed.', 'error');
    } finally {
      setIsConvertingPhotos(false);
    }
  };

  const removePhoto = (photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  // --- STEP 3: SCAN & CROP ---
  const startScanning = async () => {
    if (photos.length === 0) return;
    setStep('SCANNING');
    setScanProgress({ done: 0, total: photos.length });

    const nextResults: PhotoScanResult[] = [];
    const nextReviewItems: ReviewItem[] = [];
    const seenCandidates: DedupeCandidate[] = existingItems.map((i) => ({
      category: i.category,
      color: i.color,
      description: i.description,
      tags: i.tags,
    }));

    const referenceToSend = useSelfie && selfieUrl ? selfieUrl : undefined;

    for (let idx = 0; idx < photos.length; idx++) {
      const photo = photos[idx];
      try {
        const { result, usage } = await detectItemsInPhoto({
          imageBase64: photo.dataUrl,
          mimeType: 'image/jpeg',
          referenceSelfieBase64: referenceToSend,
          referenceSelfieMimeType: 'image/jpeg',
        });
        onUsageUpdate?.(usage);

        nextResults.push({
          photo,
          userFound: result.userFound,
          matchConfidence: result.matchConfidence,
        });

        if (result.userFound && result.items.length > 0) {
          for (const detected of result.items) {
            let croppedUrl = photo.dataUrl;
            try {
              croppedUrl = await cropDataUrlToBox(photo.dataUrl, detected.boundingBox);
            } catch {
              // Fallback to source image if crop fails unexpectedly.
            }

            const candidate: DedupeCandidate = {
              category: detected.category,
              color: detected.color,
              description: detected.description,
              tags: detected.tags,
            };

            const duplicate = findDuplicateMatch(candidate, seenCandidates);
            seenCandidates.push(candidate);

            const isLowConfidence =
              detected.confidence === 'low' || result.matchConfidence === 'low';
            const category = Object.values(ClothingCategory).includes(
              detected.category as ClothingCategory,
            )
              ? (detected.category as ClothingCategory)
              : ClothingCategory.UNKNOWN;

            nextReviewItems.push({
              id: crypto.randomUUID(),
              photoId: photo.id,
              croppedUrl,
              category,
              color: detected.color,
              description: detected.description,
              tags: detected.tags,
              confidence: detected.confidence,
              duplicateOf: duplicate?.matchedDescription,
              selected: !duplicate && !isLowConfidence,
            });
          }
        }
      } catch (err) {
        console.error('Detection failed for photo', photo.name, err);
        const message =
          err instanceof AiApiError ? err.message : 'Could not analyze this photo.';
        nextResults.push({
          photo,
          userFound: false,
          matchConfidence: 'low',
          error: message,
        });
        if (err instanceof AiApiError && err.usage) {
          onUsageUpdate?.(err.usage);
        }
      }
      setScanProgress({ done: idx + 1, total: photos.length });
    }

    // First-time bonus: auto-polish 1 item (prefer a Top) into a free Studio Cutout!
    const shouldGrantWelcomeCutout =
      Boolean(aiUsage?.welcomeCutoutAvailable) &&
      !aiUsage?.globalCapReached &&
      nextReviewItems.length > 0;

    if (shouldGrantWelcomeCutout) {
      const bonusTarget =
        nextReviewItems.find((i) => i.selected && i.category === ClothingCategory.TOP) ||
        nextReviewItems.find((i) => i.category === ClothingCategory.TOP) ||
        nextReviewItems.find((i) => i.selected) ||
        nextReviewItems[0];

      if (bonusTarget) {
        setIsAutoPolishing(true);
        try {
          const { imageDataUrl, usage, usedWelcomeBonus } = await extractClothingImage(
            bonusTarget.croppedUrl,
            'image/jpeg',
            {
              category: bonusTarget.category,
              color: bonusTarget.color,
              description: bonusTarget.description,
              useWelcomeBonus: true,
            },
          );
          onUsageUpdate?.(usage);
          if (imageDataUrl) {
            bonusTarget.upgradedUrl = imageDataUrl;
            bonusTarget.isWelcomeBonus = Boolean(usedWelcomeBonus);
            bonusTarget.selected = true;
          }
        } catch (err) {
          console.warn('Auto welcome cutout skipped:', err);
          if (err instanceof AiApiError && err.usage) {
            onUsageUpdate?.(err.usage);
          }
        } finally {
          setIsAutoPolishing(false);
        }
      }
    }

    setScanResults(nextResults);
    setReviewItems(nextReviewItems);
    setStep('REVIEW');
  };

  // --- STEP 4: STUDIO CUTOUT (1 AI IMAGE CREDIT) ---
  const handleUpgradeCutout = async (itemId: string): Promise<boolean> => {
    const target = reviewItems.find((i) => i.id === itemId);
    if (!target || target.isUpgrading) return false;

    setReviewItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, isUpgrading: true } : i)),
    );

    try {
      const { imageDataUrl, usage } = await extractClothingImage(target.croppedUrl, 'image/jpeg', {
        category: target.category,
        color: target.color,
        description: target.description,
      });
      onUsageUpdate?.(usage);
      if (imageDataUrl) {
        setReviewItems((prev) =>
          prev.map((i) =>
            i.id === itemId
              ? { ...i, upgradedUrl: imageDataUrl, isUpgrading: false, selected: true }
              : i,
          ),
        );
        return true;
      }
      setReviewItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, isUpgrading: false } : i)),
      );
      showToast('Could not extract cutout; keeping crop preview.', 'info');
      return false;
    } catch (err) {
      console.error('Cutout upgrade failed', err);
      setReviewItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, isUpgrading: false } : i)),
      );
      if (err instanceof AiApiError) {
        if (err.usage) onUsageUpdate?.(err.usage);
        showToast(err.message, 'error');
      } else {
        showToast('Failed to generate studio cutout.', 'error');
      }
      return false;
    }
  };

  const unpolishedSelected = reviewItems.filter((i) => i.selected && !i.upgradedUrl);

  const handlePolishAllSelected = async () => {
    if (unpolishedSelected.length === 0 || isPolishingAll) return;
    setIsPolishingAll(true);
    let ok = 0;
    for (const item of unpolishedSelected) {
      const success = await handleUpgradeCutout(item.id);
      if (success) ok++;
    }
    setIsPolishingAll(false);
    if (ok > 0) {
      showToast(`Created ${ok} studio cutout${ok === 1 ? '' : 's'}!`, 'success');
    }
  };

  const handleSaveSelected = async () => {
    if (selectedItems.length === 0) return;
    setIsSaving(true);
    let saved = 0;

    for (const item of selectedItems) {
      const newItem: ClothingItem = {
        id: crypto.randomUUID(),
        imageUrl: item.upgradedUrl || item.croppedUrl,
        category: item.category,
        color: item.color,
        description: item.description.trim() || `${item.color} ${item.category}`,
        tags: item.tags,
        dateAdded: Date.now(),
        wearScore: 100,
      };
      const ok = await onSaveItem(newItem);
      if (ok) saved++;
    }

    setSavedCount(saved);
    setIsSaving(false);
    setStep('DONE');
  };

  const readyToPlan =
    (readinessCounts[ClothingCategory.TOP] || 0) >= 1 &&
    (readinessCounts[ClothingCategory.BOTTOM] || 0) >= 1;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
      <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-pink-600 to-indigo-600 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-medium text-white">Closet Head Start</h2>
              <p className="text-xs text-gray-400">
                {step === 'SELFIE' && 'Step 1 of 3 — Match your face in photos'}
                {step === 'PHOTOS' && `Step 2 of 3 — Upload up to ${MAX_PHOTOS} photos`}
                {step === 'SCANNING' && 'Finding you & extracting your clothes...'}
                {step === 'REVIEW' && 'Step 3 of 3 — Review & save to your encrypted closet'}
                {step === 'DONE' && 'Import complete'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={resetAndClose}
            className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-gray-800 transition-colors"
            aria-label="Close import wizard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* STEP 1: REFERENCE SELFIE */}
          {step === 'SELFIE' && (
            <div className="space-y-5 max-w-lg mx-auto text-center">
              <div className="space-y-2">
                <h3 className="text-xl font-light text-white">Add a quick selfie first</h3>
                <p className="text-sm text-gray-400">
                  So AI recognizes <strong className="text-gray-200">you</strong> in group photos,
                  vacations, or events—and skips everyone else&apos;s clothes.
                </p>
              </div>

              <div className="flex flex-col items-center gap-4">
                <div className="w-36 h-36 rounded-full border-2 border-dashed border-gray-600 bg-gray-800/60 overflow-hidden flex items-center justify-center relative">
                  {isLoadingSelfie ? (
                    <Loader2 className="w-8 h-8 text-pink-500 animate-spin" />
                  ) : selfieUrl ? (
                    <img
                      src={selfieUrl}
                      alt="Reference selfie"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserCheck className="w-12 h-12 text-gray-500" />
                  )}
                </div>

                <input
                  ref={selfieCameraRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  onChange={handleSelfieSelect}
                  className="hidden"
                />
                <input
                  ref={selfieFileRef}
                  type="file"
                  accept="image/*,.heic,.HEIC"
                  onChange={handleSelfieSelect}
                  className="hidden"
                />

                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => selfieCameraRef.current?.click()}
                    className="px-4 py-2 bg-pink-600 hover:bg-pink-500 text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    {selfieUrl ? 'Retake Selfie' : 'Take Selfie'}
                  </button>
                  <button
                    type="button"
                    onClick={() => selfieFileRef.current?.click()}
                    className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-xl text-sm font-medium flex items-center gap-2 border border-gray-700 transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    Upload Photo
                  </button>
                  {selfieUrl && (
                    <button
                      type="button"
                      onClick={handleDeleteSelfie}
                      className="px-3 py-2 text-red-400 hover:text-red-300 hover:bg-red-950/40 rounded-xl text-sm flex items-center gap-1.5 border border-red-900/40 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                      Delete
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-3.5 text-left text-xs text-emerald-100/90 flex gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong>Stays on this device only.</strong> Your selfie is saved locally in your
                  browser (IndexedDB), never uploaded to cloud storage, and only sent transiently in
                  memory when matching you in the photos you pick.
                </span>
              </div>
            </div>
          )}

          {/* STEP 2: PICK UP TO 5 PHOTOS */}
          {step === 'PHOTOS' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-light text-white">
                    Pick up to {MAX_PHOTOS} outfit or group photos
                  </h3>
                  <p className="text-xs text-gray-400">
                    Detection &amp; smart cropping are free of image credits. You only spend credits
                    if you polish an item into a studio cutout.
                  </p>
                </div>
                <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-gray-800 border border-gray-700 text-gray-300 shrink-0">
                  {photos.length} / {MAX_PHOTOS}
                </span>
              </div>

              {selfieUrl && (
                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-gray-800/60 border border-gray-700 cursor-pointer text-xs text-gray-300">
                  <img
                    src={selfieUrl}
                    alt="Active selfie"
                    className="w-8 h-8 rounded-full object-cover border border-emerald-500/50"
                  />
                  <input
                    type="checkbox"
                    checked={useSelfie}
                    onChange={(e) => setUseSelfie(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Match my face in these photos (ignores other people in group shots)</span>
                </label>
              )}

              <input
                ref={photosInputRef}
                type="file"
                multiple
                accept="image/*,.heic,.HEIC"
                onChange={handlePhotosSelect}
                className="hidden"
              />

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                {photos.map((photo) => (
                  <div
                    key={photo.id}
                    className="relative aspect-[3/4] rounded-xl overflow-hidden border border-gray-700 bg-black group"
                  >
                    <img
                      src={photo.dataUrl}
                      alt={photo.name}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removePhoto(photo.id)}
                      className="absolute top-1.5 right-1.5 p-1 bg-black/75 text-white rounded-full hover:bg-red-600 transition-colors"
                      aria-label="Remove photo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {photos.length < MAX_PHOTOS && (
                  <button
                    type="button"
                    disabled={isConvertingPhotos}
                    onClick={() => photosInputRef.current?.click()}
                    className="aspect-[3/4] rounded-xl border-2 border-dashed border-gray-700 hover:border-pink-500/60 bg-gray-800/40 flex flex-col items-center justify-center gap-2 text-gray-400 hover:text-pink-400 transition-colors p-3"
                  >
                    {isConvertingPhotos ? (
                      <Loader2 className="w-6 h-6 animate-spin text-pink-500" />
                    ) : (
                      <>
                        <Upload className="w-6 h-6" />
                        <span className="text-xs font-medium text-center">Add Photos</span>
                        <span className="text-[10px] text-gray-500">JPG, PNG, HEIC</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: SCANNING */}
          {step === 'SCANNING' && (
            <div className="py-14 flex flex-col items-center justify-center text-center space-y-4">
              <div className="relative w-20 h-20 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-pink-500/20 blur-xl animate-pulse" />
                <Loader2 className="w-12 h-12 text-pink-500 animate-spin relative z-10" />
              </div>
              <div>
                <h3 className="text-lg font-medium text-white">
                  {isAutoPolishing
                    ? 'Creating your free Studio Cutout preview...'
                    : `Scanning photo ${Math.min(scanProgress.done + 1, scanProgress.total)} of ${scanProgress.total}...`}
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  {isAutoPolishing
                    ? 'Generating a clean pure-white ghost-mannequin cutout for your top item (on us!).'
                    : useSelfie && selfieUrl
                      ? 'Matching your face, cropping your garments, and checking for duplicates.'
                      : 'Detecting garments, cropping previews, and checking for duplicates.'}
                </p>
              </div>
              <div className="w-64 h-2 bg-gray-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-pink-500 to-indigo-500 transition-all duration-300"
                  style={{
                    width: `${
                      scanProgress.total > 0
                        ? (scanProgress.done / scanProgress.total) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* STEP 4: VISUAL REVIEW TRAY */}
          {step === 'REVIEW' && (
            <div className="space-y-5">
              {/* Highlighted Studio Cutout / Polish Callout */}
              {reviewItems.length > 0 && (
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-indigo-950/70 via-purple-950/60 to-pink-950/70 border border-pink-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-500 to-pink-500 flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-4 h-4 text-white" />
                    </div>
                    <div className="text-xs">
                      {reviewItems.some((i) => i.isWelcomeBonus) ? (
                        <>
                          <p className="font-semibold text-white">
                            Your first Studio Cutout was polished free!
                          </p>
                          <p className="text-pink-100/80 mt-0.5">
                            Compare it to the crop previews below. Tap <strong>Polish (1 cr)</strong>{' '}
                            on any item to give the rest the same clean white studio look.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold text-white">
                            Upgrade crop previews to Studio Cutouts
                          </p>
                          <p className="text-pink-100/80 mt-0.5">
                            <strong>Polish (1 cr)</strong> removes people, straps, and backgrounds
                            into a clean pure-white ghost-mannequin shot.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                  {unpolishedSelected.length > 0 && (
                    <button
                      type="button"
                      disabled={isPolishingAll || isSaving}
                      onClick={handlePolishAllSelected}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-lg shadow-pink-900/30 transition-all shrink-0"
                    >
                      {isPolishingAll ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      Polish All ({unpolishedSelected.length} cr)
                    </button>
                  )}
                </div>
              )}

              {/* Closet Readiness Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-gray-800/70 border border-gray-700">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300">
                  <span className="font-semibold text-white">Closet after saving:</span>
                  {Object.values(ClothingCategory)
                    .filter((c) => c !== ClothingCategory.UNKNOWN && (readinessCounts[c] || 0) > 0)
                    .map((cat) => (
                      <span
                        key={cat}
                        className="px-2 py-0.5 rounded-full bg-gray-900 border border-gray-700 text-gray-200"
                      >
                        {readinessCounts[cat]} {cat}
                      </span>
                    ))}
                </div>
                {aiUsage && (
                  <span className="text-[11px] text-indigo-200 font-medium flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-pink-400" />
                    {aiUsage.dailyImagesRemaining}/{aiUsage.dailyImagesLimit} cutout credits left
                    today
                  </span>
                )}
              </div>

              {scanResults.map((res) => {
                const itemsForPhoto = reviewItems.filter((i) => i.photoId === res.photo.id);
                return (
                  <div
                    key={res.photo.id}
                    className="rounded-xl border border-gray-800 bg-gray-800/30 p-4 space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={res.photo.dataUrl}
                        alt={res.photo.name}
                        className="w-12 h-14 rounded-lg object-cover border border-gray-700 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-gray-300 truncate font-medium">
                          {res.photo.name}
                        </div>
                        {res.error ? (
                          <div className="text-xs text-red-400 flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3.5 h-3.5" /> {res.error}
                          </div>
                        ) : !res.userFound ? (
                          <div className="text-xs text-amber-400 flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3.5 h-3.5" /> Couldn&apos;t spot you in this
                            photo — skipped
                          </div>
                        ) : (
                          <div className="text-xs text-emerald-400 flex items-center gap-1 mt-0.5">
                            <UserCheck className="w-3.5 h-3.5" /> Matched ({res.matchConfidence}{' '}
                            confidence) · {itemsForPhoto.length} item(s) found
                          </div>
                        )}
                      </div>
                    </div>

                    {itemsForPhoto.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {itemsForPhoto.map((item) => (
                          <div
                            key={item.id}
                            className={`rounded-xl border overflow-hidden transition-all ${
                              item.selected
                                ? 'border-pink-500/70 bg-gray-900'
                                : 'border-gray-800 bg-gray-900/50 opacity-65'
                            }`}
                          >
                            <div className="relative aspect-square bg-white">
                              <img
                                src={item.upgradedUrl || item.croppedUrl}
                                alt={item.description}
                                className="w-full h-full object-contain"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewItems((prev) =>
                                    prev.map((i) =>
                                      i.id === item.id ? { ...i, selected: !i.selected } : i,
                                    ),
                                  )
                                }
                                className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center border transition-colors ${
                                  item.selected
                                    ? 'bg-pink-600 border-pink-400 text-white'
                                    : 'bg-black/60 border-white/40 text-transparent hover:text-white/60'
                                }`}
                                aria-label={item.selected ? 'Deselect item' : 'Select item'}
                              >
                                <Check className="w-4 h-4" />
                              </button>

                              {item.upgradedUrl ? (
                                <span
                                  className={`absolute bottom-2 left-2 text-white text-[10px] px-2 py-0.5 rounded-full font-semibold flex items-center gap-1 shadow ${
                                    item.isWelcomeBonus
                                      ? 'bg-gradient-to-r from-pink-600 to-indigo-600'
                                      : 'bg-indigo-600/90'
                                  }`}
                                >
                                  <Sparkles className="w-2.5 h-2.5" />
                                  {item.isWelcomeBonus ? 'Free Studio Cutout' : 'Studio Cutout'}
                                </span>
                              ) : (
                                <span className="absolute bottom-2 left-2 bg-black/65 text-gray-200 text-[10px] px-2 py-0.5 rounded-full font-medium">
                                  Crop preview
                                </span>
                              )}
                            </div>

                            <div className="p-2.5 space-y-2">
                              {item.duplicateOf && (
                                <div className="text-[10px] text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded px-2 py-1">
                                  Similar to &ldquo;{item.duplicateOf}&rdquo;
                                </div>
                              )}
                              <input
                                type="text"
                                value={item.description}
                                onChange={(e) =>
                                  setReviewItems((prev) =>
                                    prev.map((i) =>
                                      i.id === item.id
                                        ? { ...i, description: e.target.value }
                                        : i,
                                    ),
                                  )
                                }
                                className="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-pink-500"
                              />
                              <div className="flex items-center justify-between gap-2">
                                <select
                                  value={item.category}
                                  onChange={(e) =>
                                    setReviewItems((prev) =>
                                      prev.map((i) =>
                                        i.id === item.id
                                          ? { ...i, category: e.target.value as ClothingCategory }
                                          : i,
                                      ),
                                    )
                                  }
                                  className="bg-gray-800 border border-gray-700 rounded px-1.5 py-1 text-[11px] text-gray-200 focus:outline-none"
                                >
                                  {Object.values(ClothingCategory).map((cat) => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </select>

                                {!item.upgradedUrl && (
                                  <button
                                    type="button"
                                    disabled={item.isUpgrading}
                                    onClick={() => handleUpgradeCutout(item.id)}
                                    className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-indigo-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 text-white text-[10px] font-semibold flex items-center gap-1 shadow-sm shadow-pink-900/30 transition-all disabled:opacity-50"
                                    title="Generate ghost-mannequin cutout (uses 1 daily AI image credit)"
                                  >
                                    {item.isUpgrading ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Sparkles className="w-3 h-3" />
                                    )}
                                    Polish (1 cr)
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {reviewItems.length === 0 && (
                <div className="text-center py-8 text-sm text-gray-400">
                  No garments were extracted from these photos. Try clearer photos or turn off face
                  matching for flat-lay shots.
                </div>
              )}
            </div>
          )}

          {/* STEP 5: DONE */}
          {step === 'DONE' && (
            <div className="py-10 flex flex-col items-center text-center space-y-5">
              <div className="w-20 h-20 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                <CheckCircle className="w-10 h-10" />
              </div>
              <div className="space-y-1">
                <h3 className="text-2xl font-light text-white">
                  {savedCount} {savedCount === 1 ? 'item' : 'items'} encrypted &amp; saved!
                </h3>
                <p className="text-sm text-gray-400">
                  {readyToPlan
                    ? 'Your closet is ready—want to plan your first outfit?'
                    : 'Add a few more items anytime to unlock full outfit suggestions.'}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-5 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-colors"
                >
                  <LayoutGrid className="w-4 h-4" />
                  View Wardrobe
                </button>
                {onOpenPlanner && (
                  <button
                    type="button"
                    onClick={() => {
                      resetAndClose();
                      onOpenPlanner();
                    }}
                    className="px-5 py-2.5 bg-gradient-to-r from-pink-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-colors"
                  >
                    <Calendar className="w-4 h-4" />
                    Plan My First Outfit
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {step !== 'SCANNING' && step !== 'DONE' && (
          <div className="px-5 py-4 border-t border-gray-800 bg-gray-900/90 flex items-center justify-between gap-3 shrink-0">
            {step === 'SELFIE' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setUseSelfie(false);
                    setStep('PHOTOS');
                  }}
                  className="px-4 py-2.5 text-sm text-gray-400 hover:text-white transition-colors"
                >
                  Skip (solo photos)
                </button>
                <button
                  type="button"
                  disabled={!selfieUrl}
                  onClick={() => {
                    setUseSelfie(true);
                    setStep('PHOTOS');
                  }}
                  className="px-5 py-2.5 bg-pink-600 hover:bg-pink-500 disabled:opacity-40 text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-colors"
                >
                  Continue with Selfie
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}

            {step === 'PHOTOS' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('SELFIE')}
                  className="px-4 py-2.5 text-sm text-gray-400 hover:text-white flex items-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={photos.length === 0 || isConvertingPhotos}
                  onClick={startScanning}
                  className="px-5 py-2.5 bg-gradient-to-r from-pink-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 disabled:opacity-40 text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  Extract My Clothes ({photos.length})
                </button>
              </>
            )}

            {step === 'REVIEW' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('PHOTOS')}
                  className="px-4 py-2.5 text-sm text-gray-400 hover:text-white flex items-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={selectedItems.length === 0 || isSaving}
                  onClick={handleSaveSelected}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-sm font-medium flex items-center gap-2 transition-colors"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Encrypting &amp; Saving...
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      Encrypt &amp; Save {selectedItems.length} Item
                      {selectedItems.length === 1 ? '' : 's'}
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
