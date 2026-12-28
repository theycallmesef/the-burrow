/**
 * What a person may change about themselves (#199), by role: the server refuses the rest, and the Profile page's form
 * offers no more. A parent changes the same fields on anyone's profile, and the account fields on the Keeper's Desk.
 */
export const OWN_PROFILE_FIELDS = {
  admin: ['name', 'glyph', 'title', 'birthday', 'blurb'],
  member: ['glyph', 'title'],
  guest: [],
} as const;
