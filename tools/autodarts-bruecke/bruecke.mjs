#!/usr/bin/env node
/*
 * Autodarts-Bruecke fuer die Dart-App (darts.wirtschaftln.de).
 *
 * Liest den lokalen Board Manager von Autodarts (http://127.0.0.1:3180/api/state)
 * in kurzem Takt und gibt jeden erkannten Dart SOFORT als Ereignis weiter -
 * nicht erst die ganze Aufnahme nach dem Darts-Ziehen. Die App im Browser
 * (https://darts.wirtschaftln.de) hoert per EventSource auf
 * http://127.0.0.1:3190/ereignisse mit und bucht jeden Dart wie einen Tipp.
 *
 * Warum eine Bruecke und nicht direkt aus der App: der Board Manager sendet
 * keine CORS-Kopfzeilen, eine Webseite darf ihn also nicht lesen. Die Bruecke
 * ist dieselbe Maschine, antwortet mit CORS fuer unsere Seite und glaettet die
 * zwei bekannten Formate von /api/state.
 *
 * Bestands-Code: das Auslesen der Wuerfe (normalizeThrow, parseLabel,
 * isPulling) ist uebernommen aus "autodarts-dartcounter-bridge" von nixuuu,
 * MIT-Lizenz, Copyright (c) 2026 nixuuu,
 * https://github.com/nixuuu/autodarts-dartcounter-bridge (Version 3.6.2).
 * Der Hinweis gehoert zu jeder Weitergabe dieser Datei.
 *
 * Keine Abhaengigkeiten, Node >= 18. Fuer Windows gibt es dieselbe Datei als
 * autodarts-bruecke.exe ohne Node (baue-exe.mjs, Download in der App unter
 * Einstellungen > Autodarts); nur die EXE kann "Mit Windows starten".
 *   node bruecke.mjs                       Board Manager auf diesem Rechner
 *   node bruecke.mjs --quelle http://192.168.1.50:3180   anderer Rechner/Pi
 *   node bruecke.mjs --demo                ohne Autodarts: Darts tippen (T20, D16, 25, BULL, M, x = ziehen)
 *   node bruecke.mjs --port 3190 --takt 80
 *
 * Ereignisse (text/event-stream, data = JSON):
 *   hallo    { status, darts:[...], quelle }            beim Verbinden
 *   dart     { seq, aufnahme, nr, m, n, label }        ein neuer Dart (nr 1..3)
 *   korrektur{ seq, aufnahme, nr, m, n, label }        Autodarts hat einen Dart nachtraeglich geaendert
 *   entfernt { seq, aufnahme, nr, label }              Autodarts hat einen Dart (Fehlalarm) zurueckgenommen
 *   ziehen   { seq, aufnahme, anzahl }                  Darts werden gezogen (Aufnahme vorbei)
 *   status   { verbunden, board, fehler }               Verbindung/Board-Zustand hat sich geaendert
 *
 * Seit 1.2.0: GET /autostart { moeglich, an }, POST /autostart?an=1|0 schaltet
 * "Mit Windows starten" (nur die EXE unter Windows, nur von erlaubter Herkunft).
 *
 * Seit 1.5.0: Kopplung mit einem Konto (POST /koppeln, aus der App). Dann gehen
 * dieselben Ereignisse zusaetzlich an unseren Server, und ein Tablet im selben
 * Konto zaehlt mit (server/lib/autodarts-funk.mjs). Ohne Kopplung spricht die
 * Bruecke mit keinem Server; der Weg ueber 127.0.0.1 bleibt immer derselbe.
 */
import http from 'node:http';
import readline from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

const VERSION = '1.5.0';
/* baue-exe.mjs setzt das auf true. Nur die EXE kennt einen festen Pfad, den
   Windows beim Anmelden starten kann. */
const IST_EXE = false;

/* ---------- Argumente ---------- */
function arg(name, vorgabe) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return vorgabe;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}
const QUELLE = String(arg('quelle', process.env.AD_QUELLE || 'http://127.0.0.1:3180')).replace(/\/+$/, '');
const PORT = Number(arg('port', process.env.AD_PORT || 3190));
const TAKT = Math.max(40, Number(arg('takt', 80)) || 80);
const DEMO = !!arg('demo', false);
const LEISE = !!arg('leise', false);
const AUTOSTART_LAUF = !!arg('autostart', false);   // von Windows beim Anmelden gestartet
/* Wer die Ereignisse lesen darf: unsere Seite und lokale Entwicklung. */
const HERKUNFT = new Set(String(arg('herkunft', 'https://darts.wirtschaftln.de,http://localhost:8080,http://127.0.0.1:8080,http://localhost:3002,http://127.0.0.1:3002'))
  .split(',').map((s) => s.trim()).filter(Boolean));
/* Die eigene Seite (http://127.0.0.1:PORT/) darf den Autostart umschalten. */
HERKUNFT.add('http://127.0.0.1:' + PORT); HERKUNFT.add('http://localhost:' + PORT);

const log = (...a) => { if (!LEISE) console.log(new Date().toLocaleTimeString('de-DE'), ...a); };

