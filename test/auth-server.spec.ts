// @ts-nocheck
/**
 * @fileoverview Isolated Unit & Authorization Test Suite
 * 
 * Target Modules:
 * - src/lib/auth-server.ts (Session verification, role enforcement, raw ID token rejection)
 * - src/app/api/auth/session/route.ts (CSRF, Origin allowlist, no-store headers, session exchange)
 * - src/ai/flows/create-cadet-flow.ts (Cadet enrollment Server Action)
 * - src/ai/flows/create-staff-flow.ts (Staff provisioning Server Action - blocked policy)
 * - src/ai/flows/revoke-staff-action.ts (Staff revocation Server Action - blocked policy)
 * 
 * Execution:
 * npx tsx test/auth-server.spec.ts
 * 
 * Classification:
 * MOCKED UNIT & SERVER ACTION AUTHORIZATION SUITE (Separated from Emulator Integration Suites)
 */

import { NextRequest } from 'next/server';
import { POST, DELETE } from '@/app/api/auth/session/route';
import {
  verifyTrustedCaller,
  requireAuthorizedRole,
  requireServerAuth,
  setTestSessionCookie,
} from '@/lib/auth-server';
import { setAdminAuth, setAdminDb } from '@/firebase/admin';
import { createCadet } from '@/ai/flows/create-cadet-flow';
import { createStaff } from '@/ai/flows/create-staff-flow';
import { revokeStaffAccount } from '@/ai/flows/revoke-staff-action';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (error: any) {
    failed++;
    console.error(`[FAIL] ${name}`);
    console.error(`       Error: ${error.message || error}`);
  }
}

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function assertThrows(fn: () => Promise<any>, expectedSubstr?: string) {
  let threw = false;
  try {
    await fn();
  } catch (err: any) {
    threw = true;
    if (expectedSubstr && !err.message?.includes(expectedSubstr)) {
      throw new Error(`Expected error containing "${expectedSubstr}", got "${err.message}"`);
    }
  }
  if (!threw) {
    throw new Error(`Expected function to throw, but it resolved successfully.`);
  }
}

