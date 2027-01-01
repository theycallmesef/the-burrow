/**
 * Blocks on the wall (#116 for #45), at the client's seams: the home board leaves a hidden block
 * unmounted and gives its partner the variant box (Today's rows and Music's chips follow it), the
 * places inside a hidden block go with it, the dock is unchanged; and the setting page offers a
 * switch per block, one the route would refuse locked with its reason. A whole column hidden (#284, #285) widens the others.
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
import { LEFT_COLUMN, RIGHT_COLUMN, RIGHT_GROWN, COLUMN_HIDDEN, wallBlockBox } from '../client/src/wall/home/blocks.ts';
import { verseFit } from '../client/src/wall/home/VerseBlock.tsx';
import { VERSE_GROWN_SIZES, VERSE_SIZES } from '../client/src/wall/home/fit.ts';
import { wallPlacesBesideHidden, type WallPlaceId } from '../client/src/wall/home/places.ts';
import type { WallMusic } from '../client/src/wall/home/useWallMusic.ts';
import { BlocksView, toggled } from '../client/src/screens/wall-settings/BlocksSection.tsx';
import { wallSettingsPage } from '../client/src/screens/wall-settings/sections.ts';
import { DEFAULT_SKIN } from '../shared/skin.ts';
import { blockLock, checkHidden, type ContentBlock } from '../shared/wall-blocks.ts';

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

  test('Tasks hidden (#284): not mounted, both side columns widen, its places go with it', () => {
    const html = board(['tasks'], ['countdown', 'koin']);
    expect(mounted(html)).not.toContain('tasks');
    expect(mounted(html)).toEqual(expect.arrayContaining(['today', 'music', 'photo', 'verse']));
    expect(style(html)).not.toContain('--wall-tasks-');
    expect(style(html)).toContain(`--wall-today-width:${COLUMN_HIDDEN.middle.wide.left.width}px`);
    expect(style(html)).toContain(`--wall-verse-left:${COLUMN_HIDDEN.middle.wide.right.left}px`);
    expect(html).not.toContain('data-place="countdown"');
    expect(html).not.toContain('data-place="koin"');
  });

  test('Tasks and the Photo hidden: Verse steps around the pinned note, and only there (#284)', () => {
    const html = board(['tasks', 'photo'], ['note']);
    expect(html).toContain('data-place="note"');
    expect(html).toMatch(/data-wall-block="verse"[^>]*data-stepped="true"[^>]*style="--step-left:228px;--step-right:500px;--step-foot:321px"/);
    expect(html).toContain('class="wall-step-shape"');
    for (const other of [board(['tasks', 'photo']), board(['tasks'], ['note']), board(['photo'], ['note'])]) expect(other).not.toContain('data-stepped');
  });

  test('the left column hidden (#285): Tasks and the right column widen, the dinner goes with Today', () => {
    const html = board(['today', 'music'], ['dinner']);
    expect(mounted(html).filter((id) => id !== 'header' && id !== 'dock')).toEqual(['tasks', 'photo', 'verse']);
    expect(style(html)).toContain(`--wall-tasks-width:${COLUMN_HIDDEN.left.wide.middle.width}px`);
    expect(style(html)).toContain(`--wall-photo-left:${COLUMN_HIDDEN.left.wide.right.left}px`);
    expect(html).not.toContain('data-place="dinner"');
  });

  test('the right column hidden (#285): the note stays pinned and Tasks steps around it, its rings still taking taps', () => {
    const html = board(['photo', 'verse'], ['note']);
    expect(mounted(html).filter((id) => id !== 'header' && id !== 'dock')).toEqual(['today', 'music', 'tasks']);
    expect(html).toContain('data-place="note"');
    expect(html).toMatch(/data-wall-block="tasks"[^>]*data-stepped="true"[^>]*style="--step-left:416px;--step-right:688px;--step-foot:321px"/);
    expect(board(['photo', 'verse'])).not.toContain('data-stepped');
    const css = readFileSync(join(ROOT, 'client/src/wall/wall.css'), 'utf8');
    expect(css).toContain('.wall-block[data-stepped] button { pointer-events: auto; }');
    // With no lists its words start below the step, not under the note.
    expect(css).toContain('.wall-tasks[data-stepped] .wall-tasks-none { padding-top: calc(var(--step-foot) - 26px); }');
  });

  test('the dock and its doors are the same with a block hidden', () => {
    const dock = (html: string) => html.slice(html.indexOf('<nav class="wall-dock"'));
    expect(dock(board(['music']))).toBe(dock(board(undefined)));
    expect(dock(board(['today']))).toBe(dock(board(undefined)));
    expect(dock(board(['photo']))).toBe(dock(board(undefined)));
    expect(dock(board(['music', 'verse']))).toBe(dock(board(undefined)));
    expect(dock(board(['tasks']))).toBe(dock(board(undefined)));
    expect(dock(board(['today', 'music']))).toBe(dock(board(undefined)));
  });

  test('a set the wall cannot draw shows every block rather than a gap', () => {
    expect(wallHidden(['today', 'music', 'photo', 'verse'])).toEqual([]);
    expect(wallHidden(['tasks', 'today', 'music'])).toEqual([]);
    expect(wallHidden(['tasks'])).toEqual(['tasks']);
    expect(wallHidden(['garage'])).toEqual([]);
    expect(wallHidden(undefined)).toEqual([]);
    expect(wallHidden(['photo', 'verse'])).toEqual(['photo', 'verse']);
    expect(wallHidden(['music'])).toEqual(['music']);
    expect(wallHidden(['verse', 'today'])).toEqual(['today', 'verse']);
    expect(mounted(board(['today', 'music', 'tasks']))).toEqual(expect.arrayContaining(['today', 'music', 'tasks']));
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
  const page = (hidden: ContentBlock[] | null, failed = false) =>
    renderToStaticMarkup(createElement(BlocksView, { hidden, busy: false, failed, problem: '', onToggle: () => {} }));
  // The switches' card: the preview drawing above it names its blocks too.
  const card = (html: string) => html.slice(html.indexOf('ws-blocks-card'));
  const sw = (html: string, id: string) => card(html).split(`data-block="${id}"`)[1]!.split('</button>')[0]!;
  const tag = (whole: string, id: string) => {
    const html = card(whole);
    const at = html.indexOf(`data-block="${id}"`);
    return html.slice(html.lastIndexOf('<button', at), html.indexOf('>', at) + 1);
  };

  test('it opens at /wall-settings/blocks for a viewer who may see the setting', () => {
    expect(wallSettingsPage('/wall-settings/blocks', ['blocks'])).toBe('blocks');
    expect(wallSettingsPage('/wall-settings/blocks', ['coin'])).toBeNull();
  });

  test('all showing: a switch per block the wall can hide, all on, none locked', () => {
    const html = page([]);
    expect([...html.matchAll(/role="switch"[^>]*data-block="([^"]+)"/g)].map((m) => m[1])).toEqual(['today', 'music', 'tasks', 'photo', 'verse']);
    expect(card(html)).not.toContain('data-block="header"');
    expect(card(html)).not.toContain('data-block="dock"');
    for (const id of ['today', 'music', 'tasks', 'photo', 'verse']) expect(tag(html, id)).toContain('aria-checked="true"');
    for (const id of ['today', 'music', 'tasks', 'photo', 'verse']) expect(tag(html, id)).not.toContain('aria-disabled');
    expect(sw(html, 'today')).toContain(DEFAULT_SKIN.wallBlocksOn);
    expect(html).toContain(DEFAULT_SKIN.wallBlocksLead);
  });

  test('Music hidden: Music is off, and Today may go too (#285)', () => {
    const html = page(['music']);
    expect(tag(html, 'music')).toContain('aria-checked="false"');
    expect(sw(html, 'music')).toContain(DEFAULT_SKIN.wallBlocksOff);
    expect(tag(html, 'music')).not.toContain('aria-disabled');
    for (const id of ['today', 'tasks', 'photo', 'verse']) expect(tag(html, id)).not.toContain('aria-disabled');
    expect(sw(html, 'today')).toContain(DEFAULT_SKIN.wallBlocksGrown);
  });

  test('a side column hidden: Tasks locked with its reason; each block of the other side may go until one has (#285)', () => {
    for (const [column, others] of [[['today', 'music'], ['photo', 'verse']], [['photo', 'verse'], ['today', 'music']]] as ContentBlock[][][]) {
      const html = page(column!);
      for (const id of column!) expect(tag(html, id)).toContain('aria-checked="false"');
      for (const id of [...column!, ...others!]) expect(tag(html, id)).not.toContain('aria-disabled');
      expect(tag(html, 'tasks')).toContain('aria-disabled="true"');
      expect(sw(html, 'tasks')).toContain(DEFAULT_SKIN.wallBlocksLockSecond);
      const [gone, stays] = others!;
      expect(sw(page([...column!, gone!]), stays!)).toContain(DEFAULT_SKIN.wallBlocksLockSecond);
    }
  });

  test('a block that is not set up says why under its switch, with the two ways out; a hidden one does not (#120)', () => {
    const draw = (hidden: ContentBlock[], notSetUp: ContentBlock[]) =>
      renderToStaticMarkup(createElement(BlocksView, { hidden, notSetUp, busy: false, failed: false, problem: '', onToggle: () => {} }));
    const html = draw([], ['verse']);
    expect(sw(html, 'verse')).toContain('No verses yet: hide it, or add verses');
    expect(tag(html, 'verse')).toContain('aria-describedby="ws-blocks-why-verse ws-blocks-hint-verse"');
    for (const id of ['today', 'music', 'tasks', 'photo']) expect(sw(html, id)).not.toContain('ws-blocks-hint');
    // Switched off, before the save answers: the hint is gone at once.
    expect(card(draw(['verse'], ['verse']))).not.toContain('ws-blocks-hint');
  });

  test('Tasks hidden: it is off, the four side blocks may each be hidden, and the widened ones say so (#284)', () => {
    const html = page(['tasks']);
    expect(tag(html, 'tasks')).toContain('aria-checked="false"');
    for (const id of ['today', 'music', 'tasks', 'photo', 'verse']) expect(tag(html, id)).not.toContain('aria-disabled');
    for (const id of ['today', 'music']) expect(sw(html, id)).toContain(DEFAULT_SKIN.wallBlocksGrown);
    // The note is pinned beside the photo, so the right side stays as it is.
    for (const id of ['photo', 'verse']) expect(sw(html, id)).toContain(DEFAULT_SKIN.wallBlocksOn);
  });

  test('a switch that would hide a second column is locked with its reason, and no switch\'s words say "column" (#284)', () => {
    const html = page(['music', 'tasks', 'verse']);
    for (const id of ['today', 'photo']) {
      expect(tag(html, id)).toContain('aria-disabled="true"');
      expect(sw(html, id)).toContain(DEFAULT_SKIN.wallBlocksLockSecond);
    }
    for (const id of ['music', 'tasks', 'verse']) expect(tag(html, id)).not.toContain('aria-disabled');
    for (const [key, words] of Object.entries(DEFAULT_SKIN)) if (/^wall(Blocks|StatusBlocks|Drawing|Where)/.test(key)) expect({ key, column: /column/i.test(words) }).toEqual({ key, column: false });
  });

  test('a switch is locked exactly when the route would refuse the set it makes', () => {
    const ids: ContentBlock[] = ['today', 'music', 'tasks', 'photo', 'verse'];
    const sets = Array.from({ length: 32 }, (_, bits) => ids.filter((_id, i) => bits & (1 << i)));
    const accepted = sets.filter((set) => 'hidden' in checkHidden(set));
    // Nine with no column hidden, nine without Tasks, three without each side column.
    expect(accepted).toHaveLength(24);
    for (const set of accepted) for (const id of ids) {
      expect({ set, id, locked: blockLock(id, set) !== null }).toEqual({ set, id, locked: 'problem' in checkHidden(toggled(set, id)) });
    }
  });

  test('each tap sends the whole set, in the page\'s order', () => {
    expect(toggled(['verse'], 'music')).toEqual(['music', 'verse']);
    expect(toggled(['photo', 'today'], 'photo')).toEqual(['today']);
    expect(toggled([], 'music')).toEqual(['music']);
    expect(toggled(['music'], 'music')).toEqual([]);
    expect(toggled([], 'today')).toEqual(['today']);
  });

  test('a failed save says so; a good one leaves the words to the shell (#137)', () => {
    expect(page([])).not.toContain(DEFAULT_SKIN.wallBlocksSaveFailed);
    expect(page([], true)).toContain(DEFAULT_SKIN.wallBlocksSaveFailed);
    expect(page(null)).toContain(DEFAULT_SKIN.wallReadingBlocks);
  });

  test('the switches are at least 44 px tall, and the whole row is the switch', () => {
    const css = readFileSync(join(ROOT, 'client/src/screens/wall-settings/blocks-section.css'), 'utf8');
    const px = (selector: string, prop: string) => Number(new RegExp(`${selector.replace(/[.]/g, '\\.')} \\{[^}]*${prop}: (\\d+)px`).exec(css)?.[1]);
    expect(px('.ws-blocks-switch', 'min-height')).toBeGreaterThanOrEqual(44);
    expect(px('.ws-blocks-knob', 'height')).toBeGreaterThanOrEqual(44);
  });
});

// #118: the setting page's preview drawing, from the wall's own geometry function, and the hub's greyed drawing.
import { afterEach as afterEachTest, beforeEach as beforeEachTest } from 'bun:test';
import { BlocksSection } from '../client/src/screens/wall-settings/BlocksSection.tsx';
import { BlocksPreview, previewOf } from '../client/src/screens/wall-settings/WallDrawing.tsx';
import { WallSettingsHub } from '../client/src/screens/wall-settings/WallSettings.tsx';
import { wallBlockBoxes } from '../client/src/wall/home/blocks.ts';
import { WALL_PLACES } from '../client/src/wall/home/places.ts';
import { setSkin } from '../client/src/skin.ts';
import type { WallSettingView } from '../shared/wall-settings.ts';
import { STAMP, freshDocument, json, openAs } from './fixtures/smooth-document.ts';
import { installTinyDom, type TinyDom, type TinyElement } from './fixtures/tiny-dom.ts';

describe('the setting page\'s preview', () => {
  const preview = (hidden: ContentBlock[], placesOn: Parameters<typeof previewOf>[1] = []) =>
    renderToStaticMarkup(createElement(BlocksPreview, { hidden, placesOn }));
  const rect = (box: { left: number; top: number; width: number; height: number }) => `x="${box.left}" y="${box.top}" width="${box.width}" height="${box.height}"`;

  test('its boxes are the geometry function\'s for the set, the note on and off', () => {
    for (const hidden of [[], ['music'], ['today']] as ContentBlock[][]) {
      for (const places of [[], ['note']] as ('note')[][]) {
        const boxes = wallBlockBoxes(hidden, places);
        expect(previewOf(hidden, places).blocks.map((b) => [b.id, b.box])).toEqual(Object.entries(boxes));
        const html = preview(hidden, places);
        for (const box of Object.values(boxes)) if (!box!.rotate) expect(html).toContain(rect(box!));
        for (const id of hidden) expect(html).not.toContain(`data-block="${id}"`);
        expect(html.includes('data-place="note"')).toBe(places.length > 0);
      }
    }
  });

  test('a grown block is lit; nothing is lit with every block showing', () => {
    const lit = (html: string) => [...html.matchAll(/data-block="([^"]+)" class="wd-block wd-lit"/g)].map((m) => m[1]);
    expect(lit(preview([]))).toEqual([]);
    expect(lit(preview(['music']))).toEqual(['today']);
    expect(lit(preview(['today']))).toEqual(['music']);
    expect(preview(['music'])).toContain(rect(LEFT_COLUMN));
  });

  test('it is one labelled picture that says the set, with its caption', () => {
    expect(preview([])).toContain('role="img" aria-label="Drawing of the kitchen wall as it will look. All showing."');
    expect(preview(['music'])).toContain('aria-label="Drawing of the kitchen wall as it will look. Music hidden."');
    expect(preview([])).toContain(DEFAULT_SKIN.wallBlocksDrawingCaption);
    setSkin({ wallGroupMusic: 'Tunes', wallBlocksDrawingLabel: 'The wall, to be: {status}.' });
    try { expect(preview(['music'])).toContain('aria-label="The wall, to be: Tunes hidden."'); } finally { setSkin(null); }
  });

  test('the page draws it beside the switches, and each switch is named by its block alone', () => {
    const html = renderToStaticMarkup(createElement(BlocksView, { hidden: ['music'], busy: false, failed: false, problem: '', onToggle: () => {} }));
    expect(html.indexOf('ws-blocks-preview')).toBeLessThan(html.indexOf('ws-blocks-card'));
    expect(html).toContain('Music hidden.');
    for (const [id, name] of [['today', 'Today'], ['music', 'Music'], ['tasks', DEFAULT_SKIN.tasks]]) {
      expect(html).toMatch(new RegExp(`role="switch" class="ws-blocks-switch" data-block="${id}" aria-label="${name}" aria-checked="(true|false)"`));
    }
  });
});

describe('the preview moves with the switches, before the save answers', () => {
  let dom: TinyDom;
  const realFetch = globalThis.fetch;
  let held: Array<{ resolve: (r: Response) => void; reject: (e: unknown) => void }> = [];
  let puts: unknown[] = [];
  beforeEachTest(() => {
    held = []; puts = [];
    dom = installTinyDom({ location: { search: '', pathname: '/wall-settings/blocks', href: 'http://burrow.local/wall-settings/blocks', hash: '' } });
    freshDocument();
    openAs(STAMP.parent);
    globalThis.fetch = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
      if ((init.method ?? 'GET').toUpperCase() === 'GET') return json({ hidden: [], notSetUp: [], status: { key: 'wallStatusBlocksAll', values: {}, tone: 'normal' } });
      puts.push(JSON.parse(String(init.body)));
      return new Promise<Response>((resolve, reject) => { held.push({ resolve, reject }); });
    }) as typeof fetch;
  });
  afterEachTest(() => { globalThis.fetch = realFetch; dom.restore(); freshDocument(); });

  async function mount() {
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');
    const root = createRoot(dom.container as unknown as HTMLElement);
    const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await Bun.sleep(1); });
    await act(async () => { root.render(createElement(BlocksSection, { me: { id: 'p', name: 'Pat', role: 'admin' } as never, go: () => {} })); });
    await settle();
    const props = (el: TinyElement) => Object.entries(el).find(([key]) => key.startsWith('__reactProps$'))![1] as { onClick: () => void };
    const tap = async (id: string) => {
      await act(async () => { props(dom.container.querySelector(`button[data-block="${id}"]`)!).onClick(); });
      await settle();
    };
    const label = () => dom.container.querySelector('svg')!.getAttribute('aria-label');
    const drawn = () => dom.container.querySelectorAll('g[data-block]').map((g) => g.getAttribute('data-block'));
    const checked = (id: string) => dom.container.querySelector(`button[data-block="${id}"]`)!.getAttribute('aria-checked');
    return { tap, label, drawn, checked, settle, done: () => act(async () => { root.unmount(); }) };
  }

  test('a tap hides the block in the preview while the save is on its way, and the answer keeps it', async () => {
    const page = await mount();
    expect(page.drawn()).toContain('music');
    await page.tap('music');
    expect(puts).toEqual([{ hidden: ['music'] }]);
    expect(page.label()).toBe('Drawing of the kitchen wall as it will look. Music hidden.');
    expect(page.drawn()).not.toContain('music');
    expect(page.checked('music')).toBe('false');
    held.shift()!.resolve(json({ hidden: ['music'], notSetUp: [], status: { key: 'wallStatusBlocksOne', values: { a: 'Music' }, tone: 'normal' } }));
    await page.settle();
    expect(page.drawn()).not.toContain('music');
    await page.done();
  });

  test('a save the house refuses puts the switch and the preview back', async () => {
    const page = await mount();
    await page.tap('music');
    expect(page.drawn()).not.toContain('music');
    held.shift()!.resolve(json({ message: 'The house is busy.' }, 500));
    await page.settle();
    expect(page.drawn()).toContain('music');
    expect(page.checked('music')).toBe('true');
    expect(page.label()).toBe('Drawing of the kitchen wall as it will look. All showing.');
    expect(dom.container.textContent).toContain(DEFAULT_SKIN.wallBlocksSaveFailed);
    await page.done();
  });
});

describe('the hub with a block hidden', () => {
  const status = (key: WallSettingView['status']['key'], values: Record<string, string | number> = {}, tone: 'normal' | 'warning' = 'normal') => ({ key, values, tone });
  const SETTINGS: WallSettingView[] = [
    { id: 'faces', label: 'wallLabelFaces', icon: 'faces', block: 'today', place: 'people', status: status('wallStatusNotOnWall', { block: 'Today' }, 'warning') },
    { id: 'dinner', label: 'wallLabelDinner', icon: 'dinner', block: 'today', place: 'dinner', status: status('wallStatusNotOnWall', { block: 'Today' }, 'warning') },
    { id: 'calendar', label: 'wallLabelEvents', icon: 'add-event', block: 'today', status: status('wallStatusEventsReady') },
    { id: 'coin', label: 'coinName', icon: 'coin', block: 'tasks', place: 'koin', status: status('wallStatusAsksNone') },
    { id: 'blocks', label: 'wallLabelBlocks', icon: 'menu', block: 'wall', status: status('wallStatusBlocksOne', { a: 'Today' }) },
  ];
  const hub = (hidden: ContentBlock[]) => renderToStaticMarkup(createElement(WallSettingsHub, { settings: SETTINGS, hidden, keeper: false, go: () => {} }));
  const classOf = (html: string, attr: string) => new RegExp(`${attr} class="([^"]+)"`).exec(html)?.[1] ?? '';

  test('the drawing keeps the full wall and greys a hidden block and its places where they sit', () => {
    const html = hub(['today']);
    expect(classOf(html, 'data-block="today"')).toBe('wd-block wd-hidden');
    expect(classOf(html, 'data-place="dinner"')).toBe('wd-place wd-hidden');
    expect(classOf(html, 'data-block="tasks"')).toBe('wd-block wd-lit');
    expect(html).toContain(`x="${WALL_PLACES.dinner.left}" y="${WALL_PLACES.dinner.top}"`);
    expect(html).toContain('>Today · hidden</text>');
    expect(html).toContain('aria-label="Drawing of the kitchen wall. Lit: Today, Tasks, Dinner, Whole wall. Today hidden."');
    expect(html).toContain(DEFAULT_SKIN.wallDrawingHidden);
  });

  test('Tasks hidden (#284): the others are drawn as they widen, Tasks an outline over them that still jumps to its rows', () => {
    const html = hub(['tasks']);
    // The note is pinned on the wall, though none of these settings is the note's.
    const { today } = wallBlockBoxes(['tasks'], ['note']);
    expect(html).toContain(`x="${today!.left}" y="${today!.top}" width="${today!.width}" height="${today!.height}"`);
    expect(classOf(html, 'data-block="tasks"')).toBe('wd-block wd-hidden wd-over');
    expect(html.indexOf('data-block="tasks"')).toBeGreaterThan(html.indexOf('data-block="today"'));
    expect(html).toContain('data-jump="tasks"');
    // The dinner runs the widened Today's width.
    expect(html).toContain(`x="76" y="460" width="${today!.width - 64}"`);
    expect(html).toContain('Tasks hidden.');
  });

  test('Music hidden: Music greyed, nothing else', () => {
    const html = hub(['music']);
    expect(classOf(html, 'data-block="music"')).toBe('wd-block wd-hidden');
    expect(classOf(html, 'data-block="today"')).toBe('wd-block wd-lit');
    expect(classOf(html, 'data-place="dinner"')).toBe('wd-place wd-lit');
  });

  test('nothing hidden: no grey, no hidden words', () => {
    const html = hub([]);
    expect(html).not.toContain('wd-hidden');
    expect(html).not.toContain(DEFAULT_SKIN.wallDrawingHidden);
  });

  test('a hidden block still jumps to its rows; there is no switch on the hub', () => {
    const html = hub(['today']);
    expect(html).toContain('data-jump="today"');
    expect(html).not.toContain('role="switch"');
  });

  test('its group heading says it is hidden, and its settings warn in place of their own status but still link to their pages', () => {
    const html = hub(['today']);
    const today = html.split('data-wall-group="today"')[1]!.split('</section>')[0]!;
    expect(today).toContain('<small>Today hidden</small>');
    expect(today).toContain('home-m home-m-warn">Not on the wall · Today is hidden');
    expect(today).toContain('href="/wall-settings/dinner"');
    expect(html).toContain('class="wall-settings-group wall-settings-group-off" data-wall-group="today"');
    expect(html).toMatch(/class="wall-settings-group" data-wall-group="tasks"/);
    expect(hub([]).split('data-wall-group="today"')[1]!.split('</section>')[0]).toContain(`<small>${DEFAULT_SKIN.wallWhereToday}</small>`);
  });
});

// The drawing greys a place exactly when the board leaves it out (the board's own `wallPlacesBesideHidden`);
// the route's "Not on the wall" rule is `hiddenHome`. They differ only for the note with Photo hidden, which #117 settles.
import { hiddenHome } from '../shared/wall-blocks.ts';
import { drawingOf } from '../client/src/screens/wall-settings/WallDrawing.tsx';

describe('a setting in a hidden block', () => {
  test('hiddenHome: a setting with a place answers its hidden block; one with no place, or a block on show, answers null', () => {
    expect(hiddenHome({ block: 'today', place: 'dinner' }, ['today'])).toBe('today');
    expect(hiddenHome({ block: 'today' }, ['today'])).toBeNull();
    expect(hiddenHome({ block: 'tasks', place: 'koin' }, ['today'])).toBeNull();
    expect(hiddenHome({ block: 'tasks', place: 'countdown' }, ['tasks'])).toBe('tasks');
    expect(hiddenHome({ block: 'photo', place: 'note' }, ['music'])).toBeNull();
  });

  test('the drawing has the wall\'s own boxes for a keeper who may not see the note\'s setting (#284)', () => {
    const coinOnly: WallSettingView[] = [{ id: 'coin', label: 'coinName', icon: 'coin', block: 'tasks', place: 'koin', status: { key: 'wallStatusAsksNone', values: {}, tone: 'normal' } }];
    for (const hidden of [['tasks'], ['tasks', 'photo'], ['today', 'music'], ['photo', 'verse']] as ContentBlock[][]) for (const places of [['note'], []] as WallPlaceId[][]) {
      const shown = drawingOf(coinOnly, hidden, places).blocks.filter((block) => !block.hidden);
      expect(Object.fromEntries(shown.map(({ id, box }) => [id, box]))).toEqual(wallBlockBoxes(hidden, places));
    }
    expect(drawingOf(coinOnly, ['tasks', 'photo']).blocks.find(({ id }) => id === 'verse')!.box.step).toBeDefined();
    expect(drawingOf(coinOnly, ['tasks']).places).toEqual([]);
  });

  test('the drawing greys the places the board leaves out, and only those', () => {
    const settings: WallSettingView[] = (['dinner', 'people', 'koin', 'note'] as const).map((place) => (
      { id: place, label: 'wallLabelDinner', icon: 'dinner', block: place === 'note' ? 'photo' : WALL_PLACES[place].in, place, status: { key: 'wallStatusAsksNone', values: {}, tone: 'normal' } }
    ));
    const all = settings.map((setting) => setting.place as WallPlaceId);
    for (const hidden of [[], ['today'], ['music'], ['photo'], ['today', 'music']] as ContentBlock[][]) {
      // The drawing draws the places with a fixed box (the note, the dinner); each greys as the board drops it.
      const places = drawingOf(settings, hidden).places;
      const shown = wallPlacesBesideHidden(all, hidden);
      expect(places.filter((p) => p.hidden).map((p) => p.id)).toEqual(places.map((p) => p.id).filter((id) => !shown.includes(id as WallPlaceId)));
    }
    expect(drawingOf(settings, ['today']).places.map((p) => [p.id, p.hidden])).toEqual([['dinner', true], ['note', false]]);
    // The note is declared in Photo but pinned on the stage: the board keeps it, so the drawing does too (#117 settles its status).
    expect(drawingOf(settings, ['photo']).places.map((p) => [p.id, p.hidden])).toEqual([['dinner', false], ['note', false]]);
  });
});

describe('the preview names a grown block in words, not colour alone', () => {
  test('Music hidden: Today is drawn "Today · grown"; nothing says grown with every block showing', () => {
    expect(renderToStaticMarkup(createElement(BlocksPreview, { hidden: ['music'], placesOn: [] }))).toContain('>Today · grown</text>');
    expect(renderToStaticMarkup(createElement(BlocksPreview, { hidden: [], placesOn: [] }))).not.toContain('grown');
  });
});
