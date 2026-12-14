/** Pensieve's wall settings (#49 for #23): the faces on the Today block, and the front page's night hours. */
import { WHOLE_WALL, clock12, say, unset } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { faceCounts } from './faces.ts';
import { restSummary } from './front.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'faces', label: 'wallLabelFaces', icon: 'face', block: 'today', place: 'people', scope: 'pensieve:keeper',
    summary: ({ db }) => {
      const { set, of } = faceCounts(db);
      return set === 0 ? unset('wallStatusFacesNone') : say('wallStatusFaces', { n: set, m: of });
    },
  },
  {
    // Unset, the wall still rests by its default hours; the line says so rather than "any time".
    id: 'night', label: 'wallLabelNight', icon: 'moon', block: WHOLE_WALL, scope: 'pensieve:keeper',
    summary: ({ db }) => {
      const { rest, set } = restSummary(db);
      return say(set ? 'wallStatusNight' : 'wallStatusNightDefault', { from: clock12(rest.from), to: clock12(rest.to) });
    },
  },
];
