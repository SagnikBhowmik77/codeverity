// Pull requests on GitHub, GitLab and Bitbucket that need somebody's own token, and the comment
// CodeVerity leaves on them. Only the addresses of these three services are ever asked.
import { HttpError } from './errors.ts';
import { changedLines, choosePull, parsePullUrl, type Limits, type Pull } from './github.ts';

export const FORGES = ['github', 'gitlab', 'bitbucket'] as const;
export type ForgeKind = (typeof FORGES)[number];
export const FORGE_NAMES: Record<ForgeKind, string> = { github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket' };
export type Where = { kind: ForgeKind; repo: string; number: number };

// repo is "owner/name"; on GitLab it can have more parts.
export function parseForgeUrl(url: string): Where | null {
  const hub = parsePullUrl(url);
  if (hub) return { kind: 'github', ...hub };
  const lab = /^(?:https?:\/\/)?(?:www\.)?gitlab\.com\/((?:[\w][\w.-]*\/)+[\w][\w.-]*)\/-\/merge_requests\/([1-9]\d{0,8})(?:[/?#].*)?$/i.exec(url.trim());
  if (lab) return { kind: 'gitlab', repo: lab[1], number: Number(lab[2]) };
  const bucket = /^(?:https?:\/\/)?(?:www\.)?bitbucket\.org\/([\w-]+\/[\w][\w.-]*)\/pull-requests\/([1-9]\d{0,8})(?:[/?#].*)?$/i.exec(url.trim());
  return bucket && { kind: 'bitbucket', repo: bucket[1], number: Number(bucket[2]) };
}
export const isRepo = (kind: ForgeKind, repo: string) => (kind === 'gitlab' ? /^([\w][\w.-]*\/)+[\w][\w.-]*$/ : /^[\w][\w-]*\/[\w.-]*\w[\w.-]*$/).test(repo) && !repo.split('/').some((p) => /^\.+$/.test(p));

export interface Forges {
  // Without a token only public ones can be read.
  pull(where: Where, token: string | null): Promise<Pull>;
  // Writes the comment, or changes the one from last time.
  comment(where: Where, token: string, body: string): Promise<void>;
  // Whether the token opens the repository. Throws with a sentence for the person if not.
  check(kind: ForgeKind, repo: string, token: string): Promise<void>;
}
const MARK = '<!-- codeverity -->';
const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function createForges({ limits, fetch: get = fetch }: { limits: Limits; fetch?: typeof fetch }): Forges {
  async function ask(kind: ForgeKind, path: string, token: string | null, init: { method?: string; body?: object; raw?: boolean } = {}): Promise<Response> {
    const base = { github: 'https://api.github.com', gitlab: 'https://gitlab.com/api/v4', bitbucket: 'https://api.bitbucket.org/2.0' }[kind];
    let res: Response;
    try {
      res = await get(`${base}${path}`, {
        method: init.method ?? 'GET',
        headers: { accept: init.raw ? (kind === 'github' ? 'application/vnd.github.raw+json' : '*/*') : 'application/json', 'user-agent': 'codeverity', ...(token && { authorization: `Bearer ${token}` }), ...(init.body && { 'content-type': 'application/json' }) },
        body: init.body && JSON.stringify(init.body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch { throw new HttpError(503, 'forge_offline', `${FORGE_NAMES[kind]} could not be reached. Please try again in a minute.`); }
    if (res.ok) return res;
    const name = FORGE_NAMES[kind];
    if (res.status === 401) throw new HttpError(422, 'bad_token', `${name} did not accept the token. It may have expired. Make a new one and connect again.`);
    if (res.status === 403) throw new HttpError(422, 'no_permission', `The token is not allowed to do this on ${name}, or its hourly limit is used up.`);
    if (res.status === 404) throw new HttpError(404, 'no_pull', `${name} says this does not exist, or it is private. Connect ${name} in your settings to read private ones.`);
    console.error(`[${kind}] ${res.status}`);
    throw new HttpError(503, 'forge_offline', `${name} could not do that right now. Please try again in a minute.`);
  }
  const json = async <T>(...args: Parameters<typeof ask>) => await (await ask(...args)).json() as T;
  // Stops reading a file as soon as it is too large. Null: too large, or not there.
  async function text(kind: ForgeKind, path: string, token: string | null): Promise<string | null> {
    const res = await ask(kind, path, token, { raw: true }).catch((err) => { if (err instanceof HttpError && err.status === 404) return null; throw err; });
    if (!res?.body) return null;
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body) {
      size += part.byteLength;
      if (size > limits.fileBytes) return null;
      parts.push(part);
    }
    return new TextDecoder().decode(Buffer.concat(parts));
  }

  const pulls: Record<ForgeKind, (repo: string, number: number, token: string | null) => Promise<Pull>> = {
    async github(repo, number, token) {
      const p = await json<{ title: string; changed_files: number; head: { sha: string }; base: { repo: { full_name: string } } }>('github', `/repos/${repo}/pulls/${number}`, token);
      const files = (await Promise.all(Array.from({ length: Math.ceil(Math.min(p.changed_files, 300) / 100) }, (_, i) => json<{ filename: string; status: string; changes: number; patch?: string }[]>('github', `/repos/${repo}/pulls/${number}/files?per_page=100&page=${i + 1}`, token)))).flat();
      return choosePull({ url: `https://github.com/${repo}/pull/${number}`, repo: p.base.repo.full_name, number, title: p.title, sha: p.head.sha, all: p.changed_files }, files.filter((f) => f.status !== 'removed').map((f) => ({ name: f.filename, changes: f.changes, patch: f.patch ?? null })), (name) => text('github', `/repos/${repo}/contents/${encode(name)}?ref=${p.head.sha}`, token), limits, files.length);
    },
    async gitlab(repo, number, token) {
      const id = encodeURIComponent(repo);
      const p = await json<{ title: string; sha: string; changes_count: string | null }>('gitlab', `/projects/${id}/merge_requests/${number}`, token);
      const files: { new_path: string; deleted_file: boolean; diff: string }[] = [];
      for (let page = 1; page <= 3; page += 1) {
        const part = await json<typeof files>('gitlab', `/projects/${id}/merge_requests/${number}/diffs?per_page=100&page=${page}`, token);
        files.push(...part);
        if (part.length < 100) break;
      }
      return choosePull({ url: `https://gitlab.com/${repo}/-/merge_requests/${number}`, repo, number, title: p.title, sha: p.sha, all: parseInt(p.changes_count ?? '', 10) || files.length }, files.filter((f) => !f.deleted_file).map((f) => ({ name: f.new_path, changes: f.diff.split('\n').filter((l) => /^[+-]/.test(l)).length, patch: f.diff || null })), (name) => text('gitlab', `/projects/${id}/repository/files/${encodeURIComponent(name)}/raw?ref=${p.sha}`, token), limits, files.length);
    },
    async bitbucket(repo, number, token) {
      const p = await json<{ title: string; source: { commit: { hash: string }; repository: { full_name: string } | null } }>('bitbucket', `/repositories/${repo}/pullrequests/${number}`, token);
      const { values: files, size } = await json<{ size?: number; values: { status: string; lines_added: number; lines_removed: number; new: { path: string } | null }[] }>('bitbucket', `/repositories/${repo}/pullrequests/${number}/diffstat?pagelen=100`, token);
      const diff = await text('bitbucket', `/repositories/${repo}/pullrequests/${number}/diff`, token);
      const patches = new Map((diff ?? '').split(/^diff --git /m).flatMap((part) => { const name = /^\+\+\+ b\/(.+)$/m.exec(part)?.[1].trim(); return name ? [[name, part.slice(part.indexOf('@@'))] as const] : []; }));
      const from = p.source.repository?.full_name ?? repo;
      return choosePull({ url: `https://bitbucket.org/${repo}/pull-requests/${number}`, repo, number, title: p.title, sha: p.source.commit.hash, all: size ?? files.length }, files.filter((f) => f.status !== 'removed' && f.new).map((f) => ({ name: f.new!.path, changes: f.lines_added + f.lines_removed, patch: patches.get(f.new!.path) ?? null })), (name) => text('bitbucket', `/repositories/${from}/src/${p.source.commit.hash}/${encode(name)}`, token), limits, files.length);
    },
  };

  return {
    pull: async ({ kind, repo, number }, token) => {
      const pull = await pulls[kind](repo, number, token);
      return { ...pull, info: { ...pull.info, host: kind } };
    },
    async comment({ kind, repo, number }, token, body) {
      const full = `${body}\n\n${MARK}`;
      if (kind === 'github') {
        const old = (await json<{ id: number; body: string }[]>('github', `/repos/${repo}/issues/${number}/comments?per_page=100`, token)).find((c) => c.body?.includes(MARK));
        await ask('github', old ? `/repos/${repo}/issues/comments/${old.id}` : `/repos/${repo}/issues/${number}/comments`, token, { method: old ? 'PATCH' : 'POST', body: { body: full } });
      } else if (kind === 'gitlab') {
        const path = `/projects/${encodeURIComponent(repo)}/merge_requests/${number}/notes`;
        const old = (await json<{ id: number; body: string }[]>('gitlab', `${path}?per_page=100`, token)).find((c) => c.body?.includes(MARK));
        await ask('gitlab', old ? `${path}/${old.id}` : path, token, { method: old ? 'PUT' : 'POST', body: { body: full } });
      } else {
        // Bitbucket shows HTML comments as text, so the last line of the comment is the mark there.
        const path = `/repositories/${repo}/pullrequests/${number}/comments`;
        const { values } = await json<{ values: { id: number; deleted: boolean; content: { raw: string } }[] }>('bitbucket', `${path}?pagelen=100`, token);
        const old = values.find((c) => !c.deleted && c.content.raw.includes('Checked by CodeVerity'));
        await ask('bitbucket', old ? `${path}/${old.id}` : path, token, { method: old ? 'PUT' : 'POST', body: { content: { raw: body } } });
      }
    },
    async check(kind, repo, token) {
      await ask(kind, { github: `/repos/${repo}/pulls?per_page=1`, gitlab: `/projects/${encodeURIComponent(repo)}/merge_requests?per_page=1`, bitbucket: `/repositories/${repo}/pullrequests?pagelen=1` }[kind], token);
    },
  };
}
export { changedLines };
