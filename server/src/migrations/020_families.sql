-- belay:foreign_keys=off
-- Belay server schema, version 20 (hosted Belay: docs/design/hosted-belay.md): one server, many families,
-- each walled off from the others. A `families` table, and a `family_id` on every row of every family's
-- table, `NOT NULL REFERENCES families(id) ON DELETE CASCADE`: deleting a family's row deletes everything it
-- owns. The operator's tables keep none: the server's own settings, the AI clients that registered,
-- sign-ins with Google under way (019's google_flows: each is made before anyone knows which family it's
-- for, and lasts 10 minutes), backups, backup checks and the database's sizes. Today's family, if the
-- database has one, becomes the first family, and the operator's own. Times are integers: milliseconds
-- since the epoch, UTC.
--
-- Some tables are made again, for uniqueness that becomes per family (a stage's number, a caregiver's
-- name, a browser's push address, a version of Belay), so this runs with foreign keys off, as SQLite's own
-- way to change a table says (db.ts checks every foreign key before it commits).

CREATE TABLE families (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  how TEXT NOT NULL CHECK (how IN ('before_families', 'setup', 'signup')),  -- how it began
  operator INTEGER NOT NULL DEFAULT 0 CHECK (operator IN (0, 1)),          -- the server's operator's own: it sees "This server" and the server's notices
  disabled_at INTEGER                                                       -- the operator turned it off: no one signs in, its phones wait (tenancy.ts)
) STRICT;
CREATE UNIQUE INDEX families_operator ON families(operator) WHERE operator = 1;

-- Today's family: only if the database has any of a family's data (Off belay, which migration 008 put in
-- every database, doesn't count). A new, empty database gets none: the setup link or a sign-up makes one.
INSERT INTO families (id, created_at, how, operator)
  SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
    COALESCE((SELECT MIN(created_at) FROM parents), (SELECT MIN(enrolled_at) FROM devices), CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    'before_families', 1
  WHERE EXISTS (SELECT 1 FROM access_tokens)
     OR EXISTS (SELECT 1 FROM agent_files)
     OR EXISTS (SELECT 1 FROM agent_offers)
     OR EXISTS (SELECT 1 FROM agreements)
     OR EXISTS (SELECT 1 FROM app_decisions)
     OR EXISTS (SELECT 1 FROM app_events)
     OR EXISTS (SELECT 1 FROM apps)
     OR EXISTS (SELECT 1 FROM audit_log)
     OR EXISTS (SELECT 1 FROM call_numbers)
     OR EXISTS (SELECT 1 FROM call_records)
     OR EXISTS (SELECT 1 FROM call_settings)
     OR EXISTS (SELECT 1 FROM caregiver_links)
     OR EXISTS (SELECT 1 FROM caregiver_phones)
     OR EXISTS (SELECT 1 FROM caregiver_push)
     OR EXISTS (SELECT 1 FROM caregiver_sessions)
     OR EXISTS (SELECT 1 FROM caregivers)
     OR EXISTS (SELECT 1 FROM commands)
     OR EXISTS (SELECT 1 FROM contact_numbers)
     OR EXISTS (SELECT 1 FROM contacts)
     OR EXISTS (SELECT 1 FROM devices)
     OR EXISTS (SELECT 1 FROM enrollment_codes)
     OR EXISTS (SELECT 1 FROM extra_time)
     OR EXISTS (SELECT 1 FROM fixes)
     OR EXISTS (SELECT 1 FROM google_accounts)
     OR EXISTS (SELECT 1 FROM handovers)
     OR EXISTS (SELECT 1 FROM invites)
     OR EXISTS (SELECT 1 FROM location_settings)
     OR EXISTS (SELECT 1 FROM mobile_data_apps)
     OR EXISTS (SELECT 1 FROM mobile_data_days)
     OR EXISTS (SELECT 1 FROM mobile_data_settings)
     OR EXISTS (SELECT 1 FROM network_days)
     OR EXISTS (SELECT 1 FROM network_lookups)
     OR EXISTS (SELECT 1 FROM network_private_domains)
     OR EXISTS (SELECT 1 FROM network_settings)
     OR EXISTS (SELECT 1 FROM oauth_codes)
     OR EXISTS (SELECT 1 FROM oauth_grants)
     OR EXISTS (SELECT 1 FROM parents)
     OR EXISTS (SELECT 1 FROM phone_help)
     OR EXISTS (SELECT 1 FROM phone_stages)
     OR EXISTS (SELECT 1 FROM place_events)
     OR EXISTS (SELECT 1 FROM places)
     OR EXISTS (SELECT 1 FROM policies)
     OR EXISTS (SELECT 1 FROM proposals)
     OR EXISTS (SELECT 1 FROM push_subscriptions)
     OR EXISTS (SELECT 1 FROM recovery_keys)
     OR EXISTS (SELECT 1 FROM requests)
     OR EXISTS (SELECT 1 FROM reviews)
     OR EXISTS (SELECT 1 FROM screen_time_rules)
     OR EXISTS (SELECT 1 FROM sessions)
     OR EXISTS (SELECT 1 FROM snapshots)
     OR EXISTS (SELECT 1 FROM stages WHERE off_belay = 0)
     OR EXISTS (SELECT 1 FROM usage_apps)
     OR EXISTS (SELECT 1 FROM usage_days)
     OR EXISTS (SELECT 1 FROM wifi_only_apps);

-- The family's settings, apart from the operator's (settings.ts): the same keys and JSON values.
CREATE TABLE family_settings (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,                      -- JSON
  PRIMARY KEY (family_id, key)
) STRICT;
INSERT INTO family_settings (family_id, key, value) SELECT f.id, s.key, s.value FROM settings s, families f WHERE s.key IN ('timezone', 'silent_hours', 'ai_scopes', 'usage_months', 'location_days', 'map_site', 'parent_numbers', 'call_days', 'network_days', 'mobile_data_days', 'activity_days', 'digest', 'digest_sent');
DELETE FROM settings WHERE key IN ('timezone', 'silent_hours', 'ai_scopes', 'usage_months', 'location_days', 'map_site', 'parent_numbers', 'call_days', 'network_days', 'mobile_data_days', 'activity_days', 'digest', 'digest_sent');

-- Every other family table gains the column. Its default, '', is no family: with foreign keys on, a row
-- that leaves it out is refused.
ALTER TABLE access_tokens ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE agreements ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE app_decisions ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE app_events ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE apps ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE audit_log ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE call_numbers ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE call_records ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE call_settings ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE caregiver_links ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE caregiver_phones ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE caregiver_sessions ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE commands ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE contact_numbers ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE contacts ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE devices ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE enrollment_codes ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE extra_time ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE fixes ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE google_accounts ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE handovers ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE invites ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE location_settings ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE mobile_data_apps ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE mobile_data_days ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE mobile_data_settings ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE network_days ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE network_lookups ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE network_private_domains ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE network_settings ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE oauth_codes ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE oauth_grants ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE parents ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE phone_help ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE place_events ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE places ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE policies ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE proposals ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE recovery_keys ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE requests ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE reviews ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE screen_time_rules ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE sessions ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE snapshots ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE usage_apps ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE usage_days ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;
ALTER TABLE wifi_only_apps ADD COLUMN family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE;

UPDATE access_tokens SET family_id = (SELECT id FROM families);
UPDATE agreements SET family_id = (SELECT id FROM families);
UPDATE app_decisions SET family_id = (SELECT id FROM families);
UPDATE app_events SET family_id = (SELECT id FROM families);
UPDATE apps SET family_id = (SELECT id FROM families);
UPDATE audit_log SET family_id = (SELECT id FROM families);
UPDATE call_numbers SET family_id = (SELECT id FROM families);
UPDATE call_records SET family_id = (SELECT id FROM families);
UPDATE call_settings SET family_id = (SELECT id FROM families);
UPDATE caregiver_links SET family_id = (SELECT id FROM families);
UPDATE caregiver_phones SET family_id = (SELECT id FROM families);
UPDATE caregiver_sessions SET family_id = (SELECT id FROM families);
UPDATE commands SET family_id = (SELECT id FROM families);
UPDATE contact_numbers SET family_id = (SELECT id FROM families);
UPDATE contacts SET family_id = (SELECT id FROM families);
UPDATE devices SET family_id = (SELECT id FROM families);
UPDATE enrollment_codes SET family_id = (SELECT id FROM families);
UPDATE extra_time SET family_id = (SELECT id FROM families);
UPDATE fixes SET family_id = (SELECT id FROM families);
UPDATE google_accounts SET family_id = (SELECT id FROM families);
UPDATE handovers SET family_id = (SELECT id FROM families);
UPDATE invites SET family_id = (SELECT id FROM families);
UPDATE location_settings SET family_id = (SELECT id FROM families);
UPDATE mobile_data_apps SET family_id = (SELECT id FROM families);
UPDATE mobile_data_days SET family_id = (SELECT id FROM families);
UPDATE mobile_data_settings SET family_id = (SELECT id FROM families);
UPDATE network_days SET family_id = (SELECT id FROM families);
UPDATE network_lookups SET family_id = (SELECT id FROM families);
UPDATE network_private_domains SET family_id = (SELECT id FROM families);
UPDATE network_settings SET family_id = (SELECT id FROM families);
UPDATE oauth_codes SET family_id = (SELECT id FROM families);
UPDATE oauth_grants SET family_id = (SELECT id FROM families);
UPDATE parents SET family_id = (SELECT id FROM families);
UPDATE phone_help SET family_id = (SELECT id FROM families);
UPDATE place_events SET family_id = (SELECT id FROM families);
UPDATE places SET family_id = (SELECT id FROM families);
UPDATE policies SET family_id = (SELECT id FROM families);
UPDATE proposals SET family_id = (SELECT id FROM families);
UPDATE recovery_keys SET family_id = (SELECT id FROM families);
UPDATE requests SET family_id = (SELECT id FROM families);
UPDATE reviews SET family_id = (SELECT id FROM families);
UPDATE screen_time_rules SET family_id = (SELECT id FROM families);
UPDATE sessions SET family_id = (SELECT id FROM families);
UPDATE snapshots SET family_id = (SELECT id FROM families);
UPDATE usage_apps SET family_id = (SELECT id FROM families);
UPDATE usage_days SET family_id = (SELECT id FROM families);
UPDATE wifi_only_apps SET family_id = (SELECT id FROM families);

-- Stages: numbered per family, and every family has its own Off belay (with the id 'off-belay', in its
-- family). A database with no family keeps no stage. A phone's stage is one of its own family's: the
-- foreign key says so.
DELETE FROM stages WHERE NOT EXISTS (SELECT 1 FROM families);
CREATE TABLE stages_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  number INTEGER NOT NULL CHECK (number >= 1),
  name TEXT NOT NULL,                       -- the family's words ("Explorer")
  how TEXT,                                 -- the family's words: how to reach this stage, shown under the one before
  rules TEXT NOT NULL,                      -- JSON: limits, schedules, exempt, if_unmeasured, self_serve, warn_before (family/screentime)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT REFERENCES parents(id) ON DELETE SET NULL,  -- NULL: the server's CLI
  off_belay INTEGER NOT NULL DEFAULT 0 CHECK (off_belay IN (0, 1)),
  PRIMARY KEY (family_id, id),
  UNIQUE (family_id, number)
) STRICT;
INSERT INTO stages_v20 (family_id, id, number, name, how, rules, created_at, updated_at, updated_by, off_belay)
  SELECT (SELECT id FROM families), id, number, name, how, rules, created_at, updated_at, updated_by, off_belay FROM stages ORDER BY rowid;

CREATE TABLE phone_stages_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL,
  since INTEGER NOT NULL,
  set_by TEXT REFERENCES parents(id) ON DELETE SET NULL,
  FOREIGN KEY (family_id, stage_id) REFERENCES stages_v20(family_id, id)
) STRICT;
INSERT INTO phone_stages_v20 (family_id, device_id, stage_id, since, set_by)
  SELECT (SELECT id FROM families), device_id, stage_id, since, set_by FROM phone_stages ORDER BY rowid;
DROP TABLE phone_stages;
DROP TABLE stages;
ALTER TABLE stages_v20 RENAME TO stages;
ALTER TABLE phone_stages_v20 RENAME TO phone_stages;
CREATE INDEX phone_stages_stage ON phone_stages(family_id, stage_id);
CREATE UNIQUE INDEX stages_off_belay ON stages(family_id) WHERE off_belay = 1;

-- Caregivers: a name is unique in its family ("Grandma" in two families); a username, on the whole
-- server, since their sign-in page doesn't know the family before it. The tables that refer to a
-- caregiver refer to the same ids.
CREATE TABLE caregivers_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE,        -- the parent's words ("Grandma"), one line, at most 40 characters: the kid sees it
  username TEXT UNIQUE COLLATE NOCASE,      -- chosen with the one-time link; NULL until then
  password_hash TEXT,                       -- argon2id, PHC string; NULL until then
  can_status INTEGER NOT NULL CHECK (can_status IN (0, 1)),
  can_pause INTEGER NOT NULL CHECK (can_pause IN (0, 1)),
  can_help INTEGER NOT NULL CHECK (can_help IN (0, 1)),
  can_locate INTEGER NOT NULL CHECK (can_locate IN (0, 1)),
  access_from INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  ended_at INTEGER,
  ended_by TEXT REFERENCES parents(id) ON DELETE SET NULL,
  created_by TEXT REFERENCES parents(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  joined_at INTEGER,
  last_signed_in_at INTEGER,
  UNIQUE (family_id, name)
) STRICT;
INSERT INTO caregivers_v20 (family_id, id, name, username, password_hash, can_status, can_pause, can_help, can_locate, access_from, ends_at, ended_at,
    ended_by, created_by, created_at, updated_at, joined_at, last_signed_in_at)
  SELECT (SELECT id FROM families), id, name, username, password_hash, can_status, can_pause, can_help, can_locate, access_from, ends_at, ended_at,
    ended_by, created_by, created_at, updated_at, joined_at, last_signed_in_at
  FROM caregivers ORDER BY rowid;
DROP TABLE caregivers;
ALTER TABLE caregivers_v20 RENAME TO caregivers;

-- Browsers for notifications: one subscription per family and browser, so a browser two families'
-- parents (or caregivers) use keeps one in each, and gets each family's notices.
CREATE TABLE push_subscriptions_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,                   -- at a known push service; a capability URL, never logged
  p256dh TEXT NOT NULL,                     -- the browser's public key, base64url
  auth TEXT NOT NULL,                       -- the browser's auth secret, base64url
  name TEXT NOT NULL,                       -- "Safari on iPhone", for Settings
  created_at INTEGER NOT NULL,
  last_sent_at INTEGER,
  UNIQUE (family_id, endpoint)
) STRICT;
INSERT INTO push_subscriptions_v20 (family_id, id, parent_id, endpoint, p256dh, auth, name, created_at, last_sent_at)
  SELECT (SELECT id FROM families), id, parent_id, endpoint, p256dh, auth, name, created_at, last_sent_at FROM push_subscriptions ORDER BY rowid;
