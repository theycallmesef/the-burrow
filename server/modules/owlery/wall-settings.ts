/** The Owlery's wall setting (#49 for #23): the finger-drawn note pinned beside the photo. */
import type { WallStatus } from '../../../shared/wall-settings.ts';
import type { WallSetting } from '../../module.ts';
import { noteView } from './note.ts';

/** "Edited 2 h ago", as a skin key and its number. */
export function editedStatus(updatedAt: string, now: Date): WallStatus {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(updatedAt)) / 60_000));
  if (minutes < 1) return { key: 'wallStatusNoteJust', values: {}, tone: 'normal' };
  if (minutes < 60) return { key: 'wallStatusNoteMinutes', values: { n: minutes }, tone: 'normal' };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { key: 'wallStatusNoteHours', values: { n: hours }, tone: 'normal' };
  const days = Math.floor(hours / 24);
  return days === 1 ? { key: 'wallStatusNoteDay', values: {}, tone: 'normal' } : { key: 'wallStatusNoteDays', values: { n: days }, tone: 'normal' };
}

export const wallSettings: WallSetting[] = [
  {
    id: 'note', label: 'wallLabelNote', icon: 'note', block: 'photo', place: 'note', scope: 'owlery:keeper',
    summary: ({ db, now }): WallStatus => {
      const note = noteView(db);
      return !note || note.ink.strokes.length === 0
        ? { key: 'wallStatusNoteBlank', values: {}, tone: 'normal' }
        : editedStatus(note.updated_at, now);
    },
  },
];
