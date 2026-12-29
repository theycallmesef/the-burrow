/** Groceries' wall setting (#49 for #23): tonight's dinner, shown at the Today block's foot. */
import { say, unset } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { houseDayOf } from './dinner.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'dinner', label: 'wallLabelDinner', icon: 'dinner', block: 'today', place: 'dinner', scope: 'grocery:keeper',
    saves: ['grocery.dinner.set', 'grocery.dinner.clear'],
    summary: ({ db, now }) => {
      const row = db.query<{ dish: string }, [string]>('SELECT dish FROM grocery_dinners WHERE day = ?').get(houseDayOf(now));
      return row ? say('wallStatusDinner', { dish: row.dish }) : unset('wallStatusDinnerNone');
    },
  },
];