DROP TABLE push_subscriptions;
ALTER TABLE push_subscriptions_v20 RENAME TO push_subscriptions;
CREATE INDEX push_subscriptions_parent ON push_subscriptions(parent_id);

CREATE TABLE caregiver_push_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,                   -- at a known push service; a capability URL, never logged
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  name TEXT NOT NULL,                       -- "Safari on iPhone"
  created_at INTEGER NOT NULL,
  last_sent_at INTEGER,
  UNIQUE (family_id, endpoint)
) STRICT;
INSERT INTO caregiver_push_v20 (family_id, id, caregiver_id, endpoint, p256dh, auth, name, created_at, last_sent_at)
  SELECT (SELECT id FROM families), id, caregiver_id, endpoint, p256dh, auth, name, created_at, last_sent_at FROM caregiver_push ORDER BY rowid;
DROP TABLE caregiver_push;
ALTER TABLE caregiver_push_v20 RENAME TO caregiver_push;
CREATE INDEX caregiver_push_caregiver ON caregiver_push(caregiver_id);

-- Versions of Belay: each family's own, kept as agents/<family>/<sha256>.apk (family/agent.ts moves a
-- file from before into the operator's family's folder). An offer is of one of its family's versions.
CREATE TABLE agent_files_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,                     -- of the file, lowercase hex
  size INTEGER NOT NULL,
  version_code INTEGER NOT NULL,            -- as the person who added it said
  version_name TEXT,
  added_at INTEGER NOT NULL,
  added_by TEXT REFERENCES parents(id) ON DELETE SET NULL,  -- NULL: the server's CLI
  PRIMARY KEY (family_id, sha256)
) STRICT;
INSERT INTO agent_files_v20 (family_id, sha256, size, version_code, version_name, added_at, added_by)
  SELECT (SELECT id FROM families), sha256, size, version_code, version_name, added_at, added_by FROM agent_files ORDER BY rowid;

