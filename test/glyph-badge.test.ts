import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isBadgeId, parseGlyph, titleProblem } from '../shared/glyph.ts';
import { LIMITS } from '../shared/limits.ts';

describe('parseGlyph', () => {
  test('an emoji is an emoji', () => {
    expect(parseGlyph('🧭')).toEqual({ kind: 'emoji', text: '🧭' });
  });
  test('badge:<id> names a badge', () => {
    expect(parseGlyph('badge:t-visor')).toEqual({ kind: 'badge', id: 't-visor' });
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
    expect(titleProblem('x'.repeat(LIMITS.title + 1))).not.toBeNull();
  });
});

/**
 * A person's glyph may be `badge:<id>`, so a screen must draw it through PersonGlyph, never print it as text
 * (it would read "badge:clone"). This sweep finds `{x.glyph}` printed as a JSX child under client/src; the
 * allowlist is every one that is not a person's, plus the two wall surfaces the Pi's font test keeps glyph-free.
 */
describe('no screen prints a person glyph as text', () => {
  const NOT_A_PERSON = /^(current|option|spell|trinket|mailbox\.care\.trinkets\.next\.trinket)$/;
  const WALL_GAPS: Record<string, RegExp> = { 'screens/Panel.tsx': /^assignment$/, 'wall/map/WallMap.tsx': /^row$/ };

  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (/\.tsx$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  test('every printed .glyph child is on the allowlist, and the sweep found some to check', () => {
    const root = join(import.meta.dir, '..', 'client', 'src');
    const bad: string[] = [];
    let seen = 0;
    for (const file of walk(root)) {
      const rel = relative(root, file);
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/>\s*\{([\w.?]+)\.glyph\}/g)) {
          seen++;
          const who = m[1]!.replace(/\?/g, '');
          if (NOT_A_PERSON.test(who) || WALL_GAPS[rel]?.test(who)) continue;
          bad.push(`${rel}:${i + 1} prints ${who}.glyph; draw it with <PersonGlyph>`);
        }
      });
    }
    expect(seen).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });
});
