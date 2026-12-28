const MS_PER_DAY = 1000 * 60 * 60 * 24;

export const DEFAULT_WEAR_SCORE = 100;
export const BASE_WEAR_DECAY = 5;
export const OVERUSE_EXTRA_DECAY = 5;
export const OVERUSE_WINDOW_DAYS = 7;

/**
 * Returns a valid wear score in [0, 100].
 * Uses nullish coalescing so a real score of 0 is preserved (not reset to 100).
 */
export function normalizeWearScore(score: number | undefined | null): number {
  const value = score ?? DEFAULT_WEAR_SCORE;
  if (!Number.isFinite(value)) return DEFAULT_WEAR_SCORE;
  return Math.max(0, Math.min(100, value));
}

/**
 * Calculates the next wear score when an item is worn.
 * - Base decay: -5
 * - Over-usage penalty: additional -5 if worn within the last 7 days
 * - Clamped to [0, 100]
 */
export function calculateNextWearScore(
  currentScore: number | undefined | null,
  lastWornDate: number | undefined,
  now: number = Date.now(),
): number {
  const base = normalizeWearScore(currentScore);
  let decay = BASE_WEAR_DECAY;

  if (lastWornDate !== undefined) {
    const daysSinceLastWear = (now - lastWornDate) / MS_PER_DAY;
    if (daysSinceLastWear < OVERUSE_WINDOW_DAYS) {
      decay += OVERUSE_EXTRA_DECAY;
    }
  }

  return Math.max(0, base - decay);
}

export function getWearScoreColor(score: number | undefined | null): string {
  const value = normalizeWearScore(score);
  if (value > 75) return 'bg-green-500';
  if (value > 40) return 'bg-yellow-500';
  return 'bg-red-500';
}
