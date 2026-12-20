import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import '@/styles/global.css';
import { Manrope, Geist } from 'next/font/google';
import { cn } from '@/lib/utils';

import { PwaRegister } from '@/components/providers/pwa-register';
import { QueryProvider } from '@/components/providers/query-provider';
import { TooltipProvider } from '@/components/ui/tooltip';

const geistHeading = Geist({subsets:['latin'],variable:'--font-heading'});

const manrope = Manrope({subsets:['latin'],variable:'--font-sans'});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
};

export const metadata: Metadata = {
  title: {
    default: 'Attendance App — Employee Face-Recognition & Geofenced Attendance System',
    template: '%s | Attendance App',
  },
  description:
    'Open-source employee attendance system with client-side biometric face verification, office geofencing, multi-shift scheduling, and overtime tracking.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Attend Kiosk',
  },
  icons: {
    icon: [
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const isDarkTheme = cookieStore.get('theme-state')?.value === 'dark';

  return (
    <html
      lang="en"
      className={cn(
              isDarkTheme ? 'scroll-smooth dark' : 'scroll-smooth',
              'font-sans'
            , "font-sans", manrope.variable, geistHeading.variable)}
    >
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg focus:outline-none"
        >
          Skip to main content
        </a>

        <PwaRegister />
        <QueryProvider>
          <TooltipProvider>
            <div id="main-content" className="flex min-h-dvh flex-col bg-background">
              {children}
            </div>
          </TooltipProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
