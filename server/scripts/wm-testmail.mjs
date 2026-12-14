/*
 * WM-Mails zum Anschauen an den Betreiber (users.admin) schicken: Erinnerung
 * mit der naechsten Session und eine Beispiel-Info zu einer neuen Anmeldung.
 * Geht NUR an Betreiber-Konten, nie an die Mittipper.
 *
 *   docker compose exec darts node server/scripts/wm-testmail.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/db.mjs';
import { erstelleDienste } from '../lib/dienste.mjs';
import * as W from '../lib/wm.mjs';
import { testMailsSenden } from '../lib/wm-mail.mjs';

const SERVER_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DB_DATEI = process.env.DARTS_DB || path.join(SERVER_DIR, 'data', 'darts.db');
const db = openDb(DB_DATEI);
const dienste = erstelleDienste(process.env, path.dirname(SERVER_DIR), path.dirname(DB_DATEI));
const daten = W.ladeWmDaten();
const zeilen = () => { const m = new Map(); for (const z of db.prepare('SELECT * FROM wm_spiel WHERE wm_id = ?').all(daten.id)) m.set(z.spiel_id, z); return m; };
const spiele = () => W.baueSpiele(daten, zeilen());
const an = db.prepare("SELECT email, display_name AS name FROM users WHERE admin = 1 AND gast_konto = 0 AND status = 'aktiv'").all();
if (!an.length) { console.error('Kein Betreiber-Konto gefunden.'); process.exit(1); }
for (const b of an) {
  const n = await testMailsSenden({ db, mailer: dienste.mailer, appUrl: dienste.appUrl, titel: daten.titel, spiele, zaehlt: (m) => W.zaehlt(daten, m), jetzt: Date.now, an: b });
  console.log(n + ' Testmails an ' + b.name + ' geschickt');
}
