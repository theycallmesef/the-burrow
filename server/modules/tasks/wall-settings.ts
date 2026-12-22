/** Tasks' wall setting (#49 for #23): the coin, with the asks waiting in its status. */
import { asksWaiting, capAsks, say } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { parentAsks } from './koin-shop.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'coin', label: 'coinName', icon: 'coin', block: 'tasks', place: 'koin', scope: 'tasks:keeper',
    // Every coin tab's saves. Not `tasks.koin.request`: that is a child asking at the wall.
    saves: [
      'tasks.koin.yes', 'tasks.koin.no', 'tasks.koin.hand', 'tasks.koin.pay', 'tasks.koin.people',
      'tasks.koin.item.add', 'tasks.koin.item.edit', 'tasks.koin.item.archive',
    ],
    summary: ({ db, now }) => {
      const n = parentAsks(db, now.getTime()).waiting.length;
      return n === 0 ? say('wallStatusAsksNone') : n === 1 ? asksWaiting('wallStatusAsksOne') : asksWaiting('wallStatusAsks', { n: capAsks(n) });
    },
  },
];
