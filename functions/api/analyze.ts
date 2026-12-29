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
import { consumeQuotaForEnv } from '../lib/quota';
import { Env } from '../lib/types';
import { validateImageInput } from '../lib/validation';

interface AnalyzeBody {
  imageBase64: string;
  mimeType?: string;
}

const CATEGORIES = ['Top', 'Bottom', 'Shoes', 'Outerwear', 'Accessory', 'Unknown'];

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<AnalyzeBody>(request);
    const image = validateImageInput(body.imageBase64, body.mimeType, 'image');

    const usage = await consumeQuotaForEnv(env, user.uid, 'text');
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const response = await ai.models.generateContent({
      model: models.text,
      contents: {
        parts: [
          { inlineData: { mimeType: image.mimeType, data: image.data } },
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
