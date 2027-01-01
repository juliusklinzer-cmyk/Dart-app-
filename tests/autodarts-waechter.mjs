/*
 * Autodarts haengt: der Waechter und der eine Knopf "Autodarts neu starten"
 * (Julius 01.01.2027). Der nachgebaute Board Manager verhaelt sich hier wie
 * der echte (Format 2.1): steht er auf "takeoutInProgress" oder "takeout",
 * zaehlt er keinen Dart. Echte Bruecke, echte App im Chromium.
 *
 *   node tests/autodarts-waechter.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.log(`  ✗ ${name} ${extra}`); }
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Board Manager ---------- */
let st = { status: 'throw', event: '', throws: [] };
let stur = false;          // eine dauerhaft gemeldete Hand: nur stop/start hilft
let startGeht = true;
let resetDauer = 0;        // so lange braucht Autodarts bis zum Leeren
const befehle = [];
const board = http.createServer(async (req, res) => {
  if (req.url === '/api/state') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(Object.assign({ connected: true }, st))); return; }
  if (/^\/api\/(start|stop|reset)$/.test(req.url)) {
    const b = req.url.slice(5); befehle.push(b);
    if (b === 'reset' && resetDauer) await warte(resetDauer);
    if (b === 'reset') st = { status: stur ? 'takeoutInProgress' : st.status === 'stopped' ? 'stopped' : 'throw', event: 'manualReset', throws: [] };
    if (b === 'stop') st = { status: 'stopped', event: 'stopped', throws: st.throws };
    if (b === 'start' && startGeht) { stur = false; st = { status: 'throw', event: 'started', throws: st.throws }; }
    res.writeHead(200); res.end(); return;
  }
  res.writeHead(404); res.end();
});
await new Promise((r) => board.listen(0, '127.0.0.1', r));
/* false = Autodarts hat den Wurf nicht gesehen */
const wirf = async (x) => {
  if (st.status !== 'throw') return false;
  const throws = st.throws.concat([{ segmentName: x, segmentNumber: Number(x.replace(/\D/g, '')), multiplier: { S: 1, D: 2, T: 3 }[x[0]], coordsX: 0.1, coordsY: 0.5 + throwsNr++ / 1000 }]);
  st = { status: throws.length >= 3 ? 'takeout' : 'throw', event: 'throwDetected', throws };
  await warte(300); return true;
};
let throwsNr = 0;
const hand = async () => { st = { status: 'takeoutInProgress', event: 'takeoutStarted', throws: st.throws }; await warte(250); };
const weg = async () => { st = { status: 'throw', event: 'takeoutFinished', throws: [] }; await warte(300); };
const ziehe = async () => { await hand(); await weg(); };