CREATE TABLE agent_offers_v20 (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,
  offered_at INTEGER NOT NULL,
  offered_by TEXT REFERENCES parents(id) ON DELETE SET NULL,  -- NULL: the server's CLI
  state TEXT CHECK (state IN ('downloading', 'checking', 'installing', 'failed', 'done')),
  problem TEXT,                             -- the phone's words when it failed: untrusted
  state_at INTEGER,                         -- the phone's clock
  reported_at INTEGER,                      -- when the server heard
  installing_at INTEGER,                    -- when the phone first said it was installing
  done_at INTEGER,                          -- when the phone first ran this version or a newer one
  failure_told_at INTEGER,                  -- when the parents were told it failed
  FOREIGN KEY (family_id, sha256) REFERENCES agent_files_v20(family_id, sha256)
) STRICT;
INSERT INTO agent_offers_v20 (family_id, device_id, sha256, offered_at, offered_by, state, problem, state_at, reported_at, installing_at, done_at, failure_told_at)
  SELECT (SELECT id FROM families), device_id, sha256, offered_at, offered_by, state, problem, state_at, reported_at, installing_at, done_at, failure_told_at
  FROM agent_offers ORDER BY rowid;
DROP TABLE agent_offers;
DROP TABLE agent_files;
ALTER TABLE agent_files_v20 RENAME TO agent_files;
ALTER TABLE agent_offers_v20 RENAME TO agent_offers;

