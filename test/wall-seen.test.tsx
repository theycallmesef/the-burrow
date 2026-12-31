/**
 * "On the wall now" (#137 for #46): a wall names itself on its panel reads, the house notes in memory
 * which stamp it answered, and a Wall settings page says whether a wall has the save just made.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { audit } from '../server/audit.ts';
import { houseStamp, isStamp, stampReached, startStamp, syncChanged } from '../server/stamp.ts';
import { userId } from '../server/seed.ts';
import { PANEL_BACKSTOP_MS, PANEL_READ_TIMEOUT_MS } from '../client/src/wall/home/reader.ts';
import { noteWallRead, WALL_AWAKE_MS, wallSeen, WALLS_KEPT } from '../server/wall-seen.ts';
import { call, WRITE_EVENT } from '../client/src/api.ts';
import { setSkin } from '../client/src/skin.ts';
import { createSeenWatch, isSaveOf, SEEN_CHECK_MS } from '../client/src/screens/wall-settings/wall-seen.ts';
import { WALL_SETTINGS_SECTIONS } from '../client/src/screens/wall-settings/sections.ts';
import { SettingPage } from '../client/src/screens/wall-settings/WallSettings.tsx';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import { WALL_ID, WALL_ID_HEADER, type WallSeen, type WallSeenAnswer } from '../shared/wall-seen.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import { koinHouse } from './fixtures/koin.ts';
import { cleanupTasks } from './fixtures/tasks.ts';
import { installTinyDom } from './fixtures/tiny-dom.ts';
import { fakeClock, settle, source } from './wall-note-rig.ts';

const WALL_IP = '192.168.7.20';
const ELSEWHERE = '192.168.9.9';
const WALL = 'wall-made-up-1';
const SEEN = '/api/wall-settings/seen';

let savedNets: string | undefined;
beforeEach(() => { savedNets = process.env.BURROW_WALL_NETS; process.env.BURROW_WALL_NETS = WALL_IP; });
afterEach(() => {
  if (savedNets === undefined) delete process.env.BURROW_WALL_NETS;
  else process.env.BURROW_WALL_NETS = savedNets;
  cleanupTasks();
});

type House = ReturnType<typeof koinHouse>;
const readPanel = async (h: House, ip = WALL_IP, id: string | null = WALL) => {
  const res = await h.app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local', ...(id === null ? {} : { [WALL_ID_HEADER]: id }) } }), ip);
  expect(res.status).toBe(200);
};
const ask = async (h: House, stamp?: string): Promise<WallSeenAnswer> => {
  const res = await h.call('Sam', stamp === undefined ? SEEN : `${SEEN}?stamp=${stamp}`);
  expect(res.status).toBe(200);
  return await res.json() as WallSeenAnswer;
};
const audits = (h: House) => h.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM audit_log').get()!.n;

describe('the order of stamps', () => {
  test('one is at or after another when neither half is behind', () => {
    expect(stampReached('10.500', '9.500')).toBe(true);
    expect(stampReached('9.500', '9.500')).toBe(true);
    expect(stampReached('9.501', '9.500')).toBe(true);
    expect(stampReached('9.500', '10.500')).toBe(false);
    expect(stampReached('10.500', '9.501')).toBe(false);
  });
  test('only a stamp is one', () => {
    for (const bad of ['', '9', '9.', '.9', 'a.b', '9.5.1', '-1.5']) expect(isStamp(bad), bad).toBe(false);
    const h = koinHouse();
    expect(isStamp(houseStamp(h.db))).toBe(true);
  });
});

describe('a wall read and the answer after a save, over HTTP', () => {
  test('no wall awake, then waiting, then on the wall once the wall reads after the save', async () => {
    const h = koinHouse();
    expect((await ask(h)).seen).toBe('asleep');
    await readPanel(h);
    expect((await ask(h)).seen).toBe('on');

    expect((await h.call('Sam', '/api/wall-settings/blocks', 'PUT', { hidden: ['music'] })).status).toBe(200);
    const after = await ask(h);
    expect(after.seen).toBe('waiting');
    expect(await ask(h, after.stamp)).toEqual(after);
    await readPanel(h);
    // Judged by the save's own stamp: a later change elsewhere does not take it back.
    audit(h.db, { kind: 'anon', scopes: [] }, 'test.change', null, {});
    expect(await ask(h, after.stamp)).toEqual({ seen: 'on', stamp: after.stamp });
  });

  test('a read is noted from a wall address with an id, and never otherwise', async () => {
    const h = koinHouse();
    await readPanel(h, ELSEWHERE);
    await readPanel(h, WALL_IP, null);
    await readPanel(h, WALL_IP, 'short');
    await readPanel(h, WALL_IP, 'has spaces in it');
    expect((await ask(h)).seen).toBe('asleep');
    await readPanel(h);
    expect((await ask(h)).seen).toBe('on');
  });

  test('noting a read writes nothing, and the stamp stays put', async () => {
    const h = koinHouse();
    await readPanel(h, ELSEWHERE, null);
    const before = { audits: audits(h), stamp: houseStamp(h.db), changes: h.db.query<{ n: number }, []>('SELECT total_changes() AS n').get()!.n };
    await readPanel(h);
    expect({ audits: audits(h), stamp: houseStamp(h.db), changes: h.db.query<{ n: number }, []>('SELECT total_changes() AS n').get()!.n }).toEqual(before);
  });

  test('a stamp this house never answered is refused, and someone with no setting gets the unknown address', async () => {
    const h = koinHouse();
    expect((await h.call('Sam', `${SEEN}?stamp=nonsense`)).status).toBe(400);
    expect((await h.call('Nora', SEEN)).status).toBe(404);
    const keeper = h.token('A made-up helper', ['core:read', 'tasks:read', 'tasks:keeper'], 'Sam');
    expect((await h.bearer(keeper, SEEN)).status).toBe(200);
    const reader = h.token('A made-up reader', ['core:read', 'tasks:read'], 'Sam');
    expect((await h.bearer(reader, SEEN)).status).toBe(404);
  });
});

describe('the notes', () => {
  test('a quiet wall, reading only at its backstop, always counts as awake', () => {
    expect(WALL_AWAKE_MS).toBeGreaterThan(PANEL_BACKSTOP_MS + PANEL_READ_TIMEOUT_MS);
  });

  test('a wall that last read over 4 minutes ago is not awake, though a save it had read stays on it', () => {
    const { db } = koinHouse();
    const old = houseStamp(db);
    noteWallRead(db, WALL, old, 1_000);
    syncChanged(db);
    const next = houseStamp(db);
    expect(wallSeen(db, next, 1_000 + WALL_AWAKE_MS)).toBe('waiting');
    expect(wallSeen(db, next, 1_001 + WALL_AWAKE_MS)).toBe('asleep');
    expect(wallSeen(db, old, 1_001 + WALL_AWAKE_MS)).toBe('on');
  });

  test('any one wall is enough, and a slow older read never takes a newer one back', () => {
    const { db } = koinHouse();
    const old = houseStamp(db);
    syncChanged(db);
    const next = houseStamp(db);
    noteWallRead(db, 'wall-in-the-hall', old);
    expect(wallSeen(db, next)).toBe('waiting');
    noteWallRead(db, WALL, next);
    noteWallRead(db, WALL, old);
    expect(wallSeen(db, next)).toBe('on');
  });

  test('made-up ids do not pile up: the wall that read longest ago goes first', () => {
    const { db } = koinHouse();
    const old = houseStamp(db);
    noteWallRead(db, WALL, old);
    syncChanged(db);
    const next = houseStamp(db);
    noteWallRead(db, 'wall-newest-read', next);
    for (let n = 0; n < WALLS_KEPT - 1; n += 1) noteWallRead(db, `made-up-id-${n}`, old);
    expect(wallSeen(db, next)).toBe('on');
    noteWallRead(db, 'made-up-id-last', old);
    expect(wallSeen(db, next)).toBe('waiting');
  });

  test('a page still holding a stamp from before a restart is answered by the walls that read since', () => {
    const { db } = koinHouse();
    const before = houseStamp(db);
    startStamp(db);
    noteWallRead(db, WALL, houseStamp(db));
    expect(wallSeen(db, before)).toBe('on');
  });
});

describe('the page asks after a save', () => {
  function rig(answers: (WallSeenAnswer | Error)[]) {
    const clock = fakeClock();
    const asked: (string | null)[] = [];
    const shown: (WallSeen | null)[] = [];
    const state = { visible: true };
    let changed = () => {};
    const show = async (visible: boolean) => { state.visible = visible; changed(); await settle(); };
    const watch = createSeenWatch({
      ask: async (stamp) => {
        asked.push(stamp);
        const answer = answers.shift();
        if (!answer || answer instanceof Error) throw answer ?? new Error('nothing more to answer');
        return answer;
      },
      show: (seen) => { shown.push(seen); },
      visible: () => state.visible,
      onVisibility: (listener) => { changed = listener; return () => { changed = () => {}; }; },
      schedule: clock.schedule,
      cancel: clock.cancel,
    });
    return { clock, asked, shown, show, watch };
  }

  test('waiting at once, asked again with the stamp it was given, and stops once a wall has it', async () => {
    const r = rig([{ seen: 'asleep', stamp: '5.1' }, new Error('down'), { seen: 'waiting', stamp: '5.1' }, { seen: 'on', stamp: '5.1' }]);
    r.watch.saved();
    expect(r.shown).toEqual(['waiting']);
    await settle();
    await r.clock.advance(SEEN_CHECK_MS * 5);
    expect(r.asked).toEqual([null, '5.1', '5.1', '5.1']);
    expect(r.shown).toEqual(['waiting', 'asleep', 'waiting', 'on']);
    expect(r.clock.pending()).toBe(0);
  });

  test('a second save starts again; the first one\'s late answer is dropped', async () => {
    const clock = fakeClock();
    const pending: ((answer: WallSeenAnswer) => void)[] = [];
    const shown: (WallSeen | null)[] = [];
    const watch = createSeenWatch({
      ask: () => new Promise((resolve) => { pending.push(resolve); }),
      show: (seen) => { shown.push(seen); }, visible: () => true, onVisibility: () => () => {}, schedule: clock.schedule, cancel: clock.cancel,
    });
    watch.saved();
    watch.saved();
    pending[0]!({ seen: 'on', stamp: '5.1' });
    await settle();
    expect(shown).toEqual(['waiting', 'waiting']);
    pending[1]!({ seen: 'on', stamp: '6.1' });
    await settle();
    expect(shown).toEqual(['waiting', 'waiting', 'on']);
  });

  test('a hidden page asks once, to fix the stamp, then as it is shown and every 2 s; a page left stops asking', async () => {
    const r = rig([{ seen: 'waiting', stamp: '5.1' }, { seen: 'waiting', stamp: '5.1' }, { seen: 'waiting', stamp: '5.1' }]);
    await r.show(false);
    r.watch.saved();
    await r.clock.advance(SEEN_CHECK_MS * 3);
    expect(r.asked).toEqual([null]);
    await r.show(true);
    expect(r.asked).toEqual([null, '5.1']);
    await r.clock.advance(SEEN_CHECK_MS - 1);
    expect(r.asked).toHaveLength(2);
    await r.clock.advance(1);
    expect(r.asked).toHaveLength(3);
    r.watch.stop();
    await r.show(false);
    await r.show(true);
    await r.clock.advance(SEEN_CHECK_MS * 3);
    expect(r.asked).toHaveLength(3);
    expect(r.clock.pending()).toBe(0);
  });

  test('a hidden page whose first ask failed asks nothing more until it is shown', async () => {
    const r = rig([new Error('down'), { seen: 'on', stamp: '5.1' }]);
    await r.show(false);
    r.watch.saved();
    await r.clock.advance(SEEN_CHECK_MS * 3);
    expect(r.asked).toEqual([null]);
    await r.show(true);
    expect(r.shown).toEqual(['waiting', 'on']);
  });
});

describe('every Wall settings page', () => {
  /** The addresses each page's saves really go to (the calls in its section's files). */
  const SAVES: Record<string, string[]> = {
    coin: ['pay/t1', 'people/u1', 'hand', 'items', 'items/i1', 'items/i1/archive', 'requests/4/yes', 'requests/4/no'].map((end) => `/api/m/tasks/koin/${end}`),
    faces: ['/api/m/pensieve/faces/u1/photo', '/api/m/pensieve/faces/u1/names'],
    countdowns: ['/api/m/calendar/countdowns', '/api/m/calendar/countdowns/c1', '/api/m/calendar/countdowns/hidden/c1'],
    dinner: ['/api/m/grocery/dinner/2026-12-01'],
    night: ['/api/m/pensieve/front'],
    calendar: ['/api/m/calendar/wall/switch'],
    note: ['/api/m/owlery/note/restore'],
    blocks: ['/api/wall-settings/blocks'],
  };

  test('knows its own saves, and no other write', () => {
    expect(WALL_SETTINGS_SECTIONS.map((section) => section.id).sort()).toEqual(Object.keys(SAVES).sort());
    for (const section of WALL_SETTINGS_SECTIONS) {
      for (const [id, paths] of Object.entries(SAVES)) {
        for (const path of paths) expect(isSaveOf(section, { path }), `${section.id}: ${path}`).toBe(id === section.id);
      }
    }
    // Checking the wall's account saves nothing.
    expect(isSaveOf(WALL_SETTINGS_SECTIONS.find((section) => section.id === 'calendar')!, { path: '/api/m/calendar/wall/check' })).toBe(false);
  });

  test('a coin answer that changed nothing is no save', () => {
    const coin = WALL_SETTINGS_SECTIONS.find((section) => section.id === 'coin')!;
    const hand = '/api/m/tasks/koin/hand';
    expect(isSaveOf(coin, { path: hand, answer: { state: 'done', seq: 1, balance: 5 } })).toBe(true);
    expect(isSaveOf(coin, { path: hand, answer: { state: 'cannot_afford', balance: 5 } })).toBe(false);
    expect(isSaveOf(coin, { path: '/api/m/tasks/koin/requests/4/yes', answer: { state: 'already', outcome: 'no', by: 'Sam', user_id: 'u1' } })).toBe(false);
  });

  test('a hand entry sent again after its answer was lost is a save: the house has it', async () => {
    const coin = WALL_SETTINGS_SECTIONS.find((section) => section.id === 'coin')!;
    const h = koinHouse();
    h.switchOn('Nora');
    const path = '/api/m/tasks/koin/hand';
    const entry = { user_id: userId('Nora'), amount: 5, reason: 'A made-up reason', request_key: 'made-up-key-1' };
    for (const state of ['done', 'already']) {
      const answer = await (await h.call('Sam', path, 'POST', entry)).json() as { state: string };
      expect(answer.state).toBe(state);
      expect(isSaveOf(coin, { path, answer }), state).toBe(true);
    }
  });

  test('says nothing before a save, then the look\'s words for each answer', async () => {
    const heard = new Set<(event: unknown) => void>();
    const timers: (() => void)[] = [];
    const dom = installTinyDom({
      addEventListener: (type: string, fn: (event: unknown) => void) => { if (type === WRITE_EVENT) heard.add(fn); },
      removeEventListener: (_type: string, fn: (event: unknown) => void) => { heard.delete(fn); },
      setTimeout: (run: () => void) => timers.push(run),
      clearTimeout: () => {},
    });
    (dom.document as unknown as { visibilityState: string }).visibilityState = 'visible';
    const realFetch = globalThis.fetch;
    let seen: WallSeen = 'waiting';
    const asked: string[] = [];
    globalThis.fetch = (async (input: unknown) => {
      const path = String(input);
      // A section's own read never answers here: its body is not what is tested.
      if (!path.startsWith(SEEN)) return new Promise<Response>(() => {});
      asked.push(path);
      return Response.json({ seen, stamp: '5.1' });
    }) as typeof fetch;
    setSkin({ wallSeenOn: 'Aboard now' });
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const line = () => dom.container.querySelector('.wall-shell-seen')!.textContent;
      const flush = () => act(async () => { for (let n = 0; n < 5; n += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
      for (const section of WALL_SETTINGS_SECTIONS) {
        const setting: WallSettingView = { id: section.setting, label: 'wallLabelFaces', icon: 'faces', block: 'today', status: { key: 'wallStatusFacesNone', values: {}, tone: 'normal' } };
        const root = createRoot(dom.container as unknown as HTMLElement);
        await act(async () => { root.render(createElement(SettingPage, { id: section.id, settings: [setting], me: { id: 'u-sam', role: 'admin' } as never, go: () => {} })); });
        const write = (path: string) => act(async () => { for (const fn of heard) fn({ detail: { path, method: 'PUT' } }); });
        await write('/api/m/some/other/write');
        expect(line(), section.id).toBe('');

        timers.length = 0;
        asked.length = 0;
        seen = 'waiting';
        await write(SAVES[section.id]![0]!);
        await flush();
        expect(line(), section.id).toBe(DEFAULT_SKIN.wallSeenWaiting);
        seen = 'asleep';
        await act(async () => { timers.pop()!(); });
        await flush();
        expect(line(), section.id).toBe(DEFAULT_SKIN.wallSeenAsleep);
        seen = 'on';
        await act(async () => { timers.pop()!(); });
        await flush();
        expect(line(), section.id).toBe('Aboard now');
        expect(asked, section.id).toEqual([SEEN, `${SEEN}?stamp=5.1`, `${SEEN}?stamp=5.1`]);
        await act(async () => { root.unmount(); });
        expect(heard.size, section.id).toBe(0);
      }
    } finally {
      setSkin(null);
      globalThis.fetch = realFetch;
      dom.restore();
    }
  });

  test('a save the house does not take never leaves the words of the one before it', async () => {
    const heard = new Map<string, Set<(event: Event) => void>>();
    const dom = installTinyDom({
      addEventListener: (type: string, fn: (event: Event) => void) => { heard.set(type, (heard.get(type) ?? new Set()).add(fn)); },
      removeEventListener: (type: string, fn: (event: Event) => void) => { heard.get(type)?.delete(fn); },
      dispatchEvent: (event: Event) => { for (const fn of heard.get(event.type) ?? []) fn(event); return true; },
      setTimeout: () => 1,
      clearTimeout: () => {},
    });
    const realFetch = globalThis.fetch;
    const path = '/api/m/tasks/koin/hand';
    let answer = () => Response.json({ state: 'done', seq: 1, balance: 5 });
    globalThis.fetch = (async (input: unknown) => {
      if (String(input).startsWith(SEEN)) return Response.json({ seen: 'on', stamp: '5.1' });
      return String(input) === path ? answer() : new Promise<Response>(() => {});
    }) as typeof fetch;
    try {
      const { createRoot } = await import('react-dom/client');
      const { act } = await import('react');
      const line = () => dom.container.querySelector('.wall-shell-seen')!.textContent;
      const save = () => act(async () => {
        await call(path, { method: 'POST', body: '{}' }).catch(() => {});
        for (let n = 0; n < 5; n += 1) await new Promise((resolve) => setTimeout(resolve, 0));
      });
      const setting: WallSettingView = { id: 'coin', label: 'wallLabelFaces', icon: 'faces', block: 'today', status: { key: 'wallStatusFacesNone', values: {}, tone: 'normal' } };
      const root = createRoot(dom.container as unknown as HTMLElement);
      await act(async () => { root.render(createElement(SettingPage, { id: 'coin', settings: [setting], me: { id: 'u-sam', role: 'admin' } as never, go: () => {} })); });
      const taken = answer;
      for (const refused of [() => Response.json({ message: 'no' }, { status: 500 }), () => Response.json({ state: 'cannot_afford', balance: 5 })]) {
        answer = taken;
        await save();
        expect(line()).toBe(DEFAULT_SKIN.wallSeenOn);
        answer = refused;
        await save();
        expect(line()).toBe('');
      }
      await act(async () => { root.unmount(); });
      expect([...heard.values()].every((fns) => fns.size === 0)).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
      dom.restore();
    }
  });

  test('the words are the issue\'s, and the old Blocks line is gone', () => {
    expect([DEFAULT_SKIN.wallSeenWaiting, DEFAULT_SKIN.wallSeenOn, DEFAULT_SKIN.wallSeenAsleep]).toEqual(['Waiting for the wall…', 'On the wall now', 'No wall is awake right now']);
    expect(Object.values(DEFAULT_SKIN).filter((words) => typeof words === 'string' && words.includes('next refresh'))).toEqual([]);
  });
});

describe('the wall names itself', () => {
  test('one random id, kept in local storage and sent with every panel read', async () => {
    const g = globalThis as { localStorage?: unknown };
    const had = Object.getOwnPropertyDescriptor(g, 'localStorage');
    const kept = new Map<string, string>();
    Object.defineProperty(g, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } } });
    try {
      const { wallId, WALL_ID_KEY } = await import('../client/src/wall/home/wall-id.ts');
      const id = wallId();
      expect(id).toMatch(WALL_ID);
      expect(kept.get(WALL_ID_KEY)).toBe(id);
      expect(wallId()).toBe(id);
    } finally {
      if (had) Object.defineProperty(g, 'localStorage', had);
      else delete g.localStorage;
    }
    expect(source('client/src/wall/WallPage.tsx')).toContain("call<WallPanel>('/api/panel', { signal, headers: { [WALL_ID_HEADER]: wallId() } })");
  });
});
