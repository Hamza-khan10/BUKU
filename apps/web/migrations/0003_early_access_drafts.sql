-- Early access saved as you go (D-154): from the moment someone gives their email and agrees, each
-- answer is kept here, so if they stop halfway BUKU can help them finish. Finishing moves the signup
-- into `waitlist` (whose checks stay as they are) and deletes the row here; rows nobody finishes are
-- deleted 30 days after their last answer. Only the website's own Worker reaches it (the DB binding).
-- The website checks every answer first; these checks hold even if that ever slipped.

CREATE TABLE IF NOT EXISTS waitlist_drafts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  -- SHA-256 of the visitor's draft key (a private cookie); the key itself is never stored.
  key_hash     TEXT NOT NULL UNIQUE CHECK (length(key_hash) = 64 AND key_hash NOT GLOB '*[^0-9a-f]*'),
  email        TEXT NOT NULL CHECK (
                 length(email) BETWEEN 3 AND 254 AND email = lower(email)
                 AND email LIKE '%_@_%._%' AND email NOT GLOB '*[ ]*'),
  kind         TEXT NOT NULL CHECK (kind IN ('business', 'customer')),
  -- The answers given so far, each checked like the finished form's (a JSON object, kept small).
  answers      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(answers) AND json_type(answers) = 'object'
                 AND length(answers) <= 2000),
  -- How far they got: the last question answered.
  step         TEXT CHECK (step IS NULL OR (length(step) BETWEEN 1 AND 20 AND step NOT GLOB '*[^a-z]*')),
  source       TEXT CHECK (source IS NULL OR length(source) <= 80),
  utm_source   TEXT CHECK (utm_source IS NULL OR length(utm_source) <= 80),
  utm_medium   TEXT CHECK (utm_medium IS NULL OR length(utm_medium) <= 80),
  utm_campaign TEXT CHECK (utm_campaign IS NULL OR length(utm_campaign) <= 80),
  ip_hash      TEXT CHECK (ip_hash IS NULL OR (length(ip_hash) = 64 AND ip_hash NOT GLOB '*[^0-9a-f]*')),
  consent_at   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  -- When BUKU last got in touch about finishing (once is enough).
  contacted_at TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS waitlist_drafts_updated ON waitlist_drafts (updated_at);
CREATE INDEX IF NOT EXISTS waitlist_drafts_ip_recent ON waitlist_drafts (ip_hash, created_at)
  WHERE ip_hash IS NOT NULL;
