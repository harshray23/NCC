import { classifyRecordFields } from './classifier';
import { assertIsolatedEmulatorEnv } from './env-guard';
import type { MigrationStore } from './engine';
import { isCanonicalRole } from './schema';
import { validateSyntheticRecord } from './validator';

export interface InventoryReport {
  mode: 'READ_ONLY_INVENTORY';
  projectId: string;
  totalUsers: number;
  byRole: Record<string, number>;
  missingOrInvalidRole: number;
  missingOrInvalidBattalionId: number;
  missingOrInvalidInstitutionId: number;
  withLegacyPrivateFields: number;
  withAadhaarField: number;
  withExistingPrivateProfile: number;
  missingPrivateProfile: number;
  conflictingProfiles: number;
  guardianCandidates: number;
  nextCursor: number | null;
}

export async function runPrivacyInventory(
  store: Pick<MigrationStore, 'listUsers' | 'getPrivateProfile'>,
  opts: {
    inventoryMode: boolean;
    syntheticFlag: boolean;
    projectId: string;
    emulatorHost: string;
    pageSize?: number;
    cursor?: number;
  }
): Promise<InventoryReport> {
  if (!opts.inventoryMode) {
    throw new Error('INVENTORY_REJECTED: Explicit inventoryMode=true is required.');
  }

  const env = await assertIsolatedEmulatorEnv({
    syntheticFlag: opts.syntheticFlag,
    projectId: opts.projectId,
    emulatorHost: opts.emulatorHost,
  });

  const allUsers = await store.listUsers();
  const start = Math.max(0, opts.cursor ?? 0);
  const pageSize = Math.max(1, opts.pageSize ?? allUsers.length);
  const page = allUsers.slice(start, start + pageSize);
  const nextCursor = start + page.length < allUsers.length ? start + page.length : null;

  const byRole: Record<string, number> = {};
  let missingOrInvalidRole = 0;
  let missingOrInvalidBattalionId = 0;
  let missingOrInvalidInstitutionId = 0;
  let withLegacyPrivateFields = 0;
  let withAadhaarField = 0;
  let withExistingPrivateProfile = 0;
  let missingPrivateProfile = 0;
  let conflictingProfiles = 0;
  let guardianCandidates = 0;

  for (const { docId, data } of page) {
    const roleStr = typeof data.role === 'string' && data.role.trim() ? data.role.trim() : 'MISSING';
    byRole[roleStr] = (byRole[roleStr] ?? 0) + 1;

    if (!isCanonicalRole(data.role)) {
      missingOrInvalidRole++;
    }
    if (data.role === 'guardian' || (typeof data.guardianName === 'string' && data.guardianName.trim())) {
      guardianCandidates++;
    }

    const existingPP = await store.getPrivateProfile(docId);
    if (existingPP) {
      withExistingPrivateProfile++;
    } else {
      missingPrivateProfile++;
    }

    const classified = classifyRecordFields(data);
    if (classified.privateFields.length > 0) withLegacyPrivateFields++;
    if (classified.hasAadhaar) withAadhaarField++;

    const val = validateSyntheticRecord(docId, data, existingPP);
    if (val.quarantineReasons.includes('MISSING_OR_EMPTY_BATTALION_ID')) {
      missingOrInvalidBattalionId++;
    }
    if (val.quarantineReasons.includes('MISSING_OR_EMPTY_INSTITUTION_ID')) {
      missingOrInvalidInstitutionId++;
    }
    if (val.conflictingPrivateProfile) {
      conflictingProfiles++;
    }
  }

  return {
    mode: 'READ_ONLY_INVENTORY',
    projectId: env.projectId,
    totalUsers: page.length,
    byRole,
    missingOrInvalidRole,
    missingOrInvalidBattalionId,
    missingOrInvalidInstitutionId,
    withLegacyPrivateFields,
    withAadhaarField,
    withExistingPrivateProfile,
    missingPrivateProfile,
    conflictingProfiles,
    guardianCandidates,
    nextCursor,
  };
}
