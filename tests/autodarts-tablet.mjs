/*
 * Autodarts am Tablet, Ende zu Ende: nachgebauter Board Manager, echte
 * Bruecke, echter Server, zwei Browser im selben Konto (Laptop an der
 * Scheibe, iPad). Geprueft wird, was Julius' neuer Nutzer erlebt: am Laptop
 * koppeln, am iPad waehlen, Laptop-Browser zu - jeder Dart zaehlt am iPad.
 *
 *   node tests/autodarts-tablet.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { hashPassword } from '../server/lib/password.mjs';
import { ereignisPruefen } from '../server/lib/autodarts-funk.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.TEST_PORT) || 3700 + Math.floor(Math.random() * 200);
const BASIS = 'http://127.0.0.1:' + PORT;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-tablet-'));
let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.log(`  ✗ ${name} ${extra}`); }
}
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
async function bis(fn, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await warte(60); } return false; }

console.log('\nForm der Ereignisse');
check('Dart wird auf bekannte Felder gekürzt', JSON.stringify(ereignisPruefen({ typ: 'dart', seq: 3, aufnahme: 2, nr: 1, m: 3, n: 20, label: 'T20', x: 0.1, y: 'q', boese: 1 })) === '{"typ":"dart","d":{"seq":3,"aufnahme":2,"nr":1,"label":"T20","m":3,"n":20,"x":0.1}}');
check('unmögliche Darts fallen raus', [{ m: 3, n: 25 }, { m: 1, n: 21 }, { m: 4, n: 20 }].every((d) => ereignisPruefen({ typ: 'dart', seq: 1, nr: 1, ...d }) === null) && ereignisPruefen({ typ: 'x', seq: 1 }) === null);
process.env.AD_BRUECKE_NICHT_STARTEN = '1';
const B = await import('../tools/autodarts-bruecke/bruecke.mjs');
delete process.env.AD_BRUECKE_NICHT_STARTEN;
{
  const d = (seq, at) => ({ typ: 'dart', ev: { seq }, at });
  const r = B.funkAussieben([d(1, 0), d(2, 0), d(3, 90000)], 100000);
  check('nach langem Netzausfall: alte Darts nicht nachbuchen, nur ihre Zahl melden', r.length === 2 && r[0].typ === 'verpasst' && r[0].ev.anzahl === 2 && r[0].ev.seq === 2 && r[1].ev.seq === 3, JSON.stringify(r));
}

let boardState = { status: 'Throw', event: '', throws: [] };
const befehle = [];
const board = http.createServer((req, res) => {
  if (/^\/api\/(start|stop|reset|config)/.test(req.url)) { befehle.push(req.url); if (req.url === '/api/reset') boardState = { status: 'Throw', event: '', throws: [] }; res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ...boardState, throws: boardState.throws.map((x) => ({ segment: { name: x } })) }));
});
await new Promise((r) => board.listen(0, '127.0.0.1', r));
const wirf = async (x) => { boardState = { status: boardState.throws.length >= 2 ? 'Takeout' : 'Throw', event: 'Throw detected', throws: boardState.throws.concat([x]) }; await warte(350); };
const ziehe = async () => { boardState = { ...boardState, status: 'Takeout in progress', event: 'Takeout started' }; await warte(300); boardState = { status: 'Throw', event: '', throws: [] }; await warte(350); };

let server;
async function serverStart() {
  server = spawn(process.execPath, [path.join(ROOT, 'server/main.mjs')], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DARTS_DB: path.join(TMP, 'darts.db'), DARTS_INVITE_HASH: hashPassword('turnier-einladung'), DARTS_SECURE_COOKIES: '0', NODE_ENV: 'test', DARTS_AD_PULS_MS: '1000' } });
  if (!await bis(() => fetch(BASIS + '/api/ping').then((r) => r.ok, () => false), 15000)) throw new Error('Server kam nicht hoch');
}
await serverStart();

const BR = 3910 + Math.floor(Math.random() * 80);
const KOPPLUNG = path.join(TMP, 'kopplung.json');
let bruecke;
async function brueckeStart() {
  bruecke = spawn(process.execPath, [path.join(ROOT, 'tools/autodarts-bruecke/bruecke.mjs'), '--quelle', 'http://127.0.0.1:' + board.address().port, '--port', String(BR), '--takt', '60', '--herkunft', BASIS, '--kopplung', KOPPLUNG], { stdio: 'ignore' });
  await bis(() => fetch(`http://127.0.0.1:${BR}/status`).then((r) => r.ok, () => false));
}
await brueckeStart();

const pre = process.env.PW_CHROMIUM || '/opt/pw-browsers/chromium';
/* Die umgeschriebene Seite (CSP unten) gilt Chromium als fremd: ohne den Schalter fragte es nach dem Zugriff auf 127.0.0.1. */
const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks'], ...(fs.existsSync(pre) ? { executablePath: pre } : {}) });
const fehlerLog = [];
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
async function geraet(opt, cookies) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block', ...opt });
  if (cookies) await ctx.addCookies(cookies);
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fehlerLog.push(String(e)));
  if (process.env.LAUT) page.on('console', (m) => { if (m.type() === 'error') console.log('   [konsole]', m.text().slice(0, 300)); });
  return { ctx, page };
}
const lade = async (page) => { await page.goto(BASIS + '/index.html'); await page.waitForFunction(() => window.__dart && window.__dart.state() && window.DartAutodarts && window.DartKonto && window.DartKonto.nutzer()); };
const einst = (page) => page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.ui().einstBereich = 'autodarts'; D.setScreen('einst'); });
const klick = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const text = async (page) => (await page.locator('#screen-einst').innerText()).replace(/\s+/g, ' ');
const lage = (page) => page.evaluate(() => window.DartAutodarts.lage().text);

