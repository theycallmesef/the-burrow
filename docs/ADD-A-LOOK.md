# Add a look

A **look pack** is one folder that changes how your Burrow looks and reads: colours and fonts, the names it uses (Tasks, the Owlery, Burrow Koin…), and its artwork. You pick one with a single setting. Nothing else in the code changes.

```bash
BURROW_THEME=oakhouse      # in .env, or the container's environment; restart the server
```

Unset, empty, or a name that matches no pack: you get the default look (`base`), exactly as The Burrow ships. An unknown name also logs one warning. A season (such as Christmas) still takes over the colours while it lasts; your look is what the house wears the rest of the year.

## The folder

```text
design/looks/oakhouse/
  look.json      required   { "title": "Oak House", "description": "…" }
  skin.json      optional   some or all skin keys → your words
  tokens.css     optional   your colours and fonts
  art/           optional   files that replace or add served files
```

The folder name is the pack's id and its `data-theme`: lower-case letters, digits and `-`, starting with a letter, 40 characters at most.  Season names (`christmas`, `halloween`, …) are taken. Anything you leave out falls back to the default look, one thing at a time.

### `skin.json`: the words

Every name the screens show is a key in `DEFAULT_SKIN` (`shared/skin.ts`). Give your own value for any of them:

```json
{ "tasks": "Chores", "theOwlery": "the Post Box", "coinName": "Oak Acorns" }
```

A value carries its own article ("the Owlery"), so a look can say "Comms" with none. Read the comments above each key in `shared/skin.ts`: they say where the word appears. Your family config (`data/family.local.json`) and the `BURROW_HOUSE_NAME`, `BURROW_DAILY_TITLE` and `BURROW_COIN_NAME` settings still win over the pack's words. A value may hold `{surname}`: it becomes the `surname` in your family config, or else the last word of its house name ("The Burrow" gives "Burrow"), so `"houseName": "Clan {surname}"` reads "Clan Rouggly". The house name, daily title and coin name may each be at most 40 characters (`shared/limits.ts`) once the surname is in; `verify-custom` checks every look. Every other word has a limit too (`skinWordLimit`): a nav label 18 characters, a screen title or role word (`keeper`, `theKeepersDesk`, …) 24, a currency word (`coin`, `theShop`) 16, and any other word 1.5 times its default's length, and at least its default plus 8, each counted with its placeholders filled at their longest (a name at 40). `verify-custom` names the look, the key and the limit; a running server only warns. A house name left at the shipped default ("The Burrow") in the family config counts as not set, so your pack's shows; any other name still wins.

#### Flavour sentences

Some lines carry the look's voice in the whole sentence, not one noun: the Owlery's first visit says "And her name?" and "She's mine ❧", and its server refusals say "this person already has an owl". Each such line is **one key** (prefixed by its module, `owlery…`), so you rewrite the whole line in your look's voice rather than patching a pronoun. There are no pronoun keys.

