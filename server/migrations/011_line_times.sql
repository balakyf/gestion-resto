-- Service times: every moment of a line's timer, and what the line was, kept after the table has paid (see src/times.ts).
ALTER TABLE line_stats
  ADD COLUMN sent_at timestamptz,
  ADD COLUMN accepted_at timestamptz,
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN unavail boolean NOT NULL DEFAULT false,
  ADD COLUMN item text,
  ADD COLUMN name text,
  ADD COLUMN dest text,
  ADD COLUMN tid text,
  ADD COLUMN kind text,
  ADD COLUMN round text;
CREATE INDEX line_stats_sent ON line_stats (dest, sent_at);
