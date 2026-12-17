import { describe, expect, test } from 'bun:test';
import {
  columnBox, musicChipsFor, PHOTO_BESIDE_NOTE, todayBudgetFor, wallBlockBoxes, wallBlockStyle, WALL_BLOCKS, type WallBox,
} from '../client/src/wall/home/blocks.ts';
import { placesBesideHidden, todayBudgetOf, TODAY_BUDGET_WITH_DINNER, WALL_PLACES, wallStageStyle } from '../client/src/wall/home/places.ts';
import { TODAY_BUDGET } from '../client/src/wall/home/today.ts';
import { WALL_MUSIC_CHIPS } from '../client/src/wall/home/music-live.ts';
import { WALL_H, WALL_W } from '../client/src/wall/contract.ts';
import { hiddenProblem, lockReason, orderHidden, validHiddenSets } from '../shared/wall-blocks.ts';

// #45: the block boxes, once. Every hidden set the wall can draw, with the note on and off.
const NOTE = WALL_PLACES.note as WallBox;
const LEFT = columnBox(WALL_BLOCKS.today, WALL_BLOCKS.music);
const RIGHT = columnBox(WALL_BLOCKS.photo, WALL_BLOCKS.verse);
const unturned = ({ left, top, width, height }: WallBox) => ({ left, top, width, height });
const overlap = (a: WallBox, b: WallBox) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
/** A turned box's reach on the stage: its corners after the turn about its centre. */
function reach(box: WallBox): { left: number; top: number; right: number; bottom: number } {
  const r = ((box.rotate ?? 0) * Math.PI) / 180;
  const dx = (Math.abs(Math.cos(r)) * box.width + Math.abs(Math.sin(r)) * box.height) / 2;
  const dy = (Math.abs(Math.sin(r)) * box.width + Math.abs(Math.cos(r)) * box.height) / 2;
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  return { left: cx - dx, top: cy - dy, right: cx + dx, bottom: cy + dy };
}

describe('the hidden sets', () => {
  test('exactly the full wall and four variants per side, nine in all', () => {
    expect(validHiddenSets()).toEqual([
      [], ['today'], ['music'], ['photo'], ['verse'],
      ['today', 'photo'], ['today', 'verse'], ['music', 'photo'], ['music', 'verse'],
    ]);
    for (const set of validHiddenSets()) expect(hiddenProblem(set)).toBeNull();
  });

  test('the frame, Tasks, unknown ids and an emptied column are refused', () => {
    expect(hiddenProblem(['header'])).toBe('frame');
    expect(hiddenProblem(['dock'])).toBe('frame');
    expect(hiddenProblem(['tasks'])).toBe('locked');
    expect(hiddenProblem(['weather'])).toBe('unknown');
    expect(hiddenProblem(['today', 'music'])).toBe('column');
    expect(hiddenProblem(['verse', 'photo'])).toBe('column');
  });

  test('a switch is locked for Tasks, and for the last block left in a column', () => {
    expect(lockReason('tasks', [])).toBe('ownColumn');
    expect(lockReason('today', ['music'])).toBe('lastInColumn');
    expect(lockReason('music', ['music'])).toBeNull();
    expect(lockReason('photo', ['music'])).toBeNull();
  });

  test('the stored order is the wall\'s, with no repeats', () => {
    expect(orderHidden(['verse', 'music', 'verse'])).toEqual(['music', 'verse']);
  });
});