-- What lists a family's rows without a phone finds them by.
CREATE INDEX devices_family ON devices(family_id);
CREATE INDEX parents_family ON parents(family_id);
CREATE INDEX invites_family ON invites(family_id);
CREATE INDEX enrollment_codes_family ON enrollment_codes(family_id);
CREATE INDEX oauth_grants_family ON oauth_grants(family_id);
CREATE INDEX audit_log_family ON audit_log(family_id);
CREATE INDEX requests_family ON requests(family_id, status);
CREATE INDEX proposals_family ON proposals(family_id, status);

-- A row that belongs to a phone, a parent, a caregiver or an AI connection is in its family: these refuse
-- any other, so a slip in the code can't put one family's row under another family's phone.
CREATE TRIGGER access_tokens_family BEFORE INSERT ON access_tokens
  WHEN NEW.family_id IS NOT (SELECT family_id FROM oauth_grants WHERE id = NEW.grant_id)
  BEGIN SELECT RAISE(ABORT, 'access_tokens: a row is in its AI connection''s family'); END;
CREATE TRIGGER agent_offers_family BEFORE INSERT ON agent_offers
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'agent_offers: a row is in its phone''s family'); END;
CREATE TRIGGER agreements_family BEFORE INSERT ON agreements
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'agreements: a row is in its phone''s family'); END;
CREATE TRIGGER app_decisions_family BEFORE INSERT ON app_decisions
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'app_decisions: a row is in its phone''s family'); END;
CREATE TRIGGER app_events_family BEFORE INSERT ON app_events
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'app_events: a row is in its phone''s family'); END;
CREATE TRIGGER apps_family BEFORE INSERT ON apps
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'apps: a row is in its phone''s family'); END;
CREATE TRIGGER audit_log_family BEFORE INSERT ON audit_log
  WHEN (NEW.device_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id))
  BEGIN SELECT RAISE(ABORT, 'audit_log: a row is in its phone''s family'); END;
