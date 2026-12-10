'use server';
/**
 * @fileOverview Secure server action for enrolling new cadets.
 * Phase 2C.1: Battalion & Institution Scope Foundation.
 *
 * Enforces server-side authentication and requires Command Officer (CO / Adam Officer)
 * or institutional ANO/CTO clearance.
 *
 * Organizational Scoping Rules:
 * - CO / Adam Officer: Must provide target institutionId; independently validated against caller battalion.
 * - ANO / CTO: Strictly bound to caller's verified institutionId; client override rejected.
 * - Nonexistent, inactive, or cross-battalion institutions fail closed before account creation.
 * - Hardcoded fallback eliminated. Zero orphaned accounts.
 */

import { ai } from '@/ai/genkit';
import { z } from 'genkit';
import { auth, db } from '@/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuthorizedRole, logAuditEvent } from '@/lib/auth-server';
import { resolveTargetInstitution } from '@/lib/institution-resolver';

export const CreateCadetInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(100, 'Name cannot exceed 100 characters.')
    .describe("The cadet's full name."),
  regimentalNumber: z
    .string()
    .trim()
    .min(5, 'Regimental number must be at least 5 characters.')
    .max(30, 'Regimental number cannot exceed 30 characters.')
    .regex(/^[A-Za-z0-9/_-]+$/, "Invalid regimental number format.")
    .describe("The cadet's unique regimental number."),
  year: z
    .number()
    .int()
    .min(1, 'Year of study must be 1, 2, or 3.')
    .max(3, 'Year of study must be 1, 2, or 3.')
    .describe("The cadet's year of study (1, 2, or 3)."),
  dept: z
    .string()
    .trim()
    .min(2, 'Department name must be at least 2 characters.')
    .max(50, 'Department name cannot exceed 50 characters.')
    .describe("The cadet's department/branch."),
  password: z
    .string()
    .min(8, 'Access password must be at least 8 characters.')
    .max(128, 'Password exceeds maximum length.')
    .describe("The initial password for the cadet."),
  phone: z
    .string()
    .trim()
    .max(25, 'Phone number cannot exceed 25 characters.')
    .optional()
    .describe("Optional contact phone number stored exclusively in the private profile."),
  institutionId: z
    .string()
    .trim()
    .min(1, 'Target institution ID cannot be empty.')
    .optional()
    .describe("The target institution ID (required for CO / Adam Officer)."),
});
export type CreateCadetInput = z.infer<typeof CreateCadetInputSchema>;

export const CreateCadetOutputSchema = z.object({
  uid: z.string(),
  email: z.string(),
});
export type CreateCadetOutput = z.infer<typeof CreateCadetOutputSchema>;

export async function createCadet(input: CreateCadetInput): Promise<CreateCadetOutput> {
  return createCadetFlow(input);
}

