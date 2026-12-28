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

interface SearchInventoryItem {
  id: string;
  desc: string;
  tags: string[];
  cat: string;
  col: string;
  brand?: string;
}

interface SearchBody {
  query: string;
  inventory: SearchInventoryItem[];
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<SearchBody>(request);
    if (!body.query?.trim() || !Array.isArray(body.inventory)) {
      return errorResponse('Missing query or inventory.', 400, 'BAD_REQUEST');
    }

    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'text', getQuotaConfig(env));
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const safeInventory = body.inventory.slice(0, 300);
    const response = await ai.models.generateContent({
      model: models.text,
      contents: {
        parts: [
          {
            text: `
I have a wardrobe with these items: ${JSON.stringify(safeInventory)}.

The user is searching for: "${body.query.trim().slice(0, 200)}".

Return a JSON object containing an array of 'ids' of the items that match the user's intent.
If the user asks for a specific style (e.g., "formal", "summer"), infer matches based on description and tags.
If no items match, return an empty array.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ids: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
        },
      },
    });

    const parsed = response.text
      ? parseJsonFromModel<{ ids?: string[] }>(response.text)
      : { ids: [] };
    return jsonResponse({ ids: parsed.ids || [], usage });
  });
