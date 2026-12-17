/**
 * Blocks on the wall (#45): which of the home board's content blocks a parent may
 * take off the kitchen wall, and which sets of hidden blocks are allowed.
 *
 * The server holds the hidden set (one row per block in `wall_hidden_blocks`) and
 * refuses a set this file calls a problem; the wall and the portal read the same
 * rules, so a hand-made request cannot leave a column empty.
 *
 * The Header and the Dock are the wall's frame and are never listed. Tasks is
 * listed but locked: it fills its own column, so it has no partner to grow into
 * its space. Today and Music share the left column, Photo and Verse the right;
 * at most one block of each column may be hidden, and the other grows into the
 * column's whole box.
 */

/** The content blocks, in the wall's reading order: left column, middle, right column. */
export const HIDEABLE_BLOCKS = ['today', 'music', 'tasks', 'photo', 'verse'] as const;
export type HideableBlock = (typeof HIDEABLE_BLOCKS)[number];

/** The blocks no switch is offered for: the wall's frame. */
export const FRAME_BLOCKS = ['header', 'dock'] as const;

/** The columns of two: hiding one block of a pair grows the other into the column. */
export const WALL_COLUMNS: readonly (readonly [HideableBlock, HideableBlock])[] = [['today', 'music'], ['photo', 'verse']];

/** Blocks listed with a switch that never moves: they fill a column of their own. */
export const LOCKED_BLOCKS: readonly HideableBlock[] = ['tasks'];

/** The block that shares a column with this one, or null for a block alone in its column. */
export function columnPartner(block: string): HideableBlock | null {
  for (const [a, b] of WALL_COLUMNS) {
    if (block === a) return b;
    if (block === b) return a;
  }
  return null;
}

/** Why a hidden set is refused, or null when the wall can draw it. */
export type HiddenProblem = 'unknown' | 'frame' | 'locked' | 'column';

export function hiddenProblem(hidden: readonly string[]): HiddenProblem | null {
  for (const id of hidden) {
    if ((FRAME_BLOCKS as readonly string[]).includes(id)) return 'frame';
    if (!(HIDEABLE_BLOCKS as readonly string[]).includes(id)) return 'unknown';
    if ((LOCKED_BLOCKS as readonly string[]).includes(id)) return 'locked';
  }
  for (const [a, b] of WALL_COLUMNS) if (hidden.includes(a) && hidden.includes(b)) return 'column';
  return null;
}

/** A hidden set in the wall's order with no repeats; the one shape the server stores and answers. */
export function orderHidden(hidden: readonly string[]): HideableBlock[] {
  return HIDEABLE_BLOCKS.filter((id) => hidden.includes(id));
}

/**
 * Why this block's switch cannot be moved with these blocks hidden, or null when it can:
 * a locked block fills its own column; a block whose partner is hidden is the column's last.
 */
export function lockReason(block: HideableBlock, hidden: readonly string[]): 'ownColumn' | 'lastInColumn' | null {
  if (LOCKED_BLOCKS.includes(block)) return 'ownColumn';
  const partner = columnPartner(block);
  return partner && hidden.includes(partner) && !hidden.includes(block) ? 'lastInColumn' : null;
}

/** Every hidden set the wall can draw: all showing, then each block alone, then one from each side column. */
export function validHiddenSets(): HideableBlock[][] {
  const singles = WALL_COLUMNS.flat().map((id) => [id]);
  const [left = [], right = []] = WALL_COLUMNS;
  const pairs = left.flatMap((a) => right.map((b) => [a, b]));
  return [[], ...singles, ...pairs].map(orderHidden);
}
