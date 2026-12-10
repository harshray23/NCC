import { getGuardianLinkedChildrenData, setGuardianServiceDbForTest } from '../src/lib/guardian-service';
import { setTestSessionCookie, type UserIdentity } from '../src/lib/auth-server';
import { setAdminAuth, setAdminDb } from '../src/firebase/admin';
import { fetchGuardianDashboardData } from '../src/app/guardian/actions';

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

function createDashboardMockDb() {
  const store = new Map<string, Record<string, any>>();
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
    institutionId: 'inst-1',
  });
  store.set('users/guard-multi', {
    id: 'guard-multi',
    role: 'guardian',
    battalionId: 'bat-1',
  });
  store.set('guardianLinks/link-1', {
    id: 'link-1',
    guardianUid: 'guard-multi',
    cadetUid: 'cadet-1',
    battalionId: 'bat-1',
    institutionId: 'inst-1',
    status: 'approved',
  });
  store.set('guardianLinks/link-2', {
    id: 'link-2',
    guardianUid: 'guard-multi',
    cadetUid: 'cadet-2',
    battalionId: 'bat-1',
    institutionId: 'inst-1',
    status: 'approved',
  });
  store.set('guardianLinks/link-revoked', {
    id: 'link-revoked',
    guardianUid: 'guard-revoked',
    cadetUid: 'cadet-1',
    battalionId: 'bat-1',
    institutionId: 'inst-1',
    status: 'revoked',
  });

  const makeQuery = (col: string, filters: Array<[string, any]> = []) => ({
    where: (field: string, _op: string, val: any) => makeQuery(col, [...filters, [field, val]]),
    get: async () => {
      const docs: any[] = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(`${col}/`)) continue;
        if (filters.every(([f, val]) => v[f] === val)) {
          docs.push({ id: k.split('/')[1], data: () => structuredClone(v) });
        }
      }
      return { docs };
    },
  });

  return {
    collection: (col: string) => ({
      doc: (id: string) => ({
        get: async () => ({ exists: store.has(`${col}/${id}`), data: () => store.get(`${col}/${id}`) }),
      }),
      where: (field: string, op: string, val: any) => makeQuery(col, [[field, val]]),
    }),
  };
}

async function main() {
  console.log('=================================================================');
  console.log('   PHASE 2C.10 — GUARDIAN DASHBOARD FOUNDATION TEST SUITE');
  console.log('=================================================================');

  const mockDb = createDashboardMockDb();
  setGuardianServiceDbForTest(mockDb);
  setAdminDb(mockDb);

  await test('1.1: Non-guardian role is denied', async () => {
    const cadet: UserIdentity = { uid: 'cadet-1', email: 'c@test.invalid', role: 'cadet', battalionId: 'bat-1', institutionId: 'inst-1' };
    let threw = false;
    try {
      await getGuardianLinkedChildrenData(cadet);
    } catch {
      threw = true;
    }
    assert(threw, 'Cadet must be denied');
  });

  await test('1.2: Guardian with no approved links receives empty list', async () => {
    const gNone: UserIdentity = { uid: 'guard-none', email: 'g0@test.invalid', role: 'guardian', battalionId: 'bat-1' };
    const res = await getGuardianLinkedChildrenData(gNone);
    assert(res.length === 0, 'Must return empty array');
  });

  await test('1.3: Guardian with multiple approved links receives all linked children with safe DTO', async () => {
    const gMulti: UserIdentity = { uid: 'guard-multi', email: 'gm@test.invalid', role: 'guardian', battalionId: 'bat-1' };
    const res = await getGuardianLinkedChildrenData(gMulti);
    assert(res.length === 2, `Expected 2 children, got ${res.length}`);
    assert(!('aadharNumber' in res[0]) && !('phone' in res[0]), 'DTO must exclude Aadhaar and phone');
  });

  await test('1.4: Guardian with only revoked link receives empty list', async () => {
    const gRev: UserIdentity = { uid: 'guard-revoked', email: 'gr@test.invalid', role: 'guardian', battalionId: 'bat-1' };
    const res = await getGuardianLinkedChildrenData(gRev);
    assert(res.length === 0, 'Revoked link must return empty array');
  });

  await test('2.1: Public Server Action fetchGuardianDashboardData() denies unauthenticated & non-guardian callers', async () => {
    const sessions: Record<string, any> = {
      'sess-cadet': { uid: 'cadet-1', email: 'c@test.invalid', role: 'cadet', battalionId: 'bat-1', institutionId: 'inst-1' },
      'sess-co': { uid: 'co-1', email: 'co@test.invalid', role: 'co', battalionId: 'bat-1' },
      'sess-adam': { uid: 'adam-1', email: 'ad@test.invalid', role: 'adjutant_officer', battalionId: 'bat-1' },
      'sess-staff': { uid: 'staff-1', email: 'st@test.invalid', role: 'staff', battalionId: 'bat-1' },
      'sess-ano': { uid: 'ano-1', email: 'an@test.invalid', role: 'ano_cto', battalionId: 'bat-1', institutionId: 'inst-1' },
      'sess-guard': { uid: 'guard-multi', email: 'gm@test.invalid', role: 'guardian', battalionId: 'bat-1' },
    };
    setAdminAuth({
      verifySessionCookie: async (cookie: string) => {
        const s = sessions[cookie];
        if (!s) throw new Error('INVALID_SESSION');
        return s;
      },
      getUser: async (uid: string) => {
        const s = Object.values(sessions).find((x) => x.uid === uid);
        return { uid, email: s?.email, disabled: false, customClaims: s };
      },
    });

    // Unauthenticated / invalid session
    setTestSessionCookie('invalid-session-token');
    const unauth = await fetchGuardianDashboardData();
    assert(unauth.status === 'unauthorized' && unauth.children.length === 0, 'Unauthenticated must be denied');

    // Non-guardian roles
    for (const key of ['sess-cadet', 'sess-co', 'sess-adam', 'sess-staff', 'sess-ano']) {
      setTestSessionCookie(key);
      const r = await fetchGuardianDashboardData();
      assert(r.status === 'unauthorized' && r.children.length === 0, `${key} must be denied`);
    }

    // Valid guardian
    setTestSessionCookie('sess-guard');
    const ok = await fetchGuardianDashboardData();
    assert(ok.status === 'ok' && ok.children.length === 2, `Valid guardian must receive 2 approved children (got ${JSON.stringify(ok)})`);

    // Firestore failure
    setGuardianServiceDbForTest({
      collection: () => ({
        where: () => ({
          where: () => ({
            get: async () => {
              throw new Error('FIRESTORE_UNAVAILABLE');
            },
          }),
        }),
      }),
    });
    const errRes = await fetchGuardianDashboardData();
    assert(errRes.status === 'error' && errRes.children.length === 0, 'Firestore error must return safe error state');
  });

  console.log('=================================================================');
  console.log(`   GUARDIAN DASHBOARD SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');
  if (failed > 0) process.exit(1);
}

main();
