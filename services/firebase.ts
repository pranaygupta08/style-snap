import * as firebaseApp from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signInWithPopup,
  GoogleAuthProvider,
  Auth,
  onAuthStateChanged,
  signOut,
  deleteUser,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  doc,
  query,
  where,
  Firestore,
} from 'firebase/firestore';
import {
  getStorage,
  ref,
  uploadBytes,
  getBytes,
  deleteObject,
  FirebaseStorage,
} from 'firebase/storage';
import { ClothingItem, Collection as WardrobeCollection } from '../types';
import { VaultMetadata } from './crypto';

// Public Firebase client configuration for `online-wardrobe-pg`.
// Can be overridden via VITE_FIREBASE_* env vars if needed.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAOrqmejCuyAfVkS-s48X76XdB9Bsz00To',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'online-wardrobe-pg.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'online-wardrobe-pg',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'online-wardrobe-pg.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '944032527856',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:944032527856:web:65958441a62be1931b9935',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-VZ3RJ765QS',
};

let app: firebaseApp.FirebaseApp | undefined;
let auth: Auth | undefined;
let db: Firestore | undefined;
let storage: FirebaseStorage | undefined;
let isConfigured = false;

try {
  if (firebaseConfig.apiKey && firebaseConfig.projectId) {
    app = firebaseApp.initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    storage = getStorage(app);
    isConfigured = true;
  } else {
    console.warn('Firebase config missing. Running in Offline Mode.');
  }
} catch (error) {
  console.error('Firebase initialization failed:', error);
}

export const isCloudStorageEnabled = () => isConfigured;

// Firestore rejects `undefined` property values.
const cleanPayload = <T extends Record<string, unknown>>(data: T): Partial<T> => {
  const clean: Record<string, unknown> = {};
  Object.keys(data).forEach((key) => {
    if (data[key] !== undefined) {
      clean[key] = data[key];
    }
  });
  return clean as Partial<T>;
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
  if (!auth) throw new Error('Cloud not configured');
  return signInWithEmailAndPassword(auth, email, pass);
};

export const signUpToCloud = async (email: string, pass: string) => {
  if (!auth) throw new Error('Cloud not configured');
  const credential = await createUserWithEmailAndPassword(auth, email, pass);
  try {
    await sendEmailVerification(credential.user);
  } catch (err) {
    console.warn('Could not send verification email:', err);
  }
  return credential;
};

export const resetPasswordInCloud = async (email: string) => {
  if (!auth) throw new Error('Cloud not configured');
  return sendPasswordResetEmail(auth, email);
};

export const signInWithGoogle = async () => {
  if (!auth) throw new Error('Cloud not configured');
  const provider = new GoogleAuthProvider();
  return signInWithPopup(auth, provider);
};

export const getCurrentIdToken = async (): Promise<string | null> => {
  if (!auth?.currentUser) return null;
  return auth.currentUser.getIdToken();
};

// --- VAULT METADATA (E2EE) ---
export const getVaultMetadataFromCloud = async (userId: string): Promise<VaultMetadata | null> => {
  if (!db) return null;
  const userRef = doc(db, 'users', userId);
  const snap = await getDoc(userRef);
  if (!snap.exists()) return null;
  const data = snap.data();
  return (data.vault as VaultMetadata | undefined) ?? null;
};

export const saveVaultMetadataToCloud = async (
  userId: string,
  vault: VaultMetadata,
): Promise<void> => {
  if (!db) throw new Error('Cloud DB not configured');
  const userRef = doc(db, 'users', userId);
  await setDoc(userRef, { vault, updatedAt: Date.now() }, { merge: true });
};

// --- STORAGE (Authenticated — zero public ?token= URLs) ---
export const uploadEncryptedBlobToCloud = async (
  userId: string,
  cipherBytes: Uint8Array,
): Promise<string> => {
  if (!storage) throw new Error('Cloud storage not configured');

  const path = `${userId}/enc/${Date.now()}_${Math.random().toString(36).substring(2, 10)}.bin`;
  const storageRef = ref(storage, path);

  const copy = new Uint8Array(cipherBytes.byteLength);
  copy.set(cipherBytes);

  await uploadBytes(storageRef, copy, {
    contentType: 'application/octet-stream',
    cacheControl: 'private, max-age=31536000, immutable',
  });

  // Intentionally return the Storage path ONLY (never a public download URL).
  return path;
};

