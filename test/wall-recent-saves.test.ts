/**
 * The recent saves on the panel (#134, #135 for #46): the wall settings saved away from the wall in the
 * last 30 seconds, by setting and audit id, read from the audit log through GET /api/panel.
 * Every dish is made up.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { audit } from '../server/audit.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { houseDayOf } from '../server/modules/grocery/dinner.ts';
import { addKoinRow } from '../server/modules/tasks/koin.ts';
import { addItem, askForItem } from '../server/modules/tasks/koin-shop.ts';
import { syncPensieve } from '../server/modules/pensieve/sync.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { fakeImmich, library, localToday, PEOPLE } from './fixtures/pensieve-immich.ts';

type App = ReturnType<typeof createApp>;
type Save = { setting: string; id: number; child?: string };

let tmp: string;
let app: App;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-recent-saves-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => {
  app = createApp(join(tmp, `${rid('saves')}.sqlite`));
  seedUsers(app.db);
});
afterEach(() => app.db.close());

async function send(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: 'burrow.local' };
  if (init.cookie) { headers.cookie = init.cookie; headers.origin = 'http://burrow.local'; }
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  return app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }));
}
const recentSaves = async () => ((await (await send('/api/panel')).json()) as { recentSaves: Save[] }).recentSaves;
const newestAudit = () => app.db.query<{ id: number }, []>('SELECT MAX(id) AS id FROM audit_log').get()!.id;

function parentSession(): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), userId('Sam'), new Date().toISOString(), '2099-01-01T00:00:00Z', 'recent-saves-test');
  return `${COOKIE}=${raw}`;
}
const dinnerPath = () => `/api/m/grocery/dinner/${houseDayOf(new Date())}`;
/** Makes the newest audit row this many seconds old. */
const age = (seconds: number) =>
  app.db.query('UPDATE audit_log SET at = ? WHERE id = (SELECT MAX(id) FROM audit_log)').run(new Date(Date.now() - seconds * 1000).toISOString());

describe('the recent saves on the panel', () => {
  test('a dinner set from the portal appears as dinner, by its audit id; a second save and a clear appear after it', async () => {
    expect(await recentSaves()).toEqual([]);
    const cookie = parentSession();
    expect((await send(dinnerPath(), { method: 'PUT', cookie, body: { dish: 'Made-up stew' } })).status).toBe(200);
    const first = newestAudit();
    expect(await recentSaves()).toEqual([{ setting: 'dinner', id: first }]);

    expect((await send(dinnerPath(), { method: 'PUT', cookie, body: { dish: 'Made-up soup' } })).status).toBe(200);
    const second = newestAudit();
    expect((await send(dinnerPath(), { method: 'DELETE', cookie })).status).toBe(200);
    const third = newestAudit();
    expect(await recentSaves()).toEqual([first, second, third].map((id) => ({ setting: 'dinner', id })));
  });

  test('a row the wall wrote and an action no wall setting declares are left out', async () => {
    audit(app.db, { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] }, 'grocery.dinner.set', '2026-11-22');
    audit(app.db, { kind: 'agent', id: 'tok_other', name: 'A keeper', scopes: [] }, 'grocery.item.done', 'gri_1');
    expect(await recentSaves()).toEqual([]);
    // Another agent is not the wall.
    audit(app.db, { kind: 'agent', id: 'tok_other', name: 'A keeper', scopes: [] }, 'grocery.dinner.set', '2026-11-22');
    expect((await recentSaves()).map((save) => save.setting)).toEqual(['dinner']);
  });

  test('a save drops out once it is more than 30 seconds old', async () => {
    audit(app.db, { kind: 'agent', id: 'tok_other', name: 'A keeper', scopes: [] }, 'grocery.dinner.set', '2026-11-22');
    age(25);
    expect(await recentSaves()).toHaveLength(1);
    age(31);
    expect(await recentSaves()).toEqual([]);
  });
});

