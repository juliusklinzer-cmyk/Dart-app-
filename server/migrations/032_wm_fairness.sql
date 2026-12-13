-- WM-Tippspiel (13.12.2026): Absicherungen gegen Schummeln.
-- begonnen_at: wann ein Spiel zum ersten Mal einen Stand hatte (live oder Ende).
--   Laeuft ein Spiel frueher als geplant, sperrt seine Session ab diesem Zeitpunkt.
--   Wird nie zurueckgesetzt, damit eine einmal gesperrte Session nie wieder aufgeht.
ALTER TABLE wm_spiel ADD COLUMN begonnen_at TEXT;
-- eingeladen_von: wer den WM-Einladungslink verschickt hat (sichtbar fuer Admins).
ALTER TABLE wm_teilnahme ADD COLUMN eingeladen_von TEXT;
