-- Reiter "Online" (Julius 29.11.2026): eigene Online-Spiele, die auf
-- Mitspieler warten, und Anfragen zum Mitspielen, die der Ersteller zulaesst
-- oder ablehnt. Dazu je laufendem Online-Spiel eine kurze Zeile zum Stand
-- ("Julius 301 · Tobi 140"), die die schreibende App mitschickt - der
-- Server rechnet keine Spielregeln.
CREATE TABLE online_lobbys (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,                 -- quick | cricket | rtw | finisher
  einst      TEXT,                          -- kurze Zeile zu den Einstellungen ("501 · Best of 3")
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'wartet', -- wartet | gestartet | zu
  live_id    TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX online_lobbys_status ON online_lobbys(status);

CREATE TABLE online_anfragen (
  ziel       TEXT NOT NULL,                 -- Id der Runde (online_lobbys.id)
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'offen', -- offen | ja | nein
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (ziel, user_id)
);

ALTER TABLE live_games ADD COLUMN kurz TEXT;
