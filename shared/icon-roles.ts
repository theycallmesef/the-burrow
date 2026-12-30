/**
 * The icon roles: every drawn icon, named for what it does, never for what it pictures, and where it shows.
 * The names are the contract look authors draw against, so renaming one breaks their looks.
 * `client/src/icons.tsx` holds the default drawing of each, and docs/ADD-A-LOOK.md must carry
 * exactly this list (verify-custom checks). A name is also a file name: lower-case letters and `-`.
 */
export const ICON_ROLES = {
  // The places in the menu.
  home: 'Today in the menu and the phone bar',
  verses: 'the Remembrall in the menu and the phone bar; the verses line on Home',
  calendar: 'the Calendar in the menu',
  map: 'the Map in the menu',
  music: 'Music in the menu',
  tasks: 'Tasks in the menu and the phone bar; Zone Mode, on the portal and the wall',
  groceries: 'Groceries in the menu; the shopping line on Home',
  screen: 'Wall settings in the menu; the TV line on Home',
  letters: 'the Owlery in the menu and the phone bar; the waiting-letters line on Home and in the perch',
  memories: 'the Pensieve in the menu',
  family: 'the family page in the menu',
  keeper: 'the Keeper’s Desk in the menu',
  place: 'any menu place with no icon of its own',
  menu: 'More in the phone bar; the "Blocks on the wall" row in Wall settings',
  // The wall's doors: the dock, and the bar behind each door.
  'wall-day': 'THE DAY door on the wall’s dock, and the bar behind it',
  'wall-family': 'the FAMILY door on the wall’s dock, and the bar behind it',
  'wall-house': 'THE HOUSE door on the wall’s dock, and the bar behind it',
  'wall-home': 'HOME in the bar behind a door on the wall; CLOSE on the wall’s photo viewer',
  // Lines on Home, and the perch.
  reading: 'the Bible reading line on Home',
  prayer: 'the prayer line on Home',
  school: 'the school line on Home',
  bank: 'the bank line on Home',
  birthday: 'the birthday line on Home',
  'wall-status': 'the Wall settings line on a Keeper’s Home',
  perch: 'the perch, with a count when something waits, muted when nothing does',
  // The rows of Wall settings.
  coin: 'the coin row in Wall settings',
  countdown: 'the countdowns row in Wall settings',
  dinner: 'the dinner row in Wall settings',
  faces: 'the faces row in Wall settings',
  note: 'the note row in Wall settings',
  'add-event': 'the calendar events row in Wall settings',
  night: 'the night hours row in Wall settings',
  // Controls and marks.
  add: 'the add-a-person button on the family page',
  edit: 'Edit on a Profile page; the copywork line on Home',
  search: 'the photo search box',
  close: 'closes a sheet, a dialog or the photo viewer; a house part that failed, on the Zone Mode wall',
  check: 'a chosen avatar or role, a saved notice; the Done button, a finished zone and a house part that worked, on the Zone Mode wall',
  move: 'the handle that drags words or a stamp on a letter',
  back: 'leaves a verse review',
  go: 'the button under Up next on Home; the end of a line in the perch',
  previous: 'the previous card or photo; back from a list of photos',
  next: 'the next card or photo; the end of a row that opens a page; a section that unfolds',
  play: 'plays music; marks a video among the photos; starts Zone Mode',
  pause: 'pauses music',
  loading: 'the Play button while the speaker is checked',
  lock: 'TV and computers locked, on the Zone Mode wall',
} as const;

export type IconRole = keyof typeof ICON_ROLES;

export const ICON_ROLE_NAMES = Object.keys(ICON_ROLES) as IconRole[];

export function isIconRole(value: unknown): value is IconRole {
  return typeof value === 'string' && Object.hasOwn(ICON_ROLES, value);
}

const GUIDE_START = '<!-- icon-roles:start -->';
const GUIDE_END = '<!-- icon-roles:end -->';

/** The guide's role list, markers included: docs/ADD-A-LOOK.md carries it verbatim. */
export function iconRolesGuide(): string {
  return [
    GUIDE_START,
    'The icon roles and where each shows (`shared/icon-roles.ts` is the source; `verify-custom` fails if this list drifts from it):',
    '',
    ...ICON_ROLE_NAMES.map((role) => `- \`${role}\`: ${ICON_ROLES[role]}`),
    GUIDE_END,
  ].join('\n');
}
