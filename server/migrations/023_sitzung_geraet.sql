-- Angemeldete Geraete (Einstellungen › Konto und Zugang, Julius 29.11.2026):
-- je Sitzung ein kurzer Name des Geraets, den die App beim Anmelden
-- mitschickt (etwa "iPad · App" oder "Windows-PC · Chrome", nur aus einer
-- festen Zeichenauswahl, nie der rohe User-Agent), und wann die Sitzung
-- zuletzt benutzt wurde (taeglich beim Auffrischen). Alte Sitzungen bleiben
-- ohne Namen, bis das Geraet die Liste einmal oeffnet.
ALTER TABLE sessions ADD COLUMN geraet TEXT;
ALTER TABLE sessions ADD COLUMN genutzt_at TEXT;
