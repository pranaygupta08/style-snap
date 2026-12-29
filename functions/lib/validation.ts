import { AuthError } from './auth';

export const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB decoded per image

const MAX_BASE64_LENGTH = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 128;
const DATA_URL_RE = /^data:([^;,]+)?(?:;base64)?,(.*)$/is;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export interface ValidatedImage {
  data: string;
  mimeType: string;
  byteLength: number;
}

function estimateBase64Bytes(cleanBase64: string): number {
  const padding = cleanBase64.endsWith('==') ? 2 : cleanBase64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleanBase64.length * 3) / 4) - padding);
}

/**
 * Validates a base64 image string (raw or data URL) and MIME type before
 * consuming AI quota or calling Gemini.
 */
export function validateImageInput(
  rawBase64: unknown,
  rawMimeType?: unknown,
  label: string = 'image',
): ValidatedImage {
  if (typeof rawBase64 !== 'string' || rawBase64.trim().length === 0) {
    throw new AuthError(`Missing ${label} data.`, 400, 'BAD_REQUEST');
  }

  let dataPart = rawBase64.trim();
  let detectedMime: string | undefined;

  if (dataPart.startsWith('data:')) {
    const match = dataPart.match(DATA_URL_RE);
    if (!match) {
      throw new AuthError(`Invalid ${label} data URL.`, 400, 'INVALID_IMAGE');
    }
    detectedMime = match[1]?.trim().toLowerCase();
    dataPart = (match[2] || '').trim();
  }

  const providedMime =
    typeof rawMimeType === 'string' && rawMimeType.trim().length > 0
      ? rawMimeType.trim().toLowerCase()
      : undefined;

  const mimeType = providedMime || detectedMime || 'image/jpeg';

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw new AuthError(
      `Unsupported ${label} format (${mimeType}). Use JPEG, PNG, or WebP.`,
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );
  }

  // Also reject mismatched data URL headers claiming a non-image type.
  if (detectedMime && !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    throw new AuthError(
      `Unsupported ${label} format (${detectedMime}). Use JPEG, PNG, or WebP.`,
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );
  }

  // Strip whitespace before size/character validation.
  const compact = dataPart.replace(/\s+/g, '');
  if (compact.length === 0) {
    throw new AuthError(`Empty ${label} payload.`, 400, 'INVALID_IMAGE');
  }

  if (compact.length > MAX_BASE64_LENGTH) {
    throw new AuthError(
      `${label} is too large (max ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB).`,
      413,
      'IMAGE_TOO_LARGE',
    );
  }

  if (!BASE64_RE.test(compact)) {
    throw new AuthError(`Invalid base64 encoding for ${label}.`, 400, 'INVALID_IMAGE');
  }

  const byteLength = estimateBase64Bytes(compact);
  if (byteLength === 0) {
    throw new AuthError(`Empty ${label} payload.`, 400, 'INVALID_IMAGE');
  }
  if (byteLength > MAX_IMAGE_BYTES) {
    throw new AuthError(
      `${label} is too large (max ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB).`,
      413,
      'IMAGE_TOO_LARGE',
    );
  }

  return { data: compact, mimeType, byteLength };
}
