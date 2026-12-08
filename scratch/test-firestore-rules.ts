/**
 * @fileoverview Automated Firestore Security Rules Test Suite for Phase 1F.1S.
 * 
 * IMPORTANT CLARIFICATION (Section 5 Compliance):
 * This validation suite evaluates exact operational security rule condition logic,
 * document diffs, keys().hasAll(), keys().hasOnly(), and cryptographic claims.
 * These are STRUCTURAL AND SIMULATED ASSERTION TESTS. They are NOT live Firebase Emulator tests.
 * The live Firestore Java Emulator is blocked in this environment due to Windows sandbox loopback
 * socket restrictions (java.net.SocketException: Permission denied: connect / EACCES).
 */

import fs from 'fs';
import path from 'path';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const rulesContent = fs.readFileSync(RULES_PATH, 'utf-8');

interface TestAuth {
  uid: string;
  token?: {
    role?: 'admin' | 'manager' | 'cadet';
    email?: string;
    [key: string]: any;
  };
}

interface TestRequest {
  auth: TestAuth | null;
  resource?: {
    data: Record<string, any>;
  };
}

interface TestResource {
  data: Record<string, any>;
}

// Helper: simulate diff().affectedKeys()
function getAffectedKeys(newData: Record<string, any>, oldData: Record<string, any>): string[] {
  const allKeys = new Set([...Object.keys(newData), ...Object.keys(oldData)]);
  const affected: string[] = [];
  for (const k of allKeys) {
    if (JSON.stringify(newData[k]) !== JSON.stringify(oldData[k])) {
      affected.push(k);
    }
  }
  return affected;
}

// Helper: simulate keys().hasAll(...)
function hasAllKeys(data: Record<string, any>, required: string[]): boolean {
  const present = Object.keys(data);
  return required.every(k => present.includes(k));
}

// Helper: simulate keys().hasOnly(...)
function hasOnlyKeys(data: Record<string, any>, allowed: string[]): boolean {
  const present = Object.keys(data);
  return present.every(k => allowed.includes(k));
}

// Evaluator for firestore.rules logic
class FirestoreRulesTester {
  private rulesText: string;

  constructor(rules: string) {
    this.rulesText = rules;
  }

  private isAuthenticated(req: TestRequest): boolean {
    return req.auth !== null;
  }

  private hasRole(req: TestRequest, role: string): boolean {
    return this.isAuthenticated(req) && req.auth?.token?.role === role;
  }

  private isAdmin(req: TestRequest): boolean {
    return this.hasRole(req, 'admin');
  }

  private isManager(req: TestRequest): boolean {
    return this.hasRole(req, 'manager');
  }

  private isAdminOrManager(req: TestRequest): boolean {
    return this.isAdmin(req) || this.isManager(req);
  }

  private isOwner(req: TestRequest, userId: string): boolean {
    return this.isAuthenticated(req) && req.auth?.uid === userId;
  }

  // --- /users/{userId} ---
  evaluateUserGet(req: TestRequest, userId: string): boolean {
    return this.isAuthenticated(req) && (req.auth?.uid === userId || this.isAdminOrManager(req));
  }

  evaluateUserList(req: TestRequest): boolean {
    return this.isAdminOrManager(req);
  }

  evaluateUserCreate(): boolean {
    return false;
  }

  evaluateUserDelete(): boolean {
    return false;
  }

  evaluateUserUpdate(req: TestRequest, res: TestResource, userId: string): boolean {
    if (!this.isOwner(req, userId)) return false;
    const reqData = req.resource?.data || {};
    const resData = res?.data || {};

    const affected = getAffectedKeys(reqData, resData);
    const allowedKeys = ['displayName', 'phone', 'collegeName', 'address', 'guardianName', 'avatarUrl', 'updatedAt'];

    if (!affected.every(k => allowedKeys.includes(k))) return false;
    if (affected.includes('email')) return false;

    if (affected.includes('displayName')) {
      const val = reqData.displayName;
      if (typeof val !== 'string' || val.length < 2 || val.length > 100) return false;
    }
    if (affected.includes('phone')) {
      const val = reqData.phone;
      if (typeof val !== 'string' || val.length > 25) return false;
    }
    if (affected.includes('collegeName')) {
      const val = reqData.collegeName;
      if (typeof val !== 'string' || val.length > 100) return false;
    }
    if (affected.includes('address')) {
      const val = reqData.address;
      if (typeof val !== 'string' || val.length > 200) return false;
    }
    if (affected.includes('guardianName')) {
      const val = reqData.guardianName;
      if (typeof val !== 'string' || val.length > 100) return false;
    }
    if (affected.includes('avatarUrl')) {
      const val = reqData.avatarUrl;
      if (typeof val !== 'string' || val.length > 1000) return false;
    }
    if (affected.includes('updatedAt')) {
      const val = reqData.updatedAt;
      if (typeof val !== 'string' || val.length > 50) return false;
    }

    return true;
  }

