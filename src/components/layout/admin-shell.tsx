'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Appbar } from './appbar';
import { Sidebar, type SidebarAdminInfo } from './sidebar';

export function AdminShell({
  admin,
  initialCollapsed,
  logoutSlot,
  children,
}: {
  admin: SidebarAdminInfo;
  initialCollapsed: boolean;
  logoutSlot?: ReactNode;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const SCROLL_THRESHOLD = 4;

    const updateIndicators = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      setCanScrollUp(scrollTop > SCROLL_THRESHOLD);
      setCanScrollDown(scrollTop + clientHeight < scrollHeight - SCROLL_THRESHOLD);
    };

    container.addEventListener('scroll', updateIndicators, { passive: true });
    window.addEventListener('resize', updateIndicators, { passive: true });

    const resizeObserver = new ResizeObserver(updateIndicators);
    resizeObserver.observe(container);
    if (container.firstElementChild) {
      resizeObserver.observe(container.firstElementChild);
    }

    const rafId = requestAnimationFrame(updateIndicators);

    return () => {
      cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', updateIndicators);
      window.removeEventListener('resize', updateIndicators);
      resizeObserver.disconnect();
    };
  }, [children]);

  const scrollByStep = (direction: -1 | 1) => {
    const container = scrollRef.current;
    if (!container) return;
    container.scrollBy({
      top: direction * Math.max(240, container.clientHeight * 0.6),
      behavior: 'smooth',
    });
  };

  return (
    <div className="h-dvh max-h-dvh flex bg-muted overflow-hidden">
      <Sidebar admin={admin} initialCollapsed={initialCollapsed} logoutSlot={logoutSlot} />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-background">
        <Appbar />

        <div className="bg-muted/50 dark:bg-mauve-950 relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            data-visible={String(canScrollUp)}
            className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center pt-2 opacity-0 transition-opacity duration-200 data-[visible=true]:opacity-100"
          >
            <div className="absolute inset-x-0 top-0 h-12 bg-linear-to-b from-background via-background/75 to-transparent" />
            <button
              type="button"
              aria-label="Scroll up"
              onClick={() => scrollByStep(-1)}
              className="pointer-events-auto relative z-10 flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-card/90 text-muted-foreground shadow-sm backdrop-blur-xs transition hover:bg-accent hover:text-foreground active:scale-95"
            >
              <ChevronUp className="size-4 stroke-[2.5]" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto scroll-smooth">
            {children}
          </div>

          <div
            data-visible={String(canScrollDown)}
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center pb-2 opacity-0 transition-opacity duration-200 data-[visible=true]:opacity-100"
          >
            <div className="absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-background via-background/75 to-transparent" />
            <button
              type="button"
              aria-label="Scroll down"
              onClick={() => scrollByStep(1)}
              className="pointer-events-auto relative z-10 flex size-7 cursor-pointer items-center justify-center rounded-full border border-border bg-card/90 text-muted-foreground shadow-sm backdrop-blur-xs transition hover:bg-accent hover:text-foreground active:scale-95"
            >
              <ChevronDown className="size-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

