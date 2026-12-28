// The bell in the app, notifications on phones, and the history of a team.
import type { Push } from './push.ts';
import { orElse, type Tables } from './tables.ts';

export type Notice = { kind: 'review' | 'mention' | 'comment' | 'task' | 'team' | 'schedule'; body: string; link: string };
export interface Notices {
  tell(userIds: string[], notice: Notice): Promise<void>;
  log(teamId: string, actorId: string, action: string, detail?: string): Promise<void>;
}

const cut = (s: string) => (s.length > 290 ? `${s.slice(0, 289)}…` : s);
// Neither may stop what the person was doing, so problems are only written to the server's log.
export function createNotices(tables: Tables, push: Push | null): Notices {
  const quietly = (work: Promise<unknown>) => work.then(() => {}, (err) => console.warn(`[notices] ${(err as Error).message}`));
  return {
    async tell(userIds, { kind, body, link }) {
      await Promise.all([...new Set(userIds)].map((user_id) => quietly((async () => {
        await orElse(tables.add('notifications', { user_id, kind, body: cut(body), link }), null);
        await push?.send(user_id, { title: 'CodeVerity', body: cut(body), link });
      })())));
    },
    log: (team_id, actor_id, action, detail = '') => quietly(orElse(tables.add('team_log', { team_id, actor_id, action, detail: cut(detail) }), null)),
  };
}
