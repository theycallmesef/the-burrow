/**
 * The profile fields a person may change, by their own role (#199): a child on their own profile, a parent on anyone's.
 * The server refuses the rest, and the Profile page's form offers no more. Account fields stay on the Keeper's Desk.
 */
export const PROFILE_FIELDS_BY_ROLE = {
  admin: ['name', 'glyph', 'title', 'birthday', 'blurb'],
  member: ['glyph', 'title'],
  guest: [],
} as const;
