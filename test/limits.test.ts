// The one list of length limits and its check (#209), and the stress family held to sit exactly at each.
import { describe, expect, test } from 'bun:test';
import { calledValue } from '../server/lib/person-words.ts';
import { titleProblem } from '../shared/glyph.ts';
import { LIMITS, skinWordLimit, skinWordProblems, tooLong, type LimitedField } from '../shared/limits.ts';
import { DEFAULT_SKIN, SKIN_KEYS } from '../shared/skin.ts';
import { STRESS } from './fixtures/stress-family.ts';

const says: Record<LimitedField, string> = {
  name: 'name must be at most 40 characters',
  blurb: 'blurb must be at most 40 characters',
  title: 'title must be at most 32 characters',
  called: 'called must be at most 24 characters',
  houseName: 'houseName must be at most 40 characters',
  dailyTitle: 'dailyTitle must be at most 40 characters',
  coinName: 'coinName must be at most 40 characters',
};

describe('tooLong', () => {
  for (const [field, message] of Object.entries(says) as [LimitedField, string][]) {
    test(`${field}: at the limit passes, one over is refused by name`, () => {
      expect(tooLong(field, 'x'.repeat(LIMITS[field]))).toBeNull();
      expect(tooLong(field, 'x'.repeat(LIMITS[field] + 1))).toBe(message);
    });
  }

  test('an emoji or an accented letter counts as one', () => {
    for (const letter of ['🦊', 'é']) {
      expect(tooLong('name', letter.repeat(40)), letter).toBeNull();
      expect(tooLong('name', letter.repeat(41)), letter).toBe(says.name);
    }
  });

  test('spaces around it do not count, spaces inside do', () => {
    expect(tooLong('name', `  ${'x'.repeat(40)}\n `)).toBeNull();
    expect(tooLong('name', `${'x'.repeat(20)} ${'x'.repeat(20)}`)).toBe(says.name);
  });

  test('the title and called checks refuse in the same words', () => {
    expect(titleProblem('x'.repeat(33))).toBe(says.title);
    expect(() => calledValue('x'.repeat(25))).toThrow(says.called);
    expect(calledValue(` ${'🦊'.repeat(24)} `)).toBe('🦊'.repeat(24));
  });
});

describe('the stress family sits exactly at every limit', () => {
  const length = (text: string) => [...text.trim()].length;

  for (const member of STRESS.members) {
    test(member.name, () => {
      for (const field of ['name', 'blurb', 'title'] as const) expect(length(member[field]), field).toBe(LIMITS[field]);
      // Only parents carry a called word.
      if (member.role === 'admin' || member.called !== undefined) expect(length(member.called ?? ''), 'called').toBe(LIMITS.called);
    });
  }

  test('the house words', () => {
    for (const field of ['houseName', 'dailyTitle', 'coinName'] as const) expect(length(STRESS[field]), field).toBe(LIMITS[field]);
  });
});

describe("a look word's limit (#212)", () => {
  test('answers by kind: nav label 18, screen title and role word 24, currency word 16, house word its own', () => {
    expect(skinWordLimit('navHome')).toBe(18);
    expect(skinWordLimit('navKeeper')).toBe(18);
    expect(skinWordLimit('theOwlery')).toBe(24);
    expect(skinWordLimit('keepersDesk')).toBe(24);
    expect(skinWordLimit('coin')).toBe(16);
    expect(skinWordLimit('theShop')).toBe(16);
    expect(skinWordLimit('houseName')).toBe(LIMITS.houseName);
  });

  test('every other word: 1.5 times its default, rounded up, and at least the default plus 8', () => {
    // 'Nothing on your list today.' is 27: 1.5 times is 40.5.
    expect(skinWordLimit('tasksEmpty')).toBe(41);
    // 'letter' is 6: 9 is less than 6 + 8.
    expect(skinWordLimit('letter')).toBe(14);
  });

  test('a placeholder counts at its longest: a name at the name limit, a number at the stress wall\'s biggest', () => {
    // '{name} waits in the drawer.': 40 + 21 = 61.
    expect(skinWordLimit('mapInDrawer')).toBe(92);
    expect(skinWordProblems({ mapInDrawer: `{name} ${'x'.repeat(92 - 41)}` })).toEqual([]);
    expect(skinWordProblems({ mapInDrawer: `{name} ${'x'.repeat(92 - 40)}` })).toEqual(['mapInDrawer must be at most 92 characters (1.5 times its default, with its placeholders filled at their longest)']);
  });

  test('every skin key has a limit, no shorter than its default', () => {
    for (const key of SKIN_KEYS) expect(skinWordLimit(key), key).toBeGreaterThanOrEqual([...DEFAULT_SKIN[key]].length);
  });
});
