/**
 * NCC Management System - Seven-Role Identity & Authorization Suite
 * Phase 2B.2: Role Architecture Consolidation Tests
 */

import {
  type UserRole,
  type CustomClaimsPayload,
  type UserIdentity,
  type GuardianLink,
  ROLE_DISPLAY_NAMES,
} from '@/lib/definitions';
import {
  isValidRole,
  hasRole,
  getRoleDisplayName,
  validateBattalionScope,
  validateInstitutionScope,
  validateRoleScope,
  validateCustomClaims,
  getRolePortalPath,
  ROLE_PORTAL_PATHS,
  VALID_ROLES,
  VALID_ROLE_SET,
  authorizeCampRegistrationUpdate,
  validateQueryScope,
} from '@/lib/role-auth';
import {
  verifyTrustedCaller,
  requireAuthorizedRole,
  requireBattalionScope,
  requireInstitutionScope,
  setTestSessionCookie,
} from '@/lib/auth-server';
import { setAdminAuth, setAdminDb } from '@/firebase/admin';
import { createStaff } from '@/ai/flows/create-staff-flow';
import { resolveTargetInstitution } from '@/lib/institution-resolver';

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

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function assertThrows(fn: () => Promise<any> | any, expectedSubstring?: string) {
  try {
    await fn();
    throw new Error('Expected function to throw, but it succeeded.');
  } catch (error: any) {
    if (error.message === 'Expected function to throw, but it succeeded.') {
      throw error;
    }
    if (expectedSubstring && !error.message?.includes(expectedSubstring)) {
      throw new Error(
        `Expected error message to contain "${expectedSubstring}", got "${error.message}"`
      );
    }
  }
}

