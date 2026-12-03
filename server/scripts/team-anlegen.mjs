/*
 * Ein Team anlegen (Mehrere Teams, DRT-134). Bis zur Team-Anmeldung in der
 * App (Phase 4) legt Julius Pilot-Teams hier an; das erste Konto dazu mit
 * konto-anlegen.mjs und der Team-Kennung als viertem Wert. Von da an laedt
 * das Team selbst ein (Einladungs-Links tragen das Team des Einladenden).
 *
 *   docker compose exec darts node server/scripts/team-anlegen.mjs <kennung> "<Name>" ["<Name bei der Ligaleitung>"]
 *   docker compose exec darts node server/scripts/team-anlegen.mjs --liste
 *
 * Kennung: 3 bis 30 Zeichen a-z, 0-9 und -, fest (steht in jeder Zeile des Teams).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../lib/db.mjs';

const SERVER_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [kennung, name, sdmName] = process.argv.slice(2);
const db = openDb(process.env.DARTS_DB || path.join(SERVER_DIR, 'data', 'darts.db'));

if (kennung === '--liste') {
  for (const t of db.prepare('SELECT t.id, t.name, t.sdm_name, t.status, (SELECT COUNT(*) FROM users u WHERE u.team_id = t.id AND u.status = \'aktiv\') AS konten FROM teams t ORDER BY t.created_at').all()) {
    console.log(t.id + '  ' + t.name + (t.sdm_name && t.sdm_name !== t.name ? ' (' + t.sdm_name + ')' : '') + '  ' + t.status + '  ' + t.konten + ' Konten');
  }
  db.close();
  process.exit(0);
}
if (!kennung || !name) {
  console.error('Aufruf: node server/scripts/team-anlegen.mjs <kennung> "<Name>" ["<Name bei der Ligaleitung>"]  |  --liste');
  process.exit(1);
}
if (!/^[a-z0-9-]{3,30}$/.test(kennung)) {
  console.error('Die Kennung braucht 3 bis 30 Zeichen aus a-z, 0-9 und -.');
  process.exit(1);
}
const n = String(name).trim();
if (n.length < 2 || n.length > 60) {
  console.error('Der Name braucht 2 bis 60 Zeichen.');
  process.exit(1);
}
if (db.prepare('SELECT 1 FROM teams WHERE id = ?').get(kennung)) {
  console.error('Das Team ' + kennung + ' gibt es schon.');
  process.exit(1);
}
db.prepare("INSERT INTO teams (id, name, sdm_name, status, created_at) VALUES (?, ?, ?, 'aktiv', ?)")
  .run(kennung, n, sdmName ? String(sdmName).trim() : n, new Date().toISOString());
console.log('Team angelegt: ' + kennung + ' (' + n + ')');
db.close();
