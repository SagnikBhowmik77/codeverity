'use client';

import { useCallback, useEffect, useRef } from 'react';

// The red thread from the marked line to its finding. It follows both while they scroll, and
// is written straight into the page, so nothing else has to be drawn again.
export function useThread(picked: string | null) {
  const box = useRef<HTMLDivElement>(null);
  const path = useRef<SVGPathElement>(null);
  const waiting = useRef(0);
  const draw = useCallback(() => {
    cancelAnimationFrame(waiting.current);
    waiting.current = requestAnimationFrame(() => {
      const root = box.current;
      if (!root || !path.current) return;
      const from = [...root.querySelectorAll('[data-code] .cv-tent-on')].at(-1);
      const to = root.querySelector('[data-picked] .tent');
      const [code, list] = [root.querySelector('[data-code]'), root.querySelector('[data-list]')];
      let d = '';
      if (from && to && code && list) {
        const [r, a, b, c, l] = [root, from, to, code, list].map((e) => e.getBoundingClientRect());
        const [y1, y2] = [a.top + a.height / 2, b.top + b.height / 2];
        // Only while both ends can be seen, and only where they lie side by side.
        if (l.left >= c.right && y1 > c.top + 56 && y1 < c.bottom && y2 > l.top && y2 < l.bottom && innerWidth >= 1024) {
          const [x1, x2] = [a.right - r.left + 2, b.left - r.left - 1];
          const [h1, h2, bend] = [y1 - r.top, y2 - r.top, Math.min(110, (x2 - x1) * 0.55)];
          d = `M${x1} ${h1}C${x1 + bend} ${h1 + 22} ${x2 - bend} ${h2 + 22} ${x2} ${h2}`;
        }
      }
      path.current.setAttribute('d', d);
    });
  }, []);
  useEffect(() => {
    const root = box.current;
    draw();
    // Once more after the editor has moved to the line, and the finding has opened.
    const later = [80, 250, 700].map((ms) => setTimeout(draw, ms));
    const watch = new ResizeObserver(draw);
    if (root) watch.observe(root);
    root?.addEventListener('scroll', draw, true);
    return () => { later.forEach(clearTimeout); watch.disconnect(); root?.removeEventListener('scroll', draw, true); };
  }, [picked, draw]);
  const thread = <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 hidden size-full lg:block"><path key={picked ?? ''} ref={path} className="trace" pathLength="1" fill="none" stroke="rgb(var(--danger))" strokeWidth="2.5" /></svg>;
  return { box, draw, thread };
}
