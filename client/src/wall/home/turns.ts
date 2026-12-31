import { houseClock, houseDay } from './header.ts';

/**
 * When the board changes with nobody saving anything (#267): the house day
 * turns at midnight, and the part of day at noon and at five (`currentPart` in
 * server/modules/tasks/model.ts). The wall reads the panel at each, and the
 * portal its task lists (#250).
 */
function stretch(at: number): string {
  const now = new Date(at);
  const { time, half } = houseClock(now);
  const hour = parseInt(time, 10) % 12;
  return `${houseDay(now)} ${half === 'AM' ? 'morning' : hour < 5 ? 'afternoon' : 'evening'}`;
}

/** The first moment after `now` at which `key` answers something else; it must change once, and only once, within `withinMs`. */
export function firstChange(now: number, withinMs: number, key: (at: number) => string): number {
  const current = key(now);
  let before = now;
  let after = now + withinMs;
  while (after - before > 1) {
    const mid = before + Math.floor((after - before) / 2);
    if (key(mid) === current) before = mid;
    else after = mid;
  }
  return after;
}

/**
 * The first moment of the next part of day or house day, found by the house's own clock, so a 23- or 25-hour
 * day is measured as it is. The longest stretch is midnight to noon, 13 hours on the day the clocks go back.
 */
export function nextHouseTurn(now: number): number {
  return firstChange(now, 14 * 3_600_000, stretch);
}

/** Is an answer that names its day and part of day for the one it is now? Not when the house's clock is a little behind this page's at a turn. */
export const isForNow = (answer: { day: string; current_part: string }): boolean =>
  `${answer.day} ${answer.current_part}` === stretch(Date.now());
