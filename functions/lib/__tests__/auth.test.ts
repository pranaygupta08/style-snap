import { describe, expect, it } from 'vitest';
import { assertAllowedProvider } from '../auth';

describe('assertAllowedProvider', () => {
  it('allows google.com sign-in provider by default', () => {
    expect(() =>
      assertAllowedProvider({ firebase: { sign_in_provider: 'google.com' } }, {}),
    ).not.toThrow();
  });

  it('rejects password sign-in provider with 403 GOOGLE_AUTH_REQUIRED', () => {
    try {
      assertAllowedProvider({ firebase: { sign_in_provider: 'password' } }, {});
      throw new Error('should have thrown');
    } catch (err) {
      expect((err as { status?: number; code?: string }).status).toBe(403);
      expect((err as { status?: number; code?: string }).code).toBe('GOOGLE_AUTH_REQUIRED');
    }
  });

  it('rejects missing provider claim when REQUIRE_GOOGLE_AUTH is enabled', () => {
    expect(() => assertAllowedProvider({}, { REQUIRE_GOOGLE_AUTH: 'true' })).toThrowError(
      /google account/i,
    );
  });

  it('allows non-Google providers when REQUIRE_GOOGLE_AUTH is explicitly false', () => {
    expect(() =>
      assertAllowedProvider(
        { firebase: { sign_in_provider: 'password' } },
        { REQUIRE_GOOGLE_AUTH: 'false' },
      ),
    ).not.toThrow();
  });
});