export const downloadBlobFromCloud = async (storagePath: string): Promise<Uint8Array> => {
  if (!storage) throw new Error('Cloud storage not configured');
  const storageRef = ref(storage, storagePath);
  const buffer = await getBytes(storageRef);
  return new Uint8Array(buffer);
};

export const deleteStorageObjectFromCloud = async (pathOrUrl: string) => {
  if (!storage || !pathOrUrl) return;
  try {
    const storageRef = ref(storage, pathOrUrl);
    await deleteObject(storageRef);
  } catch (error) {
    console.warn('Storage deletion non-fatal error:', error);
  }
};

// --- DATABASE (ITEMS) ---
export const saveItemToCloud = async (userId: string, item: ClothingItem): Promise<ClothingItem> => {
  if (!db) throw new Error('Cloud DB not configured');

  const { id: _ignored, ...itemData } = item;
  const payload = cleanPayload({
    ...itemData,
    userId,
    updatedAt: Date.now(),
  });

  const docRef = await addDoc(collection(db, 'wardrobe'), payload);
  return { ...item, id: docRef.id };
};

export const updateItemInCloud = async (itemId: string, updates: Partial<ClothingItem>) => {
  if (!db) throw new Error('Cloud DB not configured');
  const itemRef = doc(db, 'wardrobe', itemId);
  const payload = cleanPayload({
    ...updates,
    updatedAt: Date.now(),
  });
  await updateDoc(itemRef, payload);
};

export const getItemsFromCloud = async (userId: string): Promise<ClothingItem[]> => {
  if (!db) return [];

  const q = query(collection(db, 'wardrobe'), where('userId', '==', userId));
  const querySnapshot = await getDocs(q);

  return querySnapshot.docs.map((snapshot) => {
    const data = snapshot.data() as Record<string, unknown>;
    const { id: _ignored, ...cleanData } = data;
    return {
      ...cleanData,
      id: snapshot.id,
    } as ClothingItem;
  });
};

export const deleteItemFromCloud = async (itemId: string) => {
  if (!db) throw new Error('Cloud DB not configured');
  await deleteDoc(doc(db, 'wardrobe', itemId));
};

// --- DATABASE (COLLECTIONS) ---
export const getCollectionsFromCloud = async (userId: string): Promise<WardrobeCollection[]> => {
  if (!db) return [];
  const q = query(collection(db, 'collections'), where('userId', '==', userId));
  const querySnapshot = await getDocs(q);
  return querySnapshot.docs.map(
    (snapshot) => ({ id: snapshot.id, ...snapshot.data() }) as WardrobeCollection,
  );
};

export const saveCollectionToCloud = async (
  userId: string,
  name: string,
): Promise<WardrobeCollection> => {
  if (!db) throw new Error('No DB');

  const newCol = {
    userId,
    name,
    itemIds: [] as string[],
    createdAt: Date.now(),
  };

  const docRef = await addDoc(collection(db, 'collections'), cleanPayload(newCol));
  return { ...newCol, id: docRef.id };
};

export const updateCollectionInCloud = async (
  colId: string,
  updates: Partial<WardrobeCollection>,
) => {
  if (!db) throw new Error('No DB');
  const colRef = doc(db, 'collections', colId);
  await updateDoc(colRef, cleanPayload(updates));
};

export const deleteCollectionFromCloud = async (colId: string) => {
  if (!db) throw new Error('No DB');
  await deleteDoc(doc(db, 'collections', colId));
};

// --- FULL ACCOUNT & DATA DELETION ---
export const deleteAllUserDataFromCloud = async (userId: string): Promise<void> => {
  if (!db) return;

  const items = await getItemsFromCloud(userId);
  const cols = await getCollectionsFromCloud(userId);

  const storageTasks = items.flatMap((item) => {
    const paths: Promise<void>[] = [];
    if (item.storagePath) paths.push(deleteStorageObjectFromCloud(item.storagePath));
    if (item.imageUrl && item.imageUrl.startsWith('http')) {
      paths.push(deleteStorageObjectFromCloud(item.imageUrl));
    }
    return paths;
  });

  await Promise.allSettled([
    ...storageTasks,
    ...items.map((item) => deleteItemFromCloud(item.id)),
    ...cols.map((col) => deleteCollectionFromCloud(col.id)),
    deleteDoc(doc(db, 'users', userId)),
  ]);

  if (auth?.currentUser && auth.currentUser.uid === userId) {
    try {
      await deleteUser(auth.currentUser);
    } catch {
      // Requires recent login; caller can inform the user to re-authenticate if needed.
    }
  }
};
