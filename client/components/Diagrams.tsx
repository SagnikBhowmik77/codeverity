'use client';

import { useRef } from 'react';
import { download } from '@/components/review/shared';
import { Message } from '@/components/ui';
import type { DataModel, Flow, FlowStep } from '@/lib/third';

// Colours are written on the shapes themselves, so that a saved picture looks the same (see svgText).
const c = (name: string) => `rgb(var(--${name}))`;
const MONO = 'ui-monospace, Consolas, monospace';
const CHAR = 7.3; // width of one letter at 12 px
const LINE = 17;
type Open = (line: number, fileName?: string) => void;

// ── flowchart ───────────────────────────────────────────────────────────────
// Everything hangs on a vertical line. l and r: the room it needs on each side of that line.
// open: whether the program goes on below it.
type Block = { l: number; r: number; h: number; open: boolean; draw: (x: number, y: number) => React.ReactNode[] };
const GAP = 26;
const BETWEEN = 28;

function wrap(text: string, most = 34, rows = 4): string[] {
  const out: string[] = [];
  let rest = text.trim() || ' ';
  while (rest && out.length < rows) {
    let cut = rest.length <= most ? rest.length : rest.lastIndexOf(' ', most);
    if (cut < most / 3) cut = Math.min(most, rest.length);
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out[out.length - 1] = `${out[out.length - 1].slice(0, most - 1)}…`;
  return out;
}
const Words = ({ lines, x, y, colour = 'ink', middle = true, bold }: { lines: string[]; x: number; y: number; colour?: string; middle?: boolean; bold?: boolean }) => (
  <text x={x} textAnchor={middle ? 'middle' : 'start'} style={{ fill: c(colour), fontFamily: MONO, fontSize: 12, fontWeight: bold ? 600 : 400, whiteSpace: 'pre' }}>
    {lines.map((l, i) => <tspan key={i} x={x} y={y + i * LINE}>{l}</tspan>)}
  </text>
);
const Line = ({ d, arrow, dashed }: { d: string; arrow?: boolean; dashed?: boolean }) => <path d={d} markerEnd={arrow ? 'url(#cv-arrow)' : undefined} style={{ fill: 'none', stroke: c('muted'), strokeWidth: 1.4, strokeDasharray: dashed ? '4 4' : undefined }} />;
const Label = ({ x, y, children, left }: { x: number; y: number; children: string; left?: boolean }) => <text x={x} y={y} textAnchor={left ? 'end' : 'start'} style={{ fill: c('muted'), fontFamily: 'system-ui, sans-serif', fontSize: 11.5, fontWeight: 600 }}>{children}</text>;

type Shape = 'box' | 'ask' | 'end' | 'stop';
function node(shape: Shape, lines: string[], line: number, onOpen?: Open): Block {
  const side = shape === 'ask' ? 22 : shape === 'box' ? 12 : 18;
  const w = Math.max(64, Math.max(...lines.map((l) => l.length)) * CHAR + side * 2);
  const h = lines.length * LINE + 14;
  const a = w / 2;
  return {
    l: a, r: a, h, open: shape === 'box' || shape === 'ask',
    draw: (x, y) => {
      const style = { fill: c(shape === 'ask' ? 'sunken' : 'panel'), stroke: c(shape === 'stop' ? 'danger' : shape === 'end' || shape === 'ask' ? 'accent' : 'line'), strokeWidth: 1.5 };
      const body = shape === 'ask' ? <path d={`M${x - a} ${y + h / 2} l14 ${-h / 2} h${w - 28} l14 ${h / 2} l-14 ${h / 2} h${-(w - 28)} z`} style={style} /> : <rect x={x - a} y={y} width={w} height={h} rx={shape === 'box' ? 5 : h / 2} style={style} />;
      const go = onOpen && line > 0 ? () => onOpen(line) : undefined;
      return [
        <g key={`${x} ${y}`} role={go ? 'button' : undefined} tabIndex={go ? 0 : undefined} aria-label={go ? `Line ${line}: ${lines.join(' ')}` : undefined} style={{ cursor: go ? 'pointer' : undefined }} onClick={go} onKeyDown={go && ((e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } })}>
          {go && <title>{`Line ${line}`}</title>}
          {body}
          <Words lines={lines} x={x} y={y + 7 + 12} colour={shape === 'stop' ? 'danger' : 'ink'} />
        </g>,
      ];
    },
  };
}

