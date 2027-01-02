/**
 * The skin: every user-facing name The Burrow shows, as named keys.
 *
 * A screen never writes a module, role, currency or screen name as a literal.
 * It asks the skin (`word(key)` in client/src/skin.ts), so a house look can
 * rename the whole app without touching a screen. DEFAULT_SKIN holds today's
 * exact words; with no look chosen, nothing a family sees changes.
 *
 * Only user-facing text lives here. Module ids, routes, table names, file and
 * component names and GLOSSARY terms stay as they are.
 *
 * Grammar: a value carries its own article ("the Owlery"), so a look can drop
 * or change it ("Comms"). Keys starting `the` are the inline form; a screen
 * that needs it at the start of a sentence capitalises it (`Word(key)`).
 *
 * houseName, dailyTitle and coinName are the three branding words. The family
 * config (data/family.json, data/family.local.json) and the BURROW_HOUSE_NAME,
 * BURROW_DAILY_TITLE and BURROW_COIN_NAME env vars still win over the skin.
 */
export const DEFAULT_SKIN = {
  // ── branding (family config and env override these) ──
  houseName: 'The Burrow',
  dailyTitle: 'The Daily Burrow',
  coinName: 'Burrow Koin',

  // ── the front page's dateline: {volume} (a roman numeral), {number} (the day of the year), {edition} (Morning, Afternoon, Evening) ──
  frontIssue: 'Vol. {volume} · No. {number}',
  frontEdition: '{edition} edition',

  // ── the currency ──
  /** The coin's short name, as in "12 Koin to spend". */
  coin: 'Koin',
  /** The place the coin is spent. */
  theShop: 'the shop',

  // ── roles ──
  keeper: 'Keeper',
  keepers: 'Keepers',
  theKeeper: 'the Keeper',
  /** Possessive, inline: "the Keeper's desk". */
  theKeepersPossessive: "the Keeper's",
  theKeepersDesk: "the Keeper's Desk",
  /**
   * A module's own parent desk, in a scope label: "Tasks · keeper's desk".
   * Its own key, not derived from `keeper`: lower-casing would mangle a role
   * word that is a proper noun. A look that renames `keeper` sets this too.
   */
  keepersDesk: "keeper's desk",

  // ── modules ──
  tasks: 'Tasks',
  zoneMode: 'Zone mode',
  /** Inline, mid-sentence: "Start zone mode". */
  zoneModeInline: 'zone mode',
  pensieve: 'Pensieve',
  thePensieve: 'the Pensieve',
  /** The photo memories' tag line, inline: "on this day". */
  onThisDay: 'on this day',
  owlery: 'Owlery',
  theOwlery: 'the Owlery',
  /** The Owlery's message, inline: "Send a letter". */
  letter: 'letter',
  letters: 'letters',
  /** The bird that carries a letter, inline: "your owl". */
  owl: 'owl',
  owls: 'owls',
  /** One owl with its own article, inline: "an owl flew" (a look's bird may take "a"). */
  anOwl: 'an owl',
  // ── the Owlery's flavour sentences: one whole line per key, so a look rewrites the line, not a pronoun. {letter} is the `letter` word. ──
  /** The first visit: the label over the messenger's name. */
  owleryNameAsk: 'And her name?',
  /** The first visit: the hint under the name. */
  owleryNameHint: 'She will carry every {letter} you ever send. Choose well.',
  /** The first visit: the button that claims the messenger. */
  owleryClaim: "She's mine ❧",
  /** The first visit: the quiet line under the card. */
  owleryVisit: 'You can visit her whenever you like. She likes that.',
  // ── the Owlery's server refusals, read at request time. {name} is the messenger's name. ──
  /** A portrait number outside the four. */
  owleryRefusePortrait: 'choose one of the four owls',
  /** A claim or rename with no name at all. */
  owleryRefuseNoName: 'give her a name',
  /** A name too long or blank. */
  owleryRefuseNameLength: 'an owl name must be between 1 and 40 characters',
  /** Claiming a second messenger. */
  owleryRefuseClaimed: 'this person already has an owl',
  /** Sending with no letter at all. */
  owleryRefuseNoCargo: 'say what the owl should carry',
  /** Sending before claiming a messenger. */
  owleryRefuseNoOwl: 'choose your owl first',
  /** Sending while the messenger is still out; {name} is the messenger's, {letter} the `letter` word. */
  owleryRefuseAway: "{name} is still away — she can carry the next {letter} when she's home",
  /** A Keeper editing a messenger that does not exist (a 404). */
  owleryRefuseNoSuchOwl: 'no such owl',
  /** Feeding or preening before there is a messenger. */
  owleryRefuseCare: 'claim an owl first',
  // ── the mailbox (#103). {name} is the messenger's (or a person's); {letter}, {letters}, {owl}, {Owl}, {anOwl} and {AnOwl} are the look's words. ──
  /** The aria-label on the messenger's status row. */
  owleryStatusLabel: "{name}'s flight status",
  /** The bold word while the messenger is out. */
  owleryAwayTag: 'Away',
  /** After the bold word, past " — ": {name} is who the letter is going to. */
  owleryAwayLine: 'flying your {letter} to {name}.',
  /** The bold word while the messenger is home. */
  owleryHomeTag: 'Home.',
  /** After the bold home word. */
  owleryHomeLine: 'Ready to fly.',
  /** The badge on the portrait when the messenger came home needing feeding. */
  owleryBadgeHungry: '🍖',
  /** The badge on the portrait when the messenger came home needing preening. */
  owleryBadgeRuffled: '🪮',
  /** The aria-label on the flying messenger while it is out. */
  owleryAwayFlightLabel: '{Owl} in flight',
  /** Under the flying messenger while it is out. */
  owleryAwayBack: "She'll be home when the {letter} is delivered.",
  /** The notice that a letter is on its way in. */
  owleryIncoming: '{AnOwl} is winging its way to you…',
  /** Under the on-its-way notice. */
  owleryIncomingSub: "You'll know whose when it lands.",
  /** The heading over unopened letters. */
  owlerySealedHeading: 'Sealed {letters}',
  /** An unopened letter's row: {when} is when it arrived, {carrier} the messenger that carried it. */
  owlerySealedRow: 'landed {when} · carried by {carrier}',
  /** The button that opens an unopened letter. */
  owleryOpenSeal: 'Break the seal',
  /** The heading over letters sent to the whole family. */
  owleryEveryoneHeading: 'To everyone',
  /** The banner on a letter to the whole family (mailbox and wall); {name} is the sender. */
  owleryEveryoneSeal: '❧ To everyone · from {name} ❧',
  /** The mailbox's send button. */
  owlerySend: '✒ Send a {letter}',
  /** The mailbox's button to the kept letters; {n} is how many. */
  owleryChestDoor: 'The keepsake chest · {n}',
  // ── the care corner (#103). Every status line starts with "{name} " (the Family page shows the rest). ──
  /** The care corner's aria-label. */
  owleryCareLabel: "{name}'s corner",
  owleryCareResting: '{name} is resting',
  owleryCareHungryRuffled: '{name} came home hungry and ruffled',
  owleryCareHungry: '{name} came home hungry',
  owleryCareRuffled: '{name} is ruffled',
  owleryCareContent: '{name} is content',
  /** Under a content messenger's status. */
  owleryCareAnyway: '{name} would love one anyway',
  /** The feed button, its aria-label and its busy state. */
  owleryFeed: 'Feed',
  owleryFeedLabel: 'Give {name} a treat',
  owleryFeeding: 'Feeding…',
  /** The preen button, its aria-label and its busy state. */
  owleryPreen: 'Preen',
  owleryPreenLabel: 'Preen {name}',
  owleryPreening: 'Preening…',
  /** The notices when feeding or preening could not reach the server; {owl} is the look's messenger word. */
  owleryFeedFailed: 'the treat did not reach your {owl}',
  owleryPreenFailed: 'your {owl} could not be preened',
  owleryTreatJar: '🫙 The treat jar is full — it always is.',
  /** The trinket shelf's heading and aria-label. */
  owleryShelf: 'Trinket shelf',
  owleryShelfLabel: "{name}'s trinket shelf",
  /** Under an earned trinket: {n} is the count it came at. */
  owleryTrinketAt: 'at {n} {letters}',
  /** The next trinket: {trinket} is its name, {n} how many more, {letters} the word for that many (one letter, two letters). */
  owleryTrinketNext: '{trinket} · {n} more {letters}',
  /** Before the first trinket: {n} is the count it comes at. */
  owleryFirstTrinket: 'Her first trinket comes at {n} {letters}.',
  /** {n} is how many letters the messenger has delivered. */
  owleryCareFlights: '{name} has flown {n} {letters}',
  /** The trinkets the server names, each with its glyph. */
  owleryTrinketRibbon: 'a ribbon',
  owleryTrinketRibbonGlyph: '🎀',
  owleryTrinketFeather: 'a feather',
  owleryTrinketFeatherGlyph: '🪶',
  owleryTrinketBell: 'a little bell',
  owleryTrinketBellGlyph: '🔔',
  owleryTrinketGoldenFeather: 'a golden feather',
  owleryTrinketGoldenFeatherGlyph: '✨',
  // ── the Family page and the wall's post panel (#103) ──
  /** A Family card's send button while the messenger is out. */
  owleryFamilyAway: '{name} is out carrying a {letter} — back soon',
  /** A Family card's messenger line: {status} is the care status after the name, {n} the count. */
  owleryFamilyFlown: '{status} · {n} {letters} flown',
  /** The wall's post panel: a letter on its way to {name}. */
  owleryWallFlight: '{AnOwl} is winging its way to {name}…',
  /** The wall's post panel, at the foot. */
  owleryWallQuiet: 'Sealed {letters} stay sealed. The wall only ever knows that {anOwl} flew.',
  // ── compose (#104). {name} is the messenger's; {Letter} the `letter` word capitalised; {owls} the `owls` word. ──
  /** The notice when the letter has no room left. */
  owleryComposeFull: 'The parchment is full — this {letter} is ready to fly.',
  /** The notice when the letter went but the mailbox could not be read after. */
  owleryComposeSentNotOpen: 'The {letter} is flying, but the mailbox did not open yet.',
  /** The aria-label on the writing surface. */
  owleryComposeSurface: '{Letter} parchment',
  /** The bold line on who can read the post. */
  owleryComposeWhoReads: 'Mommy and Daddy can read the post.',
  /** After the bold line. */
  owleryComposeHouseRule: 'That is the house rule, said out loud — the {owls} keep everything else to themselves.',
  /** Under the compose card: how long the messenger takes. */
  owleryComposeTakes: '{name} takes somewhere between two and ten minutes. She has her ways.',
  // ── reading a letter (#104). {name} is the reader's. ──
  /** The aria-label on an unopened letter's page. */
  owleryReadSealedLabel: 'A sealed {letter} for {name}',
  /** The button on an unopened letter. */
  owleryReadBreakSeal: 'Break the seal ❧',
  /** Under an unopened letter. */
  owleryReadWaited: 'It waited, sealed, until you came.',
  /** The notice when opening a letter failed. */
  owleryReadSealFailed: 'the seal did not open',
  /** The reply button on an opened letter. */
  owleryReadReply: 'Send one back ❧',
  /** Under an opened letter. */
  owleryReadKept: 'It settles into your keepsake chest on its own.',
  // ── the keepsake chest (#104). {name} is whose chest it is. ──
  /** The chest page's aria-label. */
  owleryChestLabel: "{name}'s keepsake chest",
  /** The chest page's heading. */
  owleryChestTitle: 'The keepsake chest',
  /** The aria-label on the row of filters (All, From …, You sent). */
  owleryChestFilter: 'Filter the keepsake chest',
  /** While the kept letters are read. */
  owleryChestOpening: 'The chest is opening…',
  /** At the foot: {n} kept, {letters} the word for that many (one letter, two letters). */
  owleryChestGrows: '{n} {letters}. This chest only grows.',
  /** The notice when the chest could not be read. */
  owleryChestFailed: 'the chest did not open',
  // ── sent letters (#104). {name} is who it went to, {carrier} the messenger, {when} the day it arrived. ──
  /** A sent letter to the whole family, still on its way. */
  owlerySentFlyingEveryone: 'Flying to everyone…',
  /** A sent letter still on its way to one person. */
  owlerySentFlying: 'Flying to {name} — {carrier} has her ways',
  /** A sent letter that arrived and is unopened; {when} is "today", "yesterday" or "3 days ago". */
  owlerySentLanded: 'Landed {when} — still sealed',
  /** A sent letter to the whole family, delivered. */
  owlerySentEveryone: 'Sent to everyone',
  /** When nothing has been sent yet. */
  owlerySentEmpty: 'No {letters} have flown from your {owl} yet.',
  /** The corner of the portal that says when something waits (the side menu's foot, a phone's top right), inline. */
  thePerch: 'the Perch',
  // ── the perch's lines: one whole line per key. Each may hold {n} (how many letters wait), {letter}, {letters} (agrees with {n}), {thePerch}, {ThePerch}, {theOwlery} and {TheOwlery}. ──
  /** The trigger's accessible label when letters wait; the popover's line, with its {n}, is read after it unless this says {n} itself. */
  perchWaiting: 'Open {ThePerch}; something waits',
  /** The trigger's accessible label when nothing waits. */
  perchQuiet: 'Open {ThePerch}; all is well',
  /** The open perch's line for one letter; a tap goes to the Owlery. */
  perchLettersOne: '{n} {letter} waits in {theOwlery}',
  /** The same line for two or more. */
  perchLetters: '{n} {letters} wait in {theOwlery}',
  /** The open perch when nothing waits, beside the look's mascot. */
  perchEmpty: 'Nothing waits. All is well.',
  theMap: "the Marauder's Map",
  /** The map's short name, inline: "the Map · lights · spells". */
  theMapShort: 'the Map',
  /** The family map screen's title, inline. */
  theFamilyMap: 'the Family Map',
  /** Who presents the map, above its title. */
  mapPresenters: 'Messrs. Moony · Wormtail · Padfoot · Prongs',
  /** The map editor's notice when a device goes back to the unsorted drawer; {name} is the device. */
  mapInDrawer: '{name} waits in the drawer.',
  /** The verb for using a spell, inline: "tap to cast" (Word('cast') for "Cast Lumos"). */
  cast: 'cast',
  /** The act of a spell under way, inline: "casting…". */
  casting: 'casting',
  /** Where the spells are kept, inline: "6 in the book". */
  book: 'book',
  spell: 'spell',
  spells: 'spells',
  spellbook: 'spellbook',
  candle: 'candle',
  candles: 'candles',
  remembrall: 'Remembrall',
  theRemembrall: 'the Remembrall',
  theIlluminator: 'the Illuminator',
  theCalendar: 'the Calendar',
  music: 'Music',
  groceries: 'Groceries',

  // ── the task moments: a finished day and an empty one (a look may add a mascot beside them, see Mascot.tsx) ──
  /** A person's finished day, short, under her ring and over her list. */
  tasksDone: 'All done!',
  /** The cheer on her wall column when every task is ticked; {name} is hers (a look may leave it out). */
  tasksDoneCheer: 'Every task today, {name}. Your ring is gold.',
  /** Short: a person with nothing due today, under her ring. */
  tasksNone: 'Nothing today',
  /** Her wall column when nothing is on her list. */
  tasksEmpty: 'Nothing on your list today.',
  /** On a child's list at the wall, before the number of coins today's ticks paid her: "earned today 6". One short line. */
  tasksEarnedToday: 'earned today',

  // ── the kitchen wall ──
  /** The line under the house name in the wall's header, in capitals (the wall forces them only while the weather place is on, so write them); one short line of about the default's length. The date or the lost-connection notice takes its place when either needs it. */
  wallHeaderLine: 'FAMILY PORTAL',

  // ── navigation labels (served by the server's navigation()) ──
  navHome: 'Home',
  navCalendar: 'The Calendar',
  navRemembrall: 'Remembrall',
  navOwlery: 'The Owlery',
  navMusic: 'Music',
  navTasks: 'Tasks',
  navGroceries: 'Groceries',
  navPensieve: 'Pensieve',
  navMap: "Marauder's Map",
  navFamily: 'Family',
  navWall: 'The kitchen wall',
  navKeeper: 'Keeper',

  // ── the phone dock's short labels ──
  dockHome: 'Today',
  dockRemembrall: 'Anki',
  dockOwlery: 'Letters',

  // ── wall settings: the hub's words (#23). Group headings are named by block; the Tasks block's heading is the `tasks` word. ──
  wallSettingsSubline: 'Settings for the wall',
  wallSettingsKeeperSubline: 'Settings you keep',
  /** The back link at the top of every setting page. */
  wallBack: 'Wall settings',
  wallSettingsUnreachable: '{house} could not be reached. Try again.',
  /** On a setting's page after a save (#137): no wall has it yet, a wall has it, and no wall has read lately (the save stands). */
  wallSeenWaiting: 'Waiting for the wall…',
  wallSeenOn: 'On the wall now',
  wallSeenAsleep: 'No wall is awake right now',
  wallGroupHeader: 'Header',
  wallGroupToday: 'Today',
  wallGroupMusic: 'Music',
  wallGroupPhoto: 'Beside the photo',
  wallGroupVerse: 'Verse',
  wallGroupDock: 'Dock',
  wallGroupWall: 'Whole wall',
  wallWhereToday: 'on the left',
  wallWhereTasks: 'middle',
  wallWherePhoto: 'the note',
  wallWhereWall: 'outer edge',
  wallDrawingLabel: 'Drawing of the kitchen wall. Lit: {lit}.',
  wallDrawingCaption: 'Lit: parts of the wall with a setting. A box marks an exact spot.',
  wallDrawingCaptionKeeper: 'Lit: what you can change.',
  wallBlockPhoto: 'Photo',
  wallPlaceNote: 'Note',
  wallPlaceDinner: 'Dinner',
  wallLabelFaces: 'Faces',
  wallLabelCountdowns: 'Countdowns',
  wallLabelDinner: 'Dinner',
  wallLabelNight: 'Night hours',
  wallLabelEvents: 'Adding events at the wall',
  wallLabelNote: 'The note',
  wallKoinAsks: 'Asks',
  wallKoinGive: 'Give or take',
  wallKoinPay: 'What jobs pay',
  wallKoinEarners: 'Who earns {coin}',
  wallKoinAsksSub: 'what the kids asked for',
  wallKoinAsksSubEmpty: 'nothing waiting',
  wallKoinAsksSubWaiting: '{n} waiting for you',
  wallKoinTabWaiting: 'waiting',
  wallKoinGiveSub: '{coin} by hand',
  wallKoinPaySub: 'in whole {coin}',
  wallKoinEarnersSub: 'the kids a parent switches on',
  wallOpeningAsks: 'Opening the asks…',
  wallOpeningGive: 'Opening the kids’ {coin}…',
  wallOpeningPay: 'Opening what jobs pay…',
  wallOpeningEarners: 'Opening who earns…',
  wallOpeningShop: 'Opening {shop}…',
  wallOpeningFaces: 'Opening the faces…',
  wallOpeningCountdowns: 'Opening the countdowns…',
  wallReadingNote: 'Reading the note.',
  wallReadingNight: 'Reading the night hours…',
  wallReadingDinner: 'Reading the days ahead…',
  wallCalendarAccount: "The wall's Google account",
  wallCalendarMay: 'The wall may add events',
  wallNoteOnWall: 'On the wall now',
  wallNoteCleared: 'The last note cleared',
  // ── Blocks on the wall (#116 for #45): the core setting that hides a whole block. Block names are the group keys. ──
  wallLabelBlocks: 'Blocks on the wall',
  wallBlocksLead: 'Hide a block your family does not use. The blocks left grow into its space. The header and the doors always show.',
  wallBlocksOn: 'On the wall',
  wallBlocksOff: 'Hidden',
  wallBlocksGrown: 'On the wall · grown',
  wallBlocksLockPartner: 'The block above or below it is hidden, so this one stays',
  wallBlocksLockSecond: 'This one stays: enough is hidden already',
  /** Under the switch of a block whose source is not set up (#120): why, then the two ways out. */
  wallBlocksSetUpToday: 'No calendar yet: hide it, or connect one',
  wallBlocksSetUpMusic: 'No speakers yet: hide it, or connect Home Assistant',
  wallBlocksSetUpPhoto: 'No photo library yet: hide it, or connect one',
  wallBlocksSetUpVerse: 'No verses yet: hide it, or add verses',
  wallBlocksSaveFailed: 'Not saved. Try again.',
  wallReadingBlocks: 'Reading the blocks…',
  // ── What a hidden block means (#118): the preview on the setting page, the greyed hub drawing, the warning status. ──
  wallBlocksDrawingLabel: 'Drawing of the kitchen wall as it will look. {status}.',
  wallBlocksDrawingCaption: 'The wall as these switches make it.',
  wallDrawingHidden: 'Grey: hidden from the wall.',
  wallDrawingHiddenBlock: '{block} · hidden',
  wallBlocksDrawingGrown: '{block} · grown',
  wallStatusNotOnWall: 'Not on the wall · {block} is hidden',
  // ── wall settings: live status lines. {n}, {m}, {name}, {from}, {to}, {dish} are filled in by the hub. ──
  wallStatusAsks: '{n} asks waiting',
  wallStatusAsksOne: '1 ask waiting',
  wallStatusAsksNone: 'Nothing waiting',
  wallHomeCalm: 'All set',
  wallStatusFaces: '{n} of {m} faces set',
  wallStatusFacesNone: 'No faces set yet',
  wallStatusCountdowns: '{n} showing · next: {name}, {days} days',
  wallStatusCountdownsTomorrow: '{n} showing · next: {name}, tomorrow',
  wallStatusCountdownsToday: '{n} showing · next: {name}, today',
  wallStatusCountdownsNone: 'None yet · add one',
  wallStatusDinner: 'Tonight: {dish}',
  wallStatusDinnerNone: 'Tonight: not set',
  wallStatusNight: 'Front page rests {from} – {to}',
  wallStatusNightDefault: 'Front page rests {from} – {to} · default',
  wallStatusEventsReady: 'On · wall account ready',
  wallStatusEventsCheck: 'On · wall account needs checking',
  wallStatusEventsOff: 'Off',
  wallStatusNoteBlank: 'Blank',
  wallStatusNoteJust: 'Edited just now',
  wallStatusNoteMinutes: 'Edited {n} min ago',
  wallStatusNoteHours: 'Edited {n} h ago',
  wallStatusNoteDay: 'Edited 1 day ago',
  wallStatusNoteDays: 'Edited {n} days ago',
  wallStatusBlocksAll: 'All showing',
  wallStatusBlocksOne: '{a} hidden',
  wallStatusBlocksTwo: '{a} and {b} hidden',
  wallStatusBlocksThree: '{a}, {b} and {c} hidden',
  /** Follows the line above, once per showing block whose source is not set up (#120). */
  wallStatusBlocksNotSetUp: '{block} has nothing to show',

  // ── people ──
  /** The accessible name of the neutral mark a person wears when their badge is not in the look. */
  avatarBadge: 'Badge',
  /** The avatar picker. */
  profileAvatar: 'Avatar',
  avatarChange: 'Change avatar',
  avatarClose: 'Close the choices',
  avatarBadges: 'Badges',
  avatarEmoji: 'Emoji',
  avatarAny: 'Any other emoji',
  avatarAnyHint: 'Type or paste one.',
  avatarAnyBad: 'That is not one emoji. Type just one.',
  avatarBadgeMissing: 'This badge belongs to another look. Keep it, or choose a new avatar.',
  /** The family page. The line under a name says a parent, or a child's place among the children. */
  familyPageTitle: 'The Family',
  familyPageSubline: 'everyone who lives here',
  familyOpenProfile: "Open {name}'s profile",
  familyLineParent: 'keeper of the burrow',
  familyLineChild1: 'the first',
  familyLineChild2: 'the second',
  familyLineChild3: 'the third',
  familyLineChild4: 'the fourth',
  familyLineChild5: 'the fifth',
  familyLineChild6: 'the littlest',
  familyLineChildMore: 'one of the kids',
  familyOwleryOpening: '{TheOwlery} is opening…',
  familyOwleryFailed: '{TheOwlery} could not open — try again soon',
  familyAdd: 'Add someone',
  familyAddSub: 'A new person in the family',
  /** Its add form. `{n}` is the longest username or the shortest password, `{reason}` the server's own words. */
  familyAddHeading: 'Who is joining the family?',
  familyNameTaken: 'This name is already used here. If the person is archived, bring them back instead.',
  familyNameUnusable: 'Use at least one letter from A to Z, or a number, in the name.',
  familyRole: 'Parent or child?',
  familyRoleParent: 'Parent',
  familyRoleChild: 'Child',
  familyRoleHint: 'A parent can change everything here. A child cannot.',
  familySignIn: 'Signing in',
  familySignInLead: 'They sign in with these. Only the username can be looked up later, so tell them the password.',
  familyUsername: 'Username',
  familyUsernameHint: 'Small letters, numbers and dots, like first.last. Up to {n}.',
  familyUsernameBad: 'Use small letters, numbers and dots, like first.last.',
  familyUsernameTaken: 'Someone already has this username. Choose another.',
  familyPassword: 'First password',
  familyPasswordHint: 'At least {n} characters.',
  familyPasswordShort: 'Too short. Use at least {n} characters.',
  familyPasswordShow: 'Show',
  familyPasswordHide: 'Hide',
  familyAddSave: 'Add to the family',
  familyAdding: 'Adding…',
  familyAddFailed: 'Not added. Try again.',
  familyAddRefused: 'Not added: {reason}.',
  /** Who has left the household, folded at its foot, for parents. `familyArchived` is also their state on the Keeper's
   *  Desk, and `{familyArchived}` in the archive confirmation. */
  familyArchived: 'Archived',
  familyArchivedLead: 'People who no longer live here. Everything they did is kept.',
  familyBringBack: 'Bring back',
  familyBringBackLabel: 'Bring back {name}',
  familyBringingBack: 'Bringing back…',
  familyBroughtBack: '{name} is back in the family.',
  familyBringBackFailed: '{name} could not be brought back. Try again.',
  familyBringBackRefused: '{name} could not be brought back: {reason}.',
  /** A person's Profile page. `{name}` is theirs, but in the owl line it is their messenger's. */
  profileBack: '← back to the family',
  profileEdit: 'Edit',
  profileEditLabel: "Edit {name}'s profile",
  profileFacts: 'Their facts',
  profileBirthday: 'Birthday',
  profileJoined: 'Joined',
  profileOwlLine: 'Their {owl} is {name}',
  profileMemorisation: 'Memorisation',
  profileVersesKnown: 'Verses known',
  profileDueToday: 'Due today',
  profileStudiedToday: 'Studied today',
  profileStudied: '{reviews} reviews · {minutes} min',
  profileStudiedShort: '{reviews} reviews · under a minute',
  profileSendLetter: '✉ Send a {letter}',
  profileLettersBetween: '{Letters} between you',
  profileLetterFrom: 'From {name}',
  profileLetterTo: 'To {name}',
  profileActivity: 'What I’ve been up to',
  profileActivityNone: 'Nothing to count here this week.',
  profileHeading: "{name}'s family profile",
  profileOpening: 'Opening a family profile',
  profileOpenFailed: 'That profile did not open.',
  profileNotFound: 'Family profile not found',
  profileNobody: 'Nobody by that name lives in {houseName}.',
  profileSaved: 'Saved.',
  profileAdded: '{name} is in the family.',
  /** Its edit form. `{n}` is the longest title, `{reason}` the server's own words. */
  profileEditHeading: 'Edit profile',
  profileEditOwnHeading: 'Edit your profile',
  profileName: 'Name',
  profileNameNeeded: 'Type a name.',
  profileTitle: 'Title',
  profileTitleHint: 'Shown under the name. Up to {n} characters.',
  /** For a title, a name or a few words. */
  profileTitleLong: 'Too long. Use up to {n} characters.',
  /** Under a name or a few words close to the limit, here and on the Keeper's Desk. `{n}` is how many more fit. */
  profileCharsLeft: '{n} left',
  /** On the Keeper's Desk, for a name or a few words kept from before the limits. `{n}` is the limit. */
  deskNameOver: 'Name is longer than {n}: shorten it',
  deskBlurbOver: 'A few words are longer than {n}: shorten them',
  profileBirthdayBad: 'That is not a whole date. Fill it in, or clear it.',
  profileBlurb: 'A few words',
  /** Under a child's own form, which has only their avatar and title. */
  profileChildNote: 'A parent can change your name, birthday and few words.',
  profileSave: 'Save',
  profileSaving: 'Saving…',
  profileCancel: 'Cancel',
  profileSaveFailed: 'Not saved. Try again.',
  profileSaveRefused: 'Not saved: {reason}.',
  /** Archiving, at the foot of a parent's form. `{n}` is how many asks they have waiting,
   *  `{coin}` the house's coin and `{familyArchived}` the name of the section they move to. */
  profileArchive: 'Archive',
  profileArchiveLead: 'No longer lives here? Archiving keeps everything they did.',
  profileArchiveSelf: 'You cannot archive yourself. Only another parent can.',
  profileArchiveAsk: 'Archive {name}?',
  profileArchiveWhat: 'They leave the family page, the wall and every list, and can no longer sign in. Everything they did is kept.',
  profileArchiveAsks: 'Their {n} waiting asks are cancelled, and they get back the {coin} held for them.',
  profileArchiveAsksOne: 'Their 1 waiting ask is cancelled, and they get back the {coin} held for it.',
  profileArchiveUndo: 'You can bring them back from {familyArchived}, at the foot of the family page.',
  profileArchiveKeep: 'Keep them here',
  profileArchiving: 'Archiving…',
  profileArchiveFailed: 'Not archived. Try again.',
  profileArchiveRefused: 'Not archived: {reason}.',
  profileArchivedDone: '{name} is archived.',
} as const;

