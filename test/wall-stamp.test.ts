/**
 * The wall stamp (#132): GET /api/panel/stamp answers the newest audit row's
 * id under every panel rule, and the wall reads the panel at once when it moves.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { audit } from '../server/audit.ts';
import { seed } from '../server/seed.ts';
import { createStampWatch, STAMP_CHECK_MS } from '../client/src/wall/home/stamp.ts';

let tmp: string;
let savedTrustProxy: string | undefined;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-wall-stamp-'));
  savedTrustProxy = process.env.BURROW_TRUST_PROXY;
  delete process.env.BURROW_TRUST_PROXY;
});

afterEach(() => {
  if (savedTrustProxy === undefined) delete process.env.BURROW_TRUST_PROXY;
  else process.env.BURROW_TRUST_PROXY = savedTrustProxy;
  rmSync(tmp, { recursive: true, force: true });
});

const stampOf = async (app: ReturnType<typeof createApp>, headers: Record<string, string> = {}) =>
  app.fetch(new Request('http://burrow.local/api/panel/stamp', { headers: { host: 'burrow.local', ...headers } }));

const stampValue = async (app: ReturnType<typeof createApp>) => ((await (await stampOf(app)).json()) as { stamp: number }).stamp;

describe('the stamp route', () => {
  test('answers the newest audit id, moves with a mutation, and stays put across a panel read', async () => {
    const app = createApp(join(tmp, 'stamp.sqlite'));
    seed(app.db);
    try {
      const first = await stampOf(app);
      expect(first.status).toBe(200);
      const { stamp } = (await first.json()) as { stamp: number };
      const newest = app.db.query<{ id: number | null }, []>('SELECT id FROM audit_log ORDER BY id DESC LIMIT 1').get()?.id ?? 0;
      expect(stamp).toBe(newest);

      // Reading the panel writes nothing, so the stamp it answers never wakes the wall in a loop.
      expect((await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }))).status).toBe(200);
      expect(await stampValue(app)).toBe(stamp);

      audit(app.db, { kind: 'anon', scopes: [] }, 'test.change', null, {});
      const moved = await stampValue(app);
      expect(moved).toBeGreaterThan(stamp);
    } finally {
      app.db.close();
    }
  });

  test('answers 0 on an empty audit log', async () => {
    const app = createApp(join(tmp, 'empty.sqlite'));
    try {
      app.db.query('DELETE FROM audit_log').run();
      expect(await (await stampOf(app)).json()).toEqual({ stamp: 0 });
    } finally {
      app.db.close();
    }
  });

  test('is 404 through every untrusted reverse-proxy header, and served when the proxy is trusted', async () => {
    const app = createApp(join(tmp, 'proxy.sqlite'));
    seed(app.db);
    try {
      for (const header of ['cf-connecting-ip', 'x-forwarded-for', 'x-real-ip', 'forwarded', 'true-client-ip']) {
        const value = header === 'forwarded' ? 'for=203.0.113.50' : '203.0.113.50';
        expect((await stampOf(app, { [header]: value })).status, header).toBe(404);
      }
      process.env.BURROW_TRUST_PROXY = '1';
      expect((await stampOf(app, { 'x-forwarded-for': '192.168.1.20' })).status).toBe(200);
    } finally {
      app.db.close();
    }
  });
});

/** A fake clock: scheduled runs fire in time order as it advances. */
function fakeClock() {
  let at = 0;
  let next = 1;
  const queue = new Map<number, { when: number; run: () => void }>();
  return {
    schedule: (run: () => void, ms: number) => { const id = next++; queue.set(id, { when: at + ms, run }); return id; },
    cancel: (id: number) => { queue.delete(id); },
    async advance(ms: number) {
      const end = at + ms;
      for (;;) {
        const due = [...queue.entries()].filter(([, job]) => job.when <= end).sort((a, b) => a[1].when - b[1].when)[0];
        if (!due) break;
        queue.delete(due[0]);
        at = due[1].when;
        due[1].run();
        await Promise.resolve();
        await Promise.resolve();
      }
      at = end;
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

describe('the stamp watch', () => {
  test('records the stamp at start, reads nothing, then reads at once when it moves', async () => {
    const clock = fakeClock();
    let stamp = 7;
    let reads = 0;
    let asks = 0;
    const stop = createStampWatch({
      fetchStamp: async () => { asks += 1; return stamp; },
      read: () => { reads += 1; },
      visible: () => true,
      schedule: clock.schedule,
      cancel: clock.cancel,
    }).start();
    await settle();
    expect(asks).toBe(1);
    expect(reads).toBe(0);

    await clock.advance(STAMP_CHECK_MS);
    expect(asks).toBe(2);
    expect(reads).toBe(0);

    stamp = 8;
    await clock.advance(STAMP_CHECK_MS);
    expect(reads).toBe(1);

    // The same stamp again reads nothing more.
    await clock.advance(STAMP_CHECK_MS * 3);
    expect(reads).toBe(1);
    stop();
    stamp = 9;
    await clock.advance(STAMP_CHECK_MS * 3);
    expect(reads).toBe(1);
    expect(asks).toBe(6);
  });

  test('asks nothing while the page is hidden', async () => {
    const clock = fakeClock();
    let visible = false;
    let asks = 0;
    const stop = createStampWatch({
      fetchStamp: async () => { asks += 1; return 1; },
      read: () => {},
      visible: () => visible,
      schedule: clock.schedule,
      cancel: clock.cancel,
    }).start();
    await clock.advance(STAMP_CHECK_MS * 5);
    expect(asks).toBe(0);
    visible = true;
    await clock.advance(STAMP_CHECK_MS);
    expect(asks).toBe(1);
    stop();
  });

  test('a failed or nonsense check keeps the last stamp and the watch running', async () => {
    const clock = fakeClock();
    const answers: (number | Error | string)[] = [3, new Error('down'), 'nope', 3, 4];
    let reads = 0;
    const stop = createStampWatch({
      fetchStamp: async () => {
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return answer as number;
      },
      read: () => { reads += 1; },
      visible: () => true,
      schedule: clock.schedule,
      cancel: clock.cancel,
    }).start();
    await settle();
    await clock.advance(STAMP_CHECK_MS * 3);
    expect(reads).toBe(0);
    await clock.advance(STAMP_CHECK_MS);
    expect(reads).toBe(1);
    stop();
  });

  test('a slow answer that lands after a newer one never puts an old stamp back', async () => {
    const clock = fakeClock();
    const pending: ((stamp: number) => void)[] = [];
    let reads = 0;
    const stop = createStampWatch({
      fetchStamp: () => new Promise<number>((resolve) => { pending.push(resolve); }),
      read: () => { reads += 1; },
      visible: () => true,
      schedule: clock.schedule,
      cancel: clock.cancel,
    }).start();
    pending[0]!(5);
    await settle();
    await clock.advance(STAMP_CHECK_MS); // check 2 goes out, hangs
    await clock.advance(STAMP_CHECK_MS); // check 3 goes out
    pending[2]!(6);
    await settle();
    expect(reads).toBe(1);
    pending[1]!(5); // the old answer lands late: dropped
    await settle();
    await clock.advance(STAMP_CHECK_MS);
    pending[3]!(6);
    await settle();
    expect(reads).toBe(1);
    stop();
  });
});
