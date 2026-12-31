/**
 * A screen that reads on the stamp, mounted for real: its `useReadSchedule`
 * and the browser's own timers and visibility, on a clock the test moves.
 */
import type { ReactNode } from 'react';
import { createStampSignal, type StampSignal } from '../../client/src/read-schedule.ts';
import { fakeClock } from '../wall-note-rig.ts';
import { installTinyDom } from './tiny-dom.ts';

export type MountedReads = {
  /** The addresses asked so far that hold `path`. */
  reads: string[];
  now: () => number;
  text: () => string;
  moved: () => Promise<void>;
  advance: (ms: number) => Promise<void>;
  show: (visible: boolean) => Promise<void>;
  draw: (next: ReactNode) => Promise<void>;
  unmount: () => Promise<void>;
};

/** Mounts `screen` inside `within`, which hands it the stamp `moved` moves. `answer` is the house's answer to an address, or a promise of it; an Error from it is a 500. */
export async function mountedReads(
  { path, answer, screen, within, from = '2026-12-30T15:00:00Z' }: {
    path: string;
    answer: (url: string) => unknown;
    screen: ReactNode;
    within: (stamp: StampSignal, screen: ReactNode) => ReactNode;
    /** When it is mounted: a morning in the house, far from any turn of the day, unless said. */
    from?: string;
  },
  run: (page: MountedReads) => Promise<void>,
): Promise<void> {
  const real = { fetch: globalThis.fetch, now: Date.now };
  Date.now = () => Date.parse(from);
  const clock = fakeClock(); // starts from Date.now
  Date.now = clock.now;
  const dom = installTinyDom({
    setTimeout: clock.schedule, clearTimeout: clock.cancel, location: { search: '' }, dispatchEvent: () => true,
  });
  const page = dom.document as unknown as { visibilityState: string };
  page.visibilityState = 'visible';
  const reads: string[] = [];
  globalThis.fetch = (async (url: unknown) => {
    if (String(url).includes(path)) reads.push(String(url));
    const body = await answer(String(url));
    return body instanceof Error ? Response.json({ error: body.message }, { status: 500 }) : Response.json(body);
  }) as unknown as typeof fetch;
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const root = createRoot(dom.container as unknown as HTMLElement);
  const stamp = createStampSignal();
  // The answers cross real promises (fetch, json), so each step lets them land.
  const step = (change: () => unknown) => act(async () => {
    await change();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const draw = (next: ReactNode) => step(() => root.render(within(stamp, next)));
  try {
    await draw(screen);
    await run({
      reads,
      now: clock.now,
      text: () => dom.container.textContent ?? '',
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
