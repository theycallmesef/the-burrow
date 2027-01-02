// A look's words held to their limits and placeholders (#212): what verify-custom refuses, and a running server that only warns.
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createApp } from '../server/app.ts';
import { LOOKS_DIR, setLooksDir } from '../server/looks.ts';
import { verifyLooks } from '../tools/verify-custom.ts';
import { setEnv } from './fixtures/stress-house.ts';

const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-look-words-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

/** A family file with no house word set by the environment, and the look `clan` chosen or not. */
function familyFile(theme?: string): string {
  const path = join(tmp(), 'family.json');
  writeFileSync(path, JSON.stringify({ houseName: 'The Oak House', members: [{ name: 'Alex', username: 'alex', role: 'parent', glyph: '🧭', blurb: 'Keeps the keys' }] }));
  const before = setEnv({ BURROW_HOUSE_NAME: undefined, BURROW_DAILY_TITLE: undefined, BURROW_COIN_NAME: undefined, BURROW_THEME: theme, BURROW_FAMILY_CONFIG: path });
  cleanups.push(() => setEnv(before));
  return path;
}

/** A looks folder holding the default look and `clan`, whose skin is `skin`; the server reads it too. */
function looksDir(skin: Record<string, string>): string {
  const dir = tmp();
  for (const [path, body] of [['base/look.json', { title: 'The Burrow' }], ['clan/look.json', { title: 'Clan' }], ['clan/skin.json', skin]] as const) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(body));
  }
  setLooksDir(dir);
  cleanups.push(() => setLooksDir());
  return dir;
}

/** The messages, sorted: a look's words are checked in catalogue order. */
const messages = (issues: { message: string }[]) => issues.map((issue) => issue.message).sort();

/** A look breaking each rule once: a nav label of 19, a sentence past 1.5 times its default, a dropped placeholder, an invented one. */
const BROKEN = {
  navHome: 'x'.repeat(19),
  tasksEmpty: 'x'.repeat(42),
  mapInDrawer: 'The device waits in the drawer.',
  owleryCareResting: '{name} is resting on {perch}',
};

describe("verify-custom holds a look's words", () => {
  test('each broken word fails, naming the look, the key and why', () => {
    familyFile();
    expect(messages(verifyLooks(looksDir(BROKEN)))).toEqual([
      'looks/clan/skin.json: mapInDrawer drops {name}, which its default carries',
      'looks/clan/skin.json: navHome must be at most 18 characters (a nav label)',
      'looks/clan/skin.json: owleryCareResting invents {perch}, which nothing fills',
      'looks/clan/skin.json: tasksEmpty must be at most 41 characters (1.5 times its default)',
    ]);
  });

  test('at each limit, with the placeholders its screen fills, a look passes', () => {
    familyFile();
    const dir = looksDir({
      navHome: 'x'.repeat(18),
      tasksEmpty: 'x'.repeat(41),
      mapInDrawer: '{name} is in the drawer.',
      // The perch always fills {n} and {letters}; the Owlery's screens its own words, which a look may write out.
      perchWaiting: 'Open {thePerch}; {n} {letters} incoming',
      owleryFeedFailed: 'the charge did not reach your droid',
      houseName: 'Clan {surname}',
    });
    expect(verifyLooks(dir)).toEqual([]);
  });

  test('a role word past 24 and a currency word past 16 fail too', () => {
    familyFile();
    expect(messages(verifyLooks(looksDir({ theKeeper: 'x'.repeat(25), coin: 'x'.repeat(17) })))).toEqual([
      'looks/clan/skin.json: coin must be at most 16 characters (a currency word)',
      'looks/clan/skin.json: theKeeper must be at most 24 characters (a role word)',
    ]);
  });

  test('base and Star Wars pass', () => {
    familyFile();
    setLooksDir(LOOKS_DIR);
    expect(verifyLooks()).toEqual([]);
  });
});

describe('a server whose look breaks its words', () => {
  test('warns and keeps serving the look', async () => {
    looksDir(BROKEN);
    familyFile('clan');
    const app = createApp(':memory:');
    cleanups.push(() => app.db.close());
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { skin?: Record<string, string> };
    expect(body.skin?.navHome).toBe('x'.repeat(19));
    const said = warn.mock.calls.map((call) => String(call[0]));
    for (const key of Object.keys(BROKEN)) expect(said.some((line) => line.includes('looks/clan/skin.json') && line.includes(key)), key).toBe(true);
  });
});
