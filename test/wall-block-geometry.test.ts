/**
 * The home board's block boxes from one source (#114): every box inside the
 * 1920 by 1080 stage, no two blocks over each other, the note clear of the
 * photo, and the budgets sized from the boxes equal to the numbers the wall has
 * always had. wall.css holds no box number of its own.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LEFT_COLUMN, RIGHT_COLUMN, WALL_BLOCK_IDS, WALL_BLOCK_PAD_PX, WALL_LABEL_PX, wallBlockBoxes, wallBlockStyle, type WallBlockId, type WallBox } from '../client/src/wall/home/blocks.ts';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import { TODAY_BUDGET_WITH_DINNER, WALL_PLACES } from '../client/src/wall/home/places.ts';
import { TODAY_BUDGET, todayBudget } from '../client/src/wall/home/today.ts';
import { MUSIC_CHIP_ROW_PX, MUSIC_PLAYING_PX, WALL_MUSIC_CHIPS, wallMusicChipCount } from '../client/src/wall/home/music-live.ts';
import { WALL_H, WALL_W } from '../client/src/wall/contract.ts';
import type { WallPlaceId } from '../client/src/wall/home/places.ts';
import { checkHidden } from '../shared/wall-blocks.ts';

const ROOT = join(import.meta.dir, '..');

/** The axis-aligned box a tilted box covers. */
function covers(box: WallBox): { left: number; top: number; right: number; bottom: number } {
  const turn = ((box.rotate ?? 0) * Math.PI) / 180;
  const halfW = (box.width * Math.abs(Math.cos(turn)) + box.height * Math.abs(Math.sin(turn))) / 2;
  const halfH = (box.width * Math.abs(Math.sin(turn)) + box.height * Math.abs(Math.cos(turn))) / 2;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return { left: x - halfW, top: y - halfH, right: x + halfW, bottom: y + halfH };
}

function overlap(a: WallBox, b: WallBox): boolean {
  const p = covers(a);
  const q = covers(b);
  return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
}

const NOTE = WALL_PLACES.note as WallBox;
const CASES: readonly (readonly WallPlaceId[])[] = [[], ['note'], ['weather', 'timer', 'note', 'dinner', 'countdown', 'koin', 'people']];

