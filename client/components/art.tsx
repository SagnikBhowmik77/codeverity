// Every illustration is drawn here from the same few things: sheets of code, numbered markers,
// a measuring scale and the thread that joins a claim to its proof.

export function TentArt({ x, y, n, size = 1, className = '', delay = 0, fallen }: { x: number; y: number; n: string | number; size?: number; className?: string; delay?: number; fallen?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})${fallen ? ' rotate(98 20 104)' : ''}`}>
      <g className={className} style={delay ? { animationDelay: `${delay}ms` } : undefined}>
        <path d="M-14 104h78l-20 16h-70Z" fill="#17171a" opacity={fallen ? 0 : 0.26} />
        <path d="m38 0 12 4 28 94-16 6Z" fill="#c79a00" stroke="#17171a" strokeWidth="2.5" strokeLinejoin="round" /><path d="M0 0h38l24 104h-86Z" fill="#ffd02e" stroke="#17171a" strokeWidth="2.5" strokeLinejoin="round" />
        <text x="19" y="88" textAnchor="middle" fontSize="78" fontWeight="700" fill="#17171a" style={{ fontFamily: 'var(--font-head), sans-serif' }}>{n}</text>
      </g>
    </g>
  );
}

export function Scale({ x, y, turn = 0, wide = 10 }: { x: number; y: number; turn?: number; wide?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <path d={`M0 0h${wide * 25}v18H0z`} fill="#fff" />
      {Array.from({ length: wide }, (_, i) => <path key={i} d={`M${i * 25} ${i % 2 ? 9 : 0}h25v9h-25z`} fill="#17171a" />)}
      <path d={`M0 0h${wide * 25}v18H0z`} fill="none" stroke="#17171a" strokeWidth="2" />
    </g>
  );
}

const LINES: [number, number, number][] = [[24, 34, 96], [130, 34, 60], [46, 60, 150], [46, 86, 90], [146, 86, 74], [70, 112, 130], [46, 138, 70], [126, 138, 100], [24, 164, 88]];
// A sheet of code lying on the table. lit: the lines that are marked.
export function Sheet({ x, y, turn = 0, size = 1, lit = [], lines = LINES }: { x: number; y: number; turn?: number; size?: number; lit?: number[]; lines?: [number, number, number][] }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}>
      <path d="M10 12h270v196H10z" fill="#17171a" opacity="0.2" />
      <path d="M0 0h270v196H0z" fill="rgb(var(--paper))" />
      {lit.map((i) => <path key={i} d={`M12 ${lines[i][1] - 11}h246v22H12z`} fill="#ffd02e" opacity="0.85" />)}
      <g strokeWidth="8" strokeLinecap="round">{lines.map(([a, b, w], i) => <path key={i} d={`M${a} ${b}h${w}`} stroke={lit.includes(i) ? '#17171a' : 'rgb(var(--paper-ink))'} opacity={lit.includes(i) ? 1 : 0.75} />)}</g>
    </g>
  );
}

const ART = {
  review: <><Sheet x={70} y={26} turn={-5} lit={[2]} /><TentArt x={262} y={44} n={1} className="land" /><Scale x={36} y={232} turn={-5} wide={8} /></>,
  snippet: <><path d="M58 60h110l18 22h176v150H58z" fill="#c79a00" /><Sheet x={92} y={34} turn={3} size={0.86} lit={[5]} /><path d="M40 104h340l-20 134H60z" fill="#ffd02e" /><path d="M172 150h76v34h-76z" fill="#fff" stroke="#17171a" strokeWidth="2.5" /><path d="M186 167h48" stroke="#17171a" strokeWidth="6" strokeLinecap="round" /></>,
  team: <><path className="trace" pathLength="1" d="M110 74C190 40 210 130 300 78S330 190 214 214 96 190 110 74" fill="none" stroke="rgb(var(--danger))" strokeWidth="3" /><Sheet x={34} y={36} turn={-7} size={0.5} lit={[2]} /><Sheet x={252} y={34} turn={6} size={0.5} lit={[3]} /><Sheet x={142} y={152} turn={-2} size={0.5} lit={[5]} /><TentArt x={128} y={44} n={1} size={0.5} className="land" /><TentArt x={352} y={44} n={2} size={0.5} className="land" delay={120} /><TentArt x={254} y={164} n={3} size={0.5} className="land" delay={240} /></>,
  people: <><Sheet x={82} y={64} turn={-3} size={0.9} lit={[3]} /><g fill="rgb(var(--ink))"><circle cx="90" cy="60" r="26" /><path d="M44 142c0-34 20-48 46-48s46 14 46 48z" /></g><g fill="#ffd02e"><circle cx="336" cy="84" r="26" /><path d="M290 166c0-34 20-48 46-48s46 14 46 48z" /></g><path className="trace" pathLength="1" d="M136 124c60 40 100 50 154 20" fill="none" stroke="rgb(var(--danger))" strokeWidth="3" /></>,
  lost: <><Scale x={62} y={214} wide={12} /><TentArt x={78} y={90} n={4} className="land" /><TentArt x={190} y={90} n={0} className="land" delay={140} /><TentArt x={302} y={90} n={4} className="land" delay={280} /></>,
  broken: <><Sheet x={72} y={30} turn={-4} lit={[4]} /><TentArt x={250} y={110} n="?" fallen /><path d="M96 232h230" stroke="rgb(var(--ink))" strokeWidth="3" /></>,
  offline: <><Sheet x={20} y={70} turn={-6} size={0.6} lit={[3]} /><TentArt x={330} y={92} n={1} className="land" /><path d="M176 132c28-26 40 6 56-4M262 120c18-12 36 10 54 20" fill="none" stroke="rgb(var(--danger))" strokeWidth="4" strokeLinecap="round" /><path d="m240 100-6 16m22-12-2 16m16-4-8 12" stroke="rgb(var(--ink))" strokeWidth="4" strokeLinecap="round" /></>,
  done: <><Sheet x={70} y={26} turn={-5} lines={LINES} /><TentArt x={258} y={50} n="✓" className="land" /><Scale x={36} y={232} turn={-5} wide={8} /></>,
  cards: <><g transform="rotate(-9 150 140)"><path d="M70 50h170v150H70z" fill="#c79a00" /></g><g transform="rotate(4 220 140)"><path d="M130 46h176v156H130z" fill="rgb(var(--paper))" stroke="rgb(var(--ink))" strokeWidth="2.5" /><path d="M152 82h110M152 108h74M152 134h126" stroke="rgb(var(--paper-ink))" strokeWidth="8" strokeLinecap="round" /></g><TentArt x={300} y={110} n="?" className="land" size={0.8} /></>,
} as const;
export type ArtName = keyof typeof ART;

export const Art = ({ name, className = '' }: { name: ArtName; className?: string }) => (
  <svg viewBox="0 0 420 260" aria-hidden="true" className={`block h-auto w-full max-w-[26rem] ${className}`}>{ART[name]}</svg>
);

// Code as texture for quiet corners: short and long strokes, like code seen from far away.
export const CodeTexture = ({ className = '' }: { className?: string }) => (
  <svg aria-hidden="true" className={`pointer-events-none ${className}`} width="100%" height="100%">
    <defs><pattern id="code-texture" width="320" height="196" patternUnits="userSpaceOnUse"><g stroke="currentColor" strokeWidth="6" strokeLinecap="round">{LINES.map(([a, b, w]) => <path key={`${a}${b}`} d={`M${a} ${b}h${w}`} />)}</g></pattern></defs>
    <rect width="100%" height="100%" fill="url(#code-texture)" />
  </svg>
);
