import type { SessionPayload } from './api.ts';
import { BROWSER, startPolling, type ReadPage } from './read-schedule.ts';

/** How often a visible Remembrall page asks who is signed in. */
export const SESSION_POLL_MS = 5_000;
/** A browser shows a page and focuses it as two events, moments apart: one return, one read. */
const ONE_RETURN_MS = 1_000;

/** The shell's session reads for one page: on arrival, on focus and, when `polled`, every SESSION_POLL_MS while visible (#268). Returns the stop. */
export function followSession(
  { refresh, polled, onFocus, page = BROWSER }: {
    refresh: () => Promise<unknown>;
    polled: boolean;
    onFocus: (listener: () => void) => () => void;
    page?: ReadPage;
  },
): () => void {
  let sent = 0;
  const read = () => { sent = page.now(); return refresh(); };
  let stop = () => {};
  if (polled) stop = startPolling(read, SESSION_POLL_MS, page);
  else void read();
  const off = onFocus(() => {
    // The poll reads as the page is shown, so focus reads only when that one did not just go out.
    if (polled && (!page.visible() || page.now() - sent < ONE_RETURN_MS)) return;
    void read();
  });
  return () => { stop(); off(); };
}

/** Shared mount/navigation/focus reads; only the newest response reaches App. */
export function makeSessionReader(read: () => Promise<SessionPayload>, apply: (session: SessionPayload) => void) {
  let revision = 0;
  return {
    invalidate() { revision++; },
    async refresh() {
      const mine = ++revision;
      try {
        const session = await read();
        if (mine !== revision) return false;
        apply(session);
        return true;
      } catch (error) {
        if (mine === revision) throw error;
        return false;
      }
    },
  };
}
