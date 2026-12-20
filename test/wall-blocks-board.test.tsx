/**
 * Blocks on the wall (#116 for #45), at the client's seams: the home board leaves a hidden block
 * unmounted and gives its partner the variant box (Today's rows and Music's chips follow it), the
 * places inside a hidden block go with it, the dock is unchanged; and the setting page offers a
 * switch per block the wall can hide, Tasks and a hidden block's partner locked with their reasons.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CalendarDayView, CalendarEvent, WallMusicRoom, WallMusicState } from '../client/src/api.ts';
import { HomeBoard, wallBoardPlaces, wallHidden } from '../client/src/wall/home/HomeBoard.tsx';
import { houseDay } from '../client/src/wall/home/header.ts';
import { TodayBlock } from '../client/src/wall/home/TodayBlock.tsx';
import { MusicBlock } from '../client/src/wall/home/MusicBlock.tsx';
import { LEFT_COLUMN, RIGHT_COLUMN, RIGHT_GROWN, wallBlockBox } from '../client/src/wall/home/blocks.ts';
import { verseFit } from '../client/src/wall/home/VerseBlock.tsx';
import { VERSE_GROWN_SIZES, VERSE_SIZES } from '../client/src/wall/home/fit.ts';
import { wallPlacesBesideHidden } from '../client/src/wall/home/places.ts';
import type { WallMusic } from '../client/src/wall/home/useWallMusic.ts';
import { BlocksView, toggled } from '../client/src/screens/wall-settings/BlocksSection.tsx';
import { wallSettingsPage } from '../client/src/screens/wall-settings/sections.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import type { ContentBlock } from '../shared/wall-blocks.ts';

const ROOT = join(import.meta.dir, '..');
const NOW = new Date('2026-11-21T20:30:00Z');

function later(i: number): CalendarEvent {
  const start = new Date(Date.parse('2026-11-21T21:00:00Z') + i * 15 * 60_000).toISOString();
  return {
    id: `family:e${i}`, feed: 'family', title: `Made-up event ${i}`, location: null, all_day: false,
    start, end: start, start_date: null, end_date: null, days: ['2026-11-21'], start_label: `${i}:00 PM`, end_label: null,
  };
}
const CALENDAR: CalendarDayView = {
  date: '2026-11-21', events: Array.from({ length: 12 }, (_, i) => later(i)), stale: false,
  feeds: [{ id: 'family', label: 'Family', person: null, state: 'connected', account_email: null, last_synced_at: '2026-11-21T20:25:00Z', last_error: null, stale: false }],
  synced_at: '2026-11-21T20:25:00Z',
  pill: { kind: 'unknown', label: 'Dad', until: null, until_label: null, text: 'Not sure about Dad' },
};

const board = (hidden: string[] | undefined, places: Parameters<typeof HomeBoard>[0]['places'] = []) => renderToStaticMarkup(createElement(HomeBoard, {
  panel: { today: NOW.toISOString(), hidden, blocks: { calendar: CALENDAR } } as never,
  now: NOW, lost: null,
  music: { busy: false, problem: '', onMedia: () => {} },
  onDoor: () => {}, onRing: () => {}, pat: null, places,
}));
const style = (html: string) => /<div class="wall-home" style="([^"]*)"/.exec(html)?.[1] ?? '';
const mounted = (html: string) => [...html.matchAll(/data-wall-block="([^"]+)"/g)].map((m) => m[1]);

describe('the home board with a block hidden', () => {
  test('nothing hidden: every block mounted, as before', () => {
    const html = board(undefined);
    expect(mounted(html)).toEqual(expect.arrayContaining(['today', 'music', 'tasks', 'photo', 'verse']));
    expect(style(html)).toContain('--wall-today-height:400px');
  });

  test('Music hidden: Music is not mounted and Today takes the left column', () => {
    const html = board(['music']);
    expect(mounted(html)).not.toContain('music');
    expect(mounted(html)).toContain('today');
    expect(style(html)).not.toContain('--wall-music-');
    expect(style(html)).toContain(`--wall-today-top:${LEFT_COLUMN.top}px`);
    expect(style(html)).toContain(`--wall-today-height:${LEFT_COLUMN.height}px`);
  });

  test('Today hidden: Today is not mounted, Music takes the left column, the dinner place goes with Today', () => {
    const html = board(['today'], ['dinner', 'note']);
    expect(mounted(html)).not.toContain('today');
    expect(mounted(html)).toContain('music');
    expect(style(html)).toContain(`--wall-music-height:${LEFT_COLUMN.height}px`);
    expect(html).not.toContain('data-place="dinner"');
    expect(html).toContain('data-place="note"');
  });

  test('Verse hidden (#117): Verse is not mounted and the photo takes the right column', () => {
    const html = board(['verse']);
    expect(mounted(html)).not.toContain('verse');
    expect(mounted(html)).toContain('photo');
    expect(style(html)).not.toContain('--wall-verse-');
    expect(style(html)).toContain(`--wall-photo-top:${RIGHT_COLUMN.top}px`);
    expect(style(html)).toContain(`--wall-photo-height:${RIGHT_COLUMN.height}px`);
    expect(style(html)).toContain(`--wall-photo-rotate:${RIGHT_GROWN.photo.rotate}deg`);
  });

  test('Photo hidden (#117): the photo is not mounted and Verse takes the right column, sized for it', () => {
    const html = board(['photo']);
    expect(mounted(html)).not.toContain('photo');
    expect(mounted(html)).toContain('verse');
    expect(style(html)).not.toContain('--wall-photo-');
    expect(style(html)).toContain(`--wall-verse-top:${RIGHT_COLUMN.top}px`);
    expect(style(html)).toContain(`--wall-verse-height:${RIGHT_COLUMN.height}px`);
    expect(html).not.toContain('data-narrow');
  });

  test('Photo hidden with the note on: the note stays pinned and Verse takes its beside-note box, narrow', () => {
    const html = board(['photo'], ['note']);
    expect(html).toContain('data-place="note"');
    expect(style(html)).toContain(`--wall-verse-left:${RIGHT_GROWN.verseBesideNote.left}px`);
    expect(style(html)).toContain(`--wall-verse-width:${RIGHT_GROWN.verseBesideNote.width}px`);
    expect(html).toContain('data-narrow="true"');
  });

  test('one block hidden in each side column: both partners grown, Tasks unchanged', () => {
    const html = board(['music', 'verse']);
    expect(mounted(html)).toEqual(expect.arrayContaining(['today', 'tasks', 'photo']));
    expect(mounted(html)).not.toContain('music');
    expect(mounted(html)).not.toContain('verse');
    expect(style(html)).toContain(`--wall-today-height:${LEFT_COLUMN.height}px`);
    expect(style(html)).toContain(`--wall-photo-height:${RIGHT_COLUMN.height}px`);
    expect(style(html)).toContain(`--wall-tasks-left:${wallBlockBox('tasks').left}px`);
  });

  test('the dock and its doors are the same with a block hidden', () => {
    const dock = (html: string) => html.slice(html.indexOf('<nav class="wall-dock"'));
    expect(dock(board(['music']))).toBe(dock(board(undefined)));
    expect(dock(board(['today']))).toBe(dock(board(undefined)));
    expect(dock(board(['photo']))).toBe(dock(board(undefined)));
    expect(dock(board(['music', 'verse']))).toBe(dock(board(undefined)));
  });

  test('a set the wall cannot draw shows every block rather than a gap', () => {
    expect(wallHidden(['today', 'music'])).toEqual([]);
    expect(wallHidden(['tasks'])).toEqual([]);
    expect(wallHidden(['garage'])).toEqual([]);
    expect(wallHidden(undefined)).toEqual([]);
    expect(wallHidden(['photo', 'verse'])).toEqual([]);
    expect(wallHidden(['music'])).toEqual(['music']);
    expect(wallHidden(['verse', 'today'])).toEqual(['today', 'verse']);
    expect(mounted(board(['today', 'music']))).toEqual(expect.arrayContaining(['today', 'music']));
    expect(mounted(board(['photo', 'verse']))).toEqual(expect.arrayContaining(['photo', 'verse']));
  });

  test('a place goes with the block it sits in and moves nowhere else', () => {
    const all = ['weather', 'timer', 'note', 'dinner', 'countdown', 'koin', 'people'] as const;
    expect(wallPlacesBesideHidden(all, ['today'])).toEqual(['weather', 'timer', 'note', 'countdown', 'koin']);
    expect(wallPlacesBesideHidden(all, ['music'])).toEqual([...all]);
  });

  test('the stage and the board read one answer: a hidden Today takes its dinner with it, a hidden Music does not', () => {
    const panel = (hidden: string[]) => ({ today: NOW.toISOString(), hidden, blocks: { grocery: { needs: 0, dinner: [{ day: houseDay(NOW), dish: 'Soup' }] } } }) as never;
    expect(wallBoardPlaces(['note', 'dinner'], panel([]), NOW)).toEqual(['note', 'dinner']);
    expect(wallBoardPlaces(['note', 'dinner'], panel(['music']), NOW)).toEqual(['note', 'dinner']);
    expect(wallBoardPlaces(['note', 'dinner'], panel(['today']), NOW)).toEqual(['note']);
    // WallPage stamps the stage's data-places from this same answer, not from its own list.
    const page = readFileSync(join(ROOT, 'client/src/wall/WallPage.tsx'), 'utf8');
    expect(page).toContain('const placesOn = wallBoardPlaces(');
  });

  test('a failed read of the set shows the look\'s words, never the server\'s English', () => {
    const source = readFileSync(join(ROOT, 'client/src/screens/wall-settings/BlocksSection.tsx'), 'utf8');
    expect(source).not.toMatch(/error\.message/);
    expect(source).toContain("word('wallSettingsUnreachable')");
  });

  test('the dinner place sits at Today\'s foot, wherever that is', () => {
    const css = readFileSync(join(ROOT, 'client/src/wall/wall-places.css'), 'utf8');
    const rule = css.match(/\.wall-home > \.wall-place\[data-place="dinner"\] \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('top: calc(var(--wall-today-top) + var(--wall-today-height) - 92px)');
  });
});

describe('the grown block uses its height', () => {
  test('a grown Today shows more of the day', () => {
    const rows = (height: number) => (renderToStaticMarkup(createElement(TodayBlock, { calendar: CALENDAR, now: NOW, places: [], height })).match(/data-today-row=/g) ?? []).length;
    expect(rows(LEFT_COLUMN.height)).toBeGreaterThan(rows(wallBlockBox('today').height));
  });

  test('a grown Music shows more hearted lists, in rows of two under the first', () => {
    const KITCHEN = 'media_player.kitchen';
    const room: WallMusicRoom = { id: KITCHEN, name: 'Kitchen', state: 'Idle', playable: true, reason: null, title: '', artist: '', volume: 0.3, members: [], group_names: [] };
    const lists = Array.from({ length: 9 }, (_, i) => ({ id: `spotify:playlist:${String(i).padStart(22, '0')}`, type: 'playlist' as const, title: `List ${i}`, subtitle: 'Family' }));
    const state: WallMusicState = { connected: true, rooms: [room], lists, home: KITCHEN };
    const live: WallMusic = { state, busy: false, problem: '', question: null, run: () => {} } as never;
    const chips = (height: number) => {
      const html = renderToStaticMarkup(createElement(MusicBlock, { map: null, busy: false, problem: '', onMedia: () => {}, music: live, height }));
      return { lists: (html.match(/data-music="list"/g) ?? []).length, rows: (html.match(/class="wall-chips"/g) ?? []).length, more: html.includes('data-music="more"') };
    };
    expect(chips(wallBlockBox('music').height)).toEqual({ lists: 2, rows: 1, more: true });
    expect(chips(LEFT_COLUMN.height)).toEqual({ lists: 9, rows: 5, more: false });
  });
});

describe('a grown Verse fits its box (#117)', () => {
  test('the everyday box keeps the everyday sizes; a grown box starts larger and keeps the 20 px floor', () => {
    expect(verseFit(undefined).sizes).toBe(VERSE_SIZES);
    expect(verseFit(wallBlockBox('verse')).sizes).toBe(VERSE_SIZES);
    expect(verseFit(RIGHT_COLUMN).sizes).toBe(VERSE_GROWN_SIZES);
    expect(verseFit(RIGHT_GROWN.verseBesideNote).sizes).toBe(VERSE_GROWN_SIZES);
    expect(VERSE_GROWN_SIZES[0]).toBeGreaterThan(VERSE_SIZES[0]);
    expect(VERSE_GROWN_SIZES.at(-1)).toBe(20);
    expect([...VERSE_GROWN_SIZES]).toEqual([...VERSE_GROWN_SIZES].sort((a, b) => b - a));
  });

  test('beside the note it is narrow; a changed box is a new fit', () => {
    expect(verseFit(RIGHT_GROWN.verseBesideNote).narrow).toBe(true);
    expect(verseFit(RIGHT_COLUMN).narrow).toBe(false);
    expect(verseFit(RIGHT_COLUMN).key).not.toBe(verseFit(wallBlockBox('verse')).key);
    const css = readFileSync(join(ROOT, 'client/src/wall/wall.css'), 'utf8');
    expect(css).toContain('.wall-verse[data-narrow="true"] .wall-label { flex-wrap: wrap;');
  });

  test('beside the note, Today\'s Bread readers wrap three to a row, each mark whole', () => {
    const css = readFileSync(join(ROOT, 'client/src/wall/wall.css'), 'utf8');
    expect(css).toContain('.wall-verse[data-narrow="true"] .wall-faces { flex-wrap: wrap;');
    expect(css).toContain('.wall-verse[data-narrow="true"] .wall-face { flex: 0 0 calc((100% - 8px) / 3); }');
    // The narrow box less the block's 28 px side padding; three faces and their two 4 px gaps.
    const row = RIGHT_GROWN.verseBesideNote.width - 2 * 28;
    expect((row - 2 * 4) / 3).toBeGreaterThanOrEqual(44);
    // Six readers (the demo house) would not fit one row of 44 px marks.
    expect(6 * 44 + 5 * 4).toBeGreaterThan(row);
  });
});

describe('the setting page', () => {
  const page = (hidden: ContentBlock[] | null, saved: 'saved' | 'failed' | null = null) =>
    renderToStaticMarkup(createElement(BlocksView, { hidden, busy: false, saved, problem: '', onToggle: () => {} }));
  const sw = (html: string, id: string) => html.split(`data-block="${id}"`)[1]!.split('</button>')[0]!;
  const tag = (html: string, id: string) => {
    const at = html.indexOf(`data-block="${id}"`);
    return html.slice(html.lastIndexOf('<button', at), html.indexOf('>', at) + 1);
  };

  test('it opens at /wall-settings/blocks for a viewer who may see the setting', () => {
    expect(wallSettingsPage('/wall-settings/blocks', ['blocks'])).toBe('blocks');
    expect(wallSettingsPage('/wall-settings/blocks', ['coin'])).toBeNull();
  });

  test('all showing: a switch per block the wall can hide, all on, Tasks locked with its reason', () => {
    const html = page([]);
    expect([...html.matchAll(/role="switch"[^>]*data-block="([^"]+)"/g)].map((m) => m[1])).toEqual(['today', 'music', 'tasks', 'photo', 'verse']);
    expect(html).not.toContain('data-block="header"');
    expect(html).not.toContain('data-block="dock"');
    for (const id of ['today', 'music', 'tasks', 'photo', 'verse']) expect(tag(html, id)).toContain('aria-checked="true"');
    for (const id of ['photo', 'verse']) expect(tag(html, id)).not.toContain('aria-disabled');
    expect(tag(html, 'tasks')).toContain('aria-disabled="true"');
    expect(sw(html, 'tasks')).toContain(DEFAULT_SKIN.wallBlocksLockTasks);
    expect(tag(html, 'today')).not.toContain('aria-disabled');
    expect(sw(html, 'today')).toContain(DEFAULT_SKIN.wallBlocksOn);
    expect(html).toContain(DEFAULT_SKIN.wallBlocksLead);
  });

  test('Music hidden: Music is off, Today locked with the column reason, and says it fills its column', () => {
    const html = page(['music']);
    expect(tag(html, 'music')).toContain('aria-checked="false"');
    expect(sw(html, 'music')).toContain(DEFAULT_SKIN.wallBlocksOff);
    expect(tag(html, 'music')).not.toContain('aria-disabled');
    expect(tag(html, 'today')).toContain('aria-disabled="true"');
    expect(sw(html, 'today')).toContain(DEFAULT_SKIN.wallBlocksLockColumn);
  });

  test('Verse hidden: Verse is off, the photo locked with the column reason; the left column stays free', () => {
    const html = page(['verse']);
    expect(tag(html, 'verse')).toContain('aria-checked="false"');
    expect(tag(html, 'verse')).not.toContain('aria-disabled');
    expect(tag(html, 'photo')).toContain('aria-disabled="true"');
    expect(sw(html, 'photo')).toContain(DEFAULT_SKIN.wallBlocksLockColumn);
    for (const id of ['today', 'music']) expect(tag(html, id)).not.toContain('aria-disabled');
  });

  test('one hidden in each column: both partners locked with their reason', () => {
    const html = page(['music', 'photo']);
    for (const id of ['today', 'verse']) {
      expect(tag(html, id)).toContain('aria-disabled="true"');
      expect(sw(html, id)).toContain(DEFAULT_SKIN.wallBlocksLockColumn);
    }
    for (const id of ['music', 'photo']) expect(tag(html, id)).toContain('aria-checked="false"');
  });

  test('each tap sends the whole set, in the page\'s order', () => {
    expect(toggled(['verse'], 'music')).toEqual(['music', 'verse']);
    expect(toggled(['photo', 'today'], 'photo')).toEqual(['today']);
    expect(toggled([], 'music')).toEqual(['music']);
    expect(toggled(['music'], 'music')).toEqual([]);
    expect(toggled([], 'today')).toEqual(['today']);
  });

  test('saving says so, and so does a failed save', () => {
    expect(page([], 'saved')).toContain(DEFAULT_SKIN.wallBlocksSaved);
    expect(page([], 'failed')).toContain(DEFAULT_SKIN.wallBlocksSaveFailed);
    expect(page(null)).toContain(DEFAULT_SKIN.wallReadingBlocks);
  });

  test('the switches are at least 44 px tall, and the whole row is the switch', () => {
    const css = readFileSync(join(ROOT, 'client/src/screens/wall-settings/blocks-section.css'), 'utf8');
    const px = (selector: string, prop: string) => Number(new RegExp(`${selector.replace(/[.]/g, '\\.')} \\{[^}]*${prop}: (\\d+)px`).exec(css)?.[1]);
    expect(px('.ws-blocks-switch', 'min-height')).toBeGreaterThanOrEqual(44);
    expect(px('.ws-blocks-knob', 'height')).toBeGreaterThanOrEqual(44);
  });
});
