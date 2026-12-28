'use client';

import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { formatDate, type Stats } from '@/lib/api';

const HEIGHT = 230;
const PAD = { top: 22, right: 34, bottom: 30, left: 34 };
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

// Oldest first. Points of different projects are not joined: a line between them would mean nothing.
export function ScoreChart({ reviews, joined }: { reviews: Pick<Stats['reviews'][number], 'id' | 'createdAt' | 'score' | 'project'>[]; joined: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    setWidth(box.current!.clientWidth);
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const inner = Math.max(0, width - PAD.left - PAD.right);
  const x = (i: number) => PAD.left + (reviews.length === 1 ? inner / 2 : (i / (reviews.length - 1)) * inner);
  const y = (score: number) => PAD.top + (1 - score / 100) * (HEIGHT - PAD.top - PAD.bottom);
  const nearest = (clientX: number) => {
    const px = clientX - box.current!.getBoundingClientRect().left - PAD.left;
    return reviews.length === 1 ? 0 : Math.min(reviews.length - 1, Math.max(0, Math.round((px / inner) * (reviews.length - 1))));
  };
  const shown = at === null ? null : reviews[at];
  const last = reviews.length - 1;

  return (
    <div ref={box} className="relative" style={{ height: HEIGHT }}>
      {width > 0 && (
        <svg
          width={width} height={HEIGHT} tabIndex={0} role="group"
          aria-label={`Score of ${reviews.length} reviews, oldest first. Use the arrow keys to read each one and Enter to open it.`}
          className="cursor-pointer rounded-lg"
          onPointerMove={(e) => setAt(nearest(e.clientX))}
          onPointerLeave={() => setAt(null)}
          onFocus={() => setAt((i) => i ?? last)}
          onBlur={() => setAt(null)}
          onClick={(e) => router.push(`/reviews/${reviews[nearest(e.clientX)].id}`)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (step) { e.preventDefault(); setAt(Math.min(last, Math.max(0, (at ?? last) + step))); }
            if (e.key === 'Enter' && shown) router.push(`/reviews/${shown.id}`);
          }}
        >
          {[0, 50, 100].map((s) => (
            <g key={s}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(s)} y2={y(s)} className="stroke-line" />
              <text x={PAD.left - 8} y={y(s) + 4} textAnchor="end" className="fill-muted text-xs tabular-nums">{s}</text>
            </g>
          ))}
          <text x={x(0)} y={HEIGHT - 8} textAnchor={last === 0 ? 'middle' : 'start'} className="fill-muted text-xs">{shortDate(reviews[0].createdAt)}</text>
          {last > 0 && <text x={x(last)} y={HEIGHT - 8} textAnchor="end" className="fill-muted text-xs">{shortDate(reviews[last].createdAt)}</text>}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-muted" />}
          {joined && <polyline points={reviews.map((r, i) => `${x(i)},${y(r.score)}`).join(' ')} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-data" />}
          {reviews.map((r, i) => <circle key={r.id} cx={x(i)} cy={y(r.score)} r={i === at ? 6 : 4.5} strokeWidth={2} className="fill-data stroke-panel" />)}
          <text x={x(last)} y={y(reviews[last].score) - 10} textAnchor="middle" className="fill-ink text-xs font-semibold tabular-nums">{reviews[last].score}</text>
        </svg>
      )}
      {shown && at !== null && (
        <div role="status" className="pointer-events-none absolute top-0 z-10 w-48 rounded-lg border border-line bg-panel p-2.5 text-sm shadow-lg" style={{ left: Math.max(0, Math.min(width - 192, x(at) + (x(at) > width / 2 ? -204 : 12))) }}>
          <p><b className="font-semibold tabular-nums">{shown.score}</b> / 100</p>
          <p className="break-words">{shown.project.name}</p>
          <p className="text-muted">{formatDate(shown.createdAt)}</p>
        </div>
      )}
    </div>
  );
}
