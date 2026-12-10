export interface EnvGuardOptions {
  syntheticFlag: boolean;
  projectId?: string;
  emulatorHost?: string;
  verifyConnectivity?: () => Promise<boolean>;
}

const PRODUCTION_PATTERNS = [/prod/i, /live/i, /ncc-prod/i, /ncc-main/i];

export async function assertIsolatedEmulatorEnv(opts: EnvGuardOptions): Promise<{
  projectId: string;
  emulatorHost: string;
}> {
  if (!opts.syntheticFlag) {
    throw new Error('ENV_GUARD_REJECTED: Explicit --synthetic flag is required.');
  }

  const projectId = (opts.projectId || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').trim();
  if (!projectId) {
    throw new Error('ENV_GUARD_REJECTED: Project ID is missing.');
  }
  if (PRODUCTION_PATTERNS.some((re) => re.test(projectId))) {
    throw new Error(`ENV_GUARD_REJECTED: Production-looking project ID "${projectId}" is strictly prohibited.`);
  }
  if (!projectId.startsWith('demo-')) {
    throw new Error(`ENV_GUARD_REJECTED: Only demo-* project IDs are permitted (got "${projectId}").`);
  }

  const emulatorHost = (opts.emulatorHost || process.env.FIRESTORE_EMULATOR_HOST || '').trim();
  if (!emulatorHost) {
    throw new Error('ENV_GUARD_REJECTED: FIRESTORE_EMULATOR_HOST is missing. Refusing to run.');
  }

  if (opts.verifyConnectivity) {
    const ok = await opts.verifyConnectivity();
    if (!ok) {
      throw new Error(`ENV_GUARD_REJECTED: Cannot verify Firestore Emulator connectivity at ${emulatorHost}.`);
    }
  }

  return { projectId, emulatorHost };
}
