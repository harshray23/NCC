import { classifyRecordFields } from './classifier';
import {
  assertValidTransition,
  type FailureInjectionPoint,
  type MigrationState,
} from './schema';
import { transformEligibleRecord } from './transformer';
import { validateSyntheticRecord } from './validator';

export interface MigrationStore {
  serverTimestamp(): unknown;
  listUsers(): Promise<Array<{ docId: string; data: Record<string, unknown> }>>;
  getPrivateProfile(uid: string): Promise<Record<string, unknown> | undefined>;
  setPrivateProfile(uid: string, data: Record<string, unknown>): Promise<void>;
  deletePrivateProfile(uid: string): Promise<void>;
  getMigrationStatus(uid: string): Promise<MigrationStatusDoc | undefined>;
  setMigrationStatus(uid: string, status: MigrationStatusDoc): Promise<void>;
}

export interface MigrationStatusDoc {
  recordId: string;
  state: MigrationState;
  createdPrivateProfileByRehearsal: boolean;
  preApplyHadPrivateProfile: boolean;
  failurePoint?: FailureInjectionPoint;
  failureMessage?: string;
}

export interface RecordAuditEntry {
  recordId: string;
  originalRole: string;
  validationResult: 'ELIGIBLE' | 'QUARANTINED';
  quarantineReasons: string[];
  scopeValidationResult: 'VALID' | 'MISSING_SCOPE' | 'CONFLICT';
  transformationResult: 'CREATE_PRIVATE_PROFILE' | 'UNCHANGED' | 'SKIPPED';
  aadhaarDetected: boolean;
  excludedFieldCategories: string[];
  unknownFields: string[];
  existingPrivateProfileStatus: 'MISSING' | 'IDENTICAL' | 'CONFLICTING';
  migrationState: MigrationState;
  verificationResult: 'VERIFIED' | 'UNCHANGED' | 'FAILED' | 'ROLLED_BACK' | 'NOT_APPLIED';
  failureDetails?: string;
  rollbackStatus?: 'ROLLED_BACK' | 'NO_OP' | 'NOT_APPLICABLE';
}

export interface MigrationRunOptions {
  mode: 'dry-run' | 'apply' | 'retry' | 'rollback';
  injectFailure?: {
    recordId: string;
    point: FailureInjectionPoint;
  };
}

export class InMemoryMigrationStore implements MigrationStore {
  public users = new Map<string, Record<string, unknown>>();
  public privateProfiles = new Map<string, Record<string, unknown>>();
  public migrationStatus = new Map<string, MigrationStatusDoc>();
  private tick = 0;

  serverTimestamp(): unknown {
    this.tick += 1;
    return `SERVER_TS_${this.tick}`;
  }

  async listUsers(): Promise<Array<{ docId: string; data: Record<string, unknown> }>> {
    return Array.from(this.users.entries()).map(([docId, data]) => ({
      docId,
      data: structuredClone(data),
    }));
  }

  async getPrivateProfile(uid: string): Promise<Record<string, unknown> | undefined> {
    const doc = this.privateProfiles.get(uid);
    return doc ? structuredClone(doc) : undefined;
  }

  async setPrivateProfile(uid: string, data: Record<string, unknown>): Promise<void> {
    this.privateProfiles.set(uid, structuredClone(data));
  }

  async deletePrivateProfile(uid: string): Promise<void> {
    this.privateProfiles.delete(uid);
  }

  async getMigrationStatus(uid: string): Promise<MigrationStatusDoc | undefined> {
    const doc = this.migrationStatus.get(uid);
    return doc ? structuredClone(doc) : undefined;
  }

  async setMigrationStatus(uid: string, status: MigrationStatusDoc): Promise<void> {
    this.migrationStatus.set(uid, structuredClone(status));
  }
}

function maybeInject(
  opts: MigrationRunOptions,
  recordId: string,
  point: FailureInjectionPoint
): void {
  if (opts.injectFailure && opts.injectFailure.recordId === recordId && opts.injectFailure.point === point) {
    throw new Error(`INJECTED_FAILURE:${point}:${recordId}`);
  }
}

