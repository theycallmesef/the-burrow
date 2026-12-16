/**
 * The Owlery's refusals in the active look's words (#102). The skin is read when
 * the refusal is made, so a look change shows on the next request without a restart.
 */
import { badRequest, notFound } from '../../lib/http.ts';
import { readSkin } from '../../seed.ts';
import { fillWords } from '../../../shared/wall-settings.ts';
import type { SkinKey } from '../../../shared/skin.ts';

type RefusalKey = Extract<SkinKey, `owleryRefuse${string}`>;

/** A refusal line from the skin, with `{letter}` and any given placeholders filled in. */
export function refusalWords(key: RefusalKey, values: Readonly<Record<string, string>> = {}): string {
  const skin = readSkin();
  return fillWords(skin[key], { letter: skin.letter, ...values });
}

/** A 400 that speaks the look's words. */
export const refuse = (key: RefusalKey, values?: Readonly<Record<string, string>>) => badRequest(refusalWords(key, values));

/** A 404 that speaks the look's words. */
export const refuseMissing = (key: RefusalKey) => notFound(refusalWords(key));
