"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { MoonIcon, SunIcon } from "lucide-react"
import { AppSidebar } from "@/components/app-sidebar"
import type { SidebarAdminInfo } from "@/components/nav-user"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"

const THEME_COOKIE_KEY = "theme-state"

export function AdminShell({
  admin,
  defaultOpen,
  onLogout,
  children,
}: {
  admin: SidebarAdminInfo
  defaultOpen: boolean
  onLogout?: () => Promise<{ error: { code: string; message: string } | null }>
  children: ReactNode
}) {
  const pathname = usePathname()
  const segments = pathname.split("/").filter(Boolean)
  const currentSection = segments[1] || "dashboard"
  const currentSubpage = segments[2]

  const toggleTheme = () => {
    const isDark = document.documentElement.classList.toggle("dark")
    const value = isDark ? "dark" : "light"
    document.cookie = `${THEME_COOKIE_KEY}=${value}; path=/; max-age=31536000; SameSite=Lax`
  }

  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <AppSidebar admin={admin} onLogout={onLogout} />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
          <div className="flex items-center gap-2">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-auto"
            />
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem className="hidden md:block">
                  <BreadcrumbLink render={<Link href="/admin" />}>
                    App
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
                {currentSubpage ? (
                  <>
                    <BreadcrumbItem className="hidden md:block">
                      <BreadcrumbLink
                        className="capitalize"
                        render={<Link href={`/admin/${currentSection}`} />}
                      >
                        {currentSection}
                      </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator className="hidden md:block" />
                    <BreadcrumbItem>
                      <BreadcrumbPage className="capitalize">
                        {currentSubpage}
                      </BreadcrumbPage>
                    </BreadcrumbItem>
                  </>
                ) : (
                  <BreadcrumbItem>
                    <BreadcrumbPage className="capitalize">
                      {currentSection}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                )}
              </BreadcrumbList>
            </Breadcrumb>
          </div>

          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Toggle theme"
            title="Toggle theme"
            onClick={toggleTheme}
          >
            <SunIcon className="hidden dark:block" />
            <MoonIcon className="block dark:hidden" />
          </Button>
        </header>
        <div className="flex flex-1 flex-col min-w-0">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  )
}
