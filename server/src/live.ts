import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import * as decoding from 'lib0/decoding';
import { Server, type Socket } from 'socket.io';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { HttpError } from './errors.ts';
import { languageOf } from './languages.ts';
import type { AuthDeps } from './middleware.ts';
import { maskSecrets } from './secrets.ts';
import type { LiveFile, TeamStore } from './teams.ts';

// Rooms where a team edits the same code at the same time. Each room has one Yjs document, which
// merges everybody's typing without conflicts. While somebody is in a room the document lives in
// this process; a moment after each change the plain files are saved, with secrets masked.
//
//   client -> server, each with an answer { ok, … } or { error: code }
//     live:join      { roomId, epoch, stateVector } -> { epoch, update, stateVector, awareness }
//     live:update    { roomId, update }       an edit
//     live:awareness { roomId, update }       a cursor: { userId, file, cursor }
//     live:leave     { roomId }
//   server -> client: live:update and live:awareness from the others, live:closed { roomId }
//
// epoch names one copy of a document. After a restart the server builds a new one from the saved
// files, and a browser that still holds the old copy has to drop it: merging two copies that
// began separately would write everything twice.

const SAVE_AFTER = 2000;
const SAVE_AT_LATEST = 10_000;
const UNLOAD_AFTER = 60_000;
const MAX_UPDATE = 1_500_000; // a pasted file of the largest size, written in any script
const MAX_CHARS = 1_000_000;
const MAX_FILES = 20;
const MAX_TRAFFIC = 60_000_000; // what one copy of a document may take in, as deleted text costs memory too
const PER_SECOND = 40;
const BURST = 200;

type Entry = {
  id: string; teamId: string; epoch: string; doc: Y.Doc; awareness: Awareness;
  conns: Map<string, { userId: string; cursors: Set<number> }>;
  dirtySince: number; traffic: number;
  saveTimer?: ReturnType<typeof setTimeout>; unloadTimer?: ReturnType<typeof setTimeout>;
};
export interface LiveRooms {
  attach(server: HttpServer): Server;
  people(roomId: string): number;
  // The files as they are now, or null when nobody has the room open.
  files(roomId: string): LiveFile[] | null;
  // Sends everybody, or one person, out of a room.
  close(roomId: string, userId?: string): void;
  stop(): Promise<void>;
}

const fileMap = (doc: Y.Doc) => doc.getMap<{ name: string; at: number }>('files');
const textOf = (doc: Y.Doc, id: string) => doc.getText(`f:${id}`);
export function readFiles(doc: Y.Doc): LiveFile[] {
  const used = new Set<string>();
  return [...fileMap(doc)].sort(([a, x], [b, y]) => x.at - y.at || a.localeCompare(b)).flatMap(([id, f]) => {
    const fileName = String(f?.name ?? '').slice(0, 260);
    if (!fileName || used.has(fileName)) return [];
    used.add(fileName);
    return [{ fileName, content: textOf(doc, id).toString() }];
  });
}
const chars = (doc: Y.Doc) => [...fileMap(doc).keys()].reduce((n, id) => n + textOf(doc, id).length, 0);

const bytes = (x: unknown): Uint8Array | null => (x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : null);
class Refused extends Error {}
// [count, (client id, clock, state as JSON)…]
function statesIn(update: Uint8Array): { client: number; state: { userId?: unknown } | null }[] {
  const from = decoding.createDecoder(update);
  return Array.from({ length: Math.min(decoding.readVarUint(from), 50) }, () => {
    const client = decoding.readVarUint(from);
    decoding.readVarUint(from);
    return { client, state: JSON.parse(decoding.readVarString(from)) as { userId?: unknown } | null };
  });
}

