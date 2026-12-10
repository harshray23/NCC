import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { assertIsolatedEmulatorEnv } from './env-guard';
import { InMemoryMigrationStore, runPrivacyMigration } from './engine';
import { buildSyntheticHistoricalFixtures } from './fixtures';
import { reconcileMigrationEntries } from './reconcile';
import { renderMarkdownReport, type MigrationReportBundle } from './reporter';
import type { FailureInjectionPoint } from './schema';

function parseArgs(argv: string[]) {
  const syntheticFlag = argv.includes('--synthetic');
  let mode: 'dry-run' | 'apply' | 'retry' | 'rollback' = 'dry-run';
  if (argv.includes('--apply')) mode = 'apply';
  else if (argv.includes('--retry')) mode = 'retry';
  else if (argv.includes('--rollback')) mode = 'rollback';

  const injectArg = argv.find((a) => a.startsWith('--inject-failure='));
  let injectFailure: { recordId: string; point: FailureInjectionPoint } | undefined;
  if (injectArg) {
    const [, val] = injectArg.split('=');
    const [point, recordId] = val.split(':');
    injectFailure = { point: point as FailureInjectionPoint, recordId: recordId || 'syn-co-01' };
  }

  const reportDirArg = argv.find((a) => a.startsWith('--report-dir='));
  const reportDir = reportDirArg ? reportDirArg.split('=')[1] : undefined;

  return { syntheticFlag, mode, injectFailure, reportDir };
}

function checkTcpConnectivity(hostPort: string): Promise<boolean> {
  const [host, portStr] = hostPort.split(':');
  const port = Number(portStr);
  if (!host || !port) return Promise.resolve(false);
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    socket.setTimeout(1500);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function main() {
  const { syntheticFlag, mode, injectFailure, reportDir } = parseArgs(process.argv.slice(2));
  const env = await assertIsolatedEmulatorEnv({
    syntheticFlag,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'demo-ncc-rules-test',
    verifyConnectivity: () => checkTcpConnectivity(process.env.FIRESTORE_EMULATOR_HOST || ''),
  });

  console.log(`[PRIVACY_MIGRATION] Isolated target: project=${env.projectId}, emulator=${env.emulatorHost}, mode=${mode}`);

  const store = new InMemoryMigrationStore();
  for (const f of buildSyntheticHistoricalFixtures()) {
    store.users.set(f.docId, f.data);
    if (f.existingPrivateProfile) {
      store.privateProfiles.set(f.docId, f.existingPrivateProfile);
    }
  }

  const records = await runPrivacyMigration(store, { mode, injectFailure });
  const summary = reconcileMigrationEntries(records, mode);

  const bundle: MigrationReportBundle = {
    generatedAt: new Date().toISOString(),
    mode,
    projectId: env.projectId,
    summary,
    records,
  };

  if (reportDir) {
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(path.join(reportDir, `migration-${mode}.json`), JSON.stringify(bundle, null, 2));
    fs.writeFileSync(path.join(reportDir, `migration-${mode}.md`), renderMarkdownReport(bundle));
  }

  console.log(JSON.stringify(summary, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[PRIVACY_MIGRATION_FAILED]', err.message);
    process.exit(1);
  });
}
