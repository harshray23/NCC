/**
 * NCC Management System - Centralized Role Validation & Authorization Helpers
 * Phase 2B.2: Seven-Role-Only Canonical Architecture
 */

import {
  type UserRole,
  type CustomClaimsPayload,
  ROLE_DISPLAY_NAMES,
} from './definitions';

/**
 * Immutable canonical list and set of accepted roles.
 * Exactly seven operational roles are permitted across the application.
 * All legacy roles ('admin', 'manager') are eliminated from authorization.
 */
export const CANONICAL_ROLES: readonly UserRole[] = [
  'co',
  'adjutant_officer',
  'sm',
  'staff',
  'ano_cto',
  'cadet',
  'guardian',
] as const;

export const VALID_ROLES: ReadonlySet<UserRole> = new Set(CANONICAL_ROLES);
export const VALID_ROLE_SET: ReadonlySet<string> = VALID_ROLES;

/**
 * Returns true if the role is one of the seven canonical operational roles.
 */
export function isValidRole(role: unknown): role is UserRole {
  return typeof role === 'string' && VALID_ROLES.has(role as UserRole);
}

/**
 * Returns the human-readable display designation for a role.
 * Strictly outputs "Adam Officer" for adjutant_officer per institutional instructions.
 */
export function getRoleDisplayName(role: unknown): string {
  if (typeof role === 'string' && isValidRole(role)) {
    return ROLE_DISPLAY_NAMES[role];
  }
  return 'Unknown Role';
}

/**
 * Verifies that an identity holds an authorized role from allowedRoles.
 */
export function hasRole(
  identity: { role: UserRole } | null | undefined,
  allowedRoles: UserRole[]
): boolean {
  if (!identity || !identity.role) return false;
  if (!isValidRole(identity.role)) return false;
  return allowedRoles.includes(identity.role);
}

/**
 * Validates that an identity possesses the required Battalion operational scope.
 * Fails closed on missing, null, or mismatched battalionId.
 * Never treats an absent battalionId as universal access.
 */
export function validateBattalionScope(
  identity: { battalionId?: string } | null | undefined,
  requiredBattalionId: string
): boolean {
  if (!identity || !identity.battalionId || typeof identity.battalionId !== 'string') {
    return false;
  }
  if (!requiredBattalionId || typeof requiredBattalionId !== 'string') {
    return false;
  }
  return identity.battalionId.trim() === requiredBattalionId.trim();
}

/**
 * Validates that an identity possesses the required Institution operational scope.
 * Fails closed on missing, null, or mismatched institutionId.
 * Never treats an absent institutionId as universal access across institutions.
 */
export function validateInstitutionScope(
  identity: { institutionId?: string } | null | undefined,
  requiredInstitutionId: string
): boolean {
  if (!identity || !identity.institutionId || typeof identity.institutionId !== 'string') {
    return false;
  }
  if (!requiredInstitutionId || typeof requiredInstitutionId !== 'string') {
    return false;
  }
  return identity.institutionId.trim() === requiredInstitutionId.trim();
}

/**
 * Validates operational scope requirements per canonical role matrix:
 * | Role             | battalionId | institutionId |
 * | CO               | Required    | Not required  |
 * | Adam Officer     | Required    | Not required  |
 * | SM               | Required    | Not required  |
 * | Staff            | Required    | Not required  |
 * | ANO / CTO        | Required    | Required      |
 * | Cadet            | Required    | Required      |
 * | Guardian         | Required    | Not required  |
 */
export function validateRoleScope(
  role: UserRole,
  battalionId?: string,
  institutionId?: string
): { valid: boolean; error?: string } {
  // All seven roles strictly require a valid battalionId
  if (!battalionId || typeof battalionId !== 'string' || !battalionId.trim()) {
    return {
      valid: false,
      error: `Role "${role}" requires a valid, non-empty "battalionId".`,
    };
  }

  // ano_cto and cadet strictly require a valid institutionId
  if (role === 'ano_cto' || role === 'cadet') {
    if (!institutionId || typeof institutionId !== 'string' || !institutionId.trim()) {
      return {
        valid: false,
        error: `Role "${role}" requires a valid, non-empty "institutionId".`,
      };
    }
  }

  return { valid: true };
}

/**
 * Validates a proposed Firebase Custom Claims payload prior to minting.
 * Enforces canonical 7-role schema constraints, scope presence, and size ceilings.
 */
