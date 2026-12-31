/**
 * The portal's live polls (#268), which the stamp cannot see: each keeps its own
 * interval while the page is visible, reads nothing while it is hidden, and reads
 * once when it is shown again. test/portal-reads.test.tsx holds the reads on the stamp,
 * test/zone-mode-client.test.tsx Zone Mode's own loop.
 */
import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import type { MapDevice, MapState, MusicRoom, Person } from '../client/src/api.ts';
import { followSession } from '../client/src/live-session.ts';
import { Map, MapCameraModal } from '../client/src/screens/Map.tsx';
import { MapMusicModal } from '../client/src/screens/MapMusic.tsx';
import { Music, MusicHomeCard } from '../client/src/screens/Music.tsx';
import { useZoneMode } from '../client/src/screens/ZoneMode.tsx';
import { mountedReads, type MountedReads } from './fixtures/mounted-reads.ts';
import { fakeClock } from './wall-note-rig.ts';

const nothing = () => {};
const mounted = (path: string, answer: (url: string, init?: RequestInit) => unknown, screen: ReactNode, run: (page: MountedReads) => Promise<void>) =>
  mountedReads({ path, answer, screen, within: (_stamp, inside) => inside }, run);

const ROOM = {
  id: 'kitchen', name: 'Kitchen', state: 'Playing', symbol: '♫', playable: true, reason: null, title: 'Song', artist: 'Band', art: null,
  position: 0, duration: 60, volume: 20, members: ['kitchen'], group_names: ['Kitchen'],
} as unknown as MusicRoom;
const ROOMS = { rooms: [ROOM], target: 'kitchen' };
const music = (url: string) => (url.endsWith('/rooms') ? ROOMS : url.includes('/queue') ? { queue: null } : { favorites: [], recents: [], playlists: [] });
const MAP: MapState = { dogs: { room: 'living', at: null, mode: 'den' }, spells: [], spellZones: [], roomArt: {}, floors: [], devices: [] } as unknown as MapState;
const device = (entity_id: string, kind: string) => ({ entity_id, kind, display_name: 'Study', state: 'idle', room: 'study', floor: 1, x: 1, y: 1, hero: 1, room_x: null, room_y: null }) as MapDevice;
const CONTROLS = { version: 1, server_time: '', sync: { mode: 'push', fresh: true, last_success: null }, devices: [], spells: [], environment: {}, music: { available: true, message: null, speakers: [], topology: 't' } };
const loadZone = () => fetch('/api/m/tasks/zone-mode').then((answer) => answer.json());
const Zone = () => { useZoneMode(loadZone); return null; };

for (const [name, path, answer, screen, every] of [
  ['music rooms', '/api/m/music/rooms', music, <Music me={{ id: 'u1', name: 'Ann' } as Person} go={nothing} />, 2_000],
  ['music card on the home page', '/api/m/music/rooms', music, <MusicHomeCard initial={{ room: null }} go={nothing} />, 2_000],
  ['map', '/api/m/map/state', () => MAP, <Map />, 4_000],
  ["map's music controls", '/api/m/map/controls', (url: string) => (url.includes('/controls') ? CONTROLS : { ok: true, items: [], next_offset: null }), <MapMusicModal device={device('media_player.study', 'media')} onClose={nothing} />, 2_000],
  ['Zone Mode', '/api/m/tasks/zone-mode', () => ({ active: false, server_now: new Date().toISOString() }), <Zone />, 15_000],
] as const) {
  test(`the ${name}: read on arrival and every ${every / 1000} s, never while hidden or gone, once when shown again`, async () => {
    await mounted(path, answer, screen, async (page) => {
      expect(page.reads).toHaveLength(1);
      await page.advance(every - 1);
      expect(page.reads).toHaveLength(1);
      await page.advance(1);
      expect(page.reads).toHaveLength(2);
      await page.show(false);
      await page.advance(10 * every);
      expect(page.reads).toHaveLength(2);
      await page.show(true);
      expect(page.reads).toHaveLength(3);
      await page.advance(every - 1);
      expect(page.reads).toHaveLength(3);
      await page.advance(1);
      expect(page.reads).toHaveLength(4);
      await page.unmount();
      await page.advance(10 * every);
      expect(page.reads).toHaveLength(4);
    });
  });
}

test('what is up next: read every 2 s while Now Playing is open, never while hidden, once when shown again', async () => {
  await mounted('/api/m/music/queue', music, <Music me={{ id: 'u1', name: 'Ann' } as Person} go={nothing} />, async (page) => {
    expect(page.reads).toHaveLength(0);
    await page.press('Open Now Playing');
    expect(page.reads).toHaveLength(1);
    await page.advance(2_000);
    expect(page.reads).toHaveLength(2);
    await page.show(false);
    await page.advance(20_000);
    expect(page.reads).toHaveLength(2);
    await page.show(true);
    expect(page.reads).toHaveLength(3);
  });
});

test('a music poll the house refused keeps its interval', async () => {
  await mounted('/api/m/music/rooms', () => new Error('restarting'), <MusicHomeCard initial={{ room: null }} go={nothing} />, async (page) => {
    await page.advance(2_000);
    await page.advance(2_000);
    expect(page.reads).toHaveLength(3);
  });
});

