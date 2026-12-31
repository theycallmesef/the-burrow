import type { RecentSave } from '../../../../shared/wall-settings.ts';
import { boxGrew, wallBlockBoxes, WALL_BLOCK_IDS, type WallBlockId, type WallBox } from './blocks.ts';
import { dinnerBox, WALL_PLACES, type WallPlaceId } from './places.ts';

/**
 * The highlight ring (#134 and #135 for #46): what a saved wall setting lights,
 * where its rings stand, and when. The panel carries the recent saves; the home
 * board lights what each one changed, once, for LIT_MS on its own timer. The
 * numbers are the approved mockup's RINGS table (design/mockups/wall-ring.html).
 */

/** How long a thing stays lit after a save: six beats of the ring's pulse (wall-lit.css). */
export const LIT_MS = 15_000;

/** One thing a save lights, on a timer of its own: a place, one child's balance, or a whole block. */
export type LitTarget = 'dinner' | 'countdown' | 'note' | 'people' | `koin:${string}` | `block:${WallBlockId}`;

/** The home board as drawn: what a save may light on it. */
export type LitBoard = {
  /** The places it draws today. */
  places: readonly WallPlaceId[];
  /** Its shown blocks' boxes. */
  boxes: Partial<Record<WallBlockId, WallBox>>;
  /** The blocks that grew with the panel now held (`grownBlocks`). */
  grew: readonly WallBlockId[];
  /** The children whose balance is drawn. */
  koin: readonly string[];
  /** Whether any Today row has its faces drawn. */
  people: boolean;
};

/**
 * The blocks that grew between two hidden sets, wider or taller, by the boxes the board draws for its
 * places. Only a block newly hidden grows others: one shown again grows nothing. A block that was hidden
 * before is held to its everyday box.
 */
export function grownBlocks(before: readonly WallBlockId[], now: readonly WallBlockId[], places: readonly WallPlaceId[] = []): WallBlockId[] {
  if (now.every((id) => before.includes(id))) return [];
  const was = { ...wallBlockBoxes([], places), ...wallBlockBoxes(before, places) };
  const is = wallBlockBoxes(now, places);
  return WALL_BLOCK_IDS.filter((id) => is[id] && boxGrew(was[id]!, is[id]));
}

/** What a save lights on this board; nothing when the setting has no ring, or what it changed is not drawn. */
export function litTargets({ setting, child }: Pick<RecentSave, 'setting' | 'child'>, board: LitBoard): LitTarget[] {
  const block = (id: WallBlockId): LitTarget[] => (board.boxes[id] ? [`block:${id}`] : []);
  switch (setting) {
    case 'dinner': return board.places.includes('dinner') && board.boxes.today ? ['dinner'] : [];
    case 'countdowns': return board.places.includes('countdown') ? ['countdown'] : [];
    // The note is pinned on the stage, so it is there to light with the Photo hidden too.
    case 'note': return board.places.includes('note') ? ['note'] : [];
    case 'faces': return board.people ? ['people'] : [];
    // The child the save names, or every one when it names none.
    case 'coin': return board.koin.filter((id) => child === undefined || id === child).map((id): LitTarget => `koin:${id}`);
    // Adding events at the wall.
    case 'calendar': return block('today');
    // Blocks on the wall.
    case 'blocks': return board.grew.flatMap(block);
    default: return [];
  }
}

/** What a ring is drawn on (wall-lit.css): inside a cream block, on a balance's pill, or where a surface meets the ground. */
export type LitEdge = 'surface' | 'pill' | 'edge';

/** A ring: its box on the stage in CSS px, what it is drawn on, and the place or block it lights. */
export type LitRing = WallBox & { on: LitEdge; lights: WallPlaceId | WallBlockId };

type Out = { top: number; right: number; bottom: number; left: number };
const all = (px: number): Out => ({ top: px, right: px, bottom: px, left: px });

/** How far each ring's box stands outside what it lights, in px. */
const OUT = {
  // The top stands in, within the place's own padding, because a calendar notice ends where the place starts.
  dinner: { top: -7, right: 8, bottom: 4, left: 8 },
  countdown: { top: 2, right: 3, bottom: 2, left: 3 },
  // Inside the pill, so the ring lies on the pill's own gold line: two five-digit pills stand 5 to 7 px apart.
  koin: all(-3),
  people: all(2),
} as const satisfies Record<string, Out>;

