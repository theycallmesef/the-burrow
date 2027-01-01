# The Burrow

A locally hosted family operating system. Its words for the family's durable record and how it survives the app.

## Language

### Features (The 8 Starter Modules)

**Module**:
One family feature (`scriptorium`, `owlery`, `grocery`, `calendar`, `music`, `pensieve`, `tasks`, `map`), owning its own shared content and each person's interaction with it.
_Avoid_: app, plugin, section

**The Remembrall** (`scriptorium`):
The scripture-, quote-, and catechism-memory module; every person keeps their own FSRS-6.0 schedule over the shared verses and cards. It studies the way Anki does, by design: Anki's deck list, study screen, words, and scheduling, in The Burrow's look.
_Avoid_: scriptorium (its machine name only), flashcards

**Deck**:
A named set of cards the family shares, such as Family Verses or Catechism, carrying study options (new cards a day, reviews a day, learning steps). A person studies the decks they are a member of; their deck list shows each with its New, Learn, and Due numbers.
_Avoid_: course, set, collection

**Card**:
One prompt and its answer that a person studies on its own: the front, Show Answer, the back, then Again, Hard, Good, or Easy. Shared by the family; each person keeps an independent schedule for it.
_Avoid_: flashcard, item, level

**Pile**:
All the cards of one verse in its deck, in their order: single words hidden, then phrases, then the whole verse from its reference, then the verse back to its reference, then meaning cards. Adding a verse builds a pile for a parent to check before it is saved.
_Avoid_: ladder, lesson, set

**Meaning card**:
A card that asks what a verse means, in a parent's words. The Burrow may draft one; nobody studies it until a parent has read and approved it.
_Avoid_: question note, quiz, comprehension check

**The Owlery** (`owlery`):
The family mail and kitchen wall Note Board module (`owlery_letters`, `owlery_note_sheets`). Delivery is known; reading is private.

**Groceries & Dinner** (`grocery`):
The shared household shopping list (`grocery_items`) and daily dinner line (`grocery_dinners`).

**The Calendar** (`calendar`):
The shared household schedule (`calendar_events`) and countdowns (`calendar_countdowns`, `calendar_countdown_hidden`).

**Music** (`music`):
Shared household favorite tracks and playlists (`music_hearts`) and per-person default room speakers (`music_home_speakers`).

**Pensieve & The Daily Burrow** (`pensieve`):
On-This-Day family photo memories, face rings (`pensieve_faces`), and the moving-photo broadsheet front page on the kitchen wall.

**The Marauder's Map** (`map`):
The two-floor etched-ink architectural house map (`map_entities`, `map_spells`), room candles, timers, and header weather.

### Tasks & Burrow Koin (`tasks`)

**Task**:
A shared piece of family work (`tasks_tasks`), assigned to one or more people with a schedule and optional steps.
_Avoid_: chore, job

**Occurrence**:
One person's task on one due day and one part of that day. Several parts share one day's habit result.

**Mark**:
A dated decision (`tasks_events`) that an occurrence or one of its steps is done or undone. A correction preserves the earlier decision.
_Avoid_: score

**Burrow Koin**:
The household's configurable append-only reward currency ledger (`tasks_koin`). Every earn, hold, spend, give, or take is an immutable row; a child's balance is `SUM(amount)` over their rows.

**Pardon**:
A parent's dated forgiveness (`tasks_pardons`) of a missed due day so that the person's habit streak continues.

**Send-back**:
A parent's dated request to redo an occurrence or a named step, optionally with a short note.

**Part of day**:
Morning, afternoon, or evening. A task without a part is available any time that day.

**Take turns**:
One person does each due day's task, following the parent's chosen roster order.
_Avoid_: shared check

**Each does it**:
Every assigned person does the task independently and keeps their own marks and habit streak.

**Wall session**:
The brief period after a person enters their PIN when the kitchen wall can act as them.

**Block**:
One of the kitchen wall's fixed large boxes: Header, Today, Music, Tasks, Photo, Verse, Dock.
_Avoid_: card (a card is a Remembrall study card), panel, tile

**Place**:
A smaller fixed box on the kitchen wall, inside or beside a block, that one feature fills, such as Dinner, a balance or the Note.
_Avoid_: slot, widget

