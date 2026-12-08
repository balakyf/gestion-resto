-- Phone notifications for waiters (web push, see src/push.ts).
-- One row per phone that said yes. It ends with the session it was made in: locking the tablet stops them.
CREATE TABLE push_subs (
  endpoint text PRIMARY KEY,
  token text NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  keys jsonb NOT NULL,
  origin text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subs_staff ON push_subs(staff_id);
-- the server's own key pair for push, made on first use
CREATE TABLE push_keys (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_key text NOT NULL,
  private_key text NOT NULL
);
