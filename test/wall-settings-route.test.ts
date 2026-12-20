import { afterEach, describe, expect, test } from 'bun:test';
import { userId } from '../server/seed.ts';
import { cleanupTasks } from './fixtures/tasks.ts';
import { koinHouse, DAY } from './fixtures/koin.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';

// Seam 1 (#49): the Wall settings summary, over HTTP, with a seeded database. Signed in as a parent,
// as a keeper of tasks only (an agent token bound to a parent), and as a child.
afterEach(cleanupTasks);

const PATH = '/api/wall-settings';
// Seven module settings and the one core setting (Blocks on the wall, #116), which only a parent sees.
const ALL = ['coin', 'faces', 'night', 'countdowns', 'calendar', 'dinner', 'note', 'blocks'];

async function settingsOf(res: Response): Promise<Record<string, WallSettingView>> {
  expect(res.status).toBe(200);
  const { settings } = await res.json() as { settings: WallSettingView[] };
  return Object.fromEntries(settings.map((s) => [s.id, s]));
}
const says = (s: WallSettingView | undefined) => ({ key: s?.status.key, values: s?.status.values, tone: s?.status.tone });

describe('who sees what', () => {
  test('a parent sees all eight settings, in a bare house, with their unset statuses', async () => {
    const h = koinHouse();
    const got = await settingsOf(await h.call('Sam', PATH));
    expect(Object.keys(got).sort()).toEqual([...ALL].sort());
    expect(says(got.coin).key).toBe('wallStatusAsksNone');
    expect(says(got.faces).key).toBe('wallStatusFacesNone');
    expect(says(got.countdowns).key).toStartWith('wallStatusCountdowns');
    expect(says(got.dinner).key).toBe('wallStatusDinnerNone');
    expect(says(got.calendar)).toEqual({ key: 'wallStatusEventsOff', values: {}, tone: 'normal' });
    expect(says(got.note).key).toBe('wallStatusNoteBlank');
    // Unset, the wall still rests by its default hours, and the line says so.
    expect(says(got.night)).toEqual({ key: 'wallStatusNightDefault', values: { from: '9 PM', to: '6 AM' }, tone: 'normal' });
    expect(got.coin).toMatchObject({ label: 'coinName', icon: 'coin', block: 'tasks', place: 'koin' });
    expect(got.night).toMatchObject({ block: 'wall' });
    expect(got.night!.place).toBeUndefined();
  });

  test('a keeper of tasks sees only the coin row', async () => {
    const h = koinHouse();
    const token = h.token('A made-up helper', ['core:read', 'tasks:read', 'tasks:keeper'], 'Sam');
    const got = await settingsOf(await h.bearer(token, PATH));
    expect(Object.keys(got)).toEqual(['coin']);
  });

  test('a keeper of two modules sees those modules\' settings and no others', async () => {
    const h = koinHouse();
    const token = h.token('A made-up helper', ['core:read', 'pensieve:read', 'pensieve:keeper', 'grocery:read', 'grocery:keeper'], 'Sam');
    expect(Object.keys(await settingsOf(await h.bearer(token, PATH))).sort()).toEqual(['dinner', 'faces', 'night']);
  });

  test('a token with no keeper scope gets the unknown-address answer', async () => {
    const h = koinHouse();
    const token = h.token('A made-up reader', ['core:read', 'tasks:read'], 'Sam');
    expect((await h.bearer(token, PATH)).status).toBe(404);
  });

  test('a child gets the unknown-address answer, and so does someone signed out', async () => {
    const h = koinHouse();
    expect((await h.call('Nora', PATH)).status).toBe(404);
    const signedOut = await h.app.fetch(new Request(`http://burrow.local${PATH}`, { headers: { host: 'burrow.local' } }));
    expect([401, 404]).toContain(signedOut.status);
  });

  test('it is not on the wall: a wall request gets nothing', async () => {
    const h = koinHouse();
    expect((await h.panel('/../wall-settings')).status).not.toBe(200);
    expect((await h.app.fetch(new Request(`http://burrow.local/api/panel/wall-settings`, { headers: { host: 'burrow.local' } }))).status).toBe(404);
  });
});

