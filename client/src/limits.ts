/** The "n left" hint an input shows near its limit, for every limited input on the portal and the wall (#293). */
import { charsLeft, type LimitedField } from '../../shared/limits.ts';
import { fillWords } from '../../shared/wall-settings.ts';
import { word } from './skin.ts';

/** "3 left", once an input is close to its limit (`hintWithin` in shared/limits.ts says how close). */
export function leftHint(field: LimitedField, value: string): string | undefined {
  const left = charsLeft(field, value);
  return left === null ? undefined : fillWords(word('profileCharsLeft'), { n: left });
}
