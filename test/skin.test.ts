import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { navigation } from '../server/modules/index.ts';
import { seedUsers } from '../server/seed.ts';
import { DEFAULT_SKIN, missingSkinKeys, resolveSkin, SKIN_KEYS, skinDelta, type Skin } from '../shared/skin.ts';
import { Masthead } from '../client/src/wall/front/Masthead.tsx';
import { KoinBadgeView } from '../client/src/wall/koin/KoinBadge.tsx';
import { WALL_DOCK } from '../client/src/wall/contract.ts';
import { currentSkin, setSkin, word, Word } from '../client/src/skin.ts';
import { findSkinLiterals, verifySkinLiterals, verifySkins } from '../tools/verify-custom.ts';

// A look no house wears: every word differs from the default, so a test can tell which one won.
const TEST_SKIN: Skin = Object.fromEntries(SKIN_KEYS.map((key) => [key, `Test ${key}`])) as Skin;

function withFamilyConfig<T>(config: object, run: (dir: string) => Promise<T> | T): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-skin-test-'));
  const file = join(dir, 'family.json');
  writeFileSync(file, JSON.stringify(config));
  const prev = process.env.BURROW_FAMILY_CONFIG;
  process.env.BURROW_FAMILY_CONFIG = file;
  return Promise.resolve(run(dir)).finally(() => {
    if (prev === undefined) delete process.env.BURROW_FAMILY_CONFIG;
    else process.env.BURROW_FAMILY_CONFIG = prev;
    rmSync(dir, { recursive: true, force: true });
  });
}

const MEMBERS = [
  { name: 'Alex', username: 'alex', role: 'admin', glyph: '🧭', sort: 10 },
  { name: 'Maya', username: 'maya', role: 'member', glyph: '🦊', sort: 20 },
];

afterEach(() => setSkin(null));

describe('the skin resolves', () => {
  test('the family branding words win over the skin; every other word is the skin\'s', () => {
    const skin = resolveSkin(TEST_SKIN, { houseName: 'The Oak House', coinName: 'Acorns' });
    expect(skin.houseName).toBe('The Oak House');
    expect(skin.coinName).toBe('Acorns');
    expect(skin.dailyTitle).toBe('Test dailyTitle');
    expect(skin.theOwlery).toBe('Test theOwlery');
  });

  test('a skin missing a key falls back to the default word for it', () => {
    const { theOwlery: _dropped, ...partial } = TEST_SKIN;
    const skin = resolveSkin(partial);
    expect(skin.theOwlery).toBe(DEFAULT_SKIN.theOwlery);
    expect(skin.thePensieve).toBe('Test thePensieve');
    expect(missingSkinKeys(partial)).toEqual(['theOwlery']);
  });

  test('no skin and no branding is the default skin, word for word', () => {
    expect(resolveSkin(null)).toEqual({ ...DEFAULT_SKIN });
  });
});

describe('the served skin', () => {
  test('/api/panel carries the words that differ from the default skin, family config winning', async () => {
    await withFamilyConfig({ houseName: 'The Oak House', dailyTitle: 'The Daily Oak', members: MEMBERS }, async (dir) => {
      const app = createApp(join(dir, 'test.sqlite'));
      try {
        seedUsers(app.db);
        const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
        expect(res.status).toBe(200);
        const body = (await res.json()) as { skin: Partial<Skin> };
        // Not set by this family: the default word, which the client fills in itself.
        expect(body.skin).toEqual({ houseName: 'The Oak House', dailyTitle: 'The Daily Oak' });
        setSkin(body.skin);
        expect(word('houseName')).toBe('The Oak House');
        expect(word('coinName')).toBe(DEFAULT_SKIN.coinName);
      } finally {
        app.db.close();
      }
    });
  });

  test('a house on the default words is served no skin field, so its payload is unchanged', async () => {
    await withFamilyConfig({ members: MEMBERS }, async (dir) => {
      const app = createApp(join(dir, 'test.sqlite'));
      try {
        seedUsers(app.db);
        const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
        expect('skin' in ((await res.json()) as object)).toBe(false);
      } finally {
        app.db.close();
      }
    });
    expect(skinDelta(DEFAULT_SKIN)).toEqual({});
  });

  test('the env branding words win over the family config', async () => {
    const prev = process.env.BURROW_COIN_NAME;
    process.env.BURROW_COIN_NAME = 'Pebbles';
    try {
      await withFamilyConfig({ coinName: 'Acorns', members: MEMBERS }, async (dir) => {
        const app = createApp(join(dir, 'test.sqlite'));
        try {
          seedUsers(app.db);
          const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
          expect(((await res.json()) as { skin: Partial<Skin> }).skin.coinName).toBe('Pebbles');
        } finally {
          app.db.close();
        }
      });
    } finally {
      if (prev === undefined) delete process.env.BURROW_COIN_NAME;
      else process.env.BURROW_COIN_NAME = prev;
    }
  });

  test('navigation labels come from the skin', () => {
    const labels = (skin?: Skin) =>
      Object.fromEntries(navigation(undefined, { admin: true, family: true }, skin).map((item) => [item.href, item.label]));
    const themed = labels(TEST_SKIN);
    expect(themed['/owlery']).toBe('Test navOwlery');
    expect(themed['/map']).toBe('Test navMap');
    expect(themed['/admin']).toBe('Test navKeeper');
    expect(themed['/']).toBe('Test navHome');
    const plain = labels();
    expect(plain['/owlery']).toBe('The Owlery');
    expect(plain['/map']).toBe("Marauder's Map");
    expect(plain['/admin']).toBe('Keeper');
  });
});

