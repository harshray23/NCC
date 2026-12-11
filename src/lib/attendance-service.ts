import { FieldValue } from 'firebase-admin/firestore';
import { db as adminDb } from '../firebase/admin';
import type { UserIdentity } from './auth-server';

export type AttendanceSessionStatus = 'draft' | 'finalized';
export type AttendanceValue = 'present' | 'absent' | 'excused';

export interface AttendanceSessionRecord {
  id: string;
  battalionId: string;
  institutionId: string;
  title: string;
  date: string;
  status: AttendanceSessionStatus;
  createdByUid: string;
  createdAt: unknown;
  finalizedByUid?: string;
  finalizedAt?: unknown;
}

export interface AttendanceRecordEntry {
  id: string;
  sessionId: string;
  subjectUid: string;
  recorderUid: string;
  battalionId: string;
  institutionId: string;
  status: AttendanceValue;
  recordedAt: unknown;
  updatedAt: unknown;
}

let injectedDb: any = null;
export function setAttendanceServiceDbForTest(db: any): void {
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

export async function createAttendanceSession(
  caller: UserIdentity,
  input: { institutionId: string; title: string; date: string }
): Promise<{ sessionId: string }> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer' && caller.role !== 'ano_cto') {
    throw new Error('FORBIDDEN: Role cannot create AttendanceSession.');
  }
  const instId = caller.role === 'ano_cto' ? caller.institutionId : input.institutionId?.trim();
  if (!instId) throw new Error('INVALID_INPUT: institutionId is required.');
  if (caller.role === 'ano_cto' && input.institutionId && input.institutionId !== caller.institutionId) {
    throw new Error('CROSS_INSTITUTION_DENIED: ANO/CTO bound to own institution.');
  }

  const db = getDb();
  const ref = db.collection('attendanceSessions').doc();
  await ref.set({
    id: ref.id,
    battalionId: caller.battalionId,
    institutionId: instId,
    title: input.title.trim(),
    date: input.date,
    status: 'draft',
    createdByUid: caller.uid,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { sessionId: ref.id };
}

export async function recordAttendanceInSession(
  caller: UserIdentity,
  input: { sessionId: string; subjectUid: string; status: AttendanceValue }
): Promise<{ recordId: string }> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer' && caller.role !== 'ano_cto') {
    throw new Error('FORBIDDEN: Role cannot record attendance.');
  }
  const db = getDb();
  const sessionRef = db.collection('attendanceSessions').doc(input.sessionId);
  const recordId = `${input.sessionId}_${input.subjectUid}`;
  const recRef = db.collection('attendanceRecords').doc(recordId);

  // Shared-parent transaction invariant: read parent session inside same TX
  await db.runTransaction(async (tx: any) => {
    const sSnap = await tx.get(sessionRef);
    if (!sSnap.exists) throw new Error('NOT_FOUND: AttendanceSession not found.');
    const s = sSnap.data() as AttendanceSessionRecord;
    if (s.battalionId !== caller.battalionId) throw new Error('CROSS_BATTALION_DENIED');
    if (caller.role === 'ano_cto' && s.institutionId !== caller.institutionId) {
      throw new Error('CROSS_INSTITUTION_DENIED');
    }
    if (s.status !== 'draft') {
      throw new Error('SESSION_FINALIZED: Cannot create or edit AttendanceRecord after finalization.');
    }

    const rSnap = await tx.get(recRef);
    const now = FieldValue.serverTimestamp();
    if (rSnap.exists) {
      // Preserve immutable recorderUid
      tx.update(recRef, { status: input.status, updatedAt: now });
    } else {
      tx.set(recRef, {
        id: recordId,
        sessionId: input.sessionId,
        subjectUid: input.subjectUid,
        recorderUid: caller.uid,
        battalionId: s.battalionId,
        institutionId: s.institutionId,
        status: input.status,
        recordedAt: now,
        updatedAt: now,
      });
    }
  });

  return { recordId };
}

export async function finalizeAttendanceSession(
  caller: UserIdentity,
  input: { sessionId: string }
): Promise<void> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer') {
    throw new Error('FORBIDDEN: Only CO or Adam Officer may finalize AttendanceSession.');
  }
  const db = getDb();
  const sessionRef = db.collection('attendanceSessions').doc(input.sessionId);

  await db.runTransaction(async (tx: any) => {
    const sSnap = await tx.get(sessionRef);
    if (!sSnap.exists) throw new Error('NOT_FOUND: AttendanceSession not found.');
    const s = sSnap.data() as AttendanceSessionRecord;
    if (s.battalionId !== caller.battalionId) throw new Error('CROSS_BATTALION_DENIED');
    if (s.status !== 'draft') {
      throw new Error('ALREADY_FINALIZED: AttendanceSession is already finalized.');
    }
    tx.update(sessionRef, {
      status: 'finalized',
      finalizedByUid: caller.uid,
      finalizedAt: FieldValue.serverTimestamp(),
    });
  });
}
