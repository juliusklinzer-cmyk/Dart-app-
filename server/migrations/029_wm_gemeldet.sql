-- WM-Tippspiel: Spieler meldet selbst „Ich habe bezahlt“ (Kassenwart bestätigt danach).
ALTER TABLE wm_teilnahme ADD COLUMN gemeldet_at TEXT;
