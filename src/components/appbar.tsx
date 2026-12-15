'use client';

import { usePathname } from 'next/navigation';
import { ChevronRight, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

const THEME_COOKIE_KEY = 'theme-state';

export function Appbar() {
  const pathname = usePathname();
  const currentPage = pathname.split('/')[2] || 'dashboard';

  const toggleTheme = () => {
    const isDark = document.documentElement.classList.toggle('dark');
    const value = isDark ? 'dark' : 'light';
    document.cookie = `${THEME_COOKIE_KEY}=${value}; path=/; max-age=31536000; SameSite=Lax`;
  };

  return (
    <section className="bg-card p-4 border-b border-border flex items-center justify-between gap-4">
      <p
        className="text-foreground capitalize flex items-center gap-3 font-medium text-sm"
        id="bread-crumbs"
      >
        <span className="opacity-50">App</span>
        <ChevronRight className="size-4 opacity-50" />
        <span>{currentPage}</span>
      </p>

      <Button
        variant="ghost"
        size="icon"
        type="button"
        aria-label="Toggle theme"
        title="Toggle theme"
        onClick={toggleTheme}
        className="shrink-0"
      >
        <Sun className="size-4 stroke-[2.5] hidden dark:block" />
        <Moon className="size-4 stroke-[2.5] block dark:hidden" />
      </Button>
    </section>
  );
}