- **Placeholders.** A key's default value shows which placeholders it fills, and the comment above it says what they hold: `{letter}` (your `letter` word, or `{Letter}` capitalised), `{name}` (a person's or messenger's name) or `{n}` (a count; a `{letters}` beside it agrees, one letter, two letters); the mailbox and wall lines may also hold `{owl}`, `{owls}`, `{anOwl}` and the capitalised `{Owl}`, `{AnOwl}`; a few take one more, such as `{when}` ("today", "yesterday" or "3 days ago", so no "in" or "on" before it) and `{carrier}` on a sealed letter's row, `{trinket}` on the next trinket and `{status}` on the Family card. A placeholder the default does not use is not filled (the perch's lines, below, are the exception). Each care status line starts with `{name} `, since the Family card shows the rest under the messenger's name. A placeholder that is one of your look's own words (`{letter}`, `{owl}`, `{thePerch}`, …) you may leave out and write the word instead: `"owleryNameHint": "It will carry every {letter} you ever send."`; the dateline (`frontIssue`) may leave out `{volume}` too. Every other placeholder (`{name}`, `{n}`, `{when}`, …) your line must keep, and a line may add only what its screen always fills (the mailbox and wall lines' words above, the perch's below): `verify-custom` fails a look that drops or invents one (`mayDropPlaceholder` and `addablePlaceholders` in `shared/skin.ts`).
- **The perch's lines** (`perch…`) work the same way: any of them may hold `{n}` (how many letters wait), `{letter}`, `{letters}`, `{thePerch}` and `{theOwlery}` (or `{ThePerch}`, `{TheOwlery}` to start a sentence), even where the default leaves it out. The default's `perchWaiting` label gives no count; `starwars` says `"Open {thePerch}; {n} {letters} incoming"`. A screen reader hears the count after a label that leaves it out. The owl's branch is the default look's own: a look that draws its own `perch` icon never gets it, not even in a season's colours.
- **Glyphs live in the value.** The ❧ in "She's mine ❧" is part of the default value, so drop it or swap it in yours (`"owleryClaim": "Activate it ✦"`).
- **Server text too.** A refusal the server sends, and the name and glyph of each trinket a messenger earns (`owleryTrinket…`), read the skin on each request, so they speak your look's words like the screens do.
- **Portrait art, same path.** A picture that belongs to the voice is a file at the default's path: put yours at the same path under `art/` and it wins; leave it out and the default's shows. The Owlery's four portraits and its flying messenger are such files (see below).

`starwars` writes every Owlery and perch line in its own voice; copy its `skin.json` as a worked example. A line you leave out falls back to the default look's, and `verify-custom` lists it. The look-phrases census stands at 0, so client code that writes one of the phrases in `LOOK_PHRASES` (`shared/skin.ts`: the Owlery's, the perch's and some of the wall's lines) as a literal fails `verify-custom`.

Keep scripture neutral: name the Remembrall plainly (`starwars` says "Memory verses") with none of your look's words, and in `tokens.css` set `--scripture` to a readable face that is not your display face (verse words read it; the Remembrall's chrome keeps display and body).

### `tokens.css`: the colours

Copy the `base` block in `design/tokens.css` into `design/looks/oakhouse/tokens.css`, change the selector to `:root[data-theme="oakhouse"]`, and change the values. Rules:

- Declare **every** setting in the list below; `verify-custom` names each one you missed. (A pack without a `tokens.css` paints `base`, so you can ship words and art alone.)
- The block's closing `}` starts its own line.
- Text on a surface uses the `--ink*` scale; text straight on the ground uses `--on-*` (see AGENTS.md §5). Every pair must pass the contrast sweeps the existing themes pass: `bun test` runs them over your block automatically.
- Declare **both ground peaks**. `--ground-peak` is the brightest colour your portal's ground paints (the ground hook, a lattice dot); `--wall-ground-peak` is the brightest your kitchen wall's ground paints (a star). A quiet portal and a sparkling wall each declare their own. `verify-custom` proves each is no darker than any stop of its ground CSS, and tests every `--on-*` colour against `--bg`, against `--bg-2` (the flat fill a scrim paints, so keep it close to `--bg`) and against both peaks at 4.5:1. A ground rule whose selectors all name the wall (`.wall`, `.panel`, or a class beginning `wall-`) is the wall's; any other is the portal's (docs/UX-RULES.md, Ground peak).
- **The ground hook.** Every portal page (the app shell, Sign-in, Review, Guided review) renders one `<div data-ground />` over `--bg`. Client CSS only places it; the look paints it. Paint yours from this file, scoped to your theme: `:root[data-theme="oakhouse"] [data-ground] { background-image: …; background-size: …; }` (set `background-size` too, or the lattice's tile sizes carry over). A look that paints none gets the base look's diamond lattice and glow dots (`design/tokens.css`, the fallback). Keep the pattern on `--bg` and inside `--ground-peak`. Paint the wall's ground by scoping a rule to the wall (`:root[data-theme="oakhouse"] .app.panel.wall { … }`) and keep it inside `--wall-ground-peak`.
- **`--glow` is the light at the top of the page.** The warm pool at the head of every portal page is `--glow` in client CSS; set `--glow` to `transparent` to turn it off. The base lattice's glow dots read `--glow` too, so they go with it unless your look paints its own ground.
- Colours only as values in this file. Fonts you ship go in `art/look/` (below); no font CDN.

<!-- look-settings:start -->
The required settings, by kind (`shared/look-settings.ts` is the source; `verify-custom` fails if this list drifts from it):

- **ground**: `--bg`, `--bg-2`, `--ground-peak`, `--wall-ground-peak`, `--backdrop`, `--glow`, `--glow-2`
- **ground (text on the ground)**: `--on-bg`, `--on-bg-2`, `--on-bg-3`, `--on-accent`, `--on-ok`
- **surface**: `--surface`, `--surface-2`, `--surface-3`, `--line`, `--line-soft`, `--disabled-bg`, `--disabled-line`
- **ink**: `--ink`, `--ink-2`, `--ink-3`, `--disabled-ink`
- **accent**: `--accent`, `--accent-ink`, `--accent-2`, `--gold`, `--gold-ink`
- **calendar**: `--cal-family`, `--cal-work`, `--cal-today`
- **calendar (text on the ground)**: `--on-cal-family`, `--on-cal-work`, `--on-cal-today`
- **shadow**: `--shadow`, `--shadow-sm`
- **map**: `--candle`, `--candle-halo`, `--wash`, `--parch-stain`
<!-- look-settings:end -->

### Wall accents

Optional. Each block of the kitchen wall and each door of its dock has an accent your block may set. Leave one out and nothing is drawn for it; the default look sets none.

- **Blocks**, a thin bar along the block's top: `--wall-accent-header`, `--wall-accent-today`, `--wall-accent-music`, `--wall-accent-tasks`, `--wall-accent-photo`, `--wall-accent-verse`, `--wall-accent-dock`. The header's and the dock's bar lies just above them.
- **Dock doors**, the door's fill: `--wall-door-accent-day`, `--wall-door-accent-family`, `--wall-door-accent-pat`, `--wall-door-accent-house`.

Give a colour, or one of your settings: `--wall-accent-tasks: var(--accent-2);`. A door's words and icon keep their colours for text on the ground, so a door's accent must be dark and solid (no transparency): `bun test` holds the words to 4.5:1 and the icon to 3:1 where the door is lightest and darkest. `starwars` sets two, the Tasks block and the FAMILY door.

### Type roles

Five type roles name the faces a look can set. Each is a font stack in the block:

- `--display`: headings, labels and the wordmark.
- `--body`: running text and controls.
- `--mono`: codes: PINs, ids, `code`, `kbd` and `samp`.
- `--scripture`: Memory verses and quotes.
- `--hand`: a child's handwriting in Owlery letters and notes.

You may leave any of them out. A role your block leaves unset uses the default look's face (`base`, in `design/tokens.css`), so you set only the ones that change. Only `base` must set all five; `verify-custom` fails when it leaves one unset, or when this guide stops naming one.

**On the wall.** The kitchen wall asks for the same roles: `--display` for caps labels, `--body` for sentences and buttons. The Pi has Palatino-style P052 and no Iowan, so `design/tokens.css` answers display and body on the wall with a Pi-safe serif stack for the default look and the seasons, and `--hand` with it for every look. A look that sets `--display` or `--body` shows its own faces on the wall; ship them in `art/look/fonts`. A new season block must be added to the wall's type rule at the end of `design/tokens.css` (a test checks the list).

**Pairing rule.** Give a look one display face and one body face that share a mood. Display is only for names and labels of a few words; a heading that is a whole sentence uses the body face (the `.sentence-heading` class). Scripture may be a third face, never the display face, and must read well at 20 px. Hand is only for letter words; mono only for codes. Your token block may use a role in its own selectors for a look-specific touch, but client code never names a face. See [UX rules](UX-RULES.md).

### `art/`: the artwork

A file's path under `art/` is the URL it answers: `art/map/parchment.webp` answers `/map/parchment.webp` and replaces the default parchment. Either replace a file that already exists in `client/public/`, or add one of your own under `art/look/`, then point at it from your `tokens.css` (`url('/look/fonts/display.woff2')`). Allowed types: `.svg .png .jpg .jpeg .webp .woff2 .ico`.

**The Owlery's messenger.** The four portraits a person picks from and the messenger in flight are `/owlery/messenger/portrait-1.svg` … `portrait-4.svg` and `flying.svg`. Replace any of them with a file at the same path under `art/`; one you leave out stays the default owl. Each is drawn as a mask in the text colour, so ship one-colour line art (`stroke="currentColor"`) with a `viewBox` of `0 0 64 64` (portraits) or `0 0 88 44` (flying); only its shape shows, never its colours. The `starwars` look ships a full set.

### `badges.json` and `art/look/badges/`: avatar badges

A person's glyph in the family roster may be `badge:<id>` instead of an emoji; the screen draws that badge from the active look. Add `art/look/badges/<id>.svg` (an `<svg>` with a `viewBox`; no scripts, handlers, images or external references) and a label for it in `badges.json`:

```json
{ "t-visor": "T-visor helmet" }
```

The id is lower-case letters, digits and `-`. The label is the badge's accessible name. The avatar picker (on the Keeper's Desk, on the edit form of a Profile page, and where a parent adds someone on the family page) offers a look's badges first, in the order `badges.json` lists them. A badge the active look lacks draws a neutral default mark. `bun run verify-custom` checks that every picture has a label and every label has a picture. A person may also carry a display-only `"title"` in the roster ("Commander"), shown under their name.

