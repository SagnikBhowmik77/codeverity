'use client';

import { Bell as Icon } from 'lucide-react';
import Link from '@/components/Link';
import { useEffect, useRef, useState } from 'react';
import { formatDate } from '@/lib/api';
import { pause } from '@/lib/lowdata';
import { getNotices, readNotices, type Notice } from '@/lib/tools';
import { useWords } from '@/lib/words';
import { Art } from './art';

const EVERY = 60_000;
// Links come from our own server, but only a path on this site is ever followed.
const path = (link: string) => (/^\/(?![/\\])/.test(link) ? link : '/dashboard');

export function Bell() {
  const { t } = useWords();
  const [list, setList] = useState<Notice[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let current = true;
    const load = () => { if (!document.hidden) getNotices().then((n) => { if (current) { setList(n); setFailed(false); } }, () => { if (current) setFailed(true); }); };
    load();
    const timer = setInterval(load, pause(EVERY));
    document.addEventListener('visibilitychange', load);
    return () => { current = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  const fresh = list.filter((n) => !n.read).length;
  // They keep their mark while the list is open, and count as read from now on.
  const toggle = () => { if (!open && fresh) readNotices().catch(() => {}); if (open) setList(list.map((n) => ({ ...n, read: true }))); setOpen(!open); };
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-label={`${t('Notifications')}${fresh ? ` ${fresh} new` : ''}`} onClick={toggle} className="flex min-h-11 w-full items-center gap-3 rounded px-3 text-sm font-semibold text-side-muted hover:bg-side-on hover:text-side-ink">
        <span className="relative"><Icon className="size-[1.15rem] shrink-0" aria-hidden="true" />{fresh > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 size-2.5 rounded-full bg-mark" />}</span>
        <span className="hidden lg:inline">{t('Notifications')}</span>{fresh > 0 && <span className="ml-auto hidden rounded-sm bg-mark px-1.5 text-xs font-bold tabular-nums text-on-mark lg:inline">{fresh}</span>}
      </button>
      {open && (
        <div className="menu rise fixed inset-x-3 top-14 max-h-[70vh] overflow-y-auto sm:left-auto sm:w-96 lg:absolute lg:inset-x-auto lg:left-full lg:top-0 lg:ml-3">
          {failed && <p className="p-3 text-sm text-danger">Notifications could not be loaded.</p>}
          {!failed && !list.length && <div className="p-4 text-center text-sm text-muted"><Art name="offline" className="mx-auto max-w-[12rem]" /><p className="mt-2">Nothing yet. You hear about finished reviews, mentions and tasks here.</p></div>}
          <ul>{list.map((n) => <li key={n.id}><Link href={path(n.link)} onClick={toggle} className="flex min-h-11 gap-3 rounded-lg p-3 text-sm hover:bg-sunken"><span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? '' : 'bg-accent'}`} /><span className="min-w-0"><span className={`block break-words ${n.read ? '' : 'font-medium'}`}>{n.body}</span><span className="text-muted">{formatDate(n.createdAt)}</span></span></Link></li>)}</ul>
        </div>
      )}
    </div>
  );
}