/* ================= Uebernommen (MIT, nixuuu) ================= */
function toNum(v) {
  if (typeof v === 'string' && v.trim() !== '') v = Number(v);
  return typeof v === 'number' && isFinite(v) ? v : null;
}
export function parseLabel(lbl) {
  const s = String(lbl == null ? '' : lbl).trim().toUpperCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (/^(M\d*|MISS|OUT|OUTSIDE|-)$/.test(s)) return { number: toNum(s.slice(1)) || null, multiplier: 0 };
  if (['BULL', 'DBULL', 'D-BULL', 'DB', 'D25', '50', 'BULLSEYE', 'INNER BULL'].includes(s)) return { number: 25, multiplier: 2 };
  if (['25', 'SB', 'S25', 'SBULL', 'OUTER BULL', 'OUTERBULL'].includes(s)) return { number: 25, multiplier: 1 };
  let m = s.match(/^([SDT])(\d{1,2})$/);
  if (m) {
    const n = parseInt(m[2], 10), mult = { S: 1, D: 2, T: 3 }[m[1]];
    if ((n >= 1 && n <= 20) || (n === 25 && mult < 3)) return { number: n, multiplier: mult };
    return null;
  }
  m = s.match(/^(\d{1,2})$/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 1 && n <= 20) return { number: n, multiplier: 1 };
  }
  return null;
}
function makeLabel(number, mult) {
  if (mult === 0) return 'M';
  if (number === 25) return mult === 2 ? 'BULL' : '25';
  return ['', 'S', 'D', 'T'][mult] + number;
}
/* Ein Wurf aus /api/state (altes verschachteltes oder neues flaches Format). */
export function normalizeThrow(t) {
  if (t == null) return null;
  if (typeof t === 'string') t = { segmentName: t };
  if (typeof t !== 'object') return null;
  const seg = t.segment && typeof t.segment === 'object' ? t.segment : {};
  const name = [seg.name, t.segmentName, t.name, typeof t.segment === 'string' ? t.segment : undefined]
    .find((v) => typeof v === 'string' && v.trim() !== '');
  let number = toNum(seg.number != null ? seg.number : t.segmentNumber != null ? t.segmentNumber : t.number);
  let mult = toNum(seg.multiplier != null ? seg.multiplier : t.multiplier != null ? t.multiplier : t.segmentMultiplier);
  const bed = String(seg.bed != null ? seg.bed : t.bed != null ? t.bed : t.segmentBed != null ? t.segmentBed : '');
  const parsed = parseLabel(name);
  if (mult === null && parsed) mult = parsed.multiplier;
  if (number === null && parsed) number = parsed.number;
  if (/outside|miss/i.test(bed) || number === 0) mult = 0;
  if (number === 50) { number = 25; mult = 2; }
  if (mult === null || (mult > 0 && number === null)) return { label: name ? String(name) : '?', m: null, n: number, ok: false };
  const valid = mult === 0 || (mult >= 1 && mult <= 3 && ((number >= 1 && number <= 20) || (number === 25 && mult <= 2)));
  /* Seit 1.1.0: die Position des Darts, wenn Autodarts sie liefert (coords
     {x, y}). Einheit und Achsen gleicht die App selbst ab (am gemeldeten Feld). */
  /* Autodarts Desktop (am Dart-PC gemessen, 07.12.) liefert sie flach als
     coordsX/coordsY, normiert auf die Aussenkante des Doppelrings, y zur 20.
     Bei failed:true stehen dort 0/0 - das ist keine Position. */
  const c = t.coords && typeof t.coords === 'object' ? t.coords : t.coordinates && typeof t.coordinates === 'object' ? t.coordinates : t;
  let x = toNum(c.x), y = toNum(c.y);
  if (x === null || y === null) { x = toNum(t.coordsX); y = toNum(t.coordsY); }
  const unbrauchbar = t.failed === true || (x === 0 && y === 0);
  const pos = !unbrauchbar && x !== null && y !== null && Math.abs(x) < 1000 && Math.abs(y) < 1000 ? { x, y } : {};
  return Object.assign({ label: makeLabel(number, mult), m: mult === 0 ? 1 : mult, n: mult === 0 ? 0 : number, ok: valid }, pos);
}
function keyOf(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z]/g, ''); }
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const list = Array.isArray(raw.throws) ? raw.throws : Array.isArray(raw.darts) ? raw.darts : null;
  const numThrows = toNum(raw.numThrows);
  return {
    darts: list ? list.map(normalizeThrow).filter(Boolean) : [],
    throwsMissing: !list && numThrows !== null && numThrows > 0,
    status: raw.status == null ? '' : String(raw.status),
    statusKey: keyOf(raw.status),
    eventKey: keyOf(raw.event),
  };
}
/* "Takeout started" / "takeoutInProgress" = es wird gezogen. "Takeout" allein (nach dem 3. Dart) nicht. */
function isPulling(st) {
  const k = [st.statusKey, st.eventKey];
  return (k.includes('takeoutstarted') || k.includes('takeoutinprogress')) && st.eventKey !== 'throwdetected';
}
/* Waehrend Autodarts kalibriert, startet oder steht, ist die Wurfliste kein
   Spiel: beim Wechsel auf "calibrating" kamen am Dart-PC drei Fehlwuerfe
   als neue Aufnahme an (07.12.). */
