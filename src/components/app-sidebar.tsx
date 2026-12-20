'use client';

import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  FileSpreadsheetIcon,
  FlaskConicalIcon,
  HistoryIcon,
  HourglassIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LogsIcon,
  SettingsIcon,
  ShieldUserIcon,
  UsersIcon,
} from 'lucide-react';
import logoBlack from '@/assets/logo-black.png';
import { NavMain, type NavMainItem } from '@/components/nav-main';
import { NavSecondary } from '@/components/nav-secondary';
import { NavUser, type SidebarAdminInfo } from '@/components/nav-user';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';

export function AppSidebar({
  admin,
  onLogout,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  admin: SidebarAdminInfo;
  onLogout?: () => Promise<{ error: { code: string; message: string } | null }>;
}) {
  const navMain: NavMainItem[] = [
    {
      title: 'Dashboard',
      url: '/admin',
      icon: <LayoutDashboardIcon />,
      exact: true,
    },
    {
      title: 'Employees',
      url: '/admin/employees',
      icon: <UsersIcon />,
    },
    {
      title: 'Shifts',
      url: '/admin/shifts',
      icon: <HourglassIcon />,
      items: [
        { title: 'Scheduled Shifts', url: '/admin/shifts' },
        { title: 'Shift Templates', url: '/admin/shifts/templates' },
      ],
    },
    {
      title: 'Logs',
      url: '/admin/logs',
      icon: <LogsIcon />,
    },
    {
      title: 'Payroll',
      url: '/admin/payroll',
      icon: <FileSpreadsheetIcon />,
    },
    {
      title: 'Requests',
      url: '/admin/requests',
      icon: <InboxIcon />,
    },
    ...(admin.role === 'SUPER_ADMIN'
      ? [
          {
            title: 'Admins',
            url: '/admin/admins',
            icon: <ShieldUserIcon />,
          },
          {
            title: 'Audit Trail',
            url: '/admin/audit-logs',
            icon: <HistoryIcon />,
          },
        ]
      : []),
  ];

  const navSecondary = [
    {
      title: 'Face Test',
      url: '/admin/face-test',
      icon: <FlaskConicalIcon />,
    },
    {
      title: 'Settings',
      url: '/admin/settings',
      icon: <SettingsIcon />,
    },
  ];

  return (
    <Sidebar variant="inset" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/admin" />}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg border border-border bg-card dark:bg-white">
                <Image priority src={logoBlack} width={20} height={20} alt="Attendance App logo" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">Attendance App</span>
                <span className="truncate text-xs text-muted-foreground">Admin Console</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain label="Workspace" items={navMain} />
        <NavSecondary items={navSecondary} className="mt-auto" />
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={admin} onLogout={onLogout} />
      </SidebarFooter>
    </Sidebar>
  );
}
