import { FieldValue } from 'firebase-admin/firestore';
import { db as adminDb } from '../firebase/admin';
import type { UserIdentity } from './auth-server';
import {
  assertGuardianLinkTransition,
  type GuardianLinkRecord,
  type GuardianRelationshipType,
  type PermittedGuardianChildDTO,
} from './guardian-link';

const ACTIVE_OR_PENDING = new Set(['pending', 'approved', 'exception_review']);

let injectedDb: any = null;
export function setGuardianServiceDbForTest(db: any): void {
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

async function recordGuardianAudit(
  db: any,
  actorUid: string,
  action: string,
  targetId: string,
  details: Record<string, unknown>
): Promise<void> {
  await db.collection('auditLogs').add({
    actorUid,
    action,
    targetId,
    details,
    timestamp: FieldValue.serverTimestamp(),
  });
}

export async function submitGuardianLinkRequest(
  caller: UserIdentity,
  input: { cadetUid: string; relationshipType: GuardianRelationshipType }
): Promise<{ linkId: string; status: 'pending' }> {
  if (caller.role !== 'guardian') {
    throw new Error('FORBIDDEN: Only guardian accounts may submit relationship requests.');
  }
  const cadetUid = input.cadetUid?.trim();
  if (!cadetUid) {
    throw new Error('INVALID_INPUT: cadetUid is required.');
  }

  const db = getDb();
  const cadetSnap = await db.collection('users').doc(cadetUid).get();
  if (!cadetSnap.exists) {
    throw new Error('NOT_FOUND: Requested cadet record not found.');
  }
  const cadet = cadetSnap.data() as Record<string, unknown>;
  if (cadet.role !== 'cadet') {
    throw new Error('INVALID_TARGET: Target user is not a cadet.');
  }
  const battalionId = typeof cadet.battalionId === 'string' ? cadet.battalionId.trim() : '';
  const institutionId = typeof cadet.institutionId === 'string' ? cadet.institutionId.trim() : '';
  if (!battalionId || !institutionId) {
    throw new Error('UNSCOPED_CADET: Cadet lacks verified battalionId/institutionId.');
  }
  if (caller.battalionId !== battalionId) {
    throw new Error('CROSS_BATTALION_DENIED: Guardian and cadet battalion mismatch.');
  }

  const existing = await db
    .collection('guardianLinks')
    .where('guardianUid', '==', caller.uid)
    .where('cadetUid', '==', cadetUid)
    .get();

  const hasActiveOrPending = existing.docs.some((d: any) =>
    ACTIVE_OR_PENDING.has(String((d.data() as any).status))
  );
  if (hasActiveOrPending) {
    await recordGuardianAudit(db, caller.uid, 'GUARDIAN_LINK_DUPLICATE_ATTEMPT', cadetUid, { battalionId, institutionId });
    throw new Error('DUPLICATE_LINK: Active or pending guardian relationship already exists.');
  }

  const now = FieldValue.serverTimestamp();
  const docRef = db.collection('guardianLinks').doc();
  const record: GuardianLinkRecord = {
    id: docRef.id,
    guardianUid: caller.uid,
    cadetUid,
    battalionId,
    institutionId,
    relationshipType: input.relationshipType,
    status: 'pending',
    requestedAt: now,
    requestedByUid: caller.uid,
    isException: false,
    createdAt: now,
    updatedAt: now,
  };

  await docRef.set(record);
  await recordGuardianAudit(db, caller.uid, 'GUARDIAN_LINK_REQUESTED', docRef.id, { battalionId, institutionId });
  return { linkId: docRef.id, status: 'pending' };
}

export async function verifyGuardianLink(
  caller: UserIdentity,
  input: { linkId: string; decision: 'approved' | 'rejected'; reason: string }
): Promise<void> {
  if (caller.role !== 'ano_cto') {
    await recordGuardianAudit(getDb(), caller.uid, 'GUARDIAN_LINK_UNAUTHORIZED_APPROVAL', input.linkId, { role: caller.role });
    throw new Error('FORBIDDEN: Only ANO/CTO may verify ordinary guardian relationships.');
  }
  const reason = input.reason?.trim();
  if (!reason) throw new Error('INVALID_INPUT: decisionReason is required.');

  const db = getDb();
  const ref = db.collection('guardianLinks').doc(input.linkId);
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND: GuardianLink not found.');
    const link = snap.data() as GuardianLinkRecord;

    if (link.battalionId !== caller.battalionId || link.institutionId !== caller.institutionId) {
      throw new Error('CROSS_INSTITUTION_DENIED: ANO/CTO scope mismatch.');
    }

    assertGuardianLinkTransition(link.status, input.decision);
    const now = FieldValue.serverTimestamp();
    tx.update(ref, {
      status: input.decision,
      verifiedByUid: caller.uid,
      verifiedAt: now,
      decisionReason: reason,
      updatedAt: now,
    });
  });

  await recordGuardianAudit(
    db,
    caller.uid,
    input.decision === 'approved' ? 'GUARDIAN_LINK_APPROVED' : 'GUARDIAN_LINK_REJECTED',
    input.linkId,
    { battalionId: caller.battalionId, institutionId: caller.institutionId, reason }
  );
}

