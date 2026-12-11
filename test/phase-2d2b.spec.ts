import {
  assignTaskWithPolicy,
  createStaffAssignment,
  revokeStaffAssignment,
  setStaffAssignmentDbForTest,
} from '../src/lib/staff-assignment';
import {
  createTrainingSession,
  setTrainingServiceDbForTest,
  transitionTrainingSession,
  upsertTrainingRecord,
} from '../src/lib/training-service';
import {
  createAttendanceSession,
  finalizeAttendanceSession,
  recordAttendanceInSession,
  setAttendanceServiceDbForTest,
} from '../src/lib/attendance-service';
import type { UserIdentity } from '../src/lib/auth-server';

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`[FAIL] ${name}\n       ${err?.message || err}`);
    failed++;
  }
}

async function assertThrows(fn: () => Promise<unknown>, substr: string) {
  try {
    await fn();
  } catch (err: any) {
    if (String(err?.message || err).includes(substr)) return;
    throw new Error(`Expected "${substr}", got "${err?.message || err}"`);
  }
  throw new Error(`Expected error "${substr}" but succeeded`);
}

function createMockDb() {
  const store = new Map<string, Record<string, any>>();
  let seq = 0;

  store.set('users/staff-1', { id: 'staff-1', role: 'staff', battalionId: 'bat-1' });
  store.set('users/ano-1', { id: 'ano-1', role: 'ano_cto', battalionId: 'bat-1', institutionId: 'inst-1' });
  store.set('users/cadet-1', { id: 'cadet-1', role: 'cadet', battalionId: 'bat-1', institutionId: 'inst-1' });
  store.set('users/cadet-2', { id: 'cadet-2', role: 'cadet', battalionId: 'bat-1', institutionId: 'inst-2' });

  const makeDocRef = (col: string, id: string) => ({
    id,
    get: async () => ({ exists: store.has(`${col}/${id}`), id, data: () => store.get(`${col}/${id}`) }),
    set: async (data: Record<string, any>) => {
      store.set(`${col}/${id}`, structuredClone(data));
    },
    update: async (patch: Record<string, any>) => {
      const cur = store.get(`${col}/${id}`) || {};
      store.set(`${col}/${id}`, { ...cur, ...structuredClone(patch) });
    },
  });

  return {
    store,
    collection: (col: string) => ({
      doc: (id?: string) => makeDocRef(col, id || `doc-${++seq}`),
      add: async (data: Record<string, any>) => {
        const id = `audit-${++seq}`;
        store.set(`${col}/${id}`, structuredClone(data));
        return { id };
      },
    }),
    runTransaction: async (fn: (tx: any) => Promise<void>) => {
      const tx = {
        get: (ref: any) => ref.get(),
        set: (ref: any, data: any) => ref.set(data),
        update: (ref: any, patch: any) => ref.update(patch),
      };
      await fn(tx);
    },
  };
}

const co1: UserIdentity = { uid: 'co-1', email: 'co@t.invalid', role: 'co', battalionId: 'bat-1' };
const sm1: UserIdentity = { uid: 'sm-1', email: 'sm@t.invalid', role: 'sm', battalionId: 'bat-1' };
const staff1: UserIdentity = { uid: 'staff-1', email: 'st@t.invalid', role: 'staff', battalionId: 'bat-1' };
const ano1: UserIdentity = { uid: 'ano-1', email: 'an@t.invalid', role: 'ano_cto', battalionId: 'bat-1', institutionId: 'inst-1' };
const cadet1: UserIdentity = { uid: 'cadet-1', email: 'c1@t.invalid', role: 'cadet', battalionId: 'bat-1', institutionId: 'inst-1' };