CREATE TRIGGER call_numbers_family BEFORE INSERT ON call_numbers
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'call_numbers: a row is in its phone''s family'); END;
CREATE TRIGGER call_records_family BEFORE INSERT ON call_records
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'call_records: a row is in its phone''s family'); END;
CREATE TRIGGER call_settings_family BEFORE INSERT ON call_settings
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'call_settings: a row is in its phone''s family'); END;
CREATE TRIGGER caregiver_links_family BEFORE INSERT ON caregiver_links
  WHEN NEW.family_id IS NOT (SELECT family_id FROM caregivers WHERE id = NEW.caregiver_id)
  BEGIN SELECT RAISE(ABORT, 'caregiver_links: a row is in its caregiver''s family'); END;
CREATE TRIGGER caregiver_phones_family BEFORE INSERT ON caregiver_phones
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
    OR NEW.family_id IS NOT (SELECT family_id FROM caregivers WHERE id = NEW.caregiver_id)
  BEGIN SELECT RAISE(ABORT, 'caregiver_phones: a row is in its caregiver''s and its phone''s family'); END;
CREATE TRIGGER caregiver_push_family BEFORE INSERT ON caregiver_push
  WHEN NEW.family_id IS NOT (SELECT family_id FROM caregivers WHERE id = NEW.caregiver_id)
  BEGIN SELECT RAISE(ABORT, 'caregiver_push: a row is in its caregiver''s family'); END;
