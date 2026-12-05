-- Ardoises: what a client or a member of staff owes. A bill put on the tab is a charge; the debt is settled at the
-- till (payment) or kept back from pay (deduction); a cancelled ticket that was on the tab is taken off (cancel).
-- Tab ids: 'client:<client id>' or 'staff:<staff id>'. Balance = charges − payments − deductions − cancels.
CREATE TABLE IF NOT EXISTS tab_entries (
  id bigserial PRIMARY KEY,
  tab_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('charge', 'payment', 'deduction', 'cancel')),
  amount int NOT NULL CHECK (amount > 0),
  payment_id text,
  shift_id int REFERENCES shifts(id),
  method text,
  ref text,
  who text,
  staff_id text,
  note text,
  at timestamptz NOT NULL DEFAULT now(),
  uid text UNIQUE
);
CREATE INDEX IF NOT EXISTS tab_entries_tab ON tab_entries(tab_id);
CREATE INDEX IF NOT EXISTS tab_entries_shift ON tab_entries(shift_id);
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS tab_cash int;
-- sales by payment method and ticket counts, kept with the till when it closes (Z report)
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS sales jsonb;
