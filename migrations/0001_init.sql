-- Fur: rescue appeals whose money goes to the vet clinic. Every payment is simulated: no money moves.

CREATE TABLE clinics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  registration TEXT NOT NULL,         -- the clinic's veterinary registration number
  demo INTEGER NOT NULL DEFAULT 0     -- 1 = a fictional clinic for the demo
);

-- status: held | awaiting_clinic -> live -> funded -> recovered; declined and rejected end it.
CREATE TABLE appeals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  species TEXT NOT NULL CHECK (species IN ('cat', 'dog', 'other')),
  story TEXT NOT NULL,
  rescuer TEXT NOT NULL,
  clinic_id TEXT NOT NULL REFERENCES clinics (id),
  items TEXT NOT NULL,                -- JSON [{label, myr}]
  bill_myr INTEGER NOT NULL,
  raised_myr INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('held', 'awaiting_clinic', 'live', 'funded', 'recovered', 'declined', 'rejected')),
  hold_reason TEXT,
  cover_photo TEXT,
  photos_checked INTEGER NOT NULL DEFAULT 0, -- how many earlier photos this appeal's photos were compared with
  client TEXT NOT NULL,               -- SHA-256 of the poster's address
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  confirmed_at TEXT
);
CREATE INDEX appeals_status ON appeals (status, created_at);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  appeal_id TEXT NOT NULL REFERENCES appeals (id),
  position INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  vector BLOB NOT NULL,               -- the image model's unit vector, int8
  coach_score REAL,                   -- the photo coach's score, 0-100, as the browser computed it
  match_photo TEXT,                   -- the earlier photo it matched, if any
  match_similarity REAL
);
CREATE INDEX photos_appeal ON photos (appeal_id);

CREATE TABLE gifts (
  id TEXT PRIMARY KEY,
  appeal_id TEXT NOT NULL REFERENCES appeals (id),
  item INTEGER,                       -- index into appeals.items, or NULL for "wherever it's needed"
  amount_myr INTEGER NOT NULL,
  tip_myr INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('simulated', 'held')),
  reason TEXT,
  risk REAL,                          -- the abuse model's score
  via TEXT,                           -- the share code of the link the donor came through
  client TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX gifts_appeal ON gifts (appeal_id, created_at);
CREATE INDEX gifts_client ON gifts (client, created_at);
CREATE INDEX gifts_via ON gifts (via);

CREATE TABLE updates (
  id TEXT PRIMARY KEY,
  appeal_id TEXT NOT NULL REFERENCES appeals (id),
  text TEXT NOT NULL,
  r2_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX updates_appeal ON updates (appeal_id, created_at);
