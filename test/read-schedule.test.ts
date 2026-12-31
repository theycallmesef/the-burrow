/**
 * The one rule for screens that read on the stamp (#267): a read fires when the
 * stamp moves, at the backstop, and at a given time; nothing fires while the page
 * is hidden, and one read fires when it is shown again.
 */
import { describe, expect, test } from 'bun:test';
import { createReadSchedule, createStampSignal, oneAtATime, READ_RETRY_MS } from '../client/src/read-schedule.ts';
import { fakeClock, settle } from './wall-note-rig.ts';

const BACKSTOP = 10 * 60_000;

function rig(options: { at?: (now: number) => number | null; read?: () => Promise<boolean>; visible?: boolean } = {}) {
  const clock = fakeClock();
  const stamp = createStampSignal();
  const listeners = new Set<() => void>();
  const count = { reads: 0 };
  let visible = options.visible ?? true;
  const schedule = createReadSchedule({
    read: () => { count.reads += 1; return options.read ? options.read() : Promise.resolve(true); },
    backstopMs: BACKSTOP,
    stamp,
    at: options.at,
    page: {
      now: clock.now,
      visible: () => visible,
      onVisibility: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      schedule: clock.schedule,
      cancel: clock.cancel,
    },
  });
  const show = async (next: boolean) => {
    visible = next;
    for (const listener of listeners) listener();
    await settle();
  };
  return { clock, stamp, schedule, count, show, listeners };
}

describe('the read schedule', () => {
  test('a stamp move reads at once', async () => {
    const r = rig();
    r.schedule.start();
    expect(r.count.reads).toBe(0);
    r.stamp.moved();
    expect(r.count.reads).toBe(1);
  });

  test('the backstop reads when nothing else has for that long, however slow the answers are', async () => {
    const r = rig({ read: () => new Promise(() => {}) });
    r.schedule.start();
    await r.clock.advance(BACKSTOP - 1);
    expect(r.count.reads).toBe(0);
    await r.clock.advance(1);
    expect(r.count.reads).toBe(1);
    // A read on the stamp starts the wait again.
    await r.clock.advance(BACKSTOP / 2);
    r.stamp.moved();
    await r.clock.advance(BACKSTOP - 1);
    expect(r.count.reads).toBe(2);
    await r.clock.advance(1);
    expect(r.count.reads).toBe(3);
  });

  test('a given time reads once, at that time', async () => {
    let when = 0;
    const r = rig({ at: () => when });
    when = r.clock.now() + 60_000;
    r.schedule.start();
    await r.clock.advance(59_999);
    expect(r.count.reads).toBe(0);
    await r.clock.advance(1);
    expect(r.count.reads).toBe(1);
    // The time is past now: it is not read for again.
    await r.clock.advance(60_000);
    expect(r.count.reads).toBe(1);
  });

  test('a given time that a read brings is kept', async () => {
    let when: number | null = null;
    const r = rig({ at: () => when, read: async () => { when ??= r.clock.now() + 30_000; return true; } });
    r.schedule.start();
    r.stamp.moved();
    await settle();
    await r.clock.advance(30_000);
    expect(r.count.reads).toBe(2);
  });

  test('a timer that fires before the given time waits out the rest', async () => {
    const timers: (() => void)[] = [];
    let now = 0;
    let reads = 0;
    createReadSchedule({
      read: async () => { reads += 1; return true; },
      backstopMs: BACKSTOP,
      at: () => 1_000,
      page: { now: () => now, visible: () => true, onVisibility: () => () => {}, schedule: (run, ms) => { if (ms <= 1_000) timers.push(run); return timers.length; }, cancel: () => {} },
    }).start();
    now = 999;
    timers.shift()!();
    expect(reads).toBe(0);
    now = 1_000;
    timers.shift()!();
    expect(reads).toBe(1);
  });

  test('hidden, nothing fires; shown again, one read does, and the schedule goes on', async () => {
    let when: number | null = null;
    const r = rig({ at: () => when });
    when = r.clock.now() + 60_000;
    r.schedule.start();
    await r.show(false);
    r.stamp.moved();
    await r.clock.advance(3 * BACKSTOP);
    expect(r.count.reads).toBe(0);
    expect(r.clock.pending()).toBe(0);
    await r.show(true);
    expect(r.count.reads).toBe(1);
    await r.show(true);
    expect(r.count.reads).toBe(1);
    await r.clock.advance(BACKSTOP);
    expect(r.count.reads).toBe(2);
  });

  test('started hidden, it waits to be shown', async () => {
    const r = rig({ visible: false });
    r.schedule.start();
    await r.clock.advance(BACKSTOP);
    expect(r.count.reads).toBe(0);
    await r.show(true);
    expect(r.count.reads).toBe(1);
  });

  test('a read that failed is tried again soon, not a whole backstop later', async () => {
    const answers = [false, true];
    const r = rig({ read: async () => answers.shift() ?? true });
    r.schedule.start();
    await r.schedule.read();
    await r.clock.advance(READ_RETRY_MS);
    expect(r.count.reads).toBe(2);
    await r.clock.advance(BACKSTOP - 1);
    expect(r.count.reads).toBe(2);
  });

  test('a read that fails after the page is hidden is not tried again until it is shown', async () => {
    let fail: (ok: boolean) => void = () => {};
    const r = rig({ read: () => new Promise((resolve) => { fail = resolve; }) });
    r.schedule.start();
    r.stamp.moved();
    await r.show(false);
    fail(false);
    await settle();
    await r.clock.advance(BACKSTOP);
    expect(r.count.reads).toBe(1);
  });

  test('stopped, nothing fires and nothing is left behind', async () => {
    const r = rig();
    const stop = r.schedule.start();
    stop();
    r.stamp.moved();
    await r.clock.advance(BACKSTOP);
    expect(r.count.reads).toBe(0);
    expect(r.clock.pending()).toBe(0);
    expect(r.listeners.size).toBe(0);
  });
});

describe('reads of one thing, one at a time', () => {
  test('a read asked for while one is out follows it, so a change made in between is never missed', async () => {
    const pending: (() => void)[] = [];
    let out = 0;
    let most = 0;
    const read = oneAtATime(() => new Promise<boolean>((resolve) => {
      most = Math.max(most, ++out);
      pending.push(() => { out -= 1; resolve(true); });
    }));
    const first = read('a');
    const second = read('a');
    const third = read('a');
    expect(pending).toHaveLength(1);
    pending[0]!();
    await first;
    await settle();
    // Everyone who asked meanwhile shares the one read after it.
    expect(pending).toHaveLength(2);
    pending[1]!();
    expect(await Promise.all([second, third])).toEqual([true, true]);
    expect(pending).toHaveLength(2);
    expect(most).toBe(1);
  });

  test('another key does not wait', () => {
    const asked: string[] = [];
    const read = oneAtATime((key) => { asked.push(key); return new Promise<boolean>(() => {}); });
    void read('a');
    void read('b');
    expect(asked).toEqual(['a', 'b']);
  });
});
