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

/** One way to set a line of names: its type, and on how many lines. */
export type LineStep = { size: number; lines: 1 | 2 };

const lineSteps = (one: readonly number[], two: readonly number[]): readonly LineStep[] => [
  ...one.map((size) => ({ size, lines: 1 as const })),
  ...two.map((size) => ({ size, lines: 2 as const })),
];

/**
 * The house name's steps, the everyday one first (wall.css `.wall-word`, 46 px): one line down to 34 px, then two
 * tighter lines, the largest of which still fits the header's 104 px with the lost-the-house line under it.
 */
export const HOUSE_NAME_STEPS = lineSteps([46, 44, 42, 40, 38, 36, 34], [30, 28, 26, 24, 22]);

/**
 * The number pad's heading (#158), the everyday one first (wall-kit.css `.wall-kit-pad-head`, 46 px): one line down
 * to 32 px, then two lines, which the pad's 668 px still hold above its keys.
 */
export const PAD_HEAD_STEPS = lineSteps([46, 44, 42, 40, 38, 36, 34, 32], [32, 30, 28, 26, 24, 22]);

/** The first step that fits; when none does, the last, marked cut (it ends in an ellipsis). */
export function pickLineStep(steps: readonly LineStep[], fits: (step: LineStep) => boolean): LineStep & { cut: boolean } {
  const { step, cut } = pickStep(steps, fits);
  return { ...step, cut };
}

/**
 * Steps an element's type down, then onto two lines, until its text fits the width it is given. The stylesheet
 * draws `data-lines="2"` as a box two lines tall and ends `data-cut="true"` in an ellipsis. `layout` names whatever
 * else changes the room it has: the house name (#154) gives way to the timer, the weather, the date and the clock.
 */
export function useLineFit(ref: RefObject<HTMLElement | null>, steps: readonly LineStep[], text: string, layout = ''): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-cut');
      const { cut } = pickLineStep(steps, ({ size, lines }) => {
        element.style.fontSize = `${size}px`;
        element.setAttribute('data-lines', String(lines));
        // A word too long for its line shows in the width, a third line in the height.
        return element.scrollWidth <= element.clientWidth + 1 && (lines === 1 || element.scrollHeight <= element.clientHeight + 1);
      });
      if (cut) element.setAttribute('data-cut', 'true');
    };
    return fitNowAndOnceFaceLoads(fit);
  }, [ref, steps, text, layout]);
}
