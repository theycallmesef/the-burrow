/**
 * The recent saves on the panel (#134 for #46): the wall settings saved away from the wall in the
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
import { seedUsers, userId } from '../server/seed.ts';

type App = ReturnType<typeof createApp>;
type Save = { setting: string; id: number };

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
const stamp = async () => ((await (await send('/api/panel/stamp')).json()) as { stamp: number }).stamp;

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
    const first = await stamp();
    expect(await recentSaves()).toEqual([{ setting: 'dinner', id: first }]);

    expect((await send(dinnerPath(), { method: 'PUT', cookie, body: { dish: 'Made-up soup' } })).status).toBe(200);
    const second = await stamp();
    expect((await send(dinnerPath(), { method: 'DELETE', cookie })).status).toBe(200);
    const third = await stamp();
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
