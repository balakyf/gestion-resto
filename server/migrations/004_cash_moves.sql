-- Cash taken out of or put into the drawer during service (market money, bank deposit, change, expense paid from the till).
-- The amount expected at closing is the float + cash payments + money put in − money taken out.
CREATE TABLE cash_moves (
  id text PRIMARY KEY,
  shift_id int NOT NULL REFERENCES shifts(id),
  kind text NOT NULL CHECK (kind IN ('in', 'out')),
  reason text NOT NULL,
  label text NOT NULL DEFAULT '',
  amount int NOT NULL CHECK (amount > 0),
  who text,
  staff_id text,
  approved_by text,
  at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'ok',
  cancel_reason text,
  cancelled_by text,
  cancelled_at timestamptz,
  rev int NOT NULL DEFAULT 1,
  expense_id text
);
CREATE INDEX cash_moves_shift ON cash_moves(shift_id);
-- what the closing found, kept with the till for the Z report
ALTER TABLE shifts ADD COLUMN cash_sales int, ADD COLUMN moves_in int, ADD COLUMN moves_out int;