export async function escalateGuardianLink(
  caller: UserIdentity,
  input: { linkId: string; reason: string }
): Promise<void> {
  if (caller.role !== 'ano_cto' && caller.role !== 'staff' && caller.role !== 'co') {
    throw new Error('FORBIDDEN: Role cannot escalate guardian relationships.');
  }
  const reason = input.reason?.trim();
  if (!reason) throw new Error('INVALID_INPUT: Escalation reason is required.');

  const db = getDb();
  const ref = db.collection('guardianLinks').doc(input.linkId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('NOT_FOUND: GuardianLink not found.');
  const link = snap.data() as GuardianLinkRecord;

  if (link.battalionId !== caller.battalionId) {
    throw new Error('CROSS_BATTALION_DENIED: Battalion mismatch.');
  }
  if (caller.role === 'ano_cto' && link.institutionId !== caller.institutionId) {
    throw new Error('CROSS_INSTITUTION_DENIED: Institution mismatch.');
  }

  assertGuardianLinkTransition(link.status, 'exception_review');
  await ref.update({
    status: 'exception_review',
    decisionReason: reason,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await recordGuardianAudit(db, caller.uid, 'GUARDIAN_LINK_ESCALATED', input.linkId, { battalionId: link.battalionId, reason });
}

export async function reviewGuardianException(
  caller: UserIdentity,
  input: { linkId: string; decision: 'approved' | 'rejected'; reason: string }
): Promise<void> {
  if (caller.role !== 'staff' && caller.role !== 'co') {
    throw new Error('FORBIDDEN: Only Battalion Staff or CO may review guardian exceptions.');
  }
  const reason = input.reason?.trim();
  if (!reason) throw new Error('INVALID_INPUT: Exception decision reason is required.');

  const db = getDb();
  const ref = db.collection('guardianLinks').doc(input.linkId);
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND: GuardianLink not found.');
    const link = snap.data() as GuardianLinkRecord;

    if (link.battalionId !== caller.battalionId) {
      throw new Error('CROSS_BATTALION_DENIED: Reviewer battalion mismatch.');
    }
    assertGuardianLinkTransition(link.status, input.decision);

    const now = FieldValue.serverTimestamp();
    tx.update(ref, {
      status: input.decision,
      isException: true,
      exceptionReviewedByUid: caller.uid,
      exceptionReviewedAt: now,
      decisionReason: reason,
      updatedAt: now,
    });
  });
  await recordGuardianAudit(db, caller.uid, 'GUARDIAN_LINK_EXCEPTION_REVIEWED', input.linkId, {
    decision: input.decision,
    battalionId: caller.battalionId,
    reason,
  });
}

export async function revokeGuardianLink(
  caller: UserIdentity,
  input: { linkId: string; reason: string }
): Promise<void> {
  if (caller.role !== 'ano_cto' && caller.role !== 'co' && caller.role !== 'staff') {
    throw new Error('FORBIDDEN: Role cannot revoke guardian relationships.');
  }
  const reason = input.reason?.trim();
  if (!reason) throw new Error('INVALID_INPUT: Revocation reason is required.');

  const db = getDb();
  const ref = db.collection('guardianLinks').doc(input.linkId);
  await db.runTransaction(async (tx: any) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND: GuardianLink not found.');
    const link = snap.data() as GuardianLinkRecord;

    if (link.battalionId !== caller.battalionId) {
      throw new Error('CROSS_BATTALION_DENIED: Battalion mismatch.');
    }
    if (caller.role === 'ano_cto' && link.institutionId !== caller.institutionId) {
      throw new Error('CROSS_INSTITUTION_DENIED: Institution mismatch.');
    }

    assertGuardianLinkTransition(link.status, 'revoked');
    const now = FieldValue.serverTimestamp();
    tx.update(ref, {
      status: 'revoked',
      revokedByUid: caller.uid,
      revokedAt: now,
      decisionReason: reason,
      updatedAt: now,
    });
  });
  await recordGuardianAudit(db, caller.uid, 'GUARDIAN_LINK_REVOKED', input.linkId, { battalionId: caller.battalionId, reason });
}

export async function getGuardianLinkedChildrenData(
  caller: UserIdentity
): Promise<PermittedGuardianChildDTO[]> {
  if (caller.role !== 'guardian') {
    throw new Error('FORBIDDEN: Only guardian accounts may access linked child DTOs.');
  }

  const db = getDb();
  const linksSnap = await db
    .collection('guardianLinks')
    .where('guardianUid', '==', caller.uid)
    .where('status', '==', 'approved')
    .get();

  const results: PermittedGuardianChildDTO[] = [];
  for (const doc of linksSnap.docs) {
    const link = doc.data() as GuardianLinkRecord;
    if (link.status !== 'approved' || link.battalionId !== caller.battalionId) continue;

    const cadetSnap = await db.collection('users').doc(link.cadetUid).get();
    if (!cadetSnap.exists) continue;
    const cadet = cadetSnap.data() as Record<string, unknown>;
    if (cadet.role !== 'cadet' || cadet.battalionId !== link.battalionId) continue;

    results.push({
      linkId: link.id,
      cadetUid: link.cadetUid,
      displayName: String(cadet.displayName ?? ''),
      regimentalNumber: String(cadet.regimentalNumber ?? ''),
      rank: String(cadet.rank ?? 'CDT'),
      year: typeof cadet.year === 'number' ? cadet.year : undefined,
      dept: typeof cadet.dept === 'string' ? cadet.dept : undefined,
      institutionId: link.institutionId,
      battalionId: link.battalionId,
    });
  }

  return results;
}