export type SkinKey = keyof typeof DEFAULT_SKIN;

/** The three branding words: the family config and env set them over any skin. */
export type HouseBranding = Record<'houseName' | 'dailyTitle' | 'coinName', string>;
export type Skin = Record<SkinKey, string>;

/**
 * Every skin the house can wear, by name. `default` is today's words; a look
 * pack adds its own (a skin missing a key fails verify-custom, and falls back
 * to the default word at run time).
 */
export const SKINS: Record<string, Partial<Record<string, unknown>>> = { default: DEFAULT_SKIN };

export const SKIN_KEYS = Object.keys(DEFAULT_SKIN) as SkinKey[];

/**
 * The default-skin words that name a module or a role. `verify-custom` fails
 * when one of these is written as a literal in client code (case-sensitive,
 * whole word, JSX text joined across elements), so a screen can never bypass
 * the skin for them again. Left out on purpose: "Music" (also the plain noun,
 * "Music is playing") and "Zone mode" (the client quotes Pat's spoken line,
 * which is a zone setting the family edits, not a skin word). Plain nouns that
 * double as ids or ordinary things stay out as single words: "letter" and
 * "owl" (guarded as Owlery phrases below), "candle" (a candle on the table),
 * "book", "shop".
 */
export const GUARDED_WORDS = [
  'Burrow',
  'Koin',
  'Keeper',
  'Keepers',
  'Pensieve',
  'Owlery',
  "Marauder's Map",
  'The Map',
  'the Map',
  'Family Map',
  'Prongs',
  'Perch',
  'Remembrall',
  'Illuminator',
  'Calendar',
  'Groceries',
  'Tasks',
  'spells',
  'Spells',
  'candles',
  'Candles',
  'cast',
  'Cast',
  'casting',
  // The Owlery's object words, as phrases: alone, "letter" is also the alphabet's
  // ("first letters", "Delete the last letter") and "owl" a word key.
  'a letter',
  'your letter',
  'letters wait',
  'letters flown',
  'Sealed letters',
  'Sent letters',
  'an owl',
  'An owl',
  'your owl',
  'owls',
] as const;

