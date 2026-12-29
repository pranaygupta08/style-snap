import React, { useState, useMemo } from 'react';
import { ClothingItem, Collection, ClothingCategory } from '../types';
import { SecureImage } from './SecureImage';
import { getWearScoreColor, normalizeWearScore } from '../services/wearScore';
import { Grid, Trash2, X, Save, Plus, Tag, Folder, Edit2, Check, FolderPlus, Search, Sparkles, Filter, Loader2, RefreshCcw, Activity, ShoppingBag, AlertTriangle, Lock } from 'lucide-react';
import { searchWardrobe, extractClothingImage, AiApiError, AiUsageStatus } from '../services/aiClient';
import { bytesToDataUrl, decryptBytes } from '../services/crypto';
import * as FirebaseService from '../services/firebase';
import { useToast } from './Toast';

interface WardrobeGalleryProps {
  items: ClothingItem[];
  collections?: Collection[];
  brands: string[];
  vaultKey?: CryptoKey | null;
  aiUsage?: AiUsageStatus | null;
  onUsageUpdate?: (usage: AiUsageStatus) => void;
  onRequestUnlock?: () => void;
  onOpenBootstrap?: () => void;
  onAddBrand: (brand: string) => void;
  onDeleteItem?: (id: string) => void;
  onUpdateItem?: (id: string, updates: Partial<ClothingItem>) => void;
  onReplaceItemImage?: (id: string, newDataUrl: string) => Promise<ClothingItem | null>;
  onCreateCollection?: (name: string) => void;
  onRenameCollection?: (id: string, name: string) => void;
  onDeleteCollection?: (id: string) => void;
  onToggleItemCollection?: (itemId: string, collectionId: string) => void;
}

