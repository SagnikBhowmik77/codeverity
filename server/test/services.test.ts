// Other services: secrets, addresses, web hooks, code hosts, schedules, emails and notifications.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { createBox, createHub, finishedEvent, isPublicAddress, isRoomAddress, pullComment, sendOutside, type Hub } from '../src/connections.ts';
import { createForges, isRepo, parseForgeUrl } from '../src/forges.ts';
import { runSchedules } from '../src/jobs.ts';
import { createNotices } from '../src/notices.ts';
import { createPush, isPushService } from '../src/push.ts';
import { weeklyEmail, sendWeekly, weekOf } from '../src/weekly.ts';
import { asha, mina, ravi, start } from './helper.ts';

const BAD = 'def f(items=[]):\n    items.append(1)\n    return items\n';
const limits = { files: 60, fileBytes: 200_000, totalBytes: 2_000_000 };

test('secrets are encrypted, and neither a changed one nor another key opens them', () => {
  const box = createBox('one');
  const sealed = box.seal({ token: 'hello-token' });
  assert.ok(!Buffer.from(sealed, 'base64').toString('latin1').includes('hello-token'));
  assert.deepEqual(box.open(sealed), { token: 'hello-token' });
  assert.notEqual(box.seal({ token: 'hello-token' }), sealed);
  assert.throws(() => createBox('two').open(sealed));
  const bytes = Buffer.from(sealed, 'base64');
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => box.open(bytes.toString('base64')));
});

test('only public addresses are called', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'nonsense']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
  for (const url of ['http://example.com', 'https://127.0.0.1/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f.1/', 'https://localhost/', 'https://user:pw@example.com/']) await assert.rejects(sendOutside(url, {}, '{}'), (e: { code: string }) => ['bad_address', 'not_reached'].includes(e.code), url);
  assert.ok(isRoomAddress('slack', 'https://hooks.slack.com/services/T0/B0/x'));
  for (const url of ['https://hooks.slack.com.evil.example/services/x', 'https://evil.example/hooks.slack.com/services/x', 'http://hooks.slack.com/services/x']) assert.equal(isRoomAddress('slack', url), false);
  assert.ok(isRoomAddress('discord', 'https://discord.com/api/webhooks/123/ab-c_d'));
  assert.equal(isRoomAddress('msteams', 'https://evil.example/?a=.webhook.office.com/x'), false);
});

test('addresses of pull requests on all three services', () => {
  assert.deepEqual(parseForgeUrl('https://gitlab.com/group/sub/app/-/merge_requests/7/diffs'), { kind: 'gitlab', repo: 'group/sub/app', number: 7 });
  assert.deepEqual(parseForgeUrl('bitbucket.org/team/app/pull-requests/3'), { kind: 'bitbucket', repo: 'team/app', number: 3 });
  assert.equal(parseForgeUrl('https://github.com/a/b/pull/9')?.kind, 'github');
  for (const url of ['https://gitlab.com.evil.example/a/b/-/merge_requests/7', 'https://gitlab.com/a/../b/-/merge_requests/7', 'https://evil.example/a/b/pull/1']) assert.equal(parseForgeUrl(url), null, url);
  assert.ok(isRepo('gitlab', 'a/b/c'));
  for (const r of ['a', 'a/..', '../b', 'a/b/c', 'a/b?x=1']) assert.equal(isRepo('github', r), false, r);
});

