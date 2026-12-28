// Other services: chat rooms, web hooks, code hosts and ticket systems.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { Severity } from './analysis/types.ts';
import { HttpError } from './errors.ts';
import { FORGES, parseForgeUrl, type ForgeKind, type Forges } from './forges.ts';
import type { Review } from './reviews.ts';
import { orElse, type Tables } from './tables.ts';

export const KINDS = ['webhook', 'slack', 'discord', 'msteams', 'github', 'gitlab', 'bitbucket', 'jira', 'linear', 'classroom'] as const;
export type ConnectionKind = (typeof KINDS)[number];
export type Connection = { id: string; user_id: string; team_id: string | null; kind: ConnectionKind; name: string; settings: Record<string, any>; secret: string; last_ok: boolean | null; last_note: string; last_at: string | null; created_at: string };

// ── secrets ─────────────────────────────────────────────────────────────────
// Kept encrypted, so a copy of the database alone does not open anybody's Slack or GitHub.
export type Box = { seal(value: object): string; open<T>(sealed: string): T };
export function createBox(key: string): Box {
  const bytes = createHash('sha256').update(key).digest();
  return {
    seal(value) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', bytes, iv);
      const text = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), text]).toString('base64');
    },
    open(sealed) {
      try {
        const all = Buffer.from(sealed, 'base64');
        const d = createDecipheriv('aes-256-gcm', bytes, all.subarray(0, 12));
        d.setAuthTag(all.subarray(12, 28));
        return JSON.parse(Buffer.concat([d.update(all.subarray(28)), d.final()]).toString('utf8'));
      } catch { throw new HttpError(409, 'reconnect', 'This connection was saved with another key of the server. Remove it and connect again.'); }
    },
  };
}

// ── calling addresses that people typed ─────────────────────────────────────
const inside = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) inside.addSubnet(net, bits, 'ipv4');
const outer6 = new BlockList();
outer6.addSubnet('2000::', 3, 'ipv6');
const tunnels = new BlockList(); // these carry an IPv4 address inside
tunnels.addSubnet('2002::', 16, 'ipv6');
tunnels.addSubnet('2001::', 23, 'ipv6');
tunnels.addSubnet('2001:db8::', 32, 'ipv6');
export const isPublicAddress = (ip: string) => (isIP(ip) === 4 ? !inside.check(ip, 'ipv4') : isIP(ip) === 6 && outer6.check(ip, 'ipv6') && !tunnels.check(ip, 'ipv6'));

export type Send = (url: string, headers: Record<string, string>, body: string) => Promise<{ status: number; body: string }>;
// The address is looked up once and that very answer is used, so it cannot point somewhere else a
// moment later. Redirects are not followed.
export const sendOutside: Send = (url, headers, body) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const refuse = () => reject(new HttpError(422, 'bad_address', 'That address cannot be used. It has to be a public https address.'));
  if (u.protocol !== 'https:' || u.username || u.password || (isIP(u.hostname.replace(/^\[|\]$/g, '')) && !isPublicAddress(u.hostname.replace(/^\[|\]$/g, '')))) return refuse();
  const req = request(u, {
    method: 'POST', timeout: 10_000,
    headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'user-agent': 'codeverity' },
    lookup: (host, options, done) => lookup(host, { ...options, all: true }, (err, found) => {
      if (err) return done(err, '', 4);
      const good = found.filter((a) => isPublicAddress(a.address));
      if (!good.length || good.length < found.length) return done(Object.assign(new Error('inside'), { code: 'EINSIDE' }), '', 4);
      if ((options as { all?: boolean }).all) (done as unknown as (e: null, a: typeof good) => void)(null, good);
      else done(null, good[0].address, good[0].family);
    }),
  }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (part) => { text += part; if (text.length > 4000) res.destroy(); });
    res.on('close', () => resolve({ status: res.statusCode ?? 0, body: text.slice(0, 4000) }));
    res.on('error', () => {});
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', (err) => ((err as NodeJS.ErrnoException).code === 'EINSIDE' ? refuse() : reject(new HttpError(502, 'not_reached', 'That address could not be reached.'))));
  req.end(body);
});

// Addresses of chat rooms are secrets themselves: whoever has one can post there.
const HOSTS: Partial<Record<ConnectionKind, RegExp>> = {
  slack: /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/\S+$/,
  discord: /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/,
  msteams: /^https:\/\/[\w.-]+\.(webhook\.office\.com|logic\.azure\.com(:443)?|powerplatform\.com(:443)?)\/\S+$/,
};
export const isRoomAddress = (kind: ConnectionKind, url: string) => HOSTS[kind]?.test(url) ?? false;

