# UX rules

One written standard for every screen, on the portal and the kitchen wall, in every look. Words here follow the [glossary](../GLOSSARY.md#looks): **ground**, **surface**, **scrim**. A panel is never called a "card" (that word belongs to the Memory verses' study card).

Other rules live in one place and are linked, not copied:

- Wall size, no-scroll and arm's-length touch: [AGENTS.md §3](../AGENTS.md#3-the-19201080-no-scroll-wall-geometry-contract).
- CSS and React traps (ink scales, tokens, no `<svg>` touch roots): [AGENTS.md §5](../AGENTS.md#5-css--react-traps-that-have-actually-bitten).
- What a look supplies: [docs/ADD-A-LOOK.md](ADD-A-LOOK.md).

## Words

- **Ground**: the page behind everything, with its pattern. A **scrim** is part of the ground: a translucent wash behind text so it reads. Adding one does not add a surface.
- **Surface**: a panel painted on the ground, with its own fill. One full **frame** is border + radius + shadow.
- **Tinted band**: a row or strip inside a surface with a different fill, no border, no shadow.
- **Divided row**: one item in a list inside a surface, set off by a rule line.

## The rules

1. **Each font role has a job.** Display, body, mono, scripture, hand each do one thing. Pairings per look are settled in #20.
2. **Nothing small on the ground.** Text under 20 px, or in muted ink, takes one of three fixes, and no fourth:
   1. move it onto a surface;
   2. put a scrim behind it;
   3. make it at least 20 px in full-strength on-ground ink.
3. **No surface inside a surface.** Inside a surface, tinted bands and divided rows are allowed. A second full frame is not. Controls (buttons, inputs) are exempt.
4. **Corners nest.** Inner radius = outer radius − border − padding, never less than half the outer radius.
5. **Every control answers back.** Hover, focus ring, pressed, loading (same width, a second press ignored), then success, or a reason with a retry. A disabled control says why. A selected choice never relies on colour alone.
6. **Phone inputs are at least 16 px**, so iOS does not zoom the page.
7. **Stress-test every new screen**: long names, empty lists, 5-digit counts, 99+ badges. The fixture is the stress family ([#30](https://github.com/theycallmesef/the-burrow/issues/30)).
8. **Portal touch targets are at least 44 px.** The wall keeps 64 px ([AGENTS.md §3](../AGENTS.md#3-the-19201080-no-scroll-wall-geometry-contract)).
9. **Colour, type, shadow and radius come only from the look's settings.** Shadow style is the look's choice; Mandalorian Covert keeps its hard offset shadow.

Basis: Laws of UX, Figure-Ground (2, 3), Common Region (3), Fitts (8), Doherty (5).

## Ground peak

*Coming (ticket 3).* Each look will declare the brightest colour its ground pattern paints, and text colours meant for the ground will be checked against it.

## Census

*Coming (ticket 4).* A counted list of today's violations that can only go down; no change may add one.
