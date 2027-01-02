import { addablePlaceholders, CURRENCY_KEYS, DEFAULT_SKIN, mayDropPlaceholder, NAV_KEYS, PLACEHOLDER, placeholdersOf, ROLE_KEYS, skinWordOf, TITLE_KEYS, type SkinKey } from './skin.ts';
import { STRESS_BALANCES } from './stress.ts';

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

// ── a look's skin words (#212) ──

/** The most characters for each kind of skin word with a fixed limit. Every other word: see `skinWordLimit`. */
export const SKIN_KIND_LIMITS = { nav: 18, title: 24, role: 24, currency: 16 } as const;

/** Which limit a skin word takes: a house word keeps its own (#148), a fixed kind its number, any other word the 1.5 rule. */
export type SkinWordKind = 'house' | keyof typeof SKIN_KIND_LIMITS | 'sentence';

const HOUSE_WORDS: readonly SkinKey[] = ['houseName', 'dailyTitle', 'coinName'];
const NAV_WORDS = new Set<SkinKey>(Object.values(NAV_KEYS));
const TITLE_WORDS = new Set<SkinKey>(Object.values(TITLE_KEYS));

export function skinWordKind(key: SkinKey): SkinWordKind {
  if (HOUSE_WORDS.includes(key)) return 'house';
  if (NAV_WORDS.has(key)) return 'nav';
  if (TITLE_WORDS.has(key)) return 'title';
  if (ROLE_KEYS.includes(key)) return 'role';
  if (CURRENCY_KEYS.includes(key)) return 'currency';
  return 'sentence';
}

const count = (text: string) => [...text.trim()].length;

/** The placeholders that hold a count or a number: measured as the stress wall's biggest (99,999). */
const NUMBER_PLACEHOLDERS = ['n', 'm', 'days', 'minutes', 'reviews', 'number'];

/**
 * What a placeholder is measured as, at its longest: a person's or a messenger's name (`{carrier}`) at the name limit,
 * where the stress family sits (test/limits.test.ts), the house name at its limit, a number at the stress wall's biggest,
 * and a placeholder that is a skin word with none of its own at that word's limit. Any other counts as written.
 */
function longestFill(name: string): string | null {
  if (name === 'name' || name === 'carrier') return 'W'.repeat(LIMITS.name);
  if (name === 'house' || name === 'houseName') return 'W'.repeat(LIMITS.houseName);
  if (NUMBER_PLACEHOLDERS.includes(name)) return STRESS_BALANCES[0].toLocaleString('en-US');
  const key = skinWordOf(name);
  return key && placeholdersOf(DEFAULT_SKIN[key]).length === 0 ? 'W'.repeat(skinWordLimit(key)) : null;
}

/** A skin word as long as it can show: each placeholder filled with its longest value. */
export function filledAtLongest(text: string): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => longestFill(name) ?? whole);
}

/**
 * The most characters a look's word for `key` may have, with its placeholders filled at their longest: a house word
 * its #148 limit, a nav label 18, a screen title or role word 24, a currency word 16, and every other word 1.5 times
 * its default's length (rounded up), and at least the default plus 8. A new key takes the rule with nothing to declare.
 */
export function skinWordLimit(key: SkinKey): number {
  const kind = skinWordKind(key);
  if (kind === 'house') return LIMITS[key as 'houseName' | 'dailyTitle' | 'coinName'];
  if (kind !== 'sentence') return SKIN_KIND_LIMITS[kind];
  const length = count(filledAtLongest(DEFAULT_SKIN[key]));
  return Math.max(Math.ceil(length * 1.5), length + 8);
}

const KIND_WORDS: Record<Exclude<SkinWordKind, 'house'>, string> = {
  nav: 'a nav label',
  title: 'a screen title',
  role: 'a role word',
  currency: 'a currency word',
  sentence: '1.5 times its default',
};

/**
 * What is wrong with a look's words: a word over its limit, or one that drops a placeholder its default carries or
 * invents one nothing fills (`mayDropPlaceholder`, `addablePlaceholders`). House words' length is
 * the family check's (`houseWordProblems`); unknown keys are the pack check's.
 */
export function skinWordProblems(words: Readonly<Partial<Record<string, string>>>): string[] {
  return Object.entries(words).flatMap(([name, value]) => {
    if (!(name in DEFAULT_SKIN) || typeof value !== 'string') return [];
    const key = name as SkinKey;
    return [...placeholderProblems(key, value), ...lengthProblem(key, value)];
  });
}

const braces = (list: string[]) => list.map((p) => `{${p}}`).join(', ');

/** A placeholder the look's word drops although its default carries it, or adds although nothing fills it. */
function placeholderProblems(key: SkinKey, value: string): string[] {
  const own = placeholdersOf(DEFAULT_SKIN[key]);
  const carried = placeholdersOf(value);
  const dropped = own.filter((p) => !carried.includes(p) && !mayDropPlaceholder(key, p));
  const invented = carried.filter((p) => !own.includes(p) && !addablePlaceholders(key).includes(p));
  return [
    ...(dropped.length ? [`${key} drops ${braces(dropped)}, which its default carries`] : []),
    ...(invented.length ? [`${key} invents ${braces(invented)}, which nothing fills`] : []),
  ];
}

/** The look's word past its limit, filled at its longest; a house word's length is the family check's. */
function lengthProblem(key: SkinKey, value: string): string[] {
  const kind = skinWordKind(key);
  if (kind === 'house') return [];
  const limit = skinWordLimit(key);
  if (count(filledAtLongest(value)) <= limit) return [];
  const filled = placeholdersOf(value).length ? ', with its placeholders filled at their longest' : '';
  return [`${key} must be at most ${limit} characters (${KIND_WORDS[kind]}${filled})`];
}
