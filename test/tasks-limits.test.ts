// Tasks' typed text is held to the one list of limits (#294): at the limit saves, one more is refused in the
// shared words and nothing is cut; an emoji counts as one; an edit that leaves a longer value from before as it
// is passes. Names and reasons are made up.
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeExport } from '../server/export.ts';
import { openDb } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { restore } from '../server/restore-drill.ts';
import { exportTasks } from '../server/modules/tasks/restore.ts';
import { cleanupTasks } from './fixtures/tasks.ts';
import { koinHouse } from './fixtures/koin.ts';
import { userId } from '../server/seed.ts';
import { LIMITS } from '../shared/limits.ts';

afterEach(cleanupTasks);

type House = ReturnType<typeof koinHouse>;
const x = (n: number, letter = 'x') => letter.repeat(n);
const answer = async (res: Response) => [res.status, res.status === 200 ? 'ok' : ((await res.json()) as { message: string }).message];
const task = (h: House, body: Record<string, unknown>) => h.call('Sam', '/api/m/tasks/tasks', 'POST', { who: [userId('Nora')], ...body });
const change = (h: House, id: string, body: Record<string, unknown>) => h.call('Sam', `/api/m/tasks/tasks/${id}`, 'PATCH', body);
const zone = (h: House, body: Record<string, unknown>) => h.call('Sam', '/api/m/tasks/zone-mode/settings', 'PATCH', body);
const stored = (h: House, id: string) => h.db.query<{ name: string; steps: string }, [string]>('SELECT name, steps FROM tasks_tasks WHERE id = ?').get(id)!;

describe('a task and its steps', () => {
  test('a name and a step at the limit save, one more is refused; an emoji counts as one', async () => {
    const h = koinHouse();
    const count = () => h.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM tasks_tasks').get()!.n;
    const before = count();
    expect(await answer(await task(h, { name: x(LIMITS.task), steps: [x(LIMITS.step, 's')] }))).toEqual([200, 'ok']);
    expect(await answer(await task(h, { name: x(LIMITS.task, '🦊') }))).toEqual([200, 'ok']);
    expect(await answer(await task(h, { name: x(LIMITS.task + 1) }))).toEqual([400, 'task must be at most 120 characters']);
    expect(await answer(await task(h, { name: x(LIMITS.task + 1, '🦊') }))).toEqual([400, 'task must be at most 120 characters']);
    expect(await answer(await task(h, { name: 'Sweep', steps: [x(LIMITS.step, '🧽')] }))).toEqual([200, 'ok']);
    expect(await answer(await task(h, { name: 'Sweep', steps: [x(LIMITS.step + 1)] }))).toEqual([400, 'step must be at most 120 characters']);
    expect(await answer(await task(h, { name: 'Sweep', steps: [x(LIMITS.step + 1, '🧽')] }))).toEqual([400, 'step must be at most 120 characters']);
    expect(count()).toBe(before + 3);
  });

  test('an edit that leaves a longer name or step from before as it is passes; changing it to another long one is refused', async () => {
    const h = koinHouse();
    const made = await (await task(h, { name: 'Sweep the made-up porch', steps: ['Broom'] })).json() as { id: string; steps: { id: string }[] };
    const longName = x(LIMITS.task + 30, 'n'), longStep = x(LIMITS.step + 30, 's');
    h.db.query('UPDATE tasks_tasks SET name = ?, steps = ? WHERE id = ?').run(longName, JSON.stringify([{ id: made.steps[0]!.id, name: longStep }]), made.id);

    expect(await answer(await change(h, made.id, { name: longName, parts: 1 }))).toEqual([200, 'ok']);
    expect(await answer(await change(h, made.id, { steps: [{ id: made.steps[0]!.id, name: longStep }] }))).toEqual([200, 'ok']);
    expect(await answer(await change(h, made.id, { steps: [longStep, 'Dustpan'] }))).toEqual([200, 'ok']);
    expect(stored(h, made.id).name).toBe(longName);
    expect(JSON.parse(stored(h, made.id).steps)[0]).toEqual({ id: made.steps[0]!.id, name: longStep });

    expect(await answer(await change(h, made.id, { name: `${longName}!` }))).toEqual([400, 'task must be at most 120 characters']);
    expect(await answer(await change(h, made.id, { steps: [{ id: made.steps[0]!.id, name: `${longStep}!` }] }))).toEqual([400, 'step must be at most 120 characters']);
    expect(stored(h, made.id).name).toBe(longName);
  });
});

