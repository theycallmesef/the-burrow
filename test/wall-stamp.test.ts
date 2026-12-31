/**
 * The wall stamp (#132, #266): GET /api/panel/stamp answers an opaque value
 * under every panel rule. It moves with every audited change, every sync that
 * changes rows and every server start, and the wall reads the panel at once
 * when it moves.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { audit } from '../server/audit.ts';
import { READONLY_SCOPE, resetCalendarFetch, setCalendarFetch, TOKEN_URL } from '../server/modules/calendar/google.ts';
import { seedFeeds, STALE_AFTER_MS } from '../server/modules/calendar/feeds.ts';
import { tick } from '../server/modules/calendar/sync.ts';
import { syncPensieve } from '../server/modules/pensieve/sync.ts';
import { seed } from '../server/seed.ts';
import { createReadSchedule } from '../client/src/read-schedule.ts';
import { createPanelReader, PANEL_BACKSTOP_MS } from '../client/src/wall/home/reader.ts';
import { createStampWatch, STAMP_CHECK_MS } from '../client/src/wall/home/stamp.ts';
import { nextHouseTurn } from '../client/src/wall/home/turns.ts';
import { currentPart } from '../server/modules/tasks/model.ts';
import { fakeImmich, library, localToday, PEOPLE } from './fixtures/pensieve-immich.ts';
import { fakeClock, settle, source } from './wall-note-rig.ts';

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

const stampValue = async (app: ReturnType<typeof createApp>) => ((await (await stampOf(app)).json()) as { stamp: string }).stamp;

describe('the stamp route', () => {
  test('moves with a mutation, and stays put across a panel read', async () => {
    const app = createApp(join(tmp, 'stamp.sqlite'));
    seed(app.db);
    try {
      const first = await stampOf(app);
      expect(first.status).toBe(200);
      const { stamp } = (await first.json()) as { stamp: string };
      expect(stamp).toBeString();
      expect(stamp).not.toBe('');

      // Reading the panel writes nothing, so the stamp it answers never wakes the wall in a loop.
      expect((await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }))).status).toBe(200);
      expect(await stampValue(app)).toBe(stamp);

      audit(app.db, { kind: 'anon', scopes: [] }, 'test.change', null, {});
      expect(await stampValue(app)).not.toBe(stamp);
    } finally {
      app.db.close();
    }
  });

  test('a restart gives a new stamp, though nothing was written', async () => {
    const path = join(tmp, 'restart.sqlite');
    const seen: string[] = [];
    const audits: number[] = [];
    for (let start = 0; start < 3; start += 1) {
      const app = createApp(path);
      if (start === 0) seed(app.db);
      audits.push(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM audit_log').get()!.n);
      seen.push(await stampValue(app));
      app.db.close();
    }
    expect(new Set(audits).size).toBe(1);
    expect(new Set(seen).size).toBe(3);
  });

  test('answers a stamp on an empty audit log', async () => {
    const app = createApp(join(tmp, 'empty.sqlite'));
    try {
      app.db.query('DELETE FROM audit_log').run();
      const stamp = await stampValue(app);
      expect(stamp).toBeString();
      expect(stamp).not.toBe('');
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

/** Runs `work` with these BURROW_* variables alone, then puts the old ones back. */
async function withEnv(vars: Record<string, string>, work: () => Promise<void>): Promise<void> {
  const saved = Object.entries(process.env).filter(([name]) => name.startsWith('BURROW_'));
  const clear = () => { for (const name of Object.keys(process.env)) if (name.startsWith('BURROW_')) delete process.env[name]; };
  clear();
  Object.assign(process.env, vars);
  try {
    await work();
  } finally {
    clear();
    Object.assign(process.env, Object.fromEntries(saved));
  }
}

