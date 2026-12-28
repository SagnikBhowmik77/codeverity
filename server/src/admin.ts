import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './errors.ts';

export type AdminStats = {
  people: number; newPeople: number; activePeople: number; suspended: number;
  reviews: number; reviewStatus: Record<string, number>;
  aiStatus: Record<string, number>; aiProblems: Record<string, number>; // the last 30 days
  languages: Record<string, number>;
  teams: number; classes: number; databaseBytes: number;
  days: { day: string; reviews: number }[];
};
export type AdminPerson = { id: string; fullName: string; email: string; role: 'user' | 'admin'; suspended: boolean; createdAt: string; lastSeen: string | null; reviews: number };
export type PersonChange = { suspended: boolean } | { role: AdminPerson['role'] };

export interface AdminStore {
  stats(): Promise<AdminStats>;
  people(wanted: string, size: number, skip: number): Promise<{ people: AdminPerson[]; total: number }>;
  // False when there is no such person.
  change(id: string, change: PersonChange): Promise<boolean>;
}

export function supabaseAdminStore(db: SupabaseClient): AdminStore {
  const fail = (action: string, error: { message: string }): never => {
    console.error(`[db] ${action}: ${error.message}`);
    throw new HttpError(502, 'db_error', `Could not ${action}`);
  };
  return {
    async stats() {
      const { data, error } = await db.rpc('admin_stats');
      if (error) fail('load the figures', error);
      return data as AdminStats;
    },
    async people(wanted, size, skip) {
      const { data, error } = await db.rpc('admin_people', { wanted, page_size: size, skip });
      if (error) fail('load the people', error);
      const rows = data as { id: string; full_name: string; email: string | null; role: AdminPerson['role']; suspended: boolean; created_at: string; last_seen: string | null; reviews: number; total: number }[];
      return {
        total: rows[0]?.total ?? 0,
        people: rows.map((r) => ({ id: r.id, fullName: r.full_name, email: r.email ?? '', role: r.role, suspended: r.suspended, createdAt: r.created_at, lastSeen: r.last_seen, reviews: r.reviews })),
      };
    },
    async change(id, change) {
      const { data, error } = await db.from('profiles').update(change).eq('id', id).select('id');
      if (error) fail('change the account', error);
      return data!.length > 0;
    },
  };
}
