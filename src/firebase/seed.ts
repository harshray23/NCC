import * as dotenv from 'dotenv';

// Load environment variables for validation before any Firebase services are loaded
dotenv.config();

/**
 * FAIL-CLOSED HARDENED DATABASE SEED SCRIPT
 *
 * Security Architecture & Boundaries:
 * 1. Pre-initialization Validation: All safety checks execute BEFORE Firebase Admin SDK is loaded.
 * 2. Independent Production Rejection: Known production project IDs and production naming patterns
 *    are rejected unconditionally, regardless of NODE_ENV or configuration flags.
 * 3. Explicit Development Allowlist: Only project IDs explicitly listed in the approved allowlist
 *    (or running against local Firebase Emulator) are permitted to proceed.
 * 4. Explicit Opt-In: Requires ALLOW_DATABASE_SEED=true.
 * 5. Zero Credential Fallbacks: Rejects missing, empty, or short (<8 chars) credentials.
 * 6. Non-Destructive Dry-Run Support: Allows end-to-end security verification without database writes.
 * 7. Zero Credential Logging: Never prints passwords, emails, or personal identifiers.
 */

// Explicit list of known production projects that must NEVER be seeded
const BLOCKED_PRODUCTION_PROJECT_IDS = [
  'studio-8732329986-33548',
  'ncc-command-prod',
  'ncc-portal-production',
  'ncc-production',
];

// Approved development and isolated test project IDs
const BUILTIN_APPROVED_DEV_PROJECT_IDS = [
  'demo-ncc-dev',
  'ncc-management-dev',
  'ncc-dev-test',
  'ncc-local-dev',
];

export async function validateSeedEnvironment(): Promise<{
  projectId: string;
  isEmulator: boolean;
  isDryRun: boolean;
  credentials: {
    cadet: { displayName: string; regNo: string; email: string; password: string };
    admin: { displayName: string; email: string; password: string };
    manager: { displayName: string; email: string; password: string };
  };
}> {
  console.log('=== [SEED SECURITY VALIDATION] INITIATED ===');

  // Check 1: Block explicit production NODE_ENV
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SECURITY VIOLATION: Database seed script cannot execute when NODE_ENV is "production".');
  }

  // Check 2: Require explicit opt-in flag
  if (process.env.ALLOW_DATABASE_SEED !== 'true') {
    throw new Error(
      'SECURITY REJECTION: ALLOW_DATABASE_SEED=true is required to execute this script.\n' +
      'This flag prevents accidental execution during builds, tests, or application startup.'
    );
  }

  // Check 3: Extract and validate Firebase Project ID
  const currentProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (!currentProjectId) {
    throw new Error('CONFIGURATION ERROR: FIREBASE_PROJECT_ID is not configured in environment.');
  }

  // Check 4: Independent Production Blocklist Verification
  const isBlockedProd =
    BLOCKED_PRODUCTION_PROJECT_IDS.includes(currentProjectId) ||
    currentProjectId.endsWith('-prod') ||
    currentProjectId.includes('production') ||
    currentProjectId.includes('-prod-');

  if (isBlockedProd) {
    throw new Error(
      `CRITICAL SECURITY REJECTION: Target project "${currentProjectId}" is identified as a PRODUCTION project.\n` +
      `Seeding is permanently blocked on production projects to protect live operational data.`
    );
  }

  // Check 5: Emulator Detection & Verification
  const isEmulator = Boolean(
    process.env.FIREBASE_AUTH_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST
  );

  // Check 6: Explicit Development Allowlist Verification
  const configuredAllowlist = process.env.APPROVED_DEV_PROJECT_IDS
    ? process.env.APPROVED_DEV_PROJECT_IDS.split(',').map((id) => id.trim()).filter(Boolean)
    : [];

  const combinedAllowlist = [...new Set([...BUILTIN_APPROVED_DEV_PROJECT_IDS, ...configuredAllowlist])];

  const isDemoProject = currentProjectId.startsWith('demo-');
  const isAllowlisted = combinedAllowlist.includes(currentProjectId);

  if (!isAllowlisted && !(isEmulator && isDemoProject)) {
    throw new Error(
      `SECURITY REJECTION: Target Firebase Project "${currentProjectId}" is NOT in the approved development allowlist.\n` +
      `Approved Development Projects: [${combinedAllowlist.join(', ')}]\n` +
      `If this is a newly provisioned development project, explicitly add it to APPROVED_DEV_PROJECT_IDS in your local environment,\n` +
      `or use the local Firebase Emulator with a "demo-" project ID.`
    );
  }

  // Check 7: Credential Extraction & Validation (Zero Fallbacks)
  const missingEnv: string[] = [];

  const cadetDisplayName = process.env.SEED_CADET_DISPLAY_NAME?.trim();
  const cadetRegNo = process.env.SEED_CADET_REG_NO?.trim();
  const cadetEmail = process.env.SEED_CADET_EMAIL?.trim();
  const cadetPassword = process.env.SEED_CADET_PASSWORD?.trim();

  const adminDisplayName = process.env.SEED_ADMIN_DISPLAY_NAME?.trim();
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD?.trim();

  const managerDisplayName = process.env.SEED_MANAGER_DISPLAY_NAME?.trim();
  const managerEmail = process.env.SEED_MANAGER_EMAIL?.trim();
  const managerPassword = process.env.SEED_MANAGER_PASSWORD?.trim();

  if (!cadetDisplayName) missingEnv.push('SEED_CADET_DISPLAY_NAME');
  if (!cadetRegNo) missingEnv.push('SEED_CADET_REG_NO');
  if (!cadetEmail) missingEnv.push('SEED_CADET_EMAIL');
  if (!cadetPassword) missingEnv.push('SEED_CADET_PASSWORD');

  if (!adminDisplayName) missingEnv.push('SEED_ADMIN_DISPLAY_NAME');
  if (!adminEmail) missingEnv.push('SEED_ADMIN_EMAIL');
  if (!adminPassword) missingEnv.push('SEED_ADMIN_PASSWORD');

  if (!managerDisplayName) missingEnv.push('SEED_MANAGER_DISPLAY_NAME');
  if (!managerEmail) missingEnv.push('SEED_MANAGER_EMAIL');
  if (!managerPassword) missingEnv.push('SEED_MANAGER_PASSWORD');

  if (missingEnv.length > 0) {
    throw new Error(
      `FAIL-CLOSED ERROR: Missing required seed credential variables:\n` +
      missingEnv.map((v) => ` - ${v}`).join('\n') +
      `\nAll seed accounts must be explicitly defined via environment variables. Fallbacks are strictly prohibited.`
    );
  }

  // Check 8: Password Complexity / Length
  const passwords = [
    { label: 'Cadet', pass: cadetPassword! },
    { label: 'Admin', pass: adminPassword! },
    { label: 'Manager', pass: managerPassword! },
  ];
  for (const item of passwords) {
    if (item.pass.length < 8) {
      throw new Error(`VALIDATION ERROR: ${item.label} password must be at least 8 characters long.`);
    }
  }

  const isDryRun =
    process.env.SEED_DRY_RUN === 'true' || process.argv.includes('--dry-run');

  console.log(`[SEED SECURITY CHECK] Target Project: [${currentProjectId}] (Validated against development allowlist)`);
  if (isEmulator) {
    console.log('[SEED SECURITY CHECK] Environment: Local Firebase Emulator detected.');
  }
  if (isDryRun) {
    console.log('[SEED SECURITY CHECK] Mode: Dry-Run enabled. Zero database writes will occur.');
  }

  return {
    projectId: currentProjectId,
    isEmulator,
    isDryRun,
    credentials: {
      cadet: {
        displayName: cadetDisplayName!,
        regNo: cadetRegNo!.toUpperCase(),
        email: cadetEmail!,
        password: cadetPassword!,
      },
      admin: {
        displayName: adminDisplayName!,
        email: adminEmail!,
        password: adminPassword!,
      },
      manager: {
        displayName: managerDisplayName!,
        email: managerEmail!,
        password: managerPassword!,
      },
    },
  };
}

