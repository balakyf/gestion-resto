-- Expenses: money paid out of the till or the bank, by category, with an optional photo of the receipt.
-- Other modules (payroll, supplier payments) insert here too: every column they leave out has a default.
CREATE TABLE IF NOT EXISTS expenses (
  id text PRIMARY KEY,
  day date NOT NULL DEFAULT current_date,
  cat text NOT NULL,
  label text NOT NULL,
  amount int NOT NULL CHECK (amount > 0),
  src text NOT NULL DEFAULT 'caisse',
  who text,
  staff_id text,
  status text NOT NULL DEFAULT 'ok',
  ref text,
  note text,
  has_photo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancel_reason text,
  cancelled_by text,
  cancelled_at timestamptz
);
CREATE INDEX IF NOT EXISTS expenses_day ON expenses (day DESC, created_at DESC);
CREATE TABLE IF NOT EXISTS expense_photos (
  id text PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
  mime text NOT NULL,
  data bytea NOT NULL
);
