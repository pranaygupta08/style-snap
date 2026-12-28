import { AuthError, verifyFirebaseIdToken } from './auth';
import { QuotaError } from './quota';
import { Env, PagesHandler } from './types';

export function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export function errorResponse(
  message: string,
  status: number,
  code: string,
  extra?: Record<string, unknown>,
): Response {
  return jsonResponse({ error: message, code, ...extra }, status);
}

export function handleError(err: unknown): Response {
  if (err instanceof AuthError) {
    return errorResponse(err.message, err.status, err.code);
  }
  if (err instanceof QuotaError) {
    return errorResponse(err.message, 429, err.code, { usage: err.usage });
  }
  console.error('API proxy error:', err);
  return errorResponse('Internal AI service error.', 500, 'INTERNAL_ERROR');
}

export function requireApiKey(env: Env): string {
  if (!env.GEMINI_API_KEY) {
    throw new Error('Server GEMINI_API_KEY is not configured.');
  }
  return env.GEMINI_API_KEY;
}

export function withAuth(
  context: { request: Request; env: Env },
  handler: PagesHandler,
): Promise<Response> {
  return (async () => {
    try {
      const user = await verifyFirebaseIdToken(context.request, context.env);
      return await handler({ request: context.request, env: context.env, user });
    } catch (err) {
      return handleError(err);
    }
  })();
}

export async function readJsonBody<T>(request: Request): Promise<T> {
  const body = await request.json();
  if (!body || typeof body !== 'object') {
    throw new AuthError('Invalid JSON request body.', 400, 'BAD_REQUEST');
  }
  return body as T;
}

export function extractInlineImage(response: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
    };
  }>;
}): string | null {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!parts) return null;
  for (const part of parts) {
    if (part.inlineData?.data) {
      const mimeType = part.inlineData.mimeType || 'image/png';
      return `data:${mimeType};base64,${part.inlineData.data}`;
    }
  }
  return null;
}
