// The family file, the environment and the looks held to the length limits (#214):
// what verify-custom and the seed refuse, what the seed tidies, and a running server that only warns.
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { setLooksDir } from '../server/looks.ts';
import { allMigrations } from '../server/modules/index.ts';
import { readFamilyConfig, readSkin, seed } from '../server/seed.ts';
import { resetFamily } from '../tools/reset-family.ts';
import { verifyFamilyInUse, verifyFamilyJson, verifyHouseWordEnv, verifyLooks } from '../tools/verify-custom.ts';
import { setEnv } from './fixtures/stress-house.ts';

const NO_WORDS = { BURROW_HOUSE_NAME: undefined, BURROW_DAILY_TITLE: undefined, BURROW_COIN_NAME: undefined, BURROW_THEME: undefined };
const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });

const env = (values: Record<string, string | undefined>) => {
  const before = setEnv(values);
  cleanups.push(() => setEnv(before));
};

const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-family-limits-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

type Raw = Record<string, unknown> & { members: Record<string, unknown>[] };
const family = (): Raw => ({
  houseName: 'The Oak House',
  dailyTitle: 'The Daily Oak',
  coinName: 'Oak Koin',
  members: [
    { name: 'Alex', username: 'alex', role: 'parent', glyph: '🧭', blurb: 'Keeps the keys' },
    { name: 'Maya', username: 'maya', role: 'child', glyph: '🦊', blurb: 'Reads a lot' },
  ],
});

