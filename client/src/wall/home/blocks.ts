import type { CSSProperties } from 'react';
import type { WallPlaceId } from './places.ts';
import { BLOCK_PARTNER, columnOf, hiddenColumns, type ContentBlock, type WallColumn } from '../../../../shared/wall-blocks.ts';

/**
 * The home board's block boxes, from one source (#114 for #45): every number
 * that says where a block sits on the 1920 by 1080 stage lives here and only
 * here. The board sets each block's box from it as CSS custom properties
 * (`wallBlockStyle`), wall.css reads them, the Wall settings hub draws them, and
 * the Today budget and the Music chips are derived from their heights.
 *
 * test/wall-block-geometry.test.ts holds every box inside the stage, no two
 * blocks over each other, and the note clear of the photo and the verse, for
 * every hidden set the wall can draw.
 *
 * A leaf: it imports only types and the shared block rules (shared/wall-blocks.ts), so today.ts and music-live.ts may read it.
 */

/** A box on the 1920 by 1080 stage, in CSS px; `rotate` in degrees about its centre; `step` the part cut out of its top edge, on the stage too. */
export type WallBox = { left: number; top: number; width: number; height: number; rotate?: number; step?: WallStep };
export type WallStep = { left: number; top: number; width: number; height: number };

export const WALL_BLOCK_IDS = ['header', 'today', 'music', 'tasks', 'photo', 'verse', 'dock'] as const;
export type WallBlockId = (typeof WALL_BLOCK_IDS)[number];

/** A block's padding above and below (wall.css `.wall-block`). */
export const WALL_BLOCK_PAD_PX = 26;
/** A block's label line (wall.css `.wall-label`: 21 px at line-height 1.25, rounded). */
export const WALL_LABEL_PX = 26;

/** The room inside a block this tall: its height less its padding above and below and its label. */
export function wallBlockContentHeight(height: number): number {
  return height - 2 * WALL_BLOCK_PAD_PX - WALL_LABEL_PX;
}

/** Each block with no place on. */
const BASE: Readonly<Record<WallBlockId, WallBox>> = {
  header: { left: 44, top: 26, width: 1832, height: 104 },
  today: { left: 44, top: 152, width: 700, height: 400 },
  music: { left: 44, top: 580, width: 700, height: 260 },
  tasks: { left: 772, top: 152, width: 540, height: 688 },
  photo: { left: 1340, top: 152, width: 536, height: 380, rotate: 1.1 },
  verse: { left: 1340, top: 560, width: 536, height: 280 },
  dock: { left: 44, top: 868, width: 1832, height: 172 },
};

/** The photo while the note is pinned beside it (narrower, and tilted a little more). */
const PHOTO_BESIDE_NOTE: WallBox = { left: 1584, top: 156, width: 292, height: 376, rotate: 1.6 };

/** The left column: Today over Music, from Today's top to Music's foot (the gap between them included). */
export const LEFT_COLUMN: Readonly<WallBox> = {
  left: BASE.today.left, top: BASE.today.top, width: BASE.today.width,
  height: BASE.music.top + BASE.music.height - BASE.today.top,
};

/** The right column: Photo over Verse, from the photo's top to the verse's foot (the gap between them included). */
export const RIGHT_COLUMN: Readonly<WallBox> = {
  left: BASE.verse.left, top: BASE.photo.top, width: BASE.verse.width,
  height: BASE.verse.top + BASE.verse.height - BASE.photo.top,
};

/**
 * The right column's grown boxes (#117; approved mockup design/mockups/wall-blocks.html).
 * Verse hidden: the photo takes the column, its tilt eased from 1.1 to 0.8 degrees so the
 * tall frame stays clear of Tasks and the Dock; with the note on, the beside-note photo runs
 * down to the column's foot (1.6 degrees at that height would touch the note's corner).
 * Photo hidden: Verse takes the column; with the note on, it mirrors the beside-note photo,
 * the column's full height and untilted, so the note never covers the verse.
 */
const GROWN_TILT = 0.8;
export const RIGHT_GROWN: Readonly<{ photo: WallBox; photoBesideNote: WallBox; verseBesideNote: WallBox }> = {
  photo: { ...RIGHT_COLUMN, rotate: GROWN_TILT },
  photoBesideNote: { ...PHOTO_BESIDE_NOTE, height: RIGHT_COLUMN.top + RIGHT_COLUMN.height - PHOTO_BESIDE_NOTE.top, rotate: GROWN_TILT },
  verseBesideNote: { left: PHOTO_BESIDE_NOTE.left, top: RIGHT_COLUMN.top, width: PHOTO_BESIDE_NOTE.width, height: RIGHT_COLUMN.height },
};

/**
 * A whole column hidden (#284, #285; approved mockup design/mockups/wall-blocks.html, #283): how far each column
 * left runs across, by the column hidden. Tops and heights never change. Beside the pinned note a Photo has no room
 * to widen, so then the right column stays as it is and the one beside it takes all the freed width.
 */
type Across = Pick<WallBox, 'left' | 'width'>;
type Widened = Partial<Record<WallColumn, Across>>;
export const COLUMN_HIDDEN = {
  left: { wide: { middle: { left: 44, width: 902 }, right: { left: 974, width: 902 } }, besidePhotoAndNote: { middle: { left: 44, width: 1268 } } },
  middle: { wide: { left: { left: 44, width: 1020 }, right: { left: 1092, width: 784 } }, besidePhotoAndNote: { left: { left: 44, width: 1268 } } },
  // With the right column hidden there is no Photo to stand beside.
  right: { wide: { left: { left: 44, width: 832 }, middle: { left: 904, width: 972 } }, besidePhotoAndNote: {} },
} as const satisfies Record<WallColumn, { wide: Widened; besidePhotoAndNote: Widened }>;
/** A widened photo's tilt, at either height: a wide frame at 1.1 degrees would touch the header's rule and Verse. */
const WIDE_TILT = 0.8;
/** What a block that widens under the pinned note leaves clear for it: 16 px round the tilted note. */
export const NOTE_STEP: Readonly<WallStep> = { left: 1320, top: 152, width: 272, height: 321 };