CREATE TRIGGER caregiver_sessions_family BEFORE INSERT ON caregiver_sessions
  WHEN NEW.family_id IS NOT (SELECT family_id FROM caregivers WHERE id = NEW.caregiver_id)
  BEGIN SELECT RAISE(ABORT, 'caregiver_sessions: a row is in its caregiver''s family'); END;
CREATE TRIGGER commands_family BEFORE INSERT ON commands
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'commands: a row is in its phone''s family'); END;
CREATE TRIGGER contact_numbers_family BEFORE INSERT ON contact_numbers
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'contact_numbers: a row is in its phone''s family'); END;
CREATE TRIGGER contacts_family BEFORE INSERT ON contacts
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'contacts: a row is in its phone''s family'); END;
CREATE TRIGGER enrollment_codes_family BEFORE INSERT ON enrollment_codes
  WHEN (NEW.device_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id))
  BEGIN SELECT RAISE(ABORT, 'enrollment_codes: a row is in its phone''s family'); END;
CREATE TRIGGER extra_time_family BEFORE INSERT ON extra_time
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'extra_time: a row is in its phone''s family'); END;
CREATE TRIGGER fixes_family BEFORE INSERT ON fixes
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'fixes: a row is in its phone''s family'); END;
CREATE TRIGGER google_accounts_family BEFORE INSERT ON google_accounts
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'google_accounts: a row is in its parent''s family'); END;
CREATE TRIGGER handovers_family BEFORE INSERT ON handovers
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'handovers: a row is in its phone''s family'); END;
CREATE TRIGGER invites_family BEFORE INSERT ON invites
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.created_by)
  BEGIN SELECT RAISE(ABORT, 'invites: a row is in its parent''s family'); END;
