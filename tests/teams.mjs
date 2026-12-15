/*
 * Mehrere Teams (DRT-134, Phase 1): Migration und Trennung der Teams.
 *
 *   node tests/teams.mjs        (npm run test:teams)
 *
 * Teil 1 baut eine Datenbank im Stand VOR Migration 025 (Migrationen 001 bis
 * 024, dazu Zeilen in jeder Tabelle, die ein Team bekommt), oeffnet sie mit
 * dem Server-Code und prueft: Sicherung geschrieben, nichts verloren, alles
 * gehoert Blink 180, Fremdschluessel und Integritaet in Ordnung.
 *
 * Dazu Migration 026 (Phase 2, DRT-135): Team-Einstellungen und feste Rollen,
 * einmalige Uebernahme der Captains aus dem alten Namensabgleich.
 *
 * Teil 2 startet den Server mit zwei Teams und prueft fuer jeden Bereich, dass
 * ein Konto nur sein eigenes Team sieht und nichts im anderen aendern kann.
 */
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../server/lib/password.mjs';
import { openDb } from '../server/lib/db.mjs';
import { createApi } from '../server/api.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.TEST_PORT) || 3197;
const BASIS = 'http://127.0.0.1:' + PORT;
const CODE = 'turnier-einladung';

let fehler = 0;
let geprueft = 0;
function ok(bedingung, was) {
  geprueft++;
  if (bedingung) console.log('  ok   ' + was);
  else { fehler++; console.log('  FEHL ' + was); }
}
function gleich(ist, soll, was) {
  const passt = JSON.stringify(ist) === JSON.stringify(soll);
  ok(passt, was + (passt ? '' : ' (war: ' + JSON.stringify(ist) + ', erwartet: ' + JSON.stringify(soll) + ')'));
}

/* ---------- Teil 1: Migration eines alten Stands ---------- */

