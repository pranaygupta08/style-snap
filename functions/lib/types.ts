export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface QuotaServiceBinding {
  fetch(input: string, init?: RequestInit): Promise<Response>;
}

export interface Env {
  GEMINI_API_KEY: string;
  QUOTA_KV?: KVLike;
  QUOTA_DO?: QuotaServiceBinding;
  FIREBASE_PROJECT_ID?: string;
  DAILY_IMAGE_LIMIT?: string;
  MONTHLY_GLOBAL_IMAGE_LIMIT?: string;
  DAILY_TEXT_LIMIT?: string;
  REQUIRE_VERIFIED_EMAIL?: string;
  REQUIRE_GOOGLE_AUTH?: string;
  GEMINI_TEXT_MODEL?: string;
  GEMINI_IMAGE_MODEL?: string;
  GEMINI_LIVE_MODEL?: string;
}

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthContext {
  user: AuthenticatedUser;
}

export type PagesHandler = (context: {
  request: Request;
  env: Env;
  user: AuthenticatedUser;
}) => Promise<Response>;
