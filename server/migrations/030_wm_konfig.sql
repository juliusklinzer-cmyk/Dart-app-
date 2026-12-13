-- WM: Einstellungen des Betreibers (z. B. Schlüssel für Live-Stände). Werte gehen nie an Browser.
CREATE TABLE IF NOT EXISTS wm_konfig (
  name TEXT PRIMARY KEY,
  wert TEXT,
  updated_at TEXT
);
