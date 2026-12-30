/**
 * THE DRAWN ICONS — one family of line glyphs, taken from the approved home
 * mockup (`design/home-mockup.html`, 2026-09-26).
 *
 * They replace emoji on the home page, the menu and the phone bar. Every icon
 * is stroked in `currentColor`, so it takes whichever ink scale the element
 * around it uses: a cream card's `--ink*`, the ground's `--on-*`. No icon here
 * carries a colour of its own.
 *
 * Each is named for its role (`shared/icon-roles.ts`), never for what it pictures;
 * this file is only the default drawing of each role. A role the active look redraws
 * (look-icons.ts) is a mask of the look's file filled with `currentColor` instead.
 *
 * Presentation only. An icon is always `aria-hidden`; the word beside it is
 * what a screen reader (and a colourblind reader) goes by.
 */

import type { ReactNode } from 'react';
import type { IconRole } from '../../shared/icon-roles.ts';
import { lookIcon } from './look-icons.ts';
import { maskStyle } from './mask.ts';

const PATHS: Record<IconRole, ReactNode> = {
  music: <><path d="M10 18V5l10-2v13M10 8l10-2" /><ellipse cx="7" cy="18" rx="3" ry="2" /><ellipse cx="17" cy="16" rx="3" ry="2" /></>,
  reading: (
    <>
      <path d="M3 5.5c3-1.5 6-1.5 9 .5 3-2 6-2 9-.5V19c-3-1.5-6-1.5-9 .5-3-2-6-2-9-.5z" />
      <path d="M12 6v13.5" />
    </>
  ),
  verses: (
    <>
      <circle cx="12" cy="11" r="7" />
      <path d="M8.6 9.6a3.8 3.8 0 0 1 2.9-2.5" />
      <path d="M8 20.5h8" />
    </>
  ),
  prayer: (
    <>
      <path d="M8.5 21h7" />
      <rect x="9.5" y="10" width="5" height="11" rx="1" />
      <path d="M12 3c1.7 2 1.7 3.5 0 5-1.7-1.5-1.7-3 0-5z" />
    </>
  ),
  letters: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="1.5" />
      <path d="M3.5 7l8.5 6.5L20.5 7" />
    </>
  ),
  'wall-status': (
    <>
      <path d="M6 21V4h12v17" />
      <path d="M3.5 21h17" />
      <path d="M14.5 12.5h.01" />
    </>
  ),
  edit: (
    <>
      <path d="M20 4C13 5 9 10 7 17" />
      <path d="M20 4c-1 6-5 10-11 11" />
      <path d="M4 20l3-3" />
    </>
  ),
  school: (
    <>
      <path d="M2 9l10-4 10 4-10 4z" />
      <path d="M6 11v5c3 2 9 2 12 0v-5" />
      <path d="M22 9v5" />
    </>
  ),
  screen: (
    <>
      <rect x="3" y="5" width="18" height="12" rx="1.5" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="1.5" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
    </>
  ),
  home: (
    <>
      <path d="M4 11l8-7 8 7" />
      <path d="M6 9.5V20h12V9.5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  loading: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" strokeLinecap="round" />,
  close: <path d="M5 5l14 14M19 5L5 19" />,
  keeper: (
    <>
      <circle cx="8" cy="12" r="4" />
      <path d="M12 12h9M18 12v3M21 12v2" />
    </>
  ),
  map: (
    <>
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  groceries: (
    <>
      <path d="M3 10h18l-2 10H5z" />
      <path d="M8 10l4-6 4 6" />
    </>
  ),
  note: (
    <>
      <path d="M5 4h10l4 4v12H5z" />
      <path d="M8 11h8M8 15h5" />
    </>
  ),
  family: (
    <>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.3" />
      <path d="M3.5 20c.5-4 3-6 5.5-6s5 2 5.5 6" />
      <path d="M15 14.5c2.5 0 4.5 1.8 5 5" />
    </>
  ),
  tasks: (
    <>
      <path d="M14 3l-4 10" />
      <path d="M6 13h8l2 8H4z" />
    </>
  ),
  next: <path d="M9 6l6 6-6 6" />,
  previous: <path d="M15 6l-6 6 6 6" />,
  /** Gringotts: a columned bank vault. */
  bank: (
    <>
      <path d="M3 10l9-6 9 6" />
      <path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8" />
      <path d="M3 20h18" />
    </>
  ),
  /** The Pensieve: a stone basin on two feet, memory rising out of it. */
  memories: (
    <>
      <path d="M4 10h16c0 4.5-3.2 8-8 8s-8-3.5-8-8z" />
      <path d="M8 18l-1.5 2.5M16 18l1.5 2.5" />
      <path d="M6.5 10c1.5-2.2 3.4-3.3 5.5-3.3s4 1.1 5.5 3.3" />
      <path d="M9.5 7.5l1-2M14.5 7.5l-1-2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  play: <path d="M8 5.5v13l10-6.5z" />,
  birthday: (
    <>
      <path d="M4 20h16v-7H4z" />
      <path d="M4 16c2 1.5 4-1.5 6 0s4-1.5 6 0 4-1.5 4 0" />
      <path d="M12 13V9" />
      <path d="M12 4.5c.9 1 .9 2 0 2.6-.9-.6-.9-1.6 0-2.6z" />
    </>
  ),
  go: <path d="M5 12h14M13 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  pause: <path d="M9 6v12M15 6v12" />,
  /** Up and down: a drag handle that moves a thing on the page. */
  move: <path d="M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4" />,
  perch: (
    <>
      <path d="M6 9c0-3 2.7-5 6-5s6 2 6 5v5c0 3.6-2.7 6-6 6s-6-2.4-6-6z" />
      <circle cx="9.6" cy="10.5" r="1.7" />
      <circle cx="14.4" cy="10.5" r="1.7" />
      <path d="M11 13.6l1 1.2 1-1.2" />
      <path d="M6.5 5l1.8 1.8M17.5 5l-1.8 1.8" />
    </>
  ),
  /** The quiet fallback for a place the menu has not been taught a drawing for. */
  place: <circle cx="12" cy="12" r="4" />,
  add: <path d="M12 5v14M5 12h14" />,
  check: <path d="M20 6L9 17l-5-5" />,
  countdown: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  // #49: the Wall settings hub's rows (design/mockups/wall-settings.html).
  coin: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v9M9.5 10c0-1.2 1-1.8 2.5-1.8s2.5.6 2.5 1.8-1 1.5-2.5 1.8-2.5.6-2.5 1.8 1 1.8 2.5 1.8 2.5-.6 2.5-1.8" /></>,
  faces: <><circle cx="12" cy="12" r="8.5" /><circle cx="9" cy="10.5" r=".6" /><circle cx="15" cy="10.5" r=".6" /><path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2" /></>,
  dinner: <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 1-3 4-3 8h3" />,
  'add-event': <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4M12 13v5M9.5 15.5h5" /></>,
  night: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  // The wall's doors (#261): the dock's own drawings, moved from a 48-unit grid to this one.
  'wall-day': <><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 9.5h17M8 3v4M16 3v4M7.5 13.5h3M13.5 13.5h3M7.5 17h3" /></>,
  'wall-family': <><path d="M12 20S3.5 15 3.5 9a4.5 4.5 0 0 1 8.5-2 4.5 4.5 0 0 1 8.5 2c0 6-8.5 11-8.5 11z" /><path d="M8.5 11l2.5 2.5 4.5-5" /></>,
  'wall-house': <><path d="M3 11.5L12 4l9 7.5M5.5 10v10h13V10M10 20v-5.5h4V20" /><path d="M16.5 6V4" /></>,
  'wall-home': <><path d="M15 5l-7 7 7 7" /><path d="M8.5 12h12" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="9.5" rx="1.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
};

export function Icon({ name, className = 'i' }: { name: IconRole; className?: string }) {
  const redrawn = lookIcon(name);
  // Still an <svg>, only empty: every rule that sizes, colours or turns an icon (`svg.i`, `.ad-close svg`) holds for both.
  if (redrawn) return <svg className={`${className} look-icon`} style={maskStyle(redrawn)} viewBox="0 0 24 24" aria-hidden="true" focusable="false" />;
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

/**
 * The gold seal a finished thing wears. It is a SHAPE — a filled disc with a
 * tick through it — and it never travels without the word "Done" or "read"
 * beside it: Alex is colourblind, so no state on this page rides on colour.
 */
export function Seal({ className = 'seal' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
      <circle cx="13" cy="13" r="12" />
      <path d="M8 13.4l3.4 3.3L18.2 9.6" />
    </svg>
  );
}
