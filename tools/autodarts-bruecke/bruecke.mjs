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
 *
 * Seit 1.6.0: der Einrichter. http://127.0.0.1:3190/ fuehrt Schritt fuer Schritt
 * durch die Einrichtung (Autodarts da? Kameras? Laptop zugeklappt? Tablet per
 * Code verbinden), die App muss am PC nicht mehr offen sein. Die EXE laeuft
 * ohne Fenster und oeffnet diese Seite beim Doppelklick. GET /einrichtung,
 * POST /verbinden, /energie?an=1|0, /start?wo=pc|tablet&auto=alles|bruecke|nichts, /app,
 * /beenden - nur von dieser Seite selbst.
 *
 * Seit 1.7.0: Installationsprogramm (setup.nsi, okki-autodarts-setup.exe). Es
 * fragt alles in seinem Fenster ab und ruft dafuer diese EXE kurz auf:
 *   --einrichten --wo pc|tablet --auto alles|bruecke|nichts --zugeklappt 1|0
 *   --code 123456      Tablet verbinden (die Bruecke laeuft schon)
 *   --entfernen        alles zuruecknehmen, vor dem Deinstallieren
 *   --app-fenster      die App oeffnen (Symbol auf dem Desktop)
 * Mit --ergebnis DATEI steht das Ergebnis dort als INI.
 */
import http from 'node:http';
import readline from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';

const VERSION = '1.7.0';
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
const STILL = AUTOSTART_LAUF || !!arg('still', false);   // keine Seite, keine Meldung (auch vom Installer)
/* Wer die Ereignisse lesen darf: unsere Seite und lokale Entwicklung. */
const HERKUNFT = new Set(String(arg('herkunft', 'https://darts.wirtschaftln.de,http://localhost:8080,http://127.0.0.1:8080,http://localhost:3002,http://127.0.0.1:3002'))
  .split(',').map((s) => s.trim()).filter(Boolean));
/* Der erste Eintrag ist unser Server: dorthin geht der Code vom Tablet. */
const SERVER = [...HERKUNFT][0];
/* Die eigene Seite (http://127.0.0.1:PORT/), der Einrichter. */
const EIGENE = new Set(['http://127.0.0.1:' + PORT, 'http://localhost:' + PORT]);
for (const h of EIGENE) HERKUNFT.add(h);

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
   heruntergeladene Datei geloescht oder verschoben wird. Die EXE hat kein
   Fenster (baue-exe.mjs), beim Anmelden ist also nichts zu sehen. */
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
  return '"' + datei + '" --autostart';
}
let autostartAn = false;
async function autostartLesen() {
  autostartAn = AUTOSTART_MOEGLICH ? (await reg(['query', RUN_SCHLUESSEL, '/v', RUN_NAME])).ok : false;
  return autostartAn;
}
/* Kopie im Programmordner auf diese Fassung bringen (beim Einschalten und
   wenn eine neuere EXE von Hand gestartet wird). */
