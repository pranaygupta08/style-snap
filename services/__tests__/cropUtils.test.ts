import { describe, it, expect } from 'vitest';
import { clampBox, normalizedBoxToPixels, padBox } from '../cropUtils';

describe('cropUtils', () => {
  it('clamps out-of-range and inverted bounding boxes', () => {
    expect(clampBox({ ymin: 800, xmin: -50, ymax: 200, xmax: 1200 })).toEqual({
      ymin: 200,
      xmin: 0,
      ymax: 800,
      xmax: 1000,
    });
  });

  it('pads a bounding box proportionally while staying within [0, 1000]', () => {
    const padded = padBox({ ymin: 100, xmin: 100, ymax: 300, xmax: 500 }, 0.1);
    expect(padded.ymin).toBe(80);
    expect(padded.ymax).toBe(320);
    expect(padded.xmin).toBe(60);
    expect(padded.xmax).toBe(540);

    const edgePadded = padBox({ ymin: 0, xmin: 0, ymax: 100, xmax: 100 }, 0.5);
    expect(edgePadded.ymin).toBe(0);
    expect(edgePadded.xmin).toBe(0);
  });

  it('converts normalized coordinates to valid integer pixel bounds', () => {
    const rect = normalizedBoxToPixels(
      { ymin: 250, xmin: 500, ymax: 750, xmax: 900 },
      1000,
      800,
      0,
    );
    expect(rect).toEqual({
      x: 500,
      y: 200,
      width: 400,
      height: 400,
    });
  });

  it('never returns zero width or height for tiny boxes', () => {
    const rect = normalizedBoxToPixels({ ymin: 500, xmin: 500, ymax: 500, xmax: 500 }, 1000, 1000, 0);
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
  });
});