/**
 * Phrases (the default look's own copy) written straight into client code: a
 * look cannot reword (the look-phrases census, owner #24, counts them). Same
 * whole-word match as GUARDED_WORDS, but case-insensitive: list each phrase once, lowercase.
 * Seeded with the Comms first-visit lines, then the Owlery's own words, the perch's and some of the wall's lines. Left out
 * on purpose: "ruffled" and "hungry" alone (also the owl's care-state ids,
 * `'hungry ruffled'`), so the copy around them is listed instead.
 */
export const LOOK_PHRASES = [
  'her name',
  'she will carry',
  "she's mine",
  'visit her',
  // The Owlery
  'has her ways',
  'break the seal',
  'the parchment',
  'keepsake chest',
  'winging',
  'ready to fly',
  'preen',
  'preening',
  'preened',
  'is ruffled',
  'came home hungry',
  'still sealed',
  'treat jar',
  'chest only grows',
  'is flying, but',
  'have flown from',
  'flying to everyone',
  'sealed, until',
  // The perch. Its letters line is all nouns from the skin around "waits in", so those two are listed bare on
  // purpose, plain as they are: any other line that says them takes a skin key too (`mapInDrawer`).
  'something waits',
  'nothing waits',
  'all is well',
  'waits in',
  'wait in',
  // The kitchen wall: the header's line and a child's list
  'family portal',
  'earned today',
] as const;

