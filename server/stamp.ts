import { newestAuditId } from './audit.ts';
import type { DB } from './db.ts';

/**
 * THE STAMP (#132, #266): the house's change mark, which a screen compares to
 * know when to read again. It joins the newest audit row's id, which every
 * mutation moves, with an in-memory counter that a background sync moves when
 * it changed rows (a sync writes no audit row). The counter starts from the
 * time the database was opened, so a restart moves the stamp and every screen
 * reads once. Nothing is stored. The value is opaque: compare it, never read it.
 */
const counters = new WeakMap<DB, number>();
let lastStart = 0;

/** Start the counter for a newly opened house; two starts in one millisecond still differ. */
export function startStamp(db: DB): void {
  lastStart = Math.max(Date.now(), lastStart + 1);
  counters.set(db, lastStart);
}

/** A background sync changed rows. Call it after the commit, so a screen that reads at once finds the new data. */
export function syncChanged(db: DB): void {
  if (!counters.has(db)) startStamp(db);
  counters.set(db, counters.get(db)! + 1);
}

/** The stamp now. */
export function stampOf(db: DB): string {
  if (!counters.has(db)) startStamp(db);
  return `${newestAuditId(db)}.${counters.get(db)!}`;
}
