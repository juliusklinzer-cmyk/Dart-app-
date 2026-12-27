/*
 * Der ganze Server: statische Dateien der App + JSON-API, ein Prozess.
 *
 * Bewusst ein einziger Dienst statt Web- und API-Container getrennt --
 * die Kiste hat 2 GB und teilt sie sich schon mit Wirtschaftln und dem
 * Firmengolf-Staging.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './lib/db.mjs';
import { sweepExpired } from './lib/session.mjs';
import { aufraeumen } from './lib/ratelimit.mjs';
import { aufraeumen as relayAufraeumen } from './lib/relay.mjs';
import { createApi } from './api.mjs';
import { erstelleDienste } from './lib/dienste.mjs';
import { ladeLigaDaten, ligaDateiWaehlen, ligaAktualisieren } from './lib/liga.mjs';
import { ligaGesamtDienst } from './lib/liga-gesamt.mjs';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.dirname(SERVER_DIR); // Repo-Wurzel: index.html, css/, js/

const PORT = Number(process.env.PORT) || 3002;
const HOST = process.env.HOST || '0.0.0.0';
const DB_DATEI = process.env.DARTS_DB || path.join(SERVER_DIR, 'data', 'darts.db');
/* Neben der Datenbank (im Container das Volume /data): dort legt der Server
   die stuendlich von der Ligaleitung geholte liga-sdm.js ab - sie ueberlebt
   ein Deploy, das Image bringt nur die Repo-Fassung mit. */
const DATEN_DIR = path.dirname(DB_DATEI);
/* Liga-Abgleich mit steeldart-muenchen.de: im Betrieb an, lokal und in den
   Tests aus (DARTS_LIGA_IMPORT=1 erzwingt, 0 verbietet). */
const LIGA_IMPORT = process.env.DARTS_LIGA_IMPORT === '1' ||
  (process.env.DARTS_LIGA_IMPORT !== '0' && process.env.NODE_ENV === 'production');
const LIGA_IMPORT_TAKT_MS = Number(process.env.DARTS_LIGA_IMPORT_MIN) * 60e3 || 60 * 60e3;

const config = {
  inviteHash: process.env.DARTS_INVITE_HASH || '',
  // Zweiter Code fuer Gast-Konten (kein Ligaspieler), siehe 013_gast_konto.sql.
  gastInviteHash: process.env.DARTS_GAST_INVITE_HASH || '',
  // Secure-Cookies gehen nur ueber HTTPS. Lokal (http://localhost) muessen sie
  // aus bleiben, sonst kommt die Session nie beim Browser an.
  secureCookies: process.env.DARTS_SECURE_COOKIES === '1' || process.env.NODE_ENV === 'production',
  // Nur hinter Caddy dem X-Forwarded-For trauen -- sonst haengt sich jeder
  // einen erfundenen Header ans Rate-Limit vorbei.
  trustProxy: process.env.DARTS_TRUST_PROXY === '1' || process.env.NODE_ENV === 'production',
  // Kamera-Relay (Projekt Linse) ist abgeschaltet; seine Routen gibt es nur
  // mit DARTS_KAMERA=1.
  kamera: process.env.DARTS_KAMERA === '1',
  // Tagesgrenzen je Konto. Nur fuer Tests gedacht -- die Vorgaben passen.
  kontingentSpiele: Number(process.env.DARTS_KONTINGENT_SPIELE) || 0,
  /* Nur fuer Tests: Frist, nach der ein Anspruch ohne Lebenszeichen verfaellt. */
  claimFristMs: Number(process.env.DARTS_CLAIM_FRIST_MS) || 0,
  kontingentLive: Number(process.env.DARTS_KONTINGENT_LIVE) || 0,
};

/* Mailer, Push und Spielplan - aus der Umgebung, siehe lib/dienste.mjs. */
Object.assign(config, erstelleDienste(process.env, APP_DIR, DATEN_DIR));

/* Liga-Webseite (Vorschau, nur fuer Angemeldete): alle Ligen der Ligaleitung
   fuer GET /api/liga-gesamt, stuendlich neu wie der Liga-Import (Schalter
   DARTS_LIGA_GESAMT=1/0, sonst nur in Produktion). */
const LIGA_GESAMT = process.env.DARTS_LIGA_GESAMT === '1' ||
  (process.env.DARTS_LIGA_GESAMT !== '0' && process.env.NODE_ENV === 'production');
const ligaGesamt = ligaGesamtDienst({ appDir: APP_DIR, datenDir: DATEN_DIR, an: LIGA_GESAMT, taktMs: LIGA_IMPORT_TAKT_MS });
config.ligaGesamt = ligaGesamt.daten;

if (!config.inviteHash) {
  console.warn('WARNUNG: DARTS_INVITE_HASH ist nicht gesetzt -- niemand kann sich registrieren.');
  console.warn('         Code erzeugen mit: npm run invite');
}

