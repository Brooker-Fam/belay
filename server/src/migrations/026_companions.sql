CREATE TABLE companion_codes (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  code_hash TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX companion_codes_expiry ON companion_codes(family_id, expires_at);

CREATE TABLE companions (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  last_sync INTEGER NOT NULL,
  agreement TEXT NOT NULL DEFAULT '',
  UNIQUE (family_id, id)
) STRICT;

CREATE TABLE companion_requests (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  companion_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('talk','help','app','time','agreement')),
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  reply TEXT,
  replied_at INTEGER,
  CHECK ((replied_at IS NULL) = (reply IS NULL)),
  FOREIGN KEY (family_id, companion_id) REFERENCES companions(family_id, id) ON DELETE CASCADE,
  PRIMARY KEY (family_id, companion_id, id)
) STRICT;
CREATE INDEX companion_requests_pending ON companion_requests(family_id, companion_id) WHERE replied_at IS NULL;

CREATE TRIGGER companion_codes_family_update BEFORE UPDATE OF family_id ON companion_codes
  WHEN NEW.family_id IS NOT OLD.family_id
  BEGIN SELECT RAISE(ABORT, 'companion_codes: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER companions_family_update BEFORE UPDATE OF family_id ON companions
  WHEN NEW.family_id IS NOT OLD.family_id
  BEGIN SELECT RAISE(ABORT, 'companions: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER companion_requests_family_update BEFORE UPDATE OF family_id ON companion_requests
  WHEN NEW.family_id IS NOT OLD.family_id
  BEGIN SELECT RAISE(ABORT, 'companion_requests: a row stays in its family, and names only its family''s rows'); END;
