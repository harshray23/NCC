import { OPERATIONAL_FIELDS, PRIVATE_FIELDS } from './schema';

export interface TransformedTargets {
  operationalTarget: Record<string, unknown>;
  privateTarget: Record<string, unknown>;
  privateProfileAction: 'CREATE' | 'UNCHANGED';
}

export function transformEligibleRecord(
  docId: string,
  data: Record<string, unknown>,
  serverTimestampToken: unknown,
  existingPrivateProfile?: Record<string, unknown>
): TransformedTargets {
  const operationalTarget: Record<string, unknown> = {};
  for (const key of OPERATIONAL_FIELDS) {
    if (data[key] !== undefined) {
      operationalTarget[key] = data[key];
    }
  }
  operationalTarget.id = docId;

  const privateTarget: Record<string, unknown> = {
    id: docId,
    battalionId: String(data.battalionId).trim(),
    updatedAt: serverTimestampToken,
  };

  for (const key of PRIVATE_FIELDS) {
    const val = data[key];
    if (typeof val === 'string' && val.trim()) {
      privateTarget[key] = val.trim();
    }
  }

  // Check if existing private profile is already identical (excluding updatedAt)
  let isIdentical = Boolean(existingPrivateProfile);
  if (existingPrivateProfile) {
    if (existingPrivateProfile.id !== privateTarget.id) isIdentical = false;
    if (existingPrivateProfile.battalionId !== privateTarget.battalionId) isIdentical = false;
    for (const key of PRIVATE_FIELDS) {
      const targetVal = privateTarget[key];
      const existingVal = existingPrivateProfile[key];
      if ((targetVal ?? undefined) !== (existingVal ?? undefined)) {
        isIdentical = false;
      }
    }
  }

  return {
    operationalTarget,
    privateTarget,
    privateProfileAction: isIdentical ? 'UNCHANGED' : 'CREATE',
  };
}
