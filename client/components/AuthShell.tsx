import { supabaseReady } from '@/lib/shared';
import { Scale, Sheet, TentArt } from './art';
import { Clip } from './Clip';
import { Logo, Message } from './ui';

// The frame around log in, sign up, forgot password and reset password.
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <aside className="on-field relative hidden flex-col overflow-hidden bg-field p-10 text-field-ink lg:flex 2xl:p-16">
        <Logo />
        <p className="mt-10 max-w-[11ch] font-head text-6xl font-bold 2xl:text-7xl">Every bug comes with proof.</p>
        <div className="relative -mx-10 -mb-10 mt-8 min-h-0 flex-1 2xl:-mx-16 2xl:-mb-16">
          <Clip name="login">
            <svg viewBox="0 0 760 460" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full" aria-hidden="true">
              <Sheet x={70} y={74} turn={-7} size={1.75} lit={[2, 5, 8]} />
              <TentArt x={300} y={36} n={1} size={1.05} className="land" delay={150} /><TentArt x={552} y={96} n={2} size={1.5} className="land" delay={330} /><TentArt x={396} y={268} n={3} size={1.25} className="land" delay={510} />
              <Scale x={56} y={440} turn={-7} wide={12} />
            </svg>
          </Clip>
        </div>
      </aside>
      <main className="flex flex-col bg-panel px-5 py-4 sm:px-10">
        <div className="-mx-5 -mt-4 flex items-center justify-between overflow-hidden bg-field px-5 pt-3 text-field-ink sm:-mx-10 sm:px-10 lg:hidden">
          <span className="on-field pb-3"><Logo /></span>
          <svg viewBox="0 0 150 80" className="h-20 w-40" aria-hidden="true"><TentArt x={6} y={22} n={1} size={0.5} className="land" /><TentArt x={52} y={10} n={2} size={0.62} className="land" delay={120} /><TentArt x={108} y={26} n={3} size={0.46} className="land" delay={240} /></svg>
        </div>
        <div className="m-auto w-full max-w-md py-8">
          <h1 className="text-4xl font-bold">{title}</h1>
          {subtitle && <p className="mt-3 text-muted">{subtitle}</p>}
          <div className="mt-7 flex flex-col gap-4">
            {!supabaseReady && <Message kind="warning">Accounts are not connected yet. Add the Supabase keys to client/.env.local.</Message>}
            {children}
          </div>
          {footer && <p className="mt-7 text-muted">{footer}</p>}
        </div>
      </main>
    </div>
  );
}
