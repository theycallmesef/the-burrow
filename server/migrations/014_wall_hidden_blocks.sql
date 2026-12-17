-- #45: Blocks on the wall. One row per content block a parent has taken off the kitchen wall's
-- home board; no rows means every block shows. Written only through PUT /api/wall-settings/blocks,
-- which refuses the frame (header, dock), Tasks, unknown ids and an emptied column
-- (shared/wall-blocks.ts). Exported as wall.json and restored with it.
CREATE TABLE wall_hidden_blocks (
  block TEXT PRIMARY KEY CHECK (block IN ('today', 'music', 'photo', 'verse'))
);
