import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { audit } from '../server/audit.ts';
import { COOKIE } from '../server/auth.ts';
import { hasTable, openDb, type DB } from '../server/db.ts';
import { sha256, rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { claimOwl, openLetter, sendLetter } from '../server/modules/owlery/index.ts';
import { perchFor } from '../server/perch.ts';
import { countOf, NOT_IN_THE_EXPORT, restore } from '../server/restore-drill.ts';
import { writeExport } from '../server/export.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { GUIDED_TABLES } from './guided-records-fixture.ts';

let tmp: string;
type App = ReturnType<typeof createApp>;

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('perch-app')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function freshDb(): DB {
  const db = openDb(join(tmp, `${rid('perch-db')}.sqlite`), allMigrations());
  seedUsers(db);
  return db;
}

function cookieFor(app: App, name: string): string {
  const raw = rid('testsid') + crypto.randomUUID().replaceAll('-', '');
  const at = new Date();
  app.db
    .query(
      'INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)',
    )
    .run(
      sha256(raw),
      userId(name),
      at.toISOString(),
      new Date(at.getTime() + 60_000).toISOString(),
      'perch-test',
    );
  return `${COOKIE}=${raw}`;
}

function bearerFor(
  app: App,
  scopes = 'core:read core:write',
  boundTo: string | null = null,
): string {
  const raw = `bt_${crypto.randomUUID().replaceAll('-', '')}${crypto.randomUUID()
    .replaceAll('-', '')
    .slice(0, 16)}`;
  app.db
    .query(
      `INSERT INTO agent_tokens
         (id, name, token_hash, scopes, user_id, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`,
    )
    .run(rid('agent'), 'perch-test', sha256(raw), scopes, boundTo, new Date().toISOString());
  return raw;
}

function req(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; bearer?: string } = {},
): Request {
  const headers: Record<string, string> = {
    origin: 'http://burrow.local',
    host: 'burrow.local',
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.cookie) headers.cookie = init.cookie;
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  return new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-perch-test-'));
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('the Perch route', () => {
  test('agents are pinned to their own person, as user sessions already were (ISC-532)', async () => {
    const app = freshApp();
    // Nora has one letter waiting and Alex none, so the count says whose perch answered.
    claimOwl(app.db, userId('Maya'), 2, 'Sable');
    sendLetter(
      app.db,
      userId('Maya'),
      { audience: userId('Nora'), body_text: 'A note for Nora' },
      new Date(Date.now() - 10 * 60_000),
      120,
    );
    const noraCookie = cookieFor(app, 'Nora');
    const pinned = await app.fetch(
      req(`/api/perch?user=${encodeURIComponent(userId('Alex'))}`, { cookie: noraCookie }),
    );
    expect(await pinned.json()).toEqual({ letters: 1, next_landing: null });

    const bearer = bearerFor(app, 'core:read core:write', userId('Nora'));
    expect((await app.fetch(req('/api/perch', { bearer }))).status).toBe(200);
    const named = await app.fetch(
      req(`/api/perch?user=${encodeURIComponent(userId('Nora'))}`, { bearer }),
    );
    expect(named.status).toBe(200);
    const forged = await app.fetch(
      req(`/api/perch?user=${encodeURIComponent(userId('Alex'))}`, { bearer }),
    );
    expect(forged.status).toBe(403);
    const unbound = bearerFor(app);
    expect(
      (await app.fetch(
        req(`/api/perch?user=${encodeURIComponent(userId('Nora'))}`, { bearer: unbound }),
      )).status,
    ).toBe(403);
  });

  test('reading takes the read scope, and there is nothing to write', async () => {
    const app = freshApp();
    const readOnly = bearerFor(app, 'core:read', userId('Nora'));
    const writeOnly = bearerFor(app, 'core:write', userId('Nora'));

    expect((await app.fetch(req('/api/perch', { bearer: readOnly }))).status).toBe(200);
    expect((await app.fetch(req('/api/perch', { bearer: writeOnly }))).status).toBe(403);
    const seen = await app.fetch(
      req('/api/perch/seen', { method: 'POST', bearer: writeOnly, body: { channel: 'letters' } }),
    );
    expect(seen.status).toBe(404);
  });

  test('a read-only agent is refused on a core write route', async () => {
    const app = freshApp();
    const readOnly = bearerFor(app, 'core:read', userId('Nora'));
    expect((await app.fetch(req('/api/media', { method: 'POST', bearer: readOnly }))).status).toBe(403);
  });
});

describe('the portal stamp route (#250)', () => {
  test("answers a parent and a child the wall's own stamp, and moves with a change", async () => {
    const app = freshApp();
    const stampOf = async (path: string, cookie?: string) => {
      const res = await app.fetch(req(path, { cookie }));
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      return ((await res.json()) as { stamp: string }).stamp;
    };
    const [parent, child] = [cookieFor(app, 'Sam'), cookieFor(app, 'Nora')];
    const before = await stampOf('/api/panel/stamp');
    expect(await stampOf('/api/stamp', parent)).toBe(before);
    expect(await stampOf('/api/stamp', child)).toBe(before);
    audit(app.db, { kind: 'anon', scopes: [] }, 'test.change', null, {});
    expect(await stampOf('/api/stamp', child)).not.toBe(before);
  });

  test('refuses a guest, a signed-out request and an agent', async () => {
    const app = freshApp();
    expect((await app.fetch(req('/api/stamp'))).status).toBe(401);
    expect((await app.fetch(req('/api/stamp', { bearer: bearerFor(app, 'core:read', userId('Nora')) }))).status).toBe(403);
    const cookie = cookieFor(app, 'Nora');
    app.db.query("UPDATE users SET role = 'guest' WHERE id = ?").run(userId('Nora'));
    expect((await app.fetch(req('/api/perch', { cookie }))).status).toBe(200);
    expect((await app.fetch(req('/api/stamp', { cookie }))).status).toBe(403);
  });
});

describe('the Perch letter half and schema', () => {
  test('opening one sealed letter drops letters count to zero', () => {
    const db = freshDb();
    const at = new Date('2026-07-27T17:00:00.000Z');
    const sender = userId('Maya');
    const recipient = userId('Nora');
    claimOwl(db, sender, 2, 'Sable');
    const letter = sendLetter(
      db,
      sender,
      { audience: recipient, body_text: 'A note for Nora' },
      new Date(at.getTime() - 10 * 60_000),
      120,
    );

    expect(perchFor(db, recipient, at)).toEqual({ letters: 1, next_landing: null });
    openLetter(db, recipient, letter, at);
    expect(perchFor(db, recipient, at)).toEqual({ letters: 0, next_landing: null });
  });

  test('only delivered unopened personal letters count', () => {
    const db = freshDb();
    const at = new Date('2026-07-27T17:00:00.000Z');
    const sender = userId('Maya');
    const recipient = userId('Nora');
    claimOwl(db, sender, 2, 'Sable');

    const delivered = sendLetter(
      db,
      sender,
      { audience: recipient, body_text: 'landed' },
      new Date(at.getTime() - 10 * 60_000),
      120,
    );
    db.query('UPDATE owlery_letters SET opened_at = ? WHERE id = ?').run(
      at.toISOString(),
      delivered,
    );
    sendLetter(db, sender, { audience: recipient, body_text: 'flying' }, at, 120);
    db.query(
      `INSERT INTO owlery_letters
         (id, sender, audience, body_text, ink_json, stamps_json, voice_media_id,
          voice_seconds, sent_at, deliver_at, opened_at)
       VALUES (?, ?, 'everyone', ?, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
    ).run(
      rid('letter'),
      sender,
      'broadcast',
      new Date(at.getTime() - 60_000).toISOString(),
      new Date(at.getTime() - 30_000).toISOString(),
    );

    expect(perchFor(db, recipient, at).letters).toBe(0);
  });

  test('the answer carries when the next letter in flight to this person lands, or null', () => {
    const db = freshDb();
    const at = new Date('2026-07-27T17:00:00.000Z');
    const [sender, recipient] = [userId('Maya'), userId('Nora')];
    const after = (seconds: number) => new Date(at.getTime() + seconds * 1000);
    claimOwl(db, sender, 2, 'Sable');
    claimOwl(db, userId('Alex'), 2, 'Quill');
    expect(perchFor(db, recipient, at).next_landing).toBeNull();
    sendLetter(db, sender, { audience: recipient, body_text: 'later' }, at, 300);
    sendLetter(db, userId('Alex'), { audience: recipient, body_text: 'sooner' }, at, 120);

    expect(perchFor(db, recipient, at)).toEqual({ letters: 0, next_landing: after(120).toISOString() });
    expect(perchFor(db, recipient, after(120))).toEqual({ letters: 1, next_landing: after(300).toISOString() });
    expect(perchFor(db, recipient, after(300))).toEqual({ letters: 2, next_landing: null });
    // Only the one it flies to is told.
    expect(perchFor(db, sender, at).next_landing).toBeNull();
  });

  test('an old database with read positions opens without them, keeps its letters, and round-trips', () => {
    const path = join(tmp, `${rid('perch-old')}.sqlite`);
    const old = openDb(path, allMigrations());
    seedUsers(old);
    const at = new Date('2026-07-27T17:00:00.000Z');
    claimOwl(old, userId('Maya'), 2, 'Sable');
    sendLetter(old, userId('Maya'), { audience: userId('Nora'), body_text: 'A note for Nora' }, new Date(at.getTime() - 10 * 60_000), 120);
    // Back to how a database stood before core/015: the table there with a row, the migration not yet run.
    old.exec(readFileSync(join(import.meta.dir, '../server/migrations/003_bell.sql'), 'utf8'));
    old.query('INSERT INTO bell_seen VALUES (?, ?, ?)').run(userId('Nora'), 'letters', at.toISOString());
    old.query("DELETE FROM _migrations WHERE name = 'core/015_retire_bell_seen.sql'").run();
    old.close();

    for (const open of ['first', 'again']) {
      const db = openDb(path, allMigrations());
      expect(hasTable(db, 'bell_seen'), open).toBe(false);
      expect(perchFor(db, userId('Nora'), at), open).toEqual({ letters: 1, next_landing: null });
      expect(db.query('PRAGMA foreign_key_check').all(), open).toEqual([]);
      db.close();
    }

    const db = openDb(path, allMigrations());
    const exportDir = join(tmp, rid('perch-export'));
    writeExport(db, exportDir);
    expect(restore(exportDir, join(tmp, `${rid('perch-restored')}.sqlite`))).toEqual(countOf(db));
    db.close();
  });

  test('every table is known, and registered module tables remain counted', () => {
    const db = freshDb();
    const tables = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master
          WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
          ORDER BY name`,
      )
      .all()
      .map((row) => row.name);
    expect(tables.length).toBeGreaterThan(0);
    const guidedCounts = countOf(db);
    for (const table of GUIDED_TABLES) {
      expect(tables).toContain(table);
      expect(NOT_IN_THE_EXPORT[table]).toBeUndefined();
      expect(guidedCounts[table]).toBe(db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
    }
    expect(tables).toEqual([
      '_migrations',
      'agent_tokens',
      'ai_settings',
      'anki_deleted_notes',
      'anki_publication',
      'anki_switch',
      'audit_log',
      'calendar_countdown_hidden',
      'calendar_countdowns',
      'calendar_events',
      'calendar_feeds',
      'calendar_wall_events',
      'calendar_wall_setting',
      'calendar_wall_writes',
      'cards',
      'deck_members',
      'decks',
      'draft_sets',
      'grocery_dinners',
      'grocery_item_requests',
      'grocery_items',
      'guided_barriers',
      'guided_days',
      'guided_events',
      'guided_passages',
      'guided_sessions',
      'login_attempts',
      'map_dog_sightings',
      'map_entities',
      'map_spells',
      'media',
      'module_grants',
      'music_hearts',
      'music_home_speakers',
      'music_last_room',
      'music_play_records',
      'music_recents',
      'notes',
      'owlery_care',
      'owlery_letters',
      'owlery_note_sheets',
      'owlery_note_strokes',
      'owlery_owls',
      'pensieve_cache',
      'pensieve_faces',
      'pensieve_front',
      'pensieve_people',
      'pensieve_sync',
      'review_state',
      'reviews',
      'scheduler_params',
      'scheduler_prefs',
      'scriptorium_actions',
      'scriptorium_answers',
      'scriptorium_card_state',
      'scriptorium_cards',
      'scriptorium_deck_members',
      'scriptorium_deck_options',
      'scriptorium_decks',
      'scriptorium_finished_days',
      'scriptorium_meaning_drafts',
      'scriptorium_note_media',
      'scriptorium_notes',
      'scriptorium_params',
      'scriptorium_person_limits',
      'scriptorium_pile_saves',
      'scriptorium_switch',
      'scriptorium_undo',
      'scriptorium_undo_options',
      'scriptorium_undo_state',
      'scriptorium_verses',
      'sessions',
      'tasks_events',
      'tasks_koin',
      'tasks_koin_items',
      'tasks_koin_people',
      'tasks_meta',
      'tasks_pardons',
      'tasks_people',
      'tasks_pin_attempts',
      'tasks_pins',
      'tasks_tasks',
      'tasks_versions',
      'tasks_wall_sessions',
      'tasks_zone_girls',
      'tasks_zone_moments',
      'tasks_zone_sessions',
      'tasks_zone_settings',
      'users',
      'verse_state',
      'wall_hidden_blocks',
      'wellness_daily',
    ]);
    expect(NOT_IN_THE_EXPORT.bell_seen).toBeUndefined();
    expect(Object.keys(NOT_IN_THE_EXPORT).length).toBeGreaterThan(0);
    const counted = countOf(db);
    expect(NOT_IN_THE_EXPORT.music_recents).toBeTruthy();
    expect(counted).not.toHaveProperty('music_recents');
  });
});

describe('the Perch client contract', () => {
  test('the shell pins placement and disclosure behavior, and keeps no timer of its own for the perch', () => {
    const app = readFileSync(join(import.meta.dir, '../client/src/App.tsx'), 'utf8');
    const api = readFileSync(join(import.meta.dir, '../client/src/api.ts'), 'utf8');
    const css = readFileSync(join(import.meta.dir, '../client/src/app.css'), 'utf8');
    expect(app.length).toBeGreaterThan(0);
    expect(api.length).toBeGreaterThan(0);
    expect(css.length).toBeGreaterThan(0);

    expect(app.match(/<PerchBell/g)).toHaveLength(2);
    expect(app).toContain('className="perch-desk desk-only"');
    expect(app).toContain('className="perch-touch touch-only"');
    expect(app.indexOf("if (path === '/panel')")).toBeLessThan(app.indexOf('<PerchBell'));
    expect(app.indexOf("if (path === '/review')")).toBeLessThan(app.indexOf('<PerchBell'));
    expect(app).not.toContain('window.setInterval');
    expect(app).toContain("go('/owlery')");
    expect(app).toContain('const waiting = letters > 0;');

    expect(api).toContain("call<Perch>('/api/perch')");
    expect(css).toMatch(/\.perch-touch\s*\{[^}]*position:\s*absolute/s);
    expect(css).toMatch(/\.perch-popover\s*\{[^}]*background-color:\s*var\(--surface\)/s);
    const addedSelectors = [...css.matchAll(/(^|\n)(\.perch-[^{\s,]+)/g)].map((m) => m[2]);
    expect(addedSelectors.length).toBeGreaterThan(0);
    expect(addedSelectors.every((selector) => selector!.startsWith('.perch-'))).toBe(true);
  });
});
