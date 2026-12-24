// The coin setting with the stress family (#164): a long name, amount or title is set in whole words.
// How it is drawn was checked in a browser; these hold the markup and the rules that make it so.
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GirlPicker } from '../client/src/screens/wall-settings/koin/KoinParts.tsx';
import type { KoinGirl } from '../client/src/screens/wall-settings/koin/koin-client.ts';
import { longestWord } from '../client/src/screens/wall-settings/long-words.ts';
import { SettingShell } from '../client/src/screens/wall-settings/SettingShell.tsx';
import { setSkin } from '../client/src/skin.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import { STRESS } from './fixtures/stress-family.ts';

const css = (path: string) => readFileSync(join(import.meta.dir, '../client/src/screens/wall-settings', path), 'utf8');
const girls = (names: string[]): KoinGirl[] => names.map((name, i) => ({ id: `u${i}`, name, glyph: '', earns: true, balance: STRESS.balances[i] ?? 0, history: [] }));
const picker = (names: string[]) => renderToStaticMarkup(createElement(GirlPicker, { girls: girls(names), picked: 'u0', onPick: () => {}, note: 'balance' }));

describe('the coin setting with long names (#164)', () => {
  test('a word ends at a space or after a hyphen', () => {
    expect([longestWord('Maya'), longestWord('Worthington-Barnes'), longestWord('Leopold Archibald'), longestWord('')]).toEqual([4, 12, 9, 0]);
  });

  test('the kids to pick from take wide buttons when one name has a long word, and keep the small ones when none has', () => {
    expect(picker(STRESS.earners.map((m) => m.name))).toContain('data-long');
    expect(picker(['Maya', 'Leo', 'Nora', 'Eli'])).not.toContain('data-long');
    expect(picker(['Alexander', 'Leo'])).toContain('data-long');
  });

  test('a title with a long word takes the smaller letters on a phone; a short title does not', () => {
    const setting = { id: 'coin', label: 'coinName', status: { key: 'wallKoinAsks', tone: 'ok' } } as unknown as WallSettingView;
    const shell = () => renderToStaticMarkup(createElement(SettingShell, { setting, go: () => {}, children: null }));
    try {
      setSkin({ ...DEFAULT_SKIN, coinName: STRESS.coinName });
      expect(shell()).toContain('data-long');
      setSkin({ ...DEFAULT_SKIN });
      expect(shell()).not.toContain('data-long');
    } finally { setSkin({ ...DEFAULT_SKIN }); }
  });

  test('the stacked buttons outrank button.btn, whose flex row set their words one letter a line', () => {
    const koin = css('koin/koin-settings.css');
    expect(koin).toMatch(/\.btn\.koin-girl \{ display: grid;/);
    expect(koin).toMatch(/\.btn\.koin-picture \{ display: grid;/);
  });

  test('On and Off are never squeezed, and the tabs wrap rather than running off the edge', () => {
    expect(css('koin/koin-settings.css')).toMatch(/\.koin-switch-word \{ flex: none;/);
    expect(css('hub.css')).toMatch(/\.coin-tabs \{ display: flex; flex-wrap: wrap;/);
  });
});
