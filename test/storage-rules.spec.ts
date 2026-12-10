// @ts-nocheck
/**
 * @fileoverview Genuine Firebase Storage Security Rules Test Suite
 *
 * Target: storage.rules
 * Phase: 2C.4B — Seven-Role Firebase Storage Rules Modernization (Option B: Strict Owner-Only)
 * Framework: @firebase/rules-unit-testing
 * Project ID: demo-ncc-rules-test (Local Emulator Isolated Project)
 *
 * Execution:
 * npx firebase emulators:exec --only storage --project demo-ncc-rules-test "npx tsx test/storage-rules.spec.ts"
 */

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  ref,
  uploadBytes,
  getBytes,
  deleteObject,
  listAll,
  list,
  updateMetadata
} from 'firebase/storage';
import fs from 'fs';
import path from 'path';

const PROJECT_ID = 'demo-ncc-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'storage.rules');

let testEnv: RulesTestEnvironment;

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (error: any) {
    failed++;
    console.error(`[FAIL] ${name}`);
    console.error(`       Error: ${error.message || error}`);
  }
}

async function runSuite() {
  console.log('=================================================================');
  console.log('   CANONICAL SEVEN-ROLE FIREBASE STORAGE SECURITY RULES SUITE    ');
  console.log(`   Project: ${PROJECT_ID}                                        `);
  console.log('=================================================================\n');

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    storage: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
      host: process.env.FIREBASE_STORAGE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
      port: parseInt(process.env.FIREBASE_STORAGE_EMULATOR_HOST?.split(':')[1] || '9199', 10)
    }
  });

  // Canonical seven-role Storage client helpers
  const getUnauthStorage = () => testEnv.unauthenticatedContext().storage();
  const getCOStorage = (uid = 'co-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'co', battalionId: bat }).storage();
  const getAdamOfficerStorage = (uid = 'adam-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'adjutant_officer', battalionId: bat }).storage();
  const getSMStorage = (uid = 'sm-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'sm', battalionId: bat }).storage();
  const getStaffStorage = (uid = 'staff-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'staff', battalionId: bat }).storage();
  const getANOStorage = (uid = 'ano-1', bat = 'wb-bat-01', inst = 'inst-sxc-01') =>
    testEnv.authenticatedContext(uid, { role: 'ano_cto', battalionId: bat, institutionId: inst }).storage();
  const getCadetStorage = (uid = 'cadet-1', bat = 'wb-bat-01', inst = 'inst-sxc-01') =>
    testEnv.authenticatedContext(uid, { role: 'cadet', battalionId: bat, institutionId: inst }).storage();
  const getGuardianStorage = (uid = 'guardian-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'guardian', battalionId: bat }).storage();

  // Payloads
  const emptyData = Buffer.alloc(0);
  const validPng = Buffer.alloc(1024, 0x01);
  const validJpeg = Buffer.alloc(1024, 0x02);
  const validWebp = Buffer.alloc(1024, 0x03);
  const validGif = Buffer.alloc(1024, 0x04);
  const svgData = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
  const textData = Buffer.from('console.log("malicious")', 'utf8');
  const binaryData = Buffer.from([0x4d, 0x5a, 0x90, 0x00]);
  const over5MBData = Buffer.alloc(6 * 1024 * 1024, 0x05);
  const exact5MBData = Buffer.alloc(5 * 1024 * 1024, 0x05);
  const under5MBMinus1Data = Buffer.alloc(5 * 1024 * 1024 - 1, 0x05);
  const over5MBPlus1Data = Buffer.alloc(5 * 1024 * 1024 + 1, 0x05);

  async function seedFile(filePath: string, buffer: Buffer, contentType: string) {
    await testEnv.withSecurityRulesDisabled(async (context: any) => {
      const storage = context.storage();
      await uploadBytes(ref(storage, filePath), buffer, { contentType });
    });
  }

  try {
    // =========================================================================
    // SECTION A: UNAUTHENTICATED & CANONICAL SEVEN-ROLE OWNER-ONLY MATRIX
    // =========================================================================
    console.log('--- SECTION A: Authentication & Canonical Role Owner-Only Matrix ---');

    await test('A.1: Unauthenticated requests are denied across read, upload, delete, and list', async () => {
      await seedFile('profile-photos/cadet-1', validPng, 'image/png');
      const unauth = getUnauthStorage();
      await assertFails(getBytes(ref(unauth, 'profile-photos/cadet-1')));
      await assertFails(uploadBytes(ref(unauth, 'profile-photos/cadet-1'), validPng, { contentType: 'image/png' }));
      await assertFails(deleteObject(ref(unauth, 'profile-photos/cadet-1')));
      await assertFails(listAll(ref(unauth, 'profile-photos')));
    });

    const activeCanonicalRoles = [
      { label: 'CO (co)', uid: 'co-own-1', getDb: () => getCOStorage('co-own-1', 'wb-bat-01') },
      { label: 'Adam Officer (adjutant_officer)', uid: 'adam-own-1', getDb: () => getAdamOfficerStorage('adam-own-1', 'wb-bat-01') },
      { label: 'Subedar Major (sm)', uid: 'sm-own-1', getDb: () => getSMStorage('sm-own-1', 'wb-bat-01') },
      { label: 'Staff (staff)', uid: 'staff-own-1', getDb: () => getStaffStorage('staff-own-1', 'wb-bat-01') },
      { label: 'ANO/CTO (ano_cto)', uid: 'ano-own-1', getDb: () => getANOStorage('ano-own-1', 'wb-bat-01', 'inst-sxc-01') },
      { label: 'Cadet (cadet)', uid: 'cadet-own-1', getDb: () => getCadetStorage('cadet-own-1', 'wb-bat-01', 'inst-sxc-01') }
    ];

    for (const entry of activeCanonicalRoles) {
      await test(`A.2 [${entry.label}]: Permitted own-avatar create, read, replace, and delete`, async () => {
        const storage = entry.getDb();
        const ownRef = ref(storage, `profile-photos/${entry.uid}`);
        await assertSucceeds(uploadBytes(ownRef, validPng, { contentType: 'image/png' }));
        await assertSucceeds(getBytes(ownRef));
        await assertSucceeds(uploadBytes(ownRef, validJpeg, { contentType: 'image/jpeg' }));
        await assertSucceeds(deleteObject(ownRef));
      });
    }

    await test('A.3 [Guardian]: Guardian is strictly denied for create, read, replace, delete, and list (even own UID)', async () => {
      await seedFile('profile-photos/guardian-1', validPng, 'image/png');
      const gStorage = getGuardianStorage('guardian-1', 'wb-bat-01');
      await assertFails(getBytes(ref(gStorage, 'profile-photos/guardian-1')));
      await assertFails(getBytes(ref(gStorage, 'profile-photos/cadet-1')));
      await assertFails(uploadBytes(ref(gStorage, 'profile-photos/guardian-1'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(gStorage, 'profile-photos/guardian-new'), validPng, { contentType: 'image/png' }));
      await assertFails(deleteObject(ref(gStorage, 'profile-photos/guardian-1')));
      await assertFails(deleteObject(ref(gStorage, 'profile-photos/cadet-1')));
      await assertFails(listAll(ref(gStorage, 'profile-photos')));
      await assertFails(listAll(ref(gStorage, 'profile-photos/guardian-1')));
    });

    // =========================================================================
    // SECTION B: OBSOLETE, BACKDOOR & INVALID ROLE REJECTION
    // =========================================================================
    console.log('\n--- SECTION B: Obsolete, Backdoor & Invalid Role Rejection ---');

    const rejectedRoles = [
      { label: 'Obsolete admin', uid: 'admin-legacy', claims: { role: 'admin', battalionId: 'wb-bat-01' } },
      { label: 'Obsolete manager', uid: 'mgr-legacy', claims: { role: 'manager', battalionId: 'wb-bat-01' } },
      { label: 'Backdoor owner', uid: 'owner-bad', claims: { role: 'owner', battalionId: 'wb-bat-01' } },
      { label: 'Backdoor superadmin', uid: 'sa-bad', claims: { role: 'superadmin', battalionId: 'wb-bat-01' } },
      { label: 'Invalid role', uid: 'invalid-role-1', claims: { role: 'battalion_director', battalionId: 'wb-bat-01' } },
      { label: 'Missing role claim', uid: 'no-role-1', claims: { battalionId: 'wb-bat-01' } }
    ];

    for (const r of rejectedRoles) {
      await test(`B.1 [${r.label}]: Denied own-avatar create/read/delete and cross-user read/delete`, async () => {
        await seedFile(`profile-photos/${r.uid}`, validPng, 'image/png');
        const storage = testEnv.authenticatedContext(r.uid, r.claims).storage();
        await assertFails(uploadBytes(ref(storage, `profile-photos/${r.uid}`), validPng, { contentType: 'image/png' }));
        await assertFails(getBytes(ref(storage, `profile-photos/${r.uid}`)));
        await assertFails(deleteObject(ref(storage, `profile-photos/${r.uid}`)));
        await assertFails(getBytes(ref(storage, 'profile-photos/cadet-1')));
        await assertFails(deleteObject(ref(storage, 'profile-photos/cadet-1')));
      });
    }

    // =========================================================================
    // SECTION C: SCOPE CLAIMS & STRICT OWNER-ONLY CROSS-USER ISOLATION
    // =========================================================================
    console.log('\n--- SECTION C: Scope Validation & Cross-User Isolation ---');

    await test('C.1: Missing or empty battalionId claim fails closed for all roles', async () => {
      await seedFile('profile-photos/co-no-bat', validPng, 'image/png');
      const coNoBat = testEnv.authenticatedContext('co-no-bat', { role: 'co' }).storage();
      const coEmptyBat = testEnv.authenticatedContext('co-empty-bat', { role: 'co', battalionId: '' }).storage();
      const smNoBat = testEnv.authenticatedContext('sm-no-bat', { role: 'sm' }).storage();

      await assertFails(getBytes(ref(coNoBat, 'profile-photos/co-no-bat')));
      await assertFails(uploadBytes(ref(coNoBat, 'profile-photos/co-no-bat'), validPng, { contentType: 'image/png' }));
      await assertFails(deleteObject(ref(coNoBat, 'profile-photos/co-no-bat')));
      await assertFails(uploadBytes(ref(coEmptyBat, 'profile-photos/co-empty-bat'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(smNoBat, 'profile-photos/sm-no-bat'), validPng, { contentType: 'image/png' }));
    });

    await test('C.2: Missing or empty institutionId claim fails closed for ANO/CTO and Cadet', async () => {
      await seedFile('profile-photos/ano-no-inst', validPng, 'image/png');
      const anoNoInst = testEnv.authenticatedContext('ano-no-inst', { role: 'ano_cto', battalionId: 'wb-bat-01' }).storage();
      const anoEmptyInst = testEnv.authenticatedContext('ano-empty-inst', { role: 'ano_cto', battalionId: 'wb-bat-01', institutionId: '' }).storage();
      const cadetNoInst = testEnv.authenticatedContext('cadet-no-inst', { role: 'cadet', battalionId: 'wb-bat-01' }).storage();
      const cadetEmptyInst = testEnv.authenticatedContext('cadet-empty-inst', { role: 'cadet', battalionId: 'wb-bat-01', institutionId: '' }).storage();

      await assertFails(getBytes(ref(anoNoInst, 'profile-photos/ano-no-inst')));
      await assertFails(uploadBytes(ref(anoNoInst, 'profile-photos/ano-no-inst'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(anoEmptyInst, 'profile-photos/ano-empty-inst'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(cadetNoInst, 'profile-photos/cadet-no-inst'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(cadetEmptyInst, 'profile-photos/cadet-empty-inst'), validPng, { contentType: 'image/png' }));
    });

    await test('C.3: Cross-user avatar read, upload, replacement, and deletion are denied for ALL roles (including CO & Adam Officer)', async () => {
      await seedFile('profile-photos/cadet-target', validPng, 'image/png');

      const callers = [
        getCOStorage('co-1', 'wb-bat-01'),
        getAdamOfficerStorage('adam-1', 'wb-bat-01'),
        getSMStorage('sm-1', 'wb-bat-01'),
        getStaffStorage('staff-1', 'wb-bat-01'),
        getANOStorage('ano-1', 'wb-bat-01', 'inst-sxc-01'),
        getCadetStorage('cadet-other', 'wb-bat-01', 'inst-sxc-01'),
        getGuardianStorage('guardian-1', 'wb-bat-01')
      ];

      for (const callerStorage of callers) {
        await assertFails(getBytes(ref(callerStorage, 'profile-photos/cadet-target')));
        await assertFails(uploadBytes(ref(callerStorage, 'profile-photos/cadet-target'), validJpeg, { contentType: 'image/jpeg' }));
        await assertFails(uploadBytes(ref(callerStorage, 'profile-photos/brand-new-other'), validPng, { contentType: 'image/png' }));
        await assertFails(deleteObject(ref(callerStorage, 'profile-photos/cadet-target')));
      }
    });

    // =========================================================================
    // SECTION D: OBJECT LISTING DENIAL
    // =========================================================================
    console.log('\n--- SECTION D: Object Listing Denial ---');

    await test('D.1: Listing profile-photos prefix is denied for all roles', async () => {
      await assertFails(listAll(ref(getCOStorage('co-1', 'wb-bat-01'), 'profile-photos')));
      await assertFails(listAll(ref(getAdamOfficerStorage('adam-1', 'wb-bat-01'), 'profile-photos')));
      await assertFails(listAll(ref(getCadetStorage('cadet-1', 'wb-bat-01', 'inst-sxc-01'), 'profile-photos')));
      await assertFails(list(ref(getCOStorage('co-1', 'wb-bat-01'), 'profile-photos'), { maxResults: 10 }));
    });

    await test('D.2: Listing an individual user avatar path is denied even for the owner or CO', async () => {
      const cadetStorage = getCadetStorage('cadet-1', 'wb-bat-01', 'inst-sxc-01');
      const coStorage = getCOStorage('co-1', 'wb-bat-01');
      await assertFails(listAll(ref(cadetStorage, 'profile-photos/cadet-1')));
      await assertFails(list(ref(cadetStorage, 'profile-photos/cadet-1'), { maxResults: 5 }));
      await assertFails(listAll(ref(coStorage, 'profile-photos/co-1')));
      await assertFails(listAll(ref(coStorage, 'profile-photos/cadet-1')));
    });

    // =========================================================================
    // SECTION E: FILE TYPE, SIZE BOUNDARY & CUSTOM METADATA VALIDATION
    // =========================================================================
    console.log('\n--- SECTION E: File, Size & Metadata Validation ---');

    await test('E.1: Valid JPEG, PNG, WebP, and GIF uploads succeed for authorized owner', async () => {
      const cadetStorage = getCadetStorage('cadet-mime', 'wb-bat-01', 'inst-sxc-01');
      const target = ref(cadetStorage, 'profile-photos/cadet-mime');
      await assertSucceeds(uploadBytes(target, validJpeg, { contentType: 'image/jpeg' }));
      await assertSucceeds(uploadBytes(target, validPng, { contentType: 'image/png' }));
      await assertSucceeds(uploadBytes(target, validWebp, { contentType: 'image/webp' }));
      await assertSucceeds(uploadBytes(target, validGif, { contentType: 'image/gif' }));
    });

    await test('E.2: SVG, HTML, PDF, and unsupported content types are rejected', async () => {
      const cadetStorage = getCadetStorage('cadet-badmime', 'wb-bat-01', 'inst-sxc-01');
      const target = ref(cadetStorage, 'profile-photos/cadet-badmime');
      await assertFails(uploadBytes(target, svgData, { contentType: 'image/svg+xml' }));
      await assertFails(uploadBytes(target, textData, { contentType: 'text/html' }));
      await assertFails(uploadBytes(target, textData, { contentType: 'application/pdf' }));
      await assertFails(uploadBytes(target, binaryData, { contentType: 'application/octet-stream' }));
    });

    await test('E.3: Zero-byte file upload is rejected', async () => {
      const cadetStorage = getCadetStorage('cadet-zero', 'wb-bat-01', 'inst-sxc-01');
      await assertFails(uploadBytes(ref(cadetStorage, 'profile-photos/cadet-zero'), emptyData, { contentType: 'image/png' }));
    });

    await test('E.4: Size boundaries — 5 MiB - 1 byte accepted; exactly 5 MiB and > 5 MiB rejected', async () => {
      const cadetStorage = getCadetStorage('cadet-size', 'wb-bat-01', 'inst-sxc-01');
      const target = ref(cadetStorage, 'profile-photos/cadet-size');
      await assertSucceeds(uploadBytes(target, under5MBMinus1Data, { contentType: 'image/png' }));
      await assertFails(uploadBytes(target, exact5MBData, { contentType: 'image/png' }));
      await assertFails(uploadBytes(target, over5MBPlus1Data, { contentType: 'image/png' }));
      await assertFails(uploadBytes(target, over5MBData, { contentType: 'image/png' }));
    });

    await test('E.5: Arbitrary custom metadata is rejected on create and updateMetadata', async () => {
      const cadetStorage = getCadetStorage('cadet-meta', 'wb-bat-01', 'inst-sxc-01');
      const target = ref(cadetStorage, 'profile-photos/cadet-meta');

      // Custom metadata on create rejected
      await assertFails(uploadBytes(target, validPng, {
        contentType: 'image/png',
        customMetadata: { spoofedBattalionId: 'dl-bat-02' }
      }));

      // Valid clean upload succeeds
      await assertSucceeds(uploadBytes(target, validPng, { contentType: 'image/png' }));

      // Arbitrary custom metadata injection on updateBytes / updateMetadata rejected
      await assertFails(uploadBytes(target, validJpeg, {
        contentType: 'image/jpeg',
        customMetadata: { unauthorizedFlag: 'true' }
      }));
      await assertFails(updateMetadata(target, {
        customMetadata: { spoofedRole: 'co' }
      }));
    });

    await test('E.6: Owner delete executes cleanly without request.resource null errors', async () => {
      await seedFile('profile-photos/co-del', validPng, 'image/png');
      await assertSucceeds(deleteObject(ref(getCOStorage('co-del', 'wb-bat-01'), 'profile-photos/co-del')));
    });

    // =========================================================================
    // SECTION F: DEFAULT DENY FOR UNMAPPED, NESTED & EVIDENCE PATHS
    // =========================================================================
    console.log('\n--- SECTION F: Default Deny & Blocked Evidence Paths ---');

    await test('F.1: Unmapped and nested paths under profile-photos are denied', async () => {
      const coStorage = getCOStorage('co-1', 'wb-bat-01');
      const cadetStorage = getCadetStorage('cadet-1', 'wb-bat-01', 'inst-sxc-01');
      await assertFails(uploadBytes(ref(coStorage, 'profile-photos/co-1/nested/avatar.png'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(cadetStorage, 'profile-photos/cadet-1/nested/avatar.png'), validPng, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(coStorage, 'public/banner.png'), validPng, { contentType: 'image/png' }));
      await assertFails(getBytes(ref(coStorage, 'public/banner.png')));
    });

    await test('F.2: Evidence, documents, tasks, training, camps, events, and duty paths remain strictly denied', async () => {
      const coStorage = getCOStorage('co-1', 'wb-bat-01');
      const cadetStorage = getCadetStorage('cadet-1', 'wb-bat-01', 'inst-sxc-01');

      const blockedPaths = [
        'evidence/wb-bat-01/camp-1/photo.png',
        'documents/wb-bat-01/cadet-1/cert.png',
        'tasks/task-1/proof.png',
        'training/drill-1/clip.png',
        'camps/camp-1/roster.png',
        'events/event-1/parade.png',
        'duty/duty-1/report.png'
      ];

      for (const p of blockedPaths) {
        await assertFails(uploadBytes(ref(coStorage, p), validPng, { contentType: 'image/png' }));
        await assertFails(uploadBytes(ref(cadetStorage, p), validPng, { contentType: 'image/png' }));
        await assertFails(getBytes(ref(coStorage, p)));
      }
    });

  } finally {
    await testEnv.cleanup();
  }

  console.log('\n=================================================================');
  console.log(`   SUITE COMPLETE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Storage Rules Test Suite Fatal Error:', err);
  process.exit(1);
});
