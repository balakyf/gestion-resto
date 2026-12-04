-- Revisions of shared data come from one sequence, so a key deleted and created again
-- (a table paid then reopened) never gets a revision a device already holds.
CREATE SEQUENCE IF NOT EXISTS rev_seq;
SELECT setval('rev_seq', GREATEST((SELECT COALESCE(MAX(rev), 0) FROM entities), 1));