describe('the client lookup', () => {
  test('reads the default skin until a payload sets one', () => {
    expect(word('theOwlery')).toBe('the Owlery');
    expect(Word('theOwlery')).toBe('The Owlery');
    setSkin(TEST_SKIN);
    expect(word('theOwlery')).toBe('Test theOwlery');
    setSkin({ theOwlery: 'the Letterbox', bogus: 'ignored', thePensieve: 42 });
    expect(word('theOwlery')).toBe('the Letterbox');
    expect(Word('theOwlery')).toBe('The Letterbox');
    expect(word('thePensieve')).toBe(DEFAULT_SKIN.thePensieve);
    expect('bogus' in currentSkin()).toBe(false);
  });
});

describe('screens render the skin', () => {
  test('the front page masthead, the coin badge and the dock read their words from the skin', () => {
    const plain = renderToStaticMarkup(createElement(Masthead, {}));
    expect(plain).toContain('The Daily Burrow');
    const plainBadge = renderToStaticMarkup(createElement(KoinBadgeView, { koin: { balance: 3, waiting: 0, newest: null }, name: 'Maya', arriving: { seq: 1, amount: 2 } }));
    expect(plainBadge).toContain('<small>Koin</small>');
    expect(WALL_DOCK.find((d) => d.id === 'house')!.sub).toBe('the Map · lights · spells');

    setSkin(TEST_SKIN);
    const themed = renderToStaticMarkup(createElement(Masthead, {}));
    expect(themed).toContain('Test dailyTitle');
    expect(themed).not.toContain('The Daily Burrow');
    const themedBadge = renderToStaticMarkup(createElement(KoinBadgeView, { koin: { balance: 3, waiting: 0, newest: null }, name: 'Maya', arriving: { seq: 1, amount: 2 } }));
    expect(themedBadge).toContain('<small>Test coin</small>');
    expect(themedBadge).not.toContain('>Koin<');
    expect(WALL_DOCK.find((d) => d.id === 'house')!.sub).toBe('the Map · lights · Test spells');
  });
});

describe('verify-custom guards the skin', () => {
  test('passes on the repository: every skin is whole and no client file writes a guarded name', () => {
    expect(verifySkins()).toEqual([]);
    expect(verifySkinLiterals()).toEqual([]);
  });

  test('fails when a skin is missing a key', () => {
    const { theOwlery: _dropped, ...partial } = TEST_SKIN;
    const issues = verifySkins({ default: DEFAULT_SKIN, broken: partial });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.check).toBe('skin');
    expect(issues[0]!.message).toContain('"broken"');
    expect(issues[0]!.message).toContain('"theOwlery"');
  });

  test('fails when a client file writes a module or role name as a literal again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'burrow-skin-literal-'));
    try {
      const file = join(dir, 'Screen.tsx');
      writeFileSync(
        file,
        [
          "export const help = `Ask the Keeper first`;",
          "export function Screen() { return <h1>The Marauder&apos;s Map</h1>; }",
        ].join('\n'),
      );
      const issues = verifySkinLiterals(dir, [file]);
      expect(issues.map((i) => i.check)).toEqual(['skin', 'skin']);
      expect(issues[0]!.message).toContain('"Keeper"');
      expect(issues[1]!.message).toContain("\"Marauder's Map\"");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('class names, routes, identifiers, imports and comments are not names a person reads', () => {
    const source = [
      "import { KeeperMap } from './KeeperMap.tsx';",
      '// The Owlery is drawn here.',
      "export const css = 'map-spells-strip owlery-card';",
      "export const path = '/api/m/pensieve/faces';",
      'export function generateIlluminatorSet() { return KeeperMap; }',
      "export const help = <p className=\"pensieve-ring\">{'not a name'}</p>;",
    ].join('\n');
    expect(findSkinLiterals('Fixture.tsx', source)).toEqual([]);
  });
});
