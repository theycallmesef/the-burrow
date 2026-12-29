import type { CSSProperties } from 'react';

/** A served one-colour SVG as a CSS mask; the element's own rule fills it with `currentColor` (`.ow-art`, `svg.look-icon`). */
export function maskStyle(src: string): CSSProperties {
  const image = `url("${src}")`;
  return { maskImage: image, WebkitMaskImage: image };
}
