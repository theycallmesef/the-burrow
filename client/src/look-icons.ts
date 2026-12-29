/**
 * The icon roles the active look redraws (shared/icon-roles.ts); each picture is /look/icons/<role>.svg.
 * Set from /api/session and /api/panel next to the skin, read at render time.
 * A role not listed keeps its built-in drawing (icons.tsx).
 */
import { isIconRole, type IconRole } from '../../shared/icon-roles.ts';

let current: ReadonlySet<IconRole> = new Set();

export function setLookIcons(next?: readonly unknown[] | null): void {
  current = new Set((next ?? []).filter(isIconRole));
}

/** The served picture of a role this look redraws, or null. */
export function lookIcon(role: IconRole): string | null {
  return current.has(role) ? `/look/icons/${role}.svg` : null;
}
