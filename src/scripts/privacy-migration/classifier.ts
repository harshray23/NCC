import {
  EXCLUDED_PRIVACY_POLICY_FIELDS,
  OPERATIONAL_FIELDS,
  PRIVATE_FIELDS,
} from './schema';

export interface ClassificationResult {
  operationalFields: string[];
  privateFields: string[];
  excludedByPrivacyPolicy: string[];
  unknownFields: string[];
  hasAadhaar: boolean;
}

export function classifyRecordFields(data: Record<string, unknown>): ClassificationResult {
  const operationalFields: string[] = [];
  const privateFields: string[] = [];
  const excludedByPrivacyPolicy: string[] = [];
  const unknownFields: string[] = [];

  for (const key of Object.keys(data)) {
    if (OPERATIONAL_FIELDS.has(key)) {
      operationalFields.push(key);
    } else if (PRIVATE_FIELDS.has(key)) {
      privateFields.push(key);
    } else if (EXCLUDED_PRIVACY_POLICY_FIELDS.has(key)) {
      excludedByPrivacyPolicy.push(key);
    } else {
      unknownFields.push(key);
    }
  }

  return {
    operationalFields,
    privateFields,
    excludedByPrivacyPolicy,
    unknownFields,
    hasAadhaar: Object.prototype.hasOwnProperty.call(data, 'aadharNumber'),
  };
}