/** A shown block's box across the row with the column `gone` hidden. `photo` is whether the Photo shows. */
function besideHidden(gone: WallColumn, id: WallBlockId, box: WallBox, note: boolean, photo: boolean): WallBox {
  const column = columnOf(id);
  const widened: Widened = COLUMN_HIDDEN[gone][note && photo ? 'besidePhotoAndNote' : 'wide'];
  const across = column && widened[column];
  if (!across) return box;
  const wide = { ...box, ...across };
  if (id === 'photo') return { ...wide, rotate: WIDE_TILT };
  // The block that now runs under the pinned note: Tasks, or a Verse alone in its column.
  const underNote = wide.left < NOTE_STEP.left + NOTE_STEP.width && wide.left + wide.width > NOTE_STEP.left;
  return note && underNote ? { ...wide, step: NOTE_STEP } : wide;
}

/** One shown block's box, given whether its column partner is hidden and whether the note is pinned. */
function boxOf(id: WallBlockId, partnerHidden: boolean, note: boolean): WallBox {
  if (id === 'today' || id === 'music') return partnerHidden ? LEFT_COLUMN : BASE[id];
  if (id === 'photo') {
    if (partnerHidden) return note ? RIGHT_GROWN.photoBesideNote : RIGHT_GROWN.photo;
    return note ? PHOTO_BESIDE_NOTE : BASE.photo;
  }
  if (id === 'verse' && partnerHidden) return note ? RIGHT_GROWN.verseBesideNote : RIGHT_COLUMN;
  return BASE[id];
}

/**
 * Each shown block's box, given the blocks hidden (Blocks on the wall, #116 and
 * #117 for #45) and the places that are on. A hidden block has no box; its column
 * partner grows into the whole column (Music hidden: Today takes the left column;
 * Today hidden: Music does; Verse hidden: the photo takes the right column; Photo
 * hidden: Verse does). The note narrows the photo, and a grown Verse beside it.
 * With a whole column hidden (Tasks #284, a side column #285) the columns left widen to
 * fill the row, and the block that runs under the note steps around it: a Verse alone in
 * its column, or Tasks with the right column hidden.
 */
export function wallBlockBoxes(
  hidden: readonly WallBlockId[] = [],
  placesOn: readonly WallPlaceId[] = [],
): Partial<Record<WallBlockId, WallBox>> {
  const boxes: Partial<Record<WallBlockId, WallBox>> = {};
  const note = placesOn.includes('note');
  const [gone] = hiddenColumns(hidden);
  for (const id of WALL_BLOCK_IDS) {
    if (hidden.includes(id)) continue;
    const partner = BLOCK_PARTNER[id as ContentBlock];
    const box = boxOf(id, partner !== undefined && hidden.includes(partner), note);
    boxes[id] = { ...(gone ? besideHidden(gone, id, box, note, !hidden.includes('photo')) : box) };
  }
  return boxes;
}

/** One block's box with nothing hidden: for the budgets that size a block's contents from its box. */
export function wallBlockBox(id: WallBlockId, placesOn: readonly WallPlaceId[] = []): WallBox {
  return wallBlockBoxes([], placesOn)[id]!;
}

/** The custom properties the board sets for wall.css: `--wall-<block>-left`, `-top`, `-width`, `-height`, `-rotate`. */
export function wallBlockStyle(boxes: Partial<Record<WallBlockId, WallBox>>): CSSProperties {
  const style: Record<string, string> = {};
  for (const [id, box] of Object.entries(boxes)) {
    if (!box) continue;
    style[`--wall-${id}-left`] = `${box.left}px`;
    style[`--wall-${id}-top`] = `${box.top}px`;
    style[`--wall-${id}-width`] = `${box.width}px`;
    style[`--wall-${id}-height`] = `${box.height}px`;
    style[`--wall-${id}-rotate`] = `${box.rotate ?? 0}deg`;
  }
  return style as CSSProperties;
}

/** Whether a box runs further across or down than it did. */
export const boxGrew = (before: WallBox, now: WallBox): boolean => now.width > before.width || now.height > before.height;

/** A stepped box's outline as an svg path in the box's own px, `inset` px inside its edge (outside when negative), its corners rounded by `radius`. */
export function stepPath(box: WallBox & { step: WallStep }, inset: number, radius: number): string {
  const { step, width, height } = box;
  const left = step.left - box.left, right = left + step.width, foot = step.top + step.height - box.top, d = inset;
  const corners: [number, number][] = [
    [d, d], [left - d, d], [left - d, foot + d], [right + d, foot + d], [right + d, d], [width - d, d], [width - d, height - d], [d, height - d],
  ];
  /** The point `radius` px from a corner toward its neighbour. */
  const toward = ([x, y]: [number, number], [u, v]: [number, number]) => {
    const far = Math.hypot(u - x, v - y);
    return `${x + ((u - x) * radius) / far} ${y + ((v - y) * radius) / far}`;
  };
  return `${corners.map((at, i) => `${i ? 'L' : 'M'}${toward(at, corners.at(i - 1)!)}Q${at.join(' ')} ${toward(at, corners[(i + 1) % corners.length]!)}`).join('')}Z`;
}