describe('every variant\'s boxes', () => {
  for (const hidden of validHiddenSets()) {
    for (const noteOn of [false, true]) {
      const places = noteOn ? ['note'] : [];
      test(`hidden [${hidden.join(', ')}], note ${noteOn ? 'on' : 'off'}`, () => {
        const boxes = wallBlockBoxes(hidden, places);
        const shown = Object.entries(boxes).filter((entry): entry is [string, WallBox] => entry[1] !== null);
        // A hidden block has no box; every other block has one.
        for (const [id, box] of Object.entries(boxes)) expect(box === null).toBe(hidden.includes(id as never));
        // Inside the stage, turn included.
        for (const [, box] of shown) {
          const r = reach(box);
          expect(r.left).toBeGreaterThanOrEqual(0);
          expect(r.top).toBeGreaterThanOrEqual(0);
          expect(r.right).toBeLessThanOrEqual(WALL_W);
          expect(r.bottom).toBeLessThanOrEqual(WALL_H);
        }
        // No two blocks overlap.
        for (const [a, boxA] of shown) for (const [b, boxB] of shown) if (a < b) expect([a, b, overlap(unturned(boxA), unturned(boxB))]).toEqual([a, b, false]);
        // The note clears whichever right-column block is drawn.
        if (noteOn) for (const id of ['photo', 'verse'] as const) if (boxes[id]) expect(overlap(NOTE, unturned(boxes[id]!))).toBe(false);
        // A grown block takes its column's whole box (beside the note, its full height).
        if (hidden.includes('music')) expect(unturned(boxes.today!)).toEqual(LEFT);
        if (hidden.includes('today')) expect(unturned(boxes.music!)).toEqual(LEFT);
        if (hidden.includes('verse') && !noteOn) expect(unturned(boxes.photo!)).toEqual(RIGHT);
        if (hidden.includes('photo') && !noteOn) expect(unturned(boxes.verse!)).toEqual(RIGHT);
        if (hidden.includes('photo') && noteOn) {
          expect(boxes.verse).toEqual({ left: PHOTO_BESIDE_NOTE.left, top: RIGHT.top, width: PHOTO_BESIDE_NOTE.width, height: RIGHT.height });
        }
        if (hidden.includes('verse') && noteOn) expect(boxes.photo!.top + boxes.photo!.height).toBe(RIGHT.top + RIGHT.height);
        // Tasks, the header and the dock never move.
        for (const id of ['header', 'tasks', 'dock'] as const) expect(boxes[id]).toBe(WALL_BLOCKS[id]);
      });
    }
  }

  test('with nothing hidden the boxes are the wall\'s own, the photo narrowed only by the note', () => {
    expect(wallBlockBoxes()).toEqual({ ...WALL_BLOCKS });
    expect(wallBlockBoxes([], ['note']).photo).toBe(PHOTO_BESIDE_NOTE);
  });

  test('the stage names every drawn block\'s box as custom properties, and the dinner rides Today\'s foot', () => {
    const style = wallStageStyle([], ['note', 'dinner']);
    expect(style['--wall-photo-left']).toBe(`${PHOTO_BESIDE_NOTE.left}px`);
    expect(style['--wall-photo-rotate']).toBe(`${PHOTO_BESIDE_NOTE.rotate}deg`);
    expect(style['--wall-dinner-top']).toBe(`${WALL_PLACES.dinner.top}px`);
    const grown = wallStageStyle(['music'], ['dinner']);
    expect(grown['--wall-music-left']).toBeUndefined();
    expect(grown['--wall-today-height']).toBe(`${LEFT.height}px`);
    expect(Number.parseFloat(grown['--wall-dinner-top']!)).toBe(WALL_PLACES.dinner.top + LEFT.height - WALL_BLOCKS.today.height);
    expect(wallBlockStyle({ today: null })).toEqual({});
  });
});

describe('budgets from the box', () => {
  test('Today\'s budget is its box less padding and label, and grows with it', () => {
    expect(TODAY_BUDGET).toBe(322);
    expect(todayBudgetFor(WALL_BLOCKS.today.height)).toBe(TODAY_BUDGET);
    expect(todayBudgetOf(WALL_BLOCKS.today, true)).toBe(TODAY_BUDGET_WITH_DINNER);
    const grown = wallBlockBoxes(['music']).today!;
    expect(todayBudgetOf(grown, false)).toBe(TODAY_BUDGET + grown.height - WALL_BLOCKS.today.height);
  });

  test('Music\'s chips are two in its own box, and more in a grown one', () => {
    expect(WALL_MUSIC_CHIPS).toBe(2);
    expect(musicChipsFor(WALL_BLOCKS.music.height)).toBe(2);
    expect(musicChipsFor(wallBlockBoxes(['today']).music!.height)).toBeGreaterThan(2);
  });
});

describe('places in a hidden block go with it', () => {
  test('the dinner and the faces go with Today; the note stays pinned when the photo is hidden', () => {
    expect(placesBesideHidden(['note', 'dinner', 'people', 'koin'], ['today'])).toEqual(['note', 'koin']);
    expect(placesBesideHidden(['note', 'dinner'], ['photo'])).toEqual(['note', 'dinner']);
  });
});
