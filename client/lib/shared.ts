// Small helpers used by both server and browser code.

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8810').replace(/\/+$/, '');

// False until the Supabase keys are in client/.env.local; the pages then say so.
export const supabaseReady = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = 'cv_theme';
export const parseTheme = (value: string | undefined): Theme => (THEMES.includes(value as Theme) ? (value as Theme) : 'system');

// Where to go after signing in. Only paths on this site: "//evil.com" and "/\evil.com" both
// parse as another host, so they fall back to the dashboard.
export function safeNext(next: string | null | undefined): string {
  if (!next?.startsWith('/')) return '/dashboard';
  try {
    const url = new URL(next, 'http://site.invalid');
    return url.origin === 'http://site.invalid' ? url.pathname + url.search : '/dashboard';
  } catch {
    return '/dashboard';
  }
}

export const MIN_PASSWORD = 8;

// Supabase's messages, in words that tell the person what to do.
export function authMessage(error: { message: string; code?: string }): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'That email and password do not match an account.';
    case 'email_not_confirmed':
      return 'Confirm your email first: open the link we sent when you signed up.';
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists. Log in instead.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts just now. Please wait a few minutes and try again.';
    case 'same_password':
      return 'Choose a password that is different from your current one.';
    default:
      return error.message || 'Something went wrong. Please try again.';
  }
}
