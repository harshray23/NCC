import * as net from 'net';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { assertIsolatedEmulatorEnv } from './env-guard';
import type { MigrationStatusDoc, MigrationStore } from './engine';

export interface FirestoreAdminStoreOptions {
  syntheticFlag: boolean;
  projectId: string;
  emulatorHost?: string;
  batchSize?: number;
  rateLimitMs?: number;
  maxTransientRetries?: number;
  verifyConnectivity?: () => Promise<boolean>;
}

const TRANSIENT_CODES = new Set(['unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted']);

export function checkEmulatorTcp(hostPort: string): Promise<boolean> {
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

export function isTransientError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return TRANSIENT_CODES.has(code) || msg.includes('transient') || msg.includes('unavailable');
}

export async function withTransientRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
  delayMs = 50
): Promise<{ result: T; retries: number }> {
  let attempt = 0;
  while (true) {
    try {
      const result = await fn();
      return { result, retries: attempt };
    } catch (err) {
      if (!isTransientError(err) || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
}

export class FirestoreAdminMigrationStore implements MigrationStore {
  public readonly batchSize: number;
  public readonly rateLimitMs: number;
  public readonly maxTransientRetries: number;
  private readonly db: Firestore;

  private constructor(db: Firestore, opts: Required<Pick<FirestoreAdminStoreOptions, 'batchSize' | 'rateLimitMs' | 'maxTransientRetries'>>) {
    this.db = db;
    this.batchSize = opts.batchSize;
    this.rateLimitMs = opts.rateLimitMs;
    this.maxTransientRetries = opts.maxTransientRetries;
  }

  static async create(opts: FirestoreAdminStoreOptions): Promise<FirestoreAdminMigrationStore> {
    const emulatorHost = (opts.emulatorHost ?? process.env.FIRESTORE_EMULATOR_HOST ?? '').trim();
    const env = await assertIsolatedEmulatorEnv({
      syntheticFlag: opts.syntheticFlag,
      projectId: opts.projectId,
      emulatorHost,
      verifyConnectivity: opts.verifyConnectivity ?? (() => checkEmulatorTcp(emulatorHost)),
    });

    const batchSize = Math.min(Math.max(1, opts.batchSize ?? 100), 500);
    const rateLimitMs = Math.max(0, opts.rateLimitMs ?? 25);
    const maxTransientRetries = Math.max(0, opts.maxTransientRetries ?? 2);

    process.env.FIRESTORE_EMULATOR_HOST = env.emulatorHost;
    const appName = `privacy-migration-${env.projectId}`;
    const existing = getApps().find((a) => a.name === appName);
    const app: App = existing ?? initializeApp({ projectId: env.projectId }, appName);
    const db = getFirestore(app);

    return new FirestoreAdminMigrationStore(db, { batchSize, rateLimitMs, maxTransientRetries });
  }

  serverTimestamp(): unknown {
    return FieldValue.serverTimestamp();
  }

  async listUsers(): Promise<Array<{ docId: string; data: Record<string, unknown> }>> {
    const { result } = await withTransientRetry(
      () => this.db.collection('users').get(),
      this.maxTransientRetries,
      this.rateLimitMs
    );
    return result.docs.map((d) => ({ docId: d.id, data: d.data() as Record<string, unknown> }));
  }

  async getPrivateProfile(uid: string): Promise<Record<string, unknown> | undefined> {
    const { result } = await withTransientRetry(
      () => this.db.collection('privateProfiles').doc(uid).get(),
      this.maxTransientRetries,
      this.rateLimitMs
    );
    return result.exists ? (result.data() as Record<string, unknown>) : undefined;
  }

  async setPrivateProfile(uid: string, data: Record<string, unknown>): Promise<void> {
    await withTransientRetry(
      () => this.db.collection('privateProfiles').doc(uid).set(data),
      this.maxTransientRetries,
      this.rateLimitMs
    );
  }

  async deletePrivateProfile(uid: string): Promise<void> {
    await withTransientRetry(
      () => this.db.collection('privateProfiles').doc(uid).delete(),
      this.maxTransientRetries,
      this.rateLimitMs
    );
  }

  async getMigrationStatus(uid: string): Promise<MigrationStatusDoc | undefined> {
    const { result } = await withTransientRetry(
      () => this.db.collection('_migrationStatus').doc(uid).get(),
      this.maxTransientRetries,
      this.rateLimitMs
    );
    return result.exists ? (result.data() as MigrationStatusDoc) : undefined;
  }

  async setMigrationStatus(uid: string, status: MigrationStatusDoc): Promise<void> {
    await withTransientRetry(
      () => this.db.collection('_migrationStatus').doc(uid).set(status),
      this.maxTransientRetries,
      this.rateLimitMs
    );
  }
}
