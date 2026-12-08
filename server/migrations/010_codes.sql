-- Random numbers on receipts (see src/codes.ts).
-- Every staff member gets a 3-digit code, printed on the receipt instead of the waiter's name.
DO $$
DECLARE s record; n text;
BEGIN
  FOR s IN SELECT id FROM staff WHERE coalesce(record->>'code', '') = '' ORDER BY id LOOP
    LOOP
      n := (100 + floor(random() * 900))::int::text;
      EXIT WHEN NOT EXISTS (SELECT 1 FROM staff WHERE record->>'code' = n);
    END LOOP;
    UPDATE staff SET record = record || jsonb_build_object('code', n), rev = rev + 1 WHERE id = s.id;
  END LOOP;
END $$;

-- Ticket numbers are now random: two tickets must never share one.
CREATE UNIQUE INDEX payments_ticket_no ON payments(ticket_no);
