import { GoogleGenAI, Type } from '@google/genai';
import {
  errorResponse,
  jsonResponse,
  parseJsonFromModel,
  readJsonBody,
  requireApiKey,
  withAuth,
} from '../lib/http';
import { getModels } from '../lib/models';
import { consumeQuota, getQuotaConfig } from '../lib/quota';
import { Env } from '../lib/types';

interface PlanInventoryItem {
  id: string;
  desc: string;
  color: string;
  category: string;
  tags: string[];
  score: number;
}

interface PlanBody {
  occasion: string;
  date: string;
  vibe?: string;
  weatherSummary?: string;
  inventory: PlanInventoryItem[];
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<PlanBody>(request);
    if (!body.occasion || !Array.isArray(body.inventory) || body.inventory.length === 0) {
      return errorResponse('Missing occasion or inventory.', 400, 'BAD_REQUEST');
    }

    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'text', getQuotaConfig(env));
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const safeInventory = body.inventory.slice(0, 300);
    const weatherLine = body.weatherSummary
      ? `Weather forecast: ${body.weatherSummary.slice(0, 300)}`
      : 'Weather forecast: Not provided';

    const prompt = `
You are a stylist.
Wardrobe Inventory: ${JSON.stringify(safeInventory)}

Task: Create the best outfit for the following occasion.
Occasion: ${body.occasion.slice(0, 100)}
Date: ${(body.date || '').slice(0, 32)}
Vibe/Theme: ${(body.vibe || 'Not specified').slice(0, 200)}
${weatherLine}

Rules:
1. Select 2-4 items that make a complete outfit (Top + Bottom + Shoes, or Dress + Shoes, etc.).
2. Prefer items with higher 'score' (condition) unless a lower score item fits the vibe perfectly.
3. Explain why this outfit works.

Return JSON format.`;

    const response = await ai.models.generateContent({
      model: models.text,
      contents: { parts: [{ text: prompt }] },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
            reasoning: { type: Type.STRING },
            outfitName: { type: Type.STRING },
          },
          required: ['itemIds', 'reasoning', 'outfitName'],
        },
      },
    });

    if (!response.text) {
      return errorResponse('No recommendation returned from AI model.', 502, 'EMPTY_RESPONSE');
    }

    return jsonResponse({ recommendation: parseJsonFromModel(response.text), usage });
  });