/** The navigation label key for each module id (and the shell's own doors). */
export const NAV_KEYS: Record<string, SkinKey> = {
  '/': 'navHome',
  calendar: 'navCalendar',
  scriptorium: 'navRemembrall',
  owlery: 'navOwlery',
  music: 'navMusic',
  tasks: 'navTasks',
  grocery: 'navGroceries',
  pensieve: 'navPensieve',
  map: 'navMap',
  '/family': 'navFamily',
  '/wall-settings': 'navWall',
  '/admin': 'navKeeper',
};

/** The title key for each module id: the module's own name, as a heading shows it. */
export const TITLE_KEYS: Record<string, SkinKey> = {
  calendar: 'theCalendar',
  scriptorium: 'theRemembrall',
  owlery: 'theOwlery',
  music: 'music',
  tasks: 'tasks',
  grocery: 'groceries',
  pensieve: 'pensieve',
  map: 'theMap',
};

/** The role words: what a look calls the parent who keeps the house (their limit: `SKIN_KIND_LIMITS` in shared/limits.ts). */
export const ROLE_KEYS: readonly SkinKey[] = ['keeper', 'keepers', 'theKeeper', 'theKeepersPossessive', 'theKeepersDesk', 'keepersDesk'];

/** The currency words beside the house's coin name: its short form and where it is spent (their limit: `SKIN_KIND_LIMITS`). */
export const CURRENCY_KEYS: readonly SkinKey[] = ['coin', 'theShop'];

