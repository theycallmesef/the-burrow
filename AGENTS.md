# The Burrow — AI Agent Operating Manual (`AGENTS.md` / `CLAUDE.md`)

Welcome! When you open **Claude Code**, **OpenAI Codex**, **Cursor**, or **Antigravity** in this repository, this file is loaded automatically (`CLAUDE.md` is a symlink to `AGENTS.md`).

The Burrow is a local-first, self-hosted family command center and 1920×1080 kitchen wall dashboard built with **Bun + TypeScript**, **React + Vite**, and **SQLite (`bun:sqlite`)**. It runs on any computer, NAS, Docker host, VM, or Raspberry Pi and opens on any iPad, tablet, browser, or touchscreen monitor.

Follow the six sections below whenever you customize this repository for a family, draw their house floorplan, swap integrations, or build new modules.

---

## 1. Architecture: Shared Content, Per-Person State

The one load-bearing idea across the entire database is: **shared household content, per-person interaction state.**

- **The Remembrall (`scriptorium`)**: `notes` and `cards` are shared (one row per memory verse, quote, or flashcard for the whole family), while `verse_state` and `review_state` are keyed by `(note_id, user_id)` / `(card_id, user_id)`. Every person carries an independent FSRS-6.0 spaced-repetition schedule over the same shared material.
- **Tasks & Household Coins (`tasks`)**: task definitions (`tasks_tasks`) and chore zones are shared across the household, while task completion marks (`tasks_events`) and the coin ledger (`tasks_koin`) are append-only per person. Coin rows are immutable (enforced by SQLite triggers); a child's balance is always `SUM(amount)` over their `tasks_koin` rows, never a mutable column.
- **The Owlery (`owlery`)**: `owlery_letters` and the kitchen wall's finger-drawn Note Board (`owlery_note_sheets`) are shared household surfaces with per-recipient mail delivery.
- **Groceries & Tonight's Dinner (`grocery`)**: shared shopping list items (`grocery_items`) plus one shared dinner line per house day (`grocery_dinners`).
- **The Calendar (`calendar`)**: shared household schedule (`calendar_events`) and durable countdowns (`calendar_countdowns`, `calendar_countdown_hidden`), with automatic 60-day birthday and holiday countdowns.
- **Pensieve & The Daily Burrow (`pensieve`)**: On-This-Day family photo memories, face rings (`pensieve_faces`), and the Harry Potter–style moving-photo front page (`The Daily Burrow`).
- **The Marauder's Map (`map`)**: two-floor interactive SVG house floorplan (`server/modules/map/rooms.ts`, `server/modules/map/plan-v2.ts`, `client/public/map/plan/rooms/<id>.svg`), room candles (lights), house spells (`map_spells`), timers, and header weather.
- **Music (`music`)**: shared household favorites (`music_hearts`) and per-person default speakers (`music_home_speakers`).

### Configurable Family Profile & Zero-Key Demo Mode

