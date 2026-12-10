import type { UserIdentity } from '../src/lib/auth-server';
import {
  escalateGuardianLink,
  getGuardianLinkedChildrenData,
  revokeGuardianLink,
  reviewGuardianException,
  setGuardianServiceDbForTest,
  submitGuardianLinkRequest,
  verifyGuardianLink,
} from '../src/lib/guardian-service';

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

// Lightweight in-memory Admin Firestore mock
function createMockDb() {
  const store = new Map<string, Record<string, any>>();
  let seq = 0;

  store.set('users/cadet-1', {
    id: 'cadet-1',
    displayName: 'Cdt. Aarav',
    regimentalNumber: 'WB/26/SD/001',
    role: 'cadet',
    rank: 'CDT',
    year: 2,
    dept: 'CSE',
    battalionId: 'bat-1',
    institutionId: 'inst-1',
    aadharNumber: '000011112222',
    phone: '9000000001',
  });
  store.set('users/cadet-2', {
    id: 'cadet-2',
    displayName: 'Cdt. Priya',
    regimentalNumber: 'WB/26/SW/002',
    role: 'cadet',
    rank: 'CPL',
    battalionId: 'bat-1',
    institutionId: 'inst-2',
  });

  const makeDocRef = (col: string, id: string) => ({
    id,
    get: async () => ({
      exists: store.has(`${col}/${id}`),
      id,
      data: () => store.get(`${col}/${id}`),
    }),
    set: async (data: Record<string, any>) => {
      store.set(`${col}/${id}`, structuredClone(data));
    },
    update: async (patch: Record<string, any>) => {
      const cur = store.get(`${col}/${id}`) || {};
      store.set(`${col}/${id}`, { ...cur, ...structuredClone(patch) });
    },
  });

  const makeQuery = (col: string, filters: Array<[string, any]> = []) => ({
    where: (field: string, _op: string, val: any) => makeQuery(col, [...filters, [field, val]]),
    get: async () => {
      const docs: any[] = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(`${col}/`)) continue;
        if (filters.every(([f, val]) => v[f] === val)) {
          const id = k.split('/')[1];
          docs.push({ id, data: () => structuredClone(v) });
        }
      }
      return { docs };
    },
  });

  const db = {
    collection: (col: string) => ({
      doc: (id?: string) => makeDocRef(col, id || `link-${++seq}`),
      where: (field: string, op: string, val: any) => makeQuery(col, [[field, val]]),
      add: async (data: Record<string, any>) => {
        const id = `audit-${++seq}`;
        store.set(`${col}/${id}`, structuredClone(data));
        return { id };
      },
    }),
    runTransaction: async (fn: (tx: any) => Promise<void>) => {
      const tx = {
        get: (ref: any) => ref.get(),
        update: (ref: any, patch: any) => ref.update(patch),
      };
      await fn(tx);
    },
  };

  return { db, store };
}

const guardian1: UserIdentity = { uid: 'guard-1', email: 'g1@test.invalid', role: 'guardian', battalionId: 'bat-1' };
const guardian2: UserIdentity = { uid: 'guard-2', email: 'g2@test.invalid', role: 'guardian', battalionId: 'bat-1' };
const ano1: UserIdentity = { uid: 'ano-1', email: 'a1@test.invalid', role: 'ano_cto', battalionId: 'bat-1', institutionId: 'inst-1' };
const ano2: UserIdentity = { uid: 'ano-2', email: 'a2@test.invalid', role: 'ano_cto', battalionId: 'bat-1', institutionId: 'inst-2' };
const staff1: UserIdentity = { uid: 'staff-1', email: 's1@test.invalid', role: 'staff', battalionId: 'bat-1' };
const co1: UserIdentity = { uid: 'co-1', email: 'co1@test.invalid', role: 'co', battalionId: 'bat-1' };
const adam1: UserIdentity = { uid: 'adam-1', email: 'ad1@test.invalid', role: 'adjutant_officer', battalionId: 'bat-1' };
const sm1: UserIdentity = { uid: 'sm-1', email: 'sm1@test.invalid', role: 'sm', battalionId: 'bat-1' };
const cadet1: UserIdentity = { uid: 'cadet-1', email: 'c1@test.invalid', role: 'cadet', battalionId: 'bat-1', institutionId: 'inst-1' };

