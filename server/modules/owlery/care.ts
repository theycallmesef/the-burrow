import type { DB } from '../../db.ts';
import { refuse } from './words.ts';
import { readSkin } from '../../seed.ts';
import { DEFAULT_SKIN, type Skin, type SkinKey } from '../../../shared/skin.ts';
import { fillWords } from '../../../shared/wall-settings.ts';

export type OwlCareState = {
  resting: boolean;
  hungry: boolean;
  ruffled: boolean;
};

export type Trinket = {
  key: string;
  label: string;
  glyph: string;
  at: number;
};

export type CareRow = {
  user_id: string;
  fed_at: string | null;
  preened_at: string | null;
  feeds: number;
  preens: number;
};

export type OwlCare = OwlCareState &
  Omit<CareRow, 'user_id'> & {
    flights: number;
    trinkets: ReturnType<typeof trinkets>;
  };

/** The rungs; each trinket's name and glyph are the look's words (#103). */
const TRINKET_RUNGS: readonly { key: string; label: SkinKey; glyph: SkinKey; at: number }[] = [
  { key: 'ribbon', label: 'owleryTrinketRibbon', glyph: 'owleryTrinketRibbonGlyph', at: 5 },
  { key: 'feather', label: 'owleryTrinketFeather', glyph: 'owleryTrinketFeatherGlyph', at: 10 },
  { key: 'bell', label: 'owleryTrinketBell', glyph: 'owleryTrinketBellGlyph', at: 25 },
  { key: 'golden-feather', label: 'owleryTrinketGoldenFeather', glyph: 'owleryTrinketGoldenFeatherGlyph', at: 50 },
];

/** The trinket ladder in a skin's words. */
export function trinketLadder(skin: Skin): Trinket[] {
  return TRINKET_RUNGS.map(({ key, label, glyph, at }) => ({ key, label: skin[label], glyph: skin[glyph], at }));
}

/** The ladder in the default look's words. */
export const TRINKET_LADDER: readonly Trinket[] = trinketLadder(DEFAULT_SKIN);

export function owlState({
  lastHomeAt,
  fedAt,
  preenedAt,
}: {
  lastHomeAt: string | null;
  fedAt: string | null;
  preenedAt: string | null;
}): OwlCareState {
  const resting = lastHomeAt === null;
  return {
    resting,
    hungry: !resting && (fedAt === null || fedAt < lastHomeAt),
    ruffled: !resting && (preenedAt === null || preenedAt < lastHomeAt),
  };
}

/** The earned trinkets and the next, named in the active look's words (read on each call). */
export function trinkets(flights: number, skin: Skin = readSkin()): {
  earned: Trinket[];
  next: { trinket: Trinket; needs: number } | null;
} {
  const ladder = trinketLadder(skin);
  const earned = ladder.filter((trinket) => trinket.at <= flights);
  const next = ladder.find((trinket) => trinket.at > flights);
  return {
    earned,
    next: next ? { trinket: next, needs: next.at - flights } : null,
  };
}

export function careWords(state: OwlCareState, owlName: string, skin: Skin = readSkin()): string {
  const key: SkinKey = state.resting
    ? 'owleryCareResting'
    : state.hungry && state.ruffled
      ? 'owleryCareHungryRuffled'
      : state.hungry
        ? 'owleryCareHungry'
        : state.ruffled
          ? 'owleryCareRuffled'
          : 'owleryCareContent';
  return fillWords(skin[key], { name: owlName });
}

export function lastFlightHome(db: DB, userId: string, at: Date): string | null {
  return (
    db
      .query<{ last_home_at: string | null }, [string, string]>(
        `SELECT MAX(deliver_at) AS last_home_at
           FROM owlery_letters
          WHERE sender = ? AND deliver_at <= ?`,
      )
      .get(userId, at.toISOString())?.last_home_at ?? null
  );
}

export function flightsFlown(db: DB, userId: string, at: Date): number {
  return db
    .query<{ flights: number }, [string, string]>(
      `SELECT COUNT(*) AS flights
         FROM owlery_letters
        WHERE sender = ? AND deliver_at <= ?`,
    )
    .get(userId, at.toISOString())!.flights;
}

export function careRow(db: DB, userId: string): CareRow | null {
  return (
    db
      .query<CareRow, [string]>(
        `SELECT user_id, fed_at, preened_at, feeds, preens
           FROM owlery_care
          WHERE user_id = ?`,
      )
      .get(userId) ?? null
  );
}

export function careFor(db: DB, userId: string, at = new Date()): OwlCare | null {
  if (!db.query('SELECT 1 FROM owlery_owls WHERE user_id = ?').get(userId)) return null;

  const row = careRow(db, userId);
  const lastHomeAt = lastFlightHome(db, userId, at);
  const flights = flightsFlown(db, userId, at);
  return {
    ...owlState({
      lastHomeAt,
      fedAt: row?.fed_at ?? null,
      preenedAt: row?.preened_at ?? null,
    }),
    fed_at: row?.fed_at ?? null,
    preened_at: row?.preened_at ?? null,
    feeds: row?.feeds ?? 0,
    preens: row?.preens ?? 0,
    flights,
    trinkets: trinkets(flights),
  };
}

function requireOwl(db: DB, userId: string): void {
  if (!db.query('SELECT 1 FROM owlery_owls WHERE user_id = ?').get(userId)) {
    throw refuse('owleryRefuseCare');
  }
}

export function feedOwl(db: DB, userId: string, at = new Date()): CareRow {
  requireOwl(db, userId);
  db.query(
    `INSERT INTO owlery_care (user_id, fed_at, feeds)
     VALUES (?, ?, 1)
     ON CONFLICT(user_id) DO UPDATE SET
       fed_at = excluded.fed_at,
       feeds = owlery_care.feeds + 1`,
  ).run(userId, at.toISOString());
  return careRow(db, userId)!;
}

export function preenOwl(db: DB, userId: string, at = new Date()): CareRow {
  requireOwl(db, userId);
  db.query(
    `INSERT INTO owlery_care (user_id, preened_at, preens)
     VALUES (?, ?, 1)
     ON CONFLICT(user_id) DO UPDATE SET
       preened_at = excluded.preened_at,
       preens = owlery_care.preens + 1`,
  ).run(userId, at.toISOString());
  return careRow(db, userId)!;
}
