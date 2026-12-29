import { GoogleGenAI } from '@google/genai';
import {
  errorResponse,
  extractInlineImage,
  jsonResponse,
  readJsonBody,
  requireApiKey,
  withAuth,
} from '../lib/http';
import { buildExtractionPrompt } from '../lib/extractPrompt';
import { getModels } from '../lib/models';
import { consumeQuota, getQuotaConfig } from '../lib/quota';
import { Env } from '../lib/types';

interface ExtractBody {
  imageBase64: string;
  mimeType?: string;
  category?: string;
  color?: string;
  description?: string;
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
    const prompt = buildExtractionPrompt({
      category: body.category,
      color: body.color,
      description: body.description,
    });

    const response = await ai.models.generateContent({
      model: models.image,
      contents: {
        parts: [
          { inlineData: { mimeType, data: cleanData } },
          { text: prompt },
        ],
      },
    });

    const imageDataUrl = extractInlineImage(response);
    if (!imageDataUrl) {
      return errorResponse('Could not extract studio garment cutout.', 502, 'EMPTY_RESPONSE', {
        usage,
      });
    }
    return jsonResponse({ imageDataUrl, usage });
  });
