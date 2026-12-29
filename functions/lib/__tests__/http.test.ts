import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@google/genai';
import { AuthError } from '../auth';
import { handleError, parseJsonFromModel } from '../http';
import { DEFAULT_IMAGE_MODEL, DEFAULT_LIVE_MODEL, DEFAULT_TEXT_MODEL, getModels } from '../models';
import { QuotaError } from '../quota';

describe('models config', () => {
  it('uses current Gemini model defaults', () => {
    expect(DEFAULT_TEXT_MODEL).toBe('gemini-3.5-flash-lite');
    expect(DEFAULT_IMAGE_MODEL).toBe('gemini-3.1-flash-lite-image');
    expect(DEFAULT_LIVE_MODEL).toBe('gemini-live-1');
    expect(getModels({ GEMINI_API_KEY: 'test' })).toEqual({
      text: 'gemini-3.5-flash-lite',
      image: 'gemini-3.1-flash-lite-image',
      live: 'gemini-live-1',
    });
  });

  it('allows env overrides', () => {
    const models = getModels({
      GEMINI_API_KEY: 'test',
      GEMINI_TEXT_MODEL: 'custom-text',
      GEMINI_IMAGE_MODEL: 'custom-image',
      GEMINI_LIVE_MODEL: 'custom-live',
    });
    expect(models).toEqual({
      text: 'custom-text',
      image: 'custom-image',
      live: 'custom-live',
    });
  });
});

describe('parseJsonFromModel', () => {
  it('parses plain JSON', () => {
    expect(parseJsonFromModel<{ ok: boolean }>('{"ok":true}')).toEqual({ ok: true });
  });

  it('strips markdown json code fences', () => {
    expect(parseJsonFromModel<{ ids: string[] }>('```json\n{"ids":["a","b"]}\n```')).toEqual({
      ids: ['a', 'b'],
    });
  });

  it('throws on invalid JSON', () => {
    expect(() => parseJsonFromModel('not json at all')).toThrow();
  });
});

describe('handleError', () => {
  it('returns AuthError status and code', async () => {
    const res = handleError(new AuthError('Bad token', 401, 'INVALID_TOKEN'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Bad token', code: 'INVALID_TOKEN' });
  });

  it('returns 429 for QuotaError', async () => {
    const res = handleError(
      new QuotaError('Daily limit reached', 'QUOTA_EXCEEDED', {
        dailyImagesUsed: 10,
        dailyImagesLimit: 10,
        dailyImagesRemaining: 0,
        monthlyGlobalImagesUsed: 10,
        monthlyGlobalImagesLimit: 220,
        globalCapReached: false,
        dailyTextUsed: 0,
        dailyTextLimit: 60,
        welcomeCutoutAvailable: true,
      }),
    );
    expect(res.status).toBe(429);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('QUOTA_EXCEEDED');
  });

  it('surfaces sanitized ApiError details without leaking keys', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new ApiError({
      status: 404,
      message: 'Model not found for key AIzaSySecretKey123456789',
    });
    const res = handleError(err);
    spy.mockRestore();

    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string; code: string; upstreamStatus: number };
    expect(body.code).toBe('UPSTREAM_AI_ERROR');
    expect(body.upstreamStatus).toBe(404);
    expect(body.error).toContain('[REDACTED]');
    expect(body.error).not.toContain('AIzaSySecretKey123456789');
  });

  it('maps upstream 429 ApiError to HTTP 429', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = handleError(new ApiError({ status: 429, message: 'Resource exhausted' }));
    spy.mockRestore();

    expect(res.status).toBe(429);
    const body = (await res.json()) as { upstreamStatus: number };
    expect(body.upstreamStatus).toBe(429);
  });

  it('returns generic 500 for unexpected non-ApiError exceptions', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = handleError(new Error('internal boom'));
    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'Internal AI service error.',
      code: 'INTERNAL_ERROR',
    });
  });
});
