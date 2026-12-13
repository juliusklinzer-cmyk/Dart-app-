-- WM-Tippspiel (13.12.2026): Regeln wie bei Kicktipp nachgeschaerft.
-- ausfall: Spiel faellt aus oder wird kampflos gewertet -> zaehlt fuer niemanden.
-- zeit: offizielle Anwurfzeit des Spiels laut PDC (HH:MM MEZ), nur Anzeige;
--       gesperrt wird weiter zum Beginn der Session.
ALTER TABLE wm_spiel ADD COLUMN ausfall INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wm_spiel ADD COLUMN zeit TEXT;
ALTER TABLE wm_spiel ADD COLUMN quote_stand TEXT;

-- Jede Aenderung an einem Ergebnis bleibt nachvollziehbar.
CREATE TABLE wm_spiel_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  wm_id     TEXT NOT NULL,
  spiel_id  TEXT NOT NULL,
  alt       TEXT,
  neu       TEXT,
  von       TEXT,
  quelle    TEXT,
  at        TEXT NOT NULL
);
CREATE INDEX wm_spiel_log_spiel ON wm_spiel_log (wm_id, spiel_id);
