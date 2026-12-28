import { GoogleGenAI } from '@google/genai';
import {
  errorResponse,
  extractInlineImage,
  jsonResponse,
  readJsonBody,
  requireApiKey,
  withAuth,
} from '../lib/http';
import { getModels } from '../lib/models';
import { consumeQuota, getQuotaConfig } from '../lib/quota';
import { Env } from '../lib/types';

interface TryOnItemImage {
  category: string;
  description: string;
  imageBase64: string;
  mimeType?: string;
}

interface TryOnBody {
  personImageBase64: string;
  personMimeType?: string;
  items: TryOnItemImage[];
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<TryOnBody>(request);
    if (!body.personImageBase64 || !Array.isArray(body.items) || body.items.length === 0) {
      return errorResponse('Missing personImageBase64 or clothing items.', 400, 'BAD_REQUEST');
    }

    const items = body.items.slice(0, 4);
    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'image', getQuotaConfig(env));
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const personData = body.personImageBase64.split(',')[1] || body.personImageBase64;
    const itemListText = items
      .map((item, idx) => `${idx + 1}. ${item.category}: ${item.description}`)
      .join('\n');

    const parts = [
      {
        inlineData: {
          mimeType: body.personMimeType || 'image/jpeg',
          data: personData,
        },
      },
      ...items.map((item) => ({
        inlineData: {
          mimeType: item.mimeType || 'image/png',
          data: item.imageBase64.split(',')[1] || item.imageBase64,
        },
      })),
      {
        text: `Generate a realistic virtual try-on photograph of the person in the first image wearing these exact clothing items:\n${itemListText}\nPreserve the person's face, identity, hair, pose, body proportions, and natural lighting. Keep it tasteful, natural, and photorealistic.`,
      },
    ];

    const response = await ai.models.generateContent({
      model: models.image,
      contents: { parts },
    });

    const imageDataUrl = extractInlineImage(response);
    if (!imageDataUrl) {
      return errorResponse('Could not generate try-on preview.', 502, 'EMPTY_RESPONSE', { usage });
    }

    return jsonResponse({ imageDataUrl, usage });
  });
