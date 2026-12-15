ALTER TABLE chat_messages ADD COLUMN in_context INTEGER NOT NULL DEFAULT 0 CHECK (in_context IN (0, 1));