CREATE TRIGGER location_settings_family BEFORE INSERT ON location_settings
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'location_settings: a row is in its phone''s family'); END;
CREATE TRIGGER mobile_data_apps_family BEFORE INSERT ON mobile_data_apps
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'mobile_data_apps: a row is in its phone''s family'); END;
CREATE TRIGGER mobile_data_days_family BEFORE INSERT ON mobile_data_days
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'mobile_data_days: a row is in its phone''s family'); END;
CREATE TRIGGER mobile_data_settings_family BEFORE INSERT ON mobile_data_settings
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'mobile_data_settings: a row is in its phone''s family'); END;
CREATE TRIGGER network_days_family BEFORE INSERT ON network_days
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'network_days: a row is in its phone''s family'); END;
CREATE TRIGGER network_lookups_family BEFORE INSERT ON network_lookups
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'network_lookups: a row is in its phone''s family'); END;
CREATE TRIGGER network_private_domains_family BEFORE INSERT ON network_private_domains
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'network_private_domains: a row is in its phone''s family'); END;
CREATE TRIGGER network_settings_family BEFORE INSERT ON network_settings
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'network_settings: a row is in its phone''s family'); END;
CREATE TRIGGER oauth_codes_family BEFORE INSERT ON oauth_codes
  WHEN (NEW.grant_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM oauth_grants WHERE id = NEW.grant_id))
    OR NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'oauth_codes: a row is in its AI connection''s and its parent''s family'); END;
CREATE TRIGGER oauth_grants_family BEFORE INSERT ON oauth_grants
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'oauth_grants: a row is in its parent''s family'); END;
CREATE TRIGGER phone_help_family BEFORE INSERT ON phone_help
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'phone_help: a row is in its phone''s family'); END;
CREATE TRIGGER phone_stages_family BEFORE INSERT ON phone_stages
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'phone_stages: a row is in its phone''s family'); END;
CREATE TRIGGER place_events_family BEFORE INSERT ON place_events
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'place_events: a row is in its phone''s family'); END;
CREATE TRIGGER places_family BEFORE INSERT ON places
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'places: a row is in its phone''s family'); END;
CREATE TRIGGER policies_family BEFORE INSERT ON policies
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'policies: a row is in its phone''s family'); END;
CREATE TRIGGER proposals_family BEFORE INSERT ON proposals
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'proposals: a row is in its phone''s family'); END;
CREATE TRIGGER push_subscriptions_family BEFORE INSERT ON push_subscriptions
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'push_subscriptions: a row is in its parent''s family'); END;
CREATE TRIGGER recovery_keys_family BEFORE INSERT ON recovery_keys
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'recovery_keys: a row is in its phone''s family'); END;
CREATE TRIGGER requests_family BEFORE INSERT ON requests
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'requests: a row is in its phone''s family'); END;
CREATE TRIGGER reviews_family BEFORE INSERT ON reviews
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'reviews: a row is in its phone''s family'); END;
CREATE TRIGGER screen_time_rules_family BEFORE INSERT ON screen_time_rules
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'screen_time_rules: a row is in its phone''s family'); END;
CREATE TRIGGER sessions_family BEFORE INSERT ON sessions
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'sessions: a row is in its parent''s family'); END;
CREATE TRIGGER snapshots_family BEFORE INSERT ON snapshots
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'snapshots: a row is in its phone''s family'); END;
CREATE TRIGGER usage_apps_family BEFORE INSERT ON usage_apps
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'usage_apps: a row is in its phone''s family'); END;
CREATE TRIGGER usage_days_family BEFORE INSERT ON usage_days
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'usage_days: a row is in its phone''s family'); END;
CREATE TRIGGER wifi_only_apps_family BEFORE INSERT ON wifi_only_apps
  WHEN NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id)
  BEGIN SELECT RAISE(ABORT, 'wifi_only_apps: a row is in its phone''s family'); END;
