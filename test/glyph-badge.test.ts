import { describe, expect, test } from 'bun:test';
import { BADGE_PREFIX, badgeGlyph, isBadgeId, parseGlyph, titleProblem, TITLE_MAX } from '../shared/glyph.ts';

describe('parseGlyph', () => {
  test('an emoji is an emoji', () => {
    expect(parseGlyph('🧭')).toEqual({ kind: 'emoji', text: '🧭' });
  });
  test('badge:<id> names a badge', () => {
    expect(parseGlyph('badge:t-visor')).toEqual({ kind: 'badge', id: 't-visor' });
    expect(badgeGlyph('clone')).toBe(`${BADGE_PREFIX}clone`);
  });
  test('a malformed badge ref is not a badge', () => {
    for (const bad of ['badge:', 'badge:Has Space', 'badge:../x', 'badge:UP']) {
      expect(parseGlyph(bad).kind).toBe('emoji');
    }
    expect(isBadgeId('ok-1')).toBe(true);
    expect(isBadgeId('1bad')).toBe(false);
  });
});

describe('titleProblem', () => {
  test('accepts a plain title and nothing', () => {
    expect(titleProblem('Commander')).toBeNull();
    expect(titleProblem(null)).toBeNull();
  });
  test('rejects non-text, multi-line and long titles', () => {
    expect(titleProblem(5)).not.toBeNull();
    expect(titleProblem('a\nb')).not.toBeNull();
    expect(titleProblem('x'.repeat(TITLE_MAX + 1))).not.toBeNull();
  });
});
