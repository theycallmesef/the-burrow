import { MAP_PLAN } from '../../../server/modules/map/plan.ts';

/**
 * Where a room's printed name goes on the portal's Map, in plan canvas units. A name that fits its room on
 * one line stays exactly where the plan puts it. A longer one wraps inside the room's own walls and moves up or
 * down to the clearest spot, a little smaller if only that keeps it clear. A name too long for that is cut with
 * an ellipsis.
 */
export type Point = { x: number; y: number };
/** Something already drawn that a wrapped name should stay clear of: its centre and size. */
export type Drawn = Point & { w: number; h: number };
/** `scale` is the type's size against the stylesheet's. */
export type RoomNameSpot = { lines: string[]; y: number; scale: number };

export const ROOM_NAME_LINE_EM = 1.1;
/** Kept clear between a name and its room's walls. */
export const ROOM_NAME_CLEAR = 6;
const MAX_LINES = 4;
/** A wrapped name's type, the stylesheet's first. */
const SCALES = [1, .85] as const;
/** How far apart the spots a wrapped name tries are. */
const STEP = 4;

/** The room's outline, or none for a room the plan does not draw. */
export const roomOutline = (id: string): readonly Point[] =>
  MAP_PLAN.rooms[id as keyof typeof MAP_PLAN.rooms]?.polygon ?? [];

/** Half the widest line centred on `at` that stays inside the outline; 0 when `at` is outside it. */
function halfWidthAt(outline: readonly Point[], at: Point): number {
  let left = -Infinity, right = Infinity, crossingsLeft = 0;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    if ((a.y > at.y) === (b.y > at.y)) return;
    const x = a.x + (b.x - a.x) * (at.y - a.y) / (b.y - a.y);
    if (x <= at.x) { crossingsLeft++; left = Math.max(left, x); } else right = Math.min(right, x);
  });
  return crossingsLeft % 2 ? Math.max(0, Math.min(at.x - left, right - at.x) - ROOM_NAME_CLEAR) : 0;
}

/** The longest start of `line` that fits with an ellipsis after it. */
function cut(line: string, width: number, measure: (line: string) => number): string {
  const letters = [...line];
  while (letters.length > 1 && measure(`${letters.join('').trimEnd()}…`) > width) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}

/** `text` broken at its spaces into at most `most` lines, each no wider than `width`. */
export function wrapName(text: string, width: number, most: number, measure: (line: string) => number): string[] {
  const lines: string[] = [];
  let rest = text.split(/\s+/).filter(Boolean);
  while (rest.length) {
    if (lines.length === most - 1) {
      const last = rest.join(' ');
      return [...lines, measure(last) <= width ? last : cut(last, width, measure)];
    }
    let count = 1;
    while (count < rest.length && measure(rest.slice(0, count + 1).join(' ')) <= width) count++;
    const line = rest.slice(0, count).join(' ');
    // One word wider than the room: nothing after it could be read as its next line.
    if (measure(line) > width) return [...lines, cut(line, width, measure)];
    lines.push(line);
    rest = rest.slice(count);
  }
  return lines;
}

const overlap = (a: Drawn, b: Drawn) =>
  Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2))
  * Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2));

export function placeRoomName({ text, at, outline, size, measure, drawn }: {
  text: string;
  /** Where the plan centres the name. */
  at: Point;
  outline: readonly Point[];
  /** The type's size. */
  size: number;
  measure: (line: string) => number;
  drawn: readonly Drawn[];
}): RoomNameSpot {
  const half = halfWidthAt(outline, at);
  if (half === 0 || measure(text) <= half * 2) return { lines: [text], y: at.y, scale: 1 };

  const top = Math.min(...outline.map((p) => p.y)) + ROOM_NAME_CLEAR;
  const bottom = Math.max(...outline.map((p) => p.y)) - ROOM_NAME_CLEAR;
  const reach = Math.floor((bottom - top) / STEP);
  let best: (RoomNameSpot & { over: number; whole: boolean }) | null = null;
  for (const scale of SCALES) {
    const wide = (line: string) => measure(line) * scale;
    const tall = size * scale * ROOM_NAME_LINE_EM;
    const most = Math.max(1, Math.min(MAX_LINES, Math.floor((bottom - top) / tall)));
    const lines = wrapName(text, half * 2, most, wide);
    const whole = !lines.at(-1)!.endsWith('…') || text.endsWith('…');
    // A whole name beats a cut one; between equals, the clearer spot wins.
    if (!best || (whole && !best.whole)) best = { lines, y: at.y, scale, over: Infinity, whole };
    else if (best.whole && !whole) continue;
    // Nearest first, so of two equally clear spots the one closer to the plan's wins.
    for (let i = 0; i <= reach * 2; i++) {
      const y = at.y + Math.ceil(i / 2) * STEP * (i % 2 ? 1 : -1);
      const boxes = lines.map((line, n) => ({ x: at.x, y: y + (n - (lines.length - 1) / 2) * tall, w: wide(line), h: tall }));
      if (boxes[0]!.y - tall / 2 < top || boxes.at(-1)!.y + tall / 2 > bottom) continue;
      if (boxes.some((box) => halfWidthAt(outline, box) * 2 < box.w)) continue;
      const over = boxes.reduce((sum, box) => sum + drawn.reduce((part, item) => part + overlap(box, item), 0), 0);
      if (over < best.over) best = { lines, y, scale, over, whole };
    }
    if (best.over === 0 && best.whole) break;
  }
  const { lines, y, scale } = best!;
  return { lines, y, scale };
}
