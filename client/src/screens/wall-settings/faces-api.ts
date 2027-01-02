/**
 * The Faces page's calls (run ISA wall-kit F1, ISC-11,
 * ISC-12): lane C's file. Each change answers with the whole page, so a change
 * is never followed by a second read that could land out of order. The shape
 * restates `FacesPage` in server/modules/pensieve/faces.ts; test/wall-faces.test.ts
 * holds the two the same.
 */
import { LIMITS } from '../../../../shared/limits.ts';
import { call } from '../../api.ts';

export type FacesPage = {
  library_connected: boolean;
  people: {
    id: string;
    name: string;
    names: string[];
    first_name_only: boolean;
    photo: string | null;
    face: string | null;
  }[];
  library: { id: string; name: string; face: string }[];
};

export const FACES_PATH = '/api/m/pensieve/faces';

export const facesApi = {
  page: () => call<FacesPage>(FACES_PATH),
  /** A face the photo library knows, or null for the letter. */
  choose: (userId: string, personId: string | null) =>
    call<FacesPage>(`${FACES_PATH}/${encodeURIComponent(userId)}/photo`, { method: 'PUT', body: JSON.stringify({ personId }) }),
  /** The names a title may call this person; none goes back to their first name. */
  names: (userId: string, names: string[]) =>
    call<FacesPage>(`${FACES_PATH}/${encodeURIComponent(userId)}/names`, { method: 'PUT', body: JSON.stringify({ names }) }),
};

/** A typed line of names, as the page sends it: split on commas, each trimmed, blanks dropped. */
export function namesFromLine(line: string): string[] {
  return line.split(',').map((name) => name.trim().replace(/\s+/g, ' ')).filter(Boolean);
}

/** The name the caret sits in: the part of the line between the commas around `caret`, trimmed. */
export function nameAt(line: string, caret: number): string {
  const start = line.lastIndexOf(',', caret - 1) + 1;
  const end = line.indexOf(',', caret);
  return line.slice(start, end === -1 ? line.length : end).trim();
}

/** The longest name in a typed line, counted as `maxLength` counts. */
function longestName(line: string): number {
  return Math.max(0, ...line.split(',').map((name) => name.trim().length));
}

/**
 * Whether the line may become `next`: no name in it grows past LIMITS.face_name (#295). One the line had from before
 * that limit may be kept, or shortened, but not made longer.
 */
export function namesFit(prev: string, next: string): boolean {
  return longestName(next) <= Math.max(LIMITS.face_name, longestName(prev));
}

/** A person's names as the page's one line shows them. */
export function lineFromNames(names: readonly string[]): string {
  return names.join(', ');
}
