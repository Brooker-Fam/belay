-- Belay server schema, version 19: Sign in with Google, for parents (docs/server.md, "Sign in with
-- Google"), when the server has a Google OAuth client (BELAY_GOOGLE_CLIENT_ID and _SECRET). A
-- family that doesn't want passwords links each parent to a Google account: setting Belay up with
-- it, joining with an invite, or Connect Google in Settings. Only a linked account signs in; Google
-- never makes an account by itself. Caregivers keep passwords. Times are integers: milliseconds
-- since the epoch, UTC.

-- A parent's Google account. Google names it by `sub`, which never changes: that's who it is.
-- The email can change, and could one day be another account's, so it's only for Settings to
-- show which account this is (Google said it was verified).
CREATE TABLE google_accounts (
  parent_id TEXT PRIMARY KEY REFERENCES parents(id) ON DELETE CASCADE,  -- one Google account a parent
  sub TEXT NOT NULL UNIQUE,                 -- the ID token's sub: Google's id for the account
  email TEXT NOT NULL,                      -- as Google last said it, verified
  linked_at INTEGER NOT NULL
) STRICT;

-- 0 for a parent made with Google who hasn't chosen a password. Their password_hash (NOT NULL
-- since version 1) is then argon2id of 32 random bytes that nobody kept: no password matches it,
-- and checking one takes as long as for any other parent. Choosing a password (Settings, or the
-- reset-password command) makes it 1. Every parent from before this has a password: 1.
ALTER TABLE parents ADD COLUMN has_password INTEGER NOT NULL DEFAULT 1 CHECK (has_password IN (0, 1));

-- A sign-in with Google under way: made when a browser leaves for Google, and used up when it
-- comes back (auth/google.ts), within 10 minutes. Only hashes: the state itself and the PKCE
-- verifier are in that browser's own cookie, and the nonce comes back inside Google's ID token.
CREATE TABLE google_flows (
  state_hash TEXT PRIMARY KEY,              -- SHA-256 of the state
  nonce_hash TEXT NOT NULL,                 -- SHA-256 of the nonce
  purpose TEXT NOT NULL CHECK (purpose IN ('sign_in', 'ai_app', 'setup', 'invite', 'connect')),
  parent_id TEXT REFERENCES parents(id) ON DELETE CASCADE,  -- connect: the parent who asked; NULL otherwise
  detail TEXT NOT NULL,                     -- JSON: what the purpose carries back (auth/google.ts)
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