function ringRound({ left, top, width, height }: WallBox, out: Out, on: LitEdge, lights: WallPlaceId): LitRing {
  return { left: left - out.left, top: top - out.top, width: width + out.left + out.right, height: height + out.top + out.bottom, on, lights };
}

/** A whole block's ring, on the block's own edge. */
function blockRing(id: WallBlockId, { boxes }: Pick<LitBoard, 'boxes'>): LitRing[] {
  const box = boxes[id];
  return box ? [{ ...box, on: 'edge', lights: id }] : [];
}

/** The dinner's ring. It keeps to Today's foot, wherever a grown Today puts it (wall-places.css). */
function dinnerRing({ places, boxes }: Pick<LitBoard, 'places' | 'boxes'>): LitRing[] {
  if (!places.includes('dinner') || !boxes.today) return [];
  return [ringRound(dinnerBox(boxes.today), OUT.dinner, 'surface', 'dinner')];
}

/** The note's ring, on the slip's own edge and tilted with it. */
function noteRing({ places }: Pick<LitBoard, 'places'>): LitRing[] {
  const { left, top, width, height, rotate } = WALL_PLACES.note;
  return places.includes('note') ? [{ left, top, width, height, rotate, on: 'edge', lights: 'note' }] : [];
}

/**
 * The rings round a lit thing, none once it has left the board. The dinner, the
 * note and the blocks have boxes of their own; the rest sit in a block's flow, so
 * `drawn` answers their boxes as the board drew them (WallLit.tsx).
 */
export function litRings(
  target: LitTarget,
  board: Pick<LitBoard, 'places' | 'boxes'>,
  drawn: (target: LitTarget) => readonly WallBox[],
): LitRing[] {
  if (target.startsWith('block:')) return blockRing(target.slice('block:'.length) as WallBlockId, board);
  if (target === 'dinner') return dinnerRing(board);
  if (target === 'note') return noteRing(board);
  const inFlow = drawn(target);
  if (target === 'countdown') return inFlow.map((box) => ringRound(box, OUT.countdown, 'surface', 'countdown'));
  if (target === 'people') return inFlow.map((box) => ringRound(box, OUT.people, 'surface', 'people'));
  return inFlow.map((box) => ringRound(box, OUT.koin, 'pill', 'koin'));
}

export type SaveLights = {
  /**
   * The recent saves of the panel now held. The first panel's only say what was
   * saved before the board was up. After that each save new to the board lights
   * the `targets` it has at that moment; one with none is skipped for good.
   */
  take: (saves: readonly RecentSave[], targets: (save: RecentSave) => readonly LitTarget[]) => void;
  /** Ends every light. */
  stop: () => void;
};

/** `changed` is handed what is lit, each with the audit id of the save that lit it, whenever that changes. */
export function createSaveLights(deps: {
  changed: (lit: ReadonlyMap<LitTarget, number>) => void;
  schedule: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
}): SaveLights {
  // The audit ids already met, lit or not; null until the first panel.
  let seen: Set<number> | null = null;
  const lit = new Map<LitTarget, number>();
  const timers = new Map<LitTarget, number>();
  /** Lights a target for LIT_MS, or starts its time again. */
  const light = (target: LitTarget, id: number) => {
    const running = timers.get(target);
    if (running !== undefined) deps.cancel(running);
    lit.set(target, id);
    timers.set(target, deps.schedule(() => {
      timers.delete(target);
      lit.delete(target);
      deps.changed(new Map(lit));
    }, LIT_MS));
  };
  return {
    take(saves, targets) {
      if (seen === null) {
        seen = new Set(saves.map(({ id }) => id));
        return;
      }
      const met = seen;
      const fresh = saves.filter(({ id }) => !met.has(id));
      for (const { id } of fresh) met.add(id);
      const lighting = fresh.flatMap((save) => targets(save).map((target) => ({ target, id: save.id })));
      for (const { target, id } of lighting) light(target, id);
      if (lighting.length) deps.changed(new Map(lit));
    },
    stop() {
      for (const id of timers.values()) deps.cancel(id);
      timers.clear();
      lit.clear();
    },
  };
}
