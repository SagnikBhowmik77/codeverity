import { ArrowRight, Menu } from 'lucide-react';
import Link from '@/components/Link';
import { Logo } from './ui';

const LINKS = [['/accuracy', 'Accuracy'], ['/plans', 'Plans'], ['/developers', 'Developers']] as const;

export function PublicHeader({ className = '' }: { className?: string }) {
  return (
    <header className={`px-5 sm:px-10 2xl:px-16 ${className}`}>
      <div className="flex min-h-16 items-center justify-between gap-3">
        <Logo />
        <nav aria-label="Main" className="flex items-center gap-1 text-sm font-semibold">
          <span className="hidden md:flex">{LINKS.map(([href, label]) => <Link key={href} href={href} className="btn hover:underline hover:underline-offset-4">{label}</Link>)}</span>
          <Link href="/login" className="btn hidden hover:underline hover:underline-offset-4 sm:inline-flex">Log in</Link>
          <Link href="/signup" className="btn-primary">Sign up</Link>
          <details className="relative md:hidden">
            <summary className="grid size-11 cursor-pointer list-none place-items-center [&::-webkit-details-marker]:hidden"><Menu className="size-6" aria-hidden="true" /><span className="sr-only">Menu</span></summary>
            <div className="menu absolute right-0 top-full mt-1 w-56">{[...LINKS, ['/login', 'Log in'] as const].map(([href, label]) => <Link key={href} href={href} className="menu-item">{label}</Link>)}</div>
          </details>
        </nav>
      </div>
    </header>
  );
}

const FOOTER = [
  ['Look around', [['/accuracy', 'How often it is right'], ['/plans', 'Plans'], ['/developers', 'For developers'], ['/#demo', 'Try the demo']]],
  ['For', [['/#students', 'Students'], ['/#teachers', 'Teachers'], ['/#developers', 'Developers']]],
  ['Your account', [['/signup', 'Sign up'], ['/login', 'Log in'], ['/forgot-password', 'Forgot your password?']]],
] as const;

export function PublicFooter() {
  return (
    <footer className="on-side bg-side px-5 pb-8 pt-12 text-side-ink print:hidden sm:px-10 2xl:px-16">
      <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 sm:gap-10 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="col-span-2 sm:col-span-3 lg:col-span-1"><Logo /><p className="mt-3 max-w-[34ch] text-side-muted">Code review that marks the line, quotes it, and teaches you the fix.</p></div>
        {FOOTER.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2 className="text-lg font-semibold">{title}</h2>
            <ul className="mt-1">{links.map(([href, label]) => <li key={href}><Link href={href} className="inline-flex min-h-11 items-center text-sm text-side-muted underline-offset-4 hover:text-side-ink hover:underline sm:min-h-9">{label}</Link></li>)}</ul>
          </nav>
        ))}
      </div>
      <p className="mt-10 border-t border-side-on pt-6 text-sm text-side-muted">CodeVerity finds mistakes. You decide what to do about them.</p>
    </footer>
  );
}

// The frame around pages that anybody can read without an account.
export function PublicShell({ children, plain }: { children: React.ReactNode; plain?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader className="border-b border-line bg-panel print:hidden" />
      <main className="flex flex-1 flex-col gap-6 px-5 py-8 sm:px-10 sm:py-10 2xl:px-16">{children}</main>
      {!plain && <PublicFooter />}
    </div>
  );
}

export const Next = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="link inline-flex min-h-11 items-center gap-2">{children}<ArrowRight className="size-4" aria-hidden="true" /></Link>;