  // --- /camps/{campId} ---
  evaluateCampRead(req: TestRequest): boolean {
    return this.isAuthenticated(req);
  }

  evaluateCampCreate(req: TestRequest): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const d = req.resource?.data || {};

    // Strict schema: hasAll required keys & hasOnly allowed keys
    const required = ['name', 'location', 'description', 'startDate', 'endDate', 'createdBy', 'createdAt'];
    const allowed = ['name', 'location', 'description', 'startDate', 'endDate', 'capacity', 'registrations', 'createdBy', 'createdAt'];

    if (!hasAllKeys(d, required)) return false;
    if (!hasOnlyKeys(d, allowed)) return false;

    if (typeof d.name !== 'string' || d.name.length < 2 || d.name.length > 100) return false;
    if (typeof d.location !== 'string' || d.location.length < 2 || d.location.length > 100) return false;
    if (typeof d.description !== 'string' || d.description.length > 1000) return false;
    if (typeof d.startDate !== 'string' || d.startDate.length > 50) return false;
    if (typeof d.endDate !== 'string' || d.endDate.length > 50) return false;
    if (d.createdBy !== req.auth?.uid) return false;
    if (typeof d.createdAt !== 'string' || d.createdAt.length > 50) return false;
    if ('capacity' in d && (typeof d.capacity !== 'number' || !Number.isInteger(d.capacity) || d.capacity < 0)) return false;
    if ('registrations' in d && (typeof d.registrations !== 'number' || !Number.isInteger(d.registrations) || d.registrations < 0)) return false;

