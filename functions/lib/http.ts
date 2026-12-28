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

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function getUpstreamStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const candidate = (err as { status?: unknown }).status;
  return typeof candidate === 'number' && candidate >= 400 && candidate < 600
    ? candidate
    : null;
}

export function handleError(err: unknown): Response {
  if (err instanceof AuthError) {
    return errorResponse(err.message, err.status, err.code);
  }
  if (err instanceof QuotaError) {
    return errorResponse(err.message, 429, err.code, { usage: err.usage });
  }
  console.error('API proxy error:', err);

  const upstreamStatus = getUpstreamStatus(err);
  if (upstreamStatus !== null && err instanceof Error) {
    const safeMsg = sanitizeErrorMessage(err.message);
    const httpStatus = upstreamStatus === 429 ? 429 : 502;
    return errorResponse(
      safeMsg ? `AI service error (${upstreamStatus}): ${safeMsg}` : `AI service error (${upstreamStatus}).`,
      httpStatus,
      'UPSTREAM_AI_ERROR',
      { upstreamStatus },
    );
  }

  return errorResponse('Internal AI service error.', 500, 'INTERNAL_ERROR');
}

export function parseJsonFromModel<T>(raw: string): T {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(unfenced) as T;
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
