import { useEffect, useRef, useState } from 'react';
import { createAnswerOrder } from './answer-order.ts';
import { api, type Perch } from './api.ts';
import { useReadSchedule, type StampSignal } from './read-schedule.ts';

/** The perch hears a new letter by the stamp and a landing by its time (#250); this is for what neither says. */
export const PERCH_BACKSTOP_MS = 10 * 60_000;
/** The soonest a landing is asked for after an answer that still had it in flight. */
export const LANDING_RETRY_MS = 2_000;

/**
 * The shell's perch for `userId` (null: nobody, and nothing is read). Read on
 * arrival and on each page opened, then by the one scheduling rule: on the
 * stamp, as the next letter in flight lands, and at the backstop.
 */
export function usePerch(userId: string | null, path: string, stamp: StampSignal): Perch | null {
  const [perch, setPerch] = useState<Perch | null>(null);
  const [order] = useState(createAnswerOrder);
  const user = useRef(userId);
  user.current = userId;
  const landing = useRef<number | null>(null);
  const read = useReadSchedule({
    read: async () => {
      if (userId === null) return true;
      const asked = order.ask();
      try {
        const next = await api.perch();
        if (user.current !== userId || !order.show(asked)) return true;
        // Still in flight to the house, landed by this page's clock: the house's is a little behind, so ask again in a moment.
        landing.current = next.next_landing === null ? null : Math.max(Date.parse(next.next_landing), Date.now() + LANDING_RETRY_MS);
        setPerch(next);
        return true;
      } catch {
        return false;
      }
    },
    backstopMs: PERCH_BACKSTOP_MS,
    stamp,
    at: () => landing.current,
  });
  useEffect(() => () => { landing.current = null; setPerch(null); }, [userId]);
  useEffect(() => { if (userId !== null) void read(); }, [userId, path, read]);
  return perch;
}
