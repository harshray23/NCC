import { assertIsolatedEmulatorEnv } from '../src/scripts/privacy-migration/env-guard';
import { InMemoryMigrationStore, runPrivacyMigration } from '../src/scripts/privacy-migration/engine';
import { buildSyntheticHistoricalFixtures } from '../src/scripts/privacy-migration/fixtures';
import { reconcileMigrationEntries } from '../src/scripts/privacy-migration/reconcile';
import { renderMarkdownReport } from '../src/scripts/privacy-migration/reporter';
import { assertValidTransition, type FailureInjectionPoint } from '../src/scripts/privacy-migration/schema';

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
  console.log('   PHASE 2C.7 — PRIVACY MIGRATION REHEARSAL TEST SUITE');
  console.log('=================================================================');

  await test('1.1: Environment guard rejects missing --synthetic, non-demo, prod-looking, missing emulatorHost, and failed connectivity', async () => {
    let rejected = 0;
    for (const opts of [
      { syntheticFlag: false, projectId: 'demo-ncc-rules-test', emulatorHost: '127.0.0.1:8080' },
      { syntheticFlag: true, projectId: 'ncc-staging', emulatorHost: '127.0.0.1:8080' },
      { syntheticFlag: true, projectId: 'ncc-prod-01', emulatorHost: '127.0.0.1:8080' },
      { syntheticFlag: true, projectId: 'demo-ncc-rules-test', emulatorHost: '' },
      { syntheticFlag: true, projectId: 'demo-ncc-rules-test', emulatorHost: '127.0.0.1:8080', verifyConnectivity: async () => false },
    ]) {
      try {
        await assertIsolatedEmulatorEnv(opts);
      } catch {
        rejected++;
      }
    }
    assert(rejected === 5, `Expected 5 rejections, got ${rejected}`);
    const ok = await assertIsolatedEmulatorEnv({
      syntheticFlag: true,
      projectId: 'demo-ncc-rules-test',
      emulatorHost: '127.0.0.1:8080',
      verifyConnectivity: async () => true,
    });
    assert(ok.projectId === 'demo-ncc-rules-test', 'Valid isolated env accepted');
  });

  await test('1.2: State machine rejects invalid transitions', () => {
    let threw = false;
    try {
      assertValidTransition('QUARANTINED', 'VERIFIED');
    } catch {
      threw = true;
    }
    assert(threw, 'QUARANTINED -> VERIFIED must fail closed');
  });

  await test('2.1: Dry-run discovers all 25 synthetic fixtures, quarantines invalid/conflicting, leaves store untouched', async () => {
    const store = createSeededStore();
    const initialPPCount = store.privateProfiles.size;
    const entries = await runPrivacyMigration(store, { mode: 'dry-run' });
    const summary = reconcileMigrationEntries(entries, 'dry-run');

    assert(summary.discovered === 25, `Expected 25 discovered, got ${summary.discovered}`);
    assert(summary.balanced, 'Reconciliation must balance');
    assert(summary.aadhaarDetected === 1, 'Must detect 1 Aadhaar record');
    assert(summary.obsoleteRoles === 2, 'Must quarantine 2 obsolete roles (admin, manager)');
    assert(store.privateProfiles.size === initialPPCount, 'Dry-run must not write privateProfiles');
    assert(store.migrationStatus.size === 0, 'Dry-run must not write migrationStatus');
  });

  await test('2.2: Synthetic apply creates privateProfiles, excludes Aadhaar/email/unknown, preserves identical', async () => {
    const store = createSeededStore();
    const entries = await runPrivacyMigration(store, { mode: 'apply' });
    const summary = reconcileMigrationEntries(entries, 'apply');

    assert(summary.balanced, 'Apply reconciliation must balance');
    const aadhaarPP = await store.getPrivateProfile('syn-aadhaar-23');
    assert(Boolean(aadhaarPP), 'Eligible Aadhaar record must get privateProfile');
    assert(!('aadharNumber' in aadhaarPP!), 'Aadhaar must be excluded from privateProfile');
    assert(!('email' in aadhaarPP!), 'Email must be excluded from privateProfile');
    assert(aadhaarPP!.phone === '9000000023', 'Approved phone must be migrated');

    const conflictPP = await store.getPrivateProfile('syn-conflict-phone-21');
    assert(conflictPP!.phone === '9999999999', 'Conflicting privateProfile must NOT be overwritten');

    const md = renderMarkdownReport({
      generatedAt: new Date().toISOString(),
      mode: 'apply',
      projectId: 'demo-ncc-rules-test',
      summary,
      records: entries,
    });
    assert(!md.includes('000011112222'), 'Report must never contain synthetic Aadhaar value');
    assert(!md.includes('9000000023'), 'Report must never contain private phone number');
  });

  await test('3.1: Idempotency — second apply produces zero timestamp churn and zero duplicate writes', async () => {
    const store = createSeededStore();
    await runPrivacyMigration(store, { mode: 'apply' });
    const tsBefore = (await store.getPrivateProfile('syn-co-01'))!.updatedAt;

    const secondEntries = await runPrivacyMigration(store, { mode: 'apply' });
    const summary = reconcileMigrationEntries(secondEntries, 'apply');
    const tsAfter = (await store.getPrivateProfile('syn-co-01'))!.updatedAt;

    assert(tsBefore === tsAfter, 'Second apply must not churn updatedAt on unchanged verified records');
    assert(summary.verified === 0, 'Second apply must have 0 newly verified records');
    assert(summary.unchanged > 0, 'Second apply must report unchanged records');
  });

  await test('4.1: Deterministic failure injection (all 6 points) and safe retry', async () => {
    const points: FailureInjectionPoint[] = [
      'BEFORE_VALIDATION',
      'AFTER_VALIDATION',
      'BEFORE_PRIVATE_WRITE',
      'AFTER_WRITE_BEFORE_VERIFY',
      'WHILE_RECORDING_STATUS',
    ];
    for (const point of points) {
      const store = createSeededStore();
      const entries = await runPrivacyMigration(store, {
        mode: 'apply',
        injectFailure: { recordId: 'syn-co-01', point },
      });
      const failedEntry = entries.find((e) => e.recordId === 'syn-co-01');
      assert(failedEntry?.migrationState === 'FAILED', `Expected FAILED for ${point}`);

      const retryEntries = await runPrivacyMigration(store, { mode: 'retry' });
      const retried = retryEntries.find((e) => e.recordId === 'syn-co-01');
      assert(retried?.migrationState === 'VERIFIED', `Expected VERIFIED after retry for ${point}`);
    }

    // Reconciliation failure injection
    const store = createSeededStore();
    let recThrew = false;
    try {
      await runPrivacyMigration(store, {
        mode: 'apply',
        injectFailure: { recordId: 'syn-co-01', point: 'DURING_RECONCILIATION' },
      });
    } catch {
      recThrew = true;
    }
    assert(recThrew, 'DURING_RECONCILIATION must throw');
  });

  await test('5.1: Rollback restores exact pre-apply state (full deep snapshot), preserves pre-existing profiles, and is safe to repeat', async () => {
    const store = createSeededStore();
    const snapshot = (s: InMemoryMigrationStore) =>
      JSON.stringify({
        users: Array.from(s.users.entries()).sort(([a], [b]) => a.localeCompare(b)),
        privateProfiles: Array.from(s.privateProfiles.entries()).sort(([a], [b]) => a.localeCompare(b)),
      });
    const preApplySnapshot = snapshot(store);

    await runPrivacyMigration(store, { mode: 'apply' });
    assert(snapshot(store) !== preApplySnapshot, 'Apply should have mutated synthetic privateProfiles');

    const rb1 = await runPrivacyMigration(store, { mode: 'rollback' });
    reconcileMigrationEntries(rb1, 'rollback');
    assert(snapshot(store) === preApplySnapshot, 'Rollback must restore exact pre-apply users + privateProfiles snapshot');

    // Repeated rollback is safe no-op
    const rb2 = await runPrivacyMigration(store, { mode: 'rollback' });
    reconcileMigrationEntries(rb2, 'rollback');
    assert(snapshot(store) === preApplySnapshot, 'Repeated rollback must preserve exact pre-apply snapshot');
  });

  console.log('=================================================================');
  console.log(`   PRIVACY MIGRATION SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');
  if (failed > 0) process.exit(1);
}

main();
