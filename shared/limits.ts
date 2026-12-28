/** The most characters a person's profile fields and the house words may have: one list for server, client and tools. */
export const LIMITS = {
  name: 40,
  blurb: 40,
  title: 32,
  /** "Grandpa Joe" fits. */
  called: 24,
  houseName: 40,
  dailyTitle: 40,
  coinName: 40,
} as const;

export type LimitedField = keyof typeof LIMITS;

/** Why `value` is too long for `field`, or null. Counted in code points (an emoji is one), without the spaces around it. */
export function tooLong(field: LimitedField, value: string): string | null {
  const most = LIMITS[field];
  return [...value.trim()].length > most ? `${field} must be at most ${most} characters` : null;
}
