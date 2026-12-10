import type { PrivateUserProfile, User } from './definitions';

export interface ResolvedCadetPrivateFields {
  phone: string;
  address: string;
  guardianName: string;
  usedLegacyFallback: boolean;
}

/**
 * Transitional self-only compatibility helper (Phase 2C.10).
 * Reads private contact fields from /privateProfiles/{uid} first, falling back
 * to legacy /users/{uid} fields ONLY for the authenticated user's own profile
 * when /privateProfiles/{uid} has not yet been backfilled.
 *
 * Never reads or returns email or aadharNumber.
 * Removable after historical migration completes.
 */
export function resolveCadetPrivateProfileWithLegacyFallback(params: {
  authUid: string | null | undefined;
  targetUid: string | null | undefined;
  privateProfile: Partial<PrivateUserProfile> | null | undefined;
  legacyUserDoc: Partial<User> | null | undefined;
}): ResolvedCadetPrivateFields {
  const { authUid, targetUid, privateProfile, legacyUserDoc } = params;

  if (!authUid || !targetUid || authUid !== targetUid) {
    throw new Error('UNAUTHORIZED_PROFILE_FALLBACK: Self-only access required.');
  }

  if (privateProfile) {
    return {
      phone: typeof privateProfile.phone === 'string' ? privateProfile.phone : '',
      address: typeof privateProfile.address === 'string' ? privateProfile.address : '',
      guardianName: typeof privateProfile.guardianName === 'string' ? privateProfile.guardianName : '',
      usedLegacyFallback: false,
    };
  }

  return {
    phone: typeof legacyUserDoc?.phone === 'string' ? legacyUserDoc.phone : '',
    address: typeof legacyUserDoc?.address === 'string' ? legacyUserDoc.address : '',
    guardianName: typeof legacyUserDoc?.guardianName === 'string' ? legacyUserDoc.guardianName : '',
    usedLegacyFallback: Boolean(legacyUserDoc?.phone || legacyUserDoc?.address || legacyUserDoc?.guardianName),
  };
}
