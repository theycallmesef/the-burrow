import { useEffect } from 'react';
import { createAnswerOrder } from '../../answer-order.ts';
import { call } from '../../api.ts';
import type { StampSignal } from '../../read-schedule.ts';

/**
 * The wall stamp (#132, #266): changes reach the kitchen wall in seconds. GET
 * /api/panel/stamp answers an opaque value that moves with every save, every
 * background sync that changed something and every server restart
 * (server/stamp.ts); the wall only asks whether it differs. While the page is
 * visible the wall asks for the stamp every STAMP_CHECK_MS; when it moves,
 * every read on the stamp goes out at once (read-schedule.ts, #267). Each
 * read's own backstop (reader.ts) stays beside it, so a stamp check that fails, hangs
 * or answers nonsense changes nothing: the wall keeps its last stamp and
 * waits for the next check. The portal shell keeps the same watch on
 * /api/stamp (#250).
 */

/** How often a visible page, the wall or the portal, asks for the stamp. */
export const STAMP_CHECK_MS = 3_000;
/** The page's own stamp request is aborted after this, so a hung one never holds a connection open. */
export const STAMP_REQUEST_MS = 2_500;

export type StampWatch = { start: () => () => void };

export function createStampWatch(deps: {
  /** One GET of the stamp's address: the stamp, or a rejection when it could not be read. */
  fetchStamp: () => Promise<string>;
  /** The stamp moved: read now. */
  read: () => void;
  /** True while the page is visible; a hidden page asks nothing. */
  visible: () => boolean;
  schedule: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
}): StampWatch {
  return {
    start() {
      let live = true;
      let id = 0;
      // The stamp the wall last saw; null until the first answer, which is only recorded.
      let seen: string | null = null;
      // Checks are numbered as they go out (answer-order.ts); an answer older than
      // one already taken is dropped, so a slow answer never puts an old stamp back.
      const order = createAnswerOrder();
      const check = () => {
        if (!live) return;
        // The next check is scheduled as this one starts, so a slow answer never stretches the gap.
        id = deps.schedule(check, STAMP_CHECK_MS);
        if (!deps.visible()) return;
        const asked = order.ask();
        void deps.fetchStamp().then(
          (stamp) => {
            // The value is checked first, so a nonsense answer never counts as the newest one.
            if (!live || typeof stamp !== 'string' || stamp === '' || !order.show(asked)) return;
            const before = seen;
            seen = stamp;
            if (before !== null && before !== stamp) deps.read();
          },
          () => { /* each read has its backstop */ },
        );
      };
      check();
      return () => { live = false; deps.cancel(id); };
    },
  };
}

/** The page's one stamp watch: `address` is the wall's stamp or the portal's (#250). Null watches nothing. */
export function useStampWatch(address: '/api/panel/stamp' | '/api/stamp' | null, stamp: StampSignal): void {
  useEffect(() => {
    if (!address) return;
    return createStampWatch({
      fetchStamp: async () => {
        const answer = await call<{ stamp: string }>(address, { signal: AbortSignal.timeout(STAMP_REQUEST_MS) });
        return answer.stamp;
      },
      read: stamp.moved,
      visible: () => document.visibilityState === 'visible',
      schedule: (run, ms) => window.setTimeout(run, ms),
      cancel: (id) => window.clearTimeout(id),
    }).start();
  }, [address, stamp]);
}
