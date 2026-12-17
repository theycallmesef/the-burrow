/**
 * Blocks on the wall (#45): the house's core wall setting, not a module's.
 *
 * The hidden set lives in `wall_hidden_blocks`, one row per hidden block, and is
 * written only by `saveHiddenBlocks` (the parents' write route). The rules for a
 * set the wall can draw are shared/wall-blocks.ts's. The panel carries the set as
 * its top-level `hidden`; the Wall settings summary lists the setting to parents
 * only (never by a keeper scope) and reports every module setting whose block is
 * hidden as not on the wall.
 */
import type { DB } from './db.ts';
import { readSkin } from './seed.ts';
import { badRequest } from './lib/http.ts';
import { hiddenProblem, orderHidden, BLOCK_NAME_KEYS, type HiddenProblem, type HideableBlock } from '../shared/wall-blocks.ts';
import { say, WHOLE_WALL, type WallStatus } from '../shared/wall-settings.ts';
import type { SkinKey } from '../shared/skin.ts';

/** The blocks a parent has hidden, in the wall's order; empty when every block shows. */
export function hiddenBlocks(db: DB): HideableBlock[] {
  const rows = db.query<{ block: string }, []>('SELECT block FROM wall_hidden_blocks').all();
  return orderHidden(rows.map((row) => row.block));
}

const REFUSALS: Readonly<Record<HiddenProblem, string>> = {
  unknown: 'hidden names a block the wall does not have',
  frame: 'the header and the dock always show',
  locked: 'tasks fills its own column and always shows',
  column: 'one block in each column stays on the wall',
};

/** A `{ hidden }` object's set in the wall's order, or why it is refused; the one check the route and the restore share. */
function checkHidden(value: unknown): { hidden: HideableBlock[] } | { refusal: string } {
  const hidden = (value as { hidden?: unknown } | null)?.hidden;
  if (!Array.isArray(hidden) || hidden.some((id) => typeof id !== 'string')) return { refusal: 'hidden must be a list of block ids' };
  const problem = hiddenProblem(hidden as string[]);
  return problem ? { refusal: REFUSALS[problem] } : { hidden: orderHidden(hidden as string[]) };
}

/** Read a request's hidden set: a list of block ids the wall can draw, or a refusal naming why. */
export function parseHidden(body: unknown): HideableBlock[] {
  const checked = checkHidden(body);
  if ('refusal' in checked) throw badRequest(checked.refusal);
  return checked.hidden;
}

/** Replace the hidden set. The caller has checked it (parseHidden) and audits the save. */
export function saveHiddenBlocks(db: DB, hidden: readonly HideableBlock[]): void {
  db.transaction(() => {
    db.query('DELETE FROM wall_hidden_blocks').run();
    for (const block of hidden) db.query('INSERT INTO wall_hidden_blocks (block) VALUES (?)').run(block);
  })();
}

/** A block's name in the house's words, for a status line. */
export function blockName(block: string): string {
  const key = BLOCK_NAME_KEYS[block as HideableBlock];
  return key ? readSkin()[key] : block;
}

/** The setting's own status: all showing, one block hidden, or two. */
export function blocksStatus(hidden: readonly string[]): WallStatus {
  const [first, second] = hidden;
  if (!first) return say('wallStatusBlocksAll');
  if (!second) return say('wallStatusBlocksOne', { block: blockName(first) });
  return say('wallStatusBlocksTwo', { block: blockName(first), other: blockName(second) });
}

/** What a module setting in a hidden block says in place of its own status. */
export function notOnTheWall(block: string): WallStatus {
  return say('wallStatusNotOnWall', { block: blockName(block) }, 'warning');
}

/** A core wall setting: the house's, shown to parents only. Its id is its page's address, /wall-settings/<id>. */
export type CoreWallSetting = {
  id: string;
  label: SkinKey;
  icon: string;
  block: string;
  summary: (ctx: { db: DB; now: Date }) => WallStatus;
};

export const BLOCKS_SETTING: CoreWallSetting = {
  id: 'blocks', label: 'wallLabelBlocks', icon: 'tv', block: WHOLE_WALL,
  summary: ({ db }) => blocksStatus(hiddenBlocks(db)),
};

/**
 * The core wall settings the summary lists. Blocks on the wall joins this list once its
 * page is on the portal (client/src/screens/wall-settings/sections.ts): until then the hub
 * would link a row to an unknown address.
 */
export const CORE_WALL_SETTINGS: readonly CoreWallSetting[] = [];

/** The export's file for the core wall settings: the hidden blocks, as machine state. */
export const WALL_EXPORT_FILE = 'wall.json';

export function exportWall(db: DB): string {
  return JSON.stringify({ hidden: hiddenBlocks(db) }, null, 2) + '\n';
}

/** Restore the hidden blocks from an export's wall.json; an export from before #45 has none and every block shows. */
export function restoreWall(db: DB, text: string | null): void {
  if (text === null) return;
  const checked = checkHidden(JSON.parse(text));
  if ('refusal' in checked) throw new Error(`${WALL_EXPORT_FILE}: ${checked.refusal}`);
  saveHiddenBlocks(db, checked.hidden);
}
