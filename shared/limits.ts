/** The most characters a person's profile fields, the house words and other typed text may have: one list for server, client and tools. */
export const LIMITS = {
  name: 40,
  blurb: 40,
  title: 32,
  /** "Grandpa Joe" fits. */
  called: 24,
  houseName: 40,
  dailyTitle: 40,
  coinName: 40,
  /** A grocery item's name (#293). */
  item: 60,
  /** A grocery item's quantity or note (#293). */
  qty_note: 40,
  /** A thing in the coin shop (#294). */
  shop_item: 60,
  /** Why a parent gave or took coin by hand (#294). */
  reason: 140,
  /** A task's name (#294). */
  task: 120,
  /** A task step's name (#294). */
  step: 120,
  /** A parent's note when sending a task back (#294). */
  note: 240,
  /** One of Zone Mode's spoken lines (#294). */
  zone_line: 400,
  /** Zone Mode's music: a playlist name or link (#294). */
  zone_music: 500,
} as const;

export type LimitedField = keyof typeof LIMITS;

/** Why `value` is too long for `field`, or null. Counted in code points (an emoji is one), without the spaces around it. */
export function tooLong(field: LimitedField, value: string): string | null {
  const most = LIMITS[field];
  return [...value.trim()].length > most ? `${field} must be at most ${most} characters` : null;
}

/** `tooLong`, except that `was`, the value a field already holds, stays however long: an edit checks only what it changes (#294). */
export function tooLongUnlessKept(field: LimitedField, value: string, was: string | null | undefined): string | null {
  return was != null && value.trim() === was.trim() ? null : tooLong(field, value);
}

/** A person's fields that may be over their limit from before it (#148). */
const OVER_LIMIT_FIELDS = ['name', 'blurb'] as const;
export type OverLimitField = (typeof OVER_LIMIT_FIELDS)[number];

/** Which of those fields of a person are over their limit. */
export function overLimit(person: Record<OverLimitField, string | null>): OverLimitField[] {
  return OVER_LIMIT_FIELDS.filter((field) => tooLong(field, person[field] ?? '') !== null);
}

/** How close to a limit of `most` characters an input gets before its "n left" hint shows: 10 for limits up to 200, 10% above. */
export function hintWithin(most: number): number {
  return most <= 200 ? 10 : Math.floor(most / 10);
}

/** How many more characters an input with a limit of `most` takes, once that is within `hintWithin(most)`; else null. Counted as `maxLength` counts. */
export function charsLeftOf(most: number, value: string): number | null {
  const left = Math.max(0, most - value.length);
  return left <= hintWithin(most) ? left : null;
}

/** `charsLeftOf` for a field in the one list. */
export function charsLeft(field: LimitedField, value: string): number | null {
  return charsLeftOf(LIMITS[field], value);
}
