import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { io, type Socket } from 'socket.io-client';
import { Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { HttpError } from '../src/errors.ts';
import { createLive, readFiles } from '../src/live.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';
import { MASK } from '../src/secrets.ts';
import { memoryTeamStore } from '../src/teams.ts';

const profile = (id: string): Profile => ({ id, fullName: id, bio: '', role: 'user', explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: false, suspended: false, createdAt: '' });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(t: TestContext) {
  const teams = memoryTeamStore();
  const teamId = await teams.create('asha', 'T', 'team');
  await teams.addMember(teamId, 'ravi');
  const roomId = await teams.addRoom(teamId, { name: 'R', reviewId: null, files: [{ fileName: 'a.py', content: 'x = 1\n' }] });
  const auth = { verifyToken: async (id: string) => { if (id === 'bad') throw new HttpError(401, 'bad_token', ''); return { id, email: '' }; }, profiles: memoryProfileStore(['asha', 'ravi', 'outsider'].map(profile)) };
  const live = createLive(auth, teams, { origins: [], saveAfter: 30, unloadAfter: 50 });
  const http = createServer();
  live.attach(http);
  await new Promise<void>((r) => { http.listen(0, r); });
  const sockets: Socket[] = [];
  t.after(async () => { sockets.forEach((s) => s.disconnect()); await live.stop(); });
  const connect = async (token: string) => {
    const s = io(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { transports: ['websocket'], auth: { token }, reconnection: false, forceNew: true });
    sockets.push(s);
    await new Promise<void>((ok, no) => { s.on('connect', ok); s.on('connect_error', no); });
    const doc = new Y.Doc();
    s.on('live:update', (m: { update: Uint8Array }) => Y.applyUpdate(doc, new Uint8Array(m.update), 'remote'));
    const send = (event: string, body: object = {}) => s.emitWithAck(event, { roomId, ...body });
    const join = async (body: object = {}) => {
      const r = await send('live:join', body);
      if (r.ok) Y.applyUpdate(doc, new Uint8Array(r.update), 'remote');
      return r;
    };
    return { s, doc, send, join, id: () => [...doc.getMap('files').keys()][0] };
  };
  return { live, teams, teamId, roomId, connect };
}

test('two people type in the same file and both see both edits; the saved copy has no secrets', async (t) => {
  const { live, teams, roomId, connect } = await start(t);
  const [a, b] = [await connect('asha'), await connect('ravi')];
  await a.join();
  await b.join();
  assert.equal(live.people(roomId), 2);
  a.doc.on('update', (update, origin) => { if (origin !== 'remote') void a.send('live:update', { update }); });
  b.doc.on('update', (update, origin) => { if (origin !== 'remote') void b.send('live:update', { update }); });
  a.doc.getText(`f:${a.id()}`).insert(0, 'password = "hunter2xyz"\n');
  b.doc.getText(`f:${b.id()}`).insert(6, 'y = 2\n');
  await wait(200);
  assert.deepEqual(readFiles(a.doc), readFiles(b.doc));
  assert.equal(readFiles(a.doc)[0].content, 'password = "hunter2xyz"\nx = 1\ny = 2\n');
  assert.deepEqual(live.files(roomId), readFiles(a.doc));
  assert.equal((await teams.room(roomId))!.files[0].content, `password = "${MASK}"\nx = 1\ny = 2\n`);
});

test('after a restart the server starts a new copy, so nothing is written twice', async (t) => {
  const { live, roomId, connect } = await start(t);
  const a = await connect('asha');
  const { epoch } = await a.join();
  // Joining again with the same copy sends only what is missing.
  const again = await a.join({ epoch, stateVector: Y.encodeStateVector(a.doc) });
  assert.ok(again.epoch === epoch && again.update.byteLength < 10);
  await a.send('live:leave');
  await wait(150);
  assert.equal(live.files(roomId), null); // unloaded, as after a restart
  const b = await connect('ravi');
  const next = await b.join({ epoch, stateVector: Y.encodeStateVector(a.doc) });
  assert.notEqual(next.epoch, epoch);
  assert.equal(readFiles(b.doc)[0].content, 'x = 1\n');
});

test('only signed-in members get in, and nobody can use another person\'s name', async (t) => {
  const { live, teams, teamId, roomId, connect } = await start(t);
  await assert.rejects(connect('bad'), /bad_token/);
  await assert.rejects(connect(''), /unauthorized/);
  const outsider = await connect('outsider');
  assert.deepEqual(await outsider.join(), { error: 'no_room' });
  assert.deepEqual(await outsider.send('live:update', { update: new Uint8Array([0, 0]) }), { error: 'not_joined' });
  const ravi = await connect('ravi');
  await ravi.join();
  assert.deepEqual(await ravi.send('live:update', { update: new Uint8Array([9, 9, 9]) }), { error: 'bad_update' });
  const cursor = new Awareness(ravi.doc);
  cursor.setLocalState({ userId: 'asha' });
  assert.deepEqual(await ravi.send('live:awareness', { update: encodeAwarenessUpdate(cursor, [ravi.doc.clientID]) }), { error: 'not_yours' });
  cursor.setLocalState({ userId: 'ravi' });
  assert.deepEqual(await ravi.send('live:awareness', { update: encodeAwarenessUpdate(cursor, [ravi.doc.clientID]) }), { ok: true });

  // Removed from the team: out of the room at once, and no way back in.
  const closed = new Promise((r) => { ravi.s.once('live:closed', r); });
  await teams.removeMember(teamId, 'ravi');
  live.close(roomId, 'ravi');
  assert.deepEqual(await closed, { roomId });
  assert.deepEqual(await ravi.send('live:update', { update: Y.encodeStateAsUpdate(ravi.doc) }), { error: 'not_joined' });
  assert.deepEqual(await ravi.join(), { error: 'no_room' });
  cursor.destroy();
});

test('a flood of messages is refused, not stored', async (t) => {
  const { connect } = await start(t);
  const a = await connect('asha');
  await a.join();
  const replies = await Promise.all(Array.from({ length: 400 }, () => a.send('live:update', { update: new Uint8Array([0, 0]) })));
  assert.ok(replies.some((r) => r.error === 'too_fast'));
});
