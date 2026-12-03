-- Mehrere Teams, Phase 1 (DRT-134, Julius 03.12.2026): EINE App mit Teams
-- statt einer Instanz je Team. Jedes Konto gehoert zu genau einem Team;
-- alles Team-Interne (Spiele, Turniere, Zusagen, Kasse, Online, Live,
-- Einladungen, Liga-Tabelle, Spielbericht-Empfaenger, Game Day) traegt das
-- Team, und die API filtert danach. Blink 180 ist das erste Team: alle
-- vorhandenen Zeilen gehoeren ihm, sichtbar aendert sich fuer Blink 180 nichts.
--
-- team_id ist ueberall NOT NULL mit Voreinstellung 'blink180'. So bleibt
-- jeder Schreibweg, der das Team (noch) nicht nennt (Skripte, alte Tests),
-- beim Gruendungsteam, statt eine unsichtbare Zeile ohne Team anzulegen.
-- Die API nennt das Team bei jedem Einfuegen ausdruecklich.

CREATE TABLE teams (
  id         TEXT PRIMARY KEY,               -- kurze feste Kennung ('blink180')
  name       TEXT NOT NULL,                  -- Anzeigename in der App
  sdm_name   TEXT,                           -- Name bei der Ligaleitung (steeldart-muenchen.de)
  status     TEXT NOT NULL DEFAULT 'aktiv',  -- aktiv | wartet (Anmeldung, Phase 4) | gesperrt
  created_at TEXT NOT NULL
);
INSERT INTO teams (id, name, sdm_name, status, created_at)
  VALUES ('blink180', 'Blink 180', 'Blink 180', 'aktiv', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Konten: ein Team je Konto.
ALTER TABLE users ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';
CREATE INDEX users_team ON users(team_id);

-- Spiele, Turniere, Online-Spiele und -Runden, Einladungen, Kasse, Zusagen:
-- eine Spalte dazu, alle bisherigen Zeilen sind Blink 180.
ALTER TABLE games ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';
CREATE INDEX games_team_seq ON games(team_id, seq);

ALTER TABLE tournaments ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';
CREATE INDEX tournaments_team ON tournaments(team_id, status);

ALTER TABLE live_games ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';
CREATE INDEX live_games_team ON live_games(team_id, status);

ALTER TABLE online_lobbys ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';

ALTER TABLE einladungen ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';

ALTER TABLE kasse ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';
CREATE INDEX kasse_team ON kasse(team_id, datum);

ALTER TABLE liga_zusagen ADD COLUMN team_id TEXT NOT NULL DEFAULT 'blink180';
CREATE INDEX liga_zusagen_team ON liga_zusagen(team_id, termin_id);

-- Tabellen mit einem Schluessel, der bisher fuer die ganze App galt, bekommen
-- das Team in den Schluessel: neu anlegen, umkopieren, alte weg. Keine andere
-- Tabelle verweist auf sie.

-- Kassenjahr, Anfangsbestand, Beitrag, PayPal-Link: je Team.
CREATE TABLE kasse_konfig_neu (
  team_id TEXT NOT NULL DEFAULT 'blink180',
  name    TEXT NOT NULL,
  wert    TEXT NOT NULL,
  PRIMARY KEY (team_id, name)
);
INSERT INTO kasse_konfig_neu (team_id, name, wert) SELECT 'blink180', name, wert FROM kasse_konfig;
DROP TABLE kasse_konfig;
ALTER TABLE kasse_konfig_neu RENAME TO kasse_konfig;

-- Die gepflegte Ligatabelle: eine je Team (bisher genau eine Zeile id = 1).
CREATE TABLE liga_tabelle_neu (
  team_id    TEXT PRIMARY KEY DEFAULT 'blink180',
  daten      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id)
);
INSERT INTO liga_tabelle_neu (team_id, daten, updated_at, updated_by)
  SELECT 'blink180', daten, updated_at, updated_by FROM liga_tabelle WHERE id = 1;
DROP TABLE liga_tabelle;
ALTER TABLE liga_tabelle_neu RENAME TO liga_tabelle;

-- Feste Spielbericht-Empfaenger und gemerkte Gegner-Adressen: je Team.
CREATE TABLE liga_empfaenger_neu (
  team_id     TEXT NOT NULL DEFAULT 'blink180',
  schluessel  TEXT NOT NULL,
  wert        TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  TEXT,
  PRIMARY KEY (team_id, schluessel)
);
INSERT INTO liga_empfaenger_neu (team_id, schluessel, wert, updated_at, updated_by)
  SELECT 'blink180', schluessel, wert, updated_at, updated_by FROM liga_empfaenger;
DROP TABLE liga_empfaenger;
ALTER TABLE liga_empfaenger_neu RENAME TO liga_empfaenger;

-- Game Day: die Kennung (Spieltag + Datum) ist nur innerhalb eines Teams
-- eindeutig - zwei Teams haben am selben Abend denselben Spieltag.
CREATE TABLE liga_tage_neu (
  team_id     TEXT NOT NULL DEFAULT 'blink180',
  id          TEXT NOT NULL,
  stand       INTEGER NOT NULL DEFAULT 0,
  felder      TEXT NOT NULL DEFAULT '{}',
  plaetze     TEXT NOT NULL DEFAULT '{}',
  turnier_id  TEXT,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (team_id, id)
);
INSERT INTO liga_tage_neu (team_id, id, stand, felder, plaetze, turnier_id, updated_at)
  SELECT 'blink180', id, stand, felder, plaetze, turnier_id, updated_at FROM liga_tage;
DROP TABLE liga_tage;
ALTER TABLE liga_tage_neu RENAME TO liga_tage;
