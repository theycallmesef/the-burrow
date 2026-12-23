import { useLayoutEffect, type RefObject } from 'react';

/** The verse's type, largest first, down to the wall's 20 px floor (ISC-25, ISC-3). */
export const VERSE_SIZES = [26, 24, 22, 20] as const;

/**
 * The verse's type when it has grown into the right column (Photo hidden, #117):
 * from the approved mockup's 48 px down, through the everyday sizes, to the same
 * 20 px floor, so a short verse fills its tall box and a long one still fits.
 */
export const VERSE_GROWN_SIZES = [48, 44, 40, 36, 32, 30, 28, ...VERSE_SIZES] as const;

/** The first step that fits; when none does, the last, marked cut. */
function pickStep<T>(steps: readonly T[], fits: (step: T) => boolean): { step: T; cut: boolean } {
  for (const step of steps) if (fits(step)) return { step, cut: false };
  return { step: steps[steps.length - 1]!, cut: true };
}

/**
 * The first size that fits; when none does, the floor, marked cut. Nothing is
 * cut while a smaller size would still fit.
 */
export function pickSize(sizes: readonly number[], fits: (size: number) => boolean): { size: number; cut: boolean } {
  const { step: size, cut } = pickStep(sizes, fits);
  return { size, cut };
}

/** Fits now, and again once the wall's face has loaded; the answer is the effect's cleanup. */
function fitNowAndOnceFaceLoads(fit: () => void): () => void {
  fit();
  let live = true;
  void document.fonts?.ready.then(() => { if (live) fit(); });
  return () => { live = false; };
}

/**
 * Steps an element's type down until its text fits its own box, measured by
 * the browser after layout (the only place fit can be known). Runs again when
 * `text` changes, when `layout` (whatever else shares the box's block) changes,
 * and once the wall's face has loaded. A text that does not
 * fit even at the floor is marked `data-cut="true"`, which the stylesheet
 * clamps with an ellipsis.
 */
export function useFitText(ref: RefObject<HTMLElement | null>, sizes: readonly number[], text: string, layout = ''): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-cut');
      element.style.removeProperty('-webkit-line-clamp');
      element.style.removeProperty('max-height');
      const { size, cut } = pickSize(sizes, (candidate) => {
        element.style.fontSize = `${candidate}px`;
        return element.scrollHeight <= element.clientHeight + 1 && element.scrollWidth <= element.clientWidth + 1;
      });
      element.style.fontSize = `${size}px`;
      if (!cut) return;
      // At the floor and still too long: end on a whole line with an ellipsis.
      const line = Number.parseFloat(getComputedStyle(element).lineHeight) || size * 1.26;
      const lines = Math.max(1, Math.floor(element.clientHeight / line));
      element.style.setProperty('-webkit-line-clamp', String(lines));
      // The clamp draws the ellipsis; the box must also end on that line, or the next one peeks out under it.
      element.style.maxHeight = `${lines * line}px`;
      element.setAttribute('data-cut', 'true');
    };
    return fitNowAndOnceFaceLoads(fit);
  }, [ref, sizes, text, layout]);
}

/** One way to set the house name in the header: its type, and on how many lines. */
export type HouseNameStep = { size: number; lines: 1 | 2 };

/**
 * The house name's steps, the everyday one first (wall.css `.wall-word`, 46 px): one line down to 34 px, then two
 * tighter lines, the largest of which still fits the header's 104 px with the lost-the-house line under it.
 */
export const HOUSE_NAME_STEPS: readonly HouseNameStep[] = [
  ...[46, 44, 42, 40, 38, 36, 34].map((size) => ({ size, lines: 1 as const })),
  ...[30, 28, 26, 24, 22].map((size) => ({ size, lines: 2 as const })),
];

/** The first step that fits; when none does, the last, marked cut (it ends in an ellipsis). */
export function pickHouseNameStep(fits: (step: HouseNameStep) => boolean): HouseNameStep & { cut: boolean } {
  const { step, cut } = pickStep(HOUSE_NAME_STEPS, fits);
  return { ...step, cut };
}

/**
 * Steps the house name down until it fits the room the header's row leaves it (#154). The name's box gives way to
 * the timer, the weather, the date and the clock, so `layout` names whatever changes their widths.
 */
export function useHouseNameFit(ref: RefObject<HTMLElement | null>, text: string, layout: string): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-cut');
      const { cut } = pickHouseNameStep(({ size, lines }) => {
        element.style.fontSize = `${size}px`;
        element.setAttribute('data-lines', String(lines));
        // A word too long for its line shows in the width, a third line in the height.
        return element.scrollWidth <= element.clientWidth + 1 && (lines === 1 || element.scrollHeight <= element.clientHeight + 1);
      });
      if (cut) element.setAttribute('data-cut', 'true');
    };
    return fitNowAndOnceFaceLoads(fit);
  }, [ref, text, layout]);
}