describe('the stamp and the background syncs (#266)', () => {
  test('a calendar sync moves it when an event is added, changed or removed, and not when nothing changed', async () => {
    const at = Date.now();
    const event = (id: string, summary: string) => ({
      id, summary, status: 'confirmed', updated: '2026-08-20T12:00:00.000Z',
      start: { dateTime: new Date(at).toISOString() }, end: { dateTime: new Date(at + 3_600_000).toISOString() },
    });
    let items: ReturnType<typeof event>[] = [];
    let status = 200;
    let scope: string = READONLY_SCOPE;
    /** Longer than the wait after one failed sync. */
    const BACKOFF_MS = 5 * 60_000;
    setCalendarFetch(async (input) => {
      const url = String(input);
      if (url === TOKEN_URL) return Response.json({ access_token: 'made-up', scope, expires_in: 3599 });
      if (url.endsWith('/calendars/primary')) return Response.json({ id: 'family@example.com' });
      return Response.json({ items }, { status });
    });
    const app = createApp(join(tmp, 'calendar.sqlite'));
    try {
      await withEnv({
        BURROW_CAL_CLIENT_ID: 'client-id', BURROW_CAL_CLIENT_SECRET: 'client-secret',
        BURROW_CAL_FAMILY_REFRESH_TOKEN: 'family-refresh', BURROW_CAL_FAMILY_CALENDAR_ID: 'family@group.calendar.google.com',
      }, async () => {
        seed(app.db);
        seedFeeds(app.db, at);
        let clock = at;
        /** One sync later: whether the stamp moved. */
        const moved = async (result: 'synced' | 'retrying' | 'disconnected' = 'synced') => {
          const before = await stampValue(app);
          const outcomes = await tick(app.db, clock += 1000);
          expect(outcomes.find(({ feed }) => feed === 'family')?.result).toBe(result);
          return (await stampValue(app)) !== before;
        };
        expect(await moved(), 'connected, with no events yet').toBe(true);
        expect(await moved(), 'still no events').toBe(false);
        items = [event('evt_a', 'Made-up practice')];
        expect(await moved(), 'added').toBe(true);
        expect(await moved(), 'nothing new').toBe(false);
        items = [event('evt_b', 'Made-up lesson'), event('evt_a', 'Made-up practice')];
        expect(await moved(), 'a second one').toBe(true);
        items.reverse();
        expect(await moved(), 'the same two in another order').toBe(false);
        items = [event('evt_a', 'Made-up match'), event('evt_b', 'Made-up lesson')];
        expect(await moved(), 'renamed').toBe(true);
        items = [event('evt_a', 'Made-up match')];
        expect(await moved(), 'removed').toBe(true);
        status = 503;
        expect(await moved('retrying'), 'a failed sync').toBe(false);
        status = 200;
        clock += STALE_AFTER_MS + BACKOFF_MS;
        expect(await moved(), 'a stale feed checked again, same events').toBe(true);
        expect(await moved(), 'fresh, same events').toBe(false);
        scope = 'https://www.googleapis.com/auth/calendar.events';
        expect(await moved('disconnected'), 'the grant refused').toBe(true);
        expect(await moved('disconnected'), 'still disconnected').toBe(false);
      });
    } finally {
      resetCalendarFetch();
      app.db.close();
    }
  });

  test('an Immich sync moves it when the photos or the people change, and not when nothing changed', async () => {
    const { assets } = library(localToday());
    const people = Object.values(PEOPLE).map((person) => ({ ...person }));
    let down = false;
    const immich = fakeImmich({ key: 'made-up-key', assets, people, fail: () => (down ? new Response('down', { status: 503 }) : null) });
    const app = createApp(join(tmp, 'immich.sqlite'));
    try {
      await withEnv({ BURROW_IMMICH_URL: immich.url, BURROW_IMMICH_KEY: 'made-up-key', BURROW_PENSIEVE_CACHE: join(tmp, 'cache') }, async () => {
        seed(app.db);
        const at = Date.now();
        let polls = 0;
        const moved = async (result: 'synced' | 'failed' = 'synced') => {
          const before = await stampValue(app);
          expect((await syncPensieve(app.db, at + polls++)).result).toBe(result);
          return (await stampValue(app)) !== before;
        };
        expect(await moved(), 'the first set').toBe(true);
        expect(await moved(), 'nothing new').toBe(false);
        assets.shift();
        expect(await moved(), 'a photo gone').toBe(true);
        people.find(({ name }) => name !== '')!.name = 'Made-up Name';
        expect(await moved(), 'a person renamed').toBe(true);
        expect(await moved(), 'nothing new again').toBe(false);
        down = true;
        expect(await moved('failed'), 'a failed sync').toBe(false);
      });
    } finally {
      immich.stop();
      app.db.close();
    }
  });
});

