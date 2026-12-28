/**
 * A person's glyph is an emoji, or `badge:<id>`: a badge of the active look pack
 * (design/looks/<id>/art/look/badges/<id>.svg). One parser for server and client.
 * A well-formed id the pack lacks is valid: it draws the neutral default mark.
 */
export const BADGE_PREFIX = 'badge:';
const BADGE_ID = /^[a-z][a-z0-9-]{0,39}$/;

export const TITLE_MAX = 32;

export type ParsedGlyph = { kind: 'emoji'; text: string } | { kind: 'badge'; id: string };

export function isBadgeId(value: unknown): value is string {
  return typeof value === 'string' && BADGE_ID.test(value);
}

export function parseGlyph(glyph: string): ParsedGlyph {
  if (glyph.startsWith(BADGE_PREFIX)) {
    const id = glyph.slice(BADGE_PREFIX.length);
    if (isBadgeId(id)) return { kind: 'badge', id };
  }
  return { kind: 'emoji', text: glyph };
}

/** Why a glyph is not acceptable, or null: a `badge:` ref must be well formed. */
export function glyphProblem(glyph: string): string | null {
  if (glyph.startsWith(BADGE_PREFIX) && !isBadgeId(glyph.slice(BADGE_PREFIX.length))) {
    return 'a badge glyph is badge:<id> (lower-case letters, digits and "-")';
  }
  return null;
}

/**
 * One emoji: a single visible character that is a picture, a flag or a keycap. What a person may type as an avatar;
 * `glyphProblem` stays looser, since people already carry marks like "✦"; the server asks this of a changed avatar.
 */
export function isOneEmoji(text: string): boolean {
  return [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)].length === 1
    && /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\ufe0f?\u20e3)/u.test(text);
}

/** Why a title is not acceptable, or null. Absent (null/undefined) and blank are fine. */
export function titleProblem(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return 'title must be text';
  const title = value.trim();
  if (/[\r\n\u2028\u2029]/.test(title)) return 'title must be one line';
  if ([...title].length > TITLE_MAX) return `title must be at most ${TITLE_MAX} characters`;
  return null;
}
