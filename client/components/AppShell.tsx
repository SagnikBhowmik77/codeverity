'use client';

import { Code, Ellipsis, GraduationCap, HeartHandshake, LayoutDashboard, LogOut, Plus, Settings, ShieldCheck, Users, Wrench, X } from 'lucide-react';
import Link from '@/components/Link';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ApiError, getMe, type Me } from '@/lib/api';
import { createClient } from '@/lib/supabase/client';
import { useWords } from '@/lib/words';
import { Bell } from './Bell';
import { LowDataHint } from './LowData';
import { Palette } from './Palette';
import { Loading, Logo, Message } from './ui';

const NEW = { href: '/new', label: 'New review', Icon: Plus };
const LINKS = [
  { href: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { href: '/learn', label: 'Learn', Icon: GraduationCap },
  { href: '/teams', label: 'Teams', Icon: Users },
  { href: '/tools', label: 'Tools', Icon: Wrench },
  { href: '/community', label: 'Community', Icon: HeartHandshake },
  { href: '/snippets', label: 'Snippets', Icon: Code },
  { href: '/settings', label: 'Settings', Icon: Settings },
];
const ADMIN = { href: '/admin', label: 'Admin', Icon: ShieldCheck };
const IN_BAR = 3; // so many links stay in the bar of a phone, the rest is behind More

const MeContext = createContext<{ me: Me; setMe: (me: Me) => void } | null>(null);

export function useMe() {
  const value = useContext(MeContext);
  if (!value) throw new Error('useMe must be used inside AppShell');
  return value;
}

async function logOut() {
  // "local" signs out this browser only, and works even if Supabase cannot be reached.
  await createClient().auth.signOut({ scope: 'local' });
  window.location.assign('/login');
}

// The frame around every signed-in page. It loads the profile once and shares it.
export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { t, language } = useWords();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const more = useRef<HTMLDialogElement>(null);

  const load = useCallback(() => {
    setError(null);
    getMe().then(setMe, (err: unknown) => {
      if (err instanceof ApiError && err.code === 'mfa_needed') window.location.assign(`/verify?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      else if (err instanceof ApiError && err.status === 401) void logOut();
      else setError(err instanceof Error ? err.message : 'Could not load your account');
    });
  }, []);
  useEffect(() => { load(); }, [load]);

  const links = [...LINKS, ...(me?.role === 'admin' ? [ADMIN] : [])];
  const here = (href: string) => (path === href || path.startsWith(`${href}/`) ? 'page' as const : undefined);
  const hidden = links.slice(IN_BAR);

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <a href="#content" className="btn-primary sr-only z-50 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to the page</a>
      <aside className="on-side sticky top-0 z-30 flex items-center gap-1 bg-side px-3 py-1 text-side-ink print:hidden lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:items-stretch lg:overflow-visible lg:p-4">
        <Logo href="/dashboard" />
        <Link href={NEW.href} aria-current={here(NEW.href)} className="btn-mark mt-4 hidden justify-start lg:flex"><Plus className="size-5" aria-hidden="true" /><span lang={language}>{t(NEW.label)}</span></Link>
        {me && <div className="ml-auto flex lg:ml-0 lg:mt-3 lg:flex-col"><Palette /><Bell /></div>}
        <nav aria-label="Main" lang={language} className="mt-3 hidden flex-1 flex-col gap-0.5 border-t border-side-on pt-3 lg:flex">
          {links.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-current={here(href)} className="group flex min-h-11 items-center gap-3 rounded px-3 text-sm font-semibold text-side-muted transition-colors duration-100 hover:bg-side-on hover:text-side-ink aria-[current]:bg-side-on aria-[current]:text-side-ink">
              <Icon className="size-[1.15rem] shrink-0 group-aria-[current]:text-mark" aria-hidden="true" />{t(label)}
            </Link>
          ))}
        </nav>
        <button type="button" onClick={logOut} className="hidden min-h-11 items-center gap-3 rounded px-3 text-sm font-semibold text-side-muted hover:bg-side-on hover:text-side-ink lg:flex"><LogOut className="size-[1.15rem] shrink-0" aria-hidden="true" />{t('Log out')}</button>
      </aside>

      <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col p-4 pb-28 outline-none sm:p-7 sm:pb-28 lg:pb-8 2xl:px-10 print:p-0">
        {error && (
          <Message kind="error">
            <p>{error}</p>
            <button type="button" onClick={load} className="link mt-1 min-h-11">Try again</button>
          </Message>
        )}
        {!me && !error && <Loading shape="page">Loading your account…</Loading>}
        <LowDataHint />
        {me && <MeContext value={{ me, setMe }}>{children}</MeContext>}
      </main>

      {/* On a phone or tablet: the main places under the thumb, each with its name. */}
      <nav aria-label="Main" lang={language} className="on-side fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 bg-side pb-[env(safe-area-inset-bottom)] text-side-muted print:hidden lg:hidden">
        {[LINKS[0], LINKS[1], NEW, LINKS[2]].map(({ href, label, Icon }) => (
          <Link key={href} href={href} aria-current={here(href)} className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 text-xs font-semibold aria-[current]:text-side-ink ${href === '/new' ? 'text-side-ink' : ''}`}>
            {href === '/new' ? <span className="grid h-8 w-11 place-items-center rounded bg-mark text-on-mark"><Icon className="size-5" aria-hidden="true" /></span> : <Icon className={`size-5 ${here(href) ? 'text-mark' : ''}`} aria-hidden="true" />}
            <span className="max-w-full truncate px-1">{t(href === '/new' ? 'Review' : label)}</span>
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" onClick={() => more.current?.showModal()} className={`flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-semibold ${hidden.some((l) => here(l.href)) ? 'text-side-ink' : ''}`}><Ellipsis className={`size-5 ${hidden.some((l) => here(l.href)) ? 'text-mark' : ''}`} aria-hidden="true" />More</button>
      </nav>
      <dialog ref={more} aria-label="More places" onClick={(e) => { if (e.target === more.current) more.current?.close(); }} className="mx-auto mb-0 mt-auto w-full max-w-lg rounded-t-xl bg-panel p-0 text-ink shadow-up backdrop:bg-[#17171a]/60 lg:hidden">
        <div className="p-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between pl-3"><h2 className="font-bold">More</h2><button type="button" aria-label="Close" className="grid size-11 place-items-center" onClick={() => more.current?.close()}><X className="size-5" aria-hidden="true" /></button></div>
          <div lang={language} className="mt-1 grid gap-1 sm:grid-cols-2">
            {hidden.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={here(href)} onClick={() => more.current?.close()} className="menu-item text-base aria-[current]:bg-sunken"><Icon className="size-5 text-muted" aria-hidden="true" />{t(label)}</Link>)}
            <button type="button" onClick={logOut} className="menu-item text-base"><LogOut className="size-5 text-muted" aria-hidden="true" />{t('Log out')}</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
