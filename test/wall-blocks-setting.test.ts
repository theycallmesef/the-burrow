/**
 * Blocks on the wall (#116 for #45), at the server's seams: the summary lists the core setting to a
 * parent and to nobody else, the write route takes a whole hidden set a parent may save and refuses
 * every other, each save is audited, /api/panel carries `hidden` beside every block's data, and the
 * export, the restore and the restore drill carry the core table.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupTasks } from './fixtures/tasks.ts';
import { koinHouse } from './fixtures/koin.ts';
import { openDb, type DB } from '../server/db.ts';
import { collectExport, writeExport } from '../server/export.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { contentDifferences, countOf, restore } from '../server/restore-drill.ts';
import { seedContent, seedUsers } from '../server/seed.ts';
import { hiddenBlocks, restoreWall, setHiddenBlocks, WALL_EXPORT_PATH } from '../server/wall-blocks.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';

afterEach(cleanupTasks);
let tmp = '';
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-blocks-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const PATH = '/api/wall-settings/blocks';

async function summary(res: Response): Promise<Record<string, WallSettingView>> {
  expect(res.status).toBe(200);
  const { settings } = await res.json() as { settings: WallSettingView[] };
  return Object.fromEntries(settings.map((s) => [s.id, s]));
}

const panelOf = async (h: ReturnType<typeof koinHouse>) =>
  (await h.app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }))).json() as Promise<{ hidden: string[]; blocks: Record<string, unknown> }>;

describe('who sees Blocks on the wall', () => {
  test('a parent sees it in the whole-wall group, all showing', async () => {
    const h = koinHouse();
    const got = await summary(await h.call('Sam', '/api/wall-settings'));
    expect(got.blocks).toEqual({ id: 'blocks', label: 'wallLabelBlocks', icon: 'menu', block: 'wall', status: { key: 'wallStatusBlocksAll', values: {}, tone: 'normal' } });
  });

  test('a keeper of every module who is no parent does not, and the route refuses them', async () => {
    const h = koinHouse();
    const scopes = ['core:read', 'core:write', 'tasks:keeper', 'pensieve:keeper', 'grocery:keeper', 'calendar:keeper', 'owlery:keeper'];
    const token = h.token('A made-up helper', scopes, 'Sam');
    const got = await summary(await h.bearer(token, '/api/wall-settings'));
    expect(got.blocks).toBeUndefined();
    expect(Object.keys(got).length).toBeGreaterThan(0);
    expect((await h.bearer(token, PATH)).status).toBe(403);
    expect((await h.bearer(token, PATH, 'PUT', { hidden: ['music'] })).status).toBe(403);
    expect(hiddenBlocks(h.db)).toEqual([]);
  });

  test('a child is refused, reading or writing', async () => {
    const h = koinHouse();
    expect((await h.call('Nora', PATH)).status).toBe(403);
    expect((await h.call('Nora', PATH, 'PUT', { hidden: ['music'] })).status).toBe(403);
    expect(hiddenBlocks(h.db)).toEqual([]);
  });
});

describe('saving the hidden set', () => {
  test('{music}, then {today}, then none: each saved whole, the status says so, the panel follows', async () => {
    const h = koinHouse();
    const save = async (hidden: string[]) => {
      const res = await h.call('Sam', PATH, 'PUT', { hidden });
      expect(res.status).toBe(200);
      return res.json() as Promise<{ hidden: string[]; status: { key: string; values: Record<string, string> } }>;
    };
    expect(await save(['music'])).toEqual({ hidden: ['music'], status: { key: 'wallStatusBlocksOne', values: { a: 'Music' }, tone: 'normal' } as never });
    expect((await panelOf(h)).hidden).toEqual(['music']);
    expect((await summary(await h.call('Sam', '/api/wall-settings'))).blocks!.status).toEqual({ key: 'wallStatusBlocksOne', values: { a: 'Music' }, tone: 'normal' });
    expect((await save(['today'])).hidden).toEqual(['today']);
    expect((await panelOf(h)).hidden).toEqual(['today']);
    expect((await save([])).status.key).toBe('wallStatusBlocksAll');
    expect((await panelOf(h)).hidden).toEqual([]);
    expect(await (await h.call('Sam', PATH)).json()).toEqual({ hidden: [], status: { key: 'wallStatusBlocksAll', values: {}, tone: 'normal' } });
  });

  test('the right column (#117): {verse}, {photo}, and one block of each side column at once', async () => {
    const h = koinHouse();
    for (const [sent, saved] of [
      [['verse'], ['verse']],
      [['photo'], ['photo']],
      [['verse', 'music'], ['music', 'verse']],
      [['photo', 'today'], ['today', 'photo']],
      [['today', 'verse'], ['today', 'verse']],
      [['music', 'photo'], ['music', 'photo']],
    ] as const) {
      const res = await h.call('Sam', PATH, 'PUT', { hidden: sent });
      expect({ sent, status: res.status }).toEqual({ sent, status: 200 });
      expect(((await res.json()) as { hidden: string[] }).hidden).toEqual([...saved]);
      expect((await panelOf(h)).hidden).toEqual([...saved]);
    }
    const res = await h.call('Sam', PATH, 'PUT', { hidden: ['music', 'verse'] });
    expect(((await res.json()) as { status: unknown }).status).toEqual({ key: 'wallStatusBlocksTwo', values: { a: 'Music', b: DEFAULT_SKIN.wallGroupVerse }, tone: 'normal' });
  });

  test('every save is audited with the set it saved, a repeat save too', async () => {
    const h = koinHouse();
    for (const hidden of [['music'], ['music'], []]) expect((await h.call('Sam', PATH, 'PUT', { hidden })).status).toBe(200);
    const rows = h.db.query<{ action: string; meta: string }, []>("SELECT action, meta FROM audit_log WHERE action = 'wall.blocks' ORDER BY id").all();
    expect(rows.map((row) => JSON.parse(row.meta).hidden)).toEqual([['music'], ['music'], []]);
  });

  const REFUSED: [string, unknown][] = [
    ['the header', ['header']],
    ['the dock', ['dock']],
    ['Tasks', ['tasks']],
    ['an unknown id', ['garage']],
    ['both blocks of the left column', ['today', 'music']],
    ['both blocks of the right column', ['photo', 'verse']],
    ['a whole column with a block of the other', ['music', 'photo', 'verse']],
    ['no list', 'music'],
    ['a list of other things', [3]],
  ];
  for (const [what, hidden] of REFUSED) {
    test(`refuses ${what} with a clear error, and writes nothing`, async () => {
      const h = koinHouse();
      expect((await h.call('Sam', PATH, 'PUT', { hidden: ['music'] })).status).toBe(200);
      const res = await h.call('Sam', PATH, 'PUT', { hidden });
      expect(res.status).toBe(400);
      const { message } = await res.json() as { message: string };
      expect(message.length).toBeGreaterThan(10);
      expect(hiddenBlocks(h.db)).toEqual(['music']);
    });
  }

  test('a body that is not JSON is refused by the request-body guard', async () => {
    const h = koinHouse();
    const res = await h.call('Sam', PATH, 'PUT', undefined, { 'content-type': 'application/json' });
    expect(res.status).toBe(400);
  });
});

describe('the panel', () => {
  test('carries `hidden`, empty by default, and still every block\'s data with a block hidden', async () => {
    const h = koinHouse();
    const before = await panelOf(h);
    expect(before.hidden).toEqual([]);
    expect((await h.call('Sam', PATH, 'PUT', { hidden: ['today'] })).status).toBe(200);
    const after = await panelOf(h);
    expect(after.hidden).toEqual(['today']);
    expect(Object.keys(after.blocks).sort()).toEqual(Object.keys(before.blocks).sort());
    expect(after.blocks.calendar).toBeDefined();
  });
});

describe('export and restore', () => {
  const house = (hidden: Parameters<typeof setHiddenBlocks>[1]): DB => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    seedContent(db);
    setHiddenBlocks(db, hidden);
    return db;
  };

  test('the export writes wall.md with the hidden set, and "none" with every block showing', () => {
    const file = (db: DB) => collectExport(db).find(({ path }) => path === WALL_EXPORT_PATH)!.content!;
    expect(file(house(['music']))).toContain('- hidden: music\n');
    expect(file(house([]))).toContain('- hidden: none\n');
  });

  test('a restore brings the set back, the drill counts and compares it, and the export after it is byte-identical', () => {
    const live = house(['today']);
    const dir = join(tmp, rid('wall-export'));
    writeExport(live, dir);
    const target = join(tmp, `${rid('wall-restored')}.sqlite`);
    const counts = restore(dir, target);
    expect(counts.wall_hidden_blocks).toBe(1);
    expect(countOf(live).wall_hidden_blocks).toBe(1);
    const restored = openDb(target, allMigrations());
    expect(hiddenBlocks(restored)).toEqual(['today']);
    expect(contentDifferences(live, restored)).toEqual([]);
    expect(collectExport(restored).find(({ path }) => path === WALL_EXPORT_PATH)!.content).toBe(readFileSync(join(dir, WALL_EXPORT_PATH), 'utf8'));
    // A changed row is named by the drill.
    restored.query("UPDATE wall_hidden_blocks SET block = 'music'").run();
    expect(contentDifferences(live, restored).some((line) => line.startsWith('wall_hidden_blocks'))).toBe(true);
    restored.close();
    live.close();
  });

  test('an export from before #116 has no wall.md, and every block shows', () => {
    const db = house(['music']);
    restoreWall(db, null);
    expect(hiddenBlocks(db)).toEqual(['music']);
    const fresh = openDb(':memory:', allMigrations());
    restoreWall(fresh, null);
    expect(hiddenBlocks(fresh)).toEqual([]);
  });

  test('a wall.md the wall cannot draw is refused, naming the file', () => {
    const db = openDb(':memory:', allMigrations());
    expect(() => restoreWall(db, '# The kitchen wall\n\n- hidden: today, music\n')).toThrow(WALL_EXPORT_PATH);
    expect(() => restoreWall(db, '# The kitchen wall\n')).toThrow(WALL_EXPORT_PATH);
  });
});

// #118: what a hidden block means on the hub. A module setting whose place sits in a hidden block
// says so in the warning tone, in place of its own status, and still opens and saves.
describe('settings in a hidden block', () => {
  const warn = (block: string): WallSettingView['status'] => ({ key: 'wallStatusNotOnWall', values: { block }, tone: 'warning' });

  test('Today hidden: the faces and the dinner warn; adding events, Tasks\' settings and the note keep their own', async () => {
    const h = koinHouse();
    setHiddenBlocks(h.db, ['today']);
    const res = await h.call('Sam', '/api/wall-settings');
    const got = await summary(res.clone());
    expect(got.faces!.status).toEqual(warn('Today'));
    expect(got.dinner!.status).toEqual(warn('Today'));
    for (const id of ['calendar', 'coin', 'countdowns', 'note', 'night']) expect(got[id]!.status.key).not.toBe('wallStatusNotOnWall');
    expect(got.blocks!.status).toEqual({ key: 'wallStatusBlocksOne', values: { a: 'Today' }, tone: 'normal' });
    expect((await res.json() as { hidden: string[] }).hidden).toEqual(['today']);
  });

  test('Music hidden: no setting lives in Music, so nothing warns', async () => {
    const h = koinHouse();
    setHiddenBlocks(h.db, ['music']);
    const got = await summary(await h.call('Sam', '/api/wall-settings'));
    expect(Object.values(got).filter((s) => s.status.tone === 'warning' && s.status.key === 'wallStatusNotOnWall')).toEqual([]);
  });

  test('a keeper sees the warning on their own setting, and the hidden set for the drawing', async () => {
    const h = koinHouse();
    setHiddenBlocks(h.db, ['today']);
    const token = h.token('A made-up helper', ['core:read', 'grocery:keeper'], 'Sam');
    const res = await h.bearer(token, '/api/wall-settings');
    const answer = await res.clone().json() as { hidden: string[] };
    const got = await summary(res);
    expect(Object.keys(got)).toEqual(['dinner']);
    expect(got.dinner!.status).toEqual(warn('Today'));
    expect(answer.hidden).toEqual(['today']);
  });

  test('with Today hidden, the dinner still saves, and the hub shows the dish again once Today is back', async () => {
    const h = koinHouse();
    setHiddenBlocks(h.db, ['today']);
    const { houseDayOf } = await import('../server/modules/grocery/dinner.ts');
    const day = houseDayOf(new Date());
    expect((await h.call('Sam', `/api/m/grocery/dinner/${day}`, 'PUT', { dish: 'Made-up stew' })).status).toBe(200);
    expect((await summary(await h.call('Sam', '/api/wall-settings'))).dinner!.status).toEqual(warn('Today'));
    setHiddenBlocks(h.db, []);
    expect((await summary(await h.call('Sam', '/api/wall-settings'))).dinner!.status).toEqual({ key: 'wallStatusDinner', values: { dish: 'Made-up stew' }, tone: 'normal' });
  });
});
