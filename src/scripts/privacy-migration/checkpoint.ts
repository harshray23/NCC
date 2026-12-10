import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface MigrationCheckpoint {
  runId: string;
  projectId: string;
  emulatorHost: string;
  batchSeq: number;
  lastReconciledRecordId: string | null;
  counts: {
    discovered: number;
    eligible: number;
    quarantined: number;
    applied: number;
    verified: number;
    failed: number;
  };
  completed: boolean;
  updatedAt: string;
  integrityHash: string;
}

function computeCheckpointHash(cp: Omit<MigrationCheckpoint, 'integrityHash'>): string {
  return crypto.createHash('sha256').update(JSON.stringify(cp)).digest('hex');
}

export function createCheckpoint(
  params: Omit<MigrationCheckpoint, 'integrityHash' | 'updatedAt'>
): MigrationCheckpoint {
  if (!params.projectId.startsWith('demo-')) {
    throw new Error(`CHECKPOINT_REJECTED: Only demo-* projects are permitted (got "${params.projectId}").`);
  }
  const base: Omit<MigrationCheckpoint, 'integrityHash'> = {
    ...params,
    updatedAt: new Date().toISOString(),
  };
  return {
    ...base,
    integrityHash: computeCheckpointHash(base),
  };
}

export function verifyCheckpointIntegrity(cp: MigrationCheckpoint): boolean {
  const { integrityHash, ...rest } = cp;
  return computeCheckpointHash(rest) === integrityHash;
}

export function saveCheckpointAtomic(filePath: string, cp: MigrationCheckpoint): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cp, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function loadAndValidateCheckpoint(
  filePath: string,
  expectedEnv: { runId: string; projectId: string; emulatorHost: string }
): MigrationCheckpoint {
  const raw = fs.readFileSync(filePath, 'utf8');
  const cp = JSON.parse(raw) as MigrationCheckpoint;

  if (!verifyCheckpointIntegrity(cp)) {
    throw new Error('CHECKPOINT_CORRUPTED: Integrity hash mismatch.');
  }
  if (cp.projectId !== expectedEnv.projectId || cp.emulatorHost !== expectedEnv.emulatorHost) {
    throw new Error(
      `CHECKPOINT_ENV_MISMATCH: Checkpoint bound to ${cp.projectId}@${cp.emulatorHost}, got ${expectedEnv.projectId}@${expectedEnv.emulatorHost}.`
    );
  }
  if (cp.runId === expectedEnv.runId && cp.completed) {
    throw new Error(`CHECKPOINT_DUPLICATE_RUN: Run "${cp.runId}" is already completed.`);
  }
  return cp;
}
