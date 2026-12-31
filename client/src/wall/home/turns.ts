import { houseClock, houseDay } from './header.ts';

/**
 * When the board changes with nobody saving anything (#267): the house day
 * turns at midnight, and the part of day at noon and at five (`currentPart` in
 * server/modules/tasks/model.ts). The wall reads the panel at each.
 */
function stretch(at: number): string {
  const now = new Date(at);
  const { time, half } = houseClock(now);
  const hour = parseInt(time, 10) % 12;
  return `${houseDay(now)} ${half === 'AM' ? 'morning' : hour < 5 ? 'afternoon' : 'evening'}`;
}

/** The first moment of the next part of day or house day, found by the house's own clock, so a 23- or 25-hour day is measured as it is. */
export function nextHouseTurn(now: number): number {
  const current = stretch(now);
  let before = now;
  // The longest stretch is midnight to noon, 13 hours on the day the clocks go back.
  let after = now + 14 * 3_600_000;
  while (after - before > 1) {
    const mid = before + Math.floor((after - before) / 2);
    if (stretch(mid) === current) before = mid;
    else after = mid;
  }
  return after;
}
