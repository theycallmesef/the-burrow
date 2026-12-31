import { newestAuditId } from './audit.ts';
import type { DB } from './db.ts';

/**
 * THE STAMP (#132, #266): the house's change mark, which a screen compares to
 * know when to read again. It joins the newest audit row's id, which every
 * mutation moves, with an in-memory counter that a background sync moves when
 * it changed what a screen shows (a sync writes no audit row). The counter starts from the
 * time the database was opened, so a restart moves the stamp and every screen
 * reads once. Nothing is stored. The value is opaque to
 * a screen, which only asks whether it differs; the server alone orders two (`stampReached`, #137).
 */
const counters = new WeakMap<DB, number>();
let lastStart = 0;

/** Start the counter for a newly opened house; two starts in one millisecond still differ. */
export function startStamp(db: DB): number {
  lastStart = Math.max(Date.now(), lastStart + 1);
  counters.set(db, lastStart);
  return lastStart;
}

/** The counter now; a database not opened by `createApp` starts its own on first use. */
const counterOf = (db: DB): number => counters.get(db) ?? startStamp(db);

/** A background sync changed what a screen shows: its rows, or a feed's health. Call it after the commit, so a screen that reads at once finds the new data. */
export function syncChanged(db: DB): void {
  counters.set(db, counterOf(db) + 1);
}

/** The stamp now. */
export function houseStamp(db: DB): string {
  return `${newestAuditId(db)}.${counterOf(db)}`;
}

const STAMP = /^(\d{1,15})\.(\d{1,15})$/;

/** Is this a stamp `houseStamp` could have made? */
export const isStamp = (value: string): boolean => STAMP.test(value);

/** Is `stamp` at or after `mark`? Both halves only grow, so it is when neither half is behind. Only the server compares stamps for order. */
export function stampReached(stamp: string, mark: string): boolean {
  const [, audits, count] = STAMP.exec(stamp) ?? [];
  const [, markAudits, markCount] = STAMP.exec(mark) ?? [];
  return Number(audits) >= Number(markAudits) && Number(count) >= Number(markCount);
}
