'use client';

import { useEffect, useRef } from 'react';
import { useLowData } from '@/lib/lowdata';

// A short silent film, if its file is in public/media (see MEDIA.md). Until then, and for people who
// asked for less motion or less data, the drawing in children is shown instead.
export function Clip({ name, children }: { name: 'login' | 'closing'; children: React.ReactNode }) {
  const video = useRef<HTMLVideoElement>(null);
  const low = useLowData();
  const here = (process.env.NEXT_PUBLIC_CLIPS ?? '').split(',').includes(name);
  useEffect(() => {
    const v = video.current;
    if (!v || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); });
    watch.observe(v);
    return () => watch.disconnect();
  }, [here, low]);
  if (!here || low) return children;
  return <video ref={video} className="size-full object-cover" src={`/media/${name}.mp4`} poster={`/media/${name}.jpg`} preload="none" muted loop playsInline aria-hidden="true" />;
}
