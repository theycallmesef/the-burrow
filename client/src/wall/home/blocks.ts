import type { CSSProperties } from 'react';
import type { WallPlaceId } from './places.ts';
import { BLOCK_PARTNER, type ContentBlock } from '../../../../shared/wall-blocks.ts';

/**
 * The home board's block boxes, from one source (#114 for #45): every number
 * that says where a block sits on the 1920 by 1080 stage lives here and only
 * here. The board sets each block's box from it as CSS custom properties
 * (`wallBlockStyle`), wall.css reads them, the Wall settings hub draws them, and
 * the Today budget and the Music chips are derived from their heights.
 *
 * test/wall-block-geometry.test.ts holds every box inside the stage, no two
 * blocks over each other, and the note clear of the photo.
 *
 * A leaf: it imports only types and the shared block rules (shared/wall-blocks.ts), so today.ts and music-live.ts may read it.
 */

/** A box on the 1920 by 1080 stage, in CSS px; `rotate` in degrees about its centre. */
export type WallBox = { left: number; top: number; width: number; height: number; rotate?: number };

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

/** Each block as the approved mockup draws it with no place on. */
const BASE: Readonly<Record<WallBlockId, WallBox>> = {
  header: { left: 44, top: 26, width: 1832, height: 104 },
  today: { left: 44, top: 152, width: 700, height: 400 },
  music: { left: 44, top: 580, width: 700, height: 260 },
  tasks: { left: 772, top: 152, width: 540, height: 688 },
  photo: { left: 1340, top: 152, width: 536, height: 380, rotate: 1.1 },
  verse: { left: 1340, top: 560, width: 536, height: 280 },
  dock: { left: 44, top: 868, width: 1832, height: 172 },
};

/** The photo while the note is pinned beside it (the mockup's narrow, taller tilt). */
const PHOTO_BESIDE_NOTE: WallBox = { left: 1584, top: 156, width: 292, height: 376, rotate: 1.6 };

/** The left column: Today over Music, from Today's top to Music's foot (the gap between them included). */
export const LEFT_COLUMN: Readonly<WallBox> = {
  left: BASE.today.left, top: BASE.today.top, width: BASE.today.width,
  height: BASE.music.top + BASE.music.height - BASE.today.top,
};

/**
 * Each shown block's box, given the blocks hidden (Blocks on the wall, #116 for
 * #45) and the places that are on. A hidden block has no box; its column partner
 * grows into the whole column (Music hidden: Today takes the left column; Today
 * hidden: Music does). The note narrows the photo.
 */
export function wallBlockBoxes(
  hidden: readonly WallBlockId[] = [],
  placesOn: readonly WallPlaceId[] = [],
): Partial<Record<WallBlockId, WallBox>> {
  const boxes: Partial<Record<WallBlockId, WallBox>> = {};
  for (const id of WALL_BLOCK_IDS) {
    if (hidden.includes(id)) continue;
    const partner = BLOCK_PARTNER[id as ContentBlock];
    // Only the left column grows yet (#117 brings the right column's boxes).
    const grown = (id === 'today' || id === 'music') && partner !== undefined && hidden.includes(partner);
    boxes[id] = grown ? { ...LEFT_COLUMN } : id === 'photo' && placesOn.includes('note') ? { ...PHOTO_BESIDE_NOTE } : { ...BASE[id] };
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
