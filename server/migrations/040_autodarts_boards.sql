-- Autodarts am Tablet (25.12.2026): die Bruecke am PC an der Scheibe haengt an
-- einem Konto und reicht erkannte Darts ueber den Server an ein anderes Geraet
-- desselben Kontos weiter. Gespeichert wird nur die Kopplung (Schluessel als
-- Hash), nie ein Wurf.
CREATE TABLE autodarts_boards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_autodarts_boards_user ON autodarts_boards(user_id);
