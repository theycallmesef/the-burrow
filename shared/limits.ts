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
  /** A countdown a parent types or Pat hears (#295). */
  countdown_name: 40,
  /** An event the wall's Add sheet or Pat adds (#295). */
  event_title: 120,
  /** One dinner line (#295); the wall's place fits it at its smallest type. */
  dish: 60,
  /** A spell's name in the spellbook (#295). */
  spell_name: 80,
  /** A spell's glyph (#295). */
  spell_glyph: 8,
  /** One name a title may call a person by, on the faces page (#295). */
  face_name: 24,
  /** A sign-in username (#295). */
  username: 40,
} as const;

export type LimitedField = keyof typeof LIMITS;

/** Why `value` is too long for `field`, or null. Counted in code points (an emoji is one), without the spaces around it. */
export function tooLong(field: LimitedField, value: string): string | null {
  const most = LIMITS[field];
  return [...value.trim()].length > most ? `${field} must be at most ${most} characters` : null;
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
