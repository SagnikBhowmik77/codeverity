import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible_Next, Barlow_Condensed, JetBrains_Mono } from 'next/font/google';
import { cookies } from 'next/headers';
import { parseTheme, THEME_COOKIE } from '@/lib/shared';
import { Popups } from '@/components/Popups';
import './globals.css';

// Downloaded when the app is built and served by the app itself, so a visitor's browser never asks Google.
const head = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-head', display: 'swap' });
const body = Atkinson_Hyperlegible_Next({ subsets: ['latin'], variable: '--font-body', display: 'swap', adjustFontFallback: false });
const code = JetBrains_Mono({ subsets: ['latin'], variable: '--font-code', display: 'swap', preload: false });

export const metadata: Metadata = {
  title: { default: 'CodeVerity', template: '%s · CodeVerity' },
  description: 'Code review that shows its proof.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f3f3f0' }, { media: '(prefers-color-scheme: dark)', color: '#131316' }],
};

// The theme comes from a cookie, so the first paint already has the right colours.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme === 'system' ? undefined : theme} className={`${head.variable} ${body.variable} ${code.variable}`} suppressHydrationWarning>
      <body>{children}<Popups /></body>
    </html>
  );
}