export function createLive(auth: AuthDeps, teams: TeamStore, { origins, saveAfter = SAVE_AFTER, unloadAfter = UNLOAD_AFTER }: { origins: string[]; saveAfter?: number; unloadAfter?: number }): LiveRooms {
  const entries = new Map<string, Entry>();
  const loading = new Map<string, Promise<Entry>>();
  let io: Server | null = null;
  const channel = (roomId: string) => `live:${roomId}`;

  async function save(e: Entry) {
    clearTimeout(e.saveTimer);
    e.saveTimer = undefined;
    if (!e.dirtySince) return;
    e.dirtySince = 0;
    try {
      await teams.saveRoom(e.id, readFiles(e.doc).filter((f) => languageOf(f.fileName)).slice(0, MAX_FILES).map((f) => ({ fileName: f.fileName, content: maskSecrets(f.content).code.replaceAll('\0', '') })));
    } catch (err) {
      console.error(`[live] save ${e.id}: ${(err as Error).message}`);
      changed(e, saveAfter * 5);
    }
  }
  function changed(e: Entry, wait = saveAfter) {
    e.dirtySince ||= Date.now();
    clearTimeout(e.saveTimer);
    e.saveTimer = setTimeout(() => void save(e), Math.max(0, Math.min(wait, e.dirtySince + SAVE_AT_LATEST - Date.now())));
  }
  function forget(e: Entry) {
    clearTimeout(e.saveTimer);
    clearTimeout(e.unloadTimer);
    if (entries.get(e.id) === e) entries.delete(e.id);
    e.awareness.destroy();
    e.doc.destroy();
  }

  async function open(roomId: string): Promise<Entry> {
    const have = entries.get(roomId);
    if (have) return have;
    const pending = loading.get(roomId) ?? (async () => {
      const room = await teams.room(roomId);
      if (!room) throw new Refused('no_room');
      const doc = new Y.Doc();
      doc.transact(() => room.files.forEach((f, i) => {
        const id = randomUUID().slice(0, 8);
        fileMap(doc).set(id, { name: f.fileName, at: i });
        textOf(doc, id).insert(0, f.content);
      }));
      const awareness = new Awareness(doc);
      awareness.setLocalState(null);
      const entry: Entry = { id: roomId, teamId: room.teamId, epoch: randomUUID(), doc, awareness, conns: new Map(), dirtySince: 0, traffic: 0 };
      entries.set(roomId, entry);
      return entry;
    })().finally(() => loading.delete(roomId));
    loading.set(roomId, pending);
    return pending;
  }

  function leave(roomId: string, connId: string) {
    const e = entries.get(roomId);
    const conn = e?.conns.get(connId);
    if (!e || !conn) return;
    e.conns.delete(connId);
    if (conn.cursors.size) {
      removeAwarenessStates(e.awareness, [...conn.cursors], 'leave');
      io?.to(channel(roomId)).except(connId).emit('live:awareness', { roomId, update: encodeAwarenessUpdate(e.awareness, [...conn.cursors]) });
    }
    if (e.conns.size) return;
    void save(e);
    clearTimeout(e.unloadTimer);
    e.unloadTimer = setTimeout(async () => {
      await save(e);
      if (!e.conns.size && !e.dirtySince) forget(e);
    }, unloadAfter);
  }

  function serve(socket: Socket) {
    const userId = socket.data.userId as string;
    let tokens = BURST;
    let last = Date.now();
    const on = (event: string, work: (body: Record<string, unknown>, roomId: string) => object | void | Promise<object | void>) => socket.on(event, async (body: unknown, answer: unknown) => {
      const reply = typeof answer === 'function' ? (answer as (r: object) => void) : () => {};
      const now = Date.now();
      tokens = Math.min(BURST, tokens + ((now - last) / 1000) * PER_SECOND);
      last = now;
      if (tokens < 1) return reply({ error: 'too_fast' });
      tokens -= 1;
      try {
        const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        if (typeof b.roomId !== 'string' || !/^[0-9a-f-]{36}$/.test(b.roomId)) throw new Refused('no_room');
        reply({ ok: true, ...(await work(b, b.roomId)) });
      } catch (err) {
        if (!(err instanceof Refused)) console.error(`[live] ${event}: ${(err as Error).message}`);
        reply({ error: err instanceof Refused ? err.message : 'server_error' });
      }
    });
    const joined = (roomId: string) => {
      const e = entries.get(roomId);
      const conn = e?.conns.get(socket.id);
      if (!e || !conn) throw new Refused('not_joined');
      return { e, conn };
    };

    on('live:join', async (b, roomId) => {
      const e = await open(roomId);
      if (!(await teams.membership(e.teamId, userId))) throw new Refused('no_room');
      if (!socket.connected) throw new Refused('gone');
      if (entries.get(roomId) !== e) throw new Refused('no_room'); // closed meanwhile
      clearTimeout(e.unloadTimer);
      if (!e.conns.has(socket.id)) e.conns.set(socket.id, { userId, cursors: new Set() });
      await socket.join(channel(roomId));
      const known = b.epoch === e.epoch ? bytes(b.stateVector) : null;
      let update;
      try { update = Y.encodeStateAsUpdate(e.doc, known ?? undefined); } catch { update = Y.encodeStateAsUpdate(e.doc); }
      return { epoch: e.epoch, update, stateVector: Y.encodeStateVector(e.doc), awareness: encodeAwarenessUpdate(e.awareness, [...e.awareness.getStates().keys()]) };
    });

    on('live:update', (b, roomId) => {
      const { e } = joined(roomId);
      const update = bytes(b.update);
      if (!update || update.byteLength > MAX_UPDATE) throw new Refused('too_large');
      if (e.traffic + update.byteLength > MAX_TRAFFIC || chars(e.doc) > MAX_CHARS || fileMap(e.doc).size > MAX_FILES * 2) throw new Refused('too_large');
      e.traffic += update.byteLength;
      try { Y.applyUpdate(e.doc, update, socket.id); } catch { throw new Refused('bad_update'); }
      socket.to(channel(roomId)).emit('live:update', { roomId, update });
      changed(e);
    });

    on('live:awareness', (b, roomId) => {
      const { e, conn } = joined(roomId);
      const update = bytes(b.update);
      if (!update || update.byteLength > 16_384) throw new Refused('too_large');
      let states;
      try { states = statesIn(update); } catch { throw new Refused('bad_update'); }
      // Nobody can show a cursor under somebody else's name, or move another person's.
      for (const { client, state } of states) {
        if (state !== null && state?.userId !== userId) throw new Refused('not_yours');
        for (const [id, other] of e.conns) if (id !== socket.id && other.cursors.has(client)) throw new Refused('not_yours');
      }
      applyAwarenessUpdate(e.awareness, update, socket.id);
      for (const { client, state } of states) { if (state === null) conn.cursors.delete(client); else conn.cursors.add(client); }
      socket.to(channel(roomId)).emit('live:awareness', { roomId, update });
    });

    on('live:leave', async (_b, roomId) => {
      await socket.leave(channel(roomId));
      leave(roomId, socket.id);
    });
    socket.on('disconnect', () => { for (const id of entries.keys()) leave(id, socket.id); });
  }

  return {
    attach(server) {
      io = new Server(server, { cors: { origin: origins }, serveClient: false, transports: ['websocket'], maxHttpBufferSize: MAX_UPDATE + 10_000 });
      io.use(async (socket, next) => {
        try {
          const token = socket.handshake.auth?.token;
          if (!auth || typeof token !== 'string' || !token) throw new HttpError(401, 'unauthorized', 'Please sign in');
          const who = await auth.verifyToken(token);
          await auth.gate?.(who);
          const { id } = who;
          const profile = await auth.profiles.get(id);
          if (!profile) throw new HttpError(403, 'no_profile', 'This account has no profile');
          if (profile.suspended) throw new HttpError(403, 'suspended', 'This account has been suspended by an admin');
          socket.data.userId = id;
          next();
        } catch (err) {
          next(new Error(err instanceof HttpError ? err.code : 'server_error'));
        }
      });
      io.on('connection', serve);
      return io;
    },
    people: (roomId) => new Set([...(entries.get(roomId)?.conns.values() ?? [])].map((c) => c.userId)).size,
    files(roomId) {
      const e = entries.get(roomId);
      return e ? readFiles(e.doc) : null;
    },
    close(roomId, userId) {
      const e = entries.get(roomId);
      if (!e) return;
      for (const [id, conn] of [...e.conns]) {
        if (userId !== undefined && conn.userId !== userId) continue;
        const socket = io?.sockets.sockets.get(id);
        socket?.emit('live:closed', { roomId });
        void socket?.leave(channel(roomId));
        if (userId !== undefined) leave(roomId, id);
      }
      if (userId === undefined) forget(e);
    },
    async stop() {
      await Promise.all([...entries.values()].map(save));
      for (const e of [...entries.values()]) forget(e);
      await io?.close();
    },
  };
}