const db = openDb(DB_DATEI);
const handleApi = createApi(db, config);

/* ---------- Ergebnisse der Ligaleitung ---------- */
let ligaPfad = (ligaDateiWaehlen(APP_DIR, DATEN_DIR) || {}).pfad || null;
let ligaVollZuletzt = 0;
/* Stuendlich bei der Ligaleitung nachsehen: meist ein einziger Abruf (nur
   neue Spielberichte werden geladen), einmal am Tag alles neu. Aendert
   sich etwas, gilt sofort die neue Datei - fuer /js/liga-sdm.js, die
   Erinnerungen und die Tabellen-Mitteilung, die gleich mit angestossen
   wird. Fehler lassen die alte Datei stehen. */
/* Immer nur ein Abgleich: drueckt ein TC "Daten aktualisieren", waehrend
   der stuendliche laeuft, wartet er auf denselben (Kritik 28.11.). */
let ligaAbgleichLauf = null;
function ligaAbgleich() {
  if (!ligaAbgleichLauf) {
    ligaAbgleichLauf = ligaAbgleichEinmal().finally(function () { ligaAbgleichLauf = null; });
  }
  return ligaAbgleichLauf;
}
function ligaAbgleichEinmal() {
  const voll = Date.now() - ligaVollZuletzt > 20 * 3600e3;
  return ligaAktualisieren({ appDir: APP_DIR, datenDir: DATEN_DIR, voll }).then(function (r) {
    if (r.fehler) { console.error('[liga] Abgleich fehlgeschlagen: ' + r.fehler); return r; }
    if (voll) ligaVollZuletzt = Date.now();
    (r.warnungen || []).forEach(function (w) { console.warn('[liga] ' + w); });
    if (r.geaendert) {
      ligaPfad = (ligaDateiWaehlen(APP_DIR, DATEN_DIR) || {}).pfad || ligaPfad;
      config.liga = ladeLigaDaten(APP_DIR, DATEN_DIR) || config.liga;
      handleApi.rollenUebernehmen();
      console.log('[liga] neue Ergebnisse der Ligaleitung: ' + r.zusammenfassung);
      erinnern();
    }
    return r;
  }).catch(function (e) { console.error('[liga] Abgleich fehlgeschlagen:', e); return { fehler: String(e) }; });
}
/* Knopf "Daten holen" an der Liga-Tabelle (TCs und Admin, POST
   /api/liga/aktualisieren): beide Abgleiche sofort. Im Test
   (DARTS_LIGA_JETZT_TEST=1) ein Stellvertreter ohne Netz. */
const ligaKurz = (r) => (r ? { geaendert: !!r.geaendert, zusammenfassung: r.zusammenfassung || '', fehler: r.fehler || null } : null);
config.ligaJetzt = process.env.DARTS_LIGA_JETZT_TEST === '1'
  ? async () => ({ ok: true, eigene: { geaendert: false, zusammenfassung: 'Test', fehler: null }, gesamt: null })
  : (LIGA_IMPORT || LIGA_GESAMT)
    ? async function () {
      const [a, b] = await Promise.all([LIGA_IMPORT ? ligaAbgleich() : null, LIGA_GESAMT ? ligaGesamt.abgleich() : null]);
      const eigene = ligaKurz(a), gesamt = ligaKurz(b);
      /* Fehlgeschlagen nur, wenn jeder gelaufene Abruf scheiterte (laeuft der
         stuendliche gerade, liefert er null und holt den Stand selbst). */
      const gelaufen = [eigene, gesamt].filter(Boolean);
      return { ok: !(gelaufen.length && gelaufen.every((x) => x.fehler)), eigene, gesamt };
    }
    : null;
if (LIGA_IMPORT) {
  setTimeout(ligaAbgleich, 20e3).unref();
  setInterval(ligaAbgleich, LIGA_IMPORT_TAKT_MS).unref();
}

/* ---------- statische Dateien ---------- */

const TYPEN = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.onnx': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.bin': 'application/octet-stream',
  '.exe': 'application/vnd.microsoft.portable-executable'
};

/* Was ausgeliefert werden darf. Alles andere im Repo (server/, tests/, .git)
   geht niemanden etwas an. */
const ERLAUBT = new Set(['index.html', 'webseite.html', 'manifest.webmanifest', 'sw.js', 'dart-turnier.html', 'live.html', 'liga.html', 'impressum.html', 'datenschutz.html']);
/* Die Liga-Webseite (Vorschau fuer den Liga-Vorstand) gibt es nur mit
   Anmeldung; Unangemeldete bekommen 404 wie fuer eine fehlende Datei. */