export function validateCustomClaims(claims: unknown): {
  valid: boolean;
  error?: string;
  data?: CustomClaimsPayload;
} {
  if (!claims || typeof claims !== 'object') {
    return { valid: false, error: 'Claims payload must be a non-null object.' };
  }

  const raw = claims as Record<string, unknown>;

  if (!raw.role || typeof raw.role !== 'string') {
    return { valid: false, error: 'Claims payload must include a valid string "role".' };
  }

  // Explicitly reject obsolete prototype roles
  if (raw.role === 'admin' || raw.role === 'manager') {
    return {
      valid: false,
      error: `Obsolete role "${raw.role}" is rejected. Account requires official appointment verification.`,
    };
  }

  if (!isValidRole(raw.role)) {
    return {
      valid: false,
      error: `Invalid role specified: "${raw.role}". Exactly seven canonical roles are accepted.`,
    };
  }

  const role = raw.role as UserRole;
  const battalionId = typeof raw.battalionId === 'string' ? raw.battalionId.trim() : undefined;
  const institutionId = typeof raw.institutionId === 'string' ? raw.institutionId.trim() : undefined;

  const scopeCheck = validateRoleScope(role, battalionId, institutionId);
  if (!scopeCheck.valid) {
    return { valid: false, error: scopeCheck.error };
  }

  const payload: CustomClaimsPayload = {
    role,
    battalionId: battalionId!,
  };

  if (institutionId) {
    payload.institutionId = institutionId;
  }

  // Ensure no oversized arrays or child UID lists are embedded in claims
  const jsonSize = JSON.stringify(payload).length;
  if (jsonSize > 800) {
    return { valid: false, error: `Custom claims payload exceeds size limit (${jsonSize} > 800 bytes).` };
  }

  return { valid: true, data: payload };
}

/**
 * Canonical route prefixes for each role.
 */
export const ROLE_PORTAL_PATHS: Readonly<Record<UserRole, string>> = Object.freeze({
  co: '/co',
  adjutant_officer: '/adjutant_officer',
  sm: '/sm',
  staff: '/staff',
  ano_cto: '/ano_cto',
  cadet: '/cadet',
  guardian: '/guardian',
});

/**
 * Returns the planned portal landing path for a given role.
 * Valid canonical roles route to their dedicated portal path.
 * Obsolete or unknown roles fall back to /login.
 */
export function getRolePortalPath(role: unknown): string {
  if (typeof role === 'string' && isValidRole(role)) {
    return ROLE_PORTAL_PATHS[role];
  }
  return '/login';
}

/**
 * Phase 2C.2R: Camp Registration Processing Authorization Context
 */
export interface CampRegistrationAuthContext {
  callerUid: string;
  callerRole: UserRole;
  callerBattalionId?: string;
  camp: {
    id: string;
    battalionId?: string;
  } | null;
  registration: {
    id: string;
    campId: string;
    uid: string;
    status: string;
  };
  newStatus: string;
}

/**
 * Validates whether an operational user can process/update a camp registration.
 *
 * Rules:
 * 1. Caller must hold a command role ('co', 'adjutant_officer', 'sm', 'staff').
 * 2. Caller must have a verified non-empty battalionId.
 * 3. Parent camp must exist and have a valid battalionId (legacy unscoped camps fail closed).
 * 4. Caller battalionId must strictly match camp battalionId (Cross-Battalion Defense).
 * 5. Registration must belong to specified camp.
 * 6. Permitted status transitions: only 'accepted' and 'rejected'.
 */
