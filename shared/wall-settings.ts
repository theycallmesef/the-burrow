/**
 * Wall settings, as the server describes them and the portal draws them (#49 for #23).
 *
 * A module declares its wall settings (`BurrowModule.wallSettings`); one signed-in
 * route answers the ones a viewer may see, each with its live status. A status is
 * a skin key plus values, never finished English, so a look can reword it. The
 * helpers here are the one place those values are made and filled.
 */
import type { SkinKey } from './skin.ts';

/** The block a setting that is about the whole wall (night hours) is filed under. */
export const WHOLE_WALL = 'wall';

export type WallTone = 'normal' | 'warning';

/** A live status line: a skin key, the values its `{placeholders}` take, and its tone. */
export type WallStatus = { key: SkinKey; values: Record<string, string | number>; tone: WallTone };

/** A normal-tone status; the common case, so a summary reads as one line. */
export const say = (key: SkinKey, values: Record<string, string | number> = {}, tone: WallTone = 'normal'): WallStatus => ({ key, values, tone });

/** One setting a viewer may see, with its status. `label` is a skin key. */
export type WallSettingView = {
  id: string;
  label: SkinKey;
  icon: string;
  /** A block of the wall (`WALL_BLOCKS`), or `WHOLE_WALL`. */
  block: string;
  /** The place on the wall it changes, when it has one. */
  place?: string;
  status: WallStatus;
};

/** What `GET /api/wall-settings` answers. */
export type WallSettingsAnswer = { settings: WallSettingView[] };

/** A skin word with its `{placeholders}` filled. */
export function fillWords(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/** "9 PM" from "21:00", "9:30 PM" from "21:30". */
export function clock12(time: string): string {
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(3, 5));
  const suffix = hour < 12 ? 'AM' : 'PM';
  const shown = ((hour + 11) % 12) + 1;
  return minute === 0 ? `${shown} ${suffix}` : `${shown}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/** The most asks the hub counts out loud: past it the line says "99+". */
export const ASKS_CAP = 99;
export const capAsks = (n: number): string => (n > ASKS_CAP ? `${ASKS_CAP}+` : String(n));