export async function runPrivacyMigration(
  store: MigrationStore,
  opts: MigrationRunOptions
): Promise<RecordAuditEntry[]> {
  const users = await store.listUsers();
  const entries: RecordAuditEntry[] = [];

  for (const { docId, data } of users) {
    const classified = classifyRecordFields(data);
    const existingPP = await store.getPrivateProfile(docId);
    const existingStatus = await store.getMigrationStatus(docId);

    let state: MigrationState = 'DISCOVERED';

    if (opts.mode === 'rollback') {
      if (existingStatus && existingStatus.createdPrivateProfileByRehearsal && !existingStatus.preApplyHadPrivateProfile) {
        if (existingStatus.state === 'APPLIED_TO_SYNTHETIC_DATA' || existingStatus.state === 'VERIFIED' || existingStatus.state === 'FAILED') {
          await store.deletePrivateProfile(docId);
          assertValidTransition(existingStatus.state, 'ROLLBACK_COMPLETED');
          await store.setMigrationStatus(docId, {
            ...existingStatus,
            state: 'ROLLBACK_COMPLETED',
            createdPrivateProfileByRehearsal: false,
          });
        }
        entries.push({
          recordId: docId,
          originalRole: String(data.role ?? 'MISSING'),
          validationResult: 'ELIGIBLE',
          quarantineReasons: [],
          scopeValidationResult: 'VALID',
          transformationResult: 'SKIPPED',
          aadhaarDetected: classified.hasAadhaar,
          excludedFieldCategories: classified.excludedByPrivacyPolicy,
          unknownFields: classified.unknownFields,
          existingPrivateProfileStatus: existingPP ? 'IDENTICAL' : 'MISSING',
          migrationState: 'ROLLBACK_COMPLETED',
          verificationResult: 'ROLLED_BACK',
          rollbackStatus: 'ROLLED_BACK',
        });
      } else {
        entries.push({
          recordId: docId,
          originalRole: String(data.role ?? 'MISSING'),
          validationResult: existingStatus?.state === 'QUARANTINED' ? 'QUARANTINED' : 'ELIGIBLE',
          quarantineReasons: [],
          scopeValidationResult: 'VALID',
          transformationResult: 'SKIPPED',
          aadhaarDetected: classified.hasAadhaar,
          excludedFieldCategories: classified.excludedByPrivacyPolicy,
          unknownFields: classified.unknownFields,
          existingPrivateProfileStatus: existingPP ? 'IDENTICAL' : 'MISSING',
          migrationState: existingStatus?.state ?? 'ROLLBACK_COMPLETED',
          verificationResult: existingStatus?.state === 'ROLLBACK_COMPLETED' ? 'ROLLED_BACK' : 'NOT_APPLIED',
          rollbackStatus: 'NO_OP',
        });
      }
      continue;
    }

    try {
      maybeInject(opts, docId, 'BEFORE_VALIDATION');
      const validation = validateSyntheticRecord(docId, data, existingPP);
      maybeInject(opts, docId, 'AFTER_VALIDATION');

      if (!validation.eligible) {
        assertValidTransition(state, 'QUARANTINED');
        state = 'QUARANTINED';
        if (opts.mode === 'apply' || opts.mode === 'retry') {
          await store.setMigrationStatus(docId, {
            recordId: docId,
            state: 'QUARANTINED',
            createdPrivateProfileByRehearsal: false,
            preApplyHadPrivateProfile: Boolean(existingPP),
          });
        }
        entries.push({
          recordId: docId,
          originalRole: String(data.role ?? 'MISSING'),
          validationResult: 'QUARANTINED',
          quarantineReasons: validation.quarantineReasons,
          scopeValidationResult: validation.missingScope
            ? 'MISSING_SCOPE'
            : validation.conflictingPrivateProfile
              ? 'CONFLICT'
              : 'VALID',
          transformationResult: 'SKIPPED',
          aadhaarDetected: classified.hasAadhaar,
          excludedFieldCategories: classified.excludedByPrivacyPolicy,
          unknownFields: classified.unknownFields,
          existingPrivateProfileStatus: existingPP
            ? validation.conflictingPrivateProfile
              ? 'CONFLICTING'
              : 'IDENTICAL'
            : 'MISSING',
          migrationState: 'QUARANTINED',
          verificationResult: 'NOT_APPLIED',
        });
        continue;
      }

      assertValidTransition(state, 'VALIDATED');
      state = 'VALIDATED';
      assertValidTransition(state, 'READY');
      state = 'READY';

      const transformed = transformEligibleRecord(docId, data, store.serverTimestamp(), existingPP);

      if (opts.mode === 'dry-run') {
        assertValidTransition(state, 'DRY_RUN_COMPLETED');
        state = 'DRY_RUN_COMPLETED';
        entries.push({
          recordId: docId,
          originalRole: String(data.role),
          validationResult: 'ELIGIBLE',
          quarantineReasons: [],
          scopeValidationResult: 'VALID',
          transformationResult:
            transformed.privateProfileAction === 'CREATE' ? 'CREATE_PRIVATE_PROFILE' : 'UNCHANGED',
          aadhaarDetected: classified.hasAadhaar,
          excludedFieldCategories: classified.excludedByPrivacyPolicy,
          unknownFields: classified.unknownFields,
          existingPrivateProfileStatus: existingPP ? 'IDENTICAL' : 'MISSING',
          migrationState: state,
          verificationResult: 'NOT_APPLIED',
        });
        continue;
      }

      // Idempotency: if already VERIFIED and private profile is UNCHANGED, do not rewrite or churn timestamp
      if (existingStatus?.state === 'VERIFIED' && transformed.privateProfileAction === 'UNCHANGED') {
        entries.push({
          recordId: docId,
          originalRole: String(data.role),
          validationResult: 'ELIGIBLE',
          quarantineReasons: [],
          scopeValidationResult: 'VALID',
          transformationResult: 'UNCHANGED',
          aadhaarDetected: classified.hasAadhaar,
          excludedFieldCategories: classified.excludedByPrivacyPolicy,
          unknownFields: classified.unknownFields,
          existingPrivateProfileStatus: 'IDENTICAL',
          migrationState: 'VERIFIED',
          verificationResult: 'UNCHANGED',
        });
        continue;
      }

      if (opts.mode === 'retry' && existingStatus && existingStatus.state !== 'FAILED') {
        entries.push({
          recordId: docId,
          originalRole: String(data.role),
          validationResult: 'ELIGIBLE',
          quarantineReasons: [],
          scopeValidationResult: 'VALID',
          transformationResult: 'UNCHANGED',
          aadhaarDetected: classified.hasAadhaar,
          excludedFieldCategories: classified.excludedByPrivacyPolicy,
          unknownFields: classified.unknownFields,
          existingPrivateProfileStatus: existingPP ? 'IDENTICAL' : 'MISSING',
          migrationState: existingStatus.state,
          verificationResult: existingStatus.state === 'VERIFIED' ? 'UNCHANGED' : 'NOT_APPLIED',
        });
        continue;
      }

      const preApplyHadPP = existingStatus ? existingStatus.preApplyHadPrivateProfile : Boolean(existingPP);
      let createdByRehearsal = existingStatus?.createdPrivateProfileByRehearsal ?? false;

      if (transformed.privateProfileAction === 'CREATE') {
        maybeInject(opts, docId, 'BEFORE_PRIVATE_WRITE');
        await store.setPrivateProfile(docId, transformed.privateTarget);
        createdByRehearsal = !preApplyHadPP;
        assertValidTransition(state, 'APPLIED_TO_SYNTHETIC_DATA');
        state = 'APPLIED_TO_SYNTHETIC_DATA';
      }

      maybeInject(opts, docId, 'AFTER_WRITE_BEFORE_VERIFY');
      const writtenPP = await store.getPrivateProfile(docId);
      if (!writtenPP || writtenPP.id !== docId || 'aadharNumber' in writtenPP || 'email' in writtenPP) {
        throw new Error(`VERIFICATION_FAILED:${docId}`);
      }

      maybeInject(opts, docId, 'WHILE_RECORDING_STATUS');
      if (state === 'READY') {
        assertValidTransition(state, 'VERIFIED');
      } else {
        assertValidTransition(state, 'VERIFIED');
      }
      state = 'VERIFIED';

      await store.setMigrationStatus(docId, {
        recordId: docId,
        state: 'VERIFIED',
        createdPrivateProfileByRehearsal: createdByRehearsal,
        preApplyHadPrivateProfile: preApplyHadPP,
      });

      entries.push({
        recordId: docId,
        originalRole: String(data.role),
        validationResult: 'ELIGIBLE',
        quarantineReasons: [],
        scopeValidationResult: 'VALID',
        transformationResult:
          transformed.privateProfileAction === 'CREATE' ? 'CREATE_PRIVATE_PROFILE' : 'UNCHANGED',
        aadhaarDetected: classified.hasAadhaar,
        excludedFieldCategories: classified.excludedByPrivacyPolicy,
        unknownFields: classified.unknownFields,
        existingPrivateProfileStatus: existingPP ? 'IDENTICAL' : 'MISSING',
        migrationState: 'VERIFIED',
        verificationResult: transformed.privateProfileAction === 'CREATE' ? 'VERIFIED' : 'UNCHANGED',
      });
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (opts.mode === 'apply' || opts.mode === 'retry') {
        await store.setMigrationStatus(docId, {
          recordId: docId,
          state: 'FAILED',
          createdPrivateProfileByRehearsal: existingStatus?.createdPrivateProfileByRehearsal ?? false,
          preApplyHadPrivateProfile: existingStatus?.preApplyHadPrivateProfile ?? Boolean(existingPP),
          failurePoint: opts.injectFailure?.point,
          failureMessage: msg,
        });
      }
      entries.push({
        recordId: docId,
        originalRole: String(data.role ?? 'MISSING'),
        validationResult: 'ELIGIBLE',
        quarantineReasons: [],
        scopeValidationResult: 'VALID',
        transformationResult: 'SKIPPED',
        aadhaarDetected: classified.hasAadhaar,
        excludedFieldCategories: classified.excludedByPrivacyPolicy,
        unknownFields: classified.unknownFields,
        existingPrivateProfileStatus: existingPP ? 'IDENTICAL' : 'MISSING',
        migrationState: 'FAILED',
        verificationResult: 'FAILED',
        failureDetails: msg,
      });
    }
  }

  if (opts.injectFailure?.point === 'DURING_RECONCILIATION') {
    throw new Error(`INJECTED_FAILURE:DURING_RECONCILIATION:${opts.injectFailure.recordId}`);
  }

  return entries;
}
