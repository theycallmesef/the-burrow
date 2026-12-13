/** Tasks' wall setting (#49 for #23): the coin, with the asks waiting in its status. */
import { ASKS_CAP, capAsks, type WallStatus } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { parentAsks } from './koin-shop.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'coin', label: 'coinName', icon: 'coin', block: 'tasks', place: 'koin', scope: 'tasks:keeper',
    summary: ({ db, now }): WallStatus => {
      const n = parentAsks(db, now.getTime()).waiting.length;
      if (n === 0) return { key: 'wallStatusAsksNone', values: {}, tone: 'normal' };
      if (n === 1) return { key: 'wallStatusAsksOne', values: {}, tone: 'normal' };
      return { key: 'wallStatusAsks', values: { n: n > ASKS_CAP ? capAsks(n) : n }, tone: 'normal' };
    },
  },
];