/* Verglichen wird die aufgeloeste Datei, nicht die Adresse - sonst kaeme
   /liga%2Ehtml an der Pruefung vorbei. */
const NUR_ANGEMELDET = new Set(['liga.html', 'css/liga.css', 'js/liga.js', 'js/liga-gesamt-daten.js'].map((p) => path.join(APP_DIR, p)));
// 'modell': CV-Modelle fuer die Kamera-Erkennung -- laedt nur das iPhone
// als Linse, deshalb nimmt der Service Worker sie ausdruecklich nicht mit.
// 'download': die Autodarts-Bruecke (okki-autodarts-setup.exe, autodarts-bruecke.exe/.mjs), gebaut im
// Docker-Image (deploy/Dockerfile, tools/autodarts-bruecke/baue-exe.mjs).
const ERLAUBTE_ORDNER = new Set(['css', 'js', 'icons', 'fonts', 'ansager', 'modell', 'download']);

function statischerPfad(pfad) {
  /* Die Wurzel ist die oeffentliche Webseite (Spieltage, Tabelle, Live).
     Die App selbst liegt unter /index.html - so steht es auch als
     start_url im Manifest, die installierten iPads merken nichts. */
  let roh;
  try { roh = decodeURIComponent(pfad); } catch (e) { return null; }   // kaputtes %-Encoding: 404, kein Absturz
  /* Ein Schraegstrich am Ende (/index.html/) liesse relative Pfade ins
     Leere zeigen - gibt es nicht. */
  if (roh.length > 1 && roh.endsWith('/')) return null;
  const rein = roh === '/' || roh === '' ? '/webseite.html' : roh;
  const rel = rein.replace(/^\//, '');
  // Traversal ausschliessen, bevor irgendetwas am Dateisystem passiert.
  if (rel.indexOf('\0') >= 0 || rel.split('/').indexOf('..') >= 0) return null;

  const teile = rel.split('/');
  /* Die Ergebnisse der Ligaleitung: die juengere von Repo- und Server-Fassung
     (lib/liga.mjs), neu gewaehlt nach jedem Abgleich. */
  if (rel === 'js/liga-sdm.js' && ligaPfad) return ligaPfad;
  if (teile.length === 1 && ERLAUBT.has(teile[0])) return path.join(APP_DIR, teile[0]);
  if (teile.length === 2 && ERLAUBTE_ORDNER.has(teile[0])) return path.join(APP_DIR, teile[0], teile[1]);
  return null;
}

function liefereDatei(req, res, datei) {
  let stat;
  try {
    stat = fs.statSync(datei);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Nicht gefunden');
  }
  if (!stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Nicht gefunden');
  }

  // Schwacher ETag aus Groesse + Aenderungszeit: reicht, um beim Nachladen
  // nicht jedes Mal 175 KB durch die Leitung zu schicken.
  const etag = 'W/"' + stat.size.toString(16) + '-' + stat.mtimeMs.toString(16) + '"';
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag });
    return res.end();
  }

  /* Downloads als Datei speichern, nicht im Browser anzeigen (.mjs waere
     sonst Text). */
  const herunterladen = path.basename(path.dirname(datei)) === 'download' && path.dirname(path.dirname(datei)) === APP_DIR;
  if (herunterladen) res.setHeader('Content-Disposition', 'attachment; filename="' + path.basename(datei).replace(/[^\w.-]/g, '') + '"');
  res.writeHead(200, {
    'Content-Type': herunterladen && path.extname(datei) === '.mjs' ? 'application/octet-stream' : TYPEN[path.extname(datei).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    ETag: etag,
    // Die App aktualisiert sich ueber den Service Worker. Ein langer Cache
    // hier wuerde Updates verschlucken.
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });
  /* S8: ein Lesefehler mitten im Strom (Datei waehrend des Deploys
     ausgetauscht, Platte) ist ohne Handler ein unbehandeltes 'error' - der
     Prozess stirbt, alle Live-Stroeme reissen ab. Stattdessen: Verbindung
     beenden, der Browser laedt nach. Geht der Client vorher, schliessen wir
     die Datei. */
  const strom = fs.createReadStream(datei);
  strom.on('error', function (e) {
    console.error('Statische Datei nicht lesbar (' + datei + '): ' + (e && e.message));
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Fehler beim Lesen');
    } else {
      res.destroy();
    }
  });
  res.on('close', function () { strom.destroy(); });
  strom.pipe(res);
}

