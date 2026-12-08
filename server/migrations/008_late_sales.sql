-- A sale typed in afterwards by the manager (the till was offline) may belong to no cash session:
-- its money was never in the drawer that is counted, so it must not change any session's count.
ALTER TABLE payments ALTER COLUMN shift_id DROP NOT NULL;