describe('the block geometry', () => {
  test('every block has a box, and a hidden block has none', () => {
    expect(Object.keys(wallBlockBoxes())).toEqual([...WALL_BLOCK_IDS]);
    expect(Object.keys(wallBlockBoxes(['music']))).toEqual(WALL_BLOCK_IDS.filter((id) => id !== 'music'));
  });

  test('every box is inside the 1920 by 1080 stage', () => {
    for (const places of CASES) {
      for (const [id, box] of Object.entries(wallBlockBoxes([], places))) {
        const c = covers(box!);
        expect({ id, places, inside: c.left >= 0 && c.top >= 0 && c.right <= WALL_W && c.bottom <= WALL_H }).toEqual({ id, places, inside: true });
      }
    }
  });

  test('no two blocks are over each other', () => {
    for (const places of CASES) {
      const boxes = Object.entries(wallBlockBoxes([], places)) as [WallBlockId, WallBox][];
      for (const [i, [a, boxA]] of boxes.entries()) {
        for (const [b, boxB] of boxes.slice(i + 1)) expect({ a, b, places, overlap: overlap(boxA, boxB) }).toEqual({ a, b, places, overlap: false });
      }
    }
  });

  test('the note is clear of the photo, and of every block, when it is on', () => {
    const boxes = wallBlockBoxes([], ['note']);
    for (const [id, box] of Object.entries(boxes)) expect({ id, overlap: overlap(NOTE, box!) }).toEqual({ id, overlap: false });
    // With the note on, the photo narrows to make room; without it, the photo would sit under the note.
    expect(overlap(NOTE, wallBlockBoxes().photo!)).toBe(true);
  });

  test('no visible change: the boxes are the ones the wall has always drawn', () => {
    expect(wallBlockBoxes()).toEqual({
      header: { left: 44, top: 26, width: 1832, height: 104 },
      today: { left: 44, top: 152, width: 700, height: 400 },
      music: { left: 44, top: 580, width: 700, height: 260 },
      tasks: { left: 772, top: 152, width: 540, height: 688 },
      photo: { left: 1340, top: 152, width: 536, height: 380, rotate: 1.1 },
      verse: { left: 1340, top: 560, width: 536, height: 280 },
      dock: { left: 44, top: 868, width: 1832, height: 172 },
    });
    expect(wallBlockBoxes([], ['note']).photo).toEqual({ left: 1584, top: 156, width: 292, height: 376, rotate: 1.6 });
  });

  test('the budgets come from the boxes and equal the wall\'s numbers', () => {
    expect(TODAY_BUDGET).toBe(322);
    expect(TODAY_BUDGET_WITH_DINNER).toBe(256);
    expect(WALL_MUSIC_CHIPS).toBe(2);
    // A taller box gets more room without a new constant; a shorter Music box no chips at all.
    expect(todayBudget(500)).toBe(TODAY_BUDGET + 100);
    expect(wallMusicChipCount(200)).toBe(0);
  });

  test('the board sets each box as custom properties, and wall.css reads them with no box number of its own', () => {
    const style = wallBlockStyle(wallBlockBoxes([], ['note'])) as Record<string, string>;
    expect(style['--wall-photo-left']).toBe('1584px');
    expect(style['--wall-photo-rotate']).toBe('1.6deg');
    expect(style['--wall-today-height']).toBe('400px');
    expect(renderToStaticMarkup(createElement('div', { style }))).toContain('--wall-dock-top:868px');

    const css = readFileSync(join(ROOT, 'client/src/wall/wall.css'), 'utf8') + readFileSync(join(ROOT, 'client/src/wall/wall-places.css'), 'utf8');
    for (const id of WALL_BLOCK_IDS) {
      const rule = css.match(new RegExp(`\\.wall-${id} \\{[^}]*\\}`))?.[0] ?? '';
      for (const side of ['left', 'top', 'width', 'height']) expect(rule).toContain(`${side}: var(--wall-${id}-${side})`);
    }
    // No block rule positions or sizes its box with a number of its own.
    for (const id of WALL_BLOCK_IDS) {
      const rule = css.match(new RegExp(`\\.wall-${id} \\{[^}]*\\}`))?.[0] ?? '';
      expect({ id, numbered: /(?:^|[\s;{])(?:left|top|right|bottom|width|height):\s*-?\d|rotate\(\s*-?\d/.test(rule) }).toEqual({ id, numbered: false });
    }
    expect(css).not.toContain('1584px');
  });

  test('the board sets the boxes on .wall-home for the places shown: the note narrows the photo', () => {
    const board = (places: WallPlaceId[]) => renderToStaticMarkup(createElement(HomeBoard, {
      panel: null, now: new Date('2026-11-22T17:00:00Z'), lost: null,
      music: { busy: false, problem: '', onMedia: () => {} },
      onDoor: () => {}, onRing: () => {}, pat: null, places,
    }));
    const home = (html: string) => /<div class="wall-home" style="([^"]*)"/.exec(html)?.[1] ?? '';
    const without = home(board([]));
    const withNote = home(board(['note']));
    for (const id of WALL_BLOCK_IDS) for (const side of ['left', 'top', 'width', 'height']) expect(without).toContain(`--wall-${id}-${side}:`);
    expect(without).toContain('--wall-photo-left:1340px');
    expect(without).toContain('--wall-photo-rotate:1.1deg');
    expect(withNote).toContain('--wall-photo-left:1584px');
    expect(withNote).toContain('--wall-photo-rotate:1.6deg');
  });

  test('the sizes the budgets subtract are wall.css\'s', () => {
    const css = readFileSync(join(ROOT, 'client/src/wall/wall.css'), 'utf8');
    const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';
    const prop = (body: string, name: string) => new RegExp(`(?:^|[\\s;])${name}:\\s*([^;]+);`).exec(body)?.[1]?.trim() ?? '';
    expect(parseFloat(prop(rule('.wall-block'), 'padding'))).toBe(WALL_BLOCK_PAD_PX);
    const [, size, lineHeight] = /(\d+)px\/([\d.]+)/.exec(prop(rule('.wall-label'), 'font'))!;
    expect(Math.round(Number(size) * Number(lineHeight))).toBe(WALL_LABEL_PX);
    expect(parseFloat(prop(rule('.wall-disc'), 'height'))).toBe(MUSIC_PLAYING_PX);
    expect(parseFloat(prop(rule('.wall-chip'), 'height')) + parseFloat(prop(rule('.wall-chips'), 'margin-top'))).toBe(MUSIC_CHIP_ROW_PX);
  });
});