**Wall settings**:
The page where parents and keepers set what the kitchen wall shows and when. It holds the settings modules declare (one per module that has one, seen by a parent or that module's keeper) and **core** settings that belong to the house, not a module, seen by parents only. **Blocks on the wall** is the first core setting: a parent hides a content block, or one whole column, and what is left grows into its space. Its front page shows a drawing of the wall with each setting's live state.
_Avoid_: wall admin, wall config

**Stamp**:
The house's change mark. It moves whenever something in the house changes, by a save or a sync that brings in something new, and when the server restarts, so a screen knows to look again. It never says what changed.
_Avoid_: version, revision, timestamp

**Recent save**:
A wall setting saved away from the wall in the last 30 seconds. The kitchen wall lights what it changed (its place, a child's balance, or a block) with the **highlight ring** for 15 seconds, once.
_Avoid_: notification, flash

**Night hours**:
The hours when the kitchen wall never opens the front page.
_Avoid_: dark hours, sleep mode

### People

**Profile**:
The part of a person the family sees: their name, avatar, title, birthday and a few words, and the page that shows them. A parent edits anyone's profile; a child changes only their own avatar and title.
_Avoid_: card (a card is a Remembrall study card), account (how a person signs in)

**Archived**:
A person no longer in the household: gone from every list, the wall and sign-in, with everything they did kept. A parent can bring them back.
_Avoid_: removed, deleted, disabled (the word for a guest who may not sign in)
**Perch**:
The corner of the portal that tells a person when something waits for them, such as an unread letter, and opens to say what. A look names it (the Star Wars look calls it the Comm Deck).
_Avoid_: bell, notifications, inbox

### Looks

**Look**:
One complete appearance for the house: its colours, type, art and words. A household runs one look at a time; the default look is The Burrow's own.
_Avoid_: theme, skin (for the whole), pack (for the idea; a pack is its folder)

**Skin**:
A look's words: every user-facing name for a module, role, action or currency. A look without its own word for something uses the default look's word.
_Avoid_: vocabulary, strings, labels

**House words**:
The household's own names for itself: the house name, the daily title and the coin name. The family sets them, and the look's words weave them in.
_Avoid_: branding, house settings

**Icon**:
A small one-colour line picture that names an action or a place, such as tasks, letters or sign-out. A look may redraw any icon; one it leaves alone keeps the default look's.
_Avoid_: glyph (a person's avatar), symbol

**Mascot**:
A look's helper character, who cheers a finished day and keeps an empty list, an empty perch or what waits in the shop company. The default look has none; the Star Wars look's is a droid.
_Avoid_: droid (that look's mascot), helper, character

**Type role**:
One job type does on a page, and the look chooses its face: display for names, wordmarks and caps labels; body for sentences, lists and buttons, including a heading that is a whole sentence; mono for codes such as a PIN; scripture for the words of a verse; hand for the words of a letter. A look that leaves a role unchosen uses the default look's face.
_Avoid_: font role, font token, typeface slot

**Ground**:
The page behind everything else, painted by the look, which may carry a pattern. Text on the ground uses the look's light-on-ground colours. The portal and the kitchen wall each have their own ground; a look that does not paint one gets the default look's.
_Avoid_: background, backdrop, wallpaper

**Ground peak**:
The brightest colour a ground's pattern paints, which text on that ground must stay readable against. The portal's ground and the wall's ground each have their own peak.
_Avoid_: highlight, max colour

**Surface**:
Anything that paints its own background over the ground, such as a panel, sheet or dialog. Text on a surface uses the look's ink colours. A surface never sits inside another surface; a tinted band or a divided row inside one is part of it, not a second surface.
_Avoid_: card (a card is a Remembrall study card), box, tile

**Scrim**:
A flat fill of near-solid ground colour laid behind text so the ground's pattern does not show through it: a band behind a line, or a whole region such as a side menu or a phone bar. A scrim is part of the ground, not a surface, so text on it uses the light-on-ground colours.
_Avoid_: overlay, backdrop

### The durable record

**Export**:
The set of plain files, readable by a person without the app, that holds everything the family would want to keep if The Burrow stopped running.
_Avoid_: backup, dump, snapshot

**Snapshot**:
A verified copy of the live database file, taken while the server runs.
_Avoid_: backup, export

**Restore**:
Rebuilding a working Burrow database from an export alone.
_Avoid_: import, recovery, reload

**Round trip**:
Restoring an export and exporting the result again; the export survives when the second export is byte-identical to the first.
_Avoid_: re-export, regeneration

**Golden export**:
The family's most recent real export, used as the reference a round trip must reproduce.
_Avoid_: fixture, sample export

**Restore drill**:
A rehearsal that restores an export into a throwaway database and proves nothing was lost against the live one.
_Avoid_: restore test, recovery check

### Made-up households

**Demo family**:
The made-up household that ships with The Burrow, so it runs before anyone sets it up. Its content stops the moment the family's own takes its place.
_Avoid_: sample family, default family

**Stress family**:
A made-up household at every extreme a screen must survive: the longest words allowed, the biggest numbers, empty lists, counts past their cap. It shows whether a screen holds up; nobody lives in it.
_Avoid_: test family, fixture family

**Stress set**:
The demo data served to the stress family in place of the demo family's: a full day of events, twelve countdowns, dinner, groceries, faces, music, the map and the weather, each at its limit. It lives in memory only and gives way to live data.
_Avoid_: stress data, stress mode
