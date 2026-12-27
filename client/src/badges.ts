/**
 * The active look's avatar badges (shared/glyph.ts): id → accessible label.
 * Set from /api/session and /api/panel next to the skin, read at render time.
 * A badge id the look lacks is not in the map and draws the neutral default mark.
 */
let current: Readonly<Record<string, string>> = {};

export function setBadges(next?: Record<string, unknown> | null): void {
  const out: Record<string, string> = {};
  for (const [id, label] of Object.entries(next ?? {})) if (typeof label === 'string' && label.trim()) out[id] = label;
  current = out;
}

/** Every badge this look ships, in the look's own order. */
export function badges(): Readonly<Record<string, string>> {
  return current;
}

/** The label of a badge this look ships, or null. */
export function badgeLabel(id: string): string | null {
  return Object.hasOwn(current, id) ? current[id]! : null;
}