/** A `{placeholder}` in a skin word; the name is its first group. */
export const PLACEHOLDER = /\{(\w+)\}/g;

/** The `{placeholders}` a word carries, each once, in order. */
export function placeholdersOf(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]!))];
}

/** The skin word a placeholder stands for (`{letter}`, `{Letter}`, `{theOwlery}`), or null for a value (`{name}`, `{n}`). */
export function skinWordOf(placeholder: string): SkinKey | null {
  const key = placeholder.charAt(0).toLowerCase() + placeholder.slice(1);
  return key in DEFAULT_SKIN ? (key as SkinKey) : null;
}

/** The Owlery lines shown through `owleryWords` (client/src/screens/Owlery.tsx), which fills the look's letter and messenger words in each. */
export const OWLERY_LINES: readonly SkinKey[] = [
  'owleryAwayBack', 'owleryAwayFlightLabel', 'owleryAwayLine', 'owleryCareAnyway', 'owleryCareContent', 'owleryCareFlights',
  'owleryCareHungry', 'owleryCareHungryRuffled', 'owleryCareLabel', 'owleryCareResting', 'owleryCareRuffled', 'owleryChestDoor',
  'owleryChestFailed', 'owleryChestFilter', 'owleryChestGrows', 'owleryChestLabel', 'owleryChestOpening', 'owleryChestTitle',
  'owleryComposeFull', 'owleryComposeHouseRule', 'owleryComposeSentNotOpen', 'owleryComposeSurface', 'owleryComposeTakes',
  'owleryComposeWhoReads', 'owleryEveryoneHeading', 'owleryEveryoneSeal', 'owleryFamilyAway', 'owleryFamilyFlown', 'owleryFeedFailed',
  'owleryFeedLabel', 'owleryFirstTrinket', 'owleryHomeLine', 'owleryIncoming', 'owleryIncomingSub', 'owleryOpenSeal', 'owleryPreenFailed',
  'owleryPreenLabel', 'owleryReadBreakSeal', 'owleryReadKept', 'owleryReadReply', 'owleryReadSealFailed', 'owleryReadSealedLabel',
  'owleryReadWaited', 'owlerySealedHeading', 'owlerySealedRow', 'owlerySend', 'owlerySentEmpty', 'owlerySentEveryone', 'owlerySentFlying',
  'owlerySentFlyingEveryone', 'owlerySentLanded', 'owleryShelfLabel', 'owleryStatusLabel', 'owleryTrinketAt', 'owleryTrinketNext',
  'owleryWallFlight', 'owleryWallQuiet',
];