export function istPause(st) {
  return /^(calibrat|starting|stopp|offline|error|initiali)/.test(st.statusKey);
}
/* ================= Ende Uebernahme ================= */

/* ---------- Verfolger: aus Schnappschuessen werden Dart-Ereignisse ----------
   Jeder neue Platz in der Wurfliste ist ein Dart und geht sofort raus. Wird
   die Liste leer oder beginnt das Ziehen, ist die Aufnahme vorbei ("ziehen").
   Aendert Autodarts einen schon gemeldeten Dart, kommt "korrektur". */
export function erstelleVerfolger(senden) {
  let aufnahme = 0;
  let gemeldet = [];      // Labels der schon gemeldeten Darts dieser Aufnahme
  let gezogen = false;    // fuer diese Aufnahme schon "ziehen" gemeldet
  let erster = true;
  let pause = false;      // nach Kalibrieren/Neustart: alte Liste nicht buchen
  let nachReset = false;  // die App hat zurueckgesetzt, die Darts stecken noch (ab 1.4.0)
  return {
    /* Die App hat Autodarts per reset geleert, weil sie einen Dart
       zurueckgenommen hat. Die echten Darts stecken noch: wenn sie gezogen
       werden, ist das Ziehen zu melden, obwohl die Liste leer ist. */
    zurueckgesetzt() { nachReset = true; },
    update(st) {
      if (!st || st.throwsMissing) return;
      const pulling = isPulling(st);
      if (istPause(st)) {
        /* Eine laufende Aufnahme ist damit vorbei. */
        if (gemeldet.length && !gezogen) { senden('ziehen', { aufnahme, anzahl: gemeldet.length }); gezogen = true; }
        pause = true;
        return;
      }
      if (pause) {
        /* Erst wenn die Liste leer ist (oder gezogen wird), zaehlt wieder
           jeder Dart - was danach noch drinsteht, stammt aus der Pause. */
        if (st.darts.length && !pulling) { gemeldet = st.darts.map((d) => d.label); gezogen = true; return; }
        pause = false;
      }
      if (erster) {
        /* Beim Start liegen schon Darts: die gehoeren zu einer Aufnahme, die
           die App nicht kennt - nicht nachbuchen, nur merken. */
        erster = false;
        gemeldet = st.darts.map((d) => d.label);
        aufnahme = 1;
        gezogen = pulling || !gemeldet.length;
        return;
      }
      if (!st.darts.length || pulling) {
        if (gemeldet.length && !gezogen) { senden('ziehen', { aufnahme, anzahl: gemeldet.length }); gezogen = true; }
        else if (pulling && nachReset && !gemeldet.length) { senden('ziehen', { aufnahme, anzahl: 0 }); gezogen = true; nachReset = false; }
        if (!st.darts.length) gemeldet = [];
        return;
      }
      /* Neue Darts nach dem Ziehen: neue Aufnahme. */
      nachReset = false;
      if (gezogen) { aufnahme++; gezogen = false; gemeldet = []; }
      /* Weniger Darts als gemeldet ohne Ziehen: Autodarts hat einen Fehlalarm
         zurueckgenommen - nur merken, die App korrigiert der Spieler selbst. */
      /* Weniger Darts als gemeldet ohne Ziehen: Autodarts hat einen
         Fehlalarm zurueckgenommen. Melden (vom letzten her), damit die App
         den Dart auch zuruecknimmt und die Zaehlung stimmt. */
      if (st.darts.length < gemeldet.length) {
        for (let i = gemeldet.length; i > st.darts.length; i--) senden('entfernt', { aufnahme, nr: i, label: gemeldet[i - 1] });
        gemeldet = gemeldet.slice(0, st.darts.length);
        return;
      }
      st.darts.forEach((d, i) => {
        if (i < gemeldet.length) {
          if (gemeldet[i] !== d.label && d.ok) { gemeldet[i] = d.label; senden('korrektur', { aufnahme, nr: i + 1, m: d.m, n: d.n, label: d.label }); }
          return;
        }
        if (i >= 3) return;   // mehr als drei: Fehlerkennung, nicht buchen
        gemeldet.push(d.label);
        if (d.ok) senden('dart', Object.assign({ aufnahme, nr: i + 1, m: d.m, n: d.n, label: d.label }, d.x !== undefined ? { x: d.x, y: d.y } : {}));
        else senden('unbekannt', { aufnahme, nr: i + 1, label: d.label });
      });
    },
  };
}

/* ---------- Mit Windows starten (nur die EXE) ----------
   Eintrag unter HKCU\...\Run, also nur fuer dieses Windows-Konto und ohne
   Administratorrechte. Gestartet wird eine Kopie in
   %LOCALAPPDATA%\Programs\Autodarts-Bruecke, damit es nicht bricht, wenn die
   heruntergeladene Datei geloescht oder verschoben wird. Das Fenster startet
   minimiert in der Taskleiste. */
