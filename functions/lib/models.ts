import { Env } from './types';

export const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
export const DEFAULT_LIVE_MODEL = 'gemini-live-1';

export function getModels(env: Env) {
  return {
    text: env.GEMINI_TEXT_MODEL || DEFAULT_TEXT_MODEL,
    image: env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
    live: env.GEMINI_LIVE_MODEL || DEFAULT_LIVE_MODEL,
  };
}