test('a music read still out as the page hides is given up, and never holds back the one as it is shown', async () => {
  const signals: AbortSignal[] = [];
  await mounted('/api/m/music/rooms', (_url, init) => { signals.push(init!.signal!); return new Promise(nothing); }, <MusicHomeCard initial={{ room: null }} go={nothing} />, async (page) => {
    await page.advance(10_000);
    expect(page.reads).toHaveLength(1);
    await page.show(false);
    await page.show(true);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
  });
});

/** A map whose one spell says which answer it is. */
const mapSaying = (display_name: string) => ({ ...MAP, spells: [{ id: 1, entity_id: 'scene.evening', display_name, glyph: '*', sort: 0, cast_by: 'anyone', zone: null }] });

/** The map with one read out from before the page hid (`out[1]`) and the one on return (`out[2]`). */
const mapWithTwoReadsOut = (run: (page: MountedReads, answer: (at: number, body: unknown) => Promise<void>) => Promise<void>) => {
  const out: ((body: unknown) => void)[] = [];
  return mounted('/api/m/map/state', () => new Promise((resolve) => { out.push(resolve); }), <Map />, async (page) => {
    const answer = (at: number, body: unknown) => { out[at]!(body); return page.advance(0); };
    await answer(0, mapSaying('First'));
    await page.advance(4_000);
    await page.show(false);
    await page.show(true);
    expect(page.reads).toHaveLength(3);
    await run(page, answer);
  });
};

for (const [what, body] of [['answer', mapSaying('Older')], ['failure', new Error('asleep')]] as const) {
  test(`the ${what} of a map read from before the page hid never replaces the one on return`, async () => {
    await mapWithTwoReadsOut(async (page, answer) => {
      await answer(2, mapSaying('Newer'));
      const shown = page.text();
      expect(shown).toContain('Newer');
      await answer(1, body);
      expect(page.text()).toBe(shown);
    });
  });
}

test('a slow map read on return: the one from before the page hid starts no second loop', async () => {
  await mapWithTwoReadsOut(async (page, answer) => {
    await answer(1, mapSaying('Older'));
    await page.advance(20_000);
    expect(page.reads).toHaveLength(3);
    await answer(2, mapSaying('Newer'));
    await page.advance(4_000);
    expect(page.reads).toHaveLength(4);
  });
});

test("the camera's live view: closed while hidden, opened once when shown again", async () => {
  const signals: AbortSignal[] = [];
  const eye = <MapCameraModal device={device('camera.study', 'camera')} roomLabel={null} onClose={nothing} />;
  await mounted('/stream', (_url, init) => { signals.push(init!.signal!); return new Promise(nothing); }, eye, async (page) => {
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    await page.show(false);
    await page.advance(60_000);
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    await page.show(true);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    expect(page.images()).toEqual([]);
    await page.unmount();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
  });
});

test("the camera's still pictures: a new one every 2 s, none while hidden, one when shown again", async () => {
  const eye = <MapCameraModal device={device('camera.study', 'camera')} roomLabel={null} onClose={nothing} />;
  await mounted('/stream', () => new Error('no live view'), eye, async (page) => {
    const first = page.images();
    expect(first).toHaveLength(1);
    await page.advance(1_999);
    expect(page.images()).toEqual(first);
    await page.advance(1);
    const second = page.images();
    expect(second).not.toEqual(first);
    await page.show(false);
    await page.advance(60_000);
    expect(page.images()).toEqual(second);
    await page.show(true);
    const third = page.images();
    expect(third).not.toEqual(second);
    await page.advance(1_999);
    expect(page.images()).toEqual(third);
    await page.advance(1);
    expect(page.images()).not.toEqual(third);
    expect(page.reads).toHaveLength(1);
  });
});

function session(polled: boolean) {
  const clock = fakeClock();
  let visible = true, reads = 0;
  const listeners = new Set<() => void>();
  let focus: () => void = nothing;
  const stop = followSession({
    refresh: async () => { reads += 1; },
    polled,
    onFocus: (listener) => { focus = listener; return () => { focus = nothing; }; },
    page: {
      now: clock.now, schedule: clock.schedule, cancel: clock.cancel, visible: () => visible,
      onVisibility: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
  });
  return { clock, stop, reads: () => reads, focus: () => focus(), show: (next: boolean) => { visible = next; for (const listener of [...listeners]) listener(); } };
}

test("the Remembrall's session poll: every 5 s, never while hidden, and one read for a return, however the browser tells it", async () => {
  const s = session(true);
  expect(s.reads()).toBe(1);
  await s.clock.advance(5_000);
  expect(s.reads()).toBe(2);
  s.show(false);
  await s.clock.advance(60_000);
  expect(s.reads()).toBe(2);
  s.show(true);
  s.focus();
  expect(s.reads()).toBe(3);
  s.show(false);
  await s.clock.advance(60_000);
  s.focus();
  s.show(true);
  expect(s.reads()).toBe(4);
  // Another window had the focus; this page stayed on the screen.
  await s.clock.advance(5_000);
  expect(s.reads()).toBe(5);
  s.focus();
  expect(s.reads()).toBe(6);
  s.stop();
  s.focus();
  await s.clock.advance(60_000);
  expect(s.reads()).toBe(6);
});

test('the session elsewhere: read on arrival and on every focus, with no poll', async () => {
  const s = session(false);
  await s.clock.advance(60_000);
  expect(s.reads()).toBe(1);
  s.focus();
  s.focus();
  expect(s.reads()).toBe(3);
  s.stop();
  s.focus();
  expect(s.reads()).toBe(3);
});
