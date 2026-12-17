import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { navigation } from '../server/modules/index.ts';
import { readSkin, seedUsers, userId } from '../server/seed.ts';
import { BAR_LABELS } from '../client/src/nav.ts';
import { owleryCarrierName } from '../client/src/screens/Owlery.tsx';
import { familyOwlLine } from '../client/src/screens/Family.tsx';
import { weekLines } from '../client/src/screens/Profile.tsx';
import { bareName, DEFAULT_SKIN, inSentence, missingSkinKeys, resolveSkin, SKIN_KEYS, skinDelta, type Skin } from '../shared/skin.ts';
import { Masthead } from '../client/src/wall/front/Masthead.tsx';
import { KoinBadgeView } from '../client/src/wall/koin/KoinBadge.tsx';
import { WALL_DOCK } from '../client/src/wall/contract.ts';
import { currentSkin, setSkin, word, Word, wordBare, wordInSentence } from '../client/src/skin.ts';
import { Masthead as PortalMasthead, Wordmark } from '../client/src/ui.tsx';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';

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

describe('the coin follows a renamed coin', () => {
  test('a family that renames its coin sees the new name\'s last word as the short form', () => {
    expect(resolveSkin(null, { coinName: 'Credits' }).coin).toBe('Credits');
    expect(resolveSkin(null, { coinName: 'Oak Hollow Acorns' }).coin).toBe('Acorns');
  });

  test('a family config that restates the default coin keeps the short "Koin"', () => {
    expect(resolveSkin(null, { coinName: DEFAULT_SKIN.coinName }).coin).toBe(DEFAULT_SKIN.coin);
  });

  test('a look that names its own short coin keeps it under a renamed coin', () => {
    expect(resolveSkin({ coin: 'Pips' }, { coinName: 'Credits' }).coin).toBe('Pips');
  });
});

describe('a name mid-sentence', () => {
  test('drops a leading "The" to "the" (or drops it as an adjective), and leaves any other name alone', () => {
    expect(inSentence('The Burrow')).toBe('the Burrow');
    expect(inSentence('Oak House')).toBe('Oak House');
    expect(inSentence('Theodore Hall')).toBe('Theodore Hall');
    expect(bareName('The Burrow')).toBe('Burrow');
    expect(bareName('Oak House')).toBe('Oak House');
    setSkin({ houseName: 'The Oak House' });
    expect(wordInSentence('houseName')).toBe('the Oak House');
    expect(wordBare('houseName')).toBe('Oak House');
  });
});

