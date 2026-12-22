import type { WallSave } from '../../../../shared/wall-settings.ts';
import { wallBlockBox, type WallBlockId, type WallBox } from './blocks.ts';
import { WALL_PLACES, type WallPlaceId } from './places.ts';

/**
 * The highlight ring (#134 for #46): which place a saved wall setting lights,
 * where its ring stands, and when. The panel carries the recent saves; the home
 * board lights each one once for LIT_MS on its own timer. The numbers are the
 * approved mockup's RINGS table (design/mockups/wall-ring.html).
 */

/** How long a place stays lit after a save: six beats of the ring's pulse (wall-lit.css). */
export const LIT_MS = 15_000;

/** The place each wall setting lights, by setting id; a setting not named here lights nothing. */
const LIT_PLACES: ReadonlyMap<string, WallPlaceId> = new Map([['dinner', 'dinner']]);

/** A ring's box on the stage and its corner, in CSS px. */
export type LitRing = { place: WallPlaceId; left: number; top: number; width: number; height: number; borderRadius: number };

/** The dinner's ring: px outside its place on each side. Its top stands in, within the place's own padding, because a calendar notice ends where the place starts. */
const DINNER_OUT = { top: -7, right: 8, bottom: 4, left: 8 } as const;
const DINNER_RADIUS = 10;

/** The ring a setting's save lights on this board, or null while its place is not on it. */
export function litRing(setting: string, shown: readonly WallPlaceId[], boxes: Partial<Record<WallBlockId, WallBox>>): LitRing | null {
  const place = LIT_PLACES.get(setting);
  if (place !== 'dinner' || !shown.includes(place) || !boxes.today) return null;
  const { left, top, width, height } = WALL_PLACES.dinner;
  const usual = wallBlockBox('today');
  // The dinner keeps to Today's foot, wherever a grown Today puts it (wall-places.css).
  const drop = boxes.today.top + boxes.today.height - (usual.top + usual.height);
  return {
    place,
    left: left - DINNER_OUT.left,
    top: top + drop - DINNER_OUT.top,
    width: width + DINNER_OUT.left + DINNER_OUT.right,
    height: height + DINNER_OUT.top + DINNER_OUT.bottom,
    borderRadius: DINNER_RADIUS,
  };
}

export type SaveLights = {
  /**
   * The recent saves of the panel now held. The first panel's only say what was
   * saved before the board was up. After that each save new to the board lights
   * its setting when `may` allows it at that moment; one it does not is skipped for good.
   */
  take: (saves: readonly WallSave[], may: (setting: string) => boolean) => void;
  /** Ends every light. */
  stop: () => void;
};

/** `changed` is handed the lit settings, each with the audit id of the save that lit it, whenever they change. */
export function createSaveLights(deps: {
  changed: (lit: ReadonlyMap<string, number>) => void;
  schedule: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
}): SaveLights {
  // The audit ids already met, lit or not; null until the first panel.
  let seen: Set<number> | null = null;
  const lit = new Map<string, number>();
  const timers = new Map<string, number>();
  return {
    take(saves, may) {
      const first = seen === null;
      const met = seen ??= new Set();
      const fresh = saves.filter(({ id }) => !met.has(id));
      for (const { id } of fresh) met.add(id);
      if (first) return;
      const lighting = fresh.filter(({ setting }) => may(setting));
      for (const { setting, id } of lighting) {
        const running = timers.get(setting);
        if (running !== undefined) deps.cancel(running);
        lit.set(setting, id);
        timers.set(setting, deps.schedule(() => {
          timers.delete(setting);
          lit.delete(setting);
          deps.changed(new Map(lit));
        }, LIT_MS));
      }
      if (lighting.length) deps.changed(new Map(lit));
    },
    stop() {
      for (const id of timers.values()) deps.cancel(id);
      timers.clear();
      lit.clear();
    },
  };
}
