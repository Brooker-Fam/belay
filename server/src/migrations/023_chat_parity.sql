-- Belay server schema, version 23: the chat can ask for everything on the parent page (docs/mcp.md,
-- "Every action on the parent page, from the chat"). AI apps' proposals gain the rest of the parent
-- page's changes that aren't a parent's alone, each a list of parts with what each part was when it
-- was proposed (family/parts): the web filter, texts, calls' settings, location, a phone's other
-- settings, an answer to the kid, caregivers, stages and the family's settings. A proposal about the
-- whole family (caregivers, stages, the family's settings) is about no one phone: its device_id is
-- NULL. Made again for its CHECK constraint and the NULL, with every kind before it; no other table
-- refers to it. Its family triggers go with it, so they're made again too, a phone named only when
-- there is one.
CREATE TABLE proposals_v23 (
  id TEXT PRIMARY KEY,
  device_id TEXT REFERENCES devices(id) ON DELETE CASCADE,  -- NULL: about the whole family
  kind TEXT NOT NULL CHECK (kind IN ('allow_app', 'resume', 'lift_restriction', 'web_filter_off', 'new_apps_allow', 'screen_time', 'move_stage', 'calls', 'mobile_data',
                                     'web', 'texts', 'call_settings', 'location', 'phone', 'answer', 'caregivers', 'stages', 'family')),
  package TEXT,                             -- allow_app
  restriction TEXT,                         -- lift_restriction
  payload TEXT,                             -- JSON: screen_time, calls and mobile_data, the change with what each part was; move_stage, the stage; the newer kinds, their parts
  reason TEXT NOT NULL,                     -- the AI app's words
  client_name TEXT NOT NULL,                -- which connected app
  parent_id TEXT REFERENCES parents(id) ON DELETE SET NULL,  -- whose connection
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'outdated')),
  decided_by TEXT REFERENCES parents(id) ON DELETE SET NULL,
  decided_at INTEGER,
  context TEXT,                             -- JSON: what it was about when it was made (family/proposals.ts)
  outdated_why TEXT,                        -- for 'outdated': what changed, in words
  family_id TEXT NOT NULL DEFAULT '' REFERENCES families(id) ON DELETE CASCADE,
  -- A family's proposal is about no phone; a phone's names it.
  CHECK (device_id IS NOT NULL OR kind IN ('caregivers', 'stages', 'family'))
) STRICT;
INSERT INTO proposals_v23 (id, device_id, kind, package, restriction, payload, reason, client_name, parent_id, created_at, status, decided_by, decided_at, context, outdated_why, family_id)
  SELECT id, device_id, kind, package, restriction, payload, reason, client_name, parent_id, created_at, status, decided_by, decided_at, context, outdated_why, family_id
  FROM proposals ORDER BY rowid;
DROP TABLE proposals;
ALTER TABLE proposals_v23 RENAME TO proposals;
CREATE INDEX proposals_status ON proposals(status, created_at);
CREATE INDEX proposals_family ON proposals(family_id, status);

CREATE TRIGGER proposals_family BEFORE INSERT ON proposals
  WHEN (NEW.decided_by IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.decided_by))
    OR (NEW.parent_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id))
    OR (NEW.device_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id))
  BEGIN SELECT RAISE(ABORT, 'proposals: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER proposals_family_update BEFORE UPDATE OF family_id, decided_by, parent_id, device_id ON proposals
  WHEN NEW.family_id IS NOT OLD.family_id
    OR (NEW.decided_by IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.decided_by))
    OR (NEW.parent_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id))
    OR (NEW.device_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM devices WHERE id = NEW.device_id))
  BEGIN SELECT RAISE(ABORT, 'proposals: a row stays in its family, and names only its family''s rows'); END;
