import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import { DEMO_DATA } from '@/lib/dev';

// Refreshes the Supabase session cookie on every page request and keeps signed-out visitors out of the
// account and management areas. Pages still check roles themselves and every query is checked again by RLS;
// this is only the first gate. Demo mode (in-browser data) has no server session, so it is skipped there.

const DEMO = DEMO_DATA;
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const PROTECTED = ['/admin', '/renter', '/contractor', '/profile', '/messages', '/properties/saved', '/properties/add', '/apply', '/applications', '/lease-scan', '/off-market/new', '/off-market/criteria', '/off-market/matches'];
const isProtected = (path) =>
  PROTECTED.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) || /^\/properties\/[^/]+\/edit$/.test(path);

export async function middleware(request) {
  if (DEMO || !URL_ || !KEY) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(URL_, KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Do not run code between createServerClient and getClaims(): it refreshes the session if needed.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const path = request.nextUrl.pathname;
  if (!signedIn && isProtected(path)) {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    url.searchParams.set('signin', '1');
    url.searchParams.set('next', `${path}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets, images and the Stripe webhook (which authenticates by signature).
    '/((?!_next/static|_next/image|api/stripe/webhook|favicon.ico|icon.png|apple-icon.png|opengraph-image.png|sql-wasm.wasm|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