function migrationAlterStand(tmp) {
  console.log('\nMigration 025 an einem Stand von vorher');
  const datei = path.join(tmp, 'alt.db');
  const alt = new DatabaseSync(datei);
  alt.exec('PRAGMA journal_mode = WAL');
  alt.exec('PRAGMA foreign_keys = ON');
  alt.exec('CREATE TABLE migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const dir = path.join(ROOT, 'server', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (f >= '025') break;
    alt.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    alt.prepare('INSERT INTO migrations (name, applied_at) VALUES (?, ?)').run(f, '2026-11-30T00:00:00Z');
  }
  const jetzt = '2026-11-30T20:00:00.000Z';
  const user = alt.prepare("INSERT INTO users (id, email, display_name, password_hash, hue, status, created_at, kassenwart, admin) VALUES (?, ?, ?, 'x', 145, ?, ?, ?, ?)");
  user.run('u_julius', 'julius@example.de', 'Julius', 'aktiv', jetzt, 1, 1);
  user.run('u_tobi', 'tobi@example.de', 'Tobi', 'aktiv', jetzt, 0, 0);
  user.run('u_weg', 'geloescht:u_weg', 'Ehemaliges Mitglied', 'geloescht', jetzt, 0, 0);
  alt.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run('tok', 'u_julius', '2099-01-01T00:00:00Z', jetzt);
  alt.prepare("UPDATE counters SET value = 2 WHERE name = 'game_seq'").run();
  const spiel = alt.prepare('INSERT INTO games (id, seq, kind, payload, recorded_by, client_at, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  spiel.run('g1', 1, '501', '{"winner":"u_julius"}', 'u_julius', 1, jetzt, null);
  spiel.run('g2', 2, '501', '{}', 'u_tobi', 2, jetzt, jetzt);
  alt.prepare('INSERT INTO game_players (game_id, pos, user_id, guest_name) VALUES (?, ?, ?, ?)').run('g1', 0, 'u_julius', null);
  alt.prepare('INSERT INTO game_players (game_id, pos, user_id, guest_name) VALUES (?, ?, ?, ?)').run('g1', 1, null, 'Gast Gerd');
  alt.prepare('INSERT INTO tournaments (id, plan, created_by, created_at, zuschauer) VALUES (?, ?, ?, ?, ?)').run('t1', '{"players":[],"matches":[]}', 'u_julius', jetzt, 'zuschauer-schluessel');
  alt.prepare('INSERT INTO tournament_players (tournament_id, user_id) VALUES (?, ?)').run('t1', 'u_julius');
  alt.prepare('INSERT INTO tournament_matches (tournament_id, match_id, claimed_by, claimed_at, result, seq, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run('t1', 'm1', 'u_julius', 1, null, 1, jetzt);
  alt.prepare('INSERT INTO liga_zusagen (termin_id, user_id, created_at, status) VALUES (?, ?, ?, ?)').run('st06', 'u_julius', jetzt, 'dabei');
  alt.prepare('INSERT INTO liga_zusagen (termin_id, user_id, created_at, status) VALUES (?, ?, ?, ?)').run('tr20261208', 'u_tobi', jetzt, 'absage');
  alt.prepare('INSERT INTO kasse (user_id, betrag, text, created_at, datum, kategorie, mitglied) VALUES (?, ?, ?, ?, ?, ?, ?)').run('u_tobi', 5000, 'Beitrag', jetzt, '2026-11-30', 'Mitgliedsbeiträge', 'u_tobi');
  alt.prepare("UPDATE kasse_konfig SET wert = '12345' WHERE name = 'anfangsbestand'").run();
  alt.prepare('INSERT INTO liga_tabelle (id, daten, updated_at, updated_by) VALUES (1, ?, ?, ?)').run('{"zeilen":[{"team":"Blink 180"}]}', jetzt, 'u_julius');
  alt.prepare('INSERT INTO liga_empfaenger (schluessel, wert, updated_at, updated_by) VALUES (?, ?, ?, ?)').run('fest', '["tc1@example.de","",""]', jetzt, 'u_julius');
  alt.prepare('INSERT INTO liga_empfaenger (schluessel, wert, updated_at, updated_by) VALUES (?, ?, ?, ?)').run('gegner:Voodoo Darters', 'tc@voodoo.de', jetzt, 'u_julius');
  alt.prepare('INSERT INTO liga_tage (id, stand, felder, plaetze, turnier_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run('st06-2026-12-09', 3, '{"opt":{"v":{"bestOf":3},"s":1}}', '{}', 't1', jetzt);
  alt.prepare("UPDATE counters SET value = 1 WHERE name = 'live_seq'").run();
  alt.prepare('INSERT INTO live_games (id, kind, state, seq, created_by, created_at, updated_at, kurz) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('l1', 'quick', '{"id":"l1","kind":"quick"}', 1, 'u_julius', jetzt, jetzt, 'Julius 301');
  alt.prepare('INSERT INTO live_game_players (game_id, user_id) VALUES (?, ?)').run('l1', 'u_julius');
  alt.prepare('INSERT INTO online_lobbys (id, kind, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run('r1', 'cricket', 'u_julius', jetzt, jetzt);
  alt.prepare('INSERT INTO online_anfragen (ziel, user_id, created_at, updated_at) VALUES (?, ?, ?, ?)').run('r1', 'u_tobi', jetzt, jetzt);
  alt.prepare('INSERT INTO einladungen (token, art, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run('e_alteinladung1', 'gast', 'u_julius', jetzt, '2099-01-01T00:00:00Z');
  const zaehlen = (d) => Object.fromEntries(['users', 'sessions', 'games', 'game_players', 'tournaments', 'tournament_players', 'tournament_matches',
    'liga_zusagen', 'kasse', 'kasse_konfig', 'liga_tabelle', 'liga_empfaenger', 'liga_tage', 'live_games', 'live_game_players',
    'online_lobbys', 'online_anfragen', 'einladungen', 'counters'].map((t) => [t, d.prepare('SELECT COUNT(*) c FROM ' + t).get().c]));
  const vorher = zaehlen(alt);
  alt.close();

  const db = openDb(datei);   // wendet 025 an, mit Sicherung davor
  const sicherungen = fs.readdirSync(path.join(tmp, 'backups')).filter((f) => /^vor-025_teams-.*\.db$/.test(f));
  gleich(sicherungen.length, 1, 'vor der Migration liegt eine Sicherung unter backups/vor-025_teams-…db');
  const sich = new DatabaseSync(path.join(tmp, 'backups', sicherungen[0]), { readOnly: true });
  gleich(zaehlen(sich), vorher, 'die Sicherung hat jede Zeile des alten Stands');
  ok(!sich.prepare("SELECT 1 FROM sqlite_master WHERE name = 'teams'").get(), 'und ist wirklich der Stand vor der Migration (ohne Tabelle teams)');
  sich.close();

  gleich(zaehlen(db), vorher, 'nach der Migration: in keiner Tabelle fehlt eine Zeile');
  gleich(db.prepare("SELECT id, name, sdm_name, status FROM teams WHERE status != 'intern'").all().map((r) => ({ ...r })), [{ id: 'blink180', name: 'Blink 180', sdm_name: 'Blink 180', status: 'aktiv' }], 'genau ein Team: Blink 180 (das interne Team des WM-Tippspiels zaehlt nicht)');
  for (const t of ['users', 'games', 'tournaments', 'liga_zusagen', 'kasse', 'kasse_konfig', 'liga_tabelle', 'liga_empfaenger', 'liga_tage', 'live_games', 'online_lobbys', 'einladungen']) {
    const r = db.prepare('SELECT COUNT(*) c, SUM(team_id = \'blink180\') b FROM ' + t).get();
    ok(r.c > 0 && r.b === r.c, t + ': alle ' + r.c + ' Zeilen gehoeren zu Blink 180');
  }
  gleich(db.prepare("SELECT wert FROM kasse_konfig WHERE team_id = 'blink180' AND name = 'anfangsbestand'").get().wert, '12345', 'Kassen-Einstellungen bleiben (Anfangsbestand)');
  gleich(db.prepare("SELECT wert FROM kasse_konfig WHERE team_id = 'blink180' AND name = 'paypal'").get().wert, 'https://www.paypal.com/pool/9sImGshd7Z?sr=ancr', 'und der PayPal-Link');
  gleich(db.prepare("SELECT daten, updated_by FROM liga_tabelle WHERE team_id = 'blink180'").get().daten, '{"zeilen":[{"team":"Blink 180"}]}', 'die Ligatabelle bleibt');
  gleich(db.prepare("SELECT wert FROM liga_empfaenger WHERE team_id = 'blink180' AND schluessel = 'gegner:Voodoo Darters'").get().wert, 'tc@voodoo.de', 'gemerkte Gegner-Adressen bleiben');
  const tag = db.prepare("SELECT stand, felder, turnier_id FROM liga_tage WHERE team_id = 'blink180' AND id = 'st06-2026-12-09'").get();
  gleich([tag.stand, tag.felder, tag.turnier_id], [3, '{"opt":{"v":{"bestOf":3},"s":1}}', 't1'], 'der Game Day bleibt mit Stand, Feldern und Turnier');
  gleich(db.prepare("SELECT kassenwart, admin, status FROM users WHERE id = 'u_julius'").get().kassenwart, 1, 'Rollen am Konto bleiben (Kassenwart)');
  gleich(db.prepare("SELECT payload FROM games WHERE id = 'g1'").get().payload, '{"winner":"u_julius"}', 'Spielinhalte bleiben wortgleich');
  gleich(db.prepare("SELECT deleted_at FROM games WHERE id = 'g2'").get().deleted_at, '2026-11-30T20:00:00.000Z', 'Grabsteine bleiben Grabsteine');
  gleich(db.prepare('PRAGMA foreign_key_check').all().length, 0, 'keine verletzten Fremdschluessel');
  gleich(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok', 'Integritaetspruefung ok');
  /* Migration 026 (DRT-135): Einstellungen fuer Blink 180, Rollen. */
  const t026 = db.prepare("SELECT name, kurzname, lokal, training, mail_name, rollen_uebernommen FROM teams WHERE id = 'blink180'").get();
  gleich([t026.kurzname, t026.lokal, t026.training, t026.mail_name, t026.rollen_uebernommen], ['Blink 180', 'Bar Sehnsucht', 'DiensDarts', 'Blink 180', 0], '026: Blink 180 bekommt Kurzname, Lokal, Training und Absender wie bisher fest im Code');
  gleich(db.prepare("SELECT rolle FROM users WHERE id = 'u_julius'").get().rolle, 'admin', '026: der bisherige Admin hat die Rolle admin');
  gleich(db.prepare("SELECT rolle FROM users WHERE id = 'u_tobi'").get().rolle, 'mitglied', '026: alle anderen sind Mitglied');
  /* Einmalige Uebernahme der Captains (TC-1/TC-2 laut Ligaleitung). */
  db.prepare("UPDATE users SET real_name = 'Michael Schmeiß' WHERE id = 'u_tobi'").run();
  const ligaFake = { liga: { team: 'Blink 180' }, teamInfo: { 'Blink 180': { spieler: [{ name: 'Michael Schmeiß', info: 'TC-1' }, { name: 'Niemand Hier', info: 'TC-2' }] } } };
  createApi(db, { liga: null, mitteilungen: { jobs() {} } });
  gleich(db.prepare("SELECT rollen_uebernommen FROM teams WHERE id = 'blink180'").get().rollen_uebernommen, 0, 'ohne Liga-Daten wird die Uebernahme verschoben');
  createApi(db, { liga: ligaFake, mitteilungen: { jobs() {} } });
  gleich(db.prepare("SELECT rolle FROM users WHERE id = 'u_tobi'").get().rolle, 'captain', 'wer wie TC-1 heisst, wird beim ersten Start einmalig Captain');
  gleich(db.prepare("SELECT rollen_uebernommen FROM teams WHERE id = 'blink180'").get().rollen_uebernommen, 1, 'und das Team ist als uebernommen markiert');
  db.prepare("UPDATE users SET rolle = 'mitglied' WHERE id = 'u_tobi'").run();
  createApi(db, { liga: ligaFake, mitteilungen: { jobs() {} } });
  gleich(db.prepare("SELECT rolle FROM users WHERE id = 'u_tobi'").get().rolle, 'mitglied', 'danach zaehlt nur noch die Rolle, nicht der Name (DRT-102)');
  /* Neue Zeilen ohne Team (Skripte) landen beim Gruendungsteam, nicht im Nichts. */
  db.prepare("INSERT INTO users (id, email, display_name, password_hash, hue, status, created_at) VALUES ('u_neu', 'neu@example.de', 'Neu', 'x', 0, 'aktiv', 'jetzt')").run();
  gleich(db.prepare("SELECT team_id FROM users WHERE id = 'u_neu'").get().team_id, 'blink180', 'ein Konto ohne Team-Angabe gehoert zu Blink 180');
  db.close();

  /* Zweiter Start: nichts mehr zu tun, keine weitere Sicherung. */
  openDb(datei).close();
  gleich(fs.readdirSync(path.join(tmp, 'backups')).length, 1, 'ein erneuter Start migriert nicht noch einmal und sichert nicht noch einmal');
  /* Eine ganz neue Datenbank braucht keine Sicherung. */
  const neuOrdner = path.join(tmp, 'neu');
  openDb(path.join(neuOrdner, 'neu.db')).close();
  ok(!fs.existsSync(path.join(neuOrdner, 'backups')), 'eine neue, leere Datenbank wird ohne Sicherung angelegt');
}

/* Migration 026 an einem Stand mit Pilot-Team ohne Betreiber: das aelteste
   aktive Konto (kein Gast) wird Admin, sonst koennte dort niemand etwas
   einstellen. */
function migration026PilotOhneAdmin(tmp) {
  console.log('\nMigration 026: Pilot-Team aus Phase 1 bekommt einen Admin');
  const datei = path.join(tmp, 'pilot026.db');
  const alt = new DatabaseSync(datei);
  alt.exec('CREATE TABLE migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const dir = path.join(ROOT, 'server', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (f >= '026') break;
    alt.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    alt.prepare('INSERT INTO migrations (name, applied_at) VALUES (?, ?)').run(f, '2026-12-03T00:00:00Z');
  }
  alt.exec("INSERT INTO teams (id, name, sdm_name, status, created_at) VALUES ('pilot', 'Pilot Darts', 'Pilot Darts 1', 'aktiv', 'x')");
  const u = alt.prepare("INSERT INTO users (id, email, display_name, password_hash, hue, status, created_at, team_id, gast_konto, admin) VALUES (?, ?, ?, 'x', 1, 'aktiv', ?, ?, ?, ?)");
  u.run('u_gast', 'g@p.de', 'Gast', '2026-12-01', 'pilot', 1, 0);
  u.run('u_erst', 'e@p.de', 'Erste', '2026-12-02', 'pilot', 0, 0);
  u.run('u_zweit', 'z@p.de', 'Zweite', '2026-12-03', 'pilot', 0, 0);
  u.run('u_betr', 'b@b.de', 'Betreiber', '2026-12-01', 'blink180', 0, 1);
  u.run('u_blink', 'm@b.de', 'Mitglied', '2026-11-01', 'blink180', 0, 0);
  alt.close();
  const db = openDb(datei);
  const rolle = (id) => db.prepare('SELECT rolle FROM users WHERE id = ?').get(id).rolle;
  gleich([rolle('u_gast'), rolle('u_erst'), rolle('u_zweit')], ['mitglied', 'admin', 'mitglied'], 'Pilot: das aelteste Konto ohne Gast wird Admin, sonst niemand');
  gleich([rolle('u_betr'), rolle('u_blink')], ['admin', 'mitglied'], 'Blink 180: nur der Betreiber, kein zusaetzlicher Admin');
  db.close();
}

/* ---------- Teil 2: zwei Teams am Server ---------- */

function geraet() {
  let cookie = '';
  return {
    async ruf(methode, pfad, body) {
      const kopf = { 'X-Darts-App': '1' };
      if (cookie) kopf.Cookie = cookie;
      if (body !== undefined) kopf['Content-Type'] = 'application/json';
      const res = await fetch(BASIS + pfad, { method: methode, headers: kopf, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
        const paar = c.split(';')[0];
        cookie = paar.endsWith('=') ? '' : paar;
      }
      let daten = null;
      try { daten = await res.json(); } catch (e) { /* ohne Koerper */ }
      return { status: res.status, daten };
    }
  };
}

async function warteAufServer(proc) {
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('Server ist beim Start abgestuerzt.');
    try { if ((await fetch(BASIS + '/api/ping')).ok) return; } catch (e) { /* noch nicht da */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server kam nicht hoch.');
}

async function zweiTeams(tmp) {
  const dbDatei = path.join(tmp, 'server.db');
  /* Team 2 und sein erstes Konto wie mit den Skripten: Team anlegen, Konto anlegen. */
  const vor = openDb(dbDatei);
  vor.prepare("INSERT INTO teams (id, name, sdm_name, status, created_at) VALUES ('pilot', 'Pilot Darts', 'Pilot Darts 1', 'aktiv', 'jetzt')").run();
  vor.prepare("INSERT INTO teams (id, name, sdm_name, status, created_at) VALUES ('wartet', 'Noch nicht frei', NULL, 'wartet', 'jetzt')").run();
  vor.prepare("INSERT INTO users (id, email, display_name, password_hash, hue, status, created_at, team_id, kassenwart, rolle) VALUES ('u_paula', 'paula@pilot.de', 'Paula', ?, 145, 'aktiv', 'jetzt', 'pilot', 1, 'admin')")
    .run(hashPassword('pilotabend2026'));
  vor.prepare("INSERT INTO users (id, email, display_name, password_hash, hue, status, created_at, team_id) VALUES ('u_wanda', 'wanda@wartet.de', 'Wanda', ?, 145, 'aktiv', 'jetzt', 'wartet')")
    .run(hashPassword('wartetabend2026'));
  vor.close();

  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DARTS_DB: dbDatei, DARTS_INVITE_HASH: hashPassword(CODE), DARTS_SECURE_COOKIES: '0', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (d) => process.stderr.write('  [server] ' + d));
  try {
    await warteAufServer(proc);
    const a1 = geraet(), a2 = geraet(), b1 = geraet(), b2 = geraet(), w = geraet();

    console.log('\nKonten und Teams');
    let r = await a1.ruf('POST', '/api/register', { invite: CODE, email: 'julius@example.de', name: 'Julius', password: 'turnierabend2026' });
    gleich(r.status, 201, 'Blink 180: Julius registriert sich mit dem Einladungscode');
    gleich([r.daten.nutzer.team.id, r.daten.nutzer.team.name], ['blink180', 'Blink 180'], 'und gehoert damit zu Blink 180');
    const A1 = r.daten.nutzer.id;
    r = await a2.ruf('POST', '/api/register', { invite: CODE, email: 'tobi@example.de', name: 'Tobi', password: 'turnierabend2026' });
    const A2 = r.daten.nutzer.id;
    r = await b1.ruf('POST', '/api/login', { email: 'paula@pilot.de', password: 'pilotabend2026' });
    gleich(r.status, 200, 'Pilot: Paula (per Skript angelegt) meldet sich an');
    gleich([r.daten.nutzer.team.id, r.daten.nutzer.team.name], ['pilot', 'Pilot Darts'], 'und gehoert zu Pilot Darts');
    const B1 = r.daten.nutzer.id;
    r = await b1.ruf('POST', '/api/einladungen', { art: 'mitglied' });
    gleich(r.status, 201, 'Paula erzeugt einen Einladungs-Link');
    r = await geraet().ruf('GET', '/api/einladungen/' + r.daten.token);
    gleich(r.daten.team, 'Pilot Darts', 'der Link nennt das Team');
    const link = (await b1.ruf('POST', '/api/einladungen', { art: 'mitglied' })).daten.token;
    r = await b2.ruf('POST', '/api/register', { invite: link, email: 'pit@pilot.de', name: 'Pit', password: 'pilotabend2026' });
    gleich(r.status, 201, 'Pit registriert sich ueber Paulas Link');
    gleich(r.daten.nutzer.team.id, 'pilot', 'und landet bei Pilot Darts, nicht bei Blink 180');
    const B2 = r.daten.nutzer.id;
    r = await w.ruf('POST', '/api/login', { email: 'wanda@wartet.de', password: 'wartetabend2026' });
    const wLink = (await w.ruf('POST', '/api/einladungen', { art: 'mitglied' })).daten.token;
    r = await geraet().ruf('POST', '/api/register', { invite: wLink, email: 'x@wartet.de', name: 'Xaver', password: 'wartetabend2026' });
    gleich(r.status, 403, 'ein Team, das noch nicht freigeschaltet ist, nimmt keine Konten auf');

    r = await a1.ruf('GET', '/api/users');
    gleich(r.daten.nutzer.map((n) => n.id).sort(), [A1, A2].sort(), 'Blink 180 sieht im Kader nur Julius und Tobi');
    r = await b1.ruf('GET', '/api/users');
    gleich(r.daten.nutzer.map((n) => n.id).sort(), [B1, B2].sort(), 'Pilot sieht nur Paula und Pit');
    r = await b1.ruf('POST', '/api/konto/voller-name', { id: A2, voll: 'Tobias Fremd' });
    gleich(r.status, 404, 'Paula kann bei Tobi keinen vollen Namen nachtragen');

    console.log('\nSpiele');
    const spiel = (id, p) => ({ id, kind: '501', at: Date.now(), payload: { id, kind: '501', players: p, throws: [], winner: p[0] }, players: p.map((x) => ({ userId: x })) });
    gleich((await a1.ruf('POST', '/api/games', spiel('spiel-a1', [A1, A2]))).status, 201, 'Blink 180 traegt ein Spiel ein');
    gleich((await b1.ruf('POST', '/api/games', spiel('spiel-b1', [B1, B2]))).status, 201, 'Pilot traegt ein Spiel ein');
    gleich((await b1.ruf('POST', '/api/games', spiel('spiel-b2', [B1, A1]))).status, 400, 'Pilot kann Julius nicht als Mitspieler eintragen');
    gleich((await b1.ruf('POST', '/api/games', spiel('spiel-a1', [B1, B2]))).status, 409, 'eine Kennung aus dem anderen Team gilt nicht als Wiederholung');
    r = await a2.ruf('GET', '/api/games?since=0');
    gleich(r.daten.spiele.map((s) => s.id), ['spiel-a1'], 'Tobi bekommt nur das Spiel von Blink 180');
    r = await b2.ruf('GET', '/api/games?since=0');
    gleich(r.daten.spiele.map((s) => s.id), ['spiel-b1'], 'Pit bekommt nur das Spiel von Pilot');
    gleich((await b1.ruf('DELETE', '/api/games/spiel-a1')).status, 404, 'Paula kann ein Spiel von Blink 180 nicht zurueckziehen');
    gleich((await a1.ruf('DELETE', '/api/games/spiel-a1')).status, 200, 'Julius zieht sein Spiel zurueck');
    r = await b2.ruf('GET', '/api/games?since=0');
    gleich(r.daten.spiele.map((s) => s.id), ['spiel-b1'], 'der Grabstein erreicht nur Blink 180');

    console.log('\nGeteilte Turniere');
    const plan = (p) => ({ start: 501, bestOf: 1, players: p, matches: [{ id: 'm1', round: 1, p }] });
    r = await a1.ruf('POST', '/api/tournaments', { id: 'turnier-a1', plan: plan([A1, A2]), players: [A1, A2] });
    gleich(r.status, 201, 'Blink 180 legt ein Turnier an');
    gleich((await b1.ruf('GET', '/api/tournaments/turnier-a1')).status, 404, 'Pilot sieht es nicht');
    gleich((await b1.ruf('POST', '/api/tournaments/turnier-a1/matches/m1/claim')).status, 404, 'und kann keine Partie darin beanspruchen');
    gleich((await b1.ruf('POST', '/api/tournaments/turnier-a1/ende')).status, 404, 'und es nicht beenden');
    r = await b1.ruf('POST', '/api/tournaments', { id: 'turnier-b1', plan: plan([B1, A1]), players: [B1, A1] });
    gleich(r.status, 201, 'Pilot legt ein Turnier an und nennt dabei Julius');
    gleich((await a1.ruf('GET', '/api/tournaments')).daten.turniere.map((t) => t.id), ['turnier-a1'], 'Julius bekommt es trotzdem nicht in seine Liste');
    gleich((await a1.ruf('GET', '/api/tournaments/turnier-b1')).status, 404, 'und kann es nicht oeffnen');
    gleich((await b1.ruf('POST', '/api/tournaments', { id: 'turnier-a1', plan: plan([B1]), players: [B1] })).status, 409, 'eine Turnier-Kennung von Blink 180 kann Pilot nicht kapern');

    console.log('\nZusagen');
    await a1.ruf('PUT', '/api/liga/zusagen/st06', { dabei: true });
    await b1.ruf('PUT', '/api/liga/zusagen/st06', { dabei: true });
    r = await a2.ruf('GET', '/api/liga/zusagen');
    gleich((r.daten.zusagen.st06 || []).map((z) => z.id), [A1], 'Blink 180 sieht zu st06 nur Julius');
    r = await b2.ruf('GET', '/api/liga/zusagen');
    gleich((r.daten.zusagen.st06 || []).map((z) => z.id), [B1], 'Pilot sieht zu st06 nur Paula');

    console.log('\nKasse');
    r = await b1.ruf('POST', '/api/kasse', { betrag: 2000, text: 'Beitrag Pit', kategorie: 'Mitgliedsbeiträge', datum: '2026-12-01', mitglied: B2 });
    gleich(r.status, 200, 'Paula (Kassenwartin bei Pilot) bucht Pits Beitrag');
    gleich(r.daten.saldo, 2000, 'Pilot: Saldo 20 €');
    gleich(r.daten.mitglieder.map((m) => m.id).sort(), [B1, B2].sort(), 'die Beitragsliste von Pilot hat nur Paula und Pit');
    const buchungB = r.daten.eintraege[0].id;
    r = await b1.ruf('POST', '/api/kasse', { betrag: 2000, text: 'Beitrag Julius', kategorie: 'Mitgliedsbeiträge', datum: '2026-12-01', mitglied: A1 });
    gleich(r.status, 400, 'Paula kann keinen Beitrag fuer Julius buchen');
    r = await a1.ruf('GET', '/api/kasse');
    gleich([r.daten.saldo, r.daten.eintraege.length], [0, 0], 'Blink 180 sieht keine Buchung von Pilot und hat Saldo 0');
    gleich(r.daten.mitglieder.map((m) => m.id).sort(), [A1, A2].sort(), 'die Beitragsliste von Blink 180 hat nur Julius und Tobi');
    gleich(r.daten.konfig.paypal, 'https://www.paypal.com/pool/9sImGshd7Z?sr=ancr', 'Blink 180 behaelt seinen PayPal-Link');
    r = await b1.ruf('PATCH', '/api/kasse/konfig', { anfangsbestand: 777 });
    gleich(r.daten && r.daten.konfig.anfangsbestand, 777, 'Pilot stellt seinen Anfangsbestand ein');
    gleich((await a1.ruf('GET', '/api/kasse')).daten.konfig.anfangsbestand, 0, 'der von Blink 180 bleibt');
    gleich((await a1.ruf('DELETE', '/api/kasse/' + buchungB)).status, 404, 'Julius kann eine Buchung von Pilot nicht loeschen');

    console.log('\nLigatabelle und Spielbericht-Empfaenger');
    gleich((await b1.ruf('PUT', '/api/liga/tabelle', { tabelle: { zeilen: [{ team: 'Pilot Darts' }] } })).status, 200, 'Pilot speichert eine Tabelle');
    gleich((await a1.ruf('GET', '/api/liga/tabelle')).daten.tabelle, null, 'Blink 180 sieht sie nicht');
    gleich((await geraet().ruf('GET', '/api/oeffentlich/liga')).daten.tabelle, null, 'die oeffentliche Webseite (Blink 180) auch nicht');
    gleich((await b2.ruf('GET', '/api/liga/tabelle')).daten.tabelle, { zeilen: [{ team: 'Pilot Darts' }] }, 'Pit sieht die Tabelle seines Teams');
    await b1.ruf('PUT', '/api/liga/empfaenger', { fest: ['tc@pilot.de', '', ''], gegner: { 'Voodoo Darters': 'pilot-merkt@voodoo.de' } });
    r = await a1.ruf('GET', '/api/liga/empfaenger');
    ok(r.daten.fest[0] !== 'tc@pilot.de' && !r.daten.gegner['Voodoo Darters'], 'Empfaenger von Pilot tauchen bei Blink 180 nicht auf');
    gleich((await b2.ruf('GET', '/api/liga/empfaenger')).daten.fest[0], 'tc@pilot.de', 'bei Pilot schon');

    console.log('\nTeam-Einstellungen und Rollen (DRT-135)');
    r = await b1.ruf('GET', '/api/team');
    gleich([r.status, r.daten.team.name, r.daten.team.darfAendern], [200, 'Pilot Darts', true], 'Paula (Admin) sieht die Einstellungen ihres Teams und darf aendern');
    r = await b2.ruf('GET', '/api/team');
    gleich([r.daten.team.name, r.daten.team.darfAendern], ['Pilot Darts', false], 'Pit sieht sie, darf aber nicht aendern');
    gleich((await b2.ruf('PATCH', '/api/team', { name: 'Pits Team' })).status, 403, 'ein Mitglied kann das Team nicht umbenennen');
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    r = await b1.ruf('PATCH', '/api/team', { name: 'Pilot Darts', kurzname: 'Pilot', farbe: '#1F7D4D', lokal: 'Pilot-Bar', training: 'MittwochsDarts', mailName: 'Pilot Darts München', logo: png });
    gleich(r.status, 200, 'Paula stellt Kurzname, Farbe, Lokal, Training, Absender und Logo ein');
    gleich([r.daten.team.kurzname, r.daten.team.farbe, r.daten.team.lokal, r.daten.team.training, r.daten.team.mailName, r.daten.team.logoBild], ['Pilot', '#1f7d4d', 'Pilot-Bar', 'MittwochsDarts', 'Pilot Darts München', png], 'alles kommt so zurueck (Farbe klein)');
    gleich((await b2.ruf('GET', '/api/me')).daten.nutzer.team.kurzname, 'Pilot', 'Pit bekommt den Kurznamen mit seinem Profil');
    {
      /* Mannschaftslogo als App-Icon (Julius 04.12.): Logo ohne Anmeldung
         abrufbar, Manifest je Team mit dem Logo als Icon. */
      let a = await fetch(BASIS + '/api/teams/pilot/logo');
      gleich([a.status, a.headers.get('content-type')], [200, 'image/png'], 'das Logo von Pilot gibt es als Bild, auch ohne Anmeldung (iOS holt das Icon ohne Cookie)');
      gleich((await fetch(BASIS + '/api/teams/blink180/logo')).status, 404, 'ohne hochgeladenes Logo: 404, die App nimmt das Okki-Icon');
      a = await (await fetch(BASIS + '/manifest.webmanifest?team=pilot')).json();
      ok(a.icons.length === 2 && a.icons.every((i) => i.src.indexOf('/api/teams/pilot/logo') === 0 && i.type === 'image/png') && a.name === 'Okki Liga', 'das Manifest je Team traegt das Logo als Icon und bleibt Okki Liga');
      a = await (await fetch(BASIS + '/manifest.webmanifest?team=blink180')).json();
      ok(a.icons.some((i) => i.src === 'icons/icon-512.webp'), 'ohne Logo bleibt es beim festen Okki-Icon');
      gleich((await fetch(BASIS + '/manifest.webmanifest?team=../etc')).status, 200, 'eine kaputte Kennung bekommt einfach das feste Manifest');
    }
    gleich((await b1.ruf('PATCH', '/api/team', { logo: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400, 'ein SVG-Logo wird abgewiesen (Skript im Bild)');
    gleich((await b1.ruf('PATCH', '/api/team', { farbe: 'red' })).status, 400, 'eine Farbe ausser #rrggbb wird abgewiesen');
    gleich((await b1.ruf('PATCH', '/api/team', { name: 'X' })).status, 400, 'ein Name unter 2 Zeichen wird abgewiesen');
    r = await b1.ruf('PATCH', '/api/team', { kurzname: '', logo: null });
    gleich([r.daten.team.kurzname, r.daten.team.logoBild], ['Pilot Darts', null], 'leer heisst Voreinstellung (Kurzname = Name, kein Logo)');
    r = await a1.ruf('GET', '/api/team');
    gleich([r.daten.team.name, r.daten.team.lokal, r.daten.team.logo], ['Blink 180', 'Bar Sehnsucht', true], 'Blink 180 bleibt unberuehrt (Logo der App als Voreinstellung)');
    gleich((await a1.ruf('PATCH', '/api/team', { name: 'Kaperung' })).status, 403, 'Julius ist bei Blink 180 nur Mitglied und darf nicht aendern');

    r = await b2.ruf('GET', '/api/team/mitglieder');
    gleich(r.daten.mitglieder.map((m) => m.name + ':' + m.rolle), ['Paula:admin', 'Pit:mitglied'], 'die Rollenliste zeigt nur das eigene Team');
    ok(!JSON.stringify(r.daten).includes('@'), 'ohne E-Mail-Adressen');
    gleich((await b2.ruf('PUT', '/api/team/mitglieder/' + B2, { rolle: 'admin' })).status, 403, 'Pit kann sich nicht selbst zum Admin machen');
    gleich((await b1.ruf('PUT', '/api/team/mitglieder/' + A1, { rolle: 'captain' })).status, 404, 'Paula kann keine Rolle bei Blink 180 vergeben');
    gleich((await b1.ruf('PUT', '/api/team/mitglieder/' + B2, { rolle: 'boss' })).status, 400, 'eine unbekannte Rolle wird abgewiesen');
    gleich((await b1.ruf('PUT', '/api/team/mitglieder/' + B1, { rolle: 'mitglied' })).status, 400, 'die letzte Admin kann sich nicht selbst herabstufen');
    r = await b1.ruf('PUT', '/api/team/mitglieder/' + B2, { rolle: 'captain' });
    gleich(r.status, 200, 'Paula macht Pit zum Captain');
    r = await b2.ruf('GET', '/api/me');
    gleich([r.daten.nutzer.rolle, r.daten.nutzer.ligaPflege, r.daten.nutzer.admin], ['captain', true, false], 'Pit ist Captain: darf die Liga-Daten holen, ist aber kein Admin');
    gleich(((await b1.ruf('GET', '/api/liga/empfaenger')).daten.tc || []).map((t) => t.name), ['Pit'], 'und steht als TC im Spielbericht');
    await b1.ruf('PATCH', '/api/me', { voll: 'Paula Pilot' });
    r = await b1.ruf('PUT', '/api/team/mitglieder/' + B2, { rolle: 'gast' });
    gleich((await b2.ruf('GET', '/api/me')).daten.nutzer.gastKonto, true, 'als Gast ist Pit ein Gast-Konto');
    gleich((await b2.ruf('GET', '/api/team/mitglieder')).daten.mitglieder.map((m) => m.voll), [null, null], 'ein Gast sieht in der Rollenliste keine buergerlichen Namen');
    gleich((await b1.ruf('GET', '/api/team/mitglieder')).daten.mitglieder.find((m) => m.id === B1).voll, 'Paula Pilot', 'ein Mitglied schon');
    gleich((await b1.ruf('PUT', '/api/team/mitglieder/' + B2, { kassenwart: true })).status, 400, 'ein Gast fuehrt keine Kasse');
    r = await b1.ruf('PUT', '/api/team/mitglieder/' + B2, { rolle: 'mitglied', kassenwart: true });
    gleich(r.daten.mitglieder.find((m) => m.id === B2), Object.assign({}, r.daten.mitglieder.find((m) => m.id === B2), { rolle: 'mitglied', kassenwart: true }), 'zurueck zum Mitglied und Kassenwart dazu');
    gleich((await b2.ruf('GET', '/api/kasse')).daten.kassenwart, true, 'Pit fuehrt jetzt die Kasse');
    {
      const d2 = new DatabaseSync(dbDatei);
      d2.exec("UPDATE users SET admin = 1, rolle = 'admin' WHERE id = 'u_paula'");
      d2.exec("UPDATE users SET rolle = 'admin' WHERE id = '" + B2 + "'");
      d2.close();
    }
    gleich((await b2.ruf('PUT', '/api/team/mitglieder/' + B1, { rolle: 'mitglied' })).status, 400, 'der Betreiber der App bleibt Admin seines Teams');
    gleich((await b2.ruf('PUT', '/api/team/mitglieder/' + B1, { rolle: 'gast' })).status, 400, 'und wird kein Gast');
    {
      const d2 = new DatabaseSync(dbDatei);
      d2.exec("UPDATE users SET admin = 0 WHERE id = 'u_paula'");
      d2.exec("UPDATE users SET rolle = 'mitglied' WHERE id = '" + B2 + "'");
      d2.close();
    }

    console.log('\nOnline-Spiele und Reiter Online');
    const stand = (id, p) => ({ id, kind: 'quick', p, legs: [], started: false });
    gleich((await a1.ruf('POST', '/api/live', { id: 'live-a1', kind: 'quick', state: stand('live-a1', [A1, A2]), players: [A1, A2] })).status, 201, 'Blink 180 startet ein Online-Spiel');
    gleich((await b1.ruf('GET', '/api/live/live-a1')).status, 404, 'Pilot kann es nicht abrufen');
    gleich((await b1.ruf('PUT', '/api/live/live-a1', { state: stand('live-a1', [A1, A2]), seq: 1 })).status, 404, 'und nicht hineinschreiben');
    gleich((await b1.ruf('POST', '/api/live', { id: 'live-b1', kind: 'quick', state: stand('live-b1', [B1, A1]), players: [B1, A1] })).status, 400, 'Paula kann nicht mit Julius online spielen (kein Mitspieler im Team)');
    gleich((await b1.ruf('POST', '/api/live', { id: 'live-a1', kind: 'quick', state: stand('live-a1', [B1, B2]), players: [B1, B2] })).status, 409, 'eine Kennung von Blink 180 ist fuer Pilot vergeben');
    await a1.ruf('POST', '/api/online/runde', { id: 'runde-a1', kind: 'cricket' });
    r = await b1.ruf('POST', '/api/online', { wo: 'online' });
    gleich([r.daten.leute.map((x) => x.id), r.daten.spiele.length, r.daten.lobbys.length], [[B1], 0, 0], 'Pilot sieht im Reiter Online niemanden von Blink 180, kein Spiel, keine Runde');
    r = await a2.ruf('POST', '/api/online', { wo: 'online' });
    ok(r.daten.lobbys.some((l) => l.id === 'runde-a1') && r.daten.spiele.some((s) => s.id === 'live-a1') && !r.daten.leute.some((x) => x.id === B1), 'Tobi sieht Runde und Spiel von Julius, Paula nicht');
    gleich((await b1.ruf('POST', '/api/online/runde/runde-a1/anfrage', {})).status, 404, 'Paula kann bei Julius nicht anfragen');

    console.log('\nGame Day');
    const tagA = await a1.ruf('POST', '/api/liga/tag/st06-2026-12-09', { geraet: 'ipad-blink-1', platz: 'S1' });
    const tagB = await b1.ruf('POST', '/api/liga/tag/st06-2026-12-09', { geraet: 'ipad-pilot-1', platz: 'S1' });
    gleich([tagA.status, tagB.status], [200, 200], 'beide Teams richten am selben Abend denselben Spieltag ein');
    ok(tagA.daten.tag.plaetze.S1 && tagA.daten.tag.plaetze.S1.meiner && tagB.daten.tag.plaetze.S1 && tagB.daten.tag.plaetze.S1.meiner, 'jedes iPad hat Scheibe 1 seines eigenen Game Days');
    const d = new DatabaseSync(dbDatei, { readOnly: true });
    gleich(d.prepare("SELECT team_id FROM liga_tage WHERE id = 'st06-2026-12-09' ORDER BY team_id").all().map((x) => x.team_id), ['blink180', 'pilot'], 'zwei getrennte Game Days in der Datenbank');
    gleich(d.prepare('SELECT COUNT(*) c FROM games WHERE team_id IS NULL').get().c, 0, 'keine Zeile ohne Team');
    gleich(d.prepare("SELECT team_id FROM games WHERE id = 'spiel-b1'").get().team_id, 'pilot', 'das Spiel von Pilot traegt sein Team');
    d.close();
  } finally {
    proc.kill();
  }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-teams-'));
  try {
    migrationAlterStand(tmp);
    migration026PilotOhneAdmin(tmp);
    await zweiTeams(tmp);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* Wegwerf-Ordner, unter Windows evtl. noch gesperrt */ }
  }
  console.log(fehler ? '\n' + fehler + ' von ' + geprueft + ' Pruefungen fehlgeschlagen' : '\nAlle ' + geprueft + ' Pruefungen bestanden');
  process.exit(fehler ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
