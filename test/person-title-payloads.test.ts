/**
 * #7 on the wire: the look's badges ride /api/session and /api/panel, and a person's title rides the tasks
 * payloads (wall board, keeper, family) only when they have one. Seeding sets the title once, at bootstrap.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';

const MEMBERS = [
  { name: 'Alex', username: 'alex', role: 'admin', glyph: 'badge:t-visor', sort: 10, title: 'Commander' },
  { name: 'Maya', username: 'maya', role: 'member', glyph: 'badge:clone', sort: 20, title: ' Bounty Hunter ' },
  { name: 'Nora', username: 'nora', role: 'member', glyph: '🦊', sort: 30 },
];

const cleanups: (() => void)[] = [];
afterEach(() => { for (const c of cleanups.splice(0)) c(); });

function house(theme?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'burrow-title-wire-'));
  const file = join(dir, 'family.json');
  writeFileSync(file, JSON.stringify({ houseName: 'The Oak House', members: MEMBERS }));
  const saved = { config: process.env.BURROW_FAMILY_CONFIG, theme: process.env.BURROW_THEME };
  process.env.BURROW_FAMILY_CONFIG = file;
  if (theme) process.env.BURROW_THEME = theme; else delete process.env.BURROW_THEME;
  const app = createApp(join(dir, 'test.sqlite'));
  seedUsers(app.db);
  cleanups.push(() => {
    app.db.close();
    for (const [key, value] of [['BURROW_FAMILY_CONFIG', saved.config], ['BURROW_THEME', saved.theme]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const cookieFor = (id: string) => {
    const raw = `${rid('title')}${crypto.randomUUID().replaceAll('-', '')}`;
    const at = new Date();
    app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(raw), id, at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'title-test');
    return `${COOKIE}=${raw}`;
  };
  const get = async (path: string, who?: string) => {
    const res = await app.fetch(new Request(`http://burrow.local${path}`, { headers: { host: 'burrow.local', ...(who ? { cookie: cookieFor(userId(who)) } : {}) } }));
    expect(res.status).toBe(200);
    return res.json() as Promise<any>;
  };
  return { app, get };
}

describe('the look\'s badges on the wire', () => {
  test('the starwars look sends its badges with the session and the panel', async () => {
    const { get } = house('starwars');
    for (const body of [await get('/api/session', 'Alex'), await get('/api/panel')]) {
      expect(body.badges['t-visor']).toBe('T-visor helmet');
      expect(Object.keys(body.badges).length).toBeGreaterThanOrEqual(8);
    }
  });
  test('the default look sends no badges field at all', async () => {
    const { get } = house();
    expect('badges' in (await get('/api/session', 'Alex'))).toBe(false);
    expect('badges' in (await get('/api/panel'))).toBe(false);
  });
});

describe('a title in the tasks payloads', () => {
  test('seeding stored it trimmed, once; the untitled person has none', () => {
    const { app } = house();
    const rows = app.db.query<{ name: string; title: string | null; glyph: string }, []>('SELECT name, title, glyph FROM users ORDER BY sort').all();
    expect(rows).toEqual([
      { name: 'Alex', title: 'Commander', glyph: 'badge:t-visor' },
      { name: 'Maya', title: 'Bounty Hunter', glyph: 'badge:clone' },
      { name: 'Nora', title: null, glyph: '🦊' },
    ]);
  });
  test('the wall board carries a title for Maya and omits the key for Nora', async () => {
    const { get } = house();
    const lists = (await get('/api/panel/m/tasks/today')).lists as { name: string; title?: string }[];
    expect(lists.find((l) => l.name === 'Maya')!.title).toBe('Bounty Hunter');
    expect('title' in lists.find((l) => l.name === 'Nora')!).toBe(false);
  });
  test('the family and keeper payloads do the same', async () => {
    const { get } = house();
    const family = (await get('/api/m/tasks/family', 'Alex')).lists as { name: string; title?: string }[];
    expect(family.find((l) => l.name === 'Maya')!.title).toBe('Bounty Hunter');
    expect('title' in family.find((l) => l.name === 'Nora')!).toBe(false);
    const keeper = (await get('/api/m/tasks/keeper', 'Alex')).people as { name: string; title?: string }[];
    expect(keeper.find((p) => p.name === 'Maya')!.title).toBe('Bounty Hunter');
    expect('title' in keeper.find((p) => p.name === 'Nora')!).toBe(false);
  });
});

describe('a roster with a bad badge or title is refused at seed time', () => {
  test('readFamilyConfig throws, naming the member', async () => {
    const { readFamilyConfig } = await import('../server/seed.ts');
    const dir = mkdtempSync(join(tmpdir(), 'burrow-title-bad-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const read = (member: object) => {
      const file = join(dir, 'f.json');
      writeFileSync(file, JSON.stringify({ members: [{ name: 'Maya', username: 'maya', role: 'member', glyph: '🦊', ...member }] }));
      return () => readFamilyConfig(file);
    };
    expect(read({ glyph: 'badge:Bad Id' })).toThrow(/Maya.*badge/);
    expect(read({ title: 'a\nb' })).toThrow(/Maya.*one line/);
    expect(read({ title: 9 })).toThrow(/Maya.*text/);
    expect(read({ title: 'Commander', glyph: 'badge:clone' })()).toBeTruthy();
  });
});

describe('the Keeper\'s Desk edits the title', () => {
  test('the person form shows and drafts it; a blank is no title', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { formFrom, PersonFields, personDraft } = await import('../client/src/screens/Admin.tsx');
    const person = {
      id: 'u', name: 'Maya', username: 'maya', glyph: 'badge:clone', role: 'member', auth_kind: 'password', slug: 'maya',
      birthday: null, blurb: null, sort: 1, has_secret: true, locked: false, over_limit: [], disabled_at: null, grants: [],
      pronoun: 'her', called: null, title: 'Commander',
    } as Parameters<typeof formFrom>[0];
    const form = formFrom(person);
    expect(form.title).toBe('Commander');
    const html = renderToStaticMarkup(createElement(PersonFields, { value: form, onChange: () => {}, includeSecret: false, guest: false }));
    expect(html).toContain('Title under their name');
    expect(html).toContain('value="Commander"');
    expect(personDraft({ ...form, title: '  ' })).toMatchObject({ title: null });
    expect(personDraft({ ...form, title: ' Pilot ' })).toMatchObject({ title: 'Pilot' });
  });
});
