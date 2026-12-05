-- Belay server schema, version 22: Phase 5's texts, Option A (docs/design/phase5-calls-texts.md, "Texts";
-- docs/protocol.md, "Texts rules"). Google Messages stays the phone's texting app and names Belay its
-- archival app; Belay reads new texts on the phone with simple rules (no cloud, no ML) and sends the
-- server counts and alerts, never a conversation. Off until a parent turns it on. Never anything about
-- texts with 911, an emergency number, 988, a short number or a private number: the phone never reads
-- them, and the server drops any that arrive. Times are integers: milliseconds since the epoch, UTC.

-- Each phone's texts (the policy's `texts`). A phone without a row reads no texts. Turning texts on or
-- off, the tier and the self-harm alerts are a parent's alone: never an AI app's, not even as a
-- proposal, and never a caregiver's. Kept while texts are off, for next time.
CREATE TABLE text_settings (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  via TEXT NOT NULL DEFAULT 'archival' CHECK (via IN ('archival', 'sms_app')),
  tier INTEGER NOT NULL DEFAULT 2 CHECK (tier BETWEEN 1 AND 3),
  self_harm_alerts INTEGER NOT NULL DEFAULT 1 CHECK (self_harm_alerts IN (0, 1)),
  enabled_at INTEGER,                       -- when texts were last turned on
  changed_at INTEGER NOT NULL,
  changed_by TEXT REFERENCES parents(id) ON DELETE SET NULL,  -- NULL: the server's CLI
  dropped INTEGER NOT NULL DEFAULT 0,       -- counts and alerts the phone sent that the setting didn't ask for: not kept
  dropped_at INTEGER                        -- the last time one was
) STRICT;

-- A possible danger the phone's rules found in one text (POST /api/v1/texts), idempotent by the
-- phone's id. `line`, at tier 3 only and never for self_harm: the one message, at most 280
-- characters, the kid's or the other person's words (untrusted). "This was a mistake" marks the
-- alert and deletes its line. Kept a year, then deleted by the hourly clean-up.
CREATE TABLE text_alerts (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  id TEXT NOT NULL,                         -- the phone's UUID
  at INTEGER NOT NULL,                      -- when the text was sent or received (the phone's clock)
  category TEXT NOT NULL CHECK (category IN ('unknown_contact', 'meet_up', 'secrecy', 'explicit_request', 'personal_info', 'scam', 'bullying', 'self_harm')),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'concern', 'urgent')),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  contact_id TEXT,                          -- the contact, as the phone named it (it may have been removed since)
  contact_name TEXT,                        -- that contact's name when the alert arrived (the family's words)
  number TEXT,                              -- E.164, only for someone who isn't a contact
  rules_version INTEGER NOT NULL CHECK (rules_version >= 1),
  line TEXT,                                -- tier 3 only, never self_harm: untrusted
  received_at INTEGER NOT NULL,
  notified_at INTEGER,                      -- when the parents' browsers were told (urgent ones)
  mistake_at INTEGER,                       -- when a parent marked it "This was a mistake"
  mistake_by TEXT REFERENCES parents(id) ON DELETE SET NULL,
  PRIMARY KEY (device_id, id),
  CHECK (contact_id IS NULL OR number IS NULL)
) STRICT;
CREATE INDEX text_alerts_at ON text_alerts(family_id, device_id, at);
CREATE INDEX text_alerts_received ON text_alerts(family_id, received_at);

-- How many texts the kid sent and got each day with each contact, or each number that isn't a
-- contact's (POST /api/v1/texts): the phone sends the day's totals so far, and the larger count
-- stays, so a day sent again changes nothing. Kept 90 days.
CREATE TABLE text_stats (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  day TEXT NOT NULL,                        -- "YYYY-MM-DD", the phone's local day
  who TEXT NOT NULL,                        -- the contact's id, or the number: one row each a day
  contact_id TEXT,                          -- the contact, as the phone named it
  contact_name TEXT,                        -- that contact's name when the counts arrived
  number TEXT,                              -- E.164, only for someone who isn't a contact
  sent INTEGER NOT NULL CHECK (sent BETWEEN 0 AND 100000),
  received INTEGER NOT NULL CHECK (received BETWEEN 0 AND 100000),
  received_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, day, who),
  CHECK ((contact_id IS NULL) <> (number IS NULL))
) STRICT;
CREATE INDEX text_stats_day ON text_stats(family_id, day);

-- A row names only its own family's phone and parents, and never moves to another family (020's rule).
CREATE TRIGGER text_settings_family BEFORE INSERT ON text_settings
  WHEN (NEW.changed_by IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.changed_by))
    OR NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'text_settings: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER text_settings_family_update BEFORE UPDATE OF family_id, changed_by, device_id ON text_settings
  WHEN NEW.family_id IS NOT OLD.family_id
    OR (NEW.changed_by IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.changed_by))
    OR NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'text_settings: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER text_alerts_family BEFORE INSERT ON text_alerts
  WHEN (NEW.mistake_by IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.mistake_by))
    OR NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'text_alerts: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER text_alerts_family_update BEFORE UPDATE OF family_id, mistake_by, device_id ON text_alerts
  WHEN NEW.family_id IS NOT OLD.family_id
    OR (NEW.mistake_by IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.mistake_by))
    OR NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'text_alerts: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER text_stats_family BEFORE INSERT ON text_stats
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'text_stats: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER text_stats_family_update BEFORE UPDATE OF family_id, device_id ON text_stats
  WHEN NEW.family_id IS NOT OLD.family_id
    OR NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'text_stats: a row stays in its family, and names only its family''s rows'); END;
