import { GoogleGenAI, Modality } from '@google/genai';
import { jsonResponse, readJsonBody, requireApiKey, withAuth } from '../lib/http';
import { getModels } from '../lib/models';
import { consumeQuota, getQuotaConfig } from '../lib/quota';
import { Env } from '../lib/types';

interface LiveTokenBody {
  wardrobeContext?: string;
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<LiveTokenBody>(request);
    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'text', getQuotaConfig(env));

    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);
    const wardrobeContext = (body.wardrobeContext || "The user's wardrobe is currently empty.").slice(
      0,
      8_000,
    );

    const now = Date.now();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 15 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: {
          model: models.live,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } },
            },
            systemInstruction: `You are a high-energy, helpful fashion stylist named Vogue.
${wardrobeContext}
Help the user pick outfits from their wardrobe. Be concise and conversational.`,
          },
        },
      },
    });

    return jsonResponse({
      token: token.name,
      model: models.live,
      usage,
    });
  });
