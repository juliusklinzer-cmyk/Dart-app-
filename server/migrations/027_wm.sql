-- Darts-WM 2026/27: Reiter "WM" mit Tippspiel (Julius 13.12.2026).
-- Spielplan und Auslosung stehen fest in js/wm-daten.js; hier liegt nur,
-- was sich waehrend des Turniers aendert. Ein Turnier ist ueber wm_id
-- unterscheidbar, damit eine spaetere WM dieselben Tabellen nutzt.

-- Ergebnisse, Termine und Live-Stand je Spiel (Runde 1: r1-01..r1-64,
-- danach r2-01.., r3-.., r4-.., vf-.., hf-.., f-01). Leer = wie in den
-- festen Daten. Von Hand gepflegt (Team-Admins) oder aus einer Datenquelle.
CREATE TABLE wm_spiel (
  wm_id      TEXT NOT NULL,
  spiel_id   TEXT NOT NULL,
  tag        TEXT,             -- YYYY-MM-DD (Ansetzung ab Runde 2)
  session    TEXT,             -- 'N' Nachmittag, 'A' Abend
  nr         INTEGER,          -- Reihenfolge in der Session
  a_name     TEXT,             -- nur falls die Paarung von Hand korrigiert wird
  b_name     TEXT,
  saetze_a   INTEGER,          -- Endstand bzw. Live-Stand in Saetzen
  saetze_b   INTEGER,
  avg_a      REAL,
  avg_b      REAL,
  verlauf    TEXT,             -- JSON [[legs_a, legs_b], ...] je Satz
  statistik  TEXT,             -- JSON { a: {...}, b: {...} }: Average, First 9, 180er, 140+, 100+, Checkouts
  live       INTEGER NOT NULL DEFAULT 0,  -- 1 = laeuft gerade
  legs_a     INTEGER,          -- Legs im laufenden Satz
  legs_b     INTEGER,
  quote_a    REAL,             -- Siegquote (dezimal), nur zur Info
  quote_b    REAL,
  quelle     TEXT,             -- 'hand' oder Name der Datenquelle
  geaendert_von TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (wm_id, spiel_id)
);

-- Wer im Team mitspielt. Geld bewegt die App nicht: bezahlt hakt die
-- Kasse (Kassenwart) oder ein Team-Admin ab.
CREATE TABLE wm_teilnahme (
  wm_id      TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id    TEXT NOT NULL,
  bezahlt    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (wm_id, user_id)
);
CREATE INDEX wm_teilnahme_team ON wm_teilnahme (wm_id, team_id);

-- Ein Tipp je Spiel und Konto (Saetze). Gesperrt ab Beginn der Session.
CREATE TABLE wm_tipp (
  wm_id      TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spiel_id   TEXT NOT NULL,
  a          INTEGER NOT NULL,
  b          INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (wm_id, user_id, spiel_id)
);

-- Bonus-Tipps: hf1..hf4 (Halbfinalist je Turnierviertel), wm (Weltmeister).
CREATE TABLE wm_bonus (
  wm_id      TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  art        TEXT NOT NULL,
  spieler    TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (wm_id, user_id, art)
);

-- Tipp-Gaeste (Julius 13.12.): Freunde ausserhalb der Mannschaft spielen
-- beim Tippspiel mit. Sie kommen ueber einen WM-Einladungslink, bekommen ein
-- kleines Konto (Name, E-Mail, Passwort) und sehen NUR den WM-Bereich. Ihr
-- Konto liegt im internen Team 'wm-gast' - so tauchen sie in keiner Liste
-- einer Mannschaft auf; ihr Tippspiel-Team steht in wm_teilnahme.team_id.
ALTER TABLE users ADD COLUMN nur_wm INTEGER NOT NULL DEFAULT 0;
INSERT OR IGNORE INTO teams (id, name, sdm_name, status, created_at, rollen_uebernommen)
  VALUES ('wm-gast', 'WM-Tippspiel', NULL, 'intern', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1);
-- Ein WM-Link gilt fuer viele Konten (bis zum Bonus-Schluss), nicht nur fuer eins.