try {
  console.log('\nKoppeln am Laptop');
  const pc = await geraet({});
  await pc.page.goto(BASIS + '/index.html');
  const reg = await pc.page.evaluate(async () => {
    const r = await fetch('/api/register', { method: 'POST', headers: { 'X-Darts-App': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ invite: 'turnier-einladung', email: 'neu@example.org', password: 'pfeile-werfen-123', name: 'Neuer Nutzer' }) });
    return r.status + ' ' + await r.text();
  });
  check('Konto angelegt', /^20/.test(reg), reg);
  await pc.page.evaluate((a) => localStorage.setItem('dart-autodarts-v1', JSON.stringify({ an: true, geprueft: true, adresse: a })), 'http://127.0.0.1:' + BR);
  /* Die CSP des Servers erlaubt nur Port 3190; der Test laeuft daneben. */
  await pc.ctx.route('**/index.html', async (route) => { const r = await route.fetch(); const h = { ...r.headers() }; h['content-security-policy'] = h['content-security-policy'].replace('http://127.0.0.1:3190', 'http://127.0.0.1:' + BR); await route.fulfill({ response: r, headers: h }); });
  await lade(pc.page);
  check('Laptop zählt wie bisher lokal', await bis(async () => (await lage(pc.page)) === 'Autodarts bereit'), await lage(pc.page));
  check('ohne Kopplung kennt der Server keine Scheibe', (await pc.page.evaluate(() => window.DartKonto.ruf('GET', '/api/autodarts/boards'))).boards.length === 0);
  await einst(pc.page);
  await pc.page.locator('[data-action="ei-ad-koppeln"]').waitFor();
  await klick(pc.page, '[data-action="ei-ad-koppeln"]');
  check('gekoppelt, mit dem Server verbunden', await bis(async () => /Verbunden\. Am Tablet/.test(await text(pc.page))), await text(pc.page));
  check('das Laptop-Fenster zählt jetzt nicht mehr selbst', !(await pc.page.evaluate(() => window.DartAutodarts.an())));
  check('Schlüssel liegt in der Datei der Brücke, in /status nicht', JSON.parse(fs.readFileSync(KOPPLUNG, 'utf8')).token.length > 30 && !(await (await fetch(`http://127.0.0.1:${BR}/status`)).text()).includes(JSON.parse(fs.readFileSync(KOPPLUNG, 'utf8')).token));
  const fremdKoppeln = await fetch(`http://127.0.0.1:${BR}/koppeln`, { method: 'POST', headers: { Origin: 'https://boese.example' }, body: '{"weg":true}' });
  const ohneKoppeln = await fetch(`http://127.0.0.1:${BR}/koppeln`, { method: 'POST', body: '{"weg":true}' });
  check('Kopplung ändern nur aus der App', fremdKoppeln.status === 403 && ohneKoppeln.status === 403);
  if (process.env.BILDER) await pc.page.screenshot({ path: path.join(process.env.BILDER, 'laptop-einrichten.png') });
  const cookies = await pc.ctx.cookies();
  await pc.ctx.close();   // Browser am Laptop zu

  console.log('\nZählen am iPad');
  const pad = await geraet({ userAgent: IPAD }, cookies);
  await lade(pad.page);
  await einst(pad.page);
  await pad.page.locator('[data-action="ei-ad-board"]').waitFor();
  check('iPad: Scheibe des Laptops steht da, bereit', /Scheibe an .+ Bereit/.test(await text(pad.page)), await text(pad.page));
  await klick(pad.page, '[data-action="ei-ad-board"]');
  check('iPad: verbunden, Autodarts bereit', await bis(async () => (await lage(pad.page)) === 'Autodarts bereit'), await lage(pad.page));
  if (process.env.BILDER) { await warte(300); await pad.page.screenshot({ path: path.join(process.env.BILDER, 'ipad-verbunden.png') }); }
  const spiel = async (page) => {
    await page.evaluate(() => {
      const D = window.__dart, S = D.state();
      D.ui().overlay = null;
      const pid = D.activeProfiles()[0].id;
      S.game = { kind: 'cricket', id: 'ck' + Date.now(), players: [pid], throws: [], scoring: true, at0: Date.now() };
      D.setScreen('cricket');
    });
    await warte(200);
  };
  const wuerfe = (page) => page.evaluate(() => (window.__dart.state().game.throws || []).map((t) => (t.m || '') + 'x' + t.n).join(' '));
  await spiel(pad.page);
  const t0 = Date.now();
  boardState = { status: 'Throw', event: 'Throw detected', throws: ['T20'] };
  const kam = await bis(async () => (await wuerfe(pad.page)) !== '');
  check('ein Dart steht sofort am iPad (unter 1 s)', kam && Date.now() - t0 < 1000, (Date.now() - t0) + ' ms');
  await wirf('S19'); await wirf('D18');
  check('drei Darts, jeder genau einmal', (await wuerfe(pad.page)) === '3x20 1x19 2x18', await wuerfe(pad.page));
  if (process.env.BILDER) await pad.page.screenshot({ path: path.join(process.env.BILDER, 'ipad-spiel.png') });
  await ziehe();
  await wirf('S17'); await ziehe();
  check('Ziehen nach einem Dart füllt mit Fehlwürfen auf', (await wuerfe(pad.page)).split(' ').length === 6, await wuerfe(pad.page));

  console.log('\nSteuern und Ausfälle');
  const st = await pad.page.evaluate(() => new Promise((f) => window.DartAutodarts.steuern('neustart', f)));
  check('Neustart vom iPad kommt bei Autodarts an', st === true && befehle.join() === '/api/stop,/api/start', befehle.join());
  const boese = await pad.page.evaluate(async () => (await fetch('/api/autodarts/boards/' + window.DartAutodarts.status().board.id + '/steuern?befehl=stop', { method: 'POST', headers: { 'X-Darts-App': '1' } })).status);
  check('unbekannter Befehl abgelehnt', boese === 400, String(boese));

  await spiel(pad.page);
  await pad.ctx.setOffline(true); await warte(200);
  /* setOffline trennt offene Stroeme nicht immer: den Server neu starten trennt sicher. */
  await pad.ctx.setOffline(false);
  server.kill(); await new Promise((r) => server.once('exit', r));
  check('Server weg: iPad sagt es', await bis(async () => (await lage(pad.page)) === 'Keine Verbindung zum Server'), await lage(pad.page));
  await wirf('T19');
  await serverStart();
  check('Server wieder da: iPad und Brücke verbinden sich selbst', await bis(async () => (await lage(pad.page)) === 'Autodarts bereit', 20000), await lage(pad.page));
  await warte(500);
  const nach = await wuerfe(pad.page);
  await wirf('S1'); await wirf('S5');
  check('der Dart aus der Zwischenzeit kommt nach, jeder zählt genau einmal', (await wuerfe(pad.page)) === '3x19 1x1 1x5', nach + ' | ' + await wuerfe(pad.page));
  await ziehe();

  bruecke.kill(); await new Promise((r) => bruecke.once('exit', r));
  check('Laptop aus: iPad sagt, dass der PC fehlt', await bis(async () => /PC an der Scheibe nicht verbunden/.test(await lage(pad.page))), await lage(pad.page));
  await brueckeStart();
  check('Brücke neu gestartet: Kopplung gilt weiter', await bis(async () => (await lage(pad.page)) === 'Autodarts bereit'), await lage(pad.page));
  await spiel(pad.page);
  await wirf('S20');
  check('nach dem Neustart (Laufnummern von vorn) zählt der erste Dart', (await wuerfe(pad.page)) === '1x20', await wuerfe(pad.page));
  await pad.page.reload(); await pad.page.waitForFunction(() => window.DartAutodarts && window.__dart && window.__dart.state());
  await bis(async () => (await lage(pad.page)) === 'Autodarts bereit');
  await pad.page.evaluate(() => { const D = window.__dart; if (D.state().screen !== 'cricket') D.setScreen('cricket'); });
  await wirf('S18');
  check('mitten in der Aufnahme neu geladen: weiter, nichts doppelt', (await wuerfe(pad.page)) === '1x20 1x18', await wuerfe(pad.page));
  await ziehe();

  await spiel(pad.page); befehle.length = 0;
  await wirf('S20'); await wirf('S3');
  await pad.page.evaluate(() => window.__dart.letztenDartZurueck());
  check('Dart am iPad zurückgenommen: Autodarts wird zurückgesetzt', await bis(() => befehle.includes('/api/reset'), 5000), befehle.join());
  await warte(500); await wirf('S19'); await wirf('S18');
  check('…und zählt in derselben Aufnahme weiter', (await wuerfe(pad.page)) === '1x20 1x19 1x18', await wuerfe(pad.page));
  await ziehe();

  console.log('\nVerbindung hängt');
  await spiel(pad.page);
  await wirf('S20');
  server.kill('SIGSTOP');
  await wirf('S19');
  await warte(1500);
  await pad.page.evaluate(() => { window.__dart.spielDart(1, 19, null); window.__dart.spielDart(1, 18, null); });
  await warte(2200);
  server.kill('SIGCONT');
  await warte(1500);
  check('von Hand eingetragen: der Nachzügler wird nicht noch einmal gebucht', (await wuerfe(pad.page)) === '1x20 1x19 1x18', await wuerfe(pad.page));
  await ziehe();
  await wirf('S17');
  check('die nächste Aufnahme zählt normal', (await wuerfe(pad.page)) === '1x20 1x19 1x18 1x17', await wuerfe(pad.page));
  await ziehe();
  await spiel(pad.page);
  server.kill('SIGSTOP');
  await wirf('S16'); await warte(3500);
  server.kill('SIGCONT');
  check('ohne Eingabe von Hand kommt der verspätete Dart noch an', await bis(async () => (await wuerfe(pad.page)) === '1x16'), await wuerfe(pad.page));
  await ziehe();
  bruecke.kill('SIGSTOP');
  check('Laptop schläft ein: das iPad merkt es', await bis(async () => /PC an der Scheibe nicht verbunden/.test(await lage(pad.page)), 22000), await lage(pad.page));
  bruecke.kill('SIGCONT');
  check('…und ist nach dem Aufwachen von selbst wieder da', await bis(async () => (await lage(pad.page)) === 'Autodarts bereit', 15000), await lage(pad.page));

  console.log('\nZwei Geräte, fremdes Konto');
  const hand = await geraet({ userAgent: IPAD }, cookies);
  await lade(hand.page); await einst(hand.page);
  await hand.page.locator('[data-action="ei-ad-board"]').waitFor();
  check('Zuschauen in den Einstellungen löst das iPad nicht ab', (await lage(pad.page)) === 'Autodarts bereit');
  await klick(hand.page, '[data-action="ei-ad-board"]');
  check('das zweite Gerät übernimmt, das erste hört auf', await bis(async () => (await lage(pad.page)) === 'Ein anderes Gerät zählt' && (await lage(hand.page)) === 'Autodarts bereit'), await lage(pad.page) + ' / ' + await lage(hand.page));
  await warte(2500);
  check('das erste erobert nichts von selbst zurück', (await lage(hand.page)) === 'Autodarts bereit' && (await lage(pad.page)) === 'Ein anderes Gerät zählt');
  await pad.page.reload(); await pad.page.waitForFunction(() => window.DartAutodarts && window.__dart && window.__dart.state());
  await warte(800);
  check('Neu laden allein nimmt dem anderen das Zählen nicht weg', (await lage(hand.page)) === 'Autodarts bereit' && (await lage(pad.page)) === 'Ein anderes Gerät zählt', await lage(pad.page) + ' / ' + await lage(hand.page));
  await pad.page.evaluate(() => window.DartAutodarts.uebernehmen());
  check('„Hier übernehmen“ holt es zurück', await bis(async () => (await lage(pad.page)) === 'Autodarts bereit' && (await lage(hand.page)) === 'Ein anderes Gerät zählt'));
  await hand.ctx.close();
  const id = await pad.page.evaluate(() => window.DartAutodarts.status().board.id);
  const fremd = await geraet({});
  await fremd.page.goto(BASIS + '/index.html');
  const f = await fremd.page.evaluate(async (bid) => {
    const h = { 'X-Darts-App': '1', 'Content-Type': 'application/json' };
    const ohne = (await fetch('/api/autodarts/boards/' + bid + '/strom')).status;
    await fetch('/api/register', { method: 'POST', headers: h, body: JSON.stringify({ invite: 'turnier-einladung', email: 'fremd@example.org', password: 'pfeile-werfen-123', name: 'Fremd' }) });
    return [ohne, (await (await fetch('/api/autodarts/boards')).json()).boards.length, (await fetch('/api/autodarts/boards/' + bid + '/strom')).status,
      (await fetch('/api/autodarts/boards/' + bid + '/steuern?befehl=reset', { method: 'POST', headers: h })).status, (await fetch('/api/autodarts/boards/' + bid, { method: 'DELETE', headers: h })).status,
      (await fetch('/api/autodarts/bruecke', { method: 'POST', headers: { ...h, Authorization: 'Bearer ' + 'x'.repeat(43) }, body: '{}' })).status];
  }, id);
  check('ohne Anmeldung, fremdes Konto, falscher Schlüssel: nichts zu sehen, nichts zu steuern', f.join() === '401,0,404,404,404,401', f.join());
  await fremd.ctx.close();

  if (process.env.BILDER) { await pad.page.setViewportSize({ width: 390, height: 844 }); await pad.page.evaluate(() => window.DartAutodarts.ausschalten()); await einst(pad.page); await warte(500); await pad.page.screenshot({ path: path.join(process.env.BILDER, 'handy.png') }); }
  console.log('\nTrennen');
  await pad.page.evaluate((x) => window.DartAutodarts.boardLoeschen(x), id);
  check('Entfernen am iPad: iPad ist aus, die Brücke vergisst den Schlüssel', await bis(async () => !fs.existsSync(KOPPLUNG) && !(await pad.page.evaluate(() => window.DartAutodarts.an()))));
  check('Brücke läuft lokal weiter', (await (await fetch(`http://127.0.0.1:${BR}/status`)).json()).verbunden === true);

  console.log('\nEinrichter: Tablet per Code verbinden');
  const EIN = `http://127.0.0.1:${BR}`;
  const post = (pfad, origin, body) => fetch(EIN + pfad, { method: 'POST', headers: origin ? { Origin: origin } : {}, body });
  check('Einrichter nur von der eigenen Seite, auch nicht aus der App', (await Promise.all([post('/verbinden', BASIS, '{}'), post('/beenden'), post('/energie?an=1', 'https://boese.example'), post('/start?wo=pc', BASIS), post('/app', BASIS)])).every((r) => r.status === 403));
  await einst(pad.page);
  await pad.page.locator('[data-action="ei-ad-code"]').waitFor();
  check('iPad ohne Scheibe: nur „Scheibe verbinden“, keine Schritte für den PC', !/Adresse der Brücke|Schritt 1 von/.test(await text(pad.page)), await text(pad.page));
  if (process.env.BILDER) await pad.page.screenshot({ path: path.join(process.env.BILDER, 'ipad-start.png') });
  await klick(pad.page, '[data-action="ei-ad-code"]');
  await pad.page.locator('.ei-ad-code output').waitFor();
  const code = (await pad.page.locator('.ei-ad-code output').innerText()).trim();
  check('iPad zeigt sechs Ziffern und die Adresse für den PC', /^\d{3} \d{3}$/.test(code) && (await text(pad.page)).includes('/scheibe'), code);
  if (process.env.BILDER) await pad.page.screenshot({ path: path.join(process.env.BILDER, 'ipad-code.png') });
  const kurz = await fetch(BASIS + '/scheibe', { redirect: 'manual' });
  check('/scheibe führt zum Installationsprogramm', kurz.status === 302 && kurz.headers.get('location') === '/download/okki-autodarts-setup.exe');
  /* Die App am PC zaehlt gerade selbst: nach dem Code muss sie aufhoeren. */
  const app = await geraet({}, cookies);
  await app.page.addInitScript((a) => { if (!localStorage.getItem('dart-autodarts-v1')) localStorage.setItem('dart-autodarts-v1', JSON.stringify({ an: true, geprueft: true, adresse: a })); }, EIN);
  await app.ctx.route('**/index.html', async (route) => { const r = await route.fetch(); const h = { ...r.headers() }; h['content-security-policy'] = h['content-security-policy'].replace('http://127.0.0.1:3190', EIN); await route.fulfill({ response: r, headers: h }); });
  await lade(app.page);
  check('App am PC zählt selbst, der Einrichter weiß es', await bis(async () => (await (await fetch(EIN + '/einrichtung')).json()).app === true), await lage(app.page));
  const lap = await geraet({ viewport: { width: 1000, height: 1100 } });
  await lap.page.goto(EIN + '/');
  await lap.page.waitForFunction(() => /Wo wird gezählt/.test(document.getElementById('lage').textContent));
  check('Einrichter: Autodarts und Kameras von selbst grün', await lap.page.evaluate(() => ['s1', 's2'].every((i) => document.getElementById(i).className === 'ok')));
  await lap.page.selectOption('#wo', 'tablet');
  await lap.page.locator('#code').waitFor();
  await lap.page.fill('#code', '12'); await lap.page.click('#codeform button');
  check('zu kurzer Code: klare Meldung', await bis(async () => /sechs Ziffern/.test(await lap.page.innerText('#f4'))));
  await lap.page.fill('#code', code === '000 000' ? '000 001' : '000 000'); await lap.page.click('#codeform button');
  check('falscher Code: klare Meldung, nichts verbunden', await bis(async () => /gilt nicht/.test(await lap.page.innerText('#f4'))) && !fs.existsSync(KOPPLUNG), await lap.page.innerText('#f4'));
  await lap.page.fill('#code', code); await lap.page.click('#codeform button');
  check('richtiger Code: Einrichter fertig', await bis(async () => /Alles fertig/.test(await lap.page.innerText('#lage'))), await lap.page.innerText('#lage'));
  check('iPad zählt danach ohne weiteren Tipp', await bis(async () => (await lage(pad.page)) === 'Autodarts bereit'), await lage(pad.page));
  check('App am PC hört auf zu zählen', await bis(() => app.page.evaluate(() => !window.DartAutodarts.an())));
  await app.ctx.close();
  await spiel(pad.page);
  await wirf('T20');
  check('der erste Dart kommt an', (await wuerfe(pad.page)) === '3x20', await wuerfe(pad.page));
  await ziehe();
  const nochmal = await fetch(BASIS + '/api/autodarts/verbinden', { method: 'POST', body: JSON.stringify({ code }) });
  check('ein Code gilt nur einmal', nochmal.status === 404, String(nochmal.status));
  const zwei = await pad.page.evaluate(async () => {
    const K = window.DartKonto, a = await K.ruf('POST', '/api/autodarts/code'), b = await K.ruf('POST', '/api/autodarts/code');
    return [(await K.ruf('GET', '/api/autodarts/code?nr=' + a.nr)).offen, (await K.ruf('GET', '/api/autodarts/code?nr=' + b.nr)).offen, (await K.ruf('GET', '/api/autodarts/code')).offen];
  });
  check('zwei Geräte holen einen Code: nur der neuere gilt', zwei.join() === 'false,true,false', zwei.join());
  /* Rumpf zurueckhalten und dann alles auf einmal: die Grenze haelt trotzdem. */
  const raten = await Promise.all(Array.from({ length: 40 }, () => new Promise((ok) => {
    const r = http.request(BASIS + '/api/autodarts/verbinden', { method: 'POST', agent: false }, (a) => { a.resume(); ok(a.statusCode); });
    r.on('error', () => ok(0)); r.write('{"code":'); setTimeout(() => r.end('"1"}'), 500);
  })));
  check('Durchprobieren wird gebremst, auch gleichzeitig', raten.filter((x) => x === 404).length <= 10 && raten.includes(429), raten.join());
  check('ohne Anmeldung kein Code', (await fetch(BASIS + '/api/autodarts/code', { method: 'POST', headers: { 'X-Darts-App': '1' } })).status === 401);

  console.log('\nEinrichter unter Windows (Antworten nachgestellt)');
  const win = { version: '1.6.0', autodarts: true, erkennung: true, board: 'Throw', darts: [], app: false, autostart: { moeglich: true, an: true }, energie: { moeglich: true, an: false }, kopplung: { an: false }, start: { moeglich: true, autodartsGefunden: true, wo: 'pc', auto: 'bruecke' } };
  const rufe = [];
  await lap.page.route('**/start?*', (r) => { rufe.push(new URL(r.request().url()).search); const q = new URL(r.request().url()).searchParams; if (q.get('wo')) win.start.wo = q.get('wo'); if (q.get('auto')) win.start.auto = q.get('auto'); return r.fulfill({ json: win }); });
  await lap.page.route('**/einrichtung', (r) => r.fulfill({ json: win }));
  await lap.page.reload();
  await lap.page.locator('#s7').waitFor();
  check('am Bildschirm zählen: App öffnen, kein Code, kein Zuklappen', await lap.page.evaluate(() => !document.getElementById('s5').hidden && document.getElementById('s4').hidden && document.getElementById('s6').hidden) && /App im Vollbild/.test(await lap.page.innerText('#s7')));
  await lap.page.selectOption('#auto', 'alles');
  check('Dropdown: „Alles“ von selbst starten lässt sich wählen', await bis(async () => (await lap.page.getAttribute('#s7', 'class')) === 'ok') && rufe.includes('?auto=alles'), rufe.join());
  if (process.env.BILDER) await lap.page.screenshot({ path: path.join(process.env.BILDER, 'einrichter-bildschirm.png'), fullPage: true });
  win.start.auto = 'bruecke'; await lap.page.selectOption('#wo', 'tablet');
  check('am Tablet zählen: Code und Zuklappen, keine App', await bis(() => lap.page.evaluate(() => !document.getElementById('s4').hidden && !document.getElementById('s6').hidden && document.getElementById('s5').hidden)));
  if (process.env.BILDER) { await lap.page.screenshot({ path: path.join(process.env.BILDER, 'einrichter-tablet.png'), fullPage: true }); await lap.page.setViewportSize({ width: 390, height: 844 }); await lap.page.screenshot({ path: path.join(process.env.BILDER, 'einrichter-schmal.png'), fullPage: true }); }
  await lap.ctx.close();
  check('Brücke beenden', (await post('/beenden', EIN)).status === 200 && await bis(async () => bruecke.exitCode === 0), String(bruecke.exitCode));
  check('keine Skriptfehler', fehlerLog.length === 0, fehlerLog.join(' | '));
} catch (e) {
  failures++; console.log('  ✗ Abbruch', e && e.stack);
} finally {
  try { bruecke.kill(); server.kill(); } catch (e) { /* weg */ }
  await browser.close(); board.close(); fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} Test(s) fehlgeschlagen` : '\nAlle Tests bestanden');
process.exit(failures ? 1 : 0);