const OWLERY_WORDS = ['letter', 'Letter', 'letters', 'owl', 'owls', 'Owl', 'anOwl', 'AnOwl'];
const PERCH_WORDS = ['n', 'letter', 'letters', 'thePerch', 'ThePerch', 'theOwlery', 'TheOwlery'];

/**
 * The placeholders a look may add to `key` although its default does not carry them: those the code that shows it
 * always fills. `{surname}` is filled in every word of a look as the server reads it.
 */
export function addablePlaceholders(key: SkinKey): readonly string[] {
  // client/src/App.tsx perchWords fills these in every perch line.
  if (key.startsWith('perch')) return ['surname', ...PERCH_WORDS];
  // server/modules/owlery/words.ts refusalWords fills the letter word in every refusal.
  if (key.startsWith('owleryRefuse')) return ['surname', 'letter'];
  if (OWLERY_LINES.includes(key)) return ['surname', ...OWLERY_WORDS];
  return ['surname'];
}

/**
 * Whether a look may leave `placeholder` out of `key`: a look's own word it may as well write out ("your droid" for
 * "your {owl}"), and the dateline's volume (client/src/wall/front/front.ts fillIssue, the year as a roman numeral).
 * Every value (`{name}`, `{n}`, `{when}`) stays.
 */
export function mayDropPlaceholder(key: SkinKey, placeholder: string): boolean {
  return skinWordOf(placeholder) !== null || (key === 'frontIssue' && placeholder === 'volume');
}

