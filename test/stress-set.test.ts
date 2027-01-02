// The in-memory stress set (#146): what the demo data serves the stress family, each
// value at the app's own limit, and never to another family, with demo mode off, over
// live keys or into a table.
import { afterAll, afterEach, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { STRESS } from './fixtures/stress-family.ts';
import { stressHouse } from './fixtures/stress-house.ts';
import { join } from 'node:path';
import { collectExport } from '../server/export.ts';
import { MUSIC_TEXT_MAX } from '../server/lib/music-identity.ts';
import { cleanName, MAX_DAYS_AHEAD, NAME_MAX, PANEL_MAX } from '../server/modules/calendar/countdowns.ts';
import { EVENT_TITLE_MAX } from '../server/modules/calendar/types.ts';
import { readEventFields } from '../server/modules/calendar/write/add.ts';
import { DINNER_DAYS_AHEAD, DISH_MAX, dishText } from '../server/modules/grocery/dinner.ts';
import { FORECAST_DAYS } from '../server/modules/map/weather.ts';
import { musicItem } from '../server/modules/music/store.ts';
import { cleanNames, MAX_NAME, MAX_NAMES } from '../server/modules/pensieve/faces.ts';
import { peopleInTitle } from '../client/src/wall/people/match.ts';
import { UNLIMITED_TEXT } from '../server/demo/stress.ts';
import { LIMITS } from '../shared/limits.ts';

const length = (text: string) => [...text].length;
const NOON = new Date('2026-07-15T19:00:00.000Z');
const parent = STRESS.parents[0]!;

/** What the wall and a parent's phone read: every place the demo data shows. */
const WALL_READS = ['/api/panel', '/api/panel/m/calendar/week', '/api/panel/m/calendar/month', '/api/panel/m/grocery/state', '/api/panel/m/music/state', '/api/panel/m/map/state', '/api/panel/m/pensieve/memories'];
const PORTAL_READS = ['/api/home', '/api/m/calendar/today', '/api/m/calendar/countdowns', '/api/m/grocery/state', '/api/m/grocery/dinner', '/api/m/pensieve/faces', '/api/m/pensieve/today', '/api/m/map/state', '/api/m/map/mapping', '/api/m/music/rooms'];

let house: Awaited<ReturnType<typeof stressHouse>>;
// Eighteen passwords and PINs are hashed for real: slow on a busy machine.
beforeAll(async () => {
  setSystemTime(NOON);
  house = await stressHouse();
}, 60_000);
afterAll(() => {
  house.close();
  setSystemTime();
});

const env: [string, string | undefined][] = [];
const setEnv = (key: string, value: string) => {
  env.push([key, process.env[key]]);
  process.env[key] = value;
};
afterEach(() => {
  for (const [key, value] of env.splice(0).reverse()) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

type Event = { id: string; title: string; location: string | null; all_day: boolean; start: string | null; end: string | null; days: string[] };

describe('the stress family, demo mode on', () => {
  test('ten or more events on every day of the week and the month, each title at the limit', async () => {
    const { blocks } = await house.get<any>('/api/panel');
    const today: Event[] = blocks.calendar.events;
    expect(today.length).toBeGreaterThanOrEqual(10);
    expect(today.some((e) => e.all_day)).toBe(true);
    expect(today.some((e) => e.end !== null && Date.parse(e.end) < NOON.getTime())).toBe(true);
    expect(today.some((e) => e.start !== null && Date.parse(e.start) > NOON.getTime())).toBe(true);
    expect(new Set(today.map((e) => e.id)).size).toBe(today.length);
    for (const { title, location } of today) {
      expect([length(title), length(location!)], title).toEqual([EVENT_TITLE_MAX, UNLIMITED_TEXT]);
      expect(readEventFields({ title, day: blocks.calendar.date, all_day: true }, NOON.getTime()).title).toBe(title);
    }
    expect((await house.get<any>('/api/m/calendar/today', parent)).events.map((e: Event) => e.id)).toEqual(today.map((e) => e.id));

    const week = await house.get<any>('/api/panel/m/calendar/week');
    const range = await house.get<any>('/api/m/calendar/events?from=2026-08-01&to=2026-08-31', parent);
    for (const [from, count, events] of [[week.from, 7, week.events], ['2026-08-01', 31, range.events]] as [string, number, Event[]][]) {
      for (let i = 0; i < count; i++) {
        const day = new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
        expect(events.filter((e) => e.days.includes(day)).length, day).toBeGreaterThanOrEqual(10);
      }
    }
  });

  test('twelve countdowns, each name at the limit, the furthest as far ahead as one may be', async () => {
    const shown = (await house.get<any>('/api/panel')).blocks.calendar.countdowns as { label: string; days_left: number }[];
    expect(shown).toHaveLength(PANEL_MAX);
    for (const { label } of shown) expect([length(label), cleanName(label)]).toEqual([NAME_MAX, label]);
    expect(Math.max(...shown.map((c) => c.days_left))).toBe(MAX_DAYS_AHEAD);
    const page = (await house.get<any>('/api/m/calendar/countdowns', parent)).countdowns as { label: string }[];
    expect(page.map((c) => c.label)).toEqual(shown.map((c) => c.label));
  });

  test('a dinner at the limit tonight and on every day one may be set for, on the wall and the phone', async () => {
    const { calendar, grocery } = (await house.get<any>('/api/panel')).blocks;
    const dinners = grocery.dinner as { day: string; dish: string }[];
    expect(dinners).toHaveLength(DINNER_DAYS_AHEAD + 1);
    expect(dinners[0]!.day).toBe(calendar.date);
    for (const { dish } of dinners) expect([length(dish), dishText(dish)]).toEqual([DISH_MAX, dish]);
    const phone = (await house.get<any>('/api/m/grocery/dinner', parent)).days as { day: string; dish: string }[];
    expect(phone.map(({ day, dish }) => ({ day, dish }))).toEqual(dinners);
  });

  test('a long grocery list of long items, the same on the wall and the phone', async () => {
    const wall = await house.get<any>('/api/panel/m/grocery/state');
    expect(wall.items.length).toBeGreaterThanOrEqual(30);
    expect(new Set(wall.items.map((i: { name: string }) => i.name)).size).toBe(wall.items.length);
    for (const item of wall.items) expect([length(item.name), length(item.qty_note)], item.name).toEqual([LIMITS.item, LIMITS.qty_note]);
    expect((await house.get<any>('/api/panel')).blocks.grocery.needs).toBe(wall.items.length);
    expect((await house.get<any>('/api/m/grocery/state', parent)).items.map((i: { id: string }) => i.id)).toEqual(wall.items.map((i: { id: string }) => i.id));
  });

  test('everyone goes by as many names as a parent may list, each at the limit and no one else\'s', async () => {
    const { calendar, pensieve } = (await house.get<any>('/api/panel')).blocks;
    const people = pensieve.people as { id: string; name: string; names: string[]; face: string | null }[];
    expect(people).toHaveLength(STRESS.counts.members);
    for (const { names, face } of people) {
      // Their first name always counts; the rest are the listed ones.
      const listed = names.slice(1);
      expect(listed).toHaveLength(MAX_NAMES);
      expect(cleanNames(listed)).toEqual(listed);
      expect(listed.map(length)).toEqual(Array(MAX_NAMES).fill(MAX_NAME));
      expect(face).not.toBeNull();
    }
    expect(new Set(people.flatMap((p) => p.names)).size).toBe(people.length * (MAX_NAMES + 1));
    const named = Math.max(...calendar.events.map((e: Event) => peopleInTitle(e.title, people).length));
    expect(named).toBe(people.length);
    const page = (await house.get<any>('/api/m/pensieve/faces', parent)).people as { names: string[] }[];
    expect(page.map((p) => p.names)).toEqual(people.map((p) => p.names));
  });

  test('the playing track, its artist, the lists and every speaker have long names', async () => {
    const wall = await house.get<any>('/api/panel/m/music/state');
    for (const room of wall.rooms) expect(length(room.name), room.name).toBe(UNLIMITED_TEXT);
    expect(new Set(wall.rooms.map((r: { name: string }) => r.name)).size).toBe(wall.rooms.length);
    const playing = wall.rooms.find((r: { state: string }) => r.state === 'Playing');
    expect([length(playing.title), length(playing.artist)]).toEqual([MUSIC_TEXT_MAX, MUSIC_TEXT_MAX]);
    expect(wall.lists.length).toBeGreaterThan(0);
    for (const list of wall.lists) {
      expect([length(list.title), length(list.subtitle)]).toEqual([MUSIC_TEXT_MAX, MUSIC_TEXT_MAX]);
      expect(musicItem({ ...list, art: null })).toMatchObject(list);
    }
  });

  test('one map room has a long name everywhere the Map says it, and the weather is at its widest', async () => {
    const long = (places: { label: string }[]) => places.filter((p) => length(p.label) === UNLIMITED_TEXT).map((p) => p.label);
    const { map, pensieve } = (await house.get<any>('/api/panel')).blocks;
    const mapping = await house.get<any>('/api/m/map/mapping', parent);
    const rooms = (view: any) => view.floors.flatMap((f: { rooms: unknown[] }) => f.rooms);
    expect(long(rooms(map))).toHaveLength(1);
    for (const places of [rooms(mapping), map.spellZones, mapping.spellZones]) expect(long(places)).toEqual(long(rooms(map)));

    expect(map.weather.now).toMatchObject({ condition: 'partlycloudy', temperature: -199, stale: false });
    expect(map.weather.forecast).toHaveLength(FORECAST_DAYS);
    for (const day of map.weather.forecast) expect(day).toMatchObject({ condition: 'partlycloudy', high: -198, low: -199 });
    expect(length(pensieve.front.weather.summary)).toBe(UNLIMITED_TEXT);
  });

  test('reading it all, and clearing a face, writes none of it to a table', async () => {
    const files = () => collectExport(house.app.db).filter((f) => f.path !== 'manifest.json');
    const before = files();
    for (const path of WALL_READS) await house.get(path);
    for (const path of PORTAL_READS) await house.get(path, parent);
    expect(files()).toEqual(before);
    const { id } = (await house.get<any>('/api/panel')).blocks.pensieve.people[0];
    const cleared = await house.app.fetch(new Request(`http://burrow.local/api/m/pensieve/faces/${id}/photo`, {
      method: 'PUT',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', cookie: (await house.signIn(parent)).headers.get('set-cookie')!.split(';')[0]! },
      body: JSON.stringify({ personId: null }),
    }));
    expect(cleared.status).toBe(200);
    for (const table of ['calendar_events', 'calendar_countdowns', 'grocery_items', 'grocery_dinners', 'pensieve_faces', 'pensieve_sync', 'map_entities', 'map_spells', 'map_dog_sightings', 'music_hearts']) {
      expect(house.app.db.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n, table).toBe(0);
    }
  });
});

describe('never over anything else', () => {
  /** Whether each part of what the house serves now is the stress set's. */
  const stressed = async () => {
    const { calendar, grocery, pensieve, map } = (await house.get<any>('/api/panel')).blocks;
    const music = await house.get<any>('/api/panel/m/music/state');
    const label = map.floors[0].rooms.find((r: { id: string }) => r.id === 'kitchen').label;
    return {
      events: calendar.events.some((e: Event) => length(e.title) === EVENT_TITLE_MAX),
      countdowns: (calendar.countdowns ?? []).some((c: { label: string }) => length(c.label) === NAME_MAX),
      dinner: (grocery.dinner ?? []).some((d: { dish: string }) => length(d.dish) === DISH_MAX),
      groceries: grocery.needs >= 30,
      faces: pensieve.people.some((p: { names: string[] }) => p.names.length > 1),
      music: music.rooms.some((r: { name: string }) => length(r.name) === UNLIMITED_TEXT) || music.lists.length > 0 && length(music.lists[0].title) === MUSIC_TEXT_MAX,
      map: length(label) === UNLIMITED_TEXT,
      weather: map.weather?.now?.temperature === -199,
    };
  };
  const all = { events: true, countdowns: true, dinner: true, groceries: true, faces: true, music: true, map: true, weather: true };
  const none = Object.fromEntries(Object.keys(all).map((key) => [key, false])) as typeof all;

  test('the checks below see the stress set when it is served', async () => expect(await stressed()).toEqual(all));

  test('demo mode off: none of it', async () => {
    setEnv('BURROW_DEMO_MODE', 'off');
    expect(await stressed()).toEqual(none);
    const { blocks } = await house.get<any>('/api/panel');
    expect([blocks.calendar.events, blocks.grocery.needs, blocks.grocery.dinner]).toEqual([[], 0, undefined]);
    expect((await house.get<any>('/api/m/grocery/state', parent)).items).toEqual([]);
  });

  test('another family with demo mode on: the normal demo set', async () => {
    setEnv('BURROW_FAMILY_CONFIG', join(import.meta.dir, '../data/family.json'));
    expect(await stressed()).toEqual(none);
    const { blocks } = await house.get<any>('/api/panel');
    expect(blocks.calendar.events.map((e: Event) => e.title)).toContain('Family Taco Night');
    expect(blocks.calendar.countdowns.map((c: { label: string }) => c.label)).toContain('Summer Road Trip');
    expect(blocks.grocery.dinner[0].dish).toBe('Crispy beef tacos with cilantro lime rice');
    expect(blocks.map.weather.now).toMatchObject({ condition: 'sunny', temperature: 72 });
    const music = await house.get<any>('/api/panel/m/music/state');
    expect(music.rooms.find((r: { state: string }) => r.state === 'Playing')).toMatchObject({ name: 'Kitchen', title: 'Sunday Morning Jazz' });
  });

  test('live keys: the part they feed is no longer the stress set', async () => {
    setEnv('BURROW_CAL_CLIENT_ID', 'live');
    setEnv('BURROW_IMMICH_URL', 'http://127.0.0.1:1');
    setEnv('BURROW_HA_URL', 'http://127.0.0.1:1');
    setEnv('BURROW_MUSIC_ASSISTANT_URL', 'http://127.0.0.1:1');
    expect(await stressed()).toEqual({ ...none, dinner: true, groceries: true });
  });

  test('a parent\'s Map refresh stores everyday names, never a stress one', async () => {
    const cookie = (await house.signIn(parent)).headers.get('set-cookie')!.split(';')[0]!;
    const speakers = (await house.get<any>('/api/panel')).blocks.map.devices.filter((d: { kind: string }) => d.kind === 'media');
    expect(speakers.some((d: { display_name: string }) => length(d.display_name) === UNLIMITED_TEXT)).toBe(true);
    const refreshed = await house.app.fetch(new Request('http://burrow.local/api/m/map/mapping/refresh', {
      method: 'POST', headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json', cookie }, body: '{}',
    }));
    expect(refreshed.status).toBe(200);
    const stored = house.app.db.query<{ display_name: string }, []>('SELECT display_name FROM map_entities').all();
    expect(stored.length).toBeGreaterThan(0);
    for (const { display_name } of stored) expect(length(display_name), display_name).toBeLessThan(UNLIMITED_TEXT);
  });

  test('what the house writes itself takes the stress list\'s place', async () => {
    const added = await house.app.fetch(new Request('http://burrow.local/api/panel/m/grocery/items', {
      method: 'POST',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Milk' }),
    }), '127.0.0.1');
    expect(added.status).toBe(200);
    for (const items of [(await house.get<any>('/api/panel/m/grocery/state')).items, (await house.get<any>('/api/m/grocery/state', parent)).items]) {
      expect(items.map((i: { name: string }) => i.name)).toEqual(['Milk']);
    }
  });
});
