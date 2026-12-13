/** Pensieve's wall settings (#49 for #23): the faces on the Today block, and the front page's night hours. */
import { WHOLE_WALL, clock12, type WallStatus } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { faceCounts } from './faces.ts';
import { restSummary } from './front.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'faces', label: 'wallLabelFaces', icon: 'face', block: 'today', place: 'people', scope: 'pensieve:keeper',
    summary: ({ db }): WallStatus => {
      const { set, of } = faceCounts(db);
      return set === 0
        ? { key: 'wallStatusFacesNone', values: {}, tone: 'normal' }
        : { key: 'wallStatusFaces', values: { n: set, m: of }, tone: 'normal' };
    },
  },
  {
    // Unset, the wall still rests by its default hours; the line says so rather than "any time".
    id: 'night', label: 'wallLabelNight', icon: 'moon', block: WHOLE_WALL, scope: 'pensieve:keeper',
    summary: ({ db }): WallStatus => {
      const { rest, set } = restSummary(db);
      return { key: set ? 'wallStatusNight' : 'wallStatusNightDefault', values: { from: clock12(rest.from), to: clock12(rest.to) }, tone: 'normal' };
    },
  },
];
