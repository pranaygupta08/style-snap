import { describe, it, expect } from 'vitest';
import {
  calculateNextWearScore,
  getWearScoreColor,
  normalizeWearScore,
} from '../wearScore';

const DAY_MS = 1000 * 60 * 60 * 24;

describe('wearScore', () => {
  it('preserves a real score of 0 instead of resetting to 100', () => {
    expect(normalizeWearScore(0)).toBe(0);
    expect(normalizeWearScore(undefined)).toBe(100);
    expect(normalizeWearScore(null)).toBe(100);
  });

  it('clamps out-of-range scores to [0, 100]', () => {
    expect(normalizeWearScore(-15)).toBe(0);
    expect(normalizeWearScore(140)).toBe(100);
  });

  it('applies base decay of 5 when never worn or worn >= 7 days ago', () => {
    const now = 1_700_000_000_000;
    expect(calculateNextWearScore(100, undefined, now)).toBe(95);
    expect(calculateNextWearScore(80, now - 8 * DAY_MS, now)).toBe(75);
  });

  it('applies extra overuse decay (-10 total) when worn within the last 7 days', () => {
    const now = 1_700_000_000_000;
    expect(calculateNextWearScore(100, now - 2 * DAY_MS, now)).toBe(90);
  });

  it('never drops below 0', () => {
    const now = 1_700_000_000_000;
    expect(calculateNextWearScore(0, now - DAY_MS, now)).toBe(0);
    expect(calculateNextWearScore(3, now - DAY_MS, now)).toBe(0);
  });

  it('maps scores to the right color class', () => {
    expect(getWearScoreColor(80)).toBe('bg-green-500');
    expect(getWearScoreColor(50)).toBe('bg-yellow-500');
    expect(getWearScoreColor(0)).toBe('bg-red-500');
  });
});