// ── what is said ────────────────────────────────────────────────────────────
export type Finished = { event: 'review.finished' | 'review.failed' | 'test'; at: string; review: { id: string; url: string; project: string; author: string; score: number | null; findings: Partial<Record<Severity, number>>; pullUrl: string | null } };
export function finishedEvent(review: Omit<Review, 'access'>, appUrl: string): Finished {
  const findings: Partial<Record<Severity, number>> = {};
  for (const f of review.findings) if (!f.dismissed) findings[f.severity] = (findings[f.severity] ?? 0) + 1;
  return { event: review.status === 'failed' ? 'review.failed' : 'review.finished', at: new Date().toISOString(), review: { id: review.id, url: `${appUrl}/reviews/${review.id}`, project: review.project.name, author: review.author.name, score: review.score, findings, pullUrl: review.pull?.url ?? null } };
}
const counts = (f: Finished['review']['findings']) => (['critical', 'high', 'medium', 'low'] as const).flatMap((s) => (f[s] ? [`${f[s]} ${s}`] : [])).join(', ') || 'no problems';
const sentence = ({ event, review: r }: Finished) => (event === 'test' ? 'CodeVerity is connected. Finished reviews will be announced here.' : event === 'review.failed' ? `The checks of "${r.project}" could not finish.` : `"${r.project}" by ${r.author}: ${r.score}/100, ${counts(r.findings)}.`);

function message(kind: ConnectionKind, e: Finished): object {
  const text = sentence(e);
  // Nobody can call a whole channel by naming a project "<!channel>" or "@everyone".
  if (kind === 'slack') { const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return { text: safe, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `${safe}\n<${e.review.url}|Open in CodeVerity>` } }] }; }
  if (kind === 'discord') return { content: `${text}\n${e.review.url}`, allowed_mentions: { parse: [] } };
  if (kind === 'msteams') return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text: text.replace(/([*_[\]])/g, '\\$1'), wrap: true }], actions: [{ type: 'Action.OpenUrl', title: 'Open in CodeVerity', url: e.review.url }] } }] };
  return e;
}

// The comment on a pull request. Findings in lines the pull request changed come first.
export function pullComment(review: Omit<Review, 'access'>, appUrl: string): string {
  const open = review.findings.filter((f) => !f.dismissed && f.severity !== 'info');
  const touched = (f: (typeof open)[number]) => review.pull?.changed[f.fileName]?.some(([a, b]) => f.line !== null && f.line >= a && f.line <= b) ?? false;
  const mine = open.filter(touched);
  const list = mine.slice(0, 15);
  const code = (s: string) => s.replace(/[<>|\n]/g, ' ').replace(/@(?=\w)/g, '@\u200b');
  return [
    `### CodeVerity: ${review.score}/100`,
    mine.length ? `${mine.length} ${mine.length === 1 ? 'problem' : 'problems'} in the lines this changes:` : 'No problems were found in the lines this changes.',
    ...(list.length ? ['', '| | Where | What |', '|---|---|---|', ...list.map((f) => `| ${f.severity} | \`${code(f.fileName)}:${f.line}\` | ${code(f.issue)} |`)] : []),
    ...(mine.length > list.length ? [`…and ${mine.length - list.length} more.`] : []),
    ...(open.length > mine.length ? ['', `${open.length - mine.length} more in lines that were there before.`] : []),
    '', `[Read the whole review](${appUrl}/reviews/${review.id})${review.ai?.status === 'done' ? '. Parts of it were written by an AI and can be wrong.' : ''}`,
    '', '_Checked by CodeVerity_',
  ].join('\n');
}

// ── the hub ─────────────────────────────────────────────────────────────────
export interface Hub {
  box: Box;
  finished(review: Omit<Review, 'access'>): Promise<void>;
  test(c: Connection): Promise<void>;
  // The person's own token for a repository, if they connected it.
  tokenFor(userId: string, kind: ForgeKind, repo: string): Promise<{ connection: Connection; token: string } | null>;
  ticket(c: Connection, t: { title: string; text: string; link: string }): Promise<string>;
}
export type ForgeSecret = { token: string; hook: string };

