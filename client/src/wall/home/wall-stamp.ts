import { createContext, useContext } from 'react';
import { createStampSignal, type StampSignal } from '../../read-schedule.ts';

/** The shell's one stamp signal (its stamp watch moves it), for the views that read on the stamp themselves. Outside a wall it never moves. */
export const WallStampContext = createContext<StampSignal>(createStampSignal());

export const useWallStamp = (): StampSignal => useContext(WallStampContext);