/** A module's title in a skin ("The Owlery"); a module the skin has no key for keeps its own. */
export function moduleTitle(id: string, fallback: string, skin: Skin): string {
  const key = TITLE_KEYS[id];
  return key ? capitalize(skin[key]) : fallback;
}

/** A name's last word: the short form of a coin name. */
function lastWord(text: string): string {
  return text.trim().split(/\s+/).pop()!;
}

/**
 * A name as it reads mid-sentence: a leading "The" drops to "the"
 * ("Opening the Burrow again"). A name without one is left as it is.
 */
export function inSentence(text: string): string {
  return text.replace(/^The /, 'the ');
}

/** A name with no leading "The", as an adjective: "everyone's Burrow history". */
export function bareName(text: string): string {
  return text.replace(/^the /i, '');
}

/** A word's first letter in capitals, for the start of a sentence or a title. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A whole skin from a partial one: every key the partial does not give (or
 * gives as anything but a non-empty string) falls back to the default, and
 * keys the skin does not know are dropped.
 */
export function completeSkin(partial?: Partial<Record<string, unknown>> | null, base: Skin = DEFAULT_SKIN): Skin {
  const out = { ...base } as Skin;
  if (!partial) return out;
  for (const key of SKIN_KEYS) {
    const value = partial[key];
    if (typeof value === 'string' && value.trim()) out[key] = value;
  }
  return out;
}