function stack(blocks: Block[]): Block {
  if (!blocks.length) return { l: 24, r: 24, h: 0, open: true, draw: () => [] };
  return {
    l: Math.max(...blocks.map((b) => b.l)), r: Math.max(...blocks.map((b) => b.r)), h: blocks.reduce((n, b) => n + b.h, 0) + GAP * (blocks.length - 1), open: blocks[blocks.length - 1].open,
    draw: (x, y) => {
      const out: React.ReactNode[] = [];
      let at = y;
      blocks.forEach((b, i) => {
        out.push(...b.draw(x, at));
        at += b.h;
        if (i < blocks.length - 1) { if (b.open) out.push(<Line key={`s${x} ${at}`} d={`M${x} ${at} V${at + GAP - 2}`} arrow />); at += GAP; }
      });
      return out;
    },
  };
}

// A question with a column below it for each answer. The columns meet again at the bottom.
function branch(head: Block, columns: { label: string; block: Block }[], dashed = false): Block {
  const widths = columns.map(({ label, block }) => ({ l: Math.max(block.l, 12), r: Math.max(block.r, label.length * 6.6 + 12) }));
  const total = widths.reduce((n, w) => n + w.l + w.r, 0) + BETWEEN * (columns.length - 1);
  const centres: number[] = [];
  let at = 0;
  for (const w of widths) { centres.push(at + w.l); at += w.l + w.r + BETWEEN; }
  const middle = (centres[0] + centres[centres.length - 1]) / 2;
  const top = head.h + 20;
  const down = 24;
  const tall = Math.max(...columns.map((k) => k.block.h));
  const open = columns.some((k) => k.block.open);
  const h = top + down + tall + (open ? 22 : 0);
  return {
    l: Math.max(head.l, middle), r: Math.max(head.r, total - middle), h, open,
    draw: (x, y) => {
      const out = head.draw(x, y);
      const left = x - middle;
      const bar = y + top;
      const end = y + h;
      out.push(<Line key={`b${x} ${y}`} dashed={dashed} d={`M${x} ${y + head.h} V${bar} M${left + centres[0]} ${bar} H${left + centres[centres.length - 1]}`} />);
      columns.forEach(({ label, block }, i) => {
        const cx = left + centres[i];
        const empty = block.h === 0;
        out.push(<Line key={`c${cx} ${bar}`} d={`M${cx} ${bar} V${empty ? end : bar + down - 2}`} arrow={!empty} dashed={dashed && i > 0} />, <Label key={`l${cx} ${bar}`} x={cx + 6} y={bar + 14}>{label}</Label>);
        out.push(...block.draw(cx, bar + down));
        if (block.open && !empty) out.push(<Line key={`e${cx} ${bar}`} d={`M${cx} ${bar + down + block.h} V${end}`} />);
      });
      const live = columns.flatMap((k, i) => (k.block.open ? [left + centres[i]] : []));
      if (live.length) out.push(<Line key={`m${x} ${end}`} d={`M${Math.min(x, ...live)} ${end} H${Math.max(x, ...live)}`} />);
      return out;
    },
  };
}

function loop(head: Block, body: Block, after: boolean): Block {
  const side = 22;
  const l = Math.max(head.l, body.l) + side;
  const r = Math.max(head.r, body.r) + (after ? 0 : side + 34);
  if (after) {
    const h = body.h + GAP + head.h;
    return {
      l, r: Math.max(r, head.r + 30), h, open: true,
      draw: (x, y) => [
        ...body.draw(x, y), body.open && <Line key={`d${x} ${y}`} d={`M${x} ${y + body.h} V${y + body.h + GAP - 2}`} arrow />, ...head.draw(x, y + body.h + GAP),
        <Line key={`u${x} ${y}`} d={`M${x - head.l} ${y + body.h + GAP + head.h / 2} H${x - l + 4} V${y - 10} H${x - 5}`} arrow />, <Label key={`a${x} ${y}`} x={x - head.l - 4} y={y + body.h + GAP + head.h / 2 - 5} left>again</Label>,
      ],
    };
  }
  const h = head.h + GAP + body.h + 34;
  return {
    l, r, h, open: true,
    draw: (x, y) => [
      ...head.draw(x, y), <Line key={`i${x} ${y}`} d={`M${x} ${y + head.h} V${y + head.h + GAP - 2}`} arrow />, <Label key={`w${x} ${y}`} x={x + 6} y={y + head.h + 15}>each time</Label>, ...body.draw(x, y + head.h + GAP),
      body.open && <Line key={`u${x} ${y}`} d={`M${x} ${y + head.h + GAP + body.h} v12 H${x - l + 4} V${y + head.h / 2} H${x - head.l - 3}`} arrow />,
      <Line key={`o${x} ${y}`} d={`M${x + head.l} ${y + head.h / 2} H${x + r - 4} V${y + h} H${x}`} />, <Label key={`x${x} ${y}`} x={x + head.r + 6} y={y + head.h / 2 - 5}>done</Label>,
    ],
  };
}