/* ---------- App-Server und Bruecke ---------- */
const app = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]), file = path.join(ROOT, rel);
  if (rel.startsWith('/api/') || !file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const HERKUNFT = `http://127.0.0.1:${app.address().port}`;
const BR_PORT = 3800 + Math.floor(Math.random() * 500);
const bruecke = spawn(process.execPath, [path.join(ROOT, 'tools/autodarts-bruecke/bruecke.mjs'),
  '--quelle', `http://127.0.0.1:${board.address().port}`, '--port', String(BR_PORT), '--takt', '60', '--leise', '--herkunft', HERKUNFT], { stdio: 'ignore' });
const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(fs.existsSync(preinstalled) ? { executablePath: preinstalled } : {});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

try {
  await page.addInitScript((a) => { if (!localStorage.getItem('dart-autodarts-v1')) localStorage.setItem('dart-autodarts-v1', JSON.stringify({ an: true, geprueft: true, adresse: a })); }, `http://127.0.0.1:${BR_PORT}`);
  await page.goto(HERKUNFT + '/index.html');
  await page.waitForFunction(() => window.__dart && window.DartAutodarts && window.DartAutodarts.zustand().board.verbunden, null, { timeout: 10000 });
  const fristen = await page.evaluate(() => Object.assign({}, window.DartAutodarts.wache));
  check('Fristen: länger als jedes echte Ziehen (2,5 s), aber höchstens 5 s', fristen.hand > 2500 && fristen.hand <= 5000 && fristen.steckt >= 20000, JSON.stringify(fristen));
  const neuesSpiel = async () => {
    st = { status: 'throw', event: '', throws: [] }; stur = false; startGeht = true;
    await page.evaluate(() => {
      const D = window.__dart, S = D.state(); S.game = null; D.ui().darts = [];
      if (D.activeProfiles().length < 2) D.action('add-demo');
      S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); S.settings.feiern = 0; S.settings.quickModus = 0; S.settings.quickLegs = 2; D.setScreen('setup');
      Object.assign(window.DartAutodarts.wache, { hand: 1000, steckt: 2500, steht: 1000, nochmal: 1200, pruefen: 500, ruhe: 1500, weiter: 300 });
    });
    await page.locator('[data-action="set-mode"][data-value="quick"]').click();
    await page.locator('[data-action="start-game"]').click();
    await warte(500);
    if (await page.locator('[data-action="pick-starter"]').count()) { await page.locator('[data-action="pick-starter"]').first().click(); await warte(1500); }
    befehle.length = 0;
  };
  const darts = () => page.evaluate(() => window.__dart.ui().darts.map((d) => d.v).join(','));
  const besuche = () => page.evaluate(() => { const D = window.__dart; return D.activeLeg(D.currentMatch()).visits.map((v) => v.s).join(','); });
  const bis = async (f, ms = 6000) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return true; await warte(60); } return false; };
  const hinweis = () => page.locator('.ad-hinweis').textContent();

  console.log('\nBerührung ohne Dart');
  await neuesSpiel();
  check('Spiel läuft', (await page.evaluate(() => !!window.__dart.aufnahmeSchluessel())) && (await darts()) === '' && (await besuche()) === '', await besuche());
  await ziehe(); await warte(1500);
  check('kurze Berührung, Autodarts fängt sich selbst: kein Eingriff', befehle.length === 0 && (await besuche()) === '', befehle.join());
  await hand();
  check('hängt auf „takeoutInProgress“: ein Wurf wird nicht gesehen', !(await wirf('T20')));
  check('der Wächter setzt zurück', await bis(() => befehle.join() === 'reset'), befehle.join());
  await warte(300);
  check('…nichts gebucht, der nächste Dart zählt', (await besuche()) === '' && (await wirf('T20')) && (await darts()) === '60', (await besuche()) + ' ' + (await darts()));

  console.log('\nHängt beim Ziehen nach der Aufnahme');
  await wirf('S20'); await wirf('S1');
  await hand(); await bis(() => befehle.length >= 2);
  await warte(400);
  check('Aufnahme einmal gebucht (81), einmal zurückgesetzt', (await besuche()) === '81' && befehle.join() === 'reset,reset', (await besuche()) + ' ' + befehle.join());
  await wirf('S5');
  check('der nächste Spieler zählt ab Dart 1', (await darts()) === '5' && (await besuche()) === '81', await darts());
  await wirf('S5'); await wirf('S5'); await ziehe();
  check('…und normal weiter', (await besuche()) === '81,15', await besuche());

  console.log('\nZiehen nie erkannt („takeout“ bleibt stehen)');
  befehle.length = 0;
  await wirf('S20'); await wirf('S20'); await wirf('S20');
  await warte(1500);
  check('vor der Frist passiert nichts', befehle.length === 0 && (await besuche()) === '81,15', befehle.join());
  check('danach zurückgesetzt, die Aufnahme steht noch', (await bis(() => befehle.join() === 'reset')) && (await besuche()) === '81,15' && (await darts()) === '20,20,20', befehle.join() + ' ' + (await darts()));
  await warte(300); await wirf('S7');
  check('der nächste Dart bucht sie und gehört dem Nächsten', (await besuche()) === '81,15,60' && (await darts()) === '7', (await besuche()) + ' ' + (await darts()));
  await wirf('S7'); await wirf('S7'); await ziehe();

  console.log('\n„Weiter“ von Hand');
  befehle.length = 0;
  await wirf('S1'); await wirf('S1'); await wirf('S1');
  await page.evaluate(() => window.__dart.action('end-visit'));
  check('Autodarts wird gleich zurückgesetzt', await bis(() => befehle.join() === 'reset', 1500), befehle.join());
  await warte(300);
  await hand(); await weg();   // jetzt erst zieht der Erste
  check('spätes Ziehen bucht dem Nächsten nichts', (await besuche()) === '81,15,60,21,3' && (await darts()) === '', (await besuche()) + ' ' + (await darts()));
  check('sein Dart zählt', (await wirf('S9')) && (await darts()) === '9', await darts());

  console.log('\nEin Dart genau während des Zurücksetzens');
  await wirf('S9'); await ziehe(); befehle.length = 0; resetDauer = 600;
  await wirf('S20'); await wirf('S20');
  await page.evaluate(() => window.__dart.action('end-visit'));
  let vorher = await besuche();
  if (!/,40$/.test(vorher)) { await page.evaluate(() => window.__dart.aufnahmeAuffuellen && window.__dart.aufnahmeAuffuellen()); vorher = await besuche(); }
  await bis(() => befehle.join() === 'reset', 2000);
  await wirf('S3'); await warte(900);
  check('Nachzügler der alten Aufnahme: nicht dem Nächsten gebucht', /,40$/.test(vorher) && (await besuche()) === vorher && (await darts()) === '', vorher + ' → ' + (await besuche()) + ' ' + (await darts()));
  await hand(); await bis(() => befehle.length === 2, 3000);
  st = { status: 'throw', event: '', throws: [] }; await warte(100);   // faengt sich im selben Moment
  await wirf('T20'); await warte(800);
  check('Wurf während des Zurücksetzens bleibt Dart 1, keine Fehlwürfe', (await darts()) === '60' && (await besuche()) === vorher, (await darts()) + ' ' + (await besuche()));
  resetDauer = 0;
  await wirf('S1'); check('…und es geht mit Dart 2 weiter', (await darts()) === '60,1', await darts());
  await wirf('S1'); await ziehe(); await wirf('S9');
  const stand = await besuche();

  console.log('\nErkennung bleibt stehen');
  befehle.length = 0;
  st = { status: 'stopped', event: 'stopped', throws: [] };
  check('sie startet wieder', await bis(() => befehle.join() === 'reset,stop,start', 6000), befehle.join());
  await warte(400);
  check('die angefangene Aufnahme ist nicht mit Fehlwürfen gefüllt', (await darts()) === '9' && (await besuche()) === stand, (await darts()) + ' ' + (await besuche()));
  await wirf('S2');
  check('…und geht mit Dart 2 weiter', (await darts()) === '9,2', await darts());

  console.log('\nDauerhaft gemeldete Hand');
  await neuesSpiel(); stur = true; await hand();
  check('reset hilft nicht, dann stop/start', await bis(() => befehle.join() === 'reset,reset,stop,start', 8000), befehle.join());
  await warte(400);
  check('danach zählt es', (await wirf('S3')) && (await darts()) === '3', await darts());
  await neuesSpiel(); startGeht = false; stur = true; await hand();
  await bis(async () => /nicht|dauernd/.test(await hinweis()), 9000);
  const n = befehle.length; await warte(3500);
  check('hilft gar nichts: ein Hinweis, kein endloses Neustarten', befehle.length === n && n <= 7, n + ' → ' + befehle.length + ' ' + (await hinweis()));

  console.log('\nDer eine Knopf');
  await neuesSpiel();
  await page.evaluate(() => Object.assign(window.DartAutodarts.wache, { hand: 60000, steckt: 60000, steht: 60000 }));
  await wirf('S4'); await wirf('S4'); await wirf('S4');
  await page.evaluate(() => window.DartAutodarts.neuStarten()); await warte(1200);
  check('steht „takeout“: schnelles Zurücksetzen genügt', befehle.join() === 'reset' && (await darts()) === '4,4,4', befehle.join() + ' ' + (await darts()));
  await wirf('S6'); befehle.length = 0;
  await page.evaluate(() => window.DartAutodarts.neuStarten());
  check('gleich noch einmal gedrückt: ganz neu', await bis(() => befehle.join() === 'reset,stop,start', 5000), befehle.join());
  await warte(400);
  check('…die Aufnahme bleibt stehen und geht weiter', (await darts()) === '6' && (await wirf('S8')) && (await darts()) === '6,8', await darts());
  check('keine Fehler', errors.length === 0, errors.join(' | '));
} catch (e) {
  failures++; console.log('  ✗ Abbruch', e && e.message);
} finally {
  bruecke.kill(); await browser.close(); app.close(); board.close();
}
console.log(failures ? `\n${failures} Test(s) fehlgeschlagen` : '\nAlle Tests bestanden');
process.exit(failures ? 1 : 0);