/* ---------- Sicherheits-Header ----------
   Auf jede Antwort, Seite wie API. Die CSP erlaubt nur Eigenes: keine
   fremden Skripte, keine Inline-Skripte, keine Einbettung in fremde Seiten.
   Inline-Styles bleiben erlaubt (die App setzt Farben und Profilbilder per
   style-Attribut), Bilder auch als data:/blob: (Profilbilder, iCal-Export),
   Ton auch als blob:/data: (stumme Spur, die iOS die Audio-Sitzung offen haelt).

   Ausnahme dart-turnier.html: das Einzeldatei-Buendel hat Skript, Stil und
   Schriften bewusst inline eingebettet -- es soll auch per AirDrop ohne
   Server laufen. Liefert der Server es aus, bekommt es eine CSP, die genau
   das zulaesst, aber weiterhin nichts von fremden Servern laedt. */
const CSP =
  "default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; " +
  /* connect-src: dazu nur die Autodarts-Bruecke auf demselben Rechner
     (js/autodarts.js, Test) - kein fremder Server. */
  "img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' http://127.0.0.1:3190 http://localhost:3190; font-src 'self'; " +
  "frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const CSP_BUENDEL =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; worker-src blob:; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; media-src 'self' blob: data:; " +
  "frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function sicherheitsHeader(res, pfad) {
  res.setHeader('Content-Security-Policy', pfad === '/dart-turnier.html' ? CSP_BUENDEL : CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
}

/* ---------- Server ---------- */

const server = http.createServer(function (req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    res.writeHead(400);
    return res.end();
  }
  sicherheitsHeader(res, url.pathname);

  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(function (e) {
      console.error('Unerwarteter Fehler:', e);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end('{"fehler":"Auf dem Server ist etwas schiefgegangen."}');
      }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }

  /* Kurze Adresse zum Abtippen am PC an der Scheibe (Einrichter der
     Autodarts-Bruecke): die Datei kommt sofort. */
  if (/^\/scheibe\/?$/i.test(url.pathname)) {
    res.writeHead(302, { Location: '/download/okki-autodarts-setup.exe', 'Cache-Control': 'no-store' });
    return res.end();
  }

  /* Manifest je Team (DRT-135): /manifest.webmanifest?team=<kennung> mit dem
     hochgeladenen Logo als Icon; ohne Logo das feste Okki-Icon. Die App setzt
     den Link, sobald sie das Team kennt. */
  if (url.pathname === '/manifest.webmanifest' && url.searchParams.get('team')) {
    const team = url.searchParams.get('team');
    const logo = /^[a-z0-9-]{3,30}$/.test(team) ? handleApi.teamLogoBild(team) : null;
    if (logo) {
      let m;
      try { m = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'manifest.webmanifest'), 'utf8')); } catch (e) { m = null; }
      if (m) {
        const src = '/api/teams/' + team + '/logo?v=' + encodeURIComponent(logo.stand);
        m.start_url = '/index.html';
        m.scope = '/';
        m.icons = [
          { src, sizes: '512x512', type: logo.typ, purpose: 'any' },
          { src, sizes: '192x192', type: logo.typ, purpose: 'any' }
        ];
        res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return res.end(JSON.stringify(m));
      }
    }
  }

  const datei = statischerPfad(url.pathname);
  if (datei && NUR_ANGEMELDET.has(datei)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'private, no-store');
    if (!handleApi.nutzer(req)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
  }
  if (!datei) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Nicht gefunden');
  }
  liefereDatei(req, res, datei);
});

/* Stuendlich abgelaufene Sessions und tote Rate-Limit-Eintraege wegraeumen. */
const putzen = setInterval(function () {
  try {
    sweepExpired(db);
    aufraeumen();
    relayAufraeumen();
    handleApi.aufraeumen();
  } catch (e) {
    console.error('Aufraeumen fehlgeschlagen:', e);
  }
}, 3600e3);
putzen.unref();

/* Mitteilungs-Jobs (Zusage fehlt, DiensDarts, Spieltag morgen, Tabelle):
   alle 30 Minuten nachsehen - das Log verhindert Doppeltes -, erstmals
   kurz nach dem Start. */
function erinnern() {
  handleApi.erinnerungen().then(function (n) {
    if (n) console.log('[mitteilung] ' + n + ' Mitteilung(en) verschickt');
  }).catch(function (e) { console.error('Mitteilungs-Jobs fehlgeschlagen:', e); });
}
const erinnerer = setInterval(erinnern, 30 * 60e3);
erinnerer.unref();
setTimeout(erinnern, 30e3).unref();

server.listen(PORT, HOST, function () {
  console.log('Dart-Turnier laeuft auf http://' + HOST + ':' + PORT);
  console.log('Datenbank: ' + DB_DATEI);
});

/* Sauber beenden, damit SQLite den WAL-Stand schreibt. */
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, function () {
    server.close(function () {
      try {
        db.close();
      } catch (e) {
        /* egal, wir gehen sowieso */
      }
      process.exit(0);
    });
    // Falls Verbindungen haengen: nach 5 s trotzdem gehen.
    setTimeout(function () {
      process.exit(0);
    }, 5000).unref();
  });
}