describe('the stamp watch', () => {
  test('records the stamp at start, reads nothing, then reads at once when it moves', async () => {
    const clock = fakeClock();
    let stamp = '7.100';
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

    stamp = '7.101';
    await clock.advance(STAMP_CHECK_MS);
    expect(reads).toBe(1);

    // The same stamp again reads nothing more.
    await clock.advance(STAMP_CHECK_MS * 3);
    expect(reads).toBe(1);
    stop();
    stamp = '8.101';
    await clock.advance(STAMP_CHECK_MS * 3);
    expect(reads).toBe(1);
    expect(asks).toBe(6);
  });

  test('asks nothing while the page is hidden', async () => {
    const clock = fakeClock();
    let visible = false;
    let asks = 0;
    const stop = createStampWatch({
      fetchStamp: async () => { asks += 1; return '1.1'; },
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
    const answers: (string | Error | undefined)[] = ['3.1', new Error('down'), undefined, '3.1', '4.1'];
    let reads = 0;
    const stop = createStampWatch({
      fetchStamp: async () => {
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return answer as string;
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
    const pending: ((stamp: string) => void)[] = [];
    let reads = 0;
    const stop = createStampWatch({
      fetchStamp: () => new Promise<string>((resolve) => { pending.push(resolve); }),
      read: () => { reads += 1; },
      visible: () => true,
      schedule: clock.schedule,
      cancel: clock.cancel,
    }).start();
    pending[0]!('5.1');
    await settle();
    await clock.advance(STAMP_CHECK_MS); // check 2 goes out, hangs
    await clock.advance(STAMP_CHECK_MS); // check 3 goes out
    pending[2]!('6.1');
    await settle();
    expect(reads).toBe(1);
    pending[1]!('5.1'); // the old answer lands late: dropped
    await settle();
    await clock.advance(STAMP_CHECK_MS);
    pending[3]!('6.1');
    await settle();
    expect(reads).toBe(1);
    stop();
  });
});

describe('the wall page', () => {
  test('starts the stamp watch on the stamp route, gated on visibility, and moves the one signal every read on the stamp hears', () => {
    const page = source('client/src/wall/WallPage.tsx');
    const at = page.indexOf('useEffect(() => createStampWatch({');
    expect(at).toBeGreaterThan(-1);
    const end = page.indexOf('}).start(), [stamp]);', at);
    expect(end).toBeGreaterThan(at);
    const wiring = page.slice(at, end);
    expect(wiring).toContain("'/api/panel/stamp', { signal: AbortSignal.timeout(STAMP_REQUEST_MS) }");
    expect(wiring).toContain('read: stamp.moved');
    expect(wiring).toContain("visible: () => document.visibilityState === 'visible'");
    expect(page).toContain('<WallStampContext.Provider value={stamp}>');
  });

  test('reads the panel on the stamp, at a 3 min backstop, and at each turn of the day and part of day', async () => {
    expect(source('client/src/wall/WallPage.tsx')).toContain(
      'useReadSchedule({ read: reader.read, backstopMs: PANEL_BACKSTOP_MS, stamp, at: nextHouseTurn })');
    expect(source('client/src/wall/WallPage.tsx')).toContain('useEffect(() => { void reload(); }, [reload]);');
    expect(PANEL_BACKSTOP_MS).toBe(180_000);
    let now = Date.parse('2026-12-31T05:58:30Z'); // 11:58:30 PM in the house
    const reads: string[] = [];
    const timers = new Map<number, { when: number; run: () => void }>();
    let id = 0;
    const stop = createReadSchedule({
      read: async () => { reads.push(new Date(now).toISOString().slice(11, 19)); return true; },
      backstopMs: PANEL_BACKSTOP_MS,
      at: nextHouseTurn,
      page: {
        now: () => now, visible: () => true, onVisibility: () => () => {},
        schedule: (run, ms) => { timers.set(++id, { when: now + ms, run }); return id; },
        cancel: (gone) => { timers.delete(gone); },
      },
    }).start();
    for (let i = 0; i < 2; i++) {
      const [key, due] = [...timers].sort((a, b) => a[1].when - b[1].when)[0]!;
      timers.delete(key);
      now = due.when;
      due.run();
      await settle();
    }
    stop();
    // Midnight on the dot, then the backstop after it.
    expect(reads).toEqual(['06:00:00', '06:03:00']);
  });

  test('the turns are midnight, noon and five in the house, on a day the clocks change too', () => {
    const turns = (from: string, count: number) => {
      const out: string[] = [];
      for (let at = Date.parse(from); out.length < count;) { at = nextHouseTurn(at); out.push(new Date(at).toISOString()); }
      return out;
    };
    expect(turns('2026-12-30T12:00:00Z', 4)).toEqual([
      '2026-12-30T18:00:00.000Z', '2026-12-30T23:00:00.000Z', '2026-12-31T06:00:00.000Z', '2026-12-31T18:00:00.000Z']);
    // Central time ends daylight saving on 1 November 2026: midnight at UTC-5, noon at UTC-6.
    expect(turns('2026-11-01T04:00:00Z', 2)).toEqual(['2026-11-01T05:00:00.000Z', '2026-11-01T18:00:00.000Z']);
  });

  test('the part of day the server answers changes at each turn, and nowhere before it', () => {
    let at = Date.parse('2026-12-30T12:00:00Z');
    const parts: string[] = [];
    for (let i = 0; i < 3; i++) {
      const before = currentPart(at);
      at = nextHouseTurn(at);
      expect(currentPart(at - 1)).toBe(before);
      parts.push(currentPart(at));
    }
    expect(parts).toEqual(['afternoon', 'evening', 'morning']);
  });

  test('a panel built before the turn is shown, and asks for another read soon', async () => {
    const midnight = Date.parse('2026-12-31T06:00:00Z');
    const readAt = (today: number, now: number) => createPanelReader({
      load: async () => ({ today: new Date(today).toISOString(), blocks: {} }) as never, apply: () => {}, now: () => now,
    }).read();
    expect(await readAt(midnight - 1_000, midnight)).toBe(false);
    expect(await readAt(midnight, midnight)).toBe(true);
  });
});