test('a send-back note at the limit saves, one more is refused', async () => {
  const h = koinHouse();
  const id = await h.task({ name: 'Water the made-up fern', who: [userId('Nora')] });
  await h.tick('Nora', id);
  const back = (note: string) => h.call('Sam', '/api/m/tasks/send-backs', 'POST', { task_id: id, user_id: userId('Nora'), part: 'anytime', note });
  expect(await answer(await back(x(LIMITS.note + 1, '🌿')))).toEqual([400, 'note must be at most 240 characters']);
  expect(await answer(await back(`  ${x(LIMITS.note, '🌿')}  `))).toEqual([200, 'ok']);
  expect(h.db.query<{ note: string }, []>("SELECT note FROM tasks_events WHERE kind = 'send_back'").get()!.note).toBe(x(LIMITS.note, '🌿'));
});

test('a send-back note of only spaces is stored as no note', async () => {
  const h = koinHouse();
  const id = await h.task({ name: 'Water the made-up fern', who: [userId('Nora')] });
  await h.tick('Nora', id);
  expect((await h.call('Sam', '/api/m/tasks/send-backs', 'POST', { task_id: id, user_id: userId('Nora'), part: 'anytime', note: '   ' })).status).toBe(200);
  expect(h.db.query<{ note: string | null }, []>("SELECT note FROM tasks_events WHERE kind = 'send_back'").get()!.note).toBeNull();
});

describe('coin', () => {
  test('a hand reason at the limit saves, one more is refused', async () => {
    const h = koinHouse();
    h.switchOn('Nora');
    const hand = (reason: string) => h.call('Sam', '/api/m/tasks/koin/hand', 'POST', { user_id: userId('Nora'), amount: 3, reason, request_key: crypto.randomUUID() });
    expect(await answer(await hand(x(LIMITS.reason + 1)))).toEqual([400, 'reason must be at most 140 characters']);
    expect(await answer(await hand(x(LIMITS.reason + 1, '🪙')))).toEqual([400, 'reason must be at most 140 characters']);
    expect(await answer(await hand(x(LIMITS.reason, '🪙')))).toEqual([200, 'ok']);
    expect(await answer(await hand(x(LIMITS.reason)))).toEqual([200, 'ok']);
    expect(h.balance('Nora')).toBe(6);
  });

  test('a shop thing at the limit saves, one more is refused, and keeping its name passes', async () => {
    const h = koinHouse();
    const add = (name: string) => h.call('Sam', '/api/m/tasks/koin/items', 'POST', { name, picture: 'dice', price: 5 });
    expect(await answer(await add(x(LIMITS.shop_item + 1)))).toEqual([400, 'shop_item must be at most 60 characters']);
    const made = await add(x(LIMITS.shop_item, '🎲'));
    expect(made.status).toBe(200);
    const { id } = await made.json() as { id: string };
    const edit = (body: Record<string, unknown>) => h.call('Sam', `/api/m/tasks/koin/items/${id}`, 'PATCH', body);
    expect(await answer(await edit({ name: x(LIMITS.shop_item, '🎲'), price: 7 }))).toEqual([200, 'ok']);
    expect(await answer(await edit({ name: x(LIMITS.shop_item + 1, '🎲') }))).toEqual([400, 'shop_item must be at most 60 characters']);
  });
});

