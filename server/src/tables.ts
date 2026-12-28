import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './errors.ts';

// The tables of db/004_everything.sql, db/005_community.sql and db/006_studio.sql. Nearly all of them are simple lists that belong to one
// person or one team, so they share these few actions instead of each having a store of its own.
// Who may do what is decided in the routes, which always name the owner in "where".

export type Value = string | number | boolean | null;
// A list means "one of these".
export type Where = Record<string, Value | string[] | { before: string } | { after: string }>;
export type Row = Record<string, unknown>;
type Options = { order?: string; newest?: boolean; limit?: number };

export interface Tables {
  rows<T = Row>(table: string, where: Where, options?: Options): Promise<T[]>;
  count(table: string, where: Where): Promise<number>;
  // With "on", a row that has the same values there is replaced (or, with keep, left as it is).
  add<T = Row>(table: string, row: Row, options?: { on?: string; keep?: boolean }): Promise<T | null>;
  change<T = Row>(table: string, where: Where, patch: Row): Promise<T[]>;
  remove(table: string, where: Where): Promise<number>;
  call<T>(name: string, args: Record<string, Value>): Promise<T>;
}

const MISSING = new Set(['42P01', '42703', '42883', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205']);
export const NOT_READY = 'needs_update';

export function tableError(what: string, error: { message: string; code?: string }): HttpError {
  if (MISSING.has(error.code ?? '')) return new HttpError(503, NOT_READY, 'This needs the newest database update. The owner of this server has to run db/006_studio.sql first, and the files with smaller numbers before it.');
  console.error(`[db] ${what}: ${error.message}`);
  if (error.code === '23505') return new HttpError(409, 'taken', 'That is already in use');
  if (error.code === '23503') return new HttpError(409, 'gone', 'What this belongs to does not exist any more');
  return new HttpError(502, 'db_error', 'The database could not do that. Please try again.');
}
// For extras that must not stop the main thing from working before the update has been run.
export const orElse = <T>(work: Promise<T>, fallback: T): Promise<T> => work.catch((err) => {
  if (err instanceof HttpError && err.code === NOT_READY) return fallback;
  throw err;
});

export function supabaseTables(db: SupabaseClient): Tables {
  // The filter methods are the same on every kind of query.
  const filter = <Q>(query: Q, where: Where): Q => {
    let q = query as unknown as Record<'eq' | 'is' | 'in' | 'lte' | 'gt', (c: string, v: unknown) => never>;
    for (const [column, v] of Object.entries(where)) {
      if (v === null) q = q.is(column, null);
      else if (Array.isArray(v)) q = q.in(column, v);
      else if (typeof v === 'object') q = 'before' in v ? q.lte(column, v.before) : q.gt(column, v.after);
      else q = q.eq(column, v);
    }
    return q as unknown as Q;
  };
  return {
    async rows<T>(table: string, where: Where, { order = 'created_at', newest = true, limit = 200 }: Options = {}) {
      const { data, error } = await filter(db.from(table).select('*'), where).order(order, { ascending: !newest }).limit(limit);
      if (error) throw tableError(`read ${table}`, error);
      return data as T[];
    },
    async count(table, where) {
      const { count, error } = await filter(db.from(table).select('*', { count: 'exact', head: true }), where);
      if (error) throw tableError(`count ${table}`, error);
      return count ?? 0;
    },
    async add<T>(table: string, row: Row, { on, keep }: { on?: string; keep?: boolean } = {}) {
      const query = on ? db.from(table).upsert(row, { onConflict: on, ignoreDuplicates: keep }) : db.from(table).insert(row);
      const { data, error } = await query.select('*');
      if (error) throw tableError(`add to ${table}`, error);
      return (data![0] as T) ?? null;
    },
    async change<T>(table: string, where: Where, patch: Row) {
      const { data, error } = await filter(db.from(table).update(patch), where).select('*');
      if (error) throw tableError(`change ${table}`, error);
      return data as T[];
    },
    async remove(table, where) {
      const { data, error } = await filter(db.from(table).delete(), where).select('*');
      if (error) throw tableError(`remove from ${table}`, error);
      return data!.length;
    },
    async call<T>(name: string, args: Record<string, Value>) {
      const { data, error } = await db.rpc(name, args);
      if (error) throw tableError(name, error);
      return data as T;
    },
  };
}

// The same on a plain Postgres connection. Used by the tests and by scripts/local.ts, with PGlite.
export type Query = (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }>;
export function pgTables(query: Query): Tables {
  const name = (s: string) => {
    if (!/^[a-z_]+$/.test(s)) throw new Error(`not a name: ${s}`);
    return `"${s}"`;
  };
  const run = async <T>(what: string, sql: string, values: unknown[]): Promise<T[]> => {
    try {
      const { rows } = await query(sql, values);
      // Dates come back as they do from Supabase: as text.
      return rows.map((r) => Object.fromEntries(Object.entries(r as Row).map(([k, v]) => [k, v instanceof Date ? (k.endsWith('_on') || k === 'day' ? v.toISOString().slice(0, 10) : v.toISOString()) : k === 'points' ? Number(v) : v]))) as T[];
    } catch (err) { throw tableError(what, err as { message: string; code?: string }); }
  };
  const conditions = (where: Where, values: unknown[]) => {
    const parts = Object.entries(where).map(([column, v]) => {
      if (v === null) return `${name(column)} is null`;
      if (Array.isArray(v)) { values.push(v); return `${name(column)}::text = any($${values.length})`; }
      if (typeof v === 'object') { values.push('before' in v ? v.before : v.after); return `${name(column)} ${'before' in v ? '<=' : '>'} $${values.length}`; }
      values.push(v);
      return `${name(column)} = $${values.length}`;
    });
    return parts.length ? ` where ${parts.join(' and ')}` : '';
  };
  const encode = (v: unknown) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
  return {
    rows<T>(table: string, where: Where, { order = 'created_at', newest = true, limit = 200 }: Options = {}) {
      const values: unknown[] = [];
      return run<T>(`read ${table}`, `select * from ${name(table)}${conditions(where, values)} order by ${name(order)} ${newest ? 'desc' : 'asc'} limit ${Number(limit)}`, values);
    },
    async count(table, where) {
      const values: unknown[] = [];
      return (await run<{ n: number }>(`count ${table}`, `select count(*)::int n from ${name(table)}${conditions(where, values)}`, values))[0].n;
    },
    async add<T>(table: string, row: Row, { on, keep }: { on?: string; keep?: boolean } = {}) {
      const keys = Object.keys(row);
      const clash = !on ? '' : ` on conflict (${on.split(',').map(name).join(', ')}) do ${keep ? 'nothing' : `update set ${keys.map((k) => `${name(k)} = excluded.${name(k)}`).join(', ')}`}`;
      const rows = await run<T>(`add to ${table}`, `insert into ${name(table)} (${keys.map(name).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})${clash} returning *`, keys.map((k) => encode(row[k])));
      return rows[0] ?? null;
    },
    change<T>(table: string, where: Where, patch: Row) {
      const values: unknown[] = Object.values(patch).map(encode);
      const set = Object.keys(patch).map((k, i) => `${name(k)} = $${i + 1}`).join(', ');
      return run<T>(`change ${table}`, `update ${name(table)} set ${set}${conditions(where, values)} returning *`, values);
    },
    async remove(table, where) {
      const values: unknown[] = [];
      return (await run(`remove from ${table}`, `delete from ${name(table)}${conditions(where, values)} returning *`, values)).length;
    },
    async call<T>(fn: string, args: Record<string, Value>) {
      const keys = Object.keys(args);
      const rows = await run<Row>(fn, `select * from ${name(fn)}(${keys.map((k, i) => `${name(k)} => $${i + 1}`).join(', ')})`, Object.values(args));
      // A function that gives one value, not a table, has one column named after itself.
      return (rows.length === 1 && Object.keys(rows[0]).length === 1 && fn in rows[0] ? rows[0][fn] : rows) as T;
    },
  };
}
