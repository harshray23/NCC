import {
  compareStoreToBackup,
  exportSyntheticBackup,
  restoreAndVerifyBackup,
  verifyBackupIntegrity,
} from '../src/scripts/privacy-migration/backup-restore';
import { InMemoryMigrationStore, runPrivacyMigration } from '../src/scripts/privacy-migration/engine';
import {
  FirestoreAdminMigrationStore,
  withTransientRetry,
} from '../src/scripts/privacy-migration/firestore-admin-store';
import { buildSyntheticHistoricalFixtures } from '../src/scripts/privacy-migration/fixtures';

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`[PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`[FAIL] ${name}\n       ${err?.message || err}`);
    failed++;
  }
}

function createSeededStore(): InMemoryMigrationStore {
  const store = new InMemoryMigrationStore();
  for (const f of buildSyntheticHistoricalFixtures()) {
    store.users.set(f.docId, f.data);
    if (f.existingPrivateProfile) {
      store.privateProfiles.set(f.docId, f.existingPrivateProfile);
    }
  }
  return store;
}

async function main() {
  console.log('=================================================================');
  console.log('   PHASE 2C.9 — MIGRATION SAFETY INFRASTRUCTURE TEST SUITE');
  console.log('=================================================================');

  await test('1.1: FirestoreAdminMigrationStore rejects missing --synthetic, missing emulatorHost, prod ID, and unreachable emulator', async () => {
    let rejected = 0;
    const cases = [
      { syntheticFlag: false, projectId: 'demo-ncc-rules-test', emulatorHost: '127.0.0.1:8080', verifyConnectivity: async () => true },
      { syntheticFlag: true, projectId: 'demo-ncc-rules-test', emulatorHost: '', verifyConnectivity: async () => true },
      { syntheticFlag: true, projectId: 'ncc-prod-01', emulatorHost: '127.0.0.1:8080', verifyConnectivity: async () => true },
      { syntheticFlag: true, projectId: 'demo-ncc-rules-test', emulatorHost: '127.0.0.1:19999', verifyConnectivity: async () => false },
    ];
    for (const c of cases) {
      try {
        await FirestoreAdminMigrationStore.create(c);
      } catch {
        rejected++;
      }
    }
    assert(rejected === 4, `Expected 4 rejections, got ${rejected}`);
  });

  await test('1.2: withTransientRetry retries transient errors and does NOT retry permanent errors', async () => {
    let transientAttempts = 0;
    const res = await withTransientRetry(async () => {
      transientAttempts++;
      if (transientAttempts < 2) {
        const e: any = new Error('transient unavailable');
        e.code = 'unavailable';
        throw e;
      }
      return 'ok';
    }, 2, 1);
    assert(res.result === 'ok' && res.retries === 1, 'Transient error must succeed on retry');

    let permanentAttempts = 0;
    let permThrew = false;
    try {
      await withTransientRetry(async () => {
        permanentAttempts++;
        const e: any = new Error('permission-denied');
        e.code = 'permission-denied';
        throw e;
      }, 2, 1);
    } catch {
      permThrew = true;
    }
    assert(permThrew && permanentAttempts === 1, 'Permanent error must NOT be retried');
  });

  await test('2.1: Backup export, SHA-256 integrity verification, and isolated restore rehearsal succeed', () => {
    const source = createSeededStore();
    const backup = exportSyntheticBackup(source, 'demo-ncc-source');
    assert(verifyBackupIntegrity(backup), 'Backup integrity must be valid');
    assert(backup.users.count === 25, 'Backup must include all 25 users');

    const target = new InMemoryMigrationStore();
    const report = restoreAndVerifyBackup(backup, target, 'demo-ncc-restore');
    assert(report.backupIntegrityValid && report.restoreMatched, 'Restore must match backup exactly');
    assert(report.missingIds.length === 0 && report.extraIds.length === 0 && report.alteredIds.length === 0, 'No mismatches');
  });

  await test('2.2: Backup checksum mismatch and restore over source project are rejected', () => {
    const source = createSeededStore();
    const backup = exportSyntheticBackup(source, 'demo-ncc-source');

    let sameProjThrew = false;
    try {
      restoreAndVerifyBackup(backup, new InMemoryMigrationStore(), 'demo-ncc-source');
    } catch {
      sameProjThrew = true;
    }
    assert(sameProjThrew, 'Must reject restoring over source project');

    backup.users.checksum = 'tampered-checksum';
    assert(!verifyBackupIntegrity(backup), 'Tampered checksum must fail integrity check');
    let tamperedThrew = false;
    try {
      restoreAndVerifyBackup(backup, new InMemoryMigrationStore(), 'demo-ncc-restore');
    } catch {
      tamperedThrew = true;
    }
    assert(tamperedThrew, 'Must reject restore when backup checksum fails');
  });

  await test('2.3: Restore mismatch detection catches missing, extra, and altered documents', () => {
    const source = createSeededStore();
    const backup = exportSyntheticBackup(source, 'demo-ncc-source');
    const target = new InMemoryMigrationStore();
    restoreAndVerifyBackup(backup, target, 'demo-ncc-restore');

    target.users.delete('syn-co-01');
    target.users.set('syn-extra-99', { id: 'syn-extra-99' });
    const altered = target.users.get('syn-sm-03')!;
    altered.displayName = 'Altered Name';

    const report = compareStoreToBackup(backup, target, 'demo-ncc-restore');
    assert(!report.restoreMatched, 'Must detect mismatches');
    assert(report.missingIds.includes('users/syn-co-01'), 'Must detect missing doc');
    assert(report.extraIds.includes('users/syn-extra-99'), 'Must detect extra doc');
    assert(report.alteredIds.includes('users/syn-sm-03'), 'Must detect altered doc');
  });

  await test('3.1: Source /users/{uid} documents remain byte-for-byte identical before and after backfill', async () => {
    const store = createSeededStore();
    const preBackup = exportSyntheticBackup(store, 'demo-ncc-source');

    await runPrivacyMigration(store, { mode: 'apply' });

    const postBackup = exportSyntheticBackup(store, 'demo-ncc-source');
    assert(preBackup.users.checksum === postBackup.users.checksum, 'Source /users checksum must remain identical after backfill');
  });

  console.log('=================================================================');
  console.log(`   INFRASTRUCTURE SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');
  if (failed > 0) process.exit(1);
}

main();
