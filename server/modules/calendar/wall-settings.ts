/** The Calendar's wall settings (#49 for #23): the countdowns on the Tasks block, and adding events at the wall. */
import { say, unset } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { panelCountdowns } from './countdowns.ts';
import { wallAddsLine } from './write/index.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'countdowns', label: 'wallLabelCountdowns', icon: 'countdown', block: 'tasks', place: 'countdown', scope: 'calendar:keeper',
    // Not `calendar.countdown.voice`: that one is spoken to Pat, not saved by a parent on a phone.
    saves: ['calendar.countdown.add', 'calendar.countdown.remove', 'calendar.countdown.hide', 'calendar.countdown.show'],
    summary: ({ db, now }) => {
      // What the wall shows: the panel's own list, so the count and the next one agree with the wall.
      const shown = panelCountdowns({ db, userId: '', today: now }) ?? [];
      const next = shown[0];
      if (!next) return unset('wallStatusCountdownsNone');
      const values = { n: shown.length, name: next.label, days: next.days_left };
      return say(next.days_left <= 0 ? 'wallStatusCountdownsToday' : next.days_left === 1 ? 'wallStatusCountdownsTomorrow' : 'wallStatusCountdowns', values);
    },
  },
  {
    id: 'calendar', label: 'wallLabelEvents', icon: 'add-event', block: 'today', scope: 'calendar:keeper',
    saves: ['calendar.wall.switch'],
    summary: ({ db }) => {
      const line = wallAddsLine(db);
      return line === 'off' ? say('wallStatusEventsOff') : line === 'ready' ? say('wallStatusEventsReady') : say('wallStatusEventsCheck', {}, 'warning');
    },
  },
];
