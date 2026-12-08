import { auth, db } from '@/firebase/admin';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { FieldValue } from 'firebase-admin/firestore';
import type {
  UserRole,
  MilitaryRank,
  UserDesignation,
  Battalion,
  Institution,
  GuardianLink,
  CustomClaimsPayload,
  UserIdentity,
} from './definitions';
import {
  VALID_ROLES,
  VALID_ROLE_SET,
  isValidRole,
  hasRole,
  getRoleDisplayName,
  validateBattalionScope,
  validateInstitutionScope,
  validateRoleScope,
  validateCustomClaims,
  getRolePortalPath,
  ROLE_PORTAL_PATHS,
} from './role-auth';

// Re-export definitions and role-auth helpers for centralized server access
export type {
  UserRole,
  MilitaryRank,
  UserDesignation,
  Battalion,
  Institution,
  GuardianLink,
  CustomClaimsPayload,
  UserIdentity,
};
export {
  VALID_ROLES,
  VALID_ROLE_SET,
  isValidRole,
  hasRole,
  getRoleDisplayName,
  validateBattalionScope,
  validateInstitutionScope,
  validateRoleScope,
  validateCustomClaims,
  getRolePortalPath,
  ROLE_PORTAL_PATHS,
};

export interface AuthenticatedCaller {
  uid: string;
  email?: string;
  role: UserRole;
  token: string;
  battalionId: string;
  institutionId?: string;
}

let testSessionCookie: string | null = null;

/**
 * Test harness helper to simulate an incoming HTTP-only __session cookie in unit tests.
 * Strictly prohibited in production environments.
 */
export function setTestSessionCookie(cookie: string | null) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SECURITY_VIOLATION: Test hooks are strictly prohibited in production environment.');
  }
  testSessionCookie = cookie;
}

/**
 * Cryptographically verifies caller identity and role claims server-side.
 * 
 * Phase 2B.2 Architecture:
 * 1. Requires authoritative Firebase Session Cookies via HTTP-only __session cookie.
 * 2. Enforces auth.verifySessionCookie(cookie, true) with active revocation checking for all requests.
 * 3. Strictly rejects raw un-exchanged ID tokens.
 * 4. Verifies that the user account is not disabled in Firebase Authentication.
 * 5. Rejects stale or conflicting claims between session token and user record.
 * 6. Accepts exactly seven canonical operational roles (co, adjutant_officer, sm, staff, ano_cto, cadet, guardian).
 * 7. Obsolete prototype roles ('admin', 'manager') are rejected immediately (fail closed).
 * 8. Mandates required operational scope:
 *    - All seven roles require a valid battalionId.
 *    - ano_cto and cadet additionally require a valid institutionId.
 * 9. Fails closed: Never falls back to client-editable Firestore documents.
 * 10. Never trusts client-supplied roles, UIDs, or authorization parameters.
 */
export async function verifyTrustedCaller(explicitSessionCookie?: string): Promise<AuthenticatedCaller> {
  if (!auth) {
    throw new Error('COMMAND_INITIALIZATION_ERROR: Secure Firebase Admin service unavailable.');
  }

  let sessionCookie = explicitSessionCookie || testSessionCookie || undefined;

  if (!sessionCookie) {
    try {
      const cookieStore = await cookies();
      sessionCookie = cookieStore.get('__session')?.value;
    } catch {
      // In non-request contexts or unsupported runtimes
    }
  }

  if (!sessionCookie) {
    throw new Error('UNAUTHENTICATED: Cryptographic proof of identity required via session cookie.');
  }

  try {
    // 1. Verify session cookie signature and check revocation
    let decoded: any;
    try {
      decoded = await auth.verifySessionCookie(sessionCookie, true);
    } catch (sessionErr: any) {
      // If a client or attacker sent a raw ID token instead of a session cookie, reject it immediately
      try {
        const rawIdDecoded = await auth.verifyIdToken(sessionCookie, true);
        if (rawIdDecoded) {
          throw new Error('UNAUTHENTICATED: Raw ID tokens are not accepted. An authoritative HttpOnly session cookie is required.');
        }
      } catch (innerErr: any) {
        if (innerErr.message?.includes('Raw ID tokens are not accepted')) {
          throw innerErr;
        }
      }
      throw sessionErr;
    }

    const uid = decoded.uid;
    const email = decoded.email;

    // 2. Verify account is active and not disabled in Firebase Auth
    const userRecord = await auth.getUser(uid);
    if (userRecord.disabled) {
      throw new Error('UNAUTHORIZED: Caller account has been disabled.');
    }

    // 3. Stale or conflicting claims detection:
    // If claims in the directory and the token conflict, reject immediately to force renegotiation
    const directoryRole = userRecord.customClaims?.role as string | undefined;
    const tokenRole = decoded.role as string | undefined;

    if (directoryRole && tokenRole && directoryRole !== tokenRole) {
      throw new Error('UNAUTHENTICATED: Stale or conflicting security claims detected. Session renegotiation required.');
    }

    // 4. Extract authoritative role claim
    const claimRole = directoryRole ?? tokenRole;

    // Handle obsolete prototype roles explicitly
    if (claimRole === 'admin' || claimRole === 'manager') {
      throw new Error(
        `UNAUTHORIZED: Obsolete role [${claimRole}] is rejected. Account requires official appointment verification.`
      );
    }

    if (!claimRole || !isValidRole(claimRole)) {
      throw new Error('UNAUTHORIZED: No authoritative security clearance claim assigned to this account.');
    }

    const validatedRole = claimRole as UserRole;

    // 5. Extract and enforce required operational scopes
    const battalionId = (userRecord.customClaims?.battalionId ?? decoded.battalionId) as string | undefined;
    const institutionId = (userRecord.customClaims?.institutionId ?? decoded.institutionId) as string | undefined;

    // All roles require battalionId
    if (!battalionId || typeof battalionId !== 'string' || !battalionId.trim()) {
      throw new Error(`UNAUTHORIZED: Role [${validatedRole}] requires a verified battalion operational scope.`);
    }

    // ano_cto and cadet strictly require institutionId
    if (validatedRole === 'ano_cto' || validatedRole === 'cadet') {
      if (!institutionId || typeof institutionId !== 'string' || !institutionId.trim()) {
        throw new Error(`UNAUTHORIZED: Role [${validatedRole}] requires a verified institution operational scope.`);
      }
    }

    return {
      uid,
      email,
      role: validatedRole,
      token: sessionCookie,
      battalionId: battalionId.trim(),
      institutionId: institutionId ? institutionId.trim() : undefined,
    };
  } catch (error: any) {
    if (error.message?.startsWith('UNAUTHORIZED:') || error.message?.startsWith('UNAUTHENTICATED:')) {
      throw error;
    }
    console.error('SERVER_AUTH_VERIFICATION_FAILURE:', error.code || error.message);
    throw new Error('UNAUTHENTICATED: Invalid, expired, or revoked security token.');
  }
}

