import type { DB } from './db.ts';
import { stampReached } from './stamp.ts';
import { WALL_ID, type WallSeen } from '../shared/wall-seen.ts';

/**
 * WHICH WALL HAS WHICH STAMP (#137): each wall's newest panel read, by the id
 * the wall sends. In memory only, never audited and never stored: an audit row
 * would move the stamp, and every screen would read again because one did. A
 * restart forgets the walls, and they read again within seconds.
 */
type Read = { stamp: string; at: number };
const houses = new WeakMap<DB, Map<string, Read>>();

/** A wall that has not read the panel for this long is not awake. A quiet wall reads every 3 minutes (PANEL_BACKSTOP_MS), so this is longer. */
export const WALL_AWAKE_MS = 4 * 60_000;
/** The most walls kept; past it the one that read longest ago goes, so made-up ids cannot fill the memory. */
export const WALLS_KEPT = 32;

/** A wall was answered the panel, built no earlier than `stamp`. The caller has checked it asked from a wall address. */
export function noteWallRead(db: DB, wall: string | null, stamp: string, at: number = Date.now()): void {
  if (!wall || !WALL_ID.test(wall)) return;
  const walls = houses.get(db) ?? new Map<string, Read>();
  houses.set(db, walls);
  const before = walls.get(wall);
  // Two reads of one wall can finish out of order; the wall keeps the newer panel, so its note does too.
  const newest = before && stampReached(before.stamp, stamp) ? before.stamp : stamp;
  // Taken out first, so the map stays in the order the walls last read.
  walls.delete(wall);
  walls.set(wall, { stamp: newest, at });
  if (walls.size > WALLS_KEPT) walls.delete(walls.keys().next().value!);
}

/** Whether any wall has read a panel at or after `stamp`, and if none has, whether one is awake to. */
export function wallSeen(db: DB, stamp: string, now: number = Date.now()): WallSeen {
  const reads = [...(houses.get(db)?.values() ?? [])];
  if (reads.some((read) => stampReached(read.stamp, stamp))) return 'on';
  return reads.some((read) => now - read.at <= WALL_AWAKE_MS) ? 'waiting' : 'asleep';
}