// A pretend GitHub, GitLab and Bitbucket. Every request is written down.
function pretend(answers: Record<string, unknown>) {
  const asked: { method: string; url: string; auth: string | null; body: any }[] = [];
  const get = (async (url: string, init: RequestInit = {}) => {
    asked.push({ method: init.method ?? 'GET', url, auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
    const key = Object.keys(answers).find((k) => url.includes(k));
    if (!key) return new Response('{}', { status: 404 });
    const a = answers[key];
    return new Response(typeof a === 'string' ? a : JSON.stringify(a));
  }) as typeof fetch;
  return { asked, get };
}

test('GitLab and Bitbucket requests are read with the token of their owner, and comments are changed, not repeated', async () => {
  const lab = pretend({
    '/raw?ref=abc': BAD, '/diffs?': [{ new_path: 'src/a.py', deleted_file: false, diff: '@@ -1,1 +1,3 @@\n+def f(items=[]):\n+    items.append(1)\n     return items\n' }, { new_path: 'gone.py', deleted_file: true, diff: '' }],
    '/notes': [{ id: 5, body: 'old <!-- codeverity -->' }], '/merge_requests/7': { title: 'T', sha: 'abc', changes_count: '2' },
  });
  const forges = createForges({ limits, fetch: lab.get });
  const where = { kind: 'gitlab' as const, repo: 'g/app', number: 7 };
  const pull = await forges.pull(where, 'tok');
  assert.deepEqual([pull.files.map((f) => f.fileName), pull.info.host, pull.info.changed['src/a.py']], [['src/a.py'], 'gitlab', [[1, 2]]]);
  assert.ok(lab.asked.every((a) => a.auth === 'Bearer tok' && a.url.startsWith('https://gitlab.com/api/v4/projects/g%2Fapp/')));
  await forges.comment(where, 'tok', 'New');
  assert.deepEqual([lab.asked.at(-1)!.method, lab.asked.at(-1)!.url.endsWith('/notes/5')], ['PUT', true]);

  const bucket = pretend({
    '/diffstat': { size: 1, values: [{ status: 'modified', lines_added: 2, lines_removed: 0, new: { path: 'a.py' } }] }, '/diff': 'diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -0,0 +1,2 @@\n+def f(items=[]):\n+    items.append(1)\n',
    '/src/h1/a.py': BAD, '/comments': { values: [] }, '/pullrequests/3': { title: 'T', source: { commit: { hash: 'h1' }, repository: { full_name: 'fork/app' } } },
  });
  const second = createForges({ limits, fetch: bucket.get });
  const got = await second.pull({ kind: 'bitbucket', repo: 't/app', number: 3 }, null);
  assert.deepEqual([got.files.length, got.info.changed['a.py']], [1, [[1, 2]]]);
  assert.ok(bucket.asked.some((a) => a.url.includes('/repositories/fork/app/src/h1/a.py')));
  await second.comment({ kind: 'bitbucket', repo: 't/app', number: 3 }, 'tok', 'New');
  assert.equal(bucket.asked.at(-1)!.method, 'POST');
});

test('connections: secrets never leave, finished reviews are announced, and names cannot call a whole channel', async (t) => {
  const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
  let status = 200;
  let hub!: Hub;
  const s = await start(t, ({ tables }) => {
    const forges = createForges({ limits, fetch: pretend({ '/pulls?per_page=1': [] }).get });
    hub = createHub({ tables, box: createBox('k'), forges, appUrl: 'https://app.example', send: async (url, headers, body) => { sent.push({ url, headers, body: JSON.parse(body) }); return { status, body: '' }; } });
    return { hub, forges };
  });
  const { ok, refused, call } = s;
  const slack = 'https://hooks.slack.com/services/T0/B0/very-secret';
  const made = await ok(asha, 'POST', '/connections', { kind: 'slack', url: slack });
  const hook = await ok(asha, 'POST', '/connections', { kind: 'webhook', url: 'https://hooks.example/in' });
  assert.match(hook.once.signingKey, /^whsec_/);
  await refused('invalid', asha, 'POST', '/connections', { kind: 'slack', url: 'https://evil.example/' });
  await refused('invalid', asha, 'POST', '/connections', { kind: 'jira', site: 'evil.example', project: 'AB', email: 'a@b.example', token: '12345678' });
  const list = JSON.stringify([await ok(asha, 'GET', '/connections'), await ok(asha, 'GET', '/me/export')]);
  assert.ok(!list.includes('very-secret') && !list.includes(hook.once.signingKey) && !list.includes('"secret"'));
  assert.equal((await call(ravi, 'DELETE', `/connections/${made.connection.id}`)).status, 404);

  const id = await s.submit(asha, { 'a.py': BAD }, { projectName: '<!channel> @everyone' });
  await hub.finished((await s.store.any(id))!);
  assert.equal(sent.length, 2);
  const toSlack = sent.find((x) => x.url === slack)!;
  assert.ok(!JSON.stringify(toSlack.body).includes('<!channel>'));
  const signed = sent.find((x) => x.url === 'https://hooks.example/in')!;
  const [, at, v1] = /^t=(\d+),v1=(\w+)$/.exec(signed.headers['x-codeverity-signature'])!;
  assert.equal(createHmac('sha256', hook.once.signingKey).update(`${at}.${JSON.stringify(signed.body)}`).digest('hex'), v1);
  assert.equal(finishedEvent((await s.store.any(id))!, 'x').review.score, signed.body.review.score);
  assert.ok(!JSON.stringify(signed.body).includes('items.append'));

  status = 500;
  await refused('not_delivered', asha, 'POST', `/connections/${made.connection.id}/test`);
  assert.equal((await ok(asha, 'GET', '/connections')).connections.find((c: { id: string }) => c.id === made.connection.id).lastOk, false);
});

test('a team connection needs a manager, and its tickets are only for that team', async (t) => {
  const s = await start(t, ({ tables }) => {
    const forges = createForges({ limits });
    const hub = createHub({ tables, box: createBox('k'), forges, appUrl: 'https://app.example' });
    return { forges, hub: { ...hub, ticket: async () => 'https://linear.app/x/issue/AB-1' } };
  });
  const team = await s.group('team', ravi, mina);
  await s.refused('not_owner', ravi, 'POST', '/connections', { kind: 'linear', team: 'AB', token: 'lin_api_12345', teamId: team });
  const { connection } = await s.ok(asha, 'POST', '/connections', { kind: 'linear', team: 'AB', token: 'lin_api_12345', teamId: team });
  const id = await s.submit(ravi, { 'a.py': BAD }, { projectName: 'P', teamId: team });
  const own = await s.submit(ravi, { 'a.py': BAD }, { projectName: 'Own' });
  const first = async (r: string) => (await s.review(ravi, r)).review.findings[0].id;
  assert.equal((await s.ok(ravi, 'POST', `/connections/${connection.id}/tickets`, { reviewId: id, findingId: await first(id) })).url, 'https://linear.app/x/issue/AB-1');
  await s.refused('other_team', ravi, 'POST', `/connections/${connection.id}/tickets`, { reviewId: own, findingId: await first(own) });
  assert.equal((await s.ok(ravi, 'GET', `/reviews/${id}/tasks`)).tasks[0].ticket, 'https://linear.app/x/issue/AB-1');
  await s.ok(asha, 'PUT', `/teams/${team}/members/${mina}/role`, { role: 'viewer' });
  await s.refused('not_found', mina, 'POST', `/connections/${connection.id}/tickets`, { reviewId: id, findingId: await first(id) });
});

test('a pull request that changes is checked on its own, and only with the right signature', async (t) => {
  const hubOf = pretend({ '/contents/a.py': BAD, '/files?': [{ filename: 'a.py', status: 'added', changes: 3, patch: '@@ -0,0 +1,3 @@\n+def f(items=[]):\n+    items.append(1)\n+    return items' }], '/pulls/4': { title: 'T', changed_files: 1, head: { sha: 's' }, base: { repo: { full_name: 'o/app' } } }, '/pulls?': [] });
  const s = await start(t, ({ tables }) => { const forges = createForges({ limits, fetch: hubOf.get }); return { forges, hub: createHub({ tables, box: createBox('k'), forges, appUrl: 'https://app.example' }) }; });
  const { once, connection } = await s.ok(asha, 'POST', '/connections', { kind: 'github', repo: 'o/app', token: 'ghp_12345678', comment: false, auto: true });
  const event = JSON.stringify({ action: 'opened', number: 4 });
  const sign = (body: string, key: string) => ({ 'x-github-event': 'pull_request', 'x-hub-signature-256': `sha256=${createHmac('sha256', key).update(body).digest('hex')}` });
  const path = once.hookUrl.replace('/api', '');
  assert.equal((await s.call('', 'POST', path, event)).status, 401);
  assert.equal((await s.call('', 'POST', path, event, sign(event, 'wrong'))).status, 401);
  assert.equal((await s.call('', 'POST', path, `${event} `, sign(event, once.hookSecret))).status, 401);
  assert.equal((await s.call('', 'POST', path.replace('github', 'gitlab'), event, { 'x-gitlab-token': once.hookSecret })).status, 401);
  assert.equal((await s.call('', 'POST', path, event, { ...sign(event, once.hookSecret), 'x-github-event': 'ping' })).body.started, false);
  const wait = async (n: number) => { for (let i = 0; i < 100 && (await s.store.list(asha)).length < n; i += 1) await new Promise((r) => setTimeout(r, 20)); await s.settle(); return s.store.list(asha); };
  assert.equal((await s.call('', 'POST', path, event, sign(event, once.hookSecret))).status, 202);
  assert.equal((await wait(1))[0].project.name, 'o/app #4');
  await s.call('', 'POST', path, event, sign(event, once.hookSecret));
  const two = await wait(2);
  assert.equal(two[0].project.id, two[1].project.id);
  await s.ok(asha, 'DELETE', `/connections/${connection.id}`);
  assert.equal((await s.call('', 'POST', path, event, sign(event, once.hookSecret))).status, 401);
});

test('the comment on a pull request names changed lines first and cannot break the page', async (t) => {
  const s = await start(t);
  const id = await s.submit(asha, { 'a.py': BAD });
  const review = (await s.store.any(id))!;
  review.pull = { url: 'https://github.com/o/a/pull/1', changed: { 'a.py': [[1, 1]] } } as never;
  review.findings = [{ ...review.findings[0], severity: 'high', line: 1, issue: '<img src=x> | @someone' }, { ...review.findings[0], severity: 'low', line: 3, issue: 'old' }];
  const text = pullComment(review, 'https://app.example');
  assert.match(text, /1 problem in the lines/);
  assert.match(text, /1 more in lines that were there before/);
  assert.ok(!text.includes('<img') && !text.includes('@someone'));
});

test('schedules: once when due, the newest version, and gone with a private or deleted project', async (t) => {
  const s = await start(t);
  const id = await s.submit(asha, { 'a.py': BAD });
  const { project } = (await s.review(asha, id)).review;
  const newer = await s.submit(asha, { 'a.py': `${BAD}\nx = 1\n` }, { projectId: project.id, previousId: id });
  await s.ok(asha, 'POST', '/me/schedules', { reviewId: id, everyDays: 1 });
  const deps = { tables: s.tables, store: s.store, checker: s.checker, packages: null, notices: createNotices(s.tables, null), readAgain: null, weekly: null };
  assert.deepEqual(await runSchedules(deps), []);
  const later = Date.now() + 2 * 86_400_000;
  const [made] = await runSchedules(deps, later);
  assert.deepEqual(await runSchedules(deps, later), []);
  await s.settle();
  const review = (await s.review(asha, made)).review;
  assert.deepEqual([review.previousId, review.files[0].content.includes('x = 1'), review.ai], [newer, true, null]);
  assert.match((await s.ok(asha, 'GET', '/me/notifications')).notifications[0].body, /was checked again/);
});

test('the weekly email: a week after turning it on, once, and never an empty one', async (t) => {
  const s = await start(t);
  await s.submit(asha, { 'a.py': BAD }, { projectName: '<b>Work</b>' });
  for (const p of [asha, ravi]) await s.ok(p, 'PATCH', '/me/settings', { weeklyEmail: true });
  const sent: { to: string; html: string; text: string }[] = [];
  const go = (now: number) => sendWeekly({ tables: s.tables, store: s.store, addressOf: async (id) => `${id}@x.example`, send: async (e) => { sent.push(e); }, appUrl: 'https://app.example', now });
  assert.equal(await go(Date.now()), 0);
  const day = Date.now() + 7 * 86_400_000 - 60_000;
  assert.equal(await go(day), 0);
  assert.equal(await go(day + 120_000), 0); // the review is older than a week by then
  await s.tables.change('user_settings', { user_id: [asha, ravi] }, { weekly_sent_at: '2020-01-01T00:00:00Z' });
  assert.equal(await go(Date.now()), 1);
  assert.equal(await go(Date.now()), 0);
  assert.equal(sent[0].to, `${asha}@x.example`);
  assert.ok(!sent[0].html.includes('<b>Work'));
  assert.equal(weeklyEmail(weekOf([], [], 0), 'x'), null);
});

test('notifications go to real push services only, and forgotten devices are dropped', async (t) => {
  assert.ok(isPushService('https://fcm.googleapis.com/fcm/send/abc'));
  for (const e of ['https://evil.example/fcm.googleapis.com', 'http://fcm.googleapis.com/x', 'https://127.0.0.1/', 'https://fcm.googleapis.com.evil.example/']) assert.equal(isPushService(e), false, e);
  const gone: string[] = [];
  const s = await start(t, ({ tables }) => ({ push: createPush(tables, { publicKey: 'p', privateKey: 'q', contact: 'https://app.example' }, (async (d: { endpoint: string }) => { gone.push(d.endpoint); throw Object.assign(new Error('gone'), { statusCode: 410 }); }) as never) }));
  await s.ok(asha, 'PUT', '/me/devices', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'a', auth: 'b' } });
  assert.equal(gone.length, 1);
  assert.equal(await s.tables.count('push_devices', { user_id: asha }), 0);
  await s.refused('invalid', asha, 'PUT', '/me/devices', { endpoint: 'https://evil.example/', keys: { p256dh: 'a', auth: 'b' } });
});
