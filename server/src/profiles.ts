import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './errors.ts';

export const EXPLAIN_LEVELS = ['beginner', 'intermediate', 'expert'] as const;
export const EXPLAIN_LANGUAGES = ['en', 'hi', 'bn', 'ta', 'te', 'mr'] as const;

export type Profile = {
  id: string;
  fullName: string;
  bio: string;
  role: 'user' | 'admin';
  explainLevel: (typeof EXPLAIN_LEVELS)[number];
  explainLanguage: (typeof EXPLAIN_LANGUAGES)[number];
  emailWhenDone: boolean;
  suspended: boolean;
  createdAt: string;
};

export type ProfilePatch = Partial<Pick<Profile, 'fullName' | 'bio' | 'explainLevel' | 'explainLanguage' | 'emailWhenDone'>>;

// The real store talks to Supabase; tests use the in-memory one.
export interface ProfileStore {
  get(id: string): Promise<Profile | null>;
  update(id: string, patch: ProfilePatch): Promise<Profile>;
}

type Row = {
  id: string;
  full_name: string;
  bio: string;
  role: Profile['role'];
  explain_level: Profile['explainLevel'];
  explain_language: Profile['explainLanguage'];
  email_when_done: boolean;
  suspended: boolean;
  created_at: string;
};

const COLUMNS = 'id, full_name, bio, role, explain_level, explain_language, email_when_done, suspended, created_at';

const fromRow = (r: Row): Profile => ({
  id: r.id,
  fullName: r.full_name,
  bio: r.bio,
  role: r.role,
  explainLevel: r.explain_level,
  explainLanguage: r.explain_language,
  emailWhenDone: r.email_when_done,
  suspended: r.suspended,
  createdAt: r.created_at,
});

function dbError(action: string, error: { message: string; code?: string }): HttpError {
  console.error(`[db] ${action}: ${error.message}`);
  if (error.code === '42703') console.error('[db] A column is missing. Run the newest file in db/ in the Supabase SQL Editor.');
  return new HttpError(502, 'db_error', `Could not ${action}`);
}

export function supabaseProfileStore(db: SupabaseClient): ProfileStore {
  return {
    async get(id) {
      const { data, error } = await db.from('profiles').select(COLUMNS).eq('id', id).maybeSingle();
      if (error) throw dbError('load the profile', error);
      return data ? fromRow(data as Row) : null;
    },
    async update(id, patch) {
      const values: Partial<Row> = {};
      if (patch.fullName !== undefined) values.full_name = patch.fullName;
      if (patch.bio !== undefined) values.bio = patch.bio;
      if (patch.explainLevel !== undefined) values.explain_level = patch.explainLevel;
      if (patch.explainLanguage !== undefined) values.explain_language = patch.explainLanguage;
      if (patch.emailWhenDone !== undefined) values.email_when_done = patch.emailWhenDone;
      const { data, error } = await db.from('profiles').update(values).eq('id', id).select(COLUMNS).maybeSingle();
      if (error) throw dbError('save the profile', error);
      if (!data) throw new HttpError(404, 'no_profile', 'This account has no profile');
      return fromRow(data as Row);
    },
  };
}

export function memoryProfileStore(seed: Profile[] = []): ProfileStore {
  const rows = new Map(seed.map((p) => [p.id, { ...p }]));
  return {
    async get(id) {
      const row = rows.get(id);
      return row ? { ...row } : null;
    },
    async update(id, patch) {
      const row = rows.get(id);
      if (!row) throw new HttpError(404, 'no_profile', 'This account has no profile');
      Object.assign(row, patch);
      return { ...row };
    },
  };
}