/** A family file on disk, which the seed and the server read, with no house word set by the environment. */
function familyFile(change: (file: Raw) => void = () => {}): string {
  const file = family();
  change(file);
  const path = join(tmp(), 'family.json');
  writeFileSync(path, JSON.stringify(file));
  env({ ...NO_WORDS, BURROW_FAMILY_CONFIG: path });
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

function seeded() {
  const db = openDb(':memory:', allMigrations());
  cleanups.push(() => db.close());
  seed(db);
  return db;
}

const messages = (issues: { message: string }[]) => issues.map((issue) => issue.message).join('\n');

describe('a family file over a limit is refused by verify-custom and the seed, naming the person or word', () => {
  const cases: [string, (f: Raw) => void, RegExp][] = [
    ['name', (f) => { f.members[1]!.name = `Maya ${'x'.repeat(36)}`; }, /\(?Maya x+\)?: name must be at most 40 characters/],
    ['blurb', (f) => { f.members[1]!.blurb = 'x'.repeat(41); }, /Maya.*: blurb must be at most 40 characters/],
    ['house name', (f) => { f.houseName = 'x'.repeat(41); }, /houseName must be at most 40 characters/],
    ['daily title', (f) => { f.dailyTitle = 'x'.repeat(41); }, /dailyTitle must be at most 40 characters/],
    ['coin name', (f) => { f.coinName = 'x'.repeat(41); }, /coinName must be at most 40 characters/],
  ];
  for (const [what, change, says] of cases) {
    test(what, () => {
      const path = familyFile(change);
      expect(messages(verifyFamilyJson(path))).toMatch(says);
      const db = openDb(':memory:', allMigrations());
      cleanups.push(() => db.close());
      expect(() => seed(db)).toThrow(says);
      expect(db.query('SELECT 1 FROM users').all()).toEqual([]);
    });
  }

  test('at each limit, counted once tidied, it passes both', () => {
    const path = familyFile((f) => {
      f.houseName = f.dailyTitle = f.coinName = '🦊'.repeat(40);
      Object.assign(f.members[1]!, { name: `  ${'x'.repeat(40)} `, blurb: `${'x'.repeat(20)}\r\n${'x'.repeat(19)}` });
    });
    expect(verifyFamilyJson(path)).toEqual([]);
    expect(() => seeded()).not.toThrow();
  });

  test('the file the house reads is checked when it is not one of those in data/', () => {
    familyFile((f) => { f.coinName = 'x'.repeat(41); });
    expect(messages(verifyFamilyInUse())).toContain('coinName must be at most 40 characters');
    env({ BURROW_FAMILY_CONFIG: join(import.meta.dir, '../data/family.json') });
    expect(verifyFamilyInUse()).toEqual([]);
  });

  test('the file the house reads may not say it is the stress family, whose passwords are public', () => {
    const stress = readFileSync(join(import.meta.dir, '../data/family.stress.json'), 'utf8');
    familyFile((f) => { Object.assign(f, JSON.parse(stress)); });
    expect(messages(verifyFamilyInUse())).toContain('"stress" belongs only in data/family.stress.json');
  });

  test('bun run seed leaves no empty database behind, which Docker would start as a house', () => {
    const path = familyFile((f) => { f.coinName = 'x'.repeat(41); });
    const db = join(dirname(path), 'burrow.sqlite');
    const run = Bun.spawnSync([process.execPath, 'server/seed.ts'], { cwd: join(import.meta.dir, '..'), env: { ...process.env, BURROW_DB: db } });
    expect(run.exitCode).not.toBe(0);
    expect(run.stderr.toString()).toContain('coinName must be at most 40 characters');
    expect(existsSync(db)).toBe(false);
  });

  test('reset-family refuses it before it touches the database', async () => {
    const path = familyFile((f) => { f.coinName = 'x'.repeat(41); });
    const db = join(dirname(path), 'burrow.sqlite');
    writeFileSync(db, 'the old house');
    await expect(resetFamily(db, { configPath: path, yes: true, skipServerCheck: true })).rejects.toThrow(/coinName/);
    expect(await Bun.file(db).text()).toBe('the old house');
  });
});

describe('a house word from the environment', () => {
  for (const [name, field] of [['BURROW_HOUSE_NAME', 'houseName'], ['BURROW_DAILY_TITLE', 'dailyTitle'], ['BURROW_COIN_NAME', 'coinName']] as const) {
    test(`${name} over the limit is caught by verify-custom and the seed`, () => {
      familyFile();
      expect(verifyHouseWordEnv()).toEqual([]);
      env({ [name]: 'x'.repeat(41) });
      const says = `${name}: ${field} must be at most 40 characters`;
      expect(messages(verifyHouseWordEnv())).toBe(says);
      expect(() => seeded()).toThrow(says);
    });
  }
});

describe("a look's house words", () => {
  const says = 'looks/clan/skin.json: houseName must be at most 40 characters';

  test('one that only passes 40 once {surname} is filled fails verify-custom, whichever look is on', () => {
    looksDir({ houseName: 'Clan {surname}' });
    const dir = looksDir({ houseName: 'Clan {surname}' });
    const path = familyFile((f) => { f.surname = 'x'.repeat(35); });
    expect(verifyLooks(dir)).toEqual([]);
    writeFileSync(path, JSON.stringify({ ...family(), surname: 'x'.repeat(36) }));
    expect(messages(verifyLooks(dir))).toContain(says);
  });

  test('the daily title and coin name are held too', () => {
    const dir = looksDir({ dailyTitle: 'x'.repeat(41), coinName: 'x'.repeat(41) });
    familyFile();
    expect(messages(verifyLooks(dir))).toMatch(/dailyTitle must be[^]*coinName must be/);
  });

  test('the seed refuses the chosen look, and not one the house does not wear', () => {
    looksDir({ houseName: 'Clan {surname}' });
    familyFile((f) => { f.surname = 'x'.repeat(36); });
    expect(() => seeded()).not.toThrow();
    env({ BURROW_THEME: 'clan' });
    expect(() => seeded()).toThrow(says);
  });
});

test('the seed trims names and blurbs and joins line breaks to one line; a zone still finds its owner', () => {
  familyFile((f) => {
    f.members[1] = { ...f.members[1], name: ' Maya\r\nRose ', blurb: ' Reads \n\n a lot\u2028daily ' };
    f.zones = [['Kitchen', [' Maya\r\nRose ']]];
  });
  const db = seeded();
  expect(db.query('SELECT name, blurb FROM users WHERE username = ?').get('maya')).toEqual({ name: 'Maya Rose', blurb: 'Reads a lot daily' });
  const zone = db.query<{ who: string }, []>("SELECT who FROM tasks_tasks WHERE id = 'task_seed_zone_0'").get()!;
  expect(JSON.parse(zone.who)).toHaveLength(1);
});

describe('a server whose house words go over the limit', () => {
  test('warns once for each change and keeps serving', async () => {
    const path = familyFile();
    const app = createApp(':memory:');
    cleanups.push(() => app.db.close());
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    cleanups.push(() => warn.mockRestore());
    const panel = async () => {
      const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
      expect(res.status).toBe(200);
      return ((await res.json()) as { branding: { houseName: string } }).branding.houseName;
    };
    const said = () => warn.mock.calls.map((call) => String(call[0])).filter((line) => line.includes('houseName must be at most 40 characters'));

    expect(await panel()).toBe('The Oak House');
    expect(said()).toEqual([]);
    writeFileSync(path, JSON.stringify({ ...family(), houseName: 'x'.repeat(41) }));
    const later = new Date(Date.now() + 5_000);
    utimesSync(path, later, later);
    expect(await panel()).toBe('x'.repeat(41));
    expect(await panel()).toBe('x'.repeat(41));
    expect(said()).toHaveLength(1);
    expect(readSkin().houseName).toBe('x'.repeat(41));
  });

  test('starts with a family file over every limit: only the seed refuses it', () => {
    const path = familyFile((f) => { f.houseName = 'x'.repeat(41); f.members[1]!.name = 'x'.repeat(41); });
    expect(() => readFamilyConfig(path)).toThrow();
    const db = join(dirname(path), 'burrow.sqlite');
    const run = Bun.spawnSync([process.execPath, '-e', "const { createApp } = await import('./server/app.ts'); createApp(); console.log('open');"], {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, BURROW_DB: db },
    });
    expect(run.stderr.toString()).not.toContain('must be at most');
    expect(run.stdout.toString()).toContain('open');
    expect(existsSync(db)).toBe(true);
  });
});
