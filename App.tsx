import React, { useState, useEffect } from 'react';
import { AppView, ClothingItem, Collection } from './types';
import { CameraCapture } from './components/CameraCapture';
import { WardrobeGallery } from './components/WardrobeGallery';
import { LiveStylist } from './components/LiveStylist';
import { OccasionPlanner } from './components/OccasionPlanner';
import { Login } from './components/Login';
import { LayoutGrid, Camera, MessageCircle, Cloud, CloudOff, Loader2, AlertTriangle, LogOut, Calendar, Sparkles } from 'lucide-react';
import * as FirebaseService from './services/firebase';

interface UserState {
  uid: string;
  email: string;
}

const DEFAULT_BRANDS = [
  "Adidas", "ASOS", "Burberry", "Calvin Klein", "Chanel", "Dior", "Forever 21", 
  "Gap", "Gucci", "H&M", "Hermès", "Levi's", "Louis Vuitton", "Lululemon", 
  "Mango", "Nike", "North Face", "Patagonia", "Prada", "Ralph Lauren", 
  "Shein", "Under Armour", "Uniqlo", "Urban Outfitters", "Versace", "Zara"
];

export default function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<UserState | null>(null);
  
  // App Logic State
  const [view, setView] = useState<AppView>(AppView.WARDROBE);
  const [isStylistOpen, setIsStylistOpen] = useState(false); // Controls overlay
  
  const [wardrobe, setWardrobe] = useState<ClothingItem[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [brands, setBrands] = useState<string[]>(DEFAULT_BRANDS);
  
  const [isCloudEnabled, setIsCloudEnabled] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  // Load custom brands from local storage
  useEffect(() => {
    const savedCustomBrands = localStorage.getItem('custom_brands');
    if (savedCustomBrands) {
      try {
        const custom = JSON.parse(savedCustomBrands);
        setBrands(prev => {
          const combined = new Set([...prev, ...custom]);
          return Array.from(combined).sort();
        });
      } catch (e) {
        console.error("Failed to parse custom brands", e);
      }
    }
  }, []);

  const handleAddBrand = (newBrand: string) => {
    const trimmed = newBrand.trim();
    if (!trimmed) return;
    
    // Check if exists (case insensitive)
    if (!brands.some(b => b.toLowerCase() === trimmed.toLowerCase())) {
        const updatedBrands = [...brands, trimmed].sort();
        setBrands(updatedBrands);
        
        // Save to local storage
        const currentCustom = JSON.parse(localStorage.getItem('custom_brands') || '[]');
        localStorage.setItem('custom_brands', JSON.stringify([...currentCustom, trimmed]));
    }
  };

  // Check Cloud Status on mount
  useEffect(() => {
    setIsCloudEnabled(FirebaseService.isCloudStorageEnabled());
    
    // Subscribe to Auth Changes for persistence
    const unsubscribe = FirebaseService.subscribeToAuthChanges((currentUser) => {
      if (currentUser) {
        setUser({ uid: currentUser.uid, email: currentUser.email || '' });
        setIsLoggedIn(true);
      } else {
        if (FirebaseService.isCloudStorageEnabled()) {
           setUser(null);
           setIsLoggedIn(false);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Load wardrobe and collections when user logs in
  useEffect(() => {
    const loadData = async () => {
      if (user) {
        setIsLoadingData(true);
        setPermissionError(null);
        try {
          if (isCloudEnabled) {
             // Load Items
             const items = await FirebaseService.getItemsFromCloud(user.uid);
             setWardrobe(items);
             
             // Load Collections
             const cols = await FirebaseService.getCollectionsFromCloud(user.uid);
             setCollections(cols);
          } else {
            // Load Local Items
            const savedData = localStorage.getItem(`wardrobe_${user.email}`);
            if (savedData) setWardrobe(JSON.parse(savedData));
            else setWardrobe([]);

            // Load Local Collections
            const savedCols = localStorage.getItem(`collections_${user.email}`);
            if (savedCols) setCollections(JSON.parse(savedCols));
            else setCollections([]);
          }
        } catch (e: any) {
          console.error("Failed to load data", e);
          if (e.code === 'permission-denied' || e.code === 'storage/unauthorized') {
            setPermissionError("Missing Permissions: Check Firestore Rules");
          }
          // Fallback to local if cloud fails
          const savedData = localStorage.getItem(`wardrobe_${user.email}`);
          if (savedData) setWardrobe(JSON.parse(savedData));
        } finally {
          setIsLoadingData(false);
        }
      }
    };
    
    loadData();
  }, [user, isCloudEnabled]);

  // --- ITEM HANDLERS ---

  const handleAddItem = async (item: ClothingItem, targetCollectionId?: string) => {
    const tempId = item.id;
    setWardrobe(prev => [item, ...prev]);
    setView(AppView.WARDROBE);
    setPermissionError(null);
    
    // 1. Save Item
    try {
      if (user && isCloudEnabled) {
        try {
          const cloudImageUrl = await FirebaseService.uploadImageToCloud(user.uid, item.imageUrl);
          const itemToSave = { ...item, imageUrl: cloudImageUrl };
          const savedItem = await FirebaseService.saveItemToCloud(user.uid, itemToSave);
          
          setWardrobe(prev => prev.map(i => i.id === tempId ? savedItem : i));
        } catch (e: any) {
           console.error("Cloud Save Failed", e);
           if (e.code === 'storage/unauthorized' || e.code === 'permission-denied') {
              alert("Permission Denied: Check Firebase Rules");
           }
        }
      } else if (user) {
        const currentItems = JSON.parse(localStorage.getItem(`wardrobe_${user.email}`) || '[]');
        const updatedItems = [item, ...currentItems];
        localStorage.setItem(`wardrobe_${user.email}`, JSON.stringify(updatedItems));
      }
    } catch (e) {
      console.error("Error saving item", e);
    }

    // 2. Link to Collection (if specified)
    if (targetCollectionId) {
       // Optimistic update
       setCollections(prev => prev.map(col => {
         if (col.id === targetCollectionId) {
           return { ...col, itemIds: [...col.itemIds, tempId] }; // Use tempId (GUID) which is valid
         }
         return col;
       }));

       // Persist Collection Update
       if (user) {
          if (isCloudEnabled) {
             const targetCol = collections.find(c => c.id === targetCollectionId);
             if (targetCol) {
                try {
                  await FirebaseService.updateCollectionInCloud(targetCollectionId, {
                      itemIds: [...targetCol.itemIds, tempId] 
                  });
                } catch(e) {
                  console.error("Failed to update collection link in cloud", e);
                }
             }
          } else {
             // Local storage update
             const savedCols = JSON.parse(localStorage.getItem(`collections_${user.email}`) || '[]');
             const updatedCols = savedCols.map((c: Collection) => 
               c.id === targetCollectionId ? { ...c, itemIds: [...c.itemIds, tempId] } : c
             );
             localStorage.setItem(`collections_${user.email}`, JSON.stringify(updatedCols));
          }
       }
    }
  };

  const handleUpdateItem = async (itemId: string, updates: Partial<ClothingItem>) => {
    setWardrobe(prev => prev.map(item => (item.id === itemId ? { ...item, ...updates } : item)));

    if (user) {
      try {
        if (isCloudEnabled) {
          await FirebaseService.updateItemInCloud(itemId, updates);
        } else {
          const currentItems = JSON.parse(localStorage.getItem(`wardrobe_${user.email}`) || '[]');
          const updatedItems = currentItems.map((item: ClothingItem) => 
            item.id === itemId ? { ...item, ...updates } : item
          );
          localStorage.setItem(`wardrobe_${user.email}`, JSON.stringify(updatedItems));
        }
      } catch (e) {
        console.error("Failed to update item", e);
      }
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    console.log("Deleting item with ID:", itemId);
    
    // 1. Remove from Item State
    const itemToDelete = wardrobe.find(i => i.id === itemId);
    setWardrobe(prev => prev.filter(item => item.id !== itemId));
    
    // 2. Remove item ID from ALL Collections (Local State)
    setCollections(prev => prev.map(col => ({
      ...col,
      itemIds: col.itemIds.filter(id => id !== itemId)
    })));

    if (!user) return;

    if (isCloudEnabled) {
      try {
        const tasks = [];

        // Task A: Delete Document
        tasks.push(FirebaseService.deleteItemFromCloud(itemId));
        
        // Task B: Delete Image
        if (itemToDelete?.imageUrl && itemToDelete.imageUrl.startsWith('http')) {
           tasks.push(FirebaseService.deleteImageFromCloud(itemToDelete.imageUrl));
        }
        
        // Task C: Update Collections in Cloud (Remove item ID)
        const affectedCols = collections.filter(c => c.itemIds.includes(itemId));
        affectedCols.forEach(c => {
           tasks.push(FirebaseService.updateCollectionInCloud(c.id, {
             itemIds: c.itemIds.filter(id => id !== itemId)
           }));
        });
        
        await Promise.allSettled(tasks);
        console.log("Cloud sync complete for deletion");
        
      } catch (e) {
        console.error("Deletion critical error:", e);
      }
    } else {
       // Local Storage Sync
       const updatedWardrobe = wardrobe.filter(item => item.id !== itemId);
       localStorage.setItem(`wardrobe_${user.email}`, JSON.stringify(updatedWardrobe));
       
       const updatedCollections = collections.map(col => ({
          ...col,
          itemIds: col.itemIds.filter(id => id !== itemId)
       }));
       localStorage.setItem(`collections_${user.email}`, JSON.stringify(updatedCollections));
    }
  };

  // --- COLLECTION HANDLERS ---

  const handleCreateCollection = async (name: string) => {
    if (!user) return;
    
    // Temp optimistic object
    const tempId = crypto.randomUUID();
    const newCollection: Collection = {
      id: tempId,
      userId: user.uid,
      name,
      itemIds: [],
      createdAt: Date.now()
    };

    setCollections(prev => [...prev, newCollection]);

    if (isCloudEnabled) {
      try {
        const savedCol = await FirebaseService.saveCollectionToCloud(user.uid, name);
        setCollections(prev => prev.map(c => c.id === tempId ? savedCol : c));
      } catch (error) {
        console.error("Failed to create collection", error);
      }
    } else {
      const currentCols = JSON.parse(localStorage.getItem(`collections_${user.email}`) || '[]');
      localStorage.setItem(`collections_${user.email}`, JSON.stringify([...currentCols, newCollection]));
    }
  };

  const handleRenameCollection = async (id: string, newName: string) => {
    setCollections(prev => prev.map(c => c.id === id ? { ...c, name: newName } : c));
    
    if (user) {
      if (isCloudEnabled) {
        await FirebaseService.updateCollectionInCloud(id, { name: newName });
      } else {
        const updated = collections.map(c => c.id === id ? { ...c, name: newName } : c);
        localStorage.setItem(`collections_${user.email}`, JSON.stringify(updated));
      }
    }
  };

  const handleDeleteCollection = async (id: string) => {
    setCollections(prev => prev.filter(c => c.id !== id));
    
    if (user) {
      if (isCloudEnabled) {
        await FirebaseService.deleteCollectionFromCloud(id);
      } else {
        const updated = collections.filter(c => c.id !== id);
        localStorage.setItem(`collections_${user.email}`, JSON.stringify(updated));
      }
    }
  };

  const handleToggleItemCollection = async (itemId: string, collectionId: string) => {
    // Find the collection
    const col = collections.find(c => c.id === collectionId);
    if (!col) return;

    const isPresent = col.itemIds.includes(itemId);
    const newItemIds = isPresent 
      ? col.itemIds.filter(id => id !== itemId)
      : [...col.itemIds, itemId];

    // Update State
    setCollections(prev => prev.map(c => c.id === collectionId ? { ...c, itemIds: newItemIds } : c));

    // Persist
    if (user) {
      if (isCloudEnabled) {
        await FirebaseService.updateCollectionInCloud(collectionId, { itemIds: newItemIds });
      } else {
        const updated = collections.map(c => c.id === collectionId ? { ...c, itemIds: newItemIds } : c);
        localStorage.setItem(`collections_${user.email}`, JSON.stringify(updated));
      }
    }
  };

  // --- WEAR SCORE ALGORITHM ---
  const handleAcceptOutfit = async (itemIds: string[]) => {
    const now = Date.now();
    const updates: { id: string, changes: Partial<ClothingItem> }[] = [];

    // Calculate new scores
    const newWardrobe = wardrobe.map(item => {
      if (itemIds.includes(item.id)) {
        let currentScore = item.wearScore || 100;
        
        // Algorithm:
        // 1. Base decay for usage: -5
        // 2. Over-usage penalty: If worn in last 7 days, additional -5
        let decay = 5;
        if (item.lastWornDate) {
          const daysSinceLastWear = (now - item.lastWornDate) / (1000 * 60 * 60 * 24);
          if (daysSinceLastWear < 7) {
            decay += 5;
          }
        }
        
        const newScore = Math.max(0, currentScore - decay);
        
        const changes = { wearScore: newScore, lastWornDate: now };
        updates.push({ id: item.id, changes });
        
        return { ...item, ...changes };
      }
      return item;
    });

    setWardrobe(newWardrobe);

    // Persist changes
    if (user) {
      if (isCloudEnabled) {
        await Promise.allSettled(updates.map(u => FirebaseService.updateItemInCloud(u.id, u.changes)));
      } else {
        localStorage.setItem(`wardrobe_${user.email}`, JSON.stringify(newWardrobe));
      }
    }
  };

  const handleLogin = (uid: string, email: string) => {
    setUser({ uid, email });
    setIsLoggedIn(true);
  };

  const handleLogout = async () => {
    try {
      if (isCloudEnabled) await FirebaseService.logoutUser();
      else {
        setIsLoggedIn(false);
        setUser(null);
      }
    } catch (error) {
      console.error("Logout failed", error);
    }
  };

  if (!isLoggedIn) {
    return <Login onLogin={handleLogin} />;
  }

  return (
    <div className="flex flex-col h-[100dvh] bg-black text-white font-sans animate-in fade-in duration-700">
      
      {/* Header */}
      <div className="bg-gray-900 border-b border-gray-800 px-4 py-3 flex justify-between items-center text-xs text-gray-400 shrink-0">
        <div className="flex items-center gap-4">
          <span className="font-mono text-gray-300">{user?.email}</span>
          <div className="flex items-center gap-2">
            {isLoadingData && <Loader2 className="w-3 h-3 animate-spin" />}
            {isCloudEnabled ? (
              <span className="flex items-center gap-1 text-green-500"><Cloud className="w-3 h-3" /> Online</span>
            ) : (
              <span className="flex items-center gap-1 text-orange-500"><CloudOff className="w-3 h-3" /> Offline</span>
            )}
          </div>
        </div>
        
        <button 
          onClick={handleLogout}
          className="flex items-center gap-1.5 text-red-400 hover:text-red-300 transition-colors bg-red-900/10 hover:bg-red-900/30 px-2 py-1 rounded"
        >
          <LogOut className="w-3 h-3" />
          <span>Logout</span>
        </button>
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
            onAddBrand={handleAddBrand}
            onDeleteItem={handleDeleteItem}
            onUpdateItem={handleUpdateItem}
            onCreateCollection={handleCreateCollection}
            onRenameCollection={handleRenameCollection}
            onDeleteCollection={handleDeleteCollection}
            onToggleItemCollection={handleToggleItemCollection}
          />
        )}
        {view === AppView.CAMERA && (
          <CameraCapture 
            onAddItem={handleAddItem} 
            collections={collections}
            brands={brands}
            onAddBrand={handleAddBrand}
          />
        )}
        {view === AppView.PLANNER && (
          <OccasionPlanner 
            wardrobeItems={wardrobe} 
            onAcceptOutfit={handleAcceptOutfit} 
          />
        )}

        {/* AI Stylist Overlay */}
        {isStylistOpen && (
          <div className="absolute inset-0 z-50 bg-black animate-in slide-in-from-bottom duration-300">
            <LiveStylist 
              wardrobeItems={wardrobe} 
              onClose={() => setIsStylistOpen(false)}
            />
          </div>
        )}
      </main>

      {/* Navigation */}
      <div className="relative">
         {/* Floating Action Button for Stylist */}
         {!isStylistOpen && view !== AppView.CAMERA && (
            <button
              onClick={() => setIsStylistOpen(true)}
              className="absolute bottom-24 right-6 w-14 h-14 bg-gradient-to-r from-pink-600 to-indigo-600 rounded-full shadow-lg shadow-pink-900/40 flex items-center justify-center z-40 hover:scale-105 transition-transform animate-in zoom-in duration-300"
              title="Open AI Stylist"
            >
               <Sparkles className="w-6 h-6 text-white" />
            </button>
         )}

         {/* Centered Navigation Layout */}
         <nav className="h-20 bg-gray-900 border-t border-gray-800 flex items-center px-4 pb-2 z-50 shrink-0">
            <div className="flex-1 flex justify-center">
              <NavButton 
                isActive={view === AppView.WARDROBE} 
                onClick={() => { setView(AppView.WARDROBE); setIsStylistOpen(false); }}
                icon={<LayoutGrid className="w-5 h-5" />}
                label="Wardrobe"
              />
            </div>

            <div className="shrink-0 w-20 flex justify-center relative -top-6">
              <button 
                onClick={() => { setView(AppView.CAMERA); setIsStylistOpen(false); }}
                className={`w-16 h-16 rounded-full flex items-center justify-center shadow-lg shadow-pink-900/50 transition-all transform border-4 border-gray-900 ${
                  view === AppView.CAMERA ? 'bg-white text-black scale-110' : 'bg-pink-600 text-white hover:scale-105'
                }`}
              >
                <Camera className="w-7 h-7" />
              </button>
            </div>

            <div className="flex-1 flex justify-center">
              <NavButton 
                isActive={view === AppView.PLANNER} 
                onClick={() => { setView(AppView.PLANNER); setIsStylistOpen(false); }}
                icon={<Calendar className="w-5 h-5" />}
                label="Planner"
              />
            </div>
         </nav>
      </div>
    </div>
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