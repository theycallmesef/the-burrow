/**
 * Blocks on the wall (#116 for #45): the house's own wall setting, not a module's.
 *
 * A parent hides a content block from the kitchen wall's home board; its column
 * partner grows into the space (client/src/wall/home/blocks.ts). The set lives in
 * the core table `wall_hidden_blocks`, one row per hidden block. The rules for a
 * set the wall can draw are shared with the setting page (shared/wall-blocks.ts).
 *
 * It is a core wall setting: listed by the same summary route as module settings,
 * seen by parents only (never by a keeper scope), and carried by the core export
 * (`wall.md`) and restore.
 */
import type { DB } from './db.ts';
import type { BurrowModule, ExportFile } from './module.ts';
import { readSkin } from './seed.ts';
import { say, WHOLE_WALL, type WallStatus } from '../shared/wall-settings.ts';
import { BLOCK_NAME_KEYS, checkHidden, CONTENT_BLOCKS, type ContentBlock, type WallBlocksAnswer } from '../shared/wall-blocks.ts';
import type { SkinKey } from '../shared/skin.ts';
import type { IconRole } from '../shared/icon-roles.ts';

/** The hidden blocks, in the page's order; empty while every block shows. */
export function hiddenBlocks(db: DB): ContentBlock[] {
  const rows = new Set(db.query<{ block: string }, []>('SELECT block FROM wall_hidden_blocks').all().map((row) => row.block));
  return CONTENT_BLOCKS.filter((id) => rows.has(id));
}

/** Replaces the whole set with a checked one. */
export function setHiddenBlocks(db: DB, hidden: readonly ContentBlock[]): void {
  db.transaction(() => {
    db.query('DELETE FROM wall_hidden_blocks').run();
    for (const id of hidden) db.query('INSERT INTO wall_hidden_blocks (block) VALUES (?)').run(id);
  })();
}

/** The showing blocks whose own module says their source is not set up (#120), in the page's order. Asked fresh each time; nothing is stored. */
export function blocksNotSetUp(db: DB, mods: readonly BurrowModule[], hidden: readonly ContentBlock[], now: Date): ContentBlock[] {
  const showing = CONTENT_BLOCKS.filter((id) => !hidden.includes(id));
  const checks = mods.flatMap(({ wallBlockSetUp }) => wallBlockSetUp ?? []);
  return showing.filter((id) => checks.some(({ block, check }) => block === id && !check({ db, now })));
}

/** What the parents' route answers: one reading of the house, so the page's hints and the status line agree. */
export function blocksAnswer(db: DB, mods: readonly BurrowModule[], now: Date): WallBlocksAnswer {
  const hidden = hiddenBlocks(db);
  const notSetUp = blocksNotSetUp(db, mods, hidden, now);
  const status = hiddenStatus(hidden);
  const skin = readSkin();
  const clauses = notSetUp.map((id) => ({ key: 'wallStatusBlocksNotSetUp' as const, values: { block: skin[BLOCK_NAME_KEYS[id]] } }));
  // Calm, whatever is not set up: Home's keeper row keeps to what matters.
  return { hidden, notSetUp, status: clauses.length ? { ...status, clauses } : status };
}

/** The status line's first words: "All showing", "Music hidden", "Music and Verse hidden", in the look's words. */
function hiddenStatus(hidden: readonly ContentBlock[]): WallStatus {
  const skin = readSkin();
  const name = (id: ContentBlock) => skin[BLOCK_NAME_KEYS[id]];
  if (hidden.length === 0) return say('wallStatusBlocksAll');
  if (hidden.length === 1) return say('wallStatusBlocksOne', { a: name(hidden[0]!) });
  return say('wallStatusBlocksTwo', { a: name(hidden[0]!), b: name(hidden[1]!) });
}

/**
 * A wall setting that belongs to the house, not a module: the same shape as a
 * module's (`WallSetting`), but seen by parents only, so it names no keeper scope.
 */
export type CoreWallSetting = {
  id: string;
  label: SkinKey;
  icon: IconRole;
  block: string;
  place?: string;
  /** Seen by parents only, never by a keeper scope. */
  parentsOnly: true;
  /** The audit actions that save it, as a module setting's `saves` (module.ts); each is one server/app.ts audits. */
  saves?: readonly string[];
  /** As a module setting's, and handed the registered modules: a core setting may ask them. */
  summary: (ctx: { db: DB; now: Date; mods: readonly BurrowModule[] }) => WallStatus;
};

export const CORE_WALL_SETTINGS: readonly CoreWallSetting[] = [
  { id: 'blocks', label: 'wallLabelBlocks', icon: 'menu', block: WHOLE_WALL, parentsOnly: true, saves: ['wall.blocks'], summary: ({ db, now, mods }) => blocksAnswer(db, mods, now).status },
];

/** The export's `wall.md`: the hidden blocks, one bullet, in plain words. */
export const WALL_EXPORT_PATH = 'wall.md';

export function exportWall(db: DB): ExportFile {
  const hidden = hiddenBlocks(db);
  return {
    path: WALL_EXPORT_PATH,
    content: '# The kitchen wall\n\nBlocks a parent hid from the wall. The header and the doors always show.\n\n'
      + `- hidden: ${hidden.length ? hidden.join(', ') : 'none'}\n`,
  };
}

/** Reads `wall.md` back. An export from before #116 has none, and every block shows. A set the wall cannot draw is refused. */
export function restoreWall(db: DB, md: string | null): void {
  if (md === null) return;
  const line = md.match(/^- hidden: (.*)$/m)?.[1]?.trim();
  if (line === undefined) throw new Error(`${WALL_EXPORT_PATH}: no "- hidden:" line`);
  const checked = checkHidden(line === 'none' ? [] : line.split(',').map((id) => id.trim()));
  if ('problem' in checked) throw new Error(`${WALL_EXPORT_PATH}: ${checked.problem}`);
  setHiddenBlocks(db, checked.hidden);
}
