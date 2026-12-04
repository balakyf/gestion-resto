-- Secrets kept on the server only (never in the shared records the screens receive): the key that signs the
-- QR code links of the tables.
CREATE TABLE IF NOT EXISTS app_secrets (
  name text PRIMARY KEY,
  value text NOT NULL
);
