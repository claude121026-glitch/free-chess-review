-- How often a player who shares their username uses each part of the site. features is 1 only for those who agreed to that;
-- players who shared before this was added agreed to the username and the number of reports.
ALTER TABLE people ADD COLUMN features INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN reviews INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN puzzles INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN lines INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN shares INTEGER NOT NULL DEFAULT 0;
