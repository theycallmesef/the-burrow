# UX rules

One written standard for every screen, on the portal and the kitchen wall, in every look. Words here follow the [glossary](../GLOSSARY.md#looks): **ground**, **surface**, **scrim**. A panel is never called a "card" (that word belongs to the Memory verses' study card).

Other rules live in one place and are linked, not copied:

- Wall size, no-scroll and arm's-length touch: [AGENTS.md §3](../AGENTS.md#3-the-19201080-no-scroll-wall-geometry-contract).
- CSS and React traps (ink scales, tokens, no `<svg>` touch roots): [AGENTS.md §5](../AGENTS.md#5-css--react-traps-that-have-actually-bitten).
- What a look supplies: [docs/ADD-A-LOOK.md](ADD-A-LOOK.md).

## Words

**Ground**, **surface** and **scrim** are defined in the [glossary](../GLOSSARY.md#looks). Two more words for inside a surface:

- **Frame**: border + radius + shadow. A surface has one full frame.
- **Tinted band**: a row or strip inside a surface with a different fill, no border, no shadow.
- **Divided row**: one item in a list inside a surface, set off by a rule line.

## The rules

1. **Each [type role](../GLOSSARY.md#looks) has a job.** Five roles, each with one job:
   - display: names, wordmarks and caps labels;
   - body: sentences, lists and buttons;
   - mono: codes;
   - scripture: verse words;
   - hand: letter words.

   A heading that is a whole sentence (it has a verb or ends in punctuation, like "Good evening, Alex." or "All done for today.") is set in the body face, not display: add the shared `.sentence-heading` class. Headings default to display. This is checked in review, not by a census.

   **Pairing rule** (also in [ADD-A-LOOK](ADD-A-LOOK.md#type-roles)): one display face and one body face that share a mood. Display only for names and labels of a few words. Scripture may be a third face, never the display face, and must read well at 20 px. Hand only for letter words; mono only for codes. A look's token block may use a role in its own selectors for a look-specific touch, but client code never names a face. The wall asks for the same roles (`--display` for caps labels, `--body` for sentences and buttons); the base look's token block answers them there with a Pi-safe serif stack.
2. **Nothing small or faint on the ground.** On the portal, text on the ground uses a peak-checked on-ground colour (an `--on-*` setting, see [Ground peak](#ground-peak)) at 14 px or more; tracked caps labels may be 12 px (the size floors are checked in review; the colours are checked by `verify-custom`). Muted on-ground colours (`--on-bg-2`, `--on-bg-3`) are for secondary lines only. The wall keeps 20 px. A flat ground-colour fill (side menu, phone bar, save bar, full-screen viewer) is a [scrim](../GLOSSARY.md#looks). When text falls short, fix it in this order, and no other:
   1. a label grows, at full strength;
   2. section content moves onto its surface;
   3. a scrim, only where the text must stay over the ground.
3. **No surface inside a surface.** Inside a surface, tinted bands and divided rows are allowed. A box inside a surface that has its own fill *and* its own border is a second surface, shadow or not; a tinted band has a fill and no border. Controls (buttons, inputs), tags and avatars are exempt.
4. **Corners nest.** Inner radius = outer radius − border − padding, never less than half the outer radius.
5. **Every control answers back.** Hover, focus ring, pressed, loading (same width, a second press ignored), then success, or a reason with a retry. A disabled control says why. A selected choice never relies on colour alone.
6. **Phone inputs are at least 16 px**, so iOS does not zoom the page.
7. **Stress-test every new screen**: long names, empty lists, 5-digit counts, 99+ badges. The fixture is the [stress family](../GLOSSARY.md#made-up-households): `bun run stress [--look <id>]` serves it on http://127.0.0.1:7790 (the wall is `/panel`) and prints every member's login. Look at the screen as a parent, as the child with 99,999 coin and as the child with nothing, in every look. A component test takes its values from `STRESS` (`test/fixtures/stress-family.ts`). For a wall screen, also run `bun tools/verify-wall-browser.ts --stress`: it opens every wall view in every look, fails if the 1920×1080 wall can scroll, and saves screenshots in `var/stress-shots/<look>/`. Look at them: text cut off inside the stage does not fail the check.
8. **Portal touch targets are at least 44 px.** The wall keeps 64 px ([AGENTS.md §3](../AGENTS.md#3-the-19201080-no-scroll-wall-geometry-contract)).
9. **Colour, type, shadow and radius come only from the look's settings.** Shadow style is the look's choice; Mandalorian Covert keeps its hard offset shadow.

Basis: Laws of UX, Figure-Ground (2, 3), Common Region (3), Fitts (8), Doherty (5).

## Ground peak

Text on the ground can land on the ground's pattern (stars, a lattice, flecks), so the flat `--bg` is not the worst case.

- The portal and the kitchen wall paint different grounds, so each look declares two peaks, each an opaque colour in its token block: `--ground-peak` (the brightest colour the portal's ground paints) and `--wall-ground-peak` (the wall's). A quiet portal can pass while the wall keeps its sparkle.
- The checker classifies each ground rule. If **every** selector in the rule names the wall (a class `.wall`, `.panel`, or one beginning `wall-`), it is the wall's ground and is held to `--wall-ground-peak`. Any other ground rule, including the ground hook, is the portal's and is held to `--ground-peak`; a rule mixing wall and non-wall selectors counts as the portal's. Rules in client CSS and in a look's token block are classified the same way.
- The loader proves each declaration against the look's ground CSS (read with lightningcss). Every colour stop of every ground rule of that ground, laid over `--bg`, may be no brighter than its peak. A ground rule is a rule with a gradient `background-image` on `background-color: var(--bg)`, plus the portal's ground hook, `[data-ground]`. Rules the look's tokens.css writes count, and so do the client's own unthemed ones. A stop the checker cannot read is reported, never skipped. A pattern painted over any other background colour (say `--bg-2`) is not a ground rule to the checker, so keep patterns on `--bg`.
- Every on-ground text colour (the `--on-*` settings) must reach **4.5:1** against `--bg`, against `--bg-2` (the flat fill a [scrim](../GLOSSARY.md#looks) paints) and against each peak. A setting marked `largeTextOnly` in `shared/look-settings.ts` needs **3:1**.
- `bun run verify-custom` reports each failure by name. Failures the repo's looks have today are listed in `KNOWN_GROUND_ISSUES` (`tools/verify-custom.ts`); it is empty now. The list only shrinks, and a listed failure that stops happening must be removed.

Basis: Figure-Ground (2), Contrast / WCAG 1.4.3.

## Census

A counted list of today's violations that can only go down. `bun run verify-custom` prints every count with its owner issue on each run and holds each to `tools/census-baseline.json`:

- a count **above** its baseline fails: no change may add a violation;
- a count **below** its baseline warns "lower the baseline to N" (the PR that fixes violations lowers it, so the ratchet can't drift back up);
- a census with no baseline, or a baseline naming an unknown census, fails.
- a change that widens what a census counts (a phrase added to `LOOK_PHRASES`) raises its baseline to the new real count in the same change; that is a recount, not a new violation.

CSS censuses are measured with a real parser (lightningcss), so comments and tokens never count. Censuses live in `tools/census.ts`; add one by adding an entry and its baseline.

| Census | Counts | Owner |
|---|---|---|
| `font-faces` | `font-family` / `font` values, and custom properties holding a face stack, in `client/src` CSS that name a face instead of a look setting (`var(--…)`) or `inherit` (rule 1, rule 9) | [#20](https://github.com/theycallmesef/the-burrow/issues/20) |
| `raw-radius` | `border-radius` values that are not a look setting (`var(--…)`), `0` or `inherit` (rule 4, rule 9); fixed when a file is touched | none |
| `raw-shadow` | `box-shadow` values that are not a look setting or `none` (rule 9); fixed when a file is touched | none |
| `art-outside-looks` | `url(` references to a file, not a data URI or fragment: art a look cannot replace | [#28](https://github.com/theycallmesef/the-burrow/issues/28) |
| `small-portal-inputs` | `font-size` under 16 px on a portal `input`, `select` or `textarea` selector, read from parsed selectors; wall selectors (`.panel`, `.wall`, `client/src/wall/`) are exempt (rule 6) | [#96](https://github.com/theycallmesef/the-burrow/issues/96) |
| `look-phrases` | Phrases (`LOOK_PHRASES` in `shared/skin.ts`, seeded with the Comms first-visit lines and the Owlery's own phrases) written in a client string or JSX text: copy a look cannot reword; comments and skin keys do not count. At 0 since #104: any hit fails | none |
| `wall-settings-typed-words` | Words a Wall settings page types itself: JSX text with letters, and a plain `aria-label`, `placeholder`, `title` or `alt` string, in `client/src/screens/wall-settings/`; a skin read does not count | [#23](https://github.com/theycallmesef/the-burrow/issues/23) |
