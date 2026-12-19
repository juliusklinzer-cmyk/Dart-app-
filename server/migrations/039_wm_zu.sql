-- WM-Tippspiel (19.12.2026): Spiele ohne Termin (spaetere Runden) schliessen
-- zu einem groben Zeitpunkt (Tag laut Plan bzw. Beginn der Runde). Bekommt so
-- ein Spiel danach einen spaeteren Termin, darf es nicht wieder aufgehen:
-- fremde Tipps waren schon sichtbar. zu_at haelt die erste Sperre fest.
ALTER TABLE wm_spiel ADD COLUMN zu_at TEXT;
