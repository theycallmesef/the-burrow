import { wallBlockBox, type WallBox } from './blocks.ts';
import { TASKS_WITH_KOIN, WALL_PLACES } from './places.ts';

/**
 * How the Tasks block lays its rings out (#285; approved mockup design/mockups/wall-blocks.html). A box as wide as
 * the everyday one keeps wall.css's own rule: three across, four from ten lists. A wider one (a side column hidden)
 * uses two rows while they hold everyone, so the balances stay, and three rows of small rings past that. In a box
 * that steps around the pinned note, a row passes over the columns the step cuts.
 */

/** The block's padding at each side: with the balances (wall-places.css), and without (wall.css `.wall-block`). */
const SIDE_PX = { koin: 22, plain: 32 } as const;
/** The narrowest a child's column may be: her balance's place; in three small rows, the everyday block's four across. */
const COLUMN_PX = { usual: WALL_PLACES.koin.width, small: 119 } as const;
/** Where the first row starts under the block's top, and the pitch of the rows (a row and the gap under it), at their fullest: the rows with the balances (TASKS_WITH_KOIN), and wall.css's small ones. */
const { padTop, label, girlsTop, rowGap, ring, ribbon, ribbonOverlap, nameGap, name, koinGap } = TASKS_WITH_KOIN;
const ROW_PX = {
  usual: { top: Math.ceil(padTop + label + girlsTop), pitch: Math.ceil(ring + ribbon - ribbonOverlap + nameGap + name + koinGap + WALL_PLACES.koin.height + rowGap) },
  small: { top: 64, pitch: 179 },
} as const;

/** Each list's row and column, from 1, in the lists' order. */
export type TasksGrid = { cols: number; cells: readonly (readonly [row: number, col: number])[] };
export type TasksLayout = {
  /** The block's `data-rows`: 3 and 4 draw the small rings. */
  rows: number;
  /** Whether the balances have their place. */
  koin: boolean;
  /** Where each list goes in a widened box; null where wall.css's own rule stands. */
  grid: TasksGrid | null;
};

/** `count` lists over `cols` columns in at most `rows` rows, passing over the step; null when they do not fit. */
function lay(count: number, box: WallBox, side: number, cols: number, rows: number, { top, pitch }: { top: number; pitch: number }): TasksGrid | null {
  const { step } = box, width = (box.width - 2 * side) / cols;
  const cells: [number, number][] = [];
  for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols && cells.length < count; col += 1) {
    const left = box.left + side + col * width;
    const cut = step && box.top + top + row * pitch < step.top + step.height && left < step.left + step.width && left + width > step.left;
    if (!cut) cells.push([row + 1, col + 1]);
  }
  return cells.length === count ? { cols, cells } : null;
}

/** The first number of columns, from `least` to `most`, that holds every list. */
function firstFit(least: number, most: number, at: (cols: number) => TasksGrid | null): TasksGrid | null {
  for (let cols = least; cols <= most; cols += 1) {
    const grid = at(cols);
    if (grid) return grid;
  }
  return null;
}

/** The layout for this many lists in the block's box; `earns` is whether any balance would be drawn. */
export function tasksLayout(count: number, box: WallBox = wallBlockBox('tasks'), earns = false): TasksLayout {
  if (count > 0 && box.width > wallBlockBox('tasks').width) {
    const side = earns ? SIDE_PX.koin : SIDE_PX.plain;
    const most = Math.floor((box.width - 2 * side) / COLUMN_PX.usual);
    // Around the note the columns are as narrow as they may be, so the step cuts as little as it can.
    const least = box.step ? most : Math.min(most, Math.max(3, Math.ceil(count / 2)));
    const usual = firstFit(least, most, (cols) => lay(count, box, side, cols, TASKS_WITH_KOIN.rows, ROW_PX.usual));
    if (usual) return { rows: usual.cells.at(-1)![0], koin: earns, grid: usual };
    const small = firstFit(4, Math.floor((box.width - 2 * SIDE_PX.plain) / COLUMN_PX.small), (cols) => lay(count, box, SIDE_PX.plain, cols, 3, ROW_PX.small));
    if (small) return { rows: 3, koin: false, grid: small };
  }
  const rows = Math.max(1, Math.ceil(count / 3));
  return { rows, koin: earns && rows <= TASKS_WITH_KOIN.rows, grid: null };
}
