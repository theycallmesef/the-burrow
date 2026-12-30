import type { DB } from './db.ts';
import type { Actor } from './auth.ts';
import { actorRef, actorVia } from './actor.ts';
import { now } from './lib/ids.ts';

/**
 * Every mutation leaves a row here (ISC-45). Reads do not — the log is for
 * answering "who changed this", and drowning that in page views defeats it.
 */
export function audit(
  db: DB,
  actor: Actor,
  action: string,
  target: string | null,
  meta?: Record<string, unknown>,
): void {
  db.query(
    'INSERT INTO audit_log (at, actor, action, target, meta, via) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(now(), actorRef(actor), action, target, meta ? JSON.stringify(meta) : null, actorVia(actor));
}

/** The newest audit row's id, 0 when the log is empty. Every mutation writes one, so it is half of the stamp (`stamp.ts`). */
export function newestAuditId(db: DB): number {
  return db.query<{ id: number | null }, []>('SELECT MAX(id) AS id FROM audit_log').get()?.id ?? 0;
}

/**
 * The wall actor, the agent `panel`. Not every write made at the wall is audited as it: one behind a PIN
 * (tasks, calendar) is audited as that person, one spoken to Pat as her token, and a few as `anon`.
 */
const WALL_ACTOR_REF = 'agent:panel';

type AwayRow = { id: number; action: string; child: string | null };

/**
 * The rows since `since` (an ISO instant) not written by the wall actor, oldest first; `child` is the person a row
 * says it is `for`, when it names one. A row whose `result` is not ok changed nothing (a take she could not afford,
 * an ask already answered), so it is left out.
 */
export function auditAwayFromWall(db: DB, since: string): AwayRow[] {
  return db
    .query<AwayRow, [string, string]>("SELECT id, action, json_extract(meta, '$.for') AS child FROM audit_log WHERE at >= ? AND actor <> ? AND COALESCE(json_extract(meta, '$.result'), 'ok') = 'ok' ORDER BY id")
    .all(since, WALL_ACTOR_REF);
}

export type AuditRow = {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  meta: string | null;
  via: string | null;
};

export function recentAudit(db: DB, limit = 100): AuditRow[] {
  return db
    .query<AuditRow, [number]>('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?')
    .all(limit);
}
