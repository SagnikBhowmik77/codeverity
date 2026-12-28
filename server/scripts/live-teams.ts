// Checks teams, classes, comments, dismissals and live rooms against the real Supabase project in
// server/.env, using throwaway accounts that it deletes again. The API must be running and
// db/002_teams.sql must have been run. It does not use the AI. Run: node scripts/live-teams.ts
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { io } from 'socket.io-client';
import * as Y from 'yjs';
import { config } from '../src/config.ts';
import type { SavedFinding } from '../src/reviews.ts';
import { MASK } from '../src/secrets.ts';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
const base = `http://localhost:${config.port}`;
const made: string[] = [];
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(detail)?.slice(0, 600));
};
type Person = { id: string; token: string };
async function account(name: string): Promise<Person> {
  const email = `cv-live-${randomUUID()}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (error) throw error;
  made.push(data.user.id);
  const signIn = await createClient(config.supabaseUrl, config.supabaseSecretKey, options).auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, token: signIn.data.session.access_token };
}
const call = async (who: Person, method: string, path: string, body?: object) => {
  const res = await fetch(`${base}/api${path}`, { method, headers: { authorization: `Bearer ${who.token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};
async function submit(who: Person, where: object, content: string): Promise<string> {
  const sent = await call(who, 'POST', '/reviews', { ...where, ai: false, files: [{ fileName: 'a.py', content }] });
  if (sent.status !== 201) throw new Error(`submit: ${JSON.stringify(sent.body)}`);
  for (let i = 0; i < 60; i += 1) {
    if ((await call(who, 'GET', `/reviews/${sent.body.id}`)).body.review.status === 'done') break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return sent.body.id;
}
const BAD = 'import os\ndef f(a):\n    try:\n        return a\n    except:\n        pass\n';
const GOOD = 'def f(a):\n    return a\n';

try {
  const [a, b, c] = await Promise.all([account('Asha Test'), account('Ravi Test'), account('Mina Test')]);
  const teamId = (await call(a, 'POST', '/teams', { name: 'Live team', kind: 'team' })).body.id;
  const { joinCode } = (await call(a, 'GET', `/teams/${teamId}`)).body.team;
  const invitation = await call(b, 'GET', `/teams/join/${joinCode}`);
  check('an invitation names the team and its owner', invitation.body.team?.ownerName === 'Asha Test' && invitation.body.joined === null, invitation);
  check('joining works, twice too', (await call(b, 'POST', `/teams/join/${joinCode}`)).status === 200 && (await call(b, 'POST', `/teams/join/${joinCode}`)).status === 200);
  const seen = await call(b, 'GET', `/teams/${teamId}`);
  check('a member sees the people, not the code', seen.body.team?.members.map((m: { name: string }) => m.name).join() === 'Asha Test,Ravi Test' && seen.body.team.joinCode === null, seen);
  check('the list counts members', (await call(b, 'GET', '/teams')).body.teams?.[0]?.members === 2);
  check('an outsider sees nothing', (await call(c, 'GET', `/teams/${teamId}`)).status === 404 && (await call(c, 'GET', `/teams/${teamId}/work`)).status === 404);

  const first = await submit(a, { projectName: 'Shop', teamId }, BAD);
  const opened = await call(b, 'GET', `/reviews/${first}`);
  check('a teammate can read a shared review', opened.body.review?.access === 'team' && opened.body.review.author.name === 'Asha Test' && opened.body.team.name === 'Live team', opened);
  check('an outsider cannot', (await call(c, 'GET', `/reviews/${first}`)).status === 404);
  check('a teammate cannot delete or share it', (await call(b, 'DELETE', `/reviews/${first}`)).status === 404 && (await call(b, 'PUT', `/reviews/${first}/share`, { code: true })).status === 404);
  const project = opened.body.review.project.id;
  check('the project is offered to teammates only', (await call(b, 'GET', '/reviews/projects')).body.projects?.[0]?.id === project && (await call(c, 'GET', '/reviews/projects')).body.projects?.length === 0);

  const finding = (opened.body.review.findings as SavedFinding[]).find((f) => f.evidence.includes('except:'))!;
  const dismissed = await call(b, 'POST', `/reviews/${first}/dismissals`, { findingId: finding.id, everywhere: false, reason: 'intended', note: 'ok here' });
  check('a finding can be dismissed', dismissed.status === 201, dismissed);
  const second = await submit(b, { projectId: project, previousId: first }, BAD.replace('import os\n', '# changed\n\n'));
  const later = await call(a, 'GET', `/reviews/${second}`);
  const again = (later.body.review.findings as SavedFinding[]).find((f) => f.issue === finding.issue);
  check('it stays dismissed in the next version', again?.dismissed?.by === 'Ravi Test' && again.dismissed.note === 'ok here', again);
  check('versions are compared across teammates', later.body.comparison?.fixed.length >= 1, later.body.comparison);
  check('it can come back', (await call(a, 'DELETE', `/reviews/${second}/dismissals/${again?.dismissed?.id}`)).status === 204 && (await call(a, 'GET', `/reviews/${first}`)).body.review.findings.every((f: SavedFinding) => !f.dismissed));

  const said = await call(b, 'POST', `/reviews/${first}/comments`, { body: 'Look at নমস্তে', fileName: 'a.py', line: 2 });
  check('comments are stored', said.body.comments?.[0]?.author.name === 'Ravi Test' && said.body.comments[0].line === 2, said);
  check('only your own can be deleted', (await call(a, 'DELETE', `/reviews/${first}/comments/${said.body.comments?.[0]?.id}`)).status === 404 && (await call(b, 'DELETE', `/reviews/${first}/comments/${said.body.comments?.[0]?.id}`)).status === 204);
  await call(b, 'PUT', `/teams/${teamId}/board`, { on: true });
  const work = await call(a, 'GET', `/teams/${teamId}/work`);
  check('the team page lists both versions', work.body.reviews?.map((r: { id: string }) => r.id).join() === [second, first].join(), work);
  check('the leaderboard shows who joined it, with points', work.body.board?.people.length === 1 && work.body.board.people[0].points > 0 && work.body.board.others === 1, work.body.board);
  check('rules can be added and removed', await (async () => { const r = await call(a, 'POST', `/teams/${teamId}/rules`, { text: 'Every function has a comment' }); return r.status === 201 && (await call(b, 'GET', `/teams/${teamId}`)).body.team.rules.length === 1 && (await call(a, 'DELETE', `/teams/${teamId}/rules/${r.body.rule.id}`)).status === 204; })());
  check('the dashboard and the learning page still work', (await call(a, 'GET', '/reviews')).body.reviews?.length === 1 && (await call(a, 'GET', '/reviews/stats')).status === 200 && (await call(b, 'GET', '/reviews/learning')).status === 200);

  const classId = (await call(a, 'POST', '/teams', { name: 'Live class', kind: 'class' })).body.id;
  const classCode = (await call(a, 'GET', `/teams/${classId}`)).body.team.joinCode;
  await Promise.all([b, c].map((p) => call(p, 'POST', `/teams/join/${classCode}`)));
  const assignmentId = (await call(a, 'POST', `/teams/${classId}/assignments`, { title: 'Lab 1', brief: 'Return the argument.', dueAt: '2030-01-01T00:00:00.000Z' })).body.id;
  const b1 = await submit(b, { assignmentId }, BAD);
  const [b2, c1] = [await submit(b, { assignmentId }, GOOD), await submit(c, { assignmentId }, BAD)];
  const handed = await call(a, 'GET', `/reviews/${b2}`);
  check('the teacher sees a submission, linked to the version before', handed.body.review?.access === 'teacher' && handed.body.review.previousId === b1 && handed.body.assignment?.title === 'Lab 1', handed);
  check('classmates cannot see each other', (await call(c, 'GET', `/reviews/${b2}`)).status === 404 && (await call(b, 'GET', `/reviews/${c1}`)).status === 404);
  const [table, own] = [(await call(a, 'GET', `/teams/${classId}/work`)).body, (await call(b, 'GET', `/teams/${classId}/work`)).body];
  check('the teacher gets one row per student', table.submissions?.length === 2 && table.submissions.find((s: { userId: string }) => s.userId === b.id)?.versions === 2 && table.common?.of === 2, table);
  check('a student gets only their own', own.submissions?.length === 1 && own.submissions[0].userId === b.id && own.common === null, own);

  const roomId = (await call(a, 'POST', `/teams/${teamId}/rooms`, { name: 'Together', reviewId: first })).body.id;
  const join = async (who: Person) => {
    const socket = io(base, { transports: ['websocket'], auth: { token: who.token }, forceNew: true, reconnection: false });
    await new Promise<void>((ok, no) => { socket.on('connect', ok); socket.on('connect_error', no); });
    const doc = new Y.Doc();
    socket.on('live:update', (m: { update: Uint8Array }) => Y.applyUpdate(doc, new Uint8Array(m.update), 'remote'));
    const reply = await socket.emitWithAck('live:join', { roomId });
    if (reply.ok) Y.applyUpdate(doc, new Uint8Array(reply.update), 'remote');
    return { socket, doc, reply, text: () => doc.getText(`f:${[...doc.getMap('files').keys()][0]}`) };
  };
  const [x, y, z] = [await join(a), await join(b), await join(c)];
  check('an outsider is not let into a room', z.reply.error === 'no_room', z.reply);
  x.doc.on('update', (update: Uint8Array, origin: unknown) => { if (origin !== 'remote') x.socket.emit('live:update', { roomId, update }); });
  x.text().insert(0, 'password = "hunter2xyz"\n');
  await new Promise((r) => setTimeout(r, 4000));
  check('typing reaches the other person', y.text().toString() === `password = "hunter2xyz"\n${BAD}`, y.text().toString());
  const saved = await admin.from('live_rooms').select('files').eq('id', roomId).single();
  check('the saved room has no secret', saved.data?.files[0].content.startsWith(`password = "${MASK}"`), saved);
  [x, y, z].forEach((p) => p.socket.disconnect());

  check('deleting the team keeps everybody\'s reviews', (await call(a, 'DELETE', `/teams/${teamId}`)).status === 204 && (await call(b, 'GET', `/reviews/${second}`)).status === 200 && (await call(b, 'GET', `/reviews/${first}`)).status === 404);
} finally {
  for (const id of made) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) { failed += 1; console.log('FAIL could not delete a test account', id, error.message); }
  }
}
console.log(failed ? `${failed} FAILED` : 'All good');
process.exit(failed ? 1 : 0);
