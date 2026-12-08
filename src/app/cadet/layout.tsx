import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarInset,
} from "@/components/ui/sidebar"
import { LayoutDashboard, User, Tent, CheckCircle, LogOut, Settings, Calendar } from "lucide-react"
import { Logo } from "@/components/logo"
import { PortalHeader } from "@/components/portal-header"
import { AuthGuard } from "@/components/auth-guard"
import { LogoutButton } from "@/components/logout-button"
import { requireServerAuth } from "@/lib/auth-server"
import Link from "next/link"

export const dynamic = 'force-dynamic'

export default async function CadetLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Server-side cryptographic authorization before rendering layout shell or children
  await requireServerAuth(['cadet'])

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <Logo imageSrc="/emblem.jpg" />
        </SidebarHeader>
        <SidebarContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Dashboard">
                <Link href="/cadet">
                  <LayoutDashboard />
                  Dashboard
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Profile">
                <Link href="/cadet/profile">
                  <User />
                  Profile
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Camps">
                <Link href="/cadet/camps">
                  <Tent />
                  Camps
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
             <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Events">
                <Link href="/cadet/events">
                  <Calendar />
                  Events
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Attendance">
                <Link href="/cadet/attendance">
                  <CheckCircle />
                  Attendance
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarContent>
        <SidebarHeader className="mt-auto">
           <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Settings">
                <Link href="/cadet/settings">
                  <Settings />
                  Settings
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
             <SidebarMenuItem>
               <LogoutButton variant="sidebar" label="Log Out" />
             </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
      </Sidebar>
      <SidebarInset>
        <PortalHeader />
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <AuthGuard allowedRoles={['cadet']}>
            {children}
          </AuthGuard>
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