describe('each wall setting, saved from the portal (#135)', () => {
  type Sent = { method: string; path: string; body?: unknown };
  /** What each save adds to the panel, by the setting and the child it names. */
  async function saved(...sends: Sent[]) {
    const cookie = parentSession();
    for (const { method, path, body } of sends) {
      const res = await send(path, { method, cookie, body });
      expect(res.status, `${method} ${path}: ${await res.clone().text()}`).toBe(200);
    }
    return (await recentSaves()).map(({ setting, child }) => (child ? `${setting}:${child}` : setting));
  }
  const koin = (method: string, path: string, body?: unknown): Sent => ({ method, path: `/api/m/tasks/koin${path}`, body });

  test('faces: a face cleared, and the names a person goes by', async () => {
    const at = `/api/m/pensieve/faces/${userId('Maya')}`;
    expect(await saved({ method: 'PUT', path: `${at}/photo`, body: { personId: null } }, { method: 'PUT', path: `${at}/names`, body: { names: ['Mimi'] } })).toEqual(['faces', 'faces']);
  });

  test('faces: a face chosen from the photo library', async () => {
    const vars = ['BURROW_IMMICH_URL', 'BURROW_IMMICH_KEY', 'BURROW_PENSIEVE_CACHE'] as const;
    const before = vars.map((name) => process.env[name]);
    const immich = fakeImmich({ key: 'made-up-key', assets: library(localToday()).assets });
    try {
      Object.assign(process.env, { BURROW_IMMICH_URL: immich.url, BURROW_IMMICH_KEY: 'made-up-key', BURROW_PENSIEVE_CACHE: join(tmp, 'faces-cache') });
      expect((await syncPensieve(app.db)).result).toBe('synced');
      expect(await saved({ method: 'PUT', path: `/api/m/pensieve/faces/${userId('Maya')}/photo`, body: { personId: PEOPLE.nora.id } })).toEqual(['faces']);
    } finally {
      vars.forEach((name, at) => { if (before[at] === undefined) delete process.env[name]; else process.env[name] = before[at]; });
      immich.stop();
    }
  });

  test('countdowns: one added, then removed', async () => {
    const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    expect(await saved({ method: 'POST', path: '/api/m/calendar/countdowns', body: { name: 'Made-up trip', day } })).toEqual(['countdowns']);
    const { id } = app.db.query<{ id: string }, []>('SELECT id FROM calendar_countdowns').get()!;
    expect(await saved({ method: 'DELETE', path: `/api/m/calendar/countdowns/${id}` })).toEqual(['countdowns', 'countdowns']);
  });

  test('countdowns: a birthday hidden, then shown again', async () => {
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(5, 10);
    app.db.query('UPDATE users SET birthday = ? WHERE id = ?').run(`2016-${soon}`, userId('Maya'));
    const page = (await (await send('/api/m/calendar/countdowns', { cookie: parentSession() })).json()) as { countdowns: { id: string; label: string }[] };
    const path = `/api/m/calendar/countdowns/hidden/${encodeURIComponent(page.countdowns.find(({ label }) => label.startsWith('Maya'))!.id)}`;
    expect(await saved({ method: 'PUT', path }, { method: 'DELETE', path })).toEqual(['countdowns', 'countdowns']);
  });

  test('adding events at the wall: the switch', async () => {
    expect(await saved({ method: 'POST', path: '/api/m/calendar/wall/switch', body: { on: true } })).toEqual(['calendar']);
  });

  test('the note brought back; the lines and the clear made at the wall never appear', async () => {
    const nets = process.env.BURROW_WALL_NETS;
    process.env.BURROW_WALL_NETS = '192.168.7.0/24';
    try {
      const atWall = (path: string, body: unknown) => app.fetch(new Request(`http://burrow.local/api/panel/m/owlery/note${path}`, {
        method: 'POST', headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json' }, body: JSON.stringify(body),
      }), '192.168.7.20');
      expect((await atWall('/strokes', { id: 'lineMadeUp1', p: [[10, 10], [20, 20]], c: 'blue', w: 2 })).status).toBe(200);
      expect((await atWall('/clear', { id: 'clearMadeUp1' })).status).toBe(200);
    } finally {
      if (nets === undefined) delete process.env.BURROW_WALL_NETS;
      else process.env.BURROW_WALL_NETS = nets;
    }
    expect(app.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'owlery.note.%'").get()).toEqual({ n: 2 });
    expect(await recentSaves()).toEqual([]);
    const { id } = app.db.query<{ id: string }, []>('SELECT id FROM owlery_note_sheets WHERE cleared_at IS NOT NULL').get()!;
    expect(await saved({ method: 'POST', path: '/api/m/owlery/note/restore', body: { sheet: id } })).toEqual(['note']);
  });

  test('blocks on the wall: the house\'s own setting, with the hidden set it saved on the same panel', async () => {
    expect(await saved({ method: 'PUT', path: '/api/wall-settings/blocks', body: { hidden: ['music'] } })).toEqual(['blocks']);
    expect(((await (await send('/api/panel')).json()) as { hidden: string[] }).hidden).toEqual(['music']);
  });

  test('coin: earners, a gift and an answered ask name the child', async () => {
    const maya = userId('Maya'), leo = userId('Leo');
    const item = addItem(app.db, { name: 'Made-up campfire', picture: 'campfire', price: 5 });
    addKoinRow(app.db, { user_id: leo, kind: 'give', amount: 20, reason: 'made up', request_key: 'give-made-up-1', by_person: userId('Sam'), actor: `user:${userId('Sam')}`, via: 'phone' });
    const seqs = ['ask-made-up-1', 'ask-made-up-2'].map((key) => {
      const asked = askForItem(app.db, { user: leo, item_id: item.id, key, price: 5, actor: `user:${leo}` });
      if (!('seq' in asked)) throw new Error(`not held: ${asked.state}`);
      return asked.seq;
    });
    expect(await saved(
      koin('PUT', `/people/${maya}`, { earns: true }),
      koin('POST', '/hand', { user_id: maya, amount: 3, reason: 'made up', request_key: 'hand-made-up-1' }),
      koin('POST', `/requests/${seqs[0]}/yes`), koin('POST', `/requests/${seqs[1]}/no`),
    )).toEqual([`coin:${maya}`, `coin:${maya}`, `coin:${leo}`, `coin:${leo}`]);
  });

  test('coin: a take she cannot afford and an ask answered twice changed nothing, so neither appears', async () => {
    const leo = userId('Leo'), sam = userId('Sam');
    const item = addItem(app.db, { name: 'Made-up campfire', picture: 'campfire', price: 5 });
    addKoinRow(app.db, { user_id: leo, kind: 'give', amount: 5, reason: 'made up', request_key: 'give-made-up-1', by_person: sam, actor: `user:${sam}`, via: 'phone' });
    const asked = askForItem(app.db, { user: leo, item_id: item.id, key: 'ask-made-up-1', price: 5, actor: `user:${leo}` });
    if (!('seq' in asked)) throw new Error(`not held: ${asked.state}`);
    const yes = koin('POST', `/requests/${asked.seq}/yes`);
    expect(await saved(yes, yes, koin('POST', '/hand', { user_id: leo, amount: -50, reason: 'made up', request_key: 'hand-made-up-1' }))).toEqual([`coin:${leo}`]);
    expect(app.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action IN ('tasks.koin.yes', 'tasks.koin.hand')").get()).toEqual({ n: 3 });
  });

  test('coin: the shop and what jobs pay name no child', async () => {
    const task = await send('/api/m/tasks/tasks', { method: 'POST', cookie: parentSession(), body: { name: 'Made-up watering', who: [userId('Leo')], rule: 'every day' } });
    expect(task.status, await task.clone().text()).toBe(200);
    expect(await saved(koin('PUT', `/pay/${((await task.json()) as { id: string }).id}`, { koin: 4 }), koin('POST', '/items', { name: 'Made-up kite', picture: 'kite', price: 9 }))).toEqual(['coin', 'coin']);
    const { id } = app.db.query<{ id: string }, []>('SELECT id FROM tasks_koin_items').get()!;
    expect(await saved(koin('PATCH', `/items/${id}`, { price: 8 }), koin('POST', `/items/${id}/archive`))).toEqual(['coin', 'coin', 'coin', 'coin']);
  });

  test('a child asking at the wall, Pat\'s spoken countdown and the night hours are no save', async () => {
    audit(app.db, { kind: 'agent', id: 'tok_other', name: 'A keeper', scopes: [] }, 'tasks.koin.request', userId('Leo'), { for: userId('Leo') });
    audit(app.db, { kind: 'agent', id: 'tok_other', name: 'A keeper', scopes: [] }, 'calendar.countdown.voice', 'cd_1');
    expect(await saved({ method: 'PUT', path: '/api/m/pensieve/front', body: { from: '21:00', to: '06:00' } })).toEqual([]);
    expect(app.db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'pensieve.front.rest'").get()).toEqual({ n: 1 });
  });
});
