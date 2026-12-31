/**
 * "Waiting for the wall…", then "On the wall now" (#137 for #46). After a save on a
 * Wall settings page, the page asks the house whether a wall has read the panel since,
 * until one has. The house compares the stamps; the page only hands back the one it was
 * given. A wall that is asleep is asked after still, since it may wake.
 */
import { useEffect, useState } from 'react';
import { call, WRITE_EVENT, WRITE_SENT_EVENT, type WriteEventDetail } from '../../api.ts';
import type { WallSeen, WallSeenAnswer } from '../../../../shared/wall-seen.ts';
import type { WallSettingsSection } from './sections.ts';

/** How often the page asks while no wall has the save. */
export const SEEN_CHECK_MS = 2_000;
/** An ask with no answer by now counts as failed, and the next one goes out. */
const SEEN_REQUEST_MS = 8_000;

export const SEEN_PATH = '/api/wall-settings/seen';

export type SeenWatch = {
  /** A save the house took: start again from it. */
  saved: () => void;
  /** A new save goes out: what was said of the last one is old, whether or not the house takes this one. */
  sent: () => void;
  stop: () => void;
};

export function createSeenWatch(deps: {
  /** One ask. No stamp: from now, which is at or after the save just made. */
  ask: (stamp: string | null) => Promise<WallSeenAnswer>;
  show: (seen: WallSeen | null) => void;
  /** True while the page is visible; a hidden page asks nothing more than the first time, which fixes the stamp close to the save. */
  visible: () => boolean;
  schedule: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
}): SeenWatch {
  let id = 0;
  // Each save starts a new run; an answer for an older one is dropped.
  let run = 0;
  const watch = async (mine: number, stamp: string | null): Promise<void> => {
    let mark = stamp;
    if (stamp === null || deps.visible()) {
      try {
        const answer = await deps.ask(stamp);
        if (mine !== run) return;
        deps.show(answer.seen);
        if (answer.seen === 'on') return;
        mark = answer.stamp;
      } catch {
        // The words stay as they are; the next ask may be answered.
        if (mine !== run) return;
      }
    }
    id = deps.schedule(() => { void watch(mine, mark); }, SEEN_CHECK_MS);
  };
  const stop = () => {
    run += 1;
    deps.cancel(id);
  };
  return {
    saved() {
      stop();
      deps.show('waiting');
      void watch(run, null);
    },
    sent() {
      stop();
      deps.show(null);
    },
    stop,
  };
}

type Saves = Pick<WallSettingsSection, 'savesTo' | 'saved'>;

/** Does this write go to the section's address or under it? */
export function isWriteOf({ savesTo }: Saves, { path }: Pick<WriteEventDetail, 'path'>): boolean {
  return path === savesTo || path.startsWith(`${savesTo}/`);
}

/** Is this write, which the house answered with a 200, a save of the section's setting? */
export function isSaveOf(section: Saves, wrote: Pick<WriteEventDetail, 'path' | 'answer'>): boolean {
  return isWriteOf(section, wrote) && (section.saved?.(wrote.answer) ?? true);
}

/** What the open setting's last save says about the wall; null until one is made on this page, and again while the next goes out. */
export function useWallSeen(section: Saves): WallSeen | null {
  const [seen, setSeen] = useState<WallSeen | null>(null);
  useEffect(() => {
    const watch = createSeenWatch({
      ask: (stamp) => call<WallSeenAnswer>(stamp === null ? SEEN_PATH : `${SEEN_PATH}?stamp=${encodeURIComponent(stamp)}`, { signal: AbortSignal.timeout(SEEN_REQUEST_MS) }),
      show: setSeen,
      visible: () => document.visibilityState !== 'hidden',
      schedule: (run, ms) => window.setTimeout(run, ms),
      cancel: (id) => window.clearTimeout(id),
    });
    // `call` announces every write the house took, so no section reports its own.
    const sent = (event: Event) => {
      if (isWriteOf(section, (event as CustomEvent<WriteEventDetail>).detail)) watch.sent();
    };
    const wrote = (event: Event) => {
      if (isSaveOf(section, (event as CustomEvent<WriteEventDetail>).detail)) watch.saved();
    };
    window.addEventListener(WRITE_SENT_EVENT, sent);
    window.addEventListener(WRITE_EVENT, wrote);
    return () => {
      window.removeEventListener(WRITE_SENT_EVENT, sent);
      window.removeEventListener(WRITE_EVENT, wrote);
      watch.stop();
    };
  }, [section]);
  return seen;
}
