"use client"

import * as React from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { CreditCard, LogOut, Settings, User } from "lucide-react"
import Link from "next/link"
import { useUser, useDoc } from "@/firebase"
import { useAvatarUrl } from "@/hooks/use-avatar-url"
import type { UserRole, User as UserDef } from "@/lib/definitions"
import { LogoutButton } from "./logout-button"

export function UserNav() {
  const { user: authUser } = useUser();
  const { data: profile } = useDoc<UserDef>(authUser?.uid ? `users/${authUser.uid}` : '');
  const [claimRole, setClaimRole] = React.useState<UserRole | null>(null);

  React.useEffect(() => {
    let isMounted = true;
    async function loadClaims() {
      if (authUser) {
        try {
          const res = await authUser.getIdTokenResult();
          if (isMounted && res.claims.role) {
            setClaimRole(res.claims.role as UserRole);
          }
        } catch {
          // Ignore
        }
      }
    }
    loadClaims();
    return () => {
      isMounted = false;
    };
  }, [authUser]);

  const userRole: UserRole = claimRole || "cadet";
  const profileLink = `/${userRole}/profile`;
  const settingsLink = `/${userRole}/settings`;
  const billingLink = `/${userRole}/billing`;
  
  const displayName = profile?.displayName || "Authorized User";
  const userEmail = profile?.email || authUser?.email || "secure@ncc.gov.in";
  const avatarPath = profile?.avatarUrl;
  const resolvedAvatarUrl = useAvatarUrl(avatarPath);
  const userInitial = displayName.charAt(0).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-9 w-9 rounded-full border border-border hover:border-primary/50 transition-all p-0 overflow-hidden">
          <Avatar className="h-full w-full">
            <AvatarImage src={resolvedAvatarUrl || undefined} alt={displayName} className="object-cover" />
            <AvatarFallback className="bg-primary/10 text-primary font-black text-xs">{userInitial}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56 bg-popover/95 border-border backdrop-blur-xl" align="end" forceMount>
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-black text-foreground uppercase tracking-tighter">{displayName}</p>
            <p className="text-[10px] leading-none text-muted-foreground uppercase tracking-widest truncate">
              {userEmail}
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-border" />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild className="focus:bg-primary focus:text-primary-foreground cursor-pointer">
            <Link href={profileLink} className="flex items-center w-full">
              <User className="mr-2 h-4 w-4" />
              <span className="text-[10px] font-bold uppercase tracking-widest">Dossier</span>
            </Link>
          </DropdownMenuItem>
          { (userRole === 'co' || userRole === 'adjutant_officer' || userRole === 'sm') &&
            <DropdownMenuItem asChild className="focus:bg-primary focus:text-primary-foreground cursor-pointer">
              <Link href={billingLink} className="flex items-center w-full">
                <CreditCard className="mr-2 h-4 w-4" />
                <span className="text-[10px] font-bold uppercase tracking-widest">Requisitions</span>
              </Link>
            </DropdownMenuItem>
          }
          <DropdownMenuItem asChild className="focus:bg-primary focus:text-primary-foreground cursor-pointer">
            <Link href={settingsLink} className="flex items-center w-full">
              <Settings className="mr-2 h-4 w-4" />
              <span className="text-[10px] font-bold uppercase tracking-widest">Comms Config</span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator className="bg-border" />
        <div className="p-1">
          <LogoutButton variant="menu-item" label="Terminate Session" />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
