/*
 * Autodarts-Anschluss Ende zu Ende, ohne Kameras: ein nachgebauter Board
 * Manager (/api/state wie Autodarts, beide bekannten Formate), die echte
 * Bruecke (tools/autodarts-bruecke/bruecke.mjs) als eigener Prozess und die
 * App im Chromium. Geprueft wird, was Julius am Board erlebt: jeder Dart
 * kommt einzeln und sofort, Ziehen fuellt auf, ein Dialog laesst Darts
 * warten statt sie zu verlieren, ohne Freischaltung sieht niemand etwas.
 *
 *   node tests/autodarts.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };

let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.log(`  ✗ ${name} ${extra}`); }
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 1. Bruecke als Bibliothek: Formate und Verfolger ---------- */
process.env.AD_BRUECKE_NICHT_STARTEN = '1';
const B = await import('../tools/autodarts-bruecke/bruecke.mjs');
delete process.env.AD_BRUECKE_NICHT_STARTEN;
console.log('\nBrücke: Formate');
check('altes Format T20', JSON.stringify(B.normalizeThrow({ segment: { name: 'T20', number: 20, bed: 'Triple', multiplier: 3 } })) === JSON.stringify({ label: 'T20', m: 3, n: 20, ok: true }));
check('neues Format D16', B.normalizeThrow({ segmentName: 'D16', segmentNumber: 16, multiplier: 2, bed: 'Double' }).label === 'D16');
check('Bull (50) wird D Bull', (({ m, n }) => m === 2 && n === 25)(B.normalizeThrow({ segmentName: 'BULL', segmentNumber: 25, multiplier: 2 })));
check('Outside ist ein Fehlwurf (0)', (({ m, n, ok }) => n === 0 && m === 1 && ok)(B.normalizeThrow({ segmentName: 'M3', segmentNumber: 3, multiplier: 1, bed: 'Outside' })));
check('unlesbar bleibt unlesbar', B.normalizeThrow({ segmentName: 'X9' }).ok === false);
check('Position (coords) kommt mit (Brücke 1.1.0)', (({ x, y }) => x === 0.1 && y === -0.6)(B.normalizeThrow({ segment: { name: 'T20', number: 20, multiplier: 3 }, coords: { x: 0.1, y: -0.6 } })));
/* So liefert Autodarts Desktop am Dart-PC (gemessen 07.12.): flach coordsX/coordsY. */
check('Autodarts Desktop: Position aus coordsX/coordsY', (({ label, x, y }) => label === 'M' && x === 0.0242 && y === 1.0014)(B.normalizeThrow({ segmentName: 'M20', coordsX: 0.0242, coordsY: 1.0014, bed: 'outside', method: 'BestCam' })));
check('Autodarts Desktop: failed (0/0) ist keine Position', (({ x }) => x === undefined)(B.normalizeThrow({ segmentName: 'M20', coordsX: 0, coordsY: 0, failed: true, bed: 'outside' })));
check('ohne Position bleibt das Format wie bisher', JSON.stringify(B.normalizeThrow({ segmentName: 'S5', segmentNumber: 5, multiplier: 1 })) === JSON.stringify({ label: 'S5', m: 1, n: 5, ok: true }));
console.log('\nBrücke: Verfolger');
{
  const ev = [];
  const v = B.erstelleVerfolger((typ, d) => ev.push(typ + ':' + (d.label || d.anzahl || '')));
  const st = (status, liste) => v.update(B.normalizeState({ status, throws: liste.map((x) => ({ segmentName: x })) }));
  st('Throw', ['T20']);                      // beim Start lag schon ein Dart: nicht buchen
  check('Darts beim Start werden nicht nachgebucht', ev.length === 0, ev.join(' '));
  st('Takeout in progress', ['T20']); st('Throw', []);
  st('Throw', ['S20']); st('Throw', ['S20']); st('Throw', ['S20', 'T19']);
  check('jeder Dart einzeln und nur einmal', ev.join(' ') === 'ziehen:1 dart:S20 dart:T19', ev.join(' '));
  st('Throw', ['S20', 'D19']);
  check('Autodarts korrigiert einen Dart: korrektur', ev[ev.length - 1] === 'korrektur:D19', ev.join(' '));
  st('Takeout in progress', ['S20']); st('Throw', []);
  check('Ziehen meldet das Ende der Aufnahme', ev[ev.length - 1] === 'ziehen:2', ev.join(' '));
  st('Throw', ['T20', 'T20', 'T20', 'T20']);
  check('ein vierter "Dart" wird nicht gebucht', ev.filter((x) => x === 'dart:T20').length === 3, ev.join(' '));
}
{
  /* Am Dart-PC (07.12.): beim Wechsel auf "Calibrating" kamen drei Fehlwuerfe als Aufnahme an. */
  const ev = [];
  const v = B.erstelleVerfolger((typ, d) => ev.push(typ + ':' + (d.label || d.anzahl || '')));
  const st = (status, liste) => v.update(B.normalizeState({ status, throws: liste.map((x) => ({ segmentName: x })) }));
  st('Throw', []); st('Throw', ['S20']);
  st('Calibrating', ['Miss', 'Miss', 'Miss']);
  check('Kalibrieren beendet die laufende Aufnahme und bucht nichts', ev.join(' ') === 'dart:S20 ziehen:1', ev.join(' '));
  st('Throw', ['Miss', 'Miss', 'Miss']); st('Throw', ['Miss', 'Miss', 'Miss']);
  check('die Liste aus dem Kalibrieren wird danach nicht gebucht', ev.join(' ') === 'dart:S20 ziehen:1', ev.join(' '));
  st('Throw', []); st('Throw', ['T20']);
  check('erst danach zählt wieder jeder Dart', ev.join(' ') === 'dart:S20 ziehen:1 dart:T20', ev.join(' '));
  st('Starting', []); st('Stopped', ['M1']); st('Throw', []);
  check('Starten/Gestoppt bucht ebenfalls nichts', ev.join(' ') === 'dart:S20 ziehen:1 dart:T20 ziehen:1', ev.join(' '));
}

{
  /* 1.4.0: Nach einem Zuruecksetzen durch die App ist die Liste leer; das
     echte Ziehen danach wird trotzdem gemeldet. */
  const ev = [];
  const v = B.erstelleVerfolger((typ, d) => ev.push(typ + ':' + (d.label || d.anzahl || 0) + ':' + d.aufnahme));
  const st = (status, liste) => v.update(B.normalizeState({ status, throws: liste.map((x) => ({ segmentName: x })) }));
  st('Throw', []); st('Throw', ['S20']); st('Throw', ['S20', 'S7']);
  v.zurueckgesetzt(); st('Throw', []);
  st('Takeout in progress', []);
  check('nach dem Zurücksetzen meldet das echte Ziehen (anzahl 0, gleiche Aufnahme)', ev.join(' ') === 'dart:S20:2 dart:S7:2 ziehen:2:2 ziehen:0:2', ev.join(' '));
  st('Throw', []); st('Takeout in progress', []);
  check('…nur einmal', ev.length === 4, ev.join(' '));
  v.zurueckgesetzt(); st('Throw', ['T20']); st('Takeout in progress', ['T20']);
  check('wird danach geworfen, läuft alles wie immer', ev.slice(4).join(' ') === 'dart:T20:3 ziehen:1:3', ev.join(' '));
}

console.log('\nBrücke als EXE (baue-exe.mjs)');
{
  const vm = await import('node:vm');
  const E = await import('../tools/autodarts-bruecke/baue-exe.mjs');
  const cjs = E.zuCommonJs(fs.readFileSync(path.join(ROOT, 'tools/autodarts-bruecke/bruecke.mjs'), 'utf8'));
  let syntaxOk = true;
  try { new vm.Script(cjs); } catch (e) { syntaxOk = String(e); }
  check('bruecke.mjs lässt sich in CommonJS umschreiben (SEA startet nur CommonJS)', syntaxOk === true && /require\('node:http'\)/.test(cjs) && !/^\s*(import|export)\s/m.test(cjs), String(syntaxOk));
  check('die EXE weiß, dass sie eine EXE ist (Autostart möglich)', /^const IST_EXE = true;/m.test(cjs));
  check('Autostart-Befehl startet die Kopie direkt', B.autostartBefehl('C:\\X Y\\autodarts-bruecke.exe') === '"C:\\X Y\\autodarts-bruecke.exe" --autostart');
  /* Einrichter (1.6.0): was er unter Windows liest und startet. */
  const pc = (ac, dc) => 'GUID des Energieschemas: 381b4222-f694-41f0-9685-ff5bb260df2e  (Ausbalanciert)\n  Minimal mögliche Einstellung: 0x00000000\n  Maximal mögliche Einstellung: 0xffffffff\n  Index der aktuellen Wechselstromeinstellung: 0x' + ac + '\n  Index der aktuellen Gleichstromeinstellung: 0x' + dc + '\n';
  check('Energiewert am Netz aus der übersetzten Ausgabe', B.energieWert(pc('00000708', '00000001')) === 1800 && B.energieWert(pc('00000000', '00000001')) === 0 && B.energieWert('Fehler') === null);
  check('alte Brücke: der Prozess am Port wird aus netstat gelesen, nicht ihre Verbindungen', B.portInhaber('  Proto  Lokale Adresse  Remoteadresse  Status  PID\r\n  TCP    127.0.0.1:3190  127.0.0.1:50123  HERGESTELLT  77\r\n  TCP    127.0.0.1:31900  0.0.0.0:0  ABHÖREN  5\r\n  TCP    127.0.0.1:3190  0.0.0.0:0  ABHÖREN  4321\r\n', 3190) === 4321 && B.portInhaber('', 3190) === 0);
  check('Ergebnis fürs Installationsprogramm: UTF-16 mit BOM, Fehler einzeilig', B.alsIni({ ok: 0, fehler: 'Läuft\nnoch' }).equals(Buffer.from('\ufeff[ergebnis]\r\nok=0\r\nfehler=Läuft noch\r\n', 'utf16le')));
  check('Versionen vergleichen', B.neuer('1.6.0', '1.5.0') && B.neuer('1.10.0', '1.9.9') && !B.neuer('1.6.0', '1.6.0') && !B.neuer('1.5.0', '1.6.0'));
  const wo = { ProgramFiles: 'C:/P', 'ProgramFiles(x86)': 'C:/X', LOCALAPPDATA: 'C:/L' };
  const chrome = B.vollbildAufruf(wo, (p) => /chrome\.exe$/.test(p) && p.startsWith('C:/L')), edge = B.vollbildAufruf(wo, (p) => /msedge\.exe$/.test(p) && p.startsWith('C:/X'));
  check('Vollbild: Chrome als Kiosk, Edge nie (verlöre die Anmeldung)', chrome[1][0] === '--kiosk' && !edge[1].join().includes('kiosk') && edge[1].includes('--start-fullscreen') && B.vollbildAufruf(wo, () => false) === null);
  const sm = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-start-'));
  fs.mkdirSync(path.join(sm, 'Autodarts'));
  fs.writeFileSync(path.join(sm, 'Autodarts', 'Uninstall Autodarts.lnk'), '');
  const leer = B.startmenueSuchen(sm);
  fs.writeFileSync(path.join(sm, 'Autodarts', 'Autodarts Desktop.lnk'), '');
  check('Autodarts im Startmenü gefunden, der Deinstallierer nicht', leer === '' && B.startmenueSuchen(sm).endsWith('Autodarts Desktop.lnk'));
  fs.rmSync(sm, { recursive: true });
  check('Erkennung läuft: nur bei Throw/Takeout', B.erkennungLaeuft({ verbunden: true, board: 'Throw' }) && !B.erkennungLaeuft({ verbunden: true, board: 'Stopped' }) && !B.erkennungLaeuft({ verbunden: false, board: 'Throw' }));
  /* Kleinste PE-Datei mit Signatur am Ende: Eintrag weg, Zertifikat abgeschnitten. */
  const pe = Buffer.alloc(0x200 + 16); pe.writeUInt32LE(0x80, 0x3c); pe.write('PE\0\0', 0x80, 'latin1'); pe.writeUInt16LE(0x20b, 0x80 + 24);
  const eintrag = 0x80 + 24 + 112 + 32; pe.writeUInt32LE(0x200, eintrag); pe.writeUInt32LE(16, eintrag + 4);
  const ohne = E.signaturEntfernen(Buffer.from(pe));
  check('Signatur der node.exe wird entfernt', ohne.length === 0x200 && ohne.readUInt32LE(eintrag) === 0 && ohne.readUInt32LE(eintrag + 4) === 0);
}