function build(steps: FlowStep[], onOpen?: Open): Block {
  return stack(steps.map((s): Block => {
    switch (s.kind) {
      case 'do': return node('box', s.lines.flatMap((l) => wrap(l.text)), s.lines[0]?.line ?? 0, onOpen);
      case 'if': return branch(node('ask', wrap(s.text), s.line, onOpen), [{ label: 'yes', block: build(s.yes, onOpen) }, { label: 'no', block: build(s.no, onOpen) }]);
      case 'loop': return loop(node('ask', wrap(s.text), s.line, onOpen), build(s.body, onOpen), s.after);
      case 'choose': return branch(node('ask', wrap(s.text), s.line, onOpen), s.cases.length ? s.cases.map((k) => ({ label: k.text.length > 26 ? `${k.text.slice(0, 25)}…` : k.text, block: build(k.body, onOpen) })) : [{ label: '', block: build([]) }]);
      case 'try': {
        const tried = branch(node('ask', ['try'], s.line, onOpen), [{ label: 'normally', block: build(s.body, onOpen) }, ...s.fails.map((f) => ({ label: f.text ? `if it fails: ${f.text}` : 'if it fails', block: build(f.body, onOpen) }))], true);
        return s.always.length ? stack([tried, node('ask', ['in any case'], 0), build(s.always, onOpen)]) : tried;
      }
      case 'end': return node(s.how === 'throw' ? 'stop' : 'end', wrap(s.text), s.line, onOpen);
    }
  }));
}

const Arrow = () => <defs><marker id="cv-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" style={{ fill: c('muted') }} /></marker></defs>;

export function FlowPicture({ flow, onOpen }: { flow: Flow; onOpen?: Open }) {
  const all = stack([{ ...node('end', [flow.name], 0), open: true }, build(flow.steps, onOpen)]);
  const last = flow.steps.at(-1);
  // Nothing after the last step unless the program can really get there.
  const whole = all.open ? stack([{ ...all, open: true }, node('end', ['end'], 0)]) : all;
  const [w, h] = [whole.l + whole.r + 24, whole.h + 24];
  return (
    <Picture name={`flowchart-${flow.name}`} w={w} h={h} label={`Flowchart of ${flow.name}, ${flow.steps.length} steps${last ? '' : ', empty'}`}>
      {whole.draw(whole.l + 12, 12)}
    </Picture>
  );
}

