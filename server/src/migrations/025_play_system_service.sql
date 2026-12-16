ALTER TABLE apps ADD COLUMN play_system_service INTEGER NOT NULL DEFAULT 0 CHECK (play_system_service IN (0, 1));