// Blocks on the wall (#116 for #45): the left column's two variants. A hidden block has no box and its
// column partner takes the whole column; every other block keeps its box.
describe('the left column with a block hidden', () => {
  const VARIANTS: readonly { hidden: WallBlockId; grown: WallBlockId }[] = [{ hidden: 'music', grown: 'today' }, { hidden: 'today', grown: 'music' }];

  test('the column is Today\'s top to Music\'s foot, the gap between included', () => {
    const base = wallBlockBoxes();
    expect(LEFT_COLUMN).toEqual({ left: base.today!.left, top: base.today!.top, width: base.today!.width, height: base.music!.top + base.music!.height - base.today!.top });
  });

  for (const { hidden, grown } of VARIANTS) {
    for (const places of CASES) {
      const label = `${hidden} hidden, places [${places.join(' ')}]`;
      test(`${label}: no box for it, the grown ${grown} is the column, the rest unchanged`, () => {
        const boxes = wallBlockBoxes([hidden], places);
        expect(boxes[hidden]).toBeUndefined();
        expect(boxes[grown]).toEqual({ ...LEFT_COLUMN });
        const full = wallBlockBoxes([], places);
        for (const id of WALL_BLOCK_IDS.filter((b) => b !== hidden && b !== grown)) expect(boxes[id]).toEqual(full[id]);
      });

      test(`${label}: every box inside the stage, none over another, the note clear`, () => {
        const boxes = Object.entries(wallBlockBoxes([hidden], places)) as [WallBlockId, WallBox][];
        for (const [id, box] of boxes) {
          const c = covers(box);
          expect({ id, inside: c.left >= 0 && c.top >= 0 && c.right <= WALL_W && c.bottom <= WALL_H }).toEqual({ id, inside: true });
          if (places.includes('note')) expect({ id, note: overlap(NOTE, box) }).toEqual({ id, note: false });
        }
        for (const [i, [a, boxA]] of boxes.entries()) {
          for (const [b, boxB] of boxes.slice(i + 1)) expect({ a, b, overlap: overlap(boxA, boxB) }).toEqual({ a, b, overlap: false });
        }
      });
    }
  }

  test('Today\'s budget and Music\'s chips follow the grown box', () => {
    const today = wallBlockBoxes(['music']).today!.height;
    expect(todayBudget(today)).toBe(TODAY_BUDGET + (LEFT_COLUMN.height - 400));
    expect(todayBudget(today) - WALL_PLACES.dinner.height).toBe(TODAY_BUDGET_WITH_DINNER + (LEFT_COLUMN.height - 400));
    const music = wallBlockBoxes(['today']).music!.height;
    expect(wallMusicChipCount(music)).toBeGreaterThan(WALL_MUSIC_CHIPS);
    // Every chip row fits under the now-playing row.
    expect(MUSIC_PLAYING_PX + (wallMusicChipCount(music) / 2) * MUSIC_CHIP_ROW_PX).toBeLessThanOrEqual(music - 2 * WALL_BLOCK_PAD_PX - WALL_LABEL_PX);
  });
});

