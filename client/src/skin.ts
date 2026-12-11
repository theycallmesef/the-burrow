/**
 * The one lookup every screen reads its names through (shared/skin.ts).
 *
 * The skin is set once per payload: from /api/session by the shell (App.tsx)
 * and from /api/panel by the wall (WallPage.tsx), before the state change that
 * re-renders the screens. It is a module-level store so plain `.ts` helpers
 * (koin-wall.ts, zone-mode.ts, home-plan.ts) read it as screens do. Until a
 * payload arrives, and in every test that does not set one, it is the default
 * skin, so the words are today's words.
 */
import { bareName, capitalize, completeSkin, DEFAULT_SKIN, inSentence, type Skin, type SkinKey } from '../../shared/skin.ts';

export type { Skin, SkinKey } from '../../shared/skin.ts';

let current: Skin = DEFAULT_SKIN;

/** Take the skin a payload carries; anything missing or malformed falls back to the default word. */
export function setSkin(next?: Partial<Record<string, unknown>> | null): void {
  current = next ? completeSkin(next) : DEFAULT_SKIN;
}

/** The skin in use now. */
export function currentSkin(): Skin {
  return current;
}

/** One user-facing word, as the skin names it. */
export function word(key: SkinKey): string {
  return current[key];
}

/** The same word with a capital first letter, for the start of a sentence or a title. */
export function Word(key: SkinKey): string {
  return capitalize(current[key]);
}

/** The word as it reads mid-sentence: a leading "The" drops to "the" ("Opening the Burrow again"). */
export function wordInSentence(key: SkinKey): string {
  return inSentence(current[key]);
}

/** The word with no leading "The", as an adjective: "everyone's Burrow history". */
export function wordBare(key: SkinKey): string {
  return bareName(current[key]);
}
