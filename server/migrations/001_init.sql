CREATE TABLE staff (
  id text PRIMARY KEY,
  username text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  pin_hash text,
  record jsonb NOT NULL,
  status text NOT NULL DEFAULT 'active',
  rev int NOT NULL DEFAULT 1
);
CREATE TABLE sessions (
  token text PRIMARY KEY,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE entities (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  rev int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
CREATE TABLE shifts (
  id serial PRIMARY KEY,
  opened_at timestamptz NOT NULL DEFAULT now(),
  opened_by text,
  float int NOT NULL DEFAULT 0,
  closed_at timestamptz,
  closed_by text,
  counted jsonb,
  counted_total int,
  expected int,
  gap int,
  rev int NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX one_open_shift ON shifts ((closed_at IS NULL)) WHERE closed_at IS NULL;
CREATE SEQUENCE ticket_seq;
CREATE TABLE payments (
  id text PRIMARY KEY,
  ticket_no int NOT NULL,
  shift_id int NOT NULL REFERENCES shifts(id),
  total int NOT NULL,
  cash int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'paid',
  record jsonb NOT NULL,
  rev int NOT NULL DEFAULT 1,
  paid_at timestamptz NOT NULL DEFAULT now(),
  cashier text
);
CREATE TABLE activity_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  staff_id text,
  who text,
  kind text,
  text text,
  tid text,
  shift_id int
);
CREATE TABLE applied_changesets (
  id text PRIMARY KEY,
  response jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
