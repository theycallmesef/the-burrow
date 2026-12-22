/** The Owlery's wall setting (#49 for #23): the finger-drawn note pinned beside the photo. */
import { say, unset, type WallStatus } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { noteView } from './note.ts';

/** "Edited 2 h ago", as a skin key and its number. */
export function editedStatus(updatedAt: string, now: Date): WallStatus {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(updatedAt)) / 60_000));
  if (minutes < 1) return say('wallStatusNoteJust');
  if (minutes < 60) return say('wallStatusNoteMinutes', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return say('wallStatusNoteHours', { n: hours });
  const days = Math.floor(hours / 24);
  return days === 1 ? say('wallStatusNoteDay') : say('wallStatusNoteDays', { n: days });
}

export const wallSettings: WallSetting[] = [
  {
    id: 'note', label: 'wallLabelNote', icon: 'note', block: 'photo', place: 'note', scope: 'owlery:keeper',
    // The wall clears the note under the same action; its own rows are left out by their actor.
    saves: ['owlery.note.clear', 'owlery.note.restore'],
    summary: ({ db, now }): WallStatus => {
      const note = noteView(db);
      return !note || note.ink.strokes.length === 0
        ? unset('wallStatusNoteBlank')
        : editedStatus(note.updated_at, now);
    },
  },
];