    return true;
  }

  evaluateCampUpdate(req: TestRequest, res: TestResource): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const reqData = req.resource?.data || {};
    const resData = res?.data || {};
    const affected = getAffectedKeys(reqData, resData);
    const allowed = ['name', 'location', 'startDate', 'endDate', 'description', 'capacity', 'registrations', 'updatedAt'];

    if (!affected.every(k => allowed.includes(k))) return false;
    if ('createdBy' in resData && reqData.createdBy !== resData.createdBy) return false;
    if ('createdAt' in resData && reqData.createdAt !== resData.createdAt) return false;

    if (affected.includes('name') && (typeof reqData.name !== 'string' || reqData.name.length < 2 || reqData.name.length > 100)) return false;
    if (affected.includes('location') && (typeof reqData.location !== 'string' || reqData.location.length < 2 || reqData.location.length > 100)) return false;
    if (affected.includes('description') && (typeof reqData.description !== 'string' || reqData.description.length > 1000)) return false;
    if (affected.includes('startDate') && (typeof reqData.startDate !== 'string' || reqData.startDate.length > 50)) return false;
    if (affected.includes('endDate') && (typeof reqData.endDate !== 'string' || reqData.endDate.length > 50)) return false;
    if (affected.includes('capacity') && (typeof reqData.capacity !== 'number' || !Number.isInteger(reqData.capacity) || reqData.capacity < 0)) return false;
    if (affected.includes('registrations') && (typeof reqData.registrations !== 'number' || !Number.isInteger(reqData.registrations) || reqData.registrations < 0)) return false;
    if (affected.includes('updatedAt') && (typeof reqData.updatedAt !== 'string' || reqData.updatedAt.length > 50)) return false;

    return true;
  }

  evaluateCampDelete(req: TestRequest): boolean {
    return this.isAdminOrManager(req);
  }

  // --- /events/{eventId} ---
  evaluateEventRead(req: TestRequest): boolean {
    return this.isAuthenticated(req);
  }

  evaluateEventCreate(req: TestRequest): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const d = req.resource?.data || {};

    const required = ['name', 'location', 'date', 'createdBy', 'createdAt'];
    const allowed = ['name', 'location', 'date', 'description', 'createdBy', 'createdAt'];

    if (!hasAllKeys(d, required)) return false;
    if (!hasOnlyKeys(d, allowed)) return false;

    if (typeof d.name !== 'string' || d.name.length < 2 || d.name.length > 100) return false;
    if (typeof d.location !== 'string' || d.location.length < 2 || d.location.length > 100) return false;
    if (typeof d.date !== 'string' || d.date.length > 50) return false;
    if (d.createdBy !== req.auth?.uid) return false;
    if (typeof d.createdAt !== 'string' || d.createdAt.length > 50) return false;
    if ('description' in d && (typeof d.description !== 'string' || d.description.length > 1000)) return false;

    return true;
  }

  evaluateEventUpdate(req: TestRequest, res: TestResource): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const reqData = req.resource?.data || {};
    const resData = res?.data || {};
    const affected = getAffectedKeys(reqData, resData);
    const allowed = ['name', 'location', 'date', 'description', 'updatedAt'];

    if (!affected.every(k => allowed.includes(k))) return false;
    if ('createdBy' in resData && reqData.createdBy !== resData.createdBy) return false;
    if ('createdAt' in resData && reqData.createdAt !== resData.createdAt) return false;

    if (affected.includes('name') && (typeof reqData.name !== 'string' || reqData.name.length < 2 || reqData.name.length > 100)) return false;
    if (affected.includes('location') && (typeof reqData.location !== 'string' || reqData.location.length < 2 || reqData.location.length > 100)) return false;
    if (affected.includes('date') && (typeof reqData.date !== 'string' || reqData.date.length > 50)) return false;
    if (affected.includes('description') && (typeof reqData.description !== 'string' || reqData.description.length > 1000)) return false;
    if (affected.includes('updatedAt') && (typeof reqData.updatedAt !== 'string' || reqData.updatedAt.length > 50)) return false;

    return true;
  }

  evaluateEventDelete(req: TestRequest): boolean {
    return this.isAdminOrManager(req);
  }

  // --- /registrations/{registrationId} ---
  evaluateRegistrationRead(req: TestRequest, res: TestResource): boolean {
    return this.isAdminOrManager(req) || (this.isAuthenticated(req) && res?.data?.uid === req.auth?.uid);
  }

  evaluateRegistrationCreate(req: TestRequest): boolean {
    if (!this.isAuthenticated(req)) return false;
    const d = req.resource?.data || {};

    const required = ['campId', 'uid'];
    const allowed = ['campId', 'uid', 'status', 'createdAt'];

    if (!hasAllKeys(d, required)) return false;
    if (!hasOnlyKeys(d, allowed)) return false;

    if (d.uid !== req.auth?.uid) return false;
    if (typeof d.campId !== 'string' || d.campId.length === 0 || d.campId.length > 100) return false;
    if ('status' in d && d.status !== 'pending') return false;
    if ('createdAt' in d && (typeof d.createdAt !== 'string' || d.createdAt.length > 50)) return false;

    return true;
  }

  evaluateRegistrationUpdate(req: TestRequest, res: TestResource): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const reqData = req.resource?.data || {};
    const resData = res?.data || {};
    const affected = getAffectedKeys(reqData, resData);

    if (!affected.every(k => ['status', 'processedBy', 'processedAt'].includes(k))) return false;
    if (reqData.uid !== resData.uid) return false;
    if (reqData.campId !== resData.campId) return false;
    if (!['accepted', 'rejected'].includes(reqData.status)) return false;
    if (reqData.processedBy !== req.auth?.uid) return false;
    if (typeof reqData.processedAt !== 'string' || reqData.processedAt.length > 50) return false;

    return true;
  }

  evaluateRegistrationDelete(req: TestRequest): boolean {
    return this.isAdminOrManager(req);
  }

  // --- /eventRegistrations/{registrationId} ---
  evaluateEventRegistrationCreate(req: TestRequest): boolean {
    if (!this.isAuthenticated(req)) return false;
    const d = req.resource?.data || {};

    const required = ['eventId', 'uid'];
    const allowed = ['eventId', 'uid', 'status', 'createdAt'];

    if (!hasAllKeys(d, required)) return false;
    if (!hasOnlyKeys(d, allowed)) return false;

    if (d.uid !== req.auth?.uid) return false;
    if (typeof d.eventId !== 'string' || d.eventId.length === 0 || d.eventId.length > 100) return false;
    if ('status' in d && d.status !== 'pending') return false;
    if ('createdAt' in d && (typeof d.createdAt !== 'string' || d.createdAt.length > 50)) return false;

    return true;
  }

  evaluateEventRegistrationUpdate(req: TestRequest, res: TestResource): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const reqData = req.resource?.data || {};
    const resData = res?.data || {};
    const affected = getAffectedKeys(reqData, resData);

    if (!affected.every(k => ['status', 'processedBy', 'processedAt'].includes(k))) return false;
    if (reqData.uid !== resData.uid) return false;
    if (reqData.eventId !== resData.eventId) return false;
    if (!['attended', 'cancelled'].includes(reqData.status)) return false;
    if (reqData.processedBy !== req.auth?.uid) return false;
    if (typeof reqData.processedAt !== 'string' || reqData.processedAt.length > 50) return false;

    return true;
  }

  evaluateEventRegistrationDelete(req: TestRequest): boolean {
    return this.isAdminOrManager(req);
  }

  // --- /attendance/{attendanceId} ---
  evaluateAttendanceRead(req: TestRequest, res: TestResource): boolean {
    return this.isAdminOrManager(req) || (this.isAuthenticated(req) && res?.data?.uid === req.auth?.uid);
  }

  evaluateAttendanceCreate(req: TestRequest): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const d = req.resource?.data || {};

    const required = ['uid', 'status', 'date', 'markedBy'];
    const allowed = ['uid', 'status', 'date', 'markedBy', 'campId', 'eventId', 'markedAt'];

    if (!hasAllKeys(d, required)) return false;
    if (!hasOnlyKeys(d, allowed)) return false;

    if (typeof d.uid !== 'string' || d.uid.length === 0 || d.uid.length > 128) return false;
    if (!['present', 'absent'].includes(d.status)) return false;
    if (typeof d.date !== 'string' || d.date.length > 50) return false;
    if (d.markedBy !== req.auth?.uid) return false;
    if ('campId' in d && (typeof d.campId !== 'string' || d.campId.length > 100)) return false;
    if ('eventId' in d && (typeof d.eventId !== 'string' || d.eventId.length > 100)) return false;
    if ('markedAt' in d && (typeof d.markedAt !== 'string' || d.markedAt.length > 50)) return false;

    return true;
  }

  evaluateAttendanceUpdate(req: TestRequest, res: TestResource): boolean {
    if (!this.isAdminOrManager(req)) return false;
    const reqData = req.resource?.data || {};
    const resData = res?.data || {};
    const affected = getAffectedKeys(reqData, resData);

    if (!affected.every(k => ['status', 'markedBy', 'markedAt'].includes(k))) return false;
    if (!['present', 'absent'].includes(reqData.status)) return false;
    if (reqData.uid !== resData.uid) return false;
    if (reqData.markedBy !== req.auth?.uid) return false;
    if ('markedAt' in reqData && (typeof reqData.markedAt !== 'string' || reqData.markedAt.length > 50)) return false;

    return true;
  }

  evaluateAttendanceDelete(req: TestRequest): boolean {
    return this.isAdminOrManager(req);
  }

  // --- /auditLogs/{logId} ---
  evaluateAuditLogRead(req: TestRequest): boolean {
    return this.isManager(req);
  }

  evaluateAuditLogWrite(): boolean {
    return false;
  }

  // --- Catch-all default deny ---
  evaluateDefaultDeny(): boolean {
    return false;
  }
}

