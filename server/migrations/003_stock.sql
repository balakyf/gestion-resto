-- Stock: one catalogue of articles, a quantity per place (magasin, bar, cuisine), and every change written as a movement.
CREATE TABLE stock_articles (
  id text PRIMARY KEY,
  record jsonb NOT NULL,
  active boolean NOT NULL DEFAULT true,
  qty_mag numeric(14,3) NOT NULL DEFAULT 0,
  qty_bar numeric(14,3) NOT NULL DEFAULT 0,
  qty_cui numeric(14,3) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE stock_moves (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL,
  art text NOT NULL REFERENCES stock_articles(id),
  loc text NOT NULL,
  qty numeric(14,3) NOT NULL,
  cost int NOT NULL DEFAULT 0,
  who text,
  staff_id text,
  ref text
);
CREATE INDEX stock_moves_at ON stock_moves (id DESC);
CREATE INDEX stock_moves_art ON stock_moves (art, id DESC);
CREATE SEQUENCE stock_tr_seq;
CREATE TABLE stock_transfers (
  id text PRIMARY KEY,
  status text NOT NULL,
  record jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE stock_inv_seq;
CREATE TABLE stock_counts (
  id text PRIMARY KEY,
  loc text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  who text,
  n int NOT NULL,
  gaps int NOT NULL,
  value int NOT NULL
);
-- order lines already taken out of stock (at « Prêt » or at payment), so a line is never deducted twice
CREATE TABLE stock_sold (
  line text PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now()
);
