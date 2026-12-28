import * as firebaseApp from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, Auth, onAuthStateChanged, signOut, User } from 'firebase/auth';
import { getFirestore, collection, addDoc, getDocs, deleteDoc, updateDoc, doc, query, where, Firestore } from 'firebase/firestore';
import { getStorage, ref, uploadString, getDownloadURL, deleteObject, FirebaseStorage } from 'firebase/storage';
import { ClothingItem, Collection as WardrobeCollection } from '../types';

// --- CONFIGURATION ---
// TODO: Replace with your actual Firebase Project Configuration
// You can get this from the Firebase Console -> Project Settings -> General
const firebaseConfig = {
  apiKey: "AIzaSyAOrqmejCuyAfVkS-s48X76XdB9Bsz00To",
  authDomain: "online-wardrobe-pg.firebaseapp.com",
  projectId: "online-wardrobe-pg",
  storageBucket: "online-wardrobe-pg.firebasestorage.app",
  messagingSenderId: "944032527856",
  appId: "1:944032527856:web:65958441a62be1931b9935",
  measurementId: "G-VZ3RJ765QS"
};

let app: any | undefined;
let auth: Auth | undefined;
let db: Firestore | undefined;
let storage: FirebaseStorage | undefined;
let isConfigured = false;

try {
  if (firebaseConfig.apiKey && firebaseConfig.projectId) {
    // @ts-ignore
    app = firebaseApp.initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    storage = getStorage(app);
    isConfigured = true;
    console.log("Firebase initialized successfully");
  } else {
    console.warn("Firebase config missing. Running in Offline Mode.");
  }
} catch (error) {
  console.error("Firebase initialization failed:", error);
}

export const isCloudStorageEnabled = () => isConfigured;

// --- HELPERS ---
// Firestore crashes if you pass 'undefined' as a value. We must remove undefined keys or convert to null.
const cleanPayload = (data: any) => {
  const clean: any = {};
  Object.keys(data).forEach(key => {
    if (data[key] !== undefined) {
      clean[key] = data[key];
    }
  });
  return clean;
};

// --- AUTH ---
export const subscribeToAuthChanges = (callback: (user: User | null) => void) => {
  if (!auth) return () => {}; 
  return onAuthStateChanged(auth, callback);
};

export const logoutUser = async () => {
  if (!auth) return;
  await signOut(auth);
};

export const signInToCloud = async (email: string, pass: string) => {
  if (!auth) throw new Error("Cloud not configured");
  return signInWithEmailAndPassword(auth, email, pass);
};

export const signUpToCloud = async (email: string, pass: string) => {
  if (!auth) throw new Error("Cloud not configured");
  return createUserWithEmailAndPassword(auth, email, pass);
};

// --- STORAGE ---
export const uploadImageToCloud = async (userId: string, imageBase64: string): Promise<string> => {
  if (!storage) throw new Error("Cloud storage not configured");
  
  // Create a unique filename
  const filename = `${userId}/${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;
  const storageRef = ref(storage, filename);
  
  // Clean base64 string if header exists
  const cleanBase64 = imageBase64.split(',')[1] || imageBase64;
  
  await uploadString(storageRef, cleanBase64, 'base64', { contentType: 'image/jpeg' });
  const downloadURL = await getDownloadURL(storageRef);
  
  return downloadURL;
};

export const deleteImageFromCloud = async (imageUrl: string) => {
  if (!storage) return;
  try {
    // Direct deletion - relying on Firebase to handle the ref parsing
    const storageRef = ref(storage, imageUrl);
    await deleteObject(storageRef);
    console.log("Image deleted from storage:", imageUrl);
  } catch (error) {
    // We catch the error so it doesn't propagate and block other operations
    // This often happens if the image was already deleted or the URL is from a different bucket/host
    console.warn("Image deletion non-fatal error:", error);
  }
};

// --- DATABASE (ITEMS) ---
export const saveItemToCloud = async (userId: string, item: ClothingItem) => {
  if (!db) throw new Error("Cloud DB not configured");
  
  const { id, ...itemData } = item;

  // IMPORTANT: cleanPayload removes undefined values (like brand or lastWornDate)
  // which otherwise cause Firestore addDoc to fail silently or throw errors.
  const payload = cleanPayload({
    ...itemData,
    userId,
    updatedAt: Date.now()
  });

  const docRef = await addDoc(collection(db, 'wardrobe'), payload);
  
  return { ...item, id: docRef.id };
};

export const updateItemInCloud = async (itemId: string, updates: Partial<ClothingItem>) => {
  if (!db) return;
  try {
    const itemRef = doc(db, 'wardrobe', itemId);
    const payload = cleanPayload({
      ...updates,
      updatedAt: Date.now()
    });
    await updateDoc(itemRef, payload);
  } catch (error) {
    console.error("Firestore update error:", error);
    throw error;
  }
};

export const getItemsFromCloud = async (userId: string): Promise<ClothingItem[]> => {
  if (!db) return [];
  
  const q = query(collection(db, 'wardrobe'), where('userId', '==', userId));
  const querySnapshot = await getDocs(q);
  
  return querySnapshot.docs.map(doc => {
    const data = doc.data();
    const { id, ...cleanData } = data as any;
    
    return {
      id: doc.id, 
      ...cleanData
    } as ClothingItem;
  });
};

export const deleteItemFromCloud = async (itemId: string) => {
  if (!db) return;
  try {
    await deleteDoc(doc(db, 'wardrobe', itemId));
  } catch (error) {
    console.error("Firestore delete error:", error);
  }
};

// --- DATABASE (COLLECTIONS) ---
export const getCollectionsFromCloud = async (userId: string): Promise<WardrobeCollection[]> => {
  if (!db) return [];
  const q = query(collection(db, 'collections'), where('userId', '==', userId));
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as WardrobeCollection));
};

export const saveCollectionToCloud = async (userId: string, name: string) => {
  if (!db) throw new Error("No DB");
  
  const newCol = {
    userId,
    name,
    itemIds: [],
    createdAt: Date.now()
  };

  const payload = cleanPayload(newCol);
  const docRef = await addDoc(collection(db, 'collections'), payload);
  return { ...newCol, id: docRef.id } as WardrobeCollection;
};

export const updateCollectionInCloud = async (colId: string, updates: Partial<WardrobeCollection>) => {
  if (!db) return;
  const colRef = doc(db, 'collections', colId);
  await updateDoc(colRef, cleanPayload(updates));
};

export const deleteCollectionFromCloud = async (colId: string) => {
  if (!db) return;
  await deleteDoc(doc(db, 'collections', colId));
};