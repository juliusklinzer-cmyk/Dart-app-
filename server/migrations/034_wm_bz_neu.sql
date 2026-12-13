-- WM (13.12.2026 nachts): Der Bzzoiro-Abgleich hatte das Turnier der WM 2025
-- erwischt (erster Treffer in der Turnierliste). Zuordnungen, Quoten-Durchschnitte,
-- Prognosen und Direktvergleiche daraus verwerfen; der naechste Abgleich baut sie
-- mit dem richtigen Turnier neu auf. Live-Staende und Ergebnisse bleiben.
DELETE FROM wm_bz;
UPDATE wm_spiel SET quote_a = NULL, quote_b = NULL, quote_stand = NULL WHERE quote_stand LIKE 'Ø %' AND saetze_a IS NULL;
-- Wikimedia-Fotos mit der neuen Abfrage (Beruf Dartspieler) gleich neu holen.
DELETE FROM wm_bild WHERE name_key = '_voll';