const createCadetFlow = ai.defineFlow(
  {
    name: 'createCadetFlow',
    inputSchema: CreateCadetInputSchema,
    outputSchema: CreateCadetOutputSchema,
  },
  async (input) => {
    // 1. Mandatory server-side cryptographic authentication from session cookie
    const caller = await requireAuthorizedRole(['co', 'adjutant_officer', 'ano_cto']);

    if (!auth || !db) {
      throw new Error('COMMAND_INITIALIZATION_ERROR: Secure services unavailable.');
    }

    const { displayName, regimentalNumber, year, dept, password, phone, institutionId } = input;
    const normalizedRegNo = regimentalNumber.trim().toUpperCase();
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    const serverTimestamp = FieldValue.serverTimestamp();

    // 2. Authoritative Institution Resolution (Must occur BEFORE account provisioning)
    let validatedInstitutionId: string;

    if (caller.role === 'ano_cto') {
      // ANO/CTO is strictly bound to their own institution
      if (!caller.institutionId || !caller.institutionId.trim()) {
        throw new Error('SECURITY_VIOLATION: Caller lacks an authorized institution operational scope.');
      }
      if (institutionId && institutionId.trim() !== caller.institutionId.trim()) {
        throw new Error(
          'UNAUTHORIZED_INSTITUTION_ASSIGNMENT: ANO/CTO cannot enroll cadets into a different institution.'
        );
      }
      validatedInstitutionId = caller.institutionId.trim();
    } else {
      // CO or Adam Officer must provide a target institution belonging to their battalion
      if (!institutionId || !institutionId.trim()) {
        throw new Error(
          'MISSING_TARGET_INSTITUTION: Command officers must specify a target institution ID for cadet enrollment.'
        );
      }
      const resolved = await resolveTargetInstitution({
        institutionId: institutionId.trim(),
        callerBattalionId: caller.battalionId,
      });
      validatedInstitutionId = resolved.id;
    }

    // Create a sanitized "shadow email" for the cadet to use with Firebase Auth
    const cleanId = normalizedRegNo.toLowerCase().replace(/[^a-z0-9]/g, '');
    const email = `${cleanId}@cadet.ncc.portal`;

    // 3. Validate against existing regimental numbers in Firebase Authentication
    try {
      const existingUser = await auth.getUserByEmail(email);
      if (existingUser) {
        throw new Error('REGISTRATION_CONFLICT: A cadet with this regimental number is already enrolled.');
      }
    } catch (err: any) {
      if (err.code !== 'auth/user-not-found') {
        throw err;
      }
    }

    // 4. Validate against existing regimental numbers in Firestore
    const existingDoc = await db
      .collection('users')
      .where('regimentalNumber', '==', normalizedRegNo)
      .limit(1)
      .get();
    if (!existingDoc.empty) {
      throw new Error('REGISTRATION_CONFLICT: A cadet dossier with this regimental number already exists.');
    }

    // 5. Create user in Firebase Authentication (only after all pre-flight checks succeed)
    const userRecord = await auth.createUser({
      email,
      password,
      displayName,
    });
    const createdFreshAuthUser = Boolean(userRecord?.uid);

    try {
      // 6. Authoritatively assign custom claims from server side with validated operational scopes
      const cadetScope = {
        role: 'cadet' as const,
        battalionId: caller.battalionId,
        institutionId: validatedInstitutionId,
      };
      await auth.setCustomUserClaims(userRecord.uid, cadetScope);

      // 7. Atomically commit separated operational (/users) and private (/privateProfiles) records
      const operationalUserDoc = {
        id: userRecord.uid,
        displayName,
        role: 'cadet' as const,
        regimentalNumber: normalizedRegNo,
        battalionId: cadetScope.battalionId,
        institutionId: cadetScope.institutionId,
        year,
        dept,
        rank: 'CDT' as const, // Initial rank; only command officers can promote
        createdAt: serverTimestamp,
        updatedAt: serverTimestamp,
      };

      const privateProfileDoc: Record<string, any> = {
        id: userRecord.uid,
        battalionId: cadetScope.battalionId,
        updatedAt: serverTimestamp,
      };
      if (cleanPhone.length > 0) {
        privateProfileDoc.phone = cleanPhone;
      }

      const batch = db.batch();
      batch.set(db.collection('users').doc(userRecord.uid), operationalUserDoc);
      batch.set(db.collection('privateProfiles').doc(userRecord.uid), privateProfileDoc);
      await batch.commit();

      // 8. Record immutable security audit event (zero sensitive personal values logged)
      await logAuditEvent(caller.uid, 'CADET_ENROLLED', userRecord.uid, {
        regimentalNumber: normalizedRegNo,
        battalionId: cadetScope.battalionId,
        institutionId: cadetScope.institutionId,
        callerRole: caller.role,
      });

      return {
        uid: userRecord.uid,
        email,
      };
    } catch (err: any) {
      console.error('CADET_PROVISIONING_PARTIAL_FAILURE:', err.message);

      // Compensating transaction: Only delete the newly created Auth record, never an unrelated pre-existing account
      if (createdFreshAuthUser && userRecord?.uid) {
        try {
          await auth.deleteUser(userRecord.uid);
        } catch (cleanupErr: any) {
          console.error('COMPENSATING_CLEANUP_FAILED: Failed to remove newly created Auth user:', cleanupErr.message);
          await auth.updateUser(userRecord.uid, { disabled: true }).catch(() => {});
        }
      }

      throw new Error('PROVISIONING_FAILED: Failed to complete cadet enrollment. Please try again.');
    }
  }
);
