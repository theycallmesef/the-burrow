/**
 * Whether a wall has a parent's save yet (#137 for #46). A wall names itself on
 * its panel reads with WALL_ID_HEADER; the server notes in memory which stamp it
 * answered to which wall (server/wall-seen.ts); a Wall settings page asks after a save.
 */

/** The header a wall sends with GET /api/panel: a random id it keeps in its own storage. */
export const WALL_ID_HEADER = 'x-burrow-wall-id';

/** What a wall's id looks like. Anything else is not noted. */
export const WALL_ID = /^[\w-]{8,64}$/;

/** `on`: a wall has read the panel at or after the save. `asleep`: none has, and none has read at all lately. */
export type WallSeen = 'waiting' | 'on' | 'asleep';

/** What `GET /api/wall-settings/seen` answers: the state, and the stamp it was judged against, to ask with again. */
export type WallSeenAnswer = { seen: WallSeen; stamp: string };
