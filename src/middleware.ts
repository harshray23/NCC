import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Edge Middleware providing first-line defense for protected portal routes.
 * Inspects session cookie existence and blocks unauthenticated requests from loading layout shells.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isProtectedPath =
    pathname.startsWith('/admin') ||
    pathname.startsWith('/manager') ||
    pathname.startsWith('/cadet');

  if (isProtectedPath) {
    const sessionCookie = request.cookies.get('__session')?.value;

    if (!sessionCookie) {
      const loginUrl = new URL('/landing', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/manager/:path*', '/cadet/:path*'],
};
