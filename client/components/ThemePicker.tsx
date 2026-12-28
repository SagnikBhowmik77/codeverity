'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { THEME_COOKIE, type Theme } from '@/lib/shared';

const OPTIONS = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'Match device', Icon: Monitor },
] as const;

// A page in small. "Match device" shows half of each.
function Look({ kind }: { kind: Theme }) {
  const page = (dark: boolean) => { const [back, card, line] = dark ? ['#131316', '#1d1d21', '#b2b1b9'] : ['#f3f3f0', '#ffffff', '#54545c']; return <><path d="M0 0h120v64H0z" fill={back} /><path d="M0 0h26v64H0z" fill="#17171a" /><path d="M5 8h16v6H5z" fill="#ffd02e" /><path d="M34 10h78v44H34z" fill={card} /><path d="M42 20h34m-34 10h52m-52 10h42" stroke={line} strokeWidth="3" /><path d="M42 25.500h58v9H42z" fill="#ffd02e" opacity=".45" /></>; };
  return <svg viewBox="0 0 120 64" className="w-full border-b border-line" aria-hidden="true">{kind === 'system' ? <>{page(false)}<g style={{ clipPath: 'polygon(62% 0, 100% 0, 100% 100%, 38% 100%)' }}>{page(true)}</g></> : page(kind === 'dark')}</svg>;
}

export function ThemePicker({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);

  function choose(next: Theme) {
    setTheme(next);
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    if (next === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
  }

  return (
    <fieldset className="grid grid-cols-3 gap-3">
      <legend className="sr-only">Theme</legend>
      {OPTIONS.map(({ value, label, Icon }) => (
        <label key={value} className="flex min-h-11 cursor-pointer flex-col overflow-hidden rounded-lg border-2 border-line text-sm font-semibold hover:border-edge has-[:checked]:border-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
          <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => choose(value)} className="sr-only" />
          <Look kind={value} />
          <span className="flex flex-1 items-center justify-center gap-2 p-2.5 text-center"><Icon className="size-4 shrink-0 max-sm:hidden" aria-hidden="true" />{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
