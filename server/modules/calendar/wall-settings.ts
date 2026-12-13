/** The Calendar's wall settings (#49 for #23): the countdowns on the Tasks block, and adding events at the wall. */
import type { WallStatus } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { panelCountdowns } from './countdowns.ts';
import { wallAddsLine } from './write/index.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'countdowns', label: 'wallLabelCountdowns', icon: 'clock', block: 'tasks', place: 'countdown', scope: 'calendar:keeper',
    summary: ({ db, now }): WallStatus => {
      // What the wall shows: the panel's own list, so the count and the next one agree with the wall.
      const shown = panelCountdowns({ db, userId: '', today: now }) ?? [];
      const next = shown[0];
      if (!next) return { key: 'wallStatusCountdownsNone', values: {}, tone: 'normal' };
      const values = { n: shown.length, name: next.label, days: next.days_left };
      const key = next.days_left <= 0 ? 'wallStatusCountdownsToday' : next.days_left === 1 ? 'wallStatusCountdownsTomorrow' : 'wallStatusCountdowns';
      return { key, values, tone: 'normal' };
    },
  },
  {
    id: 'calendar', label: 'wallLabelEvents', icon: 'calplus', block: 'today', scope: 'calendar:keeper',
    summary: ({ db }): WallStatus => {
      const line = wallAddsLine(db);
      return line === 'off'
        ? { key: 'wallStatusEventsOff', values: {}, tone: 'normal' }
        : line === 'ready'
          ? { key: 'wallStatusEventsReady', values: {}, tone: 'normal' }
          : { key: 'wallStatusEventsCheck', values: {}, tone: 'warning' };
    },
  },
];
