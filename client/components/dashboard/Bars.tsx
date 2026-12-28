'use client';

export type Bar = { id: string; label: string; value: number };

// One bar per kind, longest first unless they have an order of their own. Choosing one filters the list.
export function Bars({ bars, chosen, onChoose }: { bars: Bar[]; chosen: string | null; onChoose: (id: string | null) => void }) {
  const most = Math.max(1, ...bars.map((b) => b.value));
  return (
    <ul className="flex flex-col">
      {bars.map((b) => (
        <li key={b.id}>
          <button
            type="button" aria-pressed={chosen === b.id} disabled={!b.value} title={b.value ? `Show the reviews with: ${b.label}` : undefined}
            onClick={() => onChoose(chosen === b.id ? null : b.id)}
            className={`-mx-2 grid min-h-11 w-[calc(100%+1rem)] grid-cols-[8.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 rounded-lg px-2 text-left text-sm sm:min-h-9 ${chosen === b.id ? 'bg-sunken font-medium' : 'enabled:hover:bg-sunken'}`}
          >
            <span className={b.value ? '' : 'text-muted'}>{b.label}</span>
            <span aria-hidden="true" className="h-3">{b.value > 0 && <span className={`grow block h-3 bg-data ${chosen && chosen !== b.id ? 'opacity-40' : ''}`} style={{ width: `${Math.max(1, (b.value / most) * 100)}%` }} />}</span>
            <span className="text-right tabular-nums">{b.value}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
