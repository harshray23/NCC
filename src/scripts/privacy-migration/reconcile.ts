import type { RecordAuditEntry } from './engine';

export interface ReconciliationSummary {
  discovered: number;
  eligible: number;
  quarantined: number;
  aadhaarDetected: number;
  privateProfilesWouldCreateOrCreated: number;
  unchanged: number;
  verified: number;
  failed: number;
  rolledBack: number;
  missingScope: number;
  obsoleteRoles: number;
  malformedIdentities: number;
  conflictingProfiles: number;
  balanced: boolean;
}

export function reconcileMigrationEntries(
  entries: RecordAuditEntry[],
  mode: 'dry-run' | 'apply' | 'retry' | 'rollback'
): ReconciliationSummary {
  const discovered = entries.length;
  const quarantined = entries.filter((e) => e.validationResult === 'QUARANTINED').length;
  const eligible = entries.filter((e) => e.validationResult === 'ELIGIBLE').length;

  const aadhaarDetected = entries.filter((e) => e.aadhaarDetected).length;
  const privateProfilesWouldCreateOrCreated = entries.filter(
    (e) => e.transformationResult === 'CREATE_PRIVATE_PROFILE'
  ).length;
  const unchanged = entries.filter((e) => e.verificationResult === 'UNCHANGED').length;
  const verified = entries.filter((e) => e.verificationResult === 'VERIFIED').length;
  const failed = entries.filter((e) => e.verificationResult === 'FAILED').length;
  const rolledBack = entries.filter((e) => e.verificationResult === 'ROLLED_BACK').length;

  const missingScope = entries.filter((e) => e.scopeValidationResult === 'MISSING_SCOPE').length;
  const obsoleteRoles = entries.filter((e) =>
    e.quarantineReasons.some((r) => r.startsWith('OBSOLETE_ROLE:'))
  ).length;
  const malformedIdentities = entries.filter((e) =>
    e.quarantineReasons.some((r) => r === 'DOC_ID_INTERNAL_ID_MISMATCH' || r === 'MISSING_DISPLAY_NAME')
  ).length;
  const conflictingProfiles = entries.filter(
    (e) => e.existingPrivateProfileStatus === 'CONFLICTING'
  ).length;

  const topBalanced = discovered === eligible + quarantined;
  const eligibleBalanced =
    mode === 'dry-run'
      ? true
      : eligible === verified + unchanged + failed + rolledBack + entries.filter((e) => e.validationResult === 'ELIGIBLE' && e.verificationResult === 'NOT_APPLIED').length;

  if (!topBalanced || !eligibleBalanced) {
    throw new Error(
      `RECONCILIATION_MISMATCH: discovered=${discovered}, eligible=${eligible}, quarantined=${quarantined}`
    );
  }

  return {
    discovered,
    eligible,
    quarantined,
    aadhaarDetected,
    privateProfilesWouldCreateOrCreated,
    unchanged,
    verified,
    failed,
    rolledBack,
    missingScope,
    obsoleteRoles,
    malformedIdentities,
    conflictingProfiles,
    balanced: true,
  };
}