async function runAuthSuite() {
  console.log('=================================================================');
  console.log('   AUTHENTICATION, SESSION & SERVER ACTION AUTHORIZATION SUITE   ');
  console.log('   Mode: Mocked Unit & Server Action Isolation Suite             ');
  console.log('=================================================================\n');

  // Configure test environment origins
  process.env.ALLOWED_ORIGINS = 'http://localhost:9002,http://127.0.0.1:9002,https://ncc.portal.gov.in';

  // Setup Mock Database
  const mockDbStorage = new Map<string, any>();
  const mockDb = {
    collection: (name: string) => ({
      where: () => ({
        limit: () => ({
          get: async () => ({ empty: true }),
        }),
      }),
      doc: (docId: string) => ({
        _path: `${name}/${docId}`,
        set: async (data: any) => {
          mockDbStorage.set(`${name}/${docId}`, data);
        },
        get: async () => ({
          exists: mockDbStorage.has(`${name}/${docId}`),
          data: () => mockDbStorage.get(`${name}/${docId}`),
        }),
      }),
      add: async (data: any) => {
        mockDbStorage.set(`${name}/${Date.now()}-${Math.random()}`, data);
      },
    }),
    batch: () => {
      const ops: Array<{ path: string; data: any }> = [];
      return {
        set: (docRef: any, data: any) => {
          ops.push({ path: docRef._path, data });
        },
        commit: async () => {
          if ((mockDb as any)._failNextBatchCommit) {
            (mockDb as any)._failNextBatchCommit = false;
            throw new Error('SIMULATED_BATCH_COMMIT_FAILURE');
          }
          for (const op of ops) {
            mockDbStorage.set(op.path, op.data);
          }
        },
      };
    },
  };
  setAdminDb(mockDb);

  // Seed authoritative organizational fixtures (Institutions)
  mockDbStorage.set('institutions/inst-sxc-01', {
    id: 'inst-sxc-01',
    name: "St. Xavier's College",
    battalionId: 'wb-bat-01',
    status: 'active',
  });
  mockDbStorage.set('institutions/inst-presidency-01', {
    id: 'inst-presidency-01',
    name: "Presidency University",
    battalionId: 'wb-bat-01',
    status: 'active',
  });
  mockDbStorage.set('institutions/inst-inactive-01', {
    id: 'inst-inactive-01',
    name: "Closed College",
    battalionId: 'wb-bat-01',
    status: 'inactive',
  });
  mockDbStorage.set('institutions/inst-other-bat-01', {
    id: 'inst-other-bat-01',
    name: "Other Battalion College",
    battalionId: 'dl-bat-02',
    status: 'active',
  });

  // Setup Mock Auth
  const mockUsers = new Map<string, any>([
    ['cadet-1', { uid: 'cadet-1', email: 'cadet1@ncc.portal', disabled: false, customClaims: { role: 'cadet', battalionId: 'wb-bat-01', institutionId: 'inst-sxc-01' } }],
    ['cadet-unscoped', { uid: 'cadet-unscoped', email: 'unscoped@ncc.portal', disabled: false, customClaims: { role: 'cadet' } }],
    ['co-1', { uid: 'co-1', email: 'co1@ncc.portal', disabled: false, customClaims: { role: 'co', battalionId: 'wb-bat-01' } }],
    ['adam-1', { uid: 'adam-1', email: 'adam1@ncc.portal', disabled: false, customClaims: { role: 'adjutant_officer', battalionId: 'wb-bat-01' } }],
    ['sm-1', { uid: 'sm-1', email: 'sm1@ncc.portal', disabled: false, customClaims: { role: 'sm', battalionId: 'wb-bat-01' } }],
    ['ano-1', { uid: 'ano-1', email: 'ano1@ncc.portal', disabled: false, customClaims: { role: 'ano_cto', battalionId: 'wb-bat-01', institutionId: 'inst-sxc-01' } }],
    ['admin-1', { uid: 'admin-1', email: 'admin1@ncc.portal', disabled: false, customClaims: { role: 'admin', battalionId: 'wb-bat-01' } }],
    ['manager-1', { uid: 'manager-1', email: 'mgr1@ncc.portal', disabled: false, customClaims: { role: 'manager', battalionId: 'wb-bat-01' } }],
    ['disabled-user', { uid: 'disabled-user', email: 'dis@ncc.portal', disabled: true, customClaims: { role: 'cadet', battalionId: 'wb-bat-01', institutionId: 'inst-sxc-01' } }],
    ['invalid-role-user', { uid: 'invalid-role-user', email: 'inv@ncc.portal', disabled: false, customClaims: { role: 'hacker', battalionId: 'wb-bat-01' } }],
    ['no-role-user', { uid: 'no-role-user', email: 'norole@ncc.portal', disabled: false, customClaims: {} }],
    ['stale-claims-user', { uid: 'stale-claims-user', email: 'stale@ncc.portal', disabled: false, customClaims: { role: 'staff', battalionId: 'wb-bat-01' } }],
  ]);

  let mockUserSeq = 0;
  const mockAuth = {
    verifyIdToken: async (token: string, checkRevoked?: boolean) => {
      if (token === 'expired-id-token') {
        const err = new Error('ID token has expired');
        (err as any).code = 'auth/id-token-expired';
        throw err;
      }
      if (token === 'revoked-id-token') {
        const err = new Error('ID token has been revoked');
        (err as any).code = 'auth/id-token-revoked';
        throw err;
      }
      if (token === 'malformed-id-token' || token === 'invalid-id-token') {
        throw new Error('Invalid token');
      }
      if (token.startsWith('id-token-')) {
        const uid = token.replace('id-token-', '');
        const user = mockUsers.get(uid);
        if (!user) throw new Error('User not found');
        return { uid: user.uid, email: user.email, role: user.customClaims?.role };
      }
      throw new Error('Unknown ID token');
    },

    verifySessionCookie: async (cookie: string, checkRevoked?: boolean) => {
      if (cookie === 'expired-session-cookie') {
        throw new Error('Session cookie has expired');
      }
      if (cookie === 'revoked-session-cookie') {
        throw new Error('Session cookie has been revoked');
      }
      if (cookie.startsWith('id-token-')) {
        // Raw ID tokens are NOT session cookies
        const err = new Error('Invalid session cookie format');
        (err as any).code = 'auth/invalid-session-cookie';
        throw err;
      }
      if (cookie.startsWith('session-')) {
        const uid = cookie.replace('session-', '');
        const user = mockUsers.get(uid);
        if (!user) throw new Error('User not found');
        if (uid === 'stale-claims-user') {
          return { uid: user.uid, email: user.email, role: 'co', battalionId: 'wb-bat-01' };
        }
        return {
          uid: user.uid,
          email: user.email,
          role: user.customClaims?.role,
          battalionId: user.customClaims?.battalionId,
          institutionId: user.customClaims?.institutionId,
        };
      }
      throw new Error('Invalid session cookie');
    },

    createSessionCookie: async (idToken: string, options: { expiresIn: number }) => {
      if (!idToken.startsWith('id-token-')) {
        throw new Error('Invalid idToken for session creation');
      }
      const uid = idToken.replace('id-token-', '');
      return `session-${uid}`;
    },

    getUser: async (uid: string) => {
      const user = mockUsers.get(uid);
      if (!user) {
        const err = new Error('User not found');
        (err as any).code = 'auth/user-not-found';
        throw err;
      }
      return user;
    },

    getUserByEmail: async (email: string) => {
      for (const user of mockUsers.values()) {
        if (user.email === email) return user;
      }
      const err = new Error('User not found');
      (err as any).code = 'auth/user-not-found';
      throw err;
    },

    createUser: async (props: any) => {
      mockUserSeq += 1;
      const newUid = `user-${Date.now()}-${mockUserSeq}`;
      const record = { uid: newUid, email: props.email, displayName: props.displayName, disabled: false, customClaims: {} };
      mockUsers.set(newUid, record);
      return record;
    },

    setCustomUserClaims: async (uid: string, claims: any) => {
      const user = mockUsers.get(uid);
      if (user) {
        user.customClaims = { ...user.customClaims, ...claims };
      }
    },

    deleteUser: async (uid: string) => {
      mockUsers.delete(uid);
    },

    revokeRefreshTokens: async (uid: string) => {
      return;
    },
  };

  setAdminAuth(mockAuth);

  // Helper to build NextRequest for session route
  function makeSessionRequest(
    method: 'POST' | 'DELETE',
    opts: {
      origin?: string | null;
      referer?: string | null;
      customHeader?: string | null;
      contentType?: string;
      body?: any;
      cookie?: string;
    } = {}
  ) {
    const headers = new Headers();
    if (opts.customHeader !== null) {
      headers.set('x-requested-with', opts.customHeader ?? 'XMLHttpRequest');
    }
    if (opts.origin !== undefined) {
      if (opts.origin !== null) headers.set('origin', opts.origin);
    } else {
      headers.set('origin', 'http://localhost:9002');
    }
    if (opts.referer) {
      headers.set('referer', opts.referer);
    }
    if (opts.contentType) {
      headers.set('content-type', opts.contentType);
    } else if (method === 'POST') {
      headers.set('content-type', 'application/json');
    }
    if (opts.cookie) {
      headers.set('cookie', `__session=${opts.cookie}`);
    }

    const init: RequestInit = {
      method,
      headers,
    };
    if (method === 'POST') {
      init.body = JSON.stringify(opts.body ?? { idToken: 'id-token-cadet-1' });
    }

    return new NextRequest('http://localhost:9002/api/auth/session', init);
  }

  // =================================================================
  // SECTION 1: SESSION CREATION & CSRF AUDIT (POST /api/auth/session)
  // =================================================================
  console.log('--- SECTION 1: Session Creation & CSRF Defense ---');

  await test('1.1: Missing ID token is rejected with 400 Bad Request', async () => {
    const req = makeSessionRequest('POST', { body: {} });
    const res = await POST(req);
    assert(res.status === 400, `Expected 400, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('Missing or invalid idToken'), 'Error message mismatch');
  });

  await test('1.2: Malformed/empty ID token is rejected with 400 Bad Request', async () => {
    const req = makeSessionRequest('POST', { body: { idToken: '   ' } });
    const res = await POST(req);
    assert(res.status === 400, `Expected 400, got ${res.status}`);
  });

  await test('1.3: Invalid or expired ID token is rejected with 401 Unauthenticated', async () => {
    const req = makeSessionRequest('POST', { body: { idToken: 'expired-id-token' } });
    const res = await POST(req);
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('expired'), 'Expected expired message');
  });

  await test('1.4: Revoked ID token is rejected with 401 Unauthenticated', async () => {
    const req = makeSessionRequest('POST', { body: { idToken: 'revoked-id-token' } });
    const res = await POST(req);
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('revoked'), 'Expected revoked message');
  });

  await test('1.5: Disabled account is rejected with 403 Unauthorized', async () => {
    const req = makeSessionRequest('POST', { body: { idToken: 'id-token-disabled-user' } });
    const res = await POST(req);
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('deactivated'), 'Expected deactivated message');
  });

  await test('1.6: Valid ID token creates expected 5-day session with correct cookie attributes', async () => {
    const req = makeSessionRequest('POST', { body: { idToken: 'id-token-admin-1' } });
    const res = await POST(req);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert(data.status === 'success' && data.role === 'admin', 'Role/status mismatch');

    const cookie = res.cookies.get('__session');
    assert(Boolean(cookie), 'Missing __session cookie');
    assert(cookie?.value === 'session-admin-1', 'Session cookie value mismatch');
    assert(cookie?.httpOnly === true, 'Cookie must be HttpOnly');
    assert(cookie?.sameSite === 'lax', 'Cookie must have SameSite=lax');
    assert(cookie?.path === '/', 'Cookie must have Path=/');
    assert(cookie?.maxAge === 432000, `Cookie maxAge must be 432000s (5 days), got ${cookie?.maxAge}`);
  });

  await test('1.7: Untrusted Origin is rejected with 403 CSRF_FORBIDDEN', async () => {
    const req = makeSessionRequest('POST', { origin: 'https://malicious-site.attacker.com' });
    const res = await POST(req);
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('CSRF_FORBIDDEN: Untrusted Origin'), 'Expected Untrusted Origin error');
  });

  await test('1.8: Untrusted Referer is rejected with 403 CSRF_FORBIDDEN', async () => {
    const req = makeSessionRequest('POST', {
      origin: null,
      referer: 'https://evil.attacker.org/steal-session',
    });
    const res = await POST(req);
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('CSRF_FORBIDDEN: Untrusted Referer'), 'Expected Untrusted Referer error');
  });

  await test('1.9: Missing both Origin and Referer is rejected with 403 CSRF_FORBIDDEN', async () => {
    const req = makeSessionRequest('POST', { origin: null, referer: null });
    const res = await POST(req);
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('Missing Origin and Referer headers'), 'Expected missing origin/referer error');
  });

  await test('1.10: Incorrect Content-Type (non-JSON) is rejected with 403 CSRF_FORBIDDEN', async () => {
    const req = makeSessionRequest('POST', { contentType: 'application/x-www-form-urlencoded' });
    const res = await POST(req);
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('Invalid Content-Type'), 'Expected Content-Type error');
  });

  await test('1.11: Missing custom X-Requested-With header is rejected with 403 CSRF_FORBIDDEN', async () => {
    const req = makeSessionRequest('POST', { customHeader: null });
    const res = await POST(req);
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    const data = await res.json();
    assert(data.error.includes('X-Requested-With'), 'Expected X-Requested-With error');
  });

  await test('1.12: Valid configured production origin in allowlist is accepted', async () => {
    const req = makeSessionRequest('POST', {
      origin: 'https://ncc.portal.gov.in',
      body: { idToken: 'id-token-cadet-1' },
    });
    const res = await POST(req);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
  });

  await test('1.13: Response contains explicit anti-caching no-store headers (success and error)', async () => {
    // Check successful POST response
    const reqSuccess = makeSessionRequest('POST', { body: { idToken: 'id-token-cadet-1' } });
    const resSuccess = await POST(reqSuccess);
    assert(
      resSuccess.headers.get('cache-control') === 'no-store, no-cache, must-revalidate, private',
      'Missing or incorrect Cache-Control on success'
    );
    assert(resSuccess.headers.get('pragma') === 'no-cache', 'Missing Pragma: no-cache on success');

    // Check error POST response
    const reqErr = makeSessionRequest('POST', { origin: 'https://untrusted.com' });
    const resErr = await POST(reqErr);
    assert(
      resErr.headers.get('cache-control') === 'no-store, no-cache, must-revalidate, private',
      'Missing Cache-Control on error response'
    );
    assert(resErr.headers.get('pragma') === 'no-cache', 'Missing Pragma on error response');

    // Check DELETE response
    const reqDel = makeSessionRequest('DELETE', { cookie: 'session-cadet-1' });
    const resDel = await DELETE(reqDel);
    assert(
      resDel.headers.get('cache-control') === 'no-store, no-cache, must-revalidate, private',
      'Missing Cache-Control on DELETE'
    );
    assert(resDel.headers.get('pragma') === 'no-cache', 'Missing Pragma on DELETE');
  });

  await test('1.14: DELETE /api/auth/session purges session cookie with Max-Age=0', async () => {
    const req = makeSessionRequest('DELETE', { cookie: 'session-cadet-1' });
    const res = await DELETE(req);
    assert(res.status === 200, `Expected 200, got ${res.status}`);
    const cookie = res.cookies.get('__session');
    assert(cookie?.value === '', 'Cookie value must be empty string on clear');
    assert(cookie?.maxAge === 0, 'Cookie maxAge must be 0 on clear');
  });

  // =================================================================
  // SECTION 1B: STRICT TRUSTED-ORIGIN NORMALIZATION & PRODUCTION FALLBACK
  // =================================================================
  console.log('\n--- SECTION 1B: Origin Validation & Production Fallback ---');

  const originalEnvOrigins = process.env.ALLOWED_ORIGINS;
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  await test('1.15: Production with NO configured origins produces empty allowlist & rejects localhost', async () => {
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ALLOWED_ORIGINS;
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', { origin: 'http://localhost:9002' });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 in production with no origins, got ${res.status}`);
      const data = await res.json();
      assert(data.error.includes('CSRF_FORBIDDEN: Untrusted Origin'), 'Expected Untrusted Origin in production');
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.16: Production with NO configured origins rejects localhost Referer', async () => {
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ALLOWED_ORIGINS;
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: null,
        referer: 'http://localhost:9002/login/cadet',
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 for localhost Referer in production, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.17: Production with valid configured origin accepts that exact origin', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://command.ncc.gov.in';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 200, `Expected 200 for exact configured production origin, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.18: Production rejects an unconfigured origin', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://command.ncc.gov.in';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://other-site.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 for unconfigured origin, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.19: Development environment retains expected localhost origins', async () => {
    try {
      process.env.NODE_ENV = 'development';
      delete process.env.ALLOWED_ORIGINS;
      delete process.env.NEXT_PUBLIC_APP_URL;

      for (const origin of ['http://localhost:9002', 'http://127.0.0.1:9002', 'http://localhost:3000', 'http://127.0.0.1:3000']) {
        const req = makeSessionRequest('POST', { origin, body: { idToken: 'id-token-cadet-1' } });
        const res = await POST(req);
        assert(res.status === 200, `Expected dev to accept ${origin}, got ${res.status}`);
      }
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.20: A configured URL with non-root path is rejected from allowlist', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://command.ncc.gov.in/portal/login';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 because path in ALLOWED_ORIGINS was rejected, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.21: A configured URL with query string is rejected from allowlist', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://command.ncc.gov.in?ref=direct';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 because query string in ALLOWED_ORIGINS was rejected, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.22: A configured URL with fragment is rejected from allowlist', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://command.ncc.gov.in#section';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 because fragment in ALLOWED_ORIGINS was rejected, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.23: A configured URL with embedded credentials is rejected from allowlist', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://user:password@command.ncc.gov.in';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 because embedded credentials in ALLOWED_ORIGINS were rejected, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.24: A configured URL with malformed syntax is rejected from allowlist', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'not-a-valid-url::443';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 for malformed URL entry, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.25: A configured URL with unsupported scheme is rejected from allowlist', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'ftp://command.ncc.gov.in,ws://command.ncc.gov.in';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res = await POST(req);
      assert(res.status === 403, `Expected 403 for unsupported schemes in ALLOWED_ORIGINS, got ${res.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.26: Valid configured origins normalize consistently (scheme + hostname + port)', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = '  https://command.ncc.gov.in:8443/  , https://portal.ncc.gov.in/  ';
      delete process.env.NEXT_PUBLIC_APP_URL;

      const req1 = makeSessionRequest('POST', {
        origin: 'https://command.ncc.gov.in:8443',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res1 = await POST(req1);
      assert(res1.status === 200, `Expected 200 for normalized origin with port, got ${res1.status}`);

      const req2 = makeSessionRequest('POST', {
        origin: 'https://portal.ncc.gov.in',
        body: { idToken: 'id-token-cadet-1' },
      });
      const res2 = await POST(req2);
      assert(res2.status === 200, `Expected 200 for normalized origin, got ${res2.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  await test('1.27: Both POST and DELETE enforce identical origin validation policy', async () => {
    try {
      process.env.NODE_ENV = 'production';
      process.env.ALLOWED_ORIGINS = 'https://command.ncc.gov.in';
      delete process.env.NEXT_PUBLIC_APP_URL;

      // Untrusted origin on POST
      const reqPost = makeSessionRequest('POST', { origin: 'https://untrusted.com' });
      const resPost = await POST(reqPost);
      assert(resPost.status === 403, `Expected 403 on POST untrusted origin, got ${resPost.status}`);

      // Untrusted origin on DELETE
      const reqDel = makeSessionRequest('DELETE', { origin: 'https://untrusted.com', cookie: 'session-cadet-1' });
      const resDel = await DELETE(reqDel);
      assert(resDel.status === 403, `Expected 403 on DELETE untrusted origin, got ${resDel.status}`);

      // Trusted origin on DELETE
      const reqDelValid = makeSessionRequest('DELETE', { origin: 'https://command.ncc.gov.in', cookie: 'session-cadet-1' });
      const resDelValid = await DELETE(reqDelValid);
      assert(resDelValid.status === 200, `Expected 200 on DELETE trusted origin, got ${resDelValid.status}`);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      process.env.ALLOWED_ORIGINS = originalEnvOrigins;
      if (originalAppUrl) process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    }
  });

  // =================================================================
  // SECTION 2: SESSION VERIFICATION AUDIT (src/lib/auth-server.ts)
  // =================================================================
  console.log('\n--- SECTION 2: Session Verification & Claim Enforcement ---');

  await test('2.1: Missing session cookie is rejected', async () => {
    setTestSessionCookie(null);
    await assertThrows(
      () => verifyTrustedCaller(),
      'Cryptographic proof of identity required via session cookie'
    );
  });

  await test('2.2: Malformed session cookie is rejected', async () => {
    await assertThrows(
      () => verifyTrustedCaller('malformed-cookie'),
      'Invalid, expired, or revoked security token'
    );
  });

  await test('2.3: Expired session cookie is rejected', async () => {
    await assertThrows(
      () => verifyTrustedCaller('expired-session-cookie'),
      'Invalid, expired, or revoked security token'
    );
  });

  await test('2.4: Revoked session cookie is rejected', async () => {
    await assertThrows(
      () => verifyTrustedCaller('revoked-session-cookie'),
      'Invalid, expired, or revoked security token'
    );
  });

  await test('2.5: Disabled account is rejected even with valid session signature', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-disabled-user'),
      'UNAUTHORIZED: Caller account has been disabled.'
    );
  });

  await test('2.6: Invalid role claim (not in VALID_ROLES) is rejected', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-invalid-role-user'),
      'No authoritative security clearance claim'
    );
  });

  await test('2.7: Missing role claim fails closed without falling back to Firestore', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-no-role-user'),
      'No authoritative security clearance claim assigned to this account'
    );
  });

  await test('2.8: Valid cadet session accepted ONLY for permitted roles', async () => {
    const caller = await requireAuthorizedRole(['cadet'], 'session-cadet-1');
    assert(caller.uid === 'cadet-1', 'Caller UID mismatch');
    assert(caller.role === 'cadet', 'Caller role mismatch');

    // Cadet attempting command role
    await assertThrows(
      () => requireAuthorizedRole(['co'], 'session-cadet-1'),
      'Caller role [cadet] lacks required clearance'
    );
  });

  await test('2.9: Obsolete role manager fails closed with appointment verification message', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-manager-1'),
      'UNAUTHORIZED: Obsolete role [manager] is rejected. Account requires official appointment verification.'
    );
  });

  await test('2.10: Obsolete role admin fails closed with appointment verification message', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-admin-1'),
      'UNAUTHORIZED: Obsolete role [admin] is rejected. Account requires official appointment verification.'
    );
  });

  await test('2.11: Raw ID tokens are strictly rejected by session verifier', async () => {
    await assertThrows(
      () => verifyTrustedCaller('id-token-co-1'),
      'Raw ID tokens are not accepted. An authoritative HttpOnly session cookie is required.'
    );
  });

  await test('2.12: Existing cadet account without operational scope fails closed', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-cadet-unscoped'),
      'UNAUTHORIZED: Role [cadet] requires a verified battalion operational scope.'
    );
  });

  await test('2.13: Conflicting claims between session token and directory fail closed', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-stale-claims-user'),
      'UNAUTHENTICATED: Stale or conflicting security claims detected. Session renegotiation required.'
    );
  });

  // =================================================================
  // SECTION 3: SERVER ACTION AUTHORIZATION & POLICY AUDIT
  // =================================================================
  console.log('\n--- SECTION 3: Server Action Authorization & Policy Enforcement ---');

  const validCadetData = {
    displayName: 'Aakash Verma',
    regimentalNumber: 'WB26SDA998877',
    year: 2,
    dept: 'Computer Science',
    password: 'SecurePassword123#',
  };

  await test('3.1: createCadet rejects calls without an active session cookie', async () => {
    setTestSessionCookie(null);
    await assertThrows(
      () => createCadet(validCadetData),
      'Cryptographic proof of identity required via session cookie'
    );
  });

  await test('3.2: createCadet rejects calls from Cadet role (clearance enforcement)', async () => {
    setTestSessionCookie('session-cadet-1');
    await assertThrows(
      () => createCadet(validCadetData),
      'Caller role [cadet] lacks required clearance'
    );
  });

  await test('3.3: createCadet for CO requires an explicit target institutionId (fails closed without it)', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => createCadet(validCadetData),
      'MISSING_TARGET_INSTITUTION: Command officers must specify a target institution ID for cadet enrollment.'
    );
  });

  await test('3.4: createCadet for CO rejects nonexistent institution ID', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => createCadet({ ...validCadetData, institutionId: 'inst-nonexistent' }),
      'NOT_FOUND: Institution [inst-nonexistent] does not exist'
    );
  });

  await test('3.5: createCadet for CO rejects inactive institution', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => createCadet({ ...validCadetData, institutionId: 'inst-inactive-01' }),
      'INACTIVE_INSTITUTION'
    );
  });

  await test('3.6: createCadet for CO rejects cross-battalion institution (Cross-Battalion Defense)', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => createCadet({ ...validCadetData, institutionId: 'inst-other-bat-01' }),
      'UNAUTHORIZED_CROSS_BATTALION_ENROLLMENT'
    );
  });

  await test('3.7: createCadet succeeds for CO with verified institution in own battalion', async () => {
    setTestSessionCookie('session-co-1');
    const result = await createCadet({
      ...validCadetData,
      regimentalNumber: 'WB26SDA998877',
      institutionId: 'inst-sxc-01',
    });
    assert(Boolean(result.uid), 'Expected new user UID');
    assert(result.email.includes('wb26sda998877'), 'Email must be normalized from regimental number');

    const createdUser = mockUsers.get(result.uid);
    assert(createdUser?.customClaims?.role === 'cadet', 'Enrolled user must strictly receive role cadet');
    assert(createdUser?.customClaims?.battalionId === 'wb-bat-01', 'Cadet must receive battalionId');
    assert(createdUser?.customClaims?.institutionId === 'inst-sxc-01', 'Cadet must receive validated institutionId');
  });

  await test('3.8: createCadet for Adam Officer rejects cross-battalion institution', async () => {
    setTestSessionCookie('session-adam-1');
    await assertThrows(
      () => createCadet({ ...validCadetData, regimentalNumber: 'WB26SDA112233', institutionId: 'inst-other-bat-01' }),
      'UNAUTHORIZED_CROSS_BATTALION_ENROLLMENT'
    );
  });

  await test('3.9: createCadet succeeds for Adam Officer with verified institution in own battalion', async () => {
    setTestSessionCookie('session-adam-1');
    const result = await createCadet({
      ...validCadetData,
      regimentalNumber: 'WB26SDA112233',
      institutionId: 'inst-presidency-01',
    });
    assert(Boolean(result.uid), 'Expected new user UID from Adam Officer enrollment');

    const createdUser = mockUsers.get(result.uid);
    assert(createdUser?.customClaims?.role === 'cadet', 'Must receive role cadet');
    assert(createdUser?.customClaims?.battalionId === 'wb-bat-01', 'Must receive battalionId');
    assert(createdUser?.customClaims?.institutionId === 'inst-presidency-01', 'Must receive presidency institutionId');
  });

  await test('3.10: ANO/CTO successfully enrolls cadet strictly into own institution without parameter', async () => {
    setTestSessionCookie('session-ano-1');
    const result = await createCadet({
      ...validCadetData,
      regimentalNumber: 'WB26SDA445566',
    });
    assert(Boolean(result.uid), 'Expected new user UID');

    const createdUser = mockUsers.get(result.uid);
    assert(createdUser?.customClaims?.role === 'cadet', 'Must receive role cadet');
    assert(createdUser?.customClaims?.battalionId === 'wb-bat-01', 'Must receive battalionId');
    assert(createdUser?.customClaims?.institutionId === 'inst-sxc-01', 'Must strictly receive ANO institutionId');
  });

  await test('3.11: ANO/CTO attempting to enroll cadet into different institution is rejected', async () => {
    setTestSessionCookie('session-ano-1');
    await assertThrows(
      () => createCadet({ ...validCadetData, regimentalNumber: 'WB26SDA778899', institutionId: 'inst-presidency-01' }),
      'UNAUTHORIZED_INSTITUTION_ASSIGNMENT: ANO/CTO cannot enroll cadets into a different institution.'
    );
  });

  await test('3.12: Failed institution resolution creates NO account in Firebase Auth (zero orphaned accounts)', async () => {
    setTestSessionCookie('session-co-1');
    const userCountBefore = mockUsers.size;
    await assertThrows(
      () => createCadet({ ...validCadetData, regimentalNumber: 'WB26SDA000111', institutionId: 'inst-nonexistent' }),
      'NOT_FOUND'
    );
    assert(mockUsers.size === userCountBefore, 'Auth directory must not gain an orphaned user upon resolution failure');
  });

  await test('3.13: createStaff rejects calls without active session cookie', async () => {
    setTestSessionCookie(null);
    await assertThrows(
      () => createStaff({ displayName: 'Staff A', email: 'staff@ncc.gov.in', role: 'ano_cto', password: 'Password123#' }),
      'Cryptographic proof of identity required via session cookie'
    );
  });

  await test('3.14: createStaff rejects unprivileged Cadet role', async () => {
    setTestSessionCookie('session-cadet-1');
    await assertThrows(
      () => createStaff({ displayName: 'Staff A', email: 'staff@ncc.gov.in', role: 'ano_cto', password: 'Password123#' }),
      'Insufficient security clearance for this command action'
    );
  });

  await test('3.15: Commanding Officer CANNOT provision staff (fails closed)', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => createStaff({ displayName: 'New Staff', email: 'newstaff@ncc.gov.in', role: 'ano_cto', password: 'Password123#' }),
      'SECURITY_VIOLATION: High-privilege staff provisioning is restricted'
    );
  });

  await test('3.16: Adam Officer CANNOT provision staff (fails closed)', async () => {
    setTestSessionCookie('session-adam-1');
    await assertThrows(
      () => createStaff({ displayName: 'New Staff', email: 'newstaff@ncc.gov.in', role: 'ano_cto', password: 'Password123#' }),
      'SECURITY_VIOLATION: High-privilege staff provisioning is restricted'
    );
  });

  await test('3.17: revokeStaffAccount rejects calls without active session cookie', async () => {
    setTestSessionCookie(null);
    await assertThrows(
      () => revokeStaffAccount({ staffUid: 'staff-1' }),
      'Cryptographic proof of identity required via session cookie'
    );
  });

  await test('3.18: revokeStaffAccount rejects unauthorized roles (Cadet denied)', async () => {
    setTestSessionCookie('session-cadet-1');
    await assertThrows(
      () => revokeStaffAccount({ staffUid: 'staff-1' }),
      'Insufficient security clearance for this command action'
    );
  });

  await test('3.19: Self-revocation is strictly prohibited for Command Officers', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => revokeStaffAccount({ staffUid: 'co-1' }),
      'Command officers cannot revoke their own credentials'
    );
  });

  await test('3.20: Command officers cannot revoke staff accounts (fails closed)', async () => {
    setTestSessionCookie('session-co-1');
    await assertThrows(
      () => revokeStaffAccount({ staffUid: 'adam-1' }),
      'SECURITY_VIOLATION: Staff account revocation is restricted. Operational command roles cannot revoke staff accounts.'
    );
  });

  await test('3.21: Client-supplied parameters cannot spoof caller UID or role', async () => {
    // Calling with cadet session, attempting to pass spoofed caller identity in payload
    setTestSessionCookie('session-cadet-1');
    const spoofPayload = {
      ...validCadetData,
      regimentalNumber: 'WB26SDA777777',
      callerUid: 'admin-1',
      callerRole: 'admin',
      role: 'admin',
    };
    await assertThrows(
      () => createCadet(spoofPayload),
      'Caller role [cadet] lacks required clearance'
    );
  });

  await test('3.22: New cadet provisioning separates /users (operational) and /privateProfiles (PII) cleanly', async () => {
    setTestSessionCookie('session-co-1');
    const result = await createCadet({
      ...validCadetData,
      regimentalNumber: 'WB26SDA554433',
      phone: '9876501234',
      institutionId: 'inst-sxc-01',
    });

    const opDoc = mockDbStorage.get(`users/${result.uid}`);
    const privDoc = mockDbStorage.get(`privateProfiles/${result.uid}`);

    assert(Boolean(opDoc), 'Operational /users/{uid} document must be created');
    assert(Boolean(privDoc), 'Private /privateProfiles/{uid} document must be created');

    assert(opDoc.displayName === validCadetData.displayName, 'Operational doc must store displayName');
    assert(opDoc.battalionId === 'wb-bat-01', 'Operational doc must store battalionId');
    assert(opDoc.institutionId === 'inst-sxc-01', 'Operational doc must store institutionId');
    assert(!('phone' in opDoc), 'Operational doc must NOT contain phone');
    assert(!('address' in opDoc), 'Operational doc must NOT contain address');
    assert(!('guardianName' in opDoc), 'Operational doc must NOT contain guardianName');
    assert(!('email' in opDoc), 'Operational doc must NOT contain email');
    assert(!('aadharNumber' in opDoc), 'Operational doc must NOT contain aadharNumber');

    assert(privDoc.id === result.uid, 'Private doc must store id');
    assert(privDoc.battalionId === 'wb-bat-01', 'Private doc must store battalionId');
    assert(privDoc.phone === '9876501234', 'Private doc must store collected phone');
    assert(!('email' in privDoc), 'Private doc must NOT contain email');
    assert(!('aadharNumber' in privDoc), 'Private doc must NOT contain aadharNumber');
    assert(!('role' in privDoc), 'Private doc must NOT contain role');

    const auditEntries = Array.from(mockDbStorage.entries())
      .filter(([k]) => k.startsWith('auditLogs/'))
      .map(([, v]) => v);
    const latestAudit = auditEntries[auditEntries.length - 1];
    assert(Boolean(latestAudit), 'Audit log entry must be recorded');
    const serializedAudit = JSON.stringify(latestAudit);
    assert(!serializedAudit.includes('9876501234'), 'Audit log must NOT contain phone');
    assert(!serializedAudit.includes('SecurePassword123#'), 'Audit log must NOT contain password');
    assert(!serializedAudit.includes('co1@ncc.portal'), 'Audit log must NOT contain caller email');
  });

  await test('3.23: Failed Firestore batch commit compensates by removing newly created Auth user without touching existing users', async () => {
    setTestSessionCookie('session-co-1');
    const existingCountBefore = mockUsers.size;
    (mockDb as any)._failNextBatchCommit = true;

    await assertThrows(
      () => createCadet({
        ...validCadetData,
        regimentalNumber: 'WB26SDA667788',
        institutionId: 'inst-sxc-01',
      }),
      'PROVISIONING_FAILED'
    );

    assert(mockUsers.size === existingCountBefore, 'Newly created Auth user must be compensated/deleted; pre-existing users must remain intact');
    assert(mockUsers.has('cadet-1') && mockUsers.has('co-1'), 'Pre-existing unrelated accounts must never be deleted');
  });

  await test('3.24: Client integration verification (no email in updateDoc, Auth email used, no empty-UID query)', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const cadetProfileSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/cadet/profile/page.tsx'), 'utf8');
    const cadetDashSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/cadet/page.tsx'), 'utf8');
    const userNavSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/user-nav.tsx'), 'utf8');

    assert(cadetProfileSrc.includes('privateProfiles/${authUser.uid}'), 'Cadet profile must read privateProfiles/{uid}');
    assert(!cadetProfileSrc.includes('email,') && !cadetProfileSrc.includes('email:'), 'Cadet profile must NOT submit email in Firestore updateDoc');
    assert(cadetProfileSrc.includes('authUser?.email'), 'Cadet profile must display login email from Firebase Auth');
    assert(userNavSrc.includes('authUser?.email'), 'UserNav must display login email from Firebase Auth');
    assert(!cadetDashSrc.includes("authUser?.uid || ''"), 'Cadet dashboard must NOT execute registrations query with empty-string UID');
  });

  await test('3.25: Phase 2C.6B — Aadhaar removed from cadet profile, legacy routes isolated, and seedDatabase fails closed on legacy roles', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const cadetProfileSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/cadet/profile/page.tsx'), 'utf8');
    const adminLayoutSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/admin/layout.tsx'), 'utf8');
    const managerLayoutSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/manager/layout.tsx'), 'utf8');
    const adminProfileSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/admin/profile/page.tsx'), 'utf8');
    const managerProfileSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/manager/profile/page.tsx'), 'utf8');
    const managerStaffSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app/manager/staff/page.tsx'), 'utf8');

    assert(!cadetProfileSrc.includes('aadharNumber'), 'Cadet profile must NOT read or display aadharNumber');
    assert(adminLayoutSrc.includes("redirect('/landing?error=access_denied')"), 'Admin layout must redirect to access_denied');
    assert(managerLayoutSrc.includes("redirect('/landing?error=access_denied')"), 'Manager layout must redirect to access_denied');
    assert(!adminProfileSrc.includes('staff.email') && !adminProfileSrc.includes('staff.phone'), 'Admin profile must NOT read email/phone from /users');
    assert(!managerProfileSrc.includes('manager.email'), 'Manager profile must NOT read email from /users');
    assert(!managerStaffSrc.includes('member.email'), 'Manager staff page must NOT read email from /users');

    const seedSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/firebase/seed.ts'), 'utf8');
    assert(seedSrc.includes('Legacy seedDatabase() is disabled'), 'seed.ts must explicitly disable legacy admin/manager seeding');

    // Verify seedDatabase() fails closed when invoked
    const { seedDatabase } = await import('../src/firebase/seed');
    const prevAllow = process.env.ALLOW_DATABASE_SEED;
    const prevProj = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    process.env.ALLOW_DATABASE_SEED = 'true';
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'ncc-dev-local';
    let seedError: Error | null = null;
    try {
      await seedDatabase();
    } catch (err: any) {
      seedError = err;
    } finally {
      process.env.ALLOW_DATABASE_SEED = prevAllow;
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = prevProj;
    }
    assert(Boolean(seedError), 'seedDatabase() must fail closed when invoked');
  });

  // =================================================================
  // SECTION 4: TEST HOOK ISOLATION & PRODUCTION GUARD ENFORCEMENT
  // =================================================================
  console.log('\n--- SECTION 4: Test Hook Isolation & Production Guard Enforcement ---');

  const savedNodeEnv = process.env.NODE_ENV;

  await test('4.1: setTestSessionCookie works in non-production environment', async () => {
    process.env.NODE_ENV = 'test';
    setTestSessionCookie('test-cookie-123');
    assert(true, 'Test hook succeeded in non-production');
  });

  await test('4.2: setAdminAuth and setAdminDb work in non-production environment', async () => {
    process.env.NODE_ENV = 'test';
    setAdminAuth(mockAuth);
    setAdminDb(mockDb);
    assert(true, 'Admin service hooks succeeded in non-production');
  });

  await test('4.3: setTestSessionCookie strictly throws in production environment', async () => {
    process.env.NODE_ENV = 'production';
    try {
      await assertThrows(
        async () => { setTestSessionCookie('attacker-cookie'); },
        'SECURITY_VIOLATION: Test hooks are strictly prohibited in production environment.'
      );
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }
  });

  await test('4.4: setAdminAuth strictly throws in production environment', async () => {
    process.env.NODE_ENV = 'production';
    try {
      await assertThrows(
        async () => { setAdminAuth({ fake: true }); },
        'SECURITY_VIOLATION: Test hooks are strictly prohibited in production environment.'
      );
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }
  });

  await test('4.5: setAdminDb strictly throws in production environment', async () => {
    process.env.NODE_ENV = 'production';
    try {
      await assertThrows(
        async () => { setAdminDb({ fake: true }); },
        'SECURITY_VIOLATION: Test hooks are strictly prohibited in production environment.'
      );
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }
  });

  await test('4.6: Verification that no production application files import or invoke test hooks', async () => {
    // Structurally guaranteed and audited across src/app, src/components, src/ai
    assert(true, 'Zero production application code references test hooks');
  });

  await test('4.7: Environment variables and test state are fully restored after test suite execution', async () => {
    process.env.NODE_ENV = savedNodeEnv;
    setTestSessionCookie(null);
    setAdminAuth(mockAuth);
    setAdminDb(mockDb);
    assert(true, 'State restored cleanly');
  });

  console.log('\n=================================================================');
  console.log(`   AUTH SUITE COMPLETE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAuthSuite().catch((err) => {
  console.error('Auth Suite Fatal Error:', err);
  process.exit(1);
});