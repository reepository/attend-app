import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { QueryProvider } from '@/components/providers/query-provider';
import '@/styles/global.css';

export const metadata: Metadata = {
  title: {
    default: 'Attendance App — Employee Face-Recognition & Geofenced Attendance System',
    template: '%s | Attendance App',
  },
  description:
    'Open-source employee attendance system with client-side biometric face verification, office geofencing, multi-shift scheduling, and overtime tracking.',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const isDarkTheme = cookieStore.get('theme-state')?.value === 'dark';

  return (
    <html lang="en" className={isDarkTheme ? 'scroll-smooth dark' : 'scroll-smooth'}>
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg focus:outline-none"
        >
          Skip to main content
        </a>

        <QueryProvider>
          <div id="main-content" className="flex min-h-dvh flex-col bg-background">
            {children}
          </div>
        </QueryProvider>
      </body>
    </html>
  );
}

