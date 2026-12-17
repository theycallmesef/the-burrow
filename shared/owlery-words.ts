/** The Owlery's words both sides share (#103). */
import type { SkinKey } from './skin.ts';

/** The skin key of a messenger's care status line; every such line starts "{name} ". */
export function careStatusKey(care: { resting: boolean; hungry: boolean; ruffled: boolean }): Extract<SkinKey, `owleryCare${string}`> {
  return care.resting
    ? 'owleryCareResting'
    : care.hungry && care.ruffled
      ? 'owleryCareHungryRuffled'
      : care.hungry
        ? 'owleryCareHungry'
        : care.ruffled
          ? 'owleryCareRuffled'
          : 'owleryCareContent';
}
