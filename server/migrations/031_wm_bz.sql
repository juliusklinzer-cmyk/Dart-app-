-- WM: Zusatzdaten von Bzzoiro (Live-Verlauf, Anwurf, Quoten je Buchmacher,
-- Direktvergleich, ELO-Prognose) je Spiel und Spielerdaten (Rang, ELO, Land).
-- Alles in Bzzoiro-Ausrichtung (player1/player2); gedreht = 1 heisst
-- player1 ist unser Spieler b.
CREATE TABLE IF NOT EXISTS wm_bz (
  spiel_id    TEXT PRIMARY KEY,
  bz_id       INTEGER NOT NULL,
  gedreht     INTEGER NOT NULL DEFAULT 0,
  info        TEXT,
  quoten      TEXT,
  h2h         TEXT,
  prognose    TEXT,
  info_at     TEXT,
  quoten_at   TEXT,
  h2h_at      TEXT,
  prognose_at TEXT
);
CREATE TABLE IF NOT EXISTS wm_bz_spieler (
  name_key   TEXT PRIMARY KEY,
  bz_id      INTEGER,
  name       TEXT,
  land       TEXT,
  elo        INTEGER,
  rang       INTEGER,
  updated_at TEXT
);