const AUTOSTART_MOEGLICH = IST_EXE && process.platform === 'win32';
const RUN_SCHLUESSEL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_NAME = 'Autodarts-Bruecke';
function installOrdner() {
  return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Autodarts-Bruecke');
}
function installDatei() { return path.join(installOrdner(), 'autodarts-bruecke.exe'); }
function istInstallierte() { return path.resolve(process.execPath).toLowerCase() === path.resolve(installDatei()).toLowerCase(); }
function reg(args) {
  return new Promise((fertig) => execFile('reg.exe', args, { windowsHide: true }, (e, aus) => fertig({ ok: !e, aus: String(aus || '') })));
}
export function autostartBefehl(datei) {
  return 'cmd.exe /c start "Autodarts-Bruecke" /min "' + datei + '" --autostart';
}
let autostartAn = false;
async function autostartLesen() {
  autostartAn = AUTOSTART_MOEGLICH ? (await reg(['query', RUN_SCHLUESSEL, '/v', RUN_NAME])).ok : false;
  return autostartAn;
}
/* Kopie im Programmordner auf diese Fassung bringen (beim Einschalten und
   wenn eine neuere EXE von Hand gestartet wird). */
function kopieAktualisieren() {
  if (istInstallierte()) return;
  fs.mkdirSync(installOrdner(), { recursive: true });
  fs.copyFileSync(process.execPath, installDatei());
}
async function autostartSetzen(an) {
  if (!AUTOSTART_MOEGLICH) throw new Error('Geht nur mit autodarts-bruecke.exe unter Windows.');
  if (!an) {
    await reg(['delete', RUN_SCHLUESSEL, '/v', RUN_NAME, '/f']);
  } else {
    try { kopieAktualisieren(); } catch (e) {
      throw new Error('Konnte die Brücke nicht nach ' + installOrdner() + ' kopieren (' + (e.code || e.message) + ').');
    }
    const r = await reg(['add', RUN_SCHLUESSEL, '/v', RUN_NAME, '/t', 'REG_SZ', '/d', autostartBefehl(installDatei()), '/f']);
    if (!r.ok) throw new Error('Windows hat den Autostart-Eintrag abgelehnt.');
  }
  await autostartLesen();
  log(autostartAn ? 'Mit Windows starten: an' : 'Mit Windows starten: aus');
  return autostartAn;
}
function autostartInfo() { return { moeglich: AUTOSTART_MOEGLICH, an: autostartAn }; }

/* ---------- Ereignis-Server ---------- */
const hoerer = new Set();
let seq = 0;
const letzte = [];        // die letzten 30 Ereignisse, fuer /status
const puffer = [];        // die letzten 200 als fertiger Text, zum Nachliefern (Last-Event-ID)
let zustand = { verbunden: false, board: '', fehler: '', darts: [] };

function senden(typ, daten) {
  const ev = Object.assign({ seq: ++seq, zeit: Date.now() }, daten);
  letzte.push(Object.assign({ typ }, ev)); if (letzte.length > 30) letzte.shift();
  const text = 'event: ' + typ + '\nid: ' + ev.seq + '\ndata: ' + JSON.stringify(ev) + '\n\n';
  puffer.push({ seq: ev.seq, text }); if (puffer.length > 200) puffer.shift();
  for (const res of hoerer) res.write(text);
  funkEreignis(typ, ev);
  if (typ !== 'status') log(typ, daten.label || '', daten.nr ? '(' + daten.nr + '. Dart)' : '', daten.anzahl ? daten.anzahl + ' Darts' : '');
}
function statusSetzen(neu) {
  const vorher = JSON.stringify([zustand.verbunden, zustand.board, zustand.fehler]);
  Object.assign(zustand, neu);
  if (JSON.stringify([zustand.verbunden, zustand.board, zustand.fehler]) !== vorher) {
    senden('status', { verbunden: zustand.verbunden, board: zustand.board, fehler: zustand.fehler });
    if (neu.fehler) log('Board Manager:', neu.fehler); else if (neu.verbunden) log('Board Manager verbunden, Zustand', zustand.board || '?');
  }
}

