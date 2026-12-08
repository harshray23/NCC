'use server';
/**
 * @fileOverview Staff account provisioning server action.
 * 
 * POLICY ENFORCEMENT (Phase 1C.1):
 * High-privilege account provisioning (Administrator and Manager) is strictly restricted.
 * In accordance with institutional security policy:
 * - Manager creates administrator: DENY
 * - Manager creates manager: DENY
 * - Administrator creates administrator: DENY
 * - Administrator creates manager: DENY
 * Ordinary management roles cannot provision high-privilege credentials.
 * Fails closed. Staff credential provisioning is restricted by security policy.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { auth, db } from '@/firebase/admin';
import { verifyTrustedCaller, logAuditEvent } from '@/lib/auth-server';

export const CreateStaffInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(100, 'Name cannot exceed 100 characters.')
    .describe("The staff member's full name."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid official email address.')
    .describe("The staff member's official email address."),
  role: z
    .enum(['co', 'adjutant_officer', 'sm', 'staff', 'ano_cto'])
    .describe("The assigned command role."),
  password: z
    .string()
    .min(8, 'Credential password must be at least 8 characters.')
    .max(128, 'Password exceeds maximum length.')
    .describe("The initial access credential."),
});
export type CreateStaffInput = z.infer<typeof CreateStaffInputSchema>;

export const CreateStaffOutputSchema = z.object({
  uid: z.string(),
});
export type CreateStaffOutput = z.infer<typeof CreateStaffOutputSchema>;

export async function createStaff(input: CreateStaffInput): Promise<CreateStaffOutput> {
  return createStaffFlow(input);
}

const createStaffFlow = ai.defineFlow(
  {
    name: 'createStaffFlow',
    inputSchema: CreateStaffInputSchema,
    outputSchema: CreateStaffOutputSchema,
  },
  async (input) => {
    // 1. Mandatory server-side cryptographic authentication from session cookie
    const caller = await verifyTrustedCaller();

    if (!auth || !db) {
      throw new Error('COMMAND_INITIALIZATION_ERROR: Secure services unavailable.');
    }

    const { email, role } = input;

    // 2. Unprivileged roles (e.g. cadet, guardian) cannot execute command actions
    if (caller.role === 'cadet' || caller.role === 'guardian') {
      throw new Error('UNAUTHORIZED: Insufficient security clearance for this command action.');
    }

    // 3. Record security audit log for attempted high-privilege provisioning
    await logAuditEvent(caller.uid, 'STAFF_PROVISIONING_DENIED', 'N/A', {
      attemptedRole: role,
      attemptedEmail: email,
      callerRole: caller.role,
      callerEmail: caller.email || caller.uid,
      reason: 'POLICY_PROHIBITED: Operational command roles cannot provision staff accounts.',
    });

    // 4. Fail-closed policy enforcement
    throw new Error(
      'SECURITY_VIOLATION: High-privilege staff provisioning is restricted. Operational command roles cannot provision staff accounts.'
    );
  }
);
