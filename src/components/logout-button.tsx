'use client';

import * as React from 'react';
import { useAuth } from '@/firebase';
import { executeLogout } from '@/lib/auth-client';
import { LogOut, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LogoutButtonProps {
  className?: string;
  label?: string;
  variant?: 'sidebar' | 'menu-item' | 'button';
  iconClassName?: string;
}

export function LogoutButton({
  className,
  label = 'Terminate Session',
  variant = 'sidebar',
  iconClassName = 'w-5 h-5',
}: LogoutButtonProps) {
  const auth = useAuth();
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  const handleSignOut = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsSigningOut(true);
    await executeLogout(auth);
  };

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={isSigningOut}
      className={cn(
        'flex items-center w-full text-left transition-colors cursor-pointer disabled:opacity-50',
        variant === 'sidebar' &&
          'h-11 px-3 rounded-md text-destructive hover:bg-destructive/10 text-[10px] font-bold uppercase tracking-[0.2em]',
        variant === 'menu-item' &&
          'text-destructive focus:bg-destructive focus:text-white px-2 py-1.5 text-[10px] font-bold uppercase tracking-widest rounded-sm',
        className
      )}
    >
      {isSigningOut ? (
        <Loader2 className={cn('animate-spin mr-2', iconClassName)} />
      ) : (
        <LogOut className={cn('mr-2 shrink-0', iconClassName)} />
      )}
      <span>{isSigningOut ? 'Terminating...' : label}</span>
    </button>
  );
}