function htmlEsc(t) { return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function cors(req, res) {
  const o = req.headers.origin;
  if (o && HERKUNFT.has(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
  }
  /* Chrome/Edge: eine oeffentliche Seite darf an 127.0.0.1 nur, wenn das
     Ziel es ausdruecklich erlaubt (Private/Local Network Access). */
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

const server = http.createServer((req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const pfad = (req.url || '/').split('?')[0];
  if (req.headers.origin && !HERKUNFT.has(req.headers.origin)) { res.writeHead(403); res.end('Herkunft nicht erlaubt'); return; }
  /* Gegen DNS-Rebinding: nur unter der eigenen Adresse antworten. */
  const host = String(req.headers.host || '');
  if (host !== '127.0.0.1:' + PORT && host !== 'localhost:' + PORT) { res.writeHead(403); res.end('Host nicht erlaubt'); return; }
  if (pfad === '/ereignisse') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 1000\n');
    res.write('event: hallo\ndata: ' + JSON.stringify({ seq, version: VERSION, steuern: Object.keys(BEFEHLE), quelle: DEMO ? 'demo' : QUELLE, verbunden: zustand.verbunden, board: zustand.board, fehler: zustand.fehler, autostart: autostartInfo(), kopplung: kopplungInfo() }) + '\n\n');
    /* Neuverbindung: was seit der zuletzt gesehenen Nummer kam, nachliefern
       (die App verwirft per Laufnummer, was sie schon hat). */
    const seit = Number(req.headers['last-event-id']);
    if (seit > 0) for (const p of puffer) if (p.seq > seit) res.write(p.text);
    hoerer.add(res);
    req.on('close', () => hoerer.delete(res));
    return;
  }
  if (pfad === '/autostart') {
    const json = (code, daten) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(daten)); };
    if (req.method === 'GET') { autostartLesen().then(() => json(200, autostartInfo())); return; }
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
    /* Umschalten nur aus der App oder von der eigenen Seite, nie ohne Herkunft. */
    if (!req.headers.origin) { res.writeHead(403); res.end('Herkunft fehlt'); return; }
    const q = new URL(req.url, 'http://x').searchParams;
    req.resume();
    autostartSetzen(q.get('an') === '1')
      .then(() => {
        if (q.get('zurueck') === '1') { res.writeHead(303, { Location: '/' }); res.end(); return; }
        json(200, autostartInfo());
      })
      .catch((e) => json(400, Object.assign(autostartInfo(), { fehler: String(e.message || e) })));
    return;
  }
  if (pfad === '/koppeln') {
    const json = (code, daten) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(daten)); };
    if (req.method === 'GET') { json(200, kopplungInfo()); return; }
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
    /* Nur aus der App. Der Server ist immer der, von dem die App kommt. */
    if (!req.headers.origin) { res.writeHead(403); res.end('Herkunft fehlt'); return; }
    let roh = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { roh += c; if (roh.length > 4000) req.destroy(); });
    req.on('end', () => {
      let d = null;
      try { d = JSON.parse(roh); } catch (e) { /* unten */ }
      if (d && d.weg === true) { entkoppeln(true).then(() => json(200, kopplungInfo())); return; }
      if (!d || !/^ad_[0-9a-f]{18}$/.test(d.id) || !/^[\w-]{20,100}$/.test(d.token)) { json(400, Object.assign(kopplungInfo(), { fehler: 'Die Kopplung ist unvollständig.' })); return; }
      koppeln({ server: req.headers.origin, id: d.id, token: d.token, name: String(d.name || '').slice(0, 40) })
        .then(() => json(200, kopplungInfo()))
        .catch((e) => json(400, Object.assign(kopplungInfo(), { fehler: 'Konnte die Kopplung nicht speichern (' + (e.code || e.message) + ').' })));
    });
    return;
  }
  if (pfad === '/steuern') {
    const json = (code, daten) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(daten)); };
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
    if (!req.headers.origin) { res.writeHead(403); res.end('Herkunft fehlt'); return; }
    req.resume();
    const befehl = new URL(req.url, 'http://x').searchParams.get('befehl') || '';
    if (DEMO) { log('Demo: Befehl', befehl); json(200, { ok: true, befehl, demo: true }); return; }
    steuern(befehl).then((r) => json(r.ok ? 200 : 502, r)).catch((e) => json(400, { ok: false, befehl, fehler: String(e.message || e) }));
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
  if (pfad === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ version: VERSION, quelle: DEMO ? 'demo' : QUELLE, hoerer: hoerer.size, ...zustand, letzte }, null, 2));
    return;
  }
  if (pfad === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><title>Autodarts-Brücke</title><body style="font:16px system-ui;background:#111;color:#eee;padding:20px">' +
      '<h1>Autodarts-Brücke ' + VERSION + '</h1><p>Läuft. Die App verbindet sich mit <code>http://127.0.0.1:' + PORT + '/ereignisse</code>.</p>' +
      '<p>Autodarts: ' + (zustand.verbunden ? 'verbunden' : 'nicht verbunden' + (zustand.fehler ? ' (' + htmlEsc(zustand.fehler) + ')' : '')) + '</p>' +
      (AUTOSTART_MOEGLICH
        ? '<form method="post" action="/autostart?an=' + (autostartAn ? '0' : '1') + '&amp;zurueck=1"><p>Mit Windows starten: <b>' + (autostartAn ? 'an' : 'aus') + '</b> ' +
          '<button style="font:inherit;padding:8px 14px;min-height:44px">' + (autostartAn ? 'Ausschalten' : 'Einschalten') + '</button></p></form>'
        : '') +
      '<p>Tablet-Kopplung: ' + (kopplung ? (funkOnline ? 'verbunden' : 'keine Verbindung zum Server') : 'aus') + '</p>' +
      '<p><a style="color:#f66" href="/status">Status als JSON</a></p></body>');
    return;
  }
  res.writeHead(404); res.end();
});
setInterval(() => { for (const res of hoerer) res.write(': herzschlag\n\n'); }, 15000).unref();

/* ---------- Autodarts aus der App steuern (ab 1.3.0) ----------
   Dieselben Aufrufe wie die Knoepfe im Board Manager (lokale API, Port 3180).
   "neustart" = Erkennung stoppen und wieder starten; "kalibrieren" = die
   automatische Kalibrierung. Nur diese festen Befehle, nichts frei
   Durchgereichtes. */