// Blocks on the wall (#117 for #45): the right column, and every hidden set the wall can draw. The
// photo or the verse grows into the right column; beside the pinned note each narrows, the note clear.
describe('every hidden set the wall can draw, with the note on and off', () => {
  const SETS: readonly (readonly WallBlockId[])[] = [
    [], ['music'], ['today'], ['verse'], ['photo'],
    ['music', 'verse'], ['music', 'photo'], ['today', 'verse'], ['today', 'photo'],
  ];
  const GROWS: Partial<Record<WallBlockId, WallBlockId>> = { music: 'today', today: 'music', verse: 'photo', photo: 'verse' };

  test('every set is one the route takes', () => {
    for (const hidden of SETS) expect(checkHidden(hidden) as unknown).toEqual({ hidden: [...hidden] });
  });

  test('the right column is the photo\'s top to the verse\'s foot, the gap between included', () => {
    const base = wallBlockBoxes();
    expect(RIGHT_COLUMN).toEqual({ left: base.verse!.left, top: base.photo!.top, width: base.verse!.width, height: base.verse!.top + base.verse!.height - base.photo!.top });
    expect(RIGHT_COLUMN).toEqual({ left: 1340, top: 152, width: 536, height: 688 });
  });

  test('the grown boxes are the approved mockup\'s', () => {
    expect(wallBlockBoxes(['verse']).photo).toEqual({ left: 1340, top: 152, width: 536, height: 688, rotate: 0.8 });
    expect(wallBlockBoxes(['verse'], ['note']).photo).toEqual({ left: 1584, top: 156, width: 292, height: 684, rotate: 0.8 });
    expect(wallBlockBoxes(['photo']).verse).toEqual({ left: 1340, top: 152, width: 536, height: 688 });
    expect(wallBlockBoxes(['photo'], ['note']).verse).toEqual({ left: 1584, top: 152, width: 292, height: 688 });
  });

  for (const hidden of SETS) {
    for (const places of CASES) {
      const label = `hidden [${hidden.join(' ')}], places [${places.join(' ')}]`;
      test(`${label}: inside the stage, none over another, the note clear, grown = column`, () => {
        const boxes = wallBlockBoxes(hidden, places);
        for (const id of hidden) expect(boxes[id]).toBeUndefined();
        const entries = Object.entries(boxes) as [WallBlockId, WallBox][];
        for (const [id, box] of entries) {
          const c = covers(box);
          expect({ id, inside: c.left >= 0 && c.top >= 0 && c.right <= WALL_W && c.bottom <= WALL_H }).toEqual({ id, inside: true });
          if (places.includes('note')) expect({ id, note: overlap(NOTE, box) }).toEqual({ id, note: false });
        }
        for (const [i, [a, boxA]] of entries.entries()) {
          for (const [b, boxB] of entries.slice(i + 1)) expect({ a, b, overlap: overlap(boxA, boxB) }).toEqual({ a, b, overlap: false });
        }
        const note = places.includes('note');
        for (const id of hidden) {
          const grown = GROWS[id]!;
          const box = boxes[grown]!;
          if (grown === 'today' || grown === 'music') expect(box).toEqual({ ...LEFT_COLUMN });
          // The right column's grown block fills the column's height; beside the note it keeps the note's side clear.
          else if (note) expect(box.top + box.height).toBe(RIGHT_COLUMN.top + RIGHT_COLUMN.height);
          else expect({ left: box.left, top: box.top, width: box.width, height: box.height }).toEqual({ ...RIGHT_COLUMN });
        }
        // A block whose partner is not hidden keeps the box it has with nothing hidden.
        const full = wallBlockBoxes([], places);
        for (const id of WALL_BLOCK_IDS.filter((b) => !hidden.includes(b) && !hidden.some((h) => GROWS[h] === b))) expect(boxes[id]).toEqual(full[id]);
      });
    }
  }

  test('the note clears Verse wherever it grows', () => {
    expect(overlap(NOTE, wallBlockBoxes(['photo'], ['note']).verse!)).toBe(false);
    // Without its beside-note box, the grown Verse would sit under the note.
    expect(overlap(NOTE, wallBlockBoxes(['photo']).verse!)).toBe(true);
  });
});