async function main() {
  console.log('=================================================================');
  console.log('   PHASE 2C.9B — VERIFIED GUARDIAN RELATIONSHIP TEST SUITE');
  console.log('=================================================================');

  const { db } = createMockDb();
  setGuardianServiceDbForTest(db);

  let linkId = '';

  await test('1.1: Guardian submits valid request; pending grants zero child access', async () => {
    const res = await submitGuardianLinkRequest(guardian1, { cadetUid: 'cadet-1', relationshipType: 'parent' });
    linkId = res.linkId;
    assert(res.status === 'pending', 'Must start as pending');
    const children = await getGuardianLinkedChildrenData(guardian1);
    assert(children.length === 0, 'Pending relationship must grant zero child access');
  });

  await test('1.2: Duplicate pending/active relationship is denied', async () => {
    await assertThrows(
      () => submitGuardianLinkRequest(guardian1, { cadetUid: 'cadet-1', relationshipType: 'parent' }),
      'DUPLICATE_LINK'
    );
  });

  await test('1.3: Non-guardian cannot submit request; guardian/cadet cannot approve', async () => {
    await assertThrows(() => submitGuardianLinkRequest(cadet1, { cadetUid: 'cadet-1', relationshipType: 'parent' }), 'FORBIDDEN');
    await assertThrows(() => verifyGuardianLink(guardian1, { linkId, decision: 'approved', reason: 'self' }), 'FORBIDDEN');
    await assertThrows(() => verifyGuardianLink(cadet1, { linkId, decision: 'approved', reason: 'self' }), 'FORBIDDEN');
  });

  await test('1.4: Cross-institution ANO/CTO cannot verify; assigned ANO/CTO approves and returns safe DTO', async () => {
    await assertThrows(() => verifyGuardianLink(ano2, { linkId, decision: 'approved', reason: 'wrong inst' }), 'CROSS_INSTITUTION_DENIED');
    await verifyGuardianLink(ano1, { linkId, decision: 'approved', reason: 'Verified against college register' });

    const children = await getGuardianLinkedChildrenData(guardian1);
    assert(children.length === 1 && children[0].cadetUid === 'cadet-1', 'Approved link must return linked child DTO');
    assert(!('aadharNumber' in children[0]) && !('phone' in children[0]), 'DTO must exclude Aadhaar and private phone');
  });

  await test('1.5: Revocation immediately denies subsequent child data retrieval', async () => {
    await revokeGuardianLink(co1, { linkId, reason: 'Guardian requested unlink / verified by CO' });
    const children = await getGuardianLinkedChildrenData(guardian1);
    assert(children.length === 0, 'Revoked relationship must immediately deny child access');
  });

  await test('1.6: Escalation & exception review — Staff/CO allowed, Adam Officer & SM denied', async () => {
    const res = await submitGuardianLinkRequest(guardian2, { cadetUid: 'cadet-1', relationshipType: 'legal_guardian' });
    await escalateGuardianLink(ano1, { linkId: res.linkId, reason: 'Name mismatch on register' });

    await assertThrows(() => reviewGuardianException(adam1, { linkId: res.linkId, decision: 'approved', reason: 'override' }), 'FORBIDDEN');
    await assertThrows(() => reviewGuardianException(sm1, { linkId: res.linkId, decision: 'approved', reason: 'override' }), 'FORBIDDEN');

    await reviewGuardianException(staff1, { linkId: res.linkId, decision: 'approved', reason: 'Verified by Battalion Staff' });
    const children = await getGuardianLinkedChildrenData(guardian2);
    assert(children.length === 1 && children[0].cadetUid === 'cadet-1', 'Exception-approved link must grant access');
  });

  await test('1.7: Adversarial — forged cadetUid, missing reasons, terminal state immutability, and cross-guardian isolation', async () => {
    await assertThrows(() => submitGuardianLinkRequest(guardian1, { cadetUid: 'nonexistent-cadet', relationshipType: 'parent' }), 'NOT_FOUND');
    await assertThrows(() => verifyGuardianLink(ano1, { linkId, decision: 'approved', reason: '   ' }), 'INVALID_INPUT');
    await assertThrows(() => revokeGuardianLink(co1, { linkId, reason: '' }), 'INVALID_INPUT');
    // Terminal state: revoked link cannot be re-approved
    await assertThrows(() => verifyGuardianLink(ano1, { linkId, decision: 'approved', reason: 're-approve' }), 'INVALID_GUARDIAN_LINK_TRANSITION');
    // Cross-guardian isolation: guardian1 still sees 0 children even though guardian2 is approved for cadet-1
    const g1Children = await getGuardianLinkedChildrenData(guardian1);
    assert(g1Children.length === 0, 'guardian1 must NOT see guardian2 approved child');
  });

  console.log('=================================================================');
  console.log(`   GUARDIAN LINKS SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');
  if (failed > 0) process.exit(1);
}

main();
