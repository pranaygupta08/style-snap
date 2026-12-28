export enum ClothingCategory {
  TOP = 'Top',
  BOTTOM = 'Bottom',
  SHOES = 'Shoes',
  OUTERWEAR = 'Outerwear',
  ACCESSORY = 'Accessory',
  UNKNOWN = 'Unknown'
}

export interface ClothingItem {
  id: string;
  imageUrl: string; // Base64 (local/unsaved) or legacy URL; empty when encrypted in Storage
  storagePath?: string; // Authenticated Firebase Storage path (no public ?token= URL)
  imageMimeType?: string; // Original image MIME type (e.g. 'image/png', 'image/jpeg')
  encrypted?: boolean; // True when stored blob is AES-256-GCM ciphertext
  category: ClothingCategory;
  color: string;
  brand?: string;
  description: string;
  tags: string[];
  dateAdded: number;
  wearScore: number; // 0 to 100
  lastWornDate?: number;
}

export interface Collection {
  id: string;
  userId: string;
  name: string;
  itemIds: string[]; // References to ClothingItem ids
  createdAt: number;
}

export interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface AnalysisResult {
  category: string;
  color: string;
  description: string;
  tags: string[];
  boundingBox?: BoundingBox;
}

export enum AppView {
  WARDROBE = 'WARDROBE',
  CAMERA = 'CAMERA',
  STYLIST = 'STYLIST',
  PLANNER = 'PLANNER'
}