### The mascot

A look may have a mascot, who keeps a finished day, an empty task list, the empty perch and a child's waiting asks in the shop company, on the wall and the portal. Put its picture under `art/look/` and turn it on in your `tokens.css`: `:root[data-theme="oakhouse"] .look-mascot { display: block; background: url('/look/mascot.svg') center / contain no-repeat; }`. Each place sets its own size, about 3 wide to 4 high. It is decoration, hidden from screen readers. A look that leaves the rule out shows none, and no gap.

### Icons: named by role

Every icon in the shared set (`client/src/icons.tsx`) has a name that says what it does, not what it pictures, so a look's own drawing of it need not copy the default's. Small marks a screen draws for itself, such as the map's candles and the wall's note marks, are not in the set and have no role. One role may show in several places, so draw it to suit them all. The reading, prayer, school and bank lines and the TV and copywork lines on Home come from optional modules this repo does not ship.

**To redraw an icon**, add `art/look/icons/<role>.svg`, named for a role in the list below: `art/look/icons/tasks.svg` redraws the Tasks icon everywhere it shows, in the menu and in Zone Mode on the portal and the wall. There is nothing to register, and a role you leave out keeps the default drawing. `design/looks/starwars/art/look/icons/` is a full set to learn from.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
  <path d="M4 7h16v11H4z" />
