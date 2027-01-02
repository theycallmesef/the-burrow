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
  /** The Remembrall (#297): a deck's name. */
  deck_name: 80,
  /** A deck options preset's name. */
  preset_name: 80,
  /** A verse's reference, as Add a verse saves it. */
  reference: 120,
  /** One field of a card (Front, Back, Text, Extra). */
  card_field: 20_000,
  /** A verse's text, a card field by another name. */
  verse: 20_000,
  /** A meaning card's question. */
  question: 300,
  /** A meaning card's answer. */
  answer: 2_000,
  /** The words a parent gives the painter for a verse's picture. */
  paint_prompt: 300,
  /** A reference the ESV lookup reads. */
  esv_reference: 200,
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
