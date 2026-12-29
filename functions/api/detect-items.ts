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

interface DetectItemsBody {
  imageBase64: string;
  mimeType?: string;
  referenceSelfieBase64?: string;
  referenceSelfieMimeType?: string;
}

const CATEGORIES = ['Top', 'Bottom', 'Shoes', 'Outerwear', 'Accessory'];

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<DetectItemsBody>(request);
    const targetImage = validateImageInput(body.imageBase64, body.mimeType, 'photo');
    const hasReference =
      typeof body.referenceSelfieBase64 === 'string' && body.referenceSelfieBase64.trim().length > 0;
    const referenceImage = hasReference
      ? validateImageInput(
          body.referenceSelfieBase64,
          body.referenceSelfieMimeType,
          'reference selfie',
        )
      : null;

    const usage = await consumeQuotaForEnv(env, user.uid, 'text');
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

    if (referenceImage) {
      parts.push({ inlineData: { mimeType: referenceImage.mimeType, data: referenceImage.data } });
      parts.push({ inlineData: { mimeType: targetImage.mimeType, data: targetImage.data } });
      parts.push({
        text: `Image 1 is the user's reference selfie. Image 2 is an outfit or group photo.

Step 1: Find the person in Image 2 whose face matches the person in Image 1.
- If the person from Image 1 is NOT clearly present in Image 2, set userFound to false, matchConfidence to "low", and return an empty items array.
- If found, note whether their full body is clearly visible (isFullBodyCandidate).

Step 2: ONLY extract distinct, clearly visible clothing items worn by THAT matched person in Image 2. Completely ignore every other person in the photo.

For each item return:
- category: one of Top, Bottom, Shoes, Outerwear, Accessory
- color: primary color name (e.g. "Navy", "White", "Black")
- description: short natural description (e.g. "Slim-fit navy denim jeans")
- tags: 2-4 concise fashion style tags
- confidence: "high", "medium", or "low"
- boundingBox: normalized 0-1000 coordinates [ymin, xmin, ymax, xmax] tightly framing ONLY that garment in Image 2.

Skip heavily obscured, tiny, or blurry garments.`,
      });
    } else {
      parts.push({ inlineData: { mimeType: targetImage.mimeType, data: targetImage.data } });
      parts.push({
        text: `Analyze this clothing or outfit photo. Identify the primary person or clothing layout and extract each distinct, clearly visible garment.

Set userFound to true and matchConfidence to "high". Set isFullBodyCandidate to true if a full-body view of one person is clearly visible.

For each item return:
- category: one of Top, Bottom, Shoes, Outerwear, Accessory
- color: primary color name (e.g. "Navy", "White", "Black")
- description: short natural description
- tags: 2-4 concise fashion style tags
- confidence: "high", "medium", or "low"
- boundingBox: normalized 0-1000 coordinates [ymin, xmin, ymax, xmax] tightly framing ONLY that garment.

Skip heavily obscured, tiny, or blurry garments.`,
      });
    }

    const response = await ai.models.generateContent({
      model: models.text,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            userFound: { type: Type.BOOLEAN },
            matchConfidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
            isFullBodyCandidate: { type: Type.BOOLEAN },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING, enum: CATEGORIES },
                  color: { type: Type.STRING },
                  description: { type: Type.STRING },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
                  boundingBox: {
                    type: Type.OBJECT,
                    properties: {
                      ymin: { type: Type.NUMBER },
                      xmin: { type: Type.NUMBER },
                      ymax: { type: Type.NUMBER },
                      xmax: { type: Type.NUMBER },
                    },
                    required: ['ymin', 'xmin', 'ymax', 'xmax'],
                  },
                },
                required: ['category', 'color', 'description', 'tags', 'confidence', 'boundingBox'],
              },
            },
          },
          required: ['userFound', 'matchConfidence', 'isFullBodyCandidate', 'items'],
        },
      },
    });

    if (!response.text) {
      return errorResponse('No detection result returned from AI model.', 502, 'EMPTY_RESPONSE');
    }

    return jsonResponse({ result: parseJsonFromModel(response.text), usage });
  });
