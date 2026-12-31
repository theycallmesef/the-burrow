/**
 * The portal's reads on the stamp (#250), as the shell and the task pages mount
 * them: the perch, today's list and the family's lists.
 * test/read-schedule.test.ts holds the rule itself, test/perch.test.ts the route.
 */
import { expect, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import type { TaskItem } from '../client/src/api.ts';
import { LANDING_RETRY_MS, PERCH_BACKSTOP_MS, usePerch } from '../client/src/perch.ts';
import { PortalStampContext, TASKS_BACKSTOP_MS, usePortalStamp } from '../client/src/portal-stamp.ts';
import { createStampSignal, READ_RETRY_MS } from '../client/src/read-schedule.ts';
import { TasksFamily } from '../client/src/screens/TasksFamily.tsx';
import { useTasksToday } from '../client/src/screens/useTasks.ts';
import { STAMP_CHECK_MS, useStampWatch } from '../client/src/wall/home/stamp.ts';
import { mountedReads, type MountedReads } from './fixtures/mounted-reads.ts';
import { source } from './wall-note-rig.ts';

const within = (stamp: ReturnType<typeof createStampSignal>, screen: ReactNode) =>
  createElement(PortalStampContext.Provider, { value: stamp }, screen);
const Perch = ({ user = 'u1', path = '/' }: { user?: string | null; path?: string }) => {
  const perch = usePerch(user, path, usePortalStamp());
  return createElement('p', null, perch ? `letters ${perch.letters}` : 'nobody');
};
const Today = () => { useTasksToday(); return null; };

const QUIET = { letters: 0, next_landing: null };
const LISTS = { day: '2026-12-30', current_part: 'morning', lists: [], items: [] };
const perchPage = (answer: () => unknown, run: (page: MountedReads) => Promise<void>, screen: ReactNode = createElement(Perch)) =>
  mountedReads({ path: '/api/perch', answer, screen, within }, run);

for (const [name, path, answer, screen, backstop] of [
  ['perch', '/api/perch', QUIET, createElement(Perch), PERCH_BACKSTOP_MS],
  ["today's list", '/api/m/tasks/today', LISTS, createElement(Today), TASKS_BACKSTOP_MS],
  ["family's lists", '/api/m/tasks/family', LISTS, createElement(TasksFamily, { go: () => {} }), TASKS_BACKSTOP_MS],
] as const) {
  test(`the ${name}: read on arrival, on the stamp, at the backstop and once when shown again, never while hidden or gone`, async () => {
    await mountedReads({ path, answer: () => answer, screen, within }, async (page) => {
      expect(page.reads).toHaveLength(1);
      await page.moved();
      expect(page.reads).toHaveLength(2);
      await page.advance(backstop - 1);
      expect(page.reads).toHaveLength(2);
      await page.advance(1);
      expect(page.reads).toHaveLength(3);
      await page.show(false);
      await page.moved();
      await page.advance(2 * backstop);
      expect(page.reads).toHaveLength(3);
      await page.show(true);
      expect(page.reads).toHaveLength(4);
      await page.unmount();
      await page.moved();
      await page.advance(2 * backstop);
      expect(page.reads).toHaveLength(4);
    });
  });
}

for (const [name, path, screen] of [
  ["today's list", '/api/m/tasks/today', createElement(Today)],
  ["family's lists", '/api/m/tasks/family', createElement(TasksFamily, { go: () => {} })],
] as const) {
  test(`the ${name}: read as the house day turns, and again soon when the answer is still for the day before`, async () => {
    let day = '2026-12-30', part = 'evening';
    await mountedReads({ path, answer: () => ({ ...LISTS, day, current_part: part }), screen, within, from: '2026-12-31T05:59:00Z' }, async (page) => {
      await page.advance(59_999);
      expect(page.reads).toHaveLength(1);
      await page.advance(1);
      expect(page.reads).toHaveLength(2);
      [day, part] = ['2026-12-31', 'morning'];
      await page.advance(READ_RETRY_MS);
      expect(page.reads).toHaveLength(3);
      await page.advance(TASKS_BACKSTOP_MS - 1);
      expect(page.reads).toHaveLength(3);
    });
  });
}

test("today's list: read as the part of day turns, at noon and at five", async () => {
  for (const [from, before, after] of [
    ['2026-12-30T17:59:00Z', 'morning', 'afternoon'],
    ['2026-12-30T22:59:00Z', 'afternoon', 'evening'],
  ] as const) {
    let part: string = before;
    await mountedReads({ path: '/api/m/tasks/today', answer: () => ({ ...LISTS, current_part: part }), screen: createElement(Today), within, from }, async (page) => {
      await page.advance(59_999);
      expect(page.reads).toHaveLength(1);
      part = after;
      await page.advance(1);
      expect(page.reads).toHaveLength(2);
      await page.advance(TASKS_BACKSTOP_MS - 1);
      expect(page.reads).toHaveLength(2);
    });
  }
});

test('the backstops: the perch 10 minutes, the task lists 5', () => {
  expect([PERCH_BACKSTOP_MS, TASKS_BACKSTOP_MS]).toEqual([600_000, 300_000]);
});

test('the perch reads as the letter in flight lands, and shows it', async () => {
  let lands = 0;
  await perchPage(() => {
    lands ||= Date.now() + 90_000;
    return Date.now() < lands ? { letters: 0, next_landing: new Date(lands).toISOString() } : { letters: 1, next_landing: null };
  }, async (page) => {
    await page.advance(89_999);
    expect(page.reads).toHaveLength(1);
    expect(page.text()).toBe('letters 0');
    await page.advance(1);
    expect(page.reads).toHaveLength(2);
    expect(page.text()).toBe('letters 1');
    await page.advance(PERCH_BACKSTOP_MS - 1);
    expect(page.reads).toHaveLength(2);
  });
});

test("a house's clock behind the page's: the landing is asked for again in a moment", async () => {
  let lands = 0, landed = false;
  await perchPage(() => {
    lands ||= Date.now() + 60_000;
    return landed ? { letters: 1, next_landing: null } : { letters: 0, next_landing: new Date(lands).toISOString() };
  }, async (page) => {
    await page.advance(60_000);
    expect(page.reads).toHaveLength(2);
    landed = true;
    await page.advance(LANDING_RETRY_MS);
    expect(page.reads).toHaveLength(3);
    expect(page.text()).toBe('letters 1');
  });
});

test('the perch is read on each page opened, never for nobody, and a failed read keeps the count and is tried again', async () => {
  let down = false;
  await perchPage(() => (down ? new Error('restarting') : { letters: 2, next_landing: null }), async (page) => {
    await page.draw(createElement(Perch, { path: '/tasks' }));
    expect(page.reads).toHaveLength(2);
    down = true;
    await page.moved();
    expect(page.text()).toBe('letters 2');
    await page.advance(READ_RETRY_MS);
    expect(page.reads).toHaveLength(4);
    await page.draw(createElement(Perch, { user: null, path: '/tasks' }));
    expect(page.text()).toBe('nobody');
    await page.moved();
    await page.advance(PERCH_BACKSTOP_MS);
    expect(page.reads).toHaveLength(4);
  });
});

test("another person signs in: the one before's late answer is never theirs, and neither is that letter's landing", async () => {
  const answers: ((perch: unknown) => void)[] = [];
  const soon = () => new Date(Date.now() + 60_000).toISOString();
  await perchPage(() => new Promise((resolve) => { answers.push(resolve); }), async (page) => {
    answers[0]!({ letters: 1, next_landing: soon() });
    await page.advance(0);
    expect(page.text()).toBe('letters 1');
    await page.moved();
    await page.draw(createElement(Perch, { user: 'u2' }));
    expect(page.reads).toHaveLength(3);
    answers[1]!({ letters: 9, next_landing: soon() });
    await page.advance(0);
    expect(page.text()).toBe('nobody');
    answers[2]!({ letters: 5, next_landing: null });
    await page.advance(0);
    expect(page.text()).toBe('letters 5');
    await page.advance(PERCH_BACKSTOP_MS - 1);
    expect(page.reads).toHaveLength(3);
  });
});

test("a stamp move while a tick is saving: today's list is read soon after, not at the backstop", async () => {
  const item = { id: 't1', part: 'morning', done: false, steps: [] } as unknown as TaskItem;
  let list!: ReturnType<typeof useTasksToday>;
  let saved = (_: unknown) => {};
  const Ticking = () => { list = useTasksToday(); return null; };
  await mountedReads({
    path: '/api/m/tasks/today', screen: createElement(Ticking), within,
    answer: (url) => (url.endsWith('/marks') ? new Promise((resolve) => { saved = resolve; }) : { ...LISTS, items: [item] }),
  }, async (page) => {
    const ticked = list.mark(item);
    await page.moved();
    expect(page.reads).toHaveLength(1);
    saved({ ...LISTS, items: [{ ...item, done: true }] });
    await page.advance(0);
    expect(await ticked).not.toBeNull();
    expect(list.today?.items[0]?.done).toBe(true);
    await page.advance(READ_RETRY_MS);
    expect(page.reads).toHaveLength(2);
  });
});

test('the portal asks for its stamp every few seconds while visible, and a move reaches the reads', async () => {
  let stamp = '1.1';
  const signal = createStampSignal();
  let moves = 0;
  signal.onMove(() => { moves += 1; });
  const Watch = ({ on = true }: { on?: boolean }) => { useStampWatch(on ? '/api/stamp' : null, signal); return null; };
  await mountedReads({ path: '/api/stamp', answer: () => ({ stamp }), screen: createElement(Watch), within }, async (page) => {
    expect(page.reads).toEqual(['/api/stamp']);
    stamp = '2.1';
    await page.advance(STAMP_CHECK_MS);
    expect([page.reads.length, moves]).toEqual([2, 1]);
    await page.show(false);
    await page.advance(10 * STAMP_CHECK_MS);
    expect(page.reads).toHaveLength(2);
    await page.show(true);
    await page.advance(STAMP_CHECK_MS);
    expect([page.reads.length, moves]).toEqual([3, 1]);
    await page.draw(createElement(Watch, { on: false }));
    await page.advance(10 * STAMP_CHECK_MS);
    expect(page.reads).toHaveLength(3);
  });
});

test('the shell watches the portal stamp for the family only, off the wall, and hands its signal to the perch and the screens', () => {
  const app = source('client/src/App.tsx');
  expect(app).toContain("useStampWatch(me && me.role !== 'guest' && !wallPage ? '/api/stamp' : null, stamp)");
  expect(app).toContain('usePerch(me && !wallPage ? me.id : null, path, stamp)');
  expect(app).toContain('<PortalStampContext.Provider value={stamp}>');
});