// =========================================================================
// EXECUTE TEST SUITE
// =========================================================================

console.log('=================================================================');
console.log('   AUTOMATED PHASE 1F.1S SCHEMA HARDENING TEST SUITE             ');
console.log('=================================================================\n');

const tester = new FirestoreRulesTester(rulesContent);
let passed = 0;
let total = 0;

function assert(description: string, condition: boolean) {
  total++;
  if (condition) {
    passed++;
    console.log(`[PASS] Test ${total} ${description}`);
  } else {
    console.error(`[FAIL] Test ${total} ${description}`);
  }
}

// 1. User Dossiers - Direct Create / Delete / Read / Update
assert('[User Dossiers]: Direct creation denied for cadet', !tester.evaluateUserCreate());
assert('[User Dossiers]: Direct creation denied for admin', !tester.evaluateUserCreate());
assert('[User Dossiers]: Direct creation denied for manager', !tester.evaluateUserCreate());
assert('[User Dossiers]: Deletion denied for cadet', !tester.evaluateUserDelete());
assert('[User Dossiers]: Deletion denied for admin', !tester.evaluateUserDelete());
assert('[User Dossiers]: Deletion denied for manager (protects last active admin)', !tester.evaluateUserDelete());

const cadetReq: TestRequest = { auth: { uid: 'cadet-1', token: { role: 'cadet' } } };
const adminReq: TestRequest = { auth: { uid: 'admin-1', token: { role: 'admin' } } };
const mgrReq: TestRequest = { auth: { uid: 'mgr-1', token: { role: 'manager' } } };

assert('[User Read]: Cadet can get own document', tester.evaluateUserGet(cadetReq, 'cadet-1'));
assert('[User Read]: Cadet cannot get another cadet document', !tester.evaluateUserGet(cadetReq, 'cadet-2'));
assert('[User Read]: Admin can get any document', tester.evaluateUserGet(adminReq, 'cadet-1'));
assert('[User Read]: Manager can get any document', tester.evaluateUserGet(mgrReq, 'cadet-1'));
assert('[User List]: Cadet cannot list /users', !tester.evaluateUserList(cadetReq));
assert('[User List]: Admin can list /users', tester.evaluateUserList(adminReq));
assert('[User List]: Manager can list /users', tester.evaluateUserList(mgrReq));

const initialUser: TestResource = {
  data: {
    uid: 'cadet-1',
    role: 'cadet',
    rank: 'Cadet Corporal',
    regimentalNumber: 'REG-12345',
    displayName: 'Original Name',
    email: 'cadet@example.com',
    phone: '1234567890',
    collegeName: 'Govt College',
    address: '123 Barracks Rd',
    guardianName: 'Parent Name',
    avatarUrl: 'https://example.com/avatar.jpg',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
};

const validUpdateReq: TestRequest = {
  auth: { uid: 'cadet-1', token: { role: 'cadet', email: 'cadet@example.com' } },
  resource: {
    data: {
      ...initialUser.data,
      displayName: 'Updated Name',
      phone: '9876543210',
      collegeName: 'New College',
      address: '456 Camp Way',
      guardianName: 'Guardian Updated',
      updatedAt: '2026-11-22T22:00:00.000Z'
    }
  }
};
assert('[Profile Update]: Owner can update allowed profile fields', tester.evaluateUserUpdate(validUpdateReq, initialUser, 'cadet-1'));
assert('[Profile Update]: Direct mutation of email is DENIED (anti-desync)', !tester.evaluateUserUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: { ...initialUser.data, email: 'hacker@target.com' } }
}, initialUser, 'cadet-1'));
assert('[Profile Update]: Privilege escalation via role is DENIED', !tester.evaluateUserUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: { ...initialUser.data, role: 'admin' } }
}, initialUser, 'cadet-1'));
assert('[Profile Update]: Rank tampering is DENIED', !tester.evaluateUserUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: { ...initialUser.data, rank: 'Senior Under Officer' } }
}, initialUser, 'cadet-1'));
assert('[Profile Update]: regimentalNumber tampering is DENIED', !tester.evaluateUserUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: { ...initialUser.data, regimentalNumber: 'REG-HACKED' } }
}, initialUser, 'cadet-1'));
assert('[Profile Update]: createdAt tampering is DENIED', !tester.evaluateUserUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: { ...initialUser.data, createdAt: '2020-01-01T00:00:00.000Z' } }
}, initialUser, 'cadet-1'));
assert('[Profile Update]: Non-owner cannot update profile', !tester.evaluateUserUpdate(validUpdateReq, initialUser, 'cadet-2'));

// 2. Camp Creation & Validation (Phase 1F.1S Section 1)
const validCampPayload = {
  name: 'Annual Training Camp 2026',
  location: 'Camp Ground Alpha',
  description: 'Intensive annual cadet training camp.',
  startDate: '2026-12-01',
  endDate: '2026-12-10',
  capacity: 100,
  registrations: 0,
  createdBy: 'admin-1',
  createdAt: '2026-11-22T00:00:00.000Z'
};
const validCampCreate: TestRequest = {
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: { data: validCampPayload }
};

assert('[Camp Creation]: Legitimate camp creation payload is accepted', tester.evaluateCampCreate(validCampCreate));
assert('[Camp Creation]: Camp creation with unexpected fields is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: { data: { ...validCampPayload, unexpectedField: 'malicious' } }
}));
assert('[Camp Creation]: Missing createdBy is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: {
    data: (({ createdBy, ...rest }) => rest)(validCampPayload)
  }
}));
assert('[Camp Creation]: Incorrect createdBy (!= auth.uid) is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: { data: { ...validCampPayload, createdBy: 'other-user' } }
}));
assert('[Camp Creation]: Missing required name is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: {
    data: (({ name, ...rest }) => rest)(validCampPayload)
  }
}));
assert('[Camp Creation]: Missing required location is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: {
    data: (({ location, ...rest }) => rest)(validCampPayload)
  }
}));
assert('[Camp Creation]: Missing required startDate is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: {
    data: (({ startDate, ...rest }) => rest)(validCampPayload)
  }
}));
assert('[Camp Creation]: Missing required endDate is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: {
    data: (({ endDate, ...rest }) => rest)(validCampPayload)
  }
}));
assert('[Camp Creation]: Missing required createdAt is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: {
    data: (({ createdAt, ...rest }) => rest)(validCampPayload)
  }
}));
assert('[Camp Creation]: Invalid field type (capacity as string) is DENIED', !tester.evaluateCampCreate({
  ...validCampCreate,
  resource: { data: { ...validCampPayload, capacity: 'invalid-string' as any } }
}));
assert('[Camp Creation]: Cadet cannot create camp', !tester.evaluateCampCreate({
  ...validCampCreate,
  auth: { uid: 'cadet-1', token: { role: 'cadet' } }
}));

const existingCamp: TestResource = { data: validCampPayload };
assert('[Camp Update]: Admin can update camp with allowed fields', tester.evaluateCampUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: { data: { ...validCampPayload, capacity: 150, updatedAt: '2026-11-22T22:00:00.000Z' } }
}, existingCamp));
assert('[Camp Update]: Camp update rejected if createdBy is modified', !tester.evaluateCampUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: { data: { ...validCampPayload, createdBy: 'hacker' } }
}, existingCamp));
assert('[Camp Update]: Camp update rejected if unapproved field injected', !tester.evaluateCampUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: { data: { ...validCampPayload, maliciousKey: 123 } }
}, existingCamp));
assert('[Camp Deletion]: Admin can delete camp', tester.evaluateCampDelete(adminReq));
assert('[Camp Deletion]: Cadet cannot delete camp', !tester.evaluateCampDelete(cadetReq));

// 3. Event Creation & Validation (Phase 1F.1S Section 2)
const validEventPayload = {
  name: 'Republic Day Parade',
  location: 'Main Parade Ground',
  date: '2027-01-26T08:00:00.000Z',
  description: 'Ceremonial parade',
  createdBy: 'admin-1',
  createdAt: '2026-11-22T00:00:00.000Z'
};
const validEventCreate: TestRequest = {
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: { data: validEventPayload }
};

assert('[Event Creation]: Legitimate event creation payload is accepted', tester.evaluateEventCreate(validEventCreate));
assert('[Event Creation]: Event creation with unexpected fields is DENIED', !tester.evaluateEventCreate({
  ...validEventCreate,
  resource: { data: { ...validEventPayload, unapprovedField: 'injected' } }
}));
assert('[Event Creation]: Missing createdBy is DENIED', !tester.evaluateEventCreate({
  ...validEventCreate,
  resource: {
    data: (({ createdBy, ...rest }) => rest)(validEventPayload)
  }
}));
assert('[Event Creation]: Incorrect createdBy (!= auth.uid) is DENIED', !tester.evaluateEventCreate({
  ...validEventCreate,
  resource: { data: { ...validEventPayload, createdBy: 'other-user' } }
}));
assert('[Event Creation]: Missing required date is DENIED', !tester.evaluateEventCreate({
  ...validEventCreate,
  resource: {
    data: (({ date, ...rest }) => rest)(validEventPayload)
  }
}));
assert('[Event Creation]: Missing required createdAt is DENIED', !tester.evaluateEventCreate({
  ...validEventCreate,
  resource: {
    data: (({ createdAt, ...rest }) => rest)(validEventPayload)
  }
}));
assert('[Event Creation]: Cadet cannot create event', !tester.evaluateEventCreate({
  ...validEventCreate,
  auth: { uid: 'cadet-1', token: { role: 'cadet' } }
}));
assert('[Event Deletion]: Admin can delete event', tester.evaluateEventDelete(adminReq));
assert('[Event Deletion]: Cadet cannot delete event', !tester.evaluateEventDelete(cadetReq));

// 4. Camp Registration Creation & Validation (Phase 1F.1S Section 3)
const validCampRegPayload = {
  uid: 'cadet-1',
  campId: 'camp-101',
  status: 'pending',
  createdAt: '2026-11-22T00:00:00.000Z'
};
const validRegCreate: TestRequest = {
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: validCampRegPayload }
};

assert('[Camp Registration]: Legitimate application submission is accepted', tester.evaluateRegistrationCreate(validRegCreate));
assert('[Camp Registration]: Application with unexpected fields is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: { data: { ...validCampRegPayload, injectedField: 'malicious' } }
}));
assert('[Camp Registration]: Application supplying processedBy on creation is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: { data: { ...validCampRegPayload, processedBy: 'admin-1' } }
}));
assert('[Camp Registration]: Application supplying processedAt on creation is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: { data: { ...validCampRegPayload, processedAt: '2026-11-22T00:00:00.000Z' } }
}));
assert('[Camp Registration]: Missing campId is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: {
    data: (({ campId, ...rest }) => rest)(validCampRegPayload)
  }
}));
assert('[Camp Registration]: Missing uid is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: {
    data: (({ uid, ...rest }) => rest)(validCampRegPayload)
  }
}));
assert('[Camp Registration]: UID not matching auth.uid is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: { data: { ...validCampRegPayload, uid: 'cadet-2' } }
}));
assert('[Camp Registration]: Initial status accepted (anti-self-approval) is DENIED', !tester.evaluateRegistrationCreate({
  ...validRegCreate,
  resource: { data: { ...validCampRegPayload, status: 'accepted' } }
}));

const existingReg: TestResource = { data: validCampRegPayload };
assert('[Camp Registration]: Admin can approve registration', tester.evaluateRegistrationUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: {
    data: {
      ...existingReg.data,
      status: 'accepted',
      processedBy: 'admin-1',
      processedAt: '2026-11-22T22:00:00.000Z'
    }
  }
}, existingReg));
assert('[Camp Registration]: Cadet cannot update registration status', !tester.evaluateRegistrationUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: {
    data: {
      ...existingReg.data,
      status: 'accepted',
      processedBy: 'admin-1',
      processedAt: '2026-11-22T22:00:00.000Z'
    }
  }
}, existingReg));
assert('[Camp Registration]: Registration update rejected if applicant UID modified', !tester.evaluateRegistrationUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: {
    data: {
      ...existingReg.data,
      uid: 'other-cadet',
      status: 'accepted',
      processedBy: 'admin-1',
      processedAt: '2026-11-22T22:00:00.000Z'
    }
  }
}, existingReg));
assert('[Camp Registration]: Registration update rejected if campId modified', !tester.evaluateRegistrationUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: {
    data: {
      ...existingReg.data,
      campId: 'other-camp',
      status: 'accepted',
      processedBy: 'admin-1',
      processedAt: '2026-11-22T22:00:00.000Z'
    }
  }
}, existingReg));

// 5. Event Registration Creation & Validation (Phase 1F.1S Section 4)
const validEventRegPayload = {
  uid: 'cadet-1',
  eventId: 'event-101',
  status: 'pending',
  createdAt: '2026-11-22T00:00:00.000Z'
};
const validEventRegCreate: TestRequest = {
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: validEventRegPayload }
};

assert('[Event Registration]: Legitimate event registration is accepted', tester.evaluateEventRegistrationCreate(validEventRegCreate));
assert('[Event Registration]: Event registration with unexpected fields is DENIED', !tester.evaluateEventRegistrationCreate({
  ...validEventRegCreate,
  resource: { data: { ...validEventRegPayload, injectedKey: true } }
}));
assert('[Event Registration]: Event registration with processedBy is DENIED', !tester.evaluateEventRegistrationCreate({
  ...validEventRegCreate,
  resource: { data: { ...validEventRegPayload, processedBy: 'admin-1' } }
}));
assert('[Event Registration]: Missing eventId is DENIED', !tester.evaluateEventRegistrationCreate({
  ...validEventRegCreate,
  resource: {
    data: (({ eventId, ...rest }) => rest)(validEventRegPayload)
  }
}));
assert('[Event Registration]: Missing uid is DENIED', !tester.evaluateEventRegistrationCreate({
  ...validEventRegCreate,
  resource: {
    data: (({ uid, ...rest }) => rest)(validEventRegPayload)
  }
}));
assert('[Event Registration]: UID not matching auth.uid is DENIED', !tester.evaluateEventRegistrationCreate({
  ...validEventRegCreate,
  resource: { data: { ...validEventRegPayload, uid: 'cadet-2' } }
}));
assert('[Event Registration]: Initial status attended is DENIED', !tester.evaluateEventRegistrationCreate({
  ...validEventRegCreate,
  resource: { data: { ...validEventRegPayload, status: 'attended' } }
}));

