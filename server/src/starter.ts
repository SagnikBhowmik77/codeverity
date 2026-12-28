// Beginner-friendly issues in open-source projects, from GitHub's own search. Only the language is
// sent, nothing about the person.
import { HttpError } from './errors.ts';
import { LANGUAGE_NAMES, isProgram, type Language } from './languages.ts';

export type Issue = { title: string; url: string; repo: string; labels: string[]; comments: number; createdAt: string; about: string };
export type Starter = (language: Language) => Promise<{ issues: Issue[]; readAt: string }>;

const HOUR = 3_600_000;
const GITHUB_NAMES: Partial<Record<Language, string>> = { csharp: 'c#', cpp: 'c++' };
type Answer = { items: { title: string; html_url: string; repository_url: string; labels: ({ name?: string } | string)[]; comments: number; created_at: string; body: string | null }[] };

export function createStarter({ token = '', fetch: get = fetch, now = Date.now }: { token?: string; fetch?: typeof fetch; now?: () => number } = {}): Starter {
  // Everybody who uses the same language gets the same list for an hour.
  const known = new Map<Language, { at: number; answer: ReturnType<Starter> }>();
  async function load(language: Language) {
    const q = `label:"good first issue" language:"${GITHUB_NAMES[language] ?? LANGUAGE_NAMES[language]}" state:open is:issue no:assignee archived:false`;
    let res: Response;
    let body: Answer;
    try {
      res = await get(`https://api.github.com/search/issues?q=${encodeURIComponent(q)}&sort=created&order=desc&per_page=60`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'codeverity', ...(token && { authorization: `Bearer ${token}` }) }, signal: AbortSignal.timeout(15_000) });
      body = await res.json() as Answer;
    } catch { throw new HttpError(503, 'github_offline', 'GitHub could not be reached. Please try again in a minute.'); }
    if (!res.ok) {
      console.error(`[starter] ${res.status}`);
      throw new HttpError(503, res.status === 403 || res.status === 429 ? 'github_limit' : 'github_offline', res.status === 403 || res.status === 429 ? 'GitHub allows this server only a few searches a minute. Please try again in a minute.' : 'GitHub could not be reached. Please try again in a minute.');
    }
    const perRepo = new Map<string, number>();
    const issues = body.items.flatMap((i): Issue[] => {
      const repo = i.repository_url.replace('https://api.github.com/repos/', '');
      // Some projects open hundreds of these at once; two of each are enough.
      const n = (perRepo.get(repo) ?? 0) + 1;
      perRepo.set(repo, n);
      if (n > 2 || !i.html_url.startsWith('https://github.com/')) return [];
      return [{ title: i.title.slice(0, 200), url: i.html_url, repo, labels: i.labels.map((l) => (typeof l === 'string' ? l : l.name ?? '')).filter(Boolean).slice(0, 5), comments: i.comments, createdAt: i.created_at, about: (i.body ?? '').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|!?\[([^\]]*)\]\([^)]*\)|[#*_>`]/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 240) }];
    }).slice(0, 24);
    return { issues, readAt: new Date(now()).toISOString() };
  }
  return (language) => {
    if (!isProgram(language)) throw new HttpError(400, 'invalid', 'Choose a programming language');
    const old = known.get(language);
    if (old && now() - old.at < HOUR) return old.answer;
    const answer = load(language);
    known.set(language, { at: now(), answer });
    answer.catch(() => { if (known.get(language)?.answer === answer) known.delete(language); });
    return answer;
  };
}
