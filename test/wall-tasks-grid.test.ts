/**
 * How Tasks lays its rings out in each box it may have (#285, tasks-grid.ts): the everyday box keeps the everyday
 * rule, a widened one holds every list up to the twelve the wall takes, and none goes under the pinned note.
 */
import { describe, expect, test } from 'bun:test';
import { wallBlockBoxes, type WallBox } from '../client/src/wall/home/blocks.ts';
import { tasksLayout } from '../client/src/wall/home/tasks-grid.ts';

const COUNTS = Array.from({ length: 12 }, (_, i) => i + 1);
const WIDE: Record<string, WallBox> = {
  'left hidden': wallBlockBoxes(['today', 'music']).tasks!,
  'left hidden, beside the photo and the note': wallBlockBoxes(['today', 'music'], ['note']).tasks!,
  'right hidden': wallBlockBoxes(['photo', 'verse']).tasks!,
  'right hidden, around the note': wallBlockBoxes(['photo', 'verse'], ['note']).tasks!,
};

describe('the Tasks rings', () => {
  test('the everyday box: rows of three, balances up to two rows, no grid of its own', () => {
    for (const count of [0, ...COUNTS]) {
      const rows = Math.max(1, Math.ceil(count / 3));
      expect(tasksLayout(count, undefined, true)).toEqual({ rows, koin: rows <= 2, grid: null });
    }
    expect(tasksLayout(4).koin).toBe(false);
  });

  for (const [name, box] of Object.entries(WIDE)) {
    for (const earns of [true, false]) {
      test(`${name}, ${earns ? 'with' : 'without'} balances: every list has a cell of its own, wide enough and clear of the note`, () => {
        for (const count of COUNTS) {
          const { rows, koin, grid } = tasksLayout(count, box, earns);
          expect({ count, cells: grid?.cells.length }).toEqual({ count, cells: count });
          expect(new Set(grid!.cells.map(String)).size).toBe(count);
          expect(rows).toBeLessThanOrEqual(3);
          expect(koin).toBe(earns && rows <= 2);
          const side = koin ? 22 : 32, width = (box.width - 2 * side) / grid!.cols;
          expect(width).toBeGreaterThanOrEqual(rows <= 2 ? 160 : 119);
          for (const [row, col] of grid!.cells) {
            const left = box.left + side + (col - 1) * width;
            // Only the last row stands wholly under the step: the second of two, the third of three.
            const beside = box.step && row < (rows === 3 ? 3 : 2);
            if (beside) expect({ count, row, col, clear: left + width <= box.step!.left || left >= box.step!.left + box.step!.width }).toEqual({ count, row, col, clear: true });
          }
        }
      });
    }
  }

  test('the stress family\'s seven lists keep their balances in every widened box; around the note, two left of it and one right', () => {
    for (const box of Object.values(WIDE)) expect(tasksLayout(7, box, true)).toMatchObject({ rows: 2, koin: true });
    expect(tasksLayout(7, WIDE['right hidden, around the note'], true).grid).toEqual({ cols: 5, cells: [[1, 1], [1, 2], [1, 5], [2, 1], [2, 2], [2, 3], [2, 4]] });
  });
});