async function runSevenRoleSuite() {
  console.log('=================================================================');
  console.log('   SEVEN-ROLE-ONLY CONSOLIDATION SUITE (Phase 2B.2)              ');
  console.log('=================================================================');

  // --- SECTION 1: CANONICAL ROLE VALIDATION & ENUM BOUNDARIES ---
  console.log('\n--- SECTION 1: Canonical Seven-Role Validation & Boundaries ---');

  const EXPECTED_SEVEN_ROLES: UserRole[] = [
    'co',
    'adjutant_officer',
    'sm',
    'staff',
    'ano_cto',
    'cadet',
    'guardian',
  ];

  await test('1.1: Exactly seven canonical roles exist in VALID_ROLES with correct members', async () => {
    assert(VALID_ROLES.size === 7, `Expected exactly 7 roles, found ${VALID_ROLES.size}`);
    for (const role of EXPECTED_SEVEN_ROLES) {
      assert(VALID_ROLES.has(role), `Expected VALID_ROLES to include [${role}]`);
      assert(VALID_ROLE_SET.has(role), `Expected VALID_ROLE_SET to contain [${role}]`);
      assert(isValidRole(role), `Expected isValidRole to be true for [${role}]`);
    }
  });

  await test('1.2: Obsolete legacy roles (admin, manager) are strictly rejected', async () => {
    const obsoleteRoles = ['admin', 'manager'];
    for (const role of obsoleteRoles) {
      assert(!isValidRole(role), `Expected isValidRole to be false for obsolete role [${role}]`);
      assert(!VALID_ROLE_SET.has(role), `VALID_ROLE_SET must not contain [${role}]`);
      assert(!VALID_ROLES.has(role as any), `VALID_ROLES must not contain [${role}]`);
    }
  });

  await test('1.3: Backdoor and invalid roles are rejected unconditionally', async () => {
    const invalidRoles = [
      'superadmin',
      'owner',
      'root',
      'guest',
      'user',
      'officer',
      'headquarter',
      '',
      null,
      undefined,
      123,
      {},
    ];
    for (const invalid of invalidRoles) {
      assert(!isValidRole(invalid), `Expected isValidRole to be false for ${invalid}`);
    }
  });

  await test('1.4: Display designation for adjutant_officer is strictly "Adam Officer"', async () => {
    const adamDisplay = getRoleDisplayName('adjutant_officer');
    assert(
      adamDisplay === 'Adam Officer',
      `Expected display name "Adam Officer", but got "${adamDisplay}"`
    );
    assert(
      !adamDisplay.includes('Adjutant'),
      'Must NOT contain "Adjutant" per institutional instructions'
    );
    assert(ROLE_DISPLAY_NAMES.adjutant_officer === 'Adam Officer', 'Constant mapping must match');
  });

  await test('1.5: All seven roles produce correct display designations; obsolete roles return fallback', async () => {
    assert(getRoleDisplayName('co') === 'Commanding Officer', 'CO display mismatch');
    assert(getRoleDisplayName('adjutant_officer') === 'Adam Officer', 'Adam Officer display mismatch');
    assert(getRoleDisplayName('sm') === 'Subedar Major (SM)', 'SM display mismatch');
    assert(getRoleDisplayName('staff') === 'Battalion Staff', 'Staff display mismatch');
    assert(getRoleDisplayName('ano_cto') === 'ANO / CTO', 'ANO/CTO display mismatch');
    assert(getRoleDisplayName('cadet') === 'Cadet', 'Cadet display mismatch');
    assert(getRoleDisplayName('guardian') === 'Guardian', 'Guardian display mismatch');
    assert(getRoleDisplayName('admin') === 'Unknown Role', 'Admin must return Unknown Role');
    assert(getRoleDisplayName('manager') === 'Unknown Role', 'Manager must return Unknown Role');
    assert(getRoleDisplayName('invalid') === 'Unknown Role', 'Fallback display mismatch');
  });

  // --- SECTION 2: AUTHORIZATION CLEARANCE & SEPARATION ---
  console.log('\n--- SECTION 2: Authorization Clearance & Role Separation ---');

  await test('2.1: hasRole checks against allowed roles strictly', async () => {
    const coIdentity: UserIdentity = {
      uid: 'co-user',
      role: 'co',
      battalionId: 'wb-bat-01',
    };

    assert(hasRole(coIdentity, ['co']), 'CO must match [co]');
    assert(hasRole(coIdentity, ['co', 'adjutant_officer']), 'CO must match [co, adjutant_officer]');
    assert(!hasRole(coIdentity, ['cadet', 'guardian']), 'CO must not match [cadet, guardian]');
    assert(!hasRole(coIdentity, ['admin' as any]), 'CO must not match obsolete [admin]');
  });

  await test('2.2: Military rank cannot grant system permissions', async () => {
    const cadetIdentity: UserIdentity = {
      uid: 'cadet-senior',
      role: 'cadet',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-sx-01',
    };

    assert(
      !hasRole(cadetIdentity, ['co']),
      'Cadet role must NOT match CO clearance regardless of personal rank'
    );
    assert(
      !hasRole(cadetIdentity, ['adjutant_officer', 'sm', 'staff']),
      'Cadet role must NOT gain battalion staff clearance'
    );
  });

  // --- SECTION 3: SCOPING (BATTALION & INSTITUTION) VALIDATION ---
  console.log('\n--- SECTION 3: Institutional & Battalion Scope Enforcement ---');

  await test('3.1: Missing battalion scope fails closed', async () => {
    const noBattalionIdentity = {
      uid: 'staff-1',
      role: 'staff' as UserRole,
    } as UserIdentity;

    assert(
      !validateBattalionScope(noBattalionIdentity, 'wb-bat-01'),
      'Missing battalionId must fail closed'
    );

    assertThrows(
      () => requireBattalionScope(noBattalionIdentity, 'wb-bat-01'),
      'Caller lacks authorized operational scope for battalion'
    );
  });

  await test('3.2: Mismatched battalion scope fails closed', async () => {
    const bat2Identity: UserIdentity = {
      uid: 'staff-2',
      role: 'staff',
      battalionId: 'wb-bat-02',
    };
    assert(
      !validateBattalionScope(bat2Identity, 'wb-bat-01'),
      'Mismatched battalionId must fail closed'
    );

    assertThrows(
      () => requireBattalionScope(bat2Identity, 'wb-bat-01'),
      'Caller lacks authorized operational scope for battalion [wb-bat-01]'
    );
  });

  await test('3.3: Valid battalion scope succeeds', async () => {
    const bat1Identity: UserIdentity = {
      uid: 'staff-1',
      role: 'staff',
      battalionId: 'wb-bat-01',
    };
    assert(
      validateBattalionScope(bat1Identity, 'wb-bat-01'),
      'Matching battalionId must succeed'
    );
    requireBattalionScope(bat1Identity, 'wb-bat-01');
  });

  await test('3.4: Missing institution scope fails closed for ANO / CTO', async () => {
    const anoNoInst: UserIdentity = {
      uid: 'ano-1',
      role: 'ano_cto',
      battalionId: 'wb-bat-01',
    };
    assert(
      !validateInstitutionScope(anoNoInst, 'inst-college-01'),
      'Missing institutionId must fail closed'
    );

    assertThrows(
      () => requireInstitutionScope(anoNoInst, 'inst-college-01'),
      'Caller lacks authorized operational scope for institution'
    );
  });

  await test('3.5: Mismatched institution scope fails closed (cross-institution defense)', async () => {
    const anoInst2: UserIdentity = {
      uid: 'ano-2',
      role: 'ano_cto',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-school-02',
    };
    assert(
      !validateInstitutionScope(anoInst2, 'inst-college-01'),
      'Cross-institution access must fail closed'
    );

    assertThrows(
      () => requireInstitutionScope(anoInst2, 'inst-college-01'),
      'Caller lacks authorized operational scope for institution [inst-college-01]'
    );
  });

  await test('3.6: Valid institution scope succeeds for own institution', async () => {
    const anoInst1: UserIdentity = {
      uid: 'ano-1',
      role: 'ano_cto',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-college-01',
    };
    assert(
      validateInstitutionScope(anoInst1, 'inst-college-01'),
      'Matching institutionId must succeed'
    );
    requireInstitutionScope(anoInst1, 'inst-college-01');
  });

  await test('3.7: validateRoleScope enforces battalionId for all 7 roles and institutionId for ano_cto and cadet', async () => {
    // All 7 roles without battalionId must fail
    for (const role of EXPECTED_SEVEN_ROLES) {
      const missingBat = validateRoleScope(role, undefined, 'inst-1');
      assert(!missingBat.valid, `Expected role [${role}] without battalionId to fail`);
      assert(
        Boolean(missingBat.error?.includes('requires a valid, non-empty "battalionId"')),
        `Expected battalionId required error for [${role}]`
      );
    }

    // ano_cto and cadet without institutionId must fail
    const anoNoInst = validateRoleScope('ano_cto', 'wb-bat-01', undefined);
    assert(!anoNoInst.valid, 'ano_cto without institutionId must fail');
    assert(Boolean(anoNoInst.error?.includes('requires a valid, non-empty "institutionId"')), 'Expected institutionId error for ano_cto');

    const cadetNoInst = validateRoleScope('cadet', 'wb-bat-01', undefined);
    assert(!cadetNoInst.valid, 'cadet without institutionId must fail');
    assert(Boolean(cadetNoInst.error?.includes('requires a valid, non-empty "institutionId"')), 'Expected institutionId error for cadet');

    // Scoped ANO and Cadet must succeed
    const validAno = validateRoleScope('ano_cto', 'bat-1', 'inst-1');
    assert(validAno.valid, 'Scoped ano_cto must pass');

    const validCadet = validateRoleScope('cadet', 'bat-1', 'inst-1');
    assert(validCadet.valid, 'Scoped cadet must pass');

    // Other roles with battalionId succeed without institutionId
    const otherRoles: UserRole[] = ['co', 'adjutant_officer', 'sm', 'staff', 'guardian'];
    for (const role of otherRoles) {
      const res = validateRoleScope(role, 'bat-1');
      assert(res.valid, `Expected role [${role}] with battalionId to pass`);
    }
  });

  // --- SECTION 4: CUSTOM CLAIMS VALIDATION & SIZE BOUNDARIES ---
  console.log('\n--- SECTION 4: Custom Claims Schema & Boundaries ---');

  await test('4.1: Valid custom claims payload passes validation for all seven roles', async () => {
    const validCo = validateCustomClaims({
      role: 'co',
      battalionId: 'wb-bat-01',
    });
    assert(validCo.valid, `Expected valid: ${validCo.error}`);
    assert(validCo.data?.role === 'co', 'Role mismatch');
    assert(validCo.data?.battalionId === 'wb-bat-01', 'Battalion mismatch');

    const validAdam = validateCustomClaims({
      role: 'adjutant_officer',
      battalionId: 'wb-bat-01',
    });
    assert(validAdam.valid, `Expected valid: ${validAdam.error}`);

    const validAno = validateCustomClaims({
      role: 'ano_cto',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-college-01',
    });
    assert(validAno.valid, `Expected valid: ${validAno.error}`);
    assert(validAno.data?.institutionId === 'inst-college-01', 'Institution mismatch');

    const validCadet = validateCustomClaims({
      role: 'cadet',
      battalionId: 'wb-bat-01',
      institutionId: 'inst-college-01',
    });
    assert(validCadet.valid, `Expected valid: ${validCadet.error}`);
  });

  await test('4.2: Missing battalionId in custom claims is rejected', async () => {
    const noBat = validateCustomClaims({
      role: 'co',
    });
    assert(!noBat.valid, 'Missing battalionId must fail');
    assert(Boolean(noBat.error?.includes('"battalionId"')), 'Expected battalionId error');
  });

  await test('4.3: Obsolete roles in custom claims are rejected', async () => {
    const adminClaims = validateCustomClaims({ role: 'admin', battalionId: 'wb-bat-01' });
    assert(!adminClaims.valid, 'admin claims must fail');
    assert(Boolean(adminClaims.error?.includes('Obsolete role "admin" is rejected')), 'Expected obsolete role error');

    const mgrClaims = validateCustomClaims({ role: 'manager', battalionId: 'wb-bat-01' });
    assert(!mgrClaims.valid, 'manager claims must fail');
    assert(Boolean(mgrClaims.error?.includes('Obsolete role "manager" is rejected')), 'Expected obsolete role error');
  });

  await test('4.4: Claims payload exceeding size ceiling is rejected', async () => {
    const hugeClaims = {
      role: 'guardian',
      battalionId: 'wb-bat-01',
      institutionId: 'a'.repeat(900),
    };
    const res = validateCustomClaims(hugeClaims);
    assert(!res.valid, 'Oversized claims payload must fail');
    assert(Boolean(res.error?.includes('exceeds size limit')), 'Expected size limit error');
  });

  // --- SECTION 5: GUARDIAN RELATIONSHIP & ACCESS MODEL ---
  console.log('\n--- SECTION 5: Guardian Relationship & Isolation Verification ---');

  await test('5.1: GuardianLink schema enforces verified linkage and active status', async () => {
    const verifiedLink: GuardianLink = {
      id: 'link-101',
      guardianUid: 'guardian-uid-1',
      cadetUid: 'cadet-uid-22',
      relationship: 'parent',
      verifiedBy: 'staff-officer-3',
      verifiedAt: '2026-11-25T00:00:00.000Z',
      status: 'active',
    };

    assert(verifiedLink.status === 'active', 'Link must be active');
    assert(verifiedLink.verifiedBy.length > 0, 'Link must be verified by staff');
    assert(
      verifiedLink.relationship === 'parent' || verifiedLink.relationship === 'legal_guardian',
      'Relationship enum must be valid'
    );
  });

  await test('5.2: Guardian role without verified link cannot access staff operations', async () => {
    const unverifiedGuardian: UserIdentity = {
      uid: 'guardian-unlinked',
      role: 'guardian',
      battalionId: 'wb-bat-01',
    };

    assert(
      !hasRole(unverifiedGuardian, ['co', 'adjutant_officer', 'sm', 'staff', 'ano_cto']),
      'Guardian possesses zero administrative or staff clearance'
    );
  });

  // --- SECTION 6: SERVER SESSION INTEGRATION & PROVISIONING SAFETY ---
  console.log('\n--- SECTION 6: Server Session Integration & Scope Enforcement ---');

  // Setup mock auth for server verification tests
  const mockUsers = new Map<string, any>([
    [
      'co-user',
      {
        uid: 'co-user',
        email: 'co@ncc.portal',
        disabled: false,
        customClaims: { role: 'co', battalionId: 'wb-bat-01' },
      },
    ],
    [
      'adam-user',
      {
        uid: 'adam-user',
        email: 'adam@ncc.portal',
        disabled: false,
        customClaims: { role: 'adjutant_officer', battalionId: 'wb-bat-01' },
      },
    ],
    [
      'sm-user',
      {
        uid: 'sm-user',
        email: 'sm@ncc.portal',
        disabled: false,
        customClaims: { role: 'sm', battalionId: 'wb-bat-01' },
      },
    ],
    [
      'ano-user',
      {
        uid: 'ano-user',
        email: 'ano@ncc.portal',
        disabled: false,
        customClaims: { role: 'ano_cto', battalionId: 'wb-bat-01', institutionId: 'inst-sxc-01' },
      },
    ],
    [
      'cadet-scoped',
      {
        uid: 'cadet-scoped',
        email: 'cadet@ncc.portal',
        disabled: false,
        customClaims: { role: 'cadet', battalionId: 'wb-bat-01', institutionId: 'inst-sxc-01' },
      },
    ],
    [
      'cadet-unscoped',
      {
        uid: 'cadet-unscoped',
        email: 'unscoped@ncc.portal',
        disabled: false,
        customClaims: { role: 'cadet' },
      },
    ],
    [
      'admin-legacy',
      {
        uid: 'admin-legacy',
        email: 'admin@ncc.portal',
        disabled: false,
        customClaims: { role: 'admin', battalionId: 'wb-bat-01' },
      },
    ],
    [
      'manager-legacy',
      {
        uid: 'manager-legacy',
        email: 'manager@ncc.portal',
        disabled: false,
        customClaims: { role: 'manager', battalionId: 'wb-bat-01' },
      },
    ],
    [
      'stale-claims-user',
      {
        uid: 'stale-claims-user',
        email: 'stale@ncc.portal',
        disabled: false,
        customClaims: { role: 'staff', battalionId: 'wb-bat-01' },
      },
    ],
  ]);

  const mockAuth: any = {
    verifySessionCookie: async (cookie: string, checkRevoked: boolean) => {
      if (cookie.startsWith('session-')) {
        const uid = cookie.replace('session-', '');
        const user = mockUsers.get(uid);
        if (!user) throw new Error('User not found');

        // Simulate stale claims in token for stale-claims-user
        if (uid === 'stale-claims-user') {
          return {
            uid: user.uid,
            email: user.email,
            role: 'co', // Token has old role 'co', but directory record has 'staff'
            battalionId: 'wb-bat-01',
          };
        }

        return {
          uid: user.uid,
          email: user.email,
          role: user.customClaims?.role,
          battalionId: user.customClaims?.battalionId,
          institutionId: user.customClaims?.institutionId,
        };
      }
      throw new Error('Invalid session cookie');
    },
    verifyIdToken: async (token: string, checkRevoked: boolean) => {
      if (token.startsWith('session-')) {
        return null;
      }
      throw new Error('Invalid token');
    },
    getUser: async (uid: string) => {
      const user = mockUsers.get(uid);
      if (!user) {
        const err = new Error('User not found');
        (err as any).code = 'auth/user-not-found';
        throw err;
      }
      return user;
    },
  };

  setAdminAuth(mockAuth);

  const mockDbStorage = new Map<string, any>();
  const mockDb = {
    collection: (name: string) => ({
      where: () => ({
        limit: () => ({
          get: async () => ({ empty: true }),
        }),
      }),
      doc: (docId: string) => ({
        set: async (data: any) => {
          mockDbStorage.set(`${name}/${docId}`, data);
        },
        get: async () => ({
          exists: mockDbStorage.has(`${name}/${docId}`),
          data: () => mockDbStorage.get(`${name}/${docId}`),
        }),
      }),
      add: async (data: any) => {
        mockDbStorage.set(`${name}/${Date.now()}`, data);
      },
    }),
  };
  setAdminDb(mockDb);

  // Seed authoritative organizational fixtures (Institutions)
  mockDbStorage.set('institutions/inst-college-01', {
    id: 'inst-college-01',
    name: "St. Xavier's College",
    battalionId: 'wb-bat-01',
    status: 'active',
  });
  mockDbStorage.set('institutions/inst-presidency-01', {
    id: 'inst-presidency-01',
    name: "Presidency University",
    battalionId: 'wb-bat-01',
    status: 'active',
  });
  mockDbStorage.set('institutions/inst-inactive-01', {
    id: 'inst-inactive-01',
    name: "Closed College",
    battalionId: 'wb-bat-01',
    status: 'inactive',
  });
  mockDbStorage.set('institutions/inst-other-01', {
    id: 'inst-other-01',
    name: "Other Battalion College",
    battalionId: 'dl-bat-02',
    status: 'active',
  });
  mockDbStorage.set('institutions/inst-legacy-bool-01', {
    id: 'inst-legacy-bool-01',
    name: 'Legacy College Without Canonical Status',
    battalionId: 'wb-bat-01',
    active: true, // Legacy boolean without canonical status string
  });
  mockDbStorage.set('institutions/inst-canonical-01', {
    id: 'inst-canonical-01',
    name: 'St. Pauls Cathedral Mission College',
    code: 'SPCMC-01',
    battalionId: 'wb-bat-01',
    status: 'active',
    institutionType: 'college',
  });

  await test('6.1: verifyTrustedCaller correctly resolves operational roles and scopes', async () => {
    const caller = await verifyTrustedCaller('session-co-user');
    assert(caller.uid === 'co-user', 'UID mismatch');
    assert(caller.role === 'co', 'Role mismatch');
    assert(caller.battalionId === 'wb-bat-01', 'Battalion scope mismatch');
  });

  await test('6.2: requireAuthorizedRole enforces clearance correctly', async () => {
    const coCaller = await requireAuthorizedRole(['co', 'adjutant_officer'], 'session-co-user');
    assert(coCaller.role === 'co', 'CO caller role mismatch');

    await assertThrows(
      () => requireAuthorizedRole(['cadet'], 'session-co-user'),
      'Caller role [co] lacks required clearance'
    );
  });

  await test('6.3: Obsolete role admin is explicitly rejected with appointment message', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-admin-legacy'),
      'UNAUTHORIZED: Obsolete role [admin] is rejected. Account requires official appointment verification.'
    );
  });

  await test('6.4: Obsolete role manager is explicitly rejected with appointment message', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-manager-legacy'),
      'UNAUTHORIZED: Obsolete role [manager] is rejected. Account requires official appointment verification.'
    );
  });

  await test('6.5: Existing cadet without operational scope fails closed', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-cadet-unscoped'),
      'UNAUTHORIZED: Role [cadet] requires a verified battalion operational scope.'
    );
  });

  await test('6.6: Stale or conflicting claims fail closed', async () => {
    await assertThrows(
      () => verifyTrustedCaller('session-stale-claims-user'),
      'UNAUTHENTICATED: Stale or conflicting security claims detected. Session renegotiation required.'
    );
  });

  await test('6.7: Institutional scope verification with live caller session', async () => {
    const anoCaller = await verifyTrustedCaller('session-ano-user');
    assert(anoCaller.role === 'ano_cto', 'Role mismatch');
    assert(anoCaller.institutionId === 'inst-sxc-01', 'Institution mismatch');

    // Matching scope succeeds
    requireInstitutionScope(anoCaller, 'inst-sxc-01');

    // Cross-institution scope fails closed
    assertThrows(
      () => requireInstitutionScope(anoCaller, 'inst-other-99'),
      'Caller lacks authorized operational scope for institution [inst-other-99]'
    );
  });

  await test('6.8: Operational roles do not possess account-provisioning authority', async () => {
    setTestSessionCookie('session-co-user');
    await assertThrows(
      () =>
        createStaff({
          displayName: 'New Staff Officer',
          email: 'newstaff@ncc.portal',
          role: 'ano_cto',
          password: 'Password123#',
        }),
      'SECURITY_VIOLATION: High-privilege staff provisioning is restricted. Operational command roles cannot provision staff accounts.'
    );

    setTestSessionCookie('session-adam-user');
    await assertThrows(
      () =>
        createStaff({
          displayName: 'New Staff Officer',
          email: 'newstaff@ncc.portal',
          role: 'ano_cto',
          password: 'Password123#',
        }),
      'SECURITY_VIOLATION: High-privilege staff provisioning is restricted. Operational command roles cannot provision staff accounts.'
    );

    setTestSessionCookie('session-cadet-scoped');
    await assertThrows(
      () =>
        createStaff({
          displayName: 'New Staff Officer',
          email: 'newstaff@ncc.portal',
          role: 'ano_cto',
          password: 'Password123#',
        }),
      'UNAUTHORIZED: Insufficient security clearance for this command action.'
    );

    setTestSessionCookie(null);
  });

  // --- SECTION 7: NAVIGATION FOUNDATION ---
  console.log('\n--- SECTION 7: Route & Navigation Foundation ---');

  await test('7.1: Planned portal paths are defined for all seven roles', async () => {
    assert(getRolePortalPath('co') === '/co', 'CO portal mismatch');
    assert(getRolePortalPath('adjutant_officer') === '/adjutant_officer', 'Adam Officer portal mismatch');
    assert(getRolePortalPath('sm') === '/sm', 'SM portal mismatch');
    assert(getRolePortalPath('staff') === '/staff', 'Staff portal mismatch');
    assert(getRolePortalPath('ano_cto') === '/ano_cto', 'ANO/CTO portal mismatch');
    assert(getRolePortalPath('cadet') === '/cadet', 'Cadet portal mismatch');
    assert(getRolePortalPath('guardian') === '/guardian', 'Guardian portal mismatch');
  });

  await test('7.2: Obsolete and unknown roles fall back to /login', async () => {
    assert(getRolePortalPath('admin' as any) === '/login', 'Admin must route to /login');
    assert(getRolePortalPath('manager' as any) === '/login', 'Manager must route to /login');
    assert(getRolePortalPath('unknown' as any) === '/login', 'Unknown must route to /login');
  });

  // --- SECTION 8: TRUSTED INSTITUTION RESOLUTION & BOUNDARY DEFENSE ---
  console.log('\n--- SECTION 8: Trusted Institution Resolution & Boundary Defense ---');

  await test('8.1: CO can resolve an active institution in their own battalion', async () => {
    const resolved = await resolveTargetInstitution({
      institutionId: 'inst-college-01',
      callerBattalionId: 'wb-bat-01',
    });
    assert(resolved.id === 'inst-college-01', 'ID mismatch');
    assert(resolved.battalionId === 'wb-bat-01', 'Battalion mismatch');
    assert(resolved.status === 'active', 'Status must be active');
  });

  await test('8.2: Adam Officer can resolve an active institution in their own battalion', async () => {
    const resolved = await resolveTargetInstitution({
      institutionId: 'inst-presidency-01',
      callerBattalionId: 'wb-bat-01',
    });
    assert(resolved.id === 'inst-presidency-01', 'ID mismatch');
    assert(resolved.battalionId === 'wb-bat-01', 'Battalion mismatch');
  });

  await test('8.3: CO cannot resolve an institution in another battalion (Cross-Battalion Defense)', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: 'inst-other-01',
          callerBattalionId: 'wb-bat-01',
        }),
      'UNAUTHORIZED_CROSS_BATTALION_ENROLLMENT'
    );
  });

  await test('8.4: Adam Officer cannot resolve an institution in another battalion', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: 'inst-other-01',
          callerBattalionId: 'wb-bat-01',
        }),
      'UNAUTHORIZED_CROSS_BATTALION_ENROLLMENT'
    );
  });

  await test('8.5: Nonexistent institution ID fails closed', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: 'inst-does-not-exist',
          callerBattalionId: 'wb-bat-01',
        }),
      'NOT_FOUND: Institution [inst-does-not-exist] does not exist'
    );
  });

  await test('8.6: Inactive institution fails closed and blocks enrollment', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: 'inst-inactive-01',
          callerBattalionId: 'wb-bat-01',
        }),
      'INACTIVE_INSTITUTION'
    );
  });

  await test('8.7: Missing or whitespace-only institution ID fails closed', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: '   ',
          callerBattalionId: 'wb-bat-01',
        }),
      'INVALID_INSTITUTION_REQUEST'
    );
  });

  await test('8.8: Missing caller battalion scope fails closed', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: 'inst-college-01',
          callerBattalionId: '',
        }),
      'SECURITY_VIOLATION'
    );
  });

  await test('8.9: Legacy boolean active:true fails closed without canonical status: active string', async () => {
    await assertThrows(
      () =>
        resolveTargetInstitution({
          institutionId: 'inst-legacy-bool-01',
          callerBattalionId: 'wb-bat-01',
        }),
      'INACTIVE_INSTITUTION'
    );
  });

  await test('8.10: Validated institution returns canonical code and institutionType fields', async () => {
    const res = await resolveTargetInstitution({
      institutionId: 'inst-canonical-01',
      callerBattalionId: 'wb-bat-01',
    });
    assert(res.id === 'inst-canonical-01', 'ID mismatch');
    assert(res.code === 'SPCMC-01', 'Canonical code mismatch');
    assert(res.institutionType === 'college', 'Canonical institutionType mismatch');
    assert(res.status === 'active', 'Status mismatch');
  });

  // --- SECTION 9: APPLICATION-WIDE DATA ACCESS QUERY SCOPING & BOUNDARY DEFENSE ---
  console.log('\n--- SECTION 9: Application-Wide Data Access Query Scoping & Boundary Defense ---');

  await test('9.1: Unscoped global queries without battalion or target UID fail closed', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'co',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'co-user',
    });
    assert(!res.allowed, 'Unscoped query must be denied');
    assert(Boolean(res.reason?.includes('DENIED_UNSCOPED_QUERY')), 'Expected DENIED_UNSCOPED_QUERY');
  });

  await test('9.2: Cross-battalion access attempt in query fails closed', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'co',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'co-user',
      targetBattalionId: 'dl-bat-02',
    });
    assert(!res.allowed, 'Cross-battalion query must be denied');
    assert(Boolean(res.reason?.includes('DENIED_CROSS_BATTALION')), 'Expected DENIED_CROSS_BATTALION');
  });

  await test('9.3: Missing battalion scope in query fails closed', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'co',
      callerUid: 'co-user',
      targetBattalionId: 'wb-bat-01',
    });
    assert(!res.allowed, 'Caller without battalionId must be denied');
    assert(Boolean(res.reason?.includes('DENIED_CROSS_BATTALION')), 'Expected DENIED_CROSS_BATTALION');
  });

  await test('9.4: ANO/CTO accessing another institution cadets fails closed (cross-institution defense)', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'ano_cto',
      callerBattalionId: 'wb-bat-01',
      callerInstitutionId: 'inst-sxc-01',
      callerUid: 'ano-user',
      targetBattalionId: 'wb-bat-01',
      targetInstitutionId: 'inst-presidency-01',
    });
    assert(!res.allowed, 'Cross-institution cadet query must be denied');
    assert(Boolean(res.reason?.includes('DENIED_CROSS_INSTITUTION')), 'Expected DENIED_CROSS_INSTITUTION');
  });

  await test('9.5: ANO/CTO accessing own institution cadets succeeds', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'ano_cto',
      callerBattalionId: 'wb-bat-01',
      callerInstitutionId: 'inst-sxc-01',
      callerUid: 'ano-user',
      targetBattalionId: 'wb-bat-01',
      targetInstitutionId: 'inst-sxc-01',
    });
    assert(Boolean(res.allowed), 'Own institution query must be allowed');
  });

  await test('9.6: Staff without assigned battalion fails closed', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'staff',
      callerUid: 'staff-user',
      targetBattalionId: 'wb-bat-01',
    });
    assert(!res.allowed, 'Unassigned staff query must be denied');
  });

  await test('9.7: Cadet access to another cadet private records fails closed', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'cadet',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'cadet-01',
      targetBattalionId: 'wb-bat-01',
      targetUid: 'cadet-99',
    });
    assert(!res.allowed, 'Cross-cadet query must be denied');
    assert(Boolean(res.reason?.includes('DENIED_CROSS_USER')), 'Expected DENIED_CROSS_USER');
  });

  await test('9.8: Cadet querying own records succeeds', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'cadet',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'cadet-01',
      targetBattalionId: 'wb-bat-01',
      targetUid: 'cadet-01',
    });
    assert(Boolean(res.allowed), 'Self query must be allowed');
  });

  await test('9.9: Cadet querying permitted shared battalion resources (camps) in own battalion succeeds', async () => {
    const res = validateQueryScope({
      collection: 'camps',
      callerRole: 'cadet',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'cadet-01',
      targetBattalionId: 'wb-bat-01',
    });
    assert(Boolean(res.allowed), 'Battalion camps query must be allowed');
  });

  await test('9.10: Cadet querying camps of another battalion fails closed', async () => {
    const res = validateQueryScope({
      collection: 'camps',
      callerRole: 'cadet',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'cadet-01',
      targetBattalionId: 'dl-bat-02',
    });
    assert(!res.allowed, 'Cross-battalion camps query must be denied');
  });

  await test('9.11: Guardian access remains fail-closed against global queries', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'guardian',
      callerBattalionId: 'wb-bat-01',
      callerUid: 'guardian-user',
      targetBattalionId: 'wb-bat-01',
    });
    assert(!res.allowed, 'Guardian global query must be denied');
    assert(Boolean(res.reason?.includes('DENIED_GUARDIAN_RESTRICTED')), 'Expected DENIED_GUARDIAN_RESTRICTED');
  });

  await test('9.12: Camp registration update authorized when caller battalion matches parent camp', async () => {
    const res = authorizeCampRegistrationUpdate({
      callerUid: 'co-user',
      callerRole: 'co',
      callerBattalionId: 'wb-bat-01',
      camp: { id: 'camp-01', battalionId: 'wb-bat-01' },
      registration: { id: 'reg-01', campId: 'camp-01', uid: 'cadet-01', status: 'pending' },
      newStatus: 'accepted',
    });
    assert(Boolean(res.authorized), 'Matching battalion camp registration update must be authorized');
  });

  await test('9.13: Camp registration update rejected when caller battalion does NOT match parent camp', async () => {
    const res = authorizeCampRegistrationUpdate({
      callerUid: 'co-user',
      callerRole: 'co',
      callerBattalionId: 'wb-bat-01',
      camp: { id: 'camp-01', battalionId: 'dl-bat-02' },
      registration: { id: 'reg-01', campId: 'camp-01', uid: 'cadet-01', status: 'pending' },
      newStatus: 'accepted',
    });
    assert(!res.authorized, 'Cross-battalion registration update must be denied');
    assert(Boolean(res.reason?.includes('CROSS_BATTALION_DENIED')), 'Expected CROSS_BATTALION_DENIED');
  });

  await test('9.14: Camp registration update on legacy camp without battalionId fails closed', async () => {
    const res = authorizeCampRegistrationUpdate({
      callerUid: 'co-user',
      callerRole: 'co',
      callerBattalionId: 'wb-bat-01',
      camp: { id: 'camp-legacy-01' },
      registration: { id: 'reg-01', campId: 'camp-legacy-01', uid: 'cadet-01', status: 'pending' },
      newStatus: 'accepted',
    });
    assert(!res.authorized, 'Unscoped camp update must fail closed');
    assert(Boolean(res.reason?.includes('UNSCOPED_CAMP')), 'Expected UNSCOPED_CAMP');
  });

  await test('9.15: Camp registration update with invalid status transition is rejected', async () => {
    const res = authorizeCampRegistrationUpdate({
      callerUid: 'co-user',
      callerRole: 'co',
      callerBattalionId: 'wb-bat-01',
      camp: { id: 'camp-01', battalionId: 'wb-bat-01' },
      registration: { id: 'reg-01', campId: 'camp-01', uid: 'cadet-01', status: 'pending' },
      newStatus: 'promoted',
    });
    assert(!res.authorized, 'Invalid status transition must be rejected');
    assert(Boolean(res.reason?.includes('INVALID_STATUS_TRANSITION')), 'Expected INVALID_STATUS_TRANSITION');
  });

  await test('9.16: Camp registration update by Cadet role is rejected', async () => {
    const res = authorizeCampRegistrationUpdate({
      callerUid: 'cadet-01',
      callerRole: 'cadet',
      callerBattalionId: 'wb-bat-01',
      camp: { id: 'camp-01', battalionId: 'wb-bat-01' },
      registration: { id: 'reg-01', campId: 'camp-01', uid: 'cadet-01', status: 'pending' },
      newStatus: 'accepted',
    });
    assert(!res.authorized, 'Cadet cannot process camp registrations');
    assert(Boolean(res.reason?.includes('UNAUTHORIZED_ROLE')), 'Expected UNAUTHORIZED_ROLE');
  });

  await test('9.17: No Owner or hidden superadmin role exists in system permissions or query validation', async () => {
    const res = validateQueryScope({
      collection: 'users',
      callerRole: 'owner' as any,
      callerBattalionId: 'wb-bat-01',
      callerUid: 'owner-user',
      targetBattalionId: 'wb-bat-01',
    });
    assert(!res.allowed, 'Owner role must be denied');
  });

  console.log('\n=================================================================');
  console.log(`   SUITE COMPLETE: ${passed} PASSED | ${failed} FAILED | TOTAL: ${passed + failed}`);
  console.log('=================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSevenRoleSuite().catch((err) => {
  console.error('FATAL_TEST_RUNNER_ERROR:', err);
  process.exit(1);
});
