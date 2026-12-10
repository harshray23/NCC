import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  createCheckpoint,
  loadAndValidateCheckpoint,
  saveCheckpointAtomic,
  verifyCheckpointIntegrity,
} from '../src/scripts/privacy-migration/checkpoint';
import { InMemoryMigrationStore } from '../src/scripts/privacy-migration/engine';
import { buildSyntheticHistoricalFixtures } from '../src/scripts/privacy-migration/fixtures';
import { runPrivacyInventory } from '../src/scripts/privacy-migration/inventory';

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

async function main() {
  console.log('=================================================================');
  console.log('   PHASE 2C.9A — MIGRATION READINESS REMEDIATION TEST SUITE');
  console.log('=================================================================');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncc-cp-'));
  const cpPath = path.join(tmpDir, 'checkpoint.json');

  await test('1.1: Checkpoint creation, atomic save, integrity verification, and safe resume', () => {
    const cp = createCheckpoint({
      runId: 'run-001',
      projectId: 'demo-ncc-rules-test',
      emulatorHost: '127.0.0.1:8080',
      batchSeq: 1,
      lastReconciledRecordId: 'syn-co-01',
      counts: { discovered: 25, eligible: 12, quarantined: 13, applied: 5, verified: 5, failed: 0 },
      completed: false,
    });
    assert(verifyCheckpointIntegrity(cp), 'Checkpoint integrity must be valid');
    saveCheckpointAtomic(cpPath, cp);

    const loaded = loadAndValidateCheckpoint(cpPath, {
      runId: 'run-001',
      projectId: 'demo-ncc-rules-test',
      emulatorHost: '127.0.0.1:8080',
    });
    assert(loaded.batchSeq === 1 && loaded.lastReconciledRecordId === 'syn-co-01', 'Resume must restore exact state');
  });

  await test('1.2: Checkpoint rejects corrupted hash, env mismatch, and duplicate completed run', () => {
    // Env mismatch
    let envThrew = false;
    try {
      loadAndValidateCheckpoint(cpPath, {
        runId: 'run-001',
        projectId: 'demo-other',
        emulatorHost: '127.0.0.1:8080',
      });
    } catch {
      envThrew = true;
    }
    assert(envThrew, 'Must reject checkpoint under different projectId');

    // Duplicate completed run
    const doneCp = createCheckpoint({
      runId: 'run-002',
      projectId: 'demo-ncc-rules-test',
      emulatorHost: '127.0.0.1:8080',
      batchSeq: 2,
      lastReconciledRecordId: 'syn-staff-04',
      counts: { discovered: 25, eligible: 12, quarantined: 13, applied: 12, verified: 12, failed: 0 },
      completed: true,
    });
    saveCheckpointAtomic(cpPath, doneCp);
    let dupThrew = false;
    try {
      loadAndValidateCheckpoint(cpPath, {
        runId: 'run-002',
        projectId: 'demo-ncc-rules-test',
        emulatorHost: '127.0.0.1:8080',
      });
    } catch {
      dupThrew = true;
    }
    assert(dupThrew, 'Must reject duplicate completed run');

    // Corrupted hash
    const raw = JSON.parse(fs.readFileSync(cpPath, 'utf8'));
    raw.counts.verified = 999;
    fs.writeFileSync(cpPath, JSON.stringify(raw));
    let corruptThrew = false;
    try {
      loadAndValidateCheckpoint(cpPath, {
        runId: 'run-003',
        projectId: 'demo-ncc-rules-test',
        emulatorHost: '127.0.0.1:8080',
      });
    } catch {
      corruptThrew = true;
    }
    assert(corruptThrew, 'Must reject corrupted checkpoint');
  });

  await test('2.1: Read-only inventory reports aggregate counts with zero PII and supports pagination', async () => {
    const store = new InMemoryMigrationStore();
    for (const f of buildSyntheticHistoricalFixtures()) {
      store.users.set(f.docId, f.data);
      if (f.existingPrivateProfile) {
        store.privateProfiles.set(f.docId, f.existingPrivateProfile);
      }
    }

    const page1 = await runPrivacyInventory(store, {
      inventoryMode: true,
      syntheticFlag: true,
      projectId: 'demo-ncc-rules-test',
      emulatorHost: '127.0.0.1:8080',
      pageSize: 10,
      cursor: 0,
    });
    assert(page1.totalUsers === 10 && page1.nextCursor === 10, 'Page 1 must return 10 users and cursor=10');

    const full = await runPrivacyInventory(store, {
      inventoryMode: true,
      syntheticFlag: true,
      projectId: 'demo-ncc-rules-test',
      emulatorHost: '127.0.0.1:8080',
    });
    assert(full.totalUsers === 25 && full.nextCursor === null, 'Full scan must return 25 users');
    assert(full.withAadhaarField === 1, 'Must count 1 Aadhaar record');
    assert(full.guardianCandidates >= 1, 'Must count guardian candidates');

    const serialized = JSON.stringify(full);
    assert(!serialized.includes('000011112222'), 'Inventory must never contain Aadhaar value');
    assert(!serialized.includes('9000000001'), 'Inventory must never contain phone number');
    assert(!serialized.includes('co.demo@example.invalid'), 'Inventory must never contain email');
    assert(!serialized.includes('Suresh Kulkarni'), 'Inventory must never contain guardian name');
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log('=================================================================');
  console.log(`   REMEDIATION SUITE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');
  if (failed > 0) process.exit(1);
}

main();
