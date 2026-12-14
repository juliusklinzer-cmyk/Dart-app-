-- WM-Tippspiel (Julius 14.12.2026): Erinnerungs-Mail, wenn fuer die naechste
-- Session noch Tipps fehlen. Je Konto abschaltbar (WM > Zahnrad); jede Mail
-- wird je Session nur einmal geschickt. erinnerung: Bit 1 = Mail, Bit 2 = Push (beides = 3).
ALTER TABLE wm_teilnahme ADD COLUMN erinnerung INTEGER NOT NULL DEFAULT 3;
CREATE TABLE wm_erinnerung (
  wm_id      TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session    INTEGER NOT NULL,
  fehlend    INTEGER NOT NULL,
  gesendet_at TEXT NOT NULL,
  PRIMARY KEY (wm_id, user_id, session)
);
