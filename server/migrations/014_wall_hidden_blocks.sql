-- Blocks on the wall (#116 for #45): the content blocks a parent hid from the kitchen wall's home board.
-- One row per hidden block; no rows means every block shows. Written only through PUT /api/wall-settings/blocks,
-- which refuses a set the wall cannot draw (shared/wall-blocks.ts). The header and the dock are never here.
CREATE TABLE IF NOT EXISTS wall_hidden_blocks (
  block TEXT PRIMARY KEY CHECK (block IN ('today', 'music', 'tasks', 'photo', 'verse'))
);
