'use client';

import { type ReactNode, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Hourglass,
  LayoutDashboard,
  Logs,
  PanelLeft,
  Settings,
  ShieldUser,
  Users,
  type LucideIcon,
} from 'lucide-react';
import logoBlack from '@/assets/logo-black.png';
import { cn } from '@/lib/utils';
import { Button, buttonVariants } from '@/components/ui/button';

type Nav = { label: string; to: string; icon: LucideIcon; superAdminOnly?: boolean };

const NAVIGATIONS: { groupName: string; nav: Nav[] }[] = [
  { groupName: 'General', nav: [{ label: 'Dashboard', to: '/admin', icon: LayoutDashboard }] },
  {
    groupName: 'Company',
    nav: [
      { label: 'Employees', to: '/admin/employees', icon: Users },
      { label: 'Shifts', to: '/admin/shifts', icon: Hourglass },
      { label: 'Logs', to: '/admin/logs', icon: Logs },
      { label: 'Admins', to: '/admin/admins', icon: ShieldUser, superAdminOnly: true },
    ],
  },
  { groupName: 'Tools', nav: [{ label: 'Settings', to: '/admin/settings', icon: Settings }] },
];

const SIDEBAR_COOKIE_KEY = 'sidebar-state';

const activeLinkClass = cn(
  buttonVariants({ variant: 'secondary' }),
  'bg-background text-foreground hover:bg-background/80 justify-start w-full px-3'
);
const inactiveLinkClass = cn(
  buttonVariants({ variant: 'ghost' }),
  'justify-start w-full px-3 text-mauve-500 hover:bg-mauve-50'
);

export interface SidebarAdminInfo {
  id: number;
  name: string;
  email: string;
  role: string;
}

export function Sidebar({
  admin,
  initialCollapsed,
  logoutSlot,
}: {
  admin: SidebarAdminInfo;
  initialCollapsed: boolean;
  logoutSlot?: ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const currentPath = pathname.replace(/\/$/, '') || '/';

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE_KEY}=${next ? 'closed' : 'open'}; path=/; max-age=31536000; SameSite=Lax`;
  };

  return (
    <aside
      id="sidebar"
      data-collapsed={collapsed ? 'true' : undefined}
      className="group w-55 data-[collapsed=true]:w-17.25 bg-muted border-r border-border flex flex-col justify-between shrink-0 transition-[width] duration-200 ease-in-out overflow-hidden"
    >
      <div>
        <header className="p-5 flex items-center justify-between gap-6 relative min-h-17.5">
          <div className="p-1 blur-0 bg-card rounded-md border border-border group-data-[collapsed=true]:opacity-0 group-data-[collapsed=true]:blur-md transition-all duration-150 ease-out">
            <Image
              priority
              src={logoBlack}
              width={20}
              height={20}
              alt="Logo"
              className="shrink-0"
            />
          </div>

          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Toggle sidebar"
            onClick={toggleSidebar}
            className="shrink-0 absolute top-5 right-5"
          >
            <PanelLeft className="size-4 stroke-[2.5]" />
          </Button>
        </header>

        <section className="py-10 pt-5">
          <nav className="flex flex-col gap-y-8">
            {NAVIGATIONS.map((group) => {
              const items = group.nav.filter(
                (item) => !item.superAdminOnly || admin.role === 'SUPER_ADMIN'
              );
              if (items.length === 0) return null;

              return (
                <div
                  key={group.groupName}
                  aria-label={group.groupName}
                  className="space-y-3 px-3 pt-6 border-t border-border first:border-none first:pt-0"
                >
                  <span className="text-xs tracking-tight text-foreground block ml-3 text-nowrap group-data-[collapsed=true]:opacity-0 group-data-[collapsed=true]:blur-md transition-all duration-150 ease-out">
                    {group.groupName}
                  </span>

                  <ul>
                    {items.map((item) => {
                      const isActive =
                        item.to === '/admin'
                          ? currentPath === '/admin'
                          : currentPath.startsWith(item.to);
                      const Icon = item.icon;

                      return (
                        <li key={item.to} className="text-foreground">
                          <Link
                            href={item.to}
                            title={item.label}
                            className={isActive ? activeLinkClass : inactiveLinkClass}
                          >
                            <Icon
                              fillOpacity={isActive ? 1 : 0}
                              className="size-4.5 stroke-[2.5] shrink-0 fill-current"
                            />
                            <span className="line-clamp-1 group-data-[collapsed=true]:opacity-0 group-data-[collapsed=true]:blur-md transition-all duration-150 ease-out">
                              {item.label}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </nav>
        </section>
      </div>

      <footer className="p-5 px-3 border-t border-border">
        <div className="group-data-[collapsed=true]:p-0 group-data-[collapsed=true]:bg-transparent group-data-[collapsed=true]:border-none group-data-[collapsed=true]:ml-1 p-3 transition-all duration-150 ease-out rounded-xl flex justify-between gap-6 w-full bg-card border border-border relative">
          <div className="flex items-center gap-2.5">
            <span className="uppercase text-sm bg-muted group-data-[collapsed=true]:bg-card text-muted-foreground border border-border rounded-md size-8 shrink-0 grid place-items-center">
              {admin.name.charAt(0)}
            </span>

            <div className="max-w-30 group-data-[collapsed=true]:opacity-0 group-data-[collapsed=true]:blur-md transition-all duration-150 ease-out">
              <p
                title={admin.name}
                className="text-sm text-foreground line-clamp-1 truncate font-medium leading-5"
              >
                {admin.name}
              </p>
              <p
                title={admin.email}
                className="text-xs text-muted-foreground line-clamp-1 truncate font-normal leading-4"
              >
                {admin.email}
              </p>
            </div>
          </div>

          <div className="group-data-[collapsed=true]:opacity-0 group-data-[collapsed=true]:blur-md group-data-[collapsed=true]:pointer-events-none transition-all duration-150 ease-out absolute top-3 right-3">
            {logoutSlot}
          </div>
        </div>
      </footer>
    </aside>
  );
}

