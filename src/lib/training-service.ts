import { FieldValue } from 'firebase-admin/firestore';
import { db as adminDb } from '../firebase/admin';
import type { UserIdentity } from './auth-server';

export type TrainingSessionStatus = 'scheduled' | 'completed' | 'archived';

export interface TrainingSessionRecord {
  id: string;
  battalionId: string;
  institutionId: string;
  title: string;
  instructorUid: string;
  scheduledAt: string;
  status: TrainingSessionStatus;
  createdByUid: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface TrainingRecordEntry {
  id: string;
  sessionId: string;
  cadetUid: string;
  battalionId: string;
  institutionId: string;
  assessment: string;
  recordedByUid: string;
  recordedAt: unknown;
  updatedAt: unknown;
}

let injectedDb: any = null;
export function setTrainingServiceDbForTest(db: any): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test hook forbidden in production');
  }
  injectedDb = db;
}
function getDb() {
  const target = injectedDb ?? adminDb;
  if (!target) throw new Error('DATABASE_UNAVAILABLE');
  return target;
}

export async function createTrainingSession(
  caller: UserIdentity,
  input: { institutionId: string; title: string; instructorUid: string; scheduledAt: string }
): Promise<{ sessionId: string }> {
  // SM training scheduling remains UNRESOLVED — denied by default
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer' && caller.role !== 'ano_cto') {
    throw new Error('FORBIDDEN: Role cannot create TrainingSession.');
  }
  const instId = caller.role === 'ano_cto' ? caller.institutionId : input.institutionId?.trim();
  if (!instId) throw new Error('INVALID_INPUT: institutionId is required.');
  if (caller.role === 'ano_cto' && input.institutionId && input.institutionId !== caller.institutionId) {
    throw new Error('CROSS_INSTITUTION_DENIED: ANO/CTO bound to own institution.');
  }

  const db = getDb();
  const now = FieldValue.serverTimestamp();
  const ref = db.collection('trainingSessions').doc();
  await ref.set({
    id: ref.id,
    battalionId: caller.battalionId,
    institutionId: instId,
    title: input.title.trim(),
    instructorUid: input.instructorUid.trim(),
    scheduledAt: input.scheduledAt,
    status: 'scheduled',
    createdByUid: caller.uid,
    createdAt: now,
    updatedAt: now,
  });
  return { sessionId: ref.id };
}

export async function transitionTrainingSession(
  caller: UserIdentity,
  input: { sessionId: string; nextStatus: 'completed' | 'archived' }
): Promise<void> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer' && caller.role !== 'ano_cto') {
    throw new Error('FORBIDDEN: Role cannot transition TrainingSession.');
  }
  const db = getDb();
  const ref = db.collection('trainingSessions').doc(input.sessionId);
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND: TrainingSession not found.');
    const s = snap.data() as TrainingSessionRecord;
    if (s.battalionId !== caller.battalionId) throw new Error('CROSS_BATTALION_DENIED');
    if (caller.role === 'ano_cto' && s.institutionId !== caller.institutionId) {
      throw new Error('CROSS_INSTITUTION_DENIED');
    }
    const valid =
      (s.status === 'scheduled' && input.nextStatus === 'completed') ||
      (s.status === 'completed' && input.nextStatus === 'archived');
    if (!valid) throw new Error(`INVALID_TRANSITION: ${s.status} -> ${input.nextStatus}`);
    tx.update(ref, { status: input.nextStatus, updatedAt: FieldValue.serverTimestamp() });
  });
}

export async function upsertTrainingRecord(
  caller: UserIdentity,
  input: { sessionId: string; cadetUid: string; assessment: string }
): Promise<{ recordId: string }> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer' && caller.role !== 'ano_cto') {
    throw new Error('FORBIDDEN: Role cannot record TrainingRecord.');
  }
  const db = getDb();
  const sessionRef = db.collection('trainingSessions').doc(input.sessionId);
  const recordId = `${input.sessionId}_${input.cadetUid}`;
  const recRef = db.collection('trainingRecords').doc(recordId);

  await db.runTransaction(async (tx: any) => {
    const sSnap = await tx.get(sessionRef);
    if (!sSnap.exists) throw new Error('NOT_FOUND: TrainingSession not found.');
    const s = sSnap.data() as TrainingSessionRecord;
    if (s.battalionId !== caller.battalionId) throw new Error('CROSS_BATTALION_DENIED');
    if (caller.role === 'ano_cto' && s.institutionId !== caller.institutionId) {
      throw new Error('CROSS_INSTITUTION_DENIED');
    }
    if (s.status !== 'scheduled') {
      throw new Error('SESSION_LOCKED: TrainingRecords cannot be edited after completion or archive.');
    }

    const rSnap = await tx.get(recRef);
    const now = FieldValue.serverTimestamp();
    if (rSnap.exists) {
      tx.update(recRef, { assessment: input.assessment.trim(), updatedAt: now });
    } else {
      tx.set(recRef, {
        id: recordId,
        sessionId: input.sessionId,
        cadetUid: input.cadetUid,
        battalionId: s.battalionId,
        institutionId: s.institutionId,
        assessment: input.assessment.trim(),
        recordedByUid: caller.uid,
        recordedAt: now,
        updatedAt: now,
      });
    }
  });

  return { recordId };
}
