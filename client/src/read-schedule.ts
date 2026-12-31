import { useEffect, useRef, useState } from 'react';

/**
 * The one rule for a screen that reads on the stamp (#267 for #136), the
 * wall's and the portal's: a read fires when the stamp moves, when the
 * backstop has passed since the last read went out, and at any time it is
 * given. While the page is hidden nothing fires, and one read fires when it is
 * shown again. A read that failed (its `read` says false) is tried again after READ_RETRY_MS, so a
 * long backstop never means a long wait for a house that was only restarting.
 *
 * Live sources the stamp cannot see keep their own intervals and, on the portal,
 * the same hidden/shown rule (#268): `startPolling` for a plain interval (music,
 * the session), `whileVisible` for a stream (the camera, whose still pictures
 * run on `createReadSchedule`). The map, its music controls and Zone Mode wait
 * from each answer, in loops of their own.
 */

/** After a failed read, the next one goes out this soon (or at the backstop, when that is sooner). */
export const READ_RETRY_MS = 45_000;

/** Tells every schedule that the stamp moved. The page's one stamp watch calls `moved`. */
export type StampSignal = {
  moved: () => void;
  onMove: (listener: () => void) => () => void;
};

export function createStampSignal(): StampSignal {
  const listeners = new Set<() => void>();
  return {
    moved() { for (const listener of [...listeners]) listener(); },
    onMove(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The page's clock, timers and visibility, handed in so a test drives them. */
export type ReadPage = {
  now: () => number;
  visible: () => boolean;
  onVisibility: (listener: () => void) => () => void;
  schedule: (run: () => void, ms: number) => number;
  cancel: (id: number) => void;
};

export const BROWSER: ReadPage = {
  now: () => Date.now(),
  visible: () => document.visibilityState === 'visible',
  onVisibility: (listener) => {
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
  schedule: (run, ms) => window.setTimeout(run, ms),
  cancel: (id) => window.clearTimeout(id),
};

type ReadRule = {
  /** One read; false to read again soon: it failed, or its answer is already out of date. It records its own failure and never rejects. */
  read: () => Promise<boolean>;
  backstopMs: number;
  stamp?: StampSignal;
  /** The next time to read at, or null. Asked again as each read goes out and as it answers; a time already past is ignored. */
  at?: (now: number) => number | null;
};

export type ReadSchedule = {
  /** Read now, whatever the page is doing: the first read, or the one after a command. */
  read: () => Promise<void>;
  start: () => () => void;
};

export function createReadSchedule(deps: ReadRule & { page: ReadPage }): ReadSchedule {
  const { page } = deps;
  let on = false; // started, and the page is visible
  let next = 0;
  let given = 0;
  let givenAt: number | null = null;
  let sent = 0;

  const wait = (ms: number) => {
    page.cancel(next);
    if (on) next = page.schedule(fire, ms);
  };
  const armGiven = () => {
    // A time that has come but whose timer has not run yet is kept.
    if (!on || (givenAt !== null && givenAt <= page.now())) return;
    page.cancel(given);
    const now = page.now();
    const at = deps.at?.(now) ?? null;
    givenAt = at !== null && at > now ? at : null;
    if (givenAt === null) return;
    const due = givenAt;
    given = page.schedule(() => {
      // A timer may run a moment early; the house would still answer for the time before.
      if (page.now() >= due) fire();
      else { givenAt = null; armGiven(); }
    }, due - now);
  };
  const read = async (): Promise<void> => {
    const mine = ++sent;
    // Both waits start as the read goes out, so a slow answer never stretches them.
    page.cancel(given);
    givenAt = null;
    wait(deps.backstopMs);
    armGiven();
    const ok = await deps.read();
    if (!ok && mine === sent) wait(Math.min(READ_RETRY_MS, deps.backstopMs));
    armGiven();
  };
  function fire() { if (on) void read(); }
  const pause = () => {
    on = false;
    page.cancel(next);
    page.cancel(given);
    givenAt = null;
  };

  return {
    read,
    start() {
      on = page.visible();
      wait(deps.backstopMs);
      armGiven();
      const offStamp = deps.stamp?.onMove(fire);
      const offVisibility = page.onVisibility(() => {
        if (page.visible() === on) return;
        if (on) pause();
        else { on = true; fire(); }
      });
      return () => { pause(); offStamp?.(); offVisibility(); };
    },
  };
}

/** A live source the stamp cannot see: read now, then every `everyMs`, by the same hidden/shown rule. `read` records its own failure. Returns the stop. */
export function startPolling(read: () => Promise<unknown>, everyMs: number, page: ReadPage = BROWSER): () => void {
  // Never false: a failed poll keeps its interval.
  const schedule = createReadSchedule({ read: async () => { await read(); return true; }, backstopMs: everyMs, page });
  void schedule.read();
  return schedule.start();
}

/** Something open only while the page is visible, such as a stream: closed as the page hides, opened anew when it is shown. Returns the stop. */
export function whileVisible(open: () => () => void, page: ReadPage = BROWSER): () => void {
  let close: (() => void) | null = null;
  const follow = () => {
    if (page.visible()) close ??= open();
    else { close?.(); close = null; }
  };
  const off = page.onVisibility(follow);
  follow();
  return () => { off(); close?.(); close = null; };
}

/** The rule for as long as the component is on the page. Returns the schedule's `read`, the same function every render; the first read is the caller's. */
export function useReadSchedule(rule: ReadRule): () => Promise<void> {
  const latest = useRef(rule);
  latest.current = rule;
  const [schedule] = useState(() => createReadSchedule({
    read: () => latest.current.read(),
    backstopMs: rule.backstopMs,
    stamp: rule.stamp,
    at: (now) => latest.current.at?.(now) ?? null,
    page: BROWSER,
  }));
  useEffect(() => schedule.start(), [schedule]);
  return schedule.read;
}

/**
 * Reads of one key never overlap. One asked for while another is out may be
 * for a change that one missed, so it goes out as soon as that one is done;
 * everyone who asks meanwhile shares it.
 */
export function oneAtATime(readOnce: (key: string) => Promise<boolean>): (key: string) => Promise<boolean> {
  const out = new Map<string, { done: Promise<boolean>; again: Promise<boolean> | null }>();
  const read = (key: string): Promise<boolean> => {
    const running = out.get(key);
    if (running) return running.again ??= running.done.then(() => read(key));
    const done = readOnce(key).finally(() => { out.delete(key); });
    out.set(key, { done, again: null });
    return done;
  };
  return read;
}
