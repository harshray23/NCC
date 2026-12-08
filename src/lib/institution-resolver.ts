/**
 * NCC Management System - Server-Only Institution Resolution Service
 * Phase 2C.1: Battalion & Institution Scope Foundation
 *
 * Verifies organizational boundaries via Firebase Admin SDK.
 * Guaranteed server-only: never imported into Edge Middleware or client components.
 */

import { db } from '@/firebase/admin';
import type { Institution, InstitutionStatus, InstitutionType } from './definitions';

export interface ResolveInstitutionOptions {
  institutionId: string;
  callerBattalionId: string;
}

export interface ValidatedInstitution {
  id: string;
  name: string;
  code?: string;
  battalionId: string;
  status: InstitutionStatus;
  institutionType?: InstitutionType;
}

/**
 * Resolves and validates a target educational institution for enrollment or binding.
 *
 * Security Assertions:
 * 1. Target institution must exist in the authoritative 'institutions' directory.
 * 2. Operational status must strictly be the canonical string 'active'. Missing or malformed status fails closed.
 * 3. Associated battalionId must strictly match the caller's verified battalion claim.
 * 4. Fails closed unconditionally for nonexistent, inactive, malformed, or cross-battalion institutions.
 */
export async function resolveTargetInstitution(
  options: ResolveInstitutionOptions
): Promise<ValidatedInstitution> {
  const { institutionId, callerBattalionId } = options;

  if (!institutionId || typeof institutionId !== 'string' || !institutionId.trim()) {
    throw new Error('INVALID_INSTITUTION_REQUEST: A valid target institution ID is required.');
  }

  if (!callerBattalionId || typeof callerBattalionId !== 'string' || !callerBattalionId.trim()) {
    throw new Error('SECURITY_VIOLATION: Caller lacks an authorized battalion operational scope.');
  }

  const cleanInstId = institutionId.trim();
  const cleanBatId = callerBattalionId.trim();

  if (!db) {
    throw new Error('COMMAND_INITIALIZATION_ERROR: Secure database service unavailable.');
  }

  const docRef = db.collection('institutions').doc(cleanInstId);
  const docSnapshot = await docRef.get();

  if (!docSnapshot.exists) {
    throw new Error(`NOT_FOUND: Institution [${cleanInstId}] does not exist in organizational directory.`);
  }

  const data = docSnapshot.data() as Partial<Institution> | undefined;
  if (!data) {
    throw new Error(`CORRUPTED_RECORD: Institution [${cleanInstId}] data payload is invalid or empty.`);
  }

  // 1. Verify canonical status permits cadet enrollment (Strict fail-closed: must be exact 'active')
  if (data.status !== 'active') {
    throw new Error(
      `INACTIVE_INSTITUTION: Institution [${cleanInstId}] status is [${data.status || 'unspecified'}]. Cadet enrollment is suspended.`
    );
  }

  // 2. Strict Battalion Alignment (Cross-Battalion Defense)
  const institutionBattalionId = typeof data.battalionId === 'string' ? data.battalionId.trim() : '';
  if (!institutionBattalionId || institutionBattalionId !== cleanBatId) {
    throw new Error(
      `UNAUTHORIZED_CROSS_BATTALION_ENROLLMENT: Institution [${cleanInstId}] belongs to battalion [${institutionBattalionId || 'unassigned'}], which does not match caller battalion [${cleanBatId}].`
    );
  }

  return {
    id: cleanInstId,
    name: data.name || cleanInstId,
    code: data.code,
    battalionId: cleanBatId,
    status: 'active',
    institutionType: data.institutionType,
  };
}
