import type { CSSProperties } from 'react';
import { stepPath, type WallBox } from './blocks.ts';

/**
 * A block that steps around the pinned note (#284; approved mockup design/mockups/wall-blocks.html):
 * its box has a part cut out of its top edge (`WallBox.step`). A shadow, a border and a background only
 * follow a rectangle, so wall.css clears those and this svg paints the surface, its edges and its keyline.
 */
export function StepShape({ box }: { box: WallBox | undefined }) {
  if (!box?.step) return null;
  const stepped = { ...box, step: box.step };
  const outline = stepPath(stepped, 0, 8);
  return (
    <svg className="wall-step-shape" aria-hidden="true">
      <path className="wall-step-shade" d={outline} />
      <path className="wall-step-edge" d={outline} />
      <path className="wall-step-key" d={stepPath(stepped, 9, 4)} />
    </svg>
  );
}

/** What a stepped block's own element carries for wall.css: the step's edges in the block's own px. Nothing for a plain box. */
export function stepProps(box: WallBox | undefined): { 'data-stepped'?: 'true'; style?: CSSProperties } {
  if (!box?.step) return {};
  const left = box.step.left - box.left;
  return {
    'data-stepped': 'true',
    style: { '--step-left': `${left}px`, '--step-right': `${left + box.step.width}px`, '--step-foot': `${box.step.top + box.step.height - box.top}px` } as CSSProperties,
  };
}
