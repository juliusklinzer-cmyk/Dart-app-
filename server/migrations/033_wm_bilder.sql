-- WM (13.12.2026 spaet): Spielerfotos von Wikimedia Commons (freie Lizenz,
-- mit Urheber und Lizenz) und Karrierewerte von Bzzoiro.
CREATE TABLE wm_bild (
  name_key   TEXT PRIMARY KEY,
  qid        TEXT,
  datei      TEXT,
  urheber    TEXT,
  lizenz     TEXT,
  lizenz_url TEXT,
  mime       TEXT,
  bild       BLOB,
  updated_at TEXT NOT NULL
);
ALTER TABLE wm_bz_spieler ADD COLUMN karriere TEXT;
