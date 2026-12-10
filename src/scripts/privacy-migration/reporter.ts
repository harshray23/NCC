import type { RecordAuditEntry } from './engine';
import type { ReconciliationSummary } from './reconcile';

export interface MigrationReportBundle {
  generatedAt: string;
  mode: string;
  projectId: string;
  summary: ReconciliationSummary;
  records: RecordAuditEntry[];
}

export function renderMarkdownReport(bundle: MigrationReportBundle): string {
  const s = bundle.summary;
  const lines: string[] = [
    `# Privacy Migration Rehearsal Report (${bundle.mode.toUpperCase()})`,
    '',
    `- **Project:** \`${bundle.projectId}\``,
    `- **Generated At:** ${bundle.generatedAt}`,
    `- **Reconciliation Balanced:** ${s.balanced}`,
    '',
    '## Aggregate Totals',
    `- Discovered: ${s.discovered}`,
    `- Eligible: ${s.eligible}`,
    `- Quarantined: ${s.quarantined}`,
    `- Aadhaar Detected (Excluded): ${s.aadhaarDetected}`,
    `- Private Profiles Created / Would Create: ${s.privateProfilesWouldCreateOrCreated}`,
    `- Verified: ${s.verified}`,
    `- Unchanged: ${s.unchanged}`,
    `- Failed: ${s.failed}`,
    `- Rolled Back: ${s.rolledBack}`,
    `- Missing Scope: ${s.missingScope}`,
    `- Obsolete Roles: ${s.obsoleteRoles}`,
    `- Malformed Identities: ${s.malformedIdentities}`,
    `- Conflicting Profiles: ${s.conflictingProfiles}`,
    '',
    '## Record Summary (Zero PII)',
    '| Record ID | Role | Validation | Aadhaar | State | Verification |',
    '|---|---|---|---|---|---|',
  ];

  for (const r of bundle.records) {
    lines.push(
      `| \`${r.recordId}\` | \`${r.originalRole}\` | ${r.validationResult} | ${r.aadhaarDetected ? 'EXCLUDED_BY_PRIVACY_POLICY' : 'NO'} | ${r.migrationState} | ${r.verificationResult} |`
    );
  }

  return lines.join('\n') + '\n';
}
