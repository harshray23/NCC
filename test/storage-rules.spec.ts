// @ts-nocheck
/**
 * @fileoverview Genuine Firebase Storage Security Rules Test Suite
 * 
 * Target: storage.rules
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
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';
import fs from 'fs';
import path from 'path';

const PROJECT_ID = 'demo-ncc-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'storage.rules');

let testEnv: RulesTestEnvironment;

// Test Runner Harness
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
  console.log('   OFFICIAL FIREBASE EMULATOR STORAGE SECURITY RULES SUITE       ');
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

  const getUnauthStorage = () => testEnv.unauthenticatedContext().storage();
  const getCadetStorage = (uid = 'cadet-1') => testEnv.authenticatedContext(uid, { role: 'cadet' }).storage();
  const getAdminStorage = (uid = 'admin-1') => testEnv.authenticatedContext(uid, { role: 'admin' }).storage();
  const getManagerStorage = (uid = 'mgr-1') => testEnv.authenticatedContext(uid, { role: 'manager' }).storage();

  // Test payloads
  const validPng = Buffer.alloc(1024, 0x01);
  const validJpeg = Buffer.alloc(1024, 0x02);
  const validWebp = Buffer.alloc(1024, 0x03);
  const validGif = Buffer.alloc(1024, 0x04);
  const svgData = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
  const textData = Buffer.from('console.log("malicious")', 'utf8');
  const over5MBData = Buffer.alloc(6 * 1024 * 1024, 0x05); // 6MB > 5MB ceiling
  const exact5MBData = Buffer.alloc(5 * 1024 * 1024, 0x05); // exactly 5 MiB = 5,242,880 bytes
  const under5MBMinus1Data = Buffer.alloc(5 * 1024 * 1024 - 1, 0x05); // 5 MiB - 1 = 5,242,879 bytes
  const over5MBPlus1Data = Buffer.alloc(5 * 1024 * 1024 + 1, 0x05); // 5 MiB + 1 = 5,242,881 bytes

  // Helper to seed files using security rules bypass context
  async function seedFile(filePath: string, buffer: Buffer, contentType: string) {
    await testEnv.withSecurityRulesDisabled(async (context: any) => {
      const storage = context.storage();
      const storageRef = ref(storage, filePath);
      await uploadBytes(storageRef, buffer, { contentType });
    });
  }

  try {
    // -------------------------------------------------------------
    // A. AUTHENTICATION (Unauthenticated Access)
    // -------------------------------------------------------------
    await test('A.1: Unauthenticated avatar reads are denied', async () => {
      await seedFile('profile-photos/cadet-1', validPng, 'image/png');
      const storage = getUnauthStorage();
      await assertFails(getBytes(ref(storage, 'profile-photos/cadet-1')));
    });

    await test('A.2: Unauthenticated avatar uploads are denied', async () => {
      const storage = getUnauthStorage();
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validPng, { contentType: 'image/png' }));
    });

    await test('A.3: Unauthenticated avatar deletes are denied', async () => {
      const storage = getUnauthStorage();
      await assertFails(deleteObject(ref(storage, 'profile-photos/cadet-1')));
    });

    // -------------------------------------------------------------
    // B. OWNERSHIP & CADET PRIVACY
    // -------------------------------------------------------------
    await test('B.1: Cadet can upload own avatar', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validPng, { contentType: 'image/png' }));
    });

    await test('B.2: Cadet can read own avatar', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(getBytes(ref(storage, 'profile-photos/cadet-1')));
    });

    await test('B.3: Cadet can replace (update) own avatar', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validJpeg, { contentType: 'image/jpeg' }));
    });

    await test('B.4: Cadet cannot read another cadet\'s avatar (private access)', async () => {
      const storage = getCadetStorage('cadet-2');
      await assertFails(getBytes(ref(storage, 'profile-photos/cadet-1')));
    });

    await test('B.5: Cadet cannot upload to another user\'s path', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-2'), validPng, { contentType: 'image/png' }));
    });

    await test('B.6: Cadet cannot replace another user\'s avatar', async () => {
      await seedFile('profile-photos/cadet-2', validPng, 'image/png');
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-2'), validJpeg, { contentType: 'image/jpeg' }));
    });

    await test('B.7: Cadet cannot delete another user\'s avatar', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(deleteObject(ref(storage, 'profile-photos/cadet-2')));
    });

    // -------------------------------------------------------------
    // C. STAFF ACCESS & MODERATION
    // -------------------------------------------------------------
    await test('C.1: Administrator can read any user avatar', async () => {
      const storage = getAdminStorage('admin-1');
      await assertSucceeds(getBytes(ref(storage, 'profile-photos/cadet-1')));
    });

    await test('C.2: Manager can read any user avatar', async () => {
      const storage = getManagerStorage('mgr-1');
      await assertSucceeds(getBytes(ref(storage, 'profile-photos/cadet-1')));
    });

    await test('C.3: Administrator cannot upload into another user\'s folder', async () => {
      const storage = getAdminStorage('admin-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validPng, { contentType: 'image/png' }));
    });

    await test('C.4: Manager cannot upload into another user\'s folder', async () => {
      const storage = getManagerStorage('mgr-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validPng, { contentType: 'image/png' }));
    });

    await test('C.5: Administrator can delete another user\'s avatar for moderation', async () => {
      await seedFile('profile-photos/cadet-for-admin-mod', validPng, 'image/png');
      const storage = getAdminStorage('admin-1');
      await assertSucceeds(deleteObject(ref(storage, 'profile-photos/cadet-for-admin-mod')));
    });

    await test('C.6: Manager can delete another user\'s avatar for moderation', async () => {
      await seedFile('profile-photos/cadet-for-mgr-mod', validPng, 'image/png');
      const storage = getManagerStorage('mgr-1');
      await assertSucceeds(deleteObject(ref(storage, 'profile-photos/cadet-for-mgr-mod')));
    });

    await test('C.7: Cadets cannot exercise staff moderation permissions', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(deleteObject(ref(storage, 'profile-photos/cadet-2')));
    });

    await test('C.8: Unauthenticated or non-claim role spoofing does not grant staff permissions', async () => {
      const spoofedStorage = testEnv.authenticatedContext('attacker-1', { role: 'cadet' }).storage();
      await assertFails(getBytes(ref(spoofedStorage, 'profile-photos/cadet-1')));
    });

    // -------------------------------------------------------------
    // D. FILE VALIDATION & RESTRICTIONS
    // -------------------------------------------------------------
    await test('D.1: Valid JPEG upload succeeds', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validJpeg, { contentType: 'image/jpeg' }));
    });

    await test('D.2: Valid PNG upload succeeds', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validPng, { contentType: 'image/png' }));
    });

    await test('D.3: Valid WebP upload succeeds', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validWebp, { contentType: 'image/webp' }));
    });

    await test('D.4: Valid GIF upload succeeds', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), validGif, { contentType: 'image/gif' }));
    });

    await test('D.5: SVG upload is rejected (anti-XSS)', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), svgData, { contentType: 'image/svg+xml' }));
    });

    await test('D.6: Unsupported content types are rejected', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), textData, { contentType: 'text/html' }));
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), textData, { contentType: 'application/pdf' }));
    });

    await test('D.7: Files exceeding 5MB size limit are rejected', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), over5MBData, { contentType: 'image/png' }));
    });

    await test('D.7a: Boundary check - file of exactly 5 MiB is rejected', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), exact5MBData, { contentType: 'image/png' }));
    });

    await test('D.7b: Boundary check - file of 5 MiB minus 1 byte is accepted', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertSucceeds(uploadBytes(ref(storage, 'profile-photos/cadet-1'), under5MBMinus1Data, { contentType: 'image/png' }));
    });

    await test('D.7c: Boundary check - file of 5 MiB plus 1 byte is rejected', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1'), over5MBPlus1Data, { contentType: 'image/png' }));
    });

    await test('D.8: Unknown Storage paths are denied by default', async () => {
      const storage = getAdminStorage('admin-1');
      await assertFails(uploadBytes(ref(storage, 'documents/doc-1.pdf'), validPng, { contentType: 'image/png' }));
      await assertFails(getBytes(ref(storage, 'documents/doc-1.pdf')));
    });

    await test('D.9: Arbitrary nested subpaths under profile-photos are rejected', async () => {
      const storage = getCadetStorage('cadet-1');
      await assertFails(uploadBytes(ref(storage, 'profile-photos/cadet-1/nested/avatar.png'), validPng, { contentType: 'image/png' }));
    });

    // -------------------------------------------------------------
    // E. DELETE BEHAVIOR & NULL-SAFETY
    // -------------------------------------------------------------
    await test('E.1: Owner can delete their own avatar', async () => {
      await seedFile('profile-photos/cadet-del', validPng, 'image/png');
      const storage = getCadetStorage('cadet-del');
      await assertSucceeds(deleteObject(ref(storage, 'profile-photos/cadet-del')));
    });

    await test('E.2: Delete rule operates safely without request.resource evaluation crashes', async () => {
      await seedFile('profile-photos/cadet-del-2', validPng, 'image/png');
      const adminStorage = getAdminStorage('admin-1');
      // Admin delete exercises staff branch of delete rule with request.resource == null
      await assertSucceeds(deleteObject(ref(adminStorage, 'profile-photos/cadet-del-2')));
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
