import { AnalysisResult, BoundingBox } from '../types';
import { getCurrentIdToken } from './firebase';

export interface DetectedGarment {
  category: string;
  color: string;
  description: string;
  tags: string[];
  confidence: 'high' | 'medium' | 'low';
  boundingBox: BoundingBox;
}

export interface DetectItemsResult {
  userFound: boolean;
  matchConfidence: 'high' | 'medium' | 'low';
  isFullBodyCandidate: boolean;
  items: DetectedGarment[];
}

export interface AiUsageStatus {
  dailyImagesUsed: number;
  dailyImagesLimit: number;
  dailyImagesRemaining: number;
  monthlyGlobalImagesUsed: number;
  monthlyGlobalImagesLimit: number;
  globalCapReached: boolean;
  dailyTextUsed: number;
  dailyTextLimit: number;
  welcomeCutoutAvailable?: boolean;
}

export class AiApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly usage?: AiUsageStatus,
  ) {
    super(message);
    this.name = 'AiApiError';
  }
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getCurrentIdToken();
  if (!token) {
    throw new AiApiError(
      'Please sign in with an online account to use AI features.',
      401,
      'NOT_AUTHENTICATED',
    );
  }

  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;

  if (!response.ok) {
    throw new AiApiError(
      typeof data.error === 'string' ? data.error : 'AI request failed.',
      response.status,
      typeof data.code === 'string' ? data.code : 'AI_ERROR',
      data.usage as AiUsageStatus | undefined,
    );
  }

  return data as T;
}

export async function fetchAiUsage(): Promise<AiUsageStatus> {
  const data = await apiRequest<{ usage: AiUsageStatus }>('/api/usage', { method: 'GET' });
  return data.usage;
}

export async function analyzeClothing(
  imageBase64: string,
  mimeType: string = 'image/jpeg',
): Promise<{ analysis: AnalysisResult; usage: AiUsageStatus }> {
  return apiRequest('/api/analyze', {
    method: 'POST',
    body: JSON.stringify({ imageBase64, mimeType }),
  });
}

export async function extractClothingImage(
  imageBase64: string,
  mimeType: string = 'image/jpeg',
  options?: {
    category?: string;
    color?: string;
    description?: string;
    useWelcomeBonus?: boolean;
  },
): Promise<{ imageDataUrl: string | null; usage: AiUsageStatus; usedWelcomeBonus?: boolean }> {
  return apiRequest('/api/extract', {
    method: 'POST',
    body: JSON.stringify({
      imageBase64,
      mimeType,
      ...(options || {}),
    }),
  });
}

export async function editClothingImage(
  imageBase64: string,
  prompt: string,
  mimeType: string = 'image/png',
): Promise<{ imageDataUrl: string; usage: AiUsageStatus }> {
  return apiRequest('/api/edit', {
    method: 'POST',
    body: JSON.stringify({ imageBase64, prompt, mimeType }),
  });
}

export async function searchWardrobe(
  query: string,
  inventory: Array<{
    id: string;
    desc: string;
    tags: string[];
    cat: string;
    col: string;
    brand?: string;
  }>,
): Promise<{ ids: string[]; usage: AiUsageStatus }> {
  return apiRequest('/api/search', {
    method: 'POST',
    body: JSON.stringify({ query, inventory }),
  });
}

export async function planOutfit(payload: {
  occasion: string;
  date: string;
  vibe?: string;
  weatherSummary?: string;
  inventory: Array<{
    id: string;
    desc: string;
    color: string;
    category: string;
    tags: string[];
    score: number;
  }>;
}): Promise<{
  recommendation: { itemIds: string[]; reasoning: string; outfitName: string };
  usage: AiUsageStatus;
}> {
  return apiRequest('/api/plan', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function chatWithStylist(payload: {
  history: Array<{ role: 'user' | 'model'; text: string }>;
  message: string;
  wardrobeContext: string;
}): Promise<{
  text: string;
  sources: Array<{ uri: string; title: string }>;
  usage: AiUsageStatus;
}> {
  return apiRequest('/api/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createLiveToken(wardrobeContext: string): Promise<{
  token: string;
  model: string;
  usage: AiUsageStatus;
}> {
  return apiRequest('/api/live-token', {
    method: 'POST',
    body: JSON.stringify({ wardrobeContext }),
  });
}

export async function generateTryOn(payload: {
  personImageBase64: string;
  personMimeType?: string;
  items: Array<{
    category: string;
    description: string;
    imageBase64: string;
    mimeType?: string;
  }>;
}): Promise<{ imageDataUrl: string; usage: AiUsageStatus }> {
  return apiRequest('/api/tryon', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function detectItemsInPhoto(payload: {
  imageBase64: string;
  mimeType?: string;
  referenceSelfieBase64?: string;
  referenceSelfieMimeType?: string;
}): Promise<{ result: DetectItemsResult; usage: AiUsageStatus }> {
  return apiRequest('/api/detect-items', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
