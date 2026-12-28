import { HttpError } from './errors.ts';
import { LANGUAGE_LIST, languageOf } from './languages.ts';

// Reads a public pull request. Only api.github.com and raw.githubusercontent.com are ever asked,
// whatever the person typed.

export type PullInfo = {
  url: string; repo: string; number: number; title: string;
  sha: string; // the commit that was read
  // The lines the pull request added or changed, by file. Null when GitHub does not say.
  changed: Record<string, [from: number, to: number][] | null>;
  leftOut: { fileName: string; why: string }[];
  host?: 'github' | 'gitlab' | 'bitbucket'; // GitHub, when missing
  moreFiles: number; // files beyond the ones GitHub was asked about
};
export type Changed = PullInfo['changed'];
// Whether a line was changed. Null when that is not known.
export function isChanged(changed: Changed, fileName: string, line: number | null): boolean | null {
  const ranges = changed[fileName];
  return ranges && line !== null ? ranges.some(([from, to]) => line >= from && line <= to) : null;
}
export type Pull = { info: PullInfo; files: { fileName: string; content: string }[] };
export interface Github { pull(url: string): Promise<Pull> }
export type Limits = { files: number; fileBytes: number; totalBytes: number };

const ASKED = 300; // changed files, 100 to a request
const REMEMBER_MS = 60_000;

export function parsePullUrl(url: string): { repo: string; number: number } | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})\/pull\/([1-9]\d{0,8})(?:[/?#].*)?$/i.exec(url.trim());
  return m && !/^\.{1,2}$/.test(m[2]) ? { repo: `${m[1]}/${m[2]}`, number: Number(m[3]) } : null;
}

// The added lines of a patch, as line numbers in the new file.
export function changedLines(patch: string): [number, number][] {
  const ranges: [number, number][] = [];
  let line = 0;
  for (const text of patch.split('\n')) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(text);
    if (hunk) line = Number(hunk[1]);
    else if (text.startsWith('+')) {
      const last = ranges.at(-1);
      if (last && last[1] === line - 1) last[1] = line;
      else ranges.push([line, line]);
      line += 1;
    } else if (!text.startsWith('-') && !text.startsWith('\\')) line += 1;
  }
  return ranges;
}

// Decides which of the changed files are read, and reads them.
export async function choosePull(about: Pick<PullInfo, 'url' | 'repo' | 'number' | 'title' | 'sha'> & { all: number }, list: { name: string; changes: number; patch: string | null }[], read: (name: string) => Promise<string | null>, limits: Limits, asked: number): Promise<Pull> {
  const leftOut: PullInfo['leftOut'] = [];
  const wanted: typeof list = [];
  // The files with the most changes come first, in case there are too many.
  for (const f of list.toSorted((a, b) => b.changes - a.changes)) {
    if (!languageOf(f.name)) leftOut.push({ fileName: f.name, why: 'not a language CodeVerity reads' });
    else if (wanted.length >= limits.files) leftOut.push({ fileName: f.name, why: `more than ${limits.files} files` });
    else wanted.push(f);
  }
  if (!wanted.length) throw new HttpError(422, 'no_code', `This pull request changes no files that CodeVerity reads (${LANGUAGE_LIST}).`);

  const contents: (string | null)[] = [];
  for (let i = 0; i < wanted.length; i += 10) contents.push(...await Promise.all(wanted.slice(i, i + 10).map((f) => read(f.name))));
  const files: Pull['files'] = [];
  const changed: PullInfo['changed'] = Object.create(null);
  let total = 0;
  wanted.forEach((f, i) => {
    const content = contents[i];
    if (content === null) return leftOut.push({ fileName: f.name, why: 'too large, or not readable' });
    if (!content.trim()) return leftOut.push({ fileName: f.name, why: 'empty' });
    if (total + Buffer.byteLength(content) > limits.totalBytes) return leftOut.push({ fileName: f.name, why: 'too much code for one review' });
    total += Buffer.byteLength(content);
    files.push({ fileName: f.name, content });
    changed[f.name] = f.patch === null ? null : changedLines(f.patch);
  });
  if (!files.length) throw new HttpError(422, 'no_code', 'None of the code files in this pull request could be read.');
  const { all, ...rest } = about;
  return { info: { ...rest, title: about.title.slice(0, 300), changed: { ...changed }, leftOut: leftOut.slice(0, 100), moreFiles: Math.max(0, all - asked) + Math.max(0, leftOut.length - 100) }, files };
}

