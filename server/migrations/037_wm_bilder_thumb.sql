-- WM (14.12.2026): Commons liefert Vorschaubilder inzwischen von thumb.wikimedia.org statt
-- upload.wikimedia.org; die Pruefung liess deshalb 76 von 77 Fotos als "unfrei" fallen. Neu anstossen.
DELETE FROM wm_bild WHERE name_key = '_voll';
