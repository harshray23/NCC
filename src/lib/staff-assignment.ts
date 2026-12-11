import { FieldValue } from 'firebase-admin/firestore';
import { db as adminDb } from '../firebase/admin';
import type { UserIdentity } from './auth-server';

export type StaffAssignmentStatus = 'active' | 'revoked' | 'expired';
export type StaffResponsibility = 'cadet_task_assignment';

export interface StaffAssignmentRecord {
  id: string;
  staffUid: string;
  battalionId: string;
  institutionIds: string[];
  responsibilities: StaffResponsibility[];
  status: StaffAssignmentStatus;
  validFrom: string;
  validUntil?: string;
  createdByUid: string;
  createdAt: unknown;
  revokedByUid?: string;
  revokedAt?: unknown;
}

let injectedDb: any = null;
export function setStaffAssignmentDbForTest(db: any): void {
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

export async function createStaffAssignment(
  caller: UserIdentity,
  input: {
    staffUid: string;
    institutionIds: string[];
    responsibilities: StaffResponsibility[];
    validFrom: string;
    validUntil?: string;
  }
): Promise<{ assignmentId: string }> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer') {
    throw new Error('FORBIDDEN: Only CO or Adam Officer may create StaffAssignments.');
  }
  const staffUid = input.staffUid?.trim();
  if (!staffUid) throw new Error('INVALID_INPUT: staffUid is required.');
  if (!Array.isArray(input.responsibilities) || !input.responsibilities.every((r) => r === 'cadet_task_assignment')) {
    throw new Error('INVALID_INPUT: Only cadet_task_assignment responsibility is permitted.');
  }

  const db = getDb();
  const staffSnap = await db.collection('users').doc(staffUid).get();
  if (!staffSnap.exists) throw new Error('NOT_FOUND: Target staff user not found.');
  const staffUser = staffSnap.data() as Record<string, unknown>;
  if (staffUser.role !== 'staff' || staffUser.battalionId !== caller.battalionId) {
    throw new Error('SCOPE_DENIED: Target user must be active staff in caller battalion.');
  }

  const now = FieldValue.serverTimestamp();
  const ref = db.collection('staffAssignments').doc();
  const record: StaffAssignmentRecord = {
    id: ref.id,
    staffUid,
    battalionId: caller.battalionId,
    institutionIds: Array.from(new Set(input.institutionIds.map((i) => i.trim()).filter(Boolean))),
    responsibilities: Array.from(new Set(input.responsibilities)),
    status: 'active',
    validFrom: input.validFrom,
    ...(input.validUntil ? { validUntil: input.validUntil } : {}),
    createdByUid: caller.uid,
    createdAt: now,
  };

  await ref.set(record);
  await db.collection('auditLogs').add({
    actorUid: caller.uid,
    action: 'STAFF_ASSIGNMENT_CREATED',
    targetId: ref.id,
    details: { staffUid, battalionId: caller.battalionId },
    timestamp: now,
  });
  return { assignmentId: ref.id };
}

export async function revokeStaffAssignment(
  caller: UserIdentity,
  input: { assignmentId: string; reason: string }
): Promise<void> {
  if (caller.role !== 'co' && caller.role !== 'adjutant_officer') {
    throw new Error('FORBIDDEN: Only CO or Adam Officer may revoke StaffAssignments.');
  }
  if (!input.reason?.trim()) throw new Error('INVALID_INPUT: Revocation reason is required.');

  const db = getDb();
  const ref = db.collection('staffAssignments').doc(input.assignmentId);
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND: StaffAssignment not found.');
    const rec = snap.data() as StaffAssignmentRecord;
    if (rec.battalionId !== caller.battalionId) {
      throw new Error('CROSS_BATTALION_DENIED: Battalion mismatch.');
    }
    if (rec.status !== 'active') {
      throw new Error('INVALID_STATE: Only active assignments can be revoked.');
    }
    const now = FieldValue.serverTimestamp();
    tx.update(ref, {
      status: 'revoked',
      revokedByUid: caller.uid,
      revokedAt: now,
    });
  });

  await db.collection('auditLogs').add({
    actorUid: caller.uid,
    action: 'STAFF_ASSIGNMENT_REVOKED',
    targetId: input.assignmentId,
    details: { battalionId: caller.battalionId, reason: input.reason.trim() },
    timestamp: FieldValue.serverTimestamp(),
  });
}

export async function assignTaskWithPolicy(
  caller: UserIdentity,
  input: { targetUid: string; title: string; assignmentId?: string }
): Promise<{ taskId: string }> {
  const db = getDb();
  const targetSnap = await db.collection('users').doc(input.targetUid).get();
  if (!targetSnap.exists) throw new Error('NOT_FOUND: Target user not found.');
  const target = targetSnap.data() as Record<string, unknown>;
  if (target.battalionId !== caller.battalionId) {
    throw new Error('CROSS_BATTALION_DENIED: Target user is outside caller battalion.');
  }

  if (caller.role === 'sm') {
    // P-01: SM may independently assign tasks to Staff or ANO/CTO across the battalion
    if (target.role !== 'staff' && target.role !== 'ano_cto') {
      throw new Error('FORBIDDEN: SM may only assign tasks to Staff or ANO/CTO.');
    }
  } else if (caller.role === 'staff') {
    // P-02: Staff may assign tasks to Cadets only with an active StaffAssignment
    if (target.role !== 'cadet') {
      throw new Error('FORBIDDEN: Staff may only assign tasks to Cadets.');
    }
    if (!input.assignmentId) {
      throw new Error('FORBIDDEN: Active StaffAssignment ID is required.');
    }
    const assignSnap = await db.collection('staffAssignments').doc(input.assignmentId).get();
    if (!assignSnap.exists) throw new Error('FORBIDDEN: StaffAssignment not found.');
    const assign = assignSnap.data() as StaffAssignmentRecord;
    const nowIso = new Date().toISOString();
    const targetInst = typeof target.institutionId === 'string' ? target.institutionId : '';

    if (
      assign.staffUid !== caller.uid ||
      assign.battalionId !== caller.battalionId ||
      assign.status !== 'active' ||
      !assign.responsibilities.includes('cadet_task_assignment') ||
      assign.validFrom > nowIso ||
      (assign.validUntil && assign.validUntil < nowIso) ||
      assign.institutionIds.length === 0 ||
      !targetInst ||
      !assign.institutionIds.includes(targetInst)
    ) {
      throw new Error('FORBIDDEN: StaffAssignment is invalid, expired, revoked, or lacks target institution.');
    }
  } else if (caller.role !== 'co' && caller.role !== 'adjutant_officer') {
    throw new Error('FORBIDDEN: Role cannot assign tasks.');
  }

  const now = FieldValue.serverTimestamp();
  const taskRef = db.collection('tasks').doc();
  await taskRef.set({
    id: taskRef.id,
    battalionId: caller.battalionId,
    title: input.title.trim(),
    issuerUid: caller.uid,
    assigneeUid: input.targetUid,
    status: 'assigned',
    createdAt: now,
  });
  return { taskId: taskRef.id };
}
