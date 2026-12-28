import { Env, KVLike } from './types';

export interface QuotaConfig {
  dailyImageLimit: number;
  monthlyGlobalImageLimit: number;
  dailyTextLimit: number;
}

export interface UsageStatus {
  dailyImagesUsed: number;
  dailyImagesLimit: number;
  dailyImagesRemaining: number;
  monthlyGlobalImagesUsed: number;
  monthlyGlobalImagesLimit: number;
  globalCapReached: boolean;
  dailyTextUsed: number;
  dailyTextLimit: number;
}

export class QuotaError extends Error {
  constructor(
    message: string,
    public readonly code: 'QUOTA_EXCEEDED' | 'GLOBAL_LIMIT_REACHED' | 'TEXT_QUOTA_EXCEEDED',
    public readonly usage: UsageStatus,
  ) {
    super(message);
  }
}

export function getQuotaConfig(env: Env): QuotaConfig {
  return {
    dailyImageLimit: parsePositiveInt(env.DAILY_IMAGE_LIMIT, 10),
    monthlyGlobalImageLimit: parsePositiveInt(env.MONTHLY_GLOBAL_IMAGE_LIMIT, 220),
    dailyTextLimit: parsePositiveInt(env.DAILY_TEXT_LIMIT, 60),
  };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export function getMonthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7); // YYYY-MM (UTC)
}

async function readCount(kv: KVLike | undefined, key: string): Promise<number> {
  if (!kv) return 0;
  const raw = await kv.get(key);
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export async function getUsageStatus(
  kv: KVLike | undefined,
  uid: string,
  config: QuotaConfig,
  now: Date = new Date(),
): Promise<UsageStatus> {
  const day = getDayKey(now);
  const month = getMonthKey(now);

  const [dailyImagesUsed, monthlyGlobalImagesUsed, dailyTextUsed] = await Promise.all([
    readCount(kv, `user:${uid}:img:${day}`),
    readCount(kv, `global:img:${month}`),
    readCount(kv, `user:${uid}:txt:${day}`),
  ]);

  const dailyImagesRemaining = Math.max(0, config.dailyImageLimit - dailyImagesUsed);
  const globalCapReached = monthlyGlobalImagesUsed >= config.monthlyGlobalImageLimit;

  return {
    dailyImagesUsed,
    dailyImagesLimit: config.dailyImageLimit,
    dailyImagesRemaining,
    monthlyGlobalImagesUsed,
    monthlyGlobalImagesLimit: config.monthlyGlobalImageLimit,
    globalCapReached,
    dailyTextUsed,
    dailyTextLimit: config.dailyTextLimit,
  };
}

/**
 * Checks and increments quota counters for either an image generation call
 * or a text generation call.
 */
export async function consumeQuota(
  kv: KVLike | undefined,
  uid: string,
  kind: 'image' | 'text',
  config: QuotaConfig,
  now: Date = new Date(),
): Promise<UsageStatus> {
  const status = await getUsageStatus(kv, uid, config, now);
  const day = getDayKey(now);
  const month = getMonthKey(now);

  if (kind === 'image') {
    if (status.globalCapReached) {
      throw new QuotaError(
        'Monthly demo limit reached for AI image generation. Please try again next month.',
        'GLOBAL_LIMIT_REACHED',
        status,
      );
    }
    if (status.dailyImagesUsed >= config.dailyImageLimit) {
      throw new QuotaError(
        `Daily limit reached (${config.dailyImageLimit} AI images/day). Try again tomorrow.`,
        'QUOTA_EXCEEDED',
        status,
      );
    }

    const nextDaily = status.dailyImagesUsed + 1;
    const nextGlobal = status.monthlyGlobalImagesUsed + 1;

    if (kv) {
      await Promise.all([
        kv.put(`user:${uid}:img:${day}`, String(nextDaily), { expirationTtl: 60 * 60 * 48 }),
        kv.put(`global:img:${month}`, String(nextGlobal), { expirationTtl: 60 * 60 * 24 * 45 }),
      ]);
    }

    return {
      ...status,
      dailyImagesUsed: nextDaily,
      dailyImagesRemaining: Math.max(0, config.dailyImageLimit - nextDaily),
      monthlyGlobalImagesUsed: nextGlobal,
      globalCapReached: nextGlobal >= config.monthlyGlobalImageLimit,
    };
  }

  if (status.dailyTextUsed >= config.dailyTextLimit) {
    throw new QuotaError(
      `Daily limit reached (${config.dailyTextLimit} AI text requests/day). Try again tomorrow.`,
      'TEXT_QUOTA_EXCEEDED',
      status,
    );
  }

  const nextText = status.dailyTextUsed + 1;
  if (kv) {
    await kv.put(`user:${uid}:txt:${day}`, String(nextText), { expirationTtl: 60 * 60 * 48 });
  }

  return {
    ...status,
    dailyTextUsed: nextText,
  };
}