</svg>
```

- **A one-colour line drawing on a 24-unit grid.** The `viewBox` must be `0 0 24 24`. The default icons use a line 1.6 units wide with round ends; set the width in the file, because the page cannot thicken your line where it thickens the default's. Nor can it fill it: Music shows the default `play` solid, so draw yours filled if you want that.
- **Colours in the file are ignored.** Only the shape shows, filled with the colour of the text around it, dark ink on a surface and light on the ground. A filled background would show as a solid square, so leave it out, and set `fill="none"` on a line drawing.
- **Nothing but the drawing**: no scripts, handlers, images or external references, as for a badge.

A file whose name is not a role, or that breaks these rules, is not used: the default drawing shows, and `verify-custom` says why.

<!-- icon-roles:start -->
The icon roles and where each shows (`shared/icon-roles.ts` is the source; `verify-custom` fails if this list drifts from it):

- `home`: Today in the menu and the phone bar
- `verses`: the Remembrall in the menu and the phone bar; the verses line on Home
- `calendar`: the Calendar in the menu
- `map`: the Map in the menu
- `music`: Music in the menu
- `tasks`: Tasks in the menu and the phone bar; Zone Mode, on the portal and the wall
- `groceries`: Groceries in the menu; the shopping line on Home
- `screen`: Wall settings in the menu; the TV line on Home
- `letters`: the Owlery in the menu and the phone bar; the waiting-letters line on Home and in the perch
- `memories`: the Pensieve in the menu
- `family`: the family page in the menu
- `keeper`: the Keeper’s Desk in the menu
- `place`: any menu place with no icon of its own
- `menu`: More in the phone bar; the "Blocks on the wall" row in Wall settings
- `wall-day`: THE DAY door on the wall’s dock, and the bar behind it
- `wall-family`: the FAMILY door on the wall’s dock, and the bar behind it
- `wall-house`: THE HOUSE door on the wall’s dock, and the bar behind it
- `wall-home`: HOME in the bar behind a door on the wall; CLOSE on the wall’s photo viewer
- `reading`: the Bible reading line on Home
- `prayer`: the prayer line on Home
- `school`: the school line on Home
- `bank`: the bank line on Home
- `birthday`: the birthday line on Home
- `wall-status`: the Wall settings line on a Keeper’s Home
- `perch`: the perch, with a count when something waits, muted when nothing does
- `coin`: the coin row in Wall settings
- `countdown`: the countdowns row in Wall settings
- `dinner`: the dinner row in Wall settings
- `faces`: the faces row in Wall settings
- `note`: the note row in Wall settings
- `add-event`: the calendar events row in Wall settings
- `night`: the night hours row in Wall settings
- `add`: the add-a-person button on the family page
- `edit`: Edit on a Profile page; the copywork line on Home
- `search`: the photo search box
- `close`: closes a sheet, a dialog or the photo viewer; a house part that failed, on the Zone Mode wall
- `check`: a chosen avatar or role, a saved notice; the Done button, a finished zone and a house part that worked, on the Zone Mode wall
- `move`: the handle that drags words or a stamp on a letter
- `back`: leaves a verse review
- `go`: the button under Up next on Home; the end of a line in the perch
- `previous`: the previous card or photo; back from a list of photos
- `next`: the next card or photo; the end of a row that opens a page; a section that unfolds
- `play`: plays music; marks a video among the photos; starts Zone Mode
- `pause`: pauses music
- `loading`: the Play button while the speaker is checked
- `lock`: TV and computers locked, on the Zone Mode wall
<!-- icon-roles:end -->

## Check it

Read the [UX rules](UX-RULES.md) first: every look must respect them.

```bash
bun run verify-custom   # manifest, skin keys, required settings, art paths, badges, icons, house word lengths, for every pack;
                        # also prints, per look, the skin keys still using the default look's word,
                        # and how many kit pictures and icons it borrows
bun run contact-sheet   # one page per look with every icon and kit picture, borrowed ones marked
bun test                # contrast sweeps over your colours
bun run build && BURROW_THEME=oakhouse bun start
```

Open `/` and `/panel`. To go back, remove `BURROW_THEME`.

### See what your look borrows

`bun run verify-custom` prints one line per look, such as `look oakhouse: borrows 94 of 100 kit pictures and 44 of 46 icons from the default look`. The kit pictures are the painted ones in `client/public/wall/kit/`: tasks, shop prizes, weather, small marks, the coin, the family crest and the masthead. Most come as a pair, `bed.svg` for a surface and `bed.ground.svg` for the ground, and each file counts. Redraw one by putting yours at the same path, `art/wall/kit/task/bed.svg`. Borrowing is allowed, so the line never fails the check.

`bun run contact-sheet` writes `var/contact-sheets/<look>.html` for every look. Open yours in a browser (`var/contact-sheets/oakhouse.html`): it shows every icon and kit picture on the portal's ground, then on the wall's, and marks the ones you still borrow with the word "borrowed". The page needs no server and holds its own pictures and fonts, so you can send the one file to whoever approves the art. Run it again after you add or change a picture.

The default pack is `design/looks/base/`: its manifest only, since its colours live in `design/tokens.css` and its words in `shared/skin.ts`. Keep your family's own names, photos and likenesses out of the repo: a family-only pack belongs in a private fork.
