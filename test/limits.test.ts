// The one list of length limits and its check (#209), and the stress family held to sit exactly at each.
import { describe, expect, test } from 'bun:test';
import { calledValue } from '../server/lib/person-words.ts';
import { titleProblem } from '../shared/glyph.ts';
import { STRESS_GROCERIES } from '../server/demo/stress.ts';
import { charsLeftOf, hintWithin, LIMITS, tooLong, type LimitedField } from '../shared/limits.ts';
import { STRESS } from './fixtures/stress-family.ts';

const says: Record<LimitedField, string> = {
  name: 'name must be at most 40 characters',
  blurb: 'blurb must be at most 40 characters',
  title: 'title must be at most 32 characters',
  called: 'called must be at most 24 characters',
  houseName: 'houseName must be at most 40 characters',
  dailyTitle: 'dailyTitle must be at most 40 characters',
  coinName: 'coinName must be at most 40 characters',
  item: 'item must be at most 60 characters',
  qty_note: 'qty_note must be at most 40 characters',
  deck_name: 'deck_name must be at most 80 characters',
  preset_name: 'preset_name must be at most 80 characters',
  reference: 'reference must be at most 120 characters',
  card_field: 'card_field must be at most 20000 characters',
  verse: 'verse must be at most 20000 characters',
  question: 'question must be at most 300 characters',
  answer: 'answer must be at most 2000 characters',
  paint_prompt: 'paint_prompt must be at most 300 characters',
  esv_reference: 'esv_reference must be at most 200 characters',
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

describe('the "n left" hint: within 10 up to a limit of 200, within 10% above (#293)', () => {
  test('how close it shows', () => {
    expect([40, 200, 201, 2_000, 20_000].map(hintWithin)).toEqual([10, 10, 20, 200, 2_000]);
  });

  for (const [most, within] of [[40, 10], [200, 10], [2_000, 200], [20_000, 2_000]] as const) {
    test(`a limit of ${most}`, () => {
      expect(charsLeftOf(most, 'x'.repeat(most - within - 1))).toBeNull();
      expect(charsLeftOf(most, 'x'.repeat(most - within))).toBe(within);
      expect(charsLeftOf(most, 'x'.repeat(most - 1))).toBe(1);
      expect(charsLeftOf(most, 'x'.repeat(most))).toBe(0);
      expect(charsLeftOf(most, 'x'.repeat(most + 3))).toBe(0);
    });
  }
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

  test('the grocery list: every item at its limit, and its notes', () => {
    for (const item of STRESS_GROCERIES) expect([length(item.name), length(item.qty_note)], item.name).toEqual([LIMITS.item, LIMITS.qty_note]);
  });

  test('every limit the stress set fills has a stress value at it', () => {
    // The Remembrall's limits (#297) are typed by a parent, not filled by the stress house.
    type Unfilled = 'deck_name' | 'preset_name' | 'reference' | 'card_field' | 'verse' | 'question' | 'answer' | 'paint_prompt' | 'esv_reference';
    const filled: Record<Exclude<LimitedField, Unfilled>, string[]> = {
      name: STRESS.members.map((m) => m.name),
      blurb: STRESS.members.map((m) => m.blurb),
      title: STRESS.members.map((m) => m.title),
      called: STRESS.members.flatMap((m) => m.called ?? []),
      houseName: [STRESS.houseName],
      dailyTitle: [STRESS.dailyTitle],
      coinName: [STRESS.coinName],
      item: STRESS_GROCERIES.map((i) => i.name),
      qty_note: STRESS_GROCERIES.map((i) => i.qty_note),
    };
    for (const [field, values] of Object.entries(filled) as [Exclude<LimitedField, Unfilled>, string[]][]) {
      expect(values.some((value) => length(value) === LIMITS[field]), field).toBe(true);
    }
  });
});
