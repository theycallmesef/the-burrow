/** What a look still borrows from the default look: kit pictures (client/src/wall/kit/kit.ts) and icon roles (shared/icon-roles.ts). */
import { KIT_ROOT, kitFiles } from '../client/src/wall/kit/kit.ts';
import { DEFAULT_LOOK_ID, loadLooks, LOOKS_DIR, type LookPack } from '../server/looks.ts';
import { ICON_ROLE_NAMES, type IconRole } from '../shared/icon-roles.ts';

export type Borrows = {
  /** Kit files, relative to the kit's root (`task/bed.ground.svg`). */
  kit: ReadonlySet<string>;
  icons: ReadonlySet<IconRole>;
};

/** The default look borrows nothing: the art is its own. */
export function lookBorrows(look: LookPack): Borrows {
  if (look.id === DEFAULT_LOOK_ID) return { kit: new Set(), icons: new Set() };
  return {
    kit: new Set(kitFiles().filter((file) => !look.art.has(`${KIT_ROOT}/${file}`))),
    icons: new Set(ICON_ROLE_NAMES.filter((role) => !look.icons.includes(role))),
  };
}

/** The counts as words, for verify-custom's line and the contact sheet's head. */
export function borrowCounts({ kit, icons }: Borrows): string {
  return `borrows ${kit.size} of ${kitFiles().length} kit pictures and ${icons.size} of ${ICON_ROLE_NAMES.length} icons from the default look`;
}

/** One information line per look other than the default. Borrowing is allowed, so this never fails. */
export function lookBorrowLines(dir: string = LOOKS_DIR): string[] {
  return [...loadLooks(dir).values()]
    .filter((look) => look.id !== DEFAULT_LOOK_ID)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((look) => `look ${look.id}: ${borrowCounts(lookBorrows(look))}`);
}
