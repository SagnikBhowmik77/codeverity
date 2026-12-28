'use client';

import { CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle, TriangleAlert } from 'lucide-react';
import Link from '@/components/Link';
import { useId, useState } from 'react';
import { Art, type ArtName } from './art';

// short: only the mark on phones, where the navigation needs the room.
export function Logo({ href = '/', short }: { href?: string; short?: boolean }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center gap-2.5 font-head text-xl font-bold">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
        <path d="M8 2h16l7 28H1Z" className="fill-[var(--logo,#ffd02e)]" /><path d="m10.5 17.5 4 4.5 7.5-10" fill="none" className="stroke-[var(--logo-tick,#17171a)]" strokeWidth="3.6" strokeLinecap="square" />
      </svg>
      <span className={short ? 'sr-only sm:not-sr-only' : ''}>CodeVerity</span>
    </Link>
  );
}

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null; hint?: string };

export function Field({ label, error, hint, type, ...input }: FieldProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const note = error || hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <div className="relative">
        <input
          {...input}
          id={id}
          type={isPassword && shown ? 'text' : type}
          className={`input ${isPassword ? 'pr-12' : ''}`}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? `${id}-note` : undefined}
        />
        {isPassword && (
          <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-ink">
            {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
      {note && <p id={`${id}-note`} className={`mt-1.5 text-sm ${error ? 'text-danger' : 'text-muted'}`}>{note}</p>}
    </div>
  );
}

export function Message({ kind, children }: { kind: 'error' | 'success' | 'warning'; children: React.ReactNode }) {
  const Icon = { error: CircleAlert, success: CircleCheck, warning: TriangleAlert }[kind];
  const [colour, back] = { error: ['text-danger', 'bg-danger/10'], success: ['text-good', 'bg-good/10'], warning: ['text-warn', 'bg-warn/10'] }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rise flex gap-3 rounded-lg px-4 py-3 text-sm ${back}`}>
      <Icon className={`mt-0.5 size-[1.15rem] shrink-0 ${colour}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Submit({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" className="btn-primary" disabled={busy || disabled}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

// The number that ties a finding to its line, in the code, the list and the printed report.
export const Tent = ({ n, className = '' }: { n: number | string; className?: string }) => <span aria-hidden="true" className={`tent ${className}`}>{n}</span>;

// Grey shapes where the content will be, with the words for people who cannot see them.
export function Loading({ children, shape = 'rows' }: { children: React.ReactNode; shape?: 'rows' | 'cards' | 'page' | 'code' }) {
  const bone = (className: string, i = 0) => <div className={`bone ${className}`} style={i ? { animationDelay: `${i * 120}ms` } : undefined} />;
  const rows = <div className="flex flex-col gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="flex items-center gap-4">{bone('size-9 shrink-0', i)}<div className="flex-1">{bone(['h-4 w-3/5', 'h-4 w-2/5', 'h-4 w-1/2', 'h-4 w-1/3'][i], i)}{bone('mt-2 h-3 w-1/4', i)}</div></div>)}</div>;
  const cards = <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="panel">{bone('h-4 w-1/3', i)}{bone('mt-4 h-10 w-1/4', i)}{bone('mt-4 h-3 w-4/5', i)}</div>)}</div>;
  const code = <div className="panel flex flex-1 flex-col gap-3">{['w-2/5', 'w-3/5', 'w-1/2', 'w-1/4', 'w-2/3', 'w-1/3', 'w-1/2', 'w-1/5'].map((w, i) => <div key={i}>{bone(`h-3.5 ${w} ${i % 3 ? 'ml-8' : ''}`, i)}</div>)}</div>;
  return (
    <div role="status" className="flex flex-1 flex-col gap-6">
      <span className="sr-only">{children}</span>
      <div aria-hidden="true" className="flex flex-1 flex-col gap-6">
        {shape === 'page' && <><div>{bone('h-10 w-64 max-w-full')}{bone('mt-3 h-4 w-40')}</div>{cards}{code}</>}
        {shape === 'rows' && rows}{shape === 'cards' && cards}{shape === 'code' && code}
      </div>
    </div>
  );
}

// Numbers in one row, told apart by a line and not by boxes. The same on the dashboard and for admins.
export function Figures({ items, className = 'sm:grid-cols-3' }: { items: [label: string, value: React.ReactNode, note?: React.ReactNode][]; className?: string }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-5 gap-y-6 ${className}`}>
      {items.map(([label, value, note]) => <div key={label} className="min-w-0 border-t-2 border-ink pt-3"><dt className="font-semibold">{label}</dt><dd><span className="mt-1 block break-words text-4xl font-bold tabular-nums">{value}</span>{note && <span className="text-sm text-muted">{note}</span>}</dd></div>)}
    </dl>
  );
}

// The first letters of a name. You are the yellow one.
export function Initials({ name, me, className = 'size-9 text-sm' }: { name: string; me?: boolean; className?: string }) {
  const letters = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-head font-bold ${me ? 'bg-mark text-on-mark' : 'bg-sunken text-ink'} ${className}`}>{letters}</span>;
}

// Beside a form that has no answer yet: what will be there, in the order it comes.
export function Ahead({ art, title, steps, wide, className = '' }: { art: ArtName; title: string; steps: string[]; wide?: boolean; className?: string }) {
  return (
    <section className={`panel flex flex-1 flex-col items-center justify-center gap-x-16 gap-y-6 !py-8 ${wide ? 'lg:flex-row' : ''} ${className}`}>
      <Art name={art} className={wide ? 'max-w-[18rem] lg:max-w-[22rem]' : 'max-w-[18rem]'} />
      <div className="w-full max-w-md">
        <h2 className="text-xl font-semibold">{title}</h2>
        <ol className="mt-4 flex flex-col gap-3">{steps.map((s, i) => <li key={s} className="flex items-start gap-3.5"><Tent n={i + 1} className="text-base" /><span className="min-w-0 pt-0.5">{s}</span></li>)}</ol>
      </div>
    </section>
  );
}

// What a page shows while it has nothing: a picture, a friendly line and the next step.
export function Empty({ art, title, children, action, className = '', wide }: { art: ArtName; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string; wide?: boolean }) {
  return (
    <div data-empty="" className={`flex flex-1 flex-col items-center justify-center gap-x-14 gap-y-6 py-6 ${wide ? 'lg:flex-row' : ''} ${className}`}>
      <Art name={art} className={wide ? '' : 'max-w-[17rem]'} />
      <div className={`max-w-md ${wide ? 'text-center lg:text-left' : 'text-center'}`}>
        <h2 className={wide ? 'text-2xl font-bold' : 'text-xl font-semibold'}>{title}</h2>
        {children && <div className="mt-2 text-muted">{children}</div>}
        {action && <div className={`mt-5 flex flex-wrap gap-3 ${wide ? 'justify-center lg:justify-start' : 'justify-center'}`}>{action}</div>}
      </div>
    </div>
  );
}
