CREATE TABLE promo_credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  transaction_id INTEGER REFERENCES payment_transactions(id),
  target_type TEXT NOT NULL,
  kind TEXT NOT NULL,
  days INTEGER NOT NULL DEFAULT 7,
  used_target_id INTEGER,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
