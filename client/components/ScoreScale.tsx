// The score as a measuring scale. The bar and the pointer slide when the score changes.
export function ScoreScale({ value, label = 'Score', className = '', small }: { value: number; label?: string; className?: string; small?: boolean }) {
  return (
    <div role="img" aria-label={`${label}: ${value} out of 100`} className={className}>
      <div className="relative [container-type:inline-size]">
        <div className={`relative overflow-hidden border-2 border-ink bg-panel ${small ? 'h-5' : 'h-7'}`}>
          <div className="print-colour absolute inset-0 origin-left bg-mark transition-transform duration-700 ease-[var(--out)]" style={{ transform: `scaleX(${value / 100})` }}><div className="grow size-full bg-mark" /></div>
          <div className="absolute inset-0 flex">{Array.from({ length: 20 }, (_, i) => <i key={i} className={`flex-1 border-ink ${i ? 'border-l' : ''}`} style={{ marginTop: i % 2 ? (small ? 12 : 17) : i % 10 ? (small ? 7 : 11) : 0 }} />)}</div>
        </div>
        <div className="pointer-events-none absolute left-0 -top-2 transition-transform duration-700 ease-[var(--out)]" style={{ transform: `translateX(${value}cqw)`, width: 0 }}><i className="block size-0 -translate-x-1/2 border-x-[7px] border-t-[10px] border-x-transparent border-t-ink" /></div>
      </div>
      {!small && <div className="mt-1 flex justify-between font-mono text-xs text-muted"><span>0</span><span>50</span><span>100</span></div>}
    </div>
  );
}
