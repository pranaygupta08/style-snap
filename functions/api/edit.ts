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

interface EditBody {
  imageBase64: string;
  prompt: string;
  mimeType?: string;
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<EditBody>(request);
    if (!body.prompt?.trim()) {
      return errorResponse('Missing prompt.', 400, 'BAD_REQUEST');
    }
    const image = validateImageInput(body.imageBase64, body.mimeType || 'image/png', 'image');

    const prompt = body.prompt.trim().slice(0, 300);
    const usage = await consumeQuotaForEnv(env, user.uid, 'image');
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const response = await ai.models.generateContent({
      model: models.image,
      contents: {
        parts: [
          { inlineData: { mimeType: image.mimeType, data: image.data } },
          {
            text: `Edit this clothing image based on the following instruction: "${prompt}". IMPORTANT: Maintain the 3D, volumetric, ghost mannequin effect. Do not flatten the image. Keep a white background.`,
          },
        ],
      },
    });

    const imageDataUrl = extractInlineImage(response);
    if (!imageDataUrl) {
      return errorResponse('Could not generate edited image.', 502, 'EMPTY_RESPONSE', { usage });
    }

    return jsonResponse({ imageDataUrl, usage });
  });
