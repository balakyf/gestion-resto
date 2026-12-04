-- Team: shifts and the weekly planning, clock-in by PIN, advances and payroll, line timings for waiter performance.
CREATE TABLE team_shifts (
  code text PRIMARY KEY,
  label text NOT NULL,
  start_t text NOT NULL,
  end_t text NOT NULL,
  sort int NOT NULL DEFAULT 0
);
INSERT INTO team_shifts(code, label, start_t, end_t, sort) VALUES
  ('M', 'Matin', '08:00', '16:00', 1), ('C', 'Cuisine', '15:00', '23:00', 2), ('S', 'Soir', '17:00', '01:00', 3);
-- one row per person and day that has a shift; no row = day off
CREATE TABLE team_plan (
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  day date NOT NULL,
  code text NOT NULL,
  PRIMARY KEY (staff_id, day)
);
-- one row per arrival; `day` is the service day (a shift that ends after midnight belongs to the day it started)
CREATE TABLE team_clock (
  id bigserial PRIMARY KEY,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  day date NOT NULL,
  in_at timestamptz NOT NULL,
  out_at timestamptz,
  by_in text,
  by_out text,
  edited_by text
);
CREATE INDEX team_clock_day ON team_clock (day, staff_id);
CREATE INDEX team_clock_open ON team_clock (staff_id) WHERE out_at IS NULL;
CREATE TABLE team_advances (
  id bigserial PRIMARY KEY,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  month text NOT NULL,
  amount int NOT NULL CHECK (amount > 0),
  note text,
  who text,
  cancelled boolean NOT NULL DEFAULT false
);
-- a month's payroll: adjustments while it is open, the figures paid once it is closed
CREATE TABLE team_payroll (
  month text NOT NULL,
  staff_id text NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  worked_fix int,
  other int NOT NULL DEFAULT 0,
  note text,
  paid jsonb,
  paid_at timestamptz,
  PRIMARY KEY (month, staff_id)
);
-- when a line was marked ready and when it was served, and by whose table; cancelled lines too
CREATE TABLE line_stats (
  uid text PRIMARY KEY,
  w text,
  ready_at timestamptz,
  served_at timestamptz,
  cancelled boolean NOT NULL DEFAULT false,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX line_stats_at ON line_stats (at);

-- Suppliers: purchase orders, what is owed (invoices, crate deposits) and paid, with due dates.
CREATE TABLE suppliers (
  id text PRIMARY KEY,
  record jsonb NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE po_seq;
CREATE TABLE purchase_orders (
  id text PRIMARY KEY,
  sup text NOT NULL REFERENCES suppliers(id),
  status text NOT NULL,
  record jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
-- signed amounts: invoices and deposits charged are owed (+), payments and crates returned are credited (−)
CREATE TABLE supplier_ledger (
  id bigserial PRIMARY KEY,
  sup text NOT NULL REFERENCES suppliers(id),
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  amount int NOT NULL,
  po text,
  due date,
  method text,
  note text,
  who text,
  staff_id text
);
CREATE INDEX supplier_ledger_sup ON supplier_ledger (sup, id);
-- crates and bottles on deposit: n > 0 is owed back to the supplier (or lent to a customer), n < 0 returned
CREATE TABLE deposit_moves (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  sup text REFERENCES suppliers(id),
  art text REFERENCES stock_articles(id),
  n int NOT NULL,
  amount int NOT NULL DEFAULT 0,
  cust text,
  ref text,
  closed boolean NOT NULL DEFAULT false,
  who text,
  staff_id text
);

-- Customers live in the shared state (client:<id>); campaigns sent to them are kept here.
CREATE TABLE campaigns (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  channel text NOT NULL,
  audience text NOT NULL,
  message text NOT NULL,
  n int NOT NULL,
  who text
);
