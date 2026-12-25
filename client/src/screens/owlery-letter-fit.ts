import { useLayoutEffect, type RefObject } from 'react';
import { refitOnWidth } from '../wall/home/fit.ts';

/** Where a text box's words are drawn on the letter's page, in px from its top left corner. */
export type TextPlace = { top: number; height: number; left: number; right: number };

/** Clear page under the last words of a letter that outgrew its page: the page's own bottom padding (app.css). */
const PAGE_FOOT = 15;
/** Measured places are rounded, so boxes this close to touching do not overlap. */
const ROUNDING = 1;

/**
 * How far down each text box moves so that no words print over others, and the height the page grows to when the
 * words outrun it (null: it keeps its own). `places` come in reading order. A box only moves when words above it
 * reach it, so a letter that fits keeps every place its writer chose.
 */
export function layOutLetter(places: readonly TextPlace[], pageHeight: number): { shifts: number[]; pageHeight: number | null } {
  const placed: { bottom: number; left: number; right: number }[] = [];
  const shifts = places.map(({ top, height, left, right }) => {
    let clear = top;
    for (const above of placed) {
      if (above.left < right && left < above.right && above.bottom > clear + ROUNDING) clear = above.bottom;
    }
    placed.push({ bottom: clear + height, left, right });
    return clear - top;
  });
  const foot = Math.max(0, ...placed.map(({ bottom }) => bottom));
  return { shifts, pageHeight: foot > pageHeight + ROUNDING ? foot + PAGE_FOOT : null };
}

/** The place of a text box's words: a short line is narrower than its box, so two can share a row. */
function placeOf(box: HTMLElement): TextPlace {
  const words = document.createRange();
  words.selectNodeContents(box);
  const { left, right } = words.getBoundingClientRect();
  return { top: box.offsetTop, height: box.offsetHeight, left, right };
}

/**
 * Lays out a letter being read (#170), again when the page's width changes and once the look's face has loaded.
 * `face` is the sheet the boxes, stamps and drawing are placed on, in percentages: it keeps the height they were
 * placed for while the page around it grows, so only words that must move do.
 */
export function useLetterFit(face: RefObject<HTMLElement | null>, letter: unknown, on: boolean): void {
  useLayoutEffect(() => {
    const sheet = face.current;
    const page = sheet?.parentElement;
    if (!on || !sheet || !page) return;
    const boxes = [...sheet.querySelectorAll<HTMLElement>('.ow-positioned-reader-text')];
    return refitOnWidth(page, () => {
      page.style.minHeight = '';
      sheet.style.height = '';
      for (const box of boxes) box.style.marginTop = '';
      const own = page.clientHeight;
      const { shifts, pageHeight } = layOutLetter(boxes.map(placeOf), own);
      boxes.forEach((box, index) => { if (shifts[index]) box.style.marginTop = `${shifts[index]}px`; });
      if (pageHeight === null) return;
      sheet.style.height = `${own}px`;
      page.style.minHeight = `${pageHeight + page.offsetHeight - page.clientHeight}px`;
    });
  }, [face, letter, on]);
}
