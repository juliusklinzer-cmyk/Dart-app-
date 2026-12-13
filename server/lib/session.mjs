/*
 * Sessions — opakes Zufallstoken in einer Tabelle, kein JWT.
 * Vorbild: Wirtschaftln app/src/lib/session.ts.
 *
 * Warum opak statt JWT: ein Token laesst sich sofort ungueltig machen
 * (Logout, Passwortwechsel, gestohlenes Geraet). Bei einem JWT muesste man
 * dafuer trotzdem eine Sperrliste fuehren — dann kann man gleich die
 * Tabelle nehmen.
 */
import { randomBytes, createHash } from 'node:crypto';

export const COOKIE = 'darts_session';
/* 90 Tage -- gerechnet ab der letzten Nutzung, nicht ab dem Login: wer die
   App regelmaessig oeffnet, bleibt angemeldet; wer 90 Tage nicht da war,
   meldet sich neu an. */
export const MAX_AGE_DAYS = 90;
/* Aufgefrischt wird hoechstens einmal am Tag -- sonst schriebe jeder
   Poll-Takt in die Datenbank. */
const AUFFRISCHEN_AB_MS = 864e5;

export function createSession(db, userId, geraet) {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at, geraet, genutzt_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    token,
    userId,
    new Date(now + MAX_AGE_DAYS * 864e5).toISOString(),
    new Date(now).toISOString(),
    geraetName(geraet),
    new Date(now).toISOString()
  );
  return token;
}

/* Name des Geraets, wie ihn die App schickt: nur Buchstaben, Ziffern,
   Leerzeichen, Punkt, Mittelpunkt und Bindestrich, hoechstens 40 Zeichen.
   Leer oder unbrauchbar: null. */
export function geraetName(x) {
  if (typeof x !== 'string') return null;
  const n = Array.from(x.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ·.\-]/gu, '').replace(/\s+/g, ' ').trim()).slice(0, 40).join('').trim();
  return n || null;
}

/* Kennung einer Sitzung nach aussen: die ersten 16 Zeichen des SHA-256
   ihres Tokens. Das Token selbst verlaesst den Server nie. */
export function sitzungId(token) {
  return createHash('sha256').update(String(token)).digest('hex').slice(0, 16);
}

/* Die gueltigen Sitzungen eines Nutzers, zuletzt benutzte zuerst. */
export function sitzungenVon(db, userId, eigenesToken) {
  const jetzt = new Date().toISOString();
  return db.prepare('SELECT token, geraet, created_at, genutzt_at FROM sessions WHERE user_id = ? AND expires_at > ?').all(userId, jetzt)
    .map((r) => ({ id: sitzungId(r.token), geraet: r.geraet || null, seit: r.created_at, zuletzt: r.genutzt_at || r.created_at, dieses: r.token === eigenesToken }))
    .sort((a, b) => (b.dieses - a.dieses) || String(b.zuletzt).localeCompare(String(a.zuletzt)));
}

/* Eine fremde Sitzung desselben Nutzers abmelden (nie die eigene - dafuer
   gibt es Abmelden). Gibt true zurueck, wenn eine gefunden wurde. */
export function sitzungAbmelden(db, userId, id, eigenesToken) {
  const rows = db.prepare('SELECT token FROM sessions WHERE user_id = ?').all(userId);
  const ziel = rows.find((r) => r.token !== eigenesToken && sitzungId(r.token) === id);
  if (!ziel) return false;
  db.prepare('DELETE FROM sessions WHERE token = ? AND user_id = ?').run(ziel.token, userId);
  return true;
}

/* Der eigenen Sitzung einen Namen geben (alte Sitzungen hatten keinen). */
export function geraetSetzen(db, token, geraet) {
  const n = geraetName(geraet);
  if (!token || !n) return;
  db.prepare('UPDATE sessions SET geraet = ? WHERE token = ?').run(n, token);
}

export function cookieHeader(token, secure) {
  const teile = [
    COOKIE + '=' + token,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + MAX_AGE_DAYS * 86400
  ];
  if (secure) teile.push('Secure');
  return teile.join('; ');
}

export function clearCookieHeader(secure) {
  const teile = [COOKIE + '=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) teile.push('Secure');
  return teile.join('; ');
}

/* Eingeloggter Nutzer oder null. Abgelaufene Sessions werden gleich entsorgt. */
export function currentUser(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.real_name, u.avatar, u.hue, u.dbl, u.finish, u.kuerzel, u.wurfhand, u.status, u.created_at, u.test, u.sieht_test, u.kassenwart, u.admin, u.rolle, u.gast_konto, u.team_id, u.nur_wm, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = ?`
    )
    .get(token);
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  if (row.status !== 'aktiv') return null;
  return row;
}

/*
 * Gleitender Ablauf: ist die Session gueltig und ihr letztes Auffrischen
 * laenger als einen Tag her, bekommt sie wieder volle 90 Tage. Gibt true
 * zurueck, wenn aufgefrischt wurde -- dann soll auch der Browser ein
 * frisches Cookie mit neuer Max-Age bekommen.
 */
export function auffrischen(db, token) {
  if (!token) return false;
  const jetzt = Date.now();
  const neu = new Date(jetzt + MAX_AGE_DAYS * 864e5).toISOString();
  const grenze = new Date(jetzt + MAX_AGE_DAYS * 864e5 - AUFFRISCHEN_AB_MS).toISOString();
  const r = db
    .prepare('UPDATE sessions SET expires_at = ?, genutzt_at = ? WHERE token = ? AND expires_at < ? AND expires_at > ?' +
      " AND user_id IN (SELECT id FROM users WHERE status = 'aktiv')")
    .run(neu, new Date(jetzt).toISOString(), token, grenze, new Date(jetzt).toISOString());
  return r.changes > 0;
}

export function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

/* Nach einem Passwortwechsel: alle anderen Geraete abmelden. */
export function destroyOtherSessions(db, userId, keepToken) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token IS NOT ?').run(userId, keepToken || null);
}

export function sweepExpired(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}
