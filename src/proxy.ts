import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/auth';

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  const isProtectedAdminRoute =
    pathname.startsWith('/admin') || pathname === '/api/export.csv';

  if (isProtectedAdminRoute && !hasSessionCookie) {
    if (pathname === '/api/export.csv') {
      return new NextResponse('Unauthorized', { status: 401 });
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirectTo', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/api/export.csv'],
};

