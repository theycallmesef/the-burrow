import { word } from './skin.ts';
import { badgeLabel } from './badges.ts';
import { useTrackingFit } from './wall/home/fit.ts';
import { parseGlyph } from '../../shared/glyph.ts';
import { useRef, type ReactNode } from 'react';
import { Icon } from './icons.tsx';
import type { IconRole } from '../../shared/icon-roles.ts';

/** The four printed corner ornaments. Chrome only — never on a work surface. */
export function Corners() {
  const path = (
    <>
      <path d="M0 16V5C0 2 2 0 5 0h11" />
      <circle cx="5" cy="5" r="2" />
    </>
  );
  return (
    <>
      {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
        <svg key={c} className={`corner ${c}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          {path}
        </svg>
      ))}
    </>
  );
}

/**
 * The house name as a wordmark, its last word set apart: "The <b>Burrow</b>".
 * Built from the skin's word, so a renamed house wears the same mark.
 */
export function Wordmark({ name, emphasis }: { name: string; emphasis: 'bold' | 'drop' }) {
  const cut = name.lastIndexOf(' ');
  const lead = name.slice(0, cut + 1);
  const last = name.slice(cut + 1);
  return (
    <>
      {lead}
      {emphasis === 'bold' ? <b>{last}</b> : <span className="drop">{last}</span>}
    </>
  );
}

/** The side menu's letter-spacing in em, the everyday one first (app.css `.side .wordmark`). The type is already at its 12 px floor. */
export const SIDE_WORDMARK_TRACKING = [.34, .26, .2, .14, .1, .06, .04, .02, 0] as const;

/** The house name over the side menu: a long word closes up its letters until it fits the menu, and ends in an ellipsis only when that is not enough (#163). */
export function SideWordmark({ name }: { name: string }) {
  const mark = useRef<HTMLParagraphElement>(null);
  useTrackingFit(mark, SIDE_WORDMARK_TRACKING, name);
  return <p ref={mark} className="wordmark"><Wordmark name={name} emphasis="drop" /></p>;
}

export function Masthead({ title, sub, small }: { title?: ReactNode; sub?: string; small?: boolean }) {
  return (
    <div className="masthead">
      <p className="wordmark" style={small ? { fontSize: 15 } : undefined}>
        {title ?? <Wordmark name={word('houseName')} emphasis="drop" />}
      </p>
      {sub ? <p className="subline">{sub}</p> : null}
      <div className="rule" />
    </div>
  );
}

export function Hero({ kicker, main, sub }: { kicker: string; main: string; sub?: string }) {
  return (
    <div className="hero">
      <Corners />
      <div className="k">{kicker}</div>
      <div className="m">{main}</div>
      {sub ? <div className="s">{sub}</div> : null}
    </div>
  );
}

/**
 * The number is what is due right now; the arc is how much of the family list
 * this person knows by heart. Two different questions, one medallion.
 */
export function Ring({ value, fraction }: { value: number; fraction: number }) {
  const c = 2 * Math.PI * 43;
  const done = Math.max(0, Math.min(1, fraction));
  return (
    <div className="ring">
      <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
        <circle cx="48" cy="48" r="43" stroke="var(--line)" strokeWidth="4" />
        <circle
          cx="48" cy="48" r="43"
          stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - done)}
          transform="rotate(-90 48 48)"
        />
      </svg>
      <div className="rv">{value}</div>
    </div>
  );
}

/**
 * A person's glyph: an emoji (decorative, hidden from readers) or `badge:<id>`, a badge of the active look.
 * A badge is a labelled picture; one the look lacks is a neutral default mark, still labelled. The component
 * owns its own aria: do not wrap it in an `aria-hidden` element.
 */
export function PersonGlyph({ glyph, className }: { glyph: string; className?: string }) {
  const parsed = parseGlyph(glyph);
  if (parsed.kind === 'emoji') return <span className={className} aria-hidden="true">{parsed.text}</span>;
  const label = badgeLabel(parsed.id);
  if (label === null) {
    return (
      <svg className={`${className ?? ''} person-badge person-badge-default`.trim()} viewBox="0 0 24 24" role="img" aria-label={word('avatarBadge')} data-badge-default="">
        <circle cx="12" cy="12" r="11" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="12" cy="9.5" r="3.4" fill="currentColor" />
        <path d="M5.5 19c1.2-3.6 3.8-5.2 6.5-5.2s5.3 1.6 6.5 5.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return <img className={`${className ?? ''} person-badge`.trim()} src={`/look/badges/${parsed.id}.svg`} alt={label} draggable={false} data-badge={parsed.id} />;
}

/** A person's cosmetic title under their name; nothing when they have none. `wall` is the wall's 22px one-line style. */
export function PersonTitle({ title, wall = false, as: Tag = 'p' }: { title?: string | null; wall?: boolean; as?: 'p' | 'span' }) {
  return title ? <Tag className={wall ? 'wall-person-title' : 'person-title'}>{title}</Tag> : null;
}

export function Avatar({ glyph }: { glyph: string }) {
  // An emoji keeps the avatar's own aria-hidden (as it always had); a badge carries its own label.
  if (parseGlyph(glyph).kind === 'emoji') return <div className="avatar" aria-hidden="true">{glyph}</div>;
  return (
    <div className="avatar">
      <PersonGlyph glyph={glyph} />
    </div>
  );
}

/** A hand-drawn flourish for the foot of a column. */
export function Flourish() {
  return (
    <svg width="190" height="18" viewBox="0 0 360 26" fill="none" stroke="var(--line)" strokeWidth="1.4" style={{ display: 'block', margin: '18px auto 6px' }} aria-hidden="true">
      <path d="M0 13h130M230 13h130" />
      <path d="M150 13c8-9 18-9 26 0-8 9-18 9-26 0zM210 13c-8-9-18-9-26 0 8 9 18 9 26 0z" />
      <circle cx="180" cy="13" r="4" />
    </svg>
  );
}

/** "1 day", not "1 days". A wall panel is read by children learning to read. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const LONG_DATE = (d: Date) =>
  d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const SHORT_DATE = (d: Date) =>
  d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });

/** What a Row shows: a Home plan item has this shape. */
export type RowItem = { key: string; icon: IconRole; title: ReactNode; meta: ReactNode; href: string; letter?: boolean; /** A warning reads with a mark, never colour alone. */ tone?: 'warning' };

/**
 * One tappable row: icon, title, meta line and an end mark (an open ring for
 * something still to do, or a chevron). Pressing it calls `go` with the href.
 */
export function Row({ item, go, end }: { item: RowItem; go: (href: string) => void; end: 'ring' | 'chev' }) {
  return (
    <li>
      <button
        className={`home-row${item.letter ? ' home-row-letter' : ''}`}
        type="button"
        data-href={item.href}
        data-item={item.key}
        onClick={() => go(item.href)}
      >
        <span className="home-ic"><Icon name={item.icon} /></span>
        <span className="home-txt">
          <span className="home-t">{item.title}</span>
          <span className={`home-m${item.tone === 'warning' ? ' home-m-warn' : ''}`}>{item.meta}</span>
        </span>
        <span className="home-end">
          {end === 'ring' ? (
            <>
              <span className="home-ring" aria-hidden="true" />
              <span className="home-vh">not done yet</span>
            </>
          ) : (
            <Icon name="next" className="i home-chev" />
          )}
        </span>
      </button>
    </li>
  );
}
