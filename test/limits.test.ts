// The one list of length limits and its check (#209), and the stress family held to sit exactly at each.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { calledValue } from '../server/lib/person-words.ts';
import { titleProblem } from '../shared/glyph.ts';
import { STRESS_GROCERIES, STRESS_SPELL, stressCalendarEventRecords, stressCountdowns, stressDinners, stressFaceNames } from '../server/demo/stress.ts';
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
  countdown_name: 'countdown_name must be at most 40 characters',
  event_title: 'event_title must be at most 120 characters',
  dish: 'dish must be at most 60 characters',
  spell_name: 'spell_name must be at most 80 characters',
  spell_glyph: 'spell_glyph must be at most 8 characters',
  face_name: 'face_name must be at most 24 characters',
  username: 'username must be at most 40 characters',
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

  test('every limit in the list has a stress value that fills it', () => {
    const filled: Record<LimitedField, string[]> = {
      name: STRESS.members.map((m) => m.name),
      blurb: STRESS.members.map((m) => m.blurb),
      title: STRESS.members.map((m) => m.title),
      called: STRESS.members.flatMap((m) => m.called ?? []),
      houseName: [STRESS.houseName],
      dailyTitle: [STRESS.dailyTitle],
      coinName: [STRESS.coinName],
      item: STRESS_GROCERIES.map((i) => i.name),
      qty_note: STRESS_GROCERIES.map((i) => i.qty_note),
      countdown_name: stressCountdowns('2027-01-01').map((c) => c.label),
      event_title: stressCalendarEventRecords('2027-01-01', '2027-01-08', 'UTC').map((e) => e.title),
      dish: stressDinners(['2027-01-01']).map((d) => d.dish),
      spell_name: [STRESS_SPELL.display_name],
      spell_glyph: [STRESS_SPELL.glyph],
      face_name: stressFaceNames('Bartholomew', 8),
      username: STRESS.members.map((m) => m.username),
    };
    for (const [field, values] of Object.entries(filled) as [LimitedField, string[]][]) {
      expect(values.some((value) => length(value) === LIMITS[field]), field).toBe(true);
    }
  });
});

describe('the inputs of #295 read their limits from the one list', () => {
  const ROOT = join(import.meta.dir, '..');
  const FILES = [
    'client/src/screens/wall-settings/CountdownsSection.tsx',
    'client/src/screens/wall-settings/DinnerSection.tsx',
    'client/src/screens/wall-settings/FacesSection.tsx',
    'client/src/screens/KeeperMap.tsx',
    'client/src/screens/AddPerson.tsx',
    'client/src/wall/views/add-event/WallAddEvent.tsx',
  ];
  for (const file of FILES) {
    test(file, () => {
      const text = readFileSync(join(ROOT, file), 'utf8');
      expect(text.match(/maxLength=\{\s*\d/g), 'a written-out maxLength').toBeNull();
      expect(text.match(/\bmax=\{\s*\d/g), 'a written-out keyboard max').toBeNull();
    });
  }

  test('no module keeps its own copy of these limits', () => {
    const gone = ['NAME_MAX', 'EVENT_TITLE_MAX', 'DISH_MAX', 'DISH_LETTERS', 'TITLE_MAX', 'MAX_NAME', 'USERNAME_MAX'];
    for (const file of ['server/modules/calendar/countdowns.ts', 'server/modules/calendar/types.ts', 'server/modules/grocery/dinner.ts', 'server/modules/pensieve/faces.ts', 'shared/account.ts', 'client/src/screens/wall-settings/dinner-days.ts', 'client/src/wall/views/add-event/flow.ts']) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const name of gone) expect(new RegExp(`\\b${name}\\b`).test(text), `${file}: ${name}`).toBe(false);
    }
  });
});

describe('a table that holds a limit in its CHECK holds the one in the list (#295)', () => {
  // SQL cannot read shared/limits.ts, so these migrations write the number out; this holds them the same.
  const ROOT = join(import.meta.dir, '..');
  for (const [file, pattern, field] of [
    ['server/modules/calendar/003_countdowns.sql', /length\(trim\(name\)\) BETWEEN 1 AND (\d+)/, 'countdown_name'],
    ['server/modules/grocery/003_dinner.sql', /length\(dish\) BETWEEN 1 AND (\d+)/, 'dish'],
  ] as const) {
    test(`${file}: ${field}`, () => {
      expect(Number(readFileSync(join(ROOT, file), 'utf8').match(pattern)?.[1])).toBe(LIMITS[field]);
    });
  }
});
