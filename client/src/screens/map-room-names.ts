import { MAP_PLAN } from '../../../server/modules/map/plan.ts';

/**
 * Where a room's printed name goes on the portal's Map, in plan canvas units. A name that fits its room on
 * one line stays exactly where the plan puts it. A longer one wraps inside the room's own walls and moves up or
 * down to the clearest spot, a little smaller if only that keeps it clear. A name too long for its room, or one
 * that only a shorter start keeps clear of what is drawn there, is cut with an ellipsis.
 */
export type Point = { x: number; y: number };
/** Something already drawn that a wrapped name should stay clear of: its centre and size. */
export type Drawn = Point & { w: number; h: number };
/** `scale` is the type's size against the stylesheet's. */
/** A room's own outline, and those of the other rooms on its floor. */
type Walls = { outline: readonly Point[]; others: readonly (readonly Point[])[] };
export type RoomNameSpot = { lines: string[]; y: number; scale: number };

export const ROOM_NAME_LINE_EM = 1.1;
/** The capitals' own height in a line of that, and how far their middle sits above the line's. */
const INK_LINES = .65;
const INK_RISE_LINES = .09;
/** The share of a name's letters that may touch something: a candle's tip under a line hides no letter. */
const TOUCH = .05;
/** Kept clear between a name and its room's walls. */
export const ROOM_NAME_CLEAR = 6;
const MAX_LINES = 4;
/** A wrapped name's type, the stylesheet's first. */
const SCALES = [1, .85] as const;
/** How far apart the spots a wrapped name tries are. */
const STEP = 4;

/** A temperature chip with the gap around it, by map-batch.css's own clamps: its type is 1vw, 10 to 13 px, its gap
 *  .6vw, 2 to 6 px. The rest is its padding, border and shadow, and three letters of the widest face. */
export function mapChipPx(viewport: number): { w: number; h: number } {
  const type = Math.min(13, Math.max(10, viewport * .01));
  const gap = Math.min(6, Math.max(2, viewport * .006));
  return { w: type * 2.6 + 13 + gap, h: type + 7 + gap };
}

/** The room's outline, or none for a room the plan does not draw. */
export const roomOutline = (id: string): readonly Point[] =>
  MAP_PLAN.rooms[id as keyof typeof MAP_PLAN.rooms]?.polygon ?? [];

/** Half the widest line centred on `at` that stays inside the outline and clear of every other wall; 0 when `at`
 *  is outside it. Rooms may overlap on the plan, so another room's wall can stand inside this one. */
function halfWidthAt({ outline, others }: Walls, at: Point): number {
  const own = crossings(outline, at.y);
  if (own.filter((x) => x <= at.x).length % 2 === 0) return 0;
  const gaps = [...own, ...others.flatMap((other) => crossings(other, at.y))].map((x) => Math.abs(x - at.x));
  return Math.max(0, Math.min(...gaps) - ROOM_NAME_CLEAR);
}

/** Where an outline's walls cross the height `y`. */
function crossings(outline: readonly Point[], y: number): number[] {
  return outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return (a.y > y) === (b.y > y) ? [] : [a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y)];
  });
}

/** Whether a line's box, with its clear space, stays off every wall. */
const clearOfWalls = (walls: Walls, box: Drawn) =>
  [-1, 0, 1].every((edge) => halfWidthAt(walls, { x: box.x, y: box.y + edge * (box.h / 2 + ROOM_NAME_CLEAR) }) * 2 >= box.w);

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

/** The boxes of `lines` centred on `at`, each `tall` high. */
const lineBoxes = (lines: readonly string[], at: Point, tall: number, wide: (line: string) => number): Drawn[] =>
  lines.map((line, n) => ({ x: at.x, y: at.y + (n - (lines.length - 1) / 2) * tall, w: wide(line), h: tall }));

/** How much of what is drawn the boxes cover. */
const covered = (boxes: readonly Drawn[], drawn: readonly Drawn[]) =>
  boxes.reduce((sum, box) => sum + drawn.reduce((part, item) => part + overlap(box, item), 0), 0);

/** The part of a line's box its letters print in. */
const ink = (line: Drawn): Drawn => ({ ...line, y: line.y - line.h * INK_RISE_LINES, h: line.h * INK_LINES });

/** Whether every letter can be read past what is drawn. */
function readable(lines: readonly Drawn[], drawn: readonly Drawn[]): boolean {
  const letters = lines.map(ink);
  return covered(letters, drawn) <= TOUCH * letters.reduce((sum, { w, h }) => sum + w * h, 0);
}

/** The height, nearest the plan's of the equally clear ones, where the lines cover least of what is drawn. */
function clearestHeight(boxesAt: (y: number) => Drawn[], from: number, reach: number, walls: Walls, drawn: readonly Drawn[]) {
  let best = { y: from, over: Infinity };
  for (let i = 0; i <= reach * 2; i++) {
    const y = from + Math.ceil(i / 2) * STEP * (i % 2 ? 1 : -1);
    const boxes = boxesAt(y);
    if (!boxes.every((box) => clearOfWalls(walls, box))) continue;
    const over = covered(boxes, drawn);
    if (over < best.over) best = { y, over };
  }
  return best;
}

export function placeRoomName({ text, at, outline, others = [], size, measure, drawn }: {
  text: string;
  /** Where the plan centres the name. */
  at: Point;
  /** The type's size. */
  size: number;
  measure: (line: string) => number;
  drawn: readonly Drawn[];
} & Pick<Walls, 'outline'> & Partial<Walls>): RoomNameSpot {
  const walls = { outline, others };
  const half = halfWidthAt(walls, at);
  if (half === 0 || measure(text) <= half * 2) return { lines: [text], y: at.y, scale: 1 };

  const ys = outline.map((p) => p.y);
  const height = Math.max(...ys) - Math.min(...ys) - ROOM_NAME_CLEAR * 2;
  /** The name in at most `most` lines at this scale, at its clearest height. */
  const spotFor = (scale: number, most: number) => {
    const wide = (line: string) => measure(line) * scale;
    const tall = size * scale * ROOM_NAME_LINE_EM;
    const lines = wrapName(text, half * 2, Math.max(1, Math.min(most, Math.floor(height / tall))), wide);
    const whole = !lines.at(-1)!.endsWith('…') || text.endsWith('…');
    const boxesAt = (y: number) => lineBoxes(lines, { x: at.x, y }, tall, wide);
    const { y, over } = clearestHeight(boxesAt, at.y, Math.floor(height / STEP), walls, drawn);
    return { lines, scale, whole, y, over, clear: over < Infinity && readable(boxesAt(y), drawn) };
  };
  const answer = ({ lines, y, scale }: RoomNameSpot): RoomNameSpot => ({ lines, y, scale });

  const full = SCALES.map((scale) => spotFor(scale, MAX_LINES));
  const whole = full.filter((spot) => spot.whole);
  const best = (whole.length ? whole : full).reduce((a, b) => (b.over < a.over ? b : a));
  if (best.clear) return answer(best);
  // Every way to print it hides some letters: a shorter start that hides none reads better.
  for (let most = best.lines.length - 1; most > 0; most--) {
    const shorter = SCALES.map((scale) => spotFor(scale, most)).find((spot) => spot.clear);
    if (shorter) return answer(shorter);
  }
  return answer(best);
}
