import { GoogleGenAI } from '@google/genai';
import {
  errorResponse,
  jsonResponse,
  readJsonBody,
  requireApiKey,
  withAuth,
} from '../lib/http';
import { getModels } from '../lib/models';
import { consumeQuota, getQuotaConfig } from '../lib/quota';
import { Env } from '../lib/types';

interface ChatMessageInput {
  role: 'user' | 'model';
  text: string;
}

interface ChatBody {
  history: ChatMessageInput[];
  message: string;
  wardrobeContext: string;
}

export const onRequestPost = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ request, env, user }) => {
    const body = await readJsonBody<ChatBody>(request);
    if (!body.message?.trim()) {
      return errorResponse('Missing message.', 400, 'BAD_REQUEST');
    }

    const usage = await consumeQuota(env.QUOTA_KV, user.uid, 'text', getQuotaConfig(env));
    const ai = new GoogleGenAI({ apiKey: requireApiKey(env) });
    const models = getModels(env);

    const history = Array.isArray(body.history) ? body.history.slice(-20) : [];
    const wardrobeContext = (body.wardrobeContext || "The user's wardrobe is currently empty.").slice(
      0,
      12_000,
    );

    const response = await ai.models.generateContent({
      model: models.text,
      contents: [
        ...history.map((m) => ({
          role: m.role === 'model' ? 'model' : 'user',
          parts: [{ text: String(m.text || '').slice(0, 2000) }],
        })),
        { role: 'user', parts: [{ text: body.message.trim().slice(0, 2000) }] },
      ],
      config: {
        systemInstruction: `You are Vogue, an expert fashion stylist.
${wardrobeContext}

Your goal is to help the user dress better using their OWN clothes, but also suggest missing pieces if necessary.
You have access to Google Search to find current weather, trends, or celebrity styles.
Always prioritize items from the user's wardrobe in your suggestions.
Keep responses friendly, stylish, and concise (under 150 words usually).`,
        tools: [{ googleSearch: {} }],
      },
    });

    const text = response.text || "I'm having trouble thinking of a style right now.";
    const sources =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map((chunk: { web?: { uri?: string; title?: string } }) =>
          chunk.web?.uri ? { uri: chunk.web.uri, title: chunk.web.title || chunk.web.uri } : null,
        )
        .filter((s): s is { uri: string; title: string } => Boolean(s)) || [];

    return jsonResponse({ text, sources, usage });
  });
