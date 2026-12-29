-- Usernames of players who ticked "Let the site's maker see my username". The token stays in their browser and takes the name back.
CREATE TABLE people (
  token TEXT PRIMARY KEY,
  site TEXT NOT NULL,
  user TEXT NOT NULL,
  since TEXT NOT NULL,
  last TEXT NOT NULL,
  reports INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
