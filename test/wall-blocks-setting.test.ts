/**
 * Blocks on the wall (#116 for #45), at the server's seams: the summary lists the core setting to a
 * parent and to nobody else, the write route takes a whole hidden set a parent may save and refuses
 * every other, each save is audited, /api/panel carries `hidden` beside every block's data, and the
 * export, the restore and the restore drill carry the core table.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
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
import { configureHomeAssistant, HomeAssistantClient } from '../server/ha.ts';
import { CALM, mostUrgentWallStatus, statusWords, type WallSettingView } from '../shared/wall-settings.ts';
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
    expect(got.blocks).toMatchObject({ id: 'blocks', label: 'wallLabelBlocks', icon: 'menu', block: 'wall', status: { key: 'wallStatusBlocksAll', values: {}, tone: 'normal' } });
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
    expect(await save(['music'])).toMatchObject({ hidden: ['music'], status: { key: 'wallStatusBlocksOne', values: { a: 'Music' }, tone: 'normal' } as never });
    expect((await panelOf(h)).hidden).toEqual(['music']);
    expect((await summary(await h.call('Sam', '/api/wall-settings'))).blocks!.status).toMatchObject({ key: 'wallStatusBlocksOne', values: { a: 'Music' }, tone: 'normal' });
    expect((await save(['today'])).hidden).toEqual(['today']);
    expect((await panelOf(h)).hidden).toEqual(['today']);
    expect((await save([])).status.key).toBe('wallStatusBlocksAll');
    expect((await panelOf(h)).hidden).toEqual([]);
    expect(await (await h.call('Sam', PATH)).json()).toMatchObject({ hidden: [], status: { key: 'wallStatusBlocksAll', values: {}, tone: 'normal' } });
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
    expect(((await res.json()) as { status: unknown }).status).toMatchObject({ key: 'wallStatusBlocksTwo', values: { a: 'Music', b: DEFAULT_SKIN.wallGroupVerse }, tone: 'normal' });
  });

  test('Tasks (#284): alone, with one block of each side column, and back; the status names one, two and three blocks', async () => {
    const h = koinHouse();
    const { tasks, wallGroupVerse } = DEFAULT_SKIN;
    const sent: [string[], WallSettingView['status']['key'], Record<string, string>][] = [
      [['tasks'], 'wallStatusBlocksOne', { a: tasks }],
      [['tasks', 'music'], 'wallStatusBlocksTwo', { a: 'Music', b: tasks }],
      [['tasks', 'verse'], 'wallStatusBlocksTwo', { a: tasks, b: wallGroupVerse }],
      [['verse', 'tasks', 'music'], 'wallStatusBlocksThree', { a: 'Music', b: tasks, c: wallGroupVerse }],
      [[], 'wallStatusBlocksAll', {}],
    ];
    for (const [hidden, key, values] of sent) {
      expect((await h.call('Sam', PATH, 'PUT', { hidden })).status).toBe(200);
      expect((await summary(await h.call('Sam', '/api/wall-settings'))).blocks!.status).toMatchObject({ key, values, tone: 'normal' });
      const panel = await panelOf(h);
      expect([...panel.hidden].sort()).toEqual([...hidden].sort());
      expect(panel.blocks.tasks, 'the doors still have Tasks\' data').toBeDefined();
    }
    const rows = h.db.query<{ meta: string }, []>("SELECT meta FROM audit_log WHERE action = 'wall.blocks' ORDER BY id").all();
    expect(rows.map((row) => JSON.parse(row.meta).hidden)).toEqual([['tasks'], ['music', 'tasks'], ['tasks', 'verse'], ['music', 'tasks', 'verse'], []]);
  });

  test('a side column (#285): both its blocks, with one block of the other side too, and back', async () => {
    const h = koinHouse();
    for (const hidden of [['today', 'music'], ['today', 'music', 'verse'], ['today', 'music', 'photo'], ['photo', 'verse'], ['music', 'photo', 'verse'], ['today', 'photo', 'verse'], []]) {
      const res = await h.call('Sam', PATH, 'PUT', { hidden });
      expect({ hidden, status: res.status }).toEqual({ hidden, status: 200 });
      expect((await panelOf(h)).hidden).toEqual(hidden);
    }
    const refused = await h.call('Sam', PATH, 'PUT', { hidden: ['today', 'music', 'tasks'] });
    expect((await refused.json() as { message: string }).message).toContain('one column hidden at a time');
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
    ['Tasks and the whole left column', ['tasks', 'today', 'music']],
    ['Tasks and the whole right column', ['tasks', 'photo', 'verse']],
    ['an unknown id', ['garage']],
    ['both side columns', ['today', 'music', 'photo', 'verse']],
    ['every block', ['today', 'music', 'tasks', 'photo', 'verse']],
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
    const live = house(['tasks']);
    const dir = join(tmp, rid('wall-export'));
    writeExport(live, dir);
    const target = join(tmp, `${rid('wall-restored')}.sqlite`);
    const counts = restore(dir, target);
    expect(counts.wall_hidden_blocks).toBe(1);
    expect(countOf(live).wall_hidden_blocks).toBe(1);
    const restored = openDb(target, allMigrations());
    expect(hiddenBlocks(restored)).toEqual(['tasks']);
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
    expect(() => restoreWall(db, '# The kitchen wall\n\n- hidden: today, music, tasks\n')).toThrow(WALL_EXPORT_PATH);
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
    expect(got.blocks!.status).toMatchObject({ key: 'wallStatusBlocksOne', values: { a: 'Today' }, tone: 'normal' });
    expect((await res.json() as { hidden: string[] }).hidden).toEqual(['today']);
  });

  test('Tasks hidden (#284): the coin and the countdowns warn, the rest keep their own, and a save of either is still taken', async () => {
    const h = koinHouse();
    setHiddenBlocks(h.db, ['tasks']);
    const got = await summary(await h.call('Sam', '/api/wall-settings'));
    for (const id of ['coin', 'countdowns']) expect(got[id]!.status).toEqual(warn(DEFAULT_SKIN.tasks));
    for (const id of ['faces', 'dinner', 'calendar', 'note', 'night']) expect(got[id]!.status.key).not.toBe('wallStatusNotOnWall');
    const nora = h.db.query<{ id: string }, []>("SELECT id FROM users WHERE name = 'Nora'").get()!.id;
    expect((await h.call('Sam', `/api/m/tasks/koin/people/${nora}`, 'PUT', { earns: true })).status).toBe(200);
    const given = await h.call('Sam', '/api/m/tasks/koin/hand', 'POST', { user_id: nora, amount: 4, reason: 'For a made-up kindness', request_key: rid('made-up') });
    expect(await given.json()).toMatchObject({ state: 'done' });
    const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    expect((await h.call('Sam', '/api/m/calendar/countdowns', 'POST', { name: 'Made-up trip', day })).status).toBe(200);
  });

  test('the left column hidden (#285): the faces and the dinner warn, and a dinner save is still taken; the right one: only the note, as with the Photo hidden', async () => {
    const h = koinHouse();
    const warned = async () => Object.entries(await summary(await h.call('Sam', '/api/wall-settings'))).filter(([, s]) => s.status.key === 'wallStatusNotOnWall').map(([id]) => id).sort();
    setHiddenBlocks(h.db, ['today', 'music']);
    expect(await warned()).toEqual(['dinner', 'faces']);
    const { houseDayOf } = await import('../server/modules/grocery/dinner.ts');
    expect((await h.call('Sam', `/api/m/grocery/dinner/${houseDayOf(new Date())}`, 'PUT', { dish: 'Made-up stew' })).status).toBe(200);
    setHiddenBlocks(h.db, ['photo']);
    const withPhoto = await warned();
    setHiddenBlocks(h.db, ['photo', 'verse']);
    expect(await warned()).toEqual(withPhoto);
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

// #120: a showing block whose source was never set up says so, calmly; the check is each module's own.
describe('a block that is not set up', () => {
  const CAL = ['BURROW_CAL_FAMILY_REFRESH_TOKEN', 'BURROW_CAL_FAMILY_CALENDAR_ID', 'BURROW_CAL_WORK_REFRESH_TOKEN'];
  const ENV = [...CAL, 'BURROW_DEMO_MODE', 'BURROW_IMMICH_URL', 'BURROW_IMMICH_KEY', 'BURROW_HASS_URL', 'BURROW_HASS_TOKEN', 'BURROW_HA_URL', 'BURROW_HA_TOKEN'];
  let kept: Record<string, string | undefined> = {};
  beforeEach(() => {
    kept = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
    for (const name of ENV) delete process.env[name];
    configureHomeAssistant(null);
  });
  afterEach(() => {
    for (const name of ENV) { if (kept[name] === undefined) delete process.env[name]; else process.env[name] = kept[name]; }
    configureHomeAssistant(null);
  });

  type House = ReturnType<typeof koinHouse>;
  const page = async (h: House) => (await h.call('Sam', PATH)).json() as Promise<{ hidden: string[]; notSetUp: string[] }>;
  const row = async (h: House) => (await summary(await h.call('Sam', '/api/wall-settings'))).blocks!.status;
  const rowWords = async (h: House) => statusWords(await row(h), (key) => DEFAULT_SKIN[key]);
  const addVerse = async (h: House) => {
    const deck = await h.call('Sam', '/api/m/scriptorium/decks', 'POST', { name: 'Made-up verses' });
    expect(deck.status).toBe(200);
    const { slug } = await deck.json() as { slug: string };
    const note = await h.call('Sam', `/api/m/scriptorium/decks/${slug}/notes`, 'POST', { kind: 'verse', reference: 'Made-up 1:1', text: 'A made-up verse of a few plain words' });
    expect(note.status).toBe(200);
  };

  test('an empty verse deck: the row and the Verse switch say so, in the calm tone; adding a verse removes it', async () => {
    const h = koinHouse();
    setHiddenBlocks(h.db, ['music', 'photo']);
    h.db.query("INSERT INTO calendar_feeds (id, label, state, attempts, updated_at) VALUES ('family', 'Family', 'connected', 0, '2026-10-24')").run();
    expect(await rowWords(h)).toBe('Music and Photo hidden · Verse has nothing to show');
    expect((await row(h)).tone).toBe('normal');
    expect((await page(h)).notSetUp).toEqual(['verse']);
    await addVerse(h);
    expect(await rowWords(h)).toBe('Music and Photo hidden');
    expect((await page(h)).notSetUp).toEqual([]);
  });

  test('nothing set up: a clause per showing block, in the page\'s order, and never one for Tasks', async () => {
    const h = koinHouse();
    expect((await page(h)).notSetUp).toEqual(['today', 'music', 'photo', 'verse']);
    expect(await rowWords(h)).toBe('All showing · Today has nothing to show · Music has nothing to show · Photo has nothing to show · Verse has nothing to show');
  });

  test('a hidden block has no hint; the save that hides it answers without it, and with it once back', async () => {
    const h = koinHouse();
    const save = async (hidden: string[]) => (await h.call('Sam', PATH, 'PUT', { hidden })).json() as Promise<{ notSetUp: string[]; status: WallSettingView['status'] }>;
    const without = await save(['verse']);
    expect(without.notSetUp).toEqual(['today', 'music', 'photo']);
    expect(statusWords(without.status, (key) => DEFAULT_SKIN[key])).not.toContain('Verse has');
    expect((await save([])).notSetUp).toContain('verse');
  });

  test('demo mode on: the calendar, the photo and the music count as set up', async () => {
    process.env.BURROW_DEMO_MODE = 'on';
    expect((await page(koinHouse())).notSetUp).toEqual(['verse']);
  });

  test('Music: no Home Assistant client hints; a client that is not answering, or not started yet, does not', async () => {
    const h = koinHouse();
    expect((await page(h)).notSetUp).toContain('music');
    configureHomeAssistant(new HomeAssistantClient('http://127.0.0.1:9', 'made-up'));
    expect((await page(h)).notSetUp).not.toContain('music');
    configureHomeAssistant(null);
    process.env.BURROW_HASS_URL = 'http://127.0.0.1:9';
    process.env.BURROW_HASS_TOKEN = 'made-up';
    expect((await page(h)).notSetUp).not.toContain('music');
  });

  test('the calendar: a feed connected with no events, broken or paused has no hint', async () => {
    const h = koinHouse();
    h.db.query("INSERT INTO calendar_feeds (id, label, state, attempts, updated_at) VALUES ('family', 'Family', 'not_connected', 0, '2026-10-24')").run();
    expect((await page(h)).notSetUp).toContain('today');
    for (const state of ['connected', 'disconnected', 'paused']) {
      h.db.query('UPDATE calendar_feeds SET state = ?').run(state);
      expect({ state, hint: (await page(h)).notSetUp.includes('today') }).toEqual({ state, hint: false });
    }
  });

  test('the calendar: a feed with its keys, before its first sync answers, has no hint', async () => {
    process.env.BURROW_CAL_FAMILY_REFRESH_TOKEN = 'made-up';
    process.env.BURROW_CAL_FAMILY_CALENDAR_ID = 'made-up';
    expect((await page(koinHouse())).notSetUp).not.toContain('today');
  });

  test("the calendar: a house with no feed whose own events are on the wall has no hint", async () => {
    const h = koinHouse();
    h.db.query("INSERT INTO calendar_feeds (id, label, state, attempts, updated_at) VALUES ('family', 'Family', 'not_connected', 0, '2026-10-24')").run();
    expect((await page(h)).notSetUp).toContain('today');
    h.db.query("INSERT INTO calendar_events (id, feed_id, title, all_day, start_date, end_date, updated_at) VALUES ('family:made-up', 'family', 'A made-up picnic', 1, '2026-10-24', '2026-10-25', '2026-10-24')").run();
    expect((await page(h)).notSetUp).not.toContain('today');
  });

  test('the photo: a photo server that has never answered has no hint', async () => {
    const h = koinHouse();
    process.env.BURROW_IMMICH_URL = 'http://127.0.0.1:9';
    process.env.BURROW_IMMICH_KEY = 'made-up';
    expect((await page(h)).notSetUp).not.toContain('photo');
  });

  test("Home's keeper row does not change for a hint", async () => {
    const h = koinHouse();
    const blocks = (await summary(await h.call('Sam', '/api/wall-settings'))).blocks!;
    expect(blocks.status.clauses).toHaveLength(4);
    expect(mostUrgentWallStatus([blocks])).toEqual(CALM);
  });

  test('a keeper without parent rights is told nothing of it', async () => {
    const h = koinHouse();
    const token = h.token('A made-up helper', ['core:read', 'calendar:keeper', 'pensieve:keeper'], 'Sam');
    const res = await h.bearer(token, '/api/wall-settings');
    expect(await res.text()).not.toMatch(/wallStatusBlocks|notSetUp/);
  });
});
