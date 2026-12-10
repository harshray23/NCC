export type GuardianLinkStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'exception_review'
  | 'revoked';

export type GuardianRelationshipType = 'parent' | 'legal_guardian' | 'sibling_guardian' | 'other';

export interface GuardianLinkRecord {
  id: string;
  guardianUid: string;
  cadetUid: string;
  battalionId: string;
  institutionId: string;
  relationshipType: GuardianRelationshipType;
  status: GuardianLinkStatus;
  requestedAt: unknown;
  requestedByUid: string;
  verifiedByUid?: string;
  verifiedAt?: unknown;
  decisionReason?: string;
  isException: boolean;
  exceptionReviewedByUid?: string;
  exceptionReviewedAt?: unknown;
  revokedByUid?: string;
  revokedAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PermittedGuardianChildDTO {
  linkId: string;
  cadetUid: string;
  displayName: string;
  regimentalNumber: string;
  rank: string;
  year?: number;
  dept?: string;
  institutionId: string;
  battalionId: string;
}

const ALLOWED_TRANSITIONS: Record<GuardianLinkStatus, GuardianLinkStatus[]> = {
  pending: ['approved', 'rejected', 'exception_review'],
  exception_review: ['approved', 'rejected'],
  approved: ['revoked'],
  rejected: [],
  revoked: [],
};

export function assertGuardianLinkTransition(
  from: GuardianLinkStatus,
  to: GuardianLinkStatus
): void {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
    throw new Error(`INVALID_GUARDIAN_LINK_TRANSITION: ${from} -> ${to}`);
  }
}
