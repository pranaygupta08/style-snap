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

interface AnalyzeBody {
  imageBase64: string;
  mimeType?: string;
}

const CATEGORIES = ['Top', 'Bottom', 'Shoes', 'Outerwear', 'Accessory', 'Unknown'];

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<AnalyzeBody>(request);
    if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
      return errorResponse('Missing imageBase64.', 400, 'BAD_REQUEST');
    }

    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'text', getQuotaConfig(env));
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);
    const cleanData = body.imageBase64.split(',')[1] || body.imageBase64;
    const mimeType = body.mimeType || 'image/jpeg';

    const response = await ai.models.generateContent({
      model: models.text,
      contents: {
        parts: [
          { inlineData: { mimeType, data: cleanData } },
          {
            text: 'Analyze this clothing item. Identify the category (Top, Bottom, Shoes, Outerwear, Accessory), primary color, a short description, and 3 fashion style tags.',
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING, enum: CATEGORIES },
            color: { type: Type.STRING },
            description: { type: Type.STRING },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['category', 'color', 'description', 'tags'],
        },
      },
    });

    if (!response.text) {
      return errorResponse('No analysis returned from AI model.', 502, 'EMPTY_RESPONSE');
    }

    return jsonResponse({ analysis: parseJsonFromModel(response.text), usage });
  });
