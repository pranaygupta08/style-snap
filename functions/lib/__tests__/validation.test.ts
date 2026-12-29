import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES, validateImageInput } from '../validation';

const SAMPLE_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const SAMPLE_B64 = Buffer.from(SAMPLE_BYTES).toString('base64');

describe('validateImageInput', () => {
  it('accepts valid raw base64 JPEG', () => {
    const res = validateImageInput(SAMPLE_B64, 'image/jpeg');
    expect(res.mimeType).toBe('image/jpeg');
    expect(res.data).toBe(SAMPLE_B64);
    expect(res.byteLength).toBe(SAMPLE_BYTES.byteLength);
  });

  it('parses data URLs and extracts MIME type', () => {
    const res = validateImageInput(`data:image/png;base64,${SAMPLE_B64}`);
    expect(res.mimeType).toBe('image/png');
    expect(res.data).toBe(SAMPLE_B64);
  });

  it('accepts WebP images', () => {
    const res = validateImageInput(`data:image/webp;base64,${SAMPLE_B64}`, 'image/webp');
    expect(res.mimeType).toBe('image/webp');
  });

  it('rejects missing or empty values with 400', () => {
    expect(() => validateImageInput('', 'image/jpeg')).toThrowError(/missing/i);
    expect(() => validateImageInput(null, 'image/jpeg')).toThrowError(/missing/i);
    expect(() => validateImageInput('data:image/jpeg;base64,', 'image/jpeg')).toThrowError(
      /empty/i,
    );
  });

  it('rejects unsupported MIME types with 415', () => {
    try {
      validateImageInput(SAMPLE_B64, 'image/svg+xml');
      throw new Error('should have thrown');
    } catch (err) {
      expect((err as { status?: number; code?: string }).status).toBe(415);
      expect((err as { status?: number; code?: string }).code).toBe('UNSUPPORTED_MEDIA_TYPE');
    }
  });

  it('rejects spoofed data URL MIME even if mimeType arg says image/jpeg', () => {
    try {
      validateImageInput(`data:text/html;base64,${SAMPLE_B64}`, 'image/jpeg');
      throw new Error('should have thrown');
    } catch (err) {
      expect((err as { status?: number }).status).toBe(415);
    }
  });

  it('rejects invalid base64 characters with 400', () => {
    try {
      validateImageInput('not!valid@base64###', 'image/jpeg');
      throw new Error('should have thrown');
    } catch (err) {
      expect((err as { status?: number; code?: string }).status).toBe(400);
      expect((err as { status?: number; code?: string }).code).toBe('INVALID_IMAGE');
    }
  });

  it('rejects images larger than MAX_IMAGE_BYTES with 413', () => {
    const tooLarge = 'A'.repeat(Math.ceil(((MAX_IMAGE_BYTES + 1024) * 4) / 3));
    try {
      validateImageInput(tooLarge, 'image/jpeg', 'photo');
      throw new Error('should have thrown');
    } catch (err) {
      expect((err as { status?: number; code?: string }).status).toBe(413);
      expect((err as { status?: number; code?: string }).code).toBe('IMAGE_TOO_LARGE');
    }
  });
});