describe('Zone Mode', () => {
  test('a line and the music at the limit save, one more is refused', async () => {
    const h = koinHouse();
    expect(await answer(await zone(h, { music: x(LIMITS.zone_music, '🎵'), lines: { start: x(LIMITS.zone_line, '🧹') } }))).toEqual([200, 'ok']);
    expect(await answer(await zone(h, { music: x(LIMITS.zone_music + 1) }))).toEqual([400, 'zone_music must be at most 500 characters']);
    expect(await answer(await zone(h, { music: x(LIMITS.zone_music + 1, '🎵') }))).toEqual([400, 'zone_music must be at most 500 characters']);
    expect(await answer(await zone(h, { lines: { stop: x(LIMITS.zone_line + 1) } }))).toEqual([400, 'zone_line must be at most 400 characters']);
    expect(await answer(await zone(h, { lines: { stop: x(LIMITS.zone_line + 1, '🧹') } }))).toEqual([400, 'zone_line must be at most 400 characters']);
  });

  test('saving with a longer line or music from before left as it is passes', async () => {
    const h = koinHouse();
    expect((await zone(h, { minutes: 20 })).status).toBe(200);
    const music = x(LIMITS.zone_music + 50, 'm'), line = x(LIMITS.zone_line + 50, 'l');
    const row = h.db.query<{ lines: string }, []>('SELECT lines FROM tasks_zone_settings WHERE id = 1').get()!;
    h.db.query('UPDATE tasks_zone_settings SET music = ?, lines = ? WHERE id = 1').run(music, JSON.stringify({ ...JSON.parse(row.lines), start: line }));
    expect(await answer(await zone(h, { minutes: 25, music, lines: { start: line, stop: 'All stop, {name}.' } }))).toEqual([200, 'ok']);
    const saved = await (await h.call('Sam', '/api/m/tasks/zone-mode/settings')).json() as { minutes: number; music: string; lines: { start: string } };
    expect([saved.minutes, saved.music, saved.lines.start]).toEqual([25, music, line]);
  });
});

test('a restore keeps a longer task name, step, send-back note, Zone Mode line and music from before', async () => {
  const h = koinHouse();
  const made = await (await task(h, { name: 'Sweep the made-up porch', steps: ['Broom'] })).json() as { id: string; steps: { id: string }[] };
  await h.tick('Nora', made.id);
  expect((await h.call('Sam', '/api/m/tasks/send-backs', 'POST', { task_id: made.id, user_id: userId('Nora'), part: 'anytime', note: 'Again' })).status).toBe(200);
  expect((await zone(h, { minutes: 20 })).status).toBe(200);
  const long = (field: keyof typeof LIMITS) => x(LIMITS[field] + 50, field[0]);
  h.db.query('UPDATE tasks_tasks SET name = ?, steps = ? WHERE id = ?').run(long('task'), JSON.stringify([{ id: made.steps[0]!.id, name: long('step') }]), made.id);
  h.db.query("UPDATE tasks_events SET note = ? WHERE kind = 'send_back'").run(long('note'));
  const row = h.db.query<{ lines: string }, []>('SELECT lines FROM tasks_zone_settings WHERE id = 1').get()!;
  h.db.query('UPDATE tasks_zone_settings SET music = ?, lines = ? WHERE id = 1').run(long('zone_music'), JSON.stringify({ ...JSON.parse(row.lines), start: long('zone_line') }));
  const root = mkdtempSync(join(tmpdir(), 'tasks-limits-'));
  try {
    const out = join(root, 'export');
    writeExport(h.db, out);
    const target = join(root, 'restored.sqlite');
    restore(out, target, join(root, 'media'));
    const db = openDb(target, allMigrations());
    try {
      expect(exportTasks(db)).toEqual(exportTasks(h.db));
      expect(stored({ db } as House, made.id).name).toBe(long('task'));
      expect(db.query<{ note: string }, []>("SELECT note FROM tasks_events WHERE kind = 'send_back'").get()!.note).toBe(long('note'));
      expect(db.query<{ music: string }, []>('SELECT music FROM tasks_zone_settings WHERE id = 1').get()!.music).toBe(long('zone_music'));
    } finally { db.close(); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
