-- Mehrere Teams, Phase 2 (DRT-135, Julius 04.12.2026): was bisher fest fuer
-- Blink 180 im Code stand, steht je Team in der Tabelle teams und laesst sich
-- in Einstellungen > Team aendern. Die App selbst bekommt aussen einen
-- neutralen Namen, innen zeigt sie Name, Logo und Farbe des eigenen Teams.
--
-- Spalten ohne Wert heissen: Voreinstellung (Name statt Kurzname, Rot als
-- Farbe, Logo der App, Lokal aus den Liga-Daten).

ALTER TABLE teams ADD COLUMN kurzname   TEXT;            -- kurz fuer Kopfzeilen, sonst name
ALTER TABLE teams ADD COLUMN logo       TEXT;            -- data:image/(png|jpeg|webp);base64,... (wie Avatare)
ALTER TABLE teams ADD COLUMN farbe      TEXT;            -- #rrggbb, Akzent des Teams
ALTER TABLE teams ADD COLUMN lokal      TEXT;            -- Spiellokal / Vereinsheim
ALTER TABLE teams ADD COLUMN adresse    TEXT;            -- Adresse des Lokals
ALTER TABLE teams ADD COLUMN training   TEXT;            -- Name des Trainings ("DiensDarts")
ALTER TABLE teams ADD COLUMN mail_name  TEXT;            -- Anzeigename als Absender der Spielberichte
ALTER TABLE teams ADD COLUMN updated_at TEXT;
-- 1, sobald die Rollen dieses Teams einmal aus dem alten Namensabgleich
-- (TC-1/TC-2 der Ligaleitung <-> Kontoname) uebernommen wurden. Das macht
-- der Server beim Start (server/api.mjs), weil die Namen der Captains in den
-- Liga-Daten stehen und nicht in der Datenbank.
ALTER TABLE teams ADD COLUMN rollen_uebernommen INTEGER NOT NULL DEFAULT 0;

UPDATE teams SET kurzname = 'Blink 180', lokal = 'Bar Sehnsucht', adresse = 'Amalienstraße 26, 80333 München',
  training = 'DiensDarts', mail_name = 'Blink 180', farbe = '#e10600'
  WHERE id = 'blink180';

-- Feste Rollen statt Namensabgleich (ersetzt DRT-102). Eine Rolle je Konto:
--   admin    stellt das Team ein und vergibt Rollen
--   captain  Teamcaptain: Liga-Daten holen, Spielbericht-Empfaenger
--   mitglied alle anderen
-- Gast bleibt users.gast_konto (Migration 013) und Kassenwart bleibt
-- users.kassenwart (011) - beides gibt es zusaetzlich bzw. statt der Rolle,
-- so hat jede Eigenschaft genau eine Spalte. users.admin (022) heisst ab
-- jetzt "Betreiber der App" und ist immer Admin seines eigenen Teams.
ALTER TABLE users ADD COLUMN rolle TEXT NOT NULL DEFAULT 'mitglied';
UPDATE users SET rolle = 'admin' WHERE admin = 1;
-- Pilot-Teams aus Phase 1 haben keinen Betreiber: ihr aeltestes aktives
-- Konto (kein Gast) wird Admin, sonst koennte dort niemand etwas einstellen.
UPDATE users SET rolle = 'admin' WHERE id IN (
  SELECT (SELECT u.id FROM users u WHERE u.team_id = t.id AND u.status = 'aktiv' AND u.gast_konto = 0 ORDER BY u.created_at, u.id LIMIT 1)
  FROM teams t
  WHERE NOT EXISTS (SELECT 1 FROM users a WHERE a.team_id = t.id AND a.status = 'aktiv' AND (a.admin = 1 OR a.rolle = 'admin'))
);