export const BEFEHLE = {
  start: [['PUT', '/api/start']],
  stop: [['PUT', '/api/stop']],
  reset: [['POST', '/api/reset']],
  neustart: [['PUT', '/api/stop'], ['PAUSE', 1500], ['PUT', '/api/start']],
  kalibrieren: [['POST', '/api/config/calibration/auto']],
};
async function steuern(befehl) {
  const schritte = BEFEHLE[befehl];
  if (!schritte) throw new Error('Unbekannter Befehl: ' + befehl);
  log('Befehl an Autodarts:', befehl);
  for (const [methode, ziel] of schritte) {
    if (methode === 'PAUSE') { await new Promise((f) => setTimeout(f, ziel)); continue; }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(QUELLE + ziel, { method: methode, signal: ctrl.signal });
      if (!r.ok) return { ok: false, befehl, fehler: 'Autodarts antwortet ' + r.status + ' auf ' + ziel };
    } catch (e) {
      return { ok: false, befehl, fehler: e.name === 'AbortError' ? 'keine Antwort von ' + QUELLE : String(e.message || e) };
    } finally { clearTimeout(t); }
  }
  if (befehl === 'reset') verfolger.zurueckgesetzt();
  return { ok: true, befehl };
}

/* ---------- Kopplung: Wuerfe ueber den Server an ein Tablet (ab 1.5.0) ----------
   Ein Strom vom Server (Befehle), einzelne POSTs hin (Ereignisse, dazu ein
   Lebenszeichen: alle 5 s, solange ein Tablet zuhoert, sonst alle 40 s). Faellt das Netz aus, warten die Ereignisse kurz;
   was aelter als 45 s ist, geht nicht mehr raus - der Spieler hat es dann von
   Hand eingetragen. Er bekommt stattdessen "verpasst". */
const LAUF = crypto.randomBytes(6).toString('hex');
const FUNK_ALT_MS = 45000;
let kopplung = null;          // { server, id, token, name }
let funkOnline = false;
let funkSchlange = [];        // { typ, ev, at }
let funkAntworten = [];
let funkSendet = false, funkNochmal = false;
let funkStromAbbruch = null, funkTimer = null, funkSendeTimer = null;
let funkVersuch = 0, funkHoert = false, funkGemeldet = 0;

