'use client';

import * as React from 'react';
import type { PermittedGuardianChildDTO } from '@/lib/guardian-link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ShieldCheck, Users, CalendarCheck, Tent, Bell, MessageSquare } from 'lucide-react';

interface Props {
  initialStatus: 'ok' | 'unauthorized' | 'error';
  initialChildren: PermittedGuardianChildDTO[];
  initialMessage?: string;
}

export function GuardianDashboardClient({ initialStatus, initialChildren, initialMessage }: Props) {
  const [selectedUid, setSelectedUid] = React.useState<string>(initialChildren[0]?.cadetUid ?? '');

  if (initialStatus === 'unauthorized') {
    return (
      <Card className="border-destructive/40 bg-destructive/5">
        <CardHeader>
          <CardTitle className="text-base">Access Denied</CardTitle>
          <CardDescription>{initialMessage || 'Guardian authorization is required to view this portal.'}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (initialStatus === 'error') {
    return (
      <Card className="border-amber-500/40 bg-amber-500/5">
        <CardHeader>
          <CardTitle className="text-base">Service Unavailable</CardTitle>
          <CardDescription>{initialMessage || 'Unable to load verified guardian relationships.'}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (initialChildren.length === 0) {
    return (
      <Card className="border-white/10 bg-card/60">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-5 w-5 text-primary" />
            No Approved Guardian Relationships
          </CardTitle>
          <CardDescription>
            You do not currently have any approved cadet links. Pending or exception-review requests grant no child data access until verified by your institution&apos;s ANO/CTO.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const activeChild = initialChildren.find((c) => c.cadetUid === selectedUid) || initialChildren[0];

  return (
    <div className="space-y-6">
      {initialChildren.length > 1 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Select linked cadet">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mr-2 flex items-center gap-1">
            <Users className="h-3.5 w-3.5" /> Linked Cadets:
          </span>
          {initialChildren.map((child) => (
            <button
              key={child.cadetUid}
              type="button"
              onClick={() => setSelectedUid(child.cadetUid)}
              className={`px-3 py-1.5 rounded text-xs font-semibold border transition-colors ${
                child.cadetUid === activeChild.cadetUid
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-white/5 border-white/10 hover:bg-white/10'
              }`}
            >
              {child.displayName} ({child.regimentalNumber})
            </button>
          ))}
        </div>
      )}

      <Card className="border-white/10 bg-card/60">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg">{activeChild.displayName}</CardTitle>
              <CardDescription className="font-mono text-xs mt-1">
                Regimental No: {activeChild.regimentalNumber}
              </CardDescription>
            </div>
            <Badge variant="outline" className="uppercase tracking-widest text-[10px]">
              {activeChild.rank}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3 rounded bg-white/5 border border-white/10">
            <div className="text-muted-foreground uppercase text-[10px]">Battalion</div>
            <div className="font-mono mt-1">{activeChild.battalionId}</div>
          </div>
          <div className="p-3 rounded bg-white/5 border border-white/10">
            <div className="text-muted-foreground uppercase text-[10px]">Institution</div>
            <div className="font-mono mt-1">{activeChild.institutionId}</div>
          </div>
          <div className="p-3 rounded bg-white/5 border border-white/10">
            <div className="text-muted-foreground uppercase text-[10px]">Year</div>
            <div className="font-semibold mt-1">{activeChild.year ?? '—'}</div>
          </div>
          <div className="p-3 rounded bg-white/5 border border-white/10">
            <div className="text-muted-foreground uppercase text-[10px]">Department</div>
            <div className="font-semibold mt-1">{activeChild.dept || '—'}</div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="border-white/10 bg-card/60">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-primary" /> Attendance Overview
            </CardTitle>
            <CardDescription>Verified attendance summary feed is pending backend integration.</CardDescription>
          </CardHeader>
        </Card>
        <Card className="border-white/10 bg-card/60">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Tent className="h-4 w-4 text-primary" /> Camp &amp; Event Participation
            </CardTitle>
            <CardDescription>Verified camp and event participation feed is pending backend integration.</CardDescription>
          </CardHeader>
        </Card>
        <Card className="border-white/10 bg-card/60">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary" /> Battalion &amp; Institution Notices
            </CardTitle>
            <CardDescription>No guardian notices published for this scope.</CardDescription>
          </CardHeader>
        </Card>
        <Card className="border-white/10 bg-card/60">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-primary" /> Guardian Concerns
            </CardTitle>
            <CardDescription>Concern submission workflow is not yet enabled in this phase.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    </div>
  );
}
