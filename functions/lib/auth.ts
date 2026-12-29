import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AuthenticatedUser, Env } from './types';

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const jwks = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: number = 401,
    public readonly code: string = 'UNAUTHORIZED',
  ) {
    super(message);
  }
}

export async function verifyFirebaseIdToken(
  request: Request,
  env: Env,
): Promise<AuthenticatedUser> {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new AuthError('Missing Bearer token.', 401, 'MISSING_TOKEN');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new AuthError('Empty Bearer token.', 401, 'MISSING_TOKEN');
  }

  const projectId = env.FIREBASE_PROJECT_ID || 'online-wardrobe-pg';
  const issuer = `https://securetoken.google.com/${projectId}`;

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, jwks, {
      issuer,
      audience: projectId,
      algorithms: ['RS256'],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new AuthError('Invalid or expired Firebase ID token.', 401, 'INVALID_TOKEN');
  }

  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  if (!uid) {
    throw new AuthError('Token missing subject.', 401, 'INVALID_TOKEN');
  }

  const email = typeof payload.email === 'string' ? payload.email : '';
  const emailVerified = payload.email_verified === true;
  const requireVerified = (env.REQUIRE_VERIFIED_EMAIL ?? 'true') !== 'false';

  assertAllowedProvider(payload, env);

  if (requireVerified && !emailVerified) {
    throw new AuthError(
      'Please verify your email address before using AI features.',
      403,
      'EMAIL_NOT_VERIFIED',
    );
  }

  return { uid, email, emailVerified };
}

export function assertAllowedProvider(
  payload: Record<string, unknown>,
  env: Pick<Env, 'REQUIRE_GOOGLE_AUTH'>,
): void {
  const requireGoogle = (env.REQUIRE_GOOGLE_AUTH ?? 'true') !== 'false';
  if (!requireGoogle) return;

  const firebaseClaim = payload.firebase;
  const provider =
    firebaseClaim && typeof firebaseClaim === 'object'
      ? (firebaseClaim as { sign_in_provider?: unknown }).sign_in_provider
      : undefined;

  if (provider !== 'google.com') {
    throw new AuthError(
      'Please sign in with a Google account to use StyleSnapbyPG.',
      403,
      'GOOGLE_AUTH_REQUIRED',
    );
  }
}
