'use server';

import { auth, db } from '@/firebase/admin';
import { verifyTrustedCaller, logAuditEvent } from '@/lib/auth-server';

export interface RevokeStaffInput {
  staffUid: string;
}

export interface RevokeStaffOutput {
  success: boolean;
  message: string;
}

/**
 * Staff Account Revocation Action
 * 
 * POLICY ENFORCEMENT (Phase 1C.1):
 * In accordance with institutional security policy:
 * - Manager revokes administrator: DENY
 * - Manager revokes another manager: DENY
 * - Manager revokes self: DENY
 * - Administrator revokes staff: DENY
 * Ordinary management roles cannot revoke high-privilege credentials.
 * Operational command roles cannot revoke staff accounts. Action fails closed by policy.
 */
export async function revokeStaffAccount(input: RevokeStaffInput): Promise<RevokeStaffOutput> {
  const { staffUid } = input;

  if (!staffUid || typeof staffUid !== 'string' || staffUid.trim().length === 0) {
    throw new Error('VALIDATION_ERROR: Target staff UID is required.');
  }

  const cleanStaffUid = staffUid.trim();

  if (!auth || !db) {
    throw new Error('COMMAND_INITIALIZATION_ERROR: Secure services unavailable.');
  }

  // 1. Mandatory server-side cryptographic authentication from session cookie
  const caller = await verifyTrustedCaller();

  // 2. Unprivileged roles cannot revoke staff accounts
  if (caller.role === 'cadet' || caller.role === 'guardian') {
    throw new Error('UNAUTHORIZED: Insufficient security clearance for this command action.');
  }

  // 3. Prevent self-revocation
  if (caller.uid === cleanStaffUid) {
    throw new Error('SECURITY_VIOLATION: Command officers cannot revoke their own credentials.');
  }

  // 4. Verify target account exists in Firebase Authentication
  let targetUser;
  try {
    targetUser = await auth.getUser(cleanStaffUid);
  } catch (err: any) {
    if (err.code === 'auth/user-not-found') {
      throw new Error('NOT_FOUND: The specified staff account does not exist in authentication directory.');
    }
    throw new Error(`AUTHENTICATION_LOOKUP_FAILURE: ${err.message}`);
  }

  const targetRole = targetUser.customClaims?.role;

  // 5. Restrict revocation of operational command accounts
  await logAuditEvent(caller.uid, 'STAFF_REVOCATION_DENIED', cleanStaffUid, {
    targetEmail: targetUser.email || null,
    targetRole: targetRole || 'unknown',
    callerRole: caller.role,
    callerEmail: caller.email || caller.uid,
    reason: 'POLICY_PROHIBITED: Operational command roles cannot revoke staff accounts.',
  });

  throw new Error('SECURITY_VIOLATION: Staff account revocation is restricted. Operational command roles cannot revoke staff accounts.');
}
