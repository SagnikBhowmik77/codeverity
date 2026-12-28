import { useEffect, useRef } from 'react';

// On a phone a row of tabs is wider than the screen. This moves the chosen one into view, without
// moving the page itself.
export function useCurrentTab<T extends HTMLElement>(chosen: string) {
  const row = useRef<T>(null);
  useEffect(() => {
    const [list, tab] = [row.current, row.current?.querySelector('[aria-current]')];
    if (!list || !tab) return;
    const [a, b] = [list.getBoundingClientRect(), tab.getBoundingClientRect()];
    if (b.left < a.left || b.right > a.right) list.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  }, [chosen]);
  return row;
}
