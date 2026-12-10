import * as crypto from 'crypto';
import type { InMemoryMigrationStore } from './engine';

export interface CollectionBackup {
  count: number;
  checksum: string;
  documents: Array<{ docId: string; data: Record<string, unknown> }>;
}

export interface SyntheticBackupBundle {
  createdAt: string;
  sourceProjectId: string;
  users: CollectionBackup;
  privateProfiles: CollectionBackup;
}

export interface RestoreVerificationReport {
  sourceProjectId: string;
  targetProjectId: string;
  backupIntegrityValid: boolean;
  restoreMatched: boolean;
  missingIds: string[];
  extraIds: string[];
  alteredIds: string[];
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify((value as Record<string, unknown>)[k])}`).join(',')}}`;
}

export function computeCollectionChecksum(docs: Array<{ docId: string; data: Record<string, unknown> }>): string {
  const sorted = [...docs].sort((a, b) => a.docId.localeCompare(b.docId));
  return crypto.createHash('sha256').update(canonicalStringify(sorted)).digest('hex');
}

export function exportSyntheticBackup(
  source: InMemoryMigrationStore,
  sourceProjectId: string
): SyntheticBackupBundle {
  if (!sourceProjectId.startsWith('demo-')) {
    throw new Error(`BACKUP_REJECTED: Only demo-* projects are permitted (got "${sourceProjectId}").`);
  }

  const userDocs = Array.from(source.users.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([docId, data]) => ({ docId, data: structuredClone(data) }));

  const ppDocs = Array.from(source.privateProfiles.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([docId, data]) => ({ docId, data: structuredClone(data) }));

  return {
    createdAt: new Date().toISOString(),
    sourceProjectId,
    users: {
      count: userDocs.length,
      checksum: computeCollectionChecksum(userDocs),
      documents: userDocs,
    },
    privateProfiles: {
      count: ppDocs.length,
      checksum: computeCollectionChecksum(ppDocs),
      documents: ppDocs,
    },
  };
}

export function verifyBackupIntegrity(bundle: SyntheticBackupBundle): boolean {
  const usersOk =
    bundle.users.count === bundle.users.documents.length &&
    bundle.users.checksum === computeCollectionChecksum(bundle.users.documents);
  const ppOk =
    bundle.privateProfiles.count === bundle.privateProfiles.documents.length &&
    bundle.privateProfiles.checksum === computeCollectionChecksum(bundle.privateProfiles.documents);
  return usersOk && ppOk;
}

export function restoreAndVerifyBackup(
  bundle: SyntheticBackupBundle,
  target: InMemoryMigrationStore,
  targetProjectId: string
): RestoreVerificationReport {
  if (!targetProjectId.startsWith('demo-') || targetProjectId === bundle.sourceProjectId) {
    throw new Error('RESTORE_REJECTED: Target must be a separate isolated demo-* project.');
  }

  if (!verifyBackupIntegrity(bundle)) {
    throw new Error('RESTORE_REJECTED: Backup checksum verification failed.');
  }

  target.users.clear();
  target.privateProfiles.clear();
  for (const doc of bundle.users.documents) {
    target.users.set(doc.docId, structuredClone(doc.data));
  }
  for (const doc of bundle.privateProfiles.documents) {
    target.privateProfiles.set(doc.docId, structuredClone(doc.data));
  }

  return compareStoreToBackup(bundle, target, targetProjectId);
}

export function compareStoreToBackup(
  bundle: SyntheticBackupBundle,
  target: InMemoryMigrationStore,
  targetProjectId: string
): RestoreVerificationReport {
  const missingIds: string[] = [];
  const extraIds: string[] = [];
  const alteredIds: string[] = [];

  const checkCollection = (
    prefix: string,
    expectedDocs: Array<{ docId: string; data: Record<string, unknown> }>,
    actualMap: Map<string, Record<string, unknown>>
  ) => {
    const expectedMap = new Map(expectedDocs.map((d) => [d.docId, d.data]));
    for (const [id, expData] of expectedMap) {
      if (!actualMap.has(id)) {
        missingIds.push(`${prefix}/${id}`);
      } else if (canonicalStringify(expData) !== canonicalStringify(actualMap.get(id))) {
        alteredIds.push(`${prefix}/${id}`);
      }
    }
    for (const id of actualMap.keys()) {
      if (!expectedMap.has(id)) {
        extraIds.push(`${prefix}/${id}`);
      }
    }
  };

  checkCollection('users', bundle.users.documents, target.users);
  checkCollection('privateProfiles', bundle.privateProfiles.documents, target.privateProfiles);

  return {
    sourceProjectId: bundle.sourceProjectId,
    targetProjectId,
    backupIntegrityValid: verifyBackupIntegrity(bundle),
    restoreMatched: missingIds.length === 0 && extraIds.length === 0 && alteredIds.length === 0,
    missingIds,
    extraIds,
    alteredIds,
  };
}