describe('the live status lines', () => {
  test('asks waiting: one, then many (a house holds at most three a person; the 99+ cap is held in the render test)', async () => {
    const h = koinHouse();
    const now = new Date().toISOString();
    h.db.query("INSERT INTO tasks_koin_items(id,name,picture,price,archived_at,created_at,updated_at) VALUES ('item_made_up','A made-up treat','treat',3,NULL,?,?)").run(now, now);
    const hold = (who: string) => h.db.query("INSERT INTO tasks_koin(user_id,kind,amount,item_id,item_name,request_key,by_person,actor,via,at) VALUES (?,'hold',-3,'item_made_up','A made-up treat',?,?,?,'wall',?)")
      .run(userId(who), crypto.randomUUID(), userId(who), `user:${userId(who)}`, now);
    for (const name of ['Nora', 'Eli']) {
      expect((await h.call('Sam', `/api/m/tasks/koin/people/${userId(name)}`, 'PUT', { earns: true })).status).toBe(200);
      expect((await h.call('Sam', '/api/m/tasks/koin/hand', 'POST', { user_id: userId(name), amount: 600, reason: 'For a made-up kindness', request_key: crypto.randomUUID() })).status).toBe(200);
    }
    hold('Nora');
    expect(says((await settingsOf(await h.call('Sam', PATH))).coin)).toEqual({ key: 'wallStatusAsksOne', values: {}, tone: 'normal' });
    hold('Eli');
    expect(says((await settingsOf(await h.call('Sam', PATH))).coin)).toEqual({ key: 'wallStatusAsks', values: { n: '2' }, tone: 'normal' });
    hold('Nora');
    expect(says((await settingsOf(await h.call('Sam', PATH))).coin)).toEqual({ key: 'wallStatusAsks', values: { n: '3' }, tone: 'normal' });
  });

  test('faces set, night hours set, dinner set, note edited, a countdown showing', async () => {
    const h = koinHouse();
    const sam = userId('Sam');
    const at = new Date().toISOString();
    h.db.query("INSERT INTO pensieve_faces(user_id, person_id, names) VALUES (?, '11111111-2222-3333-4444-555555555555', '[]')").run(userId('Nora'));
    h.db.query("INSERT INTO pensieve_front(id, rest_from, wake_at, set_by, set_at) VALUES (1, '21:30', '06:15', ?, ?)").run(sam, at);
    h.db.query("INSERT INTO grocery_dinners(day, dish, via, set_by, set_at) VALUES (?, 'Shepherd’s pie', 'phone', ?, ?)").run(DAY, sam, at);
    h.db.query("INSERT INTO owlery_note_sheets(id, state, rev, started_at, updated_at) VALUES ('sheet_made_up', 'current', 1, ?, ?)").run(at, new Date(Date.now() - 2 * 3600_000).toISOString());
    h.db.query("INSERT INTO owlery_note_strokes(id, sheet, seq, stroke, drawn_at) VALUES ('stroke_made_up', 'sheet_made_up', 1, ?, ?)").run(JSON.stringify({ id: 'stroke_made_up', p: [[1, 1], [9, 9]], c: 'black', w: 2 }), at);
    expect((await h.call('Sam', '/api/m/calendar/countdowns', 'POST', { name: 'Beach trip', day: '2026-10-25' })).status).toBe(200);
    h.db.query('UPDATE calendar_wall_setting SET allow_adds = 1 WHERE id = 1').run();

    const got = await settingsOf(await h.call('Sam', PATH));
    expect(says(got.faces)).toEqual({ key: 'wallStatusFaces', values: { n: 1, m: expect.any(Number) }, tone: 'normal' });
    expect(got.faces!.status.values.m as number).toBeGreaterThanOrEqual(2);
    expect(says(got.night)).toEqual({ key: 'wallStatusNight', values: { from: '9:30 PM', to: '6:15 AM' }, tone: 'normal' });
    expect(says(got.dinner)).toEqual({ key: 'wallStatusDinner', values: { dish: 'Shepherd’s pie' }, tone: 'normal' });
    expect(says(got.note)).toEqual({ key: 'wallStatusNoteHours', values: { n: 2 }, tone: 'normal' });
    expect(got.countdowns!.status.values.name).toBe('Beach trip');
    expect(got.countdowns!.status.values.days).toBe(1);
    expect(got.countdowns!.status.key).toBe('wallStatusCountdownsTomorrow');
    // The wall's own account is not set up in a test house, so "On" carries the warning tone.
    expect(says(got.calendar)).toEqual({ key: 'wallStatusEventsCheck', values: {}, tone: 'warning' });
  });

  test('asking writes nothing: no audit row, no change to the database', async () => {
    const h = koinHouse();
    const before = h.db.query<{ n: number }, []>('SELECT count(*) AS n FROM audit_log').get()!.n;
    await h.call('Sam', PATH);
    await h.call('Sam', PATH);
    expect(h.db.query<{ n: number }, []>('SELECT count(*) AS n FROM audit_log').get()!.n).toBe(before);
  });
});
