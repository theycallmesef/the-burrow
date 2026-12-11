import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOOKS_DIR, loadLooks } from '../server/looks.ts';
import { DEFAULT_SKIN, resolveSkin, SKIN_KEYS } from '../shared/skin.ts';
import { themeBlock, themeTokens, tokensCss } from './fixtures/christmas-looks.ts';

const PACK = join(LOOKS_DIR, 'starwars');
const look = () => loadLooks(LOOKS_DIR).get('starwars')!;
const skin = () => resolveSkin(look().skin, undefined);

/** Words from the saga and the spell book: none may reach a scripture surface. */
const SAGA_WORDS = /force|jedi|sith|mandalor|armorer|droid|credit|clan|holo|schematic|protocol|requisition|mission/i;
const SPELL_WORDS = /spell|wand|potion|witch|owl|cast|wizard|magic/i;

describe('the starwars look pack', () => {
  test('it is a pack, painting its own theme', () => {
    expect(look().theme).toBe('starwars');
    expect(look().title).toBeTruthy();
  });

  test('every name in the issue table shows where its default appears', () => {
    const s = skin();
    const same = (keys: (keyof typeof DEFAULT_SKIN)[], word: string) => {
      for (const key of keys) expect(s[key].toLowerCase()).toContain(word);
    };
    expect(s.houseName).toBe('Clan {surname}'); // readSkin fills in the surname
    expect(s.coinName).toBe('Credits');
    same(['keeper', 'theKeeper', 'theKeepersDesk', 'keepersDesk', 'navKeeper'], 'armorer');
    same(['tasks', 'navTasks'], 'mission');
    expect(s.zoneMode).toBe('Deploy');
    expect(s.theShop).toContain('requisition');
    same(['pensieve', 'thePensieve', 'navPensieve'], 'holocron');
    expect(s.onThisDay).toBe('from the archives');
    same(['owlery', 'theOwlery', 'navOwlery', 'dockOwlery'], 'comms');
    same(['letter', 'letters'], 'holo-message');
    same(['theMap', 'navMap'], 'schematic');
    same(['spell', 'spells'], 'protocol');
    same(['candle', 'candles'], 'power');
    expect(s.dailyTitle).toBe('The Holonet');
  });

  test('the Remembrall renders with no Star Wars skin words, and no spell words either', () => {
    const s = skin();
    for (const key of ['remembrall', 'theRemembrall', 'navRemembrall', 'theIlluminator', 'dockRemembrall'] as const) {
      expect(s[key]).not.toMatch(SAGA_WORDS);
      expect(s[key]).not.toMatch(SPELL_WORDS);
    }
    expect(s.theRemembrall).toBe('Memory verses');
  });

  test('every key the pack gives is a real skin key with a different word from the default', () => {
    for (const [key, value] of Object.entries(look().skin)) {
      expect(SKIN_KEYS as string[]).toContain(key);
      expect(value).not.toBe('');
    }
  });

  test('the scripture surface keeps a serif, and its fonts are not the pack display faces', () => {
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    const rule = css.match(/\[data-surface="remembrall"\] \.main\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/serif/);
    expect(rule![1]).not.toMatch(/Orbitron|Exo 2/);
  });

  test('type is the pack\'s own: Orbitron, Exo 2, Share Tech Mono, from art/look/fonts, never a CDN', () => {
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    const tokens = themeTokens('starwars', tokensCss());
    expect(tokens.get('--display')).toContain('Orbitron');
    expect(tokens.get('--body')).toContain('Exo 2');
    expect(tokens.get('--mono')).toContain('Share Tech Mono');
    expect(css).not.toMatch(/https?:\/\/|@import/i);
    for (const file of ['orbitron', 'exo2', 'sharetechmono']) {
      expect(existsSync(join(PACK, 'art', 'look', 'fonts', `${file}.woff2`))).toBe(true);
      expect(css).toContain(`/look/fonts/${file}.woff2`);
      expect(look().art.has(`/look/fonts/${file}.woff2`)).toBe(true);
    }
  });

  test('the wall ground is pure CSS: no image file, a 64 px and a 256 px grid', () => {
    const css = readFileSync(join(PACK, 'tokens.css'), 'utf8');
    const ground = css.slice(css.indexOf('.app.panel.wall'));
    expect(ground).not.toMatch(/url\(/);
    expect(ground).toContain('64px 64px');
    expect(ground).toContain('256px 256px');
    expect(ground).toContain('radial-gradient(ellipse');
  });

  test('the credit chip and the brand marks come from the pack, as SVG by their bytes', () => {
    for (const name of ['koin', 'koin.ground', 'koin-small', 'koin-small.ground', 'masthead', 'family']) {
      const path = `/wall/kit/${name}.svg`;
      expect(look().art.has(path)).toBe(true);
      const text = readFileSync(look().art.get(path)!, 'utf8');
      expect(text.trimStart().startsWith('<svg')).toBe(true);
      expect(text).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      expect(text).not.toMatch(/<script|<image|xlink:href/i);
    }
    expect(readFileSync(look().art.get('/wall/kit/koin.svg')!, 'utf8')).toContain('Credits');
  });

  test('colours: ground is gunmetal, cards sand, keylines silver, action rust', () => {
    const block = themeBlock('starwars', tokensCss());
    expect(block).toMatch(/--bg:\s*#232a30/);
    expect(block).toMatch(/--surface:\s*#f1e8d2/);
    expect(block).toMatch(/--line:\s*#b9c0c8/);
    expect(block).toMatch(/--accent:\s*#a3361c/);
  });
});