// A whole column hidden (Tasks #284, a side column #285, for #119): the columns left widen to fill the row, to the
// approved mockup (design/mockups/wall-blocks.html, #283), and each side column left keeps its own one-block choice.
describe('every hidden set with a whole column in it, with the note on and off', () => {
  const LEFT: readonly WallBlockId[][] = [[], ['music'], ['today']], RIGHT: readonly WallBlockId[][] = [[], ['verse'], ['photo']];
  /** Each set's column, and the blocks hidden beside it. */
  const SETS: readonly { column: WallBlockId[]; side: WallBlockId[] }[] = [
    ...LEFT.flatMap((left) => RIGHT.map((right) => ({ column: ['tasks'] as WallBlockId[], side: [...left, ...right] }))),
    ...RIGHT.map((side) => ({ column: ['today', 'music'] as WallBlockId[], side })),
    ...LEFT.map((side) => ({ column: ['photo', 'verse'] as WallBlockId[], side })),
  ];

  /** The rectangles a box paints: itself, or a stepped one's two arms and the band under the step. */
  function pieces(box: WallBox): WallBox[] {
    if (!box.step) return [box];
    const { step } = box, foot = step.top + step.height, right = step.left + step.width;
    return [
      { left: box.left, top: box.top, width: step.left - box.left, height: box.height },
      { left: right, top: box.top, width: box.left + box.width - right, height: box.height },
      { left: step.left, top: foot, width: step.width, height: box.top + box.height - foot },
    ];
  }
  const over = (a: WallBox, b: WallBox) => pieces(a).some((x) => pieces(b).some((y) => overlap(x, y)));

  test('the boxes are the approved mockup\'s', () => {
    expect(wallBlockBoxes(['tasks'])).toMatchObject({
      today: { left: 44, top: 152, width: 1020, height: 400 }, music: { left: 44, top: 580, width: 1020, height: 260 },
      photo: { left: 1092, top: 152, width: 784, height: 380, rotate: 0.8 }, verse: { left: 1092, top: 560, width: 784, height: 280 },
    });
    // Beside the note a photo has no room to widen: the left column takes all of Tasks' width.
    const beside = wallBlockBoxes(['tasks'], ['note']);
    expect(beside.today).toEqual({ left: 44, top: 152, width: 1268, height: 400 });
    for (const id of ['photo', 'verse'] as const) expect(beside[id]).toEqual(wallBlockBoxes([], ['note'])[id]!);
    expect(wallBlockBoxes(['tasks', 'photo'], ['note'])).toMatchObject({
      today: { left: 44, width: 1020 }, verse: { left: 1092, top: 152, width: 784, height: 688, step: { left: 1320, top: 152, width: 272, height: 321 } },
    });
    expect(wallBlockBoxes(['tasks', 'photo']).verse).toEqual({ left: 1092, top: 152, width: 784, height: 688 });
  });

  test('the left column hidden: the approved mockup\'s boxes (#285)', () => {
    expect(wallBlockBoxes(['today', 'music'])).toMatchObject({
      tasks: { left: 44, top: 152, width: 902, height: 688 },
      photo: { left: 974, top: 152, width: 902, height: 380, rotate: 0.8 }, verse: { left: 974, top: 560, width: 902, height: 280 },
    });
    // Beside the note a photo has no room to widen: Tasks takes all the freed width.
    const beside = wallBlockBoxes(['today', 'music'], ['note']);
    expect(beside.tasks).toEqual({ left: 44, top: 152, width: 1268, height: 688 });
    for (const id of ['photo', 'verse'] as const) expect(beside[id]).toEqual(wallBlockBoxes([], ['note'])[id]!);
    expect(wallBlockBoxes(['today', 'music', 'photo'], ['note'])).toMatchObject({
      tasks: { left: 44, width: 902 }, verse: { left: 974, top: 152, width: 902, height: 688, step: { left: 1320, top: 152, width: 272, height: 321 } },
    });
  });

  test('the right column hidden: the approved mockup\'s boxes, Tasks stepped around the note (#285)', () => {
    const left = { today: { left: 44, top: 152, width: 832, height: 400 }, music: { left: 44, top: 580, width: 832, height: 260 } };
    const tasks = { left: 904, top: 152, width: 972, height: 688 };
    expect(wallBlockBoxes(['photo', 'verse'])).toMatchObject({ ...left, tasks });
    expect(wallBlockBoxes(['photo', 'verse']).tasks!.step).toBeUndefined();
    expect(wallBlockBoxes(['photo', 'verse'], ['note'])).toMatchObject({ ...left, tasks: { ...tasks, step: { left: 1320, top: 152, width: 272, height: 321 } } });
  });

  for (const { column, side } of SETS) {
    for (const places of CASES) {
      const hidden: WallBlockId[] = [...column, ...side], note = places.includes('note');
      test(`hidden [${hidden.join(' ')}], places [${places.join(' ')}]: on the stage, nothing over anything, the row filled, heights kept`, () => {
        expect('hidden' in checkHidden(hidden)).toBe(true);
        const boxes = wallBlockBoxes(hidden, places);
        const entries = Object.entries(boxes) as [WallBlockId, WallBox][];
        expect(entries.map(([id]) => id)).toEqual(WALL_BLOCK_IDS.filter((id) => !hidden.includes(id)));
        for (const [i, [id, box]] of entries.entries()) {
          const c = covers(box);
          expect({ id, inside: c.left >= 0 && c.top >= 0 && c.right <= WALL_W && c.bottom <= WALL_H }).toEqual({ id, inside: true });
          if (note) expect({ id, note: over(NOTE, box) }).toEqual({ id, note: false });
          for (const [other, box2] of entries.slice(i + 1)) expect({ id, other, over: over(box, box2) }).toEqual({ id, other, over: false });
        }
        // Edge to edge as the header is, no gap wider than the blocks' own; the pinned note counts as its column.
        const across = entries.filter(([id]) => id !== 'header' && id !== 'dock').map(([, { left, width }]) => [left, left + width] as const);
        if (note) across.push([NOTE.left, NOTE.left + NOTE.width]);
        const { left, width } = boxes.header!;
        let reach = left;
        for (const [from, to] of across.sort((a, b) => a[0] - b[0])) {
          expect(from - reach).toBeLessThanOrEqual(30);
          reach = Math.max(reach, to);
        }
        expect([Math.min(...across.map(([from]) => from)), reach]).toEqual([left, left + width]);
        // Only widths change: each block is as tall, and starts as high, as with the column showing.
        const shown = wallBlockBoxes(side, places);
        for (const [id, box] of entries) expect({ id, top: box.top, height: box.height }).toEqual({ id, top: shown[id]!.top, height: shown[id]!.height });
      });
    }
  }
});
