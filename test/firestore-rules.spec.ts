// @ts-nocheck
/**
 * @fileoverview Official Firebase Emulator Firestore Security Rules Test Suite
 * 
 * Target: firestore.rules
 * Phase: 2C.3 — Seven-Role Firestore Security Rules Modernization
 * Framework: @firebase/rules-unit-testing
 * Project ID: demo-ncc-rules-test (Local Emulator Isolated Project)
 * 
 * Execution:
 * npx firebase emulators:exec --only firestore --project demo-ncc-rules-test "npx tsx test/firestore-rules.spec.ts"
 */

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import fs from 'fs';
import path from 'path';

const PROJECT_ID = 'demo-ncc-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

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
  console.log('   CANONICAL SEVEN-ROLE FIRESTORE SECURITY RULES TEST SUITE     ');
  console.log(`   Project: ${PROJECT_ID}                                       `);
  console.log('=================================================================\n');

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(RULES_PATH, 'utf8'),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
      port: parseInt(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || '8080', 10)
    }
  });

  // Client context generators for all seven canonical roles
  const getUnauthDb = () => testEnv.unauthenticatedContext().firestore();
  
  const getCODb = (uid = 'co-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'co', battalionId: bat }).firestore();
    
  const getAdamOfficerDb = (uid = 'adam-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'adjutant_officer', battalionId: bat }).firestore();
    
  const getSMDb = (uid = 'sm-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'sm', battalionId: bat }).firestore();
    
  const getStaffDb = (uid = 'staff-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'staff', battalionId: bat }).firestore();
    
  const getANODb = (uid = 'ano-1', bat = 'wb-bat-01', inst = 'inst-sxc-01') =>
    testEnv.authenticatedContext(uid, { role: 'ano_cto', battalionId: bat, institutionId: inst }).firestore();
    
  const getCadetDb = (uid = 'cadet-1', bat = 'wb-bat-01', inst = 'inst-sxc-01') =>
    testEnv.authenticatedContext(uid, { role: 'cadet', battalionId: bat, institutionId: inst }).firestore();
    
  const getGuardianDb = (uid = 'guardian-1', bat = 'wb-bat-01') =>
    testEnv.authenticatedContext(uid, { role: 'guardian', battalionId: bat }).firestore();

  // Legacy and invalid context generators for denial testing
  const getLegacyAdminDb = (uid = 'admin-legacy') =>
    testEnv.authenticatedContext(uid, { role: 'admin', battalionId: 'wb-bat-01' }).firestore();

  const getLegacyManagerDb = (uid = 'manager-legacy') =>
    testEnv.authenticatedContext(uid, { role: 'manager', battalionId: 'wb-bat-01' }).firestore();

  const getOwnerRoleDb = (uid = 'owner-backdoor') =>
    testEnv.authenticatedContext(uid, { role: 'owner', battalionId: 'wb-bat-01' }).firestore();

  const getSuperadminDb = (uid = 'superadmin-backdoor') =>
    testEnv.authenticatedContext(uid, { role: 'superadmin', battalionId: 'wb-bat-01' }).firestore();

  // Helper to seed documents bypassing rules
  async function seedDoc(collection: string, docId: string, data: Record<string, any>) {
    await testEnv.withSecurityRulesDisabled(async (context: any) => {
      await context.firestore().collection(collection).doc(docId).set(data);
    });
  }

  try {
    // =========================================================================
    // SECTION A: IDENTITY, ROLES & BOUNDARIES
    // =========================================================================
    console.log('--- SECTION A: Identity, Canonical Roles & Scope Validation ---');

    await test('A.1: Unauthenticated requests are completely denied across all collections', async () => {
      await assertFails(getUnauthDb().collection('users').doc('u1').get());
      await assertFails(getUnauthDb().collection('camps').doc('c1').get());
      await assertFails(getUnauthDb().collection('events').doc('e1').get());
      await assertFails(getUnauthDb().collection('registrations').doc('r1').get());
      await assertFails(getUnauthDb().collection('attendance').doc('a1').get());
    });

    await test('A.2: Legacy role [admin] is strictly denied across operations', async () => {
      await seedDoc('camps', 'camp-legacy-test', { name: 'Camp', battalionId: 'wb-bat-01' });
      await assertFails(getLegacyAdminDb().collection('camps').doc('camp-legacy-test').get());
      await assertFails(getLegacyAdminDb().collection('users').get());
      await assertFails(getLegacyAdminDb().collection('auditLogs').get());
    });

    await test('A.3: Legacy role [manager] is strictly denied across operations', async () => {
      await seedDoc('camps', 'camp-legacy-mgr', { name: 'Camp', battalionId: 'wb-bat-01' });
      await assertFails(getLegacyManagerDb().collection('camps').doc('camp-legacy-mgr').get());
      await assertFails(getLegacyManagerDb().collection('users').get());
      await assertFails(getLegacyManagerDb().collection('auditLogs').get());
    });

    await test('A.4: Backdoor role [owner] is strictly denied', async () => {
      await assertFails(getOwnerRoleDb().collection('camps').doc('camp-owner').get());
    });

    await test('A.5: Backdoor role [superadmin] is strictly denied', async () => {
      await assertFails(getSuperadminDb().collection('camps').doc('camp-sa').get());
    });

    await test('A.6: Caller missing mandatory battalion claim is denied', async () => {
      const unscopedCO = testEnv.authenticatedContext('co-unscoped', { role: 'co' }).firestore();
      await assertFails(unscopedCO.collection('camps').doc('camp-101').get());
    });

    await test('A.7: ANO/CTO missing mandatory institution claim is denied', async () => {
      const unscopedANO = testEnv.authenticatedContext('ano-unscoped', { role: 'ano_cto', battalionId: 'wb-bat-01' }).firestore();
      await assertFails(unscopedANO.collection('users').doc('cadet-1').get());
    });

    await test('A.8: Cadet missing mandatory institution claim is denied', async () => {
      const unscopedCadet = testEnv.authenticatedContext('cadet-unscoped', { role: 'cadet', battalionId: 'wb-bat-01' }).firestore();
      await assertFails(unscopedCadet.collection('camps').doc('camp-101').get());
    });

    await test('A.9: Editable Firestore profile role field cannot grant elevated privileges', async () => {
      await seedDoc('users', 'cadet-spoofed', { role: 'co', battalionId: 'wb-bat-01', displayName: 'Spoofer' });
      const spoofedDb = getCadetDb('cadet-spoofed');
      await assertFails(spoofedDb.collection('users').get());
      await assertFails(spoofedDb.collection('auditLogs').get());
    });

    // =========================================================================
    // SECTION B: USER DOSSIERS (/users/{userId})
    // =========================================================================
    console.log('\n--- SECTION B: User Dossiers & Privacy Defense ---');

    await seedDoc('users', 'cadet-wb-01', {
      uid: 'cadet-wb-01',
      displayName: 'Cadet St Xavier',
      role: 'cadet',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      phone: '9876543210',
      createdAt: '2026-01-01T00:00:00.000Z'
    });

    await seedDoc('users', 'cadet-wb-02', {
      uid: 'cadet-wb-02',
      displayName: 'Cadet Presidency',
      role: 'cadet',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-presidency-01',
      createdAt: '2026-01-01T00:00:00.000Z'
    });

    await seedDoc('users', 'cadet-dl-01', {
      uid: 'cadet-dl-01',
      displayName: 'Cadet Delhi',
      role: 'cadet',
      battalionId: 'dl-bat-02',
      institutionId: 'inst-du-01',
      createdAt: '2026-01-01T00:00:00.000Z'
    });

    await seedDoc('users', 'staff-wb-01', {
      uid: 'staff-wb-01',
      displayName: 'Subedar Major',
      role: 'sm',
      battalionId: 'wb-bat-01',
      createdAt: '2026-01-01T00:00:00.000Z'
    });

    await test('B.1: Cadet can read own user dossier', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-01').get());
    });

    await test('B.2: Cadet cannot read another cadet dossier in the same battalion', async () => {
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-02').get());
    });

    await test('B.3: Cadet cannot read another cadet dossier in another battalion', async () => {
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('cadet-dl-01').get());
    });

    await test('B.4: Cadet cannot list the /users collection', async () => {
      await assertFails(getCadetDb('cadet-wb-01').collection('users').get());
    });

    await test('B.5: Cadet cannot create user document (Admin SDK exclusive)', async () => {
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('new-cadet').set({
        displayName: 'Attacker Cadet',
        role: 'cadet'
      }));
    });

    await test('B.6: Cadet cannot delete user document', async () => {
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-01').delete());
    });

    await test('B.7: Cadet can update permitted profile fields on own dossier', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-01').update({
        displayName: 'Cadet Updated Name',
        phone: '1122334455',
        address: '123 Army Road, Kolkata',
        updatedAt: '2026-11-25T09:00:00.000Z'
      }));
    });

    await test('B.8: Cadet cannot mutate protected fields (role, rank, battalionId, email)', async () => {
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-01').update({ role: 'co' }));
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-01').update({ battalionId: 'dl-bat-02' }));
      await assertFails(getCadetDb('cadet-wb-01').collection('users').doc('cadet-wb-01').update({ email: 'new@cadet.in' }));
    });

    await test('B.9: CO can inspect cadet dossier in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').get());
    });

    await test('B.10: CO cannot inspect cadet dossier in another battalion (Cross-Battalion Defense)', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('users').doc('cadet-dl-01').get());
    });

    await test('B.11: Adam Officer can inspect cadet dossier in own battalion', async () => {
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').get());
    });

    await test('B.12: Adam Officer cannot inspect cadet dossier in another battalion', async () => {
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('users').doc('cadet-dl-01').get());
    });

    await test('B.13: ANO/CTO cannot inspect cadet private dossier (User Privacy Defense: fail-closed)', async () => {
      await assertFails(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('users').doc('cadet-wb-01').get());
    });

    await test('B.14: ANO/CTO cannot inspect cadet dossier in another institution', async () => {
      await assertFails(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('users').doc('cadet-wb-02').get());
    });

    await test('B.15: SM and Staff cannot inspect staff member or cadet dossiers (User Privacy Defense: fail-closed)', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('users').doc('staff-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('users').doc('staff-wb-01').get());
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').get());
    });

    await test('B.16: Guardian cannot read full cadet user documents (fail-closed)', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').get());
    });

    // =========================================================================
    // SECTION C: BATTALIONS & INSTITUTIONS
    // =========================================================================
    console.log('\n--- SECTION C: Battalion & Institution Boundaries ---');

    await seedDoc('battalions', 'wb-bat-01', { id: 'wb-bat-01', name: 'West Bengal 1st Battalion' });
    await seedDoc('battalions', 'dl-bat-02', { id: 'dl-bat-02', name: 'Delhi 2nd Battalion' });
    await seedDoc('institutions', 'inst-sxc-01', { id: 'inst-sxc-01', name: "St. Xavier's", battalionId: 'wb-bat-01' });
    await seedDoc('institutions', 'inst-presidency-01', { id: 'inst-presidency-01', name: 'Presidency College', battalionId: 'wb-bat-01' });
    await seedDoc('institutions', 'inst-du-01', { id: 'inst-du-01', name: 'Delhi University', battalionId: 'dl-bat-02' });

    await test('C.1: Caller can read own battalion document', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('battalions').doc('wb-bat-01').get());
      await assertSucceeds(getCadetDb('cadet-1', 'wb-bat-01').collection('battalions').doc('wb-bat-01').get());
    });

    await test('C.2: Caller cannot read another battalion document', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('battalions').doc('dl-bat-02').get());
    });

    await test('C.3: Client cannot write to battalions collection (Admin SDK exclusive)', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('battalions').doc('new-bat').set({ name: 'Hacked' }));
    });

    await test('C.4: Caller can read institution in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('institutions').doc('inst-sxc-01').get());
    });

    await test('C.5: Caller cannot read institution in another battalion', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('institutions').doc('inst-du-01').get());
    });

    await test('C.6: Client cannot write to institutions collection', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('institutions').doc('new-inst').set({ name: 'Hacked' }));
    });

    // =========================================================================
    // SECTION D: TRAINING CAMPS (/camps/{campId})
    // =========================================================================
    console.log('\n--- SECTION D: Training Camps & Command Authorization ---');

    const validCamp = {
      name: 'Combined Annual Training Camp',
      location: 'Fort William',
      description: 'Annual battalion training exercise',
      startDate: '2026-12-01',
      endDate: '2026-12-10',
      createdBy: 'co-1',
      createdAt: '2026-11-25T00:00:00.000Z',
      battalionId: 'wb-bat-01',
      capacity: 100,
      registrations: 0
    };

    await test('D.1: CO can create valid camp in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').set(validCamp));
    });

    await test('D.2: Adam Officer can create valid camp in own battalion', async () => {
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('camps').doc('camp-wb-02').set({
        ...validCamp,
        createdBy: 'adam-1'
      }));
    });

    await test('D.3: CO cannot create camp for another battalion (Cross-Battalion Defense)', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-dl').set({
        ...validCamp,
        battalionId: 'dl-bat-02'
      }));
    });

    await test('D.4: Non-command roles (SM, Staff, ANO, Cadet, Guardian) cannot create camp', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('camps').doc('camp-sm').set({ ...validCamp, createdBy: 'sm-1' }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('camps').doc('camp-st').set({ ...validCamp, createdBy: 'staff-1' }));
      await assertFails(getANODb('ano-1', 'wb-bat-01').collection('camps').doc('camp-ano').set({ ...validCamp, createdBy: 'ano-1' }));
      await assertFails(getCadetDb('cadet-1', 'wb-bat-01').collection('camps').doc('camp-cdt').set({ ...validCamp, createdBy: 'cadet-1' }));
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('camps').doc('camp-gdn').set({ ...validCamp, createdBy: 'guardian-1' }));
    });

    await test('D.5: Authorized personnel (CO, Adam Officer, ANO/CTO, Cadet) in same battalion can read camp', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertSucceeds(getCadetDb('cadet-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertSucceeds(getANODb('ano-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
    });

    await test('D.5b: Unassigned SM, Staff, and Guardian cannot read camp', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
    });

    await test('D.6: Personnel in another battalion cannot read camp', async () => {
      await assertFails(getCadetDb('cadet-dl-1', 'dl-bat-02').collection('camps').doc('camp-wb-01').get());
      await assertFails(getCODb('co-dl-1', 'dl-bat-02').collection('camps').doc('camp-wb-01').get());
    });

    await test('D.7: CO can update camp in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').update({
        capacity: 150,
        updatedAt: '2026-11-25T10:00:00.000Z'
      }));
    });

    await test('D.8: CO cannot update immutable fields on camp (createdBy, createdAt, battalionId)', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').update({ createdBy: 'hacker' }));
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').update({ battalionId: 'dl-bat-02' }));
    });

    await test('D.9: CO can delete camp in own battalion', async () => {
      await seedDoc('camps', 'camp-wb-del', { ...validCamp, name: 'To Delete' });
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('camps').doc('camp-wb-del').delete());
    });

    // =========================================================================
    // SECTION E: CAMP REGISTRATIONS & PARENT CAMP VALIDATION
    // =========================================================================
    console.log('\n--- SECTION E: Camp Registrations & Parent Camp Boundary ---');

    await test('E.1: Cadet can register for camp in own battalion with pending status', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-wb-01').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('E.2: Cadet cannot register for camp in another battalion (Cross-Battalion Defense)', async () => {
      await seedDoc('camps', 'camp-dl-01', { ...validCamp, battalionId: 'dl-bat-02', createdBy: 'co-dl-1' });
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-wb-dl').set({
        uid: 'cadet-wb-01',
        campId: 'camp-dl-01',
        status: 'pending'
      }));
    });

    await test('E.3: Cadet cannot register for another cadet UID', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-wb-spoof').set({
        uid: 'cadet-wb-02',
        campId: 'camp-wb-01',
        status: 'pending'
      }));
    });

    await test('E.4: Cadet cannot self-approve registration on creation (status=accepted rejected)', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-wb-auto').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'accepted'
      }));
    });

    await test('E.5: Cadet can read own registration', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
    });

    await test('E.6: Cadet cannot read another cadet registration', async () => {
      await assertFails(getCadetDb('cadet-wb-02', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
    });

    await test('E.7: Command Officers (CO, Adam Officer) can read registrations for battalion camp', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
    });

    await test('E.7b: Unassigned SM, Staff, ANO, and Guardian cannot read other registrations', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
      await assertFails(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('registrations').doc('reg-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
    });

    await test('E.8: Command Officers can process registration (accepted) with identity tracking', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('E.8b: Unassigned SM and Staff cannot process camp registrations', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'rejected',
        processedBy: 'sm-1',
        processedAt: '2026-11-25T11:00:00.000Z'
      }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'rejected',
        processedBy: 'staff-1',
        processedAt: '2026-11-25T11:00:00.000Z'
      }));
    });

    await test('E.9: Processing with invalid status transition is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'promoted',
        processedBy: 'co-1',
        processedAt: '2026-11-25T11:00:00.000Z'
      }));
    });

    await test('E.10: Processing with spoofed processedBy is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'rejected',
        processedBy: 'someone-else',
        processedAt: '2026-11-25T11:00:00.000Z'
      }));
    });

    await test('E.11: Cadet cannot update registration status', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'accepted'
      }));
    });

    // =========================================================================
    // SECTION F: PARADES AND EVENTS (/events/{eventId})
    // =========================================================================
    console.log('\n--- SECTION F: Parades & Events ---');

    const validEvent = {
      name: 'Independence Day Parade',
      location: 'Parade Ground Central',
      date: '2027-08-15T08:00:00.000Z',
      description: 'Annual ceremonial parade',
      createdBy: 'co-1',
      createdAt: '2026-11-25T00:00:00.000Z',
      battalionId: 'wb-bat-01'
    };

    await test('F.1: CO can create valid event in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('events').doc('event-wb-01').set(validEvent));
    });

    await test('F.2: Adam Officer can create valid event in own battalion', async () => {
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('events').doc('event-wb-02').set({
        ...validEvent,
        createdBy: 'adam-1'
      }));
    });

    await test('F.3: Cadet cannot create an event', async () => {
      await assertFails(getCadetDb('cadet-1', 'wb-bat-01').collection('events').doc('event-cdt').set(validEvent));
    });

    await test('F.4: Authorized personnel (CO, Adam Officer, ANO/CTO, Cadet) can read event in same battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertSucceeds(getCadetDb('cadet-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertSucceeds(getANODb('ano-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
    });

    await test('F.4b: Unassigned SM, Staff, and Guardian cannot read event', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
    });

    await test('F.5: Personnel in another battalion cannot read event', async () => {
      await assertFails(getCadetDb('cadet-dl-1', 'dl-bat-02').collection('events').doc('event-wb-01').get());
    });

    // =========================================================================
    // SECTION G: EVENT REGISTRATIONS (/eventRegistrations/{registrationId})
    // =========================================================================
    console.log('\n--- SECTION G: Event Registrations ---');

    await test('G.1: Cadet can register for an event with pending status', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('G.2: Cadet cannot pre-mark event registration as attended', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-auto').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'attended'
      }));
    });

    await test('G.3: Command Officers can process event registration (attended) with tracking', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('G.3b: Unassigned SM, Staff, ANO, and Guardian cannot process event registrations', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'sm-1',
        processedAt: '2026-11-25T12:00:00.000Z'
      }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'staff-1',
        processedAt: '2026-11-25T12:00:00.000Z'
      }));
      await assertFails(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'ano-1',
        processedAt: '2026-11-25T12:00:00.000Z'
      }));
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'guardian-1',
        processedAt: '2026-11-25T12:00:00.000Z'
      }));
    });

    // =========================================================================
    // SECTION H: ATTENDANCE RECORDS (/attendance/{attendanceId})
    // =========================================================================
    console.log('\n--- SECTION H: Attendance Records & Institutional Enforcement ---');

    const validAttendance = {
      uid: 'cadet-wb-01',
      date: '2026-11-25',
      status: 'present',
      markedBy: 'co-1',
      battalionId: 'wb-bat-01',
      markedAt: '2026-11-25T08:00:00.000Z'
    };

    await test('H.1: CO and Adam Officer can mark attendance in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('attendance').doc('att-wb-01').set(validAttendance));
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('attendance').doc('att-wb-02').set({
        ...validAttendance,
        markedBy: 'adam-1'
      }));
    });

    await test('H.1b: Unassigned SM and Staff cannot mark attendance', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('attendance').doc('att-wb-sm').set({
        ...validAttendance,
        markedBy: 'sm-1'
      }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('attendance').doc('att-wb-st').set({
        ...validAttendance,
        markedBy: 'staff-1'
      }));
    });

    await test('H.2: ANO/CTO can mark attendance for cadet in own institution', async () => {
      await assertSucceeds(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('attendance').doc('att-wb-03').set({
        ...validAttendance,
        uid: 'cadet-wb-01',
        markedBy: 'ano-1'
      }));
    });

    await test('H.3: ANO/CTO cannot mark attendance for cadet in another institution (Cross-Institution Defense)', async () => {
      await assertFails(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('attendance').doc('att-wb-04').set({
        ...validAttendance,
        uid: 'cadet-wb-02', // Belongs to inst-presidency-01
        markedBy: 'ano-1'
      }));
    });

    await test('H.4: Cadet cannot mark attendance', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('attendance').doc('att-cdt').set(validAttendance));
    });

    await test('H.5: Cadet can read own attendance, but not another cadet', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('attendance').doc('att-wb-01').get());
      await assertFails(getCadetDb('cadet-wb-02', 'wb-bat-01').collection('attendance').doc('att-wb-01').get());
    });

    await test('H.6: Command staff can update attendance', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('attendance').doc('att-wb-01').update({
        status: 'absent',
        markedBy: 'co-1',
        markedAt: '2026-11-25T09:00:00.000Z'
      }));
    });

    await test('H.7: Updating attendance with modified target cadet UID is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('attendance').doc('att-wb-01').update({
        uid: 'cadet-wb-02',
        status: 'absent',
        markedBy: 'co-1'
      }));
    });

    await test('H.8: CO can delete attendance in own battalion; cadet cannot', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('attendance').doc('att-wb-01').delete());
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('attendance').doc('att-wb-01').delete());
    });

    // =========================================================================
    // SECTION I: AUDIT LOGS & DEFAULT DENY
    // =========================================================================
    console.log('\n--- SECTION I: Audit Logs & Default Deny ---');

    await test('I.1: Client writes to /auditLogs are completely rejected for all roles', async () => {
      const logPayload = { action: 'SECURITY_CHECK', timestamp: '2026-11-25T00:00:00.000Z' };
      await assertFails(getCadetDb('cadet-1').collection('auditLogs').add(logPayload));
      await assertFails(getCODb('co-1').collection('auditLogs').add(logPayload));
      await assertFails(getSMDb('sm-1').collection('auditLogs').add(logPayload));
    });

    await test('I.2: Command Officer can read /auditLogs', async () => {
      await seedDoc('auditLogs', 'log-wb-01', { action: 'STAFF_REVOCATION_ATTEMPT' });
      await assertSucceeds(getCODb('co-1').collection('auditLogs').doc('log-wb-01').get());
      await assertSucceeds(getAdamOfficerDb('adam-1').collection('auditLogs').doc('log-wb-01').get());
    });

    await test('I.3: Non-command roles (Cadet, SM, Staff, Guardian) cannot read /auditLogs', async () => {
      await assertFails(getCadetDb('cadet-1').collection('auditLogs').doc('log-wb-01').get());
      await assertFails(getSMDb('sm-1').collection('auditLogs').doc('log-wb-01').get());
      await assertFails(getStaffDb('staff-1').collection('auditLogs').doc('log-wb-01').get());
      await assertFails(getGuardianDb('guardian-1').collection('auditLogs').doc('log-wb-01').get());
    });

    await test('I.4: Unmapped collection paths default to fail-closed deny', async () => {
      await assertFails(getCODb('co-1').collection('internalSecrets').doc('secret-1').get());
      await assertFails(getCadetDb('cadet-1').collection('financialLedger').doc('fin-1').set({ amount: 1000 }));
    });

    // =========================================================================
    // SECTION J: GUARDIAN AUTHORIZATION AUDIT & UNIVERSAL OPERATIONAL DENIAL
    // =========================================================================
    console.log('\n--- SECTION J: Guardian Authorization Audit & Universal Operational Denial ---');

    await test('J.1: Guardian cannot read cadet user document in same or other battalion', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').doc('cadet-dl-01').get());
    });

    await test('J.2: Guardian cannot list /users collection', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').get());
    });

    await test('J.3: Guardian cannot create or update user profile documents', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').doc('cadet-wb-01').update({ phone: '9999999999' }));
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('users').doc('new-user').set({ role: 'guardian' }));
    });

    await test('J.4: Guardian cannot read battalion documents', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('battalions').doc('wb-bat-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('battalions').doc('dl-bat-02').get());
    });

    await test('J.5: Guardian cannot read institution documents', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('institutions').doc('inst-sxc-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('institutions').doc('inst-du-01').get());
    });

    await test('J.6: Guardian cannot read camps in same or other battalion', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('camps').doc('camp-dl-01').get());
    });

    await test('J.7: Guardian cannot create, update, or delete camps', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('camps').doc('camp-g1').set({ name: 'Hacked Camp' }));
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').delete());
    });

    await test('J.8: Guardian cannot read camp registrations', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').get());
    });

    await test('J.9: Guardian cannot create, update, or delete camp registrations', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('registrations').doc('reg-g1').set({ uid: 'cadet-wb-01', campId: 'camp-wb-01' }));
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({ status: 'accepted' }));
    });

    await test('J.10: Guardian cannot read events in same or other battalion', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('events').doc('event-dl-01').get());
    });

    await test('J.11: Guardian cannot create, update, or delete events', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('events').doc('ev-g1').set({ name: 'Guardian Event' }));
    });

    await test('J.12: Guardian cannot read event registrations', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').get());
    });

    await test('J.13: Guardian cannot read attendance records', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('attendance').doc('att-wb-01').get());
    });

    await test('J.14: Guardian cannot mark or update attendance records', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('attendance').doc('att-g1').set(validAttendance));
    });

    await test('J.15: Guardian cannot read or write audit logs', async () => {
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('auditLogs').doc('log-wb-01').get());
      await assertFails(getGuardianDb('guardian-1', 'wb-bat-01').collection('auditLogs').add({ action: 'TEST' }));
    });

    // =========================================================================
    // SECTION K: SM & STAFF ASSIGNMENT-RESTRICTED OPERATIONS AUDIT
    // =========================================================================
    console.log('\n--- SECTION K: SM & Staff Assignment-Restricted Operations Audit ---');

    await test('K.1: Unassigned SM and Staff cannot read battalion documents', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('battalions').doc('wb-bat-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('battalions').doc('wb-bat-01').get());
    });

    await test('K.2: Unassigned SM and Staff cannot read institution documents', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('institutions').doc('inst-sxc-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('institutions').doc('inst-sxc-01').get());
    });

    await test('K.3: Unassigned SM and Staff cannot read camps', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('camps').doc('camp-wb-01').get());
    });

    await test('K.4: Unassigned SM and Staff cannot process camp registrations', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'accepted',
        processedBy: 'sm-1',
        processedAt: '2026-11-25T14:00:00.000Z'
      }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('registrations').doc('reg-wb-01').update({
        status: 'accepted',
        processedBy: 'staff-1',
        processedAt: '2026-11-25T14:00:00.000Z'
      }));
    });

    await test('K.5: Unassigned SM and Staff cannot read events', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('events').doc('event-wb-01').get());
    });

    await test('K.6: Unassigned SM and Staff cannot process event registrations', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'sm-1',
        processedAt: '2026-11-25T14:00:00.000Z'
      }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-wb-01').update({
        status: 'attended',
        processedBy: 'staff-1',
        processedAt: '2026-11-25T14:00:00.000Z'
      }));
    });

    await test('K.7: Unassigned SM and Staff cannot mark attendance', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('attendance').doc('att-sm-new').set({
        ...validAttendance,
        markedBy: 'sm-1'
      }));
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('attendance').doc('att-st-new').set({
        ...validAttendance,
        markedBy: 'staff-1'
      }));
    });

    await test('K.8: Cross-battalion operations by SM/Staff are strictly denied', async () => {
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('camps').doc('camp-dl-01').get());
      await assertFails(getStaffDb('staff-1', 'wb-bat-01').collection('camps').doc('camp-dl-01').get());
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('attendance').doc('att-dl-new').set({
        ...validAttendance,
        battalionId: 'dl-bat-02',
        markedBy: 'sm-1'
      }));
    });

    // =========================================================================
    // SECTION L: PARENT CAMP INTEGRITY & REGISTRATION BOUNDARY
    // =========================================================================
    console.log('\n--- SECTION L: Parent Camp Integrity & Registration Boundary ---');

    await test('L.1: Cadet cannot register for camp in another battalion (Parent Camp Cross-Battalion Defense)', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-cross-bat').set({
        uid: 'cadet-wb-01',
        campId: 'camp-dl-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await seedDoc('registrations', 'reg-wb-pending-l', {
      uid: 'cadet-wb-01',
      campId: 'camp-wb-01',
      status: 'pending',
      battalionId: 'wb-bat-01',
      createdAt: '2026-11-25T00:00:00.000Z'
    });

    await test('L.2: Updating registration with invalid status transition is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-pending-l').update({
        status: 'promoted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('L.3: Registration update with modified campId or modified uid is strictly rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-pending-l').update({
        campId: 'camp-wb-02',
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-wb-pending-l').update({
        uid: 'cadet-wb-02',
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    // =========================================================================
    // SECTION M: COMMAND OFFICER USER-LIST BATTALION ISOLATION (Phase 2C.3S)
    // =========================================================================
    console.log('\n--- SECTION M: Command Officer User-List Battalion Isolation ---');

    await test('M.1: CO can list/query users within own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('users').where('battalionId', '==', 'wb-bat-01').get());
    });

    await test('M.2: Adam Officer can list/query users within own battalion', async () => {
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('users').where('battalionId', '==', 'wb-bat-01').get());
    });

    await test('M.3: CO cannot list/query users belonging to another battalion (Cross-Battalion Defense)', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('users').where('battalionId', '==', 'dl-bat-02').get());
    });

    await test('M.4: Adam Officer cannot list/query users belonging to another battalion', async () => {
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('users').where('battalionId', '==', 'dl-bat-02').get());
    });

    await test('M.5: Unscoped user list query is rejected (fail-closed against whole-table scan)', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('users').get());
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('users').get());
    });

    await test('M.6: User list query with forged client-supplied battalion ID is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('users').where('battalionId', '==', 'forged-bat-99').get());
    });

    // =========================================================================
    // SECTION N: REGISTRATION PROCESSING INTEGRITY & SERVER TIMESTAMP (Phase 2C.3S)
    // =========================================================================
    console.log('\n--- SECTION N: Registration Processing Integrity & Server Timestamp ---');

    await seedDoc('registrations', 'reg-audit-pending-1', {
      uid: 'cadet-wb-01',
      campId: 'camp-wb-01',
      status: 'pending',
      battalionId: 'wb-bat-01',
      createdAt: '2026-11-25T00:00:00.000Z'
    });

    await seedDoc('registrations', 'reg-audit-accepted-1', {
      uid: 'cadet-wb-01',
      campId: 'camp-wb-01',
      status: 'accepted',
      battalionId: 'wb-bat-01',
      processedBy: 'co-1',
      processedAt: '2026-11-25T00:00:00.000Z'
    });

    await seedDoc('registrations', 'reg-audit-dl-camp', {
      uid: 'cadet-dl-01',
      campId: 'camp-dl-01',
      status: 'pending',
      battalionId: 'dl-bat-02',
      createdAt: '2026-11-25T00:00:00.000Z'
    });

    await test('N.1: Processing registration requires genuine server timestamp (FieldValue.serverTimestamp())', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-pending-1').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('N.2: Processing registration rejects client-supplied ISO string timestamp', async () => {
      await seedDoc('registrations', 'reg-audit-pending-str', {
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      });
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-pending-str').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: new Date().toISOString()
      }));
    });

    await test('N.3: Processing registration rejects forged or mismatched processedBy UID', async () => {
      await seedDoc('registrations', 'reg-audit-pending-forged', {
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      });
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-pending-forged').update({
        status: 'accepted',
        processedBy: 'someone-else',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('N.4: Processing registration rejects re-processing an already accepted or rejected record', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-accepted-1').update({
        status: 'rejected',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('N.5: Processing registration rejects modifying immutable uid or campId', async () => {
      await seedDoc('registrations', 'reg-audit-pending-imm', {
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      });
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-pending-imm').update({
        uid: 'cadet-wb-02',
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('N.6: Processing registration rejects modifying unrelated extra fields', async () => {
      await seedDoc('registrations', 'reg-audit-pending-extra', {
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      });
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-pending-extra').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp(),
        arbitraryInjection: true
      }));
    });

    await test('N.7: Processing registration rejects cross-battalion parent camp', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-audit-dl-camp').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('N.8: Event registration processing requires genuine server timestamp and rejects client string', async () => {
      await seedDoc('eventRegistrations', 'ereg-audit-pending-1', {
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      });
      // String rejected
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-audit-pending-1').update({
        status: 'attended',
        processedBy: 'co-1',
        processedAt: '2026-11-25T12:00:00.000Z'
      }));
      // Server timestamp succeeds
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-audit-pending-1').update({
        status: 'attended',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('N.9: Event registration processing rejects forged processedBy', async () => {
      await seedDoc('eventRegistrations', 'ereg-audit-pending-2', {
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      });
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-audit-pending-2').update({
        status: 'attended',
        processedBy: 'fake-uid',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    // =========================================================================
    // SECTION O: ANO/CTO MULTI-INSTITUTION SCOPE & BOUNDARY DEFENSE (Phase 2C.3S)
    // =========================================================================
    console.log('\n--- SECTION O: ANO/CTO Multi-Institution Scope Verification ---');

    const anoSXCDb = getANODb('ano-sxc-1', 'wb-bat-01', 'inst-sxc-01');

    await test('O.1: ANO can mark attendance for cadet in own institution', async () => {
      await assertSucceeds(anoSXCDb.collection('attendance').doc('att-ano-own').set({
        uid: 'cadet-wb-01',
        date: '2026-11-26',
        status: 'present',
        markedBy: 'ano-sxc-1',
        battalionId: 'wb-bat-01'
      }));
    });

    await test('O.2: ANO cannot mark attendance for cadet in different institution within same battalion (Cross-Institution Defense)', async () => {
      await assertFails(anoSXCDb.collection('attendance').doc('att-ano-diff-inst').set({
        uid: 'cadet-wb-02', // belongs to inst-presidency-01
        date: '2026-11-26',
        status: 'present',
        markedBy: 'ano-sxc-1',
        battalionId: 'wb-bat-01'
      }));
    });

    await test('O.3: ANO cannot mark attendance for cadet in another battalion', async () => {
      await assertFails(anoSXCDb.collection('attendance').doc('att-ano-diff-bat').set({
        uid: 'cadet-dl-01', // belongs to dl-bat-02
        date: '2026-11-26',
        status: 'present',
        markedBy: 'ano-sxc-1',
        battalionId: 'dl-bat-02'
      }));
    });

    await test('O.4: ANO cannot read private user dossier of cadets in own or other institutions (Dossier Privacy)', async () => {
      await assertFails(anoSXCDb.collection('users').doc('cadet-wb-01').get());
      await assertFails(anoSXCDb.collection('users').doc('cadet-wb-02').get());
      await assertFails(anoSXCDb.collection('users').doc('cadet-dl-01').get());
      await assertFails(anoSXCDb.collection('users').get());
    });

    await test('O.5: ANO cannot read or list camp registrations', async () => {
      await assertFails(anoSXCDb.collection('registrations').doc('reg-audit-accepted-1').get());
      await assertFails(anoSXCDb.collection('registrations').get());
      await assertFails(anoSXCDb.collection('registrations').where('campId', '==', 'camp-wb-01').get());
    });

    await test('O.6: ANO cannot read or list auditLogs', async () => {
      await assertFails(anoSXCDb.collection('auditLogs').doc('log-wb-01').get());
      await assertFails(anoSXCDb.collection('auditLogs').get());
    });

    await test('O.7: ANO can read shared battalion camps in own battalion', async () => {
      await assertSucceeds(anoSXCDb.collection('camps').doc('camp-wb-01').get());
    });

    await test('O.8: ANO cannot read camps in another battalion', async () => {
      await assertFails(anoSXCDb.collection('camps').doc('camp-dl-01').get());
    });

    await test('O.9: ANO can read institutions within own battalion', async () => {
      await assertSucceeds(anoSXCDb.collection('institutions').doc('inst-sxc-01').get());
      await assertSucceeds(anoSXCDb.collection('institutions').doc('inst-presidency-01').get());
    });

    await test('O.10: ANO cannot read institutions in another battalion', async () => {
      await assertFails(anoSXCDb.collection('institutions').doc('inst-du-01').get());
    });

    // =========================================================================
    // SECTION P: REGISTRATION LIST-QUERY VERIFICATION (Phase 2C.3S)
    // =========================================================================
    console.log('\n--- SECTION P: Registration List-Query Verification ---');

    await test('P.1: Command Officer can query registrations with where("campId", "==", campId) for own battalion camp', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-wb-01').get());
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-wb-01').get());
    });

    await test('P.2: Command Officer query with where("campId", "==", campId) for another battalion camp is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-dl-01').get());
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-dl-01').get());
    });

    await test('P.3: Command Officer query for forged or nonexistent camp ID is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-nonexistent-99').get());
    });

    await test('P.4: Command Officer unscoped registrations query is rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').get());
    });

    await test('P.5: Cadet can query registrations constrained to own uid', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').where('uid', '==', 'cadet-wb-01').get());
    });

    await test('P.6: Cadet cannot query registrations for another cadet uid or unconstrained campId', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').where('uid', '==', 'cadet-wb-02').get());
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-wb-01').get());
    });

    // =========================================================================
    // SECTION Q: REGISTRATION SCOPE INTEGRITY & PARENT-DERIVED AUTHORIZATION (Phase 2C.3T)
    // =========================================================================
    console.log('\n--- SECTION Q: Registration Scope Integrity & Split-Brain Defense ---');

    // Split-brain doc 1: registration claims wb-bat-01, but parent camp is camp-dl-01 (Delhi)
    await seedDoc('registrations', 'reg-split-claim-wb-parent-dl', {
      uid: 'cadet-wb-01',
      campId: 'camp-dl-01',
      status: 'pending',
      battalionId: 'wb-bat-01'
    });

    // Split-brain doc 2: registration claims dl-bat-02, but parent camp is camp-wb-01 (Bengal)
    await seedDoc('registrations', 'reg-split-claim-dl-parent-wb', {
      uid: 'cadet-wb-01',
      campId: 'camp-wb-01',
      status: 'pending',
      battalionId: 'dl-bat-02'
    });

    // Event split-brain doc
    await seedDoc('eventRegistrations', 'ereg-split-claim-wb-parent-dl', {
      uid: 'cadet-wb-01',
      eventId: 'event-dl-01',
      status: 'pending',
      battalionId: 'wb-bat-01'
    });

    // Seed event in dl-bat-02
    await seedDoc('events', 'event-dl-01', {
      name: 'Delhi Parade',
      date: '2027-01-26T08:00:00.000Z',
      battalionId: 'dl-bat-02',
      createdBy: 'co-dl-1',
      createdAt: '2026-11-25T00:00:00.000Z'
    });

    await test('Q.1: Cadet registration creation with matching parent camp battalion succeeds', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-valid').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.2: Cadet registration creation without battalionId succeeds (parent camp is authoritative)', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-no-bat').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.3: Cadet registration creation with forged battalionId (disagreeing with parent camp) is rejected', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-forged').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01', // belongs to wb-bat-01
        status: 'pending',
        battalionId: 'dl-bat-02', // forged disagreement
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.4: Cadet registration creation with battalionId A for parent camp in battalion B is rejected', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-cross-bat').set({
        uid: 'cadet-wb-01',
        campId: 'camp-dl-01', // belongs to dl-bat-02
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.5: Cadet registration creation for nonexistent parent camp is rejected', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-no-camp').set({
        uid: 'cadet-wb-01',
        campId: 'camp-nonexistent-99',
        status: 'pending',
        battalionId: 'wb-bat-01'
      }));
    });

    await test('Q.6: Cadet registration creation attempting to inject non-pending status or processedBy is rejected', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-inj-status').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'accepted'
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-create-inj-proc').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        processedBy: 'cadet-wb-01'
      }));
    });

    await test('Q.7: Split-Brain Defense: Registration claiming wb-bat-01 with parent camp dl-bat-02 CANNOT be read by CO of wb-bat-01', async () => {
      // Despite doc having battalionId: 'wb-bat-01', parent camp is 'dl-bat-02'. Parent camp is authoritative.
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-split-claim-wb-parent-dl').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-split-claim-wb-parent-dl').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.8: Split-Brain Defense: Registration claiming dl-bat-02 with parent camp wb-bat-01 CAN be read/updated by CO of wb-bat-01, but NOT CO of dl-bat-02', async () => {
      // Parent camp is 'wb-bat-01'. CO of wb-bat-01 is authoritative.
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-split-claim-dl-parent-wb').get());
      await assertFails(getCODb('co-dl-1', 'dl-bat-02').collection('registrations').doc('reg-split-claim-dl-parent-wb').get());
      await assertFails(getCODb('co-dl-1', 'dl-bat-02').collection('registrations').doc('reg-split-claim-dl-parent-wb').update({
        status: 'accepted',
        processedBy: 'co-dl-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.9: Registration update rejecting altered campId during processing', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-split-claim-dl-parent-wb').update({
        campId: 'camp-dl-01',
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.10: Registration update rejecting altered denormalized battalionId during processing', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-split-claim-dl-parent-wb').update({
        battalionId: 'wb-bat-01',
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.11: Event registration creation with matching parent event battalion succeeds', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-create-valid').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.12: Event registration creation with forged battalionId is rejected', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-create-forged').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'dl-bat-02'
      }));
    });

    await test('Q.13: Event registration creation for nonexistent parent event is rejected', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-create-no-ev').set({
        uid: 'cadet-wb-01',
        eventId: 'event-nonexistent-99',
        status: 'pending',
        battalionId: 'wb-bat-01'
      }));
    });

    await test('Q.14: Event split-brain: Event registration claiming wb-bat-01 for parent event dl-bat-02 is denied to CO of wb-bat-01', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-split-claim-wb-parent-dl').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-split-claim-wb-parent-dl').update({
        status: 'attended',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('Q.15: Event registration immutable eventId and battalionId cannot be changed during processing', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-create-valid').update({
        eventId: 'event-dl-01',
        status: 'attended',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-create-valid').update({
        battalionId: 'dl-bat-02',
        status: 'attended',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    // =========================================================================
    // SECTION R: REGISTRATION CREATION TIMESTAMP INTEGRITY (Phase 2C.3U)
    // =========================================================================
    console.log('\n--- SECTION R: Registration Creation Timestamp Integrity ---');

    await test('R.1: Camp registration creation accepts genuine serverTimestamp() and optional omitted createdAt', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-ts-server').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-ts-omitted').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      }));
    });

    await test('R.2: Camp registration creation rejects ISO strings, arbitrary strings, numbers, and stale Timestamps', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-ts-iso').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: new Date().toISOString()
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-ts-arb').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: 'not-a-timestamp'
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-ts-num').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: Date.now()
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-ts-past').set({
        uid: 'cadet-wb-01',
        campId: 'camp-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.Timestamp.fromMillis(1700000000000)
      }));
    });

    await test('R.3: Event registration creation accepts genuine serverTimestamp() and optional omitted createdAt', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-ts-server').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-ts-omitted').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01'
      }));
    });

    await test('R.4: Event registration creation rejects ISO strings, arbitrary strings, numbers, and stale Timestamps', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-ts-iso').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: new Date().toISOString()
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-ts-arb').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: 'forged-time'
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-ts-num').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: 1700000000000
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-ts-past').set({
        uid: 'cadet-wb-01',
        eventId: 'event-wb-01',
        status: 'pending',
        battalionId: 'wb-bat-01',
        createdAt: firebase.firestore.Timestamp.fromMillis(1700000000000)
      }));
    });

    // =========================================================================
    // SECTION S: EVENT-REGISTRATION QUERIES & PARENT HELPER BOUNDARIES (Phase 2C.3U)
    // =========================================================================
    console.log('\n--- SECTION S: Event-Registration Queries & Parent Helper Integrity ---');

    // Seed malformed / scope-less parent documents and split-brain event registrations
    await seedDoc('camps', 'camp-malformed-no-bat', {
      name: 'Malformed Camp Missing Battalion',
      createdBy: 'co-1'
    });
    await seedDoc('camps', 'camp-malformed-nonstring-bat', {
      name: 'Malformed Camp Numeric Battalion',
      battalionId: 12345,
      createdBy: 'co-1'
    });
    await seedDoc('events', 'event-malformed-no-bat', {
      name: 'Malformed Event Missing Battalion',
      date: '2027-02-01T08:00:00.000Z'
    });
    await seedDoc('events', 'event-malformed-nonstring-bat', {
      name: 'Malformed Event Numeric Battalion',
      battalionId: 999
    });

    // Event registration missing denormalized battalionId, belonging to event-wb-01 (valid wb-bat-01 parent)
    await seedDoc('eventRegistrations', 'ereg-no-denorm-wb', {
      uid: 'cadet-wb-01',
      eventId: 'event-wb-01',
      status: 'pending'
    });
    // Event registration claiming dl-bat-02, belonging to event-wb-01 (parent wb-bat-01 is authoritative)
    await seedDoc('eventRegistrations', 'ereg-split-claim-dl-parent-wb', {
      uid: 'cadet-wb-01',
      eventId: 'event-wb-01',
      status: 'pending',
      battalionId: 'dl-bat-02'
    });
    // Event registrations pointing to malformed / missing parent events
    await seedDoc('eventRegistrations', 'ereg-missing-parent', {
      uid: 'cadet-wb-01',
      eventId: 'event-does-not-exist',
      status: 'pending',
      battalionId: 'wb-bat-01'
    });
    await seedDoc('eventRegistrations', 'ereg-malformed-parent', {
      uid: 'cadet-wb-01',
      eventId: 'event-malformed-no-bat',
      status: 'pending',
      battalionId: 'wb-bat-01'
    });
    await seedDoc('registrations', 'reg-malformed-parent', {
      uid: 'cadet-wb-01',
      campId: 'camp-malformed-no-bat',
      status: 'pending',
      battalionId: 'wb-bat-01'
    });

    await test('S.1: Command Officer (CO & Adam Officer) can list eventRegistrations constrained to eventId in own battalion', async () => {
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-wb-01').get());
      await assertSucceeds(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-wb-01').get());
    });

    await test('S.2: Command Officer cannot list eventRegistrations for eventId in another battalion', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-dl-01').get());
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-dl-01').get());
    });

    await test('S.3: Multi-battalion eventRegistrations query (in across battalions) and unscoped query are rejected', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', 'in', ['event-wb-01', 'event-dl-01']).get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').get());
    });

    await test('S.4: Cadet can query own eventRegistrations constrained to own uid', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').where('uid', '==', 'cadet-wb-01').get());
    });

    await test('S.5: Cadet cannot query another cadet eventRegistrations or unconstrained eventId', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').where('uid', '==', 'cadet-wb-02').get());
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-wb-01').get());
    });

    await test('S.6: Missing or malformed/scope-less parent events fail closed on create, get, list, and update', async () => {
      // Create against malformed parent events
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-bad-p1').set({
        uid: 'cadet-wb-01',
        eventId: 'event-malformed-no-bat',
        status: 'pending',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('eventRegistrations').doc('ereg-bad-p2').set({
        uid: 'cadet-wb-01',
        eventId: 'event-malformed-nonstring-bat',
        status: 'pending',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      // Query / get / update against missing or malformed parent events
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-does-not-exist').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-malformed-no-bat').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').where('eventId', '==', 'event-malformed-nonstring-bat').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-missing-parent').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-malformed-parent').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-malformed-parent').update({
        status: 'attended',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('S.7: Event registrations with missing or conflicting denormalized battalionId enforce parent event scope', async () => {
      // CO of wb-bat-01 can read both (parent event is wb-bat-01)
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-no-denorm-wb').get());
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('eventRegistrations').doc('ereg-split-claim-dl-parent-wb').get());
      // CO of dl-bat-02 CANNOT read or update ereg-split-claim-dl-parent-wb even though denormalized battalionId says dl-bat-02
      await assertFails(getCODb('co-dl-1', 'dl-bat-02').collection('eventRegistrations').doc('ereg-split-claim-dl-parent-wb').get());
      await assertFails(getCODb('co-dl-1', 'dl-bat-02').collection('eventRegistrations').doc('ereg-split-claim-dl-parent-wb').update({
        status: 'attended',
        processedBy: 'co-dl-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('S.8: Missing or malformed/scope-less parent camps fail closed on create, get, list, and update', async () => {
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-bad-c1').set({
        uid: 'cadet-wb-01',
        campId: 'camp-malformed-no-bat',
        status: 'pending',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01').collection('registrations').doc('reg-bad-c2').set({
        uid: 'cadet-wb-01',
        campId: 'camp-malformed-nonstring-bat',
        status: 'pending',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-malformed-no-bat').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').where('campId', '==', 'camp-malformed-nonstring-bat').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-malformed-parent').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('registrations').doc('reg-malformed-parent').update({
        status: 'accepted',
        processedBy: 'co-1',
        processedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    // =========================================================================
    // SECTION T: SELF-ACCESS HARDENING & PRIVATE PROFILES (Phase 2C.5B)
    // =========================================================================
    console.log('\n--- SECTION T: Self-Access Hardening & Private Profiles ---');

    await seedDoc('users', 'guardian-self-1', {
      id: 'guardian-self-1',
      displayName: 'Guardian One',
      role: 'guardian',
      battalionId: 'wb-bat-01'
    });
    await seedDoc('users', 'admin-legacy', {
      id: 'admin-legacy',
      displayName: 'Legacy Admin',
      role: 'admin',
      battalionId: 'wb-bat-01'
    });
    await seedDoc('users', 'co-self-1', {
      id: 'co-self-1',
      displayName: 'CO One',
      role: 'co',
      battalionId: 'wb-bat-01'
    });

    await seedDoc('privateProfiles', 'cadet-wb-01', {
      id: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      phone: '9876543210',
      address: '10 Park Street',
      guardianName: 'Parent One',
      updatedAt: firebase.firestore.Timestamp.fromMillis(1700000000000)
    });
    await seedDoc('privateProfiles', 'guardian-self-1', {
      id: 'guardian-self-1',
      battalionId: 'wb-bat-01',
      phone: '9000000000',
      updatedAt: firebase.firestore.Timestamp.fromMillis(1700000000000)
    });

    await test('T.1: Valid active non-guardian roles can read own /users/{uid} operational profile', async () => {
      await assertSucceeds(getCODb('co-self-1', 'wb-bat-01').collection('users').doc('co-self-1').get());
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('users').doc('cadet-wb-01').get());
    });

    await test('T.2: Guardian cannot read or update own /users/{uid} operational profile', async () => {
      await assertFails(getGuardianDb('guardian-self-1', 'wb-bat-01').collection('users').doc('guardian-self-1').get());
      await assertFails(getGuardianDb('guardian-self-1', 'wb-bat-01').collection('users').doc('guardian-self-1').update({
        displayName: 'Tampered Guardian'
      }));
    });

    await test('T.3: Obsolete, backdoor, and missing/invalid roles cannot read or update own /users/{uid}', async () => {
      await assertFails(getLegacyAdminDb('admin-legacy').collection('users').doc('admin-legacy').get());
      await assertFails(getLegacyAdminDb('admin-legacy').collection('users').doc('admin-legacy').update({
        displayName: 'Tampered Legacy'
      }));
      await assertFails(getOwnerRoleDb('owner-backdoor').collection('users').doc('cadet-wb-01').get());
      const missingRoleDb = testEnv.authenticatedContext('no-role-user', { battalionId: 'wb-bat-01' }).firestore();
      await assertFails(missingRoleDb.collection('users').doc('no-role-user').get());
    });

    await test('T.4: Owner with active non-guardian role can get own /privateProfiles/{uid}', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('privateProfiles').doc('cadet-wb-01').get());
    });

    await test('T.5: Owner can update only approved personal fields on /privateProfiles/{uid} with serverTimestamp()', async () => {
      await assertSucceeds(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('privateProfiles').doc('cadet-wb-01').update({
        phone: '9988776655',
        address: '42 Command Lane',
        guardianName: 'Verified Parent',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('T.6: Owner cannot mutate id, battalionId, role, email, aadharNumber, or unexpected fields on /privateProfiles', async () => {
      const db = getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01');
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        id: 'cadet-wb-02',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        battalionId: 'dl-bat-02',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        role: 'co',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        email: 'spoof@ncc.gov.in',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        aadharNumber: '123412341234',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('T.7: Invalid types and forged timestamps are rejected on /privateProfiles update', async () => {
      const db = getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01');
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        phone: 9988776655,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        phone: '9988776655',
        updatedAt: '2026-12-08T00:00:00.000Z'
      }));
      await assertFails(db.collection('privateProfiles').doc('cadet-wb-01').update({
        phone: '9988776655',
        updatedAt: firebase.firestore.Timestamp.fromMillis(1700000000000)
      }));
    });

    await test('T.8: Other users, CO, and Adam Officer CANNOT read or update another user /privateProfiles/{uid}', async () => {
      await assertFails(getCadetDb('cadet-wb-02', 'wb-bat-01', 'inst-presidency-01').collection('privateProfiles').doc('cadet-wb-01').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('privateProfiles').doc('cadet-wb-01').get());
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('privateProfiles').doc('cadet-wb-01').get());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('privateProfiles').doc('cadet-wb-01').update({
        phone: '0000000000',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('T.9: Guardian CANNOT read or update own or others /privateProfiles/{uid}', async () => {
      await assertFails(getGuardianDb('guardian-self-1', 'wb-bat-01').collection('privateProfiles').doc('guardian-self-1').get());
      await assertFails(getGuardianDb('guardian-self-1', 'wb-bat-01').collection('privateProfiles').doc('cadet-wb-01').get());
      await assertFails(getGuardianDb('guardian-self-1', 'wb-bat-01').collection('privateProfiles').doc('guardian-self-1').update({
        phone: '1111111111',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }));
    });

    await test('T.10: /privateProfiles collection list, client create, and client delete are strictly denied', async () => {
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('privateProfiles').get());
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('privateProfiles').get());
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('privateProfiles').doc('new-pp').set({
        id: 'new-pp',
        battalionId: 'wb-bat-01'
      }));
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('privateProfiles').doc('cadet-wb-01').delete());
      await assertFails(getCODb('co-1', 'wb-bat-01').collection('privateProfiles').doc('cadet-wb-01').delete());
    });

    // =================================================================
    // SECTION U: GUARDIAN LINKS (/guardianLinks/{linkId}) — PHASE 2C.10R-H
    // =================================================================
    console.log('\n--- SECTION U: Guardian Links (/guardianLinks/{linkId}) ---');
    await seedDoc('guardianLinks', 'gl-approved-1', {
      id: 'gl-approved-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'approved',
    });
    await seedDoc('guardianLinks', 'gl-pending-1', {
      id: 'gl-pending-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'pending',
    });
    await seedDoc('guardianLinks', 'gl-other-1', {
      id: 'gl-other-1',
      guardianUid: 'guardian-other-2',
      cadetUid: 'cadet-wb-02',
      battalionId: 'wb-bat-02',
      institutionId: 'inst-other-02',
      status: 'approved',
    });

    await test('U.1: Guardian can get own approved link; pending/other-guardian/list/write are denied', async () => {
      const gDb = getGuardianDb('guardian-self-1', 'wb-bat-01');
      await assertSucceeds(gDb.collection('guardianLinks').doc('gl-approved-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-pending-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-other-1').get());
      await assertFails(gDb.collection('guardianLinks').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-new').set({ id: 'gl-new', status: 'approved' }));
      await assertFails(gDb.collection('guardianLinks').doc('gl-approved-1').update({ status: 'revoked' }));
      await assertFails(gDb.collection('guardianLinks').doc('gl-approved-1').delete());
    });

    await test('U.2: ANO/CTO, Staff, CO scoped reads; Adam Officer, SM, Cadet, cross-battalion/institution denied', async () => {
      await assertSucceeds(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('guardianLinks').doc('gl-approved-1').get());
      await assertFails(getANODb('ano-2', 'wb-bat-01', 'inst-presidency-01').collection('guardianLinks').doc('gl-approved-1').get());
      await assertSucceeds(getCODb('co-1', 'wb-bat-01').collection('guardianLinks').doc('gl-approved-1').get());
      await assertFails(getCODb('co-2', 'wb-bat-02').collection('guardianLinks').doc('gl-approved-1').get());
      await assertSucceeds(getStaffDb('staff-1', 'wb-bat-01').collection('guardianLinks').doc('gl-approved-1').get());
      await assertFails(getAdamOfficerDb('adam-1', 'wb-bat-01').collection('guardianLinks').doc('gl-approved-1').get());
      await assertFails(getSMDb('sm-1', 'wb-bat-01').collection('guardianLinks').doc('gl-approved-1').get());
      await assertFails(getCadetDb('cadet-wb-01', 'wb-bat-01', 'inst-sxc-01').collection('guardianLinks').doc('gl-approved-1').get());
    });

    await seedDoc('guardianLinks', 'gl-rejected-1', {
      id: 'gl-rejected-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'rejected',
    });
    await seedDoc('guardianLinks', 'gl-exception-1', {
      id: 'gl-exception-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'exception_review',
    });
    await seedDoc('guardianLinks', 'gl-revoked-1', {
      id: 'gl-revoked-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'revoked',
    });
    await seedDoc('guardianLinks', 'gl-nostatus-1', {
      id: 'gl-nostatus-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
    });

    await test('U.3: Guardian denied for rejected/exception_review/revoked/missing-status and constrained list queries', async () => {
      const gDb = getGuardianDb('guardian-self-1', 'wb-bat-01');
      await assertFails(gDb.collection('guardianLinks').doc('gl-rejected-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-exception-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-revoked-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-nostatus-1').get());
      await assertFails(gDb.collection('guardianLinks').where('guardianUid', '==', 'guardian-self-1').get());
    });

    await seedDoc('guardianLinks', 'gl-noguardian-1', {
      id: 'gl-noguardian-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'approved',
    });
    await seedDoc('guardianLinks', 'gl-badstatus-1', {
      id: 'gl-badstatus-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sxc-01',
      status: 'active',
    });
    await seedDoc('guardianLinks', 'gl-emptyscope-1', {
      id: 'gl-emptyscope-1',
      guardianUid: 'guardian-self-1',
      cadetUid: 'cadet-wb-01',
      battalionId: '',
      institutionId: '',
      status: 'approved',
    });

    await test('U.4: Missing guardianUid, invalid status, empty scope, and collectionGroup query are denied', async () => {
      const gDb = getGuardianDb('guardian-self-1', 'wb-bat-01');
      await assertFails(gDb.collection('guardianLinks').doc('gl-noguardian-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-badstatus-1').get());
      await assertFails(gDb.collection('guardianLinks').doc('gl-emptyscope-1').get());
      await assertFails(getANODb('ano-1', 'wb-bat-01', 'inst-sxc-01').collection('guardianLinks').doc('gl-emptyscope-1').get());
      await assertFails(gDb.collectionGroup('guardianLinks').get());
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
  console.error('Test Suite Runner Fatal Error:', err);
  process.exit(1);
});