- **Personal Family Profile (`data/family.local.json`) vs. Demo Defaults (`data/family.json`)**: `data/family.json` ships the tracked demo family (`houseName`: `"The Burrow"`, `dailyTitle`: `"The Daily Burrow"`, `coinName`: `"Burrow Koin"`, and sample members). When customizing for a real family, **always write personal family rosters to `data/family.local.json`** (which is gitignored and preferred automatically by `server/seed.ts` so public GitHub forks never commit real children's names, birthdays, or PINs!). After writing `data/family.local.json`, run `bun run reset-family --yes` to checkpoint WAL frames, archive any existing `var/burrow.sqlite`, and reseed cleanly (avoiding append-only `tasks_koin` trigger conflicts).
- **Stress Family (`data/family.stress.json`)**: `bun run stress [--look <id>]` serves a made-up household with every name, title and house word at its longest, one child holding 99,999 coin, a 10,000 reward and every ask waiting, on port 7790, from `var/stress/` (rebuilt at every start); it prints the logins and never touches the household's data. With demo mode on, the demo data it is served is the stress set (`server/demo/stress.ts`: 10+ events a day, 12 countdowns, dinner, faces, groceries, music, a map room and the weather, each at its limit), gated by `isStressDemo()` inside each demo provider, so live keys always win; a new demo value needs its stress one there. Tests seed the same house with `stressHouse()` (`test/fixtures/stress-house.ts`) and take its values from `STRESS` (`test/fixtures/stress-family.ts`).
- **Stress on the wall**: `bun tools/verify-wall-browser.ts --stress` (needs Chrome or `CHROME_BIN`, and port 7790 free) runs the wall's browser check against a stress run in every look pack and saves a picture of each view it opens (home, month, week, the FAMILY board, the PIN pad, a child's list, a child's shop (everything affordable, then nearly, partly and barely enough for the dearest reward), the house, note, timer, front page with the kit's masthead picture and again with the title in type, the portal on a phone, and, signed in as a child and as a parent, each portal page with a balance or a price on a phone and at the desk, and the perch closed and open, with 120 letters and with none, and the home board with Tasks hidden, with Tasks and the photo hidden, and with each side column hidden) in `var/stress-shots/<look>/`. It also closes the perch by Esc, a click (a tap on the phone) outside, its trigger, Back and its letters line, with no picture. The add-event sheet, the wall's coin story, a child's other pages, the archive question and the photo viewer are not opened: walk those by hand. It fails on a wall that can scroll (the page, or anything inside it), an error, a missing block, a list on the FAMILY board that has tasks and shows none whole, a front page whose title in type, weather, chore report or foot runs past its box, a portal coin with no picture, or off the side of the page or of its button or card, a wall shop with a part outside its card, a hidden block still on the home board, or, with blocks hidden, a block's words or control outside it or under the note, words over the step a block makes round the note, a child over the foot of Tasks, or a balance cut short (a tilted photo is not checked), text under 20px, a button under 64px, or a bar missing from (or beside anything but) "more to go", or a perch with the wrong count, out of a phone's top band, with its popover off the page, or that does not close or puts focus in the wrong place, not on text cut inside the stage, so look at the pictures.
- **Length limits (`shared/limits.ts`)**: the most characters for a name, blurb, title, called word, house word, grocery item and its note (#293), and the one check, `tooLong(field, value)`; one rule says when an input's "n left" hint shows (`hintWithin`: within 10 up to a limit of 200, 10% above), drawn by `leftHint` in `client/src/limits.ts`. A grocery item or note over its limit is refused on the portal and the wall; a row already longer stays. The app refuses a long title everywhere, and a long name, blurb or called word when a person is added or edited (a family file's called word is seeded unchecked); an edit checks only the fields it changes, so a longer value from before stays until somebody edits it, and the Desk points out a name or blurb that is too long (`over_limit` on its people list). `verify-custom` and the seed (`readFamilyConfig`) refuse a long name, blurb or house word, a house word from any source: the family file, the `BURROW_*` words, a look's skin once `{surname}` is filled in. A running server reads the family with `readFamilyConfigUnchecked`, which lets a long name, blurb or house word through (a long title is still refused), and `readSkin` only warns. A look's other skin words have limits there too (#212, `skinWordLimit`): a nav label 18, a screen title or role word (`ROLE_KEYS`) 24, a currency word (`CURRENCY_KEYS`) 16, any other word 1.5 times its default (at least the default plus 8), counted with placeholders filled at their longest, and each word keeps its default's placeholders (it may write out one that is a look word) and adds only those its screen always fills (`mayDropPlaceholder`, `addablePlaceholders` and `OWLERY_LINES` in `shared/skin.ts`; a new `owleryWords` line goes in `OWLERY_LINES`); `verify-custom` refuses a look that breaks either, a running server warns. Code reads these limits from there, never as its own number; the stress family sits exactly at each, and `test/limits.test.ts` fails when it does not.
- **Stress mail and verses**: the seed also gives the stress family's first earner (the 99,999 child) 120 unread letters at their longest (`server/modules/owlery/seed.ts`), and fills the verse deck from `data/family-verses.stress.md`. A family file picks its verses with `"versesFile": "<file>.md"` (a file in `data/`); unset means `family-verses.md`.
- **In-Memory Demo Providers**: when `.env` credentials for Google Calendar, Immich, Home Assistant, or Music Assistant are unset, each module falls back independently to an in-memory demo provider so `/panel` and `/` work out of the box in 30 seconds.
- **Look Packs (`design/looks/<id>/`, `BURROW_THEME`)**: a look is a folder (`look.json`, optional `skin.json`, `tokens.css`, `art/`); the server (`server/looks.ts`) picks the everyday one, stamps its `data-theme`, serves its skin over `DEFAULT_SKIN`, and answers its art paths ahead of `client/public`. One SVG named for a role in `shared/icon-roles.ts` (`art/look/icons/<role>.svg`) redraws that icon on the portal and the wall. A season module's answer still wins. `design/looks/base/` is the default look. New look = new folder, no code; see `docs/ADD-A-LOOK.md`. `bun run verify-custom` checks every pack and prints how much art each borrows from the default; `bun run contact-sheet` writes `var/contact-sheets/<look>.html`, every icon and kit picture on both grounds with borrowed ones marked.
- **Hard Rule for Demo Providers**: demo providers must **never** write fake events, photos, or smart-home states into durable SQLite tables. They compute and serve demo responses in memory only, so setting a live `.env` key switches that single integration to live data cleanly.

---

## 2. The module contract

A module in The Burrow is **one `BurrowModule` object** registered in `MODULES` inside `server/modules/index.ts`. That single registry entry automatically wires six surfaces:

1. **Schema migrations** (`migrations`)
2. **Authenticated portal API routes** (`/api/m/<id>/*`) and **Wall panel API routes** (`/api/panel/m/<id>/*`)
3. **Navigation entry** (`nav`)
4. **Home screen widget** (`widget`)
5. **1920×1080 Wall panel block** (`panel`)
6. **Durable Markdown/JSON export and restore** (`exportContent` and `restore`)

Deleting a module's entry from `MODULES` removes all six surfaces cleanly.

### Files a New Module Must Touch

When adding or removing a module, update this exact checklist:

| File | What to Update |
|---|---|
| `server/modules/<id>/index.ts` | Export the `BurrowModule` implementation (`id`, `title`, `nav`, `migrations`, `routes`, `panelApi`, `widget`, `panel`, `exportContent`, `restore`). |
| `server/modules/index.ts` | Import the module and add it to the `MODULES` array. |
| `server/auth.ts` | Add `'<id>:keeper'` to `KEEPER_SCOPES` (hand-written by design so registering a module never silently opens an admin-by-proxy lane). If the module is family-only or parents-only, add `'<id>'` to `FAMILY_ONLY_MODULES` or `PARENTS_ONLY_MODULES`. |
| `server/admin.ts` | Add a human-readable label for `'<id>:keeper'` in `scopeOptions`. |
| `client/src/nav.ts` | Add the module's `href` (`/<id>`) to its group in `NAV_GROUPS` and map its icon in `NAV_ICON` (a role from `shared/icon-roles.ts`; a new role goes there with where it shows, gets a drawing in `client/src/icons.tsx`, and `iconRolesGuide()` is pasted again into `docs/ADD-A-LOOK.md`). |
| `shared/skin.ts` | Add a key for every user-facing name the module shows (its nav label in `NAV_KEYS`, its title in `TITLE_KEYS`, role and object words) to `DEFAULT_SKIN`. Screens read them through `word()` / `Word()` in `client/src/skin.ts`. |
| `client/src/api.ts`, `client/src/App.tsx`, `client/src/screens/Home.tsx`, `client/src/screens/Panel.tsx` | Add TypeScript response types, the route screen in `client/src/App.tsx`, the home widget card in `client/src/screens/Home.tsx`, and (if shown on the kitchen wall) the wall place in `client/src/screens/Panel.tsx` / `client/src/wall/contract.ts` (`WALL_BLOCK_PLACES`). |
| `server/restore-drill.ts` | If your module creates any intentionally transient or cache tables, list each one in `NOT_IN_THE_EXPORT` with a clear explanation. Every durable table **must** be exported in `module.exportContent()` and restored in `module.restore()`. |
| `server/modules/<id>/wall-settings.ts` | Optional. A module that owns settings for the kitchen wall declares them as `wallSettings` on its `BurrowModule` (id, label skin key, icon, block, place, `<id>:keeper` scope, a `summary` that reads the database and answers the live status, and `saves`, the audit actions that save it; `litTargets` in `client/src/wall/home/lit.ts` says what such a setting lights). The hub lists them; `test/wall-settings-registry.test.ts` fails when one lacks a skin key, a known icon, a real block, or a page in `client/src/screens/wall-settings/sections.ts`, or declares a `saves` action its module's handlers (for a core setting, `server/app.ts`) never audit. |

- **Core wall settings (not a module's)**: "Blocks on the wall" (#116, #117, #284, #285) hides content blocks from the home board: one block of each side column (Today or Music, Photo or Verse), and one whole column (Tasks, or both blocks of a side column). The columns left widen, and at most one column is hidden at a time (`hiddenColumns` in `shared/wall-blocks.ts`). Table `wall_hidden_blocks` (migration 014), `server/wall-blocks.ts` + `shared/wall-blocks.ts`, route `PUT /api/wall-settings/blocks` (parents only, audited), carried by `wall.md` in the export. A core setting declares `saves` as a module's does. `/api/panel` answers `hidden`; the board reflows through `wallBlockBoxes(hidden, ...)`. `/api/wall-settings` answers `hidden` too (#118): the hub drawing greys hidden blocks and their places (with a whole column hidden it draws the others widened and the hidden blocks as outlines over them), and a module setting whose place sits in a hidden block (`hiddenHome` in `shared/wall-blocks.ts`) shows a warning status "Not on the wall" but stays editable. A module whose block needs a source declares `wallBlockSetUp` (its block, and a `check` that reads only) on its `BurrowModule` (#120): while the check says no and the block shows, the Blocks on the wall status adds a calm clause and its page a hint under that switch (`BLOCK_SETUP_KEYS`). It says no only when the source was never set up, never for an empty day or a source not answering; demo mode counts as set up for the calendar, photo and music; Tasks declares none. Nothing is stored.

### Server Handler Invariants

- **Audit Every Mutation**: every non-GET route handler that mutates state must call `audit(db, ...)` inside the handler body (`test/burrow.test.ts` sweeps handler sources to enforce this).
- **One Request Body Guard**: always read JSON, multipart, or binary request bodies through `ctx.body` / `readRequestBody` (`server/lib/request-body.ts`), never raw `req.json()`. It validates malformed Unicode before any SQLite write.
- **Magic-Byte Media Validation**: never trust a filename extension for uploaded files; verify media types via magic bytes.

---

## 3. The 1920×1080 No-Scroll Wall Geometry Contract

Portal and wall share the [UX rules](docs/UX-RULES.md); this section is the wall's geometry part.

The kitchen wall (`/panel`) is a fixed **1920×1080** stage (`WALL_W = 1920`, `WALL_H = 1080` in `client/src/wall/contract.ts`). Whether displayed on a 27-inch wall monitor, a TV, or an iPad/tablet scaled to fit, its internal coordinate system is locked:

- **Zero Scrollbars Ever**: at `1920×1080`, `document.documentElement.scrollWidth` must equal `1920` and `scrollHeight` must equal `1080`. Content inside blocks must budget its row counts (like `TODAY_BUDGET` in `client/src/wall/home/today.ts`) rather than overflowing the stage.
- **Fixed Block & Place Boxes**: `wallBlockBoxes(hidden, placesOn)` in `client/src/wall/home/blocks.ts` is the one source of the block boxes (`header`, `today`, `music`, `tasks`, `photo`, `verse`, `dock`); the board sets them as `--wall-<block>-*` custom properties, so `wall.css` writes no box number. A box with a `step` (the block a hidden column lets run under the pinned note: Verse alone in its column, or Tasks with the right column hidden) is painted by `StepShape`, not by its rectangle. `WALL_PLACES` in `client/src/wall/home/places.ts` (`weather`, `timer`, `note`, `dinner`, `countdown`, `koin`, `people`) sizes the places. Together they keep features from colliding (`test/wall-block-geometry.test.ts`).
- **Arm's-Length Touch Ergonomics**:
  - Interactive touch targets on the wall must be at least **`64×64px`**.
  - Readable body text on wall blocks must be at least **`20px`**.
- **The Wall Stamp (#132, #266, #267)**: `GET /api/panel/stamp` answers an opaque string (`server/stamp.ts`): the newest `audit_log` id and an in-memory sync counter that starts from the server's start time. A visible wall checks it every 3 s (`useStampWatch` in `client/src/wall/home/stamp.ts`), only compares it, and reads at once when it moves. `GET /api/stamp` answers the same value to a signed-in parent or child (#250; a guest or an agent gets `403`), and the portal shell checks it the same way while visible. Every mutation audits, so its change shows on the wall in seconds with no extra wiring, as long as the audit row lands with or after the data. A background sync writes no audit row: it calls `syncChanged(db)` after its commit, only when its rows, or a calendar feed's health (connected, disconnected, stale), really changed (Google Calendar and Immich do).
- **One Scheduling Rule (#267)**: a screen that reads on the stamp uses `useReadSchedule` (`client/src/read-schedule.ts`, wall and portal), never its own interval: it reads when the stamp moves, at its backstop, and at a time it is given (`at`); nothing while the page is hidden, one read when shown again; a failed read is tried again after 45 s. On the wall: the panel (backstop 3 min, and each turn of the house day and part of day, `client/src/wall/home/turns.ts`) and THE DAY's month, week and groceries (10 min), which hear the stamp through `useWallStamp()`. What the stamp cannot see (music, Zone Mode, the map and its camera, the Remembrall's session check) keeps its own interval, and on the portal the same hidden/shown rule (#268): a new poll there uses `startPolling`, a stream `whileVisible` (both in `read-schedule.ts`), never a bare `setInterval`; the FAMILY board (`TasksWall.tsx`) still keeps its own timers. On the portal (#250): the perch (`client/src/perch.ts`, backstop 10 min, and `next_landing`, when the next letter in flight to that person lands, since a landing moves no stamp) and today's and the family's task lists (5 min, and each turn of the house day and part of day), which hear the stamp through `usePortalStamp()` (`client/src/portal-stamp.ts`). `WALL_AWAKE_MS` (`server/wall-seen.ts`) must stay longer than the panel's backstop.
- **On the Wall Now (#137)**: a wall sends a random id (`x-burrow-wall-id`, `client/src/wall/home/wall-id.ts`) with its panel reads; from `BURROW_WALL_NETS` addresses only, `server/wall-seen.ts` notes in memory which stamp it was answered, never audited or stored. After a save, a Wall settings page asks `GET /api/wall-settings/seen` until a wall has read a stamp at or after it; the shell shows the words (`wall-seen.ts` in `client/src/screens/wall-settings/`). A new section in `sections.ts` names the address its saves go to in `savesTo`, and, where its routes can refuse with a 200, tells a save from a refusal in `saved`. Only the server compares stamps for order (`stampReached`).
- **The Highlight Ring (#134, #135)**: `/api/panel` carries `recentSaves`, the audit rows of the last 30 s whose action a wall setting declares in `saves`, less the wall's own (`agent:panel`) and any whose `result` is not ok (nothing changed), each as `{ setting, id }`, with the `child` a coin row is `for` (`recentSaves` in `server/wall-settings.ts`). The home board lights what each one changed once for 15 s, each thing on its own timer (`litTargets` in `client/src/wall/home/lit.ts`: a place, one child's balance, or a block; a new setting that shows on the board needs a case there; night hours have none), only while the board itself shows (`lit.ts`, `WallLit.tsx`, `wall-lit.css`). A ring is its own element on the board, never inside a place (a place clips it), drawn with a shadow alone (a stepped block's with two svg lines along its outline).
- **LAN-Only Wall Security**:
  - Every `/api/panel` and `/api/panel/*` route returns **HTTP `404`** if the request carries untrusted reverse-proxy headers (`cf-connecting-ip`, `x-forwarded-for`, `x-real-ip`, `forwarded`, `true-client-ip`) unless `BURROW_TRUST_PROXY=1`.
  - Wall writes (such as Note pad saves, Timer starts, Burrow Koin reward requests, or wall calendar event adds) and full photo album reads require the client IP to match `BURROW_WALL_NETS` (which defaults to `127.0.0.1,::1` when unset).

---

## 4. The Mockup-First Workflow

Whenever a human asks for a new screen, a new wall card, or a visual layout redesign:

1. **Build a Standalone HTML Mockup First**: before editing React components in `client/src/`, create a self-contained HTML mockup file (for example in `var/mockup-draft.html`) that inline-imports or copies the CSS tokens from `design/tokens.css`.
2. **Include Realistic States**: render the screen at its real target dimensions (`1920×1080` for the kitchen wall, `390×844` for mobile phones, `1280×800` for desktop portal) including fullest-data and empty-data states. The fullest state is the stress state: copy its names, titles, house words, balances and counts from the stress family (`data/family.stress.json`, `shared/stress.ts`; events, dinner, groceries, music and weather from `server/demo/stress.ts`), never invent a long name. The empty state is its child with nothing.
3. **Get Human Approval Before Wiring React**: once the human confirms the layout, typography, and contrast in the HTML mockup, port the markup and styles into `client/src/` and verify with `bun run verify-custom`.

---

## 5. CSS & React Traps That Have Actually Bitten

Read these carefully before writing a single line of CSS or React in `client/src/`. Screen-level rules: `docs/UX-RULES.md`.


1. **Two Ink Scales (`--ink*` vs `--on-*`)**:
   - `--ink`, `--ink-2`, and `--ink-muted` are dark ink tokens for text painted **on a cream/parchment card** (`background: var(--paper)` or `var(--card)`).
   - `--on-ground` and `--on-ground-muted` are light cream/gold tokens for text painted **directly on the dark crimson/jewel ground**.
   - Which scale applies depends on **whether the element paints its own card background**, never where it sits in the component hierarchy. Mixing them up produces unreadable `1.2:1` contrast.
2. **Never Transition a `var()` Background Colour Across `[data-theme]`**:
   - Do **not** write `transition: background ...` or `transition: background-color ...` anywhere in client CSS. When `[data-theme]` or `[aria-pressed]` swaps a CSS custom property (`var(--paper)`), browsers can pin the computed value at the old colour permanently.
   - `grep -nE 'transition:[^;]*background'` over `client/src/` must return **0 matches** (enforced by `bun run verify-custom`).
3. **No Raw Hex Colours in Component CSS**:
   - Every colour in `client/src/**/*.css` must use a semantic token from `design/tokens.css` (`var(--ink)`, `var(--paper)`, `var(--gold)`, `var(--crimson)`, etc.).
4. **Never Read a React Event (or Mutable Ref) Inside a `setState` Updater**:
   - React nulls `event.currentTarget` as soon as the event handler returns, while `setState(prev => ...)` updater functions run asynchronously during flush.
   - **Always capture event fields (`clientX`, `clientY`, `value`, `getBoundingClientRect()`) into local `const` variables at the top of the event handler**, and use only `prev` and those local constants inside the state updater.
5. **Interactive Touch Surfaces Must Be HTML Elements, Never `<svg>` Roots**:
   - WebKit on iPads and touch monitors does not reliably honor `touch-action` or pointer events on `<svg>` roots. Keep `<svg>` elements purely presentational (`pointer-events: none`) inside interactive HTML `<button>` or `<div>` hit targets.
6. **Use `overflow-x: clip` (Not `hidden`) and `100dvh` (Not `100%`)**:
   - `overflow-x: hidden` turns an ancestor into a scroll container and silently breaks `position: sticky` headers. Use `overflow-x: clip`.
   - `min-height: 100%` cannot resolve against a `min-height` parent; use `100dvh`.
7. **Names Come From the Skin, Never From Literals**:
   - Every user-facing module, role, currency or screen name (the Owlery, the Keeper, Burrow Koin, spells, …) is a key in `shared/skin.ts`. Screens read it with `word('theOwlery')` or, at the start of a sentence, `Word('theOwlery')` from `client/src/skin.ts`. A value carries its own article, so a house look can rename it cleanly. The house name mid-sentence is `wordInSentence('houseName')` ("the Burrow"); the wordmark is `<Wordmark/>` in `client/src/ui.tsx`.
   - Read a word at render time, never in a module-level constant: the skin arrives with `/api/session` and `/api/panel`, after modules load. Use a getter or a function.
   - `bun run verify-custom` fails when a skin misses a key, when a client file writes a guarded name (`GUARDED_WORDS` in `shared/skin.ts`) as a string or JSX literal (JSX text is joined across elements), or when a module-level constant calls a skin lookup as the file loads.
   - Server text a screen shows (Keeper's Desk activity lines, token scope labels) reads `readSkin()` in `server/seed.ts` at request time. Export files, logs and CLI messages keep their own words.

---

## 6. Verification Gates

Never claim a customization or feature is complete without running these verification commands and reading their output:

```bash
# 1. Validate family.json / family.local.json, Map ROOMS/MAP_PLAN/SVG parity, CSS token rules, AGENTS.md, and TypeScript types:
bun run verify-custom

# 2. Run the TypeScript compiler check directly (must exit 0 with zero output):
bunx tsc --noEmit

# 3. Build the production Vite client bundle:
bun run build

# 4. Run the automated test suite (size to the test file you touched while iterating, then full suite):
bun test

# 5. Verify durable export and restore-drill parity across all SQLite tables:
bun run seed && bun run export && bun run restore-drill && bun run roundtrip
```

---

## 7. Agent Work Loop

Agents can work `ready-for-agent` issues on the fork unattended: `scripts/agent-loop/loop.sh [--kind bug|feature|both] [--max N] [--once-empty]`. To work issue #n by hand, claim it first (`scripts/agent-loop/claim-issue.sh <n>`; hand back with `release-issue.sh <n> "reason"`) or the loop may pick it up. PR says `Closes #n`. An issue whose one blocker has an open loop PR is stacked on it (draft, `stacked` label); unstack it after the parent merges. Labels, exit codes, logs, unstack steps: `docs/agent-loop.md`.
