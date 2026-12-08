import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/firebase/admin';

// Five-day session lifetime (in milliseconds and seconds)
// Must be between 5 minutes and 14 days per Firebase Admin SDK specifications
const SESSION_EXPIRATION_MS = 5 * 24 * 60 * 60 * 1000; // 432,000,000 ms (5 days)
const SESSION_EXPIRATION_SECONDS = 5 * 24 * 60 * 60;   // 432,000 seconds

/**
 * Strictly parses and validates a configured trusted origin.
 * Rejects embedded credentials, non-root paths, query parameters, fragments,
 * unsupported schemes, and malformed strings. Normalizes to exact .origin.
 */
function parseAndValidateOrigin(raw: string, isAppUrl = false): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);

    // 1. Accept only http: and https: schemes
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      console.warn(`[SECURITY] Rejected trusted origin with unsupported scheme: "${trimmed}"`);
      return null;
    }

    // 2. Reject embedded username or password credentials
    if (url.username || url.password) {
      console.warn(`[SECURITY] Rejected trusted origin with embedded credentials: "${trimmed}"`);
      return null;
    }

    // 3. For ALLOWED_ORIGINS: strictly reject non-root paths, query strings, and fragments
    if (!isAppUrl) {
      if (url.pathname !== '/' && url.pathname !== '') {
        console.warn(`[SECURITY] Rejected trusted origin with path component: "${trimmed}"`);
        return null;
      }
      if (url.search) {
        console.warn(`[SECURITY] Rejected trusted origin with query string: "${trimmed}"`);
        return null;
      }
      if (url.hash) {
        console.warn(`[SECURITY] Rejected trusted origin with fragment: "${trimmed}"`);
        return null;
      }
    }

    // 4. Return strictly normalized origin (scheme + host + port)
    return url.origin;
  } catch {
    console.warn(`[SECURITY] Rejected malformed trusted origin: "${trimmed}"`);
    return null;
  }
}

/**
 * Returns the explicit allowlist of trusted origins from environment or local defaults.
 * In production:
 * - Localhost origins are NEVER added implicitly.
 * - If no valid origins are configured, returns an empty set (fail closed).
 * In non-production:
 * - Localhost origins are retained for local development and testing.
 */
function getTrustedOrigins(): Set<string> {
  const origins = new Set<string>();

  // 1. Explicit configured allowlist from environment variable
  const envOrigins = process.env.ALLOWED_ORIGINS;
  if (envOrigins) {
    for (const entry of envOrigins.split(',')) {
      const validOrigin = parseAndValidateOrigin(entry, false);
      if (validOrigin) {
        origins.add(validOrigin);
      }
    }
  }

  // 2. Explicit application URL from environment variable
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    const validAppOrigin = parseAndValidateOrigin(appUrl, true);
    if (validAppOrigin) {
      origins.add(validAppOrigin);
    }
  }

  // 3. Development/testing default origins (strictly excluded in production)
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:9002');
    origins.add('http://127.0.0.1:9002');
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }

  return origins;
}

/**
 * Helper to construct JSON responses with mandatory anti-caching headers.
 */
function secureJsonResponse(data: any, init?: { status?: number; headers?: HeadersInit }): NextResponse {
  const res = NextResponse.json(data, init);
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.headers.set('Pragma', 'no-cache');
  return res;
}

/**
 * Validates request origin and custom headers against explicit allowlist to provide strict CSRF defense.
 */
function validateCsrf(request: NextRequest, requireJson = false): { valid: boolean; reason?: string } {
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const customHeader = request.headers.get('x-requested-with');

  // 1. Defend against simple cross-origin requests by enforcing custom header
  if (customHeader !== 'XMLHttpRequest') {
    return { valid: false, reason: 'Missing or invalid X-Requested-With header.' };
  }

  // 2. Enforce Content-Type for JSON payloads
  if (requireJson) {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { valid: false, reason: 'Invalid Content-Type header. Expected application/json.' };
    }
  }

  // 3. Strict Origin / Referer validation against explicit trusted-origin allowlist
  const trustedOrigins = getTrustedOrigins();

  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (!trustedOrigins.has(originUrl.origin)) {
        return { valid: false, reason: `Untrusted Origin: ${originUrl.origin}` };
      }
    } catch {
      return { valid: false, reason: 'Malformed Origin header.' };
    }
  } else if (referer) {
    try {
      const refererUrl = new URL(referer);
      if (!trustedOrigins.has(refererUrl.origin)) {
        return { valid: false, reason: `Untrusted Referer: ${refererUrl.origin}` };
      }
    } catch {
      return { valid: false, reason: 'Malformed Referer header.' };
    }
  } else {
    // 4. Reject state-changing requests when both Origin and Referer are absent
    return { valid: false, reason: 'Missing Origin and Referer headers.' };
  }

  return { valid: true };
}

