import { BoundingBox } from '../types';

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Clamps a normalized 0..1000 bounding box to valid ordered coordinates.
 */
export function clampBox(box: BoundingBox): BoundingBox {
  const ymin = Math.max(0, Math.min(1000, Math.min(box.ymin, box.ymax)));
  const ymax = Math.max(0, Math.min(1000, Math.max(box.ymin, box.ymax)));
  const xmin = Math.max(0, Math.min(1000, Math.min(box.xmin, box.xmax)));
  const xmax = Math.max(0, Math.min(1000, Math.max(box.xmin, box.xmax)));
  return { ymin, xmin, ymax, xmax };
}

/**
 * Expands a normalized 0..1000 bounding box by a relative margin (e.g. 0.08 = 8%)
 * so cropped garments have breathing room around edges.
 */
export function padBox(box: BoundingBox, paddingFraction: number = 0.08): BoundingBox {
  const safe = clampBox(box);
  const w = safe.xmax - safe.xmin;
  const h = safe.ymax - safe.ymin;
  const padX = w * paddingFraction;
  const padY = h * paddingFraction;
  return clampBox({
    ymin: safe.ymin - padY,
    xmin: safe.xmin - padX,
    ymax: safe.ymax + padY,
    xmax: safe.xmax + padX,
  });
}

/**
 * Converts a normalized 0..1000 bounding box to integer pixel coordinates.
 */
export function normalizedBoxToPixels(
  box: BoundingBox,
  imageWidth: number,
  imageHeight: number,
  paddingFraction: number = 0.08,
): PixelRect {
  const padded = padBox(box, paddingFraction);
  const x = Math.floor((padded.xmin / 1000) * imageWidth);
  const y = Math.floor((padded.ymin / 1000) * imageHeight);
  const right = Math.ceil((padded.xmax / 1000) * imageWidth);
  const bottom = Math.ceil((padded.ymax / 1000) * imageHeight);

  return {
    x: Math.max(0, Math.min(imageWidth - 1, x)),
    y: Math.max(0, Math.min(imageHeight - 1, y)),
    width: Math.max(1, Math.min(imageWidth - x, right - x)),
    height: Math.max(1, Math.min(imageHeight - y, bottom - y)),
  };
}

/**
 * Crops a garment region out of a source image data URL using an offscreen Canvas.
 * Returns a compressed JPEG data URL (cost: $0, runs entirely in the browser).
 */
export function cropDataUrlToBox(
  sourceDataUrl: string,
  box: BoundingBox,
  maxDimension: number = 768,
  quality: number = 0.85,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const rect = normalizedBoxToPixels(box, img.naturalWidth, img.naturalHeight, 0.08);
      const scale = Math.min(1, maxDimension / Math.max(rect.width, rect.height));
      const outW = Math.max(1, Math.round(rect.width * scale));
      const outH = Math.max(1, Math.round(rect.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not create canvas context for cropping.'));
        return;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, outW, outH);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Failed to load source image for cropping.'));
    img.src = sourceDataUrl;
  });
}
