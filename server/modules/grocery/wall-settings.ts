/** Groceries' wall setting (#49 for #23): tonight's dinner, shown at the Today block's foot. */
import type { WallStatus } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { houseDayOf } from './dinner.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'dinner', label: 'wallLabelDinner', icon: 'fork', block: 'today', place: 'dinner', scope: 'grocery:keeper',
    summary: ({ db, now }): WallStatus => {
      const row = db.query<{ dish: string }, [string]>('SELECT dish FROM grocery_dinners WHERE day = ?').get(houseDayOf(now));
      return row ? { key: 'wallStatusDinner', values: { dish: row.dish }, tone: 'normal' } : { key: 'wallStatusDinnerNone', values: {}, tone: 'normal' };
    },
  },
];
