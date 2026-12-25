import { useLayoutEffect, type RefObject } from 'react';
import { refitOnWidth } from '../wall/home/fit.ts';

/** Where a text box's words are drawn on the letter's page, in px from its top left corner. */
export type TextPlace = { top: number; height: number; left: number; right: number };

/** Measured places are rounded, so boxes this close to touching do not overlap. */
const ROUNDING = 1;

/**
 * How far down each text box moves so that no words print over others, and the height the page grows to when the
 * words outrun it (null: it keeps its own), with `margin` clear under them. `places` come in reading order. A box
 * only moves when words above it reach it, so a letter that fits keeps every place its writer chose.
 */
export function layOutLetter(
  places: readonly TextPlace[],
  pageHeight: number,
  margin: number,
): { shifts: number[]; pageHeight: number | null } {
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
  return { shifts, pageHeight: foot > pageHeight + ROUNDING ? foot + margin : null };
}

/** The place of a text box's words: a short line is narrower than its box, so two can share a row. */
function placeOf(box: HTMLElement): TextPlace {
  const words = document.createRange();
  words.selectNodeContents(box);
  const { left, right } = words.getBoundingClientRect();
  return { top: box.offsetTop, height: box.offsetHeight, left, right };
}

/**
 * Lays out a letter being read (#170), again when the page's width changes and once the look's typeface has loaded.
 * `sheet` is what the boxes, stamps and drawing are placed on, in percentages: it keeps the height they were placed
 * for while the page around it grows, so only words that must move do. The page never shrinks to be measured again,
 * so a reader far down a long letter keeps their place. A new `letter` is laid out afresh; without `grows` nothing is.
 */
export function useLetterFit(sheet: RefObject<HTMLElement | null>, letter: unknown, grows: boolean): void {
  useLayoutEffect(() => {
    const element = sheet.current;
    const page = element?.parentElement;
    if (!grows || !element || !page) return;
    const boxes = [...element.querySelectorAll<HTMLElement>('.ow-positioned-reader-text')];
    if (boxes.length === 0) return;
    const ownHeight = page.clientHeight;
    const borders = page.offsetHeight - ownHeight;
    const margin = Number.parseFloat(getComputedStyle(page).paddingBottom) || 0;
    element.style.height = `${ownHeight}px`;
    const stop = refitOnWidth(page, () => {
      for (const box of boxes) box.style.marginTop = '';
      const { shifts, pageHeight } = layOutLetter(boxes.map(placeOf), ownHeight, margin);
      boxes.forEach((box, index) => { if (shifts[index]) box.style.marginTop = `${shifts[index]}px`; });
      page.style.minHeight = pageHeight === null ? '' : `${pageHeight + borders}px`;
    });
    return () => {
      stop();
      for (const box of boxes) box.style.marginTop = '';
      element.style.height = '';
      page.style.minHeight = '';
    };
  }, [sheet, letter, grows]);
}
