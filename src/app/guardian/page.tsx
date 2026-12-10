import { fetchGuardianDashboardData } from './actions';
import { GuardianDashboardClient } from '@/components/guardian-dashboard-client';

export const dynamic = 'force-dynamic';

export default async function GuardianDashboardPage() {
  const result = await fetchGuardianDashboardData();
  return (
    <GuardianDashboardClient
      initialStatus={result.status}
      initialChildren={result.children}
      initialMessage={result.message}
    />
  );
}
