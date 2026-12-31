/**
 * THE DAY's reads as the wall mounts them (#267): the real month, week and
 * grocery screens through `useReadSchedule` and the browser's own timers and
 * visibility, on a clock the test moves. test/read-schedule.test.ts holds the rule itself.
 */
import { expect, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import { createStampSignal } from '../client/src/read-schedule.ts';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { DAY_BACKSTOP_MS } from '../client/src/wall/home/reader.ts';
import { WallStampContext } from '../client/src/wall/home/wall-stamp.ts';
import { WallDay } from '../client/src/wall/views/WallDay.tsx';
import { useWallMonth } from '../client/src/wall/views/WallMonth.tsx';
import { useWallWeek } from '../client/src/wall/views/week/WallWeek.tsx';
import { installTinyDom } from './fixtures/tiny-dom.ts';
import { fakeClock } from './wall-note-rig.ts';

/** `month` counts from 0, as the cursor does. */
const Month = ({ month }: { month: number }) => { useWallMonth({ year: 2026, month }); return null; };
const Week = ({ from }: { from: string }) => { useWallWeek(from); return null; };
const Day = () => createElement(WallDay, { panel: { today: '', blocks: {} } as unknown as WallPanel });

/** Mounts `screen`; `reads` are the addresses asked so far that hold `path`. */
async function mounted(path: string, screen: ReactNode, run: (wall: {
  reads: string[];
  moved: () => Promise<void>;
  advance: (ms: number) => Promise<void>;
  show: (visible: boolean) => Promise<void>;
  draw: (next: ReactNode) => Promise<void>;
  unmount: () => Promise<void>;
}) => Promise<void>) {
  const clock = fakeClock();
  const dom = installTinyDom({ setTimeout: clock.schedule, clearTimeout: clock.cancel, location: { search: '' } });
  const page = dom.document as unknown as { visibilityState: string };
  page.visibilityState = 'visible';
  const real = { fetch: globalThis.fetch, now: Date.now };
  const reads: string[] = [];
  globalThis.fetch = (async (url: unknown) => {
    if (String(url).includes(path)) reads.push(String(url));
    // What each screen's reader takes as a good answer: the month or week asked for, or an empty list.
    const asked = new URL(String(url), 'http://wall').searchParams;
    return Response.json({ today: '2026-11-24', tz: 'America/Chicago', month: asked.get('month'), from: asked.get('from'), events: [], feeds: [], kept: { from: '2026-01-01', to: '2027-12-31' }, needs: 0, items: [] });
  }) as unknown as typeof fetch;
  Date.now = clock.now;
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const root = createRoot(dom.container as unknown as HTMLElement);
  const stamp = createStampSignal();
  // The answers cross real promises (fetch, json), so each step lets them land.
  const step = (change: () => unknown) => act(async () => {
    await change();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const draw = (next: ReactNode) => step(() => root.render(createElement(WallStampContext.Provider, { value: stamp }, next)));
  try {
    await draw(screen);
    await run({
      reads,
      moved: () => step(stamp.moved),
      advance: (ms) => step(() => clock.advance(ms)),
      show: (visible) => step(() => {
        page.visibilityState = visible ? 'visible' : 'hidden';
        for (const { type, fn } of [...dom.document.listeners]) if (type === 'visibilitychange') (fn as () => void)();
      }),
      draw,
      unmount: () => step(() => root.unmount()),
    });
  } finally {
    await step(() => root.unmount());
    globalThis.fetch = real.fetch;
    Date.now = real.now;
    dom.restore();
  }
}

for (const [name, path, screen] of [
  ['month', '/api/panel/m/calendar/month', createElement(Month, { month: 10 })],
  ['week', '/api/panel/m/calendar/week', createElement(Week, { from: '2026-11-22' })],
  ['groceries', '/api/panel/m/grocery', createElement(Day)],
] as const) {
  test(`THE DAY's ${name}: read on arrival, on the stamp, at the backstop and when shown again, never while hidden or gone`, async () => {
    await mounted(path, screen, async (wall) => {
      expect(wall.reads).toHaveLength(1);
      await wall.moved();
      expect(wall.reads).toHaveLength(2);
      await wall.advance(DAY_BACKSTOP_MS - 1);
      expect(wall.reads).toHaveLength(2);
      await wall.advance(1);
      expect(wall.reads).toHaveLength(3);
      await wall.show(false);
      await wall.moved();
      await wall.advance(2 * DAY_BACKSTOP_MS);
      expect(wall.reads).toHaveLength(3);
      await wall.show(true);
      expect(wall.reads).toHaveLength(4);
      await wall.unmount();
      await wall.moved();
      await wall.advance(2 * DAY_BACKSTOP_MS);
      expect(wall.reads).toHaveLength(4);
    });
  });
}

test('a turned month or week is read at once, and the stamp then reads the one on screen', async () => {
  await mounted('/api/panel/m/calendar/month', createElement(Month, { month: 10 }), async (wall) => {
    await wall.draw(createElement(Month, { month: 11 }));
    await wall.moved();
    expect(wall.reads.map((url) => url.slice(-7))).toEqual(['2026-11', '2026-12', '2026-12']);
  });
  await mounted('/api/panel/m/calendar/week', createElement(Week, { from: '2026-11-22' }), async (wall) => {
    await wall.draw(createElement(Week, { from: '2026-11-29' }));
    await wall.moved();
    expect(wall.reads.map((url) => url.slice(-10))).toEqual(['2026-11-22', '2026-11-29', '2026-11-29']);
  });
});
