// The secret guard: finds keys and passwords in submitted code and replaces their values before
// the code is stored or sent to an AI. The real values are never kept, logged or returned.
//
// Two kinds of rule: formats that are secrets wherever they appear (a GitHub token), and values
// assigned to a name that says so (dbPassword = "..."). It cannot catch everything, so the pages
// still tell people not to submit secrets.

export const MASK = 'MASKED_SECRET';

export type FoundSecret = { line: number; kind: string };
type Span = { start: number; end: number; kind: string; listed: boolean };

// Every rule marks its value with a group called "secret". Repeats are bounded, so a very long
// line cannot make them slow.
const FORMATS: [kind: string, pattern: RegExp][] = [
  ['AWS access key', /\b(?<secret>(?:AKIA|ASIA)[0-9A-Z]{16})\b/dg],
  ['GitHub token', /\b(?<secret>gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_\w{50,255})/dg],
  ['Google API key', /\b(?<secret>AIza[\w-]{35}|AQ\.[\w-]{40,200})/dg],
  ['Slack token', /\b(?<secret>xox[abeoprs]-[\w-]{10,200})/dg],
  ['Stripe secret key', /\b(?<secret>[sr]k_(?:live|test)_\w{16,200})/dg],
  ['Supabase secret key', /\b(?<secret>sb_secret_[\w-]{20,200})/dg],
  ['AI provider key', /\b(?<secret>sk-[\w-]{20,300})/dg],
  ['npm token', /\b(?<secret>npm_[A-Za-z0-9]{36})\b/dg],
  ['SendGrid key', /\b(?<secret>SG\.[\w-]{20,24}\.[\w-]{40,46})/dg],
  ['Signed token (JWT)', /\b(?<secret>eyJ[\w-]{10,2000}\.eyJ[\w-]{10,4000}\.[\w-]{10,1000})/dg],
  ['Password in a connection address', /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/"'`]{0,100}:(?<secret>[^\s@/"'`{}]{1,200})@/dgi],
];

const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?<secret>[\s\S]{1,10000}?)-----END/dg;

// name = "value", name: "value", "name": "value", name: str = "value", name[] = "value", name == "value"
const ASSIGNED =
  /(?<![\w$-])["'`]?(?<name>[\w$-]{0,40}?(?:password|passwd|passphrase|pwd|secret|token|(?:api|access|private|secret|auth|encryption)[_-]?key))\d{0,3}["'`]?\]?(?:\[\w{0,6}\])?\s{0,4}(?::\s{0,4}[\w.]{1,40}\s{0,4}(?==))?(?::|[!=]?={1,3})\s{0,4}[rbuf]?(?<q>["'`])(?<secret>(?:(?!\k<q>)[^\r\n\\]|\\.){6,512})\k<q>/dgi;

// Values that sit next to such a name but are clearly not a secret: labels, types, placeholders,
// template strings, and the names of environment variables.
function looksReal(name: string, value: string): boolean {
  if (value === MASK) return true;
  if (/\s|\$\{|\{\{|^[<{%]/.test(value)) return false;
  if (/^(?:your|enter|example|placeholder|insert|replace|todo|xxx|\*{3}|\.{3})/i.test(value)) return false;
  if (/^(?:string|required|optional|hidden|(?:current|new|confirm)[-_]?password|password)$/i.test(value)) return false;
  if (/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value)) return false;
  // "token" and "key" also name ordinary things (token: "identifier"), so ask for more proof.
  if (/(?:token|key)$/i.test(name)) return value.length >= 8 && /\d/.test(value) && /[a-z]/i.test(value);
  return true;
}

function findSpans(code: string): Span[] {
  const spans: Span[] = [];
  const add = (start: number, end: number, kind: string, listed = true) => {
    if (!spans.some((s) => start < s.end && end > s.start)) spans.push({ start, end, kind, listed });
  };
  for (const m of code.matchAll(PRIVATE_KEY)) {
    // Only the encoded text goes, so quotes and line breaks around each piece stay valid code.
    const [from] = m.indices!.groups!.secret;
    let first = true;
    for (const part of m.groups!.secret.matchAll(/[A-Za-z0-9+/=]{12,}/g)) {
      add(from + part.index, from + part.index + part[0].length, 'Private key', first);
      first = false;
    }
  }
  for (const [kind, pattern] of FORMATS) {
    for (const m of code.matchAll(pattern)) add(...m.indices!.groups!.secret, kind);
  }
  for (const m of code.matchAll(ASSIGNED)) {
    const { name, secret } = m.groups!;
    if (!looksReal(name, secret)) continue;
    add(...m.indices!.groups!.secret, /key$/i.test(name) ? 'Key' : /token$/i.test(name) ? 'Token' : /secret$/i.test(name) ? 'Secret' : 'Password');
  }
  // Code sent in again after a review is masked already, but the secret is still written in it.
  const known = [...spans].sort((a, b) => a.start - b.start);
  let [k, line, from, previousLine] = [0, 1, 0, -2];
  for (const m of code.matchAll(/\bMASKED_SECRET\b/g)) {
    line += code.slice(from, m.index).split('\n').length - 1;
    from = m.index;
    while (k < known.length && known[k].end <= m.index) k += 1;
    if (k < known.length && known[k].start < m.index + MASK.length) continue;
    spans.push({ start: m.index, end: m.index + MASK.length, kind: 'Secret', listed: line > previousLine + 1 }); // a private key covers many lines
    previousLine = line;
  }
  return spans.sort((a, b) => a.start - b.start);
}

// Line numbers never change: a masked value is always within one line.
export function maskSecrets(code: string): { code: string; found: FoundSecret[] } {
  const found: FoundSecret[] = [];
  let out = '';
  let at = 0;
  let line = 1;
  for (const span of findSpans(code)) {
    const before = code.slice(at, span.start);
    line += before.split('\n').length - 1;
    out += before + MASK;
    at = span.end;
    if (span.listed) found.push({ line, kind: span.kind });
  }
  return { code: out + code.slice(at), found };
}
