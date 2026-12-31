import { createContext, useContext } from 'react';
import { createStampSignal, type StampSignal } from './read-schedule.ts';

/** The portal shell's one stamp signal (its stamp watch on /api/stamp moves it, #250), for the screens that read on the stamp. Outside the shell it never moves. */
export const PortalStampContext = createContext<StampSignal>(createStampSignal());

export const usePortalStamp = (): StampSignal => useContext(PortalStampContext);

/** The backstop of today's and the family's task lists: every tick and edit moves the stamp, so this is for what it cannot see. */
export const TASKS_BACKSTOP_MS = 5 * 60_000;
