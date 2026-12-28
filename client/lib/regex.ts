// Explains a regular expression piece by piece, and tries it on text without freezing the page.

// text: this piece as it is written. says: what it means. parts: what is inside it.
export type Piece = { text: string; says: string; parts: Piece[] };
export type Regex = { source: string; flags: string; pieces: Piece[]; notes: string[] };

const CLASSES: Record<string, string> = {
  d: 'a digit, 0 to 9', D: 'anything but a digit', w: 'a letter from A to Z, a digit or _', W: 'anything but a letter from A to Z, a digit or _', s: 'a space, tab or line break', S: 'anything but a space, tab or line break',
  b: 'the edge of a word', B: 'a place that is not the edge of a word', n: 'a line break', r: 'a carriage return', t: 'a tab', f: 'a form feed', v: 'a vertical tab', 0: 'the character with the number 0',
};
const FLAGS: Record<string, string> = { g: 'finds all matches, not only the first', i: 'capital and small letters count as the same', m: '^ and $ also match at each line', s: '. also matches line breaks', u: 'knows characters beyond the basic ones, such as emoji', y: 'only matches where the last one ended', d: 'also reports where each group was', v: 'knows sets of characters' };
const shown = (c: string) => (c === ' ' ? 'a space' : `“${c}”`);

function many(q: string): string {
  const lazy = q.length > 1 && q.endsWith('?') ? ', as few as possible' : '';
  const core = lazy ? q.slice(0, -1) : q;
  if (core === '*') return `any number of times, also none${lazy}`;
  if (core === '+') return `once or more${lazy}`;
  if (core === '?') return `once or not at all${lazy}`;
  const [, min, comma, max] = /^\{(\d+)(,?)(\d*)\}$/.exec(core)!;
  return `${!comma ? `exactly ${min} ${min === '1' ? 'time' : 'times'}` : max ? `${min} to ${max} times` : `${min} times or more`}${lazy}`;
}

