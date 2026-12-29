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
import { consumeImageOrWelcomeQuotaForEnv } from '../lib/quota';
import { Env } from '../lib/types';
import { validateImageInput } from '../lib/validation';

interface ExtractBody {
  imageBase64: string;
  mimeType?: string;
  category?: string;
  color?: string;
  description?: string;
  useWelcomeBonus?: boolean;
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<ExtractBody>(request);
    const image = validateImageInput(body.imageBase64, body.mimeType, 'image');

    const { usage, usedWelcomeBonus } = await consumeImageOrWelcomeQuotaForEnv(
      env,
      user.uid,
      body.useWelcomeBonus === true,
    );
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);
    const prompt = buildExtractionPrompt({
      category: body.category,
      color: body.color,
      description: body.description,
    });

    const response = await ai.models.generateContent({
      model: models.image,
      contents: {
        parts: [
          { inlineData: { mimeType: image.mimeType, data: image.data } },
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
    return jsonResponse({ imageDataUrl, usage, usedWelcomeBonus });
  });
