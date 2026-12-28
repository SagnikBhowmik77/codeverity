import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { supabaseReady } from '@/lib/shared';

const PROTECTED = ['/dashboard', '/new', '/reviews', '/learn', '/snippets', '/teams', '/join', '/settings', '/admin'];
const SIGNED_OUT_ONLY = ['/login', '/signup', '/forgot-password'];

// Runs before each page: refreshes the session cookie and redirects by sign-in state.
// This only guards pages. The API checks the token itself on every request.
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED.some((p) => path === p || path.startsWith(`${p}/`));
  let response = NextResponse.next({ request });
  let signedIn = false;

  if (supabaseReady) {
    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  }

  const redirect = (to: string) => {
    const r = NextResponse.redirect(new URL(to, request.url));
    // Carry any refreshed session cookies, or the person would be signed out.
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };
  if (!signedIn && isProtected) return redirect(`/login?next=${encodeURIComponent(path + request.nextUrl.search)}`);
  if (signedIn && SIGNED_OUT_ONLY.includes(path)) return redirect('/dashboard');
  return response;
}

export const config = { matcher: ['/((?!_next/|sw\\.js$|manifest\\.webmanifest$|monaco/|pyodide/|run/|.*\\.(?:svg|png|jpg|webp|ico)$).*)'] };
