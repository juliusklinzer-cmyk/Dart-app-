/*
 * Backend-Test: startet den Server gegen eine Wegwerf-Datenbank und prueft
 * Registrierung, Login, Rechte und den Spiel-Austausch zwischen zwei Konten.
 *
 * Aufruf: npm run test:api
 *
 * Kein Browser noetig -- das hier prueft die API, nicht die Oberflaeche.
 */
import { spawn } from 'node:child_process';
import { scryptSync } from 'node:crypto';
import http from 'node:http';
import { hashPassword } from '../server/lib/password.mjs';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.TEST_PORT) || 3199;
const BASIS = 'http://127.0.0.1:' + PORT;
const CODE = 'turnier-einladung';
const GAST_CODE = 'gast-einladung';

let fehler = 0;
let geprueft = 0;

function ok(bedingung, was) {
  geprueft++;
  if (bedingung) {
    console.log('  ok   ' + was);
  } else {
    fehler++;
    console.log('  FEHL ' + was);
  }
}

function gleich(ist, soll, was) {
  ok(ist === soll, was + (ist === soll ? '' : ' (war: ' + JSON.stringify(ist) + ', erwartet: ' + JSON.stringify(soll) + ')'));
}

/* Ein Geraet: haelt sein eigenes Cookie, so wie ein Browser das taete. */
function geraet(name) {
  let cookie = '';
  return {
    name,
    async ruf(methode, pfad, body) {
      const kopf = { 'X-Darts-App': '1' };
      if (cookie) kopf.Cookie = cookie;
      if (body !== undefined) kopf['Content-Type'] = 'application/json';
      const res = await fetch(BASIS + pfad, {
        method: methode,
        headers: kopf,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const gesetzt = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const c of gesetzt) {
        const paar = c.split(';')[0];
        if (paar.endsWith('=')) cookie = '';
        else cookie = paar;
      }
      let daten = null;
      try {
        daten = await res.json();
      } catch (e) {
        /* manche Antworten haben keinen Koerper */
      }
      return { status: res.status, daten, kopf: res.headers };
    },
    /* Absichtlich ohne den App-Header -- so sieht eine Anfrage von fremder Seite aus. */
    async rufOhneHeader(methode, pfad, body) {
      const kopf = {};
      if (cookie) kopf.Cookie = cookie;
      if (body !== undefined) kopf['Content-Type'] = 'application/json';
      const res = await fetch(BASIS + pfad, {
        method: methode,
        headers: kopf,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: res.status };
    },
    setzeCookie(wert) {
      cookie = wert;
    },
    cookie() {
      return cookie;
    }
  };
}

/*
 * Ein PUT, dessen Koerper langsam ankommt -- wie ueber schlechten Mobilfunk.
 * Die erste Haelfte geht sofort raus, der Rest erst mit fertig().
 */
function langsamerPut(pfad, cookie, body, methode) {
  const text = JSON.stringify(body);
  const halb = Math.floor(text.length / 2);
  let antwort;
  const req = http.request({
    host: '127.0.0.1', port: PORT, path: pfad, method: methode || 'PUT',
    headers: { 'X-Darts-App': '1', Cookie: cookie, 'Content-Type': 'application/json' }
  });
  const fertigAntwort = new Promise((resolve, reject) => {
    req.on('response', (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { d += c; });
      res.on('end', () => {
        let daten = null;
        try { daten = JSON.parse(d); } catch (e) { /* leer */ }
        resolve({ status: res.statusCode, daten });
      });
    });
    req.on('error', reject);
  });
  req.write(text.slice(0, halb));
  return {
    fertig() {
      req.end(text.slice(halb));
      antwort = antwort || fertigAntwort;
      return antwort;
    }
  };
}

async function warteAufServer(proc, basis) {
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('Server ist beim Start abgestuerzt.');
    try {
      const res = await fetch((basis || BASIS) + '/api/ping');
      if (res.ok) return;
    } catch (e) {
      /* noch nicht da */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server kam nicht hoch.');
}

/* Ein Spiel-Payload, wie ihn der Client archiviert (gekuerzt, aber echt geformt). */
function spielPayload(spielerIds) {
  return {
    id: 'testspiel',
    kind: '501',
    at: Date.now(),
    players: spielerIds,
    scoring: 1,
    throws: [{ p: 0, darts: [60, 60, 60] }],
    winner: spielerIds[0]
  };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-test-'));
  const dbDatei = path.join(tmp, 'test.db');
  /* Neben der Datenbank liegt eine vom Server geholte liga-sdm.js mit
     juengerem Stand als im Repo - der Server muss sie statt js/liga-sdm.js
     ausliefern (lib/liga.mjs). Der Abgleich selbst bleibt aus (NODE_ENV test). */
  fs.writeFileSync(path.join(tmp, 'liga-sdm.js'),
    fs.readFileSync(path.join(ROOT, 'js', 'liga-sdm.js'), 'utf8').replace(/stand: '\d{4}-\d{2}-\d{2}'/, "stand: '2099-01-01'") + '\n/* MARKE-LIGA-SERVER */\n');

  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DARTS_DB: dbDatei,
      DARTS_INVITE_HASH: hashPassword(CODE),
      DARTS_GAST_INVITE_HASH: hashPassword(GAST_CODE),
      DARTS_SECURE_COOKIES: '0',
      // Das Kamera-Relay ist in Betrieb abgeschaltet; hier wird es mitgeprueft.
      DARTS_KAMERA: '1',
      // Kleine Tagesgrenze fuer Online-Spiele, damit der Test nicht 5000
      // Schreibvorgaenge braucht. Die Spiele-Grenze bleibt bei 200.
      DARTS_KONTINGENT_LIVE: '60',
      // Lebenszeichen im Live-Strom alle 300 ms statt alle 25 s.
      DARTS_SSE_PULS_MS: '300',
      // Spielbericht-Mail (S3): erlaubte Fremdadresse neben der eigenen.
      // Knopf "Daten aktualisieren": Stellvertreter statt Abruf im Netz.
      DARTS_LIGA_JETZT_TEST: '1',
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (d) => process.stderr.write('  [server] ' + d));

  try {
    await warteAufServer(proc);

    const julius = geraet('Julius');
    const tobi = geraet('Tobi');
    const fremd = geraet('Fremder');

    console.log('\nRegistrierung');
    let r = await julius.ruf('POST', '/api/register', {
      invite: 'falscher-code',
      email: 'julius@example.de',
      name: 'Julius',
      password: 'turnierabend2026'
    });
    gleich(r.status, 403, 'falscher Einladungscode wird abgewiesen');

    r = await julius.ruf('POST', '/api/register', {
      invite: CODE,
      email: 'julius@example.de',
      name: 'Julius',
      password: 'kurz'
    });
    gleich(r.status, 400, 'zu kurzes Passwort wird abgewiesen');

    r = await julius.ruf('POST', '/api/register', {
      invite: CODE,
      email: 'keine-mail',
      name: 'Julius',
      password: 'turnierabend2026'
    });
    gleich(r.status, 400, 'unbrauchbare E-Mail wird abgewiesen');

    r = await julius.ruf('POST', '/api/register', {
      invite: CODE,
      email: 'Julius@Example.de',
      name: 'Julius',
      password: 'turnierabend2026'
    });
    gleich(r.status, 201, 'Registrierung mit richtigem Code klappt');
    const julius_id = r.daten.nutzer.id;
    const julius_hue = r.daten.nutzer.hue;
    gleich(r.daten.nutzer.email, 'julius@example.de', 'E-Mail wird kleingeschrieben gespeichert');
    ok(!('password_hash' in r.daten.nutzer), 'der Passwort-Hash wird nie herausgegeben');

    r = await fremd.ruf('POST', '/api/register', {
      invite: CODE,
      email: 'julius@example.de',
      name: 'Doppelgaenger',
      password: 'turnierabend2026'
    });
    gleich(r.status, 409, 'dieselbe E-Mail ein zweites Mal wird abgewiesen');

    r = await tobi.ruf('POST', '/api/register', {
      invite: CODE,
      email: 'tobi@example.de',
      name: 'Tobi',
      password: 'dreifachzwanzig'
    });
    gleich(r.status, 201, 'zweiter Kollege kann sich registrieren');
    const tobi_id = r.daten.nutzer.id;
    ok(typeof r.daten.nutzer.hue === 'number' && r.daten.nutzer.hue !== julius_hue,
      'der zweite Kollege bekommt eine andere Farbe als der erste (' + julius_hue + ' / ' + r.daten.nutzer.hue + ')');

    console.log('\nSession');
    r = await julius.ruf('GET', '/api/me');
    gleich(r.daten.nutzer && r.daten.nutzer.id, julius_id, 'Session gilt direkt nach der Registrierung');

    r = await fremd.ruf('GET', '/api/me');
    gleich(r.daten.nutzer, null, 'ohne Session ist niemand angemeldet');

    r = await fremd.ruf('GET', '/api/users');
    gleich(r.status, 401, 'das Roster ist ohne Anmeldung gesperrt');

    fremd.setzeCookie('darts_session=' + 'f'.repeat(64));
    r = await fremd.ruf('GET', '/api/me');
    gleich(r.daten.nutzer, null, 'ein erfundenes Session-Token gilt nicht');
    fremd.setzeCookie('');

    console.log('\nCSRF-Schutz');
    r = await julius.rufOhneHeader('POST', '/api/logout');
    gleich(r.status, 403, 'schreibende Anfrage ohne App-Header wird abgewiesen');

    console.log('\nRoster');
    r = await julius.ruf('GET', '/api/users');
    gleich(r.status, 200, 'Roster ist angemeldet abrufbar');
    gleich(r.daten.nutzer.length, 2, 'beide Kollegen stehen im Roster');
    ok(
      r.daten.nutzer.every((n) => !('email' in n)),
      'im Roster stehen keine fremden E-Mail-Adressen'
    );

    console.log('\nSpiel hochladen');
    const spiel = spielPayload([julius_id, tobi_id]);
    r = await julius.ruf('POST', '/api/games', {
      id: spiel.id,
      kind: '501',
      at: spiel.at,
      payload: spiel,
      players: [{ userId: julius_id }, { userId: tobi_id }]
    });
    gleich(r.status, 201, 'Julius traegt ein Spiel fuer beide ein');
    const ersteSeq = r.daten.seq;

    r = await julius.ruf('POST', '/api/games', {
      id: spiel.id,
      kind: '501',
      at: spiel.at,
      payload: spiel,
      players: [{ userId: julius_id }, { userId: tobi_id }]
    });
    gleich(r.status, 200, 'dasselbe Spiel nochmal schicken ist harmlos');
    ok(r.daten.schonDa === true, 'der Server erkennt den Wiederholungsversuch');
    gleich(r.daten.seq, ersteSeq, 'der Cursor bleibt dabei gleich');

    // O21-Folge: nach einem Konflikt beim Beenden ersetzt die zweite Fassung die erste --
    // nur fuer den, der sie eingetragen hat.
    const spielNeu = JSON.parse(JSON.stringify(spiel));
    spielNeu.throws.push({ p: tobi_id, s: 60 });
    r = await tobi.ruf('POST', '/api/games', {
      id: spiel.id, kind: '501', at: spiel.at, payload: spielNeu, ersetzen: true,
      players: [{ userId: julius_id }, { userId: tobi_id }]
    });
    gleich(r.status, 200, 'ein anderer darf mit `ersetzen` nichts ueberschreiben');
    ok(r.daten.schonDa === true, '... er bekommt die harmlose Wiederholungs-Antwort');
    r = await julius.ruf('POST', '/api/games', {
      id: spiel.id, kind: '501', at: spiel.at, payload: spielNeu, ersetzen: true,
      players: [{ userId: julius_id }, { userId: tobi_id }]
    });
    gleich(r.status, 200, 'der Eintragende darf seine Fassung ersetzen');
    ok(r.daten.ersetzt === true && r.daten.seq > ersteSeq, '... mit neuem Cursor');
    r = await tobi.ruf('GET', '/api/games?since=0');
    ok(r.daten.spiele.some((s) => s.id === spiel.id && s.payload.throws.length === 2), 'die ersetzte Fassung liegt auf dem Server');

    r = await julius.ruf('POST', '/api/games', {
      id: 'gastspiel',
      kind: 'cricket',
      at: Date.now(),
      payload: { id: 'gastspiel', kind: 'cricket', players: [julius_id, 'gast1'], scoring: 1, throws: [], winner: julius_id },
      players: [{ userId: julius_id }, { guestName: 'Zufallsgast' }]
    });
    gleich(r.status, 201, 'Spiel mit einem Gastspieler klappt');

    r = await julius.ruf('POST', '/api/games', {
      id: 'kaputt',
      kind: 'schachmatt',
      at: Date.now(),
      payload: { egal: true },
      players: [{ userId: julius_id }]
    });
    gleich(r.status, 400, 'unbekannte Spielart wird abgewiesen');

    r = await julius.ruf('POST', '/api/games', {
      id: 'kaputt2',
      kind: '501',
      at: Date.now(),
      payload: { egal: true },
      players: [{ userId: 'u_gibtesnicht' }]
    });
    gleich(r.status, 400, 'unbekannter Mitspieler wird abgewiesen');

    console.log('\nAlle sehen alle Spiele der Mannschaft');
    r = await tobi.ruf('GET', '/api/games?since=0');
    gleich(r.status, 200, 'Tobi kann die Spiele abrufen');
    gleich(r.daten.spiele.length, 2, 'Tobi sieht auch das Gastspiel, in dem er nicht stand');
    gleich(r.daten.spiele[0].id, spiel.id, 'es ist das richtige Spiel');
    gleich(r.daten.spiele[0].eingetragenVonName, 'Julius', 'Tobi sieht, wer es eingetragen hat');
    ok(r.daten.spiele[0].payload.throws.length === 2, 'der Spielinhalt kommt unveraendert an (die ersetzte Fassung mit zwei Aufnahmen)');

    r = await julius.ruf('GET', '/api/games?since=0');
    gleich(r.daten.spiele.length, 2, 'Julius sieht beide von ihm eingetragenen Spiele');

    r = await tobi.ruf('GET', '/api/games?since=0');
    const tobiCursor = r.daten.cursor;
    r = await tobi.ruf('GET', '/api/games?since=' + tobiCursor);
    gleich(r.daten.spiele.length, 0, 'mit gesetztem Cursor kommt nichts doppelt');

    console.log('\nLoeschen');
    r = await tobi.ruf('DELETE', '/api/games/' + spiel.id);
    gleich(r.status, 403, 'Tobi darf ein fremdes Spiel nicht loeschen');

    r = await julius.ruf('DELETE', '/api/games/' + spiel.id);
    gleich(r.status, 200, 'Julius darf sein eigenes Spiel zurueckziehen');

    r = await tobi.ruf('GET', '/api/games?since=' + tobiCursor);
    gleich(r.daten.spiele.length, 1, 'die Loeschung erreicht Tobis Geraet');
    ok(r.daten.spiele[0].geloescht === true, 'sie kommt als Grabstein an');

    console.log('\nLogin und Abmelden');
    r = await julius.ruf('POST', '/api/logout');
    gleich(r.status, 200, 'Abmelden klappt');
    r = await julius.ruf('GET', '/api/me');
    gleich(r.daten.nutzer, null, 'nach dem Abmelden gilt die Session nicht mehr');

    r = await julius.ruf('POST', '/api/login', { email: 'julius@example.de', password: 'falsch' });
    gleich(r.status, 401, 'falsches Passwort wird abgewiesen');

    r = await julius.ruf('POST', '/api/login', { email: 'JULIUS@example.de', password: 'turnierabend2026' });
    gleich(r.status, 200, 'Login klappt, Gross-/Kleinschreibung der E-Mail egal');

    console.log('\nAngemeldete Geraete');
    const juliusIpad = geraet('JuliusIpad');
    r = await juliusIpad.ruf('POST', '/api/login', { email: 'julius@example.de', password: 'turnierabend2026', geraet: 'iPad · App<script>' });
    gleich(r.status, 200, 'zweites Geraet meldet sich mit Namen an');
    r = await julius.ruf('GET', '/api/sitzungen');
    gleich(r.status, 200, 'die Liste der Geraete kommt');
    const sitz = r.daten.sitzungen || [];
    ok(sitz.length >= 2 && sitz[0].dieses === true && sitz.filter((x) => x.dieses).length === 1, 'das eigene Geraet steht vorn und ist markiert');
    ok(sitz.every((x) => /^[0-9a-f]{16}$/.test(x.id) && !('token' in x)), 'nur Kennungen, nie ein Token');
    const ipadSitz = sitz.find((x) => x.geraet && x.geraet.startsWith('iPad'));
    gleich(ipadSitz && ipadSitz.geraet, 'iPad · Appscript', 'der Name kommt bereinigt an');
    r = await juliusIpad.ruf('POST', '/api/sitzungen/abmelden', { id: ipadSitz.id });
    gleich(r.status, 404, 'das eigene Geraet laesst sich hier nicht abmelden');
    r = await tobi.ruf('POST', '/api/sitzungen/abmelden', { id: ipadSitz.id });
    gleich(r.status, 404, 'fremde Geraete kann niemand abmelden');
    r = await tobi.ruf('GET', '/api/sitzungen');
    ok(!(r.daten.sitzungen || []).some((x) => x.id === ipadSitz.id), 'und sieht sie auch nicht');
    r = await julius.ruf('POST', '/api/sitzungen/dieses', { geraet: 'Windows-PC · Chrome' });
    gleich(r.status, 200, 'das eigene Geraet bekommt einen Namen');
    r = await julius.ruf('POST', '/api/sitzungen/abmelden', { id: ipadSitz.id });
    gleich(r.status, 200, 'ein anderes eigenes Geraet abmelden klappt');
    ok(r.daten.sitzungen.length === sitz.length - 1 && r.daten.sitzungen[0].geraet === 'Windows-PC · Chrome', 'die Liste kommt ohne das iPad zurueck, mit neuem Namen');
    r = await juliusIpad.ruf('GET', '/api/me');
    gleich(r.daten.nutzer, null, 'das abgemeldete iPad ist draussen');
    r = await fremd.ruf('GET', '/api/sitzungen');
    gleich(r.status, 401, 'ohne Anmeldung keine Liste');
    r = await julius.rufOhneHeader('POST', '/api/sitzungen/abmelden', { andere: true });
    gleich(r.status, 403, 'Abmelden anderer Geraete nur aus der App (CSRF)');
    r = await julius.rufOhneHeader('POST', '/api/sitzungen/dieses', { geraet: 'X' });
    gleich(r.status, 403, 'Geraet benennen nur aus der App (CSRF)');
    r = await julius.ruf('POST', '/api/sitzungen/abmelden', null);
    gleich(r.status, 404, 'leerer Koerper: 404 statt Serverfehler');
    r = await julius.ruf('POST', '/api/sitzungen/dieses', { geraet: 'Cafe\u0301 ' + 'x'.repeat(60) });
    r = await julius.ruf('GET', '/api/sitzungen');
    ok(r.daten.sitzungen[0].geraet.startsWith('Café') && Array.from(r.daten.sitzungen[0].geraet).length <= 40, 'Namen kommen zusammengesetzt und gekuerzt an');

    console.log('\nPasswort aendern');
    r = await julius.ruf('POST', '/api/password', { alt: 'falsch', neu: 'neuespasswort2026' });
    gleich(r.status, 403, 'ohne das bisherige Passwort geht nichts');

    r = await julius.ruf('POST', '/api/password', { alt: 'turnierabend2026', neu: 'kurz' });
    gleich(r.status, 400, 'ein zu kurzes neues Passwort wird abgewiesen');

    r = await julius.ruf('POST', '/api/password', { alt: 'turnierabend2026', neu: 'neuespasswort2026' });
    gleich(r.status, 200, 'Passwortwechsel klappt');

    r = await julius.ruf('GET', '/api/me');
    ok(r.daten.nutzer !== null, 'das eigene Geraet bleibt nach dem Wechsel angemeldet');

    console.log('\nProfil');
    r = await julius.ruf('PATCH', '/api/me', { name: 'Julius K.', hue: 200 });
    gleich(r.status, 200, 'Anzeigename und Farbe lassen sich aendern');
    gleich(r.daten.nutzer.name, 'Julius K.', 'der neue Name kommt zurueck');

    r = await julius.ruf('PATCH', '/api/me', { avatar: 'https://beispiel.de/bild.png' });
    gleich(r.status, 400, 'ein fremd gehostetes Bild wird abgewiesen');

    /* Das Lieblingsdoppel gehoert dem Account, nicht dem Geraet -- sonst
       gaelte es nicht, wenn ein Kollege den Abend mitschreibt. */
    r = await julius.ruf('PATCH', '/api/me', { dbl: 16 });
    gleich(r.daten.nutzer.dbl, 16, 'Lieblingsdoppel laesst sich setzen');
    /* Mails: ohne Brevo-Zugangsdaten ist nichts eingerichtet - die App
       erfaehrt das ueber /api/me, die Mail-Routen antworten 503. */
    r = await julius.ruf('GET', '/api/me');
    gleich(r.daten.mail, false, '/api/me sagt: kein Mailversand eingerichtet');
    /* M19: das alte Feld mailErinnerung gibt es nicht mehr - die
       Erinnerungen stellt man je Thema unter Benachrichtigungen ein. Ein
       aelterer Client, der es noch schickt, bekommt keinen Fehler. */
    ok(!('mailErinnerung' in r.daten.nutzer), 'das Profil traegt kein mailErinnerung mehr (M19)');
    r = await julius.ruf('PATCH', '/api/me', { mailErinnerung: false });
    gleich(r.status, 200, 'ein alter Client mit mailErinnerung stoert nicht');
    /* Spielbericht-Mail: die Gegner-Adresse wird am Spieltag eingetippt, es
       gibt bewusst keine Erlaubtliste (Julius, 08.11.) - nur gueltige
       Adressen, hoechstens fuenf. */
    r = await julius.ruf('POST', '/api/liga/bericht-mail', { an: ['ligaleitung@beispiel.de', 'Kapitaen@Gegner.de', 'julius@example.de'], betreff: 'Spielbericht', text: 'Hallo' });
    gleich(r.status, 503, 'an Ligaleitung, Gegner und sich selbst: ohne eingerichteten Versand 503 (keine Empfaenger-Sperre)');
    r = await julius.ruf('POST', '/api/liga/bericht-mail', { an: ['kein-at'], betreff: 'Spielbericht', text: 'Hallo' });
    gleich(r.status, 400, 'eine ungueltige Adresse wird abgewiesen');
    r = await julius.ruf('POST', '/api/liga/bericht-mail', { an: ['a@b.de', 'c@d.de', 'e@f.de', 'g@h.de', 'i@j.de', 'k@l.de'], betreff: 'Spielbericht', text: 'Hallo' });
    gleich(r.status, 400, 'mehr als fuenf Adressen werden abgewiesen');
    r = await julius.ruf('POST', '/api/mail/probe', {});
    gleich(r.status, 503, 'Testmail: ohne eingerichteten Versand 503');
    /* Feste Empfaenger des Spielberichts (Julius, 11.11.): beide Captains
       (seit DRT-135 die feste Rolle am Konto, nicht mehr der Name laut
       Ligaleitung), die Ligaleitung, dazu je Gegner die Adresse des TC -
       fuer alle Geraete dieselbe Liste. */
    r = await julius.ruf('GET', '/api/liga/empfaenger');
    gleich(r.status, 200, 'Empfaenger: abrufbar');
    gleich(r.daten.fest.length, 3, 'drei feste Zeilen');
    gleich(r.daten.fest[2], 'spielbericht@steeldart-muenchen.de', 'die dritte ist die Ligaleitung');
    gleich((r.daten.tc || []).length, 0, 'ohne Konto mit der Rolle Captain gibt es keine TCs');
    gleich(r.daten.fest[0] + r.daten.fest[1], '', 'und die Zeilen bleiben leer');
    r = await tobi.ruf('PATCH', '/api/me', { voll: 'Tobias Thomas' });
    gleich(r.status, 200, 'Tobi traegt seinen buergerlichen Namen ein');
    r = await julius.ruf('GET', '/api/liga/empfaenger');
    gleich(r.daten.fest[0], '', 'der Name wie TC-2 bei der Ligaleitung allein macht niemanden zum Captain (DRT-102)');
    {
      const direkt = new DatabaseSync(dbDatei);
      direkt.exec("UPDATE users SET rolle = 'captain' WHERE email = 'tobi@example.de'");
      direkt.close();
    }
    r = await julius.ruf('GET', '/api/liga/empfaenger');
    gleich((r.daten.tc || []).map((t) => t.name).join('/'), 'Tobias Thomas', 'mit der Rolle Captain steht Tobi als TC da (buergerlicher Name)');
    gleich(r.daten.fest[0], 'tobi@example.de', 'und seine Adresse in Zeile 1');
    r = await julius.ruf('PUT', '/api/liga/empfaenger', { fest: ['', 'Kapitaen@Blink.de', ''], gegner: { DCO: 'TC@dco.de' } });
    gleich(r.status, 200, 'Empfaenger lassen sich speichern');
    gleich(r.daten.fest.join('|'), 'tobi@example.de|kapitaen@blink.de|spielbericht@steeldart-muenchen.de', 'gespeicherte Adresse in Zeile 2, leere Zeilen behalten die Voreinstellung');
    gleich(r.daten.gegner.DCO, 'tc@dco.de', 'die Gegner-Adresse ist je Team gemerkt (kleingeschrieben)');
    r = await julius.ruf('PUT', '/api/liga/empfaenger', { fest: ['kein-at', '', ''] });
    gleich(r.status, 400, 'eine kaputte Adresse wird abgewiesen');
    r = await julius.ruf('PUT', '/api/liga/empfaenger', { gegner: { DCO: '' } });
    gleich(r.status === 200 && r.daten.gegner.DCO === undefined, true, 'leer loescht die Gegner-Adresse');
    r = await fremd.ruf('GET', '/api/liga/empfaenger');
    gleich(r.status, 401, 'ohne Anmeldung keine Empfaenger');
    /* Mitteilungen: Themen, Einstellungen, Push-Abos, Ereignisse. */
    r = await julius.ruf('GET', '/api/mitteilungen');
    gleich(r.status, 200, 'Mitteilungen: Stand abrufbar');
    gleich(r.daten.themen.length, 11, 'elf Themen');
    gleich(r.daten.einstellungen.zusage, 'beide', 'Zusage: Push und Mail voreingestellt');
    r = await julius.ruf('PUT', '/api/mitteilungen/einstellungen', { zusage: 'push', rekord: 'aus' });
    gleich(r.daten.einstellungen.zusage + '/' + r.daten.einstellungen.rekord, 'push/aus', 'Einstellungen lassen sich setzen');
    r = await julius.ruf('PUT', '/api/mitteilungen/einstellungen', { konto: 'aus' });
    gleich(r.status, 400, 'Konto und Sicherheit laesst sich nicht abschalten');
    /* M18: ein Fehler in der Mitte laesst nichts halb gespeichert zurueck. */
    r = await julius.ruf('PUT', '/api/mitteilungen/einstellungen', { zusage: 'beide', rekord: 'quatsch' });
    gleich(r.status, 400, 'ein unbekannter Kanal: 400');
    r = await julius.ruf('GET', '/api/mitteilungen');
    gleich(r.daten.einstellungen.zusage + '/' + r.daten.einstellungen.rekord, 'push/aus', 'und die Themen davor bleiben unveraendert (M18)');
    /* S5/M8: nur https zu den Push-Diensten der Browser, Schluessel in voller Laenge. */
    const SCHLUESSEL = { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) };
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc1234567', keys: SCHLUESSEL });
    gleich(r.status, 200, 'Push-Abo angelegt (Google)');
    gleich(r.daten.abos.length, 1, 'und steht in der Liste');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://web.push.apple.com/QAbc1234567890', keys: SCHLUESSEL });
    gleich(r.status, 200, 'Apple geht');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/abc1234567', keys: SCHLUESSEL });
    gleich(r.status, 200, 'Mozilla geht');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://wns2-par02p.notify.windows.com/w/?token=abc1234567', keys: SCHLUESSEL });
    gleich(r.status, 200, 'Microsoft geht');
    gleich(r.daten.abos.length, 4, 'vier Abos');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://push.example.com/abc1234567', keys: SCHLUESSEL });
    gleich(r.status, 400, 'ein fremder Host wird abgewiesen (S5)');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://127.0.0.1:3999/irgendwas/lang', keys: SCHLUESSEL });
    gleich(r.status, 400, 'die eigene Kiste erst recht');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'http://fcm.googleapis.com/fcm/send/abc1234567', keys: SCHLUESSEL });
    gleich(r.status, 400, 'nur https');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://fcm.googleapis.com.boese.example/fcm/send/abc1234567', keys: SCHLUESSEL });
    gleich(r.status, 400, 'ein Host, der nur so beginnt, zaehlt nicht');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://fcm.googleapis.com/fcm/send/kurz1234567', keys: { p256dh: 'A'.repeat(40), auth: 'B'.repeat(22) } });
    gleich(r.status, 400, 'zu kurzer p256dh wird abgewiesen (M8)');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'https://fcm.googleapis.com/fcm/send/kurz1234567', keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(16) } });
    gleich(r.status, 400, 'zu kurzer auth ebenfalls');
    r = await julius.ruf('POST', '/api/push/abo', { endpoint: 'kaputt' });
    gleich(r.status, 400, 'unbrauchbares Abo wird abgewiesen');
    r = await julius.ruf('POST', '/api/push/abo/weg', { endpoint: 'https://web.push.apple.com/QAbc1234567890' });
    gleich(r.daten.abos.length, 3, 'Abo wieder weg');
    /* M5: Abmelden mit { endpoint } nimmt das Abo dieses Geraets mit. */
    r = await julius.ruf('POST', '/api/logout', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc1234567' });
    gleich(r.status, 200, 'Abmelden mit Endpoint klappt');
    r = await julius.ruf('POST', '/api/login', { email: 'julius@example.de', password: 'neuespasswort2026' });
    gleich(r.status, 200, 'wieder angemeldet');
    r = await julius.ruf('GET', '/api/mitteilungen');
    ok(r.daten.abos.length === 2 && !r.daten.abos.includes('https://fcm.googleapis.com/fcm/send/abc1234567'), 'das Abo des abgemeldeten Geraets ist weg, die anderen bleiben (M5)');
    for (const ep of r.daten.abos) await julius.ruf('POST', '/api/push/abo/weg', { endpoint: ep });
    /* M3/S6: Ereignisse nur fuer echte Spieltage, Links nur in die App,
       Rekorde nur in den drei bekannten Arten, und je Spieltag und Tag
       hoechstens zwei Ergebnis- bzw. Anpfiff-Meldungen. */
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'ergebnis', daten: { termin: 'st03', nr: 3, gegner: 'Voodoo Darters', wirP: 9, sieP: 7 } });
    gleich(r.status, 200, 'Ereignis angenommen');
    gleich(r.daten.n, 0, 'ohne Mail und Push geht nichts raus');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'ergebnis', daten: { termin: 'fake-01', nr: 99, gegner: 'Niemand', wirP: 9, sieP: 7 } });
    gleich(r.status, 400, 'ein erfundener Spieltag: 400 (M3)');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'ergebnis', daten: { nr: 3, gegner: 'Voodoo Darters', wirP: 9, sieP: 7 } });
    gleich(r.status, 400, 'ohne Spieltag: 400');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'live', daten: { termin: 'st03', gegner: 'Voodoo Darters', link: 'https://boese.example/phish' } });
    gleich(r.status, 400, 'ein fremder Link: 400');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'live', daten: { termin: 'st03', gegner: 'Voodoo Darters', link: 'https://darts.wirtschaftln.de/live.html#abcdefghijkl' } });
    gleich(r.status, 200, 'ein Link in die App geht');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'live', daten: { termin: 'st03', gegner: 'Voodoo Darters' } });
    gleich(r.status, 200, 'der zweite Anpfiff am Tag noch (Korrektur)');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'live', daten: { termin: 'st03', gegner: 'Voodoo Darters' } });
    gleich(r.status, 429, 'der dritte nicht mehr (S6)');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'live', daten: { termin: 'st04', gegner: 'd`Haberer 2' } });
    gleich(r.status, 200, 'ein anderer Spieltag zaehlt getrennt');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'rekord', daten: { art: 'Passwort läuft ab', wert: 'neu setzen', name: 'https://boese.example' } });
    gleich(r.status, 400, 'eine erfundene Rekordart: 400');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'rekord', daten: { art: 'Höchstes Finish', wert: 121, name: 'Lenas' } });
    gleich(r.status, 200, 'eine echte Rekordart geht');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'rekord', daten: { art: 'Höchstes Finish', wert: 121, name: 'N'.repeat(41) } });
    gleich(r.status, 400, 'ein zu langer Name: 400');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'bericht-offen', daten: { termin: 'st03', nr: 3, gegner: 'Voodoo Darters' } });
    gleich(r.status, 200, 'Spielbericht offen: an sich selbst');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'bericht-offen', daten: { termin: 'st99', nr: 99, gegner: 'Voodoo Darters' } });
    gleich(r.status, 400, 'aber auch nur fuer echte Spieltage');
    r = await julius.ruf('POST', '/api/mitteilungen/ereignis', { art: 'quatsch' });
    gleich(r.status, 400, 'unbekanntes Ereignis 400');
    r = await julius.ruf('GET', '/api/users');
    gleich(r.daten.nutzer.find((n) => n.id === julius_id).dbl, 16,
      'und steht auch im Kader, den die anderen sehen');
    r = await julius.ruf('PATCH', '/api/me', { name: 'Julius K.' });
    gleich(r.daten.nutzer.dbl, 16, 'eine Namensaenderung laesst es unangetastet');
    r = await julius.ruf('PATCH', '/api/me', { dbl: 25 });
    gleich(r.daten.nutzer.dbl, 25, 'Bull geht auch');
    r = await julius.ruf('PATCH', '/api/me', { dbl: 21 });
    gleich(r.daten.nutzer.dbl, null, 'ein Feld, das es nicht gibt, wird zu "egal"');
    r = await julius.ruf('PATCH', '/api/me', { dbl: 'T20' });
    gleich(r.daten.nutzer.dbl, null, 'und Unsinn ebenfalls');

    /* Finish-Profil (Checkout-Engine): Gruppen, Average, Tests, Spielweise,
       kalibriertes Profil und die eigene Tabelle reisen als JSON mit. */
    const finish = { gruppen: ['D16', 'D20'], avg: 58.5, spielweise: 'auto', tests: { t20: { treffer: 3, s20: 5, sonst: 2 }, doppel: null },
      profil: { sigma_x: 17.6, sigma_y: 15.9, f_triple: 1, f_doppel: 1, f_bull: 1, favoriten: [16, 8, 4, 2, 1, 20, 10, 5], f_fav: 0.8, ziel: 'aufnahmen' },
      tabelle: { 140: 'T20 T16 D16|T20 S20 >60|T20 >80', 170: 'T20 T20 BULL|T19 T19 >56|T19 >113', 2: 'D1|D1|D1' },
      tabelleCheckout: { 140: 'T20 T20 D10|T20 S20 >60|T20 >80' }, stand: 1760000000000 };
    r = await julius.ruf('PATCH', '/api/me', { finish });
    gleich(r.status, 200, 'das Finish-Profil laesst sich speichern');
    gleich(JSON.stringify(r.daten.nutzer.finish), JSON.stringify(finish), 'und kommt unveraendert zurueck');
    r = await julius.ruf('GET', '/api/users');
    gleich(r.daten.nutzer.find((n) => n.id === julius_id).finish.tabelle[140], 'T20 T16 D16|T20 S20 >60|T20 >80',
      'die eigene Tabelle steht auch im Kader (jedes Geraet rechnet mit derselben)');
    r = await julius.ruf('PATCH', '/api/me', { name: 'Julius K.' });
    gleich(r.daten.nutzer.finish.gruppen.join(), 'D16,D20', 'eine Namensaenderung laesst das Finish-Profil stehen');
    r = await julius.ruf('PATCH', '/api/me', { finish: { gruppen: ['D7'] } });
    gleich(r.status, 400, 'eine Gruppe, die es nicht gibt, wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { finish: { tabelle: { 140: 'alert(1)|x|y' } } });
    gleich(r.status, 400, 'eine Tabellenzeile ausserhalb des Formats wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { finish: { tabelle: { 171: 'D1|D1|D1' } } });
    gleich(r.status, 400, 'ein Rest ausserhalb von 2 bis 170 ebenfalls');
    r = await julius.ruf('PATCH', '/api/me', { finish: { spielweise: 'immer' } });
    gleich(r.status, 400, 'eine unbekannte Spielweise ebenfalls');
    r = await julius.ruf('PATCH', '/api/me', { finish: { avg: 58.5, tabelle: { 140: 'T20 T16 D16|T20 S20 >60|T20 >80' }, extra: 'x'.repeat(70000) } });
    gleich(r.status, 400, 'ein zu grosses Finish-Profil wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { finish: { gruppen: ['D16'], eigene: { 81: 'T15 D18||', 40: '|D20|' }, eigeneNr: 3 } });
    gleich(r.status, 200, 'eigene Eintraege (auch mit leeren Teilen) lassen sich speichern');
    gleich(r.daten.nutzer.finish.eigene[81] + '/' + r.daten.nutzer.finish.eigeneNr, 'T15 D18||/3', 'und kommen zurueck');
    r = await julius.ruf('PATCH', '/api/me', { finish: { eigene: { 81: 'T15 D18' } } });
    gleich(r.status, 400, 'ein eigener Eintrag ohne die drei Teile wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { finish: { eigene: { 100: 'T20 >0||' } } });
    gleich(r.status, 400, 'ein Stellwurf auf 0 oder 1 wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { finish: { gruppen: ['D16'], unbekannt: 1 } });
    gleich(r.status, 200, 'unbekannte Felder werden still weggelassen');
    gleich(r.daten.nutzer.finish.unbekannt, undefined, 'und landen nicht in der Datenbank');
    r = await julius.ruf('PATCH', '/api/me', { finish: null });
    gleich(r.daten.nutzer.finish, null, 'null raeumt das Finish-Profil weg (Standardtabelle)');

    /* Profil bearbeiten: Kuerzel, Wurfhand und die E-Mail als Anmeldename. */
    r = await julius.ruf('PATCH', '/api/me', { kuerzel: 'JK', wurfhand: 'L' });
    gleich(r.daten.nutzer.kuerzel + '/' + r.daten.nutzer.wurfhand, 'JK/L', 'Kuerzel und Wurfhand lassen sich setzen');
    r = await julius.ruf('GET', '/api/users');
    gleich(r.daten.nutzer.find((n) => n.id === julius_id).kuerzel, 'JK', 'das Kuerzel steht auch im Kader');
    r = await julius.ruf('PATCH', '/api/me', { kuerzel: 'VIER' });
    gleich(r.status, 400, 'ein Kuerzel mit vier Zeichen wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { wurfhand: 'beide' });
    gleich(r.status, 400, 'eine unbekannte Wurfhand ebenfalls');
    r = await julius.ruf('PATCH', '/api/me', { kuerzel: '', wurfhand: null });
    gleich(r.daten.nutzer.kuerzel + '/' + r.daten.nutzer.wurfhand, 'null/null', 'leer heisst: aus dem Namen bzw. keine Angabe');
    r = await julius.ruf('PATCH', '/api/me', { email: 'tobi@example.de' });
    gleich(r.status, 409, 'eine E-Mail, die einem anderen Konto gehoert, wird abgewiesen');
    r = await julius.ruf('PATCH', '/api/me', { email: 'keine-adresse' });
    gleich(r.status, 400, 'eine kaputte E-Mail ebenfalls');
    /* S4: der Wechsel der Adresse braucht das aktuelle Passwort. */
    r = await julius.ruf('PATCH', '/api/me', { email: 'Julius.Neu@Example.de' });
    gleich(r.status, 400, 'ohne Passwort wird die Adresse nicht gewechselt (S4)');
    r = await julius.ruf('PATCH', '/api/me', { email: 'Julius.Neu@Example.de', password: 'falsch' });
    gleich(r.status, 403, 'mit falschem Passwort auch nicht');
    r = await julius.ruf('GET', '/api/me');
    gleich(r.daten.nutzer.email, 'julius@example.de', 'die Adresse ist unveraendert');
    r = await julius.ruf('PATCH', '/api/me', { email: 'julius@example.de' });
    gleich(r.status, 200, 'die eigene Adresse unveraendert mitzuschicken braucht kein Passwort');
    r = await julius.ruf('PATCH', '/api/me', { email: 'Julius.Neu@Example.de', password: 'neuespasswort2026' });
    gleich(r.status, 200, 'eine freie E-Mail laesst sich mit Passwort setzen');
    gleich(r.daten.nutzer.email, 'julius.neu@example.de', 'und kommt klein geschrieben zurueck');
    r = await julius.ruf('GET', '/api/me');
    gleich(r.daten.nutzer.email, 'julius.neu@example.de', 'die Sitzung bleibt bestehen');
    r = await julius.ruf('PATCH', '/api/me', { email: 'julius@example.de', password: 'neuespasswort2026' });
    gleich(r.status, 200, 'und zurueck auf die alte Adresse');
    r = await julius.ruf('PATCH', '/api/me', { dbl: 20 });
    gleich(r.daten.nutzer.dbl, 20, 'zurueck auf D20');

    /*
     * Geteiltes Turnier: zwei Scheiben, zwei Geraete, ein Spielplan. Der
     * Server verwahrt nur -- seine einzige eigene Aufgabe ist, dass nicht
     * zwei Leute dieselbe Partie mitschreiben.
     */
    console.log('\nGeteiltes Turnier');
    const plan = {
      start: 501,
      bestOf: 1,
      players: [julius_id, tobi_id],
      matches: [
        { id: 'm1r1', round: 1, p: [julius_id, tobi_id] },
        { id: 'm2r1', round: 1, p: [tobi_id, julius_id] }
      ]
    };
    r = await julius.ruf('POST', '/api/tournaments', {
      id: 'turnier1', plan, players: [julius_id, tobi_id]
    });
    gleich(r.status, 201, 'Julius legt ein geteiltes Turnier an');
    gleich(r.daten.turnier.plan.matches.length, 2, 'der Spielplan kommt zurueck');

    r = await julius.ruf('POST', '/api/tournaments', { id: 'turnier1', plan, players: [julius_id] });
    gleich(r.status, 200, 'ein zweiter Versuch mit derselben Kennung meckert nicht');
    ok(r.daten.schonDa === true, 'sondern sagt, dass es das schon gibt');

    r = await tobi.ruf('GET', '/api/tournaments');
    gleich(r.daten.turniere.length, 1, 'Tobi sieht das Turnier, ohne dass ihn jemand einladen muss');
    gleich(r.daten.turniere[0].id, 'turnier1', 'und zwar genau dieses');

    r = await fremd.ruf('GET', '/api/tournaments');
    gleich(r.status, 401, 'ohne Anmeldung sieht man gar nichts');

    r = await julius.ruf('POST', '/api/tournaments/turnier1/matches/m1r1/claim');
    gleich(r.status, 200, 'Julius beansprucht die erste Partie');
    r = await tobi.ruf('POST', '/api/tournaments/turnier1/matches/m1r1/claim');
    gleich(r.status, 409, 'Tobi kann dieselbe Partie nicht auch beanspruchen');
    gleich(r.daten.grund, 'belegt', 'Grund: belegt');
    ok(String(r.daten.fehler).includes('Julius'), 'und erfaehrt, wer sie hat');

    r = await julius.ruf('POST', '/api/tournaments/turnier1/matches/m1r1/claim');
    gleich(r.status, 200, 'derselbe darf nochmal -- das ist bloss ein Neuladen');

    r = await tobi.ruf('POST', '/api/tournaments/turnier1/matches/m2r1/claim');
    gleich(r.status, 200, 'die zweite Partie nimmt Tobi');
    const beideDa = r.daten.turnier.partien;
    gleich(beideDa.length, 2, 'beide Partien sind vergeben');

    r = await julius.ruf('PUT', '/api/tournaments/turnier1/matches/m1r1', {
      result: { id: 'm1r1', p: [julius_id, tobi_id], winner: julius_id, legs: [{ winner: julius_id, visits: [] }], done: true }
    });
    gleich(r.status, 200, 'Julius traegt sein Ergebnis ein');

    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m1r1', {
      result: { id: 'm1r1', p: [julius_id, tobi_id], winner: tobi_id, legs: [{ winner: tobi_id, visits: [] }], done: true }
    });
    gleich(r.status, 409, 'ein vorhandenes Ergebnis eines anderen wird nicht ueberschrieben');
    gleich(r.daten.grund, 'gespielt', 'mit dem Grund "schon gespielt"');
    ok(r.daten.turnier && r.daten.turnier.partien.find((p) => p.matchId === 'm1r1').result.winner === julius_id, 'und dem gueltigen Stand');

    r = await tobi.ruf('GET', '/api/tournaments/turnier1');
    const m1 = r.daten.turnier.partien.find((p) => p.matchId === 'm1r1');
    ok(m1 && m1.result && m1.result.winner === julius_id, 'Tobi sieht Julius Ergebnis');
    const cursor = r.daten.turnier.cursor;
    r = await tobi.ruf('GET', '/api/tournaments/turnier1?since=' + cursor);
    gleich(r.daten.turnier.partien.length, 0, 'mit Cursor kommt nur Neues');

    r = await julius.ruf('POST', '/api/tournaments/turnier1/matches/m2r1/frei');
    gleich(r.status, 200, 'freigeben eines fremden Anspruchs laeuft ins Leere');
    r = await tobi.ruf('GET', '/api/tournaments/turnier1');
    const m2 = r.daten.turnier.partien.find((p) => p.matchId === 'm2r1');
    ok(m2 && m2.claimedBy === tobi_id, 'Tobis Anspruch steht noch');

    r = await tobi.ruf('POST', '/api/tournaments/turnier1/matches/m2r1/frei');
    gleich(r.status, 200, 'den eigenen darf man zurueckgeben');
    r = await julius.ruf('POST', '/api/tournaments/turnier1/matches/m2r1/claim');
    gleich(r.status, 200, 'danach ist die Partie wieder frei');

    /* Live-Ticker fuer Zuschauer: Schluessel, Livestand, oeffentliche Ansicht. */
    r = await julius.ruf('GET', '/api/tournaments/turnier1');
    const zs = r.daten.turnier.zuschauer;
    ok(/^[A-Za-z0-9_-]{12,}$/.test(String(zs)), 'Teilnehmer bekommen den Zuschauer-Schluessel');
    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m2r1/live', {
      stand: { p: [tobi_id, julius_id], starter: tobi_id, start: 501, legs: [{ starter: tobi_id, visits: [{ p: tobi_id, s: 100, d: 3, b: false, c: false }], winner: null }], darts: [] }
    });
    gleich(r.status, 200, 'das spielende Geraet meldet den Livestand');
    /* S7: der Ticker schreibt s, d, v und start ungeschuetzt ins Markup - also nur Zahlen. */
    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m2r1/live', {
      stand: { p: [tobi_id, julius_id], start: 501, legs: [{ visits: [{ p: tobi_id, s: '<img src=x onerror=alert(1)>', d: 3 }] }], darts: [] }
    });
    gleich(r.status, 400, 'eine Aufnahme mit Text statt Zahl wird abgewiesen (S7)');
    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m2r1/live', {
      stand: { p: [tobi_id, julius_id], start: '501', legs: [], darts: [] }
    });
    gleich(r.status, 400, 'ein Startwert als Text ebenfalls');
    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m2r1/live', {
      stand: { p: [tobi_id, julius_id], start: 501, legs: [], darts: [{ m: 3, n: 20, v: '60' }] }
    });
    gleich(r.status, 400, 'und ein Dart mit Text als Wert');
    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m2r1', {
      result: { id: 'm2r1', p: [tobi_id, julius_id], winner: tobi_id, legs: [{ winner: tobi_id, visits: [{ p: tobi_id, s: 'x', d: 3 }] }], done: true }
    });
    gleich(r.status, 400, 'auch im Ergebnis einer Partie');
    r = await fremd.ruf('GET', '/api/zuschauer/' + zs);
    gleich(r.status, 200, 'der Live-Ticker geht ohne Konto');
    ok(r.daten.turnier.live.some((l) => l.matchId === 'm2r1' && l.stand.legs[0].visits[0].s === 100), 'und zeigt das laufende Einzel mit Stand');
    ok(r.daten.turnier.ergebnisse.m1r1 && r.daten.turnier.ergebnisse.m1r1.winner === julius_id, 'und die fertigen Ergebnisse');
    ok(/^Julius/.test(r.daten.turnier.namen[julius_id]) && r.daten.turnier.namen[tobi_id] === 'Tobi', 'mit Namen');
    r = await fremd.ruf('GET', '/api/zuschauer/falsch1234567');
    gleich(r.status, 404, 'ein falscher Schluessel zeigt nichts');

    /* Spielerwechsel an zwei Geraeten: der Plan aendert sich mit Zaehler. */
    const plan2 = JSON.parse(JSON.stringify(plan));
    plan2.matches[1].p = [tobi_id, 'gastx'];
    plan2.gaeste = { gastx: 'Ersatz Mann' };
    r = await fremd.ruf('POST', '/api/tournaments/turnier1/plan', { plan: plan2, basis: 0 });
    gleich(r.status, 401, 'Plan aendern geht nur angemeldet');
    r = await tobi.ruf('POST', '/api/tournaments/turnier1/plan', { plan: plan2, basis: 0 });
    gleich(r.status, 200, 'ein Mitspieler darf den Plan aendern (Wechsel)');
    gleich(r.daten.turnier.plan.planStand, 1, 'der Plan zaehlt dabei hoch');
    gleich(r.daten.turnier.plan.matches[1].p[1], 'gastx', 'und traegt den neuen Spieler');
    r = await julius.ruf('POST', '/api/tournaments/turnier1/plan', { plan: plan2, basis: 0 });
    gleich(r.status, 409, 'wer gegen einen alten Plan schreibt, bekommt 409');
    ok(r.daten.turnier && r.daten.turnier.plan.planStand === 1, 'samt dem aktuellen Plan');
    const plan3 = JSON.parse(JSON.stringify(plan2));
    plan3.matches = [plan3.matches[0]];
    r = await julius.ruf('POST', '/api/tournaments/turnier1/plan', { plan: plan3, basis: 1 });
    gleich(r.status, 400, 'Partien duerfen dabei nicht verschwinden');
    /* S2: zwei Wechsel gegen denselben Stand, der langsame kommt als zweiter
       an - er darf den schnellen nicht still ueberschreiben. Der Server hat
       den Plan des langsamen schon gelesen, bevor der schnelle schreibt. */
    {
      const planLangsam = JSON.parse(JSON.stringify(plan2));
      planLangsam.matches[1].p = [tobi_id, 'gastl'];
      planLangsam.gaeste = { gastl: 'Langsamer Ersatz' };
      const planSchnell = JSON.parse(JSON.stringify(plan2));
      planSchnell.matches[1].p = [tobi_id, 'gasts'];
      planSchnell.gaeste = { gasts: 'Schneller Ersatz' };
      const langsam = langsamerPut('/api/tournaments/turnier1/plan', tobi.cookie(), { plan: planLangsam, basis: 1 }, 'POST');
      await new Promise((w) => setTimeout(w, 150));
      r = await julius.ruf('POST', '/api/tournaments/turnier1/plan', { plan: planSchnell, basis: 1 });
      gleich(r.status, 200, 'der schnelle Wechsel geht durch');
      gleich(r.daten.turnier.plan.planStand, 2, 'Stand 2');
      r = await langsam.fertig();
      gleich(r.status, 409, 'der langsame gegen denselben alten Stand bekommt 409 (S2)');
      ok(r.daten.turnier && r.daten.turnier.plan.planStand === 2 && r.daten.turnier.plan.matches[1].p[1] === 'gasts', 'samt dem geltenden Plan - der schnelle Wechsel bleibt');
      r = await julius.ruf('GET', '/api/tournaments/turnier1');
      gleich(r.daten.turnier.plan.gaeste.gasts, 'Schneller Ersatz', 'und steht so auch in der Datenbank');
    }
    r = await julius.ruf('GET', '/api/tournaments/turnier1');
    ok(r.daten.turnier.partien.find((p) => p.matchId === 'm1r1').result.winner === julius_id, 'das fertige Ergebnis bleibt unberuehrt');
    /* Nachzuegler im freien Turnier (Julius 09.12.): neue Partien duerfen dazukommen. */
    {
      const planNz = JSON.parse(JSON.stringify((await julius.ruf('GET', '/api/tournaments/turnier1')).daten.turnier.plan));
      planNz.matches.push({ id: 'm9r2', round: 2, p: [julius_id, 'gastnz'] });
      planNz.players = (planNz.players || []).concat('gastnz');
      planNz.gaeste = Object.assign({}, planNz.gaeste, { gastnz: 'Spaeter Kommer' });
      planNz.raus = [];
      r = await tobi.ruf('POST', '/api/tournaments/turnier1/plan', { plan: planNz, basis: 2 });
      gleich(r.status, 200, 'ein Nachzuegler bringt neue Partien in den Plan');
      ok(r.daten.turnier.plan.matches.some((m) => m.id === 'm9r2') && r.daten.turnier.plan.planStand === 3, 'die stehen danach im Plan, Stand 3');
      const doppelt = JSON.parse(JSON.stringify(planNz));
      doppelt.matches.push({ id: 'm9r2', round: 2, p: [tobi_id, 'gastnz'] });
      r = await tobi.ruf('POST', '/api/tournaments/turnier1/plan', { plan: doppelt, basis: 3 });
      gleich(r.status, 400, 'eine Partie zweimal im Plan wird abgelehnt');
    }

    /* Ergebnis nach dem Ende (Funkloch beim Checkout): es landet auch im
       Archiv des Turniers, und das Archiv bekommt einen hoeheren Stand. */
    r = await julius.ruf('POST', '/api/games', {
      id: 'turnier1', kind: 'tournament', at: Date.now(),
      payload: { id: 'turnier1', kind: '501', at: Date.now(), lineup: [julius_id, tobi_id], settings: { start: 501, bestOf: 1 },
        matches: [
          { id: 'm1r1', p: [julius_id, tobi_id], legs: [{ winner: julius_id, visits: [] }], done: true, winner: julius_id },
          { id: 'm2r1', p: [tobi_id, julius_id], legs: [], done: false }
        ], winner: null },
      players: [{ userId: julius_id }, { userId: tobi_id }]
    });
    ok(r.status === 200 || r.status === 201, 'das Archiv des Turniers liegt beim Server');

    r = await julius.ruf('POST', '/api/tournaments/turnier1/ende');
    gleich(r.daten.turnier.status, 'beendet', 'das Turnier laesst sich beenden');
    r = await julius.ruf('POST', '/api/tournaments/turnier1/plan', { plan: plan2, basis: 3 });
    gleich(r.status, 409, 'ein beendetes Turnier aendert keinen Plan mehr');
    r = await tobi.ruf('PUT', '/api/tournaments/turnier1/matches/m2r1', {
      result: { id: 'm2r1', p: [tobi_id, julius_id], winner: tobi_id, legs: [{ winner: tobi_id, visits: [] }], done: true }
    });
    gleich(r.status, 200, 'ein spaetes Ergebnis wird nach dem Ende noch angenommen');
    r = await fremd.ruf('GET', '/api/zuschauer/' + zs);
    ok(r.daten.turnier.status === 'beendet' && !r.daten.turnier.live.length && r.daten.turnier.ergebnisse.m2r1,
      'nach dem Ende zeigt der Ticker den Endstand, nichts mehr live');
    r = await tobi.ruf('GET', '/api/games?since=0');
    const archiv1 = (r.daten.spiele || r.daten.games || []).find((g) => g.id === 'turnier1');
    ok(archiv1 && archiv1.payload.stand === 1 && archiv1.payload.matches[1].done === true && archiv1.payload.matches[1].winner === tobi_id,
      'und im Archiv nachgetragen (stand 1, Partie fertig)');
    r = await tobi.ruf('GET', '/api/tournaments');
    gleich(r.daten.turniere.length, 0, 'danach steht es nicht mehr zum Beitreten');
    r = await julius.ruf('POST', '/api/tournaments/turnier1/matches/m2r1/claim');
    gleich(r.status, 409, 'und es wird nichts mehr beansprucht');

    /* Oeffentliche Liga-Auskunft fuer die Webseite: Tabelle und laufendes Ligaspiel. */
    r = await fremd.ruf('GET', '/api/oeffentlich/liga');
    gleich(r.status, 200, 'die oeffentliche Liga-Auskunft geht ohne Konto');
    ok(r.daten.live === null, 'ein Turnier ohne Liga zaehlt nicht als Ligaspiel');
    r = await julius.ruf('POST', '/api/tournaments', { id: 'ligapub1', plan: { start: 501, bestOf: 3, players: [julius_id, tobi_id], matches: [{ id: 'lpub0001', round: 1, p: [julius_id, tobi_id], posPaar: [0, 0], scheibe: 'S1' }], liga: { terminId: 'st02', nr: 2, gegner: 'Dart Artists Germering II', heim: false, ort: 'Cobblers Irish Pub', tag: '2026-10-23' } }, players: [tobi_id] });
    gleich(r.status, 201, 'ein geteiltes Ligaspiel wird angelegt');
    r = await fremd.ruf('GET', '/api/oeffentlich/liga');
    ok(r.daten.live && /^[A-Za-z0-9_-]{12,}$/.test(String(r.daten.live.zuschauer)) && r.daten.live.nr === 2 && r.daten.live.status === 'offen',
      'ein offenes Ligaspiel steht mit Zuschauer-Schluessel in der Auskunft', JSON.stringify(r.daten.live));
    ok(!('wir' in (r.daten.live || {})) && !('plan' in (r.daten.live || {})), 'ohne Aufstellung oder Plan, nur der Schluessel');
    r = await fremd.ruf('GET', '/api/zuschauer/' + r.daten.live.zuschauer);
    gleich(r.status, 200, 'und der Schluessel fuehrt zum Live-Ticker');
    /* Alle Einzel gespielt, Bericht noch offen: das Turnier bleibt offen,
       aber "Ligaspiel läuft" darf nirgends mehr stehen (Julius, 07.12.). */
    r = await julius.ruf('PUT', '/api/tournaments/ligapub1/matches/lpub0001', {
      result: { id: 'lpub0001', p: [julius_id, tobi_id], winner: julius_id, legs: [{ winner: julius_id, visits: [] }], done: true }
    });
    gleich(r.status, 200, 'das einzige Einzel des Ligaspiels ist gespielt');
    r = await fremd.ruf('GET', '/api/oeffentlich/liga');
    ok(r.daten.live && r.daten.live.status === 'beendet', 'alles gespielt, Bericht offen: die Auskunft meldet Endstand statt laufend', JSON.stringify(r.daten.live));
    r = await julius.ruf('POST', '/api/tournaments/ligapub1/ende');
    gleich(r.status, 200, 'das Ligaspiel wird beendet');
    r = await fremd.ruf('GET', '/api/oeffentlich/liga');
    ok(r.daten.live && r.daten.live.status === 'beendet', 'direkt danach steht es als Endstand in der Auskunft');
    r = await julius.ruf('POST', '/api/tournaments', { id: 'ligaueb1', plan: { start: 501, bestOf: 3, players: [julius_id], matches: [], liga: { terminId: 'st02', nr: 2, uebung: true } }, players: [] });
    r = await fremd.ruf('GET', '/api/oeffentlich/liga');
    ok(r.daten.live && r.daten.live.status === 'beendet', 'ein Uebungsspiel verdraengt den Endstand nicht');
    await julius.ruf('POST', '/api/tournaments/ligaueb1/ende');

    /* "Live ohne Namen" (plan.liga.ohneNamen): der oeffentliche Ticker
       bekommt nur Bogen-Kennungen, weder unsere Namen noch die der Gegner. */
    r = await julius.ruf('POST', '/api/tournaments', { id: 'ligaanon1', plan: {
      start: 501, bestOf: 3, players: [julius_id, tobi_id, 'gastanon1', 'gastanon2'], gaeste: { gastanon1: 'Gerda Geheimname', gastanon2: 'Otto Verborgen' },
      matches: [{ id: 'anon1', round: 1, p: [julius_id, 'gastanon1'], posPaar: [0, 0], scheibe: 'S1' }, { id: 'anon2', round: 1, p: [tobi_id, 'gastanon2'], posPaar: [1, 1], scheibe: 'S2' }],
      liga: { terminId: 'st03', nr: 3, gegner: 'Voodoo Darters', heim: true, ort: 'Bar Sehnsucht', tag: '2026-10-26', ohneNamen: true, nurErgebnis: false,
        wir: [julius_id, tobi_id], sie: ['gastanon1', 'gastanon2'], heimSpieler: [julius_id, tobi_id], gastSpieler: ['gastanon1', 'gastanon2'] }
    }, players: [tobi_id] });
    gleich(r.status, 201, 'ein Ligaspiel "Live ohne Namen" wird angelegt');
    r = await julius.ruf('GET', '/api/tournaments/ligaanon1');
    const zsAnon = r.daten.turnier.zuschauer;
    r = await julius.ruf('PUT', '/api/tournaments/ligaanon1/matches/anon1', { result: {
      id: 'anon1', p: [julius_id, 'gastanon1'], winner: julius_id, done: true, at: 5, belegtVon: 'Gerda Geheimname',
      legs: [{ starter: julius_id, winner: julius_id, visits: [{ p: julius_id, s: 100, d: 3, b: false, c: false, k: [{ m: 3, n: 20 }, { m: 1, n: 20 }, { m: 1, n: 20 }] }] }]
    } });
    gleich(r.status, 200, 'mit einem fertigen Einzel');
    r = await tobi.ruf('PUT', '/api/tournaments/ligaanon1/matches/anon2/live', {
      stand: { p: [tobi_id, 'gastanon2'], starter: tobi_id, start: 501, legs: [{ starter: tobi_id, visits: [{ p: tobi_id, s: 60, d: 3 }], winner: null }], darts: [{ m: 3, n: 20, v: 60 }] }
    });
    gleich(r.status, 200, 'und einem laufenden');
    r = await fremd.ruf('GET', '/api/zuschauer/' + zsAnon);
    {
      const t = r.daten.turnier, roh = JSON.stringify(r.daten);
      ok(t.ohneNamen === true && t.liga.ohneNamen === true, 'der Ticker weiss, dass er ohne Namen zeigt');
      ok(t.namen[julius_id] === 'H1' && t.namen[tobi_id] === 'H2' && t.namen.gastanon1 === 'G1' && t.namen.gastanon2 === 'G2',
        'statt der Namen stehen die Bogen-Kennungen', JSON.stringify(t.namen));
      ok(!/Julius|"Tobi"|Gerda|Geheimname|Otto|Verborgen/.test(roh), 'kein einziger Name im JSON (auch nicht aus dem Ergebnis-Objekt)', roh.slice(0, 400));
      ok(!('gaeste' in t) && !('belegtVon' in t.ergebnisse.anon1), 'weder Gaesteliste noch belegtVon');
      ok(t.ergebnisse.anon1.legs[0].visits[0].s === 100 && t.ergebnisse.anon1.legs[0].visits[0].k.length === 3 && t.live.length === 1 &&
        t.live[0].stand.legs[0].visits[0].s === 60 && t.live[0].stand.darts[0].v === 60, 'Stand, Einzeldarts und laufendes Einzel kommen trotzdem');
    }
    await julius.ruf('POST', '/api/tournaments/ligaanon1/ende');
    /* Ohne den Schalter bleibt alles wie bisher - nur belegtVon & Co. fallen weg. */
    r = await fremd.ruf('GET', '/api/zuschauer/' + zs);
    ok(r.daten.turnier.ohneNamen === false && /^Julius/.test(r.daten.turnier.namen[julius_id]) && r.daten.turnier.namen[tobi_id] === 'Tobi',
      'ohne "Live ohne Namen" stehen die Anzeigenamen wie bisher');

    console.log('\nLiga-Zusagen');
    r = await fremd.ruf('GET', '/api/liga/zusagen');
    gleich(r.status, 401, 'ohne Anmeldung gibt es keine Zusagen');
    r = await julius.ruf('GET', '/api/liga/zusagen');
    gleich(r.status, 200, 'angemeldet schon');
    ok(r.daten.zusagen && Object.keys(r.daten.zusagen).length === 0, 'anfangs ist niemand eingetragen');

    r = await julius.ruf('PUT', '/api/liga/zusagen/st01', { dabei: true });
    gleich(r.status, 200, 'Julius traegt sich fuer den 1. Spieltag ein');
    gleich(r.daten.zusagen.st01.length, 1, 'und steht in der Liste');
    ok(r.daten.zusagen.st01[0].name && !r.daten.zusagen.st01[0].email, 'mit Namen, ohne E-Mail');

    r = await julius.ruf('PUT', '/api/liga/zusagen/st01', { dabei: true });
    gleich(r.daten.zusagen.st01.length, 1, 'doppelt eintragen zaehlt nicht doppelt');

    r = await tobi.ruf('PUT', '/api/liga/zusagen/st01', { dabei: true });
    gleich(r.daten.zusagen.st01.length, 2, 'Tobi kommt dazu');
    r = await tobi.ruf('GET', '/api/liga/zusagen');
    gleich(r.daten.zusagen.st01.length, 2, 'beide sehen dieselbe Liste');

    r = await julius.ruf('PUT', '/api/liga/zusagen/st01', { dabei: false });
    gleich(r.daten.zusagen.st01.length, 1, 'austragen entfernt nur die eigene Zusage');
    gleich(r.daten.zusagen.st01[0].name, 'Tobi', 'Tobi bleibt drin');

    r = await fremd.ruf('PUT', '/api/liga/zusagen/st01', { dabei: true });
    gleich(r.status, 401, 'ohne Anmeldung traegt sich niemand ein');
    r = await julius.ruf('PUT', '/api/liga/zusagen/BOESE!!', { dabei: true });
    ok(r.status === 400 || r.status === 404, 'kaputte Termin-Kennungen werden abgewiesen');

    console.log('\nGast-Konto (eigener Code)');
    {
      const gast = geraet('Gast');
      r = await gast.ruf('POST', '/api/register', { invite: GAST_CODE, email: 'gast@example.de', name: 'Besuch', password: 'turnierabend2026' });
      gleich(r.status, 201, 'mit dem Gast-Code entsteht ein Konto');
      gleich(r.daten.nutzer.gastKonto, true, 'und es ist als Gast-Konto markiert');
      const gastId = r.daten.nutzer.id;
      r = await tobi.ruf('GET', '/api/users');
      {
        const g = r.daten.nutzer.find((n) => n.id === gastId);
        ok(g && g.gastKonto === true, 'alle sehen den Gast in der Liste - mit Gast-Kennzeichen');
        const t = r.daten.nutzer.find((n) => n.name === 'Tobi');
        ok(t && t.gastKonto === false, 'Stammspieler sind keine Gast-Konten');
      }
      r = await gast.ruf('PUT', '/api/liga/zusagen/st02', { dabei: true });
      gleich(r.status, 403, 'zum Spieltag kann sich ein Gast-Konto nicht eintragen');
      r = await gast.ruf('PUT', '/api/liga/zusagen/tr20261013', { status: 'dabei' });
      gleich(r.status, 200, 'zum Training schon');
      ok(r.daten.zusagen.tr20261013.every((z) => z.avatar === undefined && typeof z.name === 'string'),
        'die Zusagen kommen ohne Profilbilder (die hat jedes Geraet aus dem Kader)');
      r = await gast.ruf('POST', '/api/tournaments', { id: 'gastliga1', plan: { start: 501, bestOf: 3, players: [], matches: [], liga: { terminId: 'st02', nr: 2 } }, players: [] });
      gleich(r.status, 403, 'ein echtes Ligaspiel kann ein Gast-Konto nicht anlegen');
      r = await gast.ruf('POST', '/api/games', { id: 'gastliga-archiv', kind: '501', at: Date.now(), players: [gastId], payload: { liga: { terminId: 'st02' }, matches: [] } });
      gleich(r.status, 403, 'auch kein Ligaspiel-Archiv hochladen');
      /* S1: Kasse und Ligatabelle sind Vereinssache. */
      r = await gast.ruf('GET', '/api/kasse');
      gleich(r.status, 403, 'das Kassenbuch sieht ein Gast-Konto nicht (S1)');
      r = await gast.ruf('POST', '/api/kasse', { betrag: 500, text: 'Spende', kategorie: 'Spenden' });
      gleich(r.status, 403, 'und bucht nichts');
      r = await gast.ruf('PUT', '/api/liga/tabelle', { tabelle: null });
      gleich(r.status, 403, 'die Ligatabelle aendert es auch nicht');
      r = await gast.ruf('GET', '/api/liga/zusagen');
      gleich(r.status, 200, 'mitlesen darf es');
      r = await gast.ruf('PUT', '/api/liga/zusagen/tr20261013', { status: 'absage' });

      console.log('\nEinladungs-Links (Gast dauerhaft einladen, neues Vereinsmitglied)');
      r = await fremd.ruf('POST', '/api/einladungen', { art: 'gast' });
      gleich(r.status, 401, 'ohne Anmeldung gibt es keinen Einladungs-Link');
      r = await gast.ruf('POST', '/api/einladungen', { art: 'gast' });
      gleich(r.status, 403, 'ein Gast-Konto kann niemanden einladen');
      r = await julius.ruf('POST', '/api/einladungen', { art: 'gast' });
      gleich(r.status, 201, 'ein Mitglied bekommt einen Link fuer einen Gast');
      const gastToken = r.daten.token;
      ok(/^e_[A-Za-z0-9_-]{8,}$/.test(gastToken || ''), 'das Token sieht aus wie e_...');
      gleich(r.daten.art, 'gast', 'Art: Gast');
      r = await julius.ruf('POST', '/api/einladungen', { art: 'mitglied' });
      gleich(r.status, 201, 'und einen fuer ein neues Vereinsmitglied');
      const mitgliedToken = r.daten.token;
      gleich(r.daten.art, 'mitglied', 'Art: Mitglied');
      r = await fremd.ruf('GET', '/api/einladungen/' + gastToken);
      gleich(r.status, 200, 'der Eingeladene darf ohne Anmeldung nachsehen, was der Link ist');
      ok(typeof r.daten.von === 'string' && r.daten.von.indexOf('Julius') === 0, 'er sieht, wer eingeladen hat');
      gleich(r.daten.art, 'gast', 'und wozu');
      gleich(r.daten.gueltig, true, 'der Link gilt');
      r = await fremd.ruf('GET', '/api/einladungen/e_gibtsnicht123');
      gleich(r.status, 404, 'ein erfundenes Token gibt es nicht');

      const neuerGast = geraet('Neuer Gast');
      r = await neuerGast.ruf('POST', '/api/register', { invite: gastToken, email: 'linkgast@example.de', name: 'Linkgast', password: 'turnierabend2026' });
      gleich(r.status, 201, 'mit dem Gast-Link entsteht ein Konto');
      gleich(r.daten.nutzer.gastKonto, true, 'als Gast-Konto');
      r = await fremd.ruf('GET', '/api/einladungen/' + gastToken);
      gleich(r.daten.gueltig, false, 'danach ist der Link verbraucht');
      const nochEiner = geraet('Noch einer');
      r = await nochEiner.ruf('POST', '/api/register', { invite: gastToken, email: 'zweiter@example.de', name: 'Zweiter', password: 'turnierabend2026' });
      gleich(r.status, 403, 'ein zweites Konto gibt es mit demselben Link nicht');

      const neuesMitglied = geraet('Neues Mitglied');
      r = await neuesMitglied.ruf('POST', '/api/register', { invite: mitgliedToken, email: 'neu@example.de', name: 'Neuling', password: 'turnierabend2026' });
      gleich(r.status, 201, 'mit dem Mitglieds-Link entsteht ein Konto');
      gleich(r.daten.nutzer.gastKonto, false, 'als vollwertiges Mitglied');
      r = await neuesMitglied.ruf('PUT', '/api/liga/zusagen/st02', { dabei: true });
      gleich(r.status, 200, 'das darf sich zum Spieltag eintragen');
      r = await neuesMitglied.ruf('PUT', '/api/liga/zusagen/st02', { dabei: false });

      const falscher = geraet('Falscher');
      r = await falscher.ruf('POST', '/api/register', { invite: 'e_gibtsnicht123', email: 'falsch@example.de', name: 'Falsch', password: 'turnierabend2026' });
      gleich(r.status, 403, 'ein erfundenes Token registriert niemanden');
    }

    console.log('\nBürgerlicher Name');
    r = await julius.ruf('PATCH', '/api/me', { voll: '  Julius Klinzer  ' });
    gleich(r.status, 200, 'der volle Name laesst sich am Profil speichern');
    gleich(r.daten.nutzer.voll, 'Julius Klinzer', 'und kommt geputzt zurueck');
    r = await tobi.ruf('GET', '/api/users');
    {
      const jU = r.daten.nutzer.find((n) => n.id === julius_id);
      gleich(jU && jU.voll, 'Julius Klinzer', 'andere sehen den vollen Namen in der Mannschaftsliste');
    }
    r = await julius.ruf('PATCH', '/api/me', { voll: '' });
    gleich(r.daten.nutzer.voll, null, 'leerer Eintrag loescht den vollen Namen wieder');
    r = await julius.ruf('PATCH', '/api/me', { voll: 'x'.repeat(61) });
    gleich(r.status, 400, 'ueberlange Namen werden abgewiesen');

    console.log('\nVollen Namen eines Kollegen nachtragen (24.11.)');
    r = await fremd.ruf('POST', '/api/konto/voller-name', { id: julius_id, voll: 'Max Fremd' });
    gleich(r.status, 401, 'ohne Anmeldung nicht');
    r = await tobi.rufOhneHeader('POST', '/api/konto/voller-name', { id: julius_id, voll: 'Max Fremd' });
    gleich(r.status, 403, 'ohne App-Header nicht');
    {
      const gastVoll = geraet('GastVoll');
      await gastVoll.ruf('POST', '/api/register', { invite: GAST_CODE, email: 'gastvoll@example.de', name: 'GastVoll', password: 'turnierabend2026' });
      r = await gastVoll.ruf('POST', '/api/konto/voller-name', { id: julius_id, voll: 'Max Fremd' });
      gleich(r.status, 403, 'ein Gast-Konto nicht');
      const gId = (await gastVoll.ruf('GET', '/api/me')).daten.nutzer.id;
      r = await tobi.ruf('POST', '/api/konto/voller-name', { id: gId, voll: 'Gast Voll' });
      gleich(r.status, 404, 'und nicht fuer ein Gast-Konto');
    }
    r = await tobi.ruf('POST', '/api/konto/voller-name', { id: julius_id, voll: 'Julius' });
    gleich(r.status, 400, 'nur ein Vorname reicht nicht');
    r = await tobi.ruf('POST', '/api/konto/voller-name', { id: julius_id, voll: '<b>Julius</b> K' });
    gleich(r.status, 400, 'Markup wird abgewiesen');
    r = await tobi.ruf('POST', '/api/konto/voller-name', { id: 'u_gibtsnicht', voll: 'Max Fremd' });
    gleich(r.status, 404, 'unbekanntes Konto');
    r = await tobi.ruf('POST', '/api/konto/voller-name', { id: julius_id, voll: ' Julius   Klinzer ' });
    gleich(r.status, 200, 'Tobi traegt Julius nach');
    r = await julius.ruf('GET', '/api/me');
    gleich(r.daten.nutzer.voll, 'Julius Klinzer', 'und es steht bei Julius');
    r = await tobi.ruf('POST', '/api/konto/voller-name', { id: julius_id, voll: 'Anders Heisst' });
    gleich(r.status, 409, 'ein vollstaendiger Name wird nie ueberschrieben');
    await julius.ruf('PATCH', '/api/me', { voll: '' });

    console.log('\nLiga-Tabelle');
    r = await fremd.ruf('GET', '/api/liga/tabelle');
    gleich(r.status, 401, 'ohne Anmeldung gibt es keine Tabelle');
    r = await julius.ruf('GET', '/api/liga/tabelle');
    gleich(r.status, 200, 'angemeldet schon');
    gleich(r.daten.tabelle, null, 'anfangs ist noch nichts eingetragen');
    r = await julius.ruf('PUT', '/api/liga/tabelle', {
      tabelle: { zeilen: [{ team: 'Blink 180', spiele: '1', punkte: '4', legs: '4:0' }] }
    });
    gleich(r.status, 200, 'Julius speichert einen Tabellenstand');
    r = await tobi.ruf('GET', '/api/liga/tabelle');
    gleich(r.daten.tabelle && r.daten.tabelle.zeilen[0].punkte, '4', 'Tobi sieht denselben Stand');
    r = await tobi.ruf('PUT', '/api/liga/tabelle', {
      tabelle: { zeilen: [{ team: 'Blink 180', spiele: '2', punkte: '8', legs: '8:0' }] }
    });
    gleich(r.status, 200, 'Tobi ueberschreibt ihn');
    r = await julius.ruf('GET', '/api/liga/tabelle');
    gleich(r.daten.tabelle.zeilen[0].punkte, '8', 'und Julius sieht die neue Fassung');
    r = await julius.ruf('PUT', '/api/liga/tabelle', { tabelle: { blob: 'x'.repeat(30000) } });
    gleich(r.status, 400, 'zu grosse Datenpakete werden abgewiesen');
    r = await fremd.ruf('PUT', '/api/liga/tabelle', { tabelle: {} });
    gleich(r.status, 401, 'ohne Anmeldung speichert niemand');

    console.log('\nTrainings-Zusagen mit Status');
    r = await julius.ruf('PUT', '/api/liga/zusagen/tr20260908', { status: 'unsicher' });
    gleich(r.status, 200, 'Julius meldet sich unsicher zum Training');
    gleich(r.daten.zusagen.tr20260908[0].status, 'unsicher', 'der Status kommt in der Liste an');
    r = await julius.ruf('PUT', '/api/liga/zusagen/tr20260908', { status: 'dabei' });
    gleich(r.daten.zusagen.tr20260908[0].status, 'dabei', 'umentscheiden ueberschreibt den Status');
    r = await tobi.ruf('PUT', '/api/liga/zusagen/tr20260908', { status: 'absage' });
    gleich(r.daten.zusagen.tr20260908.length, 2, 'auch eine Absage ist eine sichtbare Antwort');
    r = await julius.ruf('PUT', '/api/liga/zusagen/tr20260908', { status: 'vielleicht-spaeter' });
    gleich(r.status, 400, 'erfundene Status werden abgewiesen');
    r = await julius.ruf('GET', '/api/liga/zusagen');
    ok(r.daten.zusagen.st01.every((z) => z.status === 'dabei'),
      'alte Spieltag-Zusagen gelten weiter als dabei');

    console.log('\nVereinskasse (Kassenbuch)');
    r = await fremd.ruf('GET', '/api/kasse');
    gleich(r.status, 401, 'ohne Anmeldung bleibt die Kasse zu');
    r = await julius.ruf('GET', '/api/kasse');
    gleich(r.daten.saldo, 0, 'die Kasse beginnt bei null');
    ok(r.daten.kassenwart === false && r.daten.konfig && r.daten.konfig.paypal.indexOf('paypal.com') > 0,
      'Julius ist (noch) kein Kassenwart -- der PayPal-Link ist fuer alle da');
    r = await tobi.ruf('POST', '/api/kasse', { betrag: 1000, text: 'Startgeld Tobi', kategorie: 'Startgelder Turniere', datum: '2026-08-30' });
    gleich(r.status, 200, 'jeder Angemeldete traegt eine Einzahlung ein');
    gleich(r.daten.saldo, 1000, 'sie steht sofort im Kassenbuch');
    const tobisBuchung = r.daten.eintraege[0];
    r = await tobi.ruf('POST', '/api/kasse', { betrag: 5000, text: 'Beitrag Julius', kategorie: 'Mitgliedsbeiträge', datum: '2026-08-30', mitglied: julius_id });
    gleich(r.status, 403, 'den Beitrag eines anderen bucht nur der Kassenwart');
    r = await tobi.ruf('PATCH', '/api/kasse/' + tobisBuchung.id, { betrag: 2000, text: 'Startgeld Tobi', kategorie: 'Startgelder Turniere', datum: '2026-08-30' });
    gleich(r.status, 403, 'aendern darf nur der Kassenwart');
    r = await tobi.ruf('DELETE', '/api/kasse/' + tobisBuchung.id);
    gleich(r.status, 200, 'die eigene Buchung darf jeder wieder loeschen');
    gleich(r.daten.saldo, 0, 'und der Bestand stimmt wieder');
    {
      const direkt = new DatabaseSync(dbDatei);
      direkt.exec("UPDATE users SET kassenwart = 1 WHERE email = 'julius@example.de'");
      direkt.close();
    }
    r = await julius.ruf('GET', '/api/kasse');
    ok(r.daten.kassenwart === true && r.daten.kassenwarte.some((n) => n.indexOf('Julius') === 0), 'als Kassenwart steht Julius im Kopf des Buchs');

    console.log('\nLiga-Daten aktualisieren (nur TCs und Admin, Julius 28.11.)');
    r = await julius.ruf('GET', '/api/me');
    ok(r.daten.nutzer.ligaPflege === false && r.daten.nutzer.admin === false, 'ohne Rolle (kein TC, kein Admin) gibt es den Knopf nicht');
    r = await julius.ruf('POST', '/api/liga/aktualisieren', {});
    gleich(r.status, 403, 'und der Server lehnt den Abruf ab');
    r = await tobi.ruf('GET', '/api/me');
    ok(r.daten.nutzer.ligaPflege === true && r.daten.nutzer.admin === false, 'Tobi hat die Rolle Captain: er darf');
    r = await tobi.rufOhneHeader('POST', '/api/liga/aktualisieren', {});
    gleich(r.status, 403, 'nur aus der App');
    r = await tobi.ruf('POST', '/api/liga/aktualisieren', {});
    ok(r.status === 200 && r.daten.ok === true && !r.daten.eben, 'der TC holt die Daten der Ligaleitung');
    r = await tobi.ruf('POST', '/api/liga/aktualisieren', {});
    ok(r.status === 200 && r.daten.eben === true, 'ein zweiter Druck in derselben Minute ruft die Ligaleitung nicht noch einmal');
    {
      const direkt = new DatabaseSync(dbDatei);
      direkt.exec("UPDATE users SET admin = 1 WHERE email = 'julius@example.de'");
      direkt.close();
    }
    r = await julius.ruf('GET', '/api/me');
    ok(r.daten.nutzer.ligaPflege === true && r.daten.nutzer.admin === true, 'als Admin darf Julius auch');
    r = await julius.ruf('POST', '/api/liga/aktualisieren', {});
    ok(r.status === 200 && r.daten.ok === true, 'und loest den Abruf auch aus');
    r = await julius.ruf('POST', '/api/kasse', { betrag: 5000, text: 'Gründungsbeitrag Tobi', kategorie: 'Mitgliedsbeiträge', datum: '2026-09-01', mitglied: tobi_id });
    gleich(r.status, 200, 'Julius bucht Tobis Gruendungsbeitrag');
    gleich(r.daten.saldo, 5000, 'der Bestand rechnet mit');
    ok(r.daten.mitglieder.find((m) => m.id === tobi_id).gezahlt === 5000 && r.daten.mitglieder.find((m) => m.id === julius_id).gezahlt === 0,
      'Tobi gilt als bezahlt, Julius als offen');
    /* Gast-Konten zahlen keinen Beitrag: sie fehlen in der Liste, und ein
       Beitrag laesst sich fuer sie nicht buchen. */
    ok(r.daten.mitglieder.every((m) => m.name !== 'Besuch'), 'das Gast-Konto steht nicht bei den Mitgliedsbeitraegen');
    {
      const gastEintrag = (await julius.ruf('GET', '/api/users')).daten.nutzer.find((n) => n.name === 'Besuch');
      r = await julius.ruf('POST', '/api/kasse', { betrag: 5000, text: 'Beitrag Besuch', kategorie: 'Mitgliedsbeiträge', datum: '2026-09-01', mitglied: gastEintrag.id });
      gleich(r.status, 400, 'ein Mitgliedsbeitrag fuer ein Gast-Konto wird abgewiesen');
    }
    r = await julius.ruf('POST', '/api/kasse', { betrag: -1250, text: 'Neue Flights', kategorie: 'Ausrüstung/Dartpfeile', datum: '2026-09-02' });
    gleich(r.daten.saldo, 3750, 'eine Ausgabe zieht ab');
    const kasseEintrag = r.daten.eintraege[r.daten.eintraege.length - 1];
    ok(kasseEintrag.betrag === -1250 && kasseEintrag.kategorie === 'Ausrüstung/Dartpfeile' && kasseEintrag.datum === '2026-09-02', 'die Buchung traegt Kategorie und Datum');
    r = await julius.ruf('POST', '/api/kasse', { betrag: -500, text: 'Bier', kategorie: 'Spenden', datum: '2026-09-02' });
    gleich(r.status, 400, 'eine Einnahme-Kategorie passt nicht zu einer Ausgabe');
    r = await julius.ruf('POST', '/api/kasse', { betrag: 0, text: 'nix', kategorie: 'Spenden' });
    gleich(r.status, 400, 'null Euro sind keine Buchung');
    r = await julius.ruf('POST', '/api/kasse', { betrag: 100, kategorie: 'Spenden' });
    gleich(r.status, 400, 'ohne Text keine Buchung');
    r = await julius.ruf('PATCH', '/api/kasse/konfig', { anfangsbestand: 10000, jahr: 2026 });
    gleich(r.status, 200, 'der Kassenwart setzt den Anfangsbestand');
    gleich(r.daten.saldo, 13750, 'der Kassenstand rechnet den Anfangsbestand mit');
    r = await tobi.ruf('PATCH', '/api/kasse/konfig', { anfangsbestand: 0 });
    gleich(r.status, 403, 'sonst niemand');
    r = await julius.ruf('PATCH', '/api/kasse/' + kasseEintrag.id, { betrag: -1500, text: 'Neue Flights (Rechnung)', kategorie: 'Ausrüstung/Dartpfeile', datum: '2026-09-03' });
    gleich(r.status, 200, 'der Kassenwart aendert eine Buchung');
    gleich(r.daten.saldo, 13500, 'der neue Betrag zaehlt');
    ok(r.daten.eintraege.some((e) => e.id === kasseEintrag.id && e.datum === '2026-09-03' && e.text === 'Neue Flights (Rechnung)'), 'Datum und Text sind geaendert');
    r = await tobi.ruf('DELETE', '/api/kasse/' + kasseEintrag.id);
    gleich(r.status, 403, 'fremde Buchungen loescht nur der Kassenwart');
    r = await julius.ruf('DELETE', '/api/kasse/' + kasseEintrag.id);
    gleich(r.status, 200, 'der Kassenwart loescht auch fremde Buchungen');
    gleich(r.daten.saldo, 15000, 'der Bestand stimmt danach wieder');

    console.log('\nRate-Limit');
    let gesperrt = false;
    for (let i = 0; i < 8; i++) {
      const a = await tobi.ruf('POST', '/api/login', { email: 'tobi@example.de', password: 'immerfalsch' });
      if (a.status === 429) {
        gesperrt = true;
        break;
      }
    }
    ok(gesperrt, 'nach mehreren Fehlversuchen wird der Login gesperrt');

    console.log('\nKamera-Relay');
    const RAUM = 'TESTQ2';
    const TOKEN = 'testtoken12345678';
    r = await julius.ruf('POST', '/api/kamera/raum', { code: RAUM, token: TOKEN });
    gleich(r.status, 200, 'das iPad registriert seinen Raum');
    ok(typeof r.daten.seq === 'number', 'die Antwort traegt den Zaehlerstand des Raums');
    r = await julius.ruf('POST', '/api/kamera/raum', { code: RAUM, token: TOKEN });
    gleich(r.status, 200, 'derselbe Raum laesst sich mit dem eigenen Token wiederbeleben');
    r = await tobi.ruf('POST', '/api/kamera/raum', { code: RAUM, token: 'fremdesToken1234' });
    gleich(r.status, 409, 'ein fremdes Geraet bekommt den Code nicht');
    r = await julius.rufOhneHeader('POST', '/api/kamera/raum', { code: RAUM, token: TOKEN });
    gleich(r.status, 403, 'ohne App-Header wird kein Raum angelegt');
    r = await julius.ruf('POST', '/api/kamera/raum', { code: 'klein1', token: TOKEN });
    gleich(r.status, 400, 'Kleinbuchstaben sind kein Raumcode');
    r = await julius.ruf('POST', '/api/kamera/raum/' + RAUM + '/ereignis',
      { von: 'linse', typ: 'dart', daten: { mult: 5, num: 20 } });
    gleich(r.status, 400, 'eine fuenffache 20 gibt es nicht');
    r = await julius.ruf('POST', '/api/kamera/raum/' + RAUM + '/ereignis',
      { von: 'linse', typ: 'dart', daten: { mult: 3, num: 25 } });
    gleich(r.status, 400, 'Triple-Bull gibt es auch nicht');
    r = await julius.ruf('POST', '/api/kamera/raum/' + RAUM + '/ereignis',
      { von: 'linse', typ: 'spielstand', daten: {} });
    gleich(r.status, 400, 'die Linse darf keinen Spielstand melden');
    r = await julius.ruf('POST', '/api/kamera/raum/FEHLTX/ereignis',
      { von: 'linse', typ: 'dart', daten: { mult: 3, num: 20 } });
    gleich(r.status, 404, 'ein unbekannter Raum nimmt nichts an');

    /* SSE: der Tisch lauscht, die Linse meldet eine T20. Gelesen wird ueber
       den rohen Body-Strom -- genau das tut auch der EventSource im Browser. */
    const sseLeser = (antwort) => {
      const leser = antwort.body.getReader();
      const dec = new TextDecoder();
      let puffer = '';
      let leseVorgang = null;
      let zu = false;
      return {
        async bis(muster, ms) {
          const ende = Date.now() + ms;
          while (!puffer.includes(muster) && Date.now() < ende) {
            if (!leseVorgang) leseVorgang = leser.read().catch(() => ({ done: true }));
            const erg = await Promise.race([
              leseVorgang,
              new Promise((res) => setTimeout(() => res(undefined), 200))
            ]);
            if (erg === undefined) continue;   // nur der Wecker: weiter warten
            leseVorgang = null;
            if (erg.done) { zu = true; break; }
            puffer += dec.decode(erg.value, { stream: true });
          }
          return puffer.includes(muster);
        },
        /* Wartet, bis der Server den Strom schliesst. */
        async bisZu(ms) {
          await this.bis('\u0000nie-gesendet\u0000', ms);
          return zu;
        },
        get text() { return puffer; }
      };
    };

    const ac1 = new AbortController();
    const strom1 = await fetch(BASIS + '/api/kamera/raum/' + RAUM + '/strom?rolle=tisch', { signal: ac1.signal });
    gleich(strom1.status, 200, 'der Ereignis-Strom oeffnet');
    const tisch1 = sseLeser(strom1);
    ok(await tisch1.bis(': verbunden', 3000), 'und meldet sich');
    r = await tobi.ruf('POST', '/api/kamera/raum/' + RAUM + '/ereignis',
      { von: 'linse', typ: 'dart', daten: { mult: 3, num: 20, konfidenz: 1 } });
    gleich(r.status, 200, 'die Linse meldet eine T20');
    ok(await tisch1.bis('"typ":"dart"', 3000), 'der Tisch bekommt sie zugestellt');
    ok(tisch1.text.includes('"mult":3') && tisch1.text.includes('"num":20'),
      'mit Multiplikator und Feld');
    ac1.abort();

    /* Neuverbinden nach WLAN-Schluckauf: mit Last-Event-ID kommt Verpasstes
       aus dem Ringpuffer nach. */
    const ac2 = new AbortController();
    const strom2 = await fetch(BASIS + '/api/kamera/raum/' + RAUM + '/strom?rolle=tisch', {
      headers: { 'Last-Event-ID': '0' }, signal: ac2.signal
    });
    const tisch2 = sseLeser(strom2);
    ok(await tisch2.bis('"typ":"dart"', 3000), 'nach dem Neuverbinden kommt der Dart aus dem Puffer');
    ac2.abort();

    /* Mit ?ab= (Wasserzeichen des Clients) bleibt schon Verarbeitetes im
       Puffer - genau der Riegel gegen Doppelbuchung nach einem iPad-Reload. */
    const ac3 = new AbortController();
    const strom3 = await fetch(BASIS + '/api/kamera/raum/' + RAUM + '/strom?rolle=tisch&ab=999', { signal: ac3.signal });
    const tisch3 = sseLeser(strom3);
    ok(await tisch3.bis(': verbunden', 3000), 'der Strom mit Wasserzeichen oeffnet');
    ok(!(await tisch3.bis('"typ":"dart"', 1200)), 'liefert den alten Dart aber nicht noch einmal');
    ac3.abort();

    r = await fetch(BASIS + '/api/kamera/raum/' + RAUM + '/strom');
    gleich(r.status, 400, 'ohne Rolle gibt es keinen Strom');

    console.log('\nOnline-Spiel');
    /* Zwei Freunde an zwei Scheiben: der Spielstand liegt als Ganzes beim
       Server, beide sehen ihn, beide schreiben -- gegen die Version, die
       sie kennen. */
    const stand1 = { id: 'live1', kind: 'quick', p: [julius_id, tobi_id], legs: [], started: false };
    r = await julius.ruf('POST', '/api/live', { id: 'live0', kind: 'quick', state: Object.assign({}, stand1, { id: 'live0' }), players: [julius_id, tobi_id] });
    gleich(r.status, 201, 'ein liegengebliebenes Online-Spiel von Julius');
    r = await julius.ruf('POST', '/api/live', { id: 'live1', kind: 'quick', state: stand1, players: [julius_id, tobi_id] });
    gleich(r.status, 201, 'Julius legt ein Online-Spiel an');
    gleich(r.daten.spiel.seq > 0, true, 'es hat eine Versionsnummer');
    gleich(r.daten.spiel.state.kind, 'quick', 'und den Stand, wie er hingeschickt wurde');
    const liveSeq1 = r.daten.spiel.seq;
    r = await julius.ruf('GET', '/api/live/live0');
    gleich(r.daten.spiel.status, 'zu', 'das liegengebliebene ist damit zu -- ein Mensch, ein Online-Spiel');

    r = await julius.ruf('POST', '/api/live', { id: 'live1', kind: 'quick', state: stand1, players: [julius_id] });
    gleich(r.status, 200, 'ein zweiter Versuch mit derselben Kennung meckert nicht');
    ok(r.daten.schonDa === true, 'sondern sagt, dass es das schon gibt');

    r = await julius.ruf('POST', '/api/live', { id: 'live2', kind: 'quick', state: stand1, players: [] });
    gleich(r.status, 400, 'ohne Mitspieler mit Konto gibt es kein Online-Spiel');
    r = await julius.ruf('POST', '/api/live', { id: 'live3', kind: '501', state: stand1, players: [tobi_id] });
    gleich(r.status, 400, 'ein Turnier geht nicht als Online-Spiel');
    r = await julius.ruf('POST', '/api/live', { id: 'live4', kind: 'quick', state: stand1, players: [tobi_id] });
    gleich(r.status, 400, 'ein Stand mit fremder Kennung wird abgelehnt');

    r = await tobi.ruf('GET', '/api/live');
    gleich(r.daten.spiele.length, 1, 'Tobi sieht das Spiel, ohne dass ihn jemand einladen muss');
    ok(String(r.daten.spiele[0].angelegtVonName).startsWith('Julius'), 'mit dem Namen dessen, der es angelegt hat');
    ok(r.daten.spiele[0].spielerNamen.includes('Tobi'), 'und den Namen der Mitspieler');
    ok(r.daten.spiele[0].state === undefined, 'die Liste kommt ohne Stand -- den holt man beim Mitspielen');
    r = await fremd.ruf('GET', '/api/live');
    gleich(r.status, 401, 'ohne Anmeldung sieht niemand Online-Spiele');
    r = await fremd.ruf('GET', '/api/live/live1');
    gleich(r.status, 401, 'und abrufen geht auch nicht');

    r = await tobi.ruf('GET', '/api/live/live1?since=' + liveSeq1);
    gleich(r.status, 200, 'Tobi fragt nach Neuem seit seiner Version');
    ok(r.daten.spiel.state === undefined, 'und bekommt keinen Stand, wenn es nichts Neues gibt');

    const stand2 = Object.assign({}, stand1, { started: true, legs: [{ visits: [{ p: julius_id, s: 60, d: 3 }] }] });
    r = await tobi.ruf('PUT', '/api/live/live1', { state: stand2, seq: liveSeq1 });
    gleich(r.status, 200, 'Tobi traegt eine Aufnahme ein');
    const liveSeq2 = r.daten.spiel.seq;
    ok(liveSeq2 > liveSeq1, 'die Version steigt');
    gleich(r.daten.spiel.geaendertVonName, 'Tobi', 'und der Server weiss, wer es war');

    r = await julius.ruf('PUT', '/api/live/live1', { state: stand1, seq: liveSeq1 });
    gleich(r.status, 409, 'Julius schreibt gegen die alte Version und wird abgewiesen');
    ok(String(r.daten.fehler).includes('Tobi'), 'mit dem Namen dessen, der schneller war');
    gleich(r.daten.spiel.state.legs[0].visits.length, 1, 'und bekommt den gueltigen Stand gleich mit');

    r = await julius.ruf('GET', '/api/live/live1?since=' + liveSeq1);
    gleich(r.daten.spiel.state.legs[0].visits[0].s, 60, 'beim Nachfragen kommt Tobis Aufnahme an');

    r = await fremd.ruf('PUT', '/api/live/live1', { state: stand2, seq: liveSeq2 });
    gleich(r.status, 401, 'ohne Anmeldung schreibt niemand mit');
    r = await julius.rufOhneHeader('PUT', '/api/live/live1', { state: stand2, seq: liveSeq2 });
    gleich(r.status, 403, 'und ohne App-Kennzeichen geht es auch nicht');

    const stand3 = Object.assign({}, stand2, { done: true, winner: julius_id });
    r = await julius.ruf('POST', '/api/live/live1/ende', { state: stand3 });
    gleich(r.status, 200, 'Julius schliesst das Spiel mit dem Schlussstand');
    gleich(r.daten.spiel.status, 'zu', 'es ist zu');
    gleich(r.daten.spiel.state.done, true, 'und der Schlussstand ist der letzte');
    r = await tobi.ruf('GET', '/api/live');
    gleich(r.daten.spiele.length, 0, 'und steht bei Tobi nicht mehr zum Mitspielen');
    r = await tobi.ruf('GET', '/api/live/live1?since=' + liveSeq2);
    gleich(r.daten.spiel.status, 'zu', 'aber Tobi erfaehrt beim Nachfragen vom Ende');
    ok(!!r.daten.spiel.state, 'samt Schlussstand');
    r = await tobi.ruf('PUT', '/api/live/live1', { state: stand2, seq: r.daten.spiel.seq });
    gleich(r.status, 409, 'in ein geschlossenes Spiel schreibt niemand mehr');

    console.log('\nTestkonten');
    const tester = geraet('Tester');
    r = await tester.ruf('POST', '/api/register', {
      invite: CODE, email: 'tester@example.de', name: 'Test Eins', password: 'nurzumtesten26'
    });
    gleich(r.status, 201, 'ein Testkonto wird wie jedes andere registriert');
    const tester_id = r.daten.nutzer.id;
    /* Die Flags setzt niemand ueber die API -- sie kommen per Migration bzw.
       von Hand in die Datenbank. */
    {
      const direkt = new DatabaseSync(dbDatei);
      direkt.exec("UPDATE users SET test = 1 WHERE email = 'tester@example.de'");
      direkt.exec("UPDATE users SET sieht_test = 1 WHERE email = 'julius@example.de'");
      direkt.close();
    }
    r = await tobi.ruf('GET', '/api/users');
    ok(!r.daten.nutzer.some((n) => n.id === tester_id), 'Tobi sieht das Testkonto nicht im Roster');
    r = await tester.ruf('GET', '/api/users');
    ok(r.daten.nutzer.some((n) => n.id === tester_id), 'das Testkonto sieht sich selbst -- sonst verloere es sein Profil');
    r = await julius.ruf('GET', '/api/users');
    const testEintrag = r.daten.nutzer.find((n) => n.id === tester_id);
    ok(!!testEintrag && testEintrag.test === true, 'Julius sieht es -- als Testkonto markiert');
    ok(r.daten.nutzer.find((n) => n.id === tobi_id).test === false, 'echte Konten tragen die Marke nicht');

    r = await tobi.ruf('GET', '/api/games?since=0');
    const vorTest = r.daten.cursor;
    const testspiel = spielPayload([julius_id, tester_id]);
    testspiel.id = 'testspiel-mit-tester';
    r = await julius.ruf('POST', '/api/games', {
      id: testspiel.id, kind: '501', at: testspiel.at, payload: testspiel,
      players: [{ userId: julius_id }, { userId: tester_id }]
    });
    gleich(r.status, 201, 'Julius traegt ein Spiel mit dem Testkonto ein');
    r = await tobi.ruf('GET', '/api/games?since=' + vorTest);
    ok(!r.daten.spiele.some((s) => s.id === testspiel.id), 'bei Tobi laeuft das Testspiel nie ein');
    r = await julius.ruf('GET', '/api/games?since=' + vorTest);
    ok(r.daten.spiele.some((s) => s.id === testspiel.id), 'bei Julius schon');
    r = await tester.ruf('GET', '/api/games?since=' + vorTest);
    ok(r.daten.spiele.some((s) => s.id === testspiel.id), 'und beim Testkonto selbst');
    r = await julius.ruf('DELETE', '/api/games/' + testspiel.id);
    gleich(r.status, 200, 'und er kann es zurueckziehen');
    r = await tobi.ruf('GET', '/api/games?since=' + vorTest);
    ok(r.daten.spiele.some((s) => s.id === testspiel.id && s.geloescht === true),
      'der Grabstein erreicht trotzdem alle -- frueher verteilte Testspiele verschwinden so');

    /* ================= Haertung (Audit 28.09.2026) ================= */

    console.log('\nProfilbild: nur echte Bilder (S1)');
    const XSS_BILD = 'data:image/png;base64,x")"></span><img src=x onerror=alert(1)>';
    r = await tobi.ruf('PATCH', '/api/me', { avatar: XSS_BILD });
    gleich(r.status, 400, 'ein Bild mit eingeschmuggeltem HTML wird abgewiesen');
    r = await tobi.ruf('PATCH', '/api/me', { avatar: 'data:image/png;base64,iVBORw0KGgo=")' });
    gleich(r.status, 400, 'auch Anfuehrungszeichen und Klammern nach dem Base64 fliegen raus');
    r = await tobi.ruf('PATCH', '/api/me', { avatar: 'data:image/svg+xml;base64,PHN2Zz4=' });
    gleich(r.status, 400, 'SVG (kann Skript enthalten) ist kein erlaubtes Bildformat');
    r = await tobi.ruf('PATCH', '/api/me', { avatar: 'data:image/png;base64,' + 'A'.repeat(400001) });
    gleich(r.status, 400, 'ueberlange Bilder werden abgewiesen');
    r = await tobi.ruf('PATCH', '/api/me', { avatar: 'data:image/webp;base64,UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAfQ//73v/+BiOh/AAA=' });
    gleich(r.status, 200, 'ein echtes kleines WebP geht durch');
    r = await julius.ruf('GET', '/api/users');
    ok(r.daten.nutzer.every((n) => n.avatar === null || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(n.avatar)),
      'im Kader stehen nur saubere Bilder');

    console.log('\nAnmeldung: kleine Pakete, gedeckeltes Rate-Limit (S2)');
    r = await fremd.ruf('POST', '/api/login', { email: 'x'.repeat(5000) + '@example.de', password: 'egal123' });
    gleich(r.status, 400, 'eine riesige E-Mail beim Login wird sofort abgewiesen');
    r = await fremd.ruf('POST', '/api/login', { email: 'a@example.de', password: 'p'.repeat(20000) });
    gleich(r.status, 413, 'ein Login-Paket ueber 16 KB wird abgewiesen');
    r = await fremd.ruf('POST', '/api/register', { invite: CODE, email: 'b@example.de', name: 'Bert', password: 'p'.repeat(20000) });
    gleich(r.status, 413, 'eine Registrierung ueber 16 KB ebenso');
    r = await julius.ruf('POST', '/api/password', { alt: 'x', neu: 'p'.repeat(20000) });
    gleich(r.status, 413, 'und ein Passwortwechsel ueber 16 KB auch');
    {
      const rl = await import('../server/lib/ratelimit.mjs');
      for (let i = 0; i < rl.MAX_EINTRAEGE + 500; i++) rl.zaehle('flut:' + i, 5, 60e3);
      ok(rl.anzahl() <= rl.MAX_EINTRAEGE, 'die Rate-Limit-Tabelle waechst nie ueber ' + rl.MAX_EINTRAEGE + ' Eintraege');
      ok(rl.pruefe('flut:' + (rl.MAX_EINTRAEGE + 499), 1, 60e3) > 0, 'die juengsten Eintraege bleiben dabei erhalten');
    }

    console.log('\nKaputtes Cookie (S-N4)');
    fremd.setzeCookie('darts_session=%E0%A4%A');
    r = await fremd.ruf('GET', '/api/users');
    gleich(r.status, 401, 'ein kaputt kodiertes Cookie ergibt 401 statt 500');
    r = await fremd.ruf('GET', '/api/me');
    ok(r.status === 200 && r.daten.nutzer === null, 'und /api/me sagt schlicht: niemand angemeldet');
    fremd.setzeCookie('');

    console.log('\nPasswort-Hashes: staerker, alte werden still erneuert (S-N3)');
    {
      const pw = await import('../server/lib/password.mjs');
      const h = pw.hashPassword('einhundertachtzig');
      ok(h.startsWith('scrypt$131072$'), 'neue Hashes rechnen mit N = 2^17');
      ok(pw.verifyPassword('einhundertachtzig', h) && !pw.verifyPassword('falsch', h), 'und lassen sich pruefen');
      ok(pw.braucheNeuHash('scrypt$16384$aa$bb') && !pw.braucheNeuHash(h), 'alte Hashes werden als veraltet erkannt');
    }
    const altkonto = geraet('Altkonto');
    r = await altkonto.ruf('POST', '/api/register', { invite: CODE, email: 'alt@example.de', name: 'Alt Konto', password: 'altespasswort26' });
    gleich(r.status, 201, 'ein weiteres Konto fuer die Hash-Pruefung');
    {
      const salz = 'a1b2c3d4e5f6a7b8';
      const alt = 'scrypt$16384$' + salz + '$' + scryptSync('altespasswort26', salz, 64, { N: 16384 }).toString('hex');
      const direkt = new DatabaseSync(dbDatei);
      direkt.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(alt, 'alt@example.de');
      direkt.close();
    }
    r = await altkonto.ruf('POST', '/api/login', { email: 'alt@example.de', password: 'altespasswort26' });
    gleich(r.status, 200, 'mit einem alten Hash klappt der Login weiterhin');
    {
      const direkt = new DatabaseSync(dbDatei);
      const neu = direkt.prepare('SELECT password_hash FROM users WHERE email = ?').get('alt@example.de').password_hash;
      direkt.close();
      ok(neu.startsWith('scrypt$131072$'), 'und danach liegt ein neuer, staerkerer Hash in der Datenbank');
    }
    r = await altkonto.ruf('POST', '/api/logout');
    r = await altkonto.ruf('POST', '/api/login', { email: 'alt@example.de', password: 'altespasswort26' });
    gleich(r.status, 200, 'mit dem neuen Hash geht es genauso');

    console.log('\nGleitende Sessions (S-N2)');
    {
      const token = altkonto.cookie().split('=')[1];
      const bald = new Date(Date.now() + 10 * 864e5).toISOString();
      const direkt = new DatabaseSync(dbDatei);
      direkt.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(bald, token);
      direkt.close();
      r = await altkonto.ruf('GET', '/api/me');
      const gesetzt = r.kopf.getSetCookie ? r.kopf.getSetCookie() : [];
      ok(gesetzt.some((c) => c.startsWith('darts_session=' + token) && c.includes('Max-Age=' + 90 * 86400)),
        'eine Session, die bald ablaeuft, bekommt bei Benutzung ein frisches Cookie');
      const direkt2 = new DatabaseSync(dbDatei);
      const ablauf = direkt2.prepare('SELECT expires_at FROM sessions WHERE token = ?').get(token).expires_at;
      direkt2.close();
      ok(Date.parse(ablauf) > Date.now() + 89 * 864e5, 'und laeuft wieder volle 90 Tage ab jetzt');
      r = await altkonto.ruf('GET', '/api/me');
      const nochmal = r.kopf.getSetCookie ? r.kopf.getSetCookie() : [];
      ok(!nochmal.length, 'gleich danach wird nicht schon wieder geschrieben (hoechstens einmal am Tag)');
      const alt = new Date(Date.now() - 1000).toISOString();
      const direkt3 = new DatabaseSync(dbDatei);
      direkt3.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(alt, token);
      direkt3.close();
      r = await altkonto.ruf('GET', '/api/users');
      gleich(r.status, 401, 'eine abgelaufene Session wird nicht wiederbelebt');
    }

    console.log('\nTurnier: "schon da" nur fuer Mitspieler (S-M1)');
    r = await tester.ruf('POST', '/api/tournaments', { id: 'turnier1', plan, players: [tester_id] });
    gleich(r.status, 403, 'wer nicht mitspielt, bekommt den fremden Turnierstand nicht');
    ok(!r.daten.turnier, 'auch nicht als Beigabe zur Fehlermeldung');

    console.log('\nMindestform der Spielinhalte (S-M2)');
    const spielMit = (id, kind, payload) => julius.ruf('POST', '/api/games', {
      id, kind, at: Date.now(), payload, players: [{ userId: julius_id }, { userId: tobi_id }]
    });
    r = await spielMit('kaputt3', 'tournament', { id: 'kaputt3', lineup: [julius_id, tobi_id], matches: null });
    gleich(r.status, 400, 'ein Turnier mit "matches": null wird abgewiesen');
    r = await spielMit('kaputt4', 'tournament', { lineup: [julius_id, tobi_id], matches: [{ id: 'm1"><img src=x onerror=alert(1)>', p: [julius_id, tobi_id], legs: [] }] });
    gleich(r.status, 400, 'eine Partie-Kennung mit HTML darin wird abgewiesen');
    r = await spielMit('kaputt5', 'cricket', { kind: 'cricket" onmouseover="x', players: [julius_id, tobi_id], throws: [] });
    gleich(r.status, 400, 'eine Spielart mit HTML darin wird abgewiesen');
    r = await spielMit('kaputt6', 'cricket', { kind: 'cricket', players: [julius_id, tobi_id] });
    gleich(r.status, 400, 'Cricket ohne Wurfliste wird abgewiesen');
    r = await spielMit('kaputt7', 'finisher', { kind: 'finisher', players: [julius_id], rounds: 'viele' });
    gleich(r.status, 400, 'Finisher ohne Rundenliste wird abgewiesen');
    r = await spielMit('kaputt8', '501', { players: 'Julius', throws: [] });
    gleich(r.status, 400, 'eine Spielerliste, die keine Liste ist, wird abgewiesen');
    r = await spielMit('kaputt9', 'rtw', { kind: 'rtw', players: [julius_id], throws: [], namen: { '"><b>': 'x' } });
    gleich(r.status, 400, 'fremde Namen mit kaputter Kennung werden abgewiesen');
    r = await spielMit('schnell1', 'tournament', {
      id: 'schnell1', kind: 'quick', at: Date.now(), players: [julius_id, tobi_id], winner: julius_id,
      lineup: [julius_id, tobi_id], settings: { start: 501, bestOf: 1 },
      matches: [{ id: 'schnell1', p: [julius_id, tobi_id], starter: julius_id, legs: [{ visits: [] }], done: true, winner: julius_id }],
      namen: { [julius_id]: 'Julius K.', [tobi_id]: 'Tobi' }
    });
    gleich(r.status, 201, 'ein Schnelles Spiel, wie die App es ablegt, geht durch');
    r = await spielMit('finish1', 'finisher', { id: 'finish1', kind: 'finisher', players: [julius_id], rounds: [], ziel: 60, winner: julius_id });
    gleich(r.status, 201, 'ein Finisher, wie die App ihn ablegt, geht durch');
    r = await spielMit('kaiwen1', 'kaiwen', { id: 'kaiwen1', kind: 'kaiwen', players: [julius_id, tobi_id], winner: null, versuche: [{ zahl: 120, visits: [{ p: julius_id, s: 60, d: 3, b: false, c: false, o: 0 }] }], namen: { [julius_id]: 'Julius', [tobi_id]: 'Tobi' } });
    gleich(r.status, 201, 'ein Kaiwen-Spiel (Versuche) wird angenommen');
    r = await spielMit('kaputtk', 'kaiwen', { kind: 'kaiwen', players: [julius_id, tobi_id] });
    gleich(r.status, 400, 'Kaiwen ohne Versuche wird abgewiesen');
    r = await spielMit('hunter1', 'hunter', { id: 'hunter1', kind: 'hunter', players: [julius_id, tobi_id], winner: julius_id, variante: 'boost', leben: 3, throws: [{ n: 20, m: 3 }], namen: { [julius_id]: 'Julius', [tobi_id]: 'Tobi' } });
    gleich(r.status, 201, 'ein Hunter-Spiel (Wuerfe, Variante, Leben) wird angenommen');
    r = await spielMit('kaputth', 'hunter', { kind: 'hunter', players: [julius_id, tobi_id] });
    gleich(r.status, 400, 'Hunter ohne Wurfliste wird abgewiesen');
    r = await julius.ruf('POST', '/api/tournaments', { id: 'turnier9', plan: { players: [julius_id, tobi_id], matches: null }, players: [tobi_id] });
    gleich(r.status, 400, 'ein Spielplan ohne Partienliste wird abgewiesen');
    r = await julius.ruf('POST', '/api/tournaments', {
      id: 'turnier2', players: [tobi_id],
      plan: { start: 501, bestOf: 1, players: [julius_id, tobi_id], matches: [{ id: 'a1a1', round: 1, p: [julius_id, tobi_id] }], gaeste: {} }
    });
    gleich(r.status, 201, 'ein ordentlicher Spielplan geht durch');
    r = await julius.ruf('PUT', '/api/tournaments/turnier2/matches/a1a1', { result: { id: 'b2b2', p: [julius_id, tobi_id], legs: [] } });
    gleich(r.status, 400, 'ein Ergebnis fuer eine andere Partie wird abgewiesen');
    r = await julius.ruf('PUT', '/api/tournaments/turnier2/matches/a1a1', { result: { id: 'a1a1', p: [julius_id, tobi_id], legs: null } });
    gleich(r.status, 400, 'ein Ergebnis ohne Legs auch');
    r = await julius.ruf('PUT', '/api/tournaments/turnier2/matches/a1a1', { result: { id: 'a1a1', p: [julius_id, tobi_id], legs: [], done: true, winner: julius_id } });
    gleich(r.status, 200, 'ein ordentliches Ergebnis geht durch');
    r = await julius.ruf('POST', '/api/live', { id: 'live6', kind: 'quick', state: { id: 'live6', kind: 'quick', p: [julius_id, '<b>'], legs: [] }, players: [tobi_id] });
    gleich(r.status, 400, 'ein Online-Stand mit kaputter Spieler-Kennung wird abgewiesen');
    r = await julius.ruf('POST', '/api/live', { id: 'live6', kind: 'cricket', state: { id: 'live6', kind: 'cricket', players: [julius_id, tobi_id] }, players: [tobi_id] });
    gleich(r.status, 400, 'ein Cricket-Stand ohne Wurfliste auch');

    console.log('\nTestkonten bleiben ueberall unsichtbar (S-M5)');
    r = await tester.ruf('PUT', '/api/liga/zusagen/st02', { dabei: true });
    gleich(r.status, 200, 'das Testkonto sagt fuer einen Spieltag zu');
    r = await tobi.ruf('GET', '/api/liga/zusagen');
    ok(!(r.daten.zusagen.st02 || []).length, 'Tobi sieht die Zusage des Testkontos nicht');
    r = await julius.ruf('GET', '/api/liga/zusagen');
    ok((r.daten.zusagen.st02 || []).some((z) => z.id === tester_id), 'Julius (darf Testkonten sehen) schon');
    r = await tobi.ruf('GET', '/api/kasse');
    const saldoVorher = r.daten.saldo;
    r = await tester.ruf('POST', '/api/kasse', { betrag: 777, text: 'Testbuchung', kategorie: 'Spenden', datum: '2026-09-10' });
    gleich(r.status, 200, 'das Testkonto bucht etwas in die Kasse');
    r = await tobi.ruf('GET', '/api/kasse');
    ok(!r.daten.eintraege.some((e) => e.text === 'Testbuchung'), 'Tobi sieht die Testbuchung nicht');
    gleich(r.daten.saldo, saldoVorher, 'und sein Kassenstand bleibt unberuehrt');
    r = await julius.ruf('GET', '/api/kasse');
    ok(r.daten.eintraege.some((e) => e.text === 'Testbuchung'), 'Julius sieht sie');
    r = await tester.ruf('POST', '/api/tournaments', {
      id: 'testturnier', players: [tobi_id],
      plan: { players: [tester_id, tobi_id], matches: [{ id: 't1', round: 1, p: [tester_id, tobi_id] }] }
    });
    gleich(r.status, 201, 'das Testkonto legt ein Turnier mit Tobi an');
    r = await tobi.ruf('GET', '/api/tournaments/testturnier');
    gleich(r.daten.turnier.angelegtVonName, null, 'Tobi bekommt den Namen des Testkontos nicht geliefert');

    console.log('\nMengen je Konto (S-M7)');
    const viel = geraet('Vielspieler');
    r = await viel.ruf('POST', '/api/register', { invite: CODE, email: 'viel@example.de', name: 'Vielspieler', password: 'jedentagzweihundert' });
    gleich(r.status, 201, 'ein Konto fuer die Mengenpruefung');
    const viel_id = r.daten.nutzer.id;
    const gross = spielPayload([viel_id, tobi_id]);
    gross.id = 'riesig';
    gross.throws = [{ p: 0, darts: [60, 60, 60], notiz: 'x'.repeat(310 * 1024) }];
    r = await viel.ruf('POST', '/api/games', { id: 'riesig', kind: '501', at: Date.now(), payload: gross, players: [{ userId: viel_id }] });
    gleich(r.status, 413, 'ein Spiel ueber 300 KB wird abgewiesen');
    {
      /* Ein grosser Turnierabend: 45 Partien mit Einzeldarts, rund 400 KB. */
      const visite = { p: viel_id, s: 60, d: 3, b: false, c: false, o: 0, k: [{ m: 1, n: 20 }, { m: 1, n: 20 }, { m: 1, n: 20 }] };
      const partien = [];
      for (let i = 0; i < 45; i++) {
        partien.push({ id: 'gm' + i, p: [viel_id, tobi_id], legs: [0, 1, 2].map(() => ({ visits: Array(30).fill(visite) })), done: true, winner: viel_id });
      }
      const abend = { id: 'grossabend', at: Date.now(), lineup: [viel_id, tobi_id], settings: { start: 501, bestOf: 3 }, matches: partien, winner: viel_id };
      ok(JSON.stringify(abend).length > 300 * 1024, 'der Turnierabend ist tatsaechlich groesser als 300 KB');
      r = await viel.ruf('POST', '/api/games', { id: 'grossabend', kind: 'tournament', at: Date.now(), payload: abend, players: [{ userId: viel_id }, { userId: tobi_id }] });
      gleich(r.status, 201, 'das Archiv eines grossen Turnierabends passt trotzdem (Grenze dort 1 MB)');
    }
    let angenommen = 0;
    let letzter = 0;
    for (let i = 0; i < 201; i++) {
      const p = spielPayload([viel_id, tobi_id]);
      p.id = 'viel' + i;
      const a = await viel.ruf('POST', '/api/games', { id: p.id, kind: '501', at: Date.now(), payload: p, players: [{ userId: viel_id }] });
      if (a.status === 201) angenommen++;
      letzter = a.status;
    }
    gleich(angenommen, 199, 'zusammen mit dem Turnierabend nimmt der Server 200 Spiele an einem Tag an');
    gleich(letzter, 429, 'das 201. nicht mehr');
    r = await viel.ruf('POST', '/api/games', { id: 'viel0', kind: '501', at: Date.now(), payload: spielPayload([viel_id]), players: [{ userId: viel_id }] });
    gleich(r.status, 200, 'eine Wiederholung eines schon angenommenen Spiels meckert trotzdem nicht');
    r = await viel.ruf('POST', '/api/tournaments', { id: 'vielturnier', plan: { matches: [] }, players: [tobi_id] });
    gleich(r.status, 429, 'auch ein Turnier zaehlt in dieselbe Tagesgrenze');
    r = await tobi.ruf('POST', '/api/live', { id: 'vielonline', kind: 'quick', state: { id: 'vielonline', kind: 'quick', p: [tobi_id, viel_id], legs: [] }, players: [viel_id] });
    gleich(r.status, 201, 'Tobi legt ein Online-Spiel mit dem Vielspieler an');
    let liveSeq = r.daten.spiel.seq;
    let liveOk = 0;
    let liveLetzter = 0;
    for (let i = 0; i < 61; i++) {
      const a = await viel.ruf('PUT', '/api/live/vielonline', { state: { id: 'vielonline', kind: 'quick', p: [tobi_id, viel_id], legs: [], n: i }, seq: liveSeq });
      liveLetzter = a.status;
      if (a.status !== 200) break;
      liveOk++;
      liveSeq = a.daten.spiel.seq;
    }
    gleich(liveOk, 60, 'Online-Zuege laufen bis zur (im Test kleinen) Tagesgrenze durch');
    gleich(liveLetzter, 429, 'danach ist fuer heute Schluss');
    r = await tobi.ruf('PUT', '/api/live/vielonline', { state: { id: 'vielonline', kind: 'quick', p: [tobi_id, viel_id], legs: [], notiz: 'x'.repeat(260 * 1024) }, seq: liveSeq });
    gleich(r.status, 413, 'ein Online-Stand ueber 256 KB wird abgewiesen');
    r = await tobi.ruf('POST', '/api/live/vielonline/ende');

    console.log('\nOnline-Spiel: kein stilles Ueberschreiben (O1)');
    const standA = { id: 'live5', kind: 'quick', p: [julius_id, tobi_id], legs: [], started: true };
    r = await julius.ruf('POST', '/api/live', { id: 'live5', kind: 'quick', state: standA, players: [tobi_id] });
    gleich(r.status, 201, 'Julius legt ein neues Online-Spiel an');
    const basis5 = r.daten.spiel.seq;

    /* Live-Strom von Tobi schon jetzt oeffnen: er soll alles mitbekommen. */
    const acT = new AbortController();
    const stromT = await fetch(BASIS + '/api/live/live5/strom', { headers: { Cookie: tobi.cookie() }, signal: acT.signal });
    gleich(stromT.status, 200, 'Tobis Live-Strom oeffnet');
    ok(String(stromT.headers.get('content-type')).startsWith('text/event-stream'), 'als Server-Sent Events');
    const leserT = sseLeser(stromT);
    ok(await leserT.bis('event: stand\ndata: {"seq":' + basis5 + ',"status":"offen"}\n\n', 3000),
      'gleich zu Beginn kommt der aktuelle Stand (seq ' + basis5 + ', offen)');

    /* Julius' PUT kommt langsam an (Mobilfunk): der Koerper tropft. In der
       Zwischenzeit schreibt Tobi gegen dieselbe Version -- und ist fertig. */
    const langsam = langsamerPut('/api/live/live5', julius.cookie(),
      { state: Object.assign({}, standA, { legs: [{ visits: [{ p: julius_id, s: 100, d: 3 }] }] }), seq: basis5 });
    await new Promise((res) => setTimeout(res, 150));
    r = await tobi.ruf('PUT', '/api/live/live5', { state: Object.assign({}, standA, { legs: [{ visits: [{ p: tobi_id, s: 45, d: 3 }] }] }), seq: basis5 });
    gleich(r.status, 200, 'Tobi schreibt gegen die Version ' + basis5 + ' und ist zuerst fertig');
    const seqTobi = r.daten.spiel.seq;
    ok(await leserT.bis('event: stand\ndata: {"seq":' + seqTobi + ',"status":"offen"}\n\n', 3000),
      'der Live-Strom meldet die neue Version sofort');
    const a5 = await langsam.fertig();
    gleich(a5.status, 409, 'Julius\' langsamer PUT gegen dieselbe alte Version bekommt 409 statt still zu ueberschreiben');
    ok(String(a5.daten.fehler).includes('Tobi'), 'mit dem Namen dessen, der schneller war');
    ok(a5.daten.spiel && a5.daten.spiel.seq === seqTobi && a5.daten.spiel.state.legs[0].visits[0].p === tobi_id,
      'und mit Tobis Stand -- dieselbe Form wie beim bisherigen Konflikt');
    r = await tobi.ruf('GET', '/api/live/live5');
    gleich(r.daten.spiel.state.legs[0].visits[0].s, 45, 'auf dem Server steht Tobis Aufnahme, nichts ist verloren');
    gleich(r.daten.spiel.seq, seqTobi, 'und die Version ist genau einmal gestiegen');

    console.log('\nLive-Strom (O9)');
    ok(await leserT.bis(': ping', 2000), 'der Strom schickt regelmaessig ein Lebenszeichen');
    r = await fetch(BASIS + '/api/live/live5/strom');
    gleich(r.status, 401, 'ohne Anmeldung gibt es keinen Strom');
    r = await fetch(BASIS + '/api/live/live5/strom', { headers: { Cookie: tester.cookie() } });
    gleich(r.status, 403, 'wer nicht mitspielt, bekommt keinen Strom');
    r = await fetch(BASIS + '/api/live/gibtsnicht/strom', { headers: { Cookie: tobi.cookie() } });
    gleich(r.status, 404, 'fuer ein unbekanntes Spiel auch nicht');

    /* Obergrenze: 8 Hoerer je Spiel. Der neunte verdraengt den aeltesten. */
    const weitere = [];
    for (let i = 0; i < 8; i++) {
      const ac = new AbortController();
      const st = await fetch(BASIS + '/api/live/live5/strom', { headers: { Cookie: julius.cookie() }, signal: ac.signal });
      weitere.push({ ac, leser: sseLeser(st), status: st.status });
    }
    ok(weitere.every((w) => w.status === 200), 'acht weitere Hoerer duerfen sich verbinden');
    ok(await leserT.bisZu(3000), 'der aelteste (Tobis erster) wird dabei sauber geschlossen');

    const standEnde = Object.assign({}, standA, { done: true, winner: tobi_id, legs: [{ visits: [{ p: tobi_id, s: 45, d: 3 }] }] });
    r = await tobi.ruf('POST', '/api/live/live5/ende', { state: standEnde });
    gleich(r.status, 200, 'Tobi beendet das Spiel mit Schlussstand');
    const seqEnde = r.daten.spiel.seq;
    ok(await weitere[7].leser.bis('event: stand\ndata: {"seq":' + seqEnde + ',"status":"zu"}\n\n', 3000),
      'alle Hoerer erfahren vom Ende (status zu)');
    r = await julius.ruf('POST', '/api/live/live5/ende', { state: Object.assign({}, standA, { done: true, winner: julius_id }) });
    gleich(r.status, 200, 'ein zweites Ende (Julius war langsamer) ist kein Fehler');
    gleich(r.daten.spiel.state.winner, tobi_id, 'ueberschreibt aber Tobis Schlussstand nicht');
    gleich(r.daten.spiel.seq, seqEnde, 'und die Version bleibt stehen');
    for (const w of weitere) w.ac.abort();
    acT.abort();

    /* Ende mit Version: der Schlussstand darf eine juengere Eingabe des
       anderen nicht ueberschreiben (Undo des Checkouts kurz vor "Speichern"). */
    r = await julius.ruf('POST', '/api/live', { id: 'live7', kind: 'quick', state: Object.assign({}, standA, { id: 'live7' }), players: [tobi_id] });
    const basis7 = r.daten.spiel.seq;
    r = await tobi.ruf('PUT', '/api/live/live7', { state: Object.assign({}, standA, { id: 'live7', undo: true }), seq: basis7 });
    gleich(r.status, 200, 'Tobi nimmt etwas zurueck (neue Version)');
    const seq7 = r.daten.spiel.seq;
    r = await julius.ruf('POST', '/api/live/live7/ende', { state: Object.assign({}, standA, { id: 'live7', done: true, winner: julius_id }), seq: basis7 });
    gleich(r.status, 409, 'Julius\' Speichern gegen die alte Version wird abgewiesen');
    ok(r.daten.spiel && r.daten.spiel.seq === seq7 && r.daten.spiel.state.undo === true && r.daten.spiel.status === 'offen',
      'mit Tobis Stand in der gewohnten Konflikt-Form -- das Spiel bleibt offen');
    r = await julius.ruf('POST', '/api/live/live7/ende', { state: Object.assign({}, standA, { id: 'live7', done: true, winner: julius_id }), seq: seq7 });
    gleich(r.status, 200, 'gegen die aktuelle Version klappt das Ende');

    /* Ende nur mit Version, ohne eigenen Stand (der Normalfall: der eigene
       PUT ist laengst durch, der Hash stimmt): die Pruefung gilt trotzdem. */
    r = await julius.ruf('POST', '/api/live', { id: 'live8', kind: 'quick', state: Object.assign({}, standA, { id: 'live8' }), players: [tobi_id] });
    const basis8 = r.daten.spiel.seq;
    r = await tobi.ruf('PUT', '/api/live/live8', { state: Object.assign({}, standA, { id: 'live8', undo: true }), seq: basis8 });
    const seq8 = r.daten.spiel.seq;
    r = await julius.ruf('POST', '/api/live/live8/ende', { seq: basis8 });
    gleich(r.status, 409, 'Ende nur mit alter Version (ohne Stand) wird abgewiesen');
    ok(r.daten.spiel && r.daten.spiel.status === 'offen' && r.daten.spiel.state.undo === true, '... das Spiel bleibt mit Tobis Stand offen');
    r = await julius.ruf('POST', '/api/live/live8/ende', { seq: seq8 });
    gleich(r.status, 200, 'Ende nur mit aktueller Version schliesst mit dem Server-Stand');
    ok(r.daten.spiel.status === 'zu' && r.daten.spiel.state.undo === true, '... und zwar mit Tobis Stand');

    console.log('\nReiter Online: wer ist da, Runden, Anfragen');
    r = await julius.ruf('POST', '/api/online', { wo: 'online' });
    gleich(r.status, 200, 'Herzschlag mit Stand');
    ok(r.daten.leute.some((x) => x.id === julius_id && x.wo === 'online'), 'Julius steht in der Liste, mit Ort');
    r = await tobi.ruf('POST', '/api/online', { wo: 'spiel', art: 'cricket', nurHerz: true });
    ok(r.daten.ok === true && !r.daten.leute, 'nur Herzschlag: knappe Antwort');
    r = await julius.ruf('POST', '/api/online', { wo: 'quatsch' });
    ok(r.daten.leute.some((x) => x.id === tobi_id && x.wo === 'spiel' && x.art === 'cricket'), 'Julius sieht Tobi im Cricket');
    ok(r.daten.leute.some((x) => x.id === julius_id && x.wo === 'setup'), 'unbekannter Ort wird setup');
    ok(r.daten.spiele.every((g) => !('state' in g)), 'laufende Online-Spiele ohne den ganzen Stand');
    r = await tobi.ruf('POST', '/api/live', { id: 'livek', kind: 'quick', state: { id: 'livek', kind: 'quick', p: [julius_id, tobi_id], legs: [] }, players: [julius_id, tobi_id], kurz: 'Tobi 456 <b>· Julius 501' });
    r = await julius.ruf('POST', '/api/online', {});
    gleich((r.daten.spiele.find((g) => g.id === 'livek') || {}).kurz, 'Tobi 456 b· Julius 501', 'die Kurzzeile zum Stand kommt bereinigt an');
    r = await julius.rufOhneHeader('POST', '/api/online/runde', { id: 'runde1', kind: 'cricket' });
    gleich(r.status, 403, 'Runde nur aus der App (CSRF)');
    r = await julius.ruf('POST', '/api/online/runde', { id: 'runde1', kind: 'vergleich' });
    gleich(r.status, 400, 'nur Spielarten, die online gehen (seit 29.11. alle ausser Dartvergleich)');
    r = await julius.ruf('POST', '/api/online/runde', { id: 'runde1', kind: 'cricket', einst: 'mit Punkten' });
    gleich(r.status, 201, 'Julius macht eine Runde auf und wartet');
    r = await tobi.ruf('POST', '/api/online', {});
    let runde = r.daten.lobbys.find((l) => l.id === 'runde1');
    ok(runde && runde.von === julius_id && runde.meine === null && runde.anfragen.length === 0, 'Tobi sieht die Runde, ohne fremde Anfragen', JSON.stringify(runde));
    r = await julius.ruf('POST', '/api/online/runde/runde1/anfrage', {});
    gleich(r.status, 400, 'die eigene Runde kann man nicht anfragen');
    r = await tobi.ruf('POST', '/api/online/runde/runde1/anfrage', {});
    gleich((r.daten.lobbys.find((l) => l.id === 'runde1') || {}).meine, 'offen', 'Tobi fragt an');
    r = await tobi.ruf('POST', '/api/online/runde/runde1', { user: tobi_id, ja: true });
    gleich(r.status, 403, 'Tobi kann sich nicht selbst zulassen');
    r = await julius.ruf('POST', '/api/online', {});
    runde = r.daten.lobbys.find((l) => l.id === 'runde1');
    ok(runde.anfragen.length === 1 && runde.anfragen[0].id === tobi_id, 'Julius sieht Tobis Anfrage');
    r = await julius.ruf('POST', '/api/online/runde/runde1', { user: tobi_id, ja: true });
    runde = r.daten.lobbys.find((l) => l.id === 'runde1');
    ok(runde.mit.length === 1 && runde.mit[0].id === tobi_id && runde.anfragen.length === 0, 'zugelassen: Tobi spielt mit');
    r = await julius.ruf('POST', '/api/online/runde/runde1', { start: 'livek' });
    gleich(r.status, 400, 'starten nur mit einem eigenen Online-Spiel');
    const standR = { id: 'runde1live', kind: 'cricket', players: [julius_id, tobi_id], throws: [] };
    r = await julius.ruf('POST', '/api/live', { id: 'runde1live', kind: 'cricket', state: standR, players: [julius_id, tobi_id], kurz: 'Julius 0 · Tobi 0' });
    gleich(r.status, 201, 'Julius legt das Cricket an');
    r = await julius.ruf('POST', '/api/online/runde/runde1', { start: 'runde1live' });
    ok(r.status === 200 && !r.daten.lobbys.some((l) => l.id === 'runde1'), 'gestartet: die Runde wartet nicht mehr');
    r = await tobi.ruf('POST', '/api/online', {});
    ok(r.daten.gestartet.some((g) => g.id === 'runde1' && g.live === 'runde1live'), 'Tobi erfaehrt, dass es losgeht');
    r = await tobi.ruf('POST', '/api/online/runde/runde1/anfrage', {});
    gleich(r.status, 409, 'eine gestartete Runde nimmt keine Anfragen mehr');
    /* Ablehnung bleibt, Start nur mit passendem Spiel, Schliessen, Turnier-Runde. */
    r = await julius.ruf('POST', '/api/online/runde', { id: 'runde2', kind: 'rtw' });
    r = await tobi.ruf('POST', '/api/online/runde/runde2/anfrage', {});
    r = await julius.ruf('POST', '/api/online/runde/runde2', { user: tobi_id, ja: false });
    r = await tobi.ruf('POST', '/api/online/runde/runde2/anfrage', { zurueck: true });
    r = await tobi.ruf('POST', '/api/online/runde/runde2/anfrage', {});
    gleich((r.daten.lobbys.find((l) => l.id === 'runde2') || {}).meine, 'nein', 'abgelehnt bleibt abgelehnt, auch nach Zuruecknehmen und neu Anfragen');
    r = await julius.ruf('POST', '/api/online/runde/runde2', { start: 'runde1live' });
    gleich(r.status, 400, 'starten nur mit einem Spiel derselben Spielart');
    r = await julius.ruf('POST', '/api/online/runde/runde2', { zu: true });
    ok(r.status === 200 && !r.daten.lobbys.some((l) => l.id === 'runde2'), 'geschlossen ist die Runde weg');
    r = await julius.ruf('POST', '/api/online/runde', { id: 'runde3', kind: '501', einst: '501 · 1 Leg' });
    gleich(r.status, 201, 'auch das X01 Turnier geht als Runde');
    r = await julius.ruf('POST', '/api/online/runde/runde3', { start: 'livek' });
    gleich(r.status, 400, 'das Turnier startet nur mit einem eigenen geteilten Turnier');

    console.log('\nStatische Dateien');
    let res = await fetch(BASIS + '/');
    gleich(res.status, 200, 'die Wurzel wird ausgeliefert');
    ok((await res.text()).includes('id="termine-liste"'), 'und zwar die oeffentliche Webseite');
    res = await fetch(BASIS + '/index.html');
    ok(res.status === 200 && (await res.text()).includes('id="screen-setup"'), 'die App liegt unter /index.html');
    res = await fetch(BASIS + '/js/app.js');
    gleich(res.status, 200, 'das Skript wird ausgeliefert');
    res = await fetch(BASIS + '/js/liga-sdm.js');
    {
      const t = await res.text();
      ok(res.status === 200 && t.includes('MARKE-LIGA-SERVER') && t.includes("stand: '2099-01-01'"), 'die Ergebnisse der Ligaleitung kommen aus dem Datenordner, wenn die Fassung dort juenger ist');
      ok((res.headers.get('content-type') || '').startsWith('text/javascript'), '... als JavaScript');
    }
    res = await fetch(BASIS + '/js/liga-sdm.js?t=123');
    ok(res.status === 200 && (await res.text()).includes('MARKE-LIGA-SERVER'), '... auch mit Zeitstempel (Nachladen der App)');
    res = await fetch(BASIS + '/server/main.mjs');
    ok(res.status === 404, 'der Server-Code wird NICHT ausgeliefert');
    res = await fetch(BASIS + '/../package.json');
    ok(res.status === 404 || res.status === 400, 'Ausbruch aus dem Verzeichnis geht nicht');
    res = await fetch(BASIS + '/%');
    gleich(res.status, 404, 'kaputtes %-Encoding gibt 404');
    res = await fetch(BASIS + '/api/ping');
    gleich(res.status, 200, 'und der Server lebt danach noch');
    res = await fetch(BASIS + '/index.html/');
    gleich(res.status, 404, 'ein Schraegstrich am Ende ist keine Seite');

    console.log('\nSicherheits-Header (S-M3)');
    res = await fetch(BASIS + '/');
    {
      const csp = String(res.headers.get('content-security-policy'));
      ok(/script-src 'self';/.test(csp), 'die App-Seite erlaubt nur eigene Skripte, keine Inline-Skripte');
      ok(/worker-src 'self';/.test(csp), 'und einen eigenen Web Worker (Checkout-Engine)');
      ok(csp.includes("frame-ancestors 'none'") && csp.includes("default-src 'self'"), 'und laesst sich nicht in fremde Seiten einbetten');
      gleich(res.headers.get('x-frame-options'), 'DENY', 'X-Frame-Options steht auf DENY');
      gleich(res.headers.get('x-content-type-options'), 'nosniff', 'X-Content-Type-Options steht auf nosniff');
      gleich(res.headers.get('referrer-policy'), 'same-origin', 'Referrer-Policy steht auf same-origin');
    }
    res = await fetch(BASIS + '/api/ping');
    ok(String(res.headers.get('content-security-policy')).includes("default-src 'self'"), 'auch API-Antworten tragen die Header');
    res = await fetch(BASIS + '/dart-turnier.html');
    if (res.status === 200) {
      ok(/script-src 'self' 'unsafe-inline'/.test(String(res.headers.get('content-security-policy'))),
        'das Einzeldatei-Buendel darf sein eingebettetes Skript ausfuehren');
      ok(/worker-src blob:/.test(String(res.headers.get('content-security-policy'))),
        'und seinen Worker aus dem eingebetteten Quelltext starten');
    }
    for (const seite of ['/index.html', '/']) {
      const html = await (await fetch(BASIS + seite)).text();
      ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(html.replace(/<!--[\s\S]*?-->/g, '')), seite + ' enthaelt kein Inline-Skript, das die CSP blockieren wuerde');
      ok(!/\son[a-z]+\s*=/i.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'und keine Inline-Event-Handler');
    }

    console.log('\nKonto selbst loeschen (Art. 17, DRT-071)');
    {
      const lena = geraet('Lena');
      r = await lena.ruf('POST', '/api/register', { invite: CODE, email: 'lena@example.de', name: 'Lena', password: 'lenaswurf2026' });
      gleich(r.status, 201, 'Lena registriert sich');
      const lenaId = r.daten.nutzer.id;
      const allein = { ...spielPayload([lenaId]), id: 'lenaallein' };
      r = await lena.ruf('POST', '/api/games', { id: allein.id, kind: '501', at: allein.at, payload: allein, players: [{ userId: lenaId }] });
      gleich(r.status, 201, 'Lena traegt ein Solo-Spiel ein');
      const mit = { ...spielPayload([lenaId, tobi_id]), id: 'lenamittobi', namen: { [lenaId]: 'Lena Echtname', [tobi_id]: 'Tobi' } };
      r = await lena.ruf('POST', '/api/games', { id: mit.id, kind: '501', at: mit.at, payload: mit, players: [{ userId: lenaId }, { userId: tobi_id }] });
      gleich(r.status, 201, '... und eins mit Tobi');
      const vonTobi = { ...spielPayload([lenaId]), id: 'tobischreibtlena' };
      r = await tobi.ruf('POST', '/api/games', { id: vonTobi.id, kind: '501', at: vonTobi.at, payload: vonTobi, players: [{ userId: lenaId }, { guestName: 'Gast Gerd' }] });
      gleich(r.status, 201, 'Tobi schreibt Lena gegen einen Gast mit');
      r = await lena.ruf('PUT', '/api/liga/zusagen/tr20261013', { status: 'dabei' });
      gleich(r.status, 200, '... und sagt zum Training zu');

      r = await lena.ruf('POST', '/api/konto/loeschen', { password: 'falsch-falsch' });
      gleich(r.status, 403, 'ohne richtiges Passwort wird nichts geloescht');
      r = await lena.rufOhneHeader('POST', '/api/konto/loeschen', { password: 'lenaswurf2026' });
      gleich(r.status, 403, 'von fremder Seite (ohne App-Header) auch nicht');
      r = await lena.ruf('POST', '/api/konto/loeschen', { password: 'lenaswurf2026' });
      gleich(r.status, 200, 'mit Passwort loescht Lena ihr Konto');
      r = await lena.ruf('GET', '/api/me');
      gleich(r.daten.nutzer, null, 'danach ist sie abgemeldet');
      r = await lena.ruf('POST', '/api/login', { email: 'lena@example.de', password: 'lenaswurf2026' });
      gleich(r.status, 401, 'und kann sich nicht mehr anmelden');

      const pdb = new DatabaseSync(dbDatei);
      const zeile = pdb.prepare('SELECT * FROM users WHERE id = ?').get(lenaId);
      ok(zeile && zeile.email.indexOf('lena') < 0 && zeile.display_name === 'Ehemaliges Mitglied' && !zeile.real_name && !zeile.avatar && zeile.password_hash === '!',
        'Stammdaten sind leer, nur die Kennung bleibt fuer das gemeinsame Spiel');
      gleich(pdb.prepare('SELECT COUNT(*) c FROM liga_zusagen WHERE user_id = ?').get(lenaId).c, 0, 'ihre Zusagen sind weg');
      gleich(pdb.prepare('SELECT COUNT(*) c FROM sessions WHERE user_id = ?').get(lenaId).c, 0, 'ihre Sitzungen sind weg');
      ok(!!pdb.prepare('SELECT deleted_at FROM games WHERE id = ?').get('lenaallein').deleted_at, 'das Solo-Spiel bekommt einen Grabstein');
      ok(!pdb.prepare('SELECT deleted_at FROM games WHERE id = ?').get('lenamittobi').deleted_at, 'das Spiel mit Tobi bleibt');
      ok(!pdb.prepare('SELECT payload FROM games WHERE id = ?').get('lenamittobi').payload.includes('Lena Echtname'), '... aber ohne ihren Namen im Spielinhalt');
      ok(!pdb.prepare('SELECT deleted_at FROM games WHERE id = ?').get('tobischreibtlena').deleted_at, 'was Tobi eingetragen hat, bleibt Tobis');
      pdb.close();

      r = await tobi.ruf('GET', '/api/users');
      ok(!r.daten.nutzer.some((n) => n.id === lenaId), 'Lena steht nicht mehr im Kader');
      ok(Array.isArray(r.daten.ehemalige) && r.daten.ehemalige.includes(lenaId), 'die Geraete erfahren, dass die Kennung geloescht ist');
      const pdbS = new DatabaseSync(dbDatei);
      const seqMit = pdbS.prepare('SELECT seq FROM games WHERE id = ?').get('lenamittobi').seq;
      pdbS.close();
      r = await tobi.ruf('GET', '/api/games?since=' + (seqMit - 1));
      {
        const g = (r.daten.spiele || []).find((x) => x.id === 'lenamittobi');
        ok(g && g.eingetragenVonName === 'Ehemaliges Mitglied', 'beim gemeinsamen Spiel steht „Ehemaliges Mitglied“ als Eintragende');
      }

      const nach = { ...spielPayload([tobi_id, lenaId]), id: 'offlinenachher', namen: { [lenaId]: 'Lena Echtname' } };
      r = await tobi.ruf('POST', '/api/games', { id: nach.id, kind: '501', at: nach.at, payload: nach, players: [{ userId: tobi_id }, { userId: lenaId }] });
      gleich(r.status, 201, 'ein offline gespieltes Spiel mit Lena laesst sich nach ihrer Loeschung noch hochladen');
      {
        const pdb3 = new DatabaseSync(dbDatei);
        ok(!pdb3.prepare('SELECT payload FROM games WHERE id = ?').get('offlinenachher').payload.includes('Lena Echtname'), '... ohne ihren Namen');
        pdb3.close();
      }
      r = await tobi.ruf('POST', '/api/games', { id: 'kenntkeiner', kind: '501', at: Date.now(), payload: { ...spielPayload([tobi_id, 'u_gibtsnicht']), id: 'kenntkeiner' }, players: [{ userId: tobi_id }, { userId: 'u_gibtsnicht' }] });
      gleich(r.status, 201, 'eine ganz verschwundene Kennung wird zum Gast „Ehemaliges Mitglied“');

      const leer = geraet('Leer');
      r = await leer.ruf('POST', '/api/register', { invite: CODE, email: 'leer@example.de', name: 'Leer', password: 'leerlauf2026' });
      const leerId = r.daten.nutzer.id;
      r = await leer.ruf('POST', '/api/konto/loeschen', { password: 'leerlauf2026' });
      gleich(r.status, 200, 'ein Konto ohne Spiele ...');
      const pdb2 = new DatabaseSync(dbDatei);
      ok(!pdb2.prepare('SELECT 1 FROM users WHERE id = ?').get(leerId), '... verschwindet ganz');
      pdb2.close();
      r = await leer.ruf('POST', '/api/register', { invite: CODE, email: 'leer@example.de', name: 'Leer', password: 'leerlauf2026' });
      gleich(r.status, 201, 'die Adresse ist danach wieder frei');
    }

    console.log('\nCaptain-Adressen nicht fuer Gast-Konten (DRT-071)');
    {
      const besuch = geraet('Besuch2');
      r = await besuch.ruf('POST', '/api/register', { invite: GAST_CODE, email: 'besuch2@example.de', name: 'Besuch2', password: 'turnierabend2026' });
      gleich(r.status, 201, 'zweites Gast-Konto');
      r = await julius.ruf('PUT', '/api/liga/empfaenger', { fest: ['captain@example.de'], gegner: { 'Team X': 'x@example.de' } });
      gleich(r.status, 200, 'Julius hinterlegt Empfaenger');
      r = await besuch.ruf('GET', '/api/liga/empfaenger');
      gleich(r.status, 200, 'der Gast darf die Liste abrufen');
      ok(!JSON.stringify(r.daten).includes('captain@example.de') && !JSON.stringify(r.daten).includes('x@example.de'), '... sieht aber keine Adressen');
      r = await julius.ruf('GET', '/api/liga/empfaenger');
      ok(JSON.stringify(r.daten).includes('captain@example.de'), 'Mitglieder sehen sie weiter');
      await julius.ruf('PATCH', '/api/me', { voll: 'Julius Echtname' });
      r = await besuch.ruf('GET', '/api/users');
      ok(!JSON.stringify(r.daten).includes('Julius Echtname'), 'Gast-Konten sehen keine buergerlichen Namen');
      r = await tobi.ruf('GET', '/api/users');
      ok(JSON.stringify(r.daten).includes('Julius Echtname'), 'Mitglieder schon');
      let letzter = 0;
      for (let i = 0; i < 6; i++) letzter = (await besuch.ruf('POST', '/api/password', { alt: 'falsch' + i, neu: 'neuespasswort1' })).status;
      gleich(letzter, 429, 'angemeldet Passwort raten: nach 5 Fehlversuchen ist Schluss');
      const { netzVon } = await import('../server/lib/http.mjs');
      gleich(netzVon('2a01:4f8:1c18:c092::1'), '2a01:4f8:1c18:c092::/64', 'IPv6 zaehlt als /64-Netz');
      gleich(netzVon('2a01:4f8:1c18:c092:ffff:1:2:3'), '2a01:4f8:1c18:c092::/64', '... auch voll ausgeschrieben');
      gleich(netzVon('1.2.3.4'), '1.2.3.4', 'IPv4 bleibt');
    }

    console.log('\nZuschauer-Link verfaellt (DRT-008)');
    {
      const pdb = new DatabaseSync(dbDatei);
      const t = pdb.prepare('SELECT id, zuschauer FROM tournaments WHERE zuschauer IS NOT NULL LIMIT 1').get();
      if (t) {
        let rz = await fetch(BASIS + '/api/zuschauer/' + t.zuschauer);
        const vorher = rz.status;
        pdb.prepare("UPDATE tournaments SET status = 'beendet', ended_at = ?, created_at = ? WHERE id = ?")
          .run(new Date(Date.now() - 31 * 864e5).toISOString(), new Date(Date.now() - 32 * 864e5).toISOString(), t.id);
        rz = await fetch(BASIS + '/api/zuschauer/' + t.zuschauer);
        ok(vorher === 200 && rz.status === 404, 'nach 30 Tagen ist der Ticker weg (vorher ' + vorher + ', nachher ' + rz.status + ')');
      } else {
        ok(false, 'kein Turnier mit Zuschauer-Schluessel im Test gefunden');
      }
      pdb.close();
    }

    console.log('\nKamera-Relay nur mit Schalter (S-N1)');
    {
      const PORT2 = PORT + 50;
      const basis2 = 'http://127.0.0.1:' + PORT2;
      const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-test2-'));
      const proc2 = spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], {
        env: { ...process.env, PORT: String(PORT2), HOST: '127.0.0.1', DARTS_DB: path.join(tmp2, 't.db'),
          DARTS_INVITE_HASH: hashPassword(CODE), DARTS_KAMERA: '', NODE_ENV: 'test',
          /* Online-Spiele ohne Mitspieler: "online" gilt hier 1,5 s, geschlossen wird nach 1,5 s ohne jemanden. */
          DARTS_ONLINE_MS: '1500', DARTS_LIVE_LEER_MS: '1500',
          /* Mails in eine Datei statt zu Brevo - so laesst sich der Passwort-Link auslesen. */
          DARTS_MAIL_AUSGABE: path.join(tmp2, 'mails.jsonl'), DARTS_APP_URL: 'https://darts.test' },
        stdio: ['ignore', 'ignore', 'ignore']
      });
      try {
        await warteAufServer(proc2, basis2);
        const a = await fetch(basis2 + '/api/kamera/raum', {
          method: 'POST', headers: { 'X-Darts-App': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: 'TESTQ2', token: 'testtoken12345678' })
        });
        gleich(a.status, 404, 'ohne DARTS_KAMERA=1 gibt es keinen Kamera-Raum');
        const b = await fetch(basis2 + '/api/kamera/raum/TESTQ2/strom?rolle=tisch');
        gleich(b.status, 404, 'und keinen Kamera-Strom');

        console.log('\nOnline-Spiel nur, solange ein Mitspieler online ist');
        {
          const konto = async (name) => {
            const a = await fetch(basis2 + '/api/register', { method: 'POST', headers: { 'X-Darts-App': '1', 'Content-Type': 'application/json' },
              body: JSON.stringify({ invite: CODE, name, email: name.toLowerCase() + '@example.de', password: 'einlangespasswort2026', hue: 20 }) });
            const d = await a.json();
            const keks = a.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
            const ruf = async (methode, pfad, body) => {
              const x = await fetch(basis2 + pfad, { method: methode, headers: { 'X-Darts-App': '1', 'Content-Type': 'application/json', Cookie: keks }, body: body ? JSON.stringify(body) : undefined });
              return { status: x.status, daten: await x.json().catch(() => null) };
            };
            return { id: d.nutzer && d.nutzer.id, ruf, status: a.status };
          };
          const anna = await konto('Anna'), bea = await konto('Bea'), cem = await konto('Cem'), dora = await konto('Dora');
          ok(anna.id && bea.id && cem.id && dora.id, 'vier Konten angelegt', [anna.status, bea.status, cem.status, dora.status].join('/'));
          let o = await anna.ruf('POST', '/api/live', { id: 'leer1', kind: 'cricket', state: { id: 'leer1', kind: 'cricket', players: [anna.id, dora.id], throws: [] }, players: [anna.id, dora.id], kurz: 'Anna 0 · Dora 0' });
          gleich(o.status, 201, 'Anna legt ein Online-Spiel mit Dora an', JSON.stringify(o.daten).slice(0, 160));
          o = await bea.ruf('POST', '/api/live', { id: 'bleibt1', kind: 'cricket', state: { id: 'bleibt1', kind: 'cricket', players: [bea.id, cem.id], throws: [] }, players: [bea.id, cem.id], kurz: 'Bea 0 · Cem 0' });
          gleich(o.status, 201, 'Bea legt eines mit Cem an');
          o = await bea.ruf('POST', '/api/online', { wo: 'spiel', art: 'cricket' });
          ok(o.daten.spiele.some((g) => g.id === 'leer1') && o.daten.spiele.some((g) => g.id === 'bleibt1'), 'frisch angelegt stehen beide unter "Läuft gerade"');
          /* Anna ist weg (kein Herzschlag), Bea bleibt online. */
          for (let i = 0; i < 4; i++) { await new Promise((r3) => setTimeout(r3, 600)); o = await bea.ruf('POST', '/api/online', { wo: 'spiel', art: 'cricket' }); }
          ok(!o.daten.spiele.some((g) => g.id === 'leer1'), 'Anna und Dora offline: ihr Spiel steht nicht mehr unter "Läuft gerade"');
          ok(o.daten.spiele.some((g) => g.id === 'bleibt1'), 'Beas Spiel bleibt, solange sie online ist (Cem ist es nicht)');
          for (let i = 0; i < 5; i++) { await new Promise((r3) => setTimeout(r3, 600)); o = await bea.ruf('POST', '/api/online', { wo: 'spiel', art: 'cricket' }); }
          o = await anna.ruf('GET', '/api/live/leer1');
          ok(o.status === 200 && o.daten.spiel.status === 'zu', 'nach der Frist ohne Mitspieler ist es geschlossen', JSON.stringify(o.daten).slice(0, 120));
          o = await bea.ruf('GET', '/api/live/bleibt1');
          ok(o.status === 200 && o.daten.spiel.status === 'offen', 'Beas Spiel ist weiter offen');
        }

        console.log('\nPasswort vergessen: Link per Mail');
        {
          const h2 = { 'X-Darts-App': '1', 'Content-Type': 'application/json' };
          const post2 = (pfad, body) => fetch(basis2 + pfad, { method: 'POST', headers: h2, body: JSON.stringify(body) });
          const mailsDatei = path.join(tmp2, 'mails.jsonl');
          const mails = () => fs.existsSync(mailsDatei) ? fs.readFileSync(mailsDatei, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)) : [];
          let r2 = await post2('/api/register', { invite: CODE, name: 'Michi', email: 'michi@example.de', password: 'altespasswort2026', hue: 10 });
          gleich(r2.status, 201, 'Michi hat ein Konto');
          r2 = await post2('/api/passwort-vergessen', { email: 'keine-adresse' });
          gleich(r2.status, 400, 'ohne brauchbare Adresse gibt es nichts');
          r2 = await post2('/api/passwort-vergessen', { email: 'niemand@example.de' });
          gleich(r2.status, 200, 'unbekannte Adresse: dieselbe Antwort wie sonst');
          gleich(mails().length, 0, '... aber keine Mail');
          r2 = await post2('/api/passwort-vergessen', { email: 'Michi@Example.de ' });
          gleich(r2.status, 200, 'bekannte Adresse (Gross-/Kleinschreibung und Leerzeichen egal): Antwort gleich');
          await new Promise((r3) => setTimeout(r3, 300));
          let m2 = mails();
          gleich(m2.length, 1, 'genau eine Mail ist raus');
          ok(m2[0].an[0] === 'michi@example.de' && /Neues Passwort/.test(m2[0].betreff) && m2[0].von.indexOf('dart@') >= 0, 'an Michi, Betreff "Neues Passwort", vom App-Absender', JSON.stringify(m2[0]).slice(0, 200));
          const link = /https:\/\/darts\.test\/index\.html\?passwort=([A-Za-z0-9_%-]+)/.exec(m2[0].text);
          ok(!!link && m2[0].knopf && m2[0].knopf.url === link[0], 'die Mail enthaelt den Link zur App mit dem Token, auch als Knopf', m2[0].text);
          const token = decodeURIComponent(link[1]);
          r2 = await fetch(basis2 + '/api/passwort-neu/' + encodeURIComponent(token), { headers: h2 });
          let d2 = await r2.json();
          ok(r2.status === 200 && d2.gueltig === true && d2.name === 'Michi', 'der Link ist gueltig und nennt den Namen', JSON.stringify(d2));
          r2 = await fetch(basis2 + '/api/passwort-neu/p_gibtsnichtgibtsnichtgibtsnicht', { headers: h2 });
          d2 = await r2.json();
          ok(r2.status === 200 && d2.gueltig === false, 'ein fremder Token ist ungueltig, ohne Fehlercode');
          r2 = await post2('/api/passwort-neu', { token, passwort: 'kurz' });
          gleich(r2.status, 400, 'zu kurzes Passwort wird abgewiesen');
          r2 = await post2('/api/passwort-neu', { token: 'p_gibtsnichtgibtsnichtgibtsnicht', passwort: 'neuespasswort2026' });
          gleich(r2.status, 400, 'ein falscher Token wird abgewiesen');
          r2 = await post2('/api/passwort-neu', { token, passwort: 'neuespasswort2026' });
          d2 = await r2.json();
          ok(r2.status === 200 && d2.nutzer && d2.nutzer.email === 'michi@example.de' && /darts_session=/.test(String(r2.headers.get('set-cookie'))), 'neues Passwort gesetzt, Michi ist direkt angemeldet', JSON.stringify(d2).slice(0, 160));
          r2 = await post2('/api/passwort-neu', { token, passwort: 'nochmalneu2026' });
          gleich(r2.status, 400, 'der Link geht nur einmal');
          r2 = await post2('/api/login', { email: 'michi@example.de', password: 'altespasswort2026' });
          gleich(r2.status, 401, 'das alte Passwort gilt nicht mehr');
          r2 = await post2('/api/login', { email: 'michi@example.de', password: 'neuespasswort2026' });
          gleich(r2.status, 200, 'das neue Passwort gilt');
          await new Promise((r3) => setTimeout(r3, 300));
          m2 = mails();
          ok(m2.length === 2 && /Passwort wurde geändert/.test(m2[1].betreff), 'der Sicherheitshinweis "Passwort geaendert" ist raus', JSON.stringify(m2.map((x) => x.betreff)));
          /* Ein neuer Link macht den alten ungueltig. */
          r2 = await post2('/api/passwort-vergessen', { email: 'michi@example.de' });
          await new Promise((r3) => setTimeout(r3, 300));
          r2 = await post2('/api/passwort-vergessen', { email: 'michi@example.de' });
          await new Promise((r3) => setTimeout(r3, 300));
          m2 = mails();
          const t1 = decodeURIComponent(/passwort=([A-Za-z0-9_%-]+)/.exec(m2[2].text)[1]);
          const t2 = decodeURIComponent(/passwort=([A-Za-z0-9_%-]+)/.exec(m2[3].text)[1]);
          r2 = await fetch(basis2 + '/api/passwort-neu/' + encodeURIComponent(t1), { headers: h2 });
          d2 = await r2.json();
          ok(d2.gueltig === false, 'ein neuer Link macht den vorigen ungueltig');
          r2 = await fetch(basis2 + '/api/passwort-neu/' + encodeURIComponent(t2), { headers: h2 });
          d2 = await r2.json();
          ok(d2.gueltig === true, '... der neueste gilt');
          r2 = await post2('/api/passwort-vergessen', { email: 'michi@example.de' });
          gleich(r2.status, 429, 'mehr als drei Links je Stunde und Adresse gibt es nicht');
        }
      } finally {
        proc2.kill('SIGTERM');
        await new Promise((r2) => setTimeout(r2, 300));
        if (proc2.exitCode === null) proc2.kill('SIGKILL');
        try { fs.rmSync(tmp2, { recursive: true, force: true }); } catch (e) { /* egal */ }
      }
    }
  } finally {
    proc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (proc.exitCode === null) proc.kill('SIGKILL');
    try {
      /* Unter Windows haelt der eben beendete Server die DB manchmal noch fest. */
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* Wegwerf-Ordner */ }
    } catch (e) {
      /* Wegwerf-Verzeichnis, egal */
    }
  }

  console.log('\n' + (fehler ? fehler + ' von ' + geprueft + ' Pruefungen FEHLGESCHLAGEN' : 'Alle ' + geprueft + ' Pruefungen bestanden'));
  process.exit(fehler ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
