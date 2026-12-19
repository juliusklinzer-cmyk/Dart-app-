/*
 * Einmalige Info an die Mittipper des WM-Tippspiels (Julius 20.12.2026):
 * Bonus-Tipps bis zum Anwurf von Runde 2, und: tippen bis ins Finale.
 *
 *   docker compose exec darts node server/scripts/wm-infomail.mjs            (Test: nur an den Betreiber)
 *   docker compose exec darts node server/scripts/wm-infomail.mjs --alle     (an alle Mittipper, je Konto einmal)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/db.mjs';
import { erstelleDienste } from '../lib/dienste.mjs';
import * as W from '../lib/wm.mjs';
import { infoSenden } from '../lib/wm-mail.mjs';

const SERVER_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DB_DATEI = process.env.DARTS_DB || path.join(SERVER_DIR, 'data', 'darts.db');
const db = openDb(DB_DATEI);
const dienste = erstelleDienste(process.env, path.dirname(SERVER_DIR), path.dirname(DB_DATEI));
const daten = W.ladeWmDaten();
const basis = { db, mailer: dienste.mailer, push: dienste.push, appUrl: dienste.appUrl, wmId: daten.id, titel: daten.titel, bonusSchluss: Date.parse(daten.bonusSchluss) };
if (process.argv.includes('--alle')) {
  const aus = await infoSenden({ ...basis, an: null });
  console.log('Info an alle: ' + JSON.stringify(aus));
} else {
  const an = db.prepare("SELECT id, email, display_name AS name FROM users WHERE admin = 1 AND gast_konto = 0 AND status = 'aktiv'").all();
  if (!an.length) { console.error('Kein Betreiber-Konto gefunden.'); process.exit(1); }
  for (const b of an) { await infoSenden({ ...basis, an: b }); console.log('Testmail an ' + b.name + ' geschickt'); }
}