/**
 * Alias for verifyTrustedCaller to maintain backward compatibility.
 */
export const verifyCaller = verifyTrustedCaller;

/**
 * Requires an authenticated user with an authorized role from allowedRoles.
 * Fails closed if caller is unauthenticated or role is not in allowedRoles.
 */
export async function requireAuthorizedRole(
  allowedRoles: UserRole[],
  explicitSessionCookie?: string,
): Promise<AuthenticatedCaller> {
  const caller = await verifyTrustedCaller(explicitSessionCookie);

  if (!allowedRoles.includes(caller.role)) {
    throw new Error(
      `UNAUTHORIZED: Caller role [${caller.role}] lacks required clearance for this operation.`
    );
  }

  return caller;
}

/**
 * Aliases for requireAuthorizedRole
 */
export const requireRole = requireAuthorizedRole;
export const requireOperationalRole = requireAuthorizedRole;

/**
 * Requires any valid authenticated user regardless of specific role.
 */
export async function requireAuthenticatedUser(explicitSessionCookie?: string): Promise<AuthenticatedCaller> {
  return verifyTrustedCaller(explicitSessionCookie);
}

/**
 * Asserts that the caller possesses authorized operational scope for a specific Battalion.
 * Fails closed if battalionId is missing, empty, or mismatched.
 * Never treats an absent battalionId as universal access.
 */
export function requireBattalionScope(
  identity: AuthenticatedCaller | UserIdentity,
  battalionId: string,
): void {
  if (!identity || !identity.battalionId || identity.battalionId.trim() !== battalionId.trim()) {
    throw new Error(
      `UNAUTHORIZED: Caller lacks authorized operational scope for battalion [${battalionId}].`
    );
  }
}

/**
 * Asserts that the caller possesses authorized operational scope for a specific Institution.
 * Fails closed if institutionId is missing, empty, or mismatched.
 * Never treats an absent institutionId as universal access across all institutions.
 */
export function requireInstitutionScope(
  identity: AuthenticatedCaller | UserIdentity,
  institutionId: string,
): void {
  if (!identity || !identity.institutionId || identity.institutionId.trim() !== institutionId.trim()) {
    throw new Error(
      `UNAUTHORIZED: Caller lacks authorized operational scope for institution [${institutionId}].`
    );
  }
}

/**
 * Server-side route guard for Next.js App Router layouts and pages.
 * Inspects the secure HTTP-only __session cookie.
 * - If unauthenticated or token expired/invalid: redirects immediately to /landing
 * - If account disabled: redirects to /landing?error=account_disabled
 * - If role unauthorized: redirects to caller's appropriate portal (e.g. /cadet) to prevent unauthorized access.
 */
export async function requireServerAuth(allowedRoles: UserRole[]): Promise<AuthenticatedCaller> {
  let cookieVal: string | undefined;
  try {
    const cookieStore = await cookies();
    cookieVal = cookieStore.get('__session')?.value;
  } catch {
    // Non-request context
  }

  if (!cookieVal) {
    redirect('/landing');
  }

  let caller: AuthenticatedCaller | null = null;
  let authError: string | null = null;

  try {
    caller = await verifyTrustedCaller(cookieVal);
  } catch (err: any) {
    authError = err.message || 'UNAUTHENTICATED';
  }

  if (!caller || authError) {
    if (authError?.includes('disabled')) {
      redirect('/landing?error=account_disabled');
    }
    redirect('/landing');
  }

  if (!allowedRoles.includes(caller.role)) {
    // Authenticated, but lacks required role for this portal.
    redirect(getRolePortalPath(caller.role));
  }

  return caller;
}

/**
 * Records an immutable audit log entry in Cloud Firestore using Admin SDK.
 */
export async function logAuditEvent(
  actorUid: string,
  action: string,
  targetId?: string,
  meta?: Record<string, any>
): Promise<void> {
  if (!db) return;
  try {
    await db.collection('auditLogs').add({
      actorUid,
      action,
      targetId: targetId || null,
      meta: meta || {},
      timestamp: FieldValue.serverTimestamp(),
    });
  } catch (error: any) {
    console.error('AUDIT_LOGGING_FAILURE:', error.message);
  }
}