/** A signed-in member's cookie on `app`, the way the session door writes one. */
function memberCookie(app: ReturnType<typeof createApp>, id: string): string {
  const raw = `${rid('skin')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db
    .query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), id, at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'skin-test');
  return `${COOKIE}=${raw}`;
}

describe('the served skin', () => {
  test('/api/session carries the family\'s words beside the branding, from one reading of the config', async () => {
    await withFamilyConfig({ houseName: 'The Oak House', coinName: 'Acorns', members: MEMBERS }, async (dir) => {
      const app = createApp(join(dir, 'test.sqlite'));
      try {
        seedUsers(app.db);
        const cookie = memberCookie(app, userId('Maya'));
        const res = await app.fetch(new Request('http://burrow.local/api/session', { headers: { host: 'burrow.local', cookie } }));
        expect(res.status).toBe(200);
        const body = (await res.json()) as { skin: Partial<Skin>; branding: Record<string, string> };
        expect(body.skin).toEqual({ houseName: 'The Oak House', coinName: 'Acorns', coin: 'Acorns' });
        expect(body.branding).toEqual({ houseName: 'The Oak House', dailyTitle: DEFAULT_SKIN.dailyTitle, coinName: 'Acorns' });
      } finally {
        app.db.close();
      }
    });
  });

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

describe('the server reads the skin', () => {
  test('again after the family config changes, without a restart', async () => {
    await withFamilyConfig({ houseName: 'The Oak House', members: MEMBERS }, (dir) => {
      const file = join(dir, 'family.json');
      expect(readSkin(file).houseName).toBe('The Oak House');
      writeFileSync(file, JSON.stringify({ houseName: 'The Elm House', members: MEMBERS }));
      const later = new Date(Date.now() + 5_000);
      utimesSync(file, later, later);
      expect(readSkin(file).houseName).toBe('The Elm House');
    });
  });
});

describe('server text a screen shows', () => {
  test('token scope labels name the family\'s house and coin', async () => {
    await withFamilyConfig({ houseName: 'The Oak House', coinName: 'Acorns', members: MEMBERS }, async (dir) => {
      const app = createApp(join(dir, 'test.sqlite'));
      try {
        seedUsers(app.db);
        const cookie = memberCookie(app, userId('Alex'));
        const res = await app.fetch(new Request('http://burrow.local/api/admin/scopes', { headers: { host: 'burrow.local', cookie } }));
        expect(res.status).toBe(200);
        const labels = new Map(((await res.json()) as { scope: string; label: string }[]).map((o) => [o.scope, o.label]));
        expect(labels.get('core:read')).toBe('The Oak House (core) — read');
        expect(labels.get('tasks:keeper')).toContain("never Acorns's gifts");
        expect(labels.get('owlery:keeper')).toBe("The Owlery · keeper's desk (acts for a Keeper)");
      } finally {
        app.db.close();
      }
    });
  });
});

describe('screens render the skin', () => {
  test('the portal and home wordmarks set the house name\'s last word apart, whatever the house is called', () => {
    // Today's markup, unchanged for the default house.
    expect(renderToStaticMarkup(createElement(PortalMasthead, {}))).toContain('<p class="wordmark">The <span class="drop">Burrow</span></p>');
    expect(renderToStaticMarkup(createElement(Wordmark, { name: word('houseName'), emphasis: 'bold' }))).toBe('The <b>Burrow</b>');

    setSkin({ houseName: 'The Oak House' });
    const portal = renderToStaticMarkup(createElement(PortalMasthead, {}));
    expect(portal).toContain('The Oak <span class="drop">House</span>');
    expect(portal).not.toContain('Burrow');
    expect(renderToStaticMarkup(createElement(Wordmark, { name: word('houseName'), emphasis: 'bold' }))).toBe('The Oak <b>House</b>');
    expect(renderToStaticMarkup(createElement(Wordmark, { name: 'Hollow', emphasis: 'bold' }))).toBe('<b>Hollow</b>');
  });

  test('the Owlery\'s letter and owl words come from the skin', () => {
    const athena = { user_id: 'u1', portrait: 1 as const, name: 'Athena', care: { resting: true, hungry: false, ruffled: false, flights: 2 } };
    expect(owleryCarrierName(null)).toBe('an owl');
    expect(familyOwlLine(athena).dd).toBe('is resting · 2 letters flown');
    // A look that renames only the letter keeps the default line around its word.
    setSkin({ letters: 'Test letters' });
    expect(familyOwlLine(athena).dd).toBe('is resting · 2 Test letters flown');
    // The line itself is the look's (#103): the whole care status and the Family line are skin words.
    setSkin({ ...TEST_SKIN, owleryCareResting: '{name} Test resting', owleryFamilyFlown: '{status} · {n} {letters} Test' });
    expect(owleryCarrierName(null)).toBe('Test anOwl');
    expect(familyOwlLine(athena).dd).toBe('Test resting · 2 Test letters Test');
  });

  test('a profile\'s week of activity names the map, the letters and the house in the skin\'s words', () => {
    const week = { start: '2026-12-07', reviews: 0, minutes: 0, letters: 2, copywork: 0, map: 1, other: 3 };
    expect(weekLines(week)).toEqual(['2 letters sent this week', '1 Map change this week', '3 other Burrow changes this week']);
    setSkin({ letters: 'holo-messages', theMapShort: 'the Plan', houseName: 'The Oak House' });
    expect(weekLines(week)).toEqual(['2 holo-messages sent this week', '1 Plan change this week', '3 other Oak House changes this week']);
  });

  test('the phone dock\'s short labels come from the skin', () => {
    expect([BAR_LABELS['/'], BAR_LABELS['/remembrall'], BAR_LABELS['/owlery']]).toEqual(['Today', 'Anki', 'Letters']);
    setSkin(TEST_SKIN);
    expect([BAR_LABELS['/'], BAR_LABELS['/remembrall'], BAR_LABELS['/owlery']]).toEqual(['Test dockHome', 'Test dockRemembrall', 'Test dockOwlery']);
  });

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
    expect(WALL_DOCK.find((d) => d.id === 'house')!.sub).toBe('Test theMapShort · lights · Test spells');
  });
});