export const WardrobeGallery: React.FC<WardrobeGalleryProps> = ({ 
  items, 
  collections = [],
  brands,
  vaultKey = null,
  aiUsage,
  onUsageUpdate,
  onRequestUnlock,
  onOpenBootstrap,
  onAddBrand,
  onDeleteItem, 
  onUpdateItem,
  onReplaceItemImage,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onToggleItemCollection
}) => {
  const { showToast } = useToast();
  const [selectedItem, setSelectedItem] = useState<ClothingItem | null>(null);
  const [isExtractingCutout, setIsExtractingCutout] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('ALL'); // 'ALL' or collectionId
  
  // --- SEARCH & FILTER STATE ---
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('ALL');
  const [filterColor, setFilterColor] = useState<string>('ALL');
  const [isAiSearching, setIsAiSearching] = useState(false);
  const [aiMatchedIds, setAiMatchedIds] = useState<string[] | null>(null);

  // --- EDIT ITEM STATE ---
  const [editDescription, setEditDescription] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editTags, setEditTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState('');
  const [showBrandSuggestions, setShowBrandSuggestions] = useState(false);

  // --- COLLECTION STATE ---
  const [isRenamingCol, setIsRenamingCol] = useState(false);
  const [renameColInput, setRenameColInput] = useState('');
  
  // NEW: Inline Collection Creation State
  const [isCreatingCol, setIsCreatingCol] = useState(false);
  const [newColInput, setNewColInput] = useState('');

  // --- CONFIRMATION MODAL STATE ---
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    isDestructive: boolean;
  }>({ 
    isOpen: false, 
    title: '', 
    message: '', 
    onConfirm: () => {},
    isDestructive: false
  });

  const openItemEditor = (item: ClothingItem) => {
    setSelectedItem(item);
    setEditDescription(item.description);
    setEditBrand(item.brand || '');
    setEditTags([...item.tags]);
    setNewTagInput('');
  };

  // Extract unique colors from items for the filter dropdown
  const availableColors = useMemo(() => {
    const colors = new Set(items.map(i => i.color));
    return Array.from(colors).sort();
  }, [items]);

  // --- AI SEARCH LOGIC ---
  const performAiSearch = async () => {
    if (!searchQuery.trim()) return;
    
    setIsAiSearching(true);
    setAiMatchedIds(null); // Reset previous AI results

    try {
      const inventory = items.map(item => ({
        id: item.id,
        desc: item.description,
        tags: item.tags,
        cat: item.category,
        col: item.color,
        brand: item.brand
      }));

      const result = await searchWardrobe(searchQuery, inventory);
      setAiMatchedIds(result.ids || []);
    } catch (error) {
      console.error("AI Search Error", error);
      alert("AI Search failed. Falling back to text search.");
    } finally {
      setIsAiSearching(false);
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
    setAiMatchedIds(null);
  };

  // --- FILTERING LOGIC ---
  const activeCollection = collections.find(c => c.id === activeTab);

  const displayedItems = useMemo(() => {
    return items.filter(item => {
      // 1. Collection Filter
      if (activeTab !== 'ALL') {
        if (!activeCollection?.itemIds.includes(item.id)) return false;
      }

      // 2. Category Filter
      if (filterCategory !== 'ALL' && item.category !== filterCategory) return false;

      // 3. Color Filter
      if (filterColor !== 'ALL' && item.color !== filterColor) return false;

      // 4. Search Filter (AI or Text)
      if (aiMatchedIds !== null) {
        // AI Search Active: only show returned IDs
        return aiMatchedIds.includes(item.id);
      } else if (searchQuery.trim()) {
        // Standard Text Search
        const query = searchQuery.toLowerCase();
        return (
          item.description.toLowerCase().includes(query) ||
          item.tags.some(t => t.toLowerCase().includes(query)) ||
          item.category.toLowerCase().includes(query) ||
          item.color.toLowerCase().includes(query) ||
          (item.brand && item.brand.toLowerCase().includes(query))
        );
      }

      return true;
    });
  }, [items, activeTab, activeCollection, filterCategory, filterColor, aiMatchedIds, searchQuery]);


  // --- HANDLERS ---

  const handleSaveChanges = () => {
    if (selectedItem && onUpdateItem) {
      if (editBrand.trim()) {
        onAddBrand(editBrand.trim());
      }
      onUpdateItem(selectedItem.id, {
        description: editDescription,
        brand: editBrand.trim() || undefined,
        tags: editTags
      });
      setSelectedItem(null);
    }
  };

  const handleAddTag = () => {
    if (newTagInput.trim()) {
      if (!editTags.includes(newTagInput.trim())) {
        setEditTags([...editTags, newTagInput.trim()]);
      }
      setNewTagInput('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    setEditTags(editTags.filter(t => t !== tag));
  };

  const handleMakeStudioCutout = async () => {
    if (!selectedItem || !onReplaceItemImage || isExtractingCutout) return;
    setIsExtractingCutout(true);
    try {
      let sourceDataUrl = '';
      let sourceMime = selectedItem.imageMimeType || 'image/jpeg';

      if (selectedItem.encrypted && selectedItem.storagePath) {
        if (!vaultKey) {
          onRequestUnlock?.();
          showToast('Unlock your Encryption Vault first.', 'error');
          return;
        }
        const cipherBytes = await FirebaseService.downloadBlobFromCloud(selectedItem.storagePath);
        const plainBytes = await decryptBytes(vaultKey, cipherBytes);
        sourceDataUrl = bytesToDataUrl(plainBytes, sourceMime);
      } else if (selectedItem.imageUrl.startsWith('data:')) {
        sourceDataUrl = selectedItem.imageUrl;
      } else if (selectedItem.imageUrl) {
        const res = await fetch(selectedItem.imageUrl);
        if (!res.ok) throw new Error('Could not load item image.');
        const blob = await res.blob();
        sourceMime = blob.type || sourceMime;
        const buf = await blob.arrayBuffer();
        sourceDataUrl = bytesToDataUrl(new Uint8Array(buf), sourceMime);
      }

      if (!sourceDataUrl) {
        showToast('No image found for this item.', 'error');
        return;
      }

      const { imageDataUrl, usage } = await extractClothingImage(sourceDataUrl, sourceMime, {
        category: selectedItem.category,
        color: selectedItem.color,
        description: editDescription || selectedItem.description,
      });
      onUsageUpdate?.(usage);

      if (!imageDataUrl) {
        showToast('Could not generate studio cutout. Please try again.', 'error');
        return;
      }

      const updated = await onReplaceItemImage(selectedItem.id, imageDataUrl);
      if (updated) {
        setSelectedItem(updated);
      }
    } catch (err) {
      console.error('Studio cutout failed', err);
      if (err instanceof AiApiError) {
        if (err.usage) onUsageUpdate?.(err.usage);
        showToast(err.message, 'error');
      } else {
        showToast('Failed to extract studio cutout.', 'error');
      }
    } finally {
      setIsExtractingCutout(false);
    }
  };

  // Brand Suggestion Filter
  const filteredBrands = brands.filter(b => 
    b.toLowerCase().includes(editBrand.toLowerCase()) && 
    b.toLowerCase() !== editBrand.toLowerCase()
  );

  // Updated Collection Creation Logic (Inline)
  const startCreatingCollection = () => {
    setNewColInput('');
    setIsCreatingCol(true);
  };

  const confirmCreateCollection = () => {
    if (newColInput.trim() && onCreateCollection) {
      onCreateCollection(newColInput.trim());
      setIsCreatingCol(false);
      setNewColInput('');
    }
  };

  const cancelCreateCollection = () => {
    setIsCreatingCol(false);
    setNewColInput('');
  };

  const startRenameCollection = () => {
    if (activeCollection) {
      setRenameColInput(activeCollection.name);
      setIsRenamingCol(true);
    }
  };

  const submitRenameCollection = () => {
    if (activeCollection && renameColInput.trim() && onRenameCollection) {
      onRenameCollection(activeCollection.id, renameColInput.trim());
      setIsRenamingCol(false);
    }
  };

  const handleDeleteCollectionPrompt = () => {
    if (activeCollection && onDeleteCollection) {
      setConfirmModal({
        isOpen: true,
        title: 'Delete Collection',
        message: `Delete collection "${activeCollection.name}"? Items inside will remain in your wardrobe.`,
        isDestructive: true,
        onConfirm: () => {
          onDeleteCollection(activeCollection.id);
          setActiveTab('ALL');
        }
      });
    }
  };

  const closeConfirm = () => {
    setConfirmModal(prev => ({ ...prev, isOpen: false }));
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-500 p-8 text-center">
        <div className="w-24 h-24 bg-gray-800 rounded-full flex items-center justify-center mb-4">
          <Grid className="w-10 h-10 text-gray-600" />
        </div>
        <h3 className="text-xl font-semibold text-gray-300 mb-2">Wardrobe Empty</h3>
        <p className="text-sm max-w-xs mb-6">
          Snap individual clothes, or import up to 5 existing photos and let AI pull out your
          outfits automatically!
        </p>
        {onOpenBootstrap && (
          <button
            type="button"
            onClick={onOpenBootstrap}
            className="px-6 py-3 bg-gradient-to-r from-pink-600 to-indigo-600 hover:from-pink-500 hover:to-indigo-500 text-white rounded-xl text-sm font-medium shadow-lg shadow-pink-900/30 flex items-center gap-2 transition-all"
          >
            <Sparkles className="w-4 h-4" />
            Head Start: Import from Photos
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col h-full bg-gray-900">
        
        {/* TOP BAR: Collections */}
        <div className="sticky top-0 z-20 bg-gray-900/95 backdrop-blur border-b border-gray-800 shadow-md">
          <div className="flex items-center gap-2 p-3 overflow-x-auto scrollbar-hide">
            <button 
              onClick={() => setActiveTab('ALL')}
              className={`px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-all ${
                activeTab === 'ALL' 
                  ? 'bg-pink-600 text-white shadow-lg shadow-pink-900/30' 
                  : 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white'
              }`}
            >
              All Items
            </button>
            
            {collections.map(col => (
              <button 
                key={col.id}
                onClick={() => setActiveTab(col.id)}
                className={`px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-all ${
                  activeTab === col.id
                    ? 'bg-pink-600 text-white shadow-lg shadow-pink-900/30' 
                    : 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white'
                }`}
              >
                {col.name}
              </button>
            ))}

            {isCreatingCol ? (
               <div className="flex items-center gap-1 bg-gray-800 rounded-full px-2 py-1 border border-pink-500 animate-in fade-in slide-in-from-left-2">
                 <input 
                   autoFocus
                   type="text"
                   value={newColInput}
                   onChange={(e) => setNewColInput(e.target.value)}
                   onKeyDown={(e) => e.key === 'Enter' && confirmCreateCollection()}
                   placeholder="Name..."
                   className="bg-transparent border-none text-white text-sm focus:outline-none w-24 px-1"
                 />
                 <button onClick={confirmCreateCollection} className="p-1 bg-pink-600 rounded-full text-white hover:bg-pink-500">
                   <Check className="w-3 h-3" />
                 </button>
                 <button onClick={cancelCreateCollection} className="p-1 text-gray-400 hover:text-white">
                   <X className="w-3 h-3" />
                 </button>
               </div>
            ) : (
              <button 
                type="button"
                onClick={startCreatingCollection}
                className="px-3 py-1.5 rounded-full bg-gray-800 text-pink-500 border border-gray-700 hover:border-pink-500 transition-colors flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="text-sm">New</span>
              </button>
            )}

            {onOpenBootstrap && (
              <button
                type="button"
                onClick={onOpenBootstrap}
                className="ml-auto px-3 py-1.5 rounded-full bg-gradient-to-r from-pink-600/20 to-indigo-600/20 text-pink-300 border border-pink-500/30 hover:border-pink-400 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title="Import outfits from up to 5 existing photos"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Import Photos</span>
              </button>
            )}
          </div>

          {/* ACTIVE COLLECTION HEADER (If not ALL) */}
          {activeTab !== 'ALL' && activeCollection && (
            <div className="px-4 pb-3 flex items-center justify-between animate-in slide-in-from-top-2 border-b border-gray-800 bg-gray-900">
              <div className="flex items-center gap-2">
                {isRenamingCol ? (
                  <div className="flex items-center gap-2">
                    <input 
                      type="text" 
                      value={renameColInput}
                      onChange={(e) => setRenameColInput(e.target.value)}
                      className="bg-gray-800 border border-pink-500 rounded px-2 py-1 text-white text-sm focus:outline-none"
                      autoFocus
                    />
                    <button onClick={submitRenameCollection} className="p-1 bg-green-600/20 text-green-400 rounded hover:bg-green-600/40">
                      <Check className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <h2 className="text-lg text-white font-light flex items-center gap-2">
                    {activeCollection.name}
                    <button onClick={startRenameCollection} className="text-gray-500 hover:text-white transition-colors">
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  </h2>
                )}
              </div>
              <button 
                onClick={handleDeleteCollectionPrompt}
                className="text-red-400 hover:text-red-300 text-xs flex items-center gap-1 bg-red-900/10 px-2 py-1 rounded border border-red-900/20 hover:bg-red-900/30"
              >
                <Trash2 className="w-3 h-3" /> Delete
              </button>
            </div>
          )}

          {/* FILTER & SEARCH BAR */}
          <div className="p-3 bg-gray-800/50 flex flex-col gap-3 md:flex-row md:items-center border-b border-gray-800">
             
             {/* Search Input */}
             <div className="relative flex-1 group">
               <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 group-focus-within:text-pink-500 transition-colors">
                  {isAiSearching ? <Loader2 className="w-4 h-4 animate-spin text-pink-500" /> : <Search className="w-4 h-4" />}
               </div>
               <input 
                 type="text" 
                 value={searchQuery}
                 onChange={(e) => {
                   setSearchQuery(e.target.value);
                   if (!e.target.value) setAiMatchedIds(null); // Reset AI on clear
                 }}
                 onKeyDown={(e) => e.key === 'Enter' && performAiSearch()}
                 placeholder="Search 'red dress' or 'summer vibe'..."
                 className="w-full bg-gray-900 border border-gray-700 rounded-lg py-2 pl-9 pr-20 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-pink-500"
               />
               
               <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-1">
                 {aiMatchedIds !== null && (
                    <button onClick={clearSearch} className="p-1 hover:bg-gray-700 rounded-full text-gray-400">
                      <X className="w-3 h-3" />
                    </button>
                 )}
                 <button 
                   onClick={performAiSearch}
                   disabled={!searchQuery.trim() || isAiSearching}
                   className={`p-1.5 rounded-md transition-all flex items-center gap-1 text-xs font-medium ${
                     aiMatchedIds !== null 
                       ? 'bg-pink-600 text-white' 
                       : 'bg-gray-700 text-gray-300 hover:bg-gray-600 hover:text-white'
                   }`}
                   title="AI Smart Search"
                 >
                   <Sparkles className="w-3.5 h-3.5" />
                   <span className="hidden sm:inline">AI</span>
                 </button>
               </div>
             </div>

             {/* Filters */}
             <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1 md:pb-0">
               {/* Category Dropdown */}
               <div className="relative shrink-0">
                  <div className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none">
                    <Filter className="w-3 h-3" />
                  </div>
                  <select 
                    value={filterCategory}
                    onChange={(e) => setFilterCategory(e.target.value)}
                    className="appearance-none bg-gray-900 border border-gray-700 rounded-lg py-2 pl-7 pr-8 text-xs text-white focus:outline-none focus:border-pink-500 w-full min-w-[100px]"
                  >
                    <option value="ALL">All Items</option>
                    {Object.values(ClothingCategory).map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
               </div>

               {/* Color Dropdown */}
               <div className="relative shrink-0">
                  <div className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none">
                     <div className="w-3 h-3 rounded-full border border-gray-500" style={{ backgroundColor: filterColor !== 'ALL' ? filterColor : 'transparent' }}></div>
                  </div>
                  <select 
                    value={filterColor}
                    onChange={(e) => setFilterColor(e.target.value)}
                    className="appearance-none bg-gray-900 border border-gray-700 rounded-lg py-2 pl-7 pr-8 text-xs text-white focus:outline-none focus:border-pink-500 w-full min-w-[100px]"
                  >
                    <option value="ALL">All Colors</option>
                    {availableColors.map(col => (
                      <option key={col} value={col}>{col}</option>
                    ))}
                  </select>
               </div>

               {/* Clear Filters Button */}
               {(filterCategory !== 'ALL' || filterColor !== 'ALL') && (
                 <button 
                   onClick={() => { setFilterCategory('ALL'); setFilterColor('ALL'); }}
                   className="p-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-gray-400 hover:text-white transition-colors shrink-0"
                   title="Reset Filters"
                 >
                   <RefreshCcw className="w-3.5 h-3.5" />
                 </button>
               )}
             </div>
          </div>
        </div>
        
        {/* GRID CONTENT */}
        <div className="flex-1 overflow-y-auto p-4 pb-20">
           {displayedItems.length === 0 ? (
             <div className="flex flex-col items-center justify-center py-20 text-gray-500 animate-in fade-in zoom-in duration-300">
               {aiMatchedIds !== null ? (
                 <>
                   <Sparkles className="w-12 h-12 mb-2 text-pink-500/50" />
                   <p>No items matched your AI search.</p>
                   <button onClick={clearSearch} className="text-pink-500 text-sm hover:underline mt-2">Clear Search</button>
                 </>
               ) : (
                 <>
                   <FolderPlus className="w-12 h-12 mb-2 opacity-50" />
                   <p>No items found.</p>
                   {(filterCategory !== 'ALL' || filterColor !== 'ALL' || searchQuery) && (
                     <p className="text-xs mt-1">Try adjusting your filters.</p>
                   )}
                 </>
               )}
             </div>
           ) : (
             <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {displayedItems.map((item) => (
                  <div 
                    key={item.id} 
                    onClick={() => openItemEditor(item)}
                    className="group bg-gray-800 rounded-lg overflow-hidden border border-gray-700 hover:border-pink-500/50 transition-all relative cursor-pointer active:scale-95 shadow-md"
                  >
                    <div className="aspect-square relative overflow-hidden bg-white">
                      <SecureImage
                        item={item}
                        vaultKey={vaultKey}
                        alt={item.description}
                        loading="lazy"
                        onRequestUnlock={onRequestUnlock}
                        className="w-full h-full object-contain p-1.5 transition-transform group-hover:scale-105 duration-500"
                      />
                      {item.encrypted && (
                        <div
                          className="absolute bottom-2 left-2 z-10 bg-black/60 text-emerald-400 p-1 rounded-full backdrop-blur-sm border border-emerald-500/20"
                          title="End-to-end encrypted (AES-256-GCM)"
                        >
                          <Lock className="w-2.5 h-2.5" />
                        </div>
                      )}
                      
                      <div className="absolute top-2 right-2 z-10 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-full backdrop-blur-sm border border-white/10">
                        {item.category}
                      </div>

                      {/* Wear Score Indicator */}
                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-gray-700">
                        <div 
                          className={`h-full ${getWearScoreColor(item.wearScore)}`} 
                          style={{ width: `${normalizeWearScore(item.wearScore)}%` }} 
                        />
                      </div>

                      {onDeleteItem && (
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setConfirmModal({
                              isOpen: true,
                              title: 'Delete Item',
                              message: 'Are you sure you want to delete this item? This cannot be undone.',
                              isDestructive: true,
                              onConfirm: () => onDeleteItem(item.id)
                            });
                          }}
                          className="absolute top-2 left-2 z-30 p-2 bg-red-600/90 text-white rounded-full shadow-lg shadow-black/50 hover:bg-red-700 active:scale-90 transition-all cursor-pointer backdrop-blur-sm opacity-0 group-hover:opacity-100"
                          title="Delete item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="p-3">
                      <div className="flex justify-between items-center mb-1">
                        <h4 className="text-white text-sm font-medium truncate flex-1 mr-2">{item.description}</h4>
                        <span className={`text-[10px] px-1 rounded ${getWearScoreColor(item.wearScore)} text-white font-bold`}>
                           {normalizeWearScore(item.wearScore)}%
                        </span>
                      </div>
                      {item.brand && <p className="text-[10px] text-gray-500 font-medium mb-1 uppercase tracking-wide">{item.brand}</p>}
                      
                      <div className="flex items-center gap-1 mt-2 overflow-x-auto scrollbar-hide">
                        <span className="text-[10px] px-1.5 py-0.5 bg-gray-900 text-gray-400 rounded flex-shrink-0 border border-gray-700">
                          {item.color}
                        </span>
                        {item.tags.slice(0, 2).map(tag => (
                          <span key={tag} className="text-[10px] px-1.5 py-0.5 bg-gray-700 text-gray-300 rounded flex-shrink-0">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
             </div>
           )}
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-gray-900 border border-gray-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl scale-100 animate-in zoom-in-95 duration-200">
                <div className="flex flex-col items-center text-center mb-6">
                    <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-4 ${confirmModal.isDestructive ? 'bg-red-900/30 text-red-500' : 'bg-gray-800 text-gray-400'}`}>
                        {confirmModal.isDestructive ? <Trash2 className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
                    </div>
                    <h3 className="text-xl font-light text-white mb-2">{confirmModal.title}</h3>
                    <p className="text-gray-400 text-sm">{confirmModal.message}</p>
                </div>
                <div className="flex gap-3">
                    <button 
                        onClick={closeConfirm}
                        className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-xl font-medium transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={() => {
                            confirmModal.onConfirm();
                            closeConfirm();
                        }}
                        className={`flex-1 py-2.5 text-white rounded-xl font-medium transition-colors ${confirmModal.isDestructive ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}
                    >
                        Confirm
                    </button>
                </div>
            </div>
        </div>
      )}

      {/* Edit Details Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col md:flex-row shadow-2xl">
            
            {/* Left: Image */}
            <div className="w-full md:w-1/2 h-64 md:h-auto bg-white relative flex flex-col items-center justify-center p-4">
              <SecureImage
                item={selectedItem}
                vaultKey={vaultKey}
                alt="Selected"
                onRequestUnlock={onRequestUnlock}
                className="max-w-full max-h-full object-contain flex-1 min-h-0"
              />
              {onReplaceItemImage && (
                <button
                  type="button"
                  disabled={isExtractingCutout}
                  onClick={handleMakeStudioCutout}
                  className="mt-3 px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1.5 shadow-md transition-all shrink-0"
                  title="Isolate garment on a pure white studio background (uses 1 daily AI image credit)"
                >
                  {isExtractingCutout ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Extracting cutout...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Make Studio Cutout (1 cr)
                      {aiUsage ? ` · ${aiUsage.dailyImagesRemaining} left` : ''}
                    </>
                  )}
                </button>
              )}
              <button 
                onClick={() => setSelectedItem(null)}
                className="absolute top-4 right-4 md:hidden p-2 bg-black/50 text-white rounded-full backdrop-blur-sm"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Right: Form */}
            <div className="w-full md:w-1/2 flex flex-col p-6 overflow-y-auto scrollbar-hide">
               <div className="flex justify-between items-start mb-6">
                 <div>
                   <span className="text-pink-500 text-xs font-bold uppercase tracking-widest">{selectedItem.category}</span>
                   <h2 className="text-2xl font-light text-white mt-1">Edit Details</h2>
                 </div>
                 <button 
                    onClick={() => setSelectedItem(null)}
                    className="hidden md:block text-gray-400 hover:text-white transition-colors"
                 >
                   <X className="w-6 h-6" />
                 </button>
               </div>

               <div className="flex-1 space-y-6">
                 
                 {/* Stats Card */}
                 <div className="flex items-center gap-4 bg-gray-800 p-3 rounded-xl border border-gray-700">
                   <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Activity className="w-4 h-4 text-pink-400" />
                        <span className="text-xs font-bold uppercase text-gray-400">Wear Score</span>
                      </div>
                      <div className="h-2 w-full bg-gray-700 rounded-full overflow-hidden">
                         <div className={`h-full ${getWearScoreColor(selectedItem.wearScore)}`} style={{ width: `${normalizeWearScore(selectedItem.wearScore)}%` }}></div>
                      </div>
                      <div className="flex justify-between mt-1">
                        <span className="text-white text-lg font-mono">{normalizeWearScore(selectedItem.wearScore)}</span>
                        {selectedItem.lastWornDate && (
                           <span className="text-[10px] text-gray-500 self-end">
                             Last worn: {new Date(selectedItem.lastWornDate).toLocaleDateString()}
                           </span>
                        )}
                      </div>
                   </div>
                 </div>

                 {/* Color Display */}
                 <div className="flex items-center gap-3 p-3 bg-gray-800 rounded-lg border border-gray-700/50">
                    <div 
                      className="w-8 h-8 rounded-full border border-gray-600 shadow-inner" 
                      style={{ backgroundColor: selectedItem.color.toLowerCase() }}
                    />
                    <div>
                      <span className="text-gray-500 text-xs block uppercase">Detected Color</span>
                      <span className="text-white font-medium">{selectedItem.color}</span>
                    </div>
                 </div>

                 {/* Brand Input */}
                 <div className="space-y-2 relative">
                   <label className="text-gray-400 text-sm font-medium ml-1 flex items-center gap-2">
                     <ShoppingBag className="w-3 h-3" /> Brand
                   </label>
                   <div className="relative">
                      <input
                        type="text"
                        value={editBrand}
                        onChange={(e) => {
                          setEditBrand(e.target.value);
                          setShowBrandSuggestions(true);
                        }}
                        onFocus={() => setShowBrandSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowBrandSuggestions(false), 200)}
                        placeholder="e.g. Nike, Zara..."
                        className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white focus:outline-none focus:border-pink-500 focus:ring-1 focus:ring-pink-500 transition-all text-sm"
                      />
                      {/* Autocomplete */}
                      {showBrandSuggestions && editBrand && filteredBrands.length > 0 && (
                        <div className="absolute top-full left-0 right-0 mt-1 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-30 max-h-40 overflow-y-auto">
                          {filteredBrands.map(brand => (
                            <button
                              key={brand}
                              onClick={() => {
                                setEditBrand(brand);
                                setShowBrandSuggestions(false);
                              }}
                              className="w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white transition-colors"
                            >
                              {brand}
                            </button>
                          ))}
                        </div>
                      )}
                   </div>
                 </div>

                 {/* Description Input */}
                 <div className="space-y-2">
                   <label className="text-gray-400 text-sm font-medium ml-1">Description</label>
                   <textarea
                     value={editDescription}
                     onChange={(e) => setEditDescription(e.target.value)}
                     className="w-full bg-gray-800 border border-gray-700 rounded-xl p-3 text-white focus:outline-none focus:border-pink-500 focus:ring-1 focus:ring-pink-500 transition-all text-sm"
                     rows={2}
                     placeholder="Enter description..."
                   />
                 </div>

                 {/* Tags Input */}
                 <div className="space-y-2">
                    <label className="text-gray-400 text-sm font-medium ml-1 flex items-center gap-2">
                      <Tag className="w-3 h-3" /> Labels
                    </label>
                    <div className="flex flex-wrap gap-2 mb-2 min-h-[40px]">
                      {editTags.map(tag => (
                        <span key={tag} className="inline-flex items-center gap-1.5 px-3 py-1 bg-pink-500/10 text-pink-300 border border-pink-500/20 rounded-full text-sm">
                          {tag}
                          <button onClick={() => handleRemoveTag(tag)} className="hover:text-white transition-colors">
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddTag()}
                        placeholder="Add new label..."
                        className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-pink-500"
                      />
                      <button 
                        onClick={handleAddTag}
                        className="bg-gray-700 hover:bg-gray-600 text-white p-2 rounded-lg transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                 </div>

                 {/* Collections Manager */}
                 {collections.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-gray-700/50">
                      <label className="text-gray-400 text-sm font-medium ml-1 flex items-center gap-2">
                        <Folder className="w-3 h-3" /> Collections
                      </label>
                      <div className="grid grid-cols-2 gap-2 max-h-32 overflow-y-auto">
                        {collections.map(col => {
                          const isSelected = col.itemIds.includes(selectedItem.id);
                          return (
                            <button
                              key={col.id}
                              onClick={() => onToggleItemCollection && onToggleItemCollection(selectedItem.id, col.id)}
                              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
                                isSelected 
                                  ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200' 
                                  : 'bg-gray-800 border-gray-700 text-gray-400 hover:border-gray-500'
                              }`}
                            >
                              <div className={`w-4 h-4 rounded border flex items-center justify-center ${
                                isSelected ? 'bg-indigo-500 border-indigo-500' : 'border-gray-600'
                              }`}>
                                {isSelected && <Check className="w-3 h-3 text-white" />}
                              </div>
                              <span className="truncate">{col.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                 )}
               </div>

               {/* Actions */}
               <div className="mt-6 flex gap-3 pt-4 border-t border-gray-800">
                 <button 
                   onClick={() => setSelectedItem(null)}
                   className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 text-white rounded-xl font-medium transition-colors"
                 >
                   Cancel
                 </button>
                 <button 
                   onClick={handleSaveChanges}
                   className="flex-[2] py-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-medium shadow-lg shadow-pink-900/20 flex items-center justify-center gap-2 transition-colors"
                 >
                   <Save className="w-4 h-4" />
                   Save Changes
                 </button>
               </div>
            </div>

          </div>
        </div>
      )}
    </>
  );
};