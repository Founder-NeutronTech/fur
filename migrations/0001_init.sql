-- Pets listed by shelters, and the gifts made to them. Every gift is simulated: no money moves.

CREATE TABLE pets (
  id TEXT PRIMARY KEY,
  shelter TEXT NOT NULL,
  name TEXT NOT NULL,
  species TEXT NOT NULL CHECK (species IN ('dog', 'cat')),
  description TEXT NOT NULL DEFAULT '',
  form TEXT NOT NULL,                 -- the validated form, JSON
  proba TEXT NOT NULL,                -- the wait model's five class probabilities, JSON, computed by the Worker
  expected_days REAL NOT NULL,
  daily_cost_myr INTEGER NOT NULL,
  goal_myr INTEGER NOT NULL,          -- expected_days x daily_cost_myr, rounded up
  raised_myr INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX pets_created ON pets (created_at);

CREATE TABLE gifts (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL REFERENCES pets (id),
  amount_myr INTEGER NOT NULL CHECK (amount_myr > 0),
  days INTEGER NOT NULL,              -- days of care the gift pays for
  status TEXT NOT NULL CHECK (status IN ('simulated', 'held')),
  reason TEXT,                        -- why a gift was held
  client TEXT NOT NULL,               -- SHA-256 of the client address; never the address itself
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX gifts_pet ON gifts (pet_id, created_at);
CREATE INDEX gifts_client ON gifts (client, created_at);
