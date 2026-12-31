/**
 * Wall settings, as the server describes them and the portal draws them (#49 for #23).
 *
 * A module declares its wall settings (`BurrowModule.wallSettings`); one signed-in
 * route answers the ones a viewer may see, each with its live status. A status is
 * a skin key plus values, never finished English, so a look can reword it. The
 * helpers here are the one place those values are made and filled.
 */
import type { SkinKey } from './skin.ts';
import type { ContentBlock } from './wall-blocks.ts';
import type { IconRole } from './icon-roles.ts';

/** The block a setting that is about the whole wall (night hours) is filed under. */
export const WHOLE_WALL = 'wall';

export type WallTone = 'normal' | 'warning';

/** What a status asks of a parent: answers waiting, or a setting not yet set. Home ranks by it. */
export type WallNeed = 'asks' | 'unset';

/** A live status line: a skin key, the values its `{placeholders}` take, its tone, and what it needs, if anything. */
export type WallStatus = WallWords & {
  tone: WallTone;
  need?: WallNeed;
  /** More to say after the line, each its own words (#120): "All showing · Verse has nothing to show". */
  clauses?: WallWords[];
};

/** A skin key and the values its `{placeholders}` take. */
export type WallWords = { key: SkinKey; values: Record<string, string | number> };

/** A normal-tone status; the common case, so a summary reads as one line. */
export const say = (key: SkinKey, values: Record<string, string | number> = {}, tone: WallTone = 'normal'): WallStatus => ({ key, values, tone });

/** A status with waiting asks. */
export const asksWaiting = (key: SkinKey, values: Record<string, string | number> = {}): WallStatus => ({ ...say(key, values), need: 'asks' });

/** A status for a setting not yet set. */
export const unset = (key: SkinKey): WallStatus => ({ ...say(key), need: 'unset' });

/** The hub, never one setting: Home's row says the most urgent thing, the hub says the rest. */
export const WALL_HUB = '/wall-settings';

/** The calm line, when nothing needs a parent. */
export const CALM: WallStatus = say('wallHomeCalm');

/** The one status Home shows: a warning first, then waiting asks, then the first unset setting (hub order), else calm. */
export function mostUrgentWallStatus(wall: readonly WallSettingView[]): WallStatus {
  const statuses = wall.map((setting) => setting.status);
  return statuses.find((status) => status.tone === 'warning')
    ?? statuses.find((status) => status.need === 'asks')
    ?? statuses.find((status) => status.need === 'unset')
    ?? CALM;
}

/** One setting a viewer may see, with its status. `label` is a skin key. */
export type WallSettingView = {
  id: string;
  label: SkinKey;
  icon: IconRole;
  /** A block of the wall (`WALL_BLOCKS`), or `WHOLE_WALL`. */
  block: string;
  /** The place on the wall it changes, when it has one. */
  place?: string;
  status: WallStatus;
};

/**
 * What `GET /api/wall-settings` answers: the settings, and the content blocks a
 * parent hid from the wall (#118), so the hub's drawing can grey them.
 */
export type WallSettingsAnswer = { settings: WallSettingView[]; hidden: ContentBlock[] };

/** One recent save the panel carries (#134): a wall setting saved away from the wall, and the audit row that says so. `child` is the one a coin save was for, when its row names one (#135). */
export type RecentSave = { setting: string; id: number; child?: string };

/** A skin word with its `{placeholders}` filled. */
export function fillWords(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/** A status in full: its line, then each clause, in the words `word` gives. */
export function statusWords(status: WallStatus, word: (key: SkinKey) => string): string {
  return [status, ...(status.clauses ?? [])].map(({ key, values }) => fillWords(word(key), values)).join(' · ');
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

/** The hidden blocks as a status line, for the route and the page alike: "All showing", "Tasks hidden", "Today and Verse hidden", "Music, Tasks and Verse hidden". `name` answers a block's name in the look's words. */
export function hiddenStatus(hidden: readonly ContentBlock[], name: (id: ContentBlock) => string): WallStatus {
  // Never more than three: one column and one block of each side column left.
  const [a = '', b = '', c = ''] = hidden.map(name);
  if (hidden.length === 0) return say('wallStatusBlocksAll');
  if (hidden.length === 1) return say('wallStatusBlocksOne', { a });
  return hidden.length === 2 ? say('wallStatusBlocksTwo', { a, b }) : say('wallStatusBlocksThree', { a, b, c });
}
