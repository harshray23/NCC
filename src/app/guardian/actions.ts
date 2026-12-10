'use server';

import { verifyTrustedCaller } from '@/lib/auth-server';
import type { PermittedGuardianChildDTO } from '@/lib/guardian-link';
import { getGuardianLinkedChildrenData } from '@/lib/guardian-service';

export interface GuardianDashboardResult {
  status: 'ok' | 'unauthorized' | 'error';
  children: PermittedGuardianChildDTO[];
  message?: string;
}

export async function fetchGuardianDashboardData(): Promise<GuardianDashboardResult> {
  let caller;
  try {
    caller = await verifyTrustedCaller();
  } catch {
    return { status: 'unauthorized', children: [], message: 'Authentication required.' };
  }

  if (!caller || caller.role !== 'guardian') {
    return { status: 'unauthorized', children: [], message: 'Guardian authorization required.' };
  }

  try {
    const children = await getGuardianLinkedChildrenData(caller);
    return { status: 'ok', children };
  } catch {
    return { status: 'error', children: [], message: 'Unable to load verified guardian relationships.' };
  }
}