/* ---------- 2. Nachgebauter Board Manager ---------- */
let boardState = { status: 'Throw', event: '', throws: [] };
let neuesFormat = false;
let desktopFormat = false;      // wie Autodarts Desktop am Dart-PC: flach mit coordsX/coordsY
const DESKTOP_POS = { T20: [0.0118, 0.6059], S1: [0.08, 0.5] };
const boardBefehle = [];
const board = http.createServer((req, res) => {
  if (/^\/api\/(start|stop|reset|config\/calibration\/auto)$/.test(req.url)) {
    boardBefehle.push(req.method + ' ' + req.url);
    /* Wie Autodarts: Zuruecksetzen leert die Wurfliste. */
    if (req.url === '/api/reset') boardState = { status: 'Throw', event: '', throws: [] };
    res.writeHead(200); res.end(); return;
  }
  if (req.url.startsWith('/api/state')) {
    const t = boardState.throws.map((x) => desktopFormat
      ? { segmentName: x, coordsX: (DESKTOP_POS[x] || [0, 0])[0], coordsY: (DESKTOP_POS[x] || [0, 0])[1], bed: x === 'Miss' ? 'outside' : 'single', method: 'BestCam', failed: !DESKTOP_POS[x] }
      : (neuesFormat
      ? { segmentName: x, segmentNumber: Number(String(x).replace(/\D/g, '')) || 0, multiplier: /^T/.test(x) ? 3 : /^D|BULL/.test(x) ? 2 : 1, bed: x === 'Miss' ? 'Outside' : '' }
      : { segment: { name: x } }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(Object.assign({}, boardState, { throws: t.length ? t : undefined })));
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => board.listen(0, '127.0.0.1', r));
const wirf = async (x) => { boardState = { status: boardState.throws.length >= 2 ? 'Takeout' : 'Throw', event: 'Throw detected', throws: boardState.throws.concat([x]) }; await warte(350); };
const ziehe = async () => { boardState = { status: 'Takeout in progress', event: 'Takeout started', throws: boardState.throws }; await warte(250); boardState = { status: 'Throw', event: '', throws: [] }; await warte(350); };

/* ---------- 3. App-Server ---------- */
const app = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel.startsWith('/api/')) { res.writeHead(404); res.end(); return; }
  const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const HERKUNFT = `http://127.0.0.1:${app.address().port}`;

/* ---------- 4. Bruecke als Prozess ---------- */
const BR_PORT = 3200 + Math.floor(Math.random() * 500);
const bruecke = spawn(process.execPath, [path.join(ROOT, 'tools/autodarts-bruecke/bruecke.mjs'),
  '--quelle', `http://127.0.0.1:${board.address().port}`, '--port', String(BR_PORT), '--takt', '60', '--leise', '--herkunft', HERKUNFT], { stdio: ['ignore', 'pipe', 'pipe'] });
let brLog = '';
bruecke.stdout.on('data', (d) => { brLog += d; }); bruecke.stderr.on('data', (d) => { brLog += d; });
for (let i = 0; i < 50 && !/auf http/.test(brLog); i++) await warte(100);
check('Brücke startet', /auf http/.test(brLog), brLog);
{
  const u = `http://127.0.0.1:${BR_PORT}/autostart`;
  const g = await (await fetch(u)).json();
  check('GET /autostart: ohne EXE nicht möglich', g.moeglich === false && g.an === false, JSON.stringify(g));
  const ohneHerkunft = await fetch(u + '?an=1', { method: 'POST' });
  const fremd = await fetch(u + '?an=1', { method: 'POST', headers: { Origin: 'https://boese.example' } });
  check('POST /autostart nur mit erlaubter Herkunft', ohneHerkunft.status === 403 && fremd.status === 403, ohneHerkunft.status + ' ' + fremd.status);
  const erlaubt = await fetch(u + '?an=1', { method: 'POST', headers: { Origin: HERKUNFT } });
  const e = await erlaubt.json();
  check('POST /autostart aus der App: ohne EXE eine klare Meldung, nichts geändert', erlaubt.status === 400 && e.an === false && /autodarts-bruecke\.exe/.test(e.fehler), JSON.stringify(e));
}
{
  /* Autodarts aus der App steuern (1.3.0): nur feste Befehle, nur mit Herkunft. */
  const u = `http://127.0.0.1:${BR_PORT}/steuern`;
  const ohne = await fetch(u + '?befehl=neustart', { method: 'POST' });
  const fremd = await fetch(u + '?befehl=neustart', { method: 'POST', headers: { Origin: 'https://boese.example' } });
  const get = await fetch(u + '?befehl=neustart');
  check('POST /steuern nur mit erlaubter Herkunft, GET geht nicht', ohne.status === 403 && fremd.status === 403 && get.status === 405 && boardBefehle.length === 0, ohne.status + ' ' + fremd.status + ' ' + get.status);
  const neu = await (await fetch(u + '?befehl=neustart', { method: 'POST', headers: { Origin: HERKUNFT } })).json();
  check('Neustart = Erkennung stoppen und wieder starten', neu.ok && boardBefehle.join(',') === 'PUT /api/stop,PUT /api/start', JSON.stringify(neu) + ' ' + boardBefehle.join(','));
  boardBefehle.length = 0;
  const kal = await (await fetch(u + '?befehl=kalibrieren', { method: 'POST', headers: { Origin: HERKUNFT } })).json();
  check('Kalibrieren = automatische Kalibrierung', kal.ok && boardBefehle.join(',') === 'POST /api/config/calibration/auto', boardBefehle.join(','));
  const unbekannt = await fetch(u + '?befehl=/api/irgendwas', { method: 'POST', headers: { Origin: HERKUNFT } });
  check('unbekannter Befehl wird abgelehnt', unbekannt.status === 400, String(unbekannt.status));
  boardBefehle.length = 0;
}

const preinstalled = process.env.PW_CHROMIUM || '/opt/pw-browsers/chromium';
const browser = await chromium.launch(fs.existsSync(preinstalled) ? { executablePath: preinstalled } : {});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

try {
  console.log('\nFuer alle sichtbar, noch nicht eingerichtet');
  await page.goto(HERKUNFT + '/index.html');
  await page.waitForFunction(() => window.__dart && window.__dart.state() && window.DartAutodarts);
  await warte(300);
  check('ohne Einrichtung: kein Knopf oben im Bild, keine Verbindung', !(await page.locator('.ad-chip').isVisible()) && !(await page.evaluate(() => window.DartAutodarts.zustand().verbunden)));
  await page.evaluate((a) => localStorage.setItem('dart-autodarts-v1', JSON.stringify({ an: false, adresse: a })), `http://127.0.0.1:${BR_PORT}`);
  await page.goto(HERKUNFT + '/index.html');
  await page.waitForFunction(() => window.__dart && window.DartAutodarts);
  /* Wie ein echter Mausklick an die Stelle. */
  const tippe = async (sel) => { const r = await page.locator(sel).boundingBox(); await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await warte(120); };
  await page.evaluate(() => window.__dart.setScreen('setup'));
  check('aus: kein Knopf oben im Bild', !(await page.locator('.ad-chip').isVisible()));
  check('Autodarts steht bei der Eingabe neben Standard und Gemischt, nicht gewaehlt', await page.locator('#eingabe-wahl .ad-wahl').isVisible() &&
    !(await page.locator('#eingabe-wahl .ad-wahl').evaluate((b) => b.classList.contains('active'))) && !(await page.locator('#eingabe-wahl ~ .ad-link').isVisible()));
  await tippe('#eingabe-wahl .ad-wahl');
  check('noch nie eingerichtet: der Tipp oeffnet Einstellungen › Autodarts mit den vier Schritten, kein altes Fenster', await page.evaluate(() =>
    window.__dart.state().screen === 'einst' && window.__dart.ui().einstBereich === 'autodarts') &&
    (await page.locator('#screen-einst .ei-ad-schritte li').count()) === 4 && !(await page.locator('.ad-panel').isVisible()));
  await page.waitForFunction(() => document.querySelectorAll('#screen-einst .ei-ad-schritte li.ok').length === 3, null, { timeout: 5000 }).catch(() => {});
  check('Brücke, Autodarts und Erkennung grün, Einschalten noch gesperrt (Testwurf fehlt)',
    (await page.locator('#screen-einst .ei-ad-schritte li.ok').count()) === 3 && await page.locator('#screen-einst [data-action="ei-ad-an"]').isDisabled());
  await wirf('S1');
  await page.waitForFunction(() => document.querySelectorAll('#screen-einst .ei-ad-schritte li.ok').length === 4, null, { timeout: 5000 }).catch(() => {});
  check('Brücke verbunden (1.2.0): kein Download-Kasten mehr, keine Autostart-Zeile ohne EXE',
    !(await page.locator('#screen-einst .ei-ad-download').count()) && !(await page.locator('#screen-einst [data-action="ei-ad-autostart"]').count()));
  check('Testwurf erkannt, nichts gebucht', (await page.locator('#screen-einst .ei-ad-schritte li.ok').count()) === 4 && (await page.evaluate(() => window.DartAutodarts.zustand().schlange)) === 0);
  await ziehe();
  await tippe('#screen-einst [data-action="ei-ad-an"]');
  await page.waitForFunction(() => window.DartAutodarts.zustand().verbunden && window.DartAutodarts.zustand().board.verbunden, null, { timeout: 5000 }).catch(() => {});
  check('eingeschaltet: oben steht der Zustand', (await page.locator('.ad-chip').textContent()).includes('bereit'), await page.locator('.ad-chip').textContent());
  await tippe('#nav [data-screen="setup"]');
  check('bei der Eingabe ist Autodarts gewaehlt, darunter der Weg zur Einrichtung mit dem Zustand', await page.evaluate(() => {
    const w = document.querySelector('#eingabe-wahl');
    return w.querySelector('.ad-wahl').classList.contains('active') && w.querySelectorAll('button.active').length === 1;
  }) && await page.locator('#eingabe-wahl ~ .ad-link').isVisible() && /bereit/.test(await page.locator('#eingabe-wahl ~ .ad-link').textContent()));
  check('auch Cricket zeigt Autodarts als Eingabe', await page.evaluate(() => { const S = window.__dart.state(); const m = S.mode; S.mode = 'cricket'; window.__dart.render();
    const an = document.querySelector('#eingabe-wahl-cr .ad-wahl').classList.contains('active'); S.mode = m; window.__dart.render(); return an; }));
  check('Einschaltung überlebt Neuladen', await page.evaluate(() => JSON.parse(localStorage.getItem('dart-autodarts-v1')).an === true));

  /* Schnelles X01, ein Spieler, 501. */
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; if (!D.activeProfiles().length) D.action('add-demo'); });
  const profile = await page.evaluate(() => window.__dart.activeProfiles().length);
  if (!profile) {
    await page.evaluate(() => { const S = window.__dart.state(); S.profiles = S.profiles || []; S.profiles.push({ id: 'p_ad', name: 'Julius', hue: 0 }); window.__dart.save(); });
  }
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.lineup = D.activeProfiles().slice(0, 1).map((p) => p.id); S.settings.feiern = 0; S.settings.quickModus = 0; S.settings.quickLegs = 2; D.setScreen('setup'); });
  await page.locator('[data-action="set-mode"][data-value="quick"]').click();
  await page.locator('[data-action="start-game"]').click();
  await warte(400);
  const rest = () => page.evaluate(() => { const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m); return D.remainingIn(l, D.activePlayer(l, m)) - D.ui().darts.reduce((a, d) => a + d.v, 0); });
  const besuche = () => page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); return l.visits.length; });

  const t0 = Date.now();
  await wirf('T20');
  check('erster Dart ist sofort gebucht (Rest 441)', (await rest()) === 441, String(await rest()));
  check('…in unter einer Sekunde', Date.now() - t0 < 1000, (Date.now() - t0) + ' ms');
  await wirf('T20'); await wirf('T20');
  const gehalten = () => page.evaluate(() => window.__dart.aufnahmeGehalten());
  check('drei Darts: die Aufnahme bleibt bis zum Ziehen stehen (180 sichtbar, noch nicht gebucht)', (await besuche()) === 0 && (await rest()) === 321 && (await gehalten()) === 'voll',
    (await besuche()) + ' / ' + (await rest()) + ' / ' + (await gehalten()));
  check('…im Spielbild: Summe, „Pfeile ziehen“ und Weiter', /180/.test(await page.locator('.lz-ad-halt').textContent()) && /Pfeile ziehen/.test(await page.locator('.lz-ad-halt').textContent()) &&
    await page.locator('.lz-ad-halt [data-action="end-visit"]').isVisible());
  /* Autodarts stellt Dart 3 um (T20 -> S20): die App auch, die Aufnahme steht weiter. */
  boardState = { status: 'Takeout', event: 'Throw detected', throws: ['T20', 'T20', 'S20'] }; await warte(350);
  check('Korrektur in Autodarts vor dem Ziehen: Dart 3 ist jetzt S20 (Summe 140)', (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '60,60,20' && (await besuche()) === 0,
    await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(',')));
  await ziehe();
  check('Ziehen bucht die stehende Aufnahme (140, Rest 361)', (await besuche()) === 1 && (await rest()) === 361 && !(await gehalten()), (await besuche()) + ' / ' + (await rest()));
  /* Die Anzeige ueber der Scheibe folgt dem Zustand von Autodarts live, auch ohne Dart (Julius 07.12.). */
  check('nach dem Ziehen steht über der Scheibe wieder „Autodarts bereit“ (nicht „Pfeile ziehen“)', /Autodarts bereit/.test(await page.locator('.lz-ad-lage').textContent()), await page.locator('.lz-ad-lage').textContent());
  /* Ohne Ziehen (Meldung verloren): der erste Dart der naechsten Aufnahme bucht die stehende. */
  await wirf('S20'); await wirf('S20'); await wirf('S20');
  check('drei Darts stehen (60)', (await gehalten()) === 'voll' && (await besuche()) === 1);
  boardState = { status: 'Throw', event: '', throws: [] }; await warte(350);   // leer, ohne "Takeout started"
  check('leere Liste zählt als Ziehen: gebucht (Rest 301)', (await besuche()) === 2 && (await rest()) === 301, (await besuche()) + ' / ' + (await rest()));
  /* Von Hand weiter: drei Darts, dann "Weiter" im Spielbild. */
  await wirf('T20'); await wirf('S1'); await wirf('S1');
  await page.locator('.lz-ad-halt [data-action="end-visit"]').click();
  await warte(150);
  check('„Weiter“ bucht die stehende Aufnahme (62, Rest 239)', (await besuche()) === 3 && (await rest()) === 239, (await besuche()) + ' / ' + (await rest()));
  await ziehe();
  check('das Ziehen danach bucht nichts dazu', (await besuche()) === 3 && (await rest()) === 239);
  /* Fuer den Rest des Ablaufs wieder auf 321 wie bisher. */
  await page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.splice(1); l.visits[0].s = 180; l.visits[0].k = [{ m: 3, n: 20 }, { m: 3, n: 20 }, { m: 3, n: 20 }]; D.save(); D.render(); });
  check('Rest 321', (await rest()) === 321, String(await rest()));

  neuesFormat = true;
  await wirf('S20'); await wirf('S1');
  check('neues Format: zwei Darts offen (Rest 300)', (await rest()) === 300 && (await besuche()) === 1);
  await ziehe();
  check('Ziehen nach zwei Darts füllt mit einem Fehlwurf auf', (await besuche()) === 2 && (await rest()) === 300, (await besuche()) + ' / ' + (await rest()));
  const letzte = await page.evaluate(() => { const l = window.__dart.activeLeg(window.__dart.currentMatch()); const v = l.visits[l.visits.length - 1]; return v.k.map((d) => d.m + 'x' + d.n).join(' '); });
  check('…als 0 gebucht', letzte === '1x20 1x1 1x0', letzte);

  /* Autodarts Desktop (am Dart-PC gemessen): die Position kommt in der App an. */
  desktopFormat = true;
  await wirf('T20');
  const desk = await page.evaluate(() => { const d = window.__dart.ui().darts[0]; return d ? { m: d.m, n: d.n, ax: d.ax, ay: d.ay } : null; });
  check('Autodarts Desktop: T20 kommt mit Position (coordsX/coordsY) an', desk && desk.m === 3 && desk.n === 20 && desk.ax === 0.0118 && desk.ay === 0.6059, JSON.stringify(desk));
  await ziehe();
  await page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.pop(); D.save(); D.render(); });
  desktopFormat = false;
  check('…Testaufnahme wieder weg (Rest 300)', (await rest()) === 300, String(await rest()));
  const sb = await page.evaluate(() => window.DartAutodarts.steuerBar());
  check('die App kennt die Befehle der Brücke', sb.indexOf('neustart') >= 0 && sb.indexOf('kalibrieren') >= 0, JSON.stringify(sb));
  await page.evaluate(() => new Promise((f) => window.DartAutodarts.steuern('kalibrieren', f)));
  check('Kalibrieren aus der App kommt bei Autodarts an', boardBefehle.join(',') === 'POST /api/config/calibration/auto', boardBefehle.join(','));

  /* Offenes Menue: der Dart wartet und wird danach gebucht, nicht verloren. */
  await page.evaluate(() => { window.__dart.ui().menu = true; window.__dart.render(); });
  await wirf('S5');
  check('bei offenem Menü wartet der Dart', (await page.evaluate(() => window.DartAutodarts.zustand().schlange)) === 1 && (await rest()) === 300);
  await page.evaluate(() => { window.__dart.ui().menu = false; window.__dart.render(); });
  await warte(400);
  check('Menü zu: der wartende Dart ist gebucht (Rest 295)', (await rest()) === 295 && (await page.evaluate(() => window.DartAutodarts.zustand().schlange)) === 0, String(await rest()));
  await ziehe();
  check('…und Ziehen füllt diese Aufnahme auf', (await besuche()) === 3 && (await rest()) === 295);

  /* Checkout: Rest auf 40 setzen, D20 beendet das Leg -> Dialog; die Darts
     des naechsten Legs warten, bis der Dialog zu ist. */
  await page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.push({ p: l.visits[0].p, s: 255, d: 3, b: false, c: false, o: 0 }); D.save(); D.render(); });
  check('Rest 40', (await rest()) === 40, String(await rest()));
  /* Fehlalarm: Autodarts nimmt einen Dart zurueck -> die App auch. */
  await wirf('S20'); await wirf('S7');
  check('zwei Darts offen (Rest 13)', (await rest()) === 13, String(await rest()));
  boardState = { status: 'Throw', event: 'Throw detected', throws: ['S20'] }; await warte(350);
  check('Autodarts nimmt S7 zurück: die App auch (Rest 20)', (await rest()) === 20, String(await rest()));
  await wirf('S10');
  check('der nächste echte Dart zählt als zweiter (Rest 10)', (await rest()) === 10 && (await page.evaluate(() => window.__dart.ui().darts.length)) === 2);
  await ziehe();
  check('Ziehen füllt auf, Rest 10', (await rest()) === 10 && (await page.evaluate(() => window.__dart.ui().darts.length)) === 0);
  /* Bust beim ersten Dart: weitere Darts derselben Aufnahme gehoeren zu nichts. */
  const vorBust = await besuche();
  await wirf('T20');
  check('T20 auf 10 ist Bust: steht bis zum Ziehen, Rest im Bild bleibt 10', (await gehalten()) === 'bust' && (await besuche()) === vorBust &&
    /Bust/.test(await page.locator('.lz-ad-halt').textContent()) && (await page.locator('.lz-karte.aktiv .lz-rest').textContent()).trim() === '10',
    (await gehalten()) + ' / ' + (await besuche()));
  await wirf('S5');
  check('der nächste Dart derselben Aufnahme wird nicht gebucht', (await page.evaluate(() => window.__dart.ui().darts.length)) === 1 && (await besuche()) === vorBust);
  await ziehe();
  check('Ziehen bucht den Bust (Rest 10)', (await besuche()) === vorBust + 1 && (await rest()) === 10 && !(await gehalten()), (await besuche()) + ' / ' + (await rest()));
  await wirf('D5');
  const ov = await page.evaluate(() => (window.__dart.ui().overlay || {}).type);
  check('D5 checkt: Leg-Dialog offen', ov === 'game-done' || ov === 'leg-done', String(ov));
  check('das Leg ist mit D5 gewonnen', await page.evaluate(() => { const l = window.__dart.currentMatch().legs[0]; const v = l.visits[l.visits.length - 1]; return v.c === true && v.d === 1; }));
  /* Session mit Autodarts (Julius 07.12.): der Knopf zaehlt 10 s herunter (22.12., vorher 30). */
  const uhr = await page.evaluate(() => { const k = document.querySelector('#overlay [data-action="ov-next-leg"] .leg-auto-uhr'); return k ? Number(k.textContent) : -1; });
  check('Session mit Autodarts: im Knopf läuft die Uhr ab 10', uhr >= 8 && uhr <= 10, String(uhr));
  await ziehe();
  check('das Ziehen nach dem Checkout startet das nächste Leg nicht', (await page.evaluate(() => (window.__dart.ui().overlay || {}).type)) === 'leg-done');
  /* Der erste Pfeil des neuen Legs schliesst den Dialog (Julius 22.12.). */
  await wirf('T20');
  check('der erste Pfeil startet das nächste Leg und zählt dort', await page.evaluate(() => !window.__dart.ui().overlay && window.__dart.currentMatch().legs.length === 2 && window.__dart.ui().darts.map((d) => d.v).join(',') === '60'),
    JSON.stringify(await page.evaluate(() => [(window.__dart.ui().overlay || {}).type, window.__dart.currentMatch().legs.length, window.__dart.ui().darts.map((d) => d.v).join(',')])));
  await wirf('S19');
  await warte(300);
  const leg2 = await page.evaluate(() => { const m = window.__dart.currentMatch(); return [m.legs.length, window.__dart.ui().darts.map((d) => d.v).join(',')]; });
  check('nach dem Dialog stehen beide im neuen Leg', leg2[0] === 2 && leg2[1] === '60,19', JSON.stringify(leg2));
  await ziehe();
  /* Ohne Tipp: nach Ablauf der Uhr startet das naechste Leg von selbst
     (hier auf gut eine Sekunde verkuerzt). */
  await page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.push({ p: l.visits[0].p, s: 382, d: 3, b: false, c: false, o: 0 }); D.save(); D.render(); });
  await wirf('D20');
  /* Nicht auf feste Wartezeiten bauen: unter Last tickt die Uhr im Browser
     spaeter (07.12.: mal rot, mal gruen). Drei Sekunden Frist, die Uhr muss
     dabei auf 2 herunterzaehlen, danach geht der Dialog von selbst zu. */
  const ov2 = await page.evaluate(() => { const o = window.__dart.ui().overlay; if (o) o.autoBis = Date.now() + 3000; return o && o.type; });
  check('Leg 2 gecheckt: Dialog offen', ov2 === 'leg-done', String(ov2));
  const uhrText = () => { const k = document.querySelector('#overlay .leg-auto-uhr'); return k ? k.textContent.trim() : ''; };
  const uhr2 = await page.waitForFunction(() => { const k = document.querySelector('#overlay .leg-auto-uhr'); return !!k && k.textContent.trim() === '2'; }, null, { timeout: 2500, polling: 50 }).then(() => true, () => false);
  check('…die Uhr zeigt die verbleibenden Sekunden', uhr2, 'Uhr: ' + await page.evaluate(uhrText));
  const zu = await page.waitForFunction(() => !window.__dart.ui().overlay && window.__dart.currentMatch().legs.length === 3, null, { timeout: 6000, polling: 100 }).then(() => true, () => false);
  check('nach Ablauf ist der Dialog zu, Leg 3 läuft', zu);
  await ziehe();
  check('kein Fehler bis hier', errors.length === 0, errors.join(' | '));

  console.log('\nNur eine Verbindung je Browser (Dart-PC 07.12.: sechs Hörer, Seite kam nicht durch)');
  {
    const hoerer = async () => (await (await fetch(`http://127.0.0.1:${BR_PORT}/status`)).json()).hoerer;
    const zweite = await ctx.newPage();
    zweite.on('pageerror', (e) => errors.push('zweite: ' + e));
    await zweite.goto(HERKUNFT + '/index.html');
    await zweite.waitForFunction(() => window.DartAutodarts && window.DartAutodarts.zustand().verbunden, null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => !window.DartAutodarts.zustand().verbunden, null, { timeout: 5000 }).catch(() => {});
    await warte(300);
    const z1 = await page.evaluate(() => window.DartAutodarts.zustand());
    check('zweiter Tab übernimmt, der erste trennt sich: genau ein Hörer', (await hoerer()) === 1 && !z1.verbunden && !z1.sperre &&
      await zweite.evaluate(() => window.DartAutodarts.zustand().verbunden), 'hoerer=' + (await hoerer()) + ' ' + JSON.stringify(z1));
    check('der wartende Tab sagt, wo die Verbindung ist', /anderem Fenster/.test(await page.evaluate(() => window.DartAutodarts.lage().text)));
    for (let i = 0; i < 4; i++) { await zweite.reload(); await zweite.waitForFunction(() => window.DartAutodarts && window.DartAutodarts.zustand().verbunden, null, { timeout: 5000 }).catch(() => {}); }
    await warte(300);
    check('viermal neu laden: weiter genau ein Hörer', (await hoerer()) === 1, 'hoerer=' + (await hoerer()));
    await zweite.close();
    await page.waitForFunction(() => window.DartAutodarts.zustand().verbunden, null, { timeout: 5000 }).catch(() => {});
    await warte(300);
    check('Tab zu: der wartende verbindet sich wieder, ein Hörer', (await page.evaluate(() => window.DartAutodarts.zustand().verbunden)) && (await hoerer()) === 1, 'hoerer=' + (await hoerer()));
  }

  console.log('\nKorrigieren und Wiedereinstieg (Julius 15.12.)');
  {
    const aufn = () => page.evaluate(() => { const l = window.__dart.activeLeg(window.__dart.currentMatch()); return l.visits.map((v) => v.s).join(','); });
    const raus = () => page.evaluate(() => window.__dart.action('to-tournament'));
    const rein = () => page.evaluate(() => window.__dart.action('resume'));
    let b0 = await besuche(), r0 = await rest();
    /* Zwei Darts, Spiel verlassen, draussen gezogen, wieder rein: die
       Aufnahme ist mit einem Fehlwurf gebucht, die naechsten drei zaehlen neu. */
    await wirf('S20'); await wirf('S1');
    await raus(); await warte(150);
    await ziehe();
    check('draußen gezogen: das Ziehen wartet auf die Aufnahme', (await page.evaluate(() => window.DartAutodarts.zustand().geparkt)) === 1);
    await rein(); await warte(300);
    check('wieder im Spiel: die Aufnahme ist mit dem Ziehen gebucht (21)', (await besuche()) === b0 + 1 && (await rest()) === r0 - 21 && (await page.evaluate(() => window.__dart.ui().darts.length)) === 0, (await besuche()) + ' / ' + (await rest()));
    await wirf('S5'); await wirf('S5'); await wirf('S5');
    check('die nächsten drei Darts sind eine eigene Aufnahme', (await gehalten()) === 'voll' && (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '5,5,5');
    await ziehe();
    /* Draussen geworfen: der Dart wartet und wird beim Wiederkommen gebucht. */
    b0 = await besuche(); r0 = await rest();
    await wirf('S2'); await raus(); await warte(150); await wirf('S2'); await rein(); await warte(300); await wirf('S2');
    check('draußen geworfener Dart zählt beim Wiederkommen mit (drei Darts, keiner zu viel)', (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '2,2,2', await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(',')));
    await ziehe();
    check('…gebucht als 6', (await besuche()) === b0 + 1 && (await rest()) === r0 - 6);
    /* Fehlerkennung beim Ziehen: ein "Dart" kommt, der Spieler nimmt ihn
       zurueck - Autodarts wird zurueckgesetzt, die drei echten zaehlen alle. */
    b0 = await besuche(); r0 = await rest(); boardBefehle.length = 0;
    await wirf('S7');
    await page.evaluate(() => window.__dart.letztenDartZurueck());
    await page.waitForFunction(() => window.DartAutodarts.zustand().bindung === null || window.DartAutodarts.zustand().bindung.verworfen === true, null, { timeout: 4000 }).catch(() => {});
    await warte(500);
    check('zurückgenommener Fehl-Dart: Autodarts wird zurückgesetzt', boardBefehle.join(',') === 'POST /api/reset', boardBefehle.join(','));
    check('…und das Leeren der Liste bucht nichts', (await besuche()) === b0 && (await page.evaluate(() => window.__dart.ui().darts.length)) === 0, String(await besuche()));
    await wirf('S3'); await wirf('S3'); await wirf('S3');
    check('danach zählen alle drei echten Darts', (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '3,3,3', await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(',')));
    await ziehe();
    check('…gebucht als 9', (await besuche()) === b0 + 1 && (await rest()) === r0 - 9, await aufn());
    /* Abpraller: ein Dart, dann ein Fehl-"Dart", zurueckgenommen; der
       dritte faellt heraus. Das Ziehen danach (Liste leer) bucht trotzdem. */
    b0 = await besuche(); r0 = await rest(); boardBefehle.length = 0;
    await wirf('S20'); await wirf('S7');
    await page.evaluate(() => window.__dart.letztenDartZurueck());
    await page.waitForFunction(() => { const b = window.DartAutodarts.zustand().bindung; return b && b.wartetNeu; }, null, { timeout: 4000 }).catch(() => {});
    check('zurückgesetzt, die Aufnahme (20) bleibt offen', boardBefehle.join(',') === 'POST /api/reset' && (await besuche()) === b0 && (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '20', boardBefehle.join(','));
    boardState = { status: 'Takeout in progress', event: 'Takeout started', throws: [] }; await warte(350);
    boardState = { status: 'Throw', event: '', throws: [] }; await warte(350);
    check('echtes Ziehen nach dem Zurücksetzen bucht die Aufnahme (20 + zwei Fehlwürfe)', (await besuche()) === b0 + 1 && (await rest()) === r0 - 20 && (await page.evaluate(() => window.__dart.ui().darts.length)) === 0, (await besuche()) + ' / ' + (await rest()));
    /* Bust korrigiert: die danach geworfenen Darts kommen doch noch. */
    await page.evaluate(() => { const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m), p = D.activePlayer(l, m); const r = D.remainingIn(l, p); l.visits.push({ p, s: r - 40, d: 3, b: false, c: false, o: 0 }); D.save(); D.render(); });
    b0 = await besuche(); boardBefehle.length = 0;
    await wirf('T20');
    check('Rest 40, T20: Bust steht', (await gehalten()) === 'bust');
    await wirf('S5'); await wirf('S5');
    check('…weitere Darts zählen erst nicht', (await page.evaluate(() => window.__dart.ui().darts.length)) === 1);
    await page.evaluate(() => { const D = window.__dart; D.letztenDartZurueck(); D.spielDart(1, 20); });
    await warte(500);
    check('Bust von Hand auf 20 korrigiert: die zwei Fünfer kommen nach (Rest 10)', (await rest()) === 10 && (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '20,5,5' && boardBefehle.length === 0,
      (await rest()) + ' ' + (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) + ' ' + boardBefehle.join(','));
    await ziehe();
    check('…gebucht', (await besuche()) === b0 + 1 && (await rest()) === 10);
    /* Wert korrigiert (gleich viele Darts): kein Zuruecksetzen. */
    boardBefehle.length = 0;
    await wirf('S9');
    await page.evaluate(() => { const D = window.__dart; D.letztenDartZurueck(); D.spielDart(3, 9); });
    await warte(1600);
    check('Wert von Hand korrigiert: Autodarts bleibt, wie es ist', boardBefehle.length === 0 && (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '27', boardBefehle.join(','));
    await wirf('S9'); await wirf('S9'); await ziehe();
    /* Der Tastatur-Knopf oben rechts: unter Autodarts von Hand und zurueck. */
    await page.locator('[data-action="game-fern"]:visible').first().click(); await warte(150);
    check('Tastatur-Knopf: von Hand korrigieren (Tastenfeld, Zurück zu Autodarts)', await page.locator('.lz-eingabe-darts [data-action="ad-zurueck"]').isVisible() && !(await page.evaluate(() => window.__dart.ui().turnier)));
    await page.locator('[data-action="game-fern"]:visible').first().click(); await warte(150);
    check('…nochmal: wieder Autodarts', await page.locator('#lz-spiel.lz-adk .lz-adk-brett button.lz-ad-lage').isVisible());
    await wirf('S4');
    check('…und Autodarts bucht weiter', (await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','))) === '4');
    await ziehe();
  }
  {
    const u = () => page.evaluate(() => window.__dart.ui().darts.length);
    let b1 = await besuche(), r1 = await rest();
    if ((await u()) > 0) { await ziehe(); b1 = await besuche(); r1 = await rest(); }
    boardBefehle.length = 0;
    await wirf('S1'); await wirf('S2'); await wirf('S1');   // Rest ist hier 6
    await page.evaluate(() => { window.__dart.action('ad-korrigieren'); window.__dart.letztenDartZurueck(); });
    await ziehe(); await warte(3600);
    await page.evaluate(() => window.__dart.action('ad-zurueck')); await warte(300);
    check('X01: gezogen und lange korrigiert: 3 gebucht, kein Zurücksetzen', (await besuche()) === b1 + 1 && (await rest()) === r1 - 3 && boardBefehle.length === 0, (await besuche()) + ' ' + (await rest()) + ' vorher ' + b1 + ' ' + r1 + ' ' + boardBefehle.join(','));
    await wirf('S1');
    check('X01: …der nächste Dart gehört zur nächsten Aufnahme', (await u()) === 1);
    await page.keyboard.press('k'); await warte(100); const h1 = await page.evaluate(() => window.__dart.vonHand());
    await page.keyboard.press('k'); await warte(100);
    check('X01: Taste K hin und zurück', h1 && !(await page.evaluate(() => window.__dart.vonHand())));
    await ziehe();
  }
  console.log('\nX01 ohne Scheibe: Karten füllen das Bild, Pfeile in der Karte (Julius 27.12.)');
  {
    const u = () => page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','));
    if ((await page.evaluate(() => window.__dart.ui().darts.length)) > 0) await ziehe();
    /* DRT-169 (v329): am Desktop gilt die Karten-Ansicht fuer jede Spielerzahl; allein und zu dritt
       steht rechts die Scheibe, zu zweit und ab vier keine. */
    const ohne = await page.evaluate(() => { const b = document.getElementById('lz-spiel'); return { adk: b.classList.contains('lz-adk'), brett: b.classList.contains('lz-adk-mit-brett'), scheibe: b.querySelectorAll('.lz-ad-scheibe').length, n: window.__dart.currentMatch().p.length }; });
    check('allein: Karten-Ansicht mit der Scheibe rechts', ohne.adk && ohne.brett && ohne.scheibe === 1 && ohne.n === 1, JSON.stringify(ohne));
    /* Rest wieder 321, damit nichts ueberwirft. */
    await page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.splice(1); l.visits[0].s = 180; l.visits[0].b = false; l.visits[0].c = false; D.save(); D.render(); });
    const bild = () => page.evaluate(() => { const q = (s) => document.querySelectorAll('#lz-spiel ' + s).length; return { adk: document.querySelector('#lz-spiel').classList.contains('lz-adk'), scheibe: q('.g-scheibe') + q('.lz-ad-scheibe'), felder: q('.lz-karte.aktiv .lz-k-pfeile .lz-pf'), geworfen: q('.lz-karte.aktiv .lz-k-pfeile .lz-pf.geworfen'), lage: q('button.lz-ad-lage'), kopf: q('.lz-kopf button.lz-ad-lage'), unten: q('.lz-ad-pfeile') + q('[data-action="ad-reset"]') + q('[data-action="ad-korrigieren"]'),
      mitte: (() => { const l = document.querySelector('#lz-spiel .lz-adk-brett button.lz-ad-lage'), s = document.querySelector('#lz-spiel .lz-adk-brett .g-scheibe'); if (!l || !s) return null; const a = l.getBoundingClientRect(), c = s.getBoundingClientRect(); return Math.round(Math.abs((a.left + a.right) / 2 - (c.left + c.right) / 2)); })(),
      chip: [...document.querySelectorAll('.ad-chip')].filter((c) => c.offsetParent !== null && getComputedStyle(c).display !== 'none').length }; });
    let b = await bild();
    check('1280 x 800: drei leere Felder in der Karte des Werfers, genau ein Autodarts-Feld mittig über der Scheibe, keins im Kopf, kein schwebender Chip, nichts unter der Scheibe', b.adk && b.scheibe >= 1 && b.felder === 3 && b.geworfen === 0 && b.lage === 1 && b.kopf === 0 && b.mitte !== null && b.mitte <= 2 && b.chip === 0 && b.unten === 0 && (await rest()) === 321, JSON.stringify(b) + ' ' + (await rest()));
    const lageBox = await page.locator('#lz-spiel .lz-ad-lage').boundingBox();
    check('…der Knopf ist mindestens 44 px hoch', lageBox && lageBox.height >= 43.5, JSON.stringify(lageBox));
    /* Ab 2400 px (34 Zoll, seit v337): dieselben Karten mit Scheibe; ist das Fenster dafuer nicht flach
       genug fuer die Grossanzeige (2560 x 1440), gilt das auch allein. Zurueck auf 1280 wechselt nichts. */
    await page.setViewportSize({ width: 2560, height: 1440 }); await warte(300);
    b = await bild();
    check('ab 2400 px Breite (34 Zoll): Karten mit Scheibe, die Aufnahme nur in der Karte, nichts unter der Scheibe', b.adk && b.scheibe >= 1 && b.felder === 3 && b.kopf === 0 && b.unten === 0, JSON.stringify(b));
    await page.setViewportSize({ width: 1280, height: 800 }); await warte(300);
    check('…und darunter bleibt die Karten-Ansicht vom Desktop', (await bild()).adk && !(await page.evaluate(() => document.body.classList.contains('z34'))));

    /* Stehende Aufnahme: Feld antippen, D20 waehlen. Das Ziehen wartet solange. */
    const b0 = await besuche();
    boardBefehle.length = 0;
    await wirf('T20'); await wirf('S20'); await wirf('S1');
    b = await bild();
    check('drei Würfe füllen die drei Felder, die Aufnahme steht (81, Pfeile ziehen, Weiter)', b.geworfen === 3 && (await gehalten()) === 'voll' &&
      /81/.test(await page.locator('.lz-karte.aktiv .lz-ad-halt').textContent()) && await page.locator('.lz-karte.aktiv .lz-ad-halt [data-action="end-visit"]').isVisible(), JSON.stringify(b));
    await tippe('#lz-spiel .lz-karte.aktiv .lz-k-pfeile .lz-pf:nth-child(2)');
    check('Tipp auf das zweite Feld: Einzel-Darts-Eingabe, Pfeil 2 ist das Ziel', await page.locator('.lz-eingabe-darts .lz-ziffern').isVisible() &&
      (await page.evaluate(() => { const z = document.querySelectorAll('#lz-spiel .lz-eingabe-darts .lz-pf.ziel'); return z.length === 1 && z[0].getAttribute('data-nr') === '2' && window.__dart.vonHand(); })));
    await ziehe(); await warte(300);
    check('gezogen, während das Feld offen ist: noch nichts gebucht', (await besuche()) === b0 && (await u()) === '60,20,1', (await besuche()) + ' ' + (await u()));
    await tippe('#lz-spiel .lz-ziffern button.mult[data-mult="2"]');
    await tippe('#lz-spiel .lz-ziffern button.zahl[data-num="20"]');
    await warte(500);
    const letzteK = await page.evaluate(() => { const l = window.__dart.activeLeg(window.__dart.currentMatch()); const v = l.visits[l.visits.length - 1]; return v.s + ':' + (v.k || []).map((d) => d.m + 'x' + d.n).join(' '); });
    check('Double 20 ersetzt genau diesen Pfeil; das wartende Ziehen bucht 101 (Rest 220)', (await besuche()) === b0 + 1 && (await rest()) === 220 && letzteK === '101:3x20 2x20 1x1' && !(await page.evaluate(() => window.__dart.vonHand())),
      (await besuche()) + ' ' + (await rest()) + ' ' + letzteK);
    check('…zurück in der Ansicht ohne Scheibe, Autodarts wurde nicht zurückgesetzt', (await bild()).adk && boardBefehle.length === 0, boardBefehle.join(','));

    /* Laufende Aufnahme: ersten Pfeil ersetzen, Autodarts zaehlt danach weiter. */
    await wirf('S5'); await wirf('S5');
    await tippe('#lz-spiel .lz-karte.aktiv .lz-k-pfeile .lz-pf:nth-child(1)');
    await tippe('#lz-spiel .lz-ziffern button.mult[data-mult="3"]');
    await tippe('#lz-spiel .lz-ziffern button.zahl[data-num="5"]');
    await warte(200);
    check('laufende Aufnahme: Pfeil 1 auf T5, Pfeil 2 bleibt (Rest 200)', (await u()) === '15,5' && (await rest()) === 200 && (await besuche()) === b0 + 1 && (await bild()).adk, (await u()) + ' ' + (await rest()));
    await wirf('S1');
    check('…der dritte Pfeil kommt wieder von Autodarts', (await u()) === '15,5,1' && (await gehalten()) === 'voll', await u());
    /* In der Eingabe: Zurueck loescht von hinten, dann neu eintippen. */
    await tippe('#lz-spiel .lz-karte.aktiv .lz-k-pfeile .lz-pf:nth-child(3)');
    await tippe('#lz-spiel .lz-ziffern [data-action="undo"]');
    check('Zurück in der Eingabe nimmt den letzten Pfeil, das Ziel verfällt', (await u()) === '15,5' && (await page.locator('#lz-spiel .lz-pf.ziel').count()) === 0 && (await page.evaluate(() => window.__dart.vonHand())), await u());
    await tippe('#lz-spiel .lz-ziffern button.zahl[data-num="3"]');
    check('…und die nächste Taste ist der dritte Pfeil', (await u()) === '15,5,3', await u());
    await page.evaluate(() => window.__dart.action('ad-zurueck')); await warte(100);
    await ziehe(); await warte(3400);
    check('Ziehen bucht 23 (Rest 197)', (await besuche()) === b0 + 2 && (await rest()) === 197, (await besuche()) + ' ' + (await rest()));
    if ((await page.evaluate(() => window.__dart.ui().darts.length)) > 0) await ziehe();

    /* Korrektur, die ueberwirft: Rest 40, 20 10 5 geworfen, Pfeil 1 war die T20. */
    {
      const l0 = await besuche();
      await page.evaluate(() => { const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m); l.visits.push({ p: D.activePlayer(l, m), s: 157, d: 3, b: false, c: false, o: 0 }); D.save(); D.render(); });
      for (const spaet of [false, true]) {
        boardBefehle.length = 0;
        await wirf('S20'); await wirf('S10'); await wirf('S5');
        await tippe('#lz-spiel .lz-karte.aktiv .lz-k-pfeile .lz-pf:nth-child(1)');
        await tippe('#lz-spiel .lz-ziffern button.mult[data-mult="3"]');
        await tippe('#lz-spiel .lz-ziffern button.zahl[data-num="20"]');
        await warte(150);
        const halt = await page.locator('.lz-karte.aktiv .lz-ad-halt').textContent().catch(() => '');
        check('Pfeil 1 auf T20 bei Rest 40' + (spaet ? ' (spät gezogen)' : '') + ': Bust steht, Rest im Bild bleibt 40', (await gehalten()) === 'bust' && (await u()) === '60' && /Bust/.test(halt) &&
          (await page.locator('.lz-karte.aktiv .lz-rest').textContent()).trim() === '40', (await gehalten()) + ' ' + (await u()) + ' ' + halt);
        const vor = await besuche();
        if (spaet) await warte(1800);
        await ziehe(); await warte(400);
        const lv = await page.evaluate(() => { const l = window.__dart.activeLeg(window.__dart.currentMatch()); const v = l.visits[l.visits.length - 1]; return v.b + ':' + v.s + ':' + v.d; });
        check('…Ziehen bucht ihn als Bust (0 Punkte, drei Darts), Rest 40' + (spaet ? ' – auch nach dem Abgleich mit Autodarts (' + boardBefehle.join(',') + ')' : ''), (await besuche()) === vor + 1 && lv === 'true:0:3' && (await rest()) === 40 && !(await gehalten()),
          (await besuche()) + ' ' + lv + ' ' + (await rest()) + ' ' + boardBefehle.join(','));
      }
      await wirf('S1'); 
      check('…danach zählt Autodarts normal weiter (Rest 39)', (await u()) === '1' && (await rest()) === 39, (await u()) + ' ' + (await rest()));
      await ziehe();
      /* Kritik 27.12.: Vertipper bei der Korrektur ueberwirft, die Berichtigung holt die spaeteren Pfeile zurueck. */
      {
        if ((await page.evaluate(() => window.__dart.ui().darts.length)) > 0) { await ziehe(); await warte(400); }
        const karten = await page.locator('#lz-spiel .lz-karte').count();
        for (let k = 0; k < karten; k++) {
          const r = await rest();
          await page.evaluate((s) => { const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m); l.visits.push({ p: D.activePlayer(l, m), s: s, d: 3, b: false, c: false, o: 0 }); D.save(); D.render(); }, r - 50);
        }
        const r50 = await rest();
        await wirf('S10'); await wirf('S10'); await wirf('S10');
        await tippe('#lz-spiel .lz-karte.aktiv .lz-k-pfeile .lz-pf:nth-child(1)');
        /* Julius 27.12.: das Tastenfeld kommt als Popup, die Karten bleiben stehen; nur ein Autodarts-Feld. */
        const pop = await page.evaluate(() => { const b = document.getElementById('lz-spiel'), p = b.querySelector('.lz-adk-pop .lz-eingabe'), c = document.querySelector('.ad-chip'); const r = p && p.getBoundingClientRect();
          return { adk: b.classList.contains('lz-adk'), pop: !!p, drin: !!r && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, ziel: !!b.querySelector('.lz-karte.aktiv .lz-pf.ziel'), chip: !!c && getComputedStyle(c).display !== 'none' && !c.classList.contains('hand') }; });
        check('Feld antippen: Tastenfeld als Popup über den Karten, ganz im Bild, Feld markiert, kein zweiter Autodarts-Chip', pop.adk && pop.pop && pop.drin && pop.ziel && !pop.chip, JSON.stringify(pop));
        if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
        await tippe('#lz-spiel .lz-ziffern button.mult[data-mult="3"]');
        await tippe('#lz-spiel .lz-ziffern button.zahl[data-num="20"]');
        await warte(150);
        const bustDa = await gehalten();
        await tippe('#lz-spiel .lz-karte.aktiv .lz-k-pfeile .lz-pf:nth-child(1)');
        await tippe('#lz-spiel .lz-ziffern button.zahl[data-num="10"]');
        await warte(150);
        const bild = await page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','));
        const vorK = await besuche();
        await ziehe(); await warte(400);
        const lvK = await page.evaluate(() => { const l = window.__dart.activeLeg(window.__dart.currentMatch()); const v = l.visits[l.visits.length - 1]; return v.b + ':' + v.s + ':' + v.d; });
        check('Rest 50, 10/10/10: Feld 1 auf T20 vertippt (Bust), zurück auf 10 – alle drei Pfeile zählen wieder (30 gebucht)', r50 === 50 && bustDa === 'bust' && bild === '10,10,10' && (await besuche()) === vorK + 1 && lvK === 'false:30:3',
          r50 + ' ' + bustDa + ' ' + bild + ' ' + lvK);
      }
      await page.evaluate((n) => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.splice(n); D.save(); D.render(); }, l0);
      check('…Testaufnahmen wieder weg (Rest 197)', (await rest()) === 197, String(await rest()));
    }

    /* Das Menue hinter der Lage. */
    boardBefehle.length = 0;
    await tippe('#lz-spiel .lz-ad-lage');
    const menue = await page.evaluate(() => [...document.querySelectorAll('#overlay .lz-adl-knopf b')].map((x) => x.textContent).join('|'));
    check('Tipp auf „Autodarts bereit“: Zurücksetzen, Kalibrieren, Erkennung neu starten, Aufnahme korrigieren', menue === 'Autodarts zurücksetzen|Kalibrieren|Erkennung neu starten|Aufnahme korrigieren' &&
      /Autodarts bereit/.test(await page.locator('#overlay .lz-adl-lage').textContent()), menue);
    await wirf('S2');
    check('bei offenem Menü wartet ein Dart', (await page.evaluate(() => window.DartAutodarts.zustand().schlange)) === 1 && (await u()) === '');
    await page.keyboard.press('Escape'); await warte(400);
    check('Esc schließt das Menü, der Dart ist gebucht', !(await page.evaluate(() => window.__dart.ui().overlay)) && (await u()) === '2', await u());
    await ziehe();
    await page.keyboard.press('a'); await warte(150);
    check('Taste A öffnet das Menü, der erste Knopf ist markiert', (await page.evaluate(() => (window.__dart.ui().overlay || {}).type)) === 'ad-lage' &&
      (await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-action'))) === 'ad-reset');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await warte(500);
    check('Pfeil runter und Enter: Kalibrieren kommt bei Autodarts an, das Menü ist zu', boardBefehle.join(',') === 'POST /api/config/calibration/auto' && !(await page.evaluate(() => window.__dart.ui().overlay)), boardBefehle.join(','));
    boardBefehle.length = 0;
    await tippe('#lz-spiel .lz-ad-lage');
    await tippe('#overlay [data-action="ad-reset"]'); await warte(500);
    check('„Autodarts zurücksetzen“ aus dem Menü', boardBefehle.some((x) => /\/api\/reset$/.test(x)) && !(await page.evaluate(() => window.__dart.ui().overlay)), boardBefehle.join(','));
    await tippe('#lz-spiel .lz-ad-lage');
    await tippe('#overlay [data-action="ad-korrigieren"]');
    check('„Aufnahme korrigieren“ aus dem Menü: Eingabe von Hand', (await page.evaluate(() => window.__dart.vonHand() && !window.__dart.ui().overlay)) && await page.locator('.lz-eingabe-darts .lz-ziffern').isVisible());
    await page.evaluate(() => window.__dart.action('ad-zurueck')); await warte(200);
    boardBefehle.length = 0;

    /* Das Drei-Punkte-Menue des Spiels traegt "Aufnahme korrigieren" (statt des Links unter der Scheibe). */
    await page.evaluate(() => window.__dart.action('game-menu')); await warte(150);
    check('Drei-Punkte-Menü: „Aufnahme korrigieren“ ist ein Eintrag', await page.locator('#game-menu-overlay [data-action="ad-korrigieren"]').isVisible());
    await page.locator('#game-menu-overlay [data-action="ad-korrigieren"]').click(); await warte(150);
    check('…und führt in die Eingabe von Hand, das Menü ist zu', await page.evaluate(() => window.__dart.vonHand() && !window.__dart.ui().menu));
    await page.evaluate(() => window.__dart.action('ad-zurueck')); await warte(200);
    boardBefehle.length = 0;
    /* Zu viert: links die Liste, rechts die Buehne des Werfers. */
    const merk = await page.evaluate(() => { const S = window.__dart.state(); return JSON.parse(JSON.stringify({ game: S.game, lineup: S.lineup, profiles: S.profiles, mode: S.mode })); });
    await page.evaluate(() => { const D = window.__dart, S = D.state();
      ['Anna', 'Bernd', 'Carla', 'Dieter'].forEach((name, i) => { if (!S.profiles.some((p) => p.id === 'p_vier' + i)) S.profiles.push({ id: 'p_vier' + i, name, hue: i * 80 }); });
      S.lineup = [0, 1, 2, 3].map((i) => 'p_vier' + i); S.game = null; D.save(); D.setScreen('setup'); });
    await page.locator('[data-action="set-mode"][data-value="quick"]').click();
    await page.locator('[data-action="start-game"]').click(); await warte(300);
    for (let i = 0; i < 10 && await page.evaluate(() => window.__dart.state().screen === 'bulloff'); i++) {
      await page.evaluate(() => { const q = (s) => [...document.querySelectorAll('#screen-bulloff ' + s)].filter((x) => x.offsetParent && !x.disabled); const k = q('[data-action="order-pick"]:not([aria-pressed="true"])')[0] || q('[data-action="start-order"]')[0]; if (k) k.click(); });
      await warte(150);
    }
    await warte(400);
    await wirf('T20'); await wirf('S19');
    const vier = await page.evaluate(() => { const R = (e) => e.getBoundingClientRect(), k = [...document.querySelectorAll('#lz-spiel .lz-karte')], r = k.map(R);
      const l = [...new Set(r.map((x) => Math.round(x.left)))], t = [...new Set(r.map((x) => Math.round(x.top)))];
      const flaeche = (r.reduce((a, x) => a + x.width * x.height, 0) + R(document.querySelector('#lz-spiel .lz-buehne')).width * R(document.querySelector('#lz-spiel .lz-buehne')).height) / (window.innerWidth * window.innerHeight);
      const a = document.querySelector('#lz-spiel .lz-buehne'), ar = R(a), ak = document.querySelector('#lz-spiel .lz-karte.aktiv');
      const drin = [...a.querySelectorAll('.lz-b-name, .lz-b-rest, .lz-k-zeile, .lz-k-pfeile, .lz-pf')].every((e) => { const x = R(e); return x.left >= ar.left - 0.5 && x.right <= ar.right + 0.5 && x.top >= ar.top - 0.5 && x.bottom <= ar.bottom + 0.5; });
      return { screen: window.__dart.state().screen, n: k.length, spalten: l.length, zeilen: t.length, flaeche: Math.round(flaeche * 100), scheibe: document.querySelectorAll('#lz-spiel .g-scheibe').length,
        imBild: r.every((x) => x.left >= 0 && x.top >= 0 && x.right <= window.innerWidth + 0.5 && x.bottom <= window.innerHeight + 0.5), drin,
        pfeile: [...a.querySelectorAll('.lz-k-pfeile .lz-pf b')].map((x) => x.textContent.trim()).join(' '), aufn: a.querySelector('.lz-k-zeile .lz-neu.laeuft').textContent.trim(), wort: /Aufnahme/.test(a.textContent), rest: a.querySelector('.lz-b-rest').textContent.trim(), restListe: ak.querySelector('.lz-rest').textContent.trim(),
        andere: document.querySelectorAll('#lz-spiel .lz-karte .lz-k-pfeile').length, restPx: Math.round(R(a.querySelector('.lz-b-rest')).height), rechts: ar.left >= Math.max(...r.map((x) => x.right)) - 0.5,
        namen: k.map((x) => x.querySelector('.lz-k-name b').textContent.trim()).join(','), lage: document.querySelectorAll('#lz-spiel .lz-kopf button.lz-ad-lage').length, lagen: document.querySelectorAll('#lz-spiel button.lz-ad-lage').length }; });
    check('zu viert: links die Liste (vier Plätze untereinander), rechts die Bühne des Werfers, ohne Scheibe, das Autodarts-Feld einmal im Kopf, alles im Bild', vier.screen === 'game' && vier.n === 4 && vier.spalten === 1 && vier.zeilen === 4 && vier.rechts && vier.scheibe === 0 && vier.lage === 1 && vier.lagen === 1 && vier.imBild && vier.drin && vier.flaeche >= 75, JSON.stringify(vier));
    check('…Würfe, Summe und Rest stehen auf der Bühne (T20 19 –, 79, 422), die Liste zeigt nur Name und Rest', vier.pfeile === 'T20 19 –' && vier.aufn === '79' && !vier.wort && vier.rest === '422' && vier.restListe === '422' && vier.andere === 0 && vier.restPx >= 150, JSON.stringify(vier));
    const plaetze = vier.namen;

    /* Julius 27.12., zweite Runde: die Karte am Wurf ist groesser, beim Wechsel gleiten die Spuren,
       letzte Aufnahmen in jeder Karte, Finish-Kacheln blau, Popup wie das Tastenfeld. */
    {
      const karten = () => page.evaluate(() => [...document.querySelectorAll('#lz-spiel .lz-karte')].map((k) => { const r = k.getBoundingClientRect(); return { a: k.classList.contains('aktiv'), name: k.querySelector('.lz-k-name b').textContent.trim(), top: Math.round(r.top), f: Math.round(r.width * r.height), neu: (k.querySelector('.lz-auf .lz-neu') || {}).textContent || '', alt: [...k.querySelectorAll('.lz-auf .lz-alt span:not(.lz-geist)')].map((s) => s.textContent).join(' ') }; }));
      let k = await karten();
      const gross = (k) => { const a = k.find((x) => x.a); return !!a && k.filter((x) => !x.a).every((x) => a.f >= x.f * 1.25); };
      check('der Platz des Werfers ist deutlich größer als jeder andere (Fläche mindestens 1,25-fach)', k[0].a && gross(k), JSON.stringify(k));
      const kachel = await page.evaluate(() => { const p = document.querySelector('#lz-spiel .lz-buehne .lz-k-pfeile .lz-pf'), n = document.querySelector('#lz-spiel .lz-karte:not(.aktiv) .lz-neu, #lz-spiel .lz-kopf .lz-rund'); const r = p.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), b: Math.round(p.querySelector('b').getBoundingClientRect().height) }; });
      check('…die drei Kacheln sind groß (mindestens 100 x 100 px, Schrift ab 48 px)', kachel.w >= 100 && kachel.h >= 100 && kachel.b >= 48, JSON.stringify(kachel));
      await wirf('S1'); await warte(200);
      await ziehe(); await warte(150);
      const lauf1 = await page.evaluate(() => { const u = window.__dart.ui().adkLauf; return u ? { seit: u.seit, aktiv: u.aktiv, von: Object.keys(u.von).length } : null; });
      k = await karten();
      check('Spielerwechsel: die Spuren gleiten von der alten Aufteilung los (adkLauf), die zweite Karte ist am Wurf, jeder bleibt an seinem Platz', !!lauf1 && k[1].a && !k[0].a && k.map((x) => x.name).join(',') === plaetze && k.every((x, i) => i === 0 || x.top > k[i - 1].top), JSON.stringify(lauf1) + ' ' + JSON.stringify(k) + ' ' + plaetze);
      await wirf('S20'); await warte(100);
      const lauf2 = await page.evaluate(() => { const u = window.__dart.ui().adkLauf; return u ? u.seit : null; });
      check('…ein Dart startet den Übergang nicht neu', lauf2 === null || (lauf1 && lauf2 === lauf1.seit), lauf2 + ' ' + (lauf1 && lauf1.seit));
      await warte(700);
      k = await karten();
      check('…danach ist die zweite Karte die große, die erste zeigt ihre Aufnahme (80)', k[1].a && gross(k) && k[0].neu.trim() === '80', JSON.stringify(k));
      await wirf('S20'); await wirf('S20'); await ziehe(); await warte(100);
      for (let s = 0; s < 2; s++) { await wirf('S20'); await wirf('S5'); await wirf('S1'); await ziehe(); await warte(100); }
      await warte(700);
      /* Wieder der Erste: Rest auf 121 stellen, T20 - der Rest des Finish-Wegs als blaue Vorgabe. */
      await page.evaluate(() => { const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m), p = D.activePlayer(l, m); const v = l.visits.filter((x) => x.p === p)[0]; v.s = 501 - 121 - 80 + v.s; D.save(); D.render(); });
      await wirf('T20'); await warte(300);
      k = await karten();
      const blau = await page.evaluate(() => { const box = document.getElementById('lz-spiel'); const s = document.createElement('i'); s.style.color = 'var(--t-blau)'; box.appendChild(s); const soll = getComputedStyle(s).color; s.remove();
        const v = [...document.querySelectorAll('#lz-spiel .lz-buehne .lz-k-pfeile .lz-pf.vorgabe')]; return { soll, n: v.length, text: v.map((e) => e.querySelector('b').textContent).join(' '), farben: v.map((e) => getComputedStyle(e.querySelector('b')).color), rand: v.length ? getComputedStyle(v[0]).boxShadow : '' }; });
      check('Finish-Weg: die offenen Kacheln sind die Vorgabe in unserem Blau (' + blau.text + ')', blau.n === 2 && blau.farben.every((f) => f === blau.soll) && blau.rand !== 'none', JSON.stringify(blau));
      check('…in der Karte des Werfers stehen auch seine letzten Aufnahmen, die jüngste groß (' + k[0].neu + ')', k[0].a && k[0].neu.trim() !== '' && (await page.evaluate(() => { const a = document.querySelector('#lz-spiel .lz-karte.aktiv'), n = a.querySelector('.lz-auf .lz-neu'), w = document.querySelector('#lz-spiel .lz-buehne .lz-k-wurf'), r = a.getBoundingClientRect(), x = n.getBoundingClientRect(); return !!w && x.bottom <= r.bottom + 0.5 && x.left >= r.left && x.height >= 43.5; })), JSON.stringify(k));
      /* Popup zur Feld-Korrektur. */
      await tippe('#lz-spiel .lz-buehne .lz-k-pfeile .lz-pf:nth-child(1)');
      const pop = await page.evaluate(() => { const p = document.querySelector('#lz-spiel .lz-adk-pop .lz-eingabe'); if (!p) return {}; const t = p.querySelector('.lz-ziffern button.zahl'), r = p.getBoundingClientRect();
        return { titel: (p.querySelector('.lz-ed-kopf h3') || {}).textContent, meldung: !!p.querySelector('.lz-meldung'), popBg: getComputedStyle(p).backgroundColor, tasteBg: getComputedStyle(t).backgroundColor, fokus: p.contains(document.activeElement), dialog: p.parentElement.getAttribute('role') === 'dialog',
          klein: [...p.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height < 43.5).length, imBild: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, karten: document.querySelectorAll('#lz-spiel.lz-adk .lz-karte').length }; });
      check('Popup: „Pfeil 1 korrigieren“, keine leere Meldungszeile, Tasten mit eigener Fläche, Fokus im Dialog, alles ab 44 px', pop.titel === 'Pfeil 1 korrigieren' && !pop.meldung && pop.popBg !== pop.tasteBg && pop.tasteBg !== 'rgba(0, 0, 0, 0)' && pop.fokus && pop.dialog && pop.klein === 0 && pop.imBild && pop.karten === 4, JSON.stringify(pop));
      await page.keyboard.press('Escape'); await warte(150);
      const u1 = await page.evaluate(() => [!!document.querySelector('.lz-adk-pop'), window.__dart.vonHand(), window.__dart.ui().darts.map((d) => d.v).join(',')].join('|'));
      check('Esc schließt das Popup, die Aufnahme bleibt', u1 === 'false|false|60', u1);
      await tippe('#lz-spiel .lz-buehne .lz-k-pfeile .lz-pf:nth-child(1)');
      await page.mouse.click(6, 794); await warte(150);
      const u2 = await page.evaluate(() => [!!document.querySelector('.lz-adk-pop'), window.__dart.vonHand(), window.__dart.ui().darts.map((d) => d.v).join(',')].join('|'));
      check('…ein Tipp daneben (am Bildrand) auch', u2 === 'false|false|60', u2);
      await tippe('#lz-spiel .lz-buehne .lz-k-pfeile .lz-pf:nth-child(1)');
      await tippe('#lz-spiel .lz-adk-pop .lz-ziffern button.zahl[data-num="19"]'); await warte(150);
      const u3 = await page.evaluate(() => [!!document.querySelector('.lz-adk-pop'), window.__dart.ui().darts.map((d) => d.v).join(','), document.querySelector('#lz-spiel .lz-karte.aktiv .lz-rest').textContent.trim()].join('|'));
      check('…und eine Taste im Popup ersetzt den Pfeil (19, Rest 102)', u3 === 'false|19|102', u3);
      /* Bust mit Effekt: Rest 102, T20 T20 ueberwirft. */
      await wirf('T20'); await wirf('T20'); await warte(100);
      const bust = await page.evaluate(() => { const h = document.querySelector('#lz-spiel .lz-buehne .lz-ad-halt.bust'); return { da: !!h, frisch: !!h && h.classList.contains('frisch'), anim: !!h && getComputedStyle(h.querySelector('b')).animationName, weiter: !!h && !!h.querySelector('[data-action="end-visit"]'), text: h ? h.textContent : '' }; });
      check('Bust kommt mit Effekt (adk-bust), danach „Pfeile ziehen“ und „Weiter“', (await gehalten()) === 'bust' && bust.da && bust.frisch && bust.anim === 'adk-bust' && bust.weiter && /Pfeile ziehen/.test(bust.text), JSON.stringify(bust));
      await warte(800); await page.evaluate(() => window.__dart.render());
      check('…und läuft nur einmal (nach 0,8 s ohne „frisch“)', await page.evaluate(() => { const h = document.querySelector('#lz-spiel .lz-buehne .lz-ad-halt.bust'); return !!h && !h.classList.contains('frisch'); }));
    }
    await ziehe();
    await page.evaluate((m) => { const D = window.__dart, S = D.state(); S.game = m.game; S.lineup = m.lineup; S.profiles = m.profiles; S.mode = m.mode; D.save(); D.setScreen('game'); }, merk);
    await warte(300);
    check('zurück im Spiel von vorher (Rest 195)', (await rest()) === 195 && (await page.evaluate(() => window.__dart.ui().darts.length)) === 0, String(await rest()));
  }
  console.log('\nJede Spielart: korrigieren, zurück, zurücksetzen (Julius 16.12.)');
  {
    const offen = () => page.evaluate(() => window.__dart.offeneAufnahme());
    const schl = () => page.evaluate(() => window.__dart.aufnahmeSchluessel());
    const hand = () => page.evaluate(() => window.__dart.vonHand());
    const chipText = async () => { await warte(200); return (await page.locator('.ad-chip').textContent()).trim(); };
    const sicht = (sel) => page.locator(sel).first().isVisible();
    const zurueckDart = () => page.evaluate(() => window.__dart.action('undo-game'));
    const vorherSpiel = await page.evaluate(() => { const S = window.__dart.state(); return JSON.parse(JSON.stringify({ game: S.game, mode: S.mode, lineup: S.lineup, screen: S.screen })); });
    const SCHEIBE = { cricket: '.ck-ad-scheibe', rtw: '#screen-rtw .rw2-ad-scheibe', finisher: '#screen-finisher .rw2-ad-scheibe', kaiwen: '#screen-kaiwen .rw2-ad-scheibe', hunter: '#screen-hunter.hu-ad #hu-scheibe' };
    const MENUE = { cricket: '#cricket-menu-overlay', rtw: '#rtw-menu-overlay', finisher: '#fin-menu-overlay', kaiwen: '#kw-menu-overlay', hunter: '#hu-menu-overlay' };
    for (const art of ['cricket', 'rtw', 'finisher', 'kaiwen', 'hunter']) {
      /* DRT-169: am Desktop steht "Aufnahme korrigieren" im Drei-Punkte-Menue, "Zuruecksetzen" hinter dem Autodarts-Feld. */
      const korrMenue = async () => { await page.evaluate(() => window.__dart.action('game-menu')); await warte(120); await page.locator(MENUE[art] + ' [data-action="ad-korrigieren"]').click(); };
      await page.evaluate((art) => {
        const D = window.__dart, S = D.state();
        D.ui().overlay = null; D.ui().menu = false;
        S.game = null; S.mode = art; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
        D.setScreen('setup'); D.action('start-game');
        S.game.started = true;   // das Ausbullen ueberspringen
        if (art === 'finisher') S.game.rounds[0].zahl = 100;
        D.setScreen(art);
      }, art);
      await warte(2600);
      check(art + ': Spiel läuft mit der Scheibe', (await page.evaluate(() => window.__dart.state().screen)) === art && await sicht(SCHEIBE[art]) && (await offen()) === 0, await schl());
      /* Zuruecksetzen von Hand mitten in der Aufnahme: nichts wird aufgefuellt. */
      boardBefehle.length = 0;
      const s0 = await schl();
      await wirf('S5');
      {
        const eins = await page.evaluate((art) => { const s = document.getElementById('screen-' + art), q = (x) => s.querySelectorAll(x).length;
          return { feld: q('button.lz-ad-lage'), links: q('[data-action="ad-reset"]') + q('.rw2-ad-korr') + q('.ck-ad-korr'), chip: [...document.querySelectorAll('.ad-chip')].filter((c) => getComputedStyle(c).display !== 'none').length }; }, art);
        check(art + ': genau ein Autodarts-Feld im Spielbild, kein schwebender Chip, keine Links unter der Scheibe', eins.feld === 1 && eins.links === 0 && eins.chip === 0, JSON.stringify(eins));
        await page.locator('#screen-' + art + ' button.lz-ad-lage').first().click(); await warte(150);
        check(art + ': Tipp auf das Feld öffnet das Menü (Zurücksetzen, Kalibrieren, Erkennung neu starten)', (await page.locator('#overlay [data-action="ad-reset"]').isVisible()) && (await page.locator('#overlay [data-action="ad-steuern"]').count()) === 2);
        await page.locator('#overlay [data-action="ad-reset"]').click();
      }
      await warte(500);
      check(art + ': „Autodarts zurücksetzen“ setzt zurück, der Dart bleibt stehen', boardBefehle.join(',') === 'POST /api/reset' && (await offen()) === 1 && (await schl()) === s0, boardBefehle.join(',') + ' ' + (await offen()));
      await wirf('S5'); await wirf('S7');
      check(art + ': danach zählen die nächsten zwei, die Aufnahme ist voll', (await offen()) === 0 && (await schl()) !== s0, String(await offen()));
      {
        /* Dritter Dart falsch: korrigieren, zurueck ueber die Aufnahmegrenze, neu. */
        await korrMenue(); await warte(150);
        check(art + ': „Aufnahme korrigieren“ im Drei-Punkte-Menü zeigt die Tasten, darüber „Zurück zu Autodarts“', (await hand()) && !(await sicht(SCHEIBE[art])) && !/Zurück/.test(await chipText()) && await sicht('#screen-' + art + ' .ad-zurueck-knopf'), await chipText());
        await zurueckDart(); await warte(100);
        check(art + ': Zurück über die Aufnahmegrenze: zwei Darts offen, Tasten bleiben', (await offen()) === 2 && (await schl()) === s0 && await hand(), (await offen()) + ' ' + (await schl()));
        await page.evaluate(() => window.__dart.spielDart(1, 5)); await warte(200);
        check(art + ': Aufnahme steht: von selbst wieder Autodarts', !(await hand()) && await sicht(SCHEIBE[art]) && !/Zurück/.test(await chipText()) && (await offen()) === 0);
        await ziehe();
        check(art + ': Ziehen danach füllt nichts auf', (await offen()) === 0);
      }
      /* Ein Dart zu viel erkannt: zuruecknehmen, zu Autodarts zurueck - es zaehlt neu. */
      boardBefehle.length = 0;
      const s1 = await schl();
      await wirf('S5'); await wirf('S5'); await wirf('S7');
      { await korrMenue(); await warte(100); }
      await zurueckDart();
      {
        /* Hochkant hat Cricket ueber den Tasten keinen Platz: da ist es der Knopf oben. */
        const groesse = page.viewportSize();
        if (art === 'cricket') {
          await page.setViewportSize({ width: 390, height: 844 });
          check('cricket hochkant: der Knopf oben wird „Zurück zu Autodarts“ (44 px)', /Zurück zu Autodarts/.test(await chipText()) && (await page.locator('.ad-chip').boundingBox()).height >= 44 && !(await sicht('#screen-cricket .ad-zurueck-knopf')), await chipText());
          await page.locator('.ad-chip').click();
        } else await page.locator('#screen-' + art + ' .ad-zurueck-knopf').first().click();
        await warte(150); if (art === 'cricket') { await page.setViewportSize(groesse); await warte(100); }
        check(art + ': „Zurück zu Autodarts“ führt zur Scheibe', !(await hand()) && await sicht(SCHEIBE[art])); }
      await page.waitForFunction(() => { const b = window.DartAutodarts.zustand().bindung; return b && b.wartetNeu; }, null, { timeout: 6000 }).catch(() => {});
      check(art + ': zurückgenommener dritter Dart setzt Autodarts zurück', boardBefehle.join(',') === 'POST /api/reset' && (await offen()) === 2 && (await schl()) === s1, boardBefehle.join(',') + ' ' + (await offen()));
      await wirf('S5');
      check(art + ': der echte dritte Dart zählt', (await offen()) === 0 && (await schl()) !== s1, (await offen()) + ' ' + (await schl()));
      await ziehe();
      const korr = async () => { { await korrMenue(); await warte(100); } };
      const beide = async (was, s) => {
        /* Der Naechste wirft: genau ein Dart in einer NEUEN Aufnahme. */
        await wirf('S1');
        check(art + ': ' + was + ': der nächste Dart zählt beim Nächsten', (await offen()) === 1 && (await schl()) !== s, (await offen()) + ' ' + (await schl()) + ' statt ' + s);
        await ziehe();
      };
      {
        /* Falschen Dart weg, gleich gezogen, dann lange bei den Tasten (Prüfer 16.12.). */
        const s3 = await schl();
        await wirf('S5'); await wirf('S7'); await korr(); await zurueckDart();
        boardBefehle.length = 0;
        await ziehe(); await warte(3600);
        check(art + ': schon gezogen: Autodarts wird nicht mehr zurückgesetzt', boardBefehle.length === 0, boardBefehle.join(','));
        { await page.evaluate(() => window.__dart.action('ad-zurueck')); await warte(300); }
        await beide('gezogen und lange korrigiert', s3);
        /* Dasselbe, aber das Spiel wird dabei verlassen. */
        const s4 = await schl();
        await wirf('S5'); await wirf('S7'); await korr(); await zurueckDart(); await ziehe();
        await page.evaluate(() => window.__dart.setScreen('setup')); await warte(300);
        await page.evaluate((art) => window.__dart.setScreen(art), art); await warte(400);
        await beide('gezogen und Spiel verlassen', s4);
        /* Neu geladen, waehrend drei Pfeile stecken und einer falsch war. */
        const s5 = await schl();
        await wirf('S5'); await wirf('S5'); await wirf('S7'); await korr(); await zurueckDart(); await warte(250);
        await page.reload();
        await page.waitForFunction(() => window.__dart && window.DartAutodarts && window.DartAutodarts.zustand().verbunden, null, { timeout: 8000 });
        if ((await page.evaluate(() => window.__dart.state().screen)) !== art) await page.evaluate((art) => window.__dart.setScreen(art), art);
        await page.waitForFunction(() => { const b = window.DartAutodarts.zustand().bindung; return b && b.wartetNeu; }, null, { timeout: 6000 }).catch(() => {});
        await wirf('S5');
        check(art + ': neu geladen: Autodarts zählt neu, der richtige dritte Dart kommt an', (await offen()) === 0 && (await schl()) !== s5, (await offen()) + ' ' + (await schl()));
        await ziehe(); await beide('neu geladen', s5);
        /* Der Naechste hat schon geworfen, dann zurueck in die vorige Aufnahme. */
        const s6 = await schl();
        await wirf('S5'); await wirf('S5'); await wirf('S7'); await ziehe();
        const s7 = await schl();
        await wirf('S1'); await korr(); await zurueckDart(); await zurueckDart();
        check(art + ': zweimal zurück: vorige Aufnahme mit zwei Darts', (await offen()) === 2 && (await schl()) === s6, (await offen()) + ' ' + (await schl()));
        await page.evaluate(() => window.__dart.action('ad-zurueck'));
        await warte(2000); await wirf('S5');
        check(art + ': …der nächste Dart füllt sie, danach ist der andere dran', (await offen()) === 0 && (await schl()) === s7, (await offen()) + ' ' + (await schl()));
        await ziehe(); await beide('nach der vorigen Aufnahme', s6);
        for (const weg of ['erst ziehen', 'gleich werfen']) {
          const s8 = await schl();
          await wirf('S5'); await wirf('S5'); await wirf('S7'); await ziehe();
          const s9 = await schl();
          await wirf('S1');
          await page.evaluate(() => { window.__dart.action('undo-game'); }); await page.evaluate(() => { window.__dart.action('undo-game'); });
          if (weg === 'erst ziehen') {
            await warte(2000); await ziehe();
            check(art + ': vorige Aufnahme, der Nächste zieht seinen Pfeil: nichts wird aufgefüllt', (await offen()) === 2 && (await schl()) === s8, (await offen()) + ' ' + (await schl()));
            await wirf('S5');
            check(art + ': …und der dritte Dart schließt sie ab', (await offen()) === 0 && (await schl()) === s9, (await offen()) + ' ' + (await schl()));
            await ziehe(); await beide('Scheibe frei gemacht', s8);
          } else {
            await wirf('S5'); await wirf('S1');
            check(art + ': vorige Aufnahme, sofort weitergeworfen: beide Darts zählen richtig', (await offen()) === 1 && (await schl()) === s9, (await offen()) + ' ' + (await schl()));
            await warte(1800); await ziehe();
          }
        }
      }
      {
        /* Taste K hin und zurueck, Entf nimmt beim Korrigieren einen Pfeil. */
        await wirf('S5'); await page.keyboard.press('k'); await warte(80);
        const k1 = await hand(); await page.keyboard.press('Delete'); await warte(80);
        const k2 = await offen(); await page.keyboard.press('k'); await warte(80);
        check(art + ': Taste K: Korrigieren und zurück, Entf nimmt den Pfeil weg', k1 && k2 === 0 && !(await hand()), k1 + ' ' + k2);
        await warte(1800); await ziehe();
        if ((await offen()) > 0) { await page.evaluate(() => window.__dart.aufnahmeAuffuellen && window.__dart.aufnahmeAuffuellen()); await warte(100); }
        /* Pfeile gezogen, waehrend noch korrigiert wird: keine Fehlwuerfe. */
        const s2 = await schl();
        await wirf('S5'); await wirf('S7');
        await korrMenue(); await warte(100);
        await ziehe();
        check(art + ': Ziehen während der Korrektur füllt nicht auf', (await offen()) === 2 && (await schl()) === s2 && await hand(), String(await offen()));
        await page.locator('#screen-' + art + ' .ad-zurueck-knopf').first().click(); await warte(350);
        check(art + ': zurück zu Autodarts schließt die gezogene Aufnahme ab', (await offen()) === 0 && (await schl()) !== s2 && !(await hand()) && await sicht(SCHEIBE[art]), String(await offen()));
        /* Verlassen mitten im Korrigieren: beim Wiederkommen steht Autodarts. */
        await korrMenue(); await warte(100);
        await page.evaluate((art) => { const D = window.__dart; D.setScreen('setup'); D.setScreen(art); }, art); await warte(250);
        check(art + ': Spiel verlassen und zurück: Autodarts, nicht die Tasten', !(await hand()) && await sicht(SCHEIBE[art]));
      }
    }
    console.log('\nDesktop-Ansichten je Spielart (DRT-169, v329)');
    {
      const profVorher = await page.evaluate(() => JSON.parse(JSON.stringify(window.__dart.state().profiles)));
      const starte = async (art, n) => {
        await page.evaluate(([art, n]) => { const D = window.__dart, S = D.state();
          ['Anna', 'Bernd', 'Carla', 'Dieter'].forEach((name, i) => { if (!S.profiles.some((p) => p.id === 'p_desk' + i)) S.profiles.push({ id: 'p_desk' + i, name, hue: i * 80 }); });
          D.ui().overlay = null; D.ui().menu = false; S.game = null; S.mode = art; S.lineup = [0, 1, 2, 3].slice(0, n).map((i) => 'p_desk' + i);
          D.save(); D.setScreen('setup');
          if (art !== 'quick') { D.action('start-game'); S.game.started = true; if (art === 'finisher') S.game.rounds[0].zahl = 40; D.setScreen(art); } }, [art, n]);
        if (art === 'quick') {
          await page.locator('[data-action="set-mode"][data-value="quick"]').click();
          await page.locator('[data-action="start-game"]').click(); await warte(300);
          for (let i = 0; i < 10 && await page.evaluate(() => window.__dart.state().screen === 'bulloff'); i++) {
            await page.evaluate(() => { const q = (s) => [...document.querySelectorAll('#screen-bulloff ' + s)].filter((x) => x.offsetParent && !x.disabled); const k = q('[data-action="order-pick"]:not([aria-pressed="true"])')[0] || q('[data-action="start-order"]')[0] || q('[data-action="pick-starter"]')[0]; if (k) k.click(); });
            await warte(150);
          }
          await warte(400);
        } else await warte(2600);
      };
      const chips = () => page.evaluate(() => [...document.querySelectorAll('.ad-chip')].filter((c) => getComputedStyle(c).display !== 'none').length);
      /* X01 zu zweit: keine Scheibe, zwei Boxen nebeneinander, je drei Kacheln. */
      await starte('quick', 2);
      await wirf('T20');
      const zwei = await page.evaluate(() => { const b = document.getElementById('lz-spiel'), k = [...b.querySelectorAll('.lz-karte')], r = k.map((x) => x.getBoundingClientRect());
        if (!b.querySelector('.lz-karte.aktiv .lz-rest')) return { fehlt: true, n: k.length };
        return { adk: b.classList.contains('lz-adk'), scheibe: b.querySelectorAll('.g-scheibe').length, n: k.length, neben: r.length === 2 && Math.abs(r[0].top - r[1].top) < 1 && r[1].left >= r[0].right,
          kacheln: k.map((x) => x.querySelectorAll('.lz-k-pfeile .lz-pf').length).join(','), erste: (b.querySelector('.lz-karte.aktiv .lz-k-pfeile .lz-pf b') || {}).textContent, wartet: b.querySelectorAll('.lz-karte:not(.aktiv) .lz-k-wurf.wartet').length,
          kopf: b.querySelectorAll('.lz-kopf button.lz-ad-lage').length, lagen: b.querySelectorAll('button.lz-ad-lage').length, restPx: Math.round(b.querySelector('.lz-karte.aktiv .lz-rest').getBoundingClientRect().height),
          imBild: r.every((x) => x.left >= 0 && x.top >= 0 && x.right <= innerWidth + 0.5 && x.bottom <= innerHeight + 0.5) }; });
      check('X01 zu zweit: keine Scheibe, zwei Boxen nebeneinander, je drei Kacheln unter dem Rest (beim Werfer T20), Autodarts-Feld einmal im Kopf', zwei.adk && zwei.scheibe === 0 && zwei.n === 2 && zwei.neben && zwei.kacheln === '3,3' && zwei.erste === 'T20' && zwei.wartet === 1 && zwei.kopf === 1 && zwei.lagen === 1 && zwei.restPx >= 150 && zwei.imBild && (await chips()) === 0, JSON.stringify(zwei));
      /* Zweite Runde (Julius 27.12.): oben Schnitt und Darts, statt "Aufnahme 60" die Reihe der Aufnahmen, die laufende vorn. */
      const reihe = () => page.evaluate(() => [...document.querySelectorAll('#lz-spiel .lz-karte')].map((k) => { const n = k.querySelector('.lz-k-zeile .lz-auf .lz-neu'), al = [...k.querySelectorAll('.lz-k-zeile .lz-auf .lz-alt span:not(.lz-geist)')], h = k.querySelector('.lz-ad-halt'), kr = k.getBoundingClientRect(), nm = k.querySelector('.lz-k-name').getBoundingClientRect(), w = k.querySelector('.lz-k-werte'), wr = w && w.getBoundingClientRect(), p = k.querySelector('.lz-k-pfeile').getBoundingClientRect();
        return { a: k.classList.contains('aktiv'), neu: n ? n.textContent.trim() : '', lauf: !!n && n.classList.contains('laeuft'), neuPx: n ? Math.round(parseFloat(getComputedStyle(n).fontSize)) : 0, altPx: al[0] ? Math.round(parseFloat(getComputedStyle(al[0]).fontSize)) : 0, alt: al.map((s) => s.textContent.trim()).join(' '),
          ueber: !!n && n.getBoundingClientRect().bottom <= p.top + 1, wort: /Aufnahme/.test(k.textContent), werte: [...k.querySelectorAll('.lz-k-werte .lz-wert')].map((x) => x.querySelector('span').textContent.trim() + '=' + x.querySelector('b').textContent.trim()).join('|'),
          oben: !!wr && wr.top < nm.bottom && wr.right <= kr.right && wr.left >= nm.left, halt: h ? h.textContent.trim() : '', haltZahl: h && h.querySelector('b') ? getComputedStyle(h.querySelector('b')).display : '' }; }));
      let rz = await reihe();
      check('X01 zu zweit: oben neben dem Namen Leg-Schnitt und Darts (180,0 und 1), kein Wort „Aufnahme“, die laufende Aufnahme (60) steht groß über den Kacheln', rz[0].a && /Ø Leg=180,0\|Darts=1$/.test(rz[0].werte) && /Darts=0$/.test(rz[1].werte) && rz[0].oben && rz[1].oben && !rz[0].wort && !rz[1].wort && rz[0].lauf && rz[0].neu === '60' && rz[0].ueber && rz[0].neuPx >= 40, JSON.stringify(rz));
      await wirf('S20');
      rz = await reihe();
      check('…sie zählt mit dem nächsten Dart hoch (80, Darts 2)', rz[0].neu === '80' && /Darts=2$/.test(rz[0].werte), JSON.stringify(rz[0]));
      await wirf('S20'); await warte(150);
      rz = await reihe();
      check('…steht die Aufnahme bis zum Ziehen: 100 vorn, daneben nur „Pfeile ziehen“ und „Weiter“ (die Summe nicht doppelt)', rz[0].neu === '100' && /Pfeile ziehen/.test(rz[0].halt) && rz[0].haltZahl === 'none', JSON.stringify(rz[0]));
      await ziehe(); await warte(150);
      /* Dritte Runde (Julius 27.12.): beide Boxen gleich breit, die Reihe mittig unter dem Rest wie in der Liga-Ansicht. */
      const lage = () => page.evaluate(() => [...document.querySelectorAll('#lz-spiel .lz-karte')].map((k) => { const kr = k.getBoundingClientRect(), a = k.querySelector('.lz-k-zeile .lz-auf'), el = a ? [...a.querySelectorAll('.lz-neu, .lz-alt span:not(.lz-geist)')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0) : [];
        const li = el.length ? Math.min(...el.map((r) => r.left)) : 0, re = el.length ? Math.max(...el.map((r) => r.right)) : 0;
        return { b: Math.round(kr.width), n: el.length, versatz: el.length ? Math.round((li + re) / 2 - (kr.left + kr.right) / 2) : null, neuLinks: el.length ? el[0].left <= li + 0.5 : null, lauf: !!k.querySelector('.lz-neu.laeuft'), fluss: a ? getComputedStyle(a).justifyContent : '' }; }));
      let lg = await lage();
      check('X01 zu zweit: beide Boxen sind gleich breit, auch die des Werfers (' + lg.map((x) => x.b).join(' / ') + ' px)', lg.length === 2 && Math.abs(lg[0].b - lg[1].b) <= 1, JSON.stringify(lg));
      check('…vor dem ersten Dart steht beim Werfer noch keine laufende Aufnahme, beim Ersten seine 100 mittig in der Box', !lg[1].lauf && lg[0].n === 1 && Math.abs(lg[0].versatz) <= 2 && lg[0].fluss === 'center', JSON.stringify(lg));
      await wirf('S5'); await warte(150);
      rz = await reihe();
      check('…nach dem Ziehen zeigt die Box des Ersten seine 100, beim Zweiten läuft die 5', !rz[0].a && rz[0].neu === '100' && !rz[0].lauf && rz[1].a && rz[1].lauf && rz[1].neu === '5', JSON.stringify(rz));
      await wirf('S5'); await wirf('S5'); await ziehe(); await warte(150);
      await wirf('S1'); await warte(150);
      rz = await reihe();
check('…in der zweiten Aufnahme steht die laufende (1) vorn größer, die vorige (100) kleiner dahinter', rz[0].a && rz[0].neu === '1' && rz[0].alt === '100' && rz[0].neuPx > rz[0].altPx && rz[0].altPx >= 18, JSON.stringify(rz[0]));
      await warte(700);
      lg = await lage();
      check('…die Reihe steht mittig in der Box, die neue links, die ältere rechts daneben (Versatz ' + lg[0].versatz + ' px), die Boxen bleiben gleich breit', lg[0].n === 2 && Math.abs(lg[0].versatz) <= 2 && lg[0].neuLinks && Math.abs(lg[0].b - lg[1].b) <= 1, JSON.stringify(lg));
      await wirf('S1'); await wirf('S1');
      await ziehe();
      /* X01 zu dritt: Scheibe bleibt, die Karten untereinander auf hoechstens der halben Breite. */
      await starte('quick', 3);
      await wirf('T20');
      const drei = await page.evaluate(() => { const b = document.getElementById('lz-spiel'), k = [...b.querySelectorAll('.lz-karte')], r = k.map((x) => x.getBoundingClientRect()), s = b.querySelector('.lz-adk-brett .g-scheibe').getBoundingClientRect();
        return { brett: b.classList.contains('lz-adk-mit-brett'), scheiben: b.querySelectorAll('.g-scheibe').length, unter: r.every((x, i) => i === 0 || (x.top >= r[i - 1].bottom && Math.abs(x.left - r[0].left) < 1)), halb: Math.max(...r.map((x) => x.right)) <= innerWidth * 0.55,
          aktGross: r[0].height >= r[1].height * 1.25, kacheln: b.querySelectorAll('.lz-karte.aktiv .lz-k-pfeile .lz-pf').length, andere: b.querySelectorAll('.lz-karte:not(.aktiv) .lz-k-pfeile').length, unten: b.querySelectorAll('.lz-ad-pfeile, [data-action="ad-reset"], [data-action="ad-korrigieren"]').length,
          scheibePx: Math.round(Math.min(s.width, s.height)), lagen: b.querySelectorAll('button.lz-ad-lage').length, ueber: b.querySelectorAll('.lz-adk-brett button.lz-ad-lage').length }; });
      check('X01 zu dritt: Scheibe rechts (mindestens 500 px), drei Karten untereinander auf der halben Breite, Kacheln nur beim Werfer, nichts unter der Scheibe', drei.brett && drei.scheiben === 1 && drei.unter && drei.halb && drei.aktGross && drei.kacheln === 3 && drei.andere === 0 && drei.unten === 0 && drei.scheibePx >= 500 && drei.lagen === 1 && drei.ueber === 1, JSON.stringify(drei));
      /* Zweite Runde: der Rest steht bei allen rechts an derselben Stelle und springt beim Wechsel nicht nach links. */
      const reste = () => page.evaluate(() => [...document.querySelectorAll('#lz-spiel .lz-karte')].map((k) => { const kr = k.getBoundingClientRect(), r = k.querySelector('.lz-rest').getBoundingClientRect(), p = k.querySelector('.lz-k-pfeile'), pr = p && p.getBoundingClientRect(), n = k.querySelector('.lz-k-zeile .lz-neu');
        return { a: k.classList.contains('aktiv'), rechts: Math.round(kr.right - r.right), oben: Math.round(r.top + r.height / 2 - kr.top), links: Math.round(r.left - kr.left), breit: Math.round(kr.width), h: Math.round(r.height), unter: pr ? pr.top >= r.bottom - 1 : null, neu: n ? n.textContent.trim() : '', wort: /Aufnahme/.test(k.textContent) }; }));
      const gleich = (x) => x.every((k) => Math.abs(k.rechts - x[0].rechts) <= 3 && k.links > k.breit * 0.4) && Math.max(...x.map((k) => k.oben)) - Math.min(...x.map((k) => k.oben)) <= 40;
      let r3 = await reste();
      check('X01 zu dritt: der Rest steht bei allen drei Karten rechts an derselben Stelle (beim Werfer höchstens größer), die Kacheln darunter, die laufende Aufnahme (60) darüber, kein Wort „Aufnahme“', r3[0].a && gleich(r3) && r3[0].unter === true && r3[0].h >= r3[1].h && r3[0].neu === '60' && r3.every((k) => !k.wort), JSON.stringify(r3));
      await wirf('S20'); await wirf('S20'); await ziehe(); await warte(900);
      await wirf('S20'); await warte(150);
      r3 = await reste();
      check('…nach dem Spielerwechsel genauso: der Zweite ist am Wurf, kein Rest ist nach links gesprungen', r3[1].a && !r3[0].a && gleich(r3) && r3[1].unter === true && r3[1].neu === '20', JSON.stringify(r3));
      await wirf('S1'); await wirf('S1');
      await ziehe();
      /* Cricket zu viert: keine Scheibe, vier feste Spalten; oben Name und beim Werfer die Aufnahme, die Punkte unter Bull. */
      await starte('cricket', 4);
      await wirf('T20');
      const ck4 = await page.evaluate(() => { const g = document.getElementById('cricket-grid'), k = [...g.querySelectorAll('.cr-card')], a = g.querySelector('.cr-card.act'), ar = a.getBoundingClientRect();
        const auf = [...a.querySelectorAll('.ck-k-auf .ck-slot')];
        return { ohne: g.classList.contains('ad-ohne-brett'), scheibe: g.querySelectorAll('.ck-ad-scheibe, .g-scheibe').length, karten: k.length, auf: auf.length, erste: auf[0] ? auf[0].textContent.trim() : '', drin: auf.every((e) => { const x = e.getBoundingClientRect(); return x.left >= ar.left - 0.5 && x.right <= ar.right + 0.5 && x.bottom <= ar.bottom + 0.5; }),
          lagen: document.querySelectorAll('#screen-cricket button.lz-ad-lage').length, marke: g.querySelectorAll('.cr-mark.m3').length,
          unterName: auf.length ? auf[0].getBoundingClientRect().top >= a.querySelector('.pblock').getBoundingClientRect().bottom - 1 : false, aufH: auf.length ? Math.round(auf[0].getBoundingClientRect().height) : 0,
          ptsOben: [...g.querySelectorAll('.cr-card .ck-pts-gross')].filter((e) => e.getBoundingClientRect().height > 0).length,
          pkt: (() => { const p = [...g.querySelectorAll('.ck-pkt')].map((e) => e.getBoundingClientRect()), bull = [...g.querySelectorAll('.cr-num')].pop().getBoundingClientRect(), ks = k.map((e) => e.getBoundingClientRect());
            return { n: p.filter((x) => x.height > 0).length, unterBull: p.every((x) => x.top >= bull.bottom - 1), spalte: p.every((x, i) => Math.abs(x.left - ks[i].left) < 2), px: Math.round(parseFloat(getComputedStyle(g.querySelector('.ck-pkt')).fontSize)), h: Math.round(p[0].height), zeileH: Math.round([...g.querySelectorAll('.cr-num')].pop().getBoundingClientRect().height), imBild: p.every((x) => x.bottom <= innerHeight + 0.5) }; })() }; });
      check('Cricket zu viert: keine Scheibe, vier Spalten, ein Autodarts-Feld; oben nur Name und MPR, beim Werfer darunter die drei Kästchen der Aufnahme (T20, mindestens 44 px hoch)', ck4.ohne && ck4.scheibe === 0 && ck4.karten === 4 && ck4.auf === 3 && /20/.test(ck4.erste) && ck4.drin && ck4.unterName && ck4.aufH >= 44 && ck4.ptsOben === 0 && ck4.lagen === 1 && ck4.marke === 1 && (await chips()) === 0, JSON.stringify(ck4));
      check('…die Punkte stehen in einer eigenen Zeile unter Bull, je Spieler in seiner Spalte; die Zeile ist so hoch wie die anderen (' + ck4.pkt.h + ' / ' + ck4.pkt.zeileH + ' px)', ck4.pkt.n === 4 && ck4.pkt.unterBull && ck4.pkt.spalte && ck4.pkt.px >= 24 && Math.abs(ck4.pkt.h - ck4.pkt.zeileH) <= 2 && ck4.pkt.imBild, JSON.stringify(ck4.pkt));
      await wirf('S1'); await wirf('S1'); await ziehe();
      const ck4b = await page.evaluate(() => { const g = document.getElementById('cricket-grid'), k = [...g.querySelectorAll('.cr-card')]; return { akt: k.findIndex((x) => x.classList.contains('act')), namen: k.map((x) => x.querySelector('.pname').textContent.trim()).join(',') }; });
      check('…nach der Aufnahme ist der Zweite am Wurf, die Spalten bleiben an ihrem Platz', ck4b.akt === 1 && ck4b.namen === 'Anna,Bernd,Carla,Dieter', JSON.stringify(ck4b));
      /* Round the World zu dritt: Name, Treffer je Runde, Zahl; Punkte der Spieler auf der Scheibe. */
      await starte('rtw', 3);
      const rw = await page.evaluate(() => { const s = document.getElementById('screen-rtw'), q = (x) => s.querySelectorAll(x).length, b = s.querySelector('.rw2-ad-scheibe .g-scheibe').getBoundingClientRect();
        return { karten: q('.rw3-karte'), alt: q('.rw2-werte') + q('.rtw-kz') + q('.rw2-unten'), marken: q('.rw3-marke'), kacheln: q('.rw3-karte.act .rw3-pfeile .rw2-pfeil'), andere: q('.rw3-karte:not(.act) .rw3-pfeile'), unten: q('#rtw-pad .rw2-pfeile') + q('.rw2-ad-fuss'),
          klein: [...s.querySelectorAll('.rw3-name small')].map((e) => e.textContent.trim()).join('|'), scheibePx: Math.round(Math.min(b.width, b.height)), zielPx: Math.round(s.querySelector('.rw3-karte.act .rw3-ziel').getBoundingClientRect().height) }; });
      check('RTW zu dritt: je Spieler Name, „Treffer je Runde“ und die Zahl groß, keine Station/Darts/Treffer und keine Kennzahlen, drei Punkte auf der Scheibe (mindestens 500 px), Kacheln beim Werfer', rw.karten === 3 && rw.alt === 0 && rw.marken === 3 && rw.kacheln === 3 && rw.andere === 0 && rw.unten === 0 && /^Treffer je Runde/.test(rw.klein) && rw.scheibePx >= 500 && rw.zielPx >= 80 && (await chips()) === 0, JSON.stringify(rw));
      /* Finisher zu dritt (zweite Runde): die Zahl bleibt bei allen rechts, die Kacheln klappen darunter auf. */
      await starte('finisher', 3);
      const fn3 = () => page.evaluate(() => [...document.querySelectorAll('#fin-board .fn3-karte')].map((k) => { const kr = k.getBoundingClientRect(), r = k.querySelector('.rest').getBoundingClientRect(), f = k.querySelector('.fn3-felder'), fr = f && f.getBoundingClientRect();
        return { a: k.classList.contains('active'), rechts: Math.round(kr.right - r.right), links: Math.round(r.left - kr.left), breit: Math.round(kr.width), oben: Math.round(r.top + r.height / 2 - kr.top), unter: fr ? fr.top >= r.top + r.height * 0.8 && fr.bottom <= kr.bottom + 0.5 && fr.height >= 44 : null, ueberlappt: fr ? Math.round(r.bottom - fr.top) : 0 }; }));
      const fnGleich = (x) => x.length === 3 && x.every((k) => Math.abs(k.rechts - x[0].rechts) <= 3 && k.links > k.breit * 0.4) && Math.max(...x.map((k) => k.oben)) - Math.min(...x.map((k) => k.oben)) <= 40;
      let f3 = await fn3();
      check('Finisher zu dritt: die Zahl steht bei allen drei Karten rechts an derselben Stelle, beim Werfer die Kacheln darunter', f3[0].a && fnGleich(f3) && f3[0].unter === true, JSON.stringify(f3));
      await wirf('S1'); await wirf('S1'); await wirf('S1'); await ziehe(); await warte(600);
      f3 = await fn3();
      check('…nach dem Spielerwechsel genauso: der Zweite ist am Wurf, die Zahl ist nicht nach links gesprungen', f3[1].a && !f3[0].a && fnGleich(f3) && f3[1].unter === true, JSON.stringify(f3));
      /* Finisher allein: Wuerfe in den Kacheln, die neue Zahl bleibt beim Wuerfeln verdeckt. */
      await starte('finisher', 1);
      await wirf('S8'); await warte(150);
      const fn1 = await page.evaluate(() => { const s = document.getElementById('screen-finisher'), k = [...s.querySelectorAll('#fin-hint .fk')];
        return { fn3: s.classList.contains('fn3'), kacheln: k.length, erste: k[0] ? k[0].textContent.trim() : '', knopf: k[0] ? k[0].getAttribute('data-action') : '', vorgabe: k[1] ? k[1].textContent.trim() : '', unten: s.querySelectorAll('#fin-pad .rw2-pfeile, .rw2-ad-fuss, .fn2-pad-kopf').length, rest: s.querySelector('.fn3-karte.active .rest').textContent.trim() }; });
      check('Finisher: der Wurf (8) füllt die erste Kachel der Spielerbox und lässt sich antippen, daneben die Vorgabe (D16), nichts unter der Scheibe', fn1.fn3 && fn1.kacheln === 3 && fn1.erste === '8' && fn1.knopf === 'fn-ad-korrigieren' && fn1.vorgabe === 'D16' && fn1.unten === 0 && fn1.rest === '32', JSON.stringify(fn1));
      await wirf('D16');
      await page.waitForFunction(() => document.getElementById('fin-roller').classList.contains('roll'), null, { timeout: 5000 }).catch(() => {});
      const rollt = await page.evaluate(() => { const s = document.getElementById('screen-finisher'), r = s.querySelector('.fn3-karte .rest'), z = s.querySelector('.fn3-zt'), f = s.querySelector('#fin-board .pfelder');
        return { an: s.classList.contains('fin-rollt'), rest: r ? getComputedStyle(r).opacity : '', titel: z ? getComputedStyle(z).opacity : '', felder: f ? getComputedStyle(f).opacity : '0', dunkel: s.querySelectorAll('.rw2-ad-scheibe .ck-dunkel').length }; });
      check('Finisher: solange gewürfelt wird, ist die neue Zahl verdeckt (Rest, Titel, Kacheln, kein Zielfeld auf der Scheibe)', rollt.an && rollt.rest === '0' && rollt.titel === '0' && rollt.felder === '0' && rollt.dunkel === 0, JSON.stringify(rollt));
      await warte(3600);
      const gerollt = await page.evaluate(() => { const s = document.getElementById('screen-finisher'), r = s.querySelector('.fn3-karte .rest'); return { an: s.classList.contains('fin-rollt'), rest: getComputedStyle(r).opacity, zahl: r.textContent.trim(), soll: String(window.__dart.finisherState().zahl) }; });
      check('…danach steht sie da', !gerollt.an && gerollt.rest === '1' && gerollt.zahl === gerollt.soll, JSON.stringify(gerollt));
      /* Kaiwen: alle neun Darts des Versuchs im Bild. */
      await ziehe();
      await starte('kaiwen', 2);
      await wirf('T20'); await warte(150);
      const kw9 = await page.evaluate(() => { const z = document.getElementById('kw-ziel').getBoundingClientRect(), d = [...document.querySelectorAll('#kw-ziel .kw-dot')];
        return { n: d.length, drin: d.every((e) => { const x = e.getBoundingClientRect(); return x.width > 0 && x.left >= z.left && x.right <= z.right; }), kasten: (document.querySelector('#screen-kaiwen .kw3-wz.geworfen b') || {}).textContent, unten: document.querySelectorAll('#kw-pad-darts .rw2-pfeile, #kw-pad-darts .rw2-ad-fuss').length, lagen: document.querySelectorAll('#screen-kaiwen button.lz-ad-lage').length }; });
      check('Kaiwen: alle neun Darts im Bild, der Wurf (T20) steht im ersten Kasten des Wegs, nichts unter der Scheibe, ein Autodarts-Feld', kw9.n === 9 && kw9.drin && kw9.kasten === 'T20' && kw9.unten === 0 && kw9.lagen === 1 && (await chips()) === 0, JSON.stringify(kw9));
      await ziehe();

      /* ---------- 34 Zoll (3440 x 1440), Abnahme Julius 28.12.2026 (v337) ---------- */
      console.log('\n34 Zoll (3440 x 1440): Aufnahme nur in der Karte, Scheibe groß, nichts gestrichelt, Stellwurf ohne „auf“');
      await page.setViewportSize({ width: 3440, height: 1440 }); await warte(300);
      const gestrichelt = () => page.evaluate(() => {
        const g = document.getElementById('gross'), f = [];
        [document.querySelector('.screen.active'), g && !g.hidden ? g : null].filter(Boolean).forEach((w) => w.querySelectorAll('*').forEach((e) => {
          if (!e.getClientRects().length) return;
          const c = getComputedStyle(e);
          const rand = ['Top', 'Right', 'Bottom', 'Left'].some((k) => c['border' + k + 'Style'] === 'dashed' && parseFloat(c['border' + k + 'Width']) > 0);
          const strich = e instanceof SVGElement && c.strokeDasharray && c.strokeDasharray !== 'none' && c.stroke !== 'none';
          if (rand || strich || (c.outlineStyle === 'dashed' && parseFloat(c.outlineWidth) > 0)) f.push(e.tagName + '.' + (e.getAttribute('class') || ''));
        }));
        return f.join(' | ');
      });
      /* X01: 31 Rest mit einem Pfeil in der Hand - der Stellwurf ist die 15 (auf 16). */
      const x01Auf31 = async (n) => {
        await starte('quick', n);
        for (let i = 0; i < n; i++) { await wirf('S20'); await wirf('S20'); await wirf('S20'); await ziehe(); await warte(250); }
        await page.evaluate(() => { const D = window.__dart, l = D.activeLeg(D.currentMatch()); l.visits.forEach((v) => { v.s = 430; v.b = false; v.c = false; }); D.ui().darts = []; D.save(); D.render(); });
        await warte(300);
        await wirf('S20'); await wirf('S20'); await warte(300);   // 71 - 40 = 31 Rest mit einem Pfeil: Stellwurf
      };
      const x01Raus = async () => { await ziehe(); await warte(200); await page.evaluate(() => { const D = window.__dart; D.ui().darts = []; D.ui().overlay = null; });
      };
      /* Jeder wirft einmal 60, die Aufnahmen werden auf 430 gesetzt (71 Rest), dann zwei Mal die 20. */
      /* (1) Allein: Grossanzeige, die Aufnahme ganz unten, die letzten Aufnahmen direkt darueber. */
      await x01Auf31(1);
      const g1 = await page.evaluate(() => { const box = document.getElementById('gross'), b = box && !box.hidden ? box.querySelector('.g-buehne') : null; if (!b) return null;
        const sp = b.querySelector('.g-spieler'), k = sp.querySelector('.g-kacheln'), v = sp.querySelector('.g-verlauf'), kr = k.getBoundingClientRect(), vr = v.getBoundingClientRect(), sr = sp.getBoundingClientRect(), neu = sp.querySelector('.g-verlauf .g-jetzt, .g-verlauf .g-neu');
        return { z34: b.classList.contains('z34'), letzte: sp.lastElementChild === k, ueber: vr.bottom <= kr.top + 1, unten: Math.round(sr.bottom - kr.bottom), kachelH: Math.round(kr.height), stell: (sp.querySelector('.g-k.g-stell') || {}).textContent || '', neu: neu ? Math.round(parseFloat(getComputedStyle(neu).fontSize)) : 0, kacheln: b.querySelectorAll('.g-kacheln').length }; });
      check('X01 allein: die Aufnahme (drei Felder, mindestens 180 px hoch) ist das Letzte in der Karte, die letzten Aufnahmen stehen direkt darüber und sind größer (ab 96 px)', !!g1 && g1.z34 && g1.letzte && g1.ueber && g1.unten < 90 && g1.kachelH >= 180 && g1.neu >= 96 && g1.kacheln === 1, JSON.stringify(g1));
      check('…die Stell-Empfehlung zeigt nur die 15, ohne „auf 16“', !!g1 && /15/.test(g1.stell) && !/auf/i.test(g1.stell), JSON.stringify(g1));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      /* (2) Zu dritt: Karten wie am Desktop, die Scheibe bleibt und ist gross, genau EINE Aufnahme-Zeile. */
      await x01Raus(); await x01Auf31(3);
      const k34 = () => page.evaluate(() => { const b = document.getElementById('lz-spiel'), q = (s) => b.querySelectorAll(s).length, s = b.querySelector('.lz-adk-brett .g-scheibe'), sr = s ? s.getBoundingClientRect() : null, st = b.querySelector('.lz-karte.aktiv .lz-pf.stellen');
        const karten = [...b.querySelectorAll('.lz-karte')].map((k) => k.getBoundingClientRect());
        return { adk: b.classList.contains('lz-adk'), z34: b.classList.contains('lz-z34'), reihen: q('.lz-k-pfeile'), aktiv: q('.lz-karte.aktiv .lz-k-pfeile .lz-pf'), alt: q('.lz-ad-pfeile') + q('.lz-feld'), scheibe: sr ? Math.round(sr.width) : 0,
          mitte: sr ? Math.round(Math.abs((sr.left + sr.right) / 2 - innerWidth / 2)) : -1, links: sr ? karten.filter((k) => k.right <= sr.left + 1).length : -1, rechts: sr ? karten.filter((k) => k.left >= sr.right - 1).length : -1, stell: st ? st.textContent : '' }; });
      let k3 = await k34();
      check('X01 zu dritt: Karten wie am Desktop, genau eine Aufnahme-Zeile (in der Karte des Werfers), keine zweite unter der Scheibe', k3.adk && k3.z34 && k3.reihen === 1 && k3.aktiv === 3 && k3.alt === 0, JSON.stringify(k3));
      check('…die Scheibe ist mindestens 1000 px breit und die Empfehlung heißt 15 ohne „auf“', k3.scheibe >= 1000 && /15/.test(k3.stell) && !/auf/i.test(k3.stell), JSON.stringify(k3));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      /* (3) Zu viert: die Scheibe in der Mitte, je zwei Karten links und rechts. */
      await x01Raus(); await x01Auf31(4);
      k3 = await k34();
      check('X01 zu viert: die Scheibe steht mittig (höchstens 40 px daneben), je zwei Karten links und rechts, eine Aufnahme-Zeile', k3.adk && k3.mitte >= 0 && k3.mitte <= 40 && k3.links === 2 && k3.rechts === 2 && k3.reihen === 1 && k3.alt === 0 && k3.scheibe >= 900, JSON.stringify(k3));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      /* (6) Cricket: Aufnahme und Punkte in der Karte, rechts nur die Scheibe, ab vier keine rechte Seite. */
      const ck34 = () => page.evaluate(() => { const g = document.querySelector('#screen-cricket .cr-grid'), q = (s) => g.querySelectorAll(s).length, t = g.querySelector('.ck-tafel').getBoundingClientRect(), sicht = (s) => [...g.querySelectorAll(s)].filter((e) => e.getClientRects().length).length;
        return { z34: g.classList.contains('ck-z34'), kacheln: q('.cr-card.act .ck-k-auf .ck-slot'), alle: q('.ck-k-auf .ck-slot'), punkte: sicht('.cr-card .ck-pts-gross'), rechts: q('.ck-rechts .ck-slot') + q('.ck-info') + q('.ck-ad-pfeile'), scheibe: sicht('.ck-ad-scheibe'), tafel: Math.round(t.width / innerWidth * 100) }; });
      await x01Raus();
      await starte('cricket', 2);
      let c34 = await ck34();
      check('Cricket zu zweit: die drei Felder der Aufnahme und die Punkte stehen in der Karte, rechts nur noch die Scheibe', c34.z34 && c34.kacheln === 3 && c34.alle === 3 && c34.punkte === 2 && c34.rechts === 0 && c34.scheibe === 1, JSON.stringify(c34));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      await starte('cricket', 4);
      c34 = await ck34();
      check('Cricket zu viert: keine rechte Seite, die Tafel nimmt mindestens 90 % der Breite, Aufnahme und Punkte in der Karte', c34.z34 && c34.scheibe === 0 && c34.rechts === 0 && c34.tafel >= 90 && c34.kacheln === 3 && c34.punkte === 4, JSON.stringify(c34));
      /* (7) Round the World: grosse Scheibe, die Aufnahme unter der Zahl in der Karte des Werfers. */
      await starte('rtw', 3);
      const r34 = await page.evaluate(() => { const s = document.getElementById('screen-rtw'), b = s.querySelector('.rw2-ad-scheibe svg, .rw2-ad-scheibe .g-scheibe'), k = s.querySelector('.rw3-karte.act'), z = k && k.querySelector('.rw3-ziel'), p = k && k.querySelector('.rw3-pfeile');
        return { rw3: s.classList.contains('rw3'), scheibe: b ? Math.round(b.getBoundingClientRect().width) : 0, reihen: s.querySelectorAll('.rw3-pfeile').length, felder: p ? p.querySelectorAll('.rw2-pfeil').length : 0, unter: !!z && !!p && p.getBoundingClientRect().top >= z.getBoundingClientRect().bottom - 2, alt: s.querySelectorAll('#rtw-pad .rw2-pfeile').length }; });
      check('Round the World zu dritt: Aufbau wie am Desktop, die Scheibe mindestens 1000 px breit, eine Aufnahme mit drei Feldern unter der Zahl des Werfers', r34.rw3 && r34.scheibe >= 1000 && r34.reihen === 1 && r34.felder === 3 && r34.unter && r34.alt === 0, JSON.stringify(r34));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      /* (8) Finisher: allein grosse Scheibe, Aufnahme in der Karte; zu viert Scheibe mittig, eine Aufnahme, Felder im Querformat. */
      const f34 = () => page.evaluate(() => { const s = document.getElementById('screen-finisher'), b = s.querySelector('.rw2-ad-scheibe svg, .rw2-ad-scheibe .g-scheibe'), br = b ? b.getBoundingClientRect() : null, karten = [...s.querySelectorAll('.fn3-karte')];
        const felder = [...s.querySelectorAll('.fn3-karte.active .fn3-felder .fk')].map((e) => e.getBoundingClientRect());
        const lage = karten.map((k) => { const kr = k.getBoundingClientRect(), r = k.querySelector('.rest').getBoundingClientRect(); return { dx: Math.round((r.left + r.right) / 2 - kr.left - kr.width / 2), drin: r.top >= kr.top && r.bottom <= kr.bottom }; });
        return { fn3: s.classList.contains('fn3'), mitteKl: s.classList.contains('fn3-mitte'), scheibe: br ? Math.round(br.width) : 0, mitte: br ? Math.round(Math.abs((br.left + br.right) / 2 - innerWidth / 2)) : -1,
          links: br ? karten.filter((k) => k.getBoundingClientRect().right <= br.left + 1).length : -1, rechts: br ? karten.filter((k) => k.getBoundingClientRect().left >= br.right - 1).length : -1,
          reihen: s.querySelectorAll('.fn3-felder').length, felder: felder.length, quer: felder.every((f) => f.width > f.height), gerade: lage.every((l) => Math.abs(l.dx - lage[0].dx) <= 2 && l.drin), alt: s.querySelectorAll('#fin-pad .rw2-pfeile').length, auf: /\bauf \d/.test((s.querySelector('.fn3-felder') || {}).textContent || '') }; });
      await starte('finisher', 1);
      let f = await f34();
      check('Finisher allein: die Scheibe mindestens 1000 px breit, die drei Felder in der Karte des Spielers, keine zweite Aufnahme', f.fn3 && f.scheibe >= 1000 && f.reihen === 1 && f.felder === 3 && f.alt === 0 && !f.auf, JSON.stringify(f));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      await starte('finisher', 4);
      f = await f34();
      check('Finisher zu viert: die Scheibe mittig (höchstens 40 px daneben), je zwei Karten links und rechts, EINE Aufnahme in der Karte des Werfers', f.mitteKl && f.mitte >= 0 && f.mitte <= 40 && f.links === 2 && f.rechts === 2 && f.reihen === 1 && f.felder === 3 && f.alt === 0, JSON.stringify(f));
      check('…die Felder sind breiter als hoch, die Zahl steht in jeder Karte an derselben Stelle und ganz in der Karte', f.quer && f.gerade, JSON.stringify(f));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      /* (9) Kaiwen: die Felder des Wegs links von der Scheibe, nichts gestrichelt. */
      await starte('kaiwen', 2);
      const kw34 = await page.evaluate(() => { const s = document.getElementById('screen-kaiwen'), b = s.querySelector('#kw-pad-darts svg'), br = b ? b.getBoundingClientRect() : null, wz = [...s.querySelectorAll('#kw-ziel .kw3-wz')].map((e) => e.getBoundingClientRect());
        return { kw4: s.classList.contains('kw4'), scheibe: br ? Math.round(br.width) : 0, felder: wz.length, links: !!br && wz.length > 0 && wz.every((r) => r.right <= br.left), auf: /\bauf \d/.test(document.getElementById('kw-ziel').textContent) }; });
      check('Kaiwen: die Felder des Wegs stehen links von der Scheibe, die Scheibe ist mindestens 1100 px breit, kein „auf 16“', kw34.kw4 && kw34.felder >= 1 && kw34.links && kw34.scheibe >= 1100 && !kw34.auf, JSON.stringify(kw34));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      /* (10) Hunter (Julius 01.01.): die Scheibe gross in der Mitte, Karten links und rechts, keine Eingabetasten. */
      await starte('hunter', 3);
      const hu = () => page.evaluate(() => { const s = document.getElementById('screen-hunter'), b = document.getElementById('hu-scheibe').getBoundingClientRect(), k = [...s.querySelectorAll('#hu-liste .hu-chip')].map((e) => e.getBoundingClientRect());
        return { ad: s.classList.contains('hu-ad'), tasten: s.querySelectorAll('#hu-pad .hu-key').length, felder: s.querySelectorAll('#hu-liste .hu-chip.aktiv .hu-chip-auf .hu-k').length, reihen: s.querySelectorAll('.hu-chip-auf').length, scheibe: Math.round(b.width), mitte: Math.round(Math.abs((b.left + b.right) / 2 - innerWidth / 2)),
          links: k.filter((r) => r.right <= b.left + 1).length, rechts: k.filter((r) => r.left >= b.right - 1).length, drin: k.every((r) => r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1), breit: document.documentElement.scrollWidth <= innerWidth }; });
      const h34 = await hu();
      check('Hunter zu dritt: die Scheibe steht mittig und ist mindestens 1000 px breit, Karten auf beiden Seiten, keine Eingabetasten, die Aufnahme nur in der Karte des Werfers', h34.ad && h34.tasten === 0 && h34.felder === 3 && h34.reihen === 1 && h34.scheibe >= 1000 && h34.mitte <= 40 && h34.links === 2 && h34.rechts === 1 && h34.drin, JSON.stringify(h34));
      check('…nichts ist gestrichelt', (await gestrichelt()) === '', await gestrichelt());
      await page.setViewportSize({ width: 1180, height: 820 }); await warte(300);
      const hIpad = await hu();
      check('…am iPad quer genauso: mittig, Karten links und rechts, nichts läuft hinaus', hIpad.ad && hIpad.tasten === 0 && hIpad.mitte <= 40 && hIpad.links === 2 && hIpad.rechts === 1 && hIpad.drin && hIpad.breit && hIpad.scheibe >= 480, JSON.stringify(hIpad));
      await wirf('S20'); await wirf('Miss'); await warte(200);
      const hKacheln = await page.evaluate(() => [...document.querySelectorAll('#hu-liste .hu-chip.aktiv .hu-k')].map((e) => e.textContent.trim().charAt(0) + (e.tagName === 'BUTTON' ? '*' : '')).join(' '));
      check('…ein Fehlwurf steht als 0 in der Kachel, geworfene Kacheln lassen sich antippen', /^2\* 0\* [^*]*$/.test(hKacheln), hKacheln);
      await ziehe();
      for (const [b, h] of [[820, 1180], [390, 844]]) {
        await page.setViewportSize({ width: b, height: h }); await warte(300);
        const hh = await page.evaluate(() => { const s = document.getElementById('hu-scheibe').getBoundingClientRect(), k = [...document.querySelectorAll('#hu-liste .hu-chip')].map((e) => e.getBoundingClientRect()); return { unter: k.every((r) => r.top >= s.bottom - 1 && r.bottom <= innerHeight + 1 && r.height >= 60), breit: document.documentElement.scrollWidth <= innerWidth, tasten: document.querySelectorAll('#hu-pad .hu-key').length }; });
        check('…hochkant ' + b + ' x ' + h + ': die Scheibe oben, alle Karten darunter im Bild', hh.unter && hh.breit && hh.tasten === 0, JSON.stringify(hh));
      }
      /* Julius 01.01.: Bust leuchtet rot, ein Fehlwurf ist eine 0, und vor dem Wuerfeln wird der Sieger gefeiert. */
      console.log('\nBust, 0 und Rundensieg (Julius 01.01.)');
      await page.setViewportSize({ width: 1180, height: 820 }); await warte(300);
      await starte('finisher', 2);
      await wirf('T20'); await warte(200);
      const finBust = await page.evaluate(() => { const k = document.querySelector('#fin-board .bust-an'); return { karten: document.querySelectorAll('#fin-board .bust-an').length, feld: k ? (k.querySelector('.bust-feld') || {}).textContent : '', name: k ? k.textContent : '' }; });
      check('Finisher: Bust lässt genau die Karte des Werfers rot leuchten, mit Feld „Bust“', finBust.karten === 1 && /bust/i.test(finBust.feld) && /Anna/.test(finBust.name), JSON.stringify(finBust));
      await warte(2000);
      check('…und ist nach knapp zwei Sekunden wieder weg', (await page.locator('#fin-board .bust-an').count()) === 0);
      await ziehe();
      /* Neue Runde erzwingen: Anna macht 40 in einem Dart aus, Bernd verfehlt. */
      await starte('finisher', 2);
      await wirf('D20'); await ziehe(); await warte(200);
      await wirf('Miss'); await wirf('Miss'); await wirf('Miss'); await warte(500);
      const siegBild = () => page.evaluate(() => { const r = document.getElementById('fin-roller'), x = document.querySelector('#fin-board .rest'); return { sieg: r.classList.contains('sieg'), rollt: r.classList.contains('roll'), text: document.getElementById('fin-sieg').textContent, zahl: x ? getComputedStyle(x).opacity : '', runden: window.__dart.game().rounds.length }; });
      const fs1 = await siegBild();
      check('Finisher: der Nachwerfer verfehlt, zuerst wird Anna gefeiert, es rollt noch nichts und die neue Zahl ist verdeckt', fs1.runden === 2 && fs1.sieg && !fs1.rollt && /Runde gewonnen/.test(fs1.text) && /Anna/.test(fs1.text) && /40 in 1 Dart/.test(fs1.text) && fs1.zahl === '0', JSON.stringify(fs1));
      await page.waitForFunction(() => document.getElementById('fin-roller').classList.contains('roll'), null, { timeout: 5000 }).catch(() => {});
      const fs2 = await siegBild();
      check('…danach wird gewürfelt', fs2.rollt && !fs2.sieg, JSON.stringify(fs2));
      await warte(3600);
      await ziehe();
      /* Rueckgaengig waehrend der Feier: kein Sieger-Bild, kein Wurf hinterher. */
      await starte('finisher', 2);
      await wirf('D20'); await ziehe(); await warte(200);
      await wirf('Miss'); await wirf('Miss'); await wirf('Miss'); await warte(300);
      await page.evaluate(() => window.__dart.action('undo-game')); await warte(200);
      const fs3 = await siegBild(); await warte(2800); const fs4 = await siegBild();
      check('…Zurück bricht die Feier ab, es wird auch später nicht gewürfelt', fs3.runden === 1 && !fs3.sieg && !fs4.rollt && !fs4.sieg && fs4.zahl === '1', JSON.stringify([fs3, fs4]));
      await ziehe();
      await starte('kaiwen', 2);
      await wirf('T20'); await wirf('T20'); await wirf('S20'); await warte(200);
      const kwB = await page.evaluate(() => ({ an: document.getElementById('kw-ziel').classList.contains('bust-an'), feld: (document.querySelector('#kw-ziel .bust-feld') || {}).textContent || '' }));
      check('Kaiwen: Bust leuchtet rot mit Feld „Bust“', kwB.an && /bust/i.test(kwB.feld), JSON.stringify(kwB));
      await ziehe();
      await starte('quick', 2);
      await wirf('Miss'); await wirf('Miss'); await wirf('Miss'); await warte(250);
      const x0 = await page.evaluate(() => { const k = document.querySelector('.screen.active .lz-karte.aktiv') || document.querySelector('.screen.active'); return k.innerText.replace(/\s+/g, ' '); });
      check('X01: drei Fehlwürfe stehen als 0 0 0 da, dazu „Bust“, nirgends „Miss“', (x0.match(/(^| )0(?= |$)/g) || []).length >= 3 && /bust/i.test(x0) && !/miss/i.test(x0), x0.slice(0, 300));
      await ziehe();
      await page.evaluate(() => { const D = window.__dart; D.state().game = null; D.setScreen('setup'); });
      await page.setViewportSize({ width: 1280, height: 800 }); await warte(300);
      check('zurück auf 1280 x 800: die 34-Zoll-Regeln sind aus', !(await page.evaluate(() => document.body.classList.contains('z34'))));
      await page.evaluate((p) => { const S = window.__dart.state(); S.game = null; S.profiles = p; window.__dart.save(); }, profVorher);
    }
    await page.evaluate((a) => { const D = window.__dart, S = D.state(); S.game = a.game; S.mode = a.mode; S.lineup = a.lineup; D.ui().overlay = null; D.setScreen(a.screen); }, vorherSpiel);
    await warte(300);
  }
  check('kein Fehler beim Korrigieren', errors.length === 0, errors.join(' | '));

  /* ---------- Ausbullen mit Autodarts (DRT-167) ----------
     Autodarts ist eingeschaltet und verbunden; das Board liefert wie
     Autodarts Desktop Koordinaten (Abstand in mm = Wurzel(x²+y²) · 170). */
  console.log('\nAusbullen mit Autodarts');
  {
    await ziehe();
    desktopFormat = true;
    const bp = page;
    const boVorher = await bp.evaluate(() => { const S = window.__dart.state(); return JSON.parse(JSON.stringify({ game: S.game, mode: S.mode, lineup: S.lineup, profiles: S.profiles, settings: S.settings, screen: S.screen })); });
    const NAMEN = ['Anna', 'Bernd', 'Carla', 'Dieter'];
    const wirfMm = async (feld, mm) => { DESKTOP_POS[feld] = [mm / 170, 0]; await wirf(feld); };
    const neuesSpiel = async (n) => {
      await bp.evaluate(({ n, NAMEN }) => { const D = window.__dart, S = D.state(); S.game = null;
        S.profiles = NAMEN.map((name, i) => ({ id: 'p_bo' + i, name, hue: i * 80 }));
        S.lineup = S.profiles.slice(0, n).map((p) => p.id); S.settings.feiern = 0; S.settings.quickModus = 0; S.settings.quickLegs = 2; D.save(); D.setScreen('setup'); }, { n, NAMEN });
      await bp.locator('[data-action="set-mode"][data-value="quick"]').click();
      await bp.locator('[data-action="start-game"]').click();
      await bp.waitForSelector('#screen-bulloff.active', { timeout: 4000 });
      await warte(350);
    };
    const bild = () => bp.evaluate(() => { const D = window.__dart, S = D.state(), q = (s) => document.querySelector('#screen-bulloff ' + s), sicht = (e) => !!e && e.offsetWidth > 0 && e.offsetHeight > 0;
      const karten = [...document.querySelectorAll('#bulloff-buttons .bo-a')].map((k) => ({ name: k.querySelector('.bo-name').textContent, wert: (k.querySelector('.bo-a-mm') || {}).textContent || '', leer: !!k.querySelector('.bo-a-mm.leer'), wirft: k.classList.contains('wirft'), platz: (k.querySelector('.bo-a-platz') || {}).textContent || '', tag: k.querySelector('.bo-tag').textContent, h: Math.round(k.getBoundingClientRect().height), b: Math.round(k.getBoundingClientRect().width) }));
      return { screen: S.screen, auto: document.getElementById('screen-bulloff').classList.contains('bo-auto'), karten, wirft: (karten.filter((k) => k.wirft)[0] || {}).name || '',
        ziehen: sicht(q('.bo-a-ziehen:not(.leer)')) ? q('.bo-a-ziehen:not(.leer)').textContent : '', lage: (q('.bo-a-lage') || {}).textContent || '', count: sicht(q('.bo-a-count')) ? q('.bo-a-count span').textContent : '', aendernH: q('.bo-a-aendern') ? Math.round(q('.bo-a-aendern').getBoundingClientRect().height) : 0,
        sub: document.getElementById('bulloff-sub').textContent, chip: sicht(document.querySelector('.ad-chip')), reihe: (D.ui().bullReihe || []).map((id) => D.pname(id)),
        start: (() => { const b = q('[data-action="start-order"]'); return b ? (b.disabled ? 'gesperrt' : b.textContent) : ''; })(), hand: document.querySelectorAll('#bulloff-buttons [data-action="pick-starter"]:not(.bo-a), #bulloff-buttons .bo-karte:not(.bo-a)').length }; });
    const spiel = () => bp.evaluate(() => { const D = window.__dart, S = D.state(), m = D.currentMatch(), l = m && S.screen === 'game' ? D.activeLeg(m) : null;
      return { screen: S.screen, p: m ? m.p.map((x) => D.pname(x)) : [], starter: m ? D.pname(m.starter) : '', amWurf: l ? ((ap) => D.pname(m.p.indexOf(ap) >= 0 ? ap : m.p[ap]))(D.activePlayer(l, m)) : '', darts: D.ui().darts.length, besuche: l ? l.visits.length : -1, bull: window.DartAutodarts.zustand().bull }; });
    const imSpiel = (ms) => bp.waitForFunction(() => window.__dart.state().screen === 'game', null, { timeout: ms }).then(() => true, () => false);

    /* Vier Spieler: Reihenfolge der Aufstellung, Ziehen nach drei Darts, Ergebnis, Countdown, Start. */
    await neuesSpiel(4);
    let b = await bild();
    check('zu viert mit Autodarts: Karten zum Messen, der Erste der Aufstellung wirft, die Lage steht im Bildschirm („Autodarts bereit“), kein schwebendes Feld', b.auto && b.karten.length === 4 && b.wirft === 'Anna' && b.karten.every((k) => k.leer) && b.lage === 'Autodarts bereit' && !b.chip, JSON.stringify(b));
    const hoehen = [b.karten.map((k) => k.b + 'x' + k.h).join(' ')];
    await wirfMm('S20', 40); await warte(500);
    await wirfMm('S5', 12); await warte(700);
    b = await bild();
    hoehen.push(b.karten.map((k) => k.b + 'x' + k.h).join(' '));
    check('jeder Dart gehört dem Nächsten: Anna 40 mm, Bernd 12 mm, Carla wirft; nach jedem Wurf der Hinweis „Pfeil ziehen“ (Julius 27.12.)', b.karten[0].wert === '40 mm' && b.karten[1].wert === '12 mm' && b.wirft === 'Carla' && /^Pfeil ziehen/.test(b.ziehen) && b.lage === 'Pfeil ziehen' && b.screen === 'bulloff', JSON.stringify(b));
    await wirfMm('S1', 70); await warte(700);
    b = await bild();
    check('nach drei Darts: deutlich „Pfeile ziehen“, Dieter ist der Nächste', /Pfeile ziehen/.test(b.ziehen) && /Dieter/.test(b.ziehen) && b.lage === 'Pfeile ziehen' && b.wirft === 'Dieter' && b.karten[2].wert === '70 mm' && b.karten[3].tag === 'erst Pfeile ziehen', JSON.stringify(b));
    await ziehe(); await warte(200);
    b = await bild();
    hoehen.push(b.karten.map((k) => k.b + 'x' + k.h).join(' '));
    check('nach dem Ziehen ist der Hinweis weg, Dieter wirft', !b.ziehen && b.wirft === 'Dieter' && b.karten[3].tag === 'wirft' && b.lage === 'Autodarts bereit', JSON.stringify(b));
    const t0 = Date.now();
    await wirfMm('S11', 25); await warte(300);
    b = await bild();
    check('alle haben geworfen: Karten nach Abstand (Bernd 12, Dieter 25, Anna 40, Carla 70) mit Platz, Namen und Abstand', b.karten.map((k) => k.platz + ' ' + k.name + ' ' + k.wert).join(', ') === '1 Bernd 12 mm, 2 Dieter 25 mm, 3 Anna 40 mm, 4 Carla 70 mm' && /Bernd/.test(b.sub), JSON.stringify(b));
    hoehen.push(b.karten.map((k) => k.b + 'x' + k.h).join(' '));
    check('die Karten bleiben über das ganze Ausbullen gleich groß: vor dem Wurf, mit „Pfeil ziehen“, nach dem Ziehen und im Ergebnis (Julius 27.12.)', hoehen.every((h) => h === hoehen[0]) && new Set(hoehen[0].split(' ')).size === 1, JSON.stringify(hoehen));
    check('unten läuft der Countdown „GAME ON in 3 …“ mit „Ändern“ (mindestens 44 px), noch kein Spiel', /^GAME ON in [23] …$/.test(b.count) && b.aendernH >= 44 && b.screen === 'bulloff', JSON.stringify({ c: b.count, h: b.aendernH, s: b.screen }));
    const gestartet = await imSpiel(5000), dauer = Date.now() - t0;
    let s = await spiel();
    check('nach drei Sekunden startet das Spiel von selbst, die Reihenfolge steht im Spiel, Bernd ist am Wurf', gestartet && dauer >= 2800 && dauer < 4800 && s.p.join(' ') === 'Bernd Dieter Anna Carla' && s.starter === 'Bernd' && s.amWurf === 'Bernd', dauer + ' ' + JSON.stringify(s));
    /* Dieters Pfeil steckt noch: ein weiterer Dart derselben Aufnahme zaehlt nicht ins Spiel. */
    await wirf('T20'); await warte(200);
    s = await spiel();
    check('steckt ein Pfeil vom Ausbullen noch, wird kein Dart ins Spiel gebucht', s.darts === 0 && s.besuche === 0 && s.amWurf === 'Bernd', JSON.stringify(s));
    await ziehe(); await warte(200);
    s = await spiel();
    check('…und das Ziehen dieser Pfeile füllt keine Aufnahme auf', s.darts === 0 && s.besuche === 0 && s.amWurf === 'Bernd' && s.bull === null, JSON.stringify(s));
    await wirf('T20'); await warte(200);
    s = await spiel();
    check('erst nach dem Ziehen zählt das Spiel: T20 steht bei Bernd', s.darts === 1 && s.amWurf === 'Bernd' && s.besuche === 0, JSON.stringify(s));
    await ziehe();

    /* Gleichstand: nur die Betroffenen werfen noch einmal. "Ändern" haelt den Countdown an. */
    await neuesSpiel(3);
    await wirfMm('S2', 30); await wirfMm('S3', 30); await wirfMm('S4', 10); await warte(600);
    b = await bild();
    check('Gleichstand (Anna und Bernd je 30 mm): kein Ergebnis, nur die beiden werfen noch einmal, Carla hat ihren Platz', b.screen === 'bulloff' && !b.count && /Gleichstand: Anna und Bernd/.test(b.sub) && b.wirft === 'Anna' && b.karten[1].tag === 'wirft noch einmal' && b.karten[2].tag === 'geworfen' && /Pfeile ziehen/.test(b.ziehen), JSON.stringify(b));
    await ziehe();
    await wirfMm('S2', 50); await wirfMm('S3', 20); await warte(300);
    b = await bild();
    check('nach dem Stechen: Carla 10, Bernd 20, Anna 50', b.karten.map((k) => k.platz + ' ' + k.name + ' ' + k.wert).join(', ') === '1 Carla 10 mm, 2 Bernd 20 mm, 3 Anna 50 mm' && !!b.count, JSON.stringify(b));
    await bp.locator('#bulloff-buttons .bo-a-aendern').click();
    await warte(3600);
    b = await bild();
    check('„Ändern“ hält den Countdown an und zeigt das Antippen von Hand mit der gemessenen Reihenfolge', b.screen === 'bulloff' && !b.auto && b.reihe.join(' ') === 'Carla Bernd Anna' && /Carla beginnt/.test(b.start) && b.hand === 3, JSON.stringify(b));
    await bp.locator('#bulloff-buttons [data-action="start-order"]').click(); await warte(200);
    s = await spiel();
    check('…Start von Hand übernimmt sie', s.screen === 'game' && s.p.join(' ') === 'Carla Bernd Anna' && s.amWurf === 'Carla', JSON.stringify(s));
    await ziehe();

    /* Daneben zaehlt als weitester Wurf; Loeschen nimmt den letzten Wurf zurueck; Enter startet sofort. */
    await neuesSpiel(2);
    await wirfMm('S7', 15); await warte(600);
    await bp.keyboard.press('Backspace'); await warte(150);
    b = await bild();
    check('Löschen nimmt den letzten gemessenen Wurf zurück: Anna wirft wieder', b.auto && b.wirft === 'Anna' && b.karten[0].leer && b.screen === 'bulloff', JSON.stringify(b));
    await wirf('Miss'); await warte(600);
    b = await bild();
    check('Fehlwurf neben die Scheibe: „daneben“', b.karten[0].wert === 'daneben' && b.wirft === 'Bernd', JSON.stringify(b));
    await wirfMm('S8', 160); await warte(300);
    b = await bild();
    check('daneben zählt als weitester Wurf: Bernd (160 mm) vor Anna', b.karten.map((k) => k.platz + ' ' + k.name + ' ' + k.wert).join(', ') === '1 Bernd 160 mm, 2 Anna daneben' && !!b.count, JSON.stringify(b));
    await bp.keyboard.press('Enter'); await warte(200);
    s = await spiel();
    check('zu zweit startet es über den Weg von „pick-starter“ (Enter sofort): Bernd wirft an', s.screen === 'game' && s.starter === 'Bernd' && s.amWurf === 'Bernd' && s.p.join(' ') === 'Bernd Anna', JSON.stringify(s));
    await ziehe();

    /* Antippen von Hand hat Vorrang. */
    await neuesSpiel(3);
    await wirfMm('S9', 30); await warte(600);
    await bp.locator('#bulloff-buttons .bo-a[data-id="p_bo2"]').click(); await warte(150);
    b = await bild();
    check('Antippen übersteuert: ab jetzt von Hand, Carla ist die Erste', !b.auto && b.hand === 3 && b.reihe.join(' ') === 'Carla' && b.start === 'gesperrt', JSON.stringify(b));
    await wirfMm('S10', 5); await warte(300);
    b = await bild();
    check('…ein weiterer Dart ändert daran nichts', !b.auto && b.reihe.join(' ') === 'Carla' && b.screen === 'bulloff', JSON.stringify(b));
    await bp.locator('#bulloff-buttons .bo-karte[data-id="p_bo0"]').click(); await warte(150);
    await bp.locator('#bulloff-buttons [data-action="start-order"]').click(); await warte(200);
    await wirf('T20'); await warte(200);
    s = await spiel();
    check('…Start von Hand: Carla, Anna, Bernd; die steckenden Pfeile zählen auch hier nicht ins Spiel', s.screen === 'game' && s.p.join(' ') === 'Carla Anna Bernd' && s.darts === 0 && s.besuche === 0, JSON.stringify(s));
    await ziehe();
    await wirf('S20'); await warte(200);
    s = await spiel();
    check('…nach dem Ziehen zählt der nächste Dart', s.darts === 1 && s.amWurf === 'Carla', JSON.stringify(s));
    await ziehe();

    /* Ohne Koordinaten (altes Format der Bruecke): alles bleibt von Hand. */
    desktopFormat = false;
    await neuesSpiel(2);
    await wirf('S20'); await warte(400);
    b = await bild();
    check('ohne Koordinaten bleibt es beim Antippen von Hand, mit Hinweis', b.screen === 'bulloff' && !b.auto && b.hand === 2 && /keinen Abstand/.test(b.sub), JSON.stringify(b));
    await warte(3300);
    check('…und nichts startet von selbst', (await bild()).screen === 'bulloff');
    await bp.locator('#bulloff-buttons [data-action="pick-starter"]').nth(1).click(); await warte(200);
    s = await spiel();
    check('…Antippen startet wie bisher: Bernd wirft an', s.screen === 'game' && s.starter === 'Bernd', JSON.stringify(s));
    await ziehe();
    await bp.evaluate((a) => { const D = window.__dart, S = D.state(); S.game = a.game; S.mode = a.mode; S.lineup = a.lineup; S.profiles = a.profiles; S.settings = a.settings; D.ui().overlay = null; D.save(); D.setScreen(a.screen); }, boVorher);
    await warte(300);
    check('kein Fehler beim Ausbullen', errors.length === 0, errors.join(' | '));
  }

  console.log('\nFehlerfälle');
  board.close(); board.closeAllConnections && board.closeAllConnections();
  await warte(1800);
  check('Autodarts weg: gelb "nicht verbunden"', (await page.locator('.ad-chip').textContent()).includes('Autodarts nicht verbunden'), await page.locator('.ad-chip').textContent());
  bruecke.kill();
  await warte(1500);
  check('Brücke weg: rot "nicht erreichbar"', (await page.locator('.ad-chip').textContent()).includes('nicht erreichbar'), await page.locator('.ad-chip').textContent());
  await page.goto(HERKUNFT + '/index.html?autodarts=aus');
  await page.waitForFunction(() => window.__dart && window.__dart.state());
  await warte(300);
  check('?autodarts=aus schaltet es aus: kein Knopf oben im Bild', !(await page.locator('.ad-chip').isVisible()) && !(await page.evaluate(() => window.DartAutodarts.an())));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.mode = 'quick'; D.setScreen('setup'); });
  await warte(200);
  await page.locator('#eingabe-wahl [data-action="eingabe"][data-value="2"]').click();
  await page.locator('#eingabe-wahl .ad-wahl').click();
  check('schon eingerichtet: Autodarts bei der Eingabe schaltet gleich ein, ohne Karte', await page.evaluate(() => window.DartAutodarts.an()) && !(await page.locator('.ad-panel').isVisible()) &&
    await page.locator('#eingabe-wahl .ad-wahl.active').isVisible());
  check('die gemerkte Tastatur greift unter Autodarts nicht: das Spiel startet ohne Fernsteuerung', await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    if (S.settings.tastatur !== 1) return false;
    S.lineup = S.lineup.slice(0, 1); D.action('start-game');
    const ok = S.screen === 'game' && !D.ui().turnier && !document.body.classList.contains('am-board');
    S.game = null; D.setScreen('setup');
    return ok;
  }));
  await page.locator('#eingabe-wahl [data-action="eingabe"][data-value="0"]').click();
  check('Standard schaltet Autodarts wieder aus', !(await page.evaluate(() => window.DartAutodarts.an())) && await page.locator('#eingabe-wahl [data-value="0"].active').isVisible() &&
    !(await page.locator('#eingabe-wahl ~ .ad-link').isVisible()));
  /* Position: Die App merkt sich Rohwerte und Ziel, die Statistik gleicht
     Einheit und Achsen ab, der Dartvergleich setzt den Dart an seine Stelle. */
  const pos = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null; S.mode = 'quick'; S.settings.bestOf = 1;
    S.lineup = D.activeProfiles().slice(0, 1).map((p) => p.id); D.save(); D.setScreen('setup'); D.action('start-game');
    const gegeben = D.spielDart(3, 20, { ax: 0.0118, ay: -0.6 }) && D.spielDart(1, 5, { ax: -0.2, ay: -0.5 });
    const k = D.ui().darts.map((d) => ({ ax: d.ax, ay: d.ay, z: d.z }));
    D.spielDart(1, 1, null);
    const g = S.game, v = g && g.legs && g.legs[0] && g.legs[0].visits[0];
    return { gegeben, k, gespeichert: v && v.k ? v.k : null };
  });
  check('ein Autodarts-Dart mit Position merkt sich Rohwerte und Ziel (T20 bei Rest 501)', pos.gegeben && pos.k[0].ax === 0.0118 && pos.k[0].ay === -0.6 && pos.k[0].z === 'T20', JSON.stringify(pos));
  check('die gebuchte Aufnahme behält die Positionen, ein Dart ohne Position bleibt ohne', !!pos.gespeichert && pos.gespeichert[0].ax === 0.0118 && pos.gespeichert[1].z === 'T20' && pos.gespeichert[2].ax === undefined, JSON.stringify(pos.gespeichert));
  /* Kritik 29.11.: das Ziel ist, was das Spielbild zeigt (Plan vom Anfang
     der Aufnahme), und "Letzten Dart zurück" am Spielende nimmt genau einen
     Dart zurueck. */
  const plan = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null; S.mode = 'quick'; S.settings.bestOf = 1; S.settings.feiern = 0;
    S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); D.save(); D.setScreen('setup'); D.action('start-game');
    if (S.screen === 'bulloff') { const b = document.querySelector('#screen-bulloff [data-action="pick-starter"]'); if (b) b.click(); }
    const w = (m, n, pos) => D.spielDart(m, n, pos || null);
    const daneben = () => { w(1, 0); w(1, 0); w(1, 0); };
    w(3, 20); w(3, 20); w(3, 20); daneben();
    w(3, 20); w(3, 20); w(3, 20); daneben();
    w(1, 7); w(1, 0); w(1, 0); daneben();        // Rest 134 (Tabelle: T20 T16 D13; die 74 mit zwei Darts waere T14 D16)
    w(3, 20, { ax: 0.0118, ay: -0.6 });
    w(3, 16, { ax: 0.3, ay: 0.5 });
    const z = D.ui().darts.map((d) => d.z);
    w(2, 4);                                     // 134 - 60 - 48 - 8: Rest 18 bleibt
    return { z, screen: S.screen };
  });
  check('Rest 134: nach der T20 zielt der zweite Dart wie angezeigt auf T16 (Plan der Aufnahme, nicht T14 aus der 2-Dart-Spalte)', plan.z[0] === 'T20' && plan.z[1] === 'T16', JSON.stringify(plan));
  const ende = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; D.setScreen('setup'); D.action('start-game');
    if (S.screen === 'bulloff') { const b = document.querySelector('#screen-bulloff [data-action="pick-starter"]'); if (b) b.click(); }
    const w = (m, n) => D.spielDart(m, n, null);
    const daneben = () => { w(1, 0); w(1, 0); w(1, 0); };
    w(3, 20); w(3, 20); w(3, 20); daneben();
    w(3, 20); w(3, 20); w(3, 20); daneben();
    w(3, 20); w(3, 19); w(2, 12);                 // 141 gecheckt
    const fertig = !!(S.game && S.game.done);
    D.ui().overlay = null;
    D.action('eb-zurueck');
    return { fertig, offen: !!(S.game && !S.game.done), darts: D.ui().darts.map((d) => d.m + ':' + d.n).join(' ') };
  });
  check('Spielende › Letzten Dart zurück: genau ein Dart weg, T20 T19 stehen wieder in der Aufnahme', ende.fertig && ende.offen && ende.darts === '3:20 3:19', JSON.stringify(ende));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.ui().darts = []; D.setScreen('setup'); });
  const vgl = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), pid = D.activeProfiles()[0].id;
    S.game = null; D.setScreen('setup');
    D.ui().profile = pid; S.screen = 'profile'; D.ui().profilPanel = 'vergleich'; D.render();
    D.action('vgl-start');
    const vor = D.offeneAufnahme();
    const ok = D.spielDart(3, 20, { ax: 0.0118, ay: -0.6 });
    const d1 = S.vgl && S.vgl.legs[0].darts[0];
    D.spielDart(1, 0, null);
    const d2 = S.vgl && S.vgl.legs[0].darts[1];
    const offen = D.offeneAufnahme();
    D.letztenDartZurueck();
    return { vor, ok, d1, d2, offen, nachUndo: S.vgl ? S.vgl.legs[0].darts.length : -1 };
  });
  check('Dartvergleich: Autodarts bucht dort, der Dart sitzt an seiner Stelle (mm, 20 oben)', vgl.vor === 0 && vgl.ok && vgl.d1 && vgl.d1.n === 20 && vgl.d1.m === 3 && Math.abs(vgl.d1.x - 2) < 0.6 && Math.abs(vgl.d1.y + 102) < 0.6, JSON.stringify(vgl));
  check('Dartvergleich: daneben ohne Stelle, Zählung und Zurücknehmen stimmen', vgl.d2 && vgl.d2.x === null && vgl.offen === 2 && vgl.nachUndo === 1, JSON.stringify(vgl));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.vgl = null; D.ui().vglSpiel = false; D.setScreen('setup'); });
  const stat = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), pid = D.activeProfiles()[0].id, gid = D.activeProfiles()[1].id;
    /* 60 Darts auf T20, alle 8 mm links und 10 mm tief, Rohwerte wie Autodarts
       (normiert auf den Doppelring, y nach unten). */
    const visits = [];
    for (let i = 0; i < 20; i++) {
      const k = [0, 1, 2].map((j) => ({ m: 1, n: 20, ax: (-8 + (j - 1)) / 170, ay: -(103 - 10 + (i % 3 - 1)) / 170, z: 'T20' }));
      visits.push({ p: pid, s: 60, d: 3, b: false, c: false, k }, { p: gid, s: 26, d: 3, b: false, c: false });
    }
    S.history.unshift({ id: 'adtest', kind: 'quick', at: Date.now() - 864e5, matches: [{ id: 'adtm', p: [pid, gid], at: Date.now() - 864e5, done: true, winner: pid, legs: [{ starter: pid, winner: pid, visits }] }] });
    D.ui().statsUI = null; D.action('stats-person', { getAttribute: (n) => n === 'data-wert' ? pid : null });
    const el = document.getElementById('st-autodarts');
    const txt = el ? el.innerText.toLowerCase().replace(/\s+/g, ' ') : '';
    S.history = S.history.filter((h) => h.id !== 'adtest'); D.setScreen('setup');
    return txt;
  });
  check('Autodarts-Statistik: Abstand, Streuung, Tendenz aus den Positionen (zu tief, links)', stat.includes('heatmap') && stat.includes('abstand') && stat.includes('zu tief, links') && stat.includes('60 darts'), stat.slice(0, 400));
  /* Kaiwen mit Autodarts (Julius 07.12.): die Zahl zaehlt herunter, die
     Aufnahme hat ihre Punkte, die Statistik rechnet, Treffer sitzen genau. */
  const kw = await page.evaluate(async () => {
    const D = window.__dart, S = D.state(), pid = D.activeProfiles()[0].id;
    const anVorher = window.DartAutodarts.an;
    window.DartAutodarts.an = () => true;
    S.game = { kind: 'kaiwen', id: 'kwad', players: [pid], versuche: [{ zahl: 120, visits: [], offen: [] }], at0: Date.now() };
    D.setScreen('kaiwen');
    const txt = (sel) => (document.querySelector(sel) || {}).textContent || '';
    D.spielDart(3, 20, { ax: 0.0118, ay: -0.6 });
    const nach1 = { rest: txt('#kw-ziel .kw3-rest'), summe: txt('.kw3-summe b') || txt('.kw4-summe').replace(/^\D+/, ''), genau: document.querySelectorAll('#kw-pad-darts .g-dart.genau').length, d: JSON.parse(JSON.stringify(S.game.versuche[0].offen[0])) };
    D.spielDart(1, 20, null); D.spielDart(2, 20, null);
    const vis = S.game.versuche[0].visits[0];
    const nach3 = { zahl: txt('#kw-ziel .kw3-zahl b'), rest: txt('#kw-ziel .kw3-rest'), summe: txt('.kw3-summe') || txt('.kw4-summe').replace(/^\D+/, ''), vorher: !!document.querySelector('.kw3-pfeile.vorher, .kw4-summe.vorher'), stat: txt('.kw3-stat'), k0: vis && vis.k[0] };
    /* Fehlversuch: drei Aufnahmen daneben -> 119, kurz rot mit -1, Pfeil runter */
    D.ui().kwBanner = null;
    for (let i = 0; i < 9; i++) D.spielDart(1, 1, null);
    const fehl = { minus: !!document.querySelector('.kw3-feier.nein'), runter: document.querySelectorAll('.kw3-pf.runter').length, hoch: document.querySelectorAll('.kw3-pf.hoch').length };
    nach3.fehl = fehl;
    /* Cricket: der Dart behaelt seine Stelle */
    S.game = { kind: 'cricket', id: 'ckad', players: [pid], throws: [], scoring: true, at0: Date.now() };
    D.setScreen('cricket');
    D.spielDart(3, 20, { ax: 0.0118, ay: -0.6 });
    const ck = { t: JSON.parse(JSON.stringify(S.game.throws[0])), genau: document.querySelectorAll('.ck-ad-scheibe .g-dart.genau').length };
    S.game = null; window.DartAutodarts.an = anVorher; D.setScreen('setup');
    return { nach1, nach3, ck };
  });
  check('Kaiwen: nach T20 steht gross 60 (zaehlt herunter), die Aufnahme zeigt 60, der Dart sitzt genau', kw.nach1.rest === '60' && kw.nach1.summe === '60' && kw.nach1.genau === 1 && kw.nach1.d.ax === 0.0118 && kw.nach1.d.z === 'T20', JSON.stringify(kw.nach1));
  check('Kaiwen: Check 120 → Zahl 130, letzte Aufnahme gedimmt mit 120, Check-Quote 100 %', kw.nach3.zahl === '130' && kw.nach3.rest === '130' && kw.nach3.summe.startsWith('120') && kw.nach3.vorher && /Check-Quote\s*100/.test(kw.nach3.stat) && /Ziel getroffen\s*100/.test(kw.nach3.stat), JSON.stringify(kw.nach3));
  check('Kaiwen: Fehlversuch zeigt kurz -1, die letzten Runden als Pfeile (1 hoch, 1 runter)', kw.nach3.fehl && kw.nach3.fehl.minus && kw.nach3.fehl.hoch === 1 && kw.nach3.fehl.runter === 1, JSON.stringify(kw.nach3.fehl));
  check('Kaiwen: die gebuchte Aufnahme behaelt Ziel und Position', kw.nach3.k0 && kw.nach3.k0.z === 'T20' && kw.nach3.k0.ax === 0.0118, JSON.stringify(kw.nach3.k0));
  check('Cricket: der Autodarts-Dart behaelt seine Position und sitzt auf der Scheibe genau', kw.ck.t.ax === 0.0118 && kw.ck.genau === 1, JSON.stringify(kw.ck));
  /* Score-Ansager (DRT-170): was wann gerufen wird und dass wirklich Ton kommt. */
  console.log('\nScore-Ansager');
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    window.__an0 = window.DartAutodarts.an; window.DartAutodarts.an = () => true;
    window.__rufe = []; window.__toene = [];
    const A = window.DartAnsager; window.__sage0 = A.sage;
    A.sage = (k, w) => { window.__rufe.push(k); window.__sage0(k, w); };
    const st = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer && this.buffer.duration > 1) window.__toene.push(+this.buffer.duration.toFixed(2)); return st.apply(this, a); };
    S.settings.ton = 1; S.settings.ansager = 1; S.settings.feiern = 0; S.game = null; S.mode = 'quick'; S.settings.quickModus = 0; S.settings.quickLegs = 2;
    if (D.activeProfiles().length < 2) S.profiles.push({ id: 'p_an2', name: 'Max', hue: 120 });
    S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
    D.setScreen('setup');
  });
  await warte(500);
  check('Startbild: der Haken „Ansager“ steht bei Autodarts neben Klänge und Feiern', await page.locator('#setting-ansager').isVisible());
  await page.locator('[data-action="start-game"]').click();
  await warte(400);
  check('Ausbullen: noch keine Ansage', (await page.evaluate(() => window.__dart.state().screen + window.__rufe.length)) === 'bulloff0');
  await page.evaluate(() => { const D = window.__dart, m = D.currentMatch(); m.starter = m.p[0]; m.bestOf = 3; delete m.spieldauer; D.setScreen('game'); });
  await warte(900);
  const rufe = () => page.evaluate(() => window.__rufe.splice(0).join(' '));
  const dart = (m, n) => page.evaluate(([a, b]) => window.__dart.spielDart(a, b, null), [m, n]);
  const weiter = () => page.evaluate(() => window.__dart.action('end-visit'));
  let r = await rufe();
  check('Spielstart: „Game on“, genau einmal', r === 'game-on', r);
  check('…und es kommt wirklich Ton aus der Datei', (await page.evaluate(() => window.__toene.length)) === 1, JSON.stringify(await page.evaluate(() => window.__toene)));
  await dart(3, 20); await dart(1, 20);
  check('nach zwei Darts noch keine Ansage', (await rufe()) === '');
  await dart(1, 5); r = await rufe();
  check('dritter Dart: „85“ sofort, vor dem Ziehen', r === '85', r);
  await page.evaluate(() => window.__dart.dartKorrigieren(3, 1, 20)); r = await rufe();
  check('korrigiert auf 100: die neue Zahl wird angesagt', r === '100', r);
  await weiter(); r = await rufe();
  check('beim Buchen nicht noch einmal', r === '', r);
  await dart(1, 0); await dart(1, 0); await dart(1, 0); r = await rufe(); await weiter();
  check('dreimal daneben: „No score“', r === 'no-score', r);
  const setzeRest = (n) => page.evaluate((z) => { const D = window.__dart, l = D.activeLeg(D.currentMatch()), p = D.activePlayer(l, D.currentMatch()); D.ui().darts = []; const rest = D.remainingIn(l, p); l.visits.find((v) => v.p === p).s += rest - z; D.render(); }, n);
  await setzeRest(40); await dart(3, 20); r = await rufe(); await weiter();
  check('überworfen: „No score“', r === 'no-score', r);
  check('beim Buchen des Busts keine zweite Ansage', (await rufe()) === '');
  await dart(1, 1); await dart(1, 1); await dart(1, 1); await weiter(); await rufe();
  await setzeRest(40); await dart(2, 20); r = await rufe();
  check('Finish: „Game shot, and the leg“', r === 'game-shot', r);
  await page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.render(); D.render(); }); r = await rufe();
  check('nächstes Leg: wieder „Game on“, genau einmal', r === 'game-on', r);
  await page.evaluate(() => { window.Effekte = { spricht: (p) => p === 180 }; });
  await dart(3, 20); await dart(3, 20); await dart(3, 20); r = await rufe();
  check('ruft ein Wurf-Effekt die 180 selbst, schweigt der Ansager', r === '', r);
  await page.evaluate(() => { delete window.Effekte; window.__dart.state().settings.ansager = 0; });
  await weiter(); await dart(1, 20); await dart(1, 20); await dart(1, 20); r = await rufe();
  check('Haken aus: keine Ansage', r === '', r);
  await page.evaluate(() => { window.__dart.state().settings.ansager = 1; window.DartAutodarts.an = () => false; });
  await page.evaluate(() => { const D = window.__dart; D.ui().darts = []; D.render(); }); await dart(1, 20); await dart(1, 20); await dart(1, 20); r = await rufe();
  check('ohne Autodarts: keine Ansage', r === '', r);
  await page.evaluate(() => { const D = window.__dart; window.DartAutodarts.an = () => true; D.ui().darts = []; D.currentMatch().bestOf = 1; D.render(); });
  await rufe(); await setzeRest(40); await dart(2, 20); r = await rufe();
  check('letztes Leg: „Game shot, and the match“', r === 'game-shot-match', r);
  const fehlen = await page.evaluate(async () => {
    const f = []; const unm = [163, 166, 169, 172, 173, 175, 176, 178, 179];
    const k = ['game-on', 'game-shot', 'game-shot-match', 'no-score']; for (let i = 1; i <= 180; i++) if (!unm.includes(i)) k.push(i);
    for (const x of k) { const a = await fetch('ansager/' + x + '.mp3', { method: 'HEAD' }).catch(() => ({ ok: false })); if (!a.ok) f.push(x); }
    return f.join(' ');
  });
  check('für jede mögliche Aufnahme liegt eine Ansage bereit', fehlen === '', fehlen);
  await page.evaluate(() => { const D = window.__dart; window.DartAnsager.sage = window.__sage0; window.DartAutodarts.an = window.__an0; D.state().game = null; D.ui().darts = []; D.ui().overlay = null; D.setScreen('setup'); });

  /* Am iPad: kein Suchen nach der Bruecke, der Hinweis auf den PC, der Download steht da. */
  {
    const ipad = await browser.newContext({ viewport: { width: 1024, height: 768 }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const ip = await ipad.newPage();
    await ip.goto(HERKUNFT + '/index.html');
    await ip.waitForFunction(() => window.__dart && window.__dart.state() && window.DartAutodarts);
    await ip.evaluate(() => { window.__dart.ui().einstBereich = 'autodarts'; window.__dart.setScreen('einst'); });
    await warte(600);
    const t = (await ip.locator('#screen-einst').innerText()).replace(/\s+/g, ' ');
    check('iPad: „Scheibe verbinden“ statt der PC-Schritte, keine Verbindung zur Brücke', t.includes('Scheibe verbinden') && !t.includes('Adresse der Brücke') && !(await ip.evaluate(() => window.DartAutodarts.zustand().verbunden)), t.slice(0, 300));
    check('iPad: kein Download, die EXE gehört auf den PC', await ip.locator('#screen-einst .ei-ad-download').count() === 0);
    const win = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
    const wp = await win.newPage();
    await wp.goto(HERKUNFT + '/index.html');
    await wp.waitForFunction(() => window.__dart && window.__dart.state() && window.DartAutodarts);
    await wp.evaluate(() => { localStorage.setItem('dart-autodarts-v1', JSON.stringify({ an: false, geprueft: false, adresse: 'http://127.0.0.1:1' })); });
    await wp.reload(); await wp.waitForFunction(() => window.__dart && window.__dart.state() && window.DartAutodarts);
    await wp.evaluate(() => { window.__dart.ui().einstBereich = 'autodarts'; window.__dart.setScreen('einst'); });
    await warte(600);
    const href = await wp.locator('#screen-einst .ei-ad-download a.ei-knopf').getAttribute('href').catch(() => '');
    check('Download am Windows-PC: das Installationsprogramm', href === '/download/okki-autodarts-setup.exe', href);
    check('Was du brauchst: Windows- oder Linux-PC, iPad allein reicht nicht', t.includes('Windows- oder Linux-PC') && t.includes('iPad oder Handy allein reichen nicht'));
    await ipad.close();
  }
  check('keine Konsolenfehler außer der toten Verbindung', errors.filter((e) => !/EventSource|ERR_CONNECTION|net::/.test(e)).length === 0, errors.join(' | '));
} catch (e) {
  failures++;
  console.log('  ✗ Abbruch', e && e.message);
} finally {
  try { bruecke.kill(); } catch (e) { /* schon weg */ }
  await browser.close();
  app.close(); try { board.close(); } catch (e) { /* zu */ }
}
console.log(failures ? `\n${failures} Test(s) fehlgeschlagen` : '\nAlle Tests bestanden');
process.exit(failures ? 1 : 0);
