-- Belay server schema, version 21: the chat on the parent pages (server/src/chat/), on a server with an
-- AI Gateway key. Each parent's own: their consent to what the chat sends to the AI model, and their
-- conversations, which no other parent sees. What each message cost is kept apart from its words, so the
-- budgets still count it after a parent deletes their chat history. The server's own spend on the chat, all
-- families together, for its monthly budget, is the operator's. Times are integers: milliseconds since the
-- epoch, UTC. Money is whole micro-dollars.

-- A parent accepted the chat's consent card: what goes to the AI model, through whom, and what the chat
-- isn't. A new version of the card (CHAT_CONSENT_VERSION, chat/store.ts) asks again.
CREATE TABLE chat_consents (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  parent_id TEXT NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  accepted_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, parent_id)
) STRICT;

-- One conversation of one parent's.
CREATE TABLE chat_threads (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX chat_threads_parent ON chat_threads(family_id, parent_id, updated_at);

-- What the parent typed, and Belay's answer as the parent saw it. Never a tool's result: the chat reads the
-- family's data again when it needs it. Deleted after 90 days (maintenance.ts), or when the parent deletes
-- their chat history.
CREATE TABLE chat_messages (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('parent', 'belay')),
  text TEXT NOT NULL,
  cards TEXT,                               -- JSON: the cards with an answer (a help card, proposals by id), or NULL
  at INTEGER NOT NULL
) STRICT;
CREATE INDEX chat_messages_thread ON chat_messages(family_id, thread_id, at);
CREATE INDEX chat_messages_at ON chat_messages(family_id, at);

-- Each message a parent sent, by what it cost and nothing it said: the parent's messages a day and the
-- family's budgets count these. Kept 90 days, whatever happens to the conversation.
CREATE TABLE chat_turns (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES parents(id) ON DELETE SET NULL,  -- NULL once the parent is removed: the family's spend still counts
  at INTEGER NOT NULL,
  model TEXT NOT NULL,
  steps INTEGER NOT NULL DEFAULT 0,          -- model calls
  fresh_tokens INTEGER NOT NULL DEFAULT 0,   -- prompt tokens neither read from the cache nor written to it
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micro INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX chat_turns_at ON chat_turns(family_id, at);
CREATE INDEX chat_turns_parent ON chat_turns(family_id, parent_id, at);

-- The operator's: every family's chat spend in a calendar month (UTC), for BELAY_CHAT_SERVER_MONTHLY_BUDGET_MICRO.
-- A family deleted, or its history, takes nothing off it.
CREATE TABLE chat_spend (
  month TEXT PRIMARY KEY,                    -- "2026-12"
  cost_micro INTEGER NOT NULL DEFAULT 0
) STRICT;

-- A row names only its own family's parent and conversation, and never moves to another family (020's rule).
CREATE TRIGGER chat_consents_family BEFORE INSERT ON chat_consents
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'chat_consents: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_consents_family_update BEFORE UPDATE OF family_id, parent_id ON chat_consents
  WHEN NEW.family_id IS NOT OLD.family_id
    OR NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'chat_consents: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_threads_family BEFORE INSERT ON chat_threads
  WHEN NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'chat_threads: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_threads_family_update BEFORE UPDATE OF family_id, parent_id ON chat_threads
  WHEN NEW.family_id IS NOT OLD.family_id
    OR NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id)
  BEGIN SELECT RAISE(ABORT, 'chat_threads: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_messages_family BEFORE INSERT ON chat_messages
  WHEN NEW.family_id IS NOT (SELECT family_id FROM chat_threads WHERE id = NEW.thread_id)
  BEGIN SELECT RAISE(ABORT, 'chat_messages: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_messages_family_update BEFORE UPDATE OF family_id, thread_id ON chat_messages
  WHEN NEW.family_id IS NOT OLD.family_id
    OR NEW.family_id IS NOT (SELECT family_id FROM chat_threads WHERE id = NEW.thread_id)
  BEGIN SELECT RAISE(ABORT, 'chat_messages: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_turns_family BEFORE INSERT ON chat_turns
  WHEN (NEW.parent_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id))
  BEGIN SELECT RAISE(ABORT, 'chat_turns: a row stays in its family, and names only its family''s rows'); END;
CREATE TRIGGER chat_turns_family_update BEFORE UPDATE OF family_id, parent_id ON chat_turns
  WHEN NEW.family_id IS NOT OLD.family_id
    OR (NEW.parent_id IS NOT NULL AND NEW.family_id IS NOT (SELECT family_id FROM parents WHERE id = NEW.parent_id))
  BEGIN SELECT RAISE(ABORT, 'chat_turns: a row stays in its family, and names only its family''s rows'); END;