const seedDatabase = async () => {
  // Step 1: Execute all security and safety validations BEFORE importing Firebase Admin SDK
  const config = await validateSeedEnvironment();

  // If running in dry-run mode, exit successfully without importing Admin or touching database
  if (config.isDryRun) {
    console.log('\n=== [SEED DRY-RUN COMPLETE] All pre-flight safety validations passed. Zero writes performed. ===');
    process.exit(0);
  }

  // Step 2: Dynamically import Firebase Admin ONLY after safety validations have succeeded
  const { auth, db } = await import('./admin');
  const { FieldValue } = await import('firebase-admin/firestore');

  if (!auth || !db) {
    console.error('CRITICAL ERROR: Firebase Admin SDK failed to initialize.');
    process.exit(1);
  }

  const { cadet, admin, manager } = config.credentials;

  const usersToSeed = [
    {
      displayName: cadet.displayName,
      regimentalNumber: cadet.regNo,
      email: cadet.email,
      password: cadet.password,
      role: 'cadet' as const,
      year: 1,
      dept: 'CSE',
    },
    {
      displayName: admin.displayName,
      email: admin.email,
      password: admin.password,
      role: 'admin' as const,
    },
    {
      displayName: manager.displayName,
      email: manager.email,
      password: manager.password,
      role: 'manager' as const,
    },
  ];

  for (const userData of usersToSeed) {
    try {
      console.log(`\n[PROVISIONING] Processing role: [${userData.role}]...`);

      let userRecord;
      try {
        userRecord = await auth.getUserByEmail(userData.email);
        console.log(` - Identity verified: Existing account located.`);
      } catch (e: any) {
        if (e.code === 'auth/user-not-found') {
          userRecord = await auth.createUser({
            email: userData.email,
            password: userData.password,
            displayName: userData.displayName,
          });
          console.log(` - Auth record created: Success.`);
        } else {
          throw e;
        }
      }

      await auth.setCustomUserClaims(userRecord.uid, { role: userData.role });
      console.log(` - Security claims assigned: role=${userData.role}`);

      const userDoc: Record<string, any> = {
        displayName: userData.displayName,
        email: userData.email,
        role: userData.role,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        phone: '',
      };

      if (userData.role === 'cadet') {
        userDoc.regimentalNumber = userData.regimentalNumber;
        userDoc.year = userData.year;
        userDoc.dept = userData.dept;
        userDoc.rank = 'CDT';
      }

      await db.collection('users').doc(userRecord.uid).set(userDoc, { merge: true });
      console.log(` - Firestore dossier synchronized: Success.`);
    } catch (error: any) {
      console.error(` - Protocol failure for role [${userData.role}]:`, error.message);
      process.exit(1);
    }
  }

  console.log('\n=== SEED PROTOCOL COMPLETE: All accounts securely initialized ===');
  process.exit(0);
};

// Only auto-execute if run directly from CLI (e.g. npx tsx src/firebase/seed.ts)
if (require.main === module) {
  seedDatabase().catch((err) => {
    console.error('\n[SEED ABORTED]:', err.message);
    process.exit(1);
  });
}
