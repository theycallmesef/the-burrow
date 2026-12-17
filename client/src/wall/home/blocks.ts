/**
 * The home board's block boxes, defined once (#45).
 *
 * `WALL_BLOCKS` is each block's box on the 1920 by 1080 stage with every block
 * showing and no place on. `wallBlockBoxes` answers each block's box for the
 * blocks a parent has hidden and the places that are on: the stage sets them as
 * CSS custom properties (`wallBlockStyle`), wall.css reads those, and the Wall
 * settings drawings read the same answer, so the stylesheet and the drawings
 * cannot drift apart. test/wall-blocks-geometry.test.ts holds every variant to
 * the stage and to each other.
 *
 * This file imports nothing from the board, so the Today and Music budgets can
 * be derived from it without an import cycle.
 */
import { WALL_COLUMNS } from '../../../../shared/wall-blocks.ts';

/** A box on the 1920 by 1080 stage, in CSS px; `rotate` in degrees about its centre. */
export type WallBox = { left: number; top: number; width: number; height: number; rotate?: number };

/** The blocks with every block showing (the approved home mockup's boxes). */
export const WALL_BLOCKS = {
  header: { left: 44, top: 26, width: 1832, height: 104 },
  today: { left: 44, top: 152, width: 700, height: 400 },
  music: { left: 44, top: 580, width: 700, height: 260 },
  tasks: { left: 772, top: 152, width: 540, height: 688 },
  photo: { left: 1340, top: 152, width: 536, height: 380, rotate: 1.1 },
  verse: { left: 1340, top: 560, width: 536, height: 280 },
  dock: { left: 44, top: 868, width: 1832, height: 172 },
} as const satisfies Record<string, WallBox>;

export type WallBlockId = keyof typeof WALL_BLOCKS;
export const WALL_BLOCK_IDS = Object.keys(WALL_BLOCKS) as WallBlockId[];

/** The photo block while the note is pinned beside it (the mockup's narrow, taller tilt). */
export const PHOTO_BESIDE_NOTE: WallBox = { left: 1584, top: 156, width: 292, height: 376, rotate: 1.6 };

/** A column's whole box: both its blocks' boxes and the gap between them, unturned. */
export function columnBox(a: WallBox, b: WallBox): WallBox {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(a.left + a.width, b.left + b.width) - left,
    height: Math.max(a.top + a.height, b.top + b.height) - top,
  };
}

/**
 * Each block's box for these hidden blocks and the places that are on; null for a
 * hidden block (the board does not mount it). A hidden block's column partner
 * takes the column's whole box. The note, while on, stays pinned on the stage
 * beside the right column: the photo narrows beside it as it always has, and
 * grows down to the column's foot when Verse is hidden; Verse, grown up into a
 * hidden photo's space, narrows beside the note the same way.
 */
export function wallBlockBoxes(hidden: readonly string[] = [], places: readonly string[] = []): Record<WallBlockId, WallBox | null> {
  const boxes: Record<WallBlockId, WallBox | null> = { ...WALL_BLOCKS };
  for (const [a, b] of WALL_COLUMNS) {
    const whole = columnBox(WALL_BLOCKS[a], WALL_BLOCKS[b]);
    if (hidden.includes(a)) boxes[b] = { ...whole, ...rotationOf(b) };
    if (hidden.includes(b)) boxes[a] = { ...whole, ...rotationOf(a) };
    if (hidden.includes(a)) boxes[a] = null;
    if (hidden.includes(b)) boxes[b] = null;
  }
  if (places.includes('note')) {
    const right = columnBox(WALL_BLOCKS.photo, WALL_BLOCKS.verse);
    const foot = right.top + right.height;
    if (boxes.photo) {
      boxes.photo = hidden.includes('verse')
        ? { ...PHOTO_BESIDE_NOTE, height: foot - PHOTO_BESIDE_NOTE.top }
        : PHOTO_BESIDE_NOTE;
    } else if (boxes.verse) {
      // The mirror of the photo's beside-note box, from the column's top to its foot, unturned.
      boxes.verse = { left: PHOTO_BESIDE_NOTE.left, top: right.top, width: PHOTO_BESIDE_NOTE.width, height: right.height };
    }
  }
  return boxes;
}

function rotationOf(id: WallBlockId): Pick<WallBox, 'rotate'> {
  const box: WallBox = WALL_BLOCKS[id];
  return box.rotate ? { rotate: box.rotate } : {};
}

/** The CSS custom properties the stage sets for these boxes: `--wall-<id>-left` and its kin, for wall.css to read. */
export function wallBlockStyle(boxes: Readonly<Record<string, WallBox | null>>): Record<string, string> {
  const style: Record<string, string> = {};
  for (const [id, box] of Object.entries(boxes)) {
    if (!box) continue;
    style[`--wall-${id}-left`] = `${box.left}px`;
    style[`--wall-${id}-top`] = `${box.top}px`;
    style[`--wall-${id}-width`] = `${box.width}px`;
    style[`--wall-${id}-height`] = `${box.height}px`;
    style[`--wall-${id}-rotate`] = `${box.rotate ?? 0}deg`;
  }
  return style;
}

/** The Today block's padding (26 px above and below) and its label (26 px): what its rows cannot use. */
export const TODAY_CHROME_PX = 2 * 26 + 26;

/** The Today block's room for rows in a box this tall. */
export function todayBudgetFor(height: number): number {
  return height - TODAY_CHROME_PX;
}

/** One more row of the Music block's chips: a 52 px chip and its 12 px gap. */
export const MUSIC_CHIP_ROW_PX = 52 + 12;
/** The list chips beside More and Rooms in the Music block's one row of chips. */
export const MUSIC_CHIPS_FIRST_ROW = 2;
/** The list chips in each further row a taller Music block makes room for. */
export const MUSIC_CHIPS_PER_ROW = 3;
/** The most further rows of chips: the rest of a grown block is the player's. */
export const MUSIC_CHIP_ROWS_MAX = 3;

/** How many list chips the Music block shows in a box this tall: one row in its own box, more rows as it grows. */
export function musicChipsFor(height: number): number {
  const extra = Math.max(0, Math.min(MUSIC_CHIP_ROWS_MAX, Math.floor((height - WALL_BLOCKS.music.height) / MUSIC_CHIP_ROW_PX)));
  return MUSIC_CHIPS_FIRST_ROW + extra * MUSIC_CHIPS_PER_ROW;
}
