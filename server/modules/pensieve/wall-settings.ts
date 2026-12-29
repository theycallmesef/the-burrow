/** Pensieve's wall settings (#49 for #23): the faces on the Today block, and the front page's night hours. */
import { WHOLE_WALL, clock12, say, unset } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { faceCounts } from './faces.ts';
import { restSummary } from './front.ts';

export const wallSettings: WallSetting[] = [
  {
    id: 'faces', label: 'wallLabelFaces', icon: 'faces', block: 'today', place: 'people', scope: 'pensieve:keeper',
    saves: ['pensieve.face.chosen', 'pensieve.face.cleared', 'pensieve.face.names'],
    summary: ({ db }) => {
      const { set, of } = faceCounts(db);
      return set === 0 ? unset('wallStatusFacesNone') : say('wallStatusFaces', { n: set, m: of });
    },
  },
  {
    // No `saves`: nothing on the home board shows the night hours, so a save lights nothing.
    // Unset, the wall still rests by its default hours; the line says so rather than "any time".
    id: 'night', label: 'wallLabelNight', icon: 'night', block: WHOLE_WALL, scope: 'pensieve:keeper',
    summary: ({ db }) => {
      const { rest, set } = restSummary(db);
      return say(set ? 'wallStatusNight' : 'wallStatusNightDefault', { from: clock12(rest.from), to: clock12(rest.to) });
    },
  },
];
