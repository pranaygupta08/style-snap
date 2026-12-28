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

interface ExtractBody {
  imageBase64: string;
  mimeType?: string;
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<ExtractBody>(request);
    if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
      return errorResponse('Missing imageBase64.', 400, 'BAD_REQUEST');
    }

    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'image', getQuotaConfig(env));
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);
    const cleanData = body.imageBase64.split(',')[1] || body.imageBase64;
    const mimeType = body.mimeType || 'image/jpeg';

    const response = await ai.models.generateContent({
      model: models.image,
      contents: {
        parts: [
          { inlineData: { mimeType, data: cleanData } },
          {
            text: 'Edit this image to remove the background and the person wearing the item. Keep the clothing item looking 3D and volumetric, as if it is still being worn (ghost mannequin effect). Preserve natural folds, shadows, and lighting. Do not flatten the item. Place it on a solid white background.',
          },
        ],
      },
    });

    const imageDataUrl = extractInlineImage(response);
    return jsonResponse({ imageDataUrl, usage });
  });
