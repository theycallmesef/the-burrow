-- The perch's "seen" route is gone (#251), and this table held only what it wrote: when a person last looked, which
-- nothing read. IF EXISTS keeps the drop safe to run on any database.
DROP TABLE IF EXISTS bell_seen;
