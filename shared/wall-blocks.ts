/**
 * Blocks on the wall (#116 for #45): which of the kitchen wall's content blocks a
 * parent may hide, and which hidden sets the wall can draw. The server's write
 * route and the setting page both read these rules, so the page never offers a
 * switch the route refuses.
 *
 * The Header and the Dock are the wall's frame and are never hideable. Tasks is
 * listed but locked: it has no column partner to grow into its space. Today and
 * Music share the left column, Photo and Verse the right (#117); a column never
 * empties, so one block in each side column may be hidden at once.
 */
import type { SkinKey } from './skin.ts';
import type { WallStatus } from './wall-settings.ts';

/** The content blocks, in the order the setting page lists them. */
export const CONTENT_BLOCKS = ['today', 'music', 'tasks', 'photo', 'verse'] as const;
export type ContentBlock = (typeof CONTENT_BLOCKS)[number];

/** The blocks a parent may hide; any other content block is refused. */
export const HIDEABLE: readonly ContentBlock[] = ['today', 'music', 'photo', 'verse'];

/** The block sharing a column: it grows into a hidden block's space. Tasks has none. */
export const BLOCK_PARTNER: Readonly<Partial<Record<ContentBlock, ContentBlock>>> = {
  today: 'music', music: 'today', photo: 'verse', verse: 'photo',
};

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

/** Why a switch cannot move, as a skin key, or null when it can. */
export function blockLock(id: ContentBlock, hidden: readonly ContentBlock[]): SkinKey | null {
  if (id === 'tasks') return 'wallBlocksLockTasks';
  const partner = BLOCK_PARTNER[id];
  return partner && hidden.includes(partner) ? 'wallBlocksLockColumn' : null;
}

/** The blocks the setting page offers a switch for: every one the wall can hide, and Tasks locked with its reason. */
export const SWITCHED_BLOCKS: readonly ContentBlock[] = CONTENT_BLOCKS.filter((id) => id === 'tasks' || HIDEABLE.includes(id));

/**
 * A hidden set as the route takes it: the ids, checked and put in the page's order,
 * or the reason it is refused. Header, Dock, Tasks, unknown ids, a block this wall
 * cannot hide yet, and both blocks of one column are each refused in words.
 */
export function checkHidden(raw: unknown): { hidden: ContentBlock[] } | { problem: string } {
  if (!Array.isArray(raw)) return { problem: 'hidden must be a list of blocks' };
  const ids = new Set<string>();
  for (const id of raw) {
    if (typeof id !== 'string') return { problem: 'each hidden block is a block id' };
    if (id === 'header' || id === 'dock') return { problem: `the ${id} is the wall's frame and always shows` };
    if (id === 'tasks') return { problem: 'the tasks block fills its own column and always shows' };
    if (!(CONTENT_BLOCKS as readonly string[]).includes(id)) return { problem: `${id} is not a block of the wall` };
    if (!HIDEABLE.includes(id as ContentBlock)) return { problem: `${id} cannot be hidden` };
    ids.add(id);
  }
  const hidden = CONTENT_BLOCKS.filter((id) => ids.has(id));
  for (const id of hidden) {
    const partner = BLOCK_PARTNER[id];
    if (partner && hidden.includes(partner)) return { problem: `${id} and ${partner} share a column: one block in each column stays` };
  }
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
 * keeps it lit. Photo cannot be hidden yet, so #117 settles which is true.
 */
export function hiddenHome(setting: { block: string; place?: string }, hidden: readonly ContentBlock[]): ContentBlock | null {
  if (setting.place === undefined) return null;
  return hidden.find((id) => id === setting.block) ?? null;
}
