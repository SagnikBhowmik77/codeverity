// Checks code submission against the real Supabase project in server/.env, using throwaway
// accounts that it deletes again. The API must be running. Run: node scripts/live-reviews.ts
import { randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.ts';
import type { AiFinding } from '../src/ai/types.ts';
import { supabaseReviewStore } from '../src/reviews.ts';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
const made: string[] = [];
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail);
};
const finished = async (token: string, id: string) => {
  for (let i = 0; i < 40; i += 1) {
    const { review } = (await call(token, `/${id}`)).body;
    if (review.status === 'done' || review.status === 'failed') return review;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
};
const call = async (token: string, path = '', body?: object, method = body ? 'POST' : 'GET') => {
  const res = await fetch(`http://localhost:${config.port}/api/reviews${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};
async function account() {
  const email = `cv-live-${randomUUID()}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user.id);
  const signIn = await createClient(config.supabaseUrl, config.supabaseSecretKey, options).auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return signIn.data.session.access_token;
}

try {
  const [a, b] = [await account(), await account()];
  const secret = randomBytes(12).toString('hex');
  const sent = await call(a, '', { projectName: 'Live check', ai: false, files: [{ fileName: 'b.py', content: `password = "${secret}"\r\nprint("नमस्ते")` }, { fileName: 'a.cpp', content: 'int main() {}' }] });
  check('code is accepted', sent.status === 201, sent);
  const id = sent.body.id as string;
  const { review } = (await call(a, `/${id}`)).body;
  check('files come back in order, with languages', review?.files.map((f: { language: string }) => f.language).join() === 'cpp,python', review);
  check('text survives, secrets do not', review?.files[1].content === 'password = "MASKED_SECRET"\nprint("नमस्ते")', review?.files[1]);
  const raw = await admin.from('review_files').select('content').eq('review_id', id);
  check('the database itself never got the secret', raw.data?.length === 2 && !JSON.stringify(raw.data).includes(secret), raw.error);
  check('the masked line is recorded', isDeepStrictEqual(review?.maskedSecrets, [{ fileName: 'b.py', line: 1, kind: 'Password' }]), review?.maskedSecrets);

  const checked = await finished(a, id);
  check('the checks run by themselves and finish', checked?.status === 'done' && Number.isInteger(checked.score), checked?.status);
  check('the findings are stored', checked?.findings.some((f: { fileName: string; severity: string }) => f.fileName === 'b.py' && f.severity === 'high'), checked?.findings);
  check('the report is stored next to the masked secrets', checked?.report.files.length === 2 && checked.maskedSecrets.length === 1 && checked.report.score.value === checked.score, checked?.report);
  check('a finished review cannot be retried', (await call(a, `/${id}/retry`, {})).status === 404);
  await admin.from('reviews').update({ status: 'failed' }).eq('id', id);
  check('another account cannot retry it', (await call(b, `/${id}/retry`, {})).status === 404);
  check('a failed review can be checked again', (await call(a, `/${id}/retry`, {})).status === 202 && (await finished(a, id))?.findings.length === checked?.findings.length);

  // The AI part of the store, with made-up answers so no free requests are used.
  const store = supabaseReviewStore(admin);
  const wording = { level: 'expert', language: 'bn' } as const;
  check('without the AI review nothing is prepared for it', checked?.ai === null && !(await store.waitingAi()).includes(id));
  check('another account cannot ask for an AI review', !(await store.requestAi(made[1], id, wording)));
  check('two requests at once start one AI review', (await Promise.all([store.requestAi(made[0], id, wording), store.requestAi(made[0], id, wording)])).filter(Boolean).length === 1);
  check('a waiting AI review survives a restart', (await store.waitingAi()).includes(id));
  const work = await store.startAi(id);
  check('the AI gets the code, the known findings and the language', work?.files.length === 2 && work.findings.length === checked?.findings.length && isDeepStrictEqual(work.wording, wording), work);
  const made1: AiFinding = { source: 'ai', category: 'bug', severity: 'high', issue: 'গড় ভুল', explanation: 'e', suggestedFix: 's', fileName: 'b.py', line: 2, evidence: 'print', fix: { status: 'checked', edits: [{ find: 'a', replace: 'b' }] }, opinion: { verdict: 'agree', reason: 'r' } };
  const result = { model: 'm', summary: 'সারাংশ', dropped: 1, skippedFiles: [], secondOpinion: { status: 'done' as const, model: 'n' } };
  await store.finishAi(id, [made1], result);
  await store.finishAi(id, [made1], result); // again: replaces, does not add
  await Promise.all([store.updateAi(id, (s) => ({ ...s, docs: { model: 'm', items: [], dropped: 0, missing: [], skippedFiles: [] } })), store.updateAi(id, (s) => ({ ...s, dropped: 7 }))]);
  const full = (await call(a, `/${id}`)).body.review;
  const ai = full.findings.filter((f: { source: string }) => f.source === 'ai');
  check('AI findings are saved once, with their fix and second opinion', ai.length === 1 && ai[0].issue === made1.issue && ai[0].fix?.edits[0].replace === 'b' && ai[0].opinion?.verdict === 'agree', ai);
  check('two changes at once are both kept', full.ai.docs?.model === 'm' && full.ai.dropped === 7 && full.ai.status === 'done' && full.ai.summary === 'সারাংশ', full.ai);
  check('the automatic report is untouched', isDeepStrictEqual(full.report, checked?.report) && full.maskedSecrets.length === 1 && full.score === checked?.score);

  const project = (await call(a, '/projects')).body.projects[0];
  check('a second review joins the same project', (await call(a, '', { projectId: project.id, ai: false, files: [{ fileName: 'a.js', content: 'let a' }] })).status === 201);
  const list = (await call(a)).body.reviews;
  check('the newest review is listed first', list.length === 2 && list[1].id === id && list.every((r: { project: { id: string } }) => r.project.id === project.id), list);

  check('another account cannot open it', (await call(b, `/${id}`)).status === 404);
  check('another account cannot add to the project', (await call(b, '', { projectId: project.id, files: [{ fileName: 'a.js', content: 'let a' }] })).status === 404);
  check('another account sees no reviews or projects', (await call(b)).body.reviews.length === 0 && (await call(b, '/projects')).body.projects.length === 0);

  const next = (await call(a, '', { projectId: project.id, previousId: id, ai: false, files: [{ fileName: 'b.py', content: 'print(1)' }] })).body.id;
  await finished(a, next);
  const { comparison } = (await call(a, `/${next}`)).body;
  check('a follow-up is compared with the earlier review', comparison?.previousId === id && comparison.fixed.length >= 1 && comparison.aiCompared === false, comparison);
  const stats = (await call(a, '/stats')).body;
  check('the charts get every checked review', stats.reviews?.length === 3 && stats.reviews.find((r: { id: string }) => r.id === id)?.categories.bug === 1, stats);
  const fetchShared = (key: string) => fetch(`http://localhost:${config.port}/api/shared/${key}`);
  check('another account cannot share it', (await call(b, `/${id}/share`, { code: true }, 'PUT')).status === 404);
  const key = `${id}.${(await call(a, `/${id}/share`, { code: false }, 'PUT')).body.share?.token}`;
  const seen = await fetchShared(key);
  const text = await seen.text();
  check('the link works without signing in and hides the code', seen.status === 200 && !text.includes('नमस्ते') && !text.includes('MASKED_SECRET'), text.slice(0, 200));
  check('the badge is a picture', (await fetchShared(`${key}/badge.svg`)).headers.get('content-type')?.includes('svg') === true);
  await call(a, `/${id}/share`, undefined, 'DELETE');
  check('a link that was turned off stops working', (await fetchShared(key)).status === 404);
  check('sharing did not disturb the AI results', (await call(a, `/${id}`)).body.review.ai?.docs?.model === 'm');
  check('another account cannot delete it', (await call(b, `/${id}`, undefined, 'DELETE')).status === 404 && (await call(a, `/${id}`)).status === 200);
  check('the owner can delete it', (await call(a, `/${id}`, undefined, 'DELETE')).status === 204 && (await call(a, `/${id}`)).status === 404);
  const rows = await Promise.all(['review_files', 'review_findings'].map((table) => admin.from(table).select('id', { count: 'exact', head: true }).eq('review_id', id)));
  check('its code and findings are gone from the database', rows.every((r) => r.count === 0), rows.map((r) => r.count));

  // Two files with one name break a database rule after the project and review were made.
  const file = { fileName: 'x.py', language: 'python' as const, content: 'x' };
  const broken = await supabaseReviewStore(admin).create(made[1], { project: { name: 'Broken' }, files: [file, file], maskedSecrets: [] }).then(() => 'saved', () => 'refused');
  check('a failed submission leaves nothing behind', broken === 'refused' && (await call(b, '/projects')).body.projects.length === 0, broken);
} finally {
  for (const id of made) await admin.auth.admin.deleteUser(id);
}
const left = await admin.from('projects').select('id', { count: 'exact', head: true }).in('user_id', made);
check('deleting the accounts deleted their code', left.count === 0, left.count);
process.exit(failed ? 1 : 0);