/** The keys a skin is missing, in catalogue order. A complete skin answers []. */
export function missingSkinKeys(skin: Partial<Record<string, unknown>>): SkinKey[] {
  return SKIN_KEYS.filter((key) => typeof skin[key] !== 'string' || !(skin[key] as string).trim());
}

/**
 * The skin a house is served: the look's skin, then the family's branding
 * words on top (family config and env win over any skin).
 */
export function resolveSkin(
  skin: Partial<Record<string, unknown>> | null | undefined,
  branding?: Partial<HouseBranding>,
): Skin {
  const resolved = completeSkin(branding ?? null, completeSkin(skin));
  // A family that renamed its coin sees the new name's last word as the short form
  // ("Oak Hollow Acorns" → "12 Acorns"; "Burrow Koin" → "Koin"), unless the look names it.
  if (branding?.coinName && resolved.coin === DEFAULT_SKIN.coin) resolved.coin = lastWord(branding.coinName);
  return resolved;
}

/** The three branding words of a resolved skin, as the branding payload carries them. */
export function brandingOf(skin: Skin): HouseBranding {
  const { houseName, dailyTitle, coinName } = skin;
  return { houseName, dailyTitle, coinName };
}

/**
 * The words of a skin that differ from the default: what the server sends.
 * Always measured against DEFAULT_SKIN, never against a look's own skin: the
 * client completes the rest from DEFAULT_SKIN, so a delta against anything
 * else would drop the look's words. A house on today's words sends nothing,
 * so its payloads are unchanged.
 */
export function skinDelta(skin: Skin): Partial<Skin> {
  const out: Partial<Skin> = {};
  for (const key of SKIN_KEYS) if (skin[key] !== DEFAULT_SKIN[key]) out[key] = skin[key];
  return out;
}