function kopplungDatei() {
  const eigene = arg('kopplung', '');
  if (typeof eigene === 'string' && eigene) return eigene;
  return process.platform === 'win32' ? path.join(installOrdner(), 'kopplung.json') : path.join(os.homedir(), '.config', 'autodarts-bruecke', 'kopplung.json');
}
function kopplungInfo() {
  return { moeglich: true, an: !!kopplung, id: kopplung ? kopplung.id : '', name: kopplung ? kopplung.name : '', online: funkOnline, rechner: os.hostname() };
}
function kopplungMelden() {
  const text = 'event: kopplung\ndata: ' + JSON.stringify(kopplungInfo()) + '\n\n';
  for (const res of hoerer) res.write(text);
}
function funkOnlineSetzen(an) {
  if (funkOnline === an) return;
  funkOnline = an;
  log(an ? 'Tablet-Kopplung: mit dem Server verbunden' : 'Tablet-Kopplung: keine Verbindung zum Server');
  kopplungMelden();
}
function kopplungLaden() {
  try {
    const k = JSON.parse(fs.readFileSync(kopplungDatei(), 'utf8'));
    if (k && HERKUNFT.has(k.server) && k.id && k.token) kopplung = { server: k.server, id: k.id, token: k.token, name: String(k.name || '') };
  } catch (e) { /* nicht gekoppelt */ }
  if (kopplung) funkVerbinden();
}
async function koppeln(k) {
  /* Schon gekoppelt (anderes Konto, neu eingerichtet): die alte abmelden. */
  if (kopplung) await entkoppeln(true);
  fs.mkdirSync(path.dirname(kopplungDatei()), { recursive: true });
  fs.writeFileSync(kopplungDatei(), JSON.stringify(k), { mode: 0o600 });
  kopplung = k;
  log('Tablet-Kopplung: eingerichtet');
  kopplungMelden();
  funkVerbinden();
}
async function entkoppeln(serverAuch) {
  const k = kopplung;
  if (!k) return;
  kopplung = null; funkOnline = false; funkSchlange = []; funkAntworten = [];
  clearTimeout(funkTimer); clearTimeout(funkSendeTimer); funkTimer = funkSendeTimer = null;
  if (funkStromAbbruch) funkStromAbbruch.abort();
  try { fs.unlinkSync(kopplungDatei()); } catch (e) { /* schon weg */ }
  log('Tablet-Kopplung: getrennt');
  kopplungMelden();
  if (serverAuch) try { await fetch(k.server + '/api/autodarts/bruecke', { method: 'DELETE', headers: { Authorization: 'Bearer ' + k.token }, signal: AbortSignal.timeout(5000) }); } catch (e) { /* der Server raeumt es beim naechsten Mal */ }
}
function funkEreignis(typ, ev) {
  if (!kopplung) return;
  funkSchlange.push({ typ, ev, at: Date.now() });
  if (funkSchlange.length > 200) funkSchlange.shift();
  funkSenden();
}
/* Zu alte Ereignisse raus, dafuer eines, das ihre Zahl nennt. */
export function funkAussieben(liste, jetzt) {
  const alt = liste.filter((x) => jetzt - x.at > FUNK_ALT_MS);
  if (!alt.length) return liste;
  const darts = alt.reduce((n, x) => n + (x.typ === 'dart' ? 1 : x.typ === 'verpasst' ? x.ev.anzahl : 0), 0);
  const rest = liste.filter((x) => jetzt - x.at <= FUNK_ALT_MS);
  return darts ? [{ typ: 'verpasst', ev: { seq: alt[alt.length - 1].ev.seq, anzahl: darts }, at: jetzt }].concat(rest) : rest;
}
async function funkSenden() {
  if (!kopplung || funkSendeTimer) return;
  if (funkSendet) { funkNochmal = true; return; }
  funkSendet = true; funkNochmal = false;
  const k = kopplung;
  funkSchlange = funkAussieben(funkSchlange, Date.now());
  const paket = funkSchlange.slice(), antworten = funkAntworten.slice();
  let ok = false;
  try {
    const r = await fetch(k.server + '/api/autodarts/bruecke', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k.token }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ lauf: LAUF, seq, jetzt: Date.now(), version: VERSION, zustand: { verbunden: zustand.verbunden, board: zustand.board, fehler: zustand.fehler },
        ereignisse: paket.map((x) => Object.assign({}, x.ev, { typ: x.typ, zeit: x.at })), antworten })
    });
    const a = await r.json().catch(() => null);
    ok = r.ok;
    if (ok) { funkHoert = !!(a && a.hoert); funkGemeldet = Date.now(); }
    if (r.status === 401 && kopplung === k) { log('Tablet-Kopplung: gilt nicht mehr'); await entkoppeln(false); }
  } catch (e) { /* kein Netz */ }
  funkSendet = false;
  if (kopplung !== k) { if (kopplung) funkSenden(); return; }
  if (ok) {
    funkSchlange = funkSchlange.filter((x) => !paket.includes(x));
    funkAntworten = funkAntworten.filter((x) => !antworten.includes(x));
    if (funkNochmal || funkSchlange.length || funkAntworten.length) funkSenden();
  } else {
    funkSendeTimer = setTimeout(() => { funkSendeTimer = null; funkSenden(); }, 1500);
  }
}
async function funkVerbinden() {
  const k = kopplung;
  if (!k) return;
  const ab = new AbortController();
  funkStromAbbruch = ab;
  let wache = setTimeout(() => ab.abort(), 15000);
  try {
    const r = await fetch(k.server + '/api/autodarts/bruecke', { headers: { Authorization: 'Bearer ' + k.token, Accept: 'text/event-stream' }, signal: ab.signal });
    if (r.status === 401) { if (kopplung === k) { log('Tablet-Kopplung: gilt nicht mehr'); await entkoppeln(false); } return; }
    if (!r.ok || !r.body) throw new Error('HTTP ' + r.status);
    const dec = new TextDecoder();
    let rest = '';
    for await (const stueck of r.body) {
      /* Der Server meldet sich alle 5 s; Stille heisst: Verbindung tot. */
      clearTimeout(wache); wache = setTimeout(() => ab.abort(), 20000);
      rest += dec.decode(stueck, { stream: true });
      let i;
      while ((i = rest.indexOf('\n\n')) >= 0) {
        const block = rest.slice(0, i); rest = rest.slice(i + 2);
        const typ = (/^event: (.*)$/m.exec(block) || [])[1];
        if (typ === 'bereit') { funkVersuch = 0; funkOnlineSetzen(true); funkSenden(); }
        if (typ === 'wach') { funkHoert = true; funkSenden(); }
        if (typ === 'getrennt') { if (kopplung === k) await entkoppeln(false); return; }
        if (typ === 'befehl') {
          let d = null;
          try { d = JSON.parse((/^data: (.*)$/m.exec(block) || [])[1]); } catch (e) { continue; }
          (DEMO ? Promise.resolve({ ok: true }) : steuern(d.befehl)).catch((e) => ({ ok: false, fehler: String(e.message || e) }))
            .then((a) => { funkAntworten.push({ nr: d.nr, ok: a.ok, fehler: a.fehler }); funkSenden(); });
        }
      }
    }
  } catch (e) { /* unten neu */ } finally { clearTimeout(wache); }
  if (kopplung !== k) return;
  funkOnlineSetzen(false);
  funkVersuch++;
  funkTimer = setTimeout(funkVerbinden, Math.min(20000, 1000 * Math.pow(2, Math.min(5, funkVersuch - 1))));
}
setInterval(() => { if (kopplung && funkOnline && Date.now() - funkGemeldet >= (funkHoert ? 4500 : 40000)) funkSenden(); }, 2500).unref();