async function main() {
  console.log('=================================================================');
  console.log('   PHASE 2D.2B — STAFF ASSIGNMENT, TRAINING & ATTENDANCE SUITE');
  console.log('=================================================================');

  const db = createMockDb();
  setStaffAssignmentDbForTest(db);
  setTrainingServiceDbForTest(db);
  setAttendanceServiceDbForTest(db);

  await test('1.1: P-01 & P-02 — SM assigns to Staff/ANO; Staff assigns to Cadet only with active StaffAssignment', async () => {
    const smTask = await assignTaskWithPolicy(sm1, { targetUid: 'staff-1', title: 'Inspect stores' });
    assert(Boolean(smTask.taskId), 'P-01 SM -> Staff must succeed');
    await assertThrows(() => assignTaskWithPolicy(sm1, { targetUid: 'cadet-1', title: 'Drill' }), 'FORBIDDEN');

    const { assignmentId } = await createStaffAssignment(co1, {
      staffUid: 'staff-1',
      institutionIds: ['inst-1'],
      responsibilities: ['cadet_task_assignment'],
      validFrom: '2025-01-01T00:00:00.000Z',
    });

    const stTask = await assignTaskWithPolicy(staff1, { targetUid: 'cadet-1', title: 'Parade prep', assignmentId });
    assert(Boolean(stTask.taskId), 'P-02 Staff -> Cadet in inst-1 must succeed');
    await assertThrows(() => assignTaskWithPolicy(staff1, { targetUid: 'cadet-2', title: 'Other inst', assignmentId }), 'FORBIDDEN');

    await revokeStaffAssignment(co1, { assignmentId, reason: 'Rotation complete' });
    await assertThrows(() => assignTaskWithPolicy(staff1, { targetUid: 'cadet-1', title: 'After revoke', assignmentId }), 'FORBIDDEN');
  });

  await test('2.1: Training — SM scheduling denied; TrainingRecord locked after completion', async () => {
    await assertThrows(() => createTrainingSession(sm1, { institutionId: 'inst-1', title: 'Drill', instructorUid: 'ano-1', scheduledAt: '2026-01-01' }), 'FORBIDDEN');
    const { sessionId } = await createTrainingSession(ano1, { institutionId: 'inst-1', title: 'Drill', instructorUid: 'ano-1', scheduledAt: '2026-01-01' });
    await upsertTrainingRecord(ano1, { sessionId, cadetUid: 'cadet-1', assessment: 'Proficient' });
    await transitionTrainingSession(ano1, { sessionId, nextStatus: 'completed' });
    await assertThrows(() => upsertTrainingRecord(ano1, { sessionId, cadetUid: 'cadet-1', assessment: 'Tamper' }), 'SESSION_LOCKED');
  });

  await test('3.1: Attendance — Draft recording preserves recorderUid; finalization locks all child mutations', async () => {
    const { sessionId } = await createAttendanceSession(ano1, { institutionId: 'inst-1', title: 'Morning Parade', date: '2026-01-02' });
    const { recordId } = await recordAttendanceInSession(ano1, { sessionId, subjectUid: 'cadet-1', status: 'present' });
    assert(db.store.get(`attendanceRecords/${recordId}`)?.recorderUid === 'ano-1', 'recorderUid must be caller.uid');

    // Update while draft preserves original recorderUid
    await recordAttendanceInSession(co1, { sessionId, subjectUid: 'cadet-1', status: 'excused' });
    assert(db.store.get(`attendanceRecords/${recordId}`)?.recorderUid === 'ano-1', 'recorderUid must remain immutable');

    await finalizeAttendanceSession(co1, { sessionId });
    await assertThrows(() => recordAttendanceInSession(co1, { sessionId, subjectUid: 'cadet-1', status: 'absent' }), 'SESSION_FINALIZED');
    await assertThrows(() => finalizeAttendanceSession(co1, { sessionId }), 'ALREADY_FINALIZED');
    await assertThrows(() => createAttendanceSession(cadet1, { institutionId: 'inst-1', title: 'X', date: '2026-01-02' }), 'FORBIDDEN');
  });

  console.log('=================================================================');
  console.log(`   PHASE 2D.2B SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');
  if (failed > 0) process.exit(1);
}

main();
