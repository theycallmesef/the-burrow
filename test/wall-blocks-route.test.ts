import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { allMigrations, MODULES } from '../server/modules/index.ts';
import { contentDifferences, countOf, restore } from '../server/restore-drill.ts';
import { seedContent, seedUsers } from '../server/seed.ts';
import { BLOCKS_SETTING, hiddenBlocks, saveHiddenBlocks } from '../server/wall-blocks.ts';
import { wallSettingsFor } from '../server/wall-settings.ts';
import { cleanupTasks } from './fixtures/tasks.ts';
import { koinHouse } from './fixtures/koin.ts';
import { STAGE_PLACES, validHiddenSets } from '../shared/wall-blocks.ts';
import { WALL_PLACES } from '../client/src/wall/home/places.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import type { Actor } from '../server/auth.ts';

// #45: Blocks on the wall, over HTTP and through the export. Signed in as a parent (Sam), a child
// (Nora), and an agent token bound to a parent.
afterEach(cleanupTasks);
const tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-blocks-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const WRITE = '/api/wall-settings/blocks';
const audits = (h: ReturnType<typeof koinHouse>) =>
  h.db.query<{ meta: string }, []>("SELECT meta FROM audit_log WHERE action = 'wall.blocks' ORDER BY id").all().map((row) => JSON.parse(row.meta) as { hidden: string[] });

describe('the write route', () => {
  test('a parent saves every set the wall can draw, each audited, and the panel carries it', async () => {
    const h = koinHouse();
    for (const hidden of validHiddenSets()) {
      const res = await h.call('Sam', WRITE, 'PUT', { hidden: [...hidden].reverse() });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ hidden });
      expect(hiddenBlocks(h.db)).toEqual(hidden);
      const panel = await (await h.app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }))).json() as { hidden: string[]; blocks: Record<string, unknown> };
      expect(panel.hidden).toEqual(hidden);
      // Every block's data still comes: the doors read it.
      for (const id of ['calendar', 'map', 'tasks', 'pensieve', 'scriptorium']) expect(panel.blocks).toHaveProperty(id);
    }
    expect(audits(h).map((row) => row.hidden)).toEqual(validHiddenSets());
  });

  test('the frame, Tasks, unknown ids, an emptied column and a malformed body are refused, and nothing is saved', async () => {
    const h = koinHouse();
    await h.call('Sam', WRITE, 'PUT', { hidden: ['music'] });
    for (const hidden of [['header'], ['dock'], ['tasks'], ['weather'], ['today', 'music'], ['photo', 'verse'], 'music', [1], null]) {
      const res = await h.call('Sam', WRITE, 'PUT', { hidden });
      expect([JSON.stringify(hidden), res.status]).toEqual([JSON.stringify(hidden), 400]);
    }
    expect(hiddenBlocks(h.db)).toEqual(['music']);
    expect(audits(h)).toHaveLength(1);
  });

  test('a child, a keeper token and someone signed out cannot change it', async () => {
    const h = koinHouse();
    expect((await h.call('Nora', WRITE, 'PUT', { hidden: ['music'] })).status).toBe(403);
    const keeper = h.token('A made-up helper', ['core:read', 'core:write', 'map:keeper', 'pensieve:keeper'], 'Sam');
    expect((await h.bearer(keeper, WRITE, 'PUT', { hidden: ['music'] })).status).toBe(403);
    const out = await h.app.fetch(new Request(`http://burrow.local${WRITE}`, { method: 'PUT', headers: { host: 'burrow.local', 'content-type': 'application/json' }, body: '{"hidden":[]}' }));
    expect(out.status).toBe(401);
    expect(hiddenBlocks(h.db)).toEqual([]);
  });

  test('the panel says every block shows by default', async () => {
    const h = koinHouse();
    const panel = await (await h.app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }))).json() as { hidden: string[] };
    expect(panel.hidden).toEqual([]);
  });
});

