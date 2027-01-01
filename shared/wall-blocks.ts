/**
 * Blocks on the wall (#116 for #45, a whole column #284 for #119): which of the kitchen
 * wall's content blocks a parent may hide, and which hidden sets the wall can draw. The
 * server's write route and the setting page both read these rules, so the page never
 * offers a switch the route refuses.
 *
 * The Header and the Dock are the wall's frame and are never hideable. The content blocks
 * stand in three columns; a column is hidden when all its blocks are, and at most one
 * column is hidden at a time. "Column" is a word for code only: no screen says it.
 */
import type { SkinKey } from './skin.ts';
import type { WallStatus } from './wall-settings.ts';

/** The content blocks, in the order the setting page lists them. */
export const CONTENT_BLOCKS = ['today', 'music', 'tasks', 'photo', 'verse'] as const;
export type ContentBlock = (typeof CONTENT_BLOCKS)[number];

/** The wall's columns, left to right, and the blocks in each. */
const COLUMNS = { left: ['today', 'music'], middle: ['tasks'], right: ['photo', 'verse'] } as const satisfies Record<string, readonly ContentBlock[]>;
export type WallColumn = keyof typeof COLUMNS;

/** The columns the wall has a layout for without them. Tasks' only, until #285 draws the side columns' and this goes. */
const CAN_HIDE: readonly WallColumn[] = ['middle'];

/** The block sharing a column: it grows into a hidden block's space. Tasks has none. */
export const BLOCK_PARTNER: Readonly<Partial<Record<ContentBlock, ContentBlock>>> = {
  today: 'music', music: 'today', photo: 'verse', verse: 'photo',
};

/** The columns with every block hidden. */
export function hiddenColumns(hidden: readonly string[]): WallColumn[] {
  return (Object.keys(COLUMNS) as WallColumn[]).filter((column) => COLUMNS[column].every((id) => hidden.includes(id)));
}

/** Each content block's name, a skin key (the hub's group words, so a look renames it once). */
export const BLOCK_NAME_KEYS: Readonly<Record<ContentBlock, SkinKey>> = {
  today: 'wallGroupToday', music: 'wallGroupMusic', tasks: 'tasks', photo: 'wallBlockPhoto', verse: 'wallGroupVerse',
};

/** Under its switch, why a block that is not set up has nothing to show, and the two ways out (#120). Tasks never hints. */
export const BLOCK_SETUP_KEYS: Readonly<Partial<Record<ContentBlock, SkinKey>>> = {
  today: 'wallBlocksSetUpToday', music: 'wallBlocksSetUpMusic', photo: 'wallBlocksSetUpPhoto', verse: 'wallBlocksSetUpVerse',
};

/** What the parents' route answers, reading or saving: the hidden set, the showing blocks that are not set up (#120), and the status line. */
export type WallBlocksAnswer = { hidden: ContentBlock[]; notSetUp: ContentBlock[]; status: WallStatus };

/** Why a block cannot be switched off beside the ones hidden, as a skin key, or null when it can. A hidden block can always come back. */
export function blockLock(id: ContentBlock, hidden: readonly ContentBlock[]): SkinKey | null {
  if (hidden.includes(id)) return null;
  const columns = hiddenColumns([...hidden, id]);
  if (columns.length > 1) return 'wallBlocksLockSecond';
  return columns.every((column) => CAN_HIDE.includes(column)) ? null : 'wallBlocksLockPartner';
}

/**
 * A hidden set as the route takes it: the ids, checked and put in the page's order,
 * or the reason it is refused. Header, Dock, unknown ids, a second hidden column and a
 * column the wall cannot hide yet are each refused in words.
 */
export function checkHidden(raw: unknown): { hidden: ContentBlock[] } | { problem: string } {
  if (!Array.isArray(raw)) return { problem: 'hidden must be a list of blocks' };
  const ids = new Set<string>();
  for (const id of raw) {
    if (typeof id !== 'string') return { problem: 'each hidden block is a block id' };
    if (id === 'header' || id === 'dock') return { problem: `the ${id} is the wall's frame and always shows` };
    if (!(CONTENT_BLOCKS as readonly string[]).includes(id)) return { problem: `${id} is not a block of the wall` };
    ids.add(id);
  }
  const hidden = CONTENT_BLOCKS.filter((id) => ids.has(id));
  const columns = hiddenColumns(hidden);
  if (columns.length > 1) return { problem: `${columns.map((column) => COLUMNS[column].join(' and ')).join(', and ')} cannot all be hidden: one column hidden at a time` };
  const undrawn = columns.find((column) => !CAN_HIDE.includes(column));
  if (undrawn) return { problem: `${COLUMNS[undrawn].join(' and ')} cannot both be hidden yet: one of the two stays` };
  return { hidden };
}

/**
 * The hidden block a wall setting's place sits in (#118), or null while its
 * place is on the wall. A setting with a place in a hidden block (the faces and
 * the dinner in Today, the coin and the countdowns in Tasks) changes nothing the
 * wall shows until the block is back, so the hub says so; the setting still opens
 * and saves. A setting with no place (adding events at the wall) keeps its status:
 * its door still works with its block hidden.
 *
 * The rule is the ticket's: the setting's own block is hidden and it has a place.
 * So the note (declared in the photo block) would warn with Photo hidden, as the
 * ticket asks; but the note is pinned on the stage, the board keeps it
 * (`wallPlacesBesideHidden` drops a place by its box's block), and the hub drawing
 * keeps it lit.
 */
export function hiddenHome(setting: { block: string; place?: string }, hidden: readonly ContentBlock[]): ContentBlock | null {
  if (setting.place === undefined) return null;
  return hidden.find((id) => id === setting.block) ?? null;
}