/**
 * Determines whether the Secure cookie flag should be enforced.
 */
function isSecureConnection(request: NextRequest): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    request.headers.get('x-forwarded-proto') === 'https' ||
    request.nextUrl.protocol === 'https:'
  );
}

/**
 * POST /api/auth/session
 * 
 * Securely exchanges a client-provided Firebase ID token for a server-minted
 * HTTP-only Firebase session cookie.
 */
export async function POST(request: NextRequest) {
  // 1. CSRF & Request Integrity Verification
  const csrfCheck = validateCsrf(request, true);
  if (!csrfCheck.valid) {
    return secureJsonResponse({ error: `CSRF_FORBIDDEN: ${csrfCheck.reason}` }, { status: 403 });
  }

  if (!auth) {
    return secureJsonResponse(
      { error: 'COMMAND_INITIALIZATION_ERROR: Secure Firebase Admin service unavailable.' },
      { status: 503 }
    );
  }

  // 2. Parse and validate payload
  let idToken: string;
  try {
    const body = await request.json();
    idToken = body.idToken;
  } catch {
    return secureJsonResponse({ error: 'BAD_REQUEST: Invalid JSON payload.' }, { status: 400 });
  }

  if (!idToken || typeof idToken !== 'string' || idToken.trim().length === 0) {
    return secureJsonResponse({ error: 'BAD_REQUEST: Missing or invalid idToken parameter.' }, { status: 400 });
  }

  try {
    // 3. Cryptographically verify the client ID token and check revocation status
    const decodedToken = await auth.verifyIdToken(idToken, true);
    const uid = decodedToken.uid;

    // 4. Verify user record is active and not disabled in Firebase Authentication
    const userRecord = await auth.getUser(uid);
    if (userRecord.disabled) {
      return secureJsonResponse(
        { error: 'UNAUTHORIZED: User account has been deactivated.' },
        { status: 403 }
      );
    }

    // 5. Mint server-managed Firebase session cookie with bounded expiration
    const sessionCookie = await auth.createSessionCookie(idToken, {
      expiresIn: SESSION_EXPIRATION_MS,
    });

    const userRole = (userRecord.customClaims?.role || decodedToken.role || 'cadet') as string;

    // 6. Build response with secure Set-Cookie header and no-store headers
    const response = secureJsonResponse({
      status: 'success',
      role: userRole,
    });

    const isSecure = isSecureConnection(request);

    response.cookies.set({
      name: '__session',
      value: sessionCookie,
      maxAge: SESSION_EXPIRATION_SECONDS,
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: '/',
    });

    return response;
  } catch (error: any) {
    console.error('SESSION_CREATION_FAILURE:', error.code || error.message);
    const code = error.code || '';
    if (code === 'auth/id-token-expired') {
      return secureJsonResponse({ error: 'UNAUTHENTICATED: ID token has expired.' }, { status: 401 });
    }
    if (code === 'auth/id-token-revoked') {
      return secureJsonResponse({ error: 'UNAUTHENTICATED: ID token has been revoked.' }, { status: 401 });
    }
    return secureJsonResponse(
      { error: 'UNAUTHENTICATED: Token verification failed.' },
      { status: 401 }
    );
  }
}

/**
 * DELETE /api/auth/session
 * 
 * Terminates the active session:
 * 1. Revokes all server refresh tokens for the authenticated user.
 * 2. Purges the HTTP-only __session cookie via Set-Cookie Max-Age=0.
 */
export async function DELETE(request: NextRequest) {
  // 1. CSRF Verification
  const csrfCheck = validateCsrf(request, false);
  if (!csrfCheck.valid) {
    return secureJsonResponse({ error: `CSRF_FORBIDDEN: ${csrfCheck.reason}` }, { status: 403 });
  }

  // 2. Check if a session cookie is present and attempt server revocation
  const sessionCookie = request.cookies.get('__session')?.value;

  if (sessionCookie && auth) {
    try {
      // Decode session cookie without checking revocation to find uid
      const decodedSession = await auth.verifySessionCookie(sessionCookie, false);
      if (decodedSession?.uid) {
        await auth.revokeRefreshTokens(decodedSession.uid);
      }
    } catch {
      // Proceed to clear cookie even if session cookie was invalid or already expired
    }
  }

  // 3. Clear the HTTP-only cookie on the client response with no-store headers
  const response = secureJsonResponse({ status: 'success' });
  const isSecure = isSecureConnection(request);

  response.cookies.set({
    name: '__session',
    value: '',
    maxAge: 0,
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    path: '/',
  });

  return response;
}