// ── tables ──────────────────────────────────────────────────────────────────
// Boxes with rows, and lines between them. Used for the database and for the files of a report.
const TABLE_W = 250;
const ROW = 20;
const HEAD = 30;
const MOST = 18; // rows shown in one box
export function TablesPicture({ model, name = 'database', onOpen }: { model: DataModel; name?: string; onOpen?: Open }) {
  const { tables, links } = model;
  const per = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(tables.length))));
  const heights = tables.map((t) => HEAD + Math.min(MOST, t.columns.length) * ROW + (t.columns.length > MOST ? ROW : 0) + 8);
  // Connected ones close to each other: the one with the most links first, then its neighbours.
  const near = tables.map((_, i) => links.flatMap((l) => (l.from === i ? [l.to] : l.to === i ? [l.from] : [])));
  const order: number[] = [];
  const queue = tables.map((_, i) => i).sort((a, b) => near[b].length - near[a].length);
  const visit = (i: number) => { if (order.includes(i)) return; order.push(i); near[i].forEach(visit); };
  queue.forEach(visit);
  const ends = Array.from({ length: per }, () => 14);
  const spot = new Map<number, { x: number; y: number; col: number }>();
  for (const i of order) {
    const col = ends.indexOf(Math.min(...ends));
    spot.set(i, { x: 14 + col * (TABLE_W + 80), y: ends[col], col });
    ends[col] += heights[i] + 34;
  }
  const w = per * (TABLE_W + 80) - 80 + 60;
  const h = Math.max(...ends) - 20;
  const rowY = (i: number, column: string) => { const at = tables[i].columns.findIndex((k) => k.name === column); return spot.get(i)!.y + (at < 0 || at >= MOST ? HEAD / 2 : HEAD + at * ROW + ROW / 2 + 2); };
  return (
    <Picture name={name} w={w} h={h} label={`${tables.length} boxes: ${tables.map((t) => t.name).join(', ')}`}>
      {links.map((l, i) => {
        const [a, b] = [spot.get(l.from)!, spot.get(l.to)!];
        const [y1, y2] = [rowY(l.from, l.column), b.y + HEAD / 2];
        const right = b.col > a.col;
        const [x1, x2] = b.col === a.col ? [a.x + TABLE_W, b.x + TABLE_W] : right ? [a.x + TABLE_W, b.x] : [a.x, b.x + TABLE_W];
        const bend = b.col === a.col ? 38 : 44;
        const [d1, d2] = b.col === a.col ? [bend, bend] : right ? [bend, -bend] : [-bend, bend];
        return <g key={i}><title>{`${tables[l.from].name}.${l.column} → ${tables[l.to].name}${l.many ? ', several' : ''}`}</title><path d={`M${x1} ${y1} C${x1 + d1} ${y1} ${x2 + d2} ${y2} ${x2} ${y2}`} markerEnd="url(#cv-arrow)" style={{ fill: 'none', stroke: c('accent'), strokeWidth: 1.6, strokeDasharray: l.many ? '5 4' : undefined }} /></g>;
      })}
      {tables.map((t, i) => {
        const { x, y } = spot.get(i)!;
        const go = onOpen ? () => onOpen(t.line, t.fileName) : undefined;
        const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
        return (
          <g key={i} role={go ? 'button' : undefined} tabIndex={go ? 0 : undefined} aria-label={go ? `${t.name}, ${t.fileName} line ${t.line}` : undefined} style={{ cursor: go ? 'pointer' : undefined }} onClick={go} onKeyDown={go && ((e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } })}>
            <rect x={x} y={y} width={TABLE_W} height={heights[i]} rx={7} style={{ fill: c('panel'), stroke: c('line'), strokeWidth: 1.4 }} />
            <path d={`M${x} ${y + HEAD} h${TABLE_W}`} style={{ stroke: c('line'), strokeWidth: 1.4 }} />
            <Words lines={[short(t.name, 31)]} x={x + 10} y={y + 20} middle={false} bold colour="accent" />
            {t.columns.slice(0, MOST).map((k, n) => (
              <g key={n}>
                <Words lines={[`${k.key ? '● ' : ''}${short(k.name, 19)}${k.optional ? '?' : ''}`]} x={x + 10} y={y + HEAD + n * ROW + 16} middle={false} bold={k.key} />
                <text x={x + TABLE_W - 10} y={y + HEAD + n * ROW + 16} textAnchor="end" style={{ fill: c('muted'), fontFamily: MONO, fontSize: 11.5 }}>{short(k.type, 13)}</text>
              </g>
            ))}
            {t.columns.length > MOST && <Words lines={[`and ${t.columns.length - MOST} more`]} x={x + 10} y={y + HEAD + MOST * ROW + 16} middle={false} colour="muted" />}
          </g>
        );
      })}
    </Picture>
  );
}

// ── the frame around both ───────────────────────────────────────────────────
// The light colours, whatever the page looks like: pictures end up in documents.
const LIGHT: Record<string, string> = { page: '#f6f7f3', panel: '#ffffff', sunken: '#ecefe8', line: '#b9c2b3', ink: '#161f1a', muted: '#546159', accent: '#0b664a', danger: '#b02626' };
export function svgText(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  for (const e of [copy, ...copy.querySelectorAll('*')]) { for (const a of ['role', 'tabindex', 'aria-label', 'class']) e.removeAttribute(a); }
  const { width, height } = svg.viewBox.baseVal;
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  return new XMLSerializer().serializeToString(copy).replace(/rgb\(var\(--([\w-]+)\)\)/g, (_, n: string) => LIGHT[n] ?? '#161f1a').replace(/(<svg[^>]*>)/, '$1<rect width="100%" height="100%" fill="#ffffff"/>');
}
export async function svgPng(svg: SVGSVGElement): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { width, height } = svg.viewBox.baseVal;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText(svg))}`;
  await image.decode();
  // Sharp enough to print, but not larger than browsers can draw.
  const scale = Math.min(2, 8000 / Math.max(width, height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(width * scale), height: Math.ceil(height * scale) });
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('The picture could not be made in this browser.');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

function Picture({ name, w, h, label, children }: { name: string; w: number; h: number; label: string; children: React.ReactNode }) {
  const svg = useRef<SVGSVGElement>(null);
  if (w > 30_000 || h > 60_000) return <Message kind="warning">This is too large to draw.</Message>;
  return (
    <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
      <div className="w-full flex-1 overflow-auto rounded-lg border border-line bg-page p-3" tabIndex={0} role="group" aria-label={label}>
        <svg ref={svg} data-picture={name} viewBox={`0 0 ${Math.ceil(w)} ${Math.ceil(h)}`} width={Math.ceil(w)} height={Math.ceil(h)} className="mx-auto block max-w-none"><Arrow />{children}</svg>
      </div>
      <button type="button" className="btn-quiet" onClick={() => download(`${name.replace(/[^\w.-]+/g, '-')}.svg`, svgText(svg.current!))}>Save the picture</button>
    </div>
  );
}
