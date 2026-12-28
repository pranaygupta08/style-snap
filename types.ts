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
  imageUrl: string; // Base64 or URL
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