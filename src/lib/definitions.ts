
/**
 * NCC Management System - Core Identity & Authorization Definitions
 * Phase 2B: Seven-Role Command Hierarchy & Identity Foundation
 */

/**
 * NCC Management System - Core Identity & Authorization Definitions
 * Phase 2B.2: Authoritative Seven-Role Command Hierarchy
 * 
 * The system accepts exactly seven canonical operational roles:
 * - co: Commanding Officer
 * - adjutant_officer: Adam Officer (strictly displayed as "Adam Officer")
 * - sm: Subedar Major (SM)
 * - staff: Battalion Staff
 * - ano_cto: ANO / CTO
 * - cadet: Cadet
 * - guardian: Guardian
 * 
 * Legacy roles (admin, manager) are completely eliminated from authorization.
 */

// Authoritative 7-role operational command hierarchy
export type UserRole =
  | 'co'                 // Commanding Officer
  | 'adjutant_officer'   // Adam Officer (Note: Display designation is strictly Adam Officer)
  | 'sm'                 // Subedar Major (SM)
  | 'staff'              // Battalion Staff (PI Staff / Office Staff)
  | 'ano_cto'            // Associate NCC Officer / Caretaker Officer
  | 'cadet'              // Cadet
  | 'guardian';          // Parent / Legal Guardian

/**
 * Canonical Display Designations
 * Note: adjutant_officer display designation MUST be "Adam Officer".
 */
export const ROLE_DISPLAY_NAMES: Readonly<Record<UserRole, string>> = Object.freeze({
  co: 'Commanding Officer',
  adjutant_officer: 'Adam Officer',
  sm: 'Subedar Major (SM)',
  staff: 'Battalion Staff',
  ano_cto: 'ANO / CTO',
  cadet: 'Cadet',
  guardian: 'Guardian',
});

/**
 * NCC / Armed Forces Military Ranks
 * IMPORTANT ARCHITECTURAL PRINCIPLE:
 * Military rank represents ceremonial or military seniority and MUST NEVER
 * be used as a source of system authorization permissions. System permissions
 * are derived exclusively from verified custom claims (UserRole).
 */
export type MilitaryRank =
  | 'CDT'       // Cadet
  | 'LCPL'      // Lance Corporal
  | 'CPL'       // Corporal
  | 'SGT'       // Sergeant
  | 'CSGT'      // Company Sergeant Major
  | 'CQMS'      // Company Quartermaster Sergeant
  | 'JUO'       // Junior Under Officer
  | 'SUO'       // Senior Under Officer
  | 'CHM'       // Company Havildar Major
  | 'SUB'       // Subedar
  | 'SM'        // Subedar Major
  | 'LT'        // Lieutenant
  | 'CAPT'      // Captain
  | 'MAJ'       // Major
  | 'LT_COL'    // Lieutenant Colonel
  | 'COL'       // Colonel
  | string;

/**
 * Official military appointment / designation title.
 * e.g. "Commanding Officer", "Adam Officer", "Subedar Major", "ANO - SXC"
 * Note: Like rank, designation is informational and does NOT grant authorization.
 */
export type UserDesignation = string;

/**
 * Battalion Status (Canonical)
 */
export type BattalionStatus = 'active' | 'inactive';

/**
 * Battalion Identity Schema
 * Represents the primary battalion operational command entity.
 */
export type Battalion = {
  id: string;
  name: string;
  code: string;
  headquarters?: string;
  status: BattalionStatus;
  createdAt: string;
  updatedAt: string;
};

/**
 * Institution Type (Canonical: 'school' | 'college')
 */
export type InstitutionType = 'school' | 'college';
export type InstitutionCategory = InstitutionType; // Deprecated alias for InstitutionType

/**
 * Institution Status (Canonical)
 */
export type InstitutionStatus = 'active' | 'inactive';

/**
 * Institution (School / College Unit) Schema
 * Represents an affiliated educational institution hosting an NCC company/troop.
 * An institution strictly belongs to exactly one battalion.
 */
export type Institution = {
  id: string;
  name: string;
  code: string;
  battalionId: string;
  institutionType: InstitutionType;
  assignedAnoUid?: string;
  status: InstitutionStatus;
  createdAt: string;
  updatedAt: string;
};

/**
 * Guardian Link Schema
 * Represents an explicitly verified parent/guardian link to an enrolled cadet.
 * Zero unverified or self-asserted relationships are permitted.
 */
