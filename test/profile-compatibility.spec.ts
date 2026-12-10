import { resolveCadetPrivateProfileWithLegacyFallback } from '../src/lib/profile-compatibility';

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`[FAIL] ${name}\n       ${err?.message || err}`);
    failed++;
  }
}

test('1.4: Empty field in existing privateProfile does NOT fall back to legacy /users', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: { id: 'cadet-1', battalionId: 'b1', phone: '' },
    legacyUserDoc: { phone: '8000000000', address: 'Old Addr', guardianName: 'Old Guard' },
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Must not leak legacy fields when privateProfile exists');
  assert(!res.usedLegacyFallback, 'usedLegacyFallback must be false');
});

test('1.5: Missing legacy doc returns safe empty result and never returns email or aadharNumber', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: null,
    legacyUserDoc: { email: 'x@y.com', aadharNumber: '000011112222' } as any,
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Missing/non-private fields must return empty strings');
  assert(!('email' in res) && !('aadharNumber' in res), 'email and aadharNumber must never be returned');
});

console.log('=================================================================');
console.log('   PHASE 2C.10 — PROFILE COMPATIBILITY & PII BOUNDARY SUITE');
test('1.4: Empty field in existing privateProfile does NOT fall back to legacy /users', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: { id: 'cadet-1', battalionId: 'b1', phone: '' },
    legacyUserDoc: { phone: '8000000000', address: 'Old Addr', guardianName: 'Old Guard' },
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Must not leak legacy fields when privateProfile exists');
  assert(!res.usedLegacyFallback, 'usedLegacyFallback must be false');
});

test('1.5: Missing legacy doc returns safe empty result and never returns email or aadharNumber', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: null,
    legacyUserDoc: { email: 'x@y.com', aadharNumber: '000011112222' } as any,
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Missing/non-private fields must return empty strings');
  assert(!('email' in res) && !('aadharNumber' in res), 'email and aadharNumber must never be returned');
});

console.log('=================================================================');

test('1.1: Uses /privateProfiles/{uid} when present and sets usedLegacyFallback=false', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: { id: 'cadet-1', battalionId: 'b1', phone: '9000000001', address: 'New Addr', guardianName: 'New Guard' },
    legacyUserDoc: { phone: '8000000000', address: 'Old Addr', guardianName: 'Old Guard' },
  });
  assert(res.phone === '9000000001' && res.address === 'New Addr' && res.guardianName === 'New Guard', 'Must prefer privateProfile');
  assert(!res.usedLegacyFallback, 'usedLegacyFallback must be false');
});

test('1.2: Falls back to legacy /users/{uid} ONLY for own profile when privateProfile is absent', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: null,
    legacyUserDoc: { phone: '8000000000', address: 'Old Addr', guardianName: 'Old Guard' },
  });
  assert(res.phone === '8000000000' && res.usedLegacyFallback, 'Must use legacy fallback when privateProfile is absent');
});

test('1.3: Rejects cross-user fallback and unauthenticated calls', () => {
  let crossThrew = false;
  try {
    resolveCadetPrivateProfileWithLegacyFallback({
      authUid: 'cadet-1',
      targetUid: 'cadet-2',
      privateProfile: null,
      legacyUserDoc: { phone: '8000000000' },
    });
  } catch {
    crossThrew = true;
  }
  assert(crossThrew, 'Cross-user fallback must throw');

  let unauthThrew = false;
  try {
    resolveCadetPrivateProfileWithLegacyFallback({
      authUid: null,
      targetUid: 'cadet-1',
      privateProfile: null,
      legacyUserDoc: { phone: '8000000000' },
    });
  } catch {
    unauthThrew = true;
  }
  assert(unauthThrew, 'Unauthenticated fallback must throw');
});

test('1.4: Empty field in existing privateProfile does NOT fall back to legacy /users', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: { id: 'cadet-1', battalionId: 'b1', phone: '' },
    legacyUserDoc: { phone: '8000000000', address: 'Old Addr', guardianName: 'Old Guard' },
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Must not leak legacy fields when privateProfile exists');
  assert(!res.usedLegacyFallback, 'usedLegacyFallback must be false');
});

test('1.5: Missing legacy doc returns safe empty result and never returns email or aadharNumber', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: null,
    legacyUserDoc: { email: 'x@y.com', aadharNumber: '000011112222' } as any,
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Missing/non-private fields must return empty strings');
  assert(!('email' in res) && !('aadharNumber' in res), 'email and aadharNumber must never be returned');
});

console.log('=================================================================');
console.log(`   PROFILE COMPATIBILITY SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
test('1.4: Empty field in existing privateProfile does NOT fall back to legacy /users', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: { id: 'cadet-1', battalionId: 'b1', phone: '' },
    legacyUserDoc: { phone: '8000000000', address: 'Old Addr', guardianName: 'Old Guard' },
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Must not leak legacy fields when privateProfile exists');
  assert(!res.usedLegacyFallback, 'usedLegacyFallback must be false');
});

test('1.5: Missing legacy doc returns safe empty result and never returns email or aadharNumber', () => {
  const res = resolveCadetPrivateProfileWithLegacyFallback({
    authUid: 'cadet-1',
    targetUid: 'cadet-1',
    privateProfile: null,
    legacyUserDoc: { email: 'x@y.com', aadharNumber: '000011112222' } as any,
  });
  assert(res.phone === '' && res.address === '' && res.guardianName === '', 'Missing/non-private fields must return empty strings');
  assert(!('email' in res) && !('aadharNumber' in res), 'email and aadharNumber must never be returned');
});

console.log('=================================================================');
if (failed > 0) process.exit(1);
