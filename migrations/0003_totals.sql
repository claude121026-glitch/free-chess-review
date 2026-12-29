-- What reports find, added up for everyone at a level. No usernames, games, visitor ids or dates.
CREATE TABLE totals (
  site TEXT NOT NULL,
  level INTEGER NOT NULL,
  id TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (site, level, id)
) WITHOUT ROWID;