export function authorizeCampRegistrationUpdate(
  context: CampRegistrationAuthContext
): { authorized: boolean; reason?: string } {
  const { callerRole, callerBattalionId, camp, registration, newStatus } = context;

  // 1. Role must be an authorized operational command role
  if (!['co', 'adjutant_officer', 'sm', 'staff'].includes(callerRole)) {
    return { authorized: false, reason: 'UNAUTHORIZED_ROLE: Only battalion command staff can process camp registrations.' };
  }

  // 2. Caller must have a verified battalion scope
  if (!callerBattalionId || !callerBattalionId.trim()) {
    return { authorized: false, reason: 'MISSING_CALLER_BATTALION: Caller lacks verified battalion operational scope.' };
  }

  // 3. Camp must exist and have a valid battalion scope (legacy unscoped fails closed)
  if (!camp) {
    return { authorized: false, reason: 'CAMP_NOT_FOUND: Target training camp does not exist.' };
  }
  if (!camp.battalionId || !camp.battalionId.trim()) {
    return { authorized: false, reason: 'UNSCOPED_CAMP: Legacy camp record lacks canonical battalion scope. Action fails closed.' };
  }

  // 4. Battalion alignment: Caller battalion must match Camp battalion
  if (callerBattalionId.trim() !== camp.battalionId.trim()) {
    return { authorized: false, reason: 'CROSS_BATTALION_DENIED: Caller cannot process registrations for another battalion\'s camp.' };
  }

  // 5. Registration must belong to this camp
  if (registration.campId !== camp.id) {
    return { authorized: false, reason: 'CAMP_MISMATCH: Registration does not belong to specified camp.' };
  }

  // 6. Permitted status transitions only
  if (!['accepted', 'rejected'].includes(newStatus)) {
    return { authorized: false, reason: `INVALID_STATUS_TRANSITION: Cannot transition registration to [${newStatus}].` };
  }

  return { authorized: true };
}

/**
 * Phase 2C.2R: Scoped Query Parameters & Boundary Validator
 */
export interface ScopedQueryParams {
  collection: string;
  callerRole: UserRole;
  callerBattalionId?: string;
  callerInstitutionId?: string;
  callerUid: string;
  targetBattalionId?: string;
  targetInstitutionId?: string;
  targetUid?: string;
}

/**
 * Validates that an attempted Firestore query strictly adheres to role boundaries and organizational scope.
 */
export function validateQueryScope(params: ScopedQueryParams): { allowed: boolean; reason?: string } {
  const {
    collection,
    callerRole,
    callerBattalionId,
    callerInstitutionId,
    callerUid,
    targetBattalionId,
    targetInstitutionId,
    targetUid,
  } = params;

  // 1. Unscoped global queries are strictly denied for all collections
  if (!targetBattalionId && !targetUid) {
    return { allowed: false, reason: 'DENIED_UNSCOPED_QUERY: Queries without battalion or UID scope are prohibited.' };
  }

  // 2. Battalion scope validation: caller must match target battalion
  if (targetBattalionId) {
    if (!callerBattalionId || callerBattalionId !== targetBattalionId) {
      return { allowed: false, reason: 'DENIED_CROSS_BATTALION: Caller cannot query another battalion\'s records.' };
    }
  }

  // 3. Role-specific query boundaries
  switch (callerRole) {
    case 'co':
    case 'adjutant_officer':
      return { allowed: true };

    case 'sm':
    case 'staff':
      if (!callerBattalionId) {
        return { allowed: false, reason: 'DENIED_UNASSIGNED_STAFF: Staff without battalion assignment cannot query records.' };
      }
      return { allowed: true };

    case 'ano_cto':
      // ANO/CTO strictly scoped to own institution for cadets and institution resources
      if (collection === 'users') {
        if (!targetInstitutionId || !callerInstitutionId || targetInstitutionId !== callerInstitutionId) {
          return { allowed: false, reason: 'DENIED_CROSS_INSTITUTION: ANO/CTO cannot access other institutions\' cadets.' };
        }
      }
      return { allowed: true };

    case 'cadet':
      // Cadet personal records: self-only
      if (collection === 'users' || collection === 'attendance' || collection === 'registrations') {
        if (targetUid && targetUid !== callerUid) {
          return { allowed: false, reason: 'DENIED_CROSS_USER: Cadets cannot access other cadets\' private records.' };
        }
      }
      // Shared battalion resources (e.g., camps): must match own battalion
      if (collection === 'camps') {
        if (targetBattalionId !== callerBattalionId) {
          return { allowed: false, reason: 'DENIED_CROSS_BATTALION_CAMPS: Cadets cannot browse other battalions\' camps.' };
        }
      }
      return { allowed: true };

    case 'guardian':
      // Fail closed by default: guardians cannot execute global queries
      return { allowed: false, reason: 'DENIED_GUARDIAN_RESTRICTED: Guardians cannot execute direct collection queries.' };

    default:
      return { allowed: false, reason: 'DENIED_UNKNOWN_ROLE: Unrecognized role.' };
  }
}