async function kopieAktualisieren() {
  if (istInstallierte()) return;
  fs.mkdirSync(installOrdner(), { recursive: true });
  /* Eben erst beendet, gibt Windows die alte Datei etwas spaeter frei. */
  for (let i = 0; ; i++) {
    try { fs.copyFileSync(process.execPath, installDatei()); return; } catch (e) { if (i >= 20) throw e; }
    await new Promise((f) => setTimeout(f, 500));
  }
}
async function autostartSetzen(an) {
  if (!AUTOSTART_MOEGLICH) throw new Error('Geht nur mit autodarts-bruecke.exe unter Windows.');
  if (!an) {
    await reg(['delete', RUN_SCHLUESSEL, '/v', RUN_NAME, '/f']);
  } else {
    try { await kopieAktualisieren(); } catch (e) {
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

/* ---------- Laptop zugeklappt weiterlaufen lassen (nur die EXE, ab 1.6.0) ----------
   Drei Werte im aktiven Energiesparplan, nur fuer Netzbetrieb: Zuklappen macht
   nichts, kein Energiesparen, kein Ruhezustand. Die alten Werte liegen in
   energie.json, "Ausschalten" stellt sie zurueck. Nur auf Knopfdruck. */
export const ENERGIE_WERTE = [['zuklappen', 'SUB_BUTTONS', 'LIDACTION'], ['schlafen', 'SUB_SLEEP', 'STANDBYIDLE'], ['ruhezustand', 'SUB_SLEEP', 'HIBERNATEIDLE']];
let energieAn = false;
function energieDatei() { return path.join(installOrdner(), 'energie.json'); }
function powercfg(args) {
  return new Promise((fertig) => execFile('powercfg.exe', args, { windowsHide: true }, (e, aus) => fertig({ ok: !e, aus: String(aus || '') })));
}
/* Die Ausgabe ist uebersetzt; die letzten zwei Hexzahlen sind in jeder Sprache
   der Wert am Netz und der im Akkubetrieb. */
export function energieWert(ausgabe) {
  const hex = String(ausgabe).match(/0x[0-9a-f]{8}\b/gi) || [];
  return hex.length < 2 ? null : parseInt(hex[hex.length - 2], 16);
}
async function energieLesen() {
  const w = {};
  if (AUTOSTART_MOEGLICH) for (const [name, gruppe, wert] of ENERGIE_WERTE) w[name] = energieWert((await powercfg(['/qh', 'SCHEME_CURRENT', gruppe, wert])).aus);
  energieAn = w.zuklappen === 0 && w.schlafen === 0 && !w.ruhezustand;
  return w;
}
async function energieSetzen(an) {
  if (!AUTOSTART_MOEGLICH) throw new Error('Geht nur mit autodarts-bruecke.exe unter Windows.');
  const jetzt = await energieLesen();
  let ziel = { zuklappen: 0, schlafen: 0, ruhezustand: 0 };
  if (an) {
    if (energieAn) return;
    if (!fs.existsSync(energieDatei())) { fs.mkdirSync(installOrdner(), { recursive: true }); fs.writeFileSync(energieDatei(), JSON.stringify(jetzt)); }
  } else {
    try { ziel = JSON.parse(fs.readFileSync(energieDatei(), 'utf8')); } catch (e) { ziel = { zuklappen: 1, schlafen: 1800, ruhezustand: null }; }
  }
  for (const [name, gruppe, wert] of ENERGIE_WERTE) {
    if (Number.isInteger(ziel[name])) await powercfg(['/setacvalueindex', 'SCHEME_CURRENT', gruppe, wert, String(ziel[name])]);
  }
  await powercfg(['/setactive', 'SCHEME_CURRENT']);
  await energieLesen();
  if (an && !energieAn) {
    /* Nur zum Teil uebernommen: alles zurueck, nichts Halbes stehen lassen. */
    for (const [name, gruppe, wert] of ENERGIE_WERTE) if (Number.isInteger(jetzt[name])) await powercfg(['/setacvalueindex', 'SCHEME_CURRENT', gruppe, wert, String(jetzt[name])]);
    await powercfg(['/setactive', 'SCHEME_CURRENT']);
    try { fs.unlinkSync(energieDatei()); } catch (e) { /* gab keine */ }
    throw new Error('Windows hat die Einstellung nicht übernommen. Von Hand: Systemsteuerung › Energieoptionen › „Auswählen, was beim Zuklappen des Computers geschehen soll“ › „Nichts unternehmen“, dazu Energie sparen „Nie“.');
  }
  /* Nicht zurueckgestellt: die alten Werte behalten, sonst sind sie verloren. */
  if (!an && energieAn && ziel.zuklappen) throw new Error('Windows hat die Energie-Einstellungen nicht zurückgestellt.');
  if (!an) try { fs.unlinkSync(energieDatei()); } catch (e) { /* gab keine */ }
  log(energieAn ? 'Zugeklappt weiterlaufen: an' : 'Zugeklappt weiterlaufen: aus');
}

/* ---------- Alles automatisch starten (nur die EXE, ab 1.6.0) ----------
   Wie am Dart-PC im Buero: nach dem Anmelden startet Windows die Bruecke, und
   die holt den Rest nach - Autodarts Desktop, falls es nicht schon laeuft, die
   Erkennung, und wenn an diesem Bildschirm gezaehlt wird die App im Vollbild.
   Die Wahl liegt in start.json; ohne sie bleibt alles, wie es war. */
let start = { wo: '', alles: false };
/* Gekoppelt heisst: das Tablet zaehlt, egal was vorher gewaehlt war. */
function woGezaehlt() { return kopplung ? 'tablet' : start.wo; }
function startDatei() { return path.join(installOrdner(), 'start.json'); }
function startLaden() {
  try {
    const d = JSON.parse(fs.readFileSync(startDatei(), 'utf8'));
    start = { wo: d.wo === 'pc' || d.wo === 'tablet' ? d.wo : '', alles: d.alles === true };
  } catch (e) { /* noch nichts gewaehlt */ }
}
async function startSetzen(wo, auto) {
  const neu = { wo: wo === 'pc' || wo === 'tablet' ? wo : start.wo, alles: auto ? auto === 'alles' : start.alles };
  if (auto && autostartAn !== (auto !== 'nichts')) await autostartSetzen(auto !== 'nichts');
  if (AUTOSTART_MOEGLICH) { fs.mkdirSync(installOrdner(), { recursive: true }); fs.writeFileSync(startDatei(), JSON.stringify(neu)); }
  start = neu;
}
/* Autodarts ueber seinen Eintrag im Startmenue: so braucht es keinen festen
   Installationspfad. */
export function startmenueSuchen(ordner, tiefe = 0) {
  let liste = [];
  try { liste = fs.readdirSync(ordner, { withFileTypes: true }); } catch (e) { return ''; }
  for (const d of liste) {
    if (d.isFile() && /autodarts.*\.lnk$/i.test(d.name) && !/uninstall|deinstall|br(ü|ue)cke/i.test(d.name)) return path.join(ordner, d.name);
  }
  for (const d of liste) {
    const treffer = d.isDirectory() && tiefe < 3 ? startmenueSuchen(path.join(ordner, d.name), tiefe + 1) : '';
    if (treffer) return treffer;
  }
  return '';
}
let verknuepfung = { zeit: 0, pfad: '' };
function autodartsVerknuepfung() {
  if (Date.now() - verknuepfung.zeit < 15000) return verknuepfung.pfad;
  const teil = ['Microsoft', 'Windows', 'Start Menu', 'Programs'];
  const pfad = [process.env.APPDATA, process.env.ProgramData].filter(Boolean).map((o) => startmenueSuchen(path.join(o, ...teil))).find(Boolean) || '';
  verknuepfung = { zeit: Date.now(), pfad };
  return pfad;
}
/* Chrome zuerst, sonst Edge. Edge nie mit --kiosk: der leert beim Schliessen
   den Speicher der Seite, Anmeldung und Spiele waeren weg. */
export function vollbildAufruf(env, gibtEs) {
  const orte = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  const url = SERVER + '/index.html';
  for (const o of orte) { const p = path.join(o, 'Google', 'Chrome', 'Application', 'chrome.exe'); if (gibtEs(p)) return [p, ['--kiosk', url]]; }
  for (const o of orte) { const p = path.join(o, 'Microsoft', 'Edge', 'Application', 'msedge.exe'); if (gibtEs(p)) return [p, ['--app=' + url, '--start-fullscreen']]; }
  return null;
}
function appOeffnen(art) {
  const a = AUTOSTART_MOEGLICH ? vollbildAufruf(process.env, fs.existsSync) : null;
  if (!a) throw new Error('Weder Chrome noch Edge gefunden. Öffne ' + SERVER + '/index.html von Hand.');
  /* Beim Einrichten ein normales Fenster im selben Browser: dort gilt danach
     auch die Anmeldung und die Erlaubnis fuers lokale Netzwerk. */
  const p = spawn(a[0], art === 'vollbild' ? a[1] : art === 'fenster' ? ['--app=' + SERVER + '/index.html'] : ['--new-window', SERVER + '/index.html'], { detached: true, stdio: 'ignore', cwd: os.homedir() });
  p.on('error', (e) => log('App öffnen:', e.message));
  p.unref();
}
async function allesStarten() {
  if (!start.alles) return;
  const bis = async (ok, ms) => { const ende = Date.now() + ms; while (!ok() && Date.now() < ende) await warten(500); return ok(); };
  /* Startet Autodarts schon selbst mit Windows, ist es bis dahin da. */
  if (!await bis(() => zustand.verbunden, 20000)) {
    const v = autodartsVerknuepfung();
    if (v) { log('Starte Autodarts'); execFile('cmd.exe', ['/c', 'start', '', '/min', v], { windowsHide: true }, () => {}); } else log('Autodarts nicht im Startmenü gefunden');
  }
  const da = await bis(() => zustand.verbunden, 90000);
  /* Oeffnet sie schon jemand anderes (eigener Autostart), kein zweites Fenster. */
  if (woGezaehlt() === 'pc' && !await bis(() => hoerer.size > 0, 12000)) { try { appOeffnen('vollbild'); } catch (e) { log(e.message); } }
  /* Laeuft die Erkennung nach dem Hochfahren nicht von selbst an: einmal anstossen. */
  if (da && !await bis(() => erkennungLaeuft(zustand), 15000) && /stopp/i.test(zustand.board)) await steuern('start');
}

/* ---------- Tablet per Code verbinden (ab 1.6.0) ---------- */
async function codeEinloesen(code) {
  let r;
  try {
    r = await fetch(SERVER + '/api/autodarts/verbinden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: os.hostname() }), signal: AbortSignal.timeout(10000) });
  } catch (e) { throw new Error('Keine Antwort vom Server. Hat dieser PC Internet? Geht es gleich noch einmal nicht, am Tablet einen neuen Code holen.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.id || !d.token) throw new Error(d.fehler || 'Der Server hat abgelehnt (' + r.status + ').');
  try { await koppeln({ server: SERVER, id: d.id, token: d.token, name: String(d.name || '').slice(0, 40) }); } catch (e) {
    /* Nicht gespeichert: die Kopplung am Server wieder weg. */
    await fetch(SERVER + '/api/autodarts/bruecke', { method: 'DELETE', headers: { Authorization: 'Bearer ' + d.token }, signal: AbortSignal.timeout(5000) }).catch(() => {});
    throw new Error('Konnte die Verbindung nicht speichern (' + (e.code || e.message) + '). Am Tablet einen neuen Code holen.');
  }
}
export function erkennungLaeuft(z) { return !!z.verbunden && /throw|takeout|^demo$/i.test(z.board || ''); }
function einrichtungInfo() {
  return { version: VERSION, autodarts: zustand.verbunden, erkennung: erkennungLaeuft(zustand), board: zustand.board, darts: zustand.darts, app: [...hoerer].some((r) => r.appZaehlt),
    start: { moeglich: AUTOSTART_MOEGLICH, autodartsGefunden: AUTOSTART_MOEGLICH && !!autodartsVerknuepfung(), wo: woGezaehlt(), auto: !autostartAn ? 'nichts' : start.alles ? 'alles' : 'bruecke' },
    autostart: autostartInfo(), energie: { moeglich: AUTOSTART_MOEGLICH, an: energieAn }, kopplung: kopplungInfo() };
}
/* Die Seite des Einrichters: ohne Netz, alles in einer Antwort. */
function einrichterSeite() {
  const schritt = (id, titel, text, mehr) => '<li id="' + id + '"><i></i><div><b>' + titel + '</b><p>' + text + '</p>' + mehr + '</div></li>';
  return '<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Autodarts einrichten</title><style>' +
    'body{margin:0;background:#0f1012;color:#f2f2f2;font:17px/1.5 system-ui,"Segoe UI",sans-serif}main{max-width:640px;margin:0 auto;padding:32px 20px 48px}h1{font-size:30px;line-height:1.2;margin:0 0 6px}' +
    '#lage{margin:0 0 24px;color:#b5b8bd}ol{list-style:none;margin:0;padding:0}li{display:flex;gap:16px;padding:18px 0;border-top:1px solid #2b2d31}li>div{flex:1;min-width:0}' +
    'li>i{flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-weight:700;box-shadow:inset 0 0 0 2px #4a4d53;color:#b5b8bd}' +
    'li.jetzt>i{box-shadow:inset 0 0 0 2px #ffc14d;color:#ffc14d}li.ok>i{background:#4cc98a;color:#0f1012;box-shadow:none}li p{margin:2px 0 0;color:#b5b8bd}' +
    'button,.knopf{display:inline-block;box-sizing:border-box;font:inherit;font-weight:600;min-height:44px;padding:9px 18px;margin:12px 8px 0 0;border:0;border-radius:10px;background:#2b2d31;color:#fff;text-decoration:none;cursor:pointer}' +
    '.voll{background:#fff;color:#111}button:disabled{opacity:.5;cursor:default}:focus-visible{outline:3px solid #ffc14d;outline-offset:2px}' +
    'input{box-sizing:border-box;width:190px;font:600 26px/1 ui-monospace,Consolas,monospace;letter-spacing:.12em;padding:10px 12px;margin:12px 8px 0 0;border:0;border-radius:10px;background:#1c1e21;color:#fff;box-shadow:inset 0 0 0 2px #4a4d53}' +
    'select{display:block;box-sizing:border-box;width:100%;max-width:340px;font:inherit;font-weight:600;min-height:48px;padding:10px 12px;margin:12px 0 0;border:0;border-radius:10px;background:#2b2d31;color:#fff}select:disabled{opacity:.5}' +
    '.fehler{color:#ff8f8f}.fehler:empty{display:none}footer{margin-top:8px;padding-top:18px;border-top:1px solid #2b2d31;color:#b5b8bd;font-size:15px}footer a{color:inherit}[hidden]{display:none!important}</style>' +
    '<main><h1>Autodarts einrichten</h1><p id="lage" role="status">Einen Moment …</p><ol>' +
    schritt('s1', 'Autodarts läuft', 'Autodarts Desktop installieren und öffnen. Ist es schon auf dem PC, einfach starten.', '<a class="knopf" id="laden" href="https://autodarts.com/downloads" target="_blank" rel="noopener">Autodarts herunterladen</a>') +
    schritt('s2', 'Kameras erkennen die Darts', 'In Autodarts anmelden, das Board anlegen, die drei Kameras zuordnen, „Calibrate“ drücken und die Erkennung starten.', '') +
    schritt('s3', '<label for="wo">Wo willst du zählen?</label>', '<span id="s3text"></span>', '<select id="wo"><option value="" disabled hidden>Bitte wählen</option><option value="pc">Auf diesem Bildschirm</option><option value="tablet">Auf dem Tablet</option></select><p class="fehler" id="f3" role="alert"></p>') +
    schritt('s4', 'Tablet verbinden', '<span id="s4text"></span>', '<form id="codeform"><input id="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000 000" aria-label="Code vom Tablet"><button class="voll">Verbinden</button></form><button type="button" id="trennen" hidden>Trennen</button><p class="fehler" id="f4" role="alert"></p>') +
    schritt('s5', 'App auf diesem Bildschirm', 'Einmal öffnen, anmelden, dann Einstellungen › Autodarts und „Einschalten“. Fragt der Browser nach dem lokalen Netzwerk: Zulassen.', '<button type="button" id="app">App öffnen</button><p class="fehler" id="f5" role="alert"></p>') +
    schritt('s6', 'Zugeklappt weiterlaufen', 'Freiwillig, nur für Laptops: Er bleibt am Netzteil wach, auch mit geschlossenem Deckel. Lass das Netzteil stecken.', '<button type="button" id="energie">Einschalten</button><p class="fehler" id="f6" role="alert"></p>') +
    schritt('s7', '<label for="auto">Was soll nach dem Hochfahren von selbst starten?</label>', '<span id="s7text"></span>', '<select id="auto"><option value="alles">Alles</option><option value="bruecke">Nur die Brücke</option><option value="nichts">Nichts, ich starte selbst</option></select><p class="fehler" id="f7" role="alert"></p>') +
    '</ol><footer>' +
    '<button type="button" id="ende">Brücke beenden</button><p>Autodarts-Brücke ' + VERSION + ' · <a href="/status">Status für die Fehlersuche</a></p></footer></main><script>' + '(' + einrichterSkript.toString() + ')()' + '</script></html>';
}
/* Laeuft im Browser, nicht hier. */
function einrichterSkript() {
  const $ = (id) => document.getElementById(id);
  let weg = false, d = null, laeuft = false;
  function setze(id, t) { if ($(id).textContent !== t) $(id).textContent = t; }
  function zeigen() {
    const wo = d.start.wo;
    const ok = { s1: d.autodarts, s2: d.erkennung, s3: !!wo, s4: d.kopplung.an, s5: d.app, s6: d.energie.an, s7: d.start.auto === 'alles' };
    $('s4').hidden = wo !== 'tablet';
    $('s5').hidden = wo !== 'pc';
    $('s6').hidden = !d.energie.moeglich || (wo !== 'tablet' && !d.energie.an);
    $('s7').hidden = !wo || !d.start.moeglich;
    let nr = 0, jetzt = '';
    for (const id of ['s1', 's2', 's3', 's4', 's5', 's6', 's7']) {
      if ($(id).hidden) continue;
      nr++;
      /* Die letzten zwei sind freiwillig: sie halten den Ablauf nicht auf. */
      if (!ok[id] && !jetzt && id < 's6') jetzt = id;
      $(id).className = ok[id] ? 'ok' : jetzt === id ? 'jetzt' : '';
      setze2($(id).firstChild, ok[id] ? '✓' : String(nr));
    }
    $('laden').hidden = d.autodarts;
    /* Eine eben getroffene Wahl nicht ueberschreiben, solange sie unterwegs ist. */
    if (!laeuft) { $('wo').value = wo; $('auto').value = d.start.auto; $('wo').disabled = d.kopplung.an; }
    setze('s3text', d.kopplung.an ? 'Zum Wechseln erst unten das Tablet trennen.' : 'Das kannst du hier jederzeit ändern.');
    setze('s7text', (wo === 'pc' ? 'Bei „Alles“ starten Autodarts, die Brücke und die App im Vollbild (Alt+F4 schließt sie).' : 'Bei „Alles“ starten Autodarts und die Brücke.') +
      ' Du musst dich nur noch bei Windows anmelden.' + (d.start.autodartsGefunden ? '' : ' Autodarts steht nicht im Startmenü: schalte dort zusätzlich „Start with Windows“ ein.'));
    $('energie').textContent = d.energie.an ? 'Zurückstellen' : 'Einschalten';
    $('codeform').hidden = d.kopplung.an; $('trennen').hidden = !d.kopplung.an;
    setze('s4text', d.kopplung.an ? (d.kopplung.online ? 'Verbunden. Gezählt wird auf dem Tablet.' : 'Verbunden, gerade ohne Verbindung zum Server.') : 'Am Tablet in der App Einstellungen › Autodarts öffnen, „Scheibe verbinden“ tippen und den Code hier eingeben.');
    setze('lage', jetzt === 's1' ? 'Zuerst Autodarts starten.' : jetzt === 's2' ? 'Autodarts läuft. Jetzt die Kameras.' : jetzt === 's3' ? 'Die Kameras sind bereit. Wo wird gezählt?' : jetzt === 's4' ? 'Jetzt das Tablet verbinden.' : jetzt === 's5' ? 'Jetzt die App auf diesem Bildschirm öffnen.' : wo === 'pc' ? 'Alles fertig. Du kannst diese Seite schließen und spielen.' : 'Alles fertig. Du kannst diese Seite schließen und am Tablet spielen.');
  }
  function setze2(el, t) { if (el.textContent !== t) el.textContent = t; }
  async function holen() {
    if (weg) return;
    try { d = await (await fetch('/einrichtung')).json(); zeigen(); } catch (e) { setze('lage', 'Die Brücke läuft nicht mehr. Starte sie im Startmenü unter Okki Liga.'); }
  }
  async function tun(knopf, pfad, body, feld) {
    knopf.disabled = true; laeuft = true; $(feld).textContent = '';
    try {
      const r = await fetch(pfad, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      const a = await r.json();
      if (a.fehler) $(feld).textContent = a.fehler;
      else if (pfad === '/verbinden') $('code').value = '';
    } catch (e) { $(feld).textContent = 'Die Brücke hat nicht geantwortet.'; }
    knopf.disabled = false; laeuft = false;
    await holen();
  }
  $('energie').onclick = (e) => tun(e.currentTarget, '/energie?an=' + (d && d.energie.an ? 0 : 1), null, 'f6');
  $('wo').onchange = (e) => tun(e.currentTarget, '/start?wo=' + e.currentTarget.value, null, 'f3');
  $('auto').onchange = (e) => tun(e.currentTarget, '/start?auto=' + e.currentTarget.value, null, 'f7');
  $('app').onclick = (e) => tun(e.currentTarget, '/app', null, 'f5');
  $('trennen').onclick = (e) => tun(e.currentTarget, '/koppeln', { weg: true }, 'f4');
  $('codeform').onsubmit = (e) => { e.preventDefault(); tun(e.currentTarget.querySelector('button'), '/verbinden', { code: $('code').value }, 'f4'); };
  $('ende').onclick = async () => { weg = true; try { await fetch('/beenden', { method: 'POST' }); } catch (e) { /* ist zu */ } setze('lage', 'Die Brücke ist beendet. Zum Starten: Startmenü › Okki Liga.'); };
  holen(); setInterval(holen, 1500);
}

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
    /* Die App sagt dazu, ob Autodarts bei ihr eingeschaltet ist. */
    res.appZaehlt = new URL(req.url, 'http://x').searchParams.get('an') === '1';
    hoerer.add(res);
    req.on('close', () => hoerer.delete(res));
    return;
  }
  if (pfad === '/einrichtung' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(einrichtungInfo()));
    return;
  }
  if (pfad === '/verbinden' || pfad === '/energie' || pfad === '/start' || pfad === '/app' || pfad === '/beenden') {
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
    /* Nur der Einrichter selbst, auch nicht die App. */
    if (!EIGENE.has(req.headers.origin)) { res.writeHead(403); res.end('Herkunft nicht erlaubt'); return; }
    const fertig = (e) => { res.writeHead(e ? 400 : 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(Object.assign(einrichtungInfo(), e ? { fehler: String(e.message || e) } : {}))); };
    if (pfad === '/beenden') { req.resume(); fertig(); log('Beendet'); setTimeout(() => process.exit(0), 200); return; }
    if (pfad === '/app') { req.resume(); try { appOeffnen('tab'); fertig(); } catch (e) { fertig(e); } return; }
    if (pfad === '/start') { req.resume(); const q = new URL(req.url, 'http://x').searchParams; startSetzen(q.get('wo'), ['alles', 'bruecke', 'nichts'].find((x) => x === q.get('auto')) || '').then(() => fertig(), fertig); return; }
    if (pfad === '/energie') { req.resume(); energieSetzen(new URL(req.url, 'http://x').searchParams.get('an') === '1').then(() => fertig(), fertig); return; }
    let roh = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { roh += c; if (roh.length > 1000) req.destroy(); });
    req.on('end', () => {
      let code = '';
      try { code = String(JSON.parse(roh).code || '').replace(/\D/g, ''); } catch (e) { /* unten */ }
      if (code.length !== 6) { fertig(new Error('Der Code hat sechs Ziffern.')); return; }
      codeEinloesen(code).then(() => fertig(), fertig);
    });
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
    energieLesen().catch(() => {});
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
    res.end(einrichterSeite());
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

/* ---------- EXE: ohne Fenster, deshalb Seite und Meldung (ab 1.6.0) ---------- */
const EIGENE_SEITE = 'http://127.0.0.1:' + PORT + '/';
const warten = (ms) => new Promise((f) => setTimeout(f, ms));
function seiteOeffnen() {
  return new Promise((f) => execFile('cmd.exe', ['/c', 'start', '', EIGENE_SEITE], { windowsHide: true }, () => f()));
}
async function endeMitFehler(text) {
  console.error(text);
  /* Per Doppelklick gestartet: ohne Fenster saehe man sonst gar nichts. */
  if (AUTOSTART_MOEGLICH && !STILL) await new Promise((f) => execFile('powershell.exe', ['-NoProfile', '-Command',
    "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($env:AD_TEXT, 'Autodarts')"], { windowsHide: true, env: Object.assign({}, process.env, { AD_TEXT: text }) }, () => f()));
  process.exit(1);
}
export function neuer(a, b) {
  const z = (v) => String(v || '').split('.').reduce((n, x) => n * 1000 + (parseInt(x, 10) || 0), 0);
  return z(a) > z(b);
}
/* Wer horcht auf dem Port? Das Wort fuer "LISTENING" ist uebersetzt, die leere
   Gegenstelle 0.0.0.0:0 nicht. */
export function portInhaber(ausgabe, port) {
  for (const zeile of String(ausgabe).split(/\r?\n/)) {
    const t = zeile.trim().split(/\s+/);
    if (t[0] === 'TCP' && t[1] === '127.0.0.1:' + port && t[2] === '0.0.0.0:0' && /^\d+$/.test(t[t.length - 1])) return Number(t[t.length - 1]);
  }
  return 0;
}
/* Der Port ist belegt. Laeuft dort schon unsere Bruecke, genuegt ihre Seite;
   eine aeltere macht der neuen Platz (so geht ein Update per Doppelklick). */
async function platzNehmen() {
  let alt = null;
  try { alt = await (await fetch(EIGENE_SEITE + 'status', { signal: AbortSignal.timeout(3000) })).json(); } catch (e) { /* jemand anderes */ }
  if (!alt || !alt.version || !alt.quelle) return endeMitFehler('Port ' + PORT + ' ist von einem anderen Programm belegt. Starte den PC neu und versuche es noch einmal.');
  if (!AUTOSTART_MOEGLICH) return endeMitFehler('Die Brücke läuft schon (Version ' + alt.version + ', ' + EIGENE_SEITE + '). Für eine neue Fassung die alte erst beenden.');
  if (STILL) process.exit(0);
  if (!neuer(VERSION, alt.version)) { await seiteOeffnen(); process.exit(0); }
  await alteBeenden(alt.version);
  for (let i = 0; i < 10; i++) {
    await warten(400);
    if (await horchen()) return gestartet();
  }
  return endeMitFehler('Es läuft noch eine ältere Brücke (Version ' + alt.version + '). Schließ ihr Fenster und starte diese Datei noch einmal.');
}
async function alteBeenden(version) {
  await fetch(EIGENE_SEITE + 'beenden', { method: 'POST', headers: { Origin: EIGENE_SEITE.slice(0, -1) }, signal: AbortSignal.timeout(3000) }).catch(() => {});
  await warten(800);
  /* Vor 1.6.0 kannte die Bruecke kein Beenden: genau den Prozess schliessen,
     der den Port haelt. Dass es unsere Bruecke ist, hat /status gezeigt. */
  if (!neuer(version, '1.5.999')) {
    const pid = portInhaber(await new Promise((f) => execFile('netstat.exe', ['-ano', '-p', 'TCP'], { windowsHide: true }, (e, aus) => f(String(aus || '')))), PORT);
    if (pid && pid !== process.pid) await new Promise((f) => execFile('taskkill.exe', ['/F', '/PID', String(pid)], { windowsHide: true }, () => f()));
  }
}

/* ---------- Aufrufe des Installationsprogramms (ab 1.7.0) ---------- */
async function laufende() {
  try { const s = await (await fetch(EIGENE_SEITE + 'status', { signal: AbortSignal.timeout(2000) })).json(); return s && s.version && s.quelle ? s : null; } catch (e) { return null; }
}
async function anhalten() {
  for (let i = 0; i < 6; i++) { const l = await laufende(); if (!l) return; await alteBeenden(l.version); }
  throw new Error('Es läuft noch eine Brücke. Starte den PC neu und installiere noch einmal.');
}
/* UTF-16 mit BOM: so liest das Installationsprogramm auch Umlaute. */
export function alsIni(werte) {
  return Buffer.from('\ufeff[ergebnis]\r\n' + Object.entries(werte).map(([k, v]) => k + '=' + String(v).replace(/[\r\n]+/g, ' ')).join('\r\n') + '\r\n', 'utf16le');
}
function ergebnis(werte) {
  const datei = arg('ergebnis', '');
  if (typeof datei === 'string' && datei) fs.writeFileSync(datei, alsIni(werte));
}
async function kopplungWeg() {
  try { kopplung = JSON.parse(fs.readFileSync(kopplungDatei(), 'utf8')); } catch (e) { return; }
  await entkoppeln(HERKUNFT.has(kopplung.server));
}
function brueckeStarten() {
  const p = spawn(installDatei(), ['--still'], { detached: true, stdio: 'ignore', cwd: os.homedir() });
  p.on('error', () => { /* zeigt sich daran, dass sie nicht antwortet */ });
  p.unref();
}
async function brueckeDa() {
  for (let i = 0; i < 40; i++) { await warten(500); if (await laufende()) return true; }
  return false;
}
/* Unsere Bruecke ist aus: haelt den Port trotzdem jemand, ist es ein fremdes Programm. */
async function portPruefen() {
  for (let i = 0; i < 8; i++) {
    if (await horchen()) return new Promise((f) => server.close(() => f()));
    await warten(400);
  }
  throw new Error('Port ' + PORT + ' ist von einem anderen Programm belegt. Starte den PC neu und versuche es noch einmal.');
}
async function einrichten() {
  const hinweise = [];
  const lief = await laufende();
  await anhalten();
  try {
    await portPruefen();
    await kopieAktualisieren();
  } catch (e) {
    if (lief && fs.existsSync(installDatei())) brueckeStarten();   // nicht ohne Bruecke stehen lassen
    throw e.code ? new Error('Die Datei in ' + installOrdner() + ' lässt sich nicht ersetzen (' + e.code + '). Schließ offene Autodarts-Meldungen und versuche es noch einmal.') : e;
  }
  await autostartLesen(); startLaden();
  /* Bewusst der Bildschirm gewaehlt: ein frueher verbundenes Tablet zaehlt nicht mehr. */
  if (arg('wo', '') === 'pc') await kopplungWeg();
  const auto = ['alles', 'bruecke', 'nichts'].find((x) => x === arg('auto', '')) || 'bruecke';
  await startSetzen(String(arg('wo', '')), auto);
  await autostartSetzen(auto !== 'nichts');   // auch der Eintrag einer aelteren Fassung wird neu geschrieben
  fs.writeFileSync(gefragtDatei(), new Date().toISOString());
  try {
    if (String(arg('zugeklappt', '')) === '1') await energieSetzen(true); else if (fs.existsSync(energieDatei())) await energieSetzen(false);
  } catch (e) { hinweise.push(e.message); }
  brueckeStarten();
  if (!await brueckeDa()) throw new Error('Die Brücke ist eingerichtet, startet aber nicht. Starte den PC neu.');
  ergebnis({ ok: 1, autodarts: autodartsVerknuepfung() ? 1 : 0, gekoppelt: fs.existsSync(kopplungDatei()) ? 1 : 0, hinweis: hinweise.join(' ') });
}
async function codeSenden() {
  const r = await fetch(EIGENE_SEITE + 'verbinden', { method: 'POST', headers: { Origin: EIGENE_SEITE.slice(0, -1), 'Content-Type': 'application/json' }, body: JSON.stringify({ code: String(arg('code', '')) }), signal: AbortSignal.timeout(15000) })
    .catch(() => { throw new Error('Die Brücke antwortet nicht.'); });
  const d = await r.json();
  if (d.fehler) throw new Error(d.fehler);
  ergebnis({ ok: 1 });
}
async function entfernen() {
  /* Jeder Schritt fuer sich: scheitert einer, laufen die anderen trotzdem. */
  const fehler = [];
  for (const schritt of [async () => { if (fs.existsSync(energieDatei())) await energieSetzen(false); }, () => autostartSetzen(false), anhalten, kopplungWeg]) {
    try { await schritt(); } catch (e) { fehler.push(String(e.message || e)); }
  }
  if (fehler.length) throw new Error(fehler.join(' '));
  ergebnis({ ok: 1 });
}
/* Das Symbol: laeuft die Bruecke nicht (Start "Nichts" oder beendet), erst sie. */
async function appFenster() {
  if (!await laufende()) { brueckeStarten(); await brueckeDa(); }
  appOeffnen('fenster');
  await warten(300);
}
const AUFRUFE = { einrichten, code: codeSenden, entfernen, 'app-fenster': appFenster };

/* Beim ersten Doppelklick schaltet sich der Start mit Windows selbst ein.
   Wer ihn ausschaltet (oder frueher "Nein" gesagt hat), wird nicht uebergangen. */
function gefragtDatei() { return path.join(installOrdner(), 'autostart-gefragt'); }
async function autostartBeimStart() {
  await autostartLesen();
  if (!AUTOSTART_MOEGLICH || DEMO || STILL) return;
  if (autostartAn || !fs.existsSync(gefragtDatei())) {
    /* Schon an: Kopie und Eintrag auf diese Fassung bringen. */
    await autostartSetzen(true);
    fs.writeFileSync(gefragtDatei(), new Date().toISOString());
  }
}
/* true = der Port gehoert uns, false = belegt */
function horchen() {
  return new Promise((f, fehler) => {
    const nein = (e) => { server.off('listening', ja); if (e.code === 'EADDRINUSE') f(false); else fehler(e); };
    const ja = () => { server.off('error', nein); f(true); };
    server.once('error', nein); server.once('listening', ja);
    server.listen(PORT, '127.0.0.1');
  });
}
function gestartet() {
  server.on('error', (e) => log('Fehler:', e.message));
  console.log('Autodarts-Brücke ' + VERSION + ' auf http://127.0.0.1:' + PORT + (DEMO ? ' (Demo)' : ', Quelle ' + QUELLE));
  if (!AUTOSTART_MOEGLICH) console.log('Einrichten: ' + EIGENE_SEITE + ' im Browser öffnen. Dieses Fenster offen lassen, solange gespielt wird.');
  if (DEMO) demo(); else { abfragen(); setInterval(abfragen, TAKT); }
  kopplungLaden();
  if (AUTOSTART_MOEGLICH) startLaden();
  if (AUTOSTART_LAUF) allesStarten().catch((e) => log('Automatisch starten:', e.message));
  autostartBeimStart().catch((e) => log('Mit Windows starten:', e.message));
  if (AUTOSTART_MOEGLICH && !STILL) seiteOeffnen();
}

/* Tests importieren nur die Funktionen (AD_BRUECKE_NICHT_STARTEN=1). */
if (process.env.AD_BRUECKE_NICHT_STARTEN !== '1') {
  if (IST_EXE) process.title = 'Autodarts-Brücke';
  const aufruf = Object.keys(AUFRUFE).find((x) => arg(x, false) !== false);
  if (aufruf) {
    AUFRUFE[aufruf]().then(() => process.exit(0), (e) => {
      const text = String(e.message || e);
      try { ergebnis({ ok: 0, fehler: text }); } catch (x) { /* dann eben nur der Rueckgabewert */ }
      if (aufruf === 'app-fenster') endeMitFehler(text); else { console.error(text); process.exit(1); }
    });
  } else horchen().then((frei) => (frei ? gestartet() : platzNehmen())).catch((e) => endeMitFehler(String(e.message || e)));
}
