import { describe, it, expect } from 'vitest';
import {
  consumeImageOrWelcomeQuota,
  consumeImageOrWelcomeQuotaForEnv,
  consumeQuota,
  consumeQuotaForEnv,
  getUsageStatus,
  getUsageStatusForEnv,
  QuotaError,
} from '../quota';
import { Env, KVLike } from '../types';

function createMemoryKV(): KVLike {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    put: async (key, value) => {
      map.set(key, value);
    },
  };
}

const config = {
  dailyImageLimit: 2,
  monthlyGlobalImageLimit: 3,
  dailyTextLimit: 2,
};

describe('quota', () => {
  it('tracks daily per-user image usage and blocks when exceeded', async () => {
    const kv = createMemoryKV();
    const now = new Date('2026-12-28T12:00:00Z');

    const after1 = await consumeQuota(kv, 'u1', 'image', config, now);
    expect(after1.dailyImagesUsed).toBe(1);
    expect(after1.dailyImagesRemaining).toBe(1);

    const after2 = await consumeQuota(kv, 'u1', 'image', config, now);
    expect(after2.dailyImagesUsed).toBe(2);
    expect(after2.dailyImagesRemaining).toBe(0);

    await expect(consumeQuota(kv, 'u1', 'image', config, now)).rejects.toThrow(QuotaError);
  });

  it('enforces the global monthly image cap across users', async () => {
    const kv = createMemoryKV();
    const now = new Date('2026-12-28T12:00:00Z');

    await consumeQuota(kv, 'u1', 'image', config, now);
    await consumeQuota(kv, 'u1', 'image', config, now);
    const third = await consumeQuota(kv, 'u2', 'image', config, now);
    expect(third.globalCapReached).toBe(true);

    await expect(consumeQuota(kv, 'u3', 'image', config, now)).rejects.toMatchObject({
      code: 'GLOBAL_LIMIT_REACHED',
    });

    const status = await getUsageStatus(kv, 'u3', config, now);
    expect(status.monthlyGlobalImagesUsed).toBe(3);
    expect(status.globalCapReached).toBe(true);
  });

  it('tracks daily text requests independently from image quota', async () => {
    const kv = createMemoryKV();
    const now = new Date('2026-12-28T12:00:00Z');

    await consumeQuota(kv, 'u1', 'text', config, now);
    const after2 = await consumeQuota(kv, 'u1', 'text', config, now);
    expect(after2.dailyTextUsed).toBe(2);
    expect(after2.dailyImagesUsed).toBe(0);

    await expect(consumeQuota(kv, 'u1', 'text', config, now)).rejects.toMatchObject({
      code: 'TEXT_QUOTA_EXCEEDED',
    });
  });

  it('grants one free welcome Studio Cutout per user without spending daily credits', async () => {
    const kv = createMemoryKV();
    const now = new Date('2026-12-28T12:00:00Z');

    const before = await getUsageStatus(kv, 'u1', config, now);
    expect(before.welcomeCutoutAvailable).toBe(true);

    const first = await consumeImageOrWelcomeQuota(kv, 'u1', config, true, now);
    expect(first.usedWelcomeBonus).toBe(true);
    expect(first.usage.dailyImagesUsed).toBe(0);
    expect(first.usage.dailyImagesRemaining).toBe(2);
    expect(first.usage.monthlyGlobalImagesUsed).toBe(1);
    expect(first.usage.welcomeCutoutAvailable).toBe(false);

    // Second request with useWelcomeBonus=true must charge normal daily credit.
    const second = await consumeImageOrWelcomeQuota(kv, 'u1', config, true, now);
    expect(second.usedWelcomeBonus).toBe(false);
    expect(second.usage.dailyImagesUsed).toBe(1);
    expect(second.usage.dailyImagesRemaining).toBe(1);
    expect(second.usage.monthlyGlobalImagesUsed).toBe(2);
  });

  it('still blocks welcome cutout when monthly global cap is reached', async () => {
    const kv = createMemoryKV();
    const now = new Date('2026-12-28T12:00:00Z');

    await consumeQuota(kv, 'u1', 'image', config, now);
    await consumeQuota(kv, 'u1', 'image', config, now);
    await consumeQuota(kv, 'u2', 'image', config, now);

    await expect(consumeImageOrWelcomeQuota(kv, 'u3', config, true, now)).rejects.toMatchObject({
      code: 'GLOBAL_LIMIT_REACHED',
    });
  });

  it('delegates to atomic QUOTA_DO service binding when configured', async () => {
    let calls = 0;
    const mockDoEnv: Env = {
      GEMINI_API_KEY: 'test',
      DAILY_IMAGE_LIMIT: '1',
      MONTHLY_GLOBAL_IMAGE_LIMIT: '5',
      DAILY_TEXT_LIMIT: '2',
      QUOTA_DO: {
        fetch: async (input) => {
          calls++;
          if (String(input).endsWith('/status')) {
            return Response.json({
              usage: {
                dailyImagesUsed: 0,
                dailyImagesLimit: 1,
                dailyImagesRemaining: 1,
                monthlyGlobalImagesUsed: 0,
                monthlyGlobalImagesLimit: 5,
                globalCapReached: false,
                dailyTextUsed: 0,
                dailyTextLimit: 2,
                welcomeCutoutAvailable: true,
              },
            });
          }
          if (calls === 2) {
            return Response.json({
              usedWelcomeBonus: true,
              usage: {
                dailyImagesUsed: 0,
                dailyImagesLimit: 1,
                dailyImagesRemaining: 1,
                monthlyGlobalImagesUsed: 1,
                monthlyGlobalImagesLimit: 5,
                globalCapReached: false,
                dailyTextUsed: 0,
                dailyTextLimit: 2,
                welcomeCutoutAvailable: false,
              },
            });
          }
          return Response.json(
            {
              error: 'Daily limit reached.',
              code: 'QUOTA_EXCEEDED',
              usage: {
                dailyImagesUsed: 1,
                dailyImagesLimit: 1,
                dailyImagesRemaining: 0,
                monthlyGlobalImagesUsed: 2,
                monthlyGlobalImagesLimit: 5,
                globalCapReached: false,
                dailyTextUsed: 0,
                dailyTextLimit: 2,
                welcomeCutoutAvailable: false,
              },
            },
            { status: 429 },
          );
        },
      },
    };

    const status = await getUsageStatusForEnv(mockDoEnv, 'u1');
    expect(status.welcomeCutoutAvailable).toBe(true);

    const welcome = await consumeImageOrWelcomeQuotaForEnv(mockDoEnv, 'u1', true);
    expect(welcome.usedWelcomeBonus).toBe(true);
    expect(welcome.usage.welcomeCutoutAvailable).toBe(false);

    await expect(consumeQuotaForEnv(mockDoEnv, 'u1', 'image')).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
  });
});
