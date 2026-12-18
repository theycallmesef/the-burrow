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
import { WALL_BLOCK_IDS, wallBlockBoxes, wallBlockStyle, type WallBlockId, type WallBox } from '../client/src/wall/home/blocks.ts';
import { TODAY_BUDGET_WITH_DINNER, WALL_PLACES } from '../client/src/wall/home/places.ts';
import { TODAY_BUDGET, todayBudget } from '../client/src/wall/home/today.ts';
import { WALL_MUSIC_CHIPS, wallMusicChipCount } from '../client/src/wall/home/music-live.ts';
import { WALL_H, WALL_W } from '../client/src/wall/contract.ts';
import type { WallPlaceId } from '../client/src/wall/home/places.ts';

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
    expect(css).not.toMatch(/\.wall-photo \{[^}]*left: \d/);
    expect(css).not.toContain('1584px');
  });
});
