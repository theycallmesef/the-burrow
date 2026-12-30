/**
 * The bar across the top of every door (ISC-30): one Home control that goes
 * back to the board in one tap, the door's name in the board's lettering, and,
 * when a door holds more than one page, one button per page. Every control here
 * is at least 96 px tall and 64 px wide (ISC-4), and the page shown is told by
 * a word mark ("showing") and a shape (the underline), never by colour alone.
 */
import type { ReactNode } from 'react';
import type { WallDoor } from '../contract.ts';
import { Icon } from '../../icons.tsx';
import { word } from '../../skin.ts';

export const WALL_VIEW_TITLE: Record<WallDoor, { title: string; sub: string }> = {
  day: { title: 'THE DAY', sub: 'calendar · photos · the house list' },
  family: { title: 'FAMILY', get sub() { return `${word('tasks').toLowerCase()} · verses`; } },
  house: { title: 'THE HOUSE', get sub() { return `${word('theMapShort')} · lights · ${word('spells')}`; } },
};

export type WallPage = { id: string; label: string };

export function WallViewBar({
  door,
  onHome,
  pages = [],
  page,
  onPage,
  extra,
}: {
  door: WallDoor;
  onHome: () => void;
  pages?: readonly WallPage[];
  page?: string;
  onPage?: (id: string) => void;
  /** Controls a page puts in the bar between the door's name and its pages (THE DAY's months). */
  extra?: ReactNode;
}) {
  const { title, sub } = WALL_VIEW_TITLE[door];
  return (
    <header className={extra ? 'wall-view-bar has-extra' : 'wall-view-bar'}>
      <button type="button" className="wall-home-btn" data-wall-home="" aria-label="Home: back to the board" onClick={onHome}>
        <Icon name="wall-home" className="wall-door-icon" />
        <span>HOME</span>
      </button>
      <div className="wall-view-name">
        <Icon name={`wall-${door}`} className="wall-door-icon" />
        <div>
          <h1>{title}</h1>
          <p>{sub}</p>
        </div>
      </div>
      {extra ?? null}
      {pages.length > 1 ? (
        <nav className="wall-view-pages" aria-label={`${title} pages`}>
          {pages.map((one) => {
            const on = one.id === page;
            return (
              <button
                key={one.id}
                type="button"
                className={`wall-page-btn${on ? ' is-on' : ''}`}
                aria-pressed={on}
                data-wall-page={one.id}
                onClick={() => onPage?.(one.id)}
              >
                <span>{one.label}</span>
                <small>{on ? 'showing' : 'tap to show'}</small>
              </button>
            );
          })}
        </nav>
      ) : null}
    </header>
  );
}
