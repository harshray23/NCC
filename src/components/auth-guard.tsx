'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, useUser } from '@/firebase';
import type { UserRole } from '@/lib/definitions';
import { ShieldAlert, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { executeLogout } from '@/lib/auth-client';

interface AuthGuardProps {
  children: React.ReactNode;
  allowedRoles: UserRole[];
}

export function AuthGuard({ children, allowedRoles }: AuthGuardProps) {
  const router = useRouter();
  const auth = useAuth();
  const { user: authUser, loading: authLoading } = useUser();
  const [tokenRole, setTokenRole] = React.useState<UserRole | null>(null);
  const [isVerifying, setIsVerifying] = React.useState(true);

  React.useEffect(() => {
    let isMounted = true;

    async function checkTokenRole() {
      if (!authUser) {
        if (!authLoading && isMounted) {
          setIsVerifying(false);
          router.replace('/landing');
        }
        return;
      }

      try {
        const tokenResult = await authUser.getIdTokenResult();
        const claimRole = tokenResult.claims.role as UserRole | undefined;

        if (isMounted) {
          if (claimRole) {
            setTokenRole(claimRole);
          }
          setIsVerifying(false);
        }
      } catch (err) {
        console.error('TOKEN_VERIFICATION_ERROR:', err);
        if (isMounted) setIsVerifying(false);
      }
    }

    if (!authLoading) {
      checkTokenRole();
    }

    return () => {
      isMounted = false;
    };
  }, [authUser, authLoading, router]);

  // Combined loading state
  if (authLoading || isVerifying) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-xs uppercase tracking-widest text-muted-foreground font-mono">
          AUTHENTICATING SECURITY CLEARANCE...
        </p>
      </div>
    );
  }

  // Not authenticated
  if (!authUser) {
    return null;
  }

  // Authority is derived STRICTLY from cryptographic custom claims
  const effectiveRole: UserRole | null = tokenRole;
  const isAuthorized = effectiveRole ? allowedRoles.includes(effectiveRole) : false;

  if (!isAuthorized) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6 space-y-4">
        <div className="p-4 rounded-full bg-destructive/10 border border-destructive/20 text-destructive">
          <ShieldAlert className="w-12 h-12" />
        </div>
        <h1 className="text-2xl font-black uppercase tracking-tight text-foreground font-headline">
          ACCESS RESTRICTED
        </h1>
        <p className="text-xs text-muted-foreground uppercase tracking-widest max-w-md">
          Your credentials [{effectiveRole ? effectiveRole.toUpperCase() : 'UNAUTHORIZED'}] do not have operational clearance for this portal.
        </p>
        <div className="flex gap-4 pt-4">
          {effectiveRole && (
            <Button
              variant="outline"
              onClick={() => router.push(`/${effectiveRole}`)}
              className="text-xs font-bold uppercase tracking-widest"
            >
              Go to My Portal
            </Button>
          )}
          <Button
            variant="destructive"
            onClick={() => executeLogout(auth)}
            className="text-xs font-bold uppercase tracking-widest"
          >
            Sign Out
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
