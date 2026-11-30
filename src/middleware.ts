import { defineMiddleware } from 'astro:middleware';
import { SESSION_COOKIE_NAME, validateAdminSession } from './lib/auth';

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, cookies, locals, redirect } = context;
  const pathname = url.pathname;

  // check if the browser sent and admin_session cookie
  const rawToken = cookies.get(SESSION_COOKIE_NAME)?.value;
  locals.admin = null;

  if (rawToken) {
    const admin = await validateAdminSession(rawToken);

    if (admin) locals.admin = admin;
    else cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
  }

  //   protect /admin/* and /api/export.csv routes
  const isProtectedAdminRoute = pathname.startsWith('/admin') || pathname === '/api/export.csv';

  if (isProtectedAdminRoute && !locals.admin) {
    return redirect('/login?redirectTo=' + encodeURIComponent(url.pathname));
  }

  //   only super admin can access /admin/admins
  if (pathname.startsWith('/admin/admins') && locals.admin?.role !== 'SUPER_ADMIN') {
    return redirect('/admin');
  }

  //   if already logged in and visiting /login, go straight to /admin
  if (pathname === '/login' && locals.admin) return redirect('/admin');

  //   run the page/endpoint and attach security headers to the response
  const response = await next();

  //   if an action (e.g. logoutAdmin) cleared locals.admin during the request, redirect immediately
  if (isProtectedAdminRoute && !locals.admin) {
    return redirect('/login');
  }

  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(self), geolocation=(self)');

  if (isProtectedAdminRoute || pathname === '/login' || pathname === '/setup') {
    response.headers.set('X-Frame-Options', 'DENY');
  }

  return response;
});