type PullAnswer = { title: string; html_url: string; changed_files: number; head: { sha: string }; base: { repo: { private: boolean; full_name: string } } };
type FileAnswer = { filename: string; status: string; changes: number; patch?: string };

export function createGithub({ token = '', limits, fetch: get = fetch }: { token?: string; limits: Limits; fetch?: typeof fetch }): Github {
  const offline = () => new HttpError(503, 'github_offline', 'GitHub could not be reached. Please try again in a minute.');

  async function ask<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await get(`https://api.github.com${path}`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'codeverity', ...(token && { authorization: `Bearer ${token}` }) },
        signal: AbortSignal.timeout(15_000),
      });
    } catch { throw offline(); }
    if (res.ok) return await res.json().catch(() => { throw offline(); }) as T;
    if (res.status === 404) throw new HttpError(404, 'no_pull', 'That pull request does not exist, or its repository is private. Only public ones can be read.');
    if (res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')))) {
      const minutes = Math.ceil((Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now()) / 60_000);
      throw new HttpError(503, 'github_limit', `GitHub allows this server only so many requests an hour, and they are used up. Try again in ${minutes > 1 && minutes <= 60 ? `${minutes} minutes` : 'a few minutes'}.`);
    }
    console.error(`[github] ${res.status}`);
    throw offline();
  }

  // Null when it is too large or not there. The key is not sent: only public files are wanted.
  async function read(repo: string, sha: string, name: string): Promise<string | null> {
    let res: Response;
    try {
      res = await get(`https://raw.githubusercontent.com/${repo}/${sha}/${name.split('/').map(encodeURIComponent).join('/')}`, { headers: { 'user-agent': 'codeverity' }, signal: AbortSignal.timeout(15_000) });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of res.body) {
        size += part.byteLength;
        if (size > limits.fileBytes) return null; // leaving the loop stops the download
        parts.push(part);
      }
      return new TextDecoder().decode(Buffer.concat(parts));
    } catch { throw offline(); }
  }

  async function load(repo: string, number: number): Promise<Pull> {
    const path = `/repos/${repo}/pulls/${number}`;
    const pull = await ask<PullAnswer>(path);
    // The server's own key might see private repositories that the person asking may not.
    if (pull.base.repo.private) throw new HttpError(404, 'no_pull', 'That pull request does not exist, or its repository is private. Only public ones can be read.');
    const pages = Math.ceil(Math.min(pull.changed_files, ASKED) / 100);
    const all = (await Promise.all(Array.from({ length: pages }, (_, i) => ask<FileAnswer[]>(`${path}/files?per_page=100&page=${i + 1}`)))).flat();

    return choosePull({ url: `https://github.com/${pull.base.repo.full_name}/pull/${number}`, repo: pull.base.repo.full_name, number, title: pull.title, sha: pull.head.sha, all: pull.changed_files }, all.filter((f) => f.status !== 'removed').map((f) => ({ name: f.filename, changes: f.changes, patch: f.patch ?? null })), (name) => read(pull.base.repo.full_name, pull.head.sha, name), limits, all.length);
  }

  // Looking at a pull request and then submitting it asks GitHub only once.
  const recent = new Map<string, { at: number; pull: Promise<Pull> }>();
  return {
    pull(url) {
      const what = parsePullUrl(url);
      if (!what) throw new HttpError(400, 'invalid', 'Paste the address of a pull request, like https://github.com/owner/project/pull/12');
      const key = `${what.repo.toLowerCase()}#${what.number}`;
      for (const [k, r] of recent) if (Date.now() - r.at > REMEMBER_MS || recent.size > 10) recent.delete(k);
      const known = recent.get(key);
      if (known) return known.pull;
      const pull = load(what.repo, what.number);
      recent.set(key, { at: Date.now(), pull });
      pull.catch(() => { if (recent.get(key)?.pull === pull) recent.delete(key); });
      return pull;
    },
  };
}