export type GuardianRelationship = 'parent' | 'legal_guardian';
export type GuardianLinkStatus = 'active' | 'suspended';

export type GuardianLink = {
  id: string;
  guardianUid: string;
  cadetUid: string;
  relationship: GuardianRelationship;
  verifiedBy: string; // Staff UID who verified the link
  verifiedAt: string; // ISO date string
  status: GuardianLinkStatus;
};

/**
 * Custom Claims Payload Schema
 * Represents authoritative, server-minted Firebase Custom Claims.
 * Must remain compact (<1000 bytes) and contain only verified identity fields.
 * Every role strictly requires battalionId. ano_cto and cadet additionally require institutionId.
 */
export type CustomClaimsPayload = {
  role: UserRole;
  battalionId: string;
  institutionId?: string;
};

/**
 * Normalized Server Identity
 * Represents an authenticated caller with verified claims and operational scope.
 */
export type UserIdentity = {
  uid: string;
  email?: string;
  role: UserRole;
  battalionId: string;
  institutionId?: string;
  token?: string;
};

export type User = {
  id: string; // This will be the Firebase Auth UID
  displayName: string;
  email: string; // Used for auth
  regimentalNumber?: string; // Only for cadets
  role: UserRole;
  /** @deprecated Transitional read-only fallback for un-migrated historical accounts; new writes go to PrivateUserProfile. */
  phone?: string;
  year?: number; // Only for cadets
  dept?: string;
  rank?: MilitaryRank;
  collegeName?: string; // Preserved for backward compatibility
  /** @deprecated Transitional read-only fallback for un-migrated historical accounts; new writes go to PrivateUserProfile. */
  address?: string;
  /** @deprecated Transitional read-only fallback for un-migrated historical accounts; new writes go to PrivateUserProfile. */
  guardianName?: string;
  createdAt: any; // Can be Timestamp
  updatedAt: any; // Can be Timestamp
  avatarUrl?: string;
  // Structural operational identity fields
  battalionId?: string;
  institutionId?: string;
  designation?: UserDesignation;
};

/**
 * Private Personal Profile Record (/privateProfiles/{uid})
 * Phase 2C.5B: Separates sensitive contact and guardian-name fields from operational /users/{uid}.
 * Never includes login email (Auth is authoritative), plaintext Aadhaar, or authorization relationships.
 */
export type PrivateUserProfile = {
  id: string;
  battalionId: string;
  phone?: string;
  address?: string;
  guardianName?: string;
  updatedAt: any; // Firestore Timestamp
};

export type Camp = {
  id: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  location: string;
  createdBy: string; // UID of admin
  createdAt: string;
  updatedAt: string;
  capacity?: number;
  registrations?: number;
  battalionId?: string;
};

export type RegistrationStatus = 'pending' | 'accepted' | 'rejected';

export type CampRegistration = {
  id: string;
  campId: string;
  uid: string; // cadet's UID
  status: RegistrationStatus;
  createdAt: string;
  processedBy?: string; // UID of admin
  processedAt?: string;
  battalionId?: string;
};

export type AttendanceStatus = 'present' | 'absent';

export type Attendance = {
  id: string;
  campId?: string;
  uid: string; // cadet's UID
  date: string;
  status: AttendanceStatus;
  markedBy: string; // UID of admin
  markedAt: string;
};

export type AuditLog = {
  id: string;
  actorUid: string;
  action: string;
  targetId?: string;
  meta?: Record<string, any>;
  timestamp: string;
};


// The following types are used for mock data and can be phased out
// as we integrate more with Firebase.

export type Cadet = {
  id: string;
  regimentalNumber: string;
  name: string;
  email: string;
  phone: string;
  year: 1 | 2 | 3;
  rank: string;
  dept: string;
  enrolmentDate: string;
  avatarUrl?: string;
};

export type OldCamp = {
  id: string;
  name: string;
  location: string;
  startDate: string;
  endDate: string;
  description: string;
  capacity: number;
  registrations: number;
};

export type OldCampRegistration = {
  id: string;
  campId: string;
  campName: string;
  cadetId: string;
  cadetName: string;
  status: 'Pending' | 'Accepted' | 'Rejected';
  registeredAt: string;
};

export type OldAttendance = {
  id: string;
  date: string;
  eventName: string;
  status: 'Present' | 'Absent';
};

export type OldActivityLog = {
  id: string;
  user: string;
  role: UserRole;
  action: string;
  timestamp: string;
};

export type ActivityLog = OldActivityLog;

export type OldUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
};
