import { NextResponse, type NextRequest } from 'next/server';
import { safeNext, supabaseReady } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';

// Links in Supabase's emails land here with a one-time code, which is traded for a session.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  if (code && supabaseReady) {
    const { error } = await (await createClient()).auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext(searchParams.get('next')), origin));
  }
  const via = searchParams.get('via');
  return NextResponse.redirect(new URL(`/login?error=${via === 'github' || via === 'google' ? via : 'link'}`, origin));
}