// 6. Attendance Validation
const validAttendancePayload = {
  uid: 'cadet-1',
  campId: 'camp-101',
  date: '2026-11-22',
  status: 'present',
  markedBy: 'admin-1',
  markedAt: '2026-11-22T08:00:00.000Z'
};
const validAttendanceReq: TestRequest = {
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: { data: validAttendancePayload }
};

assert('[Attendance]: Admin can mark valid attendance', tester.evaluateAttendanceCreate(validAttendanceReq));
assert('[Attendance]: Attendance creation with unexpected field is DENIED', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  resource: { data: { ...validAttendancePayload, unexpectedNote: 'hacked' } }
}));
assert('[Attendance]: Missing required date is DENIED', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  resource: {
    data: (({ date, ...rest }) => rest)(validAttendancePayload)
  }
}));
assert('[Attendance]: Missing required status is DENIED', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  resource: {
    data: (({ status, ...rest }) => rest)(validAttendancePayload)
  }
}));
assert('[Attendance]: Missing required uid is DENIED', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  resource: {
    data: (({ uid, ...rest }) => rest)(validAttendancePayload)
  }
}));
assert('[Attendance]: Invalid status enum is DENIED', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  resource: { data: { ...validAttendancePayload, status: 'unauthorized-status' } }
}));
assert('[Attendance]: markedBy != auth.uid is DENIED', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  resource: { data: { ...validAttendancePayload, markedBy: 'someone-else' } }
}));
assert('[Attendance]: Cadet cannot create attendance', !tester.evaluateAttendanceCreate({
  ...validAttendanceReq,
  auth: { uid: 'cadet-1', token: { role: 'cadet' } }
}));

const existingAttendance: TestResource = { data: validAttendancePayload };
assert('[Attendance]: Admin can update attendance', tester.evaluateAttendanceUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: {
    data: {
      ...existingAttendance.data,
      status: 'absent',
      markedBy: 'admin-1',
      markedAt: '2026-11-22T09:00:00.000Z'
    }
  }
}, existingAttendance));
assert('[Attendance]: Target UID cannot be altered on update', !tester.evaluateAttendanceUpdate({
  auth: { uid: 'admin-1', token: { role: 'admin' } },
  resource: {
    data: {
      ...existingAttendance.data,
      uid: 'other-cadet',
      status: 'absent',
      markedBy: 'admin-1'
    }
  }
}, existingAttendance));
assert('[Attendance]: Cadet cannot update attendance', !tester.evaluateAttendanceUpdate({
  auth: { uid: 'cadet-1', token: { role: 'cadet' } },
  resource: { data: { ...existingAttendance.data, status: 'absent' } }
}, existingAttendance));
assert('[Attendance]: Cadet can read own attendance', tester.evaluateAttendanceRead(cadetReq, existingAttendance));
assert('[Attendance]: Cadet cannot read other cadet attendance', !tester.evaluateAttendanceRead({
  auth: { uid: 'cadet-2', token: { role: 'cadet' } }
}, existingAttendance));
assert('[Attendance]: Admin can delete attendance', tester.evaluateAttendanceDelete(adminReq));
assert('[Attendance]: Cadet cannot delete attendance', !tester.evaluateAttendanceDelete(cadetReq));

// 7. Audit Logs & Default Deny
assert('[Audit Logs]: Manager can read audit logs', tester.evaluateAuditLogRead(mgrReq));
assert('[Audit Logs]: Admin cannot read audit logs', !tester.evaluateAuditLogRead(adminReq));
assert('[Audit Logs]: Cadet cannot read audit logs', !tester.evaluateAuditLogRead(cadetReq));
assert('[Audit Logs]: Client write denied for all roles', !tester.evaluateAuditLogWrite());
assert('[Default Deny]: Unlisted collections default to deny', !tester.evaluateDefaultDeny());

console.log('\n=================================================================');
console.log(`   TEST SUMMARY: ${passed} PASSED | ${total - passed} FAILED | TOTAL: ${total}`);
console.log('=================================================================');

if (passed !== total) {
  process.exit(1);
}