/* ---------- Quelle: Board Manager abfragen ---------- */
const verfolger = erstelleVerfolger(senden);
let laeuft = false;
async function abfragen() {
  if (laeuft) return;
  laeuft = true;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch(QUELLE + '/api/state', { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    clearTimeout(t);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const st = normalizeState(await r.json());
    if (!st) throw new Error('unbekanntes Format');
    zustand.darts = st.darts.map((d) => d.label);
    statusSetzen({ verbunden: true, board: st.status, fehler: st.throwsMissing ? 'Board meldet Würfe, aber ohne Liste (Autodarts-Version prüfen)' : '' });
    verfolger.update(st);
  } catch (e) {
    statusSetzen({ verbunden: false, board: '', fehler: e.name === 'AbortError' ? 'keine Antwort von ' + QUELLE : String(e.message || e) });
  } finally {
    laeuft = false;
  }
}

/* ---------- Demo: Darts von Hand (ohne Kameras testen) ---------- */
function demo() {
  let liste = [];
  let status = 'Throw';
  const schritt = () => verfolger.update(normalizeState({ status, event: '', throws: liste.map((x) => ({ segmentName: x })) }));
  statusSetzen({ verbunden: true, board: 'demo', fehler: '' });
  schritt();
  console.log('Demo: Dart eintippen (T20, D16, S5, 25, BULL, M) und Enter. x = Darts ziehen. q = Ende.');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (zeile) => {
    const z = zeile.trim().toUpperCase();
    if (!z) return;
    if (z === 'Q') process.exit(0);
    if (z === 'X') { status = 'Takeout in progress'; schritt(); liste = []; status = 'Throw'; schritt(); return; }
    if (liste.length >= 3) { console.log('Erst ziehen (x).'); return; }
    if (!parseLabel(z === 'M' ? 'MISS' : z)) { console.log('Unbekannt:', z); return; }
    liste.push(z === 'M' ? 'Miss' : z);
    status = liste.length === 3 ? 'Takeout' : 'Throw';
    schritt();
  });
}

/* ---------- EXE: Fenster, Fehler, einmal nach dem Autostart fragen ---------- */
function endeMitFehler(text) {
  console.error(text);
  /* Per Doppelklick gestartet: das Fenster nicht einfach verschwinden lassen. */
  if (IST_EXE && !AUTOSTART_LAUF && process.stdin.isTTY) {
    console.error('Enter drücken zum Schließen.');
    process.stdin.resume();
    process.stdin.once('data', () => process.exit(1));
  } else process.exit(1);
}
function gefragtDatei() { return path.join(installOrdner(), 'autostart-gefragt'); }
async function autostartBeimStart() {
  await autostartLesen();
  if (!AUTOSTART_MOEGLICH || DEMO) return;
  if (autostartAn) {
    /* Neuere EXE von Hand gestartet: die Kopie fuer den Autostart mitziehen. */
    try { kopieAktualisieren(); } catch (e) { /* gesperrt: die alte Kopie bleibt */ }
    if (!AUTOSTART_LAUF) console.log('Startet mit Windows (ändern: in der App unter Einstellungen › Autodarts).');
    return;
  }
  if (AUTOSTART_LAUF || !process.stdin.isTTY || fs.existsSync(gefragtDatei())) return;
  console.log('\nSoll die Brücke ab jetzt mit Windows starten? Dann musst du sie nie wieder von Hand öffnen.');
  console.log('J und Enter = ja, N und Enter = nein');
  const rl = readline.createInterface({ input: process.stdin });
  rl.once('line', async (zeile) => {
    rl.close();
    try { fs.mkdirSync(installOrdner(), { recursive: true }); fs.writeFileSync(gefragtDatei(), new Date().toISOString()); } catch (e) { /* dann eben noch einmal fragen */ }
    if (/^\s*n/i.test(zeile)) { console.log('Gut, die Brücke startet nur von Hand. Ändern kannst du das in der App unter Einstellungen › Autodarts.'); return; }
    try { await autostartSetzen(true); console.log('Erledigt: Die Brücke startet ab jetzt mit Windows, klein unten in der Taskleiste.'); } catch (e) { console.log(e.message); }
  });
}

/* Tests importieren nur die Funktionen (AD_BRUECKE_NICHT_STARTEN=1). */
if (process.env.AD_BRUECKE_NICHT_STARTEN !== '1') {
  if (IST_EXE) process.title = 'Autodarts-Brücke';
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') return endeMitFehler(String(e));
    endeMitFehler('Port ' + PORT + ' ist belegt - die Brücke läuft schon' + (AUTOSTART_MOEGLICH ? ' (vielleicht per Autostart, klein unten in der Taskleiste)' : '') + '.\n' +
      'Für eine neue Fassung das alte Fenster schließen und diese Datei noch einmal starten.');
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log('Autodarts-Brücke ' + VERSION + ' auf http://127.0.0.1:' + PORT + (DEMO ? ' (Demo)' : ', Quelle ' + QUELLE));
    if (IST_EXE && !DEMO) console.log('Dieses Fenster offen lassen, solange gespielt wird.');
    if (DEMO) demo(); else { abfragen(); setInterval(abfragen, TAKT); }
    kopplungLaden();
    autostartBeimStart().catch(() => {});
  });
}