// Accepts /abc/gi as well as abc. Python and .NET write some things differently, so those are changed first.
export function readRegex(input: string, flags = ''): Regex {
  const notes: string[] = [];
  const wrapped = /^\/(.+)\/([a-z]*)$/s.exec(input.trim());
  let source = wrapped ? wrapped[1] : input;
  let use = [...new Set((wrapped ? wrapped[2] : '') + flags)].filter((f) => f in FLAGS).join('');
  const python = /^r?(["'])(.*)\1$/s.exec(source);
  if (!wrapped && python && /^r["']/.test(source)) { source = python[2]; notes.push('The r"…" around it was taken off.'); }
  if (/\(\?P[<=]/.test(source)) { source = source.replace(/\(\?P</g, '(?<').replace(/\(\?P=(\w+)\)/g, '\\k<$1>'); notes.push('Written for Python: (?P<name>…) is the same as (?<name>…) here.'); }
  if (/\\A|\\Z/i.test(source)) { source = source.replace(/\\A/g, '^').replace(/\\[Zz]/g, '$'); notes.push('Written for Python: \\A and \\Z are the start and the end of the text, here ^ and $.'); }
  const inline = /^\(\?([imsx]+)\)/.exec(source);
  if (inline) { source = source.slice(inline[0].length); use = [...new Set(use + inline[1].replace('x', ''))].join(''); notes.push(`${inline[0]} at the start sets flags. They were moved to the flags.`); }
  new RegExp(source, use); // says what is wrong with it, if anything is
  return { source, flags: use, pieces: explain(source, use), notes: [...notes, ...warnings(source)] };
}
export const flagNames = (flags: string) => [...flags].map((f) => ({ flag: f, says: FLAGS[f] }));

function explain(s: string, flags: string): Piece[] {
  let at = 0;
  let groups = 0;
  function set(): Piece {
    const from = at;
    at += 1;
    const not = s[at] === '^';
    if (not) at += 1;
    const inside: string[] = [];
    const one = () => {
      if (s[at] !== '\\') { const c = String.fromCodePoint(s.codePointAt(at)!); at += c.length; return { c, says: '' }; }
      const long = /^\\(u\{[\da-f]+\}|u[\da-f]{4}|x[\da-f]{2}|[pP]\{[^}]+\}|.)/iu.exec(s.slice(at))![0];
      at += long.length;
      const k = long[1];
      return { c: /^\\[^\w]$/.test(long) ? k : long, says: /^\\p/i.test(long) ? property(long) : k === 'b' ? 'a backspace' : CLASSES[k] ?? '' };
    };
    // The first ] closes it, except in sets such as []] of other languages, which JavaScript does not have.
    while (at < s.length && s[at] !== ']') {
      const a = one();
      if (!a.says && s[at] === '-' && s[at + 1] !== ']' && at + 1 < s.length) { at += 1; const b = one(); inside.push(`${a.c} to ${b.c}`); } else inside.push(a.says || shown(a.c));
    }
    at += 1;
    return { text: s.slice(from, at), says: inside.length ? `one character ${not ? 'that is not' : 'out of'}: ${inside.join(', ')}` : not ? 'any character at all' : 'nothing, so this never matches', parts: [] };
  }
  const property = (t: string) => { const name = t.slice(3, -1); const known: Record<string, string> = { L: 'a letter of any script', Letter: 'a letter of any script', N: 'a digit of any script', Lu: 'a capital letter', Ll: 'a small letter', P: 'a punctuation mark', S: 'a symbol', Emoji: 'an emoji' }; return `${t[1] === 'P' ? 'anything but ' : ''}${known[name] ?? `a character of the kind ${name}`}`; };
  function atom(): Piece {
    const c = s[at];
    if (c === '[') return set();
    if (c === '(') return group();
    if (c === '.') { at += 1; return { text: c, says: flags.includes('s') ? 'any character' : 'any character except a line break', parts: [] }; }
    if (c === '^') { at += 1; return { text: c, says: flags.includes('m') ? 'the start of a line' : 'the start of the text', parts: [] }; }
    if (c === '$') { at += 1; return { text: c, says: flags.includes('m') ? 'the end of a line' : 'the end of the text', parts: [] }; }
    if (c === '\\') {
      const t = /^\\(k<\w+>|[1-9]\d*|u\{[\da-f]+\}|u[\da-f]{4}|x[\da-f]{2}|c[A-Z]|[pP]\{[^}]+\}|.)/isu.exec(s.slice(at))?.[0] ?? '\\';
      at += t.length;
      const k = t[1];
      const says = t[1] === 'k' && t[2] === '<' ? `the same text as the group “${t.slice(3, -1)}” found` : /^\\[1-9]/.test(t) ? `the same text as group ${t.slice(1)} found`
        : /^\\p/i.test(t) && t[2] === '{' ? property(t) : /^\\(u|x)/.test(t) && t.length > 2 ? shown(String.fromCodePoint(parseInt(t.replace(/[^\da-f]/gi, (m, i: number) => (i < 3 ? '' : m)).replace(/[{}]/g, ''), 16) || 0)) : CLASSES[k] ?? shown(k);
      return { text: t, says, parts: [] };
    }
    const ch = String.fromCodePoint(s.codePointAt(at)!);
    at += ch.length;
    return { text: ch, says: shown(ch), parts: [] };
  }
  function group(): Piece {
    const from = at;
    at += 1;
    let says: string;
    const special = /^\?(:|=|!|<=|<!|<(\w+)>|[ims-]+:)/.exec(s.slice(at));
    if (special) {
      at += special[0].length;
      const k = special[1];
      says = k === ':' ? 'a group that is not remembered' : k === '=' ? 'followed by this, which is not part of the match' : k === '!' ? 'not followed by this' : k === '<=' ? 'right after this, which is not part of the match' : k === '<!' ? 'not right after this' : special[2] ? `group ${(groups += 1)}, remembered as “${special[2]}”` : 'a group with its own flags';
    } else says = `group ${(groups += 1)}, remembered`;
    const parts = either();
    at += 1;
    return { text: s.slice(from, at), says, parts };
  }
  function row(): Piece[] {
    const out: Piece[] = [];
    while (at < s.length && s[at] !== '|' && s[at] !== ')') {
      const a = atom();
      const q = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(s.slice(at))?.[0];
      if (q) { at += q.length; a.text += q; a.says += `, ${many(q)}`; out.push(a); continue; }
      const last = out.at(-1);
      // Letters in a row read better as one word.
      if (last && !last.parts.length && !a.parts.length && /^“.*”$|^a space$/su.test(a.says) && /^“.*”$/su.test(last.says) && !/[*+?}]$/.test(last.text.replace(/\\./g, ''))) { last.text += a.text; last.says = `“${last.says.slice(1, -1)}${a.says === 'a space' ? ' ' : a.says.slice(1, -1)}”`; } else out.push(a);
    }
    return out;
  }
  function either(): Piece[] {
    const from = at;
    const rows = [row()];
    const cuts = [from];
    while (s[at] === '|') { at += 1; cuts.push(at); rows.push(row()); }
    if (rows.length === 1) return rows[0];
    return rows.map((parts, i) => ({ text: s.slice(cuts[i], i + 1 < cuts.length ? cuts[i + 1] - 1 : at), says: parts.length ? (i ? 'or this' : 'either this') : 'or nothing', parts: parts.length > 1 || parts[0]?.parts.length ? parts : parts.map((p) => ({ ...p })) }));
  }
  return either();
}

// Things that often surprise people.
function warnings(s: string): string[] {
  const plain = s.replace(/\\\\/g, '');
  const out: string[] = [];
  if (/\((?:[^()\\]|\\.)*(?<!\\)[*+](?:[^()\\]|\\.)*\)(?:[*+]|\{\d+,\}?)/.test(plain)) out.push('A repeated group with a repetition inside can take for ever on some texts. Try a long text that almost matches.');
  if (/\[A-z\]|\[[^\]]*A-z/.test(plain)) out.push('A-z also contains [ \\ ] ^ _ and `. You probably want A-Za-z.');
  if (/[a-z]\.(com|in|org|net)\b/i.test(plain) || /(?<!\\)\.(js|py|txt|jpg|png|csv)\b/i.test(plain)) out.push('A dot matches any character. Write \\. for a real dot.');
  if (/\[[^\]]*a-z[^\]]*\]/i.test(plain) && !/\\p\{/.test(plain)) out.push('a-z has no accents and no Indian scripts. For names of people use \\p{L} with the flag u.');
  if (/\[[^\]\\]*\|[^\]]*\]/.test(plain)) out.push('Inside [ ] the | is an ordinary character, not “or”.');
  return out;
}

export type Match = { at: number; text: string; groups: [name: string, value: string | null][] };
// Runs in a worker of its own, which is stopped when it takes too long.
const WORKER = `onmessage = ({ data: { source, flags, text } }) => {
  const re = new RegExp(source, flags.includes('g') ? flags : flags + 'g');
  const names = Object.keys(new RegExp(source + '|', flags.replace('g', '').replace('y', '')).exec('')?.groups ?? {});
  const out = [];
  for (const m of text.matchAll(re)) {
    out.push({ at: m.index, text: m[0], groups: [...m.slice(1).map((v, i) => [String(i + 1), v ?? null]), ...names.map((n) => [n, m.groups[n] ?? null])] });
    if (out.length >= 500 || !flags.includes('g')) break;
  }
  postMessage(out);
};`;
export function findAll(source: string, flags: string, text: string, limit = 1000): Promise<Match[] | 'slow'> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    const worker = new Worker(url);
    const end = () => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); };
    const timer = setTimeout(() => { end(); resolve('slow'); }, limit);
    worker.onmessage = (e: MessageEvent<Match[]>) => { end(); resolve(e.data); };
    worker.onerror = (e) => { end(); reject(new Error(e.message)); };
    worker.postMessage({ source, flags, text });
  });
}
