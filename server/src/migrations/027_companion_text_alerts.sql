ALTER TABLE companions ADD COLUMN text_session TEXT;
ALTER TABLE companions ADD COLUMN text_enabled_at INTEGER;
ALTER TABLE companions ADD COLUMN text_status TEXT CHECK (text_status IN ('active', 'paused', 'permission_needed', 'unavailable'));
ALTER TABLE companions ADD COLUMN text_checked_at INTEGER;

CREATE TABLE companion_text_alerts (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  companion_id TEXT NOT NULL,
  id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('meet_up','secrecy','explicit_request','personal_info','scam','bullying','self_harm')),
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  at INTEGER NOT NULL,
  FOREIGN KEY (family_id, companion_id) REFERENCES companions(family_id, id) ON DELETE CASCADE,
  PRIMARY KEY (family_id, companion_id, id)
) STRICT;

CREATE INDEX companion_text_alerts_recent ON companion_text_alerts(family_id, companion_id, at DESC, id DESC);

CREATE TRIGGER companion_text_alerts_family_update BEFORE UPDATE OF family_id ON companion_text_alerts
  WHEN NEW.family_id IS NOT OLD.family_id
  BEGIN SELECT RAISE(ABORT, 'companion_text_alerts: a row stays in its family, and names only its family''s rows'); END;
