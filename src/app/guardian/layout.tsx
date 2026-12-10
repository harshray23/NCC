import { redirect } from 'next/navigation';
import { requireServerAuth } from '@/lib/auth-server';

export const dynamic = 'force-dynamic';

export default async function GuardianLayout({ children }: { children: React.ReactNode }) {
  try {
    await requireServerAuth(['guardian']);
  } catch {
    redirect('/landing?error=access_denied');
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-white/10 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-sm font-black uppercase tracking-widest">NCC Guardian Portal</h1>
          <p className="text-xs text-muted-foreground">Verified Relationship &amp; Cadet Oversight</p>
        </div>
      </header>
      <main className="max-w-6xl mx-auto p-6">{children}</main>
    </div>
  );
}
