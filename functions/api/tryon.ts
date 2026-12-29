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
import { consumeQuotaForEnv } from '../lib/quota';
import { Env } from '../lib/types';
import { validateImageInput } from '../lib/validation';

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
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return errorResponse('Missing clothing items.', 400, 'BAD_REQUEST');
    }

    const personImage = validateImageInput(
      body.personImageBase64,
      body.personMimeType,
      'person photo',
    );
    const rawItems = body.items.slice(0, 4);
    const validatedItems = rawItems.map((item, idx) => ({
      category: item.category,
      description: item.description,
      image: validateImageInput(
        item.imageBase64,
        item.mimeType || 'image/png',
        `clothing item ${idx + 1}`,
      ),
    }));

    const usage = await consumeQuotaForEnv(env, user.uid, 'image');
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const itemListText = validatedItems
      .map((item, idx) => `${idx + 1}. ${item.category}: ${item.description}`)
      .join('\n');

    const parts = [
      {
        inlineData: {
          mimeType: personImage.mimeType,
          data: personImage.data,
        },
      },
      ...validatedItems.map((item) => ({
        inlineData: {
          mimeType: item.image.mimeType,
          data: item.image.data,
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
