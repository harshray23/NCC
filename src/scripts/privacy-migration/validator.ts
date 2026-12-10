import { isCanonicalRole } from './schema';

export interface ValidationResult {
  eligible: boolean;
  quarantineReasons: string[];
  obsoleteRole: boolean;
  missingScope: boolean;
  malformedIdentity: boolean;
  conflictingPrivateProfile: boolean;
}

const PHONE_RE = /^\+?[0-9]{10,15}$/;

export function validateSyntheticRecord(
  docId: string,
  data: Record<string, unknown>,
  existingPrivateProfile?: Record<string, unknown>
): ValidationResult {
  const quarantineReasons: string[] = [];
  let obsoleteRole = false;
  let missingScope = false;
  let malformedIdentity = false;
  let conflictingPrivateProfile = false;

  if (typeof data.id !== 'string' || data.id.trim() !== docId) {
    malformedIdentity = true;
    quarantineReasons.push('DOC_ID_INTERNAL_ID_MISMATCH');
  }

  if (typeof data.displayName !== 'string' || !data.displayName.trim()) {
    malformedIdentity = true;
    quarantineReasons.push('MISSING_DISPLAY_NAME');
  }

  const role = data.role;
  if (role === 'admin' || role === 'manager') {
    obsoleteRole = true;
    quarantineReasons.push(`OBSOLETE_ROLE:${role}`);
  } else if (!isCanonicalRole(role)) {
    quarantineReasons.push(`INVALID_ROLE:${String(role)}`);
  }

  const battalionId = typeof data.battalionId === 'string' ? data.battalionId.trim() : '';
  if (!battalionId) {
    missingScope = true;
    quarantineReasons.push('MISSING_OR_EMPTY_BATTALION_ID');
  }

  if (role === 'cadet' || role === 'ano_cto') {
    const institutionId = typeof data.institutionId === 'string' ? data.institutionId.trim() : '';
    if (!institutionId) {
      missingScope = true;
      quarantineReasons.push('MISSING_OR_EMPTY_INSTITUTION_ID');
    } else if (
      typeof data.expectedInstitutionId === 'string' &&
      data.expectedInstitutionId.trim() !== institutionId
    ) {
      quarantineReasons.push('CONFLICTING_INSTITUTION_ID');
    }
  }

  if (data.phone !== undefined && data.phone !== '') {
    if (typeof data.phone !== 'string' || !PHONE_RE.test(data.phone.trim())) {
      quarantineReasons.push('MALFORMED_PHONE');
    }
  }

  if (data.address !== undefined && data.address !== '') {
    if (typeof data.address !== 'string' || !data.address.trim()) {
      quarantineReasons.push('MALFORMED_ADDRESS');
    }
  }

  if (data.guardianName !== undefined && data.guardianName !== '') {
    if (typeof data.guardianName !== 'string' || !data.guardianName.trim()) {
      quarantineReasons.push('MALFORMED_GUARDIAN_NAME');
    }
  }

  if (existingPrivateProfile) {
    if (
      typeof existingPrivateProfile.battalionId === 'string' &&
      battalionId &&
      existingPrivateProfile.battalionId.trim() !== battalionId
    ) {
      conflictingPrivateProfile = true;
      quarantineReasons.push('CONFLICTING_PRIVATE_PROFILE_BATTALION_ID');
    }

    if ('role' in existingPrivateProfile || 'customClaims' in existingPrivateProfile) {
      conflictingPrivateProfile = true;
      quarantineReasons.push('UNEXPECTED_AUTH_FIELDS_IN_PRIVATE_PROFILE');
    }

    for (const field of ['phone', 'address', 'guardianName'] as const) {
      const srcVal = typeof data[field] === 'string' ? (data[field] as string).trim() : undefined;
      const dstVal =
        typeof existingPrivateProfile[field] === 'string'
          ? (existingPrivateProfile[field] as string).trim()
          : undefined;
      if (srcVal && dstVal && srcVal !== dstVal) {
        conflictingPrivateProfile = true;
        quarantineReasons.push(`CONFLICTING_PRIVATE_PROFILE_${field.toUpperCase()}`);
      }
    }
  }

  return {
    eligible: quarantineReasons.length === 0,
    quarantineReasons,
    obsoleteRole,
    missingScope,
    malformedIdentity,
    conflictingPrivateProfile,
  };
}
