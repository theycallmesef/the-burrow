-- #7: an optional cosmetic title under a person's name ("Commander"). Display-only: no ranks are earned.
-- Set in the family roster (data/family.local.json) or at the Keeper's Desk; NULL renders as before.
ALTER TABLE users ADD COLUMN title TEXT;
