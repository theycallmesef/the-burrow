// The stress family (#143): its members at their lengths, the child with nothing,
// the fixture that seeds it, and the check that holds its file to the app's limits.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STRESS, STRESS_FAMILY_FILE } from './fixtures/stress-family.ts';
import { setEnv, stressHouse } from './fixtures/stress-house.ts';
import { openDb } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { allMigrations } from '../server/modules/index.ts';
import { seed, seedUsers } from '../server/seed.ts';
import { KOIN_MOST_BY_HAND, KOIN_MOST_PAY } from '../server/modules/tasks/koin-pay.ts';
import { LIMITS } from '../shared/limits.ts';
import { SHOP_MOST_PRICE, SHOP_MOST_WAITING } from '../shared/koin-shop.ts';
import { rebuildStressHouse, stressEnv, stressLook } from '../tools/stress.ts';
import { verifyFamilyJson } from '../tools/verify-custom.ts';

const length = (text: string) => [...text].length;

/** What verify-custom says of a repo root holding the demo family and `files` (name under data/ → contents). */
const rootProblems = (files: Record<string, string>): string[] => {
  const root = mkdtempSync(join(tmpdir(), 'burrow-stress-root-'));
  try {
    mkdirSync(join(root, 'data'));
    writeFileSync(join(root, 'data/family.json'), readFileSync(join(import.meta.dir, '../data/family.json')));
    for (const [name, body] of Object.entries(files)) writeFileSync(join(root, 'data', name), body);
    return verifyFamilyJson(undefined, root).map((issue) => issue.message);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('the stress house', () => {
  let house: Awaited<ReturnType<typeof stressHouse>>;
  // Eighteen passwords and PINs are hashed for real: slow on a busy machine.
  beforeAll(async () => { house = await stressHouse(); }, 60_000);
  afterAll(() => house.close());

  type Person = { name: string; title: string | null; blurb: string | null; role: string };
  const people = () => house.get<Person[]>('/api/admin/people', STRESS.parents[0]);

  test('two parents and seven children, every name, blurb and title at its limit', async () => {
    const all = await people();
    expect(all.map((p) => p.role).sort()).toEqual([...Array(2).fill('admin'), ...Array(7).fill('member')]);
    for (const p of all) expect([length(p.name), length(p.title!), length(p.blurb!)], p.name).toEqual([LIMITS.name, LIMITS.title, LIMITS.blurb]);
    expect(new Set(all.map((p) => p.name)).size).toBe(9);
  });

  test('the house name, daily title and coin name are at their limits on the portal and the wall', async () => {
    for (const body of [await house.get<any>('/api/session', STRESS.parents[0]), await house.get<any>('/api/panel')]) {
      const { houseName, dailyTitle, coinName } = body.branding;
      expect([houseName, dailyTitle, coinName].map(length)).toEqual([LIMITS.houseName, LIMITS.dailyTitle, LIMITS.coinName]);
    }
  });

  test('every member signs in with the username and password in the file', async () => {
    for (const member of STRESS.members) expect((await house.signIn(member)).status, member.name).toBe(200);
  }, 60_000);

  test('six children earn coin and have tasks', async () => {
    expect(STRESS.earners).toHaveLength(6);
    for (const child of STRESS.earners) {
      expect((await house.get<any>('/api/m/tasks/today', child)).items.length, child.name).toBeGreaterThan(0);
      expect((await house.get<any>('/api/m/tasks/koin', child)).balance, child.name).toBeGreaterThan(0);
    }
  }, 60_000);

  type Ask = { name: string; item_name: string; price: number };
  type KoinPage = { people: { name: string; earns: boolean; balance: number }[]; shop: { name: string; price: number }[]; asks: { waiting: Ask[] } };
  const koinPage = () => house.get<KoinPage>('/api/m/tasks/koin/family', STRESS.parents[0]);

  test('one child holds 99,999 and the other earners less than 10,000, on the parents\' page and in the wall\'s board data', async () => {
    const held = (await koinPage()).people.filter((p) => p.earns);
    expect(held.map((p) => [p.name, p.balance])).toEqual(STRESS.earners.map((child, i) => [child.name, STRESS.balances[i]!]));
    expect(held.filter((p) => p.balance === 99_999)).toHaveLength(1);
    expect(held.filter((p) => p.balance > 0 && p.balance < 10_000)).toHaveLength(5);
    const lists = (await house.get<any>('/api/panel/m/tasks/today')).lists as { name: string; koin: { balance: number; waiting: number } | null }[];
    for (const { name, balance } of held) expect(lists.find((list) => list.name === name)?.koin, name).toMatchObject({ balance, waiting: 3 });
  });

  test('the dearest reward costs 10,000, and 18 asks wait: three different ones for each earner', async () => {
    const { shop, asks } = await koinPage();
    expect(Math.max(...shop.map((item) => item.price))).toBe(10_000);
    expect(SHOP_MOST_PRICE).toBe(10_000);
    expect(asks.waiting).toHaveLength(18);
    for (const child of STRESS.earners) {
      const hers = asks.waiting.filter((ask) => ask.name === child.name);
      expect(new Set(hers.map((ask) => ask.item_name)).size, child.name).toBe(SHOP_MOST_WAITING);
      for (const ask of hers) expect(shop.find((item) => item.name === ask.item_name)?.price).toBe(ask.price);
    }
    expect(asks.waiting.some((ask) => ask.price === 10_000)).toBe(true);
  });

  test('no coin row is past what the app lets a tick pay or a parent give by hand', () => {
    const most = (kind: string) => house.app.db.query<{ most: number }, [string]>('SELECT MAX(amount) AS most FROM tasks_koin WHERE kind = ?').get(kind)!.most;
    expect(most('earn')).toBeLessThanOrEqual(KOIN_MOST_PAY);
    expect(most('give')).toBeLessThanOrEqual(KOIN_MOST_BY_HAND);
    const kinds = house.app.db.query<{ kind: string }, []>('SELECT DISTINCT kind FROM tasks_koin ORDER BY kind').all().map((r) => r.kind);
    expect(kinds).toEqual(['earn', 'give', 'hold']);
  });

  type Mail = { owl: { name: string } | null; sealed: { sender: string; body_text: string; objects?: { objects: { type: string; text: string }[] } }[]; flights_in: number };
  const mailbox = (member: (typeof STRESS.members)[number]) => house.get<Mail>('/api/m/owlery/mailbox', member);

  test('one child has 120 unread letters, landed, one a plain body at its limit, each other with eight text boxes at theirs', async () => {
    const box = await mailbox(STRESS.reader);
    expect(STRESS.letters).toBe(120);
    expect(box.sealed).toHaveLength(120);
    expect(box.flights_in).toBe(0);
    // Without an owl of her own the mailbox shows the claim page, not her letters.
    expect(length(box.owl!.name)).toBe(LIMITS.owl_name);
    const plain = box.sealed.filter((letter) => !letter.objects);
    expect(plain.map((letter) => length(letter.body_text))).toEqual([LIMITS.body_text]);
    for (const letter of box.sealed.filter((l) => l.objects)) {
      expect(letter.objects!.objects.map((o) => [o.type, length(o.text)])).toEqual(Array(8).fill(['text', LIMITS.text_box]));
    }
    expect(new Set(box.sealed.map((letter) => letter.body_text)).size).toBe(120);
    expect(new Set(box.sealed.map((letter) => letter.sender)).size).toBe(STRESS.members.length - 2);
  }, 60_000);

  test('nobody else has a letter waiting, and seeding again sends no more', async () => {
    for (const member of STRESS.members.filter((m) => m !== STRESS.reader)) expect((await mailbox(member)).sealed, member.name).toEqual([]);
    seed(house.app.db);
    expect((await mailbox(STRESS.reader)).sealed).toHaveLength(120);
  }, 60_000);

  test('the stress verses fill the verse deck, and the wall shows the longest', async () => {
    const { notes } = await house.get<{ notes: { reference: string; text: string }[] }>('/api/m/scriptorium/decks/family-verses/notes', STRESS.parents[0]);
    expect(notes.map(({ reference, text }) => ({ reference, text }))).toEqual(STRESS.verses);
    const { verse } = (await house.get<any>('/api/panel')).blocks.scriptorium;
    expect(verse).toEqual(STRESS.verse);
  });

  test('every member but the child with nothing is in both decks', async () => {
    for (const member of STRESS.members) {
      const decks = await house.get<{ slug: string; studying: number }[]>('/api/m/scriptorium/decks', member);
      const studying = decks.filter((deck) => deck.studying).map((deck) => deck.slug).sort();
      expect(studying, member.name).toEqual(member === STRESS.empty ? [] : ['catechism', 'family-verses']);
    }
  }, 60_000);

  test('the child with nothing has no tasks, letters, deck or coin', async () => {
    const get = (path: string) => house.get<any>(path, STRESS.empty);
    expect((await get('/api/m/tasks/today')).items).toEqual([]);
    expect(await get('/api/m/tasks/koin')).toMatchObject({ balance: 0, rows: [] });
    expect((await get('/api/m/scriptorium/decks')).filter((deck: { studying: number }) => deck.studying)).toEqual([]);
    expect(await get('/api/m/owlery/mailbox')).toMatchObject({ sealed: [], broadcasts: [], flights_in: 0, chest_count: 0 });
    const lists = (await house.get<any>('/api/panel/m/tasks/today')).lists as { name: string; koin: unknown }[];
    expect(lists.find((list) => list.name === STRESS.empty.name)?.koin ?? null).toBeNull();
  }, 60_000);
});

test('the demo family keeps its starter coin: small balances, its own three rewards, nothing asked for', () => {
  const before = { config: process.env.BURROW_FAMILY_CONFIG, demo: process.env.BURROW_DEMO_MODE };
  process.env.BURROW_FAMILY_CONFIG = join(import.meta.dir, '../data/family.json');
  process.env.BURROW_DEMO_MODE = 'on';
  const db = openDb(':memory:', allMigrations());
  try {
    seedUsers(db);
    const held = db.query<{ n: number }, []>('SELECT SUM(k.amount) AS n FROM tasks_koin k JOIN users u ON u.id = k.user_id GROUP BY u.id ORDER BY u.sort').all().map((r) => r.n);
    expect(held).toEqual([12, 18, 9, 15]);
    expect(db.query<{ kind: string }, []>('SELECT DISTINCT kind FROM tasks_koin').all()).toEqual([{ kind: 'earn' }]);
    expect(db.query<{ price: number }, []>('SELECT price FROM tasks_koin_items ORDER BY price').all().map((r) => r.price)).toEqual([15, 20, 35]);
  } finally {
    db.close();
    if (before.config === undefined) delete process.env.BURROW_FAMILY_CONFIG; else process.env.BURROW_FAMILY_CONFIG = before.config;
    if (before.demo === undefined) delete process.env.BURROW_DEMO_MODE; else process.env.BURROW_DEMO_MODE = before.demo;
  }
}, 60_000);

test('the demo family keeps its own verses, and has no letters or owls', () => {
  const before = setEnv({ BURROW_FAMILY_CONFIG: join(import.meta.dir, '../data/family.json'), BURROW_DEMO_MODE: 'on' });
  const { db } = createApp(':memory:');
  try {
    seed(db);
    const verses = db.query<{ reference: string; source: string }, []>("SELECT reference, source FROM notes WHERE kind = 'verse' ORDER BY sort").all();
    expect(verses).toHaveLength(12);
    expect(verses[0]).toEqual({ reference: 'Psalm 23:1-6', source: 'family-verses.md' });
    expect(new Set(verses.map((v) => v.source)).size).toBe(1);
    for (const table of ['owlery_letters', 'owlery_owls']) expect(db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
  } finally {
    db.close();
    setEnv(before);
  }
}, 60_000);

describe('verify-custom holds the stress family file to the app\'s limits', () => {
  /** What verify-custom says of the stress family file after `change`. */
  const problems = (change: (file: any) => void): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'burrow-stress-verify-'));
    try {
      const data = JSON.parse(readFileSync(STRESS_FAMILY_FILE, 'utf8'));
      change(data);
      const path = join(dir, 'family.stress.json');
      writeFileSync(path, JSON.stringify(data));
      return verifyFamilyJson(path).map((issue) => issue.message);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test('the tracked file passes, and is one of the files checked by default', () => {
    expect(problems(() => {})).toEqual([]);
    expect(rootProblems({ 'family.stress.json': '{}' }).join('\n')).toContain('data/family.stress.json');
  });

  const cases: [string, (file: any) => void, string][] = [
    ['a name past 40', (f) => { f.members[0].name += 'x'; }, 'name'],
    ['a blurb past 40', (f) => { f.members[0].blurb += 'x'; }, 'blurb'],
    ['a zone that is not a pair', (f) => { f.zones[0] = null; }, 'zones[0]'],
    ['a member that is not a person', (f) => { f.members[0] = null; }, 'members[0]'],
    ['a title past 32', (f) => { f.members[0].title += 'x'; }, 'title'],
    ['a house name past 40', (f) => { f.houseName += 'x'; }, 'houseName'],
    ['a coin name past 40', (f) => { f.coinName += 'x'; }, 'coinName'],
    ['a username the app refuses', (f) => { f.members[0].username += 'x'; }, 'username'],
    ['a called word past 24', (f) => { f.members[0].called += 'x'; }, 'members[0]'],
    ['a short password', (f) => { f.members[0].password = 'short'; }, 'password'],
    ['two people with one name', (f) => { f.members[1].name = f.members[0].name; }, 'members[1]'],
    ['a verses file that is not there', (f) => { f.versesFile = 'nowhere.md'; }, 'data/nowhere.md'],
    ['a verses file outside data/', (f) => { f.versesFile = '../README.md'; }, '"versesFile" must be the name'],
    ['a verses file with no verse in it', (f) => { f.versesFile = 'family-catechism.md'; }, 'holds no verse'],
    ['a zone task past 120', (f) => { f.zones[0][0] += 'x'; }, 'zones[0]'],
    ['a zone owner nobody knows', (f) => { f.zones[0][1] = ['Nobody']; }, 'Nobody'],
    ['a habit past 120', (f) => { f.habits[0][0] += 'x'; }, 'habits[0]'],
    ['a habit paying past 500', (f) => { f.habits[0][2] = 501; }, 'habits[0]'],
    ['a reward name past 60', (f) => { f.shop[0][0] += 'x'; }, 'shop[0]'],
    ['a reward dearer than 10,000', (f) => { f.shop[0][1] = 10_001; }, 'shop[0]'],
  ];
  for (const [what, change, says] of cases) {
    test(`${what} is reported`, () => expect(problems(change).join('\n')).toContain(says));
  }

  test('the stress file must say it is one', () => {
    const file = readFileSync(STRESS_FAMILY_FILE, 'utf8');
    expect(rootProblems({ 'family.stress.json': file.replace('"stress": true', '"stress": false') }))
      .toEqual(['data/family.stress.json: "stress" must be true']);
  });

  test('a household\'s own file may not say it is the stress family (its passwords would be public)', () => {
    expect(rootProblems({ 'family.local.json': readFileSync(STRESS_FAMILY_FILE, 'utf8') }))
      .toEqual(['data/family.local.json: "stress" belongs only in data/family.stress.json']);
  });
});

describe('bun run stress', () => {
  test('nothing the household set reaches the stress run, and every path is under var/stress', () => {
    const env = stressEnv({
      PATH: '/bin', PORT: '7780', BURROW_PORT: '7780', BURROW_DB: '/home/real/burrow.sqlite', BURROW_MEDIA: '/home/real/media',
      BURROW_HASS_TOKEN: 'live', BURROW_CAL_CLIENT_ID: 'live', BURROW_HOUSE_NAME: 'Real House', BURROW_THEME: 'starwars',
      BURROW_DEMO_MODE: 'off', BURROW_FAMILY_CONFIG: '/home/real/family.json', BURROW_TZ: 'America/Chicago',
    }, '/repo');
    expect(env).toEqual({
      PATH: '/bin',
      BURROW_TZ: 'America/Chicago',
      BURROW_HOST: '127.0.0.1',
      BURROW_PORT: '7790',
      BURROW_FAMILY_CONFIG: '/repo/data/family.stress.json',
      BURROW_DEMO_MODE: 'on',
      BURROW_DB: '/repo/var/stress/burrow.sqlite',
      BURROW_MEDIA: '/repo/var/stress/media',
      BURROW_EXPORT: '/repo/var/stress/export',
      BURROW_BACKUP: '/repo/var/stress/backups',
      BURROW_PENSIEVE_CACHE: '/repo/var/stress/pensieve-cache',
    });
  });

  test('no server module loads before the household\'s settings are gone', () => {
    const source = readFileSync(join(import.meta.dir, '../tools/stress.ts'), 'utf8').replace(/^#!.*/, '');
    const loadedFirst = new Bun.Transpiler({ loader: 'ts' }).scanImports(source).filter((i) => i.kind === 'import-statement').map((i) => i.path);
    expect(loadedFirst.sort()).toEqual(['node:fs', 'node:path']);
  });

  test('every start empties var/stress and seeds the stress family afresh', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'burrow-stress-run-'));
    const before = process.env.BURROW_FAMILY_CONFIG;
    process.env.BURROW_FAMILY_CONFIG = STRESS_FAMILY_FILE;
    try {
      writeFileSync(join(dir, 'left-from-last-run'), 'x');
      await rebuildStressHouse(dir, join(dir, 'burrow.sqlite'));
      expect(existsSync(join(dir, 'left-from-last-run'))).toBe(false);
      const db = new Database(join(dir, 'burrow.sqlite'), { readonly: true });
      try {
        const names = db.query<{ name: string }, []>('SELECT name FROM users').all().map((u) => u.name).sort();
        expect(names).toEqual(STRESS.members.map((m) => m.name).sort());
      } finally {
        db.close();
      }
    } finally {
      if (before === undefined) delete process.env.BURROW_FAMILY_CONFIG; else process.env.BURROW_FAMILY_CONFIG = before;
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  test('--look picks the look; an unknown flag or a missing look is refused', () => {
    expect(stressLook([])).toBeUndefined();
    expect(stressLook(['--look', 'starwars'])).toBe('starwars');
    expect(stressLook(['--look=starwars'])).toBe('starwars');
    expect(stressEnv({}, '/repo', 'starwars').BURROW_THEME).toBe('starwars');
    expect(() => stressLook(['--look'])).toThrow('--look');
    expect(() => stressLook(['--loook', 'x'])).toThrow('usage');
  });
});
