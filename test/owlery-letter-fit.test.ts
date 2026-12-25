// Reading a letter (#170): every text box is whole and clear of the others, on a page as tall as the words need.
import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Letter } from '../client/src/api.ts';
import { layOutLetter } from '../client/src/screens/owlery-letter-fit.ts';
import { LayeredLetter } from '../client/src/screens/Owlery.tsx';
import { STRESS } from './fixtures/stress-family.ts';

const box = (top: number, height: number, left = 0, right = 500) => ({ top, height, left, right });

describe('laying out a letter being read', () => {
  test('a letter whose boxes fit keeps the places and the page its writer gave it', () => {
    expect(layOutLetter([box(5, 28), box(60, 56), box(120, 28)], 154, 15)).toEqual({ shifts: [0, 0, 0], pageHeight: null });
  });

  test('a box under a longer one moves down to clear it, and pushes the next', () => {
    expect(layOutLetter([box(10, 100), box(40, 100), box(70, 28)], 400, 15)).toEqual({ shifts: [0, 70, 140], pageHeight: null });
  });

  test('boxes side by side stay side by side', () => {
    expect(layOutLetter([box(10, 28, 0, 90), box(12, 28, 300, 390)], 154, 15)).toEqual({ shifts: [0, 0], pageHeight: null });
  });

  test('the page grows to hold the last words, with its margin under them', () => {
    expect(layOutLetter([box(10, 300), box(30, 300)], 154, 15)).toEqual({ shifts: [0, 280], pageHeight: 625 });
  });

  test('a long box beside a short last one still sets the page', () => {
    expect(layOutLetter([box(10, 300, 0, 90), box(100, 28, 300, 390)], 154, 15)).toEqual({ shifts: [0, 0], pageHeight: 325 });
  });

  test('a page rounding of a pixel is not an overlap', () => {
    expect(layOutLetter([box(10, 28), box(37.4, 28)], 154, 15)).toEqual({ shifts: [0, 0], pageHeight: null });
  });
});

describe('the letter page', () => {
  const letter: Letter = {
    id: 'ow-full', sender: 'someone', audience: 'reader', body_text: 'compat', ink: null, stamps: null,
    objects: { objects: Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, type: 'text' as const, x: 500, y: 30 + i * 90, text: `page ${i + 1}` })) },
    voice: null, carried_by: STRESS.longestName, sent_at: '2026-08-03T10:00:00.000Z', deliver_at: '2026-08-03T10:02:00.000Z',
  };

  test('the boxes sit on a sheet of their own, so a taller page moves no stamp or drawing', () => {
    const html = renderToStaticMarkup(createElement(LayeredLetter, { letter, from: 'Maya' }));
    expect(html).toMatch(/ow-positioned-reader"><div class="ow-letter-sheet">.*page 1.*page 8.*<\/div><\/div>$/);
  });
});
