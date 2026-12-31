import { WALL_ID } from '../../../../shared/wall-seen.ts';
import { randomKoinKey } from '../koin/koin-wall.ts';

/** Where a wall keeps its own id (#137). */
export const WALL_ID_KEY = 'burrow.wall.id';

let pageId: string | null = null;

/**
 * This wall's random id, sent with its panel reads so the house can tell a parent
 * the wall has their change. Kept in local storage; where that is refused, one id
 * lasts the life of the page.
 */
export function wallId(): string {
  if (pageId) return pageId;
  try {
    const kept = globalThis.localStorage?.getItem(WALL_ID_KEY);
    if (kept && WALL_ID.test(kept)) return (pageId = kept);
  } catch { /* storage refused: a new id below */ }
  pageId = randomKoinKey('wall');
  try { globalThis.localStorage?.setItem(WALL_ID_KEY, pageId); } catch { /* this page's memory holds it */ }
  return pageId;
}