describe('the summary', () => {
  const byId = (settings: WallSettingView[]) => Object.fromEntries(settings.map((s) => [s.id, s]));
  const parent = (h: ReturnType<typeof koinHouse>) => h.db.query<{ id: string }, []>("SELECT id FROM users WHERE name = 'Sam'").get()!.id;

  test('a parent sees Blocks on the wall with its status; a keeper token never does', async () => {
    const h = koinHouse();
    const sam = { kind: 'user', user: { id: parent(h), role: 'admin' }, scopes: ['*'] } as unknown as Actor;
    const statusOf = () => byId(wallSettingsFor(h.db, sam, MODULES, new Date(), [BLOCKS_SETTING])).blocks!.status;
    expect(statusOf()).toEqual({ key: 'wallStatusBlocksAll', values: {}, tone: 'normal' });
    saveHiddenBlocks(h.db, ['verse']);
    expect(statusOf()).toEqual({ key: 'wallStatusBlocksOne', values: { block: 'Verse' }, tone: 'normal' });
    saveHiddenBlocks(h.db, ['music', 'photo']);
    expect(statusOf()).toEqual({ key: 'wallStatusBlocksTwo', values: { block: 'Music', other: 'Photo' }, tone: 'normal' });
    expect(byId(wallSettingsFor(h.db, sam, MODULES, new Date(), [BLOCKS_SETTING])).blocks).toMatchObject({ label: 'wallLabelBlocks', icon: 'tv', block: 'wall' });

    const keeper = { kind: 'agent', user_id: parent(h), scopes: ['core:read', 'pensieve:keeper'] } as unknown as Actor;
    const seen = wallSettingsFor(h.db, keeper, MODULES, new Date(), [BLOCKS_SETTING]).map((s) => s.id);
    expect(seen).not.toContain('blocks');
    expect(seen).toContain('faces');
  });

  test('a module setting in a hidden block says it is not on the wall, in warning tone; the note stays pinned', async () => {
    const h = koinHouse();
    const quiet = await (await h.call('Sam', '/api/wall-settings')).json() as { settings: WallSettingView[]; hidden: string[] };
    expect(quiet.hidden).toEqual([]);
    expect(quiet.settings.every((s) => s.status.key !== 'wallStatusNotOnWall')).toBe(true);

    await h.call('Sam', WRITE, 'PUT', { hidden: ['today', 'photo'] });
    const res = await (await h.call('Sam', '/api/wall-settings')).json() as { settings: WallSettingView[]; hidden: string[] };
    expect(res.hidden).toEqual(['today', 'photo']);
    const got = byId(res.settings);
    for (const id of ['dinner', 'faces']) {
      expect(got[id]!.status).toEqual({ key: 'wallStatusNotOnWall', values: { block: 'Today' }, tone: 'warning' });
    }
    // Adding events lives behind THE DAY's door, which hiding Today leaves alone.
    expect(got.calendar!.status.key).not.toBe('wallStatusNotOnWall');
    // The note is pinned on the stage, not in the photo: it stays on the wall.
    expect(got.note!.status.key).not.toBe('wallStatusNotOnWall');
    // Tasks never hides, so its settings keep their own lines.
    expect(got.coin!.status.key).not.toBe('wallStatusNotOnWall');
    expect(got.countdowns!.status.key).not.toBe('wallStatusNotOnWall');
  });

  test('the places pinned on the stage are the client\'s', () => {
    const onStage = Object.entries(WALL_PLACES).filter(([, place]) => place.in === 'stage').map(([id]) => id);
    expect([...STAGE_PLACES]).toEqual(onStage);
  });
});

describe('export and restore', () => {
  test('the hidden blocks are exported as wall.json, restored, counted and compared', () => {
    const live = openDb(join(tmp, 'live.sqlite'), allMigrations());
    seedUsers(live);
    seedContent(live);
    saveHiddenBlocks(live, ['music', 'verse']);
    const dir = join(tmp, 'export');
    writeExport(live, dir);
    expect(JSON.parse(readFileSync(join(dir, 'wall.json'), 'utf8'))).toEqual({ hidden: ['music', 'verse'] });
    const target = join(tmp, 'restored.sqlite');
    const counts = restore(dir, target);
    expect(counts.wall_hidden_blocks).toBe(2);
    expect(countOf(live).wall_hidden_blocks).toBe(2);
    const back = openDb(target, allMigrations());
    expect(hiddenBlocks(back)).toEqual(['music', 'verse']);
    expect(contentDifferences(live, back)).toEqual([]);
    // Audit the audit: a different block with the same count is a difference.
    back.query("UPDATE wall_hidden_blocks SET block = 'today' WHERE block = 'music'").run();
    expect(contentDifferences(live, back).join('\n')).toContain('wall_hidden_blocks');
    back.close();
    live.close();
  });

  test('a hand-edited wall.json that would empty a column is refused', () => {
    const live = openDb(join(tmp, 'live-bad.sqlite'), allMigrations());
    seedUsers(live);
    seedContent(live);
    const dir = join(tmp, 'export-bad');
    writeExport(live, dir);
    writeFileSync(join(dir, 'wall.json'), '{"hidden":["today","music"]}\n');
    expect(() => restore(dir, join(tmp, 'restored-bad.sqlite'))).toThrow('wall.json');
    live.close();
  });

  test('the table refuses a block the wall cannot hide', () => {
    const db = openDb(join(tmp, 'check.sqlite'), allMigrations());
    expect(() => db.query("INSERT INTO wall_hidden_blocks (block) VALUES ('tasks')").run()).toThrow();
    db.close();
  });
});
