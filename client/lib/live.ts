'use client';

import { io, type Socket } from 'socket.io-client';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { API_URL } from './shared';
import { createClient } from './supabase/client';

// The browser's half of a live room; server/src/live.ts describes the messages. It keeps a copy
// of the room's Yjs document, sends what is typed here, and after a lost connection exchanges
// only what each side is missing.

export type LiveState = { userId: string; file?: string; cursor?: { anchor: unknown; head: unknown } | null };
export type LiveStatus =
  | { kind: 'connecting' }
  | { kind: 'live'; restarted: boolean }
  | { kind: 'offline' } // typing still works, and is sent later
  | { kind: 'closed'; reason: 'gone' | 'full' };
export type LiveFile = { id: string; name: string };

type Reply = { error?: string; epoch?: string; update?: ArrayBuffer; stateVector?: ArrayBuffer; awareness?: ArrayBuffer };
const REMOTE = 'remote';
const bytes = (x: ArrayBuffer | Uint8Array) => (x instanceof Uint8Array ? x : new Uint8Array(x));

export class LiveRoom {
  doc = new Y.Doc();
  awareness = new Awareness(this.doc);
  status: LiveStatus = { kind: 'connecting' };
  epoch: string | null = null;
  readonly roomId: string;
  readonly userId: string;
  private socket: Socket;
  private onChange: () => void;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ended = false;

  constructor(roomId: string, userId: string, onChange: () => void) {
    this.roomId = roomId;
    this.userId = userId;
    this.onChange = onChange;
    this.listen();
    // A fresh token for every connection, because they expire.
    this.socket = io(API_URL, {
      transports: ['websocket'], forceNew: true,
      auth: (send) => { void createClient().auth.getSession().then(({ data }) => send({ token: data.session?.access_token ?? '' })); },
    });
    this.socket.on('connect', this.join);
    // After a refusal the library does not try again by itself.
    this.socket.on('connect_error', () => { if (!this.socket.active) this.later(() => this.socket.connect(), 3000); });
    this.socket.on('disconnect', () => {
      const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
      removeAwarenessStates(this.awareness, others, REMOTE);
      if (this.status.kind === 'live') this.set({ kind: 'offline' });
    });
    this.socket.on('live:update', (m: { roomId: string; update: ArrayBuffer }) => { if (m.roomId === roomId && this.epoch) Y.applyUpdate(this.doc, bytes(m.update), REMOTE); });
    this.socket.on('live:awareness', (m: { roomId: string; update: ArrayBuffer }) => { if (m.roomId === roomId && this.epoch) applyAwarenessUpdate(this.awareness, bytes(m.update), REMOTE); });
    this.socket.on('live:closed', () => this.end('gone'));
  }

  // ── files ──
  files(): LiveFile[] {
    return [...this.names()].sort(([a, x], [b, y]) => x.at - y.at || a.localeCompare(b)).map(([id, f]) => ({ id, name: f.name }));
  }
  text(id: string) { return this.doc.getText(`f:${id}`); }
  addFile(name: string, content = '') {
    const id = crypto.randomUUID().slice(0, 8);
    this.doc.transact(() => {
      this.names().set(id, { name, at: Date.now() });
      if (content) this.text(id).insert(0, content);
    });
    return id;
  }
  renameFile(id: string, name: string) {
    const old = this.names().get(id);
    if (old) this.names().set(id, { ...old, name });
  }
  removeFile(id: string) {
    this.doc.transact(() => {
      this.names().delete(id);
      this.text(id).delete(0, this.text(id).length);
    });
  }
  private names() { return this.doc.getMap<{ name: string; at: number }>('files'); }

  // Everybody who is here, with the file they look at.
  people(): LiveState[] {
    const seen = new Map<string, LiveState>();
    for (const s of this.awareness.getStates().values()) if ((s as LiveState).userId) seen.set((s as LiveState).userId, s as LiveState);
    return [...seen.values()];
  }

  leave() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.retry);
    this.socket.disconnect();
    this.awareness.destroy();
    this.doc.destroy();
  }

  private listen() {
    this.awareness.setLocalState({ userId: this.userId } satisfies LiveState);
    this.names().observe(() => this.onChange());
    this.awareness.on('change', () => this.onChange());
    this.doc.on('update', (update: Uint8Array, origin: unknown) => { if (origin !== REMOTE && this.status.kind === 'live') this.send('live:update', update); });
    this.awareness.on('update', ({ added, updated }: { added: number[]; updated: number[] }, origin: unknown) => {
      if (origin !== REMOTE && this.status.kind === 'live' && [...added, ...updated].includes(this.doc.clientID)) this.sendCursor();
    });
  }
  private sendCursor() { this.send('live:awareness', encodeAwarenessUpdate(this.awareness, [this.doc.clientID])); }
  private set(status: LiveStatus) { this.status = status; if (!this.ended) this.onChange(); }
  private later(work: () => void, ms: number) {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { if (!this.ended) work(); }, ms);
  }
  private end(reason: 'gone' | 'full') {
    this.set({ kind: 'closed', reason });
    this.socket.disconnect();
  }

  private join = () => {
    this.socket.emit('live:join', { roomId: this.roomId, epoch: this.epoch, stateVector: Y.encodeStateVector(this.doc) }, (r: Reply) => {
      if (this.ended) return;
      if (r.error === 'no_room') return this.end('gone');
      if (r.error) return this.later(this.join, 2000);
      const restarted = this.epoch !== null && this.epoch !== r.epoch;
      if (restarted) {
        // The server began a new copy from its saved files; see the note on epochs there.
        this.awareness.destroy();
        this.doc.destroy();
        this.doc = new Y.Doc();
        this.awareness = new Awareness(this.doc);
        this.listen();
      }
      this.epoch = r.epoch!;
      Y.applyUpdate(this.doc, bytes(r.update!), REMOTE);
      applyAwarenessUpdate(this.awareness, bytes(r.awareness!), REMOTE);
      this.set({ kind: 'live', restarted });
      const missing = Y.encodeStateAsUpdate(this.doc, bytes(r.stateVector!));
      if (missing.byteLength > 2) this.send('live:update', missing);
      this.sendCursor();
    });
  };

  private send(event: 'live:update' | 'live:awareness', update: Uint8Array) {
    this.socket.emit(event, { roomId: this.roomId, update }, (r: Reply) => {
      if (this.ended || !r.error) return;
      if (r.error === 'too_large') this.end('full');
      // Joining again sends whatever the server did not take.
      else if (event === 'live:update') this.later(this.join, r.error === 'too_fast' ? 1500 : 500);
    });
  }
}