export function createHub({ tables, box, forges, appUrl, send = sendOutside }: { tables: Tables; box: Box; forges: Forges; appUrl: string; send?: Send }): Hub {
  async function deliver(c: Connection, e: Finished) {
    const secret = box.open<{ url?: string; key?: string }>(c.secret);
    const body = JSON.stringify(message(c.kind, e));
    const headers: Record<string, string> = {};
    if (c.kind === 'webhook') {
      const at = String(Math.floor(Date.now() / 1000));
      headers['x-codeverity-event'] = e.event;
      headers['x-codeverity-signature'] = `t=${at},v1=${createHmac('sha256', secret.key!).update(`${at}.${body}`).digest('hex')}`;
    }
    const { status } = await send(c.kind === 'webhook' ? c.settings.url : secret.url!, headers, body);
    if (status < 200 || status >= 300) throw new HttpError(502, 'refused', `It answered with ${status}.`);
  }
  // Remembers how it went, for the settings page.
  async function noted(c: Connection, work: Promise<void>): Promise<void> {
    const note = await work.then(() => null, (err) => (err instanceof HttpError ? err.message : 'It did not work.'));
    await tables.change('connections', { id: c.id }, { last_ok: note === null, last_note: note ?? '', last_at: new Date().toISOString() }).catch(() => {});
    if (note !== null) throw new HttpError(502, 'not_delivered', note);
  }
  const rooms = new Set<ConnectionKind>(['webhook', 'slack', 'discord', 'msteams']);

  const hub: Hub = {
    box,
    async finished(review) {
      const [own, team] = await Promise.all([
        orElse(tables.rows<Connection>('connections', { user_id: review.author.id, team_id: null }), []),
        review.project.teamId && !review.project.assignmentId ? orElse(tables.rows<Connection>('connections', { team_id: review.project.teamId }), []) : [],
      ]);
      const event = finishedEvent(review, appUrl);
      const jobs = [...own, ...team].filter((c) => rooms.has(c.kind)).map((c) => noted(c, deliver(c, event)));
      const where = review.pull && review.status === 'done' ? parseForgeUrl(review.pull.url) : null;
      const forge = where && await hub.tokenFor(review.author.id, where.kind, where.repo);
      if (forge?.connection.settings.comment) jobs.push(noted(forge.connection, forges.comment(where!, forge.token, pullComment(review, appUrl))));
      for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.warn(`[connections] ${(r.reason as Error).message}`);
    },
    async test(c) {
      if (rooms.has(c.kind)) return noted(c, deliver(c, { event: 'test', at: new Date().toISOString(), review: { id: '', url: appUrl, project: 'Test', author: '', score: null, findings: {}, pullUrl: null } }));
      if ((FORGES as readonly string[]).includes(c.kind)) return noted(c, forges.check(c.kind as ForgeKind, c.settings.repo, box.open<ForgeSecret>(c.secret).token));
      if (c.kind === 'jira') return noted(c, jira(c, 'GET', `/rest/api/3/project/${encodeURIComponent(c.settings.project)}`).then(() => {}));
      if (c.kind === 'linear') return noted(c, linearTeam(c).then(() => {}));
      throw new HttpError(409, 'no_test', 'This connection cannot be tried out');
    },
    async tokenFor(userId, kind, repo) {
      const list = await orElse(tables.rows<Connection>('connections', { user_id: userId, kind }), []);
      const c = list.find((x) => String(x.settings.repo).toLowerCase() === repo.toLowerCase());
      return c ? { connection: c, token: box.open<ForgeSecret>(c.secret).token } : null;
    },
    async ticket(c, { title, text, link }) {
      if (c.kind === 'jira') {
        const line = (s: string) => ({ type: 'paragraph', content: [{ type: 'text', text: s }] });
        const { key } = await jira(c, 'POST', '/rest/api/3/issue', { fields: { project: { key: c.settings.project }, issuetype: { name: c.settings.type || 'Task' }, summary: title.slice(0, 250), description: { type: 'doc', version: 1, content: [...text.split('\n').filter(Boolean).map(line), line(link)] } } });
        return `https://${c.settings.site}/browse/${key}`;
      }
      if (c.kind === 'linear') {
        const teamId = await linearTeam(c);
        const d = await linear(c, 'mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { url } } }', { input: { teamId, title: title.slice(0, 250), description: `${text}\n\n${link}` } });
        const url = d?.issueCreate?.issue?.url;
        if (typeof url === 'string' && url.startsWith('https://linear.app/')) return url;
        throw new HttpError(502, 'no_ticket', 'Linear did not make the ticket.');
      }
      throw new HttpError(409, 'no_tickets', 'Tickets can only be made in Jira or Linear');
    },
  };

  async function call(name: string, url: string, init: RequestInit): Promise<any> {
    const res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15_000) }).catch(() => { throw new HttpError(503, 'offline', `${name} could not be reached.`); });
    const data = await res.json().catch(() => null);
    if (res.status === 401 || res.status === 403) throw new HttpError(422, 'bad_token', `${name} did not accept the key.`);
    if (!res.ok) throw new HttpError(422, 'refused', `${name} refused: ${String(Object.values(data?.errors ?? {})[0] ?? data?.errorMessages?.[0] ?? res.status).slice(0, 200)}`);
    return data;
  }
  const jira = (c: Connection, method: string, path: string, body?: object) => {
    if (!/^[a-z0-9-]+\.atlassian\.net$/i.test(c.settings.site)) throw new HttpError(422, 'bad_address', 'The Jira site has to look like yourteam.atlassian.net');
    return call('Jira', `https://${c.settings.site}${path}`, { method, headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`${c.settings.email}:${box.open<{ token: string }>(c.secret).token}`).toString('base64')}` }, body: body && JSON.stringify(body) });
  };
  const linear = async (c: Connection, query: string, variables: object) => {
    const d = await call('Linear', 'https://api.linear.app/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: box.open<{ token: string }>(c.secret).token }, body: JSON.stringify({ query, variables }) });
    if (d?.errors?.length) throw new HttpError(422, 'refused', `Linear refused: ${String(d.errors[0].message).slice(0, 200)}`);
    return d?.data;
  };
  const linearTeam = async (c: Connection): Promise<string> => {
    const id = (await linear(c, 'query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id } } }', { key: c.settings.team }))?.teams?.nodes?.[0]?.id;
    if (!id) throw new HttpError(422, 'no_team', `Linear has no team with the key ${c.settings.team}`);
    return id;
  };
  return hub;
}
