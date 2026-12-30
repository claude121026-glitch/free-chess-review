-- Players who want an alert when they have finished playing: one row per browser and username (functions/api/alerts.js, alerts/worker.js).
CREATE TABLE alerts (
  endpoint TEXT NOT NULL,         -- the browser's own alert address
  user TEXT NOT NULL COLLATE NOCASE,
  p256dh TEXT NOT NULL,           -- the two keys that only that browser can read alerts with
  auth TEXT NOT NULL,
  since TEXT NOT NULL,            -- day
  last INTEGER NOT NULL,          -- when the newest game we know of ended, in seconds
  etag TEXT,                      -- Chess.com's mark for the list we saw last
  due INTEGER NOT NULL DEFAULT 0, -- when to look again, in seconds
  PRIMARY KEY (endpoint, user)
);
CREATE INDEX alerts_due ON alerts (due);
