"use client"
import * as React from "react"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { MoreHorizontal, UserCog, ShieldAlert } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useCollection, useUser, useDoc } from "@/firebase"
import type { User as StaffMember } from "@/lib/definitions"
import { query, where } from "firebase/firestore"
import { Skeleton } from "@/components/ui/skeleton"

export default function ManageStaffPage() {
  const { user: authUser } = useUser();
  const { data: profile } = useDoc<StaffMember>(authUser?.uid ? `users/${authUser.uid}` : '');
  const callerBattalionId = profile?.battalionId;

  // Fetch staff members within caller's battalion (Operational staff roles)
  const { data: staff, loading } = useCollection<StaffMember>(callerBattalionId ? "users" : "", {
    q: (ref) => query(
      ref,
      where('battalionId', '==', callerBattalionId),
      where('role', 'in', ['co', 'adjutant_officer', 'sm', 'staff', 'ano_cto'])
    )
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title="MANAGE STAFF"
        description="Strategic overview of command-level administrative personnel."
      >
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-white/10 bg-white/5 text-muted-foreground text-[10px] font-bold uppercase tracking-widest">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
          Provisioning Restricted
        </div>
      </PageHeader>

      <Card className="border-white/5 bg-card/40 backdrop-blur-md">
        <CardHeader className="border-b border-white/5 pb-6">
          <CardTitle className="text-sm font-black uppercase tracking-widest font-headline">Staff Roster</CardTitle>
          <CardDescription className="text-[10px] uppercase tracking-widest">
            Listing of all operational personnel within the battalion. Staff credential provisioning and revocation are restricted by security policy.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-white/5">
              <TableRow className="border-white/5 hover:bg-transparent">
                <TableHead className="text-[10px] font-black uppercase tracking-widest py-5 pl-6">Personnel Name</TableHead>
                <TableHead className="text-[10px] font-black uppercase tracking-widest py-5">Access Email</TableHead>
                <TableHead className="text-[10px] font-black uppercase tracking-widest py-5">Command Role</TableHead>
                <TableHead className="text-right py-5 pr-6"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i} className="border-white/5">
                    <TableCell className="pl-6"><Skeleton className="h-4 w-[150px] bg-white/5" /></TableCell>
                    <TableCell><Skeleton className="h-4 w-[200px] bg-white/5" /></TableCell>
                    <TableCell><Skeleton className="h-6 w-[80px] rounded-full bg-white/5" /></TableCell>
                    <TableCell className="text-right pr-6"><Skeleton className="h-8 w-8 bg-white/5 ml-auto" /></TableCell>
                  </TableRow>
                ))
              ) : staff?.map((member) => (
                <TableRow key={member.id} className="border-white/5 hover:bg-white/5 transition-colors group">
                  <TableCell className="text-sm font-bold text-foreground uppercase tracking-tight py-6 pl-6">
                    {member.displayName} {member.id === authUser?.uid && <span className="ml-2 text-[8px] font-black text-primary border border-primary/30 px-1 rounded">YOU</span>}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground font-mono">
                    {member.designation || 'BATTALION STAFF'}
                  </TableCell>
                  <TableCell>
                    <Badge 
                      variant={member.role === 'co' || member.role === 'adjutant_officer' ? 'default' : 'outline'} 
                      className={`text-[9px] font-black uppercase tracking-widest ${member.role === 'co' ? 'bg-primary text-primary-foreground' : 'border-white/10'}`}
                    >
                      {member.role}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right pr-6">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-8 w-8 hover:bg-primary/20 hover:text-primary transition-all">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-background/95 border-white/10 backdrop-blur-xl">
                        <DropdownMenuLabel className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Personnel Dossier</DropdownMenuLabel>
                        <DropdownMenuItem className="text-xs uppercase tracking-widest text-muted-foreground opacity-60 cursor-not-allowed" disabled>
                          Discharge (Restricted Action)
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
              {!loading && staff?.length === 0 && (
                <TableRow className="border-none">
                  <TableCell colSpan={4} className="h-64 text-center">
                    <div className="flex flex-col items-center gap-2 opacity-30">
                      <UserCog className="w-12 h-12 mb-2" />
                      <p className="text-xs font-black uppercase tracking-[0.3em]">No staff records found</p>
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
