/**
 * The skin: every user-facing name The Burrow shows, as named keys.
 *
 * A screen never writes a module, role, currency or screen name as a literal.
 * It asks the skin (`word(key)` in client/src/skin.ts), so a house look can
 * rename the whole app without touching a screen. DEFAULT_SKIN holds today's
 * exact words; with no look chosen, nothing a family sees changes.
 *
 * Only user-facing text lives here. Module ids, routes, table names, file and
 * component names and GLOSSARY terms stay as they are.
 *
 * Grammar: a value carries its own article ("the Owlery"), so a look can drop
 * or change it ("Comms"). Keys starting `the` are the inline form; a screen
 * that needs it at the start of a sentence capitalises it (`Word(key)`).
 *
 * houseName, dailyTitle and coinName are the three branding words. The family
 * config (data/family.json, data/family.local.json) and the BURROW_HOUSE_NAME,
 * BURROW_DAILY_TITLE and BURROW_COIN_NAME env vars still win over the skin.
 */
export const DEFAULT_SKIN = {
  // ── branding (family config and env override these) ──
  houseName: 'The Burrow',
  dailyTitle: 'The Daily Burrow',
  coinName: 'Burrow Koin',

  // ── the currency ──
  /** The coin's short name, as in "12 Koin to spend". */
  coin: 'Koin',
  /** The place the coin is spent. */
  shop: 'shop',
  theShop: 'the shop',

  // ── roles ──
  keeper: 'Keeper',
  keepers: 'Keepers',
  theKeeper: 'the Keeper',
  /** Possessive, inline: "the Keeper's desk". */
  theKeepers: "the Keeper's",
  theKeepersDesk: "the Keeper's Desk",

  // ── modules ──
  tasks: 'Tasks',
  task: 'Task',
  zoneMode: 'Zone mode',
  /** Inline, mid-sentence: "Start zone mode". */
  zoneModeInline: 'zone mode',
  pensieve: 'Pensieve',
  thePensieve: 'the Pensieve',
  /** The photo memories' tag line, inline: "on this day". */
  onThisDay: 'on this day',
  owlery: 'Owlery',
  theOwlery: 'the Owlery',
  theMap: "the Marauder's Map",
  spell: 'spell',
  spells: 'spells',
  spellbook: 'spellbook',
  candle: 'candle',
  candles: 'candles',
  remembrall: 'Remembrall',
  theRemembrall: 'the Remembrall',
  theIlluminator: 'the Illuminator',
  theCalendar: 'the Calendar',
  music: 'Music',
  groceries: 'Groceries',

  // ── navigation labels (served by the server's navigation()) ──
  navHome: 'Home',
  navCalendar: 'The Calendar',
  navRemembrall: 'Remembrall',
  navOwlery: 'The Owlery',
  navMusic: 'Music',
  navTasks: 'Tasks',
  navGroceries: 'Groceries',
  navPensieve: 'Pensieve',
  navMap: "Marauder's Map",
  navFamily: 'Family',
  navWall: 'The kitchen wall',
  navKeeper: 'Keeper',
} as const;

export type SkinKey = keyof typeof DEFAULT_SKIN;
export type Skin = Record<SkinKey, string>;

/**
 * Every skin the house can wear, by name. `default` is today's words; a look
 * pack adds its own (a skin missing a key fails verify-custom, and falls back
 * to the default word at run time).
 */
export const SKINS: Record<string, Partial<Record<string, unknown>>> = { default: DEFAULT_SKIN };

export const SKIN_KEYS = Object.keys(DEFAULT_SKIN) as SkinKey[];

/**
 * The default-skin words that name a module or a role. `verify-custom` fails
 * when one of these is written as a literal in client code (case-sensitive,
 * whole word), so a screen can never bypass the skin for them again.
 */
export const GUARDED_WORDS = [
  'The Burrow',
  'Daily Burrow',
  'Burrow Koin',
  'Koin',
  'Keeper',
  'Keepers',
  'Pensieve',
  'Owlery',
  "Marauder's Map",
  'Remembrall',
  'Illuminator',
] as const;

/** The navigation label key for each module id (and the shell's own doors). */
export const NAV_KEYS: Record<string, SkinKey> = {
  '/': 'navHome',
  calendar: 'navCalendar',
  scriptorium: 'navRemembrall',
  owlery: 'navOwlery',
  music: 'navMusic',
  tasks: 'navTasks',
  grocery: 'navGroceries',
  pensieve: 'navPensieve',
  map: 'navMap',
  '/family': 'navFamily',
  '/wall-settings': 'navWall',
  '/admin': 'navKeeper',
};

/** A word's first letter in capitals, for the start of a sentence or a title. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A whole skin from a partial one: every key the partial does not give (or
 * gives as anything but a non-empty string) falls back to the default, and
 * keys the skin does not know are dropped.
 */
export function completeSkin(partial?: Partial<Record<string, unknown>> | null, base: Skin = DEFAULT_SKIN): Skin {
  const out = { ...base } as Skin;
  if (!partial) return out;
  for (const key of SKIN_KEYS) {
    const value = partial[key];
    if (typeof value === 'string' && value.trim()) out[key] = value;
  }
  return out;
}

/** The keys a skin is missing, in catalogue order. A complete skin answers []. */
export function missingSkinKeys(skin: Partial<Record<string, unknown>>): SkinKey[] {
  return SKIN_KEYS.filter((key) => typeof skin[key] !== 'string' || !(skin[key] as string).trim());
}

/**
 * The skin a house is served: the look's skin, then the family's branding
 * words on top (family config and env win over any skin).
 */
export function resolveSkin(
  skin: Partial<Record<string, unknown>> | null | undefined,
  branding?: Partial<Record<'houseName' | 'dailyTitle' | 'coinName', string>>,
): Skin {
  return completeSkin(branding ?? null, completeSkin(skin));
}

/**
 * The words of a skin that differ from the default: what the server sends.
 * A house on today's words sends nothing, so its payloads are unchanged; the
 * client completes the rest from DEFAULT_SKIN (completeSkin).
 */
export function skinDelta(skin: Skin): Partial<Skin> {
  const out: Partial<Skin> = {};
  for (const key of SKIN_KEYS) if (skin[key] !== DEFAULT_SKIN[key]) out[key] = skin[key];
  return out;
}
