import { VALID_ROLES } from '../../lib/role-auth';
import type { UserRole } from '../../lib/definitions';

export const OPERATIONAL_FIELDS = new Set([
  'id',
  'displayName',
  'role',
  'regimentalNumber',
  'battalionId',
  'institutionId',
  'year',
  'dept',
  'rank',
  'designation',
  'collegeName',
  'avatarUrl',
  'createdAt',
  'updatedAt',
]);

export const PRIVATE_FIELDS = new Set(['phone', 'address', 'guardianName']);

export const EXCLUDED_PRIVACY_POLICY_FIELDS = new Set(['aadharNumber', 'email']);

export type MigrationState =
  | 'DISCOVERED'
  | 'VALIDATED'
  | 'READY'
  | 'DRY_RUN_COMPLETED'
  | 'APPLIED_TO_SYNTHETIC_DATA'
  | 'VERIFIED'
  | 'QUARANTINED'
  | 'FAILED'
  | 'ROLLBACK_COMPLETED';

export const ALLOWED_TRANSITIONS: Record<MigrationState, MigrationState[]> = {
  DISCOVERED: ['VALIDATED', 'QUARANTINED', 'FAILED'],
  VALIDATED: ['READY', 'QUARANTINED', 'FAILED'],
  READY: ['DRY_RUN_COMPLETED', 'APPLIED_TO_SYNTHETIC_DATA', 'VERIFIED', 'FAILED'],
  DRY_RUN_COMPLETED: ['READY', 'APPLIED_TO_SYNTHETIC_DATA'],
  APPLIED_TO_SYNTHETIC_DATA: ['VERIFIED', 'FAILED', 'ROLLBACK_COMPLETED'],
  VERIFIED: ['ROLLBACK_COMPLETED'],
  QUARANTINED: [],
  FAILED: ['READY', 'APPLIED_TO_SYNTHETIC_DATA', 'ROLLBACK_COMPLETED'],
  ROLLBACK_COMPLETED: ['READY'],
};

export function assertValidTransition(from: MigrationState, to: MigrationState): void {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
    throw new Error(`Invalid migration state transition: ${from} -> ${to}`);
  }
}

export type FailureInjectionPoint =
  | 'BEFORE_VALIDATION'
  | 'AFTER_VALIDATION'
  | 'BEFORE_PRIVATE_WRITE'
  | 'AFTER_WRITE_BEFORE_VERIFY'
  | 'WHILE_RECORDING_STATUS'
  | 'DURING_RECONCILIATION';

export function isCanonicalRole(role: unknown): role is UserRole {
  return typeof role === 'string' && VALID_ROLES.has(role as UserRole);
}
