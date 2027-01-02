/*
 * End-to-End-Test der Turnier-App im echten Browser.
 * Start:  npm test
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

/* Antworten fuer /api/..., die ein Test vorgibt (z. B. der Live-Stand der
   Webseite). Ohne Eintrag antwortet der Server wie bisher mit 404: die App
   laeuft dann als lokale App ohne Konto. */
const apiMock = {};
/* Statische Dateien, die ein Test vorübergehend ersetzt (Pfad -> Text), z. B.
   js/liga-sdm.js mit neuen Ergebnissen - ueber den Server, nicht per
   page.route: Anfragen des Service Workers sieht Playwright nicht. */
const dateiMock = {};
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel.startsWith('/api/')) {
    const antwort = apiMock[rel];
    if (antwort) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(antwort)); }
    else { res.writeHead(404); res.end('not found'); }
    return;
  }
  if (dateiMock[rel] !== undefined) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(dateiMock[rel]); return; }
  const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, r));
/* Standard: die normale App. TARGET=dart-turnier.html testet den Einzeldatei-Build. */
const BASE = `http://127.0.0.1:${server.address().port}/${process.env.TARGET || 'index.html'}`;

let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.log(`  ✗ ${name} ${extra}`); }
}
function group(name) { console.log(`\n${name}`); }

/* Browser: PW_CHROMIUM (eigener Pfad), sonst ein vorinstalliertes Chromium, sonst der
   Playwright-eigene Build. Gleiche Regel wie in tests/konto.mjs. */
const preinstalled = process.env.PW_CHROMIUM || '/opt/pw-browsers/chromium';
const browser = await chromium.launch(fs.existsSync(preinstalled) ? { executablePath: preinstalled } : {});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
/* Ladefehler werden über die Antworten geprüft; das automatische /favicon.ico
   des Browsers zählt nicht als Fehler der App. */
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
/*
 * `/api/*` ebenfalls nicht: dieser Test läuft absichtlich gegen einen reinen
 * Dateiserver ohne Backend – genau die Lage, die auch bei GitHub Pages
 * herrscht. Die Konto-Schicht fragt einmal nach, bekommt 404 und schaltet
 * sich still ab. Dass die App dabei sauber weiterläuft, ist der Sinn dieses
 * Durchlaufs; geprüft wird es unten über den fehlenden Konto-Knopf.
 */
page.on('response', (r) => {
  const url = r.url();
  if (r.status() < 400) return;
  if (url.endsWith('/favicon.ico') || url.indexOf('/api/') >= 0) return;
  errors.push('HTTP ' + r.status() + ': ' + url);
});

const $ = (sel) => page.locator(sel);
const visible = (sel) => $(sel).isVisible();
const text = (sel) => $(sel).innerText();
/* Knöpfe und Überschriften stehen per CSS in Versalien – innerText gibt sie
   auch so zurück. Für Textprüfungen deshalb kleinschreiben. */
const textKlein = async (sel) => (await $(sel).innerText()).toLowerCase();
/* Checkout in der Punkte-Eingabe: erst die Dartzahl, dann - ausser im
   Ligaspiel und wenn das Doppel feststeht - das Doppel (DRT-035). */
async function coDarts() {
  /* Geht das Finish im Ligaspiel nur mit drei Darts, fehlt die Frage nach der
     Dartzahl (Julius 29.11.): dann gleich das Doppel - oder es ist schon gebucht. */
  if (await page.locator('#overlay-card [data-action="co-darts"]').count()) await page.locator('#overlay-card [data-action="co-darts"]').first().click();
  if (await page.locator('#overlay-card [data-action="co-doppel"]').count()) await page.locator('#overlay-card [data-action="co-doppel"]').first().click();
}
/* Der Statistik-Reiter der Liga-Seite zeigt die Liga-Statistik (Liga › Statistik). */
async function ligaStatistik() {
  await navTo('liga');
  await page.locator('#liga-tabs button[data-tab="statistik"]').click();
}
/* Die Rangliste je Spielart steht unter Statistik › Mannschaft › Alle Spielarten. */
async function rangAuf() {
  await page.evaluate(() => {
    const D = window.__dart;
    D.ui().stats = Object.assign(D.ui().stats || { spieler: null, kader: 'avg', liga: 'punkte', auf: {} }, { ebene: 'team', umfang: 'alle' });
    D.setScreen('stats');
  });
}
/* Navigation: die Reiter stehen in jedem Kopf (Setup, Turnier, Rangliste, Liga, Spieler). */
async function navTo(screen) {
  /* Die Liga ist ein eigener Bereich ohne Hauptnavigation (Redesign
     Nov. 2026): heraus geht es ueber das Logo (Handy) bzw. seit 13.12.
     ab dem Tablet ueber den Zurueck-Pfeil wie im WM-Bereich. */
  if (await page.evaluate(() => window.__dart && window.__dart.state().screen === 'liga')) {
    if (screen === 'liga') return;
    await page.locator('#liga-kopf .lg-logo:visible, #liga-kopf .lg-zurueck:visible').first().click();
  }
  /* Das Ligaspiel (Redesign Nov. 2026) hat ebenfalls keine Hauptnavigation:
     Spielende -> Zur Uebersicht -> Ligaspiel verlassen. */
  const ls = await page.evaluate(() => { const S = window.__dart && window.__dart.state(); return S && S.tour && S.tour.liga && !window.__dart.ui().overlay ? S.screen : ''; });
  if (ls === 'winner') await page.locator('#ls-ende [data-action="to-tournament"]').click();
  /* Seit 29.11. hinter dem Zahnrad der Uebersicht. */
  if (ls === 'winner' || ls === 'tournament') { await page.locator('#ligaspiel [data-action="la-einst"]').click(); await page.locator('#overlay-card [data-action="to-setup"]').click(); }
  /* Seit 03.12. hat auch die Turnier-Uebersicht kein oberes Menue mehr
     (Julius): heraus geht es ueber ••• › Turnier verlassen. */
  if (!(await visible('#nav')) && await page.evaluate(() => window.__dart.state().screen === 'tournament' && !window.__dart.ui().overlay)) {
    await page.locator('#screen-tournament [data-action="tour-einst"]').click();
    await page.locator('#overlay-card [data-action="to-setup"]').click();
  }
  await page.locator('#nav [data-screen="' + screen + '"]').click();
}
/* Spielerliste: am Handy oeffnet der Tipp auf die Karte das Profil, am
   Tablet erst die Schnellansicht - dort fuehrt "Ganzes Profil" weiter. */
async function profilOeffnen(sel) {
  await page.locator(sel).first().click();
  if (await visible('#players-schnell')) await page.locator('#players-schnell [data-action="open-profile"]').click();
}
const tapText = async (t, scope = 'body') => { await page.locator(`${scope} >> text="${t}"`).first().click(); };

/* Punkte über das Zahlenfeld eingeben (wie am Handy getippt). Im
   Ligaspiel steht das Zahlenfeld im eigenen Spielbild (#lz-spiel). */
const lzAn = async () => (await page.locator('#screen-game.lz.active').count()) > 0;
async function typeScore(n) {
  const pad = (await lzAn()) ? '#lz-spiel .lz-tasten' : '.keypad';
  for (const c of String(n)) await page.locator(`${pad} button[data-key="${c}"]`).click();
  /* Jede Aufnahme wird mit OK bestaetigt -- keine automatische Uebernahme. */
  await page.locator(`${pad} button[data-key="ok"]`).click();
}
/* Double und Triple sind Schalter im Zahlenfeld: Tipp an, nochmal Tipp aus
   (keiner an heisst Single). */
const dartsRaster = async () => ((await lzAn()) ? '#lz-spiel .lz-ziffern' : '#num-grid');
async function setMult(mult) {
  const ist = await page.evaluate(() => window.__dart.ui().mult);
  if (ist === mult) return;
  const g = await dartsRaster();
  if (mult === 1) await page.locator(`${g} button.mult[data-mult="${ist}"]`).click();
  else await page.locator(`${g} button.mult[data-mult="${mult}"]`).click();
}
async function dart(label) {
  const g = await dartsRaster();
  /* D Bull: Double an, dann die Bull-Taste (sie zeigt dann "D Bull"). */
  if (label === 'BULL') { await setMult(2); return page.locator(`${g} button[data-num="25"]`).click(); }
  const mult = label[0] === 'T' ? 3 : label[0] === 'D' ? 2 : 1;
  const num = parseInt(label.replace(/^[TDS]/, ''), 10);
  await setMult(mult);
  await page.locator(`${g} button[data-num="${num}"]`).click();
}
/* Eingabemodus ueber die Kopf-Knoepfe: ⌨ schaltet die Fernsteuerung, ⇄
   wechselt zwischen Punkten und Einzel-Darts. */
async function modus(ziel) {
  /* Ligaspiel: eigenes Spielbild, die Knoepfe stehen in seinem Kopf. */
  if (await lzAn()) {
    const tast = async () => (await page.locator('#lz-spiel.lz-tast').count()) > 0;
    if (ziel === 'turnier') { if (!(await tast())) await page.locator('#lz-spiel [data-action="game-fern"]').click(); return; }
    if (await tast()) await page.locator('#lz-spiel [data-action="game-fern"]').click();
    const lzIst = (await page.locator('#lz-spiel.lz-darts').count()) ? 'darts' : 'total';
    /* Punkte oder Einzel-Darts wechselt das Menue (•••). */
    if (lzIst !== ziel) { await page.locator('#lz-spiel [data-action="game-menu"]').click(); await page.locator('#game-menu-swap').click(); }
    return;
  }
  if (ziel === 'turnier') { if (!(await padIst('turnier'))) await page.locator('#game-fern').click(); return; }
  if (await padIst('turnier')) await page.locator('#game-fern').click();
  const ist = (await padIst('darts')) ? 'darts' : 'total';
  if (ist !== ziel) await page.locator('#game-swap').click();
}
/* Turnier-Zahnrad (Redesign 29.11.): Nachtragen/Abmelden, Verlassen und
   Beenden stehen nicht mehr auf der Seite, sondern im Zahnrad. */
async function turnierAktion(aktion) {
  /* Steht der Knopf sichtbar auf der Seite (z. B. in der Fortsetzen-Box), gilt der. */
  const direkt = page.locator('.screen.active [data-action="' + aktion + '"]:visible').first();
  if (!(await page.locator('#overlay:not(.hidden)').count()) && await direkt.count()) { await direkt.click(); return; }
  if (await page.locator('#screen-tournament.active').count() && !(await page.locator('#overlay:not(.hidden) #overlay-card [data-action="' + aktion + '"]').count())) {
    await page.locator('#screen-tournament [data-action="tour-einst"]').click();
  }
  await page.locator('#overlay:not(.hidden) #overlay-card [data-action="' + aktion + '"]').first().click();
}
/* Seit dem Redesign "Spiel" Teil 2 (29.11.) zeichnet jedes X01 das neue
   Spielbild (#lz-spiel): Karten .lz-karte (am Wurf: .aktiv). */
const karte = (i) => page.locator('#lz-spiel .lz-karte').nth(i);
const amZug = (i) => karte(i).evaluate((e) => e.classList.contains('aktiv'));
const lzDarts = async () => (await page.locator('#lz-spiel.lz-darts').count()) > 0;
/* Welche Eingabe steht? Punkte ('total'), Einzel-Darts ('darts') oder Tastatur ('turnier'). */
async function padIst(art) {
  if (await lzAn()) {
    const tast = (await page.locator('#lz-spiel.lz-tast').count()) > 0;
    const darts = (await page.locator('#lz-spiel.lz-darts').count()) > 0;
    return art === 'turnier' ? tast : art === 'darts' ? !tast && darts : !tast && !darts;
  }
  return visible(art === 'total' ? '#pad-total' : art === 'darts' ? '#pad-darts' : '#pad-key');
}
/* Spiel verlassen geht ueber das Menue (•••). */
async function spielVerlassen() {
  await page.locator((await lzAn()) ? '#lz-spiel [data-action="game-menu"]' : '#game-menu').click();
  await page.locator('#game-menu-overlay [data-action="to-tournament"]').click();
}
const rest = (i) => page.locator('.pcard, .lz-karte').nth(i).locator('.rest, .lz-rest').innerText();
const st = () => page.evaluate(() => window.__dart.standings());
/* GAME ON steht auf der Spieltag-Karte nur am Spieltag selbst (Handy-Block 2):
   zum Start eines Ligaspiels stellt der Test den Stichtag auf den gewaehlten
   Termin und danach wieder auf den festen Stichtag zurueck. */
async function ligaHeute(tag) { await page.evaluate((t) => { window.__ligaHeute = t; window.__dart.render(); }, tag); }
async function ligaSpielStarten() {
  const tag = await page.evaluate(() => {
    const w = document.querySelector('#liga-liste .liga-spieltag.wahl');
    const t = window.LIGA_DATEN.liga.termine.find((x) => x.id === (w && w.getAttribute('data-id')));
    return t ? t.tag : null;
  });
  await ligaHeute(tag);
  await page.locator('#liga-karte [data-action="liga-spiel"]').click();
  /* Ohne Game Day weiter (den prueft tests/ligatag.mjs): der gewoehnliche Startdialog. */
  await page.evaluate(() => { delete window.__dart.state().ligaTag; });
  await ligaHeute('2026-10-01');
}
/* Einen Spieltag in der Liste antippen (nur, wenn er nicht schon gewaehlt ist). */
async function ligaTipp(id) {
  const z = page.locator('#liga-liste .liga-spieltag[data-id="' + id + '"]');
  /* Die Liste zeigt die vergangenen und die naechsten; "Ganze Saison" zeigt alle. */
  if (!(await z.count())) await page.locator('#liga-liste [data-action="liga-saison"]').click();
  if (!(await z.evaluate((e) => e.classList.contains('wahl')))) await z.click();
}

/* Fester Stichtag fuer den Liga-Spielplan: der 1. Spieltag (Heim gegen Dachau)
   ist in den Tests immer der naechste - egal, wann sie laufen. */
await page.addInitScript(() => { window.__ligaHeute = "2026-10-01"; });
await page.goto(BASE);

/* Jede Gruppe laeuft abgefangen: ein Timeout oder Fehler zaehlt als roter Check der Gruppe,
   die Suite laeuft weiter. Vorher riss der erste Fehler den ganzen Lauf ab und alles danach
   blieb ungeprueft. Die Gruppen teilen sich Zustand ueber die Variablen unten (frueher
   Top-Level-const), deshalb stehen die hier auf Modulebene. */
async function gruppe(name, fn) {
  /* NUR=Teilname: nur passende Gruppen (fuer schnelle Laeufe; Gruppen, die
     auf dem Zustand frueherer aufbauen, brauchen den vollen Lauf). */
  if (process.env.NUR && !name.includes(process.env.NUR)) return;
  group(name);
  try { await fn(); }
  catch (e) { check(name + ' (Gruppe abgebrochen)', false, String(e && e.message || e).split(String.fromCharCode(10))[0]); if (process.env.DBG) console.log(String(e && e.stack || e).slice(0, 1500)); }
}
let names, matchCount, rounds, pairs, firstName, activeName, hist0, table1, winner, opts, sumText, final, afterReload, carr, board, c1, champ, avgBoard, legBoard, detail, profileNames, c2, c3, cs, pA, pB, fuehrend, cSum, cCar, cWinner, before, rtwStarter, rA, misses, weiter, rTarget, rGross, wurfZahl, vorWeiter, vorRest, rSum, rCar, rWin, rBefore, kategorien, lines, legend, colors, det, ids, winnerBefore, dartsBefore, restBefore, standingsBefore, loserId, visitsBefore, profileCount, matchesBefore, voided, addable, quoteDartWeg, quotePunkteWeg, histText, histLower, alleIds, wahlHoehe, cOrder, throwsBefore, throwsMid, deadColor, liveColor, bullTot, cgKey, finState, fst, fA, fB, zielzahl, stechenDa, rundeVorher, finSum, finCar, ffA, ffGegner, vorher, rfrage, nachher, wonVorher, bestVorher, qOrder, qIds, amWurf, qSum, qCar, wonNachher, sA, sB, dranId, stand, bA, bB, drei, drei2, tippeQ, soloId, soloVorher, soloNachher, soloProfil, tippe, ntBox, kaderIds, neuerGast, nachtrag, rtwAufbau, eZiel, rtwIds, aufnahme, rtwSt, stCar, feierText, werferName, vorWurf, feierAn, restVorBust, farben, chipFarbe, weg, engine, engineStd, kal, dblId, avgVor, fiErg, fiStand, fiGegner, fiAmWurf, dblName, fiLage1, tokensDrin, gRest, fiLage2, tabEig, ersterSpieltag, rundenSoll, ical, icalPfad, icalInhalt, einzel, wechselProbe, ltZeilen, ltSoll, ltPunkte, ltLegDiff, zoomVor, zoomNach, peNach, visit, malen, fuellIds, vorG3, planWahl, vpTablet, kachel, vorMenu, tVor, tDoppel, tLeer, erste, geht, sbInfo, eigen, eigenP, zwLineup, zwVorher, fehlerVor, zurueck;

async function quickLeg() {
  await typeScore(180); await typeScore(60);   // 321 / 441
  await typeScore(180); await typeScore(60);   // 141 / 381
  await modus('total');
  return typeScore(141);
}

async function cDart(label) {
  if (label === 'MISS') return page.locator('#cricket-grid [data-num="0"]').click();
  const mult = label[0] === 'T' ? 3 : label[0] === 'D' ? 2 : 1;
  const num = parseInt(label.replace(/^[TDS]/, ''), 10);
  return page.locator(`#cricket-grid button[data-num="${num}"][data-mult="${mult}"]`).click();
}

async function rDart(label) {
  if (label === 'MISS') return page.locator('#rtw-pad [data-num="0"]').click();
  const mult = label[0] === 'T' ? 3 : label[0] === 'D' ? 2 : 1;
  const num = parseInt(label.replace(/^[TDS]/, ''), 10);
  const key = page.locator(`#rtw-pad [data-num="${num}"][data-mult="${mult}"]`);
  if (await key.count()) return key.click();
  return null;   // Zahl steht nicht zur Wahl – das ist der Testfall "falsche Zahl"
}

async function ligaAusbullen() {
  if (!(await visible('#screen-bulloff'))) return false;
  await page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
  await page.waitForTimeout(150);
  return true;
}

async function bullOffGo() {
  if (!(await visible('#screen-bulloff'))) return;   // allein wird nicht ausgebullt
  /* Ab drei Spielern: Namen links in Wurf-Reihenfolge antippen (der letzte
     rueckt von selbst nach), dann starten. Bei zweien: direkter Tipp. */
  if (await page.locator('.bo-spalten').count()) {
    while (await page.locator('[data-action="order-pick"]').count()) {
      await page.locator('[data-action="order-pick"]').first().click();
    }
    await page.locator('[data-action="start-order"]').click();
  } else {
    await page.locator('#bulloff-buttons button').first().click();
  }
}

async function reduceLineupToTwo() {
  for (let i = 0; i < 10; i++) {
    const sel = page.locator('.roster-item.selected');
    if ((await sel.count()) <= 2) break;
    await sel.nth(2).click();
  }
}

async function finSetMult(mult) {
  const ist = await page.evaluate(() => window.__dart.ui().mult);
  if (ist === mult) return;
  if (mult === 1) await page.locator(`#fin-pad .num-grid button.mult[data-mult="${ist}"]`).click();
  else await page.locator(`#fin-pad .num-grid button.mult[data-mult="${mult}"]`).click();
}

async function finDart(label) {
  /* Seit 21.11. wie im X01: Double-Schalter und Bull ergeben D Bull. */
  if (label === 'BULL') { await finSetMult(2); return page.locator('#fin-pad button.bull[data-num="25"]').click(); }
  if (label === '25') { await finSetMult(1); return page.locator('#fin-pad button.bull[data-num="25"]').click(); }
  const mult = label[0] === 'T' ? 3 : label[0] === 'D' ? 2 : 1;
  const num = parseInt(label.slice(1), 10);
  await finSetMult(mult);
  return page.locator(`#fin-pad .num-grid button[data-num="${num}"]`).click();
}

async function finCheckout() {
  const route = await page.evaluate(() => {
    const g = window.__dart.game();
    const st = window.__dart.finisherState();
    return window.Checkout.suggest(st.rest[g.players[st.turn]], 3 - st.inVisit);
  });
  if (!route) return false;
  for (const label of route) await finDart(label);
  return true;
}

async function finMiss(n) {
  for (let i = 0; i < n; i++) await page.locator('#fin-pad button.miss').click();
}

async function finVisitEnde() {
  let st = await finState();
  while (st.inVisit !== 0) {
    await page.locator('#fin-pad button.miss').click();
    st = await finState();
  }
}

async function finRundeGewinnen() {
  await finVisitEnde();
  const ok = await finCheckout();
  await finMiss(3);
  return ok;
}

async function t20() {
  await finSetMult(3);
  await page.locator('#fin-pad .num-grid button[data-num="20"]').click();
}

async function legFuer(ziel) {
  if ((await dranId()) !== ziel) await typeScore(60);
  await typeScore(180); await typeScore(60); await typeScore(121);
  await coDarts();
}

async function legFuerDrei(ziel) {
  while ((await dranId()) !== ziel) await typeScore(26);
  await typeScore(180); await typeScore(26); await typeScore(26); await typeScore(121);
  await coDarts();
}

await gruppe('Setup', async () => {
check('Setup-Screen sichtbar', await visible('#screen-setup'));
names = await page.locator('#roster .nm').allInnerTexts();
check('4 Profile vorbelegt', JSON.stringify(names) === '["Lenas","Tobi","Domi","Julius"]', names.join(','));
check('alle vier für das Turnier ausgewählt', (await page.locator('.roster-item.selected').count()) === 4);
check('501 vorausgewählt', await page.locator('[data-setting="start"] button[data-value="501"]').evaluate((e) => e.classList.contains('active')));

});

await gruppe('Setup: Startbild nach Entwurf', async () => {
check('Navigation steht in der Kopfzeile neben der Marke', (await page.locator('#setup-kopf #nav').count()) === 1);
check('die Nummer im Kreis ist die Reihenfolge der Auswahl',
  (await page.locator('.roster-item.selected .check').allInnerTexts()).map((t) => t.trim()).join('') === '1234');
check('Zaehler: 4 gewählt', (await textKlein('#roster-anzahl')).trim() === '4 gewählt');
check('keine Statistikzeile in der Aufstellung, nur Name und Nummer', (await page.locator('#roster .sm').count()) === 0);
check('Spielart-Knoepfe tragen Symbol und Namen', (await page.locator('#mode-select .md').count()) === 0 &&
  (await textKlein('#mode-select button[data-value="cricket"] span')).trim() === 'cricket' && (await page.locator('#mode-select button .mode-ic').count()) === 7);
const vpSetup = page.viewportSize();
await page.setViewportSize({ width: 1180, height: 820 });
check('iPad quer: Spielart links, Spieler in der Mitte, Einstellungen rechts', await page.evaluate(() => {
  const x = (s) => document.querySelector(s).getBoundingClientRect().left;
  return x('#karte-modus') < x('#karte-spieler') && x('#karte-spieler') < x('#karte-einstellungen');
}));
check('ueber den Einstellungen steht die Spielart mit einem Satz',
  (await textKlein('#einst-titel')).trim() === 'x01 turnier' && (await text('#einst-hint')).includes('Jeder gegen jeden'));
check('Navigation als Text-Reiter in Anton: der aktive hell, die anderen leise, kein Strich', await page.evaluate(() => {
  const a = document.querySelector('#setup-kopf #nav button.active'), b = document.querySelector('#setup-kopf #nav button:not(.active)');
  const ca = getComputedStyle(a), cb = getComputedStyle(b);
  return /Anton/.test(ca.fontFamily) && ca.color !== cb.color && ca.borderBottomWidth === '0px' && ca.backgroundColor === 'rgba(0, 0, 0, 0)';
}));
await page.setViewportSize(vpSetup);
check('Ton: Klaenge und Feiern sind Schalter, beide an', (await page.locator('#settings-ton [data-action="schalter"].active:not(.hidden)').count()) === 2 && !(await page.locator('#setting-ansager').isVisible()));
await page.locator('#settings-ton [data-key="ton"]').click();
check('Klaenge aus nach einem Tipp', (await page.evaluate(() => window.__dart.state().settings.ton)) === 0 &&
  !(await page.locator('#settings-ton [data-key="ton"]').evaluate((e) => e.classList.contains('active'))));
await page.locator('#settings-ton [data-key="ton"]').click();
check('und wieder an', (await page.evaluate(() => window.__dart.state().settings.ton)) === 1);
check('Eingabe: Gemischt ist voreingestellt, mit Grenze 170',
  (await page.locator('#eingabe-wahl button[data-value="1"]').evaluate((e) => e.classList.contains('active'))) &&
  (await visible('#setting-dartmode')));
await page.locator('#eingabe-wahl button[data-value="0"]').click();
check('Standard: keine Grenze mehr, Einzel-Darts-Zeile weg',
  (await page.evaluate(() => window.__dart.state().settings.dartModeFrom)) === 0 && !(await visible('#setting-dartmode')));
await page.locator('#eingabe-wahl button[data-value="1"]').click();
check('Gemischt findet die Grenze wieder', (await page.evaluate(() => window.__dart.state().settings.dartModeFrom)) === 170);
await page.locator('#eingabe-wahl button[data-value="2"]').click();
check('Tastatur gemerkt', (await page.evaluate(() => window.__dart.state().settings.tastatur)) === 1);
await page.locator('#eingabe-wahl button[data-value="1"]').click();
await page.locator('[data-action="set-mode"][data-value="hunter"]').click();
check('Hunter: eigene Einstellungen, Start moeglich', !(await page.locator('[data-action="start-game"]').isDisabled()) && (await visible('#settings-hunter')));
await page.locator('[data-action="set-mode"][data-value="501"]').click();
check('zurueck im X01: GAME ON!', !(await page.locator('[data-action="start-game"]').isDisabled()));

});

await gruppe('Startpunkte als Rad (201 bis 701)', async () => {
  const vpRad = page.viewportSize();
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.evaluate(() => { window.__dart.state().mode = '501'; window.__dart.setScreen('setup'); });
  await page.waitForTimeout(400);
  const radMitteWert = () => page.evaluate(() => {
    const b = document.getElementById('start-rad'), r = b.getBoundingClientRect(), mitte = r.left + r.width / 2;
    let best = null, abst = 1e9;
    b.querySelectorAll('button').forEach((k) => { const q = k.getBoundingClientRect(), a = Math.abs(q.left + q.width / 2 - mitte); if (a < abst) { abst = a; best = k.dataset.value; } });
    return best;
  });
  check('201 · 301 · 501 · 701, die 501 steht in der Mitte', (await page.evaluate(() => [...document.querySelectorAll('#start-rad button')].map((x) => x.dataset.value).join(','))) === '201,301,501,701' &&
    (await radMitteWert()) === '501');
  check('Zentrieren beim Aufbau waehlt nichts aus', (await page.evaluate(() => window.__dart.state().settings.start)) === 501);
  await page.evaluate(() => { const b = document.getElementById('start-rad'), k = b.querySelector('[data-value="701"]');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.scrollLeft = k.offsetLeft + k.offsetWidth / 2 - b.clientWidth / 2; });
  await page.waitForTimeout(700);
  check('bis 701 gewischt: gilt, sobald das Rad steht', (await page.evaluate(() => window.__dart.state().settings.start)) === 701);
  await page.locator('#start-rad [data-value="201"]').click();
  await page.waitForTimeout(900);
  check('Antippen dreht 201 in die Mitte und waehlt sie', (await page.evaluate(() => window.__dart.state().settings.start)) === 201 && (await radMitteWert()) === '201');
  await page.locator('#start-rad [data-value="501"]').click();
  await page.waitForTimeout(900);
  check('zurueck auf 501', (await page.evaluate(() => window.__dart.state().settings.start)) === 501);
  await page.setViewportSize(vpRad);
});

await gruppe('Spiel starten: Bestwerte, Handy hoch und quer', async () => {
  const vpVorher = page.viewportSize();
  await page.locator('[data-action="set-mode"][data-value="kaiwen"]').click();
  check('Kaiwen: jede Spielerkachel nennt PB Solo und PB Team', await page.evaluate(() => [...document.querySelectorAll('#roster .roster-item')]
    .every((k) => k.querySelectorAll('.rw').length === 2 && /PB Solo/.test(k.textContent) && /PB Team/.test(k.textContent))));
  await page.locator('[data-action="set-mode"][data-value="cricket"]').click();
  const mitAd = await page.evaluate(() => !!window.DartAutodarts);
  check('Cricket: MPR an den Kacheln, Eingabe Standard oder Autodarts (im Buendel ohne Autodarts keine Zeile)', (await page.locator('#roster .roster-item .rw').first().textContent()).includes('MPR') &&
    (mitAd ? await page.locator('#eingabe-wahl-cr [data-value="0"].active').isVisible() : !(await page.locator('#eingabe-wahl-cr').isVisible())));
  await page.locator('[data-action="set-mode"][data-value="501"]').click();
  check('X01: keine Wertzeile', (await page.locator('#roster .rw').count()) === 0);
  await page.setViewportSize({ width: 390, height: 844 });
  check('Handy hochkant: Reiter unten fest, im Kopf der Titel', await page.evaluate(() => {
    const n = document.getElementById('nav'), r = n.getBoundingClientRect(), t = document.getElementById('kopf-titel');
    return getComputedStyle(n).position === 'fixed' && Math.abs(r.bottom - innerHeight) < 2 && t.textContent === 'Spiel' && getComputedStyle(t).display !== 'none' &&
      document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
  }));
  check('…und GAME ON laesst sich ueber die Leiste hinaus scrollen', await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    return document.querySelector('[data-action="start-game"]').getBoundingClientRect().bottom <= document.getElementById('nav').getBoundingClientRect().top + 1;
  }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({ width: 844, height: 390 });
  check('Handy quer: Kurzzeile statt Eingabe und Ton', await visible('#einst-kurz') && !(await visible('#eingabe-wahl')) && !(await visible('#settings-ton')) &&
    (await page.locator('#einst-kurz').textContent()).includes('Klänge'));
  await page.locator('#einst-kurz').click();
  check('ein Tipp klappt sie auf', (await visible('#eingabe-wahl')) && (await visible('#settings-ton')));
  await page.locator('#einst-kurz').click();
  check('…und wieder zu', !(await visible('#eingabe-wahl')));
  await page.setViewportSize(vpVorher);
});

await gruppe('Tastatur ueberall: Pfeile, Enter, Zurueck', async () => {
{
  const fokus = async () => page.evaluate(() => {
    const a = document.activeElement;
    return a && a !== document.body ? (a.getAttribute('data-action') || '') + ':' + (a.getAttribute('data-id') || a.getAttribute('data-value') || a.getAttribute('data-screen') || a.getAttribute('data-tab') || a.id || (a.textContent || '').trim().slice(0, 20)) : '-';
  });
  /* Am iPad quer: zwei Spalten Spieler, drei Spalten Setup - dort haben
     links/rechts eine Bedeutung. */
  const vpVorher = page.viewportSize();
  await page.setViewportSize({ width: 1133, height: 744 });
  const pid = await page.locator('#roster .roster-item').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('ArrowDown');
  check('erster Pfeil markiert einen Knopf im Setup', (await fokus()) !== '-' &&
    await page.evaluate(() => document.body.classList.contains('tastatur') && document.querySelector('#screen-setup').contains(document.activeElement)));
  /* Von der Aufstellung aus: rechts der Nachbar, runter die naechste Zeile. */
  await page.focus('#roster .roster-item[data-id="' + pid[0] + '"]');
  await page.keyboard.press('ArrowRight');
  check('rechts: der Spieler daneben', (await fokus()) === 'toggle-lineup:' + pid[1], await fokus());
  await page.keyboard.press('ArrowDown');
  check('runter: die Zeile darunter', (await fokus()) === 'toggle-lineup:' + pid[3], await fokus());
  await page.keyboard.press('ArrowLeft');
  check('links: wieder die linke Spalte', (await fokus()) === 'toggle-lineup:' + pid[2], await fokus());
  await page.keyboard.press('Enter');
  check('Enter waehlt den Spieler ab', (await page.locator('#roster .roster-item[data-id="' + pid[2] + '"]').evaluate((e) => e.classList.contains('selected'))) === false);
  check('und die Markierung bleibt auf demselben Spieler', (await fokus()) === 'toggle-lineup:' + pid[2], await fokus());
  await page.keyboard.press('Enter');
  check('noch ein Enter waehlt ihn wieder an', await page.locator('#roster .roster-item[data-id="' + pid[2] + '"]').evaluate((e) => e.classList.contains('selected')));
  /* Links stehen die Spielarten (Entwurf "Spiel"), Enter wechselt die Spielart. */
  await page.focus('#roster .roster-item[data-id="' + pid[1] + '"]');
  await page.keyboard.press('ArrowRight');
  check('von der Aufstellung rechts in die Einstellungen', await page.evaluate(() => !!document.activeElement.closest('#karte-einstellungen')), await fokus());
  await page.focus('#roster .roster-item[data-id="' + pid[0] + '"]');
  await page.keyboard.press('ArrowLeft');
  check('von der Aufstellung links in die Spielart', (await fokus()).startsWith('set-mode:'), await fokus());
  await page.focus('#mode-select button[data-value="cricket"]');
  await page.keyboard.press('Enter');
  check('Enter stellt Cricket ein', (await page.evaluate(() => window.__dart.state().mode)) === 'cricket');
  check('Markierung bleibt auf Cricket', (await fokus()) === 'set-mode:cricket', await fokus());
  await page.keyboard.press('ArrowRight');
  check('rechts weiter in die Aufstellung', await page.evaluate(() => !!document.activeElement.closest('#karte-spieler')), await fokus());
  await page.focus('#mode-select button[data-value="501"]');
  await page.keyboard.press('Enter');
  /* Ziffernblock ohne Pfeile: 2 ist runter. */
  await page.focus('#mode-select button[data-value="quick"]');
  await page.keyboard.press('2');
  check('Ziffer 2 wirkt im Setup als Pfeil runter', (await fokus()) === 'set-mode:501', await fokus());
  /* Navigation per Tastatur: Spieler-Reiter, Enter. */
  await page.focus('#setup-kopf #nav [data-screen="players"]');
  await page.keyboard.press('Enter');
  check('Enter auf dem Reiter wechselt zu Spieler', await visible('#screen-players'));
  await page.keyboard.press('ArrowDown');
  check('Pfeile wandern auch in der Spielerliste', await page.evaluate(() => document.querySelector('#screen-players').contains(document.activeElement)));
  await page.focus('#players-list .player-card');
  await page.keyboard.press('Enter');
  check('Enter waehlt den Spieler fuer die Schnellansicht, die Markierung bleibt', (await visible('#players-schnell')) && (await fokus()).startsWith('spieler-wahl:'), await fokus());
  await page.focus('#players-schnell [data-action="open-profile"]');
  await page.keyboard.press('Enter');
  check('Enter auf "Ganzes Profil" oeffnet das Profil', await visible('#screen-profile'));
  await page.keyboard.press('Escape');
  check('Escape: vom Profil zurueck zur Spielerliste', await visible('#screen-players'));
  await page.keyboard.press('Backspace');
  check('Backspace: von der Spielerliste ins Setup', await visible('#screen-setup'));
  await page.keyboard.press('Escape');
  check('im Setup passiert bei Zurueck nichts mehr', await visible('#screen-setup'));
  /* Statistik: Bestwert-Karten der Rangliste und Navigation per Tastatur. */
  await rangAuf();
  check('die Statistik traegt die Navigation im Kopf', (await visible('#screen-stats')) && (await page.locator('#stats-kopf #nav').count()) === 1);
  await page.focus('#board-kacheln .bk-kachel[data-key="won"]');
  await page.keyboard.press('ArrowRight');
  const kachelFokus = async () => page.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute('data-action') || '') + ':' + (a.getAttribute('data-key') || '') : '-'; });
  check('rechts: die naechste Bestwert-Karte', (await kachelFokus()) === 'board:avg', await kachelFokus());
  await page.keyboard.press('Enter');
  check('Enter waehlt die Kennzahl - die Markierung bleibt auf der Karte',
    (await textKlein('#board-titel')).includes('average') && (await kachelFokus()) === 'board:avg', await kachelFokus());
  await page.focus('#stats-kopf #nav [data-screen="liga"]');
  await page.keyboard.press('Enter');
  check('Enter auf dem Reiter wechselt zur Liga', await visible('#screen-liga'));
  await page.focus('#liga-tabs [data-tab="training"]');
  await page.keyboard.press('Enter');
  check('Enter auf dem Reiter oeffnet Training', await page.evaluate(() => window.__dart.ui().ligaTab === 'training'));
  await page.keyboard.press('Escape');
  check('Escape in der Liga: vom Reiter zurueck zum Spielplan', await page.evaluate(() => (window.__dart.ui().ligaTab || 'plan') === 'plan'));
  await page.keyboard.press('Escape');
  check('noch ein Escape: aus der Liga ins Setup', await visible('#screen-setup'));
  /* Dialoge: Pfeile wandern, Escape schliesst - auch mit Backspace. */
  await page.locator('#screen-setup [data-action="new-profile"]').click();
  check('Dialog offen', await visible('#overlay-card'));
  /* Seit D1 (Audit 11/2026) steht der Fokus beim Oeffnen im Namensfeld; die
     Regel "Backspace schliesst" gilt ohne Fokus in einem Feld. */
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Backspace');
  check('Backspace schliesst den Dialog (kein Feld hatte den Fokus)', !(await visible('#overlay-card')));
  await page.locator('#screen-setup [data-action="new-profile"]').click();
  await page.focus('#overlay-card [data-role="profile-name"]');
  await page.keyboard.type('Ab');
  await page.keyboard.press('Backspace');
  check('im Textfeld loescht Backspace nur ein Zeichen', (await page.inputValue('#overlay-card [data-role="profile-name"]')) === 'A' && await visible('#overlay-card'));
  await page.keyboard.press('Escape');
  check('Escape im Feld verlaesst nur das Feld', await visible('#overlay-card') && await page.evaluate(() => document.activeElement === document.body));
  await page.keyboard.press('Escape');
  check('das naechste Escape schliesst den Dialog', !(await visible('#overlay-card')));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.mode = '501'; S.lineup = D.activeProfiles().slice(0, 4).map((p) => p.id); D.save(); D.setScreen('setup'); });
  await page.setViewportSize(vpVorher);
  await page.mouse.click(5, 5);
}

});

await gruppe('Turnierplan', async () => {
await page.locator('[data-action="start-game"]').click();
check('Tabelle sichtbar', await visible('#screen-tournament'));
check('Navigation steht in der Kopfzeile des Turniers', (await page.locator('#turnier-kopf #nav').count()) === 1);
matchCount = await page.locator('.match-row').count();
check('6 Spiele bei 4 Spielern (jeder gegen jeden)', matchCount === 6, `war ${matchCount}`);
rounds = await page.locator('.round-label').count();
check('3 Runden', rounds === 3, `war ${rounds}`);
pairs = await page.evaluate(() => window.__dart.state().matches.map((m) => m.p.slice().sort().join('|')));
check('keine Paarung doppelt', new Set(pairs).size === 6);

});

await gruppe('Bull-Off & Spielstart', async () => {
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
check('Bull-Off-Screen', await visible('#screen-bulloff'));
check('rechts oben der Zusammenhang: Spiel 1 von 6', (await text('#bulloff-ctx')).trim() === 'Spiel 1 von 6');
check('beide Karten tragen ihr Etikett', (await page.locator('#bulloff-buttons button .bo-tag').count()) === 2);
/* Der Button enthält Avatar und Name – nur den Namen lesen. */
firstName = await page.locator('#bulloff-buttons button').first().locator('span:not(.av)').innerText();
await page.locator('#bulloff-buttons button').first().click();
check('Spiel-Screen', await visible('#screen-game'));
check('beide starten bei 501', (await rest(0)) === '501' && (await rest(1)) === '501');
activeName = await page.locator('#lz-spiel .lz-karte.aktiv .lz-k-name b').innerText();
check('Bull-Off-Sieger beginnt', activeName.toLowerCase().includes(firstName.toLowerCase()), `${activeName} vs ${firstName}`);

});

await gruppe('Punkte-Eingabe (abwechselnd)', async () => {
await typeScore(180);
check('180 abgezogen -> 321', (await rest(0)) === '321');
check('neues Spielbild auch im freien Turnier (Redesign 29.11.): Kopfzeile "Turnier · Spiel 1 von 6 · 501 · Double Out"',
  /^turnier · spiel 1 von 6 · 501 · double out$/i.test((await text('#lz-spiel .lz-zeile')).trim()), await text('#lz-spiel .lz-zeile'));
check('danach ist der Gegner dran', await amZug(1));
await typeScore(60);
check('Gegner 501-60 = 441', (await rest(1)) === '441');
check('Anwurf wechselt zurück', await amZug(0));
await typeScore(180);
check('Rest 141', (await rest(0)) === '141');
check('bei Gegner (441) weiter Punkte-Eingabe', await visible('#lz-spiel .lz-tasten'));
await typeScore(60);
check('Gegner 381', (await rest(1)) === '381');
check('Auto-Umschaltung auf Einzel-Darts bei Rest <= 170', await lzDarts());
hist0 = (await karte(0).locator('.lz-auf').innerText()).replace(/\s+/g, ' ').trim();
check('die Karte zeigt die eigenen Aufnahmen, die juengste vorn', hist0 === '180 180', hist0);
/* Die drei Pfeile stehen am iPad neben dem Zahlenfeld (am Handy nur in der Karte). */
const pfeile = () => page.evaluate(() => [...document.querySelectorAll('#lz-spiel .lz-pf b')].map((b) => b.textContent.trim()).join(' '));
check('Finish-Vorschlag T20 T19 D12 steht in den drei Pfeilen und in der Karte',
  (await pfeile()) === 'T20 T19 D12' && (await text('#lz-spiel .lz-karte.aktiv .lz-weg')).replace(/\s+/g, ' ').includes('T20 T19 D12'), await pfeile());
check('keine Leiste mehr - der Weg steht in der Karte', (await page.locator('#checkout-bar').count()) === 0 && (await page.locator('#lz-spiel .lz-karte.aktiv .lz-weg').count()) === 1);
check('der naechste Wurf ist markiert', await page.evaluate(() =>
  document.querySelector('#lz-spiel .lz-pf.vorgabe.jetzt b').textContent.trim() === 'T20'));

});

await gruppe('Tastenbeschriftung im Einzel-Dart-Modus', async () => {
await setMult(2);
check('Doppel zeigt weiter die Feldzahl 18 (nicht 36)', (await page.locator('#lz-spiel .lz-ed button[data-num="18"]').innerText()).replace(/\s/g, '') === 'D18');
await setMult(3);
check('Triple zeigt T20 statt 60', (await page.locator('#lz-spiel .lz-ed button[data-num="20"]').innerText()).replace(/\s/g, '') === 'T20');
await setMult(1);
check('Single zeigt die blanke Zahl', (await page.locator('#lz-spiel .lz-ed button[data-num="20"]').innerText()).trim() === '20');
check('Einzel-Darts nach Entwurf: Double, Triple, Miss, Bust, 1 bis 20, Loeschen, Bull, OK', await page.evaluate(() => {
  const t = [...document.querySelectorAll('#lz-spiel .lz-ed button')].map((b) => b.textContent.trim().toUpperCase());
  return t.slice(0, 4).join('|') === 'DOUBLE|TRIPLE|MISS|BUST' && t.length === 27 && t[25] === 'BULL' && t[26] === 'OK';
}));

});

await gruppe('Bust-Regel', async () => {
await modus('total');
await typeScore(140); // 141 - 140 = 1 -> Bust, Rest bleibt stehen
check('Rest bleibt 141 nach Bust auf 1', (await rest(0)) === '141');
check('Bust beendet die Aufnahme (Gegner ist dran)', await amZug(1));
await typeScore(60);
check('Gegner 321', (await rest(1)) === '321');
/* "0 Enter" sieht aus wie ein Bust: rot, durchgestrichen, "Bust" (Julius, 10.11.). */
await modus('total');   // der Gemischt-Modus ist fuer 141 Rest auf Einzel-Darts zurueck
await typeScore(0);
check('0 Enter: Rest bleibt 141', (await rest(0)) === '141');
check('0 Enter: auf der Karte rot durchgestrichen wie ein Bust', await karte(0).locator('.lz-neu').evaluate((e) => e.classList.contains('bust') && e.textContent.trim() === '0'));
/* Die 0 wieder zuruecknehmen, damit das Turnier wie geplant weitergeht. */
await page.evaluate(() => { const D = window.__dart; D.action('undo'); D.ui().input = ''; D.ui().error = ''; D.render(); });
check('nach dem Zuruecknehmen: Rest 141, Gegner 321, vorne wieder dran', (await rest(0)) === '141' && (await rest(1)) === '321' && await amZug(0));

});

await gruppe('Einzel-Darts & Checkout', async () => {
check('wieder Einzel-Darts aktiv', await lzDarts());
/* Die drei Pfeile: vor dem ersten Dart der Weg als Vorgabe, dann Dart fuer Dart geworfen. */
check('drei Pfeile vor dem ersten Dart, keiner geworfen', (await page.locator('#lz-spiel .lz-pf').count()) === 3 && (await page.locator('#lz-spiel .lz-pf.geworfen').count()) === 0);
await dart('T20');
check('nach T20 Rest 81', (await rest(0)) === '81');
check('der erste Pfeil steht als geworfen da (Pfeil 1)', await page.evaluate(() => {
  const k = document.querySelectorAll('#lz-spiel .lz-pf');
  return k[0].classList.contains('geworfen') && k[0].querySelector('b').textContent.trim() === 'T20';
}));
check('Restvorschlag T19 D12 in den Pfeilen und in der Karte', (await page.evaluate(() => [...document.querySelectorAll('#lz-spiel .lz-pf b')].map((b) => b.textContent.trim()).join(' '))) === 'T20 T19 D12' &&
  (await text('#lz-spiel .lz-karte.aktiv .lz-weg')).replace(/\s+/g, ' ').includes('T20 T19 D12'));
await dart('T19');
check('nach T19 Rest 24', (await rest(0)) === '24');
await dart('S12'); // dritter Dart, kein Finish: Rest 12
check('Rest 12 nach voller Aufnahme', (await rest(0)) === '12');
check('nach 3 Darts ist der Gegner dran', await amZug(1));
await typeScore(60);

});

await gruppe('Double Out', async () => {
await dart('S12'); // 0 ohne Doppel -> Bust
check('Single 12 auf Rest 12 ist Bust (nur Doppel checkt aus)', (await rest(0)) === '12');
check('Bust beendet die Aufnahme sofort', await amZug(1));
await typeScore(60);
await dart('T20'); // Überwurf
check('Überwurf ist Bust, Rest bleibt 12', (await rest(0)) === '12');
await typeScore(60);
/* Bust-Taste (Julius, 12.11.): statt "Bull x2" steht oben rechts "Bust" - die
   Aufnahme ist ueberworfen, ohne jeden Dart einzutippen. Und mit Double
   zeigt die Bull-Taste "D Bull" (50). */
await dart('S1');
check('S1 auf 12: Rest 11, Aufnahme offen', (await rest(0)) === '11');
await setMult(2);
check('mit Double zeigt die Bull-Taste "D Bull"; "Bull x2" gibt es nicht mehr, dafuer "Bust"', await page.evaluate(() => {
  const b = document.querySelector('#lz-spiel .lz-ed button[data-num="25"]');
  return !!b && b.textContent.replace(/\s+/g, '') === 'DBull' && !document.querySelector('[data-bull]') &&
    !!document.querySelector('#lz-spiel .lz-ed button.bust[data-action="bust-visit"]');
}));
await setMult(1);
check('ohne Double heisst sie wieder "Bull"', await page.evaluate(() => document.querySelector('#lz-spiel .lz-ed button[data-num="25"]').textContent.trim() === 'Bull'));
await page.locator('#lz-spiel .lz-ed button.bust').click();
check('Bust-Taste: Rest bleibt 12, der Gegner ist dran, die Aufnahme steht als Bust mit dem einen Dart im Leg',
  (await rest(0)) === '12' && await amZug(1) &&
  await page.evaluate(() => { const m = window.__dart.currentMatch(); const l = m.legs[m.legs.length - 1]; const v = l.visits[l.visits.length - 1];
    return v.b && v.s === 0 && v.o === 1 && v.d === 3 && !!v.k && v.k.length === 1 && v.k[0].n === 1; }),
  await page.evaluate(() => { const m = window.__dart.currentMatch(); const l = m.legs[m.legs.length - 1]; return JSON.stringify(l.visits[l.visits.length - 1]); }));
/* Der Gegner steht bei 141 - im Einzel-Darts-Bereich tippt er drei T20, sonst 60. */
if (await lzDarts()) { for (const d of ['T20', 'T20', 'T20']) await dart(d); } else await typeScore(60);
check('Finish-Vorschlag D6 in den Pfeilen', (await text('#lz-spiel .lz-pfeile')).replace(/\s+/g, ' ').includes('D6'));
await dart('D6');
check('Spielende: der Dialog im neuen Stil mit Sieg, Stand und Werten', (await visible('#overlay .lz-dlg-erg')) && /sieg/i.test(await text('#overlay-card')));

table1 = await st();
winner = table1.find((p) => p.name.toLowerCase() === firstName.toLowerCase());   // die Ausbull-Knoepfe stehen in Versalien
check('Sieger hat 1 Sieg', winner.won === 1, JSON.stringify(winner));
check('180er gezählt', winner.s180 === 2, String(winner.s180));
check('höchstes Finish 12', winner.highCO === 12, String(winner.highCO));
check('Average = 501 Punkte / geworfene Darts', Math.abs(winner.avg - (501 / winner.darts) * 3) < 0.01, `avg ${winner.avg} bei ${winner.darts} Darts`);

});

await gruppe('Undo', async () => {
await page.locator('#overlay-card [data-action="undo"]').click();
check('Rest wieder 12', (await rest(0)) === '12');
check('Match wieder offen', await page.evaluate(() => !window.__dart.currentMatch().done));
await dart('D6');
check('erneut ausgecheckt', await visible('#overlay .lz-dlg-erg'));

/* Ein Leg im Schnelldurchlauf: Anwerfer checkt mit 180 / 180 / 141 aus. */

});

await gruppe('Checkout über Punkte-Eingabe', async () => {
await page.locator('#overlay-card [data-action="ov-next-match"]').click();
await page.locator('#bulloff-buttons button').first().click();
await typeScore(180); await typeScore(60);
await typeScore(180); await typeScore(60);
await modus('total');
await typeScore(179);
check('179 als unmöglicher Wurf abgelehnt: die Zahl bleibt rot stehen, darueber der Hinweis', /nicht möglich/i.test(await text('#lz-spiel .lz-meldung')) &&
  (await page.locator('#lz-spiel .lz-tipp.rot').count()) === 1);
check('der Hinweis steht gross und rot (Julius 12.11.: war winzig)', await page.evaluate(() => {
  const cs = getComputedStyle(document.querySelector('#lz-spiel .lz-meldung b'));
  return parseFloat(cs.fontSize) >= 15 && cs.color !== cs.backgroundColor;
}));
/* Die rote Zahl wieder loeschen (Loeschen-Taste), dann neu tippen. */
for (let i = 0; i < 3; i++) await page.locator('#lz-spiel .lz-tasten button[data-key="del"]').click();
await typeScore(141);
/* 141 geht nur mit drei Darts: keine Frage nach der Dartzahl, gleich das
   Doppel - vorn das aus der Finish-Tabelle (141 = T20 T19 D12), darunter
   klein alle anderen, die mit 3 Darts moeglich waren (DRT-035). */
check('141: gleich die Frage nach dem Doppel, mit 3 Darts', /welchem doppel/i.test(await text('#overlay-card')) && /mit 3 darts/i.test(await text('#overlay-card')));
check('Doppel-Frage: D12 vorn, drei grosse Knoepfe, die anderen moeglichen darunter, "Weiß nicht" zum Schluss',
  (await page.locator('#overlay-card .lz-dp-top .lz-dp-gross').first().innerText()).trim() === 'D12' &&
  (await page.locator('#overlay-card .lz-dp-top .lz-dp-gross').count()) === 3 &&
  /* 141 mit 3 Darts: sechs Doppel moeglich (12, 15, 17, 18, 20, Bull) - drei oben, drei unten. */
  (await page.locator('#overlay-card .lz-dp-rest .lz-dp').count()) === 3 && (await page.locator('#overlay-card [data-action="co-doppel"][data-d="0"]').count()) === 1,
  await page.evaluate(() => document.querySelector('#overlay-card').innerHTML.replace(/\s+/g, ' ').slice(0, 400)));
check('Doppel-Frage (Julius 12.11.): die drei oben mindestens 60 px hoch, die anderen mindestens 44 px', await page.evaluate(() => {
  const top = [...document.querySelectorAll('#overlay-card .lz-dp-top .lz-dp-gross')].map((b) => b.getBoundingClientRect());
  const rest = [...document.querySelectorAll('#overlay-card .lz-dp-rest .lz-dp')].map((b) => b.getBoundingClientRect());
  return top.every((r) => r.height >= 60) && rest.every((r) => r.height >= 44);
}));
await page.locator('#overlay-card [data-action="co-doppel"][data-d="12"]').click();
check('das Doppel steht an der Aufnahme (dd = 12)', await page.evaluate(() => {
  const m = window.__dart.state().matches.find((x) => x.done && x.legs.some((l) => l.visits.some((v) => v.c && v.dd === 12)));
  return !!m;
}));
check('Ausschlussverfahren: 32 mit 1 Dart ist D16 ohne Frage, 32 mit 2 Darts fuehrt D16, D8, D12 vorn, 50 mit 2 Darts das Bull', await page.evaluate(() => {
  const D = window.__dart, a = D.doppelKandidaten(32, 1), b = D.doppelKandidaten(32, 2), c = D.doppelKandidaten(50, 2);
  return a.alle.length === 1 && a.alle[0] === 16 && b.logisch.join(',') === '16,8,12' && b.andere.length >= 10 && b.andere.indexOf(16) < 0 &&
    c.logisch.join(',') === '25' && c.alle.indexOf(20) >= 0;
}));
check('Match beendet', await visible('#overlay .lz-dlg-erg'));

});

await gruppe('Restliches Turnier & Endstand', async () => {
for (let i = 0; i < 4; i++) {
  await page.locator('#overlay-card [data-action="ov-next-match"], #overlay-card [data-action="ov-finish"]').first().click();
  if (await visible('#screen-bulloff')) await page.locator('#bulloff-buttons button').nth(i % 2).click();
  await quickLeg();
  await coDarts();
}
check('Spielende-Dialog vor der Auswertung', await visible('#overlay .lz-dlg-erg'));
check('Weg zur Spielstatistik angeboten', (await textKlein('#overlay-card')).includes('spielstatistik'));
await page.locator('#overlay-card [data-action="open-summary"]').click();
check('Spielstatistik sichtbar', await visible('#screen-summary'));
sumText = await text('#summary-box');
check('Statistik zeigt Sieger (Pille) und Legs', (await page.locator('#summary-box .st-pille').count()) === 1 && sumText.toLowerCase().includes('legs'));
check('Statistik zeigt Average je Spieler (je Spieler eine Spalte)', (await page.locator('#summary-box .st-kopf .st-sp').count()) === 2 && sumText.includes('3-Dart-Average') &&
  (await page.locator('#summary-box .st-zeile').first().locator('.st-v').count()) === 2);
check('der bessere Wert einer Zeile leuchtet, der Verlauf listet die Legs, der Kopf traegt die Navigation', (await page.locator('#summary-box .st-v.best').count()) >= 1 &&
  (await page.locator('#summary-box .st-verlauf .st-item').count()) >= 1 && (await page.locator('#screen-summary #summary-kopf #nav').count()) === 1);
check('Statistik zeigt Doppelquote und bestes Leg', sumText.includes('Doppelquote') && sumText.includes('Bestes Leg'));
check('Hinweis auf Gesamtstatistik', (await text('#summary-box')).includes('Karriere-Statistik'));
check('das Ergebnis steht genau mittig, auch bei ungleich langen Namen', await page.evaluate(() => {
  const z = document.querySelector('#summary-box .st-ergebnis');
  z.querySelector('.st-sn').textContent = 'Vincent von Frankenberg';
  const b = z.querySelector('.st-stand b').getBoundingClientRect(), r = z.getBoundingClientRect();
  return Math.abs((b.left + b.width / 2) - (r.left + r.width / 2)) < 2;
}));
await page.locator('#summary-actions [data-action="to-winner"]').click();
check('Sieger-Screen', await visible('#screen-winner'));
check('Turniersieger nach Entwurf: Pokal, Endstand mit 4 Plaetzen, der Erste hervorgehoben', (await page.locator('#winner-box .eb-kopf .eb-svg').count()) === 1 &&
  await page.evaluate(() => document.querySelectorAll('#winner-box .eb-row')[0].classList.contains('erster')) &&
  (await page.locator('#winner-box .sg-row').count()) === 4 && (await page.locator('#winner-kopf #nav').count()) === 1);
check('Highlights des Turniers als sechs Kacheln, rechts Rekord und PB', (await page.locator('#winner-box .eb-hl .eb-k').count()) === 6 && (await page.locator('#winner-box .eb-rechts').count()) === 1);
final = await st();
check('alle 6 Spiele gewertet', final.reduce((a, p) => a + p.won, 0) === 6, JSON.stringify(final.map((p) => `${p.name}:${p.won}`)));
check('Tabelle nach Siegen sortiert', final.every((p, i) => i === 0 || final[i - 1].won >= p.won));

});

await gruppe('Persistenz', async () => {
await page.reload();
check('Stand nach Reload erhalten', await visible('#screen-winner'));
afterReload = await st();
check('Statistik nach Reload identisch', JSON.stringify(afterReload.map((p) => p.won)) === JSON.stringify(final.map((p) => p.won)));

carr = () => page.evaluate(() => window.__dart.career());
board = (key) => page.evaluate((k) => window.__dart.ranking(k), key);

});

await gruppe('Karriere-Statistik', async () => {
c1 = await carr();
champ = Object.values(c1).find((s) => s.name.toLowerCase() === firstName.toLowerCase());
check('Karriere zählt alle Spiele des Turniers', Object.values(c1).reduce((a, s) => a + s.matches, 0) === 12, 'Summe Spielteilnahmen');
check('Average über alle Spiele vorhanden', champ.avg > 0 && champ.darts > 0);
check('First-9-Average berechnet', champ.first9 > 0, String(champ.first9));
check('Doppelquote aus Doppelversuchen', champ.doubleAttempts > 0 && champ.doubleQuote > 0, `${champ.checkouts}/${champ.doubleAttempts}`);
check('180er über alle Spiele gezählt', champ.s180 >= 2, String(champ.s180));
check('100+ Aufnahmen gezählt', champ.tons >= champ.s180);

});

await gruppe('Ranglisten', async () => {
await page.locator('#screen-winner [data-action="to-tournament"]').click();
check('Turnier-Übersicht ohne oberes Menü (Julius 03.12.)', !(await visible('#nav')));
await page.locator('#screen-tournament [data-action="tour-einst"]').click();
await page.locator('#overlay-card [data-action="to-setup"]').click();
check('Navigation außerhalb des Spiels sichtbar', await visible('#nav'));
check('Navigation durchgehend deutsch: Spiel · Liga · Statistik · Spieler', (await page.locator('#nav button:not(.hidden)').allInnerTexts())
  .map((t) => t.trim().toLowerCase()).filter((t) => !t.startsWith('wm')).join('|') === 'spiel|liga|statistik|spieler'); // WM nur 1.12.–17.1. (js/wm-daten.js)
await navTo('stats');
check('der Reiter Statistik oeffnet mit der Person (Segment Person / Team, Kopf, Spielerwahl)', (await visible('#screen-stats')) &&
  (await page.locator('#stats-main .st-seg-ebene button.on[data-wert="person"]').count()) === 1 && (await visible('#stats-main .st-held')) && (await visible('#stats-main .st-wahl .lst-wahl-knopf')));
check('die Rangliste je Spielart ist in der Person nicht zu sehen', !(await visible('#stats-rang')));
await rangAuf();
check('Mannschaft › Alle Spielarten zeigt die Rangliste je Spielart', (await visible('#stats-rang')) && (await visible('#board-kacheln')));
check('der Kopf ist der des Setups: Marke und Navigation als Text-Reiter, kein Logo-Menue mehr',
  (await page.locator('#stats-kopf #nav').count()) === 1 && (await page.locator('#logo-menu-overlay').count()) === 0);
check('die Spielart-Zeile nennt Classic mit Spielzahl', /classic .* spiele/i.test(await text('#boards-sub')), await text('#boards-sub'));
check('je Kennzahl eine Bestwert-Karte mit Wert und Namen', await page.evaluate(() => {
  const k = [...document.querySelectorAll('#board-kacheln .bk-kachel')];
  return k.length === 12 && k.every((x) => x.querySelector('.bk-t') && x.querySelector('.bk-v') && x.querySelector('.bk-n')) &&
    k.filter((x) => x.classList.contains('active')).length === 1;
}));
check('die Siege-Karte nennt den Besten mit seinen Siegen', await page.evaluate(() => {
  const k = document.querySelector('#board-kacheln .bk-kachel[data-key="won"]');
  const erste = document.querySelector('#board-list .board-row');
  return !!k && !!erste && erste.textContent.includes(k.querySelector('.bk-n').textContent) && erste.querySelector('.val').textContent === k.querySelector('.bk-v').textContent;
}));
check('die Liste heisst nach der Kennzahl: "… · alle Spieler"', (await textKlein('#board-titel')).endsWith('· alle spieler'), await text('#board-titel'));
check('der Verlauf folgt der Kennzahl (Siege laufen auf)', (await textKlein('#board-chart h2')).startsWith('siege gesamt'), await text('#board-chart h2'));
check('die Rekorde tragen keinen Pokal mehr (keine Emojis in der Statistik, Julius 12.11.)', (await page.locator('#board-rekorde .rekorde-titel .pokal').count()) === 0 && (await text('#board-rekorde .rekorde-titel')).trim().toLowerCase() === 'rekorde');
check('Platz 1 bis 3 tragen Medaillenfarbe', (await page.locator('#board-list .board-row .pos.m1').count()) === 1);
check('der Spielverlauf ist zu, bis man ihn oeffnet', !(await visible('#match-log')));
await page.locator('#board-log-knopf').click();
check('Alle Spiele oeffnet den Verlauf anstelle der Spalten', (await visible('#match-log')) && !(await visible('#board-list')));
await page.locator('[data-action="board-log-zu"]').click();
check('zurueck zur Rangliste', await visible('#board-list'));
check('Average-Rangliste hat Einträge', (await page.locator('.board-row').count()) > 0);
avgBoard = await board('avg');
check('Rangliste absteigend sortiert', avgBoard.every((s, i) => i === 0 || avgBoard[i - 1].avg >= s.avg));
await page.locator('[data-action="board"][data-key="s180"]').click();
check('Kategorie 180er wechselbar', (await text('#board-hint')).includes('Triple 20'));
check('der Verlauf wechselt mit: 180er gesamt', (await textKlein('#board-chart h2')).startsWith('180er gesamt'), await text('#board-chart h2'));
await page.locator('[data-action="board"][data-key="highCO"]').click();
check('Hoechstes Finish: der Verlauf zeigt die Finishes je Spiel, die Legende das hoechste', await page.evaluate(() => {
  const t = document.querySelector('#board-chart h2').textContent;
  const l = document.querySelector('#board-chart .chart-legend');
  return /^höchstes finish –/i.test(t) && (!l || !/Ø/.test(l.textContent));
}));
await page.locator('[data-action="board"][data-key="bestLeg"]').click();
legBoard = await board('bestLeg');
check('Bestes Leg aufsteigend (wenigste Darts zuerst)', legBoard.every((s, i) => i === 0 || legBoard[i - 1].bestLeg <= s.bestLeg));
check('Rekord-Kacheln gefüllt', (await page.locator('.records .rec').count()) === 6);
check('Alle Spiele dokumentiert', (await page.locator('#match-log .log-row').count()) === 6);

});

await gruppe('Spielerprofile', async () => {
await navTo('players');
check('Spielerliste sichtbar', (await page.locator('.player-card').count()) === 4);
check('der Kopf ist der des Setups, darunter Filter Alle · Team · Gaeste und "+ Spieler"',
  (await page.locator('#players-kopf #nav').count()) === 1 &&
  (await page.locator('#players-filter [data-action="players-filter"]').allInnerTexts()).map((t) => t.trim().toLowerCase()).join('|') === 'alle|team|gäste' &&
  (await page.locator('#players-filter [data-action="new-profile"]').count()) === 1);
check('die Zeile zaehlt Team und Gaeste', /4 im team · 0 gäste/i.test(await text('#players-sub')), await text('#players-sub'));
check('jede Karte nennt Average, Siege und 180er', await page.evaluate(() =>
  [...document.querySelectorAll('.player-card')].every((c) => /Ø.*Siege.*180er/s.test(c.textContent))));
check('am Handy keine Schnellansicht - der Tipp oeffnet das Profil', !(await visible('#players-schnell')) &&
  (await page.locator('.player-card').first().getAttribute('data-action')) === 'open-profile');
await page.locator('.player-card').first().click();
check('Profil-Detail offen', await visible('#screen-profile'));
/* Entwurf "Profil": Spielerausweis mit Chips und Form, Kachel Finish-Weg,
   Statistik-Links; die ausfuehrlichen Karten liegen hinter "Alle Stats". */
check('der Spielerausweis zeigt Name, Status-Chip und die Form der letzten Spiele',
  (await page.locator('#profile-detail .pa-ausweis .pa-name').count()) === 1 &&
  (await text('#profile-detail .pa-chip.status')).toLowerCase() === 'mitglied' &&
  (await page.locator('#profile-detail .pa-form .form').count()) > 0);
check('die Kachel Finish-Weg bietet die Finish-Tabelle an, ohne Lieblingsgruppe und ohne Ermitteln',
  (await text('#profile-detail .pa-finish')).includes('übliche Checkout-Weg') &&
  (await page.locator('#profile-detail [data-action="profil-tabelle"]').count()) === 1 &&
  (await page.locator('#profile-detail [data-action="finish-ermitteln"]').count()) === 0);
check('ohne Konto gibt es keine Konto-Kachel', (await page.locator('#profile-detail .pa-konto').count()) === 0);
await page.locator('[data-action="profil-stats"]').click();
check('"Alle Stats" legt die Statistik-Tafel ueber die Kacheln', await visible('#profile-detail .pa-panel'));
detail = await text('#profile-detail');
check('Profil zeigt Scoring-Werte', detail.includes('3-Dart-Average') && detail.includes('First-9-Average'));
check('Profil zeigt Finishing-Werte', detail.includes('Doppelquote') && detail.includes('Bestes Leg'));
check('Profil listet gespielte Spiele (Karte "Alle Zahlen", letzte Spiele)', (await page.locator('#profile-detail #st-zahlen .st-zgr:last-child .st-zl').count()) === 3);
await page.locator('[data-action="profil-panel-zu"]').click();
check('"Fertig" schliesst die Tafel wieder', !(await visible('#profile-detail .pa-panel')));
/* Die Marke im Kopf (Logo und Schriftzug) fuehrt von jeder Hauptseite zum Spiel. */
await page.locator('#profile-kopf .marke').click();
check('ein Tipp auf die Marke im Kopf fuehrt zum Spiel', await visible('#screen-setup'));

});

await gruppe('Neues Profil anlegen', async () => {
await navTo('players');
await page.locator('#screen-players [data-action="new-profile"]').click();
await page.locator('[data-role="profile-name"]').fill('Testspieler');
await page.locator('[data-action="save-profile"]').click();
profileNames = await page.evaluate(() => window.__dart.state().profiles.map((p) => p.name));
check('Profil gespeichert', profileNames.includes('Testspieler'), profileNames.join(','));
check('neues Profil ist für das nächste Turnier ausgewählt', await page.evaluate(() => {
  const s = window.__dart.state();
  return s.lineup.includes(s.profiles.find((p) => p.name === 'Testspieler').id);
}));

});

await gruppe('Turnier abschließen & Archiv', async () => {
/* Ein fertig gespieltes Turnier darf den Spiel-Reiter nicht in der alten
   Tabelle festhalten: der Tipp auf "Spiel" archiviert es und zeigt das Setup. */
await navTo('stats');
await navTo('setup');
check('Spiel-Reiter bei fertigem Turnier: Setup statt alter Tabelle', await visible('#screen-setup'));
check('fertiges Turnier beim Verlassen archiviert', await page.evaluate(() => window.__dart.state().history.length) === 1);
check('kein laufendes Turnier mehr', await page.evaluate(() => window.__dart.state().matches.length) === 0);
c2 = await carr();
check('Karriere-Werte bleiben nach Archivierung erhalten',
  Object.values(c2).reduce((a, s) => a + s.matches, 0) === 12);
check('Turniersieg gezählt', Object.values(c2).reduce((a, s) => a + s.tourWins, 0) === 1);
await page.reload();
c3 = await carr();
check('Archiv übersteht Reload', JSON.stringify(Object.values(c3).map((s) => s.matches)) === JSON.stringify(Object.values(c2).map((s) => s.matches)));

/* Cricket: alle Felder liegen als Single-, Double- und Triple-Block bereit. */
/* Round the World zeigt nur die eigene Zahl: Single/Double/Triple/Miss. */
/* Bull-Off eines Trainings-/Cricket-Spiels bestätigen: bei zwei Spielern per
   Tipp auf den Anfänger, bei mehr über die Reihenfolge-Liste. */
/* Liga-Einzel: seit der SWO 10/2026 wird ausgebullt. In den Tests gewinnt
   der Heimspieler (erster Knopf), damit die Pruefungen dahinter gleich bleiben. */


});

await gruppe('Cricket', async () => {
await navTo('setup');
await reduceLineupToTwo();
check('zwei Spieler in der Aufstellung', (await page.evaluate(() => window.__dart.state().lineup.length)) === 2);
await page.locator('[data-action="set-mode"][data-value="cricket"]').click();
check('Cricket-Einstellungen sichtbar', await visible('#settings-cricket'));
check('501-Einstellungen ausgeblendet', !(await visible('#settings-501')));
/* Der Knopf heisst in jedem Modus gleich – welcher Modus laeuft, sagt die
   Auswahl darueber, nicht der Knopf. */
check('Startknopf heisst überall gleich', (await textKlein('[data-action="start-game"]')).includes('game on!'));
await page.locator('[data-action="start-game"]').click();
check('Bull-Off auch im Cricket', await visible('#screen-bulloff'));
await page.locator('#bulloff-buttons button').first().click();
check('Cricket-Screen', await visible('#screen-cricket'));
check('Board hat 7 Zahlen (20–15 und Bull)', (await page.locator('.cr-num').count()) === 7, String(await page.locator('.cr-num').count()));
check('Menue an der Tafel, Zurueck und vor dem ersten Dart Bust (alle drei daneben) bei den Tasten',
  (await visible('#cricket-grid .cr-menu')) && (await visible('#cricket-grid [data-action="undo-game"]')) && (await textKlein('#cricket-grid .ck-ok')) === 'bust');

await cDart('T20');
cs = await page.evaluate(() => window.__dart.cricketState());
;[pA, pB] = await page.evaluate(() => window.__dart.game().players);
check('Triple schließt eine Zahl sofort (3 Marken)', cs.marks[pA][20] === 3);
check('noch keine Punkte, alle Marken zum Schließen gebraucht', cs.score[pA] === 0);
await cDart('S20');
cs = await page.evaluate(() => window.__dart.cricketState());
check('Treffer auf geschlossene Zahl bringt 20 Punkte', cs.score[pA] === 20, String(cs.score[pA]));
await cDart('T19');
cs = await page.evaluate(() => window.__dart.cricketState());
check('19 ebenfalls zu', cs.marks[pA][19] === 3);
/* Wer vorn liegt, wird an der Punktzahl markiert – aber nur einer, und nur
   wenn ueberhaupt schon Punkte da sind. */
fuehrend = () => page.evaluate(() => {
  const zellen = [...document.querySelectorAll('#cricket-board .ck-pkt')];
  return zellen.map((z) => z.classList.contains('fuehrt'));
});
check('genau einer ist vorn', (await fuehrend()).filter(Boolean).length === 1,
  JSON.stringify(await fuehrend()));
check('und zwar der mit den Punkten', (await fuehrend())[0] === true);
check('nach 3 Darts ist der Gegner am Wurf - seine Karte leuchtet',
  (await textKlein('#cricket-grid .cr-card.act .pname')).includes((await page.evaluate((id) => window.__dart.state().profiles.find((p) => p.id === id).name, pB)).toLowerCase()));
check('die Aufnahme des Vorgaengers bleibt gedimmt unter „Aufnahme“ stehen, bis der Naechste wirft',
  (await page.evaluate(() => [...document.querySelectorAll('#cricket-grid .ck-auf-hoch .ck-slot.alt')].map((s) => s.textContent.trim()).join(' '))) === 'T20 20 T19',
  await page.evaluate(() => [...document.querySelectorAll('#cricket-grid .ck-auf-hoch .ck-slot')].map((s) => s.className + ':' + s.textContent.trim()).join(' ')));
check('Punkte stehen unten in der Zeile PKT', (await page.locator('#cricket-grid .ck-pkt').first().textContent()).trim() === '20');
check('die Karte des Vorgaengers ist nicht mehr hervorgehoben, die des Spielers am Wurf schon',
  (await page.locator('#cricket-grid .cr-card.act').count()) === 1 && (await page.locator('#cricket-grid .cr-card.vorher.act').count()) === 0);
check('Zurueck-Taste auch hochkant mindestens 44 px breit',
  (await page.locator('#cricket-grid .ck-zurueck').boundingBox()).width >= 44);

for (const _ of [1, 2, 3]) await cDart('MISS');
await cDart('T18'); await cDart('T17'); await cDart('T16');
for (const _ of [1, 2, 3]) await cDart('MISS');
await cDart('T15');
cs = await page.evaluate(() => window.__dart.cricketState());
check('sechs Zahlen zu, Bull fehlt noch', cs.marks[pA][15] === 3 && cs.marks[pA][25] === 0);
check('Spiel läuft noch, solange Bull offen ist', !(await page.evaluate(() => window.__dart.game().done)));
await cDart('D25');
cs = await page.evaluate(() => window.__dart.cricketState());
check('Doppel-Bull zählt zwei Marken', cs.marks[pA][25] === 2);
await cDart('S25');
check('alles zu und vorne: Sieg', (await text('#overlay-card')).includes('Glückwunsch'));
check('Sieger korrekt', await page.evaluate((id) => window.__dart.game().winner === id, pA));

await page.locator('#overlay-card [data-action="undo-game"]').click();
check('Undo nimmt den letzten Dart zurück', !(await page.evaluate(() => window.__dart.game().done)));
await cDart('S25');
await page.locator('#overlay-card [data-action="open-summary"]').click();
cSum = await text('#summary-box');
check('Cricket-Statistik zeigt MPR und Marken', cSum.toLowerCase().includes('mpr') && cSum.toLowerCase().includes('marken'));
check('Cricket-Statistik zeigt Punkte und Felder', cSum.includes('Punkte') && cSum.includes('Felder zu'));
await page.locator('#summary-actions [data-action="finish-game"]').click();
check('Cricket gespeichert', await page.evaluate(() => window.__dart.state().history.filter((h) => h.kind === 'cricket').length) === 1);
cCar = await carr();
cWinner = Object.values(cCar).find((s) => s.id === pA);
before = Object.values(c1).find((s) => s.id === pA);
check('Cricket-Sieg in der Karriere', cWinner.cricketWins === 1);
check('MPR berechnet', cWinner.mpr > 0, String(cWinner.mpr));
check('Cricket-Darts zählen NICHT in den 501-Average',
  cWinner.darts === before.darts && cWinner.avg === before.avg,
  `${before.darts} -> ${cWinner.darts} Darts`);
check('Cricket verändert die Doppelquote nicht', cWinner.doubleAttempts === before.doubleAttempts);
check('Cricket zählt nicht als 501-Spiel', cWinner.matches === before.matches);

});

await gruppe('Round the World', async () => {
await page.locator('[data-action="set-mode"][data-value="rtw"]').click();
check('zwei Spielarten zur Wahl',
  (await page.locator('#settings-rtw [data-setting="rtwBoost"] button').count()) === 2);
check('Boost ist voreingestellt',
  await page.evaluate(() => window.__dart.state().settings.rtwBoost === 1));
check('Uhrzeigersinn ist voreingestellt',
  await page.evaluate(() => window.__dart.state().settings.rtwReihe === 0));
/* Die Sprungregeln unten rechnen mit den Zahlen 1 bis 20. */
await page.locator('#settings-rtw [data-setting="rtwReihe"] button[data-value="1"]').click();
await page.locator('[data-action="start-game"]').click();
check('Bull-Off auch im Training', await visible('#screen-bulloff'));
rtwStarter = await page.locator('#bulloff-buttons button').first().locator('span:not(.av)').innerText();
await page.locator('#bulloff-buttons button').first().click();
check('RTW-Screen', await visible('#screen-rtw'));
check('der Bull-Sieger beginnt', (await textKlein('#rtw-turn')).includes(rtwStarter.toLowerCase()), await text('#rtw-turn'));
check('alle starten auf der 1', await page.evaluate(() => {
  const s = window.__dart.rtwState();
  return Object.values(s.target).every((t) => t === 1);
}));
;[rA] = await page.evaluate(() => window.__dart.game().players);
misses = async () => { for (const _ of [1, 2, 3]) await rDart('MISS'); };
weiter = () => page.locator('#screen-rtw [data-action="end-rtw-visit"]').click();   // "Bust" oben rechts
rTarget = async () => (await page.evaluate(() => window.__dart.rtwState())).target[rA];

rGross = () => text('#rtw-pad .rtw-key.gross .z');
check('die eigene Zahl steht groß da', (await rGross()) === '1', await rGross());
check('Fortschritt zeigt die erste von 21 Stationen',
  (await text('#rtw-fortschritt-txt')).includes('1 von 21'), await text('#rtw-fortschritt-txt'));
await rDart('S1');
check('Single rückt ein Feld weiter (1 -> 2)', (await rTarget()) === 2);
check('die große Zahl folgt sofort', (await rGross()) === '2', await rGross());
check('Sprungziel wird angezeigt', (await text('#rtw-pad')).includes('dann 4'));
check('nur die eigene Zahl steht zur Wahl', (await page.locator('#rtw-pad [data-num="9"]').count()) === 0);
await rDart('D2');
check('Double überspringt eine Zahl (2 -> 4)', (await rTarget()) === 4, String(await rTarget()));
await rDart('T4');
check('Triple überspringt zwei Zahlen (4 -> 7)', (await rTarget()) === 7, String(await rTarget()));
/* Getroffen wird selten – deshalb muss eine Aufnahme mit einem Tipp
   abzuschließen sein, statt drei Mal Miss zu verlangen. */
wurfZahl = () => page.evaluate(() => window.__dart.game().throws.length);
vorWeiter = await wurfZahl();
await weiter();
check('Weiter verbucht die ganze Aufnahme als Fehlwürfe',
  (await wurfZahl()) === vorWeiter + 3, `${vorWeiter} -> ${await wurfZahl()}`);
await rDart('T7'); await rDart('T10'); await rDart('T13');
check('drei Darts, dann ist der Nächste dran', (await rTarget()) === 16, String(await rTarget()));
vorRest = await wurfZahl();
await rDart('MISS');
await weiter();
check('Weiter füllt nur die noch offenen Darts auf',
  (await wurfZahl()) === vorRest + 3, `${vorRest} -> ${await wurfZahl()}`);
await rDart('T16'); await rDart('T19');
check('über die 20 hinaus geht es auf Bull', (await rTarget()) === 25, String(await rTarget()));
check('auf Bull steht nur noch Bull oder Miss zur Wahl',
  (await page.locator('#rtw-pad [data-num]').count()) === 2);
check('Bull steht groß da', (await rGross()) === 'Bull', await rGross());
check('Fortschritt zeigt die letzte Station',
  (await text('#rtw-fortschritt-txt')).includes('21 von 21'), await text('#rtw-fortschritt-txt'));
await rDart('MISS');
check('Miss auf Bull ändert nichts', (await rTarget()) === 25);
await misses();
await rDart('S25');
check('nach dem Bull läuft die Runde fair zu Ende',
  !(await page.evaluate(() => window.__dart.game().done)));
check('Hinweis auf die Schlussrunde', (await text('#rtw-turn')).includes('Runde wird zu Ende gespielt'));
check('der fertige Spieler wirft nicht mehr',
  !(await text('#rtw-turn')).includes('Am Wurf ' + (await page.evaluate((id) => window.__dart.state().profiles.find((p) => p.id === id).name, rA))));
await misses();
check('nach der Schlussrunde ist das Spiel beendet', (await text('#overlay-card')).includes('Glückwunsch'));
check('Sieger ist der Bull-Werfer', await page.evaluate((id) => window.__dart.game().winner === id, rA));
await page.locator('#overlay-card [data-action="open-summary"]').click();
rSum = await text('#summary-box');
check('RTW-Ende nach Entwurf: durch mit Bull, Darts, beste Quote', rSum.toLowerCase().includes('durch mit bull') && rSum.toLowerCase().includes('darts') && rSum.toLowerCase().includes('beste quote') && (await page.locator('#summary-box .eb-row').count()) >= 1);
await page.locator('#summary-actions [data-action="finish-game"]').click();
rCar = await carr();
rWin = Object.values(rCar).find((s) => s.id === rA);
rBefore = Object.values(cCar).find((s) => s.id === rA);
check('RTW-Sieg gespeichert', rWin.rtwWins === 1);
check('Bestleistung in Darts festgehalten', rWin.rtwBest > 0, String(rWin.rtwBest));
check('Round-the-World-Darts zählen NICHT in den 501-Average',
  rWin.darts === rBefore.darts && rWin.avg === rBefore.avg,
  `${rBefore.darts} -> ${rWin.darts} Darts`);
check('RTW verändert Doppelquote und 501-Bilanz nicht',
  rWin.doubleAttempts === rBefore.doubleAttempts && rWin.matches === rBefore.matches);
check('RTW zählt auch nicht in die Cricket-Werte', rWin.cricketDarts === rBefore.cricketDarts);

});

await gruppe('Statistik nach Spielmodus', async () => {
await rangAuf();
check('Classic ist voreingestellt', await page.locator('[data-action="board-mode"][data-value="501"]').evaluate((e) => e.classList.contains('active')));
check('Classic-Kategorien sichtbar', (await page.locator('[data-action="board"][data-key="avg"]').count()) === 1);
/* In jedem Modus stehen Siege vorn, dann der Average -- und was vorn steht,
   ist auch das, was beim Moduswechsel als Erstes gezeigt wird. */
kategorien = async () => page.evaluate(() =>
  [...document.querySelectorAll('#board-kacheln .bk-kachel .bk-t')].map((c) => c.textContent.trim()));
check('Siege stehen an erster Stelle', (await kategorien())[0] === 'Siege', (await kategorien()).join(' | '));
check('danach der Average', (await kategorien())[1] === 'Average');
check('und Siege ist voreingestellt',
  await page.locator('[data-action="board"][data-key="won"]').evaluate((e) => e.classList.contains('active')));
check('nur der Erste leuchtet - Name und Zahl, keine Klinge mehr', await page.evaluate(() => {
  const erste = document.querySelector('#board-list .board-row');
  if (!erste) return true;                       // ohne Daten gibt es nichts zu kroenen
  return erste.classList.contains('top') &&
    getComputedStyle(erste, '::after').content === 'none' &&
    getComputedStyle(erste.querySelector('.nm')).textShadow !== 'none';
}));
check('Cricket-Kategorien nicht in Classic', (await page.locator('[data-action="board"][data-key="mpr"]').count()) === 0);
await page.locator('[data-action="board"][data-key="avg"]').click();
check('Verlaufsdiagramm für Classic (Average)', (await page.locator('#board-chart .chart').count()) === 1 && (await textKlein('#board-chart h2')).startsWith('average –'), await text('#board-chart h2'));
lines = await page.locator('#board-chart .chart polyline').count();
check('eine Linie je Spieler', lines >= 2, `${lines} Linien`);
legend = await page.locator('#board-chart .chart-legend .cl').count();
check('unter dem Diagramm steht der beste Schnitt zuerst, der schwaechste zuletzt', await page.evaluate(() => {
  const w = [...document.querySelectorAll('#board-chart .chart-legend .cl b')].map((e) => parseFloat(e.textContent.replace('Ø', '')));
  return w.length > 0 && w.every((v, i) => i === 0 || w[i - 1] >= v);
}));
check('Legende mit Spielerfarben', legend === lines);
colors = await page.locator('#board-chart .chart polyline').evaluateAll((els) => els.map((e) => e.getAttribute('stroke')));
check('jeder Spieler eine eigene Farbe', new Set(colors).size === colors.length, colors.join(' '));
check('Classic-Verlauf zeigt nur Classic-Spiele', (await text('#log-title')).toLowerCase().includes('classic'));

await page.locator('[data-action="board-mode"][data-value="cricket"]').click();
check('Cricket-Tab aktiv', (await page.locator('[data-action="board"][data-key="mpr"]').count()) === 1);
check('bei Cricket ist MPR die erste und vorgewaehlte Kennzahl', await page.evaluate(() => {
  const k = [...document.querySelectorAll('[data-action="board"]')];
  return k[0] && k[0].getAttribute('data-key') === 'mpr' && window.__dart.ui().board === 'mpr';
}));
check('Average-Kategorie nicht bei Cricket', (await page.locator('[data-action="board"][data-key="avg"]').count()) === 0);
check('MPR-Rangliste gefüllt', (await page.locator('.board-row').count()) > 0);
check('Cricket-Verlauf getrennt', (await text('#match-log')).includes('Cricket') && !(await text('#match-log')).includes('Round the World'));

await page.locator('[data-action="board-mode"][data-value="rtw"]').click();
await page.locator('[data-action="board"][data-key="rtwBest"]').click();
check('RTW-Rangliste gefüllt', (await page.locator('.board-row').count()) > 0);
check('auch Round the World hat seinen Verlauf: Bestes Ergebnis je Training', (await visible('#board-chart')) && (await textKlein('#board-chart h2')).startsWith('bestes ergebnis'), await text('#board-chart h2'));
check('bei "weniger ist besser" steht der kleine Wert oben', await page.evaluate(() => {
  const svg = document.querySelector('#board-chart .chart');
  if (!svg) return true;                              // noch zu wenige Trainings fuer eine Linie
  const t = [...svg.querySelectorAll('text')].filter((e) => e.getAttribute('text-anchor') === 'end').map((e) => ({ y: +e.getAttribute('y'), v: parseFloat(e.textContent) }));
  return t.length >= 2 && t.every((x, i) => i === 0 || (t[i - 1].y < x.y && t[i - 1].v <= x.v));
}));
check('RTW-Verlauf getrennt', (await text('#match-log')).includes('Round the World'));

await page.locator('[data-action="board-mode"][data-value="501"]').click();
await page.locator('#board-log-knopf').click();
await page.locator('#match-log .log-row').first().click();
check('Spielstatistik aus dem Verlauf abrufbar', await visible('#screen-summary'));
await page.locator('#screen-summary [data-action="summary-back"]').click();
check('Zurück aus der Statistik', await visible('#screen-stats'));

await navTo('players');
await page.locator('.player-card').first().click();
await page.locator('[data-action="profil-stats"]').click();
/* Überschriften werden per CSS groß gesetzt, daher ohne Groß-/Kleinschreibung prüfen. */
det = (await text('#profile-detail')).toLowerCase();
check('Profil zeigt Cricket-Werte (Karte Weitere Spielarten)', det.includes('cricket') && det.includes('mpr'));
check('Profil zeigt Round-the-World-Werte', det.includes('round the world') && det.includes('kompletter durchlauf'));

});

await gruppe('Regression: gemeldete Fehler', async () => {
/* Frisch anfangen, damit die Prüfungen unabhängig vom bisherigen Verlauf sind. */
await page.evaluate(() => localStorage.clear());
await page.reload();
ids = () => page.evaluate(() => window.__dart.state().profiles.map((p) => p.id));

// (1) Beendetes Match darf nach einem Reload nicht überschreibbar sein
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.locator('#bulloff-buttons button').first().click();
await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);
await modus('total');
await typeScore(141);
await coDarts();
winnerBefore = await page.evaluate(() => window.__dart.currentMatch().winner);
await page.reload();
check('Reload nach Matchende landet in der Spielstatistik, nicht im Spiel',
  await visible('#screen-summary'), await page.evaluate(() => window.__dart.state().screen));
check('das beendete Match ist unverändert',
  (await page.evaluate(() => window.__dart.currentMatch().winner)) === winnerBefore);
dartsBefore = await page.evaluate(() => window.__dart.currentMatch().legs[0].visits.length);
await page.evaluate(() => { window.__dart.state().screen = 'game'; });
await page.reload();
await page.evaluate(() => window.__dart.submitTotal());
check('kein Nachtragen von Würfen in ein beendetes Match',
  (await page.evaluate(() => window.__dart.currentMatch().legs[0].visits.length)) === dartsBefore);

// (2) Einstellungen wirken nicht rückwirkend auf ein laufendes Turnier
await page.locator('#summary-actions [data-action="ov-next-match"]').click();
await page.locator('#bulloff-buttons button').first().click();
await typeScore(180);
restBefore = await rest(0);
await spielVerlassen();
await turnierAktion('to-setup');
await page.locator('[data-setting="start"] button[data-value="301"]').click();
await page.locator('[data-setting="bestOf"] button[data-value="5"]').click();
await navTo('setup');
await page.locator('.match-row .go').first().click();
check('Startpunkte-Wechsel verschiebt das laufende Leg nicht', (await rest(0)) === restBefore, `${restBefore} -> ${await rest(0)}`);
check('Legs pro Spiel bleibt für das laufende Turnier gültig',
  !/best of 5/i.test(await text('#lz-spiel .lz-zeile')), await text('#lz-spiel .lz-zeile'));

// (3) Spieler ausblenden zerstört das laufende Turnier nicht
standingsBefore = (await st()).length;
loserId = await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  return m.p[0];
});
await page.evaluate((id) => {
  const s = window.__dart.state();
  s.profiles.find((p) => p.id === id).hidden = true;
  const i = s.lineup.indexOf(id);
  if (i >= 0) s.lineup.splice(i, 1);
}, loserId);
check('Tabelle behält alle Turnierteilnehmer', (await st()).length === standingsBefore, `${standingsBefore} -> ${(await st()).length}`);
await page.evaluate((id) => {
  const s = window.__dart.state();
  s.profiles.find((p) => p.id === id).hidden = false;
  if (s.lineup.indexOf(id) < 0) s.lineup.push(id);
}, loserId);

// (4) Neues Turnier fragt nach, wenn Ergebnisse vorliegen
await spielVerlassen();
await turnierAktion('to-setup');
await page.locator('[data-action="start-game"]').click();
check('Rückfrage vor dem Verwerfen eines laufenden Turniers',
  (await text('#overlay-card')).includes('Laufendes Turnier beenden'));
await page.locator('#overlay-card [data-action="ov-cancel"]').click();

// (5) Doppeltipp auf die Schnellwahl bucht nur eine Aufnahme
await navTo('setup');
await page.locator('.match-row .go').first().click();
await page.waitForTimeout(400);
visitsBefore = await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length);
await page.locator('[data-quick="60"]').dblclick();
check('Doppeltipp auf die Schnellwahl zählt einmal',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length)) === visitsBefore + 1);

// (6) Multiplikator springt im Cricket zurück auf Single
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('dart-turnier-v1'));
  s.matches = []; s.tour = null; s.current = null; s.screen = 'setup';
  localStorage.setItem('dart-turnier-v1', JSON.stringify(s));
});
await page.reload();
await page.locator('[data-action="set-mode"][data-value="cricket"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
check('je Zahl drei Tasten: Single, Double, Triple - direkt neben der Zeile',
  (await page.locator('#cricket-grid .cr-key[data-mult="1"]').count()) === 8 && (await page.locator('#cricket-grid .cr-key[data-mult="2"]').count()) === 7);   // Single: 6 Zahlen, Bull, Miss
check('alle sechs Zahlen je Block', (await page.locator('#cricket-grid button[data-mult="3"]').count()) === 6);
await cDart('T20');
await cDart('S19');
check('Single und Triple ohne Umschalten',
  await page.evaluate(() => {
    const g = window.__dart.game(), st = window.__dart.cricketState();
    return st.marks[g.players[0]][20] === 3 && st.marks[g.players[0]][19] === 1;
  }));
check('MPR steht unter dem Namen', (await text('#cricket-board')).includes('MPR'));

// (7) Beschädigter Speicherstand wirft Profile und Archiv nicht weg
profileCount = (await ids()).length;
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('dart-turnier-v1'));
  delete s.settings;
  delete s.mode;
  localStorage.setItem('dart-turnier-v1', JSON.stringify(s));
});
await page.reload();
check('unvollständiger Stand wird ergänzt statt verworfen', (await ids()).length === profileCount, `${profileCount} -> ${(await ids()).length}`);

// (8) Kaputter Spielstand bringt den Cricket-Screen nicht zum Absturz
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('dart-turnier-v1'));
  s.screen = 'cricket';
  s.game = { id: 'x', kind: 'cricket', throws: [], done: false };
  localStorage.setItem('dart-turnier-v1', JSON.stringify(s));
});
await page.reload();
check('Spielstand ohne Spielerliste wird verworfen, App bleibt bedienbar', await visible('#screen-setup'));

});

await gruppe('Neue Funktionen aus der Prüfung', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.locator('#bulloff-buttons button').first().click();
await typeScore(100); await typeScore(60); await typeScore(140);
check('keine doppelte Am-Wurf-Zeile - die leuchtende Kachel sagt es selbst',
  await page.locator('#game-turn').isHidden());

// Aufnahme nachträglich korrigieren: ein Tipp auf die letzte Aufnahme neben dem Rest
check('der Wurfverlauf ist aus dem Spielbild verschwunden', !(await page.locator('#history').isVisible()));
check('die letzte Aufnahme steht gross vorn in der Karte',
  (await karte(0).locator('.lz-neu').innerText()) === '140');
await karte(0).locator('button.lz-neu').click();
check('Korrektur-Dialog offen', /aufnahme korrigieren/i.test(await text('#overlay-card')));
for (const d of ['1', '2', '0']) await page.locator(`[data-editkey="${d}"]`).click();
await page.locator('[data-editkey="ok"]').click();
check('korrigierter Wert übernommen',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits[2].s)) === 120);
check('Reststand folgt der Korrektur', (await rest(0)) === String(501 - 100 - 120), await rest(0));
check('die Karte zeigt den korrigierten Wert',
  (await karte(0).locator('.lz-neu').innerText()) === '120');
await karte(0).locator('button.lz-neu').click();
for (const d of ['1', '7', '9']) await page.locator(`[data-editkey="${d}"]`).click();
await page.locator('[data-editkey="ok"]').click();
check('unmöglicher Wert wird abgelehnt', /nicht möglich/i.test(await text('#overlay-card')));
for (const d of ['d', 'e', 'l']) await page.locator('[data-editkey="del"]').click();
for (const d of ['5', '0', '0']) await page.locator(`[data-editkey="${d}"]`).click();
await page.locator('[data-editkey="ok"]').click();
check('zu hoher Wert wird abgelehnt', /mehr als 180|maximal 180/i.test(await text('#overlay-card')), await text('#overlay-card'));
await page.locator('#overlay-card button[data-action="ov-cancel"]').click();

// Spieler nachtragen und abmelden
await spielVerlassen();
matchesBefore = await page.evaluate(() => window.__dart.state().matches.length);
await turnierAktion('roster-change');
await page.locator('#overlay-card [data-action="abmelden-frage"]').first().click();
check('Abmelden fragt: an die Gegner oder streichen',
  (await page.locator('#overlay-card [data-action="abmelden-wo"]').count()) === 1 &&
  (await page.locator('#overlay-card [data-action="abmelden-streichen"]').count()) === 1);
await page.locator('#overlay-card [data-action="abmelden-streichen"]').click();
voided = await page.evaluate(() => window.__dart.state().matches.filter((m) => m.void).length);
check('offene Spiele des Abgemeldeten entfallen', voided > 0, String(voided));
check('gespielte Spiele bleiben erhalten',
  (await page.evaluate(() => window.__dart.state().matches.filter((m) => m.done && m.void).length)) === 0);
check('Tabelle behält den Abgemeldeten', (await st()).length === 4);
await turnierAktion('roster-change');
addable = await page.locator('#overlay-card [data-action="add-player"]').count();
if (addable === 0) {
  await page.locator('#overlay-card [data-action="ov-cancel"]').click();
  await navTo('players');
  await page.locator('#screen-players [data-action="new-profile"]').click();
  await page.locator('[data-role="profile-name"]').fill('Nachzügler');
  await page.locator('[data-action="save-profile"]').click();
  await navTo('setup');
  await turnierAktion('roster-change');
}
await page.locator('#overlay-card [data-action="add-player"]').first().click();
await page.locator('#overlay-card [data-action="ov-cancel"]').click();
check('Nachzügler bekommt Spiele gegen alle',
  (await page.evaluate(() => window.__dart.state().matches.length)) > matchesBefore,
  `${matchesBefore} -> ${await page.evaluate(() => window.__dart.state().matches.length)}`);
check('Nachzügler steht in der Tabelle', (await st()).length === 5);

});

await gruppe('Nachzügler: Runden und alle Geräte (Julius 09.12.)', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
/* Sechs Spieler, Kreis-Plan mit fünf Runden, Runde 1 und 2 gespielt. */
const nz = await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const ids = ['na', 'nb', 'nc', 'nd', 'ne', 'nf', 'ng', 'nh'];
  ids.forEach((id, i) => { if (!S.profiles.some((p) => p.id === id)) S.profiles.push({ id, name: 'Spieler ' + id, avatar: null, hue: 30 * i, created: Date.now() }); });
  const sechs = ids.slice(0, 6);
  const list = sechs.slice(), matches = [];
  for (let r = 0; r < 5; r++) {
    for (let i = 0; i < 3; i++) matches.push({ id: 'nz' + r + i, round: r + 1, p: [list[i], list[5 - i]], starter: null, legs: [], done: r < 2, winner: r < 2 ? list[i] : null, at: r < 2 ? Date.now() : null });
    list.splice(1, 0, list.pop());
  }
  S.tour = { start: 501, bestOf: 1, players: sechs.slice() };
  S.lineup = sechs.slice();
  S.matches = matches;
  S.screen = 'tournament';
  D.action('add-player', { getAttribute: () => 'ng' });
  const neu = S.matches.filter((m) => m.p.includes('ng'));
  const jeRunde = {};
  neu.forEach((m) => { jeRunde[m.round] = (jeRunde[m.round] || 0) + 1; });
  const reihe = S.matches.map((m) => m.round);
  return { anzahl: neu.length, gegner: neu.map((m) => m.p[0]).sort().join(), jeRunde, sortiert: reihe.every((r, i) => i === 0 || reihe[i - 1] <= r), naechste: D.state().matches.find((m) => !m.done && !m.void).round };
});
check('Nachzügler: ein Spiel gegen jeden', nz.anzahl === 6 && nz.gegner === 'na,nb,nc,nd,ne,nf', JSON.stringify(nz));
check('Nachholspiele ab der laufenden Runde, höchstens zwei je Runde', nz.jeRunde[3] === 2 && nz.jeRunde[4] === 2 && nz.jeRunde[5] === 2 && !nz.jeRunde[6], JSON.stringify(nz.jeRunde));
check('Spielplan bleibt nach Runden geordnet, es geht in Runde 3 weiter', nz.sortiert && nz.naechste === 3, JSON.stringify(nz));

/* Kommt er erst in der letzten Runde, holt er zwei je Runde auf und danach eins je Runde. */
const spaet = await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.matches.forEach((m) => { if (m.round <= 4 && !m.p.includes('ng')) { m.done = true; m.winner = m.p[0]; m.at = Date.now(); } });
  S.matches.forEach((m) => { if (m.p.includes('ng') && m.round <= 4) { m.done = true; m.winner = 'ng'; m.at = Date.now(); } });
  D.action('add-player', { getAttribute: () => 'nh' });
  const jeRunde = {};
  S.matches.filter((m) => m.p.includes('nh')).forEach((m) => { jeRunde[m.round] = (jeRunde[m.round] || 0) + 1; });
  return jeRunde;
});
check('später Nachzügler: 2 in der laufenden Runde, danach je Runde eins', spaet[5] === 2 && spaet[6] === 1 && spaet[7] === 1 && spaet[8] === 1 && spaet[9] === 1 && spaet[10] === 1, JSON.stringify(spaet));

/* Ohne Server-Teil (Single-File-Bündel) gibt es kein geteiltes Turnier. */
if (await page.evaluate(() => !!(window.DartSync && window.DartSync.turnier))) {
/* Geteiltes Turnier: der erweiterte Plan geht sofort an den Server ... */
const gesendet = await page.evaluate(async () => {
  const D = window.__dart, S = D.state();
  S.profiles.push({ id: 'ni', name: 'Spieler ni', avatar: null, hue: 99, created: Date.now() });
  S.tour.geteilt = true; S.tour.sid = 'nz_turnier'; S.tour.planStand = 4;
  let plan = null, basis = null;
  const alt = window.DartSync.turnier.planAendern;
  window.DartSync.turnier.planAendern = (p, b) => { plan = JSON.parse(JSON.stringify(p)); basis = b; return Promise.resolve({ turnier: { plan: Object.assign({}, p, { planStand: b + 1 }) } }); };
  const vorher = S.matches.map((m) => m.id);
  D.action('add-player', { getAttribute: () => 'ni' });
  await new Promise((w) => setTimeout(w, 50));
  window.DartSync.turnier.planAendern = alt;
  return { plan, basis, vorher, stand: S.tour.planStand, offen: !!S.tour.planOffen, nachOffen: S.tour.nachOffen || null };
});
const neuIds = gesendet.plan ? gesendet.plan.matches.map((m) => m.id).filter((id) => !gesendet.vorher.includes(id)) : [];
check('geteiltes Turnier: Nachtragen schickt den Plan mit den neuen Partien an den Server',
  gesendet.plan && gesendet.basis === 4 && gesendet.plan.players.includes('ni') && neuIds.length === 8 && gesendet.vorher.every((id) => gesendet.plan.matches.some((m) => m.id === id)),
  JSON.stringify({ basis: gesendet.basis, neu: neuIds.length }));
check('... und danach ist nichts mehr offen', gesendet.stand === 5 && !gesendet.offen && gesendet.nachOffen === null, JSON.stringify(gesendet.stand));

/* ... und das andere Gerät übernimmt Spieler, Partien (gleiche Reihenfolge) und ihre Ergebnisse. */
const drueben = await page.evaluate((g) => {
  const D = window.__dart, S = D.state();
  const neu = g.plan.matches.filter((m) => !g.vorher.includes(m.id));
  /* Stand des anderen Geraets: ohne den Nachzuegler und seine Partien. */
  S.tour.players = S.tour.players.filter((id) => id !== 'ni');
  S.matches = S.matches.filter((m) => !m.p.includes('ni'));
  S.tour.planStand = 4;
  const erste = neu[0];
  const ergebnis = { id: erste.id, round: erste.round, p: erste.p.slice(), starter: erste.p[0], legs: [{ starter: erste.p[0], winner: 'ni', visits: [] }], done: true, winner: 'ni', at: Date.now() };
  D.uebernehmeTurnier({ id: 'nz_turnier', plan: Object.assign({}, g.plan, { planStand: 5 }), partien: [{ matchId: erste.id, result: ergebnis }] });
  const tab = D.standings();
  return {
    reihe: S.matches.map((m) => m.id).join() === g.plan.matches.map((m) => m.id).join(),
    dabei: S.tour.players.includes('ni'),
    sieg: (tab.find((x) => x.id === 'ni') || {}).won,
    stand: S.tour.planStand
  };
}, gesendet);
check('anderes Gerät: Nachzügler mit allen Partien in derselben Reihenfolge', drueben.reihe && drueben.dabei && drueben.stand === 5, JSON.stringify(drueben));
check('anderes Gerät: sein Ergebnis zählt dort in der Tabelle', drueben.sieg === 1, JSON.stringify(drueben));
/* Beide Geräte tragen gleichzeitig je einen Nachzügler nach: das langsamere bekommt 409,
   übernimmt den fremden Plan, plant die Paarung der beiden dazu und schickt nochmal. */
const zugleich = await page.evaluate(async () => {
  const D = window.__dart, S = D.state();
  ['nj', 'nk'].forEach((id) => S.profiles.push({ id, name: 'Spieler ' + id, avatar: null, hue: 77, created: Date.now() }));
  const basisPlan = { start: 501, bestOf: 1, players: S.tour.players.slice(), gaeste: {}, raus: [],
    matches: S.matches.map((m) => ({ id: m.id, round: m.round, p: m.p.slice() })) };
  /* Fremder Plan: nj mit einer Partie gegen jeden. */
  const fremd = JSON.parse(JSON.stringify(basisPlan));
  fremd.players.push('nj');
  basisPlan.players.forEach((id, i) => fremd.matches.push({ id: 'fremd' + i, round: 20, p: [id, 'nj'] }));
  fremd.planStand = 6;
  const gesendet = [];
  const alt = window.DartSync.turnier.planAendern;
  window.DartSync.turnier.planAendern = (p, b) => {
    gesendet.push({ p: JSON.parse(JSON.stringify(p)), b });
    if (gesendet.length === 1) { const e = new Error('Plan geändert'); e.status = 409; e.daten = { turnier: { id: 'nz_turnier', plan: fremd, partien: [] } }; return Promise.reject(e); }
    return Promise.resolve({ turnier: { plan: Object.assign({}, p, { planStand: b + 1 }) } });
  };
  D.action('add-player', { getAttribute: () => 'nk' });
  await new Promise((w) => setTimeout(w, 100));
  window.DartSync.turnier.planAendern = alt;
  const letzt = gesendet[gesendet.length - 1];
  const paar = (a, b) => letzt.p.matches.filter((m) => m.p.includes(a) && m.p.includes(b)).length;
  const ids = letzt.p.matches.map((m) => m.id);
  return { mal: gesendet.length, basis: letzt.b, beide: letzt.p.players.includes('nj') && letzt.p.players.includes('nk'),
    paarJK: paar('nj', 'nk'), fremdDa: fremd.matches.every((m) => ids.includes(m.id)), doppelt: ids.length !== new Set(ids).size,
    nkGegenAlle: basisPlan.players.every((id) => paar(id, 'nk') === 1), offen: !!S.tour.planOffen };
});
check('gleichzeitige Nachzügler: zweiter Versuch auf dem fremden Plan, beide drin, gegeneinander eingeplant',
  zugleich.mal === 2 && zugleich.basis === 6 && zugleich.beide && zugleich.paarJK === 1 && zugleich.fremdDa && !zugleich.doppelt && zugleich.nkGegenAlle && !zugleich.offen,
  JSON.stringify(zugleich));
}
await page.evaluate(() => { const S = window.__dart.state(); S.tour = null; S.matches = []; S.screen = 'setup'; window.__dart.save && window.__dart.save(); });
});

await gruppe('Früher gehen, zwei Scheiben, Zwischendurch (Julius 18.11.)', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.locator('[data-action="start-game"]').click();
/* Erste Partie anfangen, ein Leg an den ersten Spieler, dann muss der zweite gehen. */
erste = await page.evaluate(() => { const m = window.__dart.state().matches[0]; return { id: m.id, a: m.p[0], b: m.p[1] }; });
await page.locator('#schedule .match-row [data-action="open-match"][data-id="' + erste.id + '"]').click();
await page.evaluate((e) => {
  const m = window.__dart.state().matches.find((x) => x.id === e.id);
  m.starter = e.a;
  m.legs = [{ starter: e.a, winner: e.a, visits: [
    { p: e.a, s: 180, d: 3 }, { p: e.b, s: 45, d: 3 }, { p: e.a, s: 180, d: 3 }, { p: e.b, s: 45, d: 3 }, { p: e.a, s: 141, d: 3, c: true } ] },
    { starter: e.b, winner: null, visits: [{ p: e.b, s: 26, d: 3 }] }];
  window.__dart.state().screen = 'game';
  window.__dart.save(); window.__dart.render();
}, erste);
await page.locator('#lz-spiel [data-action="game-menu"]').click();
check('im Turnierspiel bietet das Menü „Spieler muss gehen“', await visible('#game-menu-geht'));
await page.locator('#game-menu-geht').click();
check('es fragt, wer geht', (await text('#overlay-card')).includes('Wer muss gehen'));
await page.locator('#overlay-card [data-action="abmelden-frage"][data-id="' + erste.b + '"]').click();
check('der Dialog nennt die angefangene Partie mit Stand', (await text('#overlay-card')).includes('angefangen, 0:1'), await text('#overlay-card'));
await page.locator('#overlay-card [data-action="abmelden-wo"]').click();
geht = await page.evaluate((e) => {
  const S = window.__dart.state();
  const m = S.matches.find((x) => x.id === e.id);
  const rest = S.matches.filter((x) => x.p.includes(e.b) && x.id !== e.id);
  const tab = window.__dart.standings();
  const a = tab.find((x) => x.id === e.a), b = tab.find((x) => x.id === e.b);
  return { screen: S.screen, done: m.done, winner: m.winner, aufgabe: m.aufgabe, legs: m.legs.length,
    restWo: rest.every((x) => x.done && x.kampflos && x.winner !== e.b), aWon: a.won, aLegs: a.legsWon, bLost: b.lost, bLegsLost: b.legsLost,
    ltw: Math.floor(S.tour.bestOf / 2) + 1, offen: S.matches.filter((x) => !x.done && !x.void && x.p.includes(e.b)).length };
}, erste);
check('die angefangene Partie geht als Aufgabe an den Gegner, Legs bleiben', geht.done && geht.winner === erste.a && geht.aufgabe === erste.b && geht.legs === 2, JSON.stringify(geht));
check('seine übrigen Spiele gehen kampflos an die Gegner', geht.restWo && geht.offen === 0, JSON.stringify(geht));
check('danach steht das Turnier im Bild', geht.screen === 'tournament');
check('Tabelle: Sieg mit aufgefüllten Legs, der Geher hat lauter Niederlagen', geht.aWon >= 1 && geht.aLegs >= geht.ltw && geht.bLost === 3 && geht.bLegsLost >= 3 * geht.ltw, JSON.stringify(geht));
check('im Spielplan steht „Aufgabe“ und „w.o.“', (await text('#schedule')).includes('Aufgabe') && (await text('#schedule')).includes('w.o.'));
check('ohne zweites iPad keine Scheiben-Anzeige', (await page.locator('#schedule .sb-stand').count()) === 0);

/* Zwei Scheiben: geteiltes Turnier nachgestellt, an der anderen Scheibe läuft eine Partie. */
sbInfo = await page.evaluate((e) => {
  const S = window.__dart.state();
  S.tour.geteilt = true; S.tour.meineScheibe = 'S2';
  const offen = S.matches.filter((x) => !x.done && !x.void);
  offen[0].belegtVon = 'Max';
  window.__dart.render();
  return { belegt: offen[0].p, belegtId: offen[0].id };
}, erste);
check('zwei Scheiben: je Scheibe eine Zeile, die eigene zuerst', (await page.locator('#schedule .sb-zeile').count()) === 2 &&
  (await page.locator('#schedule .sb-zeile').first().innerText()).includes('S2'));
check('die andere Scheibe zeigt die laufende Partie', (await page.locator('#schedule .sb-zeile').nth(1).innerText()).toLowerCase().includes('läuft'));
eigen = await page.locator('#schedule .sb-zeile.mein [data-action="open-match"]').getAttribute('data-id').catch(() => null);
eigenP = eigen ? await page.evaluate((id) => window.__dart.state().matches.find((x) => x.id === id).p, eigen) : [];
/* Drei Spieler übrig: jede andere Partie braucht einen von der anderen Scheibe - dann sagt die Zeile, auf wen sie wartet. */
check('die eigene Scheibe schlägt eine freie Partie vor oder nennt, auf wen sie wartet', !!eigen &&
  (!eigenP.some((id) => sbInfo.belegt.includes(id)) || (await page.locator('#schedule .sb-zeile.mein').innerText()).includes('wartet auf')),
  JSON.stringify({ eigen, eigenP, b: sbInfo.belegt }));
/* Ein fünfter Spieler: jetzt gibt es eine freie Partie, die vorgezogen wird. */
await page.evaluate(() => {
  const S = window.__dart.state();
  const frei = S.tour.players.filter((id) => !(S.tour.raus || []).includes(id));
  ['n1', 'n2'].forEach((id, i) => { S.profiles.push({ id, name: 'Neu ' + i, avatar: null, hue: 40 + i, created: Date.now() }); S.tour.players.push(id); });
  S.matches.push({ id: 'mfrei', round: 99, p: ['n1', 'n2'], starter: null, legs: [], done: false, winner: null, at: null });
  window.__dart.render();
});
check('eine spätere Partie mit freien Spielern wird vorgezogen', (await page.locator('#schedule .sb-zeile.mein [data-action="open-match"]').getAttribute('data-id')) === 'mfrei');
await page.evaluate(() => { const S = window.__dart.state(); S.matches = S.matches.filter((m) => m.id !== 'mfrei'); S.tour.players = S.tour.players.filter((id) => id !== 'n1' && id !== 'n2'); S.profiles = S.profiles.filter((p) => p.id !== 'n1' && p.id !== 'n2'); window.__dart.render(); });
check('im Spielplan trägt die laufende Partie ihre Scheibe', (await page.locator('#schedule .match-row .scheibe').count()) >= 1);
/* Tastatur am iPad: Pfeile im Spielplan dürfen an der Scheiben-Zeile nicht stolpern. */
fehlerVor = errors.length;
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowDown');
check('Pfeiltasten im Spielplan mit Scheiben-Anzeige laufen ohne Fehler', errors.length === fehlerVor &&
  (await page.locator('#schedule .match-row.wahl').count()) === 1, errors.slice(fehlerVor).join(' | '));
await page.locator('#schedule [data-action="meine-scheibe"][data-value="S1"]').click();
check('die Scheibe des iPads lässt sich umstellen', await page.evaluate(() => window.__dart.state().tour.meineScheibe === 'S1'));
await page.evaluate(() => { const S = window.__dart.state(); S.tour.geteilt = false; S.matches.forEach((x) => { delete x.belegtVon; }); window.__dart.render(); });

/* Fehltipp beim Namen: Abmeldung zurücknehmen öffnet alle Spiele wieder. */
await turnierAktion('roster-change');
await page.locator('#overlay-card [data-action="abmelden-zurueck"][data-id="' + erste.b + '"]').click();
zurueck = await page.evaluate((e) => {
  const S = window.__dart.state();
  const m = S.matches.find((x) => x.id === e.id);
  return { offen: !m.done && !m.aufgabe && m.legs.length === 2, alle: S.matches.filter((x) => x.p.includes(e.b)).every((x) => !x.done && !x.kampflos && !x.void), raus: (S.tour.raus || []).length };
}, erste);
check('Abmeldung zurücknehmen: alle seine Spiele wieder offen, Legs der angefangenen bleiben', zurueck.offen && zurueck.alle && zurueck.raus === 0, JSON.stringify(zurueck));
await page.locator('#overlay-card [data-action="ov-cancel"]').click();

/* Zwischendurch: nur Finisher und Schnelles 201 (Julius 03.12.2026). */
check('die Zwischendurch-Karte bietet Finisher und Schnelles 201', (await page.locator('#zwischendurch-karte [data-action="zw-wahl"]').count()) === 2 &&
  (await text('#zwischendurch-karte')).includes('Schnelles 201') && (await text('#zwischendurch-karte')).includes('Finisher'));
zwVorher = await page.evaluate(() => ({ start: window.__dart.state().settings.start, bestOf: window.__dart.state().settings.bestOf }));
await page.locator('#zwischendurch-karte [data-action="zw-wahl"][data-kind="quick"]').click();
check('der Dialog wählt die freien Spieler vor', (await page.locator('#overlay-card .zw-chip.an').count()) >= 1);
zwLineup = await page.evaluate(() => window.__dart.state().lineup.slice());
await page.locator('#overlay-card [data-action="zw-los"]').click();
await bullOffGo();
check('das Nebenspiel läuft als Schnelles 201 über ein Leg', await page.evaluate(() => { const S = window.__dart.state(); return !!S.game && S.game.kind === 'quick' && S.game.start === 201 && S.game.bestOf === 1 && S.game.zwischendurch === true && S.screen === 'game'; }));
check('Vorgaben und Turnier-Aufstellung bleiben unberührt', JSON.stringify(await page.evaluate(() => window.__dart.state().lineup)) === JSON.stringify(zwLineup) &&
  JSON.stringify(await page.evaluate(() => ({ start: window.__dart.state().settings.start, bestOf: window.__dart.state().settings.bestOf }))) === JSON.stringify(zwVorher));
await page.evaluate(() => { const D = window.__dart; D.state().game.legs[0].visits.push({ p: D.state().game.p[0], s: 60, d: 3 }); D.save(); });
await page.locator('#screen-game [data-action="game-menu"]').first().click();
await page.locator('#game-menu-overlay [data-action="to-tournament"]').click();
check('Spiel verlassen führt zurück ins Turnier', await page.evaluate(() => window.__dart.state().screen === 'tournament'));
check('die Karte zeigt das laufende Nebenspiel', (await text('#zwischendurch-karte')).includes('Schnelles 201'));
await page.locator('#schedule .match-row .go:not(.wo)').first().click().catch(() => {});
check('eine Turnierpartie startet erst nach dem Nebenspiel', await page.evaluate(() => { const S = window.__dart.state(); return S.screen === 'tournament' && S.game && S.game.kind === 'quick'; }) &&
  (await text('#overlay-card')).includes('Nebenspiel'));
await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
await page.locator('#zwischendurch-karte [data-action="zw-beenden"]').click();
check('mit Wurf fragt Beenden nach', await page.locator('#overlay-card').isVisible());
await page.evaluate(() => { const D = window.__dart; D.state().game.legs[0].visits = []; D.save(); });
await page.locator('#overlay-card [data-action="ov-cancel"]').click().catch(() => {});
await page.locator('#zwischendurch-karte [data-action="zw-beenden"]').click();
check('ein Nebenspiel ohne Wurf ist sofort weg', await page.evaluate(() => !window.__dart.state().game && window.__dart.state().screen === 'tournament'));
});

await gruppe('Regression: Nebenwirkungen der ersten Korrekturrunde', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.locator('#bulloff-buttons button').first().click();

// Zwei gleiche Aufnahmen kurz nacheinander müssen beide zählen
await page.locator('[data-quick="60"]').click();
await page.waitForTimeout(200);
await page.locator('[data-quick="60"]').click();
check('zwei gleiche Aufnahmen hintereinander zählen beide',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length)) === 2);

// Legzeile folgt dem Turnier, nicht dem Setup
await spielVerlassen();
await turnierAktion('to-setup');
await page.locator('[data-setting="bestOf"] button[data-value="5"]').click();
await navTo('setup');
await page.locator('.match-row .go').first().click();
check('Kopfzeile zeigt weiter die Turnierregel (ein Leg, kein Best of)',
  !/best of/i.test(await text('#lz-spiel .lz-zeile')) && /double out/i.test(await text('#lz-spiel .lz-zeile')), await text('#lz-spiel .lz-zeile'));

// Ergebnis nach dem Overlay noch korrigierbar (Spieler hat schon 60 geworfen)
await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);
await modus('total');
await typeScore(81);
await coDarts();
await page.locator('#overlay-card [data-action="open-summary"]').click();
check('Spielstatistik bietet das Zurücknehmen an',
  (await page.locator('#summary-actions [data-action="reopen-match"]').count()) === 1);
await page.locator('#summary-actions [data-action="reopen-match"]').click();
check('Match ist wieder offen', await page.evaluate(() => !window.__dart.currentMatch().done));
check('das Finish wurde zurückgenommen', (await rest(0)) === '81', await rest(0));

// Dialoge lassen sich per Tipp daneben schließen
await karte(0).locator('button.lz-neu').click();
check('Korrektur-Dialog offen', await visible('#overlay'));
await page.locator('#overlay').click({ position: { x: 5, y: 5 } });
check('Tipp neben den Dialog schließt ihn', !(await visible('#overlay')));

});

await gruppe('Regression: zweite Prüfungsrunde', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();

// Doppeltipp auf "Nächstes Spiel" darf den Bull-Off nicht überspringen
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().dblclick();
check('Doppeltipp überspringt den Bull-Off nicht', await visible('#screen-bulloff'),
  await page.evaluate(() => window.__dart.state().screen));
await page.locator('#bulloff-buttons button').first().click();

// Doppeltipp auf "Start" im Spielplan darf keine Aufnahme buchen
await spielVerlassen();
await page.locator('.match-row .go').first().dblclick();
check('Doppeltipp auf Start bucht keine Aufnahme',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length)) === 0);

// Doppelquote: gleiche Würfe über beide Eingabewege
await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);
/* Rest 141 -> T20/T19 lassen 24 stehen, der dritte Dart liegt also auf
   einem möglichen Doppel und zählt als Versuch. */
await dart('T20'); await dart('T19'); await dart('S4');
await typeScore(60);
await dart('D10');   // Rest 20, getroffen -> Versuch mit Treffer
quoteDartWeg = await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  const s = window.__dart.stats();
  return { versuche: s[m.p[0]].doubleAttempts, treffer: s[m.p[0]].doubleHits, quote: s[m.p[0]].doubleQuote };
});
check('Doppelversuche werden dartgenau gezählt',
  quoteDartWeg.versuche === 2 && quoteDartWeg.treffer === 1 && Math.round(quoteDartWeg.quote) === 50,
  JSON.stringify(quoteDartWeg));
quotePunkteWeg = await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  const leg = m.legs[0];
  // Aufnahme ohne Einzeldarts (wie über die Punkte-Eingabe) einfügen
  leg.visits.push({ p: m.p[1], s: 20, d: 3, b: false, c: false, o: 0 });
  const st = window.__dart.stats();
  return { versuche: st[m.p[1]].doubleAttempts, treffer: st[m.p[1]].doubleHits };
});
check('Punkte-Eingabe erzeugt keine geschätzten Doppelversuche',
  quotePunkteWeg.versuche === 0, JSON.stringify(quotePunkteWeg));

// Obergrenze beim Nachtragen
await page.evaluate(() => {
  const s = window.__dart.state();
  while (s.profiles.length < 15) {
    s.profiles.push({ id: 'x' + s.profiles.length, name: 'Test' + s.profiles.length, avatar: null, hue: 200, created: Date.now() });
  }
  s.tour.players = s.profiles.slice(0, 12).map((p) => p.id);
});
await page.evaluate(() => window.__dart.action('add-player', { getAttribute: () => 'x13' }));
check('Nachtragen achtet die Obergrenze von 12',
  (await page.evaluate(() => window.__dart.state().tour.players.length)) === 12);

});

await gruppe('Aufnahme im Einzel-Dart-Modus abschließen', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.locator('#bulloff-buttons button').first().click();
await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);
check('Einzel-Darts aktiv', await lzDarts());
check('Knopf heißt immer OK - auch ohne geworfenen Dart',
  (await page.locator('[data-action="end-visit"]').innerText()).trim() === 'OK');
await page.locator('[data-action="end-visit"]').click();
check('drei Fehlwürfe in einem Tipp', (await rest(0)) === '141', await rest(0));
check('Aufnahme zählt drei Darts',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.slice(-1)[0])).d === 3);
await typeScore(60);
await dart('T20');
check('Knopf heißt OK, sobald ein Dart steht',
  (await page.locator('[data-action="end-visit"]').innerText()).trim() === 'OK');
await page.locator('[data-action="end-visit"]').click();
check('angefangene Aufnahme wird übernommen', (await rest(0)) === '81', await rest(0));
check('auch dann drei Darts',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.slice(-1)[0])).d === 3);

});

await gruppe('Wurfverlauf über das ganze Match', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.locator('[data-setting="bestOf"] button[data-value="3"]').click();
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.locator('#bulloff-buttons button').first().click();
/* Leg 1 gewinnen: 180, 180, 141 */
await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);
await modus('total');
await typeScore(141);
await coDarts();
await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await typeScore(100); await typeScore(60); await typeScore(85);
/* Der ganze Verlauf steht im neuen Spielbild mit Tastatur (Shift halten). */
await modus('turnier');
histText = (await page.evaluate(() => document.getElementById('lz-verlauf').textContent)).replace(/\s+/g, ' ');
histLower = histText.toLowerCase();
check('Verlauf zeigt auch das vorige Leg', histLower.includes('leg 1'), histText.slice(0, 120));
check('Leg-Trenner nennt den Ausgang', histLower.includes('gewonnen') || histLower.includes('verloren'));
check('mehr als fünf Aufnahmen im Verlauf',
  (await page.locator('#lz-verlauf .v').count()) > 5, String(await page.locator('#lz-verlauf .v').count()));
check('alle Aufnahmen des Matches enthalten',
  (await page.locator('#lz-verlauf .v').count()) ===
  (await page.evaluate(() => window.__dart.currentMatch().legs.reduce((a, l) => a + l.visits.length, 0))));
check('nur das laufende Leg ist korrigierbar',
  (await page.locator('#lz-verlauf .v.tap').count()) === 3,
  String(await page.locator('#lz-verlauf .v.tap').count()));
await modus('total');

});

await gruppe('Cricket: Reihenfolge, graue Zahlen, Aufnahme abkürzen', async () => {
await page.evaluate(() => localStorage.clear());
await page.reload();
check('vier Spieler in der Aufstellung', (await page.evaluate(() => window.__dart.state().lineup.length)) === 4);
await page.locator('[data-action="set-mode"][data-value="cricket"]').click();
await page.locator('[data-action="start-game"]').click();
check('Bull-Off (Entwurf Ausbullen4): alle vier als Karten im Raster, keiner gewaehlt',
  (await page.locator('.bo-raster .bo-karte[data-action="order-pick"]').count()) === 4 &&
  (await page.locator('.bo-raster .bo-karte.wahl').count()) === 0);
alleIds = await page.evaluate(() => window.__dart.game().players.slice());
/* Der Naechste am Bull wird zuerst angetippt: hier der Vierte, dann der
   Zweite - danach zwei Erstbeste. Der letzte rueckt von selbst nach. */
wahlHoehe = await page.locator('.bo-raster').evaluate((e) => e.getBoundingClientRect().height);
await page.locator(`[data-action="order-pick"][data-id="${alleIds[3]}"]`).click();
check('der Angetippte steht rechts als 1.', await page.evaluate((id) =>
  window.__dart.ui().bullReihe[0] === id, alleIds[3]));
check('der Erste leuchtet mit „1 · wirft an“', /1 · wirft an/i.test(await page.locator(`.bo-karte.wahl[data-id="${alleIds[3]}"] .bo-tag`).innerText()));
check('der Startknopf zaehlt: Noch 3 antippen', (await textKlein('[data-action="start-order"]')).includes('noch 3'));
check('nichts rueckt nach: die Karte bleibt an ihrem Platz, das Raster gleich hoch', await page.evaluate((h) => {
  const w = document.querySelector('.bo-raster');
  return Math.abs(w.getBoundingClientRect().height - h) < 2 && w.querySelectorAll('.bo-karte').length === 4;
}, wahlHoehe));
await page.locator(`[data-action="order-pick"][data-id="${alleIds[1]}"]`).click();
check('der zweite Tipp reiht als 2. ein', await page.evaluate((id) =>
  window.__dart.ui().bullReihe[1] === id, alleIds[1]));
/* Ein Fehltipp laesst sich rechts wieder herausnehmen. */
await page.locator(`.bo-raster [data-action="order-unpick"][data-id="${alleIds[1]}"]`).click();
check('ein zweiter Tipp auf die Karte nimmt den Spieler wieder heraus', await page.evaluate(() =>
  window.__dart.ui().bullReihe.length === 1));
await page.locator(`[data-action="order-pick"][data-id="${alleIds[1]}"]`).click();
await page.locator(`[data-action="order-pick"][data-id="${alleIds[0]}"]`).click();
check('der letzte Spieler rueckt von selbst nach', await page.evaluate(() =>
  window.__dart.ui().bullReihe.length === 4));
cOrder = await page.evaluate(() => window.__dart.ui().bullReihe.slice());
check('Startknopf nennt den ersten Spieler',
  (await text('[data-action="start-order"]')).toLowerCase()
    .includes((await page.evaluate((id) => window.__dart.state().profiles.find((p) => p.id === id).name, cOrder[0])).toLowerCase()));
await page.locator('[data-action="start-order"]').click();
check('Cricket startet in der angetippten Reihenfolge',
  (await visible('#screen-cricket')) &&
  (await page.evaluate(() => window.__dart.gameTurnPlayer())) === cOrder[0]);

// Aufnahme abkürzen: ein Tipp statt dreimal Miss
throwsBefore = await page.evaluate(() => window.__dart.game().throws.length);
await page.locator('#cricket-grid [data-action="end-cricket-visit"]').click();
check('Weiter-Knopf füllt die Aufnahme mit drei Fehlwürfen',
  (await page.evaluate(() => window.__dart.game().throws.length)) === throwsBefore + 3);
check('danach ist der nächste Spieler am Wurf',
  (await page.evaluate(() => window.__dart.gameTurnPlayer())) === cOrder[1]);
await cDart('T20');
throwsMid = await page.evaluate(() => window.__dart.game().throws.length);
await page.locator('#cricket-grid [data-action="end-cricket-visit"]').click();
check('angefangene Aufnahme wird auf drei Darts aufgefüllt',
  (await page.evaluate(() => window.__dart.game().throws.length)) === throwsMid + 2);

// Zahl bei allen zu: ausgegraut
await page.evaluate(() => {
  const g = window.__dart.game();
  g.throws.length = 0;
  g.players.forEach(() => { for (let i = 0; i < 3; i++) g.throws.push({ n: 20, m: 3 }); });
  window.__dart.render();
});
check('20 ist bei allen zu', await page.evaluate(() => {
  const st = window.__dart.cricketState(), g = window.__dart.game();
  return g.players.every((id) => st.marks[id][20] >= 3);
}));
check('geschlossene Zahl ist auf der Tafel ausgegraut',
  (await page.locator('.cr-num.dead').count()) === 1, String(await page.locator('.cr-num.dead').count()));
check('auch die Marken der Zeile sind grau',
  (await page.locator('.cr-mark.dead').count()) === (await page.evaluate(() => window.__dart.game().players.length)));
deadColor = await page.locator('.cr-num.dead').first().evaluate((e) => getComputedStyle(e).color);
liveColor = await page.locator('.cr-num:not(.dead)').first().evaluate((e) => getComputedStyle(e).color);
check('graue Zahl unterscheidet sich sichtbar', deadColor !== liveColor, `${deadColor} vs ${liveColor}`);
check('Eingabefelder der toten Zahl sind ebenfalls grau',
  (await page.locator('#cricket-grid button.dim').count()) === 3,
  String(await page.locator('#cricket-grid button.dim').count()));
/* Der Bull war von dieser Regel ausgenommen und blieb im Eingabefeld hell,
   obwohl er bei allen zu war und nichts mehr bringt. */
await page.evaluate(() => {
  const g = window.__dart.game();
  g.throws.length = 0;
  g.players.forEach(() => { for (let i = 0; i < 3; i++) g.throws.push({ n: 25, m: 2 }); });
  window.__dart.render();
});
check('Bull ist bei allen zu', await page.evaluate(() => {
  const st = window.__dart.cricketState(), g = window.__dart.game();
  return g.players.every((id) => st.marks[id][25] >= 3);
}));
check('auch der Bull wird im Eingabefeld ausgegraut',
  (await page.locator('#cricket-grid button.bull.dim').count()) === 2,
  String(await page.locator('#cricket-grid button.bull.dim').count()));
bullTot = await page.locator('#cricket-grid button.bull.dim').first()
  .evaluate((e) => getComputedStyle(e).color);
check('und zwar sichtbar, nicht nur als Klasse',
  bullTot === deadColor, bullTot + ' vs ' + deadColor);

cgKey = page.locator('#cricket-grid button[data-mult="3"]').first();
check('Eingabefelder am Handy groß genug zum schnellen Tippen',
  (await cgKey.boundingBox()).height >= 52, String((await cgKey.boundingBox()).height));
await page.setViewportSize({ width: 1194, height: 834 });
await page.waitForTimeout(120);
check('Eingabefelder am iPad deutlich größer',
  (await cgKey.boundingBox()).height >= 70, String((await cgKey.boundingBox()).height));
check('Bull-Zeile: Bull, Bull x2, Miss',
  (await page.locator('#cricket-grid button[data-num="25"], #cricket-grid button[data-num="0"]').count()) === 3);
/* Menue (•••): Spiel verlassen oder weiterspielen. */
await page.locator('#cricket-grid .cr-menu').click();
check('••• oeffnet das Cricket-Menue', (await visible('#cricket-menu-overlay')) && (await textKlein('#cricket-menu-overlay')).includes('spiel verlassen'));
await page.keyboard.press('Escape');
check('Esc schliesst es', !(await visible('#cricket-menu-overlay')));
await page.setViewportSize({ width: 390, height: 844 });

/* ---------- Finisher ---------- */

/* Ein Dart im Finisher. Die Zahlen 1–20 richten sich nach der eingestellten
   Multiplikatorreihe, 25 und Bull haben sie fest am Knopf. */
/* Double und Triple sind auch hier Schalter (Tipp an, nochmal Tipp aus). */

/* Der Solver sagt uns, wie die gezogene Zahl zu treffen ist – so kann der
   Test jede Zufallszahl auschecken, ohne sie vorher zu kennen. */


finState = () => page.evaluate(() => window.__dart.finisherState());

/* Angefangene Aufnahme zu Ende werfen, damit wieder drei Darts zur Verfügung
   stehen – sonst findet der Solver für den Rest keinen Weg mehr. */

/* Eine ganze Runde: der Spieler am Wurf checkt aus, der andere zieht nicht
   nach. Danach ist die Runde entschieden und die nächste Zahl gezogen. */

});

await gruppe('Finisher: alle auf dieselbe Zahl', async () => {
await page.evaluate(() => window.__dart.setScreen('setup'));
await reduceLineupToTwo();
await page.locator('[data-action="set-mode"][data-value="finisher"]').click();
check('Finisher-Einstellungen sichtbar', await visible('#settings-finisher'));
check('X01-Einstellungen ausgeblendet', !(await visible('#settings-501')));
check('Startknopf unverändert', (await textKlein('[data-action="start-game"]')).includes('game on!'));
await page.locator('[data-setting="finisherTo"] button[data-value="3"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
check('Finisher-Screen', await visible('#screen-finisher'));
/* Feste Zahl, damit der Tipp auf die erste Kachel die Runde nicht zufaellig beendet. */
await page.evaluate(() => { const g = window.__dart.game(); g.rounds[g.rounds.length - 1].zahl = 101; window.__dart.save(); window.__dart.render(); });

fst = await finState();
;[fA, fB] = await page.evaluate(() => window.__dart.game().players);
check('Zahl liegt zwischen 6 und 120', fst.zahl >= 6 && fst.zahl <= 120, String(fst.zahl));
check('beide starten auf derselben Zahl', fst.rest[fA] === fst.zahl && fst.rest[fB] === fst.zahl);
check('Zahl steht groß im Kasten und als Rest auf den Karten', (await text('#fin-zahl')).trim() === String(fst.zahl) && (await text('#fin-board')).includes(String(fst.zahl)));
check('Menue, Info und Runde stehen rechts oben', (await visible('#screen-finisher .fin-kopf .fin-menu')) && (await textKlein('#fin-runde')).includes('runde 1'));
check('die vorgeschlagenen Felder in der Karte sind Tasten mit Feld und Ring', (await page.locator('#fin-board .pcard.active button.fk.tipp[data-num][data-mult]').count()) >= 1);
{
  const vorher = await page.evaluate(() => window.__dart.game().throws ? window.__dart.game().throws.length : (window.__dart.finisherState().inVisit || 0));
  /* Direkt nach dem Start wuerfelt die Zahl noch (1,5 s) und zeichnet die Karten
     neu; der Tipp landet sonst auf einer gerade ersetzten Kachel. */
  await page.waitForTimeout(1700);
  let nachher = 0;
  for (let versuch = 0; versuch < 3 && nachher !== 1; versuch++) {
    await page.locator('#fin-board .pcard.active button.fk.tipp').first().click();
    await page.waitForTimeout(200);
    nachher = await page.evaluate(() => window.__dart.finisherState().inVisit);
  }
  check('Antippen bucht den Dart (Schnelleingabe wie im X01)', nachher === 1, 'inVisit ' + nachher + ' (vorher ' + vorher + ')');
  await page.locator('#screen-finisher [data-action="undo-game"]').first().click();
  await page.waitForTimeout(100);
  check('Zurueck nimmt ihn wieder weg', (await page.evaluate(() => window.__dart.finisherState().inVisit)) === 0);
}
check('je Zielpunkt eine Pille in der Karte, anfangs keine an', await page.evaluate(() => {
  const karten = document.querySelectorAll('#fin-board .pcard');
  const ziel = window.__dart.game().ziel;
  return [...karten].every((k) => k.querySelectorAll('.fin-pille').length === ziel) &&
    document.querySelectorAll('#fin-board .fin-pille.an').length === 0;
}));
check('noch keine Punkte', fst.punkte[fA] === 0 && fst.punkte[fB] === 0);

/*
 * Bust. Die Zielzahl ist zufällig, also braucht es einen Wurf, der bei JEDER
 * Zahl von 6 bis 120 überwirft: T20. Bis 60 liegt er drüber, bei genau 60
 * trifft er null ohne Doppel – auch das ist ein Bust. Über 60 bustet
 * spätestens der zweite.
 *
 * (Vorher stand hier eine gerechnete Zahl, gedeckelt auf 20 – die bustete
 * bei großen Zielzahlen nicht und der Test ging nur mit Glück durch.)
 */
zielzahl = fst.zahl;
await t20();
if ((await finState()).rest[fA] !== zielzahl) await t20();
fst = await finState();
check('Bust setzt den Rest zurück', fst.rest[fA] === zielzahl, String(fst.rest[fA]) + ' statt ' + zielzahl);
check('die Darts zählen trotzdem', fst.darts[fA] >= 1, String(fst.darts[fA]));
check('nach dem Bust ist der Gegner dran', fst.turn === 1);

await finMiss(3);
fst = await finState();
check('Miss bringt nichts', fst.rest[fB] === fst.zahl);
check('wieder der Erste am Wurf', fst.turn === 0);

check('Spieler A checkt die Zahl', await finCheckout());
fst = await finState();
check('A ist durch', !!fst.fertig[fA]);
check('Runde läuft noch – B war noch nicht dran', !fst.rundeVorbei);
check('B darf gleichziehen', fst.turn === 1);

await finMiss(3);
fst = await finState();
check('Runde vorbei, sobald alle gleich oft dran waren', fst.punkte[fA] === 1);
check('das Finish zuendet eine Laserpille beim Sieger', await page.evaluate((id) => {
  const karten = [...document.querySelectorAll('#fin-board .pcard')];
  const meine = karten[window.__dart.game().players.indexOf(id)];
  return meine.querySelectorAll('.fin-pille.an').length === 1;
}, fA));
check('neue Runde mit neuer Zahl', fst.runde === 1 && fst.zahl >= 6 && fst.zahl <= 120);
check('zuerst wird der Rundensieger gefeiert (Julius 01.01.)', await page.evaluate((id) => {
  const r = document.getElementById('fin-roller'), p = window.__dart.state().profiles.find((x) => x.id === id);
  return r.classList.contains('sieg') && !r.classList.contains('roll') && document.getElementById('fin-sieg').textContent.includes(p.name);
}, fA));
await page.waitForFunction(() => document.getElementById('fin-roller').classList.contains('roll'), null, { timeout: 5000 }).catch(() => {});
check('dann rollt die neue Zahl in der Mitte aus', await page.evaluate(() => document.getElementById('fin-roller').classList.contains('roll')));
await page.waitForTimeout(3200);
check('und ist danach wieder weg - das Zahl-Feld hat sie', await page.evaluate(() =>
  !document.getElementById('fin-roller').classList.contains('an') && document.getElementById('fin-zahl').textContent === String(window.__dart.finisherState().zahl)));
check('alle wieder auf Anfang', fst.rest[fA] === fst.zahl && fst.rest[fB] === fst.zahl);

});

await gruppe('Finisher: Stechen, wenn beide gleichziehen', async () => {
// Beide checken dieselbe Zahl in ihrer ersten Aufnahme aus.
check('A checkt aus', await finCheckout());
await finVisitEnde();
check('B zieht gleich', await finCheckout());
fst = await finState();
stechenDa = await page.evaluate(() => !!window.__dart.finisherRunde().stechen);
check('beide gefinished, also Stechen', stechenDa);
check('Punkte noch unverändert', fst.punkte[fA] === 1 && fst.punkte[fB] === 0);
check('Stechen steht sichtbar als Dialog auf dem Schirm', await page.locator('.fin-stechen').isVisible());
/* innerText liefert Überschriften so, wie sie dastehen – und h2 ist per CSS
   in Großbuchstaben. Deshalb ohne Rücksicht auf die Schreibweise prüfen. */
check('mit beiden Namen darin', await page.evaluate((ids) => {
  const t = document.querySelector('.fin-stechen').innerText.toLowerCase();
  return ids.every((n) => t.includes(n.toLowerCase()));
}, await page.evaluate((ids) => ids.map((i) => window.__dart.profile(i).name), [fA, fB])));
check('Zahlenfeld ist gesperrt', (await text('#fin-pad')).includes('Stechen entscheiden'));
await page.locator(`[data-action="fin-stechen"][data-id="${fB}"]`).click();
fst = await finState();
check('der Getippte bekommt den Punkt', fst.punkte[fB] === 1);

});

await gruppe('Finisher: dritte Runde', async () => {
check('A gewinnt die dritte Runde', await finRundeGewinnen());
fst = await finState();
check('A führt mit 2 zu 1', fst.punkte[fA] === 2 && fst.punkte[fB] === 1, JSON.stringify(fst.punkte));

/* Undo über eine Rundengrenze hinweg: die frische Runde wird verworfen und
   die entschiedene wieder geöffnet – sonst käme man aus einer neu gezogenen
   Zahl nie mehr zurück. */
});

await gruppe('Finisher: Undo über die Rundengrenze', async () => {
rundeVorher = fst.runde;
await page.locator('#screen-finisher [data-action="undo-game"]').click();
fst = await finState();
check('die frische Runde ist weg', fst.runde === rundeVorher - 1);
check('der Punkt ist zurückgenommen', fst.punkte[fA] === 1);
check('die Runde ist wieder offen',
  !(await page.evaluate(() => !!window.__dart.finisherRunde().sieger)));
check('Spiel läuft weiter', !(await page.evaluate(() => window.__dart.game().done)));

// Die wieder geöffnete Runde zu Ende spielen – A steht ja schon auf null.
await finVisitEnde();
fst = await finState();
check('erneut gewonnen, wieder 2 zu 1', fst.punkte[fA] === 2 && fst.punkte[fB] === 1, JSON.stringify(fst.punkte));

});

await gruppe('Finisher: Spielende', async () => {
check('A gewinnt die letzte Runde', await finRundeGewinnen());
fst = await finState();
check('A hat drei Punkte', fst.punkte[fA] === 3, JSON.stringify(fst.punkte));
check('Spiel ist beendet', await page.evaluate(() => window.__dart.game().done));
check('Sieger steht fest', await page.evaluate((id) => window.__dart.game().winner === id, fA));
check('Glückwunsch-Overlay', (await text('#overlay-card')).includes('Glückwunsch'));

await page.locator('#overlay-card [data-action="open-summary"]').click();
finSum = await text('#summary-box');
check('Finisher-Ende: Runden gewonnen, Ø Darts, hoechste Zahl', finSum.toLowerCase().includes('punkte') && finSum.toLowerCase().includes('gewonnen') && finSum.toLowerCase().includes('höchste zahl'));
check('Spielende nach Entwurf mit Erstem und Revanche', (await page.locator('#summary-box .eb-row.erster').count()) === 1 && (await textKlein('#summary-actions')).includes('revanche'));
await page.locator('#summary-actions [data-action="finish-game"]').click();
check('Finisher gespeichert',
  (await page.evaluate(() => window.__dart.state().history.filter((h) => h.kind === 'finisher').length)) === 1);

finCar = await carr();
check('Karriere zählt gewonnene Runden', finCar[fA].finRounds === 3, String(finCar[fA].finRounds));
check('Karriere zählt den Spielsieg', finCar[fA].finWins === 1);
check('auch der Verlierer hat seine Runde', finCar[fB].finRounds === 1, String(finCar[fB].finRounds));
check('zusammen sind es vier Runden', finCar[fA].finRounds + finCar[fB].finRounds === 4);
check('schnellstes Finish ist gesetzt', finCar[fA].finBest > 0);

await rangAuf();
await page.locator('[data-action="board-mode"][data-value="finisher"]').click();
check('Finisher-Rangliste da', (await text('#board-list')).length > 0);
check('auch der Finisher hat seinen Verlauf', (await visible('#board-chart')) && (await textKlein('#board-chart h2')).includes('letzte 10 spiele'), await text('#board-chart h2'));

/* ---------- Finisher: die drei Kacheln ---------- */

});

await gruppe('Finisher: drei Kacheln zeigen den Weg', async () => {
await page.evaluate(() => window.__dart.setScreen('setup'));
await page.locator('[data-action="set-mode"][data-value="finisher"]').click();
await page.locator('[data-action="start-game"]').click();
await page.locator('#bulloff-buttons button').first().click();
/* Fester Wert statt Zufall, damit die Prüfungen deterministisch sind. */
await page.evaluate(() => { window.__dart.finisherRunde().zahl = 39; window.__dart.render(); });
check('es stehen immer drei Kacheln da', (await page.locator('#fin-hint .fk').count()) === 3);
check('die nächste zu werfende ist rot',
  await page.locator('#fin-hint .fk').first().evaluate((e) => e.classList.contains('jetzt')));
check('ohne FINISH-Etikett – der Spieler leuchtet ja',
  !(await text('#fin-hint')).toLowerCase().includes('finish'));
check('keine Wurf-Chips mehr über dem Zahlenfeld',
  (await page.locator('#fin-darts').count()) === 0);

/* Der empfohlene erste Wurf wird geworfen: die Kachel wird grün. */
await page.evaluate(() => {
  const l = window.Checkout.suggest(39, 3, null)[0];
  const m = l === 'BULL' ? 2 : l[0] === 'T' ? 3 : l[0] === 'D' ? 2 : 1;
  const n = l === 'BULL' || l === '25' ? 25 : parseInt(l.replace(/\D/g, ''), 10);
  window.__dart.finisherDart(m, n);
});
check('getroffen wie vorgegeben wird grün',
  (await page.locator('#fin-hint .fk.gut').count()) === 1);
check('und die nächste Kachel ist jetzt rot',
  await page.locator('#fin-hint .fk').nth(1).evaluate((e) => e.classList.contains('jetzt')));

/* Zwei Fehlwürfe: der letzte Dart kann 39 nicht finishen – grauer Stellwurf. */
await page.locator('#screen-finisher [data-action="undo-game"]').click();
await page.evaluate(() => {
  const rd = window.__dart.finisherRunde();
  rd.throws.push({ n: 0, m: 0 }, { n: 0, m: 0 });
  window.__dart.render();
});
check('Fehlwürfe stehen als 0 in den Kacheln',
  (await page.locator('#fin-hint .fk.anders').count()) === 2 &&
  (await page.locator('#fin-hint .fk.anders').first().innerText()).trim() === '0');
check('der letzte Dart kann nicht finishen: grauer Stellwurf 7 (auf D16)',
  /^7\s+auf \d+$/.test((await page.locator('#fin-hint .fk.stellen').innerText()).trim()));

});

await gruppe('Finisher: Fernsteuerung - die Aufnahme als Zahl, Weg und Finish-Frage', async () => {
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); S.mode = 'finisher'; D.save(); D.setScreen('setup'); });
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await page.evaluate(() => { window.__dart.finisherRunde().zahl = 100; window.__dart.render(); });
;[ffA] = await page.evaluate(() => window.__dart.game().players);
await page.locator('#screen-finisher .fin-menu').first().click();
await page.locator('#fin-menu-overlay [data-action="fin-fern"]').click();
check('die Fernsteuerung steht: Karten, Zahl, Eingabe-Anzeige', (await visible('#fin-fern')) && (await text('#ff-zahl')).trim() === '100' &&
  (await page.locator('#ff-display .cursor').count()) === 1 && !(await visible('#fin-pad')));
check('der Finish-Weg steht in der Karte am Wurf', (await text('#ff-karten .pcard.active .pfinish')).includes('T20'));
await page.keyboard.type('60'); await page.keyboard.press('Enter');
check('60 getippt: Rest 40, die Aufnahme ist durch', await page.evaluate((id) => {
  const st = window.__dart.finisherState(); return st.rest[id] === 40 && st.aufnahmen[id] === 1;
}, ffA));
check('die Liste unten zeigt 100 → 40', (await text('#ff-hist-l')).includes('100 → 40'));
ffGegner = await page.evaluate(() => window.__dart.game().players[1]);
await page.keyboard.type('10'); await page.keyboard.press('NumLock');   // Gegner tippt den Rest: 100 -> 10
check('Clear bucht den eingetippten Rest (100 -> 10)', await page.evaluate((id) => window.__dart.finisherState().rest[id] === 10, ffGegner));
await page.keyboard.press('-');   // A: Bust, Rest bleibt 40, die Aufnahme ist weg
check('Minus bucht einen Bust: Rest bleibt 40, die Aufnahme ist durch, der Gegner ist dran', await page.evaluate((id) => { const st = window.__dart.finisherState(); return st.rest[id] === 40 && st.aufnahmen[id] === 2 && window.__dart.game().players[st.turn] !== id; }, ffA));
await page.keyboard.type('3'); await page.keyboard.press('Enter');     // Gegner: 10 -> 7
await page.keyboard.type('40'); await page.keyboard.press('Enter');
check('Finish getippt: die Frage nach der Dartzahl', (await text('#overlay-card')).includes('wie vielen Darts'));
await page.keyboard.press('1');
check('ein Dart: D20, Spieler A ist durch', await page.evaluate((id) => !!window.__dart.finisherState().fertig[id], ffA));

await page.keyboard.type('5'); await page.keyboard.press('Enter');     // Gegner: 10 -> 5 = Bust? nein: Rest 5 bleibt (ohne Doppel kein Finish, 5 ist regulaer)
check('nach der Runde rollt die neue Zahl', await page.evaluate(() => window.__dart.finisherState().runde === 1));
await page.keyboard.press('Escape');
check('Esc fuehrt zur Eingabe zurueck', !(await visible('#fin-fern')) && (await visible('#fin-pad')));
await page.waitForTimeout(3200);
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.save(); D.setScreen('setup'); });
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  D.setScreen('setup');
});

/* ---------- Turnier vorzeitig beenden ---------- */

});

await gruppe('Turnier beenden: Gespieltes bleibt, Offenes faellt weg', async () => {
await page.evaluate(() => window.__dart.setScreen('setup'));
await page.evaluate(() => {
  const S = window.__dart.state();
  S.lineup = window.__dart.activeProfiles().slice(0, 4).map((p) => p.id);
  S.mode = '501';
  window.__dart.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="501"]').click();
await page.locator('[data-action="start-game"]').click();
await page.waitForTimeout(300);

/* Zwei der sechs Partien zu Ende spielen, die anderen offen lassen. */
vorher = await page.evaluate(() => {
  const c = window.__dart.career();
  return Object.keys(c).reduce((s, k) => s + c[k].matches, 0);
});
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.matches.slice(0, 2).forEach((m) => {
    m.starter = m.p[0];
    m.legs = [{ starter: m.p[0], visits: [
      { p: m.p[0], s: 180, d: 3, b: false, c: false },
      { p: m.p[1], s: 100, d: 3, b: false, c: false },
      { p: m.p[0], s: 180, d: 3, b: false, c: false },
      { p: m.p[1], s: 100, d: 3, b: false, c: false },
      { p: m.p[0], s: 141, d: 3, b: false, c: true }
    ], winner: m.p[0], start: 501 }];
    m.done = true; m.winner = m.p[0]; m.at = Date.now();
  });
  D.setScreen('tournament');
});
check('zwei Partien fertig, vier offen', await page.evaluate(() =>
  window.__dart.state().matches.filter((m) => m.done).length === 2 &&
  window.__dart.state().matches.filter((m) => !m.done).length === 4));

/* Der Weg dorthin, den Julius sucht: die Fortsetzen-Box im Setup. */
await page.evaluate(() => window.__dart.setScreen('setup'));
check('Fortsetzen-Box ist da', await visible('#resume-box'));
check('und hat einen Beenden-Knopf', await page.locator('#resume-box [data-action="beenden"]').isVisible());
await page.locator('#resume-box [data-action="beenden"]').click();
rfrage = await textKlein('#overlay-card');
check('fragt vorher nach', rfrage.includes('vorzeitig beenden'));
check('nennt die gespielten Partien', rfrage.includes('2 gespielte spiele'));
check('nennt die offenen', rfrage.includes('4 offenen partien'));
await page.locator('#overlay-card [data-action="ov-reset"]').click();

check('Turnier ist weg', (await page.evaluate(() => window.__dart.state().matches.length)) === 0);
check('zurück im Setup', await visible('#screen-setup'));
nachher = await page.evaluate(() => {
  const c = window.__dart.career();
  return Object.keys(c).reduce((s, k) => s + c[k].matches, 0);
});
check('die zwei gespielten Partien zaehlen weiter', nachher === vorher + 4, vorher + ' -> ' + nachher);
check('die offenen nicht', nachher !== vorher + 12);

/* ---------- Schnelles Spiel ---------- */

});

await gruppe('Schnelles X01: alle gleichzeitig, ein Leg', async () => {
/* Vorher merken: in der Karriere stehen schon Siege aus den Tests davor,
   also zaehlt hier die Differenz und nicht der absolute Stand. */
wonVorher = await page.evaluate(() => {
  const c = window.__dart.career();
  return Object.keys(c).reduce((s, k) => s + c[k].won, 0);
});
bestVorher = await page.evaluate(() => {
  const c = window.__dart.career();
  return Object.keys(c).map((k) => c[k].bestLeg);
});
await page.evaluate(() => window.__dart.setScreen('setup'));
await page.evaluate(() => {
  const S = window.__dart.state();
  S.lineup = window.__dart.activeProfiles().slice(0, 3).map((p) => p.id);
  window.__dart.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="quick"]').click();
check('teilt sich die Einstellungen mit dem Turnier', await visible('#settings-501'));
/* Ohne Server gibt es kein Konto und damit niemanden, mit dem man online
   spielen koennte -- die Karte bleibt weg. */
check('ohne Server keine Online-Umschalter, nur ein Hinweis auf die Funktion',
  !(await visible('#settings-online [data-setting="online"]')) &&
  (!(await visible('#settings-online')) || (await text('#online-hint')).includes('Konto')));
check('die Legs-Zeile gilt wie im Turnier', await visible('#setting-bestof'));
await page.locator('#settings-501 [data-setting="start"] button[data-value="301"]').click();
/* Für diesen Durchlauf bleibt die Punkte-Eingabe an: sonst schaltet die App
   im Finish-Bereich auf Einzel-Darts um und das Zahlenfeld ist weg. Der
   Umschaltpunkt selbst wird oben im X01-Teil geprüft. */
await page.locator('#settings-501 [data-action="eingabe"][data-value="0"]').click();
await page.locator('[data-action="start-game"]').click();
/* Das Ausbullen muss im Spiel ankommen: die sortierte Reihenfolge steht
   hinterher auch im Match (p und starter) – nicht nur in der Bull-Off-Liste.
   Genau das war kaputt: die Wahl wurde angezeigt, aber es begann trotzdem
   immer der Erste der Aufstellung. */
{
  const qIds0 = await page.evaluate(() => window.__dart.game().players.slice());
  await page.locator(`[data-action="order-pick"][data-id="${qIds0[2]}"]`).click();
  await page.locator(`[data-action="order-pick"][data-id="${qIds0[0]}"]`).click();
}
qOrder = await page.evaluate(() => window.__dart.ui().bullReihe.slice());
await bullOffGo();
check('läuft auf dem X01-Bildschirm', await visible('#screen-game'));
check('die ausgebullte Reihenfolge gilt im Spiel', await page.evaluate((order) => {
  const m = window.__dart.currentMatch();
  return JSON.stringify(m.p) === JSON.stringify(order) && m.starter === order[0];
}, qOrder));
check('der Ausbull-Sieger ist am Wurf', await page.evaluate((id) => {
  const D = window.__dart, m = D.currentMatch();
  return D.activePlayer(D.activeLeg(m), m) === id;
}, qOrder[0]));

qIds = await page.evaluate(() => window.__dart.currentMatch().p);
check('alle drei Spieler auf der Tafel', (await page.locator('#lz-spiel .lz-karte').count()) === 3);
check('alle starten auf 301', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
  return m.p.every((id) => D.remainingIn(leg, id) === 301);
}));
check('kein Turnier-Zaehler in der Kopfzeile, sondern "Schnelles Spiel · 3 Spieler"',
  /^schnelles spiel · 3 spieler/i.test(await text('#lz-spiel .lz-zeile')), await text('#lz-spiel .lz-zeile'));
/* Ab drei Spielern am Handy erscheint die Finish-Leiste erst, wenn beim
   Aktiven ein Finish ansteht – vorher stiehlt sie dem Verlauf die Zeile. */
check('ohne Finish bleibt die Weg-Zeile des Spielers am Wurf leer', (await page.locator('#lz-spiel .lz-karte.aktiv .lz-feld').count()) === 0);

/* Reihum: nach drei Darts ist der Naechste dran, nicht wieder der Erste. */
amWurf = () => page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  return D.activePlayer(D.activeLeg(m), m);
});
await typeScore(60);
check('nach der ersten Aufnahme ist Spieler 2 dran', (await amWurf()) === qIds[1]);
await typeScore(60);
check('dann Spieler 3', (await amWurf()) === qIds[2]);
await typeScore(60);
check('danach ist wieder Spieler 1 dran', (await amWurf()) === qIds[0]);

/* Statt eines Wurfverlaufs steht bei jedem Spieler seine letzte Aufnahme
   klein neben dem Rest -- alle drei Felder nebeneinander in einer Reihe. */
check('jeder Spieler zeigt seine letzte Aufnahme gross vorn in der Karte',
  (await page.locator('#lz-spiel .lz-karte .lz-neu').count()) === 3 &&
  (await page.locator('#lz-spiel .lz-karte .lz-neu').allInnerTexts()).every((x) => x === '60'));
check('drei Spieler von Hand: die Karten untereinander (Entwurf Schnell3)',
  await page.evaluate(() => document.getElementById('lz-spiel').classList.contains('lz-n3') &&
    getComputedStyle(document.querySelector('#lz-spiel .lz-karten')).gridTemplateColumns.split(' ').length === 1));
check('kein Wurfverlauf mehr im Spielbild', !(await page.locator('#history').isVisible()));

/* Spieler 1 checkt aus: 301 - 60 = 241 - 180 = 61 - 41 = 20, dann D10. */
await typeScore(180);
await typeScore(60); await typeScore(60);            // die anderen beiden
check('sobald ein Finish ansteht, steht er in der Karte des Spielers am Wurf',
  (await page.locator('#lz-spiel .lz-karte.aktiv .lz-weg .lz-feld').count()) > 0);
await typeScore(41);                                  // Spieler 1 auf Rest 20
await typeScore(60); await typeScore(60);            // die anderen beiden
await typeScore(20);                                  // Finish – App fragt nach den Darts
await coDarts();
check('Spiel ist entschieden', await page.evaluate(() => window.__dart.currentMatch().done));
check('Sieger ist Spieler 1', await page.evaluate((id) => window.__dart.currentMatch().winner === id, qIds[0]));
check('Glückwunsch-Overlay', (await textKlein('#overlay-card')).includes('glückwunsch'));

await page.locator('#overlay-card [data-action="open-summary"]').click();
qSum = await text('#summary-box');
check('Auswertung nennt alle drei (Gegenueberstellung mit drei Spalten statt Endstand)', (await page.locator('#summary-box .eb-vgl-n .eb-vgl-kopf .eb-vgl-name').count()) === qIds.length);
check('Auswertung nennt den Modus', (await textKlein('#summary-box')).includes('schnelles x01'));
check('X01-Ende nach Entwurf: Sieger hervorgehoben, Legs und Ø, Zur Startseite und Revanche', (await page.locator('#summary-box .eb-vgl-name.sieg').count()) === 1 &&
  qSum.includes('Leg') && qSum.includes('Ø') && (await page.locator('#summary-actions [data-action="finish-game"]').count()) === 1 && (await textKlein('#summary-actions')).includes('revanche') &&
  (await page.locator('#screen-summary.sieger #summary-kopf #nav').count()) === 1);
await page.locator('#summary-actions [data-action="finish-game"]').click();
check('im Archiv gelandet',
  (await page.evaluate(() => window.__dart.state().history.filter((h) => h.kind === 'quick').length)) === 1);

qCar = await carr();
check('zaehlt als Spiel fuer alle drei', qIds.every((id) => qCar[id].matches >= 1));
wonNachher = Object.keys(qCar).reduce((s, k) => s + qCar[k].won, 0);
check('genau ein Sieg dazugekommen', wonNachher === wonVorher + 1,
  wonVorher + ' -> ' + wonNachher);
check('der Sieger hat ihn', qCar[qIds[0]].won >= 1);
check('Average wurde gerechnet', qCar[qIds[0]].avg > 0);
check('ein 301er-Leg aendert das beste Leg nicht', await page.evaluate((vorher) => {
  const c = window.__dart.career();
  return Object.keys(c).every((k, i) => c[k].bestLeg === vorher[i]);
}, bestVorher));

/* ---------- Schnelles X01: Legs wie im Turnier ---------- */

});

await gruppe('Schnelles X01: Legs wie im Turnier (1 Leg, Best of 3, Best of 5)', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  D.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="quick"]').click();
check('die Legs-Zeile des Turniers gilt auch hier, keine eigene Spieldauer mehr',
  (await visible('#setting-bestof')) && (await page.locator('#setting-quick-dauer').count()) === 0);
await page.locator('#settings-501 [data-setting="start"] button[data-value="301"]').click();
await page.locator('#settings-501 [data-action="eingabe"][data-value="0"]').click();
await page.locator('[data-setting="bestOf"] button[data-value="3"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
check('läuft auf dem X01-Bildschirm', await visible('#screen-game'));
;[sA, sB] = await page.evaluate(() => window.__dart.currentMatch().p);
check('Spiel kennt sein Ziel: Best of 3 Legs, ein Satz, alle Legs werden gespielt', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  return m.bestOf === 3 && m.saetzeBestOf === 1 && m.spieldauer.modus === 1 && m.spieldauer.alle === true;
}));
check('Kopfzeile nennt Best of 3', (await textKlein('#lz-spiel .lz-zeile')).includes('best of 3'));

/* Ein Leg auf 301 fuer einen bestimmten Spieler: 180, (Gegner 60), 121. */
dranId = () => page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  return D.activePlayer(D.activeLeg(m), m);
});
stand = () => page.evaluate(() => window.__dart.satzStand(window.__dart.currentMatch()));

await legFuer(sA);
check('Leg 1 an A: Dialog sagt Leg, nicht Satz', (await textKlein('#overlay-card')).includes('leg an') &&
  /1 : 0/.test(await text('#overlay-card .lz-leg-titel')));
await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
check('der Anwurf wechselt', (await dranId()) === sB);
/* Julius 09.12.: oben steht der Schnitt des laufenden Legs, nicht der des
   ganzen Spiels - im neuen Leg also erst einmal nichts. */
check('die Karte zeigt den Leg-Schnitt, im neuen Leg noch leer', await page.evaluate(() => {
  const w = [...document.querySelectorAll('#lz-spiel .lz-karte .lz-wert')].filter((x) => x.querySelector('span').textContent === 'Leg-Schnitt');
  return w.length === 2 && w.every((x) => x.querySelector('b').textContent === '–');
}));
await typeScore(60);
check('nach 60 mit drei Darts: Leg-Schnitt 60,0', await page.evaluate(() =>
  [...document.querySelectorAll('#lz-spiel .lz-karte .lz-wert')].some((x) => x.querySelector('span').textContent === 'Leg-Schnitt' && x.querySelector('b').textContent === '60,0')));
await page.evaluate(() => window.__dart.undo());
await legFuer(sB);
check('1:1 - weiter', await page.evaluate(() => !window.__dart.currentMatch().done));
{
  const s1 = await stand();
  check('Legs 1:1', s1.legs[sA] === 1 && s1.legs[sB] === 1);
}
await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await legFuer(sA);
check('drittes Leg entscheidet', await page.evaluate(() => window.__dart.currentMatch().done));
await page.locator('#overlay-card [data-action="open-summary"]').click();
/* Julius 09.12.: neben den Highlights die Gegenueberstellung der beiden,
   mit dem Average des ganzen Spiels und dem Legstand. */
check('Spielende zu zweit: Gegenueberstellung mit Legstand, Average des Spiels, der bessere Wert hell', await page.evaluate(() => {
  const v = document.querySelector('#summary-box .eb-vgl-2');
  if (!v || !document.querySelector('#summary-box').innerText.toLowerCase().includes('gegenüberstellung')) return false;
  const z = [...v.querySelectorAll('.eb-vgl-zeile')];
  const avg = z.find((x) => x.querySelector('span').textContent === 'Average');
  return v.querySelector('.eb-vgl-stand b').textContent === '2 : 1' && z.length === 10 && !!avg &&
    avg.querySelectorAll('b').length === 2 && avg.querySelectorAll('b.gut').length === 1;
}));
await page.locator('#summary-actions [data-action="finish-game"]').click();
check('im Archiv mit Best of 3', await page.evaluate(() => {
  const h = window.__dart.state().history.find((x) => x.kind === 'quick' && x.matches[0].bestOf === 3);
  return !!h && h.matches[0].legs.length === 3;
}));
/* Zurueck auf ein Leg -- die folgenden Gruppen spielen das Schnelle X01 wie bisher. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.settings.bestOf = 1; D.save();
});

/* ---------- Best of: vorbei, sobald entschieden; Kurzstatistik nach jedem Leg ---------- */

});

await gruppe('Schnelles X01: Best of 3 Legs endet, sobald keiner mehr aufholen kann', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  S.settings.bestOf = 3;
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
;[bA, bB] = await page.evaluate(() => window.__dart.currentMatch().p);
check('Spiel traegt Best of 3 mit Merkmal "alle Legs"', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  return m.bestOf === 3 && m.spieldauer.modus === 1 && m.spieldauer.alle === true;
}));
check('altes Best-of-Spiel ohne Merkmal rechnet wie damals: 2:0 ist entschieden', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  const alt = { p: m.p, bestOf: 3, saetzeBestOf: 1, spieldauer: { modus: 1, saetze: 1, legs: 3 },
    legs: [{ winner: m.p[0], visits: [] }, { winner: m.p[0], visits: [] }] };
  return D.satzStand(alt).sieger === m.p[0];
}));
await legFuer(bA);
check('Dialog nach Leg 1 zeigt die Kurzstatistik des Legs', (await page.locator('#overlay-card .lz-werte').count()) === 1 &&
  (await textKlein('#overlay-card .lz-werte')).includes('finish') && (await textKlein('#overlay-card .lz-werte')).includes('121'));
check('Leg-Sieger steht im Titel', (await textKlein('#overlay-card .lz-leg-titel h3')).includes((await page.evaluate((id) => window.__dart.pname(id), bA)).toLowerCase()));
check('Statistik steht ueber den Knoepfen', await page.evaluate(() => {
  const st = document.querySelector('#overlay-card .lz-werte'), btn = document.querySelector('#overlay-card [data-action="ov-next-leg"]');
  return !!st && !!btn && (st.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}));
await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await legFuer(bA);
check('2:0 entscheidet Best of 3 - das dritte Leg wird nicht mehr gespielt', await page.evaluate((a) => {
  const m = window.__dart.currentMatch(); return m.done && m.winner === a && m.legs.length === 2;
}, bA), await textKlein('#overlay-card'));
check('2:1 nach drei Legs waere auch entschieden, 1:1 nicht', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch(), [a, b] = m.p;
  const sp = (w) => ({ p: m.p, bestOf: 3, saetzeBestOf: 1, spieldauer: m.spieldauer, legs: w.map((x) => ({ winner: x, visits: [] })) });
  return D.satzStand(sp([a, b])).sieger === null && D.satzStand(sp([a, b, a])).sieger === a &&
    D.satzStand({ ...sp([a, a, b]), bestOf: 5 }).sieger === null && D.satzStand({ ...sp([a, a, a]), bestOf: 5 }).sieger === a;
}));
check('Glückwunsch an A mit Kurzstatistik des letzten Legs', (await textKlein('#overlay-card')).includes('glückwunsch, ' +
  (await page.evaluate((id) => window.__dart.pname(id), bA)).toLowerCase()) && (await page.locator('#overlay-card .leg-stat').count()) === 1);
await page.locator('#overlay-card [data-action="open-summary"]').click();
await page.locator('#summary-actions [data-action="finish-game"]').click();

});

await gruppe('Best of mit drei Spielern: Gleichstand nach allen Legs -> noch ein Leg, Sieger ist der Fuehrende', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 3).map((p) => p.id);
  S.settings.bestOf = 3;
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
drei = await page.evaluate(() => window.__dart.currentMatch().p);
check('drei Spieler am Board', drei.length === 3);
/* Ein Leg (301) fuer einen bestimmten der drei: die anderen werfen 26. */
await legFuerDrei(drei[0]); await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await legFuerDrei(drei[1]); await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await legFuerDrei(drei[2]);
check('1:1:1 nach drei Legs: noch nicht entschieden', await page.evaluate(() => !window.__dart.currentMatch().done));
check('Statistik mit drei Spalten', (await page.locator('#overlay-card .lz-werte-n .lz-werte-kopf span').count()) === 4);
await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await legFuerDrei(drei[1]);
check('viertes Leg entscheidet: Sieger ist der Fuehrende', await page.evaluate((b) => {
  const m = window.__dart.currentMatch(); return m.done && m.winner === b && m.legs.length === 4;
}, drei[1]));
await page.locator('#overlay-card [data-action="open-summary"]').click();
await page.locator('#summary-actions [data-action="finish-game"]').click();

});

await gruppe('Best of ab drei Spielern: vorbei, sobald der Fuehrende nicht mehr einzuholen ist', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 3).map((p) => p.id);
  S.settings.bestOf = 3;
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
drei2 = await page.evaluate(() => window.__dart.currentMatch().p);
await legFuerDrei(drei2[0]); await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
await legFuerDrei(drei2[0]);
check('A 2, B 0, C 0 nach zwei von drei Legs: keiner holt mehr auf, Sieger A', await page.evaluate((a) => {
  const m = window.__dart.currentMatch(); return m.done && m.winner === a && m.legs.length === 2;
}, drei2[0]) && (await textKlein('#overlay-card')).includes('glückwunsch, ' + (await page.evaluate((id) => window.__dart.pname(id), drei2[0])).toLowerCase()));
await page.locator('#overlay-card [data-action="open-summary"]').click();
await page.locator('#summary-actions [data-action="finish-game"]').click();

/* Zurueck auf First to / ein Leg -- die folgenden Gruppen spielen das
   Schnelle Spiel wie bisher, und die Einstellung bleibt sonst im Speicher. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.settings.bestOf = 1; D.save();
});

/* ---------- Turnier-Modus: nur im Ligaspiel, Umschalten per Zyklus-Taste ---------- */

});

await gruppe('Spielmenue: gemischte Eingabe nachtraeglich (Julius 03.12.)', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  S.mode = 'quick'; S.settings.bestOf = 1; S.settings.tastatur = 0;
  S.settings.dartModeMerk = 140; S.settings.dartModeFrom = 0;
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await page.locator('#screen-game [data-action="game-menu"]').first().click();
check('im Menue steht "Gemischte Eingabe" (aus), ohne Grenze', await visible('#game-menu-eingabe') &&
  (await page.locator('#game-menu-eingabe [data-action="menu-gemischt"][data-value="0"].active').count()) === 1 &&
  (await page.locator('#game-menu-eingabe [data-setting="dartModeFrom"]').count()) === 0);
await page.locator('#game-menu-eingabe [data-action="menu-gemischt"][data-value="1"]').click();
check('an: die gemerkte Grenze 140 gilt, die Grenze ist waehlbar, das Menue bleibt offen', await page.evaluate(() => window.__dart.state().settings.dartModeFrom === 140) &&
  (await page.locator('#game-menu-eingabe [data-setting="dartModeFrom"] button').count()) === 4 && await visible('#game-menu-overlay'));
await page.locator('#game-menu-eingabe [data-setting="dartModeFrom"] button[data-value="180"]').click();
check('Grenze 180 gewaehlt', await page.evaluate(() => window.__dart.state().settings.dartModeFrom === 180 && window.__dart.ui().modeOverride === null) &&
  (await page.locator('#game-menu-eingabe [data-setting="dartModeFrom"] button[data-value="180"].active').count()) === 1);
await page.locator('#game-menu-overlay [data-action="game-menu-zu"]').click();
check('bei Rest 501 noch Punkte-Eingabe', await page.evaluate(() => !document.querySelector('#lz-spiel .lz-einzel, #lz-spiel [data-mult="2"]')));
await page.locator('#screen-game [data-action="game-menu"]').first().click();
await page.locator('#game-menu-eingabe [data-action="menu-gemischt"][data-value="0"]').click();
check('aus: Standard, die Grenze 180 bleibt gemerkt', await page.evaluate(() => window.__dart.state().settings.dartModeFrom === 0 && window.__dart.state().settings.dartModeMerk === 180));
await page.evaluate(() => { const D = window.__dart, S = D.state(); D.ui().menu = false; S.game = null; S.settings.dartModeFrom = 170; S.settings.dartModeMerk = 170; D.save(); D.setScreen('setup'); });
});

await gruppe('Tastatur-Belegung je Geraet (Julius 07.12., vorher je Profil)', async () => {
/* Altbestand: Belegung am gewaehlten Profil, am Geraet noch keine - sie wird uebernommen. */
const tpId = await page.evaluate(() => {
  const D = window.__dart, S = D.state(), p = D.activeProfiles()[0];
  S.settings.tastenProfil = p.id; p.tasten = { ok: 'KeyR' }; delete S.settings.tasten;
  D.ui().einstBereich = 'spiel'; D.save(); D.setScreen('einst');
  return p.id;
});
check('alte Profil-Belegung wird die des Geraets (nichts geht verloren)', await page.evaluate(() => {
  const S = window.__dart.state(); return !!S.settings.tasten && S.settings.tasten.ok === 'KeyR';
}));
await page.locator('#screen-einst [data-action="tasten-standard"]').click();
check('Einstellungen > Spiel zeigt die Tastatur dieses Geraets mit Standard Ziffernblock', (await page.locator('#screen-einst .ei-tasten [data-action="tasten-lernen"]').count()) >= 23 &&
  (await text('#screen-einst .ei-tasten')).includes('Block Enter') && (await textKlein('#screen-einst .ei-tasten')).includes('an diesem gerät'));
await page.locator('#screen-einst [data-action="tasten-lernen"][data-value="ok"]').click();
check('Neu belegen wartet auf die Taste', (await text('#screen-einst .ei-taste.lernt')).includes('Taste drücken'));
await page.keyboard.press('e');
check('OK liegt jetzt auf E, am Geraet gespeichert (nicht am Profil)', await page.evaluate((id) => {
  const S = window.__dart.state(), p = S.profiles.find((x) => x.id === id);
  return S.settings.tasten.ok === 'KeyE' && p.tasten.ok === 'KeyR';
}, tpId) && (await text('#screen-einst .ei-tasten')).includes('OK liegt jetzt auf E'));
await page.locator('#screen-einst [data-action="tasten-lernen"][data-value="z1"]').click();
await page.keyboard.press('q');
check('Ziffer 1 auf Q', await page.evaluate(() => window.__dart.state().settings.tasten.z1 === 'KeyQ'));
const uebersetzt = await page.evaluate(() => {
  const gesehen = [];
  const f = (ev) => { gesehen.push(ev.key + '/' + ev.code); ev.preventDefault(); };
  document.addEventListener('keydown', f);
  window.__tf = f; window.__tg = gesehen;
  return true;
});
await page.keyboard.press('q'); await page.keyboard.press('e'); await page.keyboard.press('x');
check('Q kommt als Ziffer 1, E als Enter an, andere Tasten unveraendert', uebersetzt && JSON.stringify(await page.evaluate(() => window.__tg)) === JSON.stringify(['1/Numpad1', 'Enter/NumpadEnter', 'x/KeyX']),
  JSON.stringify(await page.evaluate(() => window.__tg)));
await page.evaluate(() => document.removeEventListener('keydown', window.__tf));
await page.locator('#screen-einst [data-action="tasten-lernen"][data-value="loeschen"]').click();
await page.keyboard.press('e');
check('eine Taste hat genau eine Funktion: E ist jetzt Loeschen, OK wieder Standard', await page.evaluate(() => {
  const t = window.__dart.state().settings.tasten; return t.loeschen === 'KeyE' && !t.ok;
}));
await page.locator('#screen-einst [data-action="tasten-lernen"][data-value="hoch"]').click();
await page.keyboard.press('Numpad8');
check('Pfeile sind belegbar; wer eine Standardtaste verdraengt, wird gewarnt', await page.evaluate(() => window.__dart.state().settings.tasten.hoch === 'Numpad8') &&
  (await text('#screen-einst .ei-tasten')).includes('Ziffer 8 hatte diese Taste'));
await page.evaluate(() => { const D = window.__dart; D.state().settings.tasten.ok = 7; D.state().profiles[1].tasten = 'kaputt'; D.save(); });
await page.reload();
check('nach Neuladen: gueltige Belegung bleibt, kaputte Eintraege fallen weg', await page.evaluate(() => {
  const S = window.__dart.state(), t = S.settings.tasten;
  return t && t.loeschen === 'KeyE' && !('ok' in t) && S.profiles[1].tasten === undefined;
}));
await page.evaluate(() => { const D = window.__dart; D.ui().einstBereich = 'spiel'; D.setScreen('einst'); });
await page.locator('#screen-einst [data-role="tasten-uebernehmen"]').selectOption(tpId);
check('Von Profil uebernehmen holt dessen Belegung aufs Geraet', await page.evaluate(() => {
  const t = window.__dart.state().settings.tasten; return t.ok === 'KeyR' && !t.loeschen;
}));
await page.locator('#screen-einst [data-action="tasten-standard"]').click();
check('Zuruecksetzen: wieder der Ziffernblock', await page.evaluate(() => Object.keys(window.__dart.state().settings.tasten).length === 0));
await page.evaluate((id) => { const D = window.__dart; delete D.state().settings.tastenProfil; delete D.profile(id).tasten; D.save(); D.setScreen('setup'); }, tpId);
});

await gruppe('Ganze App per Tastatur (Julius 07.12.): Esc-Menue, Ausbullen, Pfeile im Spielfeld', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; D.setScreen('setup');
});
await page.locator('#screen-setup [data-action="set-mode"]:has-text("Cricket")').first().click();
await page.evaluate(() => { const D = window.__dart; D.state().lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); D.render(); });
await page.locator('[data-action="start-game"]').click();
await page.evaluate(() => { document.body.classList.remove('tastatur'); window.__dart.ui().bullTastatur = false; if (document.activeElement) document.activeElement.blur(); });
await page.keyboard.press('Enter');
check('Ausbullen: das erste Enter zeigt die Markierung', await page.evaluate(() => window.__dart.ui().bullTastatur === true && window.__dart.state().screen === 'bulloff'));
await page.keyboard.press('Enter');
check('das zweite Enter startet mit dem Markierten', await page.evaluate(() => window.__dart.state().screen === 'cricket'));
await page.keyboard.press('Escape');
check('Esc im Spielbild oeffnet das Menue, Fokus auf Weiterspielen (nicht Verlassen)', await page.evaluate(() =>
  window.__dart.ui().menu === true && document.activeElement && document.activeElement.getAttribute('data-action') === 'game-menu-zu'));
await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
check('Tab bleibt im Menue', await page.evaluate(() => !!document.activeElement.closest('.game-menu:not(.hidden)')));
await page.keyboard.press('Escape');
check('Esc schliesst das Menue wieder', await page.evaluate(() => !window.__dart.ui().menu && window.__dart.state().screen === 'cricket'));
await page.locator('#screen-cricket button[data-num="20"]:visible').first().focus();
const crFeld = () => page.evaluate(() => (document.activeElement.getAttribute('data-num') || '') + ':' + (document.activeElement.getAttribute('data-mult') || ''));
await page.keyboard.press('ArrowDown');
const crFokus = await crFeld();
check('Pfeil runter wandert im Cricket-Feld', crFokus !== ':' && crFokus !== '20:1', crFokus);
await page.keyboard.press('Enter');
check('Enter bucht, der Fokus bleibt am selben Feld', await page.evaluate(() => window.__dart.game().throws.length === 1) && (await crFeld()) === crFokus);
await page.evaluate(() => { const D = window.__dart; D.state().game = null; D.ui().menu = false; D.setScreen('setup'); });
await page.evaluate(() => document.activeElement && document.activeElement.blur());
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true })));
check('ein nachgebautes Tab ("/" oder Weiter-Taste) bewegt den Fokus', await page.evaluate(() => document.activeElement && document.activeElement !== document.body));
});

await gruppe('Modus-Knoepfe: Punkte, Einzel-Darts und Turnier direkt klickbar', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  S.mode = 'quick';
  S.settings.start = 501;   // fruehere Gruppen spielen 301 - hier zaehlt 501
  D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await page.locator('#bulloff-buttons button').first().click();
check('Menue und Tastatur stehen oben, Punkte/Einzel-Darts im Menue - auch im Schnellen Spiel',
  (await visible('#lz-spiel [data-action="game-menu"]')) && (await visible('#lz-spiel [data-action="game-fern"]')) && (await page.locator('#game-menu-swap').count()) === 1);
check('Punkte ist aktiv', await padIst('total'));
/* Die Sechzig ruft den Loewen - im normalen Spiel, nicht in der Liga. */
await typeScore(60);
await page.waitForTimeout(100);
check('die Sechzig ruft den Loewen, ohne Schrift darunter', (await page.locator('#feier .loewe.haupt').count()) === 1 &&
  (await text('#feier')).trim() === '');
check('die Sechzig liegt unter der Dialog-Ebene', await page.evaluate(() => {
  const f = document.getElementById('feier');
  return f.classList.contains('e60') && parseInt(getComputedStyle(f).zIndex, 10) < 50;
}));
await page.evaluate(() => window.Effekte.aus());
/* Eine vom Liga-Abend uebrig gebliebene Board-Einstellung startet das
   Schnelle Spiel NICHT automatisch in der Riesenanzeige - und ein Wechsel
   zwischen Punkte und Einzel-Darts loescht sie auch nicht. */
await page.evaluate(() => {
  const D = window.__dart;
  D.state().settings.turnierModus = 1;
  D.setScreen('game');
});
check('trotz gemerkter Board-Einstellung startet das Schnelle Spiel normal',
  (await padIst('total')) &&
  await page.evaluate(() => /darts/i.test(document.getElementById('lz-spiel').innerText)));
await modus('darts');
check('ein Tipp wechselt auf Einzel-Darts', await padIst('darts'));
check('und die Board-Einstellung ueberlebt den Wechsel',
  await page.evaluate(() => window.__dart.state().settings.turnierModus === 1));
await modus('total');
check('zurueck zu Punkte', await padIst('total'));
/* Der Turnier-Knopf schaltet die Riesenanzeige bewusst auch hier ein. */
await modus('turnier');
check('Turnier-Modus auch im Schnellen Spiel per Knopf', await padIst('turnier'));
await page.keyboard.press('Tab');
check('Tab schaltet aus dem Turnier-Modus weiter zu Punkte', await padIst('total'));
/* Tab wandert durch alle drei Modi - wie ein Klick auf den naechsten Knopf. */
await page.keyboard.press('Tab');
check('Tab: Punkte -> Einzel-Darts', await padIst('darts'));
await page.keyboard.press('Tab');
check('Tab: Einzel-Darts -> Turnier', await padIst('turnier'));
await page.keyboard.press('Tab');
check('Tab: Turnier -> wieder Punkte', await padIst('total'));
/* Punkte-Feld mit Hardware-Tastatur (Audit 17.11.): das Enter, das den
   Checkout bucht, darf nicht zugleich die Dart-Frage beantworten. */
{
  const vorher = await page.evaluate(() => { const s = window.__dart.state().settings, v = s.dartModeFrom; s.dartModeFrom = 0; return v; });
  const tq = async (z) => { await page.keyboard.type(z); await page.keyboard.press('Enter'); };
  /* Rest 40: geht mit 1, 2 oder 3 Darts - dann fragt die App nach der Dartzahl
     (141 geht nur mit dreien, da kommt gleich das Doppel). */
  await tq('180'); await tq('180'); await tq('180'); await tq('180');
  await tq('101'); await tq('0'); await tq('40');
  check('Punkte-Feld per Tastatur: Enter auf dem Checkout laesst die Frage "Mit wie vielen Darts?" stehen', await page.evaluate(() => {
    const o = window.__dart.ui().overlay;
    return !!(o && o.type === 'checkout-darts') && !window.__dart.currentMatch().legs.some((l) => l.visits.some((v) => v.c));
  }));
  await page.keyboard.press('Backspace');
  check('Backspace schliesst die Frage, nichts gebucht', await page.evaluate(() => !window.__dart.ui().overlay && !window.__dart.currentMatch().legs.some((l) => l.visits.some((v) => v.c))));
  await page.evaluate(() => { const D = window.__dart; D.activeLeg(D.currentMatch()).visits.length = 0; D.ui().input = ''; D.save(); D.setScreen('game'); });
  await page.evaluate((v) => { window.__dart.state().settings.dartModeFrom = v; }, vorher);
}
/* Spielende am Board: Pfeile waehlen zwischen Statistik und Ruecknahme,
   Enter bestaetigt - auch das Schnelle Spiel laeuft ohne Bildschirm-Tipp. */
await modus('turnier');
tippeQ = async (z) => { await page.keyboard.type(z); await page.keyboard.press('Enter'); };
await tippeQ('180'); await tippeQ('180'); await tippeQ('180'); await tippeQ('180');
await tippeQ('101'); await tippeQ('0'); await tippeQ('40');
await page.keyboard.press('3');
/* Auch per Tastatur kommt danach die Doppel-Frage (Julius 17.11.: in der
   Solo-Session im Tastatur-Modus wurde nie gefragt). Das wahrscheinlichste
   Doppel ist gewaehlt, Enter nimmt es. */
check('Tastatur: nach der Dartzahl fragt die App nach dem Doppel, D20 ist gewaehlt', await page.evaluate(() => {
  const o = window.__dart.ui().overlay;
  return !!(o && o.type === 'checkout-doppel') && o.dp === 20 && !!document.querySelector('#overlay-card [data-action="co-doppel"][data-d="20"].an');
}), await page.evaluate(() => JSON.stringify(window.__dart.ui().overlay)));
await page.keyboard.press('Backspace');
check('Backspace fuehrt aus der Doppel-Frage zurueck zur Dartzahl, nichts gebucht', await page.evaluate(() => {
  const o = window.__dart.ui().overlay, m = window.__dart.currentMatch();
  return !!(o && o.type === 'checkout-darts') && !m.legs.some((l) => l.visits.some((v) => v.c));
}));
await page.keyboard.press('3');
/* Am iPad mit Tastatur liegt der Fokus auf der Karte statt auf einem Knopf
   (pointer: coarse) - Enter nimmt dann trotzdem das wahrscheinlichste Doppel. */
await page.evaluate(() => { const k = document.getElementById('overlay-card'); k.setAttribute('tabindex', '-1'); k.focus(); });
await page.keyboard.press('Enter');
check('Enter bucht das Doppel an der Aufnahme (dd = 20)', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  return !!m && m.legs.some((l) => l.visits.some((v) => v.c && v.dd === 20));
}));
check('das Spielende markiert die erste Wahl', await page.evaluate(() => {
  const o = window.__dart.ui().overlay;
  return !!(o && o.type === 'game-done' && document.querySelector('#overlay-card .btn.wahl') &&
    document.querySelector('#overlay-card .btn.wahl').textContent.includes('Spielstatistik'));
}));
await page.keyboard.press('ArrowDown');
check('Pfeil runter waehlt "Letzten Dart zurueck"', await page.evaluate(() =>
  document.querySelector('#overlay-card .btn.wahl').textContent.includes('zurück')));
await page.keyboard.press('Enter');
check('Enter bestaetigt: der Checkout ist zurueckgenommen', await page.evaluate(() =>
  !window.__dart.ui().overlay && !window.__dart.state().game.done));
await tippeQ('40');
await page.keyboard.press('3');
await page.keyboard.press('Enter');   // Doppel-Frage: D20
await page.keyboard.press('Enter');
check('Enter oeffnet die Spielstatistik', await visible('#screen-summary'));

await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.settings.turnierModus = 0;
  D.ui().turnier = false;
  D.setScreen('setup');
});

});

await gruppe('Allein spielen: kein Ausbullen, eine grosse Karte', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = [D.activeProfiles()[0].id];
  S.mode = 'quick';
  S.settings.start = 501;
  D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
check('direkt im Spiel - gegen sich selbst bullt niemand aus', await visible('#screen-game'));
check('eine grosse Karte, darunter die Werte der Session (Entwurf SchnellSolo)', await page.evaluate(() =>
  document.getElementById('lz-spiel').classList.contains('lz-solo') &&
  document.querySelectorAll('#lz-spiel .lz-karte').length === 1 && !!document.querySelector('#lz-spiel .lz-session .lz-ses-raster')));
check('Kopfzeile "Session Solo · Leg 1 · 501 · Double Out"', /^session solo · leg 1 · 501 · double out$/i.test((await text('#lz-spiel .lz-zeile')).trim()), await text('#lz-spiel .lz-zeile'));
check('allein gibt es den Tastatur-Knopf (Handy-Block 2)',
  await visible('#lz-spiel [data-action="game-fern"]'));
await page.keyboard.press('Tab');
await page.keyboard.press('Tab');
check('Tab laeuft allein durch Punkte, Einzel-Darts und Tastatur-Modus', await padIst('turnier'));
await page.keyboard.press('Tab');
check('und wieder zurueck zu Punkte', await padIst('total'));
/* Der Zurueck-Knopf verspricht "Stand bleibt erhalten" - auch allein. */
await page.evaluate(() => { window.__dart.ui().input = '60'; window.__dart.submitTotal(); });
await spielVerlassen();
check('zurueck fuehrt ins Setup und das Spiel bleibt stehen',
  (await visible('#screen-setup')) && await page.evaluate(() => !!window.__dart.state().game));
check('die Fortsetzen-Box bietet es an', await visible('#resume-box'));
await page.locator('[data-action="resume"]').click();
check('Fortsetzen fuehrt zurueck ins Spiel mit dem alten Stand',
  (await visible('#screen-game')) && (await rest(0)) === '441', await rest(0));
/* OK auf leerem Feld bucht die No-Score-Aufnahme. */
{
  const visitsVorher = await page.evaluate(() => {
    const D = window.__dart; return D.activeLeg(D.currentMatch()).visits.length;
  });
  await page.locator('#lz-spiel .lz-tasten button[data-key="ok"]').click();
  check('leeres OK bucht 0 Punkte mit drei Darts', await page.evaluate((n) => {
    const D = window.__dart, leg = D.activeLeg(D.currentMatch());
    const v = leg.visits[leg.visits.length - 1];
    return leg.visits.length === n + 1 && v.s === 0 && v.d === 3;
  }, visitsVorher));
  check('der Rest bleibt unveraendert', (await rest(0)) === '441');
}

/* Allein ausmachen ist kein Sieg: niemand wurde geschlagen. Average und
   Rekorde zaehlen trotzdem - nur die Bilanz (Siege/Niederlagen/Legs) nicht. */
soloId = await page.evaluate(() => window.__dart.currentMatch().p[0]);
soloVorher = await page.evaluate((id) => {
  const c = window.__dart.career()[id];
  return { won: c.won, lost: c.lost, matches: c.matches, legsWon: c.legsWon, darts: c.darts, form: c.lastResults.length };
}, soloId);
await page.evaluate(() => { window.__dart.state().settings.dartModeFrom = 0; });
await typeScore(180); await typeScore(180);           // 441 -> 261 -> 81
await modus('total');
await typeScore(81);                                   // Finish
await coDarts();
/* Allein ist das Schnelle X01 eine Session (Handy-Block 2): das Leg ist
   ausgemacht, das naechste laeuft schon - kein Sieg, kein Glueckwunsch. */
check('das Leg ist ausgemacht, die Session laeuft weiter', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  return !m.done && m.session === true && m.legs.filter((l) => l.winner).length === 1;
}));
check('kein Glueckwunsch zum Sieg, sondern das Leg mit den Session-Zahlen',
  (await textKlein('#overlay-card')).includes('leg 1 in') && (await textKlein('#overlay-card')).includes('session') &&
  !(await textKlein('#overlay-card')).includes('glückwunsch'));
await page.locator('#overlay-card [data-action="session-ende"]').click();
check('"Session beenden" fuehrt zur Auswertung, die nicht "gewinnt" sagt',
  (await visible('#screen-summary')) && (await textKlein('#summary-box')).includes('session beendet') && !(await textKlein('#summary-box')).includes('gewinnt'));
check('das Spiel ist archiviert und weg', await page.evaluate(() => !window.__dart.state().game && window.__dart.state().history[0].session === true));
soloNachher = await page.evaluate((id) => {
  const c = window.__dart.career()[id];
  return { won: c.won, lost: c.lost, matches: c.matches, legsWon: c.legsWon, darts: c.darts, form: c.lastResults.length };
}, soloId);
check('Solo zaehlt nicht als Sieg', soloNachher.won === soloVorher.won, soloVorher.won + ' -> ' + soloNachher.won);
check('Solo zaehlt nicht als Spiel in der Bilanz', soloNachher.matches === soloVorher.matches);
check('Solo bringt kein gewonnenes Leg', soloNachher.legsWon === soloVorher.legsWon);
check('Solo taucht nicht in der Form auf', soloNachher.form === soloVorher.form);
check('die Darts zaehlen aber fuer den Average', soloNachher.darts > soloVorher.darts);
await page.evaluate((id) => { window.__dart.setScreen('players'); }, soloId);
await profilOeffnen(`#players-list [data-id="${soloId}"]`);
await page.locator('[data-action="profil-stats"]').click();
soloProfil = await text('#profile-detail');
check('das Profil listet die Session ohne Sieg und ohne Gegner',
  soloProfil.includes('Session') && !soloProfil.includes('gegen undefined'), soloProfil.slice(0, 200));

await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 4).map((p) => p.id);
  /* Der Solo-Sechziger hat den Loewen gerufen - Buehne freimachen, damit
     der "keine Feier im Ligaspiel"-Check gleich nicht die alte Feier sieht. */
  window.Effekte.aus();
  D.setScreen('setup');
});

});

await gruppe('Turnier-Modus: Anzeige am Board, Eingabe per Tastatur - im Liga-Einzel', async () => {
await navTo('liga');
await ligaSpielStarten();
/* Kader des Gegners laut Ligaleitung als Chips: ein Tipp fuellt die naechste
   freie Zeile mit Vor- und Nachname, ein zweiter nimmt den Namen wieder raus. */
{
  const chips = await page.locator('#overlay-card .ls-kader .chip').count();
  check('der Start-Dialog bietet den Kader des Gegners als Chips an', chips >= 4, String(chips));
  const erster = (await page.locator('#overlay-card .ls-kader .chip').first().textContent()).trim();
  await page.locator('#overlay-card .ls-kader .chip').first().click();
  const z1 = await page.evaluate(() => [document.querySelector('[data-role="liga-gegner"][data-i="0"]').value, document.querySelector('[data-role="liga-gegner-nach"][data-i="0"]').value]);
  check('ein Tipp traegt Vor- und Nachname in Zeile 1 ein', z1[0] && z1[1] && (z1[0] + ' ' + z1[1]) === erster && await page.evaluate(() => document.querySelector('#overlay-card .ls-kader .chip').classList.contains('active')), JSON.stringify(z1) + ' / ' + erster);
  await page.locator('#overlay-card .ls-kader .chip').first().click();
  check('nochmal tippen leert die Zeile wieder', await page.evaluate(() => !document.querySelector('[data-role="liga-gegner"][data-i="0"]').value && !document.querySelector('[data-role="liga-gegner-nach"][data-i="0"]').value));
}
for (let i = 0; i < 4; i++) {
  await page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Probe');
  await page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Gegner' + (i + 1));
}
/* Mit Finish-Anzeigen - der Finish-Weg im Spielerfeld gehoert zum Test. */
await page.locator('[data-action="liga-finish"][data-value="1"]').click();
await page.locator('[data-action="liga-los"]').click();
check('das Ligaspiel steht', await visible('#screen-tournament'));
await page.locator('#ligaspiel .la-einzel [data-action="open-match"]').first().click();
check('das Liga-Einzel beginnt mit dem Ausbullen (SWO 10/2026)', await visible('#screen-bulloff'));
await ligaAusbullen();
check('das Einzel oeffnet im Spielbild des Ligaspiels mit Tastatur-Knopf, ohne Einzel-Darts (nur Punkte, Julius 28.11.)', (await page.locator('#lz-spiel [data-action="game-swap"]').count()) === 0 &&
  (await visible('#lz-spiel [data-action="game-fern"]')) && (await visible('#lz-spiel .lz-tasten')) && (await page.locator('#lz-spiel .lz-ziffern').count()) === 0);
await modus('turnier');
check('Tastatur-Ansicht sichtbar', await visible('#lz-spiel.lz-tast .lz-fuss .lz-tipp-feld'));
check('Zahlenfeld und Einzel-Darts weg', !(await visible('#lz-spiel .lz-tasten')) && !(await visible('#lz-spiel .lz-ziffern')));
check('der Wechsel-Knopf ist weg, die Tastatur leuchtet - Esc fuehrt zurueck',
  (await page.locator('#lz-spiel [data-action="game-swap"]').count()) === 0 && await page.locator('#lz-spiel [data-action="game-fern"]').evaluate((e) => e.classList.contains('an') && e.getAttribute('aria-pressed') === 'true'));
check('Verlauf ausgeblendet', !(await page.locator('#lz-verlauf').isVisible()));
check('keine mittlere Finish-Leiste - der Finish steht im Spielerfeld',
  (await page.locator('#checkout-bar').count()) === 0);
check('wer nicht dran ist, tritt zurueck (ohne Flaeche, leise Schrift)', await page.evaluate(() => {
  const a = document.querySelector('.lz-karte.aktiv'), w = document.querySelector('.lz-karte:not(.aktiv)');
  return getComputedStyle(w).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(a).backgroundColor !== 'rgba(0, 0, 0, 0)' &&
    getComputedStyle(w.querySelector('.lz-rest')).color !== getComputedStyle(a.querySelector('.lz-rest')).color;
}));
check('Rest steht in Plakatgroesse', await page.locator('.lz-karte .lz-rest').first()
  .evaluate((e) => parseFloat(getComputedStyle(e).fontSize) > 60));
check('die Eingabe-Anzeige steht bereit (kein echtes Feld, keine iPad-Leiste)',
  (await visible('#lz-spiel .lz-fuss .lz-tipp-feld')) &&
  (await page.evaluate(() => !document.querySelector('#lz-spiel input'))));
check('kein Ruecknahme-Knopf im Kopf - zurueck geht ueber Loeschen',
  (await page.locator('#lz-spiel .lz-kopf [data-action="undo"]').count()) === 0);
check('die Seite fuellt genau den Bildschirm, nichts scrollt',
  await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1));

/* Eintippen wie am Liga-Abend: Zahl, Enter. Es wirft der Heimspieler an. */
check('leer steht nur der Eingabestrich',
  (await page.locator('#lz-spiel .lz-fuss .lz-strich').count()) === 1);
await page.keyboard.type('60');
check('die Anzeige zeigt gross, was getippt wurde', (await text('#lz-spiel .lz-fuss .lz-tipp')).trim() === '60');
check('und der Strich ist beim Tippen weg',
  (await page.locator('#lz-spiel .lz-strich').count()) === 0);
await page.keyboard.press('Enter');
check('Aufnahme gebucht: 501 - 60 = 441', (await rest(0)) === '441', await rest(0));
check('die Karte zeigt Legs und Schnitt (Entwurf)', await page.evaluate(() => {
  const t = document.querySelector('#lz-spiel .lz-karte').innerText.toLowerCase();
  return t.includes('legs') && t.includes('schnitt') && t.includes('h1');
}));
/* Fernsteuerung: die Karten bleiben stehen - links der Heimspieler mit
   seiner 60 neben dem Rest, die Markierung wandert zum Gast rechts. Die
   Liste unter dem Heimspieler zeigt nur die Aufnahmen davor - noch keine. */
check('die Karten bleiben stehen: links Heim, rechts wirft jetzt der Gast - nichts neben dem Rest', await page.evaluate(() => {
  const k = document.querySelectorAll('#lz-spiel .lz-karte');
  return k.length === 2 && !k[0].classList.contains('aktiv') && k[1].classList.contains('aktiv') &&
    k[0].querySelector('.lz-rest').nextElementSibling.classList.contains('lz-weg-zeile');
}));
check('unter dem Heimspieler steht seine 60 als juengste der letzten sechs Aufnahmen',
  await page.evaluate(() => document.querySelector('#lz-spiel .lz-karte .lz-auf .lz-neu').textContent === '60' &&
    !document.querySelectorAll('#lz-spiel .lz-karte')[1].querySelector('.lz-neu')));
check('keine Sechzig-Feier im Ligaspiel - auch nicht am Board', await page.evaluate(() =>
  !document.getElementById('feier').classList.contains('an')));

/* Loeschen im leeren Feld: zurueck zum letzten Spieler. */
await page.keyboard.press('Backspace');
check('leeres Feld + Loeschen nimmt die Aufnahme zurueck', (await rest(0)) === '501', await rest(0));

/* Unmoegliche Aufnahme: die Zahl bleibt rot stehen, daneben die Meldung
   (Entwurf Warnungen) - Loeschen und neu tippen. */
await page.keyboard.type('179');
await page.keyboard.press('Enter');
check('unmoegliche Zahl wird abgewiesen', (await text('#lz-spiel .lz-meldung')).includes('nicht möglich') &&
  await page.evaluate(() => window.__dart.ui().input === '179' && window.__dart.activeLeg(window.__dart.currentMatch()).visits.length === 0));
for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');

await page.keyboard.type('45');
await page.keyboard.press('Enter');
check('der Modus bleibt nach der Aufnahme an', await visible('#lz-spiel.lz-tast'));
check('45 gebucht', (await rest(0)) === '456', await rest(0));

/* Shift gedrueckt halten: die Wurfliste, je Spieler auf seiner Seite. */
await page.keyboard.down('Shift');
check('Shift zeigt die Wurfliste', await page.locator('#lz-verlauf').isVisible());
check('mit den Aufnahmen beider Seiten', (await page.locator('#lz-verlauf .col').count()) === 2);
await page.keyboard.up('Shift');
check('Loslassen fuehrt in die Spielansicht zurueck', !(await page.locator('#lz-verlauf').isVisible()));

/* Zurueck in den normalen Modus: Tab - und ohne Esc-Taste (Magic Keyboard
   am iPad) geht auch Cmd+. als Apple-Escape. */
await page.keyboard.press('Tab');
check('Tab fuehrt in den normalen Modus zurueck', await visible('#lz-spiel .lz-tasten'));
await modus('turnier');
await page.keyboard.press('Meta+.');
check('Cmd+. beendet den Turnier-Modus ebenfalls', await visible('#lz-spiel .lz-tasten'));
await modus('turnier');
check('und der Weg zurueck steht wieder', await visible('#lz-spiel.lz-tast'));

/* Ein Tipp ins Bild tut nichts - das Menue oeffnet nur •••; ohne Tastatur
   fuehrt der ⌨-Knopf im Kopf zurueck. */
await page.locator('#lz-spiel .lz-haupt').click({ position: { x: 60, y: 60 } });
check('ein Tipp ins Bild oeffnet KEIN Menue', !(await visible('#game-menu-overlay')) && (await visible('#lz-spiel.lz-tast')));
await page.locator('#lz-spiel [data-action="game-menu"]').click();
check('••• oeffnet es', await visible('#game-menu-overlay'));
await page.locator('#game-menu-overlay [data-action="game-menu-zu"]').click();
check('Weiterspielen schliesst es wieder', !(await visible('#game-menu-overlay')));
await page.locator('#lz-spiel [data-action="game-fern"]').click();
check('der ⌨-Knopf beendet die Fernsteuerung', await visible('#lz-spiel .lz-tasten'));
await modus('turnier');
check('und auch danach steht der Weg zurueck', await visible('#lz-spiel.lz-tast'));

/* Der Modus ueberlebt den Neustart - der Bildschirm haengt ja fest am Board.
   Nach dem Laden steht die Uebersicht; das naechste Liga-Einzel oeffnet
   direkt in der Riesenanzeige. */
await page.reload();
check('Turnier-Modus uebersteht den Neustart', await visible('#lz-spiel.lz-tast'));
check('und die Eingabe-Anzeige steht wieder bereit', await visible('#lz-spiel .lz-fuss .lz-tipp-feld'));
/* Auch der Weg ueber die Uebersicht: am Board-iPad (Modus gemerkt) oeffnet
   ein Liga-Einzel direkt in der Riesenanzeige. */
await page.evaluate(() => window.__dart.setScreen('tournament'));
await page.locator('#ligaspiel .la-einzel [data-action="open-match"]').first().click();
await ligaAusbullen();
check('das Liga-Einzel oeffnet nach dem Ausbullen im Turnier-Modus', await visible('#lz-spiel.lz-tast'));
/* Ziffernblock tippt Zahlen - auch mit NumLock aus (Playwright simuliert
   genau das: Numpad6 meldet dann "Pfeil rechts"). */
await page.keyboard.press('Numpad6'); await page.keyboard.press('Numpad0');
check('der Ziffernblock tippt im Turnier-Modus Zahlen, auch ohne NumLock',
  await page.evaluate(() => window.__dart.ui().input === '60'), await page.evaluate(() => window.__dart.ui().input));
await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');

/* Checkout am Board: die Dart-Frage wird mit 1/2/3 beantwortet - und eine
   verirrte Ziffer darf die Eingabe nicht veraendern, sonst wuerde aus der
   naechsten 5 still eine 95. */
tippe = async (z) => { await page.keyboard.type(z); await page.keyboard.press('Enter'); };
await tippe('100');   // Gast -> 401
await tippe('180');   // Heim 456 -> 276
await tippe('100');   // Gast -> 301
await tippe('140');   // Heim -> 136
await tippe('140');   // Gast -> 161
await tippe('96');    // Heim -> 40
await tippe('60');    // Gast -> 101
check('der Finish-Weg steht in der Karte - auch beim Wartenden (abgedunkelt)', await page.evaluate(() => {
  // Heim (40, am Wurf) sieht sein D20 - und der Gast (101, wartet) seinen Weg.
  const aktiv = document.querySelector('.lz-karte.aktiv .lz-weg').innerText;
  const wartend = document.querySelector('.lz-karte:not(.aktiv) .lz-weg.wartet').innerText;
  return aktiv.includes('D20') && wartend.trim() !== '';
}));
await tippe('40');    // Heim checkt aus - Abfrage nach den Darts
check('Checkout-Abfrage steht', (await page.locator('#overlay-card').textContent()).includes('Mit wie vielen Darts'));
await page.keyboard.press('9');   // daneben getippt - darf nichts tun
check('verirrte Ziffer veraendert die Eingabe nicht',
  await page.evaluate(() => window.__dart.ui().input === '40'));
check('die Abfrage steht noch', (await page.locator('#overlay-card').textContent()).includes('Mit wie vielen Darts'));
await page.keyboard.press('1');
/* Seit 28.11. bucht die Dartzahl sofort (kein "Leg bestaetigen" mehr). */
check('Taste 1 bucht sofort den Checkout mit einem Dart (D20 eindeutig)', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  const co = m.legs[0].visits.filter((x) => x.c)[0];
  return !m.done && co && co.d === 1 && co.dd === 20;
}));

});

await gruppe('Turnier-Modus: das ganze Einzel per Tastatur zu Ende', async () => {
check('das Leg-Ende steht nach Entwurf: Karte ueber dem Spielbild, mit der Leiste des Ligaspiels', await page.evaluate(() => {
  const ov = document.getElementById('overlay');
  return ov.classList.contains('lz') && !ov.classList.contains('gross') && !!document.querySelector('#overlay-card .lz-ov-kopf') &&
    document.getElementById('overlay-card').textContent.includes('Leg an');
}));
check('Naechstes Leg ist als Wahl markiert', await page.evaluate(() =>
  document.querySelector('#overlay-card .wahl').textContent.includes('Nächstes Leg')));
await page.keyboard.press('ArrowDown');
check('Pfeil runter waehlt die Ruecknahme', await page.evaluate(() =>
  document.querySelector('#overlay-card .wahl').textContent.includes('rückgängig')));
await page.keyboard.press('ArrowUp');
check('Pfeil hoch fuehrt zurueck zu Naechstes Leg', await page.evaluate(() =>
  document.querySelector('#overlay-card .wahl').textContent.includes('Nächstes Leg')));
await page.keyboard.press('Numpad2');
check('Ziffernblock 2 waehlt nach dem Leg die Ruecknahme (statt still weiterzumachen)', await page.evaluate(() =>
  window.__dart.ui().overlay && window.__dart.ui().overlay.type === 'leg-done' &&
  document.querySelector('#overlay-card .wahl').textContent.includes('rückgängig')));
await page.keyboard.press('Numpad2');
check('noch einmal 2: "Zur Übersicht"', await page.evaluate(() =>
  /bersicht/.test(document.querySelector('#overlay-card .wahl').textContent)));
await page.keyboard.press('5');
check('andere Ziffern werden geschluckt', await page.evaluate(() =>
  window.__dart.ui().overlay && window.__dart.ui().overlay.type === 'leg-done' && window.__dart.ui().input === ''));
await page.keyboard.press('Numpad8');
await page.keyboard.press('Numpad8');
check('8 fuehrt wieder hoch zu Naechstes Leg', await page.evaluate(() =>
  document.querySelector('#overlay-card .wahl').textContent.includes('Nächstes Leg')));
await page.keyboard.press('Enter');
check('Enter startet das naechste Leg', await page.evaluate(() =>
  !window.__dart.ui().overlay && window.__dart.currentMatch().legs.length === 2));
/* Leg 2 wirft der Gast an - der Heimspieler gewinnt es und damit das Match. */
await tippe('60');    // Gast
await tippe('180');   // Heim -> 321
await tippe('60');    // Gast
await tippe('180');   // Heim -> 141
await tippe('60');    // Gast
await tippe('141');   // Heim checkt - Dart-Frage
await page.keyboard.press('3');
check('mit Finish-Anzeigen folgt bei 3 Darts die Doppel-Frage', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; return o && o.type === 'checkout-doppel' && o.n === 3 && !!o.dp;
}));
await page.keyboard.press('Enter');
check('das Einzel ist entschieden - erst kommt gross die Statistik', await page.evaluate(() => {
  const o = window.__dart.ui().overlay;
  return window.__dart.currentMatch().done &&
    o && o.type === 'turnier-ende';
}));
check('mit Sieger, Average und 180ern beider Spieler', await page.evaluate(() => {
  const t = document.getElementById('overlay-card').textContent;
  return t.includes('Sieg') && t.includes('180er') && t.includes('Average') && t.includes('First 9');
}));
check('die naechsten Begegnungen stehen nicht mehr im Dialog (Julius 25.11.)', await page.evaluate(() =>
  !document.querySelector('#overlay-card [data-action="open-match"]') && !document.getElementById('overlay-card').textContent.includes('Nächste Einzel')));
check('die Ergebnis-Karte steht ganz im Bild, oben die Leiste des Ligaspiels (Entwurf LsEinzelErgebnis)', await page.evaluate(() => {
  const d = document.querySelector('#overlay-card .lz-dlg-erg'), r = d && d.getBoundingClientRect();
  return !!r && !!document.querySelector('#overlay-card .lz-ov-kopf') && r.left >= 0 && r.right <= window.innerWidth + 1 && r.width > 200;
}), await page.evaluate(() => {
  const d = document.querySelector('#overlay-card .lz-dlg-erg'), r = d && d.getBoundingClientRect();
  return r ? JSON.stringify({ l: r.left, w: r.width, vw: window.innerWidth }) : 'keine Karte';
}));
check('"Zur Übersicht" ist als Wahl markiert', await page.evaluate(() =>
  document.querySelector('#overlay-card .wahl').textContent.includes('Zur Übersicht')));
await page.keyboard.press('ArrowDown');
check('die Ruecknahme ist nicht per 8/2 waehlbar (eine getippte Aufnahme loeschte sonst den Checkout)', await page.evaluate(() =>
  document.querySelector('#overlay-card .wahl').textContent.includes('Zur Übersicht') &&
  !!document.querySelector('#overlay-card [data-action="undo"]')));
await page.keyboard.press('7');
check('eine Ziffer wird geschluckt', await page.evaluate(() =>
  window.__dart.ui().input === '' && window.__dart.ui().overlay && window.__dart.ui().overlay.type === 'turnier-ende'));
/* Loeschen nimmt den Checkout zurueck, erneut auschecken. */
await page.keyboard.press('Backspace');
check('Loeschen nimmt den letzten Dart zurueck', await page.evaluate(() => !window.__dart.currentMatch().done && !window.__dart.ui().overlay));
await page.evaluate(() => { window.__dart.ui().input = ''; });
await tippe('141');
await page.keyboard.press('3');
await page.keyboard.press('Enter');   // bestaetigt das Doppel - das Einzel ist aus
await page.keyboard.press('Enter');
check('ein nachprellendes Enter blaettert die Statistik nicht weg', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; return o && o.type === 'turnier-ende'; }));
await page.waitForTimeout(450);
await page.keyboard.press('Enter');
check('Enter fuehrt in die Uebersicht', (await visible('#screen-tournament')) && await page.evaluate(() => !window.__dart.ui().overlay));
check('dort ist das naechste freie Einzel an derselben Scheibe markiert', await page.evaluate(() => {
  const S = window.__dart.state(), fertig = S.matches.find((m) => m.id === S.tour.zuletzt);
  const z = document.querySelector('#ligaspiel .la-einzel.wahl [data-action="open-match"]');
  const m = z && S.matches.find((x) => x.id === z.getAttribute('data-id'));
  return !!(fertig && fertig.done && m && !m.done && m.scheibe === fertig.scheibe);
}));
await page.keyboard.press('Enter');
check('ein sofort nachgeschobenes Enter startet noch nichts', await visible('#screen-tournament'));
check('das zuletzt gespielte Einzel hat den Knopf Statistik', (await page.locator('#ligaspiel .la-einzel.fertig [data-action="open-summary"]').count()) === 1);
await page.keyboard.press('Backspace');
check('Loeschen kurz danach fuehrt auf die Statistik, nicht ins Setup', await visible('#screen-summary'));
check('dort laesst sich die letzte Aufnahme zuruecknehmen, weiter geht es nur zur Uebersicht', (await visible('#screen-summary')) &&
  (await page.locator('#summary-actions [data-action="reopen-match"]').count()) === 1 &&
  (await page.locator('#summary-actions [data-action="ov-next-match"]').count()) === 0);
await page.evaluate(() => { window.__dart.state().tour.liga.unterschriften = { heim: 'x' }; window.__dart.render(); });
check('nach einer Unterschrift nicht mehr', (await page.locator('#summary-actions [data-action="reopen-match"]').count()) === 0);
await page.evaluate(() => { delete window.__dart.state().tour.liga.unterschriften; window.__dart.render(); });
/* Zuruecknehmen und noch einmal auschecken - diesmal ohne Taste: nach acht
   Sekunden geht es von selbst in die Uebersicht, auch im Punkte-Modus. */
await page.evaluate(() => { window.__dart.ui().darts = [{ m: 1, n: 5, v: 5 }]; });
await page.locator('#summary-actions [data-action="reopen-match"]').click();
check('offene Darts eines anderen Einzels stoeren die Ruecknahme nicht', await page.evaluate(() =>
  !window.__dart.currentMatch().done && window.__dart.ui().darts.length === 0));
await page.evaluate(() => { window.__dart.ui().input = ''; });
await page.evaluate(() => { window.__dart.ui().turnier = false; window.__dart.render(); });
await modus('total');
await typeScore(141);
await coDarts();
check('auch ohne Fernsteuerung kommt im Ligaspiel die Statistik der Begegnung', await page.evaluate(() => {
  const o = window.__dart.ui().overlay, t = document.getElementById('overlay-card').textContent;
  return o && o.type === 'turnier-ende' && t.includes('First 9') && t.includes('Bestes Leg');
}));
await page.waitForTimeout(8400);
check('nach acht Sekunden steht von selbst die Uebersicht', (await visible('#screen-tournament')) && await page.evaluate(() => !window.__dart.ui().overlay));
await page.evaluate(() => { const D = window.__dart; D.state().settings.turnierModus = 1; D.state().screen = 'tournament'; D.render(); });
await page.waitForTimeout(700);
await page.keyboard.press('ArrowDown');
await page.keyboard.press('ArrowUp');
await page.keyboard.press('Enter');
/* Seit der SWO 10/2026 kommt vor jedem Einzel das Ausbullen - am Board
   ebenfalls per Enter bestaetigt. */
check('Enter oeffnet das naechste Einzel mit dem Ausbullen', await visible('#screen-bulloff'));
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
check('Enter startet das naechste Einzel direkt in der Riesenanzeige',
  (await visible('#lz-spiel.lz-tast')) && await page.evaluate(() => {
    const m = window.__dart.currentMatch();
    return m && !m.done && m.legs.length === 1;
  }));

/* Volle Namen auch bei den Highlights, in Bericht und Spielstatistik
   (Julius 25.11.: im Spielbericht standen dort die Kuenstlernamen). */
check('Highlights in Uebersicht und Spielbericht tragen volle Namen, keine Kuenstlernamen', await page.evaluate(() => {
  const D = window.__dart, S = D.state(), id = S.matches.find((m) => m.done && m.legs.length).winner, p = D.profile(id);
  const alt = [p.name, p.voll, S.screen, D.ui().overlay];
  p.name = 'ZZKuenstler'; p.voll = 'Vera Vollname'; D.ui().overlay = null; D.ui().bericht = null;
  let gut = true;
  for (const sc of ['tournament', 'winner', 'bericht']) { D.setScreen(sc); if (/ZZKuenstler/i.test(document.querySelector('#screen-' + sc).innerText)) gut = false; }
  const da = /Vera Vollname (180|141)/.test(document.getElementById('bericht-blatt').textContent);
  p.name = alt[0]; p.voll = alt[1]; D.setScreen('game'); D.ui().overlay = alt[3]; D.render();
  return gut && da;
}));
/* Aufraeumen fuer die naechsten Gruppen: das Probe-Ligaspiel restlos weg. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  D.ui().overlay = null;
  D.ui().turnier = false;
  S.settings.turnierModus = 0;
  S.tour = null; S.matches = []; S.current = null; S.game = null;
  S.history = S.history.filter((h) => !h.liga);
  S.profiles = S.profiles.filter((p) => !(p.gast && (p.voll || '').indexOf('Probe ') === 0));
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
});

/* ---------- Liga: nur Ergebnisse eintragen (der Gegner zaehlt) ---------- */

});

await gruppe('Ligaspiel "nur Ergebnisse": Leg-Stand je Einzel ohne Wuerfe', async () => {
await navTo('liga');
await ligaTipp('st01');
await ligaSpielStarten();
for (let i = 0; i < 4; i++) {
  await page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Probe');
  await page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Gegner' + (i + 1));
}
check('der Start fragt nach dem Mitschreiben', await visible('[data-action="liga-mitschreiben"][data-value="1"]'));
await page.locator('[data-action="liga-mitschreiben"][data-value="1"]').click();
await page.locator('[data-action="liga-los"]').click();
check('das Ligaspiel steht', await visible('#screen-tournament'));
check('der Modus steht im Ligaspiel', await page.evaluate(() => window.__dart.state().tour.liga.nurErgebnis === true));
check('jedes Einzel traegt den Knopf Eintragen', (await page.locator('#ligaspiel .la-einzel [data-action="liga-ergebnis"]').count()) === 16);
check('Mitschreiben in der App bleibt moeglich (Tipp auf die Namen)', (await page.locator('#ligaspiel .la-namen[data-action="liga-kampflos"]').count()) === 16);
await page.locator('#ligaspiel .la-namen[data-action="liga-kampflos"]').first().click({ position: { x: 30, y: 12 } });
check('... dort steht "In der App mitschreiben"', await visible('#overlay-card [data-action="open-match"]'));
await page.locator('#overlay-card [data-action="ov-cancel"]').click();
await page.locator('#ligaspiel .la-einzel [data-action="liga-ergebnis"]').first().click();
check('die Kacheln zeigen alle Bo3-Staende', (await page.locator('.la-varianten .la-variante').count()) === 4);
await page.locator('[data-action="la-erg-speichern"]').click();
check('ohne gewaehlten Stand speichert nichts', (await text('#overlay-card')).includes('Leg-Stand antippen') &&
  await page.evaluate(() => !window.__dart.state().matches[0].done));
await page.locator('.la-varianten .la-variante[data-h="2"][data-g="1"]').click();
check('der Tipp waehlt nur aus', await page.evaluate(() => !window.__dart.state().matches[0].done) && await visible('.la-varianten .la-variante.an[data-h="2"][data-g="1"]'));
/* Highlights fuer den Bericht: Pruefung und Uebernahme. */
const ergIds = await page.evaluate(() => window.__dart.state().matches[0].p);
await page.locator(`[data-action="la-hl-180"][data-pid="${ergIds[0]}"][data-d="1"]`).click();
await page.locator(`[data-role="la-hl"][data-pid="${ergIds[1]}"][data-feld="hf"]`).fill('121');
await page.locator(`[data-role="la-hl"][data-pid="${ergIds[0]}"][data-feld="sl"]`).fill('25');
await page.locator('[data-action="la-erg-speichern"]').click();
check('ein Shortleg ueber 21 Darts lehnt der Dialog ab', (await text('#overlay-card')).includes('9 bis 21 Darts') &&
  await page.evaluate(() => !window.__dart.state().matches[0].done));
await page.locator(`[data-role="la-hl"][data-pid="${ergIds[0]}"][data-feld="sl"]`).fill('18');
await page.locator('[data-action="la-erg-speichern"]').click();
check('der Gast hat ein Leg gewonnen: sein Finish ist erlaubt, alles gespeichert', await page.evaluate((ids) => {
  const m = window.__dart.state().matches[0];
  return m.done && m.hlHand && m.hlHand[ids[0]].s180 === 1 && m.hlHand[ids[0]].sl[0] === 18 && m.hlHand[ids[1]].hf[0] === 121;
}, ergIds));
check('das Einzel ist mit 2:1 fertig', (await text('#ligaspiel .la-einzel.fertig .la-erg')).trim() === '2 : 1');
check('drei Legs ohne einen Wurf, Sieger ist der Heimspieler', await page.evaluate(() => {
  const m = window.__dart.state().matches[0];
  return m.done && m.ergebnis === true && m.winner === m.p[0] && m.legs.length === 3 &&
    m.legs.every((l) => l.visits.length === 0) && m.legs.filter((l) => l.winner === m.p[0]).length === 2;
}));
check('in der Statistik gibt es dafuer keinen Average', await page.evaluate(() => {
  const D = window.__dart, m = D.state().matches[0], st = D.stats()[m.p[0]];
  return st.darts === 0 && !st.avg;
}));
check('die Highlights stehen in der Uebersicht (von Hand)', (await text('#ligaspiel .la-hl')).includes('121') && (await text('#ligaspiel .la-hl')).includes('18 D'));
check('aber nicht in der Statistik', await page.evaluate((ids) => window.__dart.stats()[ids[0]].s180 === 0, ergIds));
/* Kritik 28.11.: der Dialog verspricht sie fuer den Spielbericht - also
   stehen sie auch auf dem Bogen (und damit in Karten und PDF). */
check('die von Hand eingetragenen Highlights stehen im Spielbericht', await page.evaluate(() => {
  const D = window.__dart, vor = D.state().screen;
  D.ui().bericht = null; D.setScreen('bericht');
  const t = document.getElementById('bericht-blatt').textContent;
  D.setScreen(vor);
  return /121 Finish/.test(t) && /18-Darter/.test(t) && /180/.test(t);
}));
/* Entwurf "Ligaspiel 11": unter dem Stand nur "1 von 16 Einzel · Legs 2 : 1". */
check('der Stand zaehlt das Einzel: 1:0, Legs 2 : 1', await page.evaluate(() => [...document.querySelectorAll('#la-stand .lg-zahl')].map((e) => e.textContent.trim()).join(':') === '1:0') &&
  (await text('#la-stand')).indexOf('1 von 16 Einzel · Legs 2 : 1') >= 0, await text('#la-stand'));
await page.locator('#ligaspiel .la-einzel.fertig [data-action="liga-ergebnis"]').click();
check('"aendern" oeffnet die Kacheln mit dem Stand als gewaehlt', await visible('.la-varianten .la-variante.an[data-h="2"][data-g="1"]'));
await page.locator('[data-action="liga-ergebnis-zurueck"]').click();
check('zurueckgenommen: das Einzel ist wieder offen, ohne seine Highlights', await page.evaluate(() => {
  const m = window.__dart.state().matches[0];
  return !m.done && !m.ergebnis && m.legs.length === 0 && m.winner === null && !m.hlHand;
}));
/* Im normalen Ligaspiel fuehrt der w.o.-Dialog ebenfalls zum Ergebnis. */
await page.evaluate(() => { window.__dart.state().tour.liga.nurErgebnis = false; window.__dart.save(); });
await page.reload();
await page.locator('#ligaspiel .la-namen[data-action="liga-kampflos"]').first().click({ position: { x: 30, y: 12 } });
check('der w.o.-Dialog bietet "nur das Ergebnis eintragen"', await visible('.overlay-card [data-action="liga-ergebnis"]'));
await page.locator('.overlay-card [data-action="liga-ergebnis"]').click();
await page.locator('.la-varianten .la-variante[data-h="0"][data-g="2"]').click();
await page.locator('[data-action="la-erg-speichern"]').click();
check('0:2 fuer den Gast eingetragen', (await text('#ligaspiel .la-einzel.fertig .la-erg')).trim() === '0 : 2');

/* Aufraeumen: Probe-Ligaspiel weg. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  D.ui().overlay = null;
  S.tour = null; S.matches = []; S.current = null; S.game = null;
  S.history = S.history.filter((h) => !h.liga);
  S.profiles = S.profiles.filter((p) => !(p.gast && (p.voll || '').indexOf('Probe ') === 0));
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
});

/* ---------- Liga: Spieltag vom Bogen der Ligaleitung uebernehmen ---------- */

});

await gruppe('Liga: 2. Spieltag vom Bogen uebernehmen (16 Einzel, 10:6)', async () => {
/* Sechs Blink-Konten fuer die sechs Bogen-Namen - zwei kommen dazu. */
await page.evaluate(() => {
  const S = window.__dart.state();
  S.profiles.push({ id: 'p_alfred', name: 'Alfred', voll: 'Alfred Buchner', avatar: null, hue: 40, created: Date.now() });
  S.profiles.push({ id: 'p_michael', name: 'Michi', voll: 'Michael Schmeiß', avatar: null, hue: 80, created: Date.now() });
  window.__dart.save();
});
await navTo('liga');
await ligaTipp('st02');
check('die Karte des 2. Spieltags bietet "Spielbericht uebernehmen"', await visible('#liga-karte [data-action="liga-nachtrag"]'));
check('die Karte sagt, dass das Ergebnis noch nicht im Archiv ist', /Blink 180 10:6 · noch nicht im Archiv/.test(await text('#liga-karte .lk-status')));
check('die Karte erklaert, was das Uebernehmen bringt', /Siege und Legs in der Liga-Statistik/.test(await text('#liga-karte .lk-hinweis')));
await page.locator('#liga-karte [data-action="liga-nachtrag"]').click();
check('sechs Bogen-Namen unserer Seite stehen zur Zuordnung', (await page.locator('[data-role="nachtrag-wer"]').count()) === 6);
ntBox = await page.locator('[data-role="nachtrag-wer"]').first().boundingBox();
check('das Auswahlfeld ist breit genug, um den Namen zu zeigen (nicht 22 px)', !!ntBox && ntBox.width >= 160);
check('der Dialog ist ein Vollbild (am Handy nichts abgeschnitten)', await page.evaluate(() => document.getElementById('overlay').classList.contains('vollbild')));
check('ganzer Name und eindeutiger Vorname sind vorgeschlagen', await page.evaluate(() => {
  const z = window.__dart.ui().overlay.draft.zuordnung;
  const lenas = window.__dart.activeProfiles().find((p) => p.name === 'Lenas');
  return z['Lenas Becker'] === lenas.id && z['Alfred Buchner'] === 'p_alfred' && z['Michael Schmeiß'] === 'p_michael' && z['Dominik Uhl'] === '';
}));
await page.locator('[data-action="liga-nachtrag-los"]').click();
check('ohne vollstaendige Zuordnung geht es nicht weiter', await visible('.overlay-card .edit-error'));
check('die Meldung nennt die offenen Namen und steht ueber dem Knopf', /Noch ohne Spieler: Dominik Uhl, Tobias Thomas, Dominik Beuscher/.test(await text('.overlay-card .nt-fehler')));
check('die offenen Zeilen sind markiert', (await page.locator('[data-role="nachtrag-wer"].fehlt').count()) === 3);
kaderIds = await page.evaluate(() => Object.fromEntries(window.__dart.activeProfiles().map((p) => [p.name, p.id])));
await page.selectOption('[data-role="nachtrag-wer"][data-name="Dominik Uhl"]', kaderIds.Domi);
await page.selectOption('[data-role="nachtrag-wer"][data-name="Tobias Thomas"]', kaderIds.Tobi);
/* Fuer den Sechsten gibt es kein Konto: ueber den letzten Eintrag als Gast anlegen. */
await page.selectOption('[data-role="nachtrag-wer"][data-name="Dominik Beuscher"]', '__neu');
neuerGast = await page.evaluate(() => {
  const p = window.__dart.state().profiles.find((x) => x.voll === 'Dominik Beuscher');
  return p ? { gast: !!p.gast, dauer: !!p.dauer, zu: window.__dart.ui().overlay.draft.zuordnung['Dominik Beuscher'] === p.id } : null;
});
check('"neu als Gast anlegen" legt einen dauerhaften Gast an und ordnet ihn zu', !!neuerGast && neuerGast.gast && neuerGast.dauer && neuerGast.zu);
check('die Markierung der offenen Zeilen ist nach der Wahl weg', (await page.locator('[data-role="nachtrag-wer"].fehlt').count()) === 0);
await page.locator('[data-action="liga-nachtrag-los"]').click();
check('Hinweis: Spieltag uebernommen', (await textKlein('.overlay-card')).indexOf('spieltag übernommen') >= 0);
await page.locator('[data-action="ov-hinweis-zu"]').click();
nachtrag = await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const h = S.history.find((x) => x.liga && x.liga.terminId === 'st02');
  if (!h) return null;
  const sieger = h.matches.filter((m) => h.liga.wir.indexOf(m.winner) >= 0).length;
  const legsWir = h.matches.reduce((n, m) => n + m.legs.filter((l) => h.liga.wir.indexOf(l.winner) >= 0).length, 0);
  const legsSie = h.matches.reduce((n, m) => n + m.legs.filter((l) => h.liga.wir.indexOf(l.winner) < 0).length, 0);
  const g5 = D.profile(h.liga.gastSpieler[4]), g6 = D.profile(h.liga.gastSpieler[5]);
  return { einzel: h.matches.length, fertig: h.matches.every((m) => m.done && m.ergebnis), sieger, legsWir, legsSie,
    zu: !!h.liga.abgeschlossen, heim: h.liga.heim, gaeste: h.liga.sie.length, g5: g5 && (g5.voll || g5.name), g6: g6 && (g6.voll || g6.name),
    ohneWurf: h.matches.every((m) => m.legs.every((l) => l.visits.length === 0)) };
});
check('das Ligaspiel liegt abgeschlossen im Archiv', !!nachtrag && nachtrag.zu && nachtrag.einzel === 16 && nachtrag.fertig && nachtrag.ohneWurf);
check('10:6 Einzel und 22:13 Legs fuer uns, auswaerts', !!nachtrag && nachtrag.sieger === 10 && nachtrag.legsWir === 22 && nachtrag.legsSie === 13 && nachtrag.heim === false, JSON.stringify(nachtrag));
check('die vier Germeringer sind Gaeste', !!nachtrag && nachtrag.gaeste === 4);
check('Bogen-Nummern wie auf Papier: G5 Beuscher, G6 Schmeiss', !!nachtrag && nachtrag.g5 === 'Dominik Beuscher' && nachtrag.g6 === 'Michael Schmeiß');
check('die Karte zeigt den Spieltag als abgeschlossen mit 10:6', (await textKlein('#liga-karte')).indexOf('abgeschlossen') >= 0 && (await text('#liga-karte')).indexOf('10:6') >= 0);
check('ein zweites Uebernehmen gibt es nicht mehr', (await page.locator('#liga-karte [data-action="liga-nachtrag"]').count()) === 0);
/* Der Nachtrag hat keine Wuerfe - die Highlights der Ligaleitung aus dem
   Spielbericht (hier: Gerd Stegerer, Shortleg 20) stehen trotzdem in der
   Liga-Rangliste, zugeordnet ueber die Reihenfolge der 16 Einzel. */
{
  await ligaStatistik();
  await page.evaluate(() => { const D = window.__dart; D.ui().lstAnsicht = 'mannschaft'; D.render(); });
  await page.locator('#liga-statistik [data-action="lst-auf"][data-wert="team"]').click();
  await page.locator('#liga-statistik [data-action="lst-team"][data-wert="Dart Artists Germering II"]').click();
  const hl = await page.evaluate(() => document.getElementById('lst-highlights').innerText.replace(/\s+/g, ' '));
  check('Liga › Statistik › Germering: die Highlights nennen das gemeldete Shortleg von Gerd Stegerer (20 Darts)', /bestes: 20 Darts, Gerd Stegerer/.test(hl), hl.slice(0, 200));
  /* Dasselbe Shortleg in seiner Einzelstatistik bei den Personal Bests. */
  await page.evaluate(() => window.__dart.action('lst-spieler', { getAttribute: () => 'Dart Artists Germering II|Gerd Stegerer' }));
  const pb = await page.evaluate(() => ((document.getElementById('lst-bests') || {}).innerText || '').replace(/\s+/g, ' '));
  check('Einzelstatistik Gerd Stegerer: Personal Bests mit dem gemeldeten Shortleg (20 Darts)', /BESTES LEG .*20 Darts/.test(pb), pb.slice(0, 200));
  /* Zurueck in den Spielplan - fuer den Bericht den 2. Spieltag erneut waehlen. */
  await page.evaluate(() => { const D = window.__dart; D.ui().ligaTeam = 'wir'; D.ui().lstAnsicht = 'mannschaft'; D.ui().lstSpieler = null; D.ui().ligaTab = 'plan'; D.ui().ligaWahl = 'st02'; D.ui().ligaZu = false; D.render(); });
}
await page.locator('#liga-karte [data-action="liga-bericht"]').click();
check('der Spielbericht oeffnet', await visible('#screen-bericht'));
check('im Bericht steht das Einzel H2 – G6 (Schmeiss eingewechselt)', (await text('#screen-bericht')).replace(/\s+/g, ' ').indexOf('H2 – G6') >= 0);
/* Zurueck vom Bericht (dort gibt es keine Navigation) in die Liga. */
await page.evaluate(() => window.__dart.setScreen('liga'));
check('die Siege aus dem Nachtrag haengen an den Konten', await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const lenas = D.activeProfiles().find((p) => p.name === 'Lenas');
  const h = S.history.find((x) => x.liga && x.liga.terminId === 'st02');
  return h.matches.filter((m) => m.winner === lenas.id).length === 3;
}));

/* Aufraeumen: Nachtrag, Gaeste und die zwei Zusatzkonten weg. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  D.ui().overlay = null; D.ui().ligaWahl = null;
  S.history = S.history.filter((h) => !h.liga);
  S.profiles = S.profiles.filter((p) => !(p.gast && ['Melanie Ziemann', 'Julian Frank', 'Carl Friedrich Frank', 'Gerd Stegerer', 'Dominik Beuscher'].indexOf(p.voll || '') >= 0) &&
    p.id !== 'p_alfred' && p.id !== 'p_michael');
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
});

/* ---------- Round the World: Spielart Einfach ---------- */

});

await gruppe('Round the World: Einfach zählt nur die Zahl', async () => {
rtwAufbau = async (boost, spieler, reihe = 1) => {
  await page.evaluate((n) => {
    const D = window.__dart, S = D.state();
    S.game = null;
    S.lineup = D.activeProfiles().slice(0, n).map((p) => p.id);
    D.setScreen('setup');
  }, spieler);
  await page.locator('[data-action="set-mode"][data-value="rtw"]').click();
  await page.locator('#settings-rtw [data-setting="rtwBoost"] button[data-value="' + boost + '"]').click();
  await page.locator('#settings-rtw [data-setting="rtwReihe"] button[data-value="' + reihe + '"]').click();
  await page.locator('[data-action="start-game"]').click();
  if (spieler > 1) await page.locator('#bulloff-buttons button').first().click();
};
await rtwAufbau(0, 2);
eZiel = async () => {
  const [id] = await page.evaluate(() => window.__dart.game().players);
  return (await page.evaluate(() => window.__dart.rtwState())).target[id];
};
check('Einfach steht in der Kopfzeile', (await textKlein('#rtw-sub')).includes('einfach'),
  await text('#rtw-sub'));
check('kein Doppel zur Wahl', (await page.locator('#rtw-pad [data-mult="2"]').count()) === 0);
check('kein Triple zur Wahl', (await page.locator('#rtw-pad [data-mult="3"]').count()) === 0);
check('nur eine Treffer-Taste', (await page.locator("#rtw-pad .rtw-treffer .rtw-key").count()) === 1);
/* Wenn es nur eine Antwort gibt, nimmt sie die ganze Breite – sonst stuende
   sie in der Spalte, die im Boost fuer die Zahl neben D und T reserviert ist. */
check('und die nimmt die volle Breite', await page.evaluate(() => {
  const block = document.querySelector('#rtw-pad .rtw-treffer');
  const taste = block.querySelector('.rtw-key');
  return Math.abs(block.getBoundingClientRect().width - taste.getBoundingClientRect().width) < 1;
}));
await rDart('S1');
check('ein Treffer rückt genau ein Feld weiter', (await eZiel()) === 2, String(await eZiel()));
/* Der entscheidende Unterschied: derselbe Wurf, der im Boost zwei Felder
   überspringen würde, zählt hier auch nur eins. Getippt wird er über die
   einzige Taste – ein Triple gibt es in dieser Spielart gar nicht. */
await page.evaluate(() => window.__dart.rtwDart(3, 2));
check('auch ein Triple rückt nur ein Feld weiter', (await eZiel()) === 3, String(await eZiel()));
check('die Spielart steht am Spiel, nicht in den Einstellungen',
  await page.evaluate(() => window.__dart.game().boost === false));

/* ---------- Round the World: Stechen bei Gleichstand ---------- */

});

await gruppe('Round the World: Nearest to the Bull bei Gleichstand', async () => {
await rtwAufbau(1, 2);
rtwIds = await page.evaluate(() => window.__dart.game().players);
/* Beide werfen dieselbe Folge: 1-4-7-10-13-16-19-Bull in acht Darts. Damit
   sind sie gleichauf, und der frühere Treffer darf nicht entscheiden.
   Geworfen wird abwechselnd – nach drei Darts ist der Nächste dran. */
aufnahme = async (...wuerfe) => { for (const w of wuerfe) await rDart(w); };
await aufnahme('T1', 'T4', 'T7');        // Spieler 1 auf 10
await aufnahme('T1', 'T4', 'T7');        // Spieler 2 auf 10
await aufnahme('T10', 'T13', 'T16');     // Spieler 1 auf 19
await aufnahme('T10', 'T13', 'T16');     // Spieler 2 auf 19
await aufnahme('T19', 'S25');            // Spieler 1 fertig, 8 Darts
await aufnahme('T19', 'S25');            // Spieler 2 zieht gleich, 8 Darts
rtwSt = () => page.evaluate(() => window.__dart.rtwState());
check('beide sind mit acht Darts fertig', await page.evaluate((ids) => {
  const s = window.__dart.rtwState();
  return ids.every((id) => s.finished[id] && s.finished[id].darts === 8);
}, rtwIds), JSON.stringify((await rtwSt()).finished));
check('kein Sieger ohne Stechen', (await rtwSt()).winner === null);
check('das Spiel läuft noch', await page.evaluate(() => !window.__dart.game().done));
check('Stechen wird angeboten', await visible('#rtw-pad .rtw-stechen'));
check('beide stehen zur Wahl', (await page.locator('[data-action="rtw-stechen"]').count()) === 2);
check('die Kopfzeile sagt es auch', (await textKlein('#rtw-turn')).includes('stechen'));
check('geworfen wird nicht mehr', (await page.locator('#rtw-pad [data-num]').count()) === 0);
/* Der Zweite gewinnt – vorher hätte immer der frühere Treffer gewonnen,
   also der Erste. Genau das soll das Stechen aushebeln. */
await page.locator('[data-action="rtw-stechen"][data-id="' + rtwIds[1] + '"]').click();
check('der Angetippte gewinnt',
  await page.evaluate((id) => window.__dart.game().winner === id, rtwIds[1]));
check('und nicht der frühere Treffer',
  await page.evaluate((id) => window.__dart.game().winner !== id, rtwIds[0]));
check('Spiel ist beendet', await page.evaluate(() => window.__dart.game().done));
await page.locator('#overlay-card [data-action="open-summary"]').click();
await page.locator('#summary-actions [data-action="finish-game"]').click();
stCar = await carr();
check('der Stechen-Sieg zählt in der Karriere',
  Object.values(stCar).find((s) => s.id === rtwIds[1]).rtwWins >= 1);
check('die Spielart liegt im Archiv',
  await page.evaluate(() => window.__dart.state().history[0].boost === true));

/* ---------- Die 180er-Feier ---------- */

});

await gruppe('Finish-Weg antippen, graue Schnellwahl, Finisher-Bust (Julius 21.11.)', async () => {
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.lineup = D.activeProfiles().slice(0, 1).map((p) => p.id); S.settings.feiern = 0; D.setScreen('setup'); });
await page.locator('[data-action="set-mode"][data-value="quick"]').click();
await page.locator('[data-action="start-game"]').click();
const punkte = (v) => page.evaluate((v) => { const U = window.__dart.ui(); U.input = String(v); window.__dart.submitTotal(); }, v);
await page.evaluate(() => { window.__dart.ui().modeOverride = 'total'; window.__dart.render(); });
check('über 170: sechs Schnellwerte, kein Bust', (await page.locator('#lz-spiel .lz-schnell button[data-quick]').count()) === 6 && (await page.locator('#lz-spiel .lz-schnell [data-action="bust-visit"]').count()) === 0);
await punkte(140); await punkte(140); await punkte(130);   // Rest 91
await page.evaluate(() => { window.__dart.ui().modeOverride = 'total'; window.__dart.render(); });
check('Punkte-Feld steht', await padIst('total'));
check('Rest 91: 85 macht Bust Platz, 26 bis 81 bleiben', (await page.locator('#lz-spiel .lz-schnell button[data-quick]').count()) === 5 && (await page.locator('#lz-spiel .lz-schnell [data-action="bust-visit"]').count()) === 1);
await page.locator('#lz-spiel .lz-schnell [data-action="bust-visit"]').click();
check('Bust aus der Schnellwahl: Rest bleibt 91, Bust gebucht', await page.evaluate(() => { const g = window.__dart.game(); const l = g.legs[g.legs.length - 1]; const v = l.visits[l.visits.length - 1]; return v.b === true && 501 - l.visits.reduce((a, x) => a + x.s, 0) === 91; }));
await page.evaluate(() => { const g = window.__dart.game(); g.legs[g.legs.length - 1].visits.pop(); window.__dart.ui().modeOverride = 'total'; window.__dart.save(); window.__dart.render(); });
await punkte(41);   // Rest 50
check('Rest 50', await page.evaluate(() => { const g = window.__dart.game(); const l = g.legs[g.legs.length - 1]; return 501 - l.visits.reduce((a, v) => a + v.s, 0) === 50; }));
/* Im Finish-Bereich schaltet "Einzel-Darts ab Rest" um - fuer die Punkte-Schnellwahl zurueck auf Punkte. */
await page.evaluate(() => { window.__dart.ui().modeOverride = 'total'; window.__dart.render(); });
check('Finish-Bereich: 60, 81, 85 machen Bust Platz (Julius 21.11.)', (await page.locator('#lz-spiel .lz-schnell button[data-quick]').count()) === 3 &&
  (await page.locator('#lz-spiel .lz-schnell [data-action="bust-visit"]').count()) === 1 && (await page.locator('#lz-spiel .lz-schnell button:disabled').count()) === 0);
check('Finish-Weg ist ein Knopf', (await page.locator('#lz-spiel [data-action="finish-weg"]').count()) === 1);
const weg = await page.locator('#lz-spiel [data-action="finish-weg"]').getAttribute('data-weg');
await page.locator('#lz-spiel [data-action="finish-weg"]').click();
check('ein Tipp bucht das Finish mit genau diesen Darts', await page.evaluate((weg) => {
  const g = window.__dart.game(); const v = g.legs[0].visits[g.legs[0].visits.length - 1];
  return v.c === true && v.s === 50 && v.d === weg.split(',').length && Array.isArray(v.k) && v.k.length === v.d;
}, weg), weg);
check('keine Rückfrage nach Darts oder Doppel', await page.evaluate(() => { const o = window.__dart.ui().overlay; return !o || (o.type !== 'checkout-darts' && o.type !== 'checkout-doppel'); }));
await page.evaluate(() => { const D = window.__dart, S = D.state(); D.ui().overlay = null; D.ui().modeOverride = null; S.game = null; D.setScreen('setup'); });

/* Finisher: Bust wie im X01 statt "Bull ×2". */
await page.locator('[data-action="set-mode"][data-value="finisher"]').click();
await page.locator('[data-action="start-game"]').click();
await page.evaluate(() => { const g = window.__dart.game(); g.rounds[g.rounds.length - 1].zahl = 101; window.__dart.save(); window.__dart.render(); });
check('Finisher hat Bust', (await page.locator('#fin-pad [data-action="fin-bust"]').count()) === 1);
check('kein "Bull ×2" mehr', !(await text('#fin-pad')).includes('×2'));
await page.evaluate(() => window.__dart.finisherDart(3, 20));
await page.locator('#fin-pad [data-action="fin-bust"]').click();
check('Bust: Rest zurück auf 101, Aufnahme um', await page.evaluate(() => {
  const s = window.__dart.finisherState(); const id = window.__dart.game().players[0];
  return s.rest[id] === 101 && s.inVisit === 0 && s.darts[id] === 3;
}), JSON.stringify(await page.evaluate(() => window.__dart.finisherState())));
await page.locator('#fin-pad [data-mult="2"]').click();
check('mit Double steht D Bull', (await text('#fin-pad .bull')).replace(/\s/g, '') === 'DBull', await text('#fin-pad .bull'));
await page.locator('#fin-pad [data-mult="2"]').click();
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.settings.feiern = 1; D.save(); D.setScreen('setup'); });
});

await gruppe('Round the World im Uhrzeigersinn, Schnelleingabe und Werte (Julius 21.11.)', async () => {
await rtwAufbau(0, 1, 0);
eZiel = async () => {
  const [id] = await page.evaluate(() => window.__dart.game().players);
  return (await page.evaluate(() => window.__dart.rtwState())).target[id];
};
check('Reihe steht am Spiel', await page.evaluate(() => window.__dart.game().reihe === 'scheibe'));
check('Kopfzeile nennt den Uhrzeigersinn', (await textKlein('#rtw-sub')).includes('uhrzeigersinn'), await text('#rtw-sub'));
check('Start auf der 1', (await eZiel()) === 1);
check('Taste sagt: dann 18', (await text('#rtw-pad')).includes('dann 18'), await text('#rtw-pad'));
check('Abschluss heisst vor dem ersten Dart Bust',
  (await text('#rtw-pad [data-action="end-rtw-visit"]')).startsWith('Bust'));
check('Werte-Karte mit 21 Stationen', (await page.locator('#rtw-board .rtw-weg span').count()) === 21);
check('Weg beginnt 1, 18, 4, 13', (await page.locator('#rtw-board .rtw-weg span').allInnerTexts()).slice(0, 4).join(',') === '1,18,4,13');
await rDart('S1');
check('nach der 1 kommt die 18', (await eZiel()) === 18, String(await eZiel()));
check('nach einem Dart heisst der Abschluss Weiter',
  (await text('#rtw-pad [data-action="end-rtw-visit"]')).startsWith('Weiter'));
check('Schnelleingabe bietet nur noch 1 und 2', (await page.locator('#rtw-pad [data-action="rtw-treffer"]').count()) === 2);
await page.locator('#rtw-pad [data-action="rtw-treffer"][data-n="2"]').click();
check('zwei Treffer: 18 und 4, jetzt die 13', (await eZiel()) === 13, String(await eZiel()));
check('die Aufnahme ist um', await page.evaluate(() => window.__dart.rtwState().inVisit === 0));
await page.locator('#rtw-pad [data-action="rtw-treffer"][data-n="1"]').click();
check('ein Treffer, Rest daneben: 3 Darts gebucht', await page.evaluate(() => window.__dart.game().throws.length === 6));
check('jetzt die 6', (await eZiel()) === 6, String(await eZiel()));
check('Treffer je Runde: 4 Treffer in 6 Darts = 2,00',
  (await text('#rtw-board .rtw-kz .kz:first-child .w')) === '2,00', await text('#rtw-board .rtw-kz'));
await page.locator('#rtw-pad [data-action="end-rtw-visit"]').click();
check('Bust bucht drei Fehlwürfe', await page.evaluate(() => window.__dart.game().throws.length === 9));
await page.locator('[data-action="undo-game"]').first().click();
check('Zurück nimmt genau einen Dart', await page.evaluate(() => window.__dart.game().throws.length === 8));
/* Bis Bull durchspielen: Bull bekommt keine Schnelleingabe. */
await page.evaluate(() => { for (let i = 0; i < 30; i++) { const s = window.__dart.rtwState(); const id = window.__dart.game().players[0]; if (s.target[id] === 25) break; window.__dart.rtwDart(1, s.target[id]); } });
check('auf Bull keine Schnelleingabe', (await page.locator('#rtw-pad [data-action="rtw-treffer"]').count()) === 0);
await rDart('S25');
check('allein durch', await page.evaluate(() => window.__dart.game().done));
await page.locator('#overlay-card [data-action="open-summary"]').click();
await page.locator('#summary-actions [data-action="finish-game"]').click();
check('Reihe liegt im Archiv', await page.evaluate(() => window.__dart.state().history[0].reihe === 'scheibe'));
/* Zweiter Durchgang: Bestwert und Schnitt kommen aus dem ersten. */
await rtwAufbau(0, 1, 0);
check('Bestwert aus dem ersten Durchgang', /^\d+$/.test(await text('#rtw-board .rtw-kz .kz:last-child .w')), await text('#rtw-board .rtw-kz'));
check('Schnitt aus dem ersten Durchgang', (await text('#rtw-board .rtw-kz .kz:first-child .v')).startsWith('Ø'));
await rDart('S1');
check('Abstand zum Bestwert wird genannt', /voraus|zurück|gleichauf/.test(await text('#rtw-board .rtw-kz .kz:last-child .v')), await text('#rtw-board .rtw-kz .kz:last-child .v'));
/* Altbestand ohne Reihe rechnet weiter 1 bis 20. */
check('alte Spiele ohne Reihe laufen 1 bis 20', await page.evaluate(() => {
  const D = window.__dart, g = D.game(), r = g.reihe; delete g.reihe;
  const z = D.rtwState().target[g.players[0]]; g.reihe = r; return z === 2;
}));
await page.evaluate(() => { const D = window.__dart; D.state().game = null; D.setScreen('setup'); });
});

/* Wurf-Effekte (Julius 27.12.): welche Zahl was ausloest, On Fire ab 6 Darts
   mit Leg-Schnitt ueber 80, Bust-Stempel nur im Zahlenfeld. */
await gruppe('Wurf-Effekte: Zahlen, On Fire, Bust-Stempel, hohes Finish', async () => {
const kiste = () => page.evaluate(() => document.getElementById('feier').className);
const los = async (n) => {
  await page.evaluate((anz) => {
    const D = window.__dart, S = D.state();
    window.Effekte.aus();
    S.game = null; S.mode = 'quick'; S.settings.start = 501; S.settings.quickLegs = 2; S.settings.feiern = 1;
    S.lineup = D.activeProfiles().slice(0, anz).map((p) => p.id);
    D.setScreen('setup');
  }, n || 2);
  await page.locator('[data-action="start-game"]').click();
  if (await page.locator('#bulloff-buttons button').count()) await page.locator('#bulloff-buttons button').first().click();
  await modus('total');
};
check('jede Zahl hat ihren Effekt, der Alltag keinen', await page.evaluate(() => {
  const w = window.Effekte.welche, soll = { 3: 3, 26: 26, 60: 60, 67: 67, 69: 69, 110: 110, 111: 111, 112: 112, 120: 120, 140: 140, 180: 180,
    0: 0, 1: 0, 42: 0, 45: 0, 100: 0, 121: 0, 139: 0 };
  return Object.keys(soll).every((z) => (w(+z, false) || 0) === soll[z]);
}));
check('171 und eine geworfene 170 jubeln nur, die 170 als Finish ist Big Fish; mit 3 oder 26 ausgemacht bleibt es still',
  await page.evaluate(() => { const w = window.Effekte.welche; return w(170, false) === 140 && w(171, false) === 140 && w(170, true) === 170 && !w(26, true) && !w(3, true); }));
await los();
/* Shanghai: getippt zaehlt jede 120, mit bekannten Darts nur S20 + D20 + T20. */
await typeScore(120);
check('getippte 120: Shanghai', (await kiste()).includes('e120'), await kiste());
await page.evaluate(() => window.Effekte.aus());
await modus('darts');
await dart('T20'); await dart('T20'); await page.evaluate(() => window.__dart.spielDart(1, 0, null));
check('T20 T20 daneben ist auch 120, aber kein Shanghai', !(await kiste()).includes('an'), await kiste());
await dart('D20'); await dart('S20'); await dart('T20');
check('D20 S20 T20 in einer Aufnahme schon', (await kiste()).includes('e120'), await kiste());
await page.evaluate(() => window.__dart.action('undo', null));
check('Zuruecknehmen beendet den Effekt', !(await kiste()).includes('an'));
/* Stockt das Bild, endet der Effekt trotzdem nach der Uhr: sonst schluckte er
   unsichtbar den naechsten Tipp. */
check('ein Effekt endet auch, wenn der Browser keine Bilder mehr zeichnet', await page.evaluate(async () => {
  const echt = window.requestAnimationFrame;
  window.requestAnimationFrame = () => 0;
  window.Effekte.zeige(26, false);
  await new Promise((r) => setTimeout(r, 3500));
  window.requestAnimationFrame = echt;
  return !window.Effekte.laeuft();
}));

/* Die 180 ruft der Effekt, der Score-Ansager schweigt - auch von Hand gebucht. */
await los();
check('getippte 180 mit Autodarts: der Ansager schweigt, eine 100 sagt er an', await page.evaluate(() => {
  if (!window.DartAnsager) return true;   // im Einzeldatei-Buendel gibt es keinen Ansager
  const D = window.__dart, A = window.DartAnsager, ad = window.DartAutodarts, S = D.state(), gesagt = [], echt = { sage: A.sage, an: ad && ad.an, ton: S.settings.ton };
  if (!ad) window.DartAutodarts = {};
  window.DartAutodarts.an = () => true; S.settings.ton = 1; A.sage = (w) => gesagt.push(w);
  D.ui().input = '180'; D.submitTotal(); D.ui().input = '100'; D.submitTotal();
  A.sage = echt.sage; S.settings.ton = echt.ton; if (ad) ad.an = echt.an; else delete window.DartAutodarts;
  return !gesagt.includes('180') && gesagt.includes('100') ? true : (console.log(JSON.stringify(gesagt)), false);
}));
/* Bust-Stempel */
await los();
await typeScore(0);
check('0 im Zahlenfeld: der Stempel sitzt auf der Karte des Werfers', await page.evaluate(() => {
  const k = document.querySelectorAll('#lz-spiel .lz-karte');
  return !!k[0].querySelector('.stempel') && !k[1].querySelector('.stempel') && document.querySelectorAll('.stempel').length === 1;
}));
await page.locator('#lz-spiel .lz-tasten button[data-key="4"]').click();
check('er bleibt beim Weitertippen stehen, ein einziger', (await page.locator('.stempel').count()) === 1);
check('und verschwindet von selbst', await page.waitForFunction(() => !document.querySelector('.stempel'), null, { timeout: 3000 }).then(() => true, () => false));
await page.evaluate(() => { window.__dart.ui().input = ''; window.__dart.render(); });
await modus('turnier');
await page.keyboard.type('0'); await page.keyboard.press('Enter');
check('in der Tastatur-Ansicht gibt es keinen Stempel', await page.evaluate(() => {
  const D = window.__dart, l = D.activeLeg(D.currentMatch());
  return l.visits.length === 2 && !document.querySelector('.stempel');
}));
await modus('total');

/* On Fire. Ohne WebGL (Testbrowser je nach Rechner) setzt feuer.js die
   Klasse sofort, mit WebGL nach dem grossen Effekt - beides hier in Ordnung. */
const brennt = () => page.evaluate(() => { const k = document.querySelector('#lz-spiel .lz-karte'); return !!k && k.classList.contains('brennt'); });
const brenntBald = () => page.waitForFunction(() => { const k = document.querySelector('#lz-spiel .lz-karte'); return !!k && k.classList.contains('brennt'); }, null, { timeout: 5000 }).then(() => true, () => false);
await los();
await typeScore(100); await typeScore(20);
await page.waitForTimeout(300);
check('Schnitt 100 nach 3 Darts: es brennt noch nicht', !(await brennt()));
await typeScore(40); await typeScore(20);
check('ab 6 Darts mit Schnitt 70 brennt die Karte', await brenntBald());
check('die des Gegners nicht', await page.evaluate(() => !document.querySelectorAll('#lz-spiel .lz-karte')[1].classList.contains('brennt')));
await page.evaluate(() => { window.__dart.action('undo', null); window.__dart.action('undo', null); });
check('mit der zurueckgenommenen Aufnahme geht das Feuer aus', !(await brennt()));
await page.evaluate(() => { const S = window.__dart.state(); S.settings.feiern = 0; });
await typeScore(85); await typeScore(20);
await page.waitForTimeout(300);
check('Feiern ausgeschaltet: kein Feuer, auch mit 6 Darts und Schnitt ueber 70', !(await brennt()));

/* Hohes Finish: der Effekt laeuft ueber dem Dialog, der erste Tipp beendet nur ihn. */
await los();
await typeScore(140); await typeScore(20); await typeScore(140); await typeScore(20);
await typeScore(51); await typeScore(20);                 // Rest 170
await page.evaluate(() => window.Effekte.aus());
await modus('total');
await typeScore(170); await coDarts();
check('170 ausgemacht: Big Fish, ueber dem Dialog', await page.evaluate(() => {
  const f = document.getElementById('feier');
  return f.classList.contains('e170') && f.classList.contains('davor') && parseInt(getComputedStyle(f).zIndex, 10) > 50;
}), await kiste());
const standVor = await page.evaluate(() => { const D = window.__dart; return D.state().screen + '|' + JSON.stringify(D.ui().overlay); });
await page.mouse.click(195, 420);
check('der erste Tipp beendet nur den Effekt', !(await kiste()).includes('an') &&
  (await page.evaluate(() => { const D = window.__dart; return D.state().screen + '|' + JSON.stringify(D.ui().overlay); })) === standVor);
await page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.state().game = null; D.setScreen('setup'); });
});

await gruppe('180: die Feier', async () => {
/* In den Gruppen davor faellt auch schon mal eine 180 – erst abwarten, bis
   die Buehne wieder frei ist, sonst prueft man die falsche Feier. */
await page.waitForFunction(() => !document.getElementById('feier').classList.contains('an'),
  null, { timeout: 6000 });
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  D.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="quick"]').click();
await page.locator('#settings-501 [data-setting="start"] button[data-value="501"]').click();
await page.locator('#settings-501 [data-action="eingabe"][data-value="0"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
check('vor der 180 ist es still', !(await page.evaluate(() =>
  document.getElementById('feier').classList.contains('an'))));
await typeScore(100);
check('100 ist keine Feier wert', !(await page.evaluate(() =>
  document.getElementById('feier').classList.contains('an'))));
await typeScore(180);   // der zweite Spieler
/* Der Neustart der Feier gönnt sich eine Frame-Pause (Safari-Fix) –
   deshalb kurz warten statt sofort nachzusehen. */
check('die Feier läuft', await page.waitForFunction(() => document.getElementById('feier').classList.contains('an'),
  null, { timeout: 2000 }).then(() => true, () => false));
feierText = await text('#feier');
check('die 180 steht gross da', feierText.replace(/\s/g, '') === '180', feierText);
check('das Publikum hält die 180-Schilder hoch', (await page.locator('#feier .schilder').count()) === 1);
check('der Effekt ruft die 180 selbst aus, sonst nichts', await page.evaluate(() => {
  const E = window.Effekte, ton = E.ton; E.ton = true;
  const r = E.spricht(180) && !E.spricht(140); E.ton = ton; return r;
}));
/*
 * Der wichtigste Test von allen: die Feier legt sich ueber den ganzen
 * Bildschirm, darf aber keinen einzigen Tipp schlucken. Wer sofort
 * weiterschreiben will, soll nicht fuenf Sekunden warten muessen.
 */
check('sie nimmt keine Klicks an', await page.evaluate(() => {
  const e = document.elementFromPoint(innerWidth / 2, innerHeight * 0.5);
  return !!e && !e.closest('#feier');
}));
vorWurf = await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length);
await typeScore(60);
check('und man kann waehrenddessen weiterschreiben',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length)) === vorWurf + 1);
/* Hoechstens sechs Sekunden – danach ist wieder Ruhe. */
check('nach spaetestens sechs Sekunden ist Schluss', await page.waitForFunction(() => !document.getElementById('feier').classList.contains('an'),
  null, { timeout: 6000 }).then(() => true, () => false));
check('und der Bildschirm ist wieder leer',
  (await page.evaluate(() => document.getElementById('feier').innerHTML)) === '');
check('der Wurf selbst ist ganz normal verbucht', await page.evaluate((id) => {
  const D = window.__dart, m = D.currentMatch();
  return D.activeLeg(m).visits.some((v) => v.p === id && v.s === 180);
}, await page.evaluate(() => window.__dart.currentMatch().p[1])));

/*
 * Ein Ueberwurf ist keine 180, auch wenn 180 dasteht: die Punkte zaehlen
 * nicht. Also wird auch nicht gefeiert. Spieler 2 steht nach zwei 180ern
 * auf 141 – der dritte kann gar nicht mehr aufgehen.
 */
feierAn = () => page.evaluate(() => document.getElementById('feier').classList.contains('an'));
await typeScore(60);        // Spieler 1
await typeScore(180);       // Spieler 2 auf 141, feiert nochmal
await page.waitForFunction(() => !document.getElementById('feier').classList.contains('an'),
  null, { timeout: 6000 });
await typeScore(60);        // Spieler 1 – feiert inzwischen selbst den Löwen
/* Erst die Sechzig abklingen lassen: gleich soll geprüft werden, dass der
   BUST nicht gefeiert wird – nicht die 60 von eben. */
await page.waitForFunction(() => !document.getElementById('feier').classList.contains('an'),
  null, { timeout: 6000 });
restVorBust = await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
  return D.remainingIn(leg, D.activePlayer(leg, m));
});
check('der Werfer steht unter 180, kann also nur ueberwerfen',
  restVorBust < 180, String(restVorBust));
await typeScore(180);
check('der Ueberwurf ist als Bust verbucht', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
  return leg.visits[leg.visits.length - 1].b === true;
}));
check('und wird nicht gefeiert', !(await feierAn()));

/* ---------- Farben im Einzel-Dart-Zahlenfeld ---------- */

});

await gruppe('Einzel-Darts: D und T sind blau, der Finish-Vorschlag bleibt rot', async () => {
await modus('darts');
await setMult(3);
farben = await page.evaluate(() => {
  const wurzel = getComputedStyle(document.documentElement);
  const nimm = (v) => wurzel.getPropertyValue(v).trim();
  const alsRgb = (c) => { const d = document.createElement('div');
    d.style.color = c; document.body.appendChild(d);
    const r = getComputedStyle(d).color; d.remove(); return r; };
  return {
    mx: getComputedStyle(document.querySelector('#lz-spiel .lz-ed .mx')).color,
    laser: alsRgb(nimm('--t-blau')),
    akzent: alsRgb(nimm('--accent'))
  };
});
check('das T vor der Feldzahl ist blau', farben.mx === farben.laser,
  farben.mx + ' vs ' + farben.laser);
check('und ausdruecklich nicht mehr rot', farben.mx !== farben.akzent);
await setMult(2);
check('beim Doppel steht ein D da', (await text('#lz-spiel .lz-ed')).includes('D'));
/* Der Finish-Vorschlag war nie gemeint und bleibt, wie er war. Ob gerade ein
   Finish moeglich ist, haengt am Spielstand – deshalb wird die Regel an
   einem eingesetzten Chip gemessen statt an einem zufaellig vorhandenen. */
/* Der Finish-Weg in der Karte ist neutral - kein Feld ist rot (Entwurf 10/2026). */
chipFarbe = await page.evaluate(() => {
  const zeile = document.querySelector('#lz-spiel .lz-karte.aktiv .lz-weg-zeile');
  const probe = document.createElement('span');
  probe.className = 'lz-feld';
  zeile.appendChild(probe);
  const f = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return f;
});
check('die Finish-Felder sind blau hinterlegt wie im Entwurf, nicht rot', (() => {
  const [r, g, b] = chipFarbe.match(/\d+/g).map(Number);
  return b >= r;
})(), chipFarbe);
await setMult(1);

/* ---------- Lieblingsdoppel ---------- */

});

await gruppe('Finish-Wege: die uebliche Checkout-Tabelle', async () => {
/* Erst der Rechenkern allein – so ist bei einem Fehlschlag sofort klar, ob
   die Regel falsch ist oder nur die Anzeige. */
weg = (rest, dbl) => page.evaluate(([r, d]) => window.Checkout.suggest(r, 3, d).join(' '), [rest, dbl]);
check('ohne eigene Eintraege gilt die uebliche Tabelle', (await weg(140, null)) === 'T20 T20 D10', await weg(140, null));
check('Stichproben gegen die Vorlage: 170, 141, 121, 99', (await weg(170, null)) === 'T20 T20 BULL' && (await weg(141, null)) === 'T20 T19 D12' && (await weg(121, null)) === 'T20 T11 D14' && (await weg(99, null)) === 'T19 S10 D16', [await weg(170, null), await weg(141, null), await weg(121, null), await weg(99, null)].join(' / '));
check('84 = T20 D12, 82 = Bull D16, 61 = T15 D8, 56 = T16 D4, 50 = 10 D20', (await weg(84, null)) === 'T20 D12' && (await weg(82, null)) === 'BULL D16' && (await weg(61, null)) === 'T15 D8' && (await weg(56, null)) === 'T16 D4' && (await weg(50, null)) === 'S10 D20', [await weg(84, null), await weg(82, null), await weg(61, null), await weg(56, null), await weg(50, null)].join(' / '));
check('mit zwei Darts in der Hand die Spalte "mit 2 Darts": 101 = T17 Bull, 90 = T18 D18, 67 = T17 D8 (mit dreien T20 9 D16, T20 D15, T9 D20)', await page.evaluate(() => {
  const C = window.Checkout, w = (r, n) => C.suggest(r, n, null).join(' ');
  return w(101, 2) === 'T17 BULL' && w(90, 2) === 'T18 D18' && w(67, 2) === 'T17 D8' && w(101, 3) === 'T20 S9 D16' && w(90, 3) === 'T20 D15' && w(67, 3) === 'T9 D20';
}));
/* Nach einem Treffer gilt der Plan vom Anfang der Aufnahme weiter - ueberall
   derselbe Weg (Spielbild, Grossanzeige, Fernsteuerung, Finisher-Karte). */
check('134 nach T20: weiter T16 D13 (nicht der 2-Dart-Weg der 74); 110 nach T20: T10 D10; nach einem Fehlwurf der Tabellenweg fuer den Rest', await page.evaluate(() => {
  const D = window.__dart, w = (r, g) => (D.finishWegImPlan(r, g, null) || []).join(' ');
  return w(134, [{ n: 20, m: 3 }]) === 'T16 D13' && w(110, [{ n: 20, m: 3 }]) === 'T10 D10' && w(110, [{ n: 20, m: 1 }]) === 'T18 D18' &&
    w(134, [{ n: 20, m: 3 }, { n: 16, m: 3 }]) === 'D13' && w(134, []) === 'T20 T16 D13' && w(100, [{ n: 20, m: 1 }]) === 'T20 D10';
}));
/* Die Tabellen je Lieblingsdoppel liegen noch im Solver (die App fragt sie
   nicht mehr ab) - der Rechenkern dazu bleibt geprueft. */
check('Solver: mit D16 wird auf D16 gestellt', (await weg(140, 16)) === 'T20 T16 D16', await weg(140, 16));
/* Die Tabellen muessen in sich stimmen: jeder Weg addiert sich zum Rest,
   endet auf einem Doppel und braucht nie mehr Darts als der Standardweg;
   ein Stellwurf stellt auf eine Zahl, die mit drei Darts zu finishen ist. */
check('alle Tabellenwege stimmen (Summe, Doppel am Ende, Dartzahl, Stellwurf-Ziel)', await page.evaluate(() => {
  const C = window.Checkout;
  const wert = (l) => l === 'BULL' ? 50 : l === '25' ? 25 : (l[0] === 'T' ? 3 : l[0] === 'D' ? 2 : 1) * Number(l.slice(1));
  const doppel = (l) => l === 'BULL' || l[0] === 'D';
  const stell = []; for (let i = 1; i <= 20; i++) { stell.push(i); stell.push(3 * i); } stell.push(25);
  const dOhne = (x) => x % 2 === 0 && x >= 2 && x <= 40;
  const minOhneBull = (x) => dOhne(x) ? 1 : stell.some((a) => dOhne(x - a)) ? 2 : stell.some((a) => stell.some((b) => dOhne(x - a - b))) ? 3 : null;
  for (const d of [null, 20, 16, 18, 12, 10, 14, 8, 6, 4]) {
    for (let r = 2; r <= 170; r++) {
      for (let n = 1; n <= 3; n++) {
        const w = C.suggest(r, n, d), st = C.stellwurf(r, n, d);
        if (!w && !st) return 'nichts fuer ' + r + ' mit ' + n + ' Darts (D' + d + ')';
        if (w) {
          if (w.length > n || w.reduce((a, l) => a + wert(l), 0) !== r || !doppel(w[w.length - 1])) return r + '/' + n + ' D' + d + ': ' + w.join(' ');
          /* Wenigste Darts - aber ohne Bull gerechnet: die Tabelle nimmt das Bull nur,
             wenn es den letzten Dart spart (101 mit zwei Darts T17 Bull, mit dreien T19 12 D16). */
          const mo = minOhneBull(r);
          if (mo !== null && n >= mo && w.length !== mo && !(w[w.length - 1] === 'BULL' && w.length < mo)) return r + '/' + n + ' D' + d + ' braucht ' + w.length + ' statt ' + mo;
        } else {
          if (st.darts.length !== n || st.darts.reduce((a, l) => a + wert(l), 0) + st.auf !== r || !C.possible(st.auf, 3)) return r + '/' + n + ' D' + d + ': Stellwurf ' + st.darts.join(' ') + ' auf ' + st.auf;
          if (C.possible(r, n)) return r + '/' + n + ' D' + d + ': Stellwurf, obwohl ein Finish geht';
        }
      }
    }
  }
  return true;
}) === true);
check('Stellwurf aus der Tabelle: 99 mit zwei Darts T19 10 auf 32, 159 mit dreien auf 32', await page.evaluate(() => {
  const a = window.Checkout.stellwurf(99, 2, null), b = window.Checkout.stellwurf(159, 3, null);
  return a.darts.join(' ') === 'T19 S10' && a.auf === 32 && b.darts.join(' ') === 'T20 T19 S10' && b.auf === 32;
}));

/* Eigene Tabelle je Spieler (Checkout-Engine, Phase 1): statt der Doppelzahl
   ein Objekt { dbl, tabelle }. Die eigene Zeile gewinnt, Luecken fallen auf
   die festen Tabellen des Favoriten zurueck. */
check('eigene Tabelle: die eigene Zeile gewinnt, Luecken fallen auf den Favoriten zurueck', await page.evaluate(() => {
  const C = window.Checkout;
  const eig = { dbl: 16, tabelle: { 140: 'T20 T20 D10|T20 T20 >20|T20 >80', 99: 'T19 S10 D16|T19 S10 >32|T19 >42' } };
  return C.suggest(140, 3, eig).join(' ') === 'T20 T20 D10' && C.suggest(140, 3, 16).join(' ') === 'T20 T16 D16' &&
    C.stellwurf(99, 2, eig).auf === 32 && C.suggest(80, 3, eig).join(' ') === 'T16 D16' && C.suggest(141, 3, eig).join(' ') === 'T20 T19 D12';
}));
/* Die Engine selbst laeuft im Web Worker (im Buendel als Blob) und liefert
   die Tabelle im Format der festen Tabellen. */
engine = await page.evaluate(() => window.Checkout.rechnen({ profil: { favoriten: [16] } })
  .then((e) => ({ n: Object.keys(e.tabelle).length, w140: e.tabelle[140], w99: e.tabelle[99], w170: e.tabelle[170], ms: e.ms, fav: e.profil.favoriten }), (err) => ({ fehler: String(err) })));
check('die Engine rechnet im Worker eine Tabelle fuer D16 (140 = T20 T16 D16, 99 = T19 10 D16)',
  engine.n === 169 && engine.w140 === 'T20 T16 D16|T20 T16 >32|T20 >80' && engine.w99 === 'T19 S10 D16|T19 S10 >32|T19 >42' && engine.w170 === 'T20 T20 BULL|T20 T20 >50|T20 >110', JSON.stringify(engine));
engineStd = await page.evaluate(() => window.Checkout.rechnen({ profil: {} })
  .then((e) => ({ w101: e.tabelle[101], c101: e.tabelleCheckout[101], w84: e.tabelle[84] }), (err) => ({ fehler: String(err) })));
check('ohne Favorit: 101 = T19 12 D16 und 84 = Bull D17, die Checkout-Variante nimmt auf 101 T20 3 D19',
  engineStd.w101 === 'T19 S12 D16|T17 BULL|T19 >44' && engineStd.w84 === 'BULL D17|T20 D12|25 >59' && engineStd.c101 === 'T20 S3 D19|T17 BULL|T19 >44', JSON.stringify(engineStd));
kal = await page.evaluate(() => window.Checkout.rechnen({ eingabe: { avg: 60, favoriten: [16, 8, 4, 2],
  t20: { treffer: 1, s20: 6, eins: 1, fuenf: 2 }, doppel: { ziel: 16, treffer: 2, innen: 4, aussen: 3, nachbar_7: 0, nachbar_8: 1 }, bull: { bull: 1, 25: 3, sonst: 6 } } })
  .then((e) => ({ sx: e.profil.sigma_x, sy: e.profil.sigma_y, fd: e.profil.f_doppel, fb: e.profil.f_bull, n: Object.keys(e.tabelle).length }), (err) => ({ fehler: String(err) })));
check('aus Average und Wurftests entsteht ein Profil (60er Average: rund 16 mm Streuung, Doppel 1,09, Bull 0,96)',
  kal.n === 169 && Math.abs(kal.sx - 16.2) < 0.5 && Math.abs(kal.sy - 17.05) < 0.5 && Math.abs(kal.fd - 1.089) < 0.05 && Math.abs(kal.fb - 0.955) < 0.05, JSON.stringify(kal));

// Und jetzt durch die Oberflaeche: auch wer frueher eine Lieblingsgruppe
// gewaehlt hatte, sieht im Spiel den ueblichen Weg.
await page.evaluate(() => window.__dart.setScreen('setup'));
dblId = await page.evaluate(() => window.__dart.activeProfiles()[0].id);
await page.evaluate((id) => {
  const D = window.__dart, S = D.state(), p = D.profile(id);
  p.dbl = 16; p.finish = { gruppen: ['D16'] };
  D.save();
  S.game = null;
  S.lineup = [id];
  D.setScreen('setup');
}, dblId);
await page.locator('[data-action="set-mode"][data-value="quick"]').click();
await page.locator('#settings-501 [data-setting="start"] button[data-value="301"]').click();
await page.locator('#settings-501 [data-action="eingabe"][data-value="0"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await typeScore(161);   // 301 - 161 = 140
check('die Felder zeigen den ueblichen Weg (T20 T20 D10)',
  (await text('#lz-spiel .lz-karte.aktiv .lz-weg')).includes('D10'), await text('#lz-spiel .lz-karte.aktiv .lz-weg'));
check('und nicht den auf das fruehere Lieblingsdoppel',
  !(await text('#lz-spiel .lz-karte.aktiv .lz-weg')).includes('D16'), await text('#lz-spiel .lz-karte.aktiv .lz-weg'));
await page.evaluate((id) => { const D = window.__dart; D.profile(id).dbl = null; D.profile(id).finish = null; D.save(); }, dblId);

/* ---------- Checkout-Engine, Phase 2: Lieblingsgruppe und eigene Tabelle im Profil ---------- */
});

await gruppe('Altbestand: Lieblingsdoppel und gerechnete Tabelle bleiben liegen, gelten aber nicht mehr', async () => {
/* Die Migration vom einzelnen Lieblingsdoppel zur Gruppe laeuft weiter (alte
   Staende laden ohne Absturz), die Werte werden nur nicht mehr gelesen. */
await page.evaluate(() => {
  const S = window.__dart.state();
  S.game = null;
  S.profiles.push({ id: 'mig8', name: 'Acht', avatar: null, hue: 40, created: Date.now(), dbl: 8 });
  S.profiles.push({ id: 'mig10', name: 'Zehn', avatar: null, hue: 60, created: Date.now(), dbl: 10, finish: { gruppen: ['D20'], avg: 60, spielweise: 'checkout', tabelle: { 140: 'T20 T16 D16|T20 T16 >32|T20 >80' }, tabelleCheckout: { 140: 'T20 T16 D16|T20 T16 >32|T20 >80' }, stand: 1 } });
  window.__dart.save();
});
await page.reload();
await page.waitForFunction(() => !!window.__dart);
check('ein alter Stand mit Lieblingsdoppel und gerechneter Tabelle laedt, die Daten bleiben am Profil', await page.evaluate(() => {
  const a = window.__dart.profile('mig8'), b = window.__dart.profile('mig10');
  return !!a && !!b && a.name === 'Acht' && b.finish.avg === 60 && !!b.finish.tabelle;
}));
check('im Spiel gilt fuer beide die uebliche Tabelle (140 = T20 T20 D10)', await page.evaluate(() =>
  ['mig8', 'mig10'].every((id) => window.Checkout.suggest(140, 3, window.__dart.lieblingsDoppel(id, { checkout: true })).join(' ') === 'T20 T20 D10')));
await page.evaluate(() => { const S = window.__dart.state(); S.profiles = S.profiles.filter((p) => p.id !== 'mig8' && p.id !== 'mig10'); window.__dart.save(); });
await page.evaluate(() => window.__dart.setScreen('players'));
await profilOeffnen('.player-card[data-id="' + dblId + '"]');
check('die Kachel Finish-Weg hat keine Gruppenwahl und kein "Meine besten Finishes ermitteln" mehr',
  (await page.locator('#profile-detail .pa-kette, #profile-detail [data-action="profil-gruppen"], #profile-detail [data-action="finish-ermitteln"]').count()) === 0 &&
  (await text('#profile-detail .pa-finish')).includes('übliche Checkout-Weg'), await text('#profile-detail .pa-finish'));

});

/* ---------- Dartvergleich im Profil (DRT-049, Zielprogramm und Vollbild DRT-051, Zielwahl und Lupe DRT-052) ---------- */
await gruppe('Dartvergleich im Profil: Zielprogramm 2 x 10 Aufnahmen im Vollbild, Ziel umstellen, Scheibe antippen, Lupe, Auswertung', async () => {
await page.evaluate((id) => { const D = window.__dart; D.state().game = null; D.state().vgl = null; D.setScreen('players'); }, dblId);
await profilOeffnen('.player-card[data-id="' + dblId + '"]');
check('die Finish-Kachel bietet den Dartvergleich an', (await page.locator('[data-action="profil-vergleich"]').count()) === 1);
await page.locator('[data-action="profil-vergleich"]').click();
check('ohne Runden: Erklaerung mit dem Programm (3 x T20, 2 x T19, 3 x D20, 2 x D16), Zielwahl erwaehnt, "Erste Runde spielen · 2 × 10 Aufnahmen" (Julius 15.11.: 10 statt 20)',
  (await text('.vg-leer')).includes('3 × T20, 2 × T19, 3 × D20, 2 × D16') && (await text('.vg-leer')).includes('jederzeit umstellen') && (await text('[data-action="vgl-start"]')).includes('Erste Runde') && (await text('[data-action="vgl-start"]')).includes('2 × 10 Aufnahmen'), await text('.vg-koerper'));
await page.locator('[data-action="vgl-prog"][data-value="lang"]').click();
check('die lange Fassung hat 20 Aufnahmen (5/5/5/5)', (await text('[data-action="vgl-start"]')).includes('2 × 20 Aufnahmen') && (await text('.vg-leer')).includes('5 × T20, 5 × T19, 5 × D20, 5 × D16'), await text('.vg-zeile'));
await page.locator('[data-action="vgl-prog"][data-value="kurz"]').click();
const vgGeo = await page.evaluate(() => {
  const D = window.__dart, z = D.vglZiel('T20'), d16 = D.vglZiel('D16'), s14 = D.vglZiel('S14'), bull = D.vglZiel('BULL');
  return { z, f: D.vglFeld(z.x, z.y), f16: D.vglFeld(d16.x, d16.y), s14: D.vglFeld(s14.x, s14.y), bull: D.vglFeld(bull.x, bull.y), mitte: D.vglFeld(0, 0), weg: D.vglFeld(0, -200), eins: D.vglFeld(20, -100), kurz: D.vglProgramm('kurz').join(' '), lang: D.vglProgramm('lang').length };
});
check('Geometrie: T20 oben bei 103 mm, D16 und S14 werden erkannt, Mitte ist Bull, 200 mm ist daneben, 20 mm rechts von T20 ist die 1; Programm kurz 3/2/3/2, lang 20',
  vgGeo.z.x === 0 && vgGeo.z.y === -103 && vgGeo.f.n === 20 && vgGeo.f.m === 3 && vgGeo.f16.n === 16 && vgGeo.f16.m === 2 &&
  vgGeo.s14.n === 14 && vgGeo.s14.m === 1 && vgGeo.bull.n === 25 && vgGeo.bull.m === 2 && vgGeo.mitte.m === 2 && vgGeo.weg.n === 0 && vgGeo.eins.n === 1 &&
  vgGeo.kurz === 'T20 T20 T20 T19 T19 D20 D20 D20 D16 D16' && vgGeo.lang === 20, JSON.stringify(vgGeo));
await page.locator('[data-action="vgl-start"]').click();
const vgVollbild = async () => page.evaluate(() => {
  const p = document.querySelector('.vg-panel.spielt'), b = document.querySelector('svg.vg-board'), k = document.querySelector('.vg-spiel-kopf');
  if (!p || !b || !k) return null;
  const pr = p.getBoundingClientRect(), br = b.getBoundingClientRect(), kr = k.getBoundingClientRect();
  return { pos: getComputedStyle(p).position, w: Math.round(pr.width), h: Math.round(pr.height), vw: innerWidth, vh: innerHeight, bw: Math.round(br.width), bh: Math.round(br.height), kopf: Math.round(kr.height),
    knoepfe: [...document.querySelectorAll('.vg-kopf-knoepfe button')].map((x) => x.textContent.trim()), rest: !!document.querySelector('.vg-rest'),
    drin: br.left >= pr.left - 1 && br.right <= pr.right + 1 && br.top >= kr.bottom - 1 && br.bottom <= pr.bottom + 1,
    ganz: (() => { const g = document.querySelector('[data-action="vgl-voll"]'), s = document.querySelector('.vg-seite'); return g.getBoundingClientRect().bottom <= innerHeight + 1 || s.scrollHeight > s.clientHeight + 1; })() };
});
let vgVoll = await vgVollbild();
check('Spielen ist Vollbild (Julius 15.11.): die Tafel liegt fest ueber dem ganzen Bild, oben Verwerfen und Pause, kein Rest',
  !!vgVoll && vgVoll.pos === 'fixed' && vgVoll.w >= vgVoll.vw - 1 && vgVoll.h >= vgVoll.vh - 1 && vgVoll.knoepfe.join('|') === 'Verwerfen|Pause' && !vgVoll.rest, JSON.stringify(vgVoll));
check('hochkant nutzt die Scheibe die Breite: quadratisch, mindestens 85 % der Bildbreite, unter dem Kopf, "Ganze Scheibe" erreichbar',
  !!vgVoll && Math.abs(vgVoll.bw - vgVoll.bh) <= 2 && vgVoll.bw >= 0.85 * vgVoll.vw && vgVoll.drin && vgVoll.ganz, JSON.stringify(vgVoll));
{
  const vpVgl = page.viewportSize();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(150);
  vgVoll = await vgVollbild();
  check('quer nutzt die Scheibe die Hoehe: mindestens 85 % des Platzes unter dem Kopf, nichts ragt heraus, "Ganze Scheibe" ist erreichbar (im Bild oder die Seite scrollt)',
    !!vgVoll && Math.abs(vgVoll.bw - vgVoll.bh) <= 2 && vgVoll.bh >= 0.85 * (vgVoll.vh - vgVoll.kopf) && vgVoll.drin && vgVoll.ganz, JSON.stringify(vgVoll));
  await page.setViewportSize(vpVgl);
  await page.waitForTimeout(150);
}
check('Durchgang 1 mit Pfeil 1: rechts "Aufnahme 1 / 10", Ziel T20 "Triple 20", zwoelf Ziel-Chips mit T20 an, Scheibe gezoomt',
  (await text('.vg-aufnahme')).replace(/\s+/g, '').includes('1/10') && (await text('.vg-zielzahl')) === 'T20' && (await text('.vg-ziel-box')).includes('Triple 20') &&
  (await page.locator('.vg-zchip').count()) === 12 && (await text('.vg-zchip.on')) === 'T20' && (await text('.vg-chip')).includes('Pfeil 1') &&
  (await page.locator('svg.vg-board:not(.voll)').count()) === 1 && (await text('.vg-legnr')).includes('Aufnahme 1 von 10'), await text('.vg-seite'));
/* Ein echter Tipp auf die Zielmitte (0, -103 mm). Das Zoomfenster reicht vom Doppel bis zum
   Bull (Julius 15.11.): viewBox 190 mm, Mitte 85 mm ueber dem Bull - Doppelring (-170) und
   Bullseye (0) liegen beide im Fenster. Gebucht wird beim Aufsetzen (pointerdown), nicht beim click. */
const vgBox = await page.locator('svg.vg-board').boundingBox();
const vgVbA = (await page.locator('svg.vg-board').getAttribute('viewBox')).split(' ').map(Number);
check('das Zoomfenster zeigt Doppel und Bull zugleich: 190 mm, von -180 bis +10 mm', vgVbA[1] <= -172 && vgVbA[1] + vgVbA[3] >= 2 && vgVbA[2] === 190 && vgVbA[0] === -95, JSON.stringify(vgVbA));
await page.locator('svg.vg-board').click({ position: { x: (0 - vgVbA[0]) / vgVbA[2] * vgBox.width, y: (-103 - vgVbA[1]) / vgVbA[3] * vgBox.height } });
check('ein Tipp auf die Zielmitte trifft T20 - genau ein Dart (pointerdown bucht, der click nicht noch einmal): Slot 1 "T20 60", "Bisher 1 von 1 im Ziel"',
  (await page.locator('.vg-slot.voll').count()) === 1 && (await text('.vg-slot >> nth=0')).replace(/\s+/g, ' ').includes('T20 60') && (await text('.vg-letzte')).includes('Bisher 1 von 1 im Ziel'), await text('.vg-seite'));
const vgWurf = (label) => page.evaluate((l) => { const D = window.__dart, z = D.vglZiel(l); return D.vglDart(z.x, z.y); }, label);
/* Ein Dart auf eine Stelle in mm - (10, 0) ist der aeussere Bull-Ring, also kein Bullseye. */
const vgWurfMm = (x, y) => page.evaluate(([x, y]) => window.__dart.vglDart(x, y), [x, y]);
const vgVb = () => page.locator('svg.vg-board').getAttribute('viewBox');
const vgProg = () => page.evaluate(() => window.__dart.vglProgrammVon(window.__dart.state().vgl).join(' '));
/* Ziel umstellen mitten in der Aufnahme: gilt ab der naechsten. */
await page.locator('.vg-zchip[data-value="D16"]').click();
check('Ziel-Chip D16 mitten in Aufnahme 1: das Ziel bleibt T20, der Hinweis sagt "ab der nächsten Aufnahme", das Programm ab Aufnahme 2 ist D16',
  (await text('.vg-zielzahl')) === 'T20' && (await text('.vg-zielwahl small')).includes('ab der nächsten') && (await vgProg()) === 'T20 D16 D16 D16 D16 D16 D16 D16 D16 D16', await vgProg());
await vgWurf('T20'); await vgWurf('S1');
const vbD16 = await vgVb();
check('nach drei Darts: Aufnahme 2 / 10 auf D16 ("Doppel 16"), Slots leer, Zoomfenster auf dem Segment 16 (234 Grad: Mitte -68,8/+50 mm)',
  (await text('.vg-aufnahme')).replace(/\s+/g, '').includes('2/10') && (await text('.vg-zielzahl')) === 'D16' && (await text('.vg-ziel-box')).includes('Doppel 16') &&
  (await page.locator('.vg-slot.voll').count()) === 0 && (() => { const v = String(vbD16).split(' ').map(Number); return Math.abs(v[0] + 163.8) < 0.5 && Math.abs(v[1] + 45) < 0.5 && v[2] === 190; })(), (await vgVb()) + ' ' + await text('.vg-seite'));
await page.locator('[data-action="vgl-undo"]').click();
check('Dart zurueck holt Aufnahme 1 auf T20 zurueck: zwei Darts, Ziel T20', (await text('.vg-zielzahl')) === 'T20' && (await page.locator('.vg-slot.voll').count()) === 2 && (await text('.vg-aufnahme')).replace(/\s+/g, '').includes('1/10'));
await vgWurf('S1');
for (let i = 0; i < 9; i++) await vgWurf(i % 3 === 0 ? 'S16' : 'D16');
check('nach drei Aufnahmen D16: Aufnahme 5 / 10, noch D16, Bisher 8 von 12 im Ziel', (await text('.vg-aufnahme')).replace(/\s+/g, '').includes('5/10') && (await text('.vg-zielzahl')) === 'D16' && (await text('.vg-letzte')).includes('Bisher 8 von 12 im Ziel'), await text('.vg-seite'));
/* Ziel umstellen vor dem ersten Dart: gilt sofort. */
await page.locator('.vg-zchip[data-value="Bull"]').click();
check('Ziel-Chip Bull vor dem ersten Dart: Ziel sofort Bull ("Bullseye"), Zoomfenster um die Mitte, Programm ab Aufnahme 5 Bull, Banner-frei',
  (await text('.vg-zielzahl')) === 'Bull' && (await text('.vg-ziel-box')).includes('Bullseye') && (await vgVb()) === '-95 -95 190 190' && (await vgProg()) === 'T20 D16 D16 D16 Bull Bull Bull Bull Bull Bull', (await vgVb()) + ' ' + await vgProg());
for (let i = 0; i < 17; i++) { if (i % 2) await vgWurf('Bull'); else await vgWurfMm(10, 0); }
check('vor dem letzten Dart: Aufnahme 10 / 10, "letzte Aufnahme darauf"', (await text('.vg-aufnahme')).replace(/\s+/g, '').includes('10/10') && (await text('.vg-ziel-box')).includes('letzte Aufnahme darauf'), await text('.vg-seite'));
await vgWurf('Bull');
check('Pfeil 1 fertig (17 von 30): Durchgang 2 mit Pfeil 2 beginnt bei T20, keine Ziel-Chips mehr ("Ziele wie im ersten Durchgang")',
  (await text('.vg-chip')).includes('Pfeil 2') && (await text('.vg-zielzahl')) === 'T20' && (await text('.vg-legnr')).includes('Aufnahme 1 von 10') && (await text('.vg-legnr')).includes('Durchgang 2 von 2') &&
  /Pfeil 1 fertig: 17 von 30 im Ziel/.test(await text('.vg-banner')) && (await page.locator('.vg-zchip').count()) === 0 && (await text('.vg-zielwahl')).includes('wie im ersten Durchgang'), await text('.vg-koerper'));
for (let i = 0; i < 3; i++) await vgWurf('T20');
check('Durchgang 2 wirft dasselbe Programm: Aufnahme 2 ist D16', (await text('.vg-zielzahl')) === 'D16');
for (let i = 0; i < 9; i++) await vgWurf('D16');
check('Aufnahme 5 ist Bull', (await text('.vg-zielzahl')) === 'Bull' && (await text('.vg-aufnahme')).replace(/\s+/g, '').includes('5/10'));
/* Ganze Scheibe: groesser als frueher (204 statt 226 mm halbe Breite) und mit Lupe - Finger aufsetzen, ziehen, loslassen setzt den Dart. */
await page.locator('[data-action="vgl-voll"]').click();
check('"Ganze Scheibe" zeigt die volle Scheibe bis knapp hinter die Zahlen (viewBox -204 … 408)', (await page.locator('svg.vg-board.voll').count()) === 1 && (await vgVb()) === '-204 -204 408 408' && (await text('[data-action="vgl-voll"]')).includes('Zoom') && (await text('.vg-letzte')).includes('Lupe'), await vgVb());
{
  const b = await page.locator('svg.vg-board.voll').boundingBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.move(cx + 40, cy + 40);
  await page.mouse.down();
  await page.mouse.move(cx + 20, cy + 20, { steps: 3 });
  const lupe = await page.evaluate(() => { const l = document.querySelector('.vg-lupe'), s = l && l.querySelector('svg'); return l ? { da: true, vb: s.getAttribute('viewBox'), w: l.getBoundingClientRect().width, darts: document.querySelectorAll('.vg-slot.voll').length } : { da: false }; });
  await page.mouse.move(cx, cy, { steps: 3 });
  await page.mouse.up();
  const nach = await page.evaluate(() => { const g = window.__dart.state().vgl, l = g.legs[g.legs.length - 1], d = l.darts[l.darts.length - 1]; return { lupe: !!document.querySelector('.vg-lupe'), n: d.n, m: d.m, x: d.x, y: d.y, slots: document.querySelectorAll('.vg-slot.voll').length }; });
  check('Finger aufsetzen oeffnet die Lupe (44 mm Fenster, noch kein Dart), Loslassen in der Mitte setzt genau einen Dart ins Bull, die Lupe ist weg',
    lupe.da && /^-?[\d.]+ -?[\d.]+ 44 44$/.test(lupe.vb) && lupe.w >= 120 && lupe.darts === 0 && !nach.lupe && nach.n === 25 && nach.m === 2 && Math.abs(nach.x) <= 2 && Math.abs(nach.y) <= 2 && nach.slots === 1, JSON.stringify({ lupe, nach }));
}
await page.locator('[data-action="vgl-voll"]').click();
check('zurueck im Zoom', (await page.locator('svg.vg-board:not(.voll)').count()) === 1);
for (let i = 0; i < 16; i++) await vgWurf('Bull');
await page.locator('[data-action="vgl-pause"]').click();
check('Pause: zurueck in die Uebersicht ohne Vollbild, "Weiterspielen · Pfeil 2", die Runde bleibt gespeichert',
  (await page.locator('.vg-panel.spielt').count()) === 0 && (await text('[data-action="vgl-start"]')).includes('Weiterspielen · Pfeil 2') && (await page.evaluate(() => !!window.__dart.state().vgl)), await text('.vg-zeile'));
await page.locator('[data-action="vgl-start"]').click();
check('Weiterspielen oeffnet das Vollbild wieder bei Aufnahme 10 von 10', (await page.locator('.vg-panel.spielt').count()) === 1 && (await text('.vg-legnr')).includes('Aufnahme 10 von 10'));
await vgWurf('Bull');
const vgEintrag = await page.evaluate(() => { const h = window.__dart.state().history[0]; return { kind: h.kind, legs: h.legs.length, sets: h.sets, prog: h.prog, programm: (h.programm || []).join(' '), start: h.start, n: h.legs.map((l) => l.darts.length), z1: h.legs[0].darts[0].z, z4: h.legs[0].darts[3].z, z13: h.legs[1].darts[12].z, vgl: window.__dart.state().vgl, voll: !!document.querySelector('.vg-panel.spielt') }; });
check('die Runde ist archiviert: kind vergleich, Programm kurz mit den umgestellten Zielen, zwei Durchgaenge mit je 30 Darts, Set-Namen, kein Startwert, Dart 4 zielt auf D16, Dart 13 auf Bull; das Vollbild ist zu',
  vgEintrag.kind === 'vergleich' && vgEintrag.legs === 2 && vgEintrag.sets.join('|') === 'Pfeil 1|Pfeil 2' && vgEintrag.prog === 'kurz' && vgEintrag.programm === 'T20 D16 D16 D16 Bull Bull Bull Bull Bull Bull' && vgEintrag.start === undefined &&
  vgEintrag.n.join() === '30,30' && vgEintrag.z1 === 'T20' && vgEintrag.z4 === 'D16' && vgEintrag.z13 === 'Bull' && vgEintrag.vgl === null && !vgEintrag.voll, JSON.stringify(vgEintrag));
check('die Auswertung zeigt Fazit, neun Zahlen-Zeilen (Im Ziel, Punkte, T20, D16, Bull, Segment, Streuung, Abstand, Tendenz), zwei Trefferbilder, eine Runde und "Naechste Runde spielen"',
  (await page.locator('.vg-fazit').count()) === 1 && (await page.locator('.vg-tab .vg-row').count()) === 9 && (await page.locator('.vg-bild svg').count()) === 2 &&
  (await page.locator('.vg-runde').count()) === 1 && (await text('[data-action="vgl-start"]')).includes('Nächste Runde'), await text('.vg-koerper'));
const vgZahlen = await page.evaluate(() => [...document.querySelectorAll('.vg-tab .vg-row')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
check('Pfeil 2 (alles im Ziel) gewinnt "Im Ziel" mit 100 % gegen 57 %, die Zielzeilen heissen T20, D16, Bull; die Streuung von Pfeil 2 ist 0 mm',
  /^57 % Im Ziel 100 %$/.test(vgZahlen[0]) && (await page.locator('.vg-tab .vg-row >> nth=0 >> b:last-child.win').count()) === 1 &&
  /T20 100 %$/.test(vgZahlen[2]) && /D16 100 %$/.test(vgZahlen[3]) && /Bull 100 %$/.test(vgZahlen[4]) && /Streuung 0 mm$/.test(vgZahlen[6]), JSON.stringify(vgZahlen));
check('das Fazit nennt Pfeil 2 als treffsicherer gegenueber Pfeil 1 und die Doppel', (await text('.vg-fazit')).includes('Pfeil 2') && (await text('.vg-fazit')).includes('trifft öfter als Pfeil 1') && (await text('.vg-fazit')).includes('Auf die Doppel'), await text('.vg-fazit'));
check('die Rundenliste zaehlt Treffer: Pfeil 1 "17 von 30", Pfeil 2 "30 von 30" mit Stern',
  (await text('.vg-runde')).replace(/\s+/g, ' ').includes('17 von 30') && (await page.locator('.vg-runde .vg-rl.win').count()) === 1 && (await text('.vg-runde .vg-rl.win')).includes('30 von 30'), await text('.vg-runde'));
await page.locator('.vg-name[data-set="0"]').fill('Alte 22 g');
await page.locator('.vg-name[data-set="0"]').dispatchEvent('change');
check('der Name von Set 1 laesst sich aendern und bleibt gespeichert', (await page.evaluate((id) => window.__dart.state().vglNamen[id][0], dblId)) === 'Alte 22 g' && (await text('.vg-fazit')).includes('Alte 22 g'));
await page.locator('[data-action="profil-panel-zu"]').click();
check('Fertig schliesst die Tafel, die Kachel zeigt "1 Runde"', (await page.locator('.vg-panel').count()) === 0 && (await text('[data-action="profil-vergleich"]')).includes('1 Runde'));
/* Eintraege anderer Geraete: gute kommen durch uebernehmeSpiele, kaputte nicht, und die Tafel zeichnet trotz Muell -
   auch eine Runde der ersten Fassung (501-Leg mit Finish-Weg) bleibt lesbar. */
const vgFremd = await page.evaluate((id) => {
  const D = window.__dart, S = D.state(), gut = JSON.parse(JSON.stringify(S.history.find((h) => h.kind === 'vergleich')));
  gut.id = D.uid(); gut.at = Date.now() - 3600e3;
  const gutId = gut.id;
  const alt = Object.assign({}, gut, { id: D.uid(), at: Date.now() - 7200e3, start: 501, legs: [
    { set: 0, darts: [{ x: 0, y: -103, n: 20, m: 3, z: 'T20' }, { x: 0, y: -103, n: 20, m: 3, z: 'T20' }, { x: 0, y: -103, n: 20, m: 3, z: 'T20' }] },
    { set: 1, darts: [{ x: 0, y: -103, n: 20, m: 3, z: 'T20' }, { x: 5, y: -103, n: 20, m: 3, z: 'T20' }, { x: 0, y: -90, n: 20, m: 1, z: 'T20' }] }] });
  delete alt.prog; delete alt.programm;
  const kaputt = [
    Object.assign({}, gut, { id: D.uid(), legs: [null] }),
    Object.assign({}, gut, { id: D.uid(), legs: [{ set: 'length', darts: [] }] }),
    Object.assign({}, gut, { id: D.uid(), legs: [{ set: 0, darts: [{ x: 'a', y: 1, n: 20, m: 3 }] }] }),
    Object.assign({}, gut, { id: D.uid(), start: '<img src=x>' }),
    Object.assign({}, gut, { id: D.uid(), prog: { lang: 1 } }),
    Object.assign({}, gut, { id: D.uid(), programm: ['<img src=x onerror=1>'] }),
    Object.assign({}, gut, { id: D.uid(), legs: [{ set: 0, darts: 'nix' }] })
  ];
  const kaputtIds = kaputt.map((k) => k.id);
  const vorher = S.history.length;
  D.uebernehmeSpiele([gut, alt].concat(kaputt).map((e) => ({ id: e.id, kind: 'vergleich', payload: JSON.parse(JSON.stringify(e)) })));
  const nachher = S.history.length, drin = S.history.some((h) => h.id === gutId) && S.history.some((h) => h.id === alt.id), muell = S.history.some((h) => kaputtIds.includes(h.id));
  S.history.unshift(kaputt[0], kaputt[3], kaputt[5]);
  D.ui().profilPanel = 'vergleich'; D.ui().vglScope = 'alle'; D.render();
  const tafel = document.querySelector('.vg-panel') ? document.querySelector('.vg-koerper').innerHTML : '';
  const zeilen = [...document.querySelectorAll('.vg-tab .vg-row')].map((r) => r.innerText.replace(/\s+/g, ' ').trim());
  S.history = S.history.filter((h) => !kaputtIds.includes(h.id) && h.id !== alt.id); D.save(); D.render();
  return { vorher, nachher, drin, muell, runden: (tafel.match(/class="vg-runde"/g) || []).length, img: tafel.includes('<img'), zeilen };
}, dblId);
check('uebernehmeSpiele nimmt einen gueltigen fremden Vergleich und eine Runde der ersten Fassung an und verwirft sieben kaputte (auch ein Programm mit Markup); die Tafel zeichnet drei Runden, dazu die 501-Zeilen, und kein eingeschleustes Markup',
  vgFremd.nachher === vgFremd.vorher + 2 && vgFremd.drin && !vgFremd.muell && vgFremd.runden === 3 && !vgFremd.img && vgFremd.zeilen.some((z) => z.includes('3-Dart-Average (501)')), JSON.stringify(vgFremd));
await page.locator('[data-action="profil-panel-zu"]').click();
});

await gruppe('Finish-Tabelle im Profil: Liste, Editor, eigene Eintraege', async () => {
await page.evaluate((id) => { const D = window.__dart; D.state().game = null; D.setScreen('players'); }, dblId);
await profilOeffnen('.player-card[data-id="' + dblId + '"]');
check('die Kachel bietet "Finish-Tabelle anpassen" an', (await text('[data-action="profil-tabelle"]')).includes('Finish-Tabelle anpassen'));
await page.locator('[data-action="profil-tabelle"]').click();
check('die Tafel listet alle Reste von 170 bis 2 mit dem ueblichen Weg fuer drei Darts',
  (await page.locator('.ft-zeile').count()) === 169 &&
  (await text('.ft-zeile[data-rest="81"]')).replace(/\s+/g, ' ').includes('T19 D12') &&
  (await text('.ft-zeile[data-rest="121"]')).replace(/\s+/g, ' ').includes('T20 T11 D14') &&
  (await text('.ft-zeile[data-rest="169"]')).replace(/\s+/g, ' ').includes('auf 32'), await text('.ft-zeile[data-rest="121"]'));
await page.locator('.ft-zeile[data-rest="81"]').click();
check('der Editor zeigt 81 mit dem geltenden Weg in den Feldern',
  (await text('.ft-ed-rest')) === '81' && (await page.locator('.ft-slot').allInnerTexts()).filter((x) => x.trim() !== '·').join(' ').trim() === 'T19 D12', (await page.locator('.ft-slot').allInnerTexts()).join(' '));
check('keine Alternativen und kein Vergleich mit einem Modell mehr, der geltende Weg passt, Uebernehmen ist aus',
  (await page.locator('.ft-alt, .ft-alts').count()) === 0 && (await text('.ft-check')).includes('Passt') && !/Modell|Aufnahmen|Checkout/.test(await text('.ft-check')) &&
  (await page.locator('[data-action="tab-speichern"]').isDisabled()), await text('.ft-check'));
/* Eigener Weg T15 D18 ueber das Tastenfeld: Triple 15, Double 18. */
await page.locator('[data-action="tab-pad"][data-value="T15"]').click();
await page.locator('[data-action="tab-seg"][data-value="D"]').click();
await page.locator('[data-action="tab-pad"][data-value="D18"]').click();
check('T15 D18 wird geprueft (Summe, Doppel am Ende)', (await text('.ft-check')).includes('Passt: 81 Punkte, Schluss auf D18'), await text('.ft-check'));
check('Uebernehmen ist jetzt moeglich', !(await page.locator('[data-action="tab-speichern"]').isDisabled()));
await page.locator('[data-action="tab-speichern"]').click();
await page.waitForTimeout(300);
tabEig = await page.evaluate((id) => {
  const D = window.__dart, p = D.profile(id), ld = D.lieblingsDoppel(id);
  return { eigene: p.finish.eigene, zeile: ld.tabelle[81], weg3: window.Checkout.suggest(81, 3, ld).join(' '), weg2: window.Checkout.suggest(81, 2, ld).join(' '), n: D.finishEigeneAnzahl(p), dbl: ld.dbl };
}, dblId);
check('der eigene Eintrag gilt nur fuer drei Darts, zwei Darts bleiben wie in der ueblichen Tabelle',
  tabEig.eigene[81] === 'T15 D18||' && tabEig.zeile === 'T15 D18|T19 D12|T19 >24' && tabEig.weg3 === 'T15 D18' && tabEig.weg2 === 'T19 D12' && tabEig.n === 1 && tabEig.dbl === null, JSON.stringify(tabEig));
check('die Zeile traegt den Punkt fuer "angepasst" und der Filter zaehlt ihn',
  (await page.locator('.ft-zeile[data-rest="81"] .ft-punkt.an').count()) === 1 && (await text('[data-action="tab-filter"][data-value="eigene"]')).includes('1'));
await page.locator('[data-action="tab-filter"][data-value="eigene"]').click();
check('Filter "Angepasst" zeigt nur den einen Rest', (await page.locator('.ft-zeile').count()) === 1);
/* Ein Stellwurf braucht alle Darts der Hand; ein Weg ohne Doppel am Ende
   ist ein Fehler. Beides sperrt Uebernehmen. */
await page.locator('[data-action="tab-slot"][data-i="1"]').click();
await page.locator('[data-action="tab-seg"][data-value="S"]').click();
await page.locator('[data-action="tab-pad"][data-value="20"]').click();
check('T15 20 (es bleiben 16 stehen, ein Dart ist noch frei) ist unvollstaendig, Uebernehmen gesperrt',
  (await text('.ft-check')).includes('noch 1 Dart eintragen') && (await page.locator('[data-action="tab-speichern"]').isDisabled()), await text('.ft-check'));
await page.locator('[data-action="tab-pad"][data-value="8"]').click();
check('T15 20 8 (Stellwurf auf 8) geht', (await text('.ft-check')).includes('es bleiben 8 stehen') && !(await page.locator('[data-action="tab-speichern"]').isDisabled()), await text('.ft-check'));
await page.locator('[data-action="tab-slot"][data-i="2"]').click();
await page.locator('[data-action="tab-pad"][data-value=""]').click();
await page.locator('[data-action="tab-slot"][data-i="0"]').click();
await page.locator('[data-action="tab-seg"][data-value="T"]').click();
await page.locator('[data-action="tab-pad"][data-value="T20"]').click();
await page.locator('[data-action="tab-pad"][data-value="T7"]').click();
check('T20 T7 (81 erreicht, aber kein Doppel am Ende) ist ein Fehler, Uebernehmen gesperrt',
  (await text('.ft-check')).includes('der letzte Dart muss ein Doppel sein') && (await page.locator('[data-action="tab-speichern"]').isDisabled()), await text('.ft-check'));
/* Zwei Darts in der Hand: eigener Eintrag nur fuer diesen Teil. */
await page.locator('[data-action="tab-darts"][data-value="2"]').click();
check('bei zwei Darts stehen T19 D12 in den Feldern', (await page.locator('.ft-slot').allInnerTexts()).filter((x) => x.trim() !== '·').join(' ').trim() === 'T19 D12');
await page.locator('[data-action="tab-seg"][data-value="T"]').click();
await page.locator('[data-action="tab-pad"][data-value="T15"]').click();
await page.locator('[data-action="tab-seg"][data-value="D"]').click();
await page.locator('[data-action="tab-pad"][data-value="D18"]').click();
await page.locator('[data-action="tab-speichern"]').click();
await page.waitForTimeout(300);
check('der Eintrag haelt beide Teile', await page.evaluate((id) => window.__dart.profile(id).finish.eigene[81] === 'T15 D18|T15 D18|', dblId));
/* Altbestand: eine frueher gerechnete Tabelle und die Lieblingsgruppe liegen
   noch am Profil, gelten aber nicht mehr - nur die eigenen Eintraege. */
await page.evaluate((id) => { const D = window.__dart, p = D.profile(id); p.dbl = 16; p.finish.gruppen = ['D16']; p.finish.tabelle = { 80: 'T16 D16|T16 D16|T16 >32', 81: 'T17 D15|T17 D15|T17 >30' }; p.finish.tabelleCheckout = { 80: 'T16 D16|T16 D16|T16 >32' }; p.finish.spielweise = 'checkout'; p.finish.stand = Date.now(); D.save(); }, dblId);
check('eine alte gerechnete Tabelle und die Lieblingsgruppe zaehlen nicht mehr: 80 bleibt T20 D10, 81 der eigene Eintrag',
  await page.evaluate((id) => { const ld = window.__dart.lieblingsDoppel(id, { checkout: true }); return window.Checkout.suggest(80, 3, ld).join(' ') === 'T20 D10' && window.Checkout.suggest(81, 3, ld).join(' ') === 'T15 D18' && window.Checkout.suggest(140, 3, ld).join(' ') === 'T20 T20 D10'; }, dblId));
await page.locator('[data-action="tab-standard"]').click();
await page.waitForTimeout(200);
check('"Eigenen Eintrag löschen" nimmt nur den Teil fuer zwei Darts weg', await page.evaluate((id) => window.__dart.profile(id).finish.eigene[81] === 'T15 D18||', dblId));
await page.locator('[data-action="tab-darts"][data-value="3"]').click();
await page.locator('[data-action="tab-standard"]').click();
await page.waitForTimeout(200);
check('danach ist der Rest wieder ganz wie in der ueblichen Tabelle', await page.evaluate((id) => { const f = window.__dart.profile(id).finish; return !f.eigene[81] && window.__dart.finishEigeneAnzahl(window.__dart.profile(id)) === 0 && window.__dart.lieblingsDoppel(id) === null; }, dblId));
await page.locator('[data-action="profil-panel-zu"]').click();
check('"Fertig" schliesst die Tafel', !(await visible('.ft-panel')));
/* Zurueck auf den Grundzustand, damit die folgenden Gruppen ihren gewohnten Stand haben. */
await page.evaluate((id) => { const D = window.__dart, S = D.state(); S.game = null; D.finishGruppenSetzen(D.profile(id), []); D.profile(id).finish = null; D.profile(id).dbl = null; D.setScreen('setup'); D.save(); }, dblId);

});

await gruppe('Liga: Spielplan, Kalender, Zusagen-Hinweis', async () => {
/* Das Trainingsspiel der Gruppe davor verwerfen – im Spiel ist die
   Navigation ja ausgeblendet. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null;
  D.setScreen('setup');
});
await navTo('liga');
check('Liga-Seite oeffnet sich', await visible('#screen-liga'));
check('Liga-Zeile nennt Liga und Saison', (await textKlein('#liga-sub')).includes('liga 5') && (await textKlein('#liga-sub')).includes('saison'));
check('die Liste zeigt die kommenden acht Spieltage', (await page.locator('.liga-spieltag').count()) === 8);
await page.locator('#liga-liste [data-action="liga-saison"]').click();
check('18 Spieltage stehen im Plan', (await page.locator('.liga-spieltag').count()) === 18,
  String(await page.locator('.liga-spieltag').count()));
check('zwei davon sind spielfrei', (await page.locator('.liga-spieltag.frei').count()) === 2);
ersterSpieltag = await page.locator('.liga-spieltag:not(.frei)').first().innerText();
check('der erste Spieltag traegt Datum, Gegner und Ort',
  ersterSpieltag.includes('06.10.') && ersterSpieltag.includes('TSV Dachau') &&
  ersterSpieltag.includes('Bar Sehnsucht'), ersterSpieltag.replace(/\s+/g, ' ').slice(0, 80));
check('Heimspiele sind als Heim markiert', ersterSpieltag.toLowerCase().includes('heim'));
check('der Kalender-Knopf fuer alle Termine sitzt ueber der Liste',
  (await page.locator('#screen-liga [data-action="liga-ical"]:not([data-id])').count()) === 1);
check('links steht gross der naechste Spieltag mit Datum, Gegner und Lokal',
  (await textKlein('#liga-karte')).includes('spieltag 1 von 18 · heim') && (await textKlein('#liga-karte')).includes('tsv dachau') &&
  (await page.locator('#liga-karte .lg-ort').count()) === 1, (await textKlein('#liga-karte')).replace(/\s+/g, ' ').slice(0, 160));
check('die Gegner tragen ihr Logo', (await page.locator('#liga-liste .liga-spieltag .lg-teamlogo').count()) >= 16);
await page.locator('#liga-tabs button[data-tab="training"]').click();
check('Training: DiensDarts links, rechts die Dienstage und das Uebungsspiel gegen zweites Team, Bots oder den naechsten Gegner',
  (await textKlein('#dienstdarts-karte')).includes('diensdarts') && (await page.locator('#uebung-karte [data-action="uebung-start"][data-gegner]').count()) === 3);
await page.locator('#liga-tabs button[data-tab="tabelle"]').click();
/* Tabelle nach Entwurf (Redesign Nov. 2026): Ligawahl, Tabelle mit Logo,
   Aufstieg gruen, unsere Zeile hervorgehoben; Spieltage zum Blaettern;
   rechts die gemeldeten Highlights. Die Einzelrangliste steht seitdem in
   der Statistik (Rangliste). */
check('Tabelle: Ligawahl, neun Teams, unsere Zeile hervorgehoben, Platz 1 und 2 als Aufstieg',
  (await text('#liga-tabelle .lg-ligaknopf')).includes('SDM 4er Liga 5') && (await page.locator('#lt-tabelle .lg-tab-zeile').count()) === 9 &&
  (await page.locator('#lt-tabelle .lg-tab-zeile.wir[data-team="Blink 180"]').count()) === 1 && (await page.locator('#lt-tabelle .lg-tab-zeile.aufstieg').count()) === 2 &&
  (await page.locator('#lt-tabelle .lg-tab-zeile .lg-teamlogo').count()) === 9);
check('Tabelle: Highlights mit Shortlegs, Highfinishes und 180ern, je mit Team und Datum',
  /Shortleg/.test(await text('#lt-highlights')) && /High Finish/.test(await text('#lt-highlights')) && /180 ·/.test(await text('#lt-highlights')) &&
  (await page.locator('#lt-highlights .lh-zeile').count()) >= 3);
check('Tabelle: der Stand der Ligaleitung steht dabei', /Ligaleitung/.test(await text('#lt-stand')));
/* Der Server holt die Ergebnisse der Ligaleitung stuendlich; die App laedt
   js/liga-sdm.js beim Oeffnen des Reiters nach (als <script>, hoechstens
   alle 15 Minuten) und zeichnet neu, wenn sich etwas geaendert hat. Hier
   liefert die Route eine Fassung, in der wir den 4. Spieltag 9:7 gewonnen
   haben - danach wieder die echte Datei, damit der Rest des Tests stimmt. */
{
  const lage = () => page.evaluate(() => ({
    platz: document.querySelector('#lt-tabelle .lg-tab-zeile.wir .rank').textContent, stand: document.querySelector('#lt-stand').textContent,
    zeile: [...document.querySelector('#lt-tabelle .lg-tab-zeile[data-team="Blink 180"]').children].map((t) => t.textContent.trim()).join('|'),
    runde: document.querySelector('#lt-runden').textContent
  }));
  const vorher = await lage();
  const sdmNeu = (() => {
    const fenster = {};
    new Function('window', fs.readFileSync(path.join(ROOT, 'js', 'liga-sdm.js'), 'utf8'))(fenster);
    const sdm = fenster.LIGA_SDM;
    const sp = sdm.spieltage.st04.find((s) => s.heim === 'Blink 180');
    sp.einzel = '9:7'; sp.legs = '21:17';
    sdm.stand = '2099-01-01';
    return 'window.LIGA_SDM = ' + JSON.stringify(sdm) + ';';
  })();
  dateiMock['/js/liga-sdm.js'] = sdmNeu;
  await page.evaluate(() => window.__dart.ligaDatenPruefen(true));
  await page.waitForFunction(() => /01\.01\.2099/.test(document.querySelector('#lt-stand').textContent), null, { timeout: 5000 }).catch(() => {});
  const nachher = await lage();
  check('Nachgeladene Ergebnisse der Ligaleitung: neuer Stand, Sieg am 4. Spieltag in Tabelle und Spieltag',
    /01\.01\.2099/.test(nachher.stand) && /Blink 180[^|]*\|4\|3 · 0 · 1\|/.test(nachher.zeile) && /9 : 7/.test(nachher.runde) && nachher.platz !== vorher.platz, JSON.stringify(nachher));
  delete dateiMock['/js/liga-sdm.js'];
  await page.evaluate(() => window.__dart.ligaDatenPruefen(true));
  await page.waitForFunction((alt) => document.querySelector('#lt-stand').textContent === alt, vorher.stand, { timeout: 5000 }).catch(() => {});
  check('die echte Datei stellt den alten Stand wieder her', (await lage()).stand === vorher.stand && (await lage()).platz === vorher.platz);
  check('Nachladen ohne Aenderung zeichnet nichts neu', await page.evaluate(() => {
    const k = document.querySelector('#lt-tabelle'); window.__dart.ligaDatenPruefen(true);
    return new Promise((r) => setTimeout(() => r(document.querySelector('#lt-tabelle') === k), 800));
  }));
}
/* Spieltage blaettern: Start ist der letzte gespielte. */
{
  const kopf = () => page.evaluate(() => document.querySelector('#lt-runden .lg-runde-kopf b').textContent);
  const vor = await kopf();
  await page.locator('#lt-runden [data-action="liga-runde-blaettern"][data-wert="-1"]').click();
  const zurueck = await kopf();
  check('Spieltage: der letzte gespielte steht da, ein Pfeil blaettert zurueck', /SPIELTAG \d+/.test(vor) && zurueck !== vor && Number(zurueck.replace(/\D/g, '')) === Number(vor.replace(/\D/g, '')) - 1, vor + ' -> ' + zurueck);
}
/* Ein Tipp auf ein Team unserer Liga: die Mannschaftsstatistik. */
await page.locator('#lt-tabelle .lg-tab-zeile[data-team="Treff ma nix"]').click();
check('Tipp auf ein Team der Tabelle oeffnet seine Mannschaftsstatistik', await page.evaluate(() => window.__dart.ui().ligaTab === 'statistik' && window.__dart.ui().ligaTeam === 'Treff ma nix'));
await page.evaluate(() => { const D = window.__dart; D.ui().ligaTeam = 'wir'; D.ui().ligaTab = 'tabelle'; D.render(); });
/* Die Teamseite (Entwurf LigaTeam): Lokal mit Adresse, Spieler, alle Spiele. */
await page.evaluate(() => { const D = window.__dart; D.ui().ligaTeamSeite = { team: 'Blink 180', nr: 5 }; D.render(); });
check('Teamseite: Lokal mit Adresse, Spielerliste, 16 Spiele und 2 spielfrei',
  /Bar Sehnsucht\s*· Amalienstraße 26/.test(await text('#liga-teamseite')) && (await page.locator('#liga-teamseite .lg-sp-zeile').count()) >= 4 &&
  (await page.locator('#liga-teamseite .lg-sp-spiel:not(.frei)').count()) === 16 && (await page.locator('#liga-teamseite .lg-sp-spiel.frei').count()) === 2);
await page.locator('#liga-teamseite .lg-sp-spiel.tap').first().click();
check('ein gespieltes Spiel des Teams oeffnet die 16 Einzel', (await page.locator('#overlay-card .lp2-zeile').count()) === 16);
await page.locator('#overlay-card button[data-action="ov-cancel"]').click();
await page.locator('#liga-teamseite [data-action="liga-team-zu"]').click();
check('zurueck von der Teamseite', !(await visible('#liga-teamseite')) && (await visible('#liga-tabelle')));
/* Eine andere Liga: die Daten kommen vom Server (hier: ohne Konto keine). */
await page.locator('#liga-tabelle [data-action="liga-nr-auf"]').click();
await page.locator('#liga-tabelle [data-action="liga-nr"][data-nr="2"]').click();
await page.waitForFunction(() => !/Lädt/.test(document.getElementById('liga-tabelle').textContent), null, { timeout: 5000 }).catch(() => {});
check('Liga 2 ohne Anmeldung: ein Hinweis statt einer leeren Tabelle', /angemeldet|Verbindung|nicht erreichbar/.test(await text('#liga-tabelle')), (await text('#liga-tabelle')).slice(0, 120));
await page.evaluate(() => { const D = window.__dart; D.ui().ligaNr = 5; D.render(); });
await page.locator('#liga-tabs button[data-tab="plan"]').click();
/* Ohne Server gibt es keine Konten – der Plan bleibt lesbar, das
   Eintragen erklaert sich per Hinweis. */
check('ohne Konto gibt es keinen Eintragen-Knopf',
  (await page.locator('[data-action="liga-zusage"]').count()) === 0);
/* Die iCal-Datei selbst: das Kopf-Icon laedt alle Termine. */
;[ical] = await Promise.all([
  page.waitForEvent('download'),
  page.locator('#screen-liga [data-action="liga-ical"]:not([data-id])').click()
]);
check('die iCal-Datei heisst nach dem Team',
  ical.suggestedFilename() === 'blink180-spielplan.ics');
icalPfad = await ical.path();
icalInhalt = fs.readFileSync(icalPfad, 'utf8');
check('sie enthaelt 16 Termine', (icalInhalt.match(/BEGIN:VEVENT/g) || []).length === 16);
check('mit Datum und Ort des ersten Spieltags',
  icalInhalt.includes('DTSTART;VALUE=DATE:20261006') && icalInhalt.includes('Bar Sehnsucht'));
/* Das Icon am einzelnen Termin laedt nur diesen einen - ein Tipp rechts
   zeigt den Spieltag links gross. */
await ligaTipp('st02');
check('ein Tipp auf einen Spieltag zeigt ihn links gross', (await text('#liga-karte')).includes('Germering'));
await ligaTipp('st01');

/* Der Regeln-Reiter: Udos Regelecke, aufklappbar. */
await page.locator('#liga-tabs button[data-tab="regeln"]').click();
check('der Regeln-Reiter zeigt die Regelecke',
  (await visible('#liga-regeln')) && !(await visible('#liga-plan')));
check('mit FAQ und Regelecke zum Aufklappen', (await page.locator('#liga-regeln details').count()) === 15,
  String(await page.locator('#liga-regeln details').count()));
check('das FAQ beantwortet die Grundfragen', await page.evaluate(() => {
  const t = document.getElementById('liga-regeln').textContent;
  return t.includes('16 Einzel') && t.replace(/\s+/g, ' ').includes('Jedes Spiel beginnt mit dem') && t.includes('N01') &&
    t.includes('Schiedsrichter') && t.includes('Bust') && t.includes('Gastspieler');
}));
check('darunter der Schreiber und das Score-Nachfragen', await page.evaluate(() => {
  // textContent statt innerText: zugeklappte <details> verstecken ihren Text.
  const t = document.getElementById('liga-regeln').textContent;
  return t.includes('Schreiber') && t.includes('40 Rest') && t.includes('wurffertige Haltung');
}));
check('und die Regelwerke sind verlinkt',
  (await page.locator('#liga-regeln .regel-links a').count()) === 3);
await page.locator('#liga-tabs button[data-tab="plan"]').click();
check('zurueck zum Spielplan', await visible('#liga-plan'));

});

await gruppe('DiensDarts und Uebungs-Ligaspiel gegen Bots', async () => {
await page.locator('#liga-tabs button[data-tab="training"]').click();
check('der Trainings-Reiter oeffnet sich',
  (await visible('#liga-training')) && !(await visible('#liga-plan')));
check('DiensDarts nennt Dienstag und die Sehnsucht', await page.evaluate(() => {
  const t = document.getElementById('dienstdarts-karte').textContent;
  return t.includes('DiensDarts') && t.includes('Dienstag') && t.includes('Sehnsucht');
}));
check('das Sehnsucht-Logo haengt an der Karte',
  (await page.locator('#dienstdarts-karte .sehnsucht-logo').count()) === 1);
check('ohne Konto verweist die Umfrage auf die Anmeldung',
  (await text('#dienstdarts-karte')).includes('anmelden'));

check('rechts die naechsten sechs Dienstage', (await page.locator('#uebung-karte .lg-termin').count()) === 6);
/* Das Uebungsspiel gegen Bots: kompletter Liga-Ablauf, aber ohne Wertung. */
await page.locator('[data-action="uebung-start"][data-gegner="bots"]').click();
check('der Aufstellungs-Dialog oeffnet sich', (await text('#overlay-card')).includes('Übungs-Ligaspiel'));
check('Bots mittel sind vorgewaehlt', await page.evaluate(() =>
  document.querySelector('[data-action="uebung-gegner"][data-value="mittel"]').classList.contains('active')));
/* Gegen den naechsten Gegner geht es ueber den Game Day (tests/ligatag-probe.mjs),
   nicht mehr ueber diesen Dialog (Julius 28.11.). */
check('der Dialog bietet nur Team B und Bots, nicht mehr den naechsten Gegner',
  (await page.locator('#overlay-card [data-action="uebung-gegner"][data-value="liga"]').count()) === 0 &&
  (await page.locator('#overlay-card [data-action="uebung-gegner"][data-value="team"]').count()) === 1);
await page.locator('[data-action="uebung-los"]').click();
check('das Uebungsspiel steht wie ein Ligaspiel', (await visible('#screen-tournament')) &&
  await page.evaluate(() => {
    const S = window.__dart.state();
    return S.tour.liga && S.tour.liga.uebung && S.matches.length === 16 &&
      S.matches[0].scheibe === 'S1' && S.matches[1].scheibe === 'S2';
  }));
check('vier Bots stehen als Gegner bereit', await page.evaluate(() =>
  window.__dart.state().profiles.filter((p) => p.bot === 'mittel').length === 4));
check('der Team-Stand ist da wie im echten Ligaspiel', await visible('#la-stand'));

/* Erstes Einzel: der Mensch wirft, dann wirft der Bot von selbst. */
await page.locator('#ligaspiel .la-einzel [data-action="open-match"]').first().click();
await page.evaluate(() => { window.__dart.ui().input = '60'; window.__dart.submitTotal(); });
check('nach dem Menschen ist der Bot dran', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  return D.profile(D.activePlayer(D.activeLeg(m), m)).bot === 'mittel';
}));
await page.waitForFunction(() => {
  const D = window.__dart, m = D.currentMatch();
  return D.activeLeg(m).visits.length >= 2;
}, null, { timeout: 5000 });
check('der Bot hat eine gueltige Aufnahme gebucht', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  const v = D.activeLeg(m).visits[1];
  return v.s >= 0 && v.s <= 180 && !v.b;
}));
check('und der Mensch ist wieder am Wurf', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  return !D.profile(D.activePlayer(D.activeLeg(m), m)).bot;
}));

/* Abbrechen: das Uebungsspiel landet im Archiv, zaehlt aber nirgends
   in der Liga-Wertung. */
await spielVerlassen();
await page.locator('#ligaspiel [data-action="la-einst"]').click();
await page.locator('#overlay-card [data-action="reset"]').click();
await page.locator('[data-action="ov-reset"]').click();
check('das Uebungsspiel liegt als solches im Archiv', await page.evaluate(() =>
  window.__dart.state().history.some((h) => h.liga && h.liga.uebung)));
await ligaStatistik();
check('die Statistik zaehlt das Uebungsspiel nicht: keines seiner Einzel steht in einer Spielreihe', await page.evaluate(() => {
  const D = window.__dart, S = D.state(), ueb = {};
  S.history.forEach((h) => { if (h.liga && h.liga.uebung) (h.matches || []).forEach((m) => { ueb[m.id] = 1; }); });
  return Object.keys(ueb).length > 0 && D.statsCrew().every((p) => D.spielerSpiele(p.id).every((s) => !ueb[s.id]));
}));
/* Aufraeumen: Archiv-Eintrag und Bots weg. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.history = S.history.filter((h) => !(h.liga && h.liga.uebung));
  S.profiles = S.profiles.filter((p) => !p.bot);
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.ui().boardMode = '501';
  D.setScreen('liga');
});
await page.locator('#liga-tabs button[data-tab="plan"]').click();

});

await gruppe('Liga: alle Spiele des Spieltags', async () => {
{
  await navTo('liga');
  await page.evaluate(() => { const D = window.__dart; D.ui().ligaTab = 'plan'; D.ui().ligaWahl = 'st01'; D.render(); });
  {
    const schmal = page.viewportSize().width < 700;
    check('die Liga ist ein eigener Bereich: am Handy hochkant das Logo und die Leiste unten (seit 2.12.), breiter wie die WM nur die Liga-Reiter und der Zurueck-Pfeil statt Logo (13.12.), dazu das Zahnrad',
      (schmal ? (await page.locator('#liga-kopf #nav:not(.hidden)').count()) === 1 && (await visible('#liga-kopf .lg-logo')) && !(await visible('#liga-kopf .lg-zurueck'))
        : !(await visible('#nav')) && (await visible('#liga-kopf .lg-zurueck[data-action="nav"][data-screen="setup"]')) && !(await visible('#liga-kopf .lg-logo')))
      && (await page.locator('#liga-kopf .lg-zum-spiel').count()) === 0 && (await page.locator('#liga-kopf [data-action="liga-einst"]').count()) === 1);
  }
  check('die Liga-Zeile nennt Liga und Saison und traegt die sechs Reiter',
    (await textKlein('#liga-sub')).includes('liga 5') && (await page.locator('#liga-tabs button').count()) === 6);
  check('unsere Spieltag-Karte zeigt keine fremden Spiele mehr', (await page.locator('#liga-karte .lk-runde').count()) === 0);
  const termineMitTag = await page.evaluate(() => window.LIGA_DATEN.liga.termine.filter((t) => t.tag).length);
  check('in der Spieltage-Liste gibt es keinen "Alle Spiele"-Link mehr', (await page.locator('#liga-liste [data-action="liga-runde"]').count()) === 0 && termineMitTag === 16);
  /* Ein Tag nach dem 1. Spieltag: das Spiel vom Bogen (Blink 7:9 Dachau) steht
     rechts mit Stand und "Niederlage" - ohne Link. */
  await ligaHeute('2026-10-07');
  const st01 = page.locator('#liga-liste .liga-spieltag[data-id="st01"] .lt-rechts');
  check('vergangenes Spiel: Stand 7 : 9 und das N-Kästchen statt des Worts', (await st01.evaluate((e) => e.className.includes('fertig'))) &&
    (await st01.locator('b').evaluate((e) => e.textContent)) === '7 : 9' && (await st01.locator('.lt-form.n').evaluate((e) => e.textContent)) === 'N' &&
    !(await st01.evaluate((e) => /Niederlage|Sieg/.test(e.textContent))));
  await ligaHeute('2026-10-01');
  await page.evaluate(() => { const D = window.__dart; D.ui().overlay = { type: 'liga-runde', termin: 'st01' }; D.render(); });
  const zeilen = await page.locator('#overlay-card .lr-zeile').count();
  check('1. Spieltag: fuenf Zeilen - Spielfrei und vier Spiele (das nachgeholte dabei)', zeilen === 5, String(zeilen));
  const rt = await textKlein('#overlay-card');
  check('Spielfrei und Ergebnisse mit Einzel und Legs, das nachgeholte Spiel gewertet (12:4)',
    rt.includes('1. spieltag') && rt.includes('spielfrei') && rt.includes('8:8') && rt.includes('20:20') && rt.includes('9:7') && rt.includes('12:4') && rt.includes('26:10') && !rt.includes('verschoben'));
  check('unser Spiel ist markiert, Spielfrei gedimmt',
    (await page.locator('#overlay-card .lr-zeile.wir').count()) === 1 && (await page.locator('#overlay-card .lr-zeile.frei').count()) === 1);
  /* Treff ma nix - DCO ist die vierte Zeile des 1. Spieltags (nach Spielfrei,
     Haberer - Voodoo und unserem Spiel, das jetzt auch seine Einzel hat). */
  await page.locator('#overlay-card [data-action="liga-partien"][data-i="3"]').click();
  check('ein Tipp auf Treff ma nix - DCO zeigt die 16 Einzel', (await visible('#overlay-card')) && (await page.locator('#overlay-card .lp2-zeile').count()) === 16);
  const lp = await textKlein('#overlay-card');
  /* Michael Rogge fuehrt die Ligaleitung seit 10.11. als festen Spieler (vorher Gast). */
  check('mit Spieltag, Lokal und Highlights',
    lp.includes('michael rogge') && lp.includes('1. spieltag') && lp.includes('fiakerstüberl') && lp.includes('alex heuwald') && lp.includes('180'));
  check('Sieger je Einzel hervorgehoben: 9 Heim-, 7 Gast-Siege',
    (await page.locator('#overlay-card .lp2-zeile .lp2-n:not(.rechts).sieg').count()) === 9 && (await page.locator('#overlay-card .lp2-zeile .lp2-n.rechts.sieg').count()) === 7);
  await page.keyboard.press('Escape');
  check('Escape schliesst den Dialog', !(await visible('#overlay-card')));
  await page.evaluate(() => { const D = window.__dart; D.ui().ligaWahl = null; D.render(); });
  await page.locator('#liga-tabs button[data-tab="tabelle"]').click();
  /* Unter der Tabelle ein Spieltag zum Blaettern: hier der 2. (Index 1). */
  await page.evaluate(() => { const D = window.__dart; D.ui().ligaRunde = { nr: 5, i: 1 }; D.render(); });
  check('Spieltag 2 unter der Tabelle: vier Spiele, spielfrei genannt',
    /SPIELTAG 2/.test(await text('#lt-runden')) && (await page.locator('#lt-runden .lg-paar').count()) === 4 && /spielfrei/.test(await text('#lt-runden')));
  check('2. Spieltag: unser Spiel mit 6 : 10, als unseres markiert',
    (await text('#lt-runden')).includes('6 : 10') && (await page.locator('#lt-runden .lg-paar.wir').count()) === 1);
  await page.locator('#liga-tabs button[data-tab="plan"]').click();
}

});

await gruppe('Liga: unsere Seite im Einzel haengt nicht an der Aufstellung', async () => {
/* Ein Ligaspiel im Archiv, in dem ein Einzel einem Spieler gehoert, den die
   Aufstellung nicht kennt (nachgetragener Wechsel) - einmal als Heim-,
   einmal als Auswaertsspiel. Sein verlorenes Einzel darf kein Sieg werden. */
wechselProbe = await page.evaluate(() => {
  const D = window.__dart;
  const wir = ['w1', 'w2', 'w3', 'w4'], sie = ['g1', 'g2', 'g3', 'g4'], neu = 'w5_nachtrag';
  const leg = (sieger, verlierer) => ({ start: 501, winner: sieger, visits: [{ p: sieger, s: 180, d: 3, b: false, c: false, rest: 321 }, { p: verlierer, s: 60, d: 3, b: false, c: false, rest: 441 }, { p: sieger, s: 180, d: 3, b: false, c: false, rest: 141 }, { p: verlierer, s: 60, d: 3, b: false, c: false, rest: 381 }, { p: sieger, s: 141, d: 3, b: false, c: true, rest: 0 }] });
  const bau = (heim) => {
    const paare = [[0,0],[1,1],[2,2],[3,3],[0,1],[1,0],[2,3],[3,2],[2,0],[3,1],[1,2],[0,3],[3,0],[2,1],[0,2],[1,3]];
    const matches = paare.map((pr, i) => {
      let u = wir[pr[heim ? 0 : 1]], g = sie[pr[heim ? 1 : 0]];
      if (i === 3) u = neu;                           // H4/G4 spielte der Nachtrag ...
      const sieger = i === 3 ? g : u;                 // ... und verlor; alle anderen gewinnen wir
      const verlierer = sieger === u ? g : u;
      const p = heim ? [u, g] : [g, u];
      return { id: 'e' + i, round: 1, p, starter: p[0], legs: [leg(sieger, verlierer), leg(sieger, verlierer)], done: true, winner: sieger, at: 1 };
    });
    return { id: 'probe' + (heim ? 'H' : 'A'), at: 1, lineup: wir.concat(sie), settings: { start: 501, bestOf: 3 }, matches,
      liga: { terminId: 'probe', nr: 99, gegner: 'Probe', heim, wir: wir.slice(), sie: sie.slice(),
        heimSpieler: heim ? wir.slice() : sie.slice(), gastSpieler: heim ? sie.slice() : wir.slice(), ort: '', tag: '' } };
  };
  const hH = bau(true), hA = bau(false);
  const eH = D.ligaErgebnisAus(hH), eA = D.ligaErgebnisAus(hA);
  return { eH, eA, wirH: hH.liga.wir.indexOf(neu) >= 0 && hH.liga.heimSpieler.indexOf(neu) >= 0 && hH.liga.gastSpieler.indexOf(neu) < 0,
    wirA: hA.liga.wir.indexOf(neu) >= 0 && hA.liga.gastSpieler.indexOf(neu) >= 0 && hA.liga.heimSpieler.indexOf(neu) < 0 };
});
check('Heimspiel: das verlorene Einzel des Nachtrags zaehlt den Gegnern (15:1)', wechselProbe.eH.wirS === 15 && wechselProbe.eH.sieS === 1, JSON.stringify(wechselProbe.eH));
check('Auswaertsspiel: ebenso (15:1)', wechselProbe.eA.wirS === 15 && wechselProbe.eA.sieS === 1, JSON.stringify(wechselProbe.eA));
check('der Nachtrag steht danach in der Aufstellung und in der richtigen Bogen-Liste', wechselProbe.wirH && wechselProbe.wirA);

});

await gruppe('Liga-Tabelle: aus allen Spieltag-Ergebnissen berechnet', async () => {
await page.locator('#liga-tabs button[data-tab="tabelle"]').click();
check('der Tabellen-Reiter oeffnet sich',
  (await visible('#liga-tabelle')) && !(await visible('#liga-plan')));
check('alle neun Teams der Liga stehen vorbefuellt drin',
  (await page.locator('#lt-tabelle .lg-tab-zeile').count()) === 9,
  String(await page.locator('#lt-tabelle .lg-tab-zeile').count()));
check('Blink 180 ist hervorgehoben', await page.evaluate(() => {
  const z = document.querySelector('#lt-tabelle .lg-tab-zeile.wir');
  return !!z && z.textContent.includes('Blink 180');
}));
/* Die Zeilen sind die aus allen Ergebnissen der Ligaleitung gerechneten
   (LIGA_DATEN.tabelleAus) - die Zahlen wandern mit jedem Import, die Regeln
   nicht: Punkte fallend, bei Gleichstand die Leg-Differenz. */
ltZeilen = await page.evaluate(() => [...document.querySelectorAll('#lt-tabelle .lg-tab-zeile')].map((r) => {
  const c = r.children, sun = c[4].textContent.split('·').map((s) => s.trim());
  return [c[0].textContent.trim(), c[2].firstChild.textContent.trim(), c[3].textContent.trim(), sun[0], sun[1], sun[2], c[6].textContent.trim(), c[5].textContent.trim(), c[7].textContent.trim()].join('|');
}));
ltSoll = await page.evaluate(() => {
  const D = window.LIGA_DATEN; const tab = D.tabelleAus(D.spieltage, D.teams);
  return { zeilen: tab.zeilen.map((z, i) => [i + 1, z.team, z.spiele, z.g, z.u, z.v, z.legs, z.einzel, z.punkte].join('|')), spiele: tab.spiele };
});
ltPunkte = ltZeilen.map((z) => Number(z.split('|')[8]));
ltLegDiff = ltZeilen.map((z) => { const l = z.split('|')[6].split(':'); return Number(l[0]) - Number(l[1]); });
check('die Tabelle zeigt genau die gerechneten Zeilen aller neun Teams',
  ltZeilen.length === 9 && ltZeilen.join(' / ') === ltSoll.zeilen.join(' / '), ltZeilen.join(' / '));
check('Punkte fallend, bei gleichen Punkten die bessere Leg-Differenz zuerst',
  ltZeilen.every((z, i) => !i || ltPunkte[i] < ltPunkte[i - 1] || (ltPunkte[i] === ltPunkte[i - 1] && ltLegDiff[i] <= ltLegDiff[i - 1])), ltZeilen.join(' / '));
check('Blink 180 steht mit mindestens drei Spielen und Siegen drin (1., 2., 3. Spieltag der Ligaleitung)',
  ltZeilen.some((z) => { const t = z.split('|'); return t[1] === 'Blink 180' && Number(t[2]) >= 3 && Number(t[3]) >= 2; }), ltZeilen.join(' / '));
check('der Stand nennt die Regeln und die Ligaleitung als Quelle',
  /steigen auf/.test(await text('#lt-stand')) && /Ligaleitung/.test(await text('#lt-stand')), await text('#lt-stand'));
check('mit den Spalten des Entwurfs (SP, S · U · N, Einzel, Legs, Pkt)', await page.evaluate(() =>
  [...document.querySelectorAll('#liga-tabelle .lg-tab-kopf span')].map((s) => s.textContent).join(',') === '#,,TEAM,SP,S · U · N,EINZEL,LEGS,PKT'));
await page.locator('#liga-tabs button[data-tab="plan"]').click();

});

await gruppe('Buergerlicher Name im Profil', async () => {
await navTo('players');
await profilOeffnen('#players-list .player-card:has-text("Lenas")');
await page.locator('.pa-rechts [data-action="edit-current-profile"]').click();
check('"Profil bearbeiten" oeffnet die Flaeche mit je einem Feld fuer Vor- und Nachnamen',
  await visible('.pe-panel') &&
  (await page.locator('.pe-panel [data-role="profile-vor"]').count()) === 1 &&
  (await page.locator('.pe-panel [data-role="profile-nach"]').count()) === 1);
await page.locator('[data-role="profile-vor"]').fill('Lena');
await page.locator('[data-role="profile-nach"]').fill('Musterfrau');
await page.locator('[data-action="pe-speichern"]').click();
check('der volle Name ist gespeichert', await page.evaluate(() =>
  window.__dart.state().profiles.find((p) => p.name === 'Lenas').voll === 'Lena Musterfrau'));
check('die Flaeche ist danach zu', !(await visible('.pe-panel')));

/* Entwurf "Profil bearbeiten" / "Foto anpassen": Kuerzel, Avatar-Farbe,
   Wurfhand, Foto mit Ausschnitt und Zoom. */
});

await gruppe('Profil bearbeiten: Kuerzel, Farbe, Wurfhand, Foto anpassen', async () => {
await page.locator('.pa-rechts [data-action="edit-current-profile"]').click();
check('die Flaeche zeigt Spielername, Kuerzel, Avatar-Farben und Wurfhand',
  (await page.locator('.pe-panel [data-role="profile-name"]').count()) === 1 &&
  (await page.locator('.pe-panel [data-role="pe-kuerzel"]').count()) === 1 &&
  (await page.locator('.pe-panel [data-action="pe-farbe"]').count()) === 12 &&
  (await page.locator('.pe-panel [data-action="pe-hand"]').count()) === 2);
check('ohne Konto gibt es kein E-Mail-Feld', (await page.locator('.pe-panel [data-role="pe-email"]').count()) === 0);
await page.locator('[data-role="pe-kuerzel"]').fill('LM');
await page.locator('[data-action="pe-hand"][data-value="L"]').click();
await page.locator('[data-action="pe-farbe"][data-hue="355"]').click();
/* Foto anpassen: ein Testbild kommt direkt in die Flaeche (so wie es die
   Galerie liefern wuerde), dann Zoom und Uebernehmen. */
await page.locator('[data-action="pe-foto"]').click();
check('"Foto ändern" oeffnet die Flaeche Foto anpassen, noch ohne Bild',
  await visible('.pf-panel') && (await page.locator('[data-action="foto-ok"]').isDisabled()) &&
  (await page.locator('[data-action="foto-kamera"]').count()) === 1 && (await page.locator('[data-action="foto-galerie"]').count()) === 1);
await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d');
  x.fillStyle = '#2f7fa8'; x.fillRect(0, 0, 600, 400); x.fillStyle = '#ffd36b'; x.fillRect(280, 180, 40, 40);
  window.__dart.fotoAusDataUrl(c.toDataURL('image/png'));
});
await page.waitForSelector('.pf-bild', { timeout: 10000 });
await page.waitForSelector('.pf-vor-bild', { timeout: 10000 });
check('das Bild liegt im Ausschnitt, die Vorschau zeigt den Kreis in drei Groessen',
  (await page.locator('.pf-vor-bild').count()) === 3);
zoomVor = await page.evaluate(() => document.querySelector('.pf-bild').getBoundingClientRect().width);
await page.locator('[data-action="foto-zoom"][data-d="10"]').click();
zoomNach = await page.evaluate(() => document.querySelector('.pf-bild').getBoundingClientRect().width);
check('Plus zoomt das Bild', zoomNach > zoomVor, zoomVor + ' -> ' + zoomNach);
await page.locator('[data-action="foto-ok"]').click();
check('Uebernehmen fuehrt zurueck in die Flaeche Profil bearbeiten, mit dem neuen Bild',
  await visible('.pe-panel') && (await page.locator('.pe-av .av[style*="background-image"]').count()) === 1);
await page.locator('[data-action="pe-speichern"]').click();
peNach = await page.evaluate(() => { const p = window.__dart.state().profiles.find((x) => x.name === 'Lenas'); return { k: p.kuerzel, h: p.hue, w: p.wurfhand, av: typeof p.avatar === 'string' && p.avatar.indexOf('data:image/jpeg') === 0 && p.avatar.length > 1000 }; });
check('Speichern schreibt Kuerzel, Farbe, Wurfhand und das zugeschnittene Foto an den Spieler',
  peNach.k === 'LM' && peNach.h === 355 && peNach.w === 'L' && peNach.av, JSON.stringify(peNach));
check('der Ausweis zeigt das Foto', (await page.locator('#profile-detail .pa-av .av[style*="background-image"]').count()) === 1);
await page.locator('.pa-rechts [data-action="edit-current-profile"]').click();
await page.locator('[data-action="pe-foto-weg"]').click();
await page.locator('[data-action="pe-speichern"]').click();
check('"Entfernen" nimmt das Foto weg, das Kuerzel steht im Avatar',
  await page.evaluate(() => { const p = window.__dart.state().profiles.find((x) => x.name === 'Lenas'); return p.avatar === null; }) &&
  (await text('#profile-detail .pa-av .av')).trim() === 'LM');
await navTo('liga');

/* ---------- Ligaspiel-Modus: der Spielberichtsbogen als Spielplan ---------- */

});

await gruppe('Ligaspiel: 16 Einzel nach Spielberichtsbogen', async () => {
await ligaSpielStarten();
check('die Aufstellung oeffnet sich', (await text('#overlay-card')).includes('Ligaspiel'));
check('unsere vier Positionen sind vorbelegt',
  (await page.locator('[data-role="liga-pos"]').count()) === 4);
/* Ohne Gegner geht es nicht los. */
await page.locator('[data-action="liga-los"]').click();
check('ohne Gegnernamen gibt es eine Ansage', (await text('#overlay-card')).includes('vier Gegner'));
for (let i = 0; i < 4; i++) {
  await page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Dachau');
  await page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill(String(i + 1));
}
await page.locator('[data-action="liga-los"]').click();
check('das Ligaspiel steht', await visible('#screen-tournament'));
check('der Kopf sagt Ligaspiel', (await text('#ligaspiel h1')).toLowerCase().includes('ligaspiel'));
check('16 Einzel in 4 Durchgaengen', await page.evaluate(() => {
  const M = window.__dart.state().matches;
  return M.length === 16 && M.filter((m) => m.round === 4).length === 4;
}));
check('der Team-Stand steht statt der Tabelle',
  (await visible('#la-stand')) && !(await page.locator('#screen-tournament .standings').isVisible()));
check('die Gegner sind als Gaeste angelegt', await page.evaluate(() => {
  return window.__dart.state().profiles.filter((p) => p.gast && p.name.indexOf('Dachau ') === 0).length === 4;
}));
check('jede Begegnung traegt ihre H/G-Kennungen',
  (await page.locator('#ligaspiel .la-einzel .la-pos').count()) === 32,
  String(await page.locator('#ligaspiel .la-einzel .la-pos').count()));
check('im Liga-Kontext steht der buergerliche Name statt des Spitznamens (kurz, voll im Titel)',
  (await text('#ligaspiel')).includes('Lena Mu.') && (await page.locator('#ligaspiel .la-name[title="Lena Musterfrau"]').count()) === 4);

/* Erstes Einzel: es wird ausgebullt (SWO Punkt 8, Oktober 2026) -
   hier gewinnt der Heimspieler das Ausbullen und wirft an. */
await page.locator('#ligaspiel .la-einzel [data-action="open-match"]').first().click();
check('erst das Ausbullen, noch kein Anwerfer', (await visible('#screen-bulloff')) &&
  await page.evaluate(() => !window.__dart.currentMatch().starter));
await ligaAusbullen();
check('danach auf dem Spielbildschirm', await visible('#screen-game'));
check('der Gewinner des Ausbullens wirft das erste Leg an', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  return m.starter === m.p[0] && D.activePlayer(D.activeLeg(m), m) === m.p[0];
}));
/* Ein Einzel im Schnelldurchlauf: der Anwurf wechselt je Leg, also gewinnt
   immer der Anwerfer – Heim, Gast, Heim: 2:1 fuer unseren Spieler. */
visit = (n) => page.evaluate((v) => {
  window.__dart.ui().input = String(v);
  window.__dart.submitTotal();
}, n);
for (let leg = 0; leg < 3; leg++) {
  await visit(180);
  if (leg === 0) {
    check('keine 180er-Feier mitten im Ligaspiel',
      await page.evaluate(() => !document.querySelector('.feier.an')));
  }
  await visit(41);
  await visit(180); await visit(41);
  await visit(141);
  await coDarts();
  if (await page.locator('#overlay-card [data-action="ov-next-leg"]').count()) {
    await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
  }
}
check('das Einzel ist entschieden', await page.evaluate(() => window.__dart.currentMatch().done));
check('unser Heimspieler hat es 2:1 gewonnen', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  return m.winner === m.p[0];
}));
/* Zurueck zur Uebersicht (ueber die Statistik, wie am Abend auch). */
await page.locator('#overlay-card [data-action="ende-uebersicht"]').click();
check('der Team-Stand zaehlt 1:0 und Legs 2:1', await page.evaluate(() => {
  const t = document.getElementById('la-stand').innerText.replace(/\s+/g, ' ');
  return t.includes('Legs 2 : 1') && t.includes('1 von 16 Einzel');
}));
check('die 180er stehen bei den Highlights', await page.evaluate(() =>
  [...document.querySelectorAll('#ligaspiel .la-hl-kachel small')].some((e) => e.textContent.trim() === '180')));
check('gross stehen die Punkte: ein gewonnenes Einzel = 1:0', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#la-stand .lg-zahl')].map((e) => e.textContent.trim());
  return z.join(':') === '1:0';
}));
await page.keyboard.down('NumpadMultiply');
check('"*" gedrueckt halten zeigt im Ligaspiel den Zwischenstand gross', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; const t = document.getElementById('overlay-card').textContent;
  return !!o && o.type === 'team-stand' && t.includes('Zwischenstand') && t.includes('1 von 16 gespielt');
}));
await page.keyboard.down('NumpadMultiply');
check('die Tastenwiederholung beim Halten laesst ihn stehen', await page.evaluate(() => { const o = window.__dart.ui().overlay; return !!o && o.type === 'team-stand'; }));
await page.keyboard.up('NumpadMultiply');
check('Loslassen von "*" blendet ihn aus (Julius 28.11.)', await page.evaluate(() => !window.__dart.ui().overlay));
check('jedes Einzel traegt seine Scheibe', await page.evaluate(() => {
  const M = window.__dart.state().matches;
  return M[0].scheibe === 'S1' && M[1].scheibe === 'S2';
}));

});

await gruppe('Kampflos nach SWO: nicht gestellter Spieler', async () => {
check('offene Einzel bieten kampflos an (Tipp auf die Namen)',
  (await page.locator('#ligaspiel [data-action="liga-kampflos"]').count()) === 15,
  String(await page.locator('#ligaspiel [data-action="liga-kampflos"]').count()));
const woId = await page.evaluate(() => window.__dart.state().matches[1].id);
await page.locator(`#ligaspiel .la-namen[data-action="liga-kampflos"][data-id="${woId}"]`).click({ position: { x: 30, y: 12 } });
check('der Dialog fragt, wer nicht antritt', (await text('#overlay-card')).toLowerCase().includes('kampflos'));
check('W.O. geht erst, wenn feststeht, wer fehlt', await page.locator('[data-action="liga-kampflos-wer"]').isDisabled());
/* Der Gast (zweite Karte) fehlt - unser Heimspieler gewinnt 2:0 ohne Wurf. */
await page.locator('[data-action="la-wo-wahl"]').nth(1).click();
check('der Dialog sagt, was daraus folgt', (await text('#overlay-card')).includes('bekommt das Einzel'));
await page.locator('[data-action="liga-kampflos-wer"]').click();
check('das Einzel ist ohne einen einzigen Wurf gewertet', await page.evaluate(() => {
  const m = window.__dart.state().matches.find((x) => x.kampflos);
  return !!m && m.done && m.legs.length === 0;
}));
check('der Stand zaehlt es voll: 2:0 Punkte und Legs 4:1', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#la-stand .lg-zahl')].map((e) => e.textContent.trim());
  const t = document.getElementById('la-stand').innerText.replace(/\s+/g, ' ');
  return z.join(':') === '2:0' && t.includes('Legs 4 : 1');
}));
check('am gewerteten Einzel steht w.o. zum Aendern', (await text(`#ligaspiel .la-erg[data-action="liga-kampflos"][data-id="${woId}"]`)).includes('w.o.'));
/* Und die Wertung laesst sich zuruecknehmen ... */
await page.locator(`#ligaspiel .la-erg[data-action="liga-kampflos"][data-id="${woId}"]`).click();
await page.locator('[data-action="liga-kampflos-zurueck"]').click();
check('zurueckgenommen: wieder 1:0 Punkte und das Einzel offen', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#la-stand .lg-zahl')].map((e) => e.textContent.trim());
  return z.join(':') === '1:0' && !window.__dart.state().matches.some((x) => x.kampflos);
}));
/* ... und fuer den Spielbericht gleich wieder eintragen. */
await page.locator(`#ligaspiel .la-namen[data-action="liga-kampflos"][data-id="${woId}"]`).click({ position: { x: 30, y: 12 } });
await page.locator('[data-action="la-wo-wahl"]').nth(1).click();
await page.locator('[data-action="liga-kampflos-wer"]').click();

/* Ohne Finish-Hilfen (Voreinstellung): im Einzel gibt es keine Finish-Leiste –
   der Schreiber darf das Doppel ja nicht ansagen (WDF 3.08). */
await page.locator('#ligaspiel .la-einzel [data-action="open-match"]').first().click();
await ligaAusbullen();
check('Liga-konform: keine Finish-Felder im Einzel', (await page.locator('#scoreboard .pcard .pfelder .fk').count()) === 0);
await spielVerlassen();
/* Das Oeffnen hat ein leeres Leg angelegt - der w.o.-Knopf muss bleiben,
   solange kein echter Wurf gefallen ist (15 = 14 offene + 1x aendern). */
check('ein nur angetipptes Einzel laesst sich weiter kampflos werten',
  (await page.locator('#ligaspiel [data-action="liga-kampflos"]').count()) === 15,
  String(await page.locator('#ligaspiel [data-action="liga-kampflos"]').count()));

/* Unterschrift ins Feld malen (Nachmeldung, Spielbericht). */
malen = async () => {
  await page.locator('#signatur').scrollIntoViewIfNeeded();
  const box = await page.locator('#signatur').boundingBox();
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.15 + i * 0.05), box.y + box.height * (0.6 - Math.sin(i) * 0.2));
  await page.mouse.up();
};

/* Spielerwechsel: nur auf derselben Position, Gegner als neuer Gast. */
await page.locator('#ligaspiel [data-action="roster-change"]').click();
check('der Wechsel-Dialog zeigt alle acht Positionen',
  (await page.locator('#overlay-card [data-action="liga-wechsel-pos"]').count()) === 8);
await page.locator('[data-action="liga-wechsel-pos"][data-seite="G"][data-pos="1"]').click();
await page.locator('[data-action="la-wechsel-neu-name"]').click();
await page.locator('[data-role="liga-neu-name"]').fill('Dachau');
await page.locator('[data-role="liga-neu-nach"]').fill('Ersatz');
await page.locator('[data-action="liga-wechsel-ok"]').click();
check('der Ersatz steht auf G2 und das Team zaehlt fuenf', await page.evaluate(() => {
  const lg = window.__dart.state().tour.liga;
  return window.__dart.profile(lg.posG[1]).name === 'Dachau Ersatz' && lg.gastSpieler.length === 5;
}));
check('alle offenen G2-Einzel gehoeren jetzt dem Ersatz', await page.evaluate(() => {
  const S = window.__dart.state();
  return S.matches
    .filter((m) => m.posPaar && m.posPaar[1] === 1 && !m.done && !m.legs.some((l) => l.visits.length))
    .every((m) => window.__dart.profile(m.p[1]).name === 'Dachau Ersatz');
}));
/* Ein spontaner Name ist eine Nachmeldung: das Formular folgt sofort, das
   Team steht fest, die Person belegt keinen neuen Platz. */
check('der spontane Ersatz landet direkt im Nachmelde-Bogen', (await textKlein('#overlay-card h3')).includes('spieler nachmelden') &&
  (await page.locator('[data-role="nm-nach"]').inputValue()) === 'Ersatz');
check('das Team steht fest und die Infozeile nennt G5 (fuenfter Name auf dem Bogen)', (await page.locator('[data-action="nm-wahl"][data-feld="team"]').count()) === 0 &&
  (await text('#overlay-card .la-info')).includes('steht als G5'), await text('#overlay-card .la-info'));
await page.keyboard.press('Escape');
check('Escape schliesst die Nachmeldung nicht', await page.evaluate(() => !!document.querySelector('#overlay-card [data-action="nm-weiter"]')));
await page.reload(); await page.waitForFunction(() => window.__dart);
check('nach einem Neuladen ist die Nachmeldung wieder offen, mit demselben Spieler', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; const lg = window.__dart.state().tour.liga;
  return !!o && o.type === 'nachmeldung' && o.draft.id === lg.posG[1] && o.draft.teamFest && !!o.draft.wechsel;
}));
fuellIds = await page.evaluate(() => {
  const S = window.__dart.state(); const lg = S.tour.liga;
  const frei = [1, 2, 3].map((i) => ({ id: 'fuell' + i, name: 'Füller ' + i, voll: 'Füller ' + i, avatar: null, hue: 100 + i, created: Date.now(), gast: true }));
  frei.forEach((p) => { S.profiles.push(p); lg.gastSpieler.push(p.id); });
  return frei.map((p) => p.id);
});
check('(Vorbereitung) das Gastteam ist mit acht Namen voll', await page.evaluate(() => window.__dart.state().tour.liga.gastSpieler.length === 8));
await page.locator('[data-action="nm-wahl"][data-feld="g"][data-value="m"]').click();
await malen();
await page.locator('[data-action="nm-weiter"]').click();
check('die 8er-Grenze sperrt den nicht, der schon auf dem Bogen steht', await page.evaluate(() => {
  const lg = window.__dart.state().tour.liga;
  const n = lg.nachmeldungen || [];
  return n.length === 1 && n[0].id === lg.posG[1] && n[0].team === 'G' && !!n[0].unterschrift;
}));
await page.evaluate((ids) => {
  const S = window.__dart.state(); const lg = S.tour.liga;
  lg.gastSpieler = lg.gastSpieler.filter((id) => !ids.includes(id));
  S.profiles = S.profiles.filter((p) => !ids.includes(p.id));
  window.__dart.save();
}, fuellIds);
check('der Hinweis sagt, dass der Spieler eingewechselt ist', (await text('#overlay-card')).includes('eingewechselt'));
await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
/* "Wechsel zuruecknehmen": der Ausgewechselte kommt zurueck, der Name verschwindet wieder. */
vorG3 = await page.evaluate(() => { const S = window.__dart.state(); return { id: S.tour.liga.posG[2], profile: S.profiles.length }; });
await page.locator('#ligaspiel [data-action="roster-change"]').click();
await page.locator('[data-action="liga-wechsel-pos"][data-seite="G"][data-pos="2"]').click();
await page.locator('[data-action="la-wechsel-neu-name"]').click();
await page.locator('[data-role="liga-neu-name"]').fill('Zweiter');
await page.locator('[data-role="liga-neu-nach"]').fill('Ersatz');
await page.locator('[data-action="liga-wechsel-ok"]').click();
check('der zweite Ersatz steht vorerst auf G3', await page.evaluate(() => window.__dart.profile(window.__dart.state().tour.liga.posG[2]).name === 'Zweiter Ersatz'));
await page.locator('[data-action="nm-abbrechen"]').click();
check('Wechsel zuruecknehmen stellt G3 wieder her und entfernt den Namen', await page.evaluate((vor) => {
  const S = window.__dart.state(); const lg = S.tour.liga;
  return lg.posG[2] === vor.id && lg.gastSpieler.length === 5 && S.profiles.length === vor.profile &&
    !S.profiles.some((p) => p.name === 'Zweiter Ersatz') &&
    S.matches.filter((m) => m.posPaar && m.posPaar[1] === 2 && !m.done).every((m) => m.p[1] === vor.id);
}, vorG3), JSON.stringify(await page.evaluate(() => ({ g: window.__dart.state().tour.liga.posG, n: window.__dart.state().tour.liga.gastSpieler.length }))));
check('danach steht wieder der Wechsel-Dialog', (await page.locator('#overlay-card [data-action="liga-wechsel-pos"]').count()) === 8);
await page.locator('#overlay-card [data-action="ov-cancel"]').click();

/* Der Spielbericht (Entwurf "Liste 13"): Karten am Bildschirm, Udos Bogen dahinter. */
await page.locator('#la-fuss [data-action="liga-bericht"]').click();
check('der Spielbericht oeffnet sich', await visible('#screen-bericht') && await visible('#la-bericht'));
check('die Karten zeigen alle 16 Einzel, Endergebnis, Highlights und Seite 2', (await page.locator('#la-bericht [data-bkf^="einzel-"]').count()) === 16 &&
  (await textKlein('#la-bericht')).includes('endergebnis') && (await textKlein('#la-bericht')).includes('highlights') && (await textKlein('#la-bericht')).includes('seite 2/2'));
check('nach einem Wechsel steht die echte Bogennummer im Einzel (G5 statt G2)', await page.evaluate(() =>
  document.getElementById('bericht-blatt').textContent.includes('– G5')));
check('die eingewechselte Nummer ist eingekreist (Wunsch Ligaleitung), die anderen nicht', await page.evaluate(() => {
  const k = [...document.querySelectorAll('#bericht-blatt th[data-plan] .b-wechsel')].map((e) => e.textContent);
  return k.length > 0 && k.every((t) => t === 'G5') && !!document.querySelector('#bericht-blatt .b-klein .b-wechsel');
}));
check('auch eine Handkorrektur der Einzel-Bezeichnung wird eingekreist (in Karte und Bogen)', await page.evaluate(async () => {
  const th = document.querySelector('#bericht-blatt th[data-plan="1|1"]');
  const tippe = async (txt) => {
    const f = document.querySelector('#la-bericht [data-bkf="' + th.getAttribute('data-kf') + '"]');
    f.focus(); f.textContent = txt; f.dispatchEvent(new Event('input', { bubbles: true })); f.blur();
    await new Promise((r) => setTimeout(r, 450));
  };
  await tippe('H5 – G1');
  const karte = document.querySelector('#la-bericht [data-bkf="' + th.getAttribute('data-kf') + '"]');
  const ok = th.querySelectorAll('.b-wechsel').length === 1 && th.querySelector('.b-wechsel').textContent === 'H5' &&
    karte.querySelectorAll('.la-b-wechsel').length === 1 && karte.querySelector('.la-b-wechsel').textContent === 'H5';
  await tippe('H1 – G1');
  return ok && !th.querySelector('.b-wechsel');
}));
check('mit den 16 Einzeln in Bogen-Reihenfolge', await page.evaluate(() => {
  const t = document.getElementById('bericht-blatt').textContent;
  return t.includes('H1 – G1') && t.includes('H3 – G1') && t.includes('H2 – G4');
}));
check('Ergebnis je Einzel wie auf dem Bogen: 1 : 0 / 0 : 1, Summe im Endergebnis', await page.evaluate(() => {
  const D = window.__dart, M = D.state().matches;
  const zeilen = [...document.querySelectorAll('.b-einzel tr')].slice(1);
  const ok = M.every((m, i) => {
    const erg = zeilen[i].querySelectorAll('td')[1].textContent.trim();
    if (!m.done) return erg === ':';
    return erg === (m.winner === m.p[0] ? '1 : 0' : '0 : 1');
  });
  const h = M.filter((m) => m.done && m.winner === m.p[0]).length, g = M.filter((m) => m.done && m.winner === m.p[1]).length;
  const ende = document.querySelectorAll('.b-ende td')[1].textContent.trim();
  return ok && ende === h + ' : ' + g && M.some((m) => m.done);
}));
check('jeder Spieler beider Teams spielt 2x an S1 und 2x an S2', await page.evaluate(() => {
  const M = window.__dart.state().matches;
  return [0, 1].every((s) => [0, 1, 2, 3].every((p) =>
    M.filter((m) => m.posPaar[s] === p && m.scheibe === 'S1').length === 2 &&
    M.filter((m) => m.posPaar[s] === p && m.scheibe === 'S2').length === 2));
}));
check('das kampflose Einzel traegt den w.o.-Vermerk', await page.evaluate(() => {
  const t = document.getElementById('bericht-blatt').textContent.replace(/\s+/g, ' ');
  return t.includes('2 : 0 w.o.');
}));
check('der Nachname aus dem Profil steht getrennt im Bogen', await page.evaluate(() => {
  const t = document.getElementById('bericht-blatt').textContent;
  return t.includes('Musterfrau');
}));
check('die Highlights stehen in Udos Form', await page.evaluate(() => {
  const t = document.getElementById('bericht-blatt').textContent;
  return t.includes('Lena Musterfrau 180') && !t.includes('Lenas 180') && t.includes('141 Finish');
}));
check('das Blatt laesst sich Feld fuer Feld korrigieren',
  (await page.locator('#bericht-blatt [contenteditable]').count()) > 40 && (await page.locator('#la-bericht [contenteditable="true"]').count()) > 40);
check('die eingewechselte Bogennummer ist auch in den Karten eingekreist', (await page.locator('#la-bericht .la-b-paarung .la-b-wechsel').count()) > 0);

});

await gruppe('Spielbericht: beide TCs unterschreiben am iPad, dann Versand als PDF', async () => {
{
  check('oben steht Unterschreiben statt Drucken',
    await visible('#screen-bericht [data-action="bericht-unterschreiben"]'));
  await page.locator('#screen-bericht [data-action="bericht-unterschreiben"]').click();
  check('mit offenen Einzeln wird noch nicht unterschrieben', (await textKlein('#overlay-card')).includes('noch nicht fertig'));
  await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
  /* Fuer den Rest des Tests: die offenen Einzel als entfallen markieren. */
  await page.evaluate(() => { window.__dart.state().matches.forEach((m) => { if (!m.done) m.void = 'test'; }); });
  await page.locator('#screen-bericht [data-action="bericht-unterschreiben"]').click();
  check('Dialog fuer TC Heim mit Unterschriftsfeld (Schritt 1 von 2)',
    (await text('#overlay-card h3')).toUpperCase().includes('TC HEIM') && await visible('#signatur') &&
    await page.evaluate(() => document.getElementById('overlay').classList.contains('la') && !!document.querySelector('#overlay-card .la-schritt.an')));
  await page.locator('#overlay').click({ position: { x: 5, y: 5 } });
  check('ein Tipp daneben schliesst ihn nicht', await page.evaluate(() => (window.__dart.ui().overlay || {}).type === 'unterschrift'));
  await page.locator('[data-action="signatur-weiter"]').click();
  check('ohne Unterschrift geht es nicht weiter', (await text('#overlay-card')).includes('Bitte erst im Feld unterschreiben'));
  await malen();
  await page.locator('[data-action="signatur-nochmal"]').click();
  check('Nochmal leert das Feld', await page.evaluate(() => window.__dart.ui().overlay.striche.length === 0));
  await malen();
  await page.locator('[data-action="signatur-weiter"]').click();
  check('danach TC Gast', (await text('#overlay-card h3')).toUpperCase().includes('TC GAST'));
  await malen();
  await page.locator('[data-action="signatur-weiter"]').click();
  /* Seit 11.11.: Zeile 1 und 2 sind unsere TCs, Zeile 3 die Ligaleitung. */
  check('dann die Mailadressen, die Ligaleitung ist in Zeile 3 vorbelegt', await page.evaluate(() =>
    document.querySelectorAll('[data-role="bericht-mail"]').length === 5 &&
    document.querySelector('[data-role="bericht-mail"][data-i="2"]').value === 'spielbericht@steeldart-muenchen.de'));
  check('beide Unterschriften stehen im Bericht',
    (await page.locator('#bericht-blatt .b-unterschrift img').count()) === 2);
  await page.locator('[data-role="bericht-mail"][data-i="1"]').fill('kein-mail');
  await page.locator('[data-action="bericht-senden"]').click();
  check('eine falsche Adresse wird abgefangen', (await text('#overlay-card')).includes('nicht nach einer Mailadresse'));
  await page.locator('#overlay-card [data-action="ov-cancel"]').click();

  /* Nach beiden Unterschriften ist der Bericht final. */
  check('nach beiden Unterschriften ist der Bericht final: kein Feld mehr aenderbar', await page.evaluate(() =>
    document.getElementById('bericht-blatt').classList.contains('final') &&
    document.querySelectorAll('#bericht-blatt [contenteditable="true"], #bericht-blatt [contenteditable=""]').length === 0));
  check('oben steht jetzt "Versenden"', (await textKlein('#screen-bericht [data-action="bericht-unterschreiben"]')).includes('versenden'));
  check('kein Nachmelden mehr im finalen Bericht', (await page.locator('#la-bericht [data-action="liga-nachmelden"]').count()) === 0);
  check('auch in den Karten laesst sich nichts mehr aendern, oben steht "Bericht ist final"', (await page.locator('#la-bericht [contenteditable="true"]').count()) === 0 &&
    (await textKlein('#la-bericht')).includes('bericht ist final') && (await page.locator('#la-bericht .la-b-sigfeld img').count()) === 2);
  /* Fuer die naechsten Pruefungen: Unterschriften zuruecksetzen. */
  await page.evaluate(() => {
    const D = window.__dart; delete D.state().tour.liga.unterschriften; D.berichtNeu(); D.save(); D.setScreen('bericht');
  });
  check('ohne Unterschriften ist wieder jedes Feld aenderbar', await page.evaluate(() =>
    !document.getElementById('bericht-blatt').classList.contains('final') &&
    document.querySelectorAll('#bericht-blatt th[contenteditable][data-kf]').length === 16 &&
    document.querySelectorAll('#la-bericht [data-bkf^="einzel-"][contenteditable="true"]').length === 16));
  await page.locator('#la-bericht [data-bkf="einzel-15"]').click();
  await page.keyboard.press('End'); await page.keyboard.type(' (H5)');
  check('getippt wird in den Bogen dahinter', (await text('#bericht-blatt [data-kf="einzel-15"]')).includes('(H5)'));
  await page.locator('#la-bericht [data-action="bericht-kreuz"][data-feld="proteste"][data-wert="nein"]').click();
  check('das Kreuz steht auch in den Karten', await page.evaluate(() => document.querySelector('#la-bericht [data-feld="proteste"][data-wert="nein"]').classList.contains('active')));
  check('Ja/Nein laesst sich ankreuzen', (await text('#bericht-blatt td[data-feld="proteste"]')).replace(/\s+/g, ' ').includes('nein X'));
  await page.evaluate(() => { const D = window.__dart; D.berichtNeu(); D.setScreen('bericht'); });
  check('Einzel-Bezeichnung und Kreuz bleiben nach dem Neuaufbau', (await text('#bericht-blatt [data-kf="einzel-15"]')).includes('(H5)') &&
    (await text('#bericht-blatt td[data-feld="proteste"]')).replace(/\s+/g, ' ').includes('nein X'));

  /* Nachmeldung: Formular, Unterschrift, dann steht sie auf Seite 2 und im Team. */
  await page.locator('#la-bericht [data-action="liga-nachmelden"]').click();
  check('Nachmelden oeffnet einen breiten Dialog mit Unterschriftsfeld und freiwilligem Foto', (await textKlein('#overlay-card h3')).includes('spieler nachmelden') &&
    await page.evaluate(() => document.getElementById('overlay').classList.contains('la')) && (await page.locator('#overlay-card #signatur').count()) === 1 &&
    (await page.locator('#overlay-card [data-role="nm-foto"]').count()) === 1 && (await page.locator('#overlay-card .la-foto-bild.leer').count()) === 1);
  await page.locator('#overlay-card [data-role="nm-foto"]').setInputFiles({ name: 'foto.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await page.waitForFunction(() => !!document.querySelector('#overlay-card .la-foto-bild:not(.leer)'), null, { timeout: 5000 }).catch(() => {});
  check('ein Foto laesst sich dazunehmen (zugeschnitten wie ein Profilbild)', await page.evaluate(() => /^data:image\/jpeg/.test(window.__dart.ui().overlay.draft.foto || '')));
  await page.locator('[data-action="nm-weiter"]').click();
  check('unvollstaendig geht es nicht weiter', (await text('#overlay-card')).includes('Bitte alle Felder'));
  await page.locator('[data-role="nm-nach"]').fill('Neumann');
  await page.locator('[data-role="nm-vor"]').fill('Nora');
  await page.locator('[data-action="nm-wahl"][data-feld="u18"][data-value="nein"]').click();
  await page.locator('[data-action="nm-wahl"][data-feld="g"][data-value="w"]').click();
  check('die Infozeile nennt den Platz auf dem Bogen', /wird [HG]\d · \d von 8 Plätzen belegt/.test(await text('#overlay-card')), await text('#overlay-card .la-info'));
  await page.locator('[data-action="nm-weiter"]').click();
  check('ohne Unterschrift geht es nicht weiter', (await text('#overlay-card')).includes('unterschreiben'));
  await malen();
  await page.locator('[data-action="nm-weiter"]').click();
  check('die Nachmeldung steht mit Unterschrift auf Seite 2', await page.evaluate(() => {
    const t = document.querySelector('#bericht-blatt .b-nach').textContent;
    return t.includes('Neumann') && t.includes('Nora') && t.includes('Ersatz') && document.querySelectorAll('#bericht-blatt .b-nach td img').length === 2;
  }));
  check('und "Nachmeldungen: ja" ist angekreuzt', (await text('#bericht-blatt td[data-feld="nachmeldungen"]')).replace(/\s+/g, ' ').includes('ja X'));
  check('die Karten zeigen die Nachmeldung mit Unterschrift', (await text('#la-bericht')).includes('Neumann') && (await page.locator('#la-bericht .la-b-sig img').count()) >= 1);
  check('und sie gehoert jetzt zum Team', await page.evaluate(() => {
    const D = window.__dart, S = D.state(), lg = S.tour.liga;
    const liste = lg.heim ? lg.heimSpieler : lg.gastSpieler;
    return liste.some((id) => (D.profile(id) || {}).voll === 'Nora Neumann');
  }));
  check('das Foto steht beim Gastprofil (nicht in der Nachmeldung, die reist mit dem Plan)', await page.evaluate(() => {
    const D = window.__dart, S = D.state(), lg = S.tour.liga;
    const n = (lg.nachmeldungen || []).find((x) => x.nach === 'Neumann');
    return !!n && /^data:image\/jpeg/.test((D.profile(n.id) || {}).avatar || '') && !('foto' in n);
  }));
  await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
  const pdf = await page.evaluate(async () => {
    const b = window.__dart.berichtPdf();
    const t = new TextDecoder('latin1').decode(new Uint8Array(await b.arrayBuffer()));
    return { start: t.slice(0, 5), seiten: (t.match(/\/Type \/Page\b/g) || []).length, groesse: b.size, ende: t.trim().endsWith('%%EOF') };
  });
  check('das PDF hat beide Seiten des Bogens', pdf.start === '%PDF-' && pdf.seiten === 2 && pdf.ende && pdf.groesse > 20000, JSON.stringify(pdf));
  /* Die Test-Nachmeldung wieder wegraeumen - spaetere Pruefungen erwarten
     einen Stand ohne Gaeste. */
  await page.evaluate(() => {
    const D = window.__dart, S = D.state(), lg = S.tour.liga;
    S.matches.forEach((m) => { if (m.void === 'test') delete m.void; });
    delete lg.unterschriften; delete lg.berichtKorrekturen; delete lg.berichtFelderKf; delete lg.berichtKreuze;
    const nora = S.profiles.filter((p) => p.voll === 'Nora Neumann').map((p) => p.id);
    ['heimSpieler', 'gastSpieler', 'wir', 'sie'].forEach((k) => { lg[k] = lg[k].filter((id) => nora.indexOf(id) < 0); });
    S.tour.players = S.tour.players.filter((id) => nora.indexOf(id) < 0);
    S.profiles = S.profiles.filter((p) => nora.indexOf(p.id) < 0);
    delete lg.nachmeldungen;
    D.save();
  });
}
await page.locator('[data-action="bericht-zurueck"]').click();
check('zurueck im Ligaspiel', await visible('#screen-tournament'));

/* Vorzeitig beenden (Julius, 28.11.): nur noch fuer den Notfall - alle
   offenen Einzel kampflos fuer Heim oder fuer Gast, der Grund ist Pflicht
   und steht im Bericht; danach geht es zum Spielbericht. */
const vorBeenden = await page.evaluate(() => window.__dart.state().matches.filter((m) => m.done).map((m) => m.id));
/* Kritik 28.11.: eine fruehere Korrektur im Protestfeld darf den Grund nicht verdecken. */
await page.evaluate(() => {
  const D = window.__dart, lg = D.state().tour.liga;
  D.ui().bericht = null; D.setScreen('bericht');
  const felder = [...document.querySelectorAll('#bericht-blatt [contenteditable]:not([data-kf])')];
  lg.berichtKorrekturen = { [felder.indexOf(document.querySelector('#bericht-blatt .b-protest'))]: 'Beginn verspaetet wegen Stau' };
  D.setScreen('tournament');
});
/* Zahnrad (Julius 29.11.): Finish-Anzeigen und Namen im Live-Ticker mitten im Spiel, dazu Beenden und Verlassen. */
check('oben nur noch das Zahnrad (kein Vorzeitig beenden, kein Verlassen im Kopf)', (await page.locator('#ligaspiel .la-kopf [data-action="la-einst"]').count()) === 1 &&
  (await page.locator('#ligaspiel .la-kopf [data-action="reset"], #ligaspiel .la-kopf [data-action="to-setup"]').count()) === 0);
await page.locator('#ligaspiel [data-action="la-einst"]').click();
{
  const vorher = await page.evaluate(() => ({ f: !!window.__dart.state().tour.liga.finish, n: !!window.__dart.state().tour.liga.ohneNamen }));
  await page.locator(`#overlay-card [data-action="la-einst-opt"][data-k="finish"][data-value="${vorher.f ? 'ohne' : 'mit'}"]`).click();
  await page.locator('#overlay-card [data-action="la-einst-opt"][data-k="live"][data-value="anonym"]').click();
  check('das Zahnrad stellt Finish-Anzeigen und Live ohne Namen mitten im Spiel um', await page.evaluate((v) => {
    const lg = window.__dart.state().tour.liga; return lg.finish === !v.f && lg.ohneNamen === true && window.__dart.ui().overlay.type === 'liga-einst';
  }, vorher));
  await page.locator('#overlay-card [data-action="la-einst-opt"][data-k="feiern"][data-value="an"]').click();
  check('und die Feiern (im Standard aus)', await page.evaluate(() => window.__dart.state().tour.liga.feiern === true));
  await page.locator('#overlay-card [data-action="la-einst-opt"][data-k="feiern"][data-value="aus"]').click();
  await page.locator(`#overlay-card [data-action="la-einst-opt"][data-k="finish"][data-value="${vorher.f ? 'mit' : 'ohne'}"]`).click();
  await page.locator(`#overlay-card [data-action="la-einst-opt"][data-k="live"][data-value="${vorher.n ? 'anonym' : 'namen'}"]`).click();
}
await page.locator('#overlay-card [data-action="reset"]').click();
check('Beenden bietet genau zwei Wege: kampflos fuer Heim oder fuer Gast', (await page.locator('#overlay-card [data-action="reset-art"]').count()) === 2 &&
  (await page.locator('#overlay-card [data-action="reset-art"][data-value="heim"]').count()) === 1 && (await page.locator('#overlay-card [data-action="reset-art"][data-value="gast"]').count()) === 1 &&
  !(await textKlein('#overlay-card')).includes('verwerfen'));
await page.locator('[data-action="ov-reset"]').click();
check('ohne Wahl wird nicht beendet', (await text('#overlay-card')).includes('Heim oder für Gast') && await page.evaluate((n) => window.__dart.state().matches.filter((m) => m.done).length === n, vorBeenden.length));
await page.locator('[data-action="reset-art"][data-value="gast"]').click();
await page.locator('[data-action="ov-reset"]').click();
check('ohne Grund wird nicht beendet (Pflichttext fuer den Bericht)', (await text('#overlay-card')).includes('was passiert ist') && await page.evaluate((n) => window.__dart.state().matches.filter((m) => m.done).length === n, vorBeenden.length));
await page.locator('[data-role="la-grund"]').fill('Testabbruch: Gegner musste nach Einzel 1 gehen.');
await page.locator('[data-action="ov-reset"]').click();
check('danach steht der Spielbericht, alle offenen Einzel kampflos fuer den Gast', (await visible('#la-bericht')) && await page.evaluate((vor) => {
  const S = window.__dart.state();
  const offen = S.matches.filter((m) => vor.indexOf(m.id) < 0);
  return S.screen === 'bericht' && S.matches.length === 16 && S.matches.every((m) => m.done) && offen.length === 16 - vor.length && offen.length > 0 &&
    offen.every((m) => m.kampflos && m.winner === m.p[1] && m.legs.length === 0) && !S.matches.find((m) => m.id === vor[0]).legs.every((l) => !l.visits.length);
}, vorBeenden));
check('der Grund steht auf Seite 2 (Proteste) und "Proteste: ja" ist angekreuzt', (await text('#bericht-blatt .b-protest')).includes('Testabbruch') &&
  (await text('#bericht-blatt td[data-feld="proteste"]')).replace(/\s+/g, ' ').includes('ja X') && (await text('#la-bericht .la-b-protest')).includes('Testabbruch'));
check('eine fruehere Protest-Korrektur bleibt, der Grund steht darunter', await page.evaluate(() => {
  const t = document.querySelector('#bericht-blatt .b-protest').textContent;
  return t.indexOf('Beginn verspaetet wegen Stau') === 0 && t.includes('Testabbruch');
}));
/* Wertung zuruecknehmen nach vorzeitigem Ende (DRT-098): erst bleibt der
   Grund, solange noch ein so gewertetes Einzel steht; das ganze vorzeitige
   Ende zurueck nimmt Grund und Kreuz aus dem Bericht. */
{
  const vz = await page.evaluate(() => window.__dart.state().matches.filter((m) => m.kampflos && m.vorzeitig).map((m) => m.id));
  check('das vorzeitige Ende markiert seine kampflosen Einzel', vz.length > 1, String(vz.length));
  await page.evaluate((id) => { const D = window.__dart; D.setScreen('tournament'); D.ui().overlay = { type: 'liga-kampflos', id }; D.render(); }, vz[0]);
  check('ein vorzeitig gewertetes Einzel bietet beide Ruecknahmen',
    (await page.locator('#overlay-card [data-action="liga-kampflos-zurueck"]').count()) === 1 &&
    (await page.locator('#overlay-card [data-action="liga-vorzeitig-zurueck"]').count()) === 1);
  await page.locator('#overlay-card [data-action="liga-kampflos-zurueck"]').click();
  check('ein Einzel zurueck: offen, der Grund bleibt fuer die anderen', await page.evaluate((id) => {
    const S = window.__dart.state(), lg = S.tour.liga, m = S.matches.find((x) => x.id === id);
    return !m.done && !m.kampflos && lg.protest.includes('Testabbruch') && lg.berichtKreuze.proteste === 'ja';
  }, vz[0]));
  await page.evaluate((id) => { const D = window.__dart; D.ui().overlay = { type: 'liga-kampflos', id }; D.render(); }, vz[1]);
  await page.locator('#overlay-card [data-action="liga-vorzeitig-zurueck"]').click();
  check('vorzeitiges Ende zurueck: alle Einzel offen, Grund und Kreuz weg, die alte Korrektur bleibt', await page.evaluate((ids) => {
    const S = window.__dart.state(), lg = S.tour.liga;
    const korr = Object.values(lg.berichtKorrekturen || {});
    return ids.every((id) => { const m = S.matches.find((x) => x.id === id); return !m.done && !m.kampflos && !m.vorzeitig; }) &&
      !String(lg.protest || '').includes('Testabbruch') && lg.berichtKreuze.proteste === 'nein' && !lg.zeitBis &&
      korr.includes('Beginn verspaetet wegen Stau') && !korr.some((k) => String(k).includes('Testabbruch'));
  }, vz));
  await page.evaluate(() => window.__dart.setScreen('bericht'));
  check('im Bogen: kein Grund mehr, "Proteste: nein" angekreuzt', !(await text('#bericht-blatt .b-protest')).includes('Testabbruch') &&
    (await text('#bericht-blatt .b-protest')).includes('Beginn verspaetet') &&
    (await text('#bericht-blatt td[data-feld="proteste"]')).replace(/\s+/g, ' ').includes('nein X'));
  /* Wieder vorzeitig beenden - fuer den Rest der Gruppe. */
  await page.evaluate(() => { const D = window.__dart; D.setScreen('tournament');
    D.ui().overlay = { type: 'confirm-reset', art: 'gast', grund: 'Testabbruch: Gegner musste nach Einzel 1 gehen.' }; D.render(); });
  await page.locator('#overlay-card [data-action="ov-reset"]').click();
  check('erneut beendet: alles gewertet, Grund wieder einmal im Bogen', await page.evaluate(() => {
    const S = window.__dart.state(), lg = S.tour.liga;
    return S.screen === 'bericht' && S.matches.every((m) => m.done) && lg.protest.split('Testabbruch').length === 2 && lg.berichtKreuze.proteste === 'ja';
  }));
}
/* Unterschrieben (DRT-082/Lese-Thread 3.12.): keine Wertung, kein Ergebnis
   und kein Abgleich vom anderen iPad aendert den Bogen mehr. */
{
  const fest = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), lg = S.tour.liga;
    lg.unterschriften = { heim: 'x', gast: 'x' };
    const m = S.matches.find((x) => x.kampflos);
    D.setScreen('tournament');
    D.ui().overlay = { type: 'liga-kampflos', id: m.id }; D.render();
    const knopf = !!document.querySelector('#overlay-card [data-action="liga-kampflos-zurueck"], #overlay-card [data-action="liga-vorzeitig-zurueck"]');
    const hinweis = document.getElementById('overlay-card').textContent.includes('unterschrieben');
    D.action('liga-kampflos-zurueck', {});
    D.action('liga-vorzeitig-zurueck', {});
    const bleibt = m.done && m.kampflos && S.matches.every((x) => x.done);
    D.ui().overlay = null;
    delete lg.unterschriften; D.render();
    return { knopf, hinweis, bleibt };
  });
  check('unterschrieben: kampflos laesst sich nicht mehr zuruecknehmen', !fest.knopf && fest.hinweis && fest.bleibt, JSON.stringify(fest));
}
check('alles gespielt: „Vorzeitig beenden“ gibt es nicht mehr', await page.evaluate(() => {
  const D = window.__dart; D.setScreen('tournament');
  D.ui().overlay = { type: 'liga-einst' }; D.render();
  const da = !!document.querySelector('#overlay-card [data-action="reset"]') || !!document.querySelector('#ligaspiel [data-action="reset"]');
  D.ui().overlay = null;
  D.setScreen('bericht');
  return !da;
}));
check('Ziffern in einem Berichtsfeld sind Ziffern, keine Pfeiltasten', await (async () => {
  await page.locator('#la-bericht .la-b-protest').evaluate((el) => el.focus());
  const vor = await page.evaluate(() => document.activeElement && document.activeElement.className);
  await page.keyboard.press('2'); await page.keyboard.press('8');
  return page.evaluate((v) => window.__dart.state().screen === 'bericht' && document.activeElement && document.activeElement.className === v, vor);
})());
check('abgeschlossen ist es erst mit dem Bericht: noch nicht im Archiv', await page.evaluate(() =>
  window.__dart.state().history.filter((h) => h.liga).length === 0 && !!window.__dart.state().tour));
await page.evaluate(() => { const D = window.__dart; D.ui().overlay = { type: 'bericht-versand', adressen: ['', '', ''] }; D.render(); });
await page.locator('[data-action="bericht-ohne-senden"]').click();
check('das Ligaspiel liegt im Archiv', await page.evaluate(() =>
  window.__dart.state().history.filter((h) => h.liga).length === 1));
/* Seit 28.11. geht es danach in die Auswertung im Liga-Bereich, der Hinweis steht dort. */
check('danach steht die Auswertung im Liga-Bereich, ohne Hinweis-Dialog', await page.evaluate(() =>
  window.__dart.state().screen === 'liga' && !!window.__dart.ui().ligaAuswertung && !window.__dart.ui().overlay &&
  /noch nicht verschickt/.test(document.getElementById('liga-auswertung').textContent)));
await page.evaluate(() => window.__dart.action('liga-auswertung-zu', {}));

});

await gruppe('Liga › Statistik: Mannschaft, Spieler-Rangliste, Einzelstatistik (Entwuerfe LigaStTeam, LigaStRang, LigaStSpieler)', async () => {
await ligaStatistik();
await page.evaluate(() => { const D = window.__dart; D.ui().lstAnsicht = 'mannschaft'; D.ui().ligaTeam = 'wir'; D.ui().ligaNr = 5; D.render(); });
check('der Statistik-Reiter der Liga zeigt die Liga-Statistik im Liga-Reiter, Reiter Statistik bleibt zu', (await visible('#screen-liga')) &&
  (await visible('#liga-statistik .lst')) && (await page.locator('#liga-tabs button.active[data-tab="statistik"]').count()) === 1 && !(await visible('#screen-stats')));
check('Umschalter Mannschaft · Spieler-Rangliste · Einzelstatistik, Mannschaft gewaehlt, kein Emoji', await page.evaluate(() => {
  const t = [...document.querySelectorAll('#liga-statistik .lst-reiter button')].map((b) => b.textContent.trim());
  const an = document.querySelector('#liga-statistik .lst-reiter button.an');
  return t.join('|') === 'Mannschaft|Spieler-Rangliste|Einzelstatistik' && an && an.getAttribute('data-wert') === 'mannschaft' &&
    !/[\u{1F300}-\u{1FAFF}]/u.test(document.getElementById('liga-statistik').textContent);
}));
check('die Statistik ist umgebaut: kein fix-setup, die Seite rollt', await page.evaluate(() => !document.body.classList.contains('fix-setup')));
check('Bewegung wie in der alten Statistik: Karten warten aufs Hineinscrollen, ein Neuzeichnen im Hintergrund bricht nichts ab', await page.evaluate(() => {
  const l = document.querySelector('#liga-statistik .lst');
  const wart = document.querySelectorAll('#liga-statistik .lst-karte.lst-wart').length;
  window.__dart.render();
  return !!l && l.classList.contains('anim') && wart >= 1 && document.querySelector('#liga-statistik .lst') === l;
}));
const kopfM = await page.evaluate(() => ({
  titel: document.querySelector('#liga-statistik .lst-wer .lst-gross').textContent.trim(),
  liga: document.querySelector('#liga-statistik .lst-wahl-liga .lst-wahl-knopf').textContent.trim(),
  team: document.querySelector('#liga-statistik .lst-wahl-team .lst-wahl-knopf').textContent.trim(),
  kpi: [...document.querySelectorAll('#liga-statistik .lst-kpi .lst-etikett')].map((e) => e.textContent.trim()).join('|')
}));
check('Kopf: Blink 180, Liga SDM 4er Liga 5, Mannschaft Blink 180; Kennzahlen Tabellenplatz, Einzel, Legs, Bester Spieler',
  kopfM.titel === 'Blink 180' && kopfM.liga === 'SDM 4er Liga 5' && kopfM.team === 'Blink 180' && kopfM.kpi === 'TABELLENPLATZ|EINZEL|LEGS|BESTER SPIELER', JSON.stringify(kopfM));
/* Die Kennzahlen zaehlen beim Oeffnen hoch (wie in der alten Statistik). */
await page.waitForTimeout(1500);
check('Einzel und Legs der Kennzahlen = Summe der Spieltag-Kacheln, Platz = Tabelle', await page.evaluate(() => {
  const k = [...document.querySelectorAll('#liga-statistik .lst-kpi .lst-kpi-zahl')].map((e) => e.textContent.trim());
  let ef = 0, ea = 0, lf = 0, la = 0;
  document.querySelectorAll('#lst-spieltage .lst-tag').forEach((t) => {
    const e = t.querySelector('.e b').textContent.split(':').map(Number), l = t.querySelector('.e span').textContent.replace('Legs ', '').split(':').map(Number);
    ef += e[0]; ea += e[1]; lf += l[0]; la += l[1];
  });
  const z = window.LIGA_DATEN.tabelleAus(window.LIGA_DATEN.spieltage, window.LIGA_DATEN.teams);
  return document.querySelectorAll('#lst-spieltage .lst-tag').length >= 1 && k[1] === ef + ':' + ea && k[2] === lf + ':' + la && /^\d+\.$/.test(k[0]) && Number(k[0].replace('.', '')) >= 1 && z.zeilen.length >= 9;
}));
check('Form & Siegquote: Ring, S : U : N und zehn Felder fuer die letzten Begegnungen', (await page.locator('#lst-form .lst-ring').count()) === 1 &&
  (await page.locator('#lst-form .lst-zelle').count()) === 10 && /\d+ : \d+ : \d+/.test(await text('#lst-form')));
check('Naechster Gegner mit sechs Vergleichszeilen, Heim und auswaerts mit Liga-Schnitt', (await page.locator('#lst-naechster .lst-vgl').count()) === 6 &&
  (await page.locator('#lst-heimausw .lst-ha').count()) === 2 && (await page.locator('#lst-heimausw .lst-ha-bar em').count()) === 2);
check('nur fuer unser Team: dieselben anklickbaren Karten wie in der Einzelstatistik (Average-Entwicklung, Doppelquote, Big Scores, Doppel-Analyse) und Spieleraktivitaet',
  (await page.locator('#liga-statistik #lst-avg').count()) === 1 && (await page.locator('#liga-statistik #lst-dbl').count()) === 1 &&
  (await page.locator('#liga-statistik #lst-big').count()) === 1 && (await page.locator('#liga-statistik #lst-doppel').count()) === 1 && (await page.locator('#lst-aktivitaet svg rect').count()) >= 140,
  await page.evaluate(() => [...document.querySelectorAll('#liga-statistik [id^="lst-"]')].map((e) => e.id).join(',')));
check('Mannschaftsprofil: Netz mit vier Ringen, Liga-Schnitt und Team; Einzel und Legs gewonnen je 9 Teams, wir markiert', await page.evaluate(() =>
  document.querySelectorAll('#lst-profil svg polygon').length === 6 && document.querySelectorAll('#lst-einzelgew .lst-bz').length === 9 &&
  document.querySelectorAll('#lst-legsgew .lst-bz').length === 9 && document.querySelector('#lst-einzelgew .lst-bz.an .n').textContent === 'Blink 180'));
check('Wer holt die Punkte: die Anteile ergeben zusammen rund 100 %', await page.evaluate(() => {
  const w = [...document.querySelectorAll('#lst-punkte .lst-anteil b')].map((b) => parseInt(b.textContent, 10));
  const s = w.reduce((a, b) => a + b, 0);
  return w.length >= 3 && s >= 96 && s <= 104;
}));
const rekB = await textKlein('#lst-rekorde');
check('Mannschaftsrekorde: Punkte, Siege, Legs aus den Spielberichten, Average aus der App, das 141er-Finish als hoechstes',
  ['meiste punkte', 'meiste siege', 'meiste legs', 'bester average', 'höchstes finish', 'höchster sieg', 'serie ohne niederlage'].every((k) => rekB.includes(k)) && /höchstes finish[\s\S]*?141/.test(rekB), rekB.slice(0, 300));
if (process.env.SHOTS_LST) { for (const h of [0, 1]) { await page.evaluate((x) => { const D = window.__dart; D.state().settings.hell = x; D.render(); }, h); await page.setViewportSize({ width: 1180, height: 820 }); await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOTS_LST + '/mannschaft-' + (h ? 'hell' : 'dunkel') + '.png', fullPage: true }); } await page.evaluate(() => { window.__dart.state().settings.hell = 0; window.__dart.render(); }); await page.setViewportSize({ width: 390, height: 844 }); }

/* Mannschaft waehlen: ein fremdes Team - ohne die Karten aus der App. */
await page.locator('#liga-statistik [data-action="lst-auf"][data-wert="team"]').click();
check('die Mannschaftswahl listet alle 9 Teams mit Platz', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#liga-statistik .lst-pop [data-action="lst-team"]')];
  return z.length === 9 && z.every((b) => /\d+\. Platz/.test(b.textContent)) && z.filter((b) => b.classList.contains('an')).length === 1;
}));
await page.locator('#liga-statistik [data-action="lst-team"][data-wert="TSV Dachau 1865 4"]').click();
check('fremdes Team: Titel gewechselt, Liste zu, keine Karten aus der App (Average, Doppelquote, Aktivitaet, App-Rekorde)', await page.evaluate(() => {
  const r = document.getElementById('lst-rekorde');
  return document.querySelector('#liga-statistik .lst-wer .lst-gross').textContent === 'TSV Dachau 1865 4' && !document.querySelector('#liga-statistik .lst-pop') &&
    !document.getElementById('lst-teamavg') && !document.getElementById('lst-teamdbl') && !document.getElementById('lst-aktivitaet') &&
    !!r && !/BESTER AVERAGE|BESTE DOPPELQUOTE|LEG-AVERAGE/.test(r.textContent) && document.querySelectorAll('#lst-einzelgew .lst-bz.an').length === 1;
}));
check('die Spieltag-Kacheln oeffnen die 16 Einzel des Spielberichts', (await page.locator('#lst-spieltage .lst-tag.tap').count()) >= 1);
await page.locator('#lst-spieltage .lst-tag.tap').first().click();
check('ein Tipp auf einen Spieltag zeigt die Einzel, hell im hellen Modus wie die Liga', (await page.locator('#overlay-card .lp2-zeile').count()) >= 1 && await page.evaluate(() => document.getElementById('overlay').classList.contains('la')));
await page.locator('#overlay-card button[data-action="ov-cancel"]').click();

/* Spieler-Rangliste mit Wertung (frueher die Einzelrangliste im Tabellen-Reiter). */
await page.locator('#liga-statistik .lst-reiter [data-wert="rangliste"]').click();
const rang = await page.evaluate(() => {
  const z = [...document.querySelectorAll('#lst-rang-zeilen .lst-rz')];
  const er = window.LIGA_DATEN.einzelranglisteAus(window.LIGA_DATEN.spieltage);
  return {
    n: z.length, gesamt: er.length, kopf: [...document.querySelectorAll('#lst-rangliste .lst-sp')].map((b) => b.textContent.trim()).join('|'),
    ersteWir: z.slice(0, 15).length, wir: z.filter((r) => r.classList.contains('wir')).length, luecke: document.querySelectorAll('#lst-rang-zeilen .lst-luecke').length,
    wirAlle: z.slice(15).every((r) => r.classList.contains('wir')),
    wertung: z.every((r) => { const sv = r.children[4].textContent.split(':').map(Number), b = parseInt(r.querySelector('.wt b').textContent, 10); return Math.round((sv[0] + 2) / (sv[0] + sv[1] + 4) * 100) === b; }),
    rangAuf: z.slice(0, 15).every((r, i, a) => !i || Number(r.children[0].textContent) >= Number(a[i - 1].children[0].textContent)),
    gold: z.slice(0, 3).every((r) => r.querySelector('.rang.gold')),
    mehr: (document.querySelector('#lst-rangliste [data-action="liga-einzel-alle"]') || {}).textContent || '',
    fuss: (document.querySelector('#liga-statistik .lst-fuss') || {}).textContent || ''
  };
});
check('Rangliste: Spalten Rang, Spieler, Team, Einzel, S : N, Quote, Wertung, Legs, Pkt', rang.kopf === 'RANG|SPIELER|TEAM|EINZEL|S : N|QUOTE|WERTUNG *|LEGS|PKT', rang.kopf);
check('Rangliste: erst 15 Spieler, dazu unsere uebrigen mit Luecke, „Alle N Spieler zeigen“', rang.n > 15 && rang.n < rang.gesamt && rang.wirAlle && rang.luecke >= 1 && rang.mehr === 'Alle ' + rang.gesamt + ' Spieler zeigen', JSON.stringify(rang).slice(0, 300));
check('Wertung = (Siege + 2) / (Einzel + 4) in jeder Zeile, Rang 1 bis 3 in Gold, Fussnote erklaert die Wertung', rang.wertung && rang.rangAuf && rang.gold && /\(Siege \+ 2\) ÷ \(Einzel \+ 4\)/.test(rang.fuss));
await page.locator('#lst-rangliste [data-action="liga-einzel-alle"]').click();
check('alle zeigen: jede Zeile der Einzelrangliste, unsere hervorgehoben, Gast markiert', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#lst-rang-zeilen .lst-rz')], er = window.LIGA_DATEN.einzelranglisteAus(window.LIGA_DATEN.spieltage);
  return z.length === er.length && z.some((r) => r.classList.contains('wir')) && z.filter((r) => r.classList.contains('wir')).every((r) => r.querySelector('.team').textContent === 'Blink 180') &&
    z.some((r) => r.querySelector('.lst-gast')) && !document.querySelector('#lst-rang-zeilen .lst-luecke') && /Reinhart Boehm/.test(document.getElementById('lst-rangliste').textContent);
}));
const rangVor = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#lst-rang-zeilen .lst-rz')].map((r) => [r.querySelector('.nn').textContent + '|' + r.querySelector('.team').textContent, r.children[0].textContent])));
await page.locator('#lst-rangliste .lst-sp[data-wert="pk"]').click();
check('Sortieren nach Punkten: absteigend, PKT markiert, der Rang bleibt der Platz in der Liga', await page.evaluate((vor) => {
  const z = [...document.querySelectorAll('#lst-rang-zeilen .lst-rz')], pk = z.map((r) => Number(r.children[8].textContent));
  return pk.every((v, i) => !i || v <= pk[i - 1]) && document.querySelector('#lst-rangliste .lst-sp.an').getAttribute('data-wert') === 'pk' &&
    z.every((r) => vor[r.querySelector('.nn').textContent + '|' + r.querySelector('.team').textContent] === r.children[0].textContent) && /sortiert nach Punkten/.test(document.querySelector('.lst-rang-titel').textContent);
}, rangVor));
await page.locator('#lst-rangliste .lst-sp[data-wert="n"]').click();
check('Sortieren nach Name: alphabetisch', await page.evaluate(() => {
  const n = [...document.querySelectorAll('#lst-rang-zeilen .nn')].map((e) => e.textContent);
  return n.every((v, i) => !i || n[i - 1].localeCompare(v, 'de') <= 0);
}));
await page.locator('#liga-statistik [data-action="lst-auf"][data-wert="team"]').click();
check('Mannschaftswahl der Rangliste: Ganze Liga und die Teams mit Spielerzahl', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#liga-statistik .lst-pop [data-action="lst-team"]')];
  return z.length === 10 && z[0].getAttribute('data-wert') === '' && z.every((b) => /\d+ Spieler/.test(b.textContent));
}));
await page.locator('#liga-statistik .lst-pop [data-action="lst-team"][data-wert="Blink 180"]').click();
check('nur Blink 180: alle Zeilen unsere, kein „Alle zeigen“', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#lst-rang-zeilen .lst-rz')];
  return z.length >= 4 && z.every((r) => r.classList.contains('wir')) && !document.querySelector('#lst-rangliste [data-action="liga-einzel-alle"]');
}));
await page.evaluate(() => { const D = window.__dart; D.ui().lstSort = 'b'; D.ui().ligaEinzelAlle = false; D.render(); });
if (process.env.SHOTS_LST) { for (const h of [0, 1]) { await page.evaluate((x) => { const D = window.__dart; D.ui().lstRangTeam = null; D.state().settings.hell = x; D.render(); }, h); await page.setViewportSize({ width: 1180, height: 820 }); await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOTS_LST + '/rangliste-' + (h ? 'hell' : 'dunkel') + '.png', fullPage: true }); } await page.evaluate(() => { window.__dart.state().settings.hell = 0; window.__dart.render(); }); await page.setViewportSize({ width: 390, height: 844 }); }

/* Ein Name fuehrt in die Einzelstatistik. Seit der Kritik vom 28.11. ordnet
   die Statistik ein Profil nur zu, wenn sein voller Name nicht widerspricht -
   im Testzustand tragen die Profile Phantasienamen (Lena Musterfrau statt
   Lenas Becker). Fuer diese Pruefungen bekommen sie die Bogennamen, danach
   wieder die alten. */
const vollMerk = await page.evaluate(() => {
  const D = window.__dart, S = D.state(), merk = {};
  const bogen = ((window.LIGA_DATEN.teamInfo || {})['Blink 180'] || {}).spieler || [];
  bogen.forEach((s) => {
    const n = String(s.name).replace(/^\*/, '').trim(), vor = n.split(' ')[0];
    S.profiles.forEach((p) => { if (p.name === vor && !p.gast) { merk[p.id] = p.voll || null; p.voll = n; } });
  });
  D.render();
  return merk;
});
const appName = await page.evaluate(() => {
  /* Ein Spieler unseres Teams mit Wuerfen aus der App (Liga-Average im Kader-Beitrag). */
  const z = [...document.querySelectorAll('#lst-rang-zeilen .lst-rz.wir .nm')];
  for (const b of z) { window.__dart.action('lst-spieler', { getAttribute: () => b.getAttribute('data-wert') }); if (document.getElementById('lst-avg')) return b.getAttribute('data-wert'); }
  return null;
});
check('ein Name der Rangliste oeffnet die Einzelstatistik: unser Spieler mit Average-Entwicklung, Doppelquote, Big Scores, Doppel-Analyse und Spielerprofil aus der App', !!appName &&
  (await page.locator('#liga-statistik .lst-reiter button.an[data-wert="einzel"]').count()) === 1 &&
  /* Wie in der allgemeinen Statistik: die Kurve ab 2 Spielen mit Wuerfen, sonst der Hinweis. */
  ((await page.locator('#lst-avg svg').count()) === 1 || /Mindestens 2 Spiele/.test(await page.locator('#lst-avg').innerText())) &&
  (await page.locator('#lst-doppel').count()) === 1 && (await page.locator('#lst-radar').count()) === 1 && (await page.locator('#lst-big').count()) === 1, String(appName));
/* Julius 28.11.: dieselben Karten wie in der allgemeinen Statistik, anklickbar. */
check('die Karten sind die der allgemeinen Statistik (Average, Board, Netz als st-Karten, keine st-Kennungen)', await page.evaluate(() =>
  !!document.querySelector('#lst-avg.st-karte') && !!document.querySelector('#lst-radar.st-karte') && !!document.querySelector('#lst-doppel.st-karte') &&
  !!document.querySelector('#lst-big.st-karte') && !!document.querySelector('#lst-dbl.st-karte') && !document.querySelector('#liga-statistik [id^="st-"]')));
/* Mit mindestens zwei Liga-Spielen mit Wuerfen: Kurve mit First 9 und Tipp-Info. */
if (await page.locator('#lst-avg svg[data-st-chart="avg"]').count()) {
  check('die Average-Kurve hat First 9, Best und Trend wie in der Statistik', /First 9/.test(await page.locator('#lst-avg').innerText()) && /Trend/.test(await page.locator('#lst-avg').innerText()));
  const svg = page.locator('#lst-avg svg');
  await svg.scrollIntoViewIfNeeded();
  const bx = await svg.boundingBox();
  await page.mouse.click(bx.x + bx.width * 0.6, bx.y + bx.height * 0.5);
  check('ein Tipp auf die Average-Kurve zeigt das Spiel (wie in der Statistik)', await page.evaluate(() => { const t = document.getElementById('st-tip'); return !!t && t.classList.contains('an') && /Ø/.test(t.textContent); }));
  await page.mouse.click(5, 5);
}
check('Einzelstatistik: Name, Rang im Team und in der Liga, Liga-Bilanz mit Liga-Ø aus der App, Form mit 12 Feldern, Gegnerbilanz, Umfeld', await page.evaluate((key) => {
  const name = key.split('|')[1], h = document.querySelector('#liga-statistik .lst-held');
  return h.querySelector('.lst-gross').textContent === name && /Rang \d+ im Team von \d+/.test(h.textContent) && /Rang \d+ in der Liga von \d+/.test(h.textContent) &&
    /Liga-Ø/.test(document.getElementById('lst-bilanz').textContent) && document.querySelectorAll('#lst-form .lst-zelle').length === 12 &&
    document.querySelectorAll('#lst-gegner .lst-gz:not(.kopf)').length >= 1 && /DEIN Ø/.test(document.getElementById('lst-gegner').textContent) &&
    document.querySelectorAll('#lst-umfeld .lst-tz').length >= 3 && document.querySelector('#lst-teamrang .lst-tz.an .n b').textContent === name &&
    document.querySelector('#liga-statistik .lst-wahl-spieler .lst-wahl-knopf').textContent.trim() === name;
}, appName || '|'));
await page.evaluate((m) => { const D = window.__dart; D.state().profiles.forEach((p) => { if (p.id in m) p.voll = m[p.id]; }); D.render(); }, vollMerk);
if (process.env.SHOTS_LST) { for (const h of [0, 1]) { await page.evaluate((x) => { const D = window.__dart; D.state().settings.hell = x; D.render(); }, h); await page.setViewportSize({ width: 1180, height: 820 }); await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOTS_LST + '/einzel-' + (h ? 'hell' : 'dunkel') + '.png', fullPage: true }); } await page.evaluate(() => { window.__dart.state().settings.hell = 0; window.__dart.render(); }); await page.setViewportSize({ width: 390, height: 844 }); }
/* Spielerwahl: erst die Mannschaft, dann geht die Spielerliste auf. */
await page.locator('#liga-statistik [data-action="lst-auf"][data-wert="team"]').click();
await page.locator('#liga-statistik .lst-pop [data-action="lst-team"][data-wert="d`Haberer 2"]').click();
check('Mannschaft in der Einzelstatistik: die Spielerliste geht auf, die Spieler des Teams zuerst', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#liga-statistik .lst-wahl-spieler .lst-pop [data-action="lst-spieler"]')];
  return z.length > 9 && z[0].getAttribute('data-wert').indexOf('d`Haberer 2|') === 0;
}));
await page.locator('#liga-statistik .lst-wahl-spieler .lst-pop [data-action="lst-spieler"][data-wert="d`Haberer 2|Reinhart Boehm"]').click();
check('fremder Spieler: nur was die Spielberichte hergeben - keine Karten aus der App, kein Liga-Ø', await page.evaluate(() =>
  document.querySelector('#liga-statistik .lst-held .lst-gross').textContent === 'Reinhart Boehm' && !document.querySelector('#liga-statistik .lst-pop') &&
  !document.getElementById('lst-avg') && !document.getElementById('lst-doppel') && !document.getElementById('lst-radar') && !document.getElementById('lst-big') &&
  !/Liga-Ø|Doppelquote/.test(document.getElementById('lst-bilanz').textContent) && !/DEIN Ø/.test(document.getElementById('lst-gegner').textContent) &&
  /SIEGE AN EINEM ABEND/.test(document.getElementById('lst-bests').textContent) && document.querySelectorAll('#lst-form .lst-zelle.s, #lst-form .lst-zelle.n').length >= 1));
/* Ein Profil gehoert hoechstens einem Liga-Spieler: "Michael" mit vollem
   Namen Schmeiss darf nicht auch bei Goebel oder dem Gast Hofmann stehen
   (sonst staenden dort Schmeiss' Wuerfe). */
check('jedes Profil nur bei einem Spieler: Schmeiß hat es, Göbel und der Gast Hofmann nicht', await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.profiles.push({ id: 'u_michi_test', name: 'Michael', voll: 'Michael Schmeiß', hue: 123, created: Date.now() });
  const bild = (key) => { D.action('lst-spieler', { getAttribute: () => key }); return document.querySelector('#liga-statistik .lst-held .lst-bild').outerHTML; };
  const s = bild('Blink 180|Michael Schmeiß'), g = bild('Blink 180|Michael Göbel'), h = bild('Blink 180|Michael Hofmann');
  S.profiles = S.profiles.filter((p) => p.id !== 'u_michi_test'); D.render();
  return /hsl\(123,/.test(s) && !/hsl\(123,/.test(g) && !/hsl\(123,/.test(h);
}));

/* Ligawahl wie in der Tabelle: eine andere Liga kommt vom Server, hat nur Spielberichte. */
{
  /* Ohne Daten vom Server (hier: ohne Konto) ein Hinweis statt "Lädt …". */
  await page.locator('#liga-statistik [data-action="lst-auf"][data-wert="liga"]').click();
  await page.locator('#liga-statistik .lst-pop [data-action="lst-liga"][data-nr="2"]').click();
  await page.waitForFunction(() => !/Lädt/.test(document.getElementById('liga-statistik').textContent), null, { timeout: 5000 }).catch(() => {});
  check('Liga 2 ohne Daten vom Server: ein Hinweis statt einer leeren Statistik', /angemeldet|Verbindung|nicht erreichbar/.test(await text('#liga-statistik')), (await text('#liga-statistik')).slice(0, 160));
  const t = fs.readFileSync(path.join(ROOT, 'js/liga-gesamt-daten.js'), 'utf8');
  apiMock['/api/liga-gesamt'] = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  await page.locator('#liga-statistik [data-action="lst-auf"][data-wert="liga"]').click();
  check('Ligawahl: SDM 4er Liga 1 bis 5, die gewählte (2) markiert, unsere benannt', await page.evaluate(() => {
    const z = [...document.querySelectorAll('#liga-statistik .lst-pop [data-action="lst-liga"]')];
    return z.length === 5 && z[1].classList.contains('an') && z.filter((b) => b.classList.contains('an')).length === 1 && /unsere/.test(z[4].textContent);
  }));
  await page.locator('#liga-statistik .lst-pop [data-action="lst-liga"][data-nr="3"]').click();
  await page.waitForFunction(() => !/Lädt/.test(document.getElementById('liga-statistik').textContent), null, { timeout: 5000 }).catch(() => {});
  await page.locator('#liga-statistik .lst-reiter [data-wert="mannschaft"]').click();
  check('Liga 3: Mannschaft eines Teams dort, ohne Karten aus der App', await page.evaluate(() => {
    const titel = (document.querySelector('#liga-statistik .lst-wer .lst-gross') || {}).textContent || '';
    return /SDM 4er Liga 3/.test(document.querySelector('#liga-statistik .lst-wahl-liga').textContent) && titel && titel !== 'Blink 180' &&
      !document.getElementById('lst-teamavg') && !document.getElementById('lst-aktivitaet') && document.querySelectorAll('#lst-einzelgew .lst-bz').length >= 6 &&
      /SDM 4er Liga 3/.test(document.getElementById('liga-sub').textContent);
  }));
  await page.locator('#liga-statistik .lst-reiter [data-wert="rangliste"]').click();
  check('Liga 3: Rangliste aus den Spielberichten, keiner von uns hervorgehoben', await page.evaluate(() =>
    document.querySelectorAll('#lst-rang-zeilen .lst-rz').length >= 15 && !document.querySelector('#lst-rang-zeilen .lst-rz.wir')));
  await page.locator('#liga-tabs button[data-tab="tabelle"]').click();
  check('die Ligawahl gilt auch in der Tabelle', /SDM 4er Liga 3/.test(await text('#liga-tabelle .lg-ligaknopf')));
  await page.evaluate(() => { const D = window.__dart; D.ui().ligaNr = 5; D.ui().ligaTab = 'statistik'; D.render(); });
  delete apiMock['/api/liga-gesamt'];
}

/* Hell und dunkel, Handy bis Laptop: kein seitlicher Ueberlauf. */
{
  const vpAlt = page.viewportSize();
  const lagen = [];
  for (const vp of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 1366, height: 900 }]) {
    await page.setViewportSize(vp);
    for (const h of [1, 0]) {
      for (const a of ['mannschaft', 'rangliste', 'einzel']) {
        const r = await page.evaluate(({ h, a }) => {
          const D = window.__dart; D.state().settings.hell = h; D.ui().lstAnsicht = a; D.ui().lstSpieler = null; D.ui().lstAuf = ''; D.ui().ligaEinzelAlle = false; D.render();
          const w = window.innerWidth, wurzel = document.getElementById('liga-statistik');
          let breit = null;
          wurzel.querySelectorAll('*').forEach((el) => { const b = el.getBoundingClientRect(); if (!breit && b.width && b.right > w + 1) breit = el.className || el.tagName; });
          return { h: document.documentElement.getAttribute('data-hell'), sw: document.documentElement.scrollWidth, w, breit,
            bg: getComputedStyle(document.querySelector('#liga-statistik .lst-karte')).backgroundColor };
        }, { h, a });
        lagen.push({ vp: vp.width, hell: h, a, ok: r.h === String(h) && r.sw <= r.w && !r.breit && r.bg === (h ? 'rgb(255, 255, 255)' : 'rgb(23, 18, 19)'), r });
      }
    }
  }
  const schlecht = lagen.filter((l) => !l.ok);
  check('hell und dunkel auf 390, 820 (hochkant), 1180 und 1366 px: Karten in den Farben des Entwurfs, kein seitlicher Ueberlauf', !schlecht.length, JSON.stringify(schlecht).slice(0, 400));
  await page.evaluate(() => { const D = window.__dart; D.state().settings.hell = 0; D.ui().lstAnsicht = 'mannschaft'; D.render(); });
  await page.setViewportSize(vpAlt);
}
if (process.env.SHOTS_LST) {
  for (const a of ['mannschaft', 'einzel']) { await page.evaluate((x) => { const D = window.__dart; D.state().settings.hell = 1; D.ui().lstAnsicht = x; D.render(); }, a); await page.waitForTimeout(900); await page.screenshot({ path: process.env.SHOTS_LST + '/handy-' + a + '-hell.png', fullPage: false }); }
  await page.evaluate(() => { const D = window.__dart; D.state().settings.hell = 0; D.ui().lstAnsicht = 'mannschaft'; D.render(); });
}

/* Datenschutz: ein Gast-Konto sieht keine buergerlichen Namen aus den Profilen
   unserer Mitglieder - nur, was die Ligaleitung ohnehin veroeffentlicht. */
/* (Den Server-Teil - p.voll fuer Gast-Konten leer - erledigt server/api.mjs;
   hier: die Statistik selbst zeigt nie den vollen Namen eines Profils.) */
check('Gast-Konto: die Statistik zeigt keinen vollen Namen aus unseren Profilen, nur die Namen der Spielberichte', await page.evaluate(() => {
  const D = window.__dart, S = D.state(), echt = window.DartKonto;
  const p = S.profiles.find((x) => !x.gast && !x.bot && !x.gastKonto && !x.hidden);
  const alt = p.voll; p.voll = 'Zacharias Geheimname';
  window.DartKonto = new Proxy({ nutzer: () => ({ id: 'u_gastsicht', gastKonto: true }) }, { get: (t, k) => (k in t ? t[k] : () => null) });
  let gefunden = false;
  for (const a of ['mannschaft', 'rangliste', 'einzel']) { D.ui().lstAnsicht = a; D.render(); if (/Geheimname/.test(document.getElementById('liga-statistik').textContent)) gefunden = true; }
  p.voll = alt; window.DartKonto = echt; D.ui().lstAnsicht = 'mannschaft'; D.render();
  return !gefunden;
}));

/* Von der Liga in die Statistik des Reiters: die Karten dort werden im Bild sichtbar (der geteilte Beobachter bleibt dran). */
await page.evaluate(() => {
  const D = window.__dart, p = D.state().profiles.find((x) => !x.gast && !x.bot && !x.hidden);
  D.action('stats-person', { getAttribute: () => p.id });
});
check('aus der Liga in die Einzelstatistik des Reiters Statistik', (await visible('#screen-stats')) &&
  (await page.locator('#stats-main .st-seg-ebene button.on[data-wert="person"]').count()) === 1 && (await visible('#stats-main .st-held .av')));
await page.locator('#stats-main .st-karte').first().scrollIntoViewIfNeeded();
await page.waitForTimeout(1200);
check('aus der Liga kommend werden die Karten im Bild sichtbar (der geteilte Beobachter bleibt dran)', await page.evaluate(() => {
  const k = document.querySelector('#stats-main .st-karte');
  return !!k && !k.classList.contains('st-wart') && parseFloat(getComputedStyle(k).opacity) > 0.5 && !document.getElementById('liga-statistik').innerHTML;
}));
await page.evaluate(() => { const D = window.__dart; D.ui().ligaTab = 'plan'; D.setScreen('liga'); });

});

await gruppe('Gaeste: temporaer, dauerhaft, Gast-Konto', async () => {
{
  const r = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const echt = window.DartKonto;
    window.DartKonto = new Proxy({ nutzer: () => ({ id: 'u_ich' }) }, { get: (t, k) => (k in t ? t[k] : () => null) });
    D.setScreen('setup');
    D.action('new-profile');
    const t = document.getElementById('overlay-card').innerText;
    /* Drei Wege: temporaer, dauerhaft - und einladen (das nachgestellte Konto ist ein Mitglied). */
    const wahl = document.querySelectorAll('[data-action="gast-art"]').length === 3 && t.includes('Temporär') && t.includes('Dauerhaft');
    D.ui().overlay.draft.name = 'Dauergast';
    D.ui().overlay.draft.dauer = true;
    D.action('save-profile');
    D.action('new-profile');
    D.ui().overlay.draft.name = 'Kurzgast';
    D.action('save-profile');
    window.DartKonto = echt;
    const dg = S.profiles.find((p) => p.name === 'Dauergast'), kg = S.profiles.find((p) => p.name === 'Kurzgast');
    // 13 Stunden spaeter
    dg.created = kg.created = Date.now() - 13 * 3600e3;
    D.gaesteAufraeumen();
    /* Dauerhaft -> temporaer: die 12 Stunden laufen ab jetzt. */
    D.ui().overlay = { type: 'profile', id: dg.id, draft: { name: dg.name, avatar: null, dbl: null, dauer: false } };
    D.action('save-profile');
    D.gaesteAufraeumen();
    const nochDa = S.profiles.some((p) => p.id === dg.id && !p.hidden);
    dg.dauer = true;
    return { nochDa, wahl, dauer: !!(dg && dg.gast && dg.dauer), dgDa: S.profiles.some((p) => p.name === 'Dauergast' && !p.hidden), kgWeg: !S.profiles.some((p) => p.name === 'Kurzgast') };
  });
  check('angemeldet fragt der Dialog: temporaer oder dauerhaft', r.wahl);
  /* Einladen: ein Mitglied holt einen Link (hier vom nachgestellten Server). */
  {
    const e = await page.evaluate(async () => {
      const D = window.__dart;
      const echt = window.DartKonto;
      let gerufen = null;
      window.DartKonto = new Proxy({
        nutzer: () => ({ id: 'u_ich' }),
        ruf: (m, p, b) => { gerufen = [m, p, b && b.art]; return Promise.resolve({ token: 'e_testtoken1234', art: b.art }); }
      }, { get: (t, k) => (k in t ? t[k] : () => null) });
      D.action('new-profile');
      const drei = document.querySelectorAll('#overlay-card .gast-art button').length;
      D.action('gast-art', { getAttribute: () => '2' });
      await new Promise((r2) => setTimeout(r2, 50));
      const svg = document.querySelectorAll('#einladung-qr svg').length;
      const link = (document.getElementById('einladung-link') || {}).textContent || '';
      const teilen = !!document.querySelector('#overlay-card [data-action="einladung-teilen"]:not([disabled])');
      const speichern = !!document.querySelector('#overlay-card [data-action="save-profile"]');
      D.action('einladung-art', { getAttribute: () => 'mitglied' });
      await new Promise((r2) => setTimeout(r2, 50));
      const art2 = gerufen && gerufen[2];
      D.ui().overlay = null;
      /* Ein Gast-Konto darf nicht einladen: die dritte Wahl fehlt. */
      window.DartKonto = new Proxy({ nutzer: () => ({ id: 'u_gast', gastKonto: true }) }, { get: (t, k) => (k in t ? t[k] : () => null) });
      D.action('new-profile');
      const zweiBeimGast = document.querySelectorAll('#overlay-card .gast-art button').length;
      D.ui().overlay = null;
      window.DartKonto = echt; D.render();
      return { drei, svg, link, teilen, speichern, art2, zweiBeimGast, hatQr: !!window.qrcode };
    });
    check('der Gast-Dialog bietet drei Wege: temporaer, dauerhaft, einladen', e.drei === 3, String(e.drei));
    /* Im Einzeldatei-Buendel gibt es kein js/qr.js - dann steht dort kein Bild, aber der Link. */
    check('Einladen zeigt einen QR-Code (mit js/qr.js)', e.svg === (e.hatQr ? 1 : 0), String(e.svg));
    check('und den Link mit ?einladung=TOKEN', e.link.includes('?einladung=e_testtoken1234'), e.link);
    check('Link teilen ist bereit, Speichern gibt es hier nicht', e.teilen && !e.speichern);
    check('Vereinsmitglied holt einen eigenen Link', e.art2 === 'mitglied', String(e.art2));
    check('ein Gast-Konto kann nicht einladen', e.zweiBeimGast === 2, String(e.zweiBeimGast));
  }
  check('der dauerhafte Gast wird so gespeichert', r.dauer);
  check('nach 12 Stunden bleibt der dauerhafte Gast', r.dgDa);
  check('der temporaere Gast (ohne Spiel) ist weg', r.kgWeg);
  check('wieder auf temporaer gestellt: bleibt noch 12 Stunden', r.nochDa);
}
{
  const r = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.profiles.push({ id: 'u_gastkonto', name: 'Besuchskonto', avatar: null, hue: 30, created: Date.now(), gastKonto: true });
    const echt = window.DartKonto;
    window.DartKonto = new Proxy({ nutzer: () => ({ id: 'u_gastkonto', gastKonto: true }) }, { get: (t, k) => (k in t ? t[k] : () => null) });
    D.setScreen('liga'); D.ui().ligaTab = 'plan'; D.render();
    /* Am Spieltag selbst - sonst fehlte GAME ON ohnehin (Handy-Block 2). */
    const w = document.querySelector('#liga-liste .liga-spieltag.wahl');
    window.__ligaHeute = window.LIGA_DATEN.liga.termine.find((x) => x.id === w.getAttribute('data-id')).tag; D.render();
    const plan = document.getElementById('liga-plan').innerHTML;
    const keinStart = !plan.includes('data-action="liga-spiel"') && plan.includes('Live-Ticker');
    window.DartKonto = echt; window.__ligaHeute = '2026-10-01'; D.render();
    return { keinStart };
  });
  check('ein Gast-Konto sieht keinen "Ligaspiel starten"-Knopf, sondern den Hinweis auf den Live-Ticker', r.keinStart);
  const imKader = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const alt = { game: S.game, matches: S.matches, tour: S.tour, current: S.current };
    S.game = null; S.matches = []; S.tour = null; S.current = null;
    D.setScreen('liga'); D.ui().ligaTab = 'plan'; D.render();
    const w = document.querySelector('#liga-liste .liga-spieltag.wahl');
    window.__ligaHeute = window.LIGA_DATEN.liga.termine.find((x) => x.id === w.getAttribute('data-id')).tag; D.render();
    const knopf = document.querySelector('#liga-karte [data-action="liga-spiel"]');
    D.action('liga-spiel', knopf);
    const o = D.ui().overlay;
    /* Game Day (Redesign): die Aufstellung unserer Seite mit den Kader-Chips. */
    if (S.ligaTag) { S.ligaTag.platz = 'S1'; S.ligaTag.geholt = true; S.ligaTag.plaetze = { S1: { meiner: true, bereit: false, teile: '' }, S2: null }; }
    if (o) { o.panel = 'auf'; o.seite = 'wir'; }
    D.render();
    const html = document.getElementById('overlay-card').innerHTML;
    const chips = document.querySelectorAll('#overlay-card [data-action="gd-chip"][data-seite="wir"]').length;
    D.ui().overlay = null; delete S.ligaTag;
    window.__ligaHeute = '2026-10-01';
    Object.assign(S, alt); D.render();
    return !!o && o.type === 'liga-start' && !html.includes('Besuchskonto') && chips >= 2;
  });
  check('in der Ligaspiel-Aufstellung steht kein Gast-Konto zur Wahl', imKader);
  /* Aufstellung (Julius 03.12.): Kader in einer Spalte nach Skill, Spieler
     am Griff auf eine Position ziehen, Positionen untereinander tauschen. */
  {
    const vpGd = page.viewportSize();
    await page.setViewportSize({ width: 1180, height: 820 });
    const vorher = await page.evaluate(() => {
      const D = window.__dart, S = D.state();
      window.__gdAlt = { game: S.game, matches: S.matches, tour: S.tour, current: S.current };
      S.game = null; S.matches = []; S.tour = null; S.current = null;
      D.setScreen('liga'); D.ui().ligaTab = 'plan'; D.render();
      const w = document.querySelector('#liga-liste .liga-spieltag.wahl');
      window.__ligaHeute = window.LIGA_DATEN.liga.termine.find((x) => x.id === w.getAttribute('data-id')).tag; D.render();
      D.action('liga-spiel', document.querySelector('#liga-karte [data-action="liga-spiel"]'));
      const o = D.ui().overlay;
      S.ligaTag.platz = 'S1'; S.ligaTag.geholt = true; S.ligaTag.plaetze = { S1: { meiner: true, bereit: false, teile: '' }, S2: null };
      o.panel = 'auf'; o.seite = 'wir'; D.render();
      const zeilen = [...document.querySelectorAll('.gd-panel .gd-spieler')];
      const frei = zeilen.find((z) => !z.classList.contains('drin'));
      return { id: frei && frei.getAttribute('data-id'), eineSpalte: new Set(zeilen.map((z) => Math.round(z.getBoundingClientRect().left))).size === 1, griffe: document.querySelectorAll('.gd-panel .gd-spieler .gd-griff').length === zeilen.length, erster: S.ligaTag.d.wir[0] };
    });
    check('Aufstellung: der Kader steht in einer Spalte, jede Zeile mit Griff', vorher.eineSpalte && vorher.griffe, JSON.stringify(vorher));
    /* Die Tafel wird gelegentlich von einem Neuzeichnen zwischendurch wieder
       zugeklappt (sporadisch, 15.12.2026: boundingBox null, danach brach die
       Gruppe ohne Aufraeumen ab und riss ein Dutzend weitere mit). Deshalb:
       auf die Zeilen warten, notfalls die Tafel noch einmal aufklappen. */
    const tafelDa = async (sel) => {
      for (let n = 0; n < 3; n++) {
        if (await page.locator(sel).first().isVisible().catch(() => false)) return true;
        await page.evaluate(() => { const D = window.__dart, o = D.ui().overlay; if (o) { o.panel = 'auf'; o.seite = 'wir'; D.render(); } });
        await page.waitForTimeout(200);
      }
      return false;
    };
    const ziehe = async (von, nach) => {
      if (!(await tafelDa(von)) || !(await tafelDa(nach))) return;
      const a = await page.locator(von).first().boundingBox(), z = await page.locator(nach).first().boundingBox();
      if (!a || !z) return;
      const sx = a.x + a.width - 14, sy = a.y + a.height / 2;
      await page.mouse.move(sx, sy); await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(sx + (z.x + z.width / 2 - sx) * i / 8, sy + (z.y + z.height / 2 - sy) * i / 8);
      await page.mouse.up();
    };
    if (vorher.id) {
      await ziehe(`.gd-panel .gd-spieler[data-id="${vorher.id}"]`, '.gd-panel .gd-auf-zeile[data-gd-ziel="4"]');
      check('Aufstellung: ein Spieler laesst sich auf Position 5 ziehen', await page.evaluate((id) => window.__dart.state().ligaTag.d.wirE[0] === id, vorher.id));
      await ziehe('.gd-panel .gd-auf-zeile[data-gd-ziel="4"]', '.gd-panel .gd-auf-zeile[data-gd-ziel="0"]');
      check('Aufstellung: zwei Positionen tauschen beim Ziehen', await page.evaluate(([id, erster]) => { const d = window.__dart.state().ligaTag.d; return d.wir[0] === id && d.wirE[0] === erster; }, [vorher.id, vorher.erster]));
      await page.locator(`.gd-panel .gd-spieler[data-id="${vorher.erster}"]`).click();
      check('Aufstellung: Antippen nimmt weiter heraus', await page.evaluate((x) => window.__dart.state().ligaTag.d.wirE.indexOf(x) < 0 && window.__dart.state().ligaTag.d.wir.indexOf(x) < 0, vorher.erster));
    }
    await page.evaluate(() => {
      const D = window.__dart, S = D.state();
      D.ui().overlay = null; delete S.ligaTag; window.__ligaHeute = '2026-10-01';
      Object.assign(S, window.__gdAlt); D.render();
    });
    await page.setViewportSize(vpGd);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.profiles = S.profiles.filter((p) => p.name !== 'Dauergast' && p.name !== 'Besuchskonto');
    S.lineup = S.lineup.filter((id) => S.profiles.some((p) => p.id === id));
    D.save(); D.setScreen('setup');
  });
}

});

await gruppe('Archiv-Nachtrag vom Server: Einzel und Besetzung (nachgetragener Wechsel)', async () => {
{
  const r = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const h = S.history.find((x) => x.liga && !x.liga.uebung);
    const alt = JSON.parse(JSON.stringify(h));
    const m = h.matches.find((x) => x.done && !x.kampflos);
    const ersatz = { id: 'u_ersatz', name: 'Ersatz', avatar: null, hue: 50, created: Date.now() };
    S.profiles.push(ersatz);
    const raus = m.p.find((id) => h.liga.wir.indexOf(id) >= 0);
    const payload = JSON.parse(JSON.stringify(h));
    const tausch = (id) => (id === raus ? ersatz.id : id);
    const pm = payload.matches.find((x) => x.id === m.id);
    pm.p = pm.p.map(tausch); pm.starter = tausch(pm.starter); pm.winner = tausch(pm.winner);
    pm.legs.forEach((l) => { l.starter = tausch(l.starter); l.winner = tausch(l.winner); l.visits.forEach((v) => { v.p = tausch(v.p); }); });
    payload.liga.wir = payload.liga.wir.concat([ersatz.id]);
    payload.liga.heimSpieler = (payload.liga.heimSpieler || payload.liga.wir).concat([ersatz.id]);
    payload.liga.berichtFelderKf = { kaputt: 'vom Server' };
    payload.stand = (h.stand || 0) + 1;
    h.liga.berichtFelderKf = { lokal: 'bleibt' };
    D.uebernehmeSpiele([{ id: h.id, payload }]);
    const neu = S.history.find((x) => x.id === h.id);
    const nm = neu.matches.find((x) => x.id === m.id);
    const ok = nm.p.indexOf(ersatz.id) >= 0 && nm.p.indexOf(raus) < 0 && neu.liga.wir.indexOf(ersatz.id) >= 0 &&
      neu.liga.berichtFelderKf.lokal === 'bleibt' && !neu.liga.berichtFelderKf.kaputt;
    S.history[S.history.indexOf(neu)] = alt;
    S.profiles = S.profiles.filter((p) => p.id !== 'u_ersatz'); D.save();
    return ok;
  });
  check('das Einzel haengt am eingewechselten Spieler, Bericht-Korrekturen bleiben lokal', r);
}

});

await gruppe('Rangliste nur mit Stammspielern, Aufstellung nach Nutzung', async () => {
await page.evaluate(() => { window.__dart.ui().boardMode = '501'; });
await rangAuf();
check('kein Gast steht in der Rangliste', await page.evaluate(() => {
  const S = window.__dart.state();
  const gaeste = S.profiles.filter((p) => p.gast).map((p) => p.name);
  const t = document.getElementById('board-list').innerText;
  return gaeste.every((n) => !t.includes(n));
}));
await page.evaluate(() => window.__dart.setScreen('setup'));
check('die Aufstellung sortiert Vielspieler nach oben und Gaeste ans Ende',
  await page.evaluate(() => {
    const S = window.__dart.state();
    const reihen = [...document.querySelectorAll('#roster .roster-item')];
    const gastAb = reihen.findIndex((r) => r.querySelector('.gast-marke'));
    // Nach dem Gast-Marker darf kein Stammspieler mehr kommen.
    return gastAb === -1 || reihen.slice(gastAb).every((r) => r.querySelector('.gast-marke'));
  }));
/* Neuer Gast: schlanker Dialog ohne Liga-Namen und ohne Lieblingsdoppel (15.12.). */
await page.locator('#screen-setup [data-action="new-profile"]').click();
check('der Gast-Dialog fragt keine Liga-Namen ab',
  (await page.locator('[data-role="profile-vor"]').count()) === 0 &&
  (await page.locator('[data-role="profile-name"]').count()) === 1);
check('ein Lieblingsdoppel wird nicht mehr abgefragt',
  (await page.locator('[data-role="profile-double"]').count()) === 0);
await page.locator('[data-action="ov-cancel"]').click();

});

await gruppe('Neuer Spieler: kein leerer, doppelter Name nur mit Bestaetigung', async () => {
{
  const anzahl = await page.evaluate(() => window.__dart.state().profiles.length);
  await page.locator('#screen-setup [data-action="new-profile"]').click();
  await page.locator('[data-role="profile-name"]').fill('   ');
  await page.locator('[data-action="save-profile"]').click();
  check('leerer Name wird nicht gespeichert, der Dialog sagt warum',
    (await text('#overlay-card')).includes('Bitte einen Namen eingeben') &&
    (await page.evaluate(() => window.__dart.state().profiles.length)) === anzahl);
  const vorhanden = await page.evaluate(() => window.__dart.activeProfiles()[0].name);
  await page.locator('[data-role="profile-name"]').fill(vorhanden);
  await page.locator('[data-action="save-profile"]').click();
  check('doppelter Name: erst ein Hinweis', (await text('#overlay-card')).includes('gibt es schon') &&
    (await page.evaluate(() => window.__dart.state().profiles.length)) === anzahl);
  await page.locator('[data-action="save-profile"]').click();
  check('beim zweiten Speichern gilt es', (await page.evaluate(() => window.__dart.state().profiles.length)) === anzahl + 1);
  /* Den eben angelegten Doppelgaenger gleich wieder loswerden. */
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const neu = S.profiles[S.profiles.length - 1];
    S.profiles = S.profiles.filter((x) => x.id !== neu.id);
    S.lineup = S.lineup.filter((x) => x !== neu.id);
    D.save(); D.setScreen('setup');
  });
}

});

await gruppe('Wer gerade spielt, laesst sich nicht loeschen', async () => {
{
  const erg = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.profiles.push({ id: 'offline_neu', name: 'Neuling', avatar: null, hue: 4, created: Date.now() });
    S.game = { id: 'lauf1', kind: 'cricket', players: ['offline_neu', D.activeProfiles()[0].id], throws: [], scoring: true, done: false, winner: null, started: true, at: null };
    D.save();
    D.ui().overlay = { type: 'profile', id: 'offline_neu', draft: { name: 'Neuling', avatar: null, dbl: null, vor: '', nach: '' } };
    D.render();
    const knopf = document.querySelector('#overlay-card [data-action="delete-profile"]');
    S.game = null;
    S.profiles = S.profiles.filter((p) => p.id !== 'offline_neu');
    D.ui().overlay = null; D.save(); D.setScreen('setup');
    return !!knopf;
  });
  check('kein Loeschen-Knopf fuer einen Spieler im laufenden Spiel', erg === false);
}

});

await gruppe('Gast direkt loeschen', async () => {
await page.evaluate(() => window.__dart.setScreen('players'));
check('der Dachauer Gast steht in der Spielerliste', (await text('#players-list')).includes('Dachau 1'));
await profilOeffnen('#players-list .player-card:has-text("Dachau 1")');
await page.locator('[data-action="edit-current-profile"]').click();
check('der Dialog bietet direktes Loeschen an',
  (await page.locator('[data-action="delete-guest"]').count()) === 1);
await page.locator('[data-action="delete-guest"]').click();
check('Loeschen fragt einmal nach', (await text('#overlay-card')).includes('Ja, Gast löschen'));
await page.locator('[data-action="delete-guest"]').click();
check('der Gast ist sofort aus der Spielerliste verschwunden',
  !(await text('#players-list')).includes('Dachau 1'));
check('seine Einzel bleiben in der Historie erhalten', await page.evaluate(() => {
  const h = window.__dart.state().history.find((x) => x.liga);
  return !!h && h.matches.some((m) => m.done);
}));
await rangAuf();
check('aus der Rangliste ist er ebenfalls raus', !(await text('#board-list')).includes('Dachau 1'));

/* Aufraeumen fuer die folgenden Gruppen – Liga-Archiv und Dachauer Gaeste
   verschwinden wieder, der Rest der Suite rechnet ohne sie. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.history = S.history.filter((h) => !h.liga);
  S.profiles = S.profiles.filter((p) => !(p.gast && p.name.indexOf('Dachau') === 0));
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.ui().boardMode = '501';
  D.setScreen('setup');
});

});

await gruppe('Ausbullen per Tastatur OHNE Turnier-Modus: der Bull-Sieger beginnt', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 2).map((p) => p.id);
  S.mode = '501'; S.settings.start = 501; S.settings.bestOf = 3;
  D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await page.evaluate(() => { window.__dart.ui().turnier = false; window.__dart.render(); });
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.keyboard.press('Numpad6');
await page.keyboard.press('NumpadEnter');
check('Spieler 2 gewinnt das Bullen und ist dran - ohne geschenkte 0-Aufnahme', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m);
  return D.state().screen === 'game' && m.starter === m.p[1] && l.visits.length === 0 &&
    D.state().matches[0].legs[0].starter === m.p[1];
}));

});

await gruppe('Turnier-Menue: naechstes Einzel per Tastatur waehlen und starten', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 3).map((p) => p.id);
  S.mode = '501'; S.settings.start = 501; S.settings.bestOf = 1;
  D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
check('ohne Tastendruck ist im Spielplan nichts markiert', await page.evaluate(() => !document.querySelector('#schedule .match-row.wahl')));
await page.keyboard.press('Numpad2');
planWahl = () => page.evaluate(() => {
  const z = document.querySelector('#schedule .match-row.wahl');
  return z ? [...document.querySelectorAll('#schedule .match-row')].indexOf(z) : -1;
});
check('erster Druck markiert das naechste offene Einzel', (await planWahl()) === 0);
await page.keyboard.press('Numpad2');
check('2 geht ein Einzel weiter runter', (await planWahl()) === 1);
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
check('am Ende bleibt die Wahl stehen', (await planWahl()) === 2);
await page.keyboard.press('Numpad8');
check('8 geht wieder hoch', (await planWahl()) === 1);
await page.keyboard.press('NumpadEnter');
check('Enter startet das gewaehlte Einzel (Ausbullen)', await page.evaluate(() => {
  const S = window.__dart.state(); return S.screen === 'bulloff' && S.current === S.matches[1].id;
}));
await page.locator('#screen-bulloff > [data-action="to-tournament"]').click();
check('zurueck im Spielplan', await page.evaluate(() => window.__dart.state().screen === 'tournament'));

});

await gruppe('Ausbullen und Checkout am Board per Tastatur', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 2).map((p) => p.id);
  S.mode = '501'; S.settings.start = 501; S.settings.bestOf = 1;
  D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await page.evaluate(() => { window.__dart.ui().turnier = true; window.__dart.render && window.__dart.render(); });
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
check('das Ausbullen traegt den Board-Zuschnitt', await page.evaluate(() =>
  document.getElementById('screen-bulloff').classList.contains('turnier')));
check('ohne Tastendruck ist niemand markiert (Touch-Betrieb)', await page.evaluate(() =>
  !document.querySelector('#screen-bulloff .wahl')));
check('die Wahl ist auch ohne Turnier-Modus SICHTBAR markiert (Rahmen)', await page.evaluate(() => {
  const D = window.__dart; D.ui().turnier = false; D.ui().bullTastatur = true; D.render();
  const el = document.querySelector('#bulloff-buttons button.wahl');
  const st = el && getComputedStyle(el);
  /* Rahmen als Umriss oder (Entwurf Ausbullen) als blauer Ring per box-shadow. */
  const ok = !!st && ((st.outlineStyle === 'solid' && parseFloat(st.outlineWidth) >= 2) || (st.boxShadow && st.boxShadow !== 'none' && /3px/.test(st.boxShadow)));
  D.ui().turnier = true; D.render();
  return ok;
}));
await page.locator('#bulloff-sub').click();
check('Antippen neben die Knoepfe nimmt die Markierung wieder weg', await page.evaluate(() =>
  !document.querySelector('#screen-bulloff .wahl')));
await page.keyboard.press('ArrowRight');
check('Pfeil rechts wechselt den Kandidaten', await page.evaluate(() =>
  document.querySelectorAll('#bulloff-buttons button')[1].classList.contains('wahl')));
/* Ziffernblock als Pfeile (Belegung am Board): 4 = links, 6 = rechts. */
await page.keyboard.press('Numpad4');
check('Ziffernblock 4 wirkt wie Pfeil links', await page.evaluate(() =>
  document.querySelectorAll('#bulloff-buttons button')[0].classList.contains('wahl')));
await page.keyboard.press('Numpad6');
check('Ziffernblock 6 wirkt wie Pfeil rechts', await page.evaluate(() =>
  document.querySelectorAll('#bulloff-buttons button')[1].classList.contains('wahl')));
await page.keyboard.press('ArrowDown');
check('Pfeil runter markiert "Zurück" unter den Namen', await page.evaluate(() =>
  document.querySelector('#screen-bulloff > [data-action="to-tournament"]').classList.contains('wahl')));
await page.keyboard.press('ArrowUp');
check('Pfeil hoch fuehrt wieder zum Namen', await page.evaluate(() =>
  document.querySelectorAll('#bulloff-buttons button')[1].classList.contains('wahl') &&
  !document.querySelector('#screen-bulloff > [data-action="to-tournament"]').classList.contains('wahl')));
/* Satechi-Ziffernblock: 8 = hoch, 2 = runter, "/" = Tab. */
await page.keyboard.press('Numpad2');
check('Ziffernblock 2 fuehrt runter auf "Zurück"', await page.evaluate(() =>
  document.querySelector('#screen-bulloff > [data-action="to-tournament"]').classList.contains('wahl')));
await page.keyboard.press('Numpad8');
check('Ziffernblock 8 fuehrt wieder hoch zum Namen', await page.evaluate(() =>
  document.querySelectorAll('#bulloff-buttons button')[1].classList.contains('wahl')));
await page.keyboard.press('NumpadDivide');
await page.keyboard.press('NumpadDivide');
await page.keyboard.press('NumpadDivide');
check('"/" springt wie Tab weiter (3x: Zurueck, erster, zweiter Name)', await page.evaluate(() =>
  document.querySelectorAll('#bulloff-buttons button')[1].classList.contains('wahl')));
await page.keyboard.press('Enter');
check('Enter setzt den Anwerfer und startet in der Riesenanzeige',
  (await padIst('turnier')) && await page.evaluate(() => {
    const m = window.__dart.currentMatch();
    return m.starter === m.p[1];
  }));
/* Beim Tippen wackelt nichts: Eingabefeld und Karten behalten ihre Hoehe. */
{
  const masse = () => page.evaluate(() => ['#lz-spiel .lz-fuss .lz-tipp-feld', '#lz-spiel .lz-karte', '#lz-spiel .lz-fuss']
    .map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)).join(','));
  const vorher = await masse();
  await page.keyboard.type('41');
  check('die erste Ziffer aendert keine Hoehe (Eingabefeld, Karten)', (await masse()) === vorher, vorher + ' -> ' + (await masse()));
  await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');
}
/* "clear" bucht den REST: 501 Rest, "321" + clear = 180 geworfen. */
await page.keyboard.type('321'); await page.keyboard.press('NumLock');
check('"clear" bucht das Getippte als Rest (321 Rest = 180 geworfen)', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch(), l = D.activeLeg(m);
  return l.visits.length === 1 && l.visits[0].s === 180;
}));
await page.keyboard.press('Backspace');   // leeres Feld: Aufnahme zurueck
check('und laesst sich wie jede Aufnahme zuruecknehmen', await page.evaluate(() =>
  window.__dart.activeLeg(window.__dart.currentMatch()).visits.length === 0));
await page.keyboard.type('45'); await page.keyboard.press('NumpadSubtract');
check('"-" bucht ueberworfen: zaehlt nicht, Rest bleibt, Getipptes verfaellt', await page.evaluate(() => {
  const D = window.__dart, l = D.activeLeg(D.currentMatch());
  return l.visits.length === 1 && l.visits[0].b === true && l.visits[0].s === 0 && D.ui().input === '';
}));
await page.keyboard.press('Backspace');
check('und laesst sich zuruecknehmen', await page.evaluate(() =>
  window.__dart.activeLeg(window.__dart.currentMatch()).visits.length === 0));
await page.keyboard.press('NumpadMultiply');
check('"*" ausserhalb der Liga tut nichts', await page.evaluate(() => !window.__dart.ui().overlay));
await page.keyboard.down('NumpadAdd');
check('"+" gedrueckt halten zeigt die Liste aller Wuerfe', await page.evaluate(() => document.getElementById('screen-game').classList.contains('verlauf')));
await page.keyboard.up('NumpadAdd');
check('Loslassen fuehrt zurueck', await page.evaluate(() => !document.getElementById('screen-game').classList.contains('verlauf')));
/* Auf Rest 40 spielen, dann die Dart-Frage mit Pfeilen beantworten. */
{
  const tp = async (z) => { await page.keyboard.type(z); await page.keyboard.press('Enter'); };
  await tp('180'); await tp('60'); await tp('180'); await tp('60'); await tp('101'); await tp('60');
  await tp('40');
}
check('die Dart-Frage markiert die erste Antwort', await page.evaluate(() => {
  const o = window.__dart.ui().overlay, b = document.querySelector('#overlay-card .lz-co-n.an b');
  return o && o.type === 'checkout-darts' && o.gew === 1 && !!b && b.textContent.trim() === '1';
}));
await page.keyboard.press('ArrowRight');
check('Pfeil rechts waehlt 2 Darts', await page.evaluate(() =>
  window.__dart.ui().overlay.gew === 2 && document.querySelector('#overlay-card .lz-co-n.an b').textContent.trim() === '2'));
await page.keyboard.press('Enter');
check('danach fragt die App per Tastatur nach dem Doppel, D20 ist gewaehlt', await page.evaluate(() => {
  const o = window.__dart.ui().overlay;
  return !!(o && o.type === 'checkout-doppel') && o.dp === 20 && !!document.querySelector('#overlay-card [data-action="co-doppel"][data-d="20"].an');
}));
await page.keyboard.press('Enter');
check('Enter bucht den Checkout mit 2 Darts auf D20', await page.evaluate(() => {
  const m = window.__dart.currentMatch();
  const co = m.legs[0].visits.filter((x) => x.c)[0];
  return m.done && co && co.d === 2 && co.dd === 20;
}));
check('danach uebernimmt die grosse Endsequenz', await page.evaluate(() => {
  const o = window.__dart.ui().overlay;
  return o && o.type === 'turnier-ende';
}));
await page.waitForTimeout(450);
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
check('zweite Wahl: die Uebersicht', await visible('#screen-tournament'));
await page.waitForTimeout(900);
await page.keyboard.press('Enter');
check('ohne offene Spiele fuehrt Enter zum Endstand', await visible('#screen-winner'));
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.matches = []; S.tour = null; S.current = null; S.game = null;
  S.settings.turnierModus = 0; D.ui().turnier = false;
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
});

});

await gruppe('spielDart bucht in jedem Modus', async () => {
/* Die zentrale Weiche fuer alle Dart-Quellen (Board-Tasten, Tastatur,
   kuenftig Kamera): je Bildschirm die passende Buchung, die Rueckgabe sagt,
   ob gebucht wurde. */
check('auf dem Setup-Bildschirm wird nichts gebucht',
  (await page.evaluate(() => window.__dart.spielDart(3, 20))) === false);
/* X01 */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 2).map((p) => p.id);
  S.mode = '501'; S.settings.start = 501; S.settings.bestOf = 1;
  D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await page.locator('#schedule .match-row .go:not(.wo)').first().click();
await page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
await page.waitForTimeout(200);   // Schonfrist nach dem Start verstreichen lassen
check('spielDart bucht die T20 im X01', await page.evaluate(() =>
  window.__dart.spielDart(3, 20) === true &&
  window.__dart.ui().darts.length === 1 && window.__dart.ui().darts[0].v === 60));
check('Triple aufs Bull heisst grosses Bull (50)', await page.evaluate(() =>
  window.__dart.spielDart(3, 25) === true && window.__dart.ui().darts[1].v === 50));
/* Cricket */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  D.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="cricket"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await page.waitForTimeout(200);
check('spielDart bucht im Cricket', await page.evaluate(() =>
  window.__dart.spielDart(3, 20) === true &&
  window.__dart.game().throws.length === 1 && window.__dart.game().throws[0].m === 3));
/* Round the World */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; D.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="rtw"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await page.waitForTimeout(200);
check('spielDart bucht im Round the World', await page.evaluate(() =>
  window.__dart.spielDart(1, 1) === true && window.__dart.game().throws.length === 1));
/* Finisher */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; D.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="finisher"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await page.waitForTimeout(200);
check('spielDart bucht im Finisher', await page.evaluate(() =>
  window.__dart.spielDart(1, 0) === true &&
  window.__dart.finisherRunde().throws.length === 1));
/* Aufraeumen: die folgenden Gruppen rechnen mit vier Spielern im 501. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  S.mode = '501';
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
});

});

await gruppe('Spiel-Reiter findet zurueck ins Schnelle Spiel', async () => {
/* Der Nav-Handler sprang frueher auf S.game.kind - beim Schnellen Spiel
   heisst der aber 'quick', diesen Bildschirm gibt es nicht, und die Seite
   blieb schwarz (gespeichert sogar ueber den Neustart hinweg). */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null;
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 2).map((p) => p.id);
  D.setScreen('setup');
});
await page.locator('[data-action="set-mode"][data-value="quick"]').click();
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
check('das Schnelle Spiel laeuft', await visible('#screen-game'));
await page.evaluate(() => window.__dart.setScreen('players'));
});

await gruppe('Spieler am Tablet: Schnellansicht und Filter', async () => {
/* Hier laeuft die Suite im Handy-Format - fuer die Schnellansicht kurz aufs Tablet. */
vpTablet = page.viewportSize();
await page.setViewportSize({ width: 1133, height: 744 });
await page.waitForFunction(() => matchMedia('(min-width: 700px) and (min-height: 501px)').matches);
await page.evaluate(() => window.__dart.setScreen('players'));
check('am Tablet steht rechts die Schnellansicht des ersten Spielers', await page.evaluate(() => {
  const s = document.getElementById('players-schnell'), erste = document.querySelector('#players-list .player-card');
  return !!s && !s.classList.contains('hidden') && erste.classList.contains('active') &&
    s.querySelector('.ps-name').textContent === erste.querySelector('.pc-nm').textContent &&
    s.querySelectorAll('.st-mini').length === 6 && s.querySelector('.st-pillen') !== null && s.querySelector('[data-action="stats-person"]') !== null;
}));
await page.locator('#players-list .player-card').nth(1).click();
check('ein Tipp auf eine andere Karte wechselt die Schnellansicht', await page.evaluate(() => {
  const s = document.getElementById('players-schnell'), zweite = document.querySelectorAll('#players-list .player-card')[1];
  return zweite.classList.contains('active') && s.querySelector('.ps-name').textContent === zweite.querySelector('.pc-nm').textContent;
}));
await page.locator('#players-filter [data-value="gast"]').click();
check('Filter Gaeste: nur Gaeste und Gast-Konten', await page.evaluate(() => {
  const S = window.__dart.state();
  const ids = [...document.querySelectorAll('#players-list .player-card')].map((c) => c.getAttribute('data-id'));
  /* Zu diesem Zeitpunkt kann die Liste auch leer sein - dann steht 'Niemand in dieser Auswahl'. */
  return ids.every((id) => { const p = S.profiles.find((x) => x.id === id); return p && (p.gast || p.gastKonto); }) && (ids.length > 0 || /Niemand/.test(document.getElementById('players-list').textContent));
}));
await page.locator('#players-filter [data-value="team"]').click();
check('Filter Team: keine Gaeste', await page.evaluate(() => {
  const S = window.__dart.state();
  const ids = [...document.querySelectorAll('#players-list .player-card')].map((c) => c.getAttribute('data-id'));
  return ids.length > 0 && ids.every((id) => { const p = S.profiles.find((x) => x.id === id); return p && !p.gast && !p.gastKonto; });
}));
await page.locator('#players-filter [data-value="alle"]').click();
await page.setViewportSize(vpTablet);
await page.waitForFunction(() => !matchMedia('(min-width: 700px) and (min-height: 501px)').matches);
await page.evaluate(() => window.__dart.setScreen('players'));
check('zurueck am Handy: der Tipp auf die Karte oeffnet wieder das Profil', (await page.locator('#players-list .player-card').first().getAttribute('data-action')) === 'open-profile');
await profilOeffnen('#players-list .player-card');
check('das Profil ist offen', await visible('#screen-profile'));
await navTo('setup');
check('der Spiel-Reiter fuehrt zurueck aufs Board', await visible('#screen-game'));
check('und kein Bildschirm bleibt schwarz', await page.evaluate(() =>
  !!document.querySelector('.screen.active')));
/* Selbstheilung: ein kaputt gespeicherter Bildschirmname darf die App nach
   dem Neustart nicht schwarz lassen. */
await page.evaluate(() => {
  window.__dart.state().screen = 'kaputt';
  window.__dart.save();
});
await page.reload();
check('nach Neustart mit kaputtem Bildschirm laeuft das Spiel weiter',
  await visible('#screen-game'),
  await page.evaluate(() => window.__dart.state().screen));
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.mode = '501';
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
});

});

await gruppe('Ohne Server bleibt es die lokale App', async () => {
/* Aus dem laufenden Cricket zurück ins Setup – dort ist die Navigation
   sichtbar, im Spiel wird sie bewusst ausgeblendet. */
await page.evaluate(() => window.__dart.setScreen('setup'));
check('ohne Backend fuehrt das Zahnrad in die Einstellungen ohne Profil und Konto', await page.evaluate(() => {
  const D = window.__dart; D.setScreen('setup');
  const sichtbar = !document.getElementById('nav-konto').classList.contains('hidden');
  document.getElementById('nav-konto').click();
  const b = [...document.querySelectorAll('#screen-einst .ei-bereich')].map((x) => x.getAttribute('data-value'));
  const ok = sichtbar && D.state().screen === 'einst' && !b.includes('profil') && !b.includes('konto') && b.includes('spiel') && b.includes('darst') && b.includes('team');
  D.setScreen('setup');
  return ok;
}));
/* Einstellungen (Entwurf "Spiel", 29.11.): Spiel, Team, Darstellung gehen
   auch ohne Konto; am Handy eigener Kopf mit "Zurück". */
await page.evaluate(() => { const D = window.__dart; D.ui().einstBereich = 'spiel'; D.setScreen('setup'); });
await page.locator('#nav-konto').click();
check('Spiel: Klänge und Feiern als Haken, Eingabe als Leiste', (await page.locator('#screen-einst .ei-haken').count()) === 2 &&
  (await page.locator('#screen-einst .ei-seg [data-action="eingabe"]').count()) >= 3);
await page.locator('#screen-einst [data-action="schalter"][data-key="ton"]').click();
check('Klänge aus nach einem Tipp, auch im Startbild', (await page.evaluate(() => window.__dart.state().settings.ton)) === 0);
await page.locator('#screen-einst [data-action="schalter"][data-key="ton"]').click();
check('und wieder an', (await page.evaluate(() => window.__dart.state().settings.ton)) === 1);
await page.locator('#screen-einst .ei-bereich[data-value="darst"]').click();
await page.locator('#screen-einst [data-action="le-wert"][data-k="modus"][data-value="1"]').click();
check('Darstellung hell: die Einstellungen selbst werden hell', await page.evaluate(() =>
  window.__dart.state().settings.hell === 1 && document.documentElement.getAttribute('data-hell') === '1'));
await page.locator('#screen-einst [data-action="le-wert"][data-k="modus"][data-value="0"]').click();
await page.locator('#screen-einst .ei-bereich[data-value="team"]').click();
check('Team: die Liga-Einstellungen untereinander (Vereinsheim bis Kasse)', (await page.locator('#screen-einst .ei-abschnitt').count()) === 6 &&
  /Ligaspiel/.test(await page.locator('#screen-einst .ei-karte').textContent()));
check('am Handy: eigener Kopf mit Zurück, keine Leiste unten', (await visible('#screen-einst .ei-zurueck')) && !(await visible('#nav')));
await page.locator('#screen-einst .ei-zurueck').click();
check('Zurück fuehrt dahin, woher man kam', (await page.evaluate(() => window.__dart.state().screen)) === 'setup');
await page.evaluate(() => window.__dart.setScreen('liga'));
await page.locator('#liga-kopf [data-action="liga-einst"]').click();
check('das Liga-Zahnrad oeffnet Einstellungen › Team', await page.evaluate(() => window.__dart.state().screen === 'einst' && window.__dart.ui().einstBereich === 'team'));
await page.locator('#screen-einst .ei-zurueck').click();
check('…und Zurück fuehrt in die Liga', (await page.evaluate(() => window.__dart.state().screen)) === 'liga');
await page.evaluate(() => window.__dart.setScreen('setup'));
check('keine Konto-Schicht angemeldet', await page.evaluate(() => !window.DartKonto));
check('Statuszeile bleibt unsichtbar', await page.locator('#sync-status').isHidden());
check('Aufstellung funktioniert weiterhin',
  (await page.locator('#roster .roster-item').count()) > 0);
/* Ohne Konto-Schicht raeumt niemand die Startspieler weg -- die App per
   Doppelklick waere sonst beim ersten Oeffnen leer. */
check('die vier Startspieler bleiben ohne Server erhalten',
  await page.evaluate(() => ['Lenas', 'Tobi', 'Domi', 'Julius']
    .every((n) => window.__dart.state().profiles.some((p) => p.name === n))));
check('und niemand ist als Gast markiert',
  await page.evaluate(() => !window.__dart.state().profiles.some((p) => p.gast)),
  await page.evaluate(() => JSON.stringify(window.__dart.state().profiles.filter((p) => p.gast).map((p) => p.voll || p.name))));

/* ---------- Testspieler zaehlen nirgends ---------- */
});

await gruppe('Testspieler: Spiele mit ihnen bleiben aus der Statistik', async () => {
{
  /* Ein Spieler mit gespielten Partien wird zum Testkonto erklaert (das Flag
     setzt sonst der Server im Roster): seine Spiele fallen aus Karriere,
     Rangliste und Spieleliste, die der anderen bleiben. */
  const vorher = await page.evaluate(() => {
    const D = window.__dart, c = D.career();
    const id = Object.keys(c).find((k) => c[k].matches > 0);
    const spiele = D.allMatches().length;
    return { id, matches: c[id].matches, spiele, rang: D.ranking('won').map((r) => r.id) };
  });
  const nachher = await page.evaluate((id) => {
    const D = window.__dart, S = D.state();
    S.profiles.find((p) => p.id === id).test = true;
    const c = D.career();
    const out = { matches: c[id].matches, spiele: D.allMatches().length, rang: D.ranking('won').map((r) => r.id),
      andere: Object.keys(c).filter((k) => k !== id && c[k].matches > 0).length };
    S.profiles.find((p) => p.id === id).test = false;
    return out;
  }, vorher.id);
  check('vorher hatte der Spieler Partien', vorher.matches > 0);
  check('als Testspieler zaehlt keine einzige mehr', nachher.matches === 0, String(nachher.matches));
  check('die Spieleliste verliert genau seine Spiele', nachher.spiele < vorher.spiele);
  check('er steht nicht mehr in der Rangliste', nachher.rang.indexOf(vorher.id) < 0 && vorher.rang.indexOf(vorher.id) >= 0);
  check('das Flag zurueck: alles wie vorher', (await page.evaluate((id) => window.__dart.career()[id].matches, vorher.id)) === vorher.matches);
}

/* ---------- Eingabe: OK immer, Zurueck bis zum Wurf davor, Kachel als Taste ---------- */
});

await gruppe('Eingabe: nichts wird automatisch uebernommen', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  S.mode = 'quick';
  S.settings.start = 501; S.settings.dartModeFrom = 170;
  S.settings.bestOf = 1;
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
check('Menue und Tastatur stehen oben im Kopf des neuen Spielbilds',
  (await visible('#lz-spiel .lz-kopf [data-action="game-menu"]')) && (await visible('#lz-spiel .lz-kopf [data-action="game-fern"]')));
check('die Seite ist im Spiel fest (body ohne Scrollen)',
  await page.evaluate(() => document.body.classList.contains('fix-spiel') && getComputedStyle(document.body).overflow === 'hidden'));
const tipp = async () => ((await page.locator('#lz-spiel .lz-tipp-feld .lz-tipp').count()) ? (await text('#lz-spiel .lz-tipp-feld .lz-tipp')).trim() : '');
for (const c of ['1', '8', '0']) await page.locator(`#lz-spiel .lz-tasten button[data-key="${c}"]`).click();
check('drei Ziffern werden nicht von selbst gebucht', (await rest(0)) === '501' && (await tipp()) === '180');
await page.locator('#lz-spiel .lz-tasten button[data-key="ok"]').click();
check('erst OK bucht die 180', (await rest(0)) === '321');
await typeScore(60);
check('Spieler 2 hat 441', (await rest(1)) === '441');
await page.locator('#lz-spiel .lz-tasten button[data-key="del"]').click();
check('Zurueck bei leerem Feld nimmt die letzte Aufnahme zurueck', (await rest(1)) === '501');
check('die zurueckgenommene 60 steht wieder im Feld', (await tipp()) === '60');
await page.locator('#lz-spiel .lz-tasten button[data-key="del"]').click();
check('weiteres Zurueck loescht Ziffer fuer Ziffer', (await tipp()) === '6' && (await rest(1)) === '501');
await page.locator('#lz-spiel .lz-tasten button[data-key="del"]').click();
check('Feld leer (nur der Strich), Stand unveraendert', (await tipp()) === '' && (await page.locator('#lz-spiel .lz-strich').count()) === 1 && (await rest(1)) === '501');
check('und Spieler 2 ist wieder am Wurf', await page.evaluate(() => {
  const D = window.__dart, m = D.currentMatch();
  return D.activePlayer(D.activeLeg(m), m) === m.p[1];
}));
await typeScore(60);                                  // Spieler 2: 441
await typeScore(180);                                 // Spieler 1: 141 -> Finish-Bereich
await typeScore(60);                                  // Spieler 2: 381
check('Spieler 1 steht bei 141 im Einzel-Dart-Modus', (await rest(0)) === '141' && await padIst('darts'));
check('Double/Triple stehen im Zahlenfeld, so hoch wie eine Zahlentaste', await page.evaluate(() => {
  const b = document.querySelector('#lz-spiel .lz-ed button.mult'), n = document.querySelector('#lz-spiel .lz-ed button[data-num="5"]');
  return Math.abs(b.getBoundingClientRect().height - n.getBoundingClientRect().height) < 1;
}));
check('Double ist ein Schalter: an, aus - Triple schliesst Double aus', await page.evaluate(() => window.__dart.ui().mult === 1)
  && (await setMult(2), await page.evaluate(() => window.__dart.ui().mult === 2))
  && (await page.locator('#lz-spiel .lz-ed button.mult[data-mult="2"]').click(), await page.evaluate(() => window.__dart.ui().mult === 1))
  && (await setMult(2), await setMult(3), await page.evaluate(() => window.__dart.ui().mult === 3 &&
      !document.querySelector('#lz-spiel .lz-ed button.mult[data-mult="2"]').classList.contains('active')))
  && (await setMult(1), true));
/* Der Weg steht als Tasten in der Karte (am iPad zusaetzlich in den drei Pfeilen). */
kachel = page.locator('#lz-spiel .lz-karte.aktiv .lz-weg-darts .lz-feld').first();
check('das naechste Feld des Wegs ist eine Taste', (await kachel.count()) === 1 && (await kachel.innerText()).trim() === 'T20');
await kachel.click();
check('Tipp auf die Kachel bucht den Dart', await page.evaluate(() => {
  const d = window.__dart.ui().darts;
  return d.length === 1 && d[0].m === 3 && d[0].n === 20;
}));
check('Rest laeuft mit: 81', (await rest(0)) === '81');
/* 81 mit zwei Darts geht (T19 D12); nach einer T20 bleiben 21 mit einem Dart --
   kein Finish, also steht der Stellwurf aus der Tabelle da: die 5 laesst 16.
   Ein Single ohne Buchstaben davor -- genau der Fall, der frueher NaN buchte. */
await dart('T20');
check('kein Finish mehr: der Stellwurf steht als Taste in der Karte - mit dem Ziel, auf das er stellt',
  (await page.locator('#lz-spiel .lz-karte.aktiv .lz-feld.stellen').count()) === 1 &&
  /^5\s*auf 16$/i.test((await page.locator('#lz-spiel .lz-karte.aktiv .lz-feld.stellen').innerText()).trim()) &&
  (await page.evaluate(() => { const p = document.querySelector('#lz-spiel .lz-pf.stellen'); return !!p && /^5\s*auf 16$/i.test(p.textContent.trim()); })),
  await text('#lz-spiel .lz-karte.aktiv .lz-weg-zeile'));
await page.locator('#lz-spiel .lz-karte.aktiv .lz-feld.stellen').click();
check('Tipp auf den Stellwurf bucht eine saubere 5 (kein NaN), Aufnahme zu Ende',
  (await rest(0)) === '16' && !(await text('#lz-spiel')).includes('NaN'), await rest(0));
check('die letzte Aufnahme steht als 125 am Spieler',
  (await karte(0).locator('.lz-neu').innerText()) === '125');
await modus('darts');
await page.locator('#lz-spiel .lz-ed button.zurueck').click();
check('Zurueck links im Zahlenfeld nimmt die ganze Aufnahme zurueck',
  (await page.evaluate(() => window.__dart.ui().darts.length)) === 0 && (await rest(0)) === '141', await rest(0));
check('unterste Reihe: Zurueck, Bull und OK in einer Zeile, OK breit (Entwurf ZaehlenEinzel)', await page.evaluate(() => {
  const z = document.querySelector('#lz-spiel .lz-ed button.zurueck').getBoundingClientRect();
  const n = document.querySelector('#lz-spiel .lz-ed button.bull').getBoundingClientRect();
  const w = document.querySelector('#lz-spiel .lz-ed button.end-visit').getBoundingClientRect();
  return Math.abs(z.top - w.top) < 1 && Math.abs(n.top - w.top) < 1 && w.width > n.width * 1.8;
}));
check('Fehlwurf heisst Miss und steht oben neben Double und Triple', await page.evaluate(() => {
  const b = document.querySelector('#lz-spiel .lz-ed button.miss'), d = document.querySelector('#lz-spiel .lz-ed button.mult[data-mult="2"]');
  return /^miss$/i.test(b.textContent.trim()) && Math.abs(b.getBoundingClientRect().top - d.getBoundingClientRect().top) < 1;
}));
check('die drei Kopf-Knoepfe sind gleich hoch und mindestens 44 px', await page.evaluate(() => {
  const h = [...document.querySelectorAll('#lz-spiel .lz-kopf .lz-rund')].map((b) => b.offsetHeight);
  return h.length === 3 && Math.max(...h) - Math.min(...h) <= 1 && Math.min(...h) >= 44;
}));
check('OK ist blau umrandet wie in der Liga, nicht rot', await page.evaluate(() => {
  const [r, g, b] = getComputedStyle(document.querySelector('#lz-spiel .lz-ed button.end-visit')).color.match(/\d+/g).map(Number);
  return b > r;
}));
/* Menue (•••): Spiel verlassen oder weiterspielen, Esc und ein Tipp daneben schliessen. */
await page.locator('#lz-spiel [data-action="game-menu"]').click();
check('••• oeffnet das Menue mit Spiel und Stand', (await visible('#game-menu-overlay')) &&
  (await textKlein('#game-menu-overlay')).includes('schnelles x01') && (await textKlein('#game-menu-overlay')).includes('spiel verlassen'));
await page.keyboard.press('Escape');
check('Esc schliesst das Menue', !(await visible('#game-menu-overlay')));
await page.locator('#lz-spiel [data-action="game-menu"]').click();
await page.locator('#game-menu-overlay').click({ position: { x: 10, y: 10 } });
check('ein Tipp neben die Karte schliesst es auch', !(await visible('#game-menu-overlay')));
await page.locator('#lz-spiel [data-action="game-menu"]').click();
await page.locator('#game-menu-overlay [data-action="to-tournament"]').click();
check('Spiel verlassen fuehrt ins Setup, das Spiel bleibt stehen', (await visible('#screen-setup')) &&
  await page.evaluate(() => !!window.__dart.state().game && !window.__dart.ui().menu));
await page.locator('[data-action="resume"]').click();
check('zurueck im Spiel, Rest unveraendert', (await visible('#screen-game')) && (await rest(0)) === '141');
/* ⇄ mit angefangener Aufnahme: der Hinweis steht sichtbar im Einzel-Dart-Feld. */
await dart('T20');   // 141 -> 81, die Aufnahme laeuft
await page.locator('#lz-spiel [data-action="game-menu"]').click();
await page.locator('#game-menu-swap').click();
check('Punkte eingeben bei angefangener Aufnahme: sichtbarer Hinweis, das Feld bleibt',
  (await padIst('darts')) && (await text('#lz-spiel .lz-meldung')).includes('angefangene Aufnahme'), await text('#lz-spiel .lz-meldung'));
await page.locator('#lz-spiel .lz-ed button.zurueck').click();
check('Zurueck nimmt den Dart, der Hinweis ist weg', (await rest(0)) === '141' && (await text('#lz-spiel .lz-meldung')).trim() === '');
check('die Rücknahme wird kurz eingeblendet', (await text('#spiel-hinweis')).includes('zurückgenommen') && await page.evaluate(() => document.getElementById('spiel-hinweis').classList.contains('an')), await text('#spiel-hinweis'));
/* Seit 03.12. (Julius): zwei Sekunden lang holt "Rückgängig" den Dart zurueck. */
await page.locator('#spiel-hinweis [data-action="undo-zurueck"]').click();
check('"Rückgängig" im Hinweis holt den zurückgenommenen Dart wieder (T20, Rest 81)', (await rest(0)) === '81' &&
  !(await page.evaluate(() => document.getElementById('spiel-hinweis').classList.contains('an'))), await rest(0));
await page.locator('#lz-spiel .lz-ed button.zurueck').click();
check('danach nimmt Zurueck ihn wieder genau einmal', (await rest(0)) === '141');
/* Ein offenes Menue sperrt die Tastatur - nichts wird dahinter gebucht oder zurueckgenommen. */
await page.locator('#lz-spiel [data-action="game-menu"]').click();
vorMenu = await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length);
await page.keyboard.press('z');
check('z (Ruecknahme) tut hinter dem offenen Menue nichts',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length)) === vorMenu && (await visible('#game-menu-overlay')));
await page.keyboard.press('Escape');
await modus('turnier');
await page.locator('#lz-spiel [data-action="game-menu"]').click();
check('••• oeffnet das Menue in der Fernsteuerung', await visible('#game-menu-overlay'));
await page.keyboard.type('41'); await page.keyboard.press('Enter');
check('auch die Fernsteuerung bucht hinter dem Menue nichts',
  (await page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length)) === vorMenu &&
  (await page.evaluate(() => window.__dart.ui().input === '')));
/* Seit 07.12. steht der Fokus im Menue auf "Weiterspielen" - das Enter
   oben hat das Menue also geschlossen. Fuer die Esc-Probe wieder auf. */
if (!(await visible('#game-menu-overlay'))) await page.locator('#lz-spiel [data-action="game-menu"]').click();
await page.keyboard.press('Escape');
check('Esc schliesst erst das Menue, die Fernsteuerung bleibt', !(await visible('#game-menu-overlay')) && (await padIst('turnier')));
/* Online-Spiel am Board: die vom Handy kommenden Darts stehen in den Feldern - ohne Vorschlagsknoepfe. */
await page.evaluate(() => { const D = window.__dart; D.ui().darts = [{ m: 3, n: 20, v: 60 }, { m: 1, n: 20, v: 20 }]; D.render(); });
check('die Fernsteuerung zeigt laufende Einzel-Darts in der Karte, ohne Vorschlagsknoepfe',
  (await page.locator('#lz-spiel .lz-karte.aktiv .lz-geworfen').count()) === 2 &&
  (await text('#lz-spiel .lz-karte.aktiv .lz-weg')).includes('T20') &&
  (await page.locator('#lz-spiel .lz-karte.aktiv .lz-weg button').count()) === 0, await text('#lz-spiel .lz-karte.aktiv .lz-weg-zeile'));
await page.evaluate(() => { window.__dart.ui().darts = []; window.__dart.render(); });
await page.keyboard.press('Escape');
check('das zweite Esc beendet die Fernsteuerung', !(await padIst('turnier')));
check('Zahlentasten der Einzel-Darts liegen ganz im Bild', await page.evaluate(() => {
  const r = document.querySelector('#lz-spiel .lz-ed button:last-child').getBoundingClientRect();
  return r.bottom <= window.innerHeight + 0.5;
}));
await page.evaluate(() => { window.__dart.ui().modeOverride = null; });
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.save(); D.setScreen('setup'); });

/* ---------- Online: einzelne Darts live, Feier auf allen Geraeten ---------- */
});

await gruppe('Online-Spiel: halbfertige Aufnahme geht mit, Feier bei allen', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null;
  S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
  S.mode = 'quick';
  S.settings.start = 501; S.settings.dartModeFrom = 170;
  S.settings.bestOf = 1;
  D.ui().modeOverride = null;
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
await bullOffGo();
await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);   // 141 / 381
/* Das Spiel wird nachtraeglich zum Online-Spiel erklaert (angelegt, Hash leer). */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game.online = { sid: S.game.id, seq: 3, hash: '', mit: [], wartet: false };
  D.save();
});
await page.locator('#lz-spiel .lz-karte.aktiv .lz-weg-darts .lz-feld').first().click();     // T20 -> 81 offen
check('der einzelne Dart steht im Stand fuer den Server', await page.evaluate(() => {
  const st = window.__dart.liveStand();
  return !!st && Array.isArray(st.state.offen) && st.state.offen.length === 1 && st.state.offen[0].v === 60;
}));
/* Der andere schickt seinen Stand: eine offene 19 statt der D20. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  fremd.offen = [{ m: 1, n: 19, v: 19 }];
  D.liveUebernehmen({ id: S.game.id, seq: 4, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' });
  D.render();
});
check('die offene Aufnahme des anderen ist uebernommen', await page.evaluate(() => {
  const d = window.__dart.ui().darts;
  return d.length === 1 && d[0].n === 19 && !('offen' in window.__dart.state().game);
}));
check('der Rest laeuft live mit: 141 - 19 = 122', (await rest(0)) === '122');
check('nach der Uebernahme ist nichts mehr hochzuladen (gleicher Hash)',
  (await page.evaluate(() => window.__dart.liveStand())) === null);
/* Der andere bucht eine 180: auch hier wird gefeiert. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  const leg = fremd.legs[fremd.legs.length - 1];
  const p = D.activePlayer(D.activeLeg(S.game), S.game);
  leg.visits.push({ p, s: 60, d: 3, b: false, c: false, o: 0 });
  leg.visits.push({ p: fremd.p.find((x) => x !== p), s: 180, d: 3, b: false, c: false, o: 0 });
  D.liveUebernehmen({ id: S.game.id, seq: 5, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' });
  D.render();
});
check('die 180 des anderen wird auch hier gefeiert', await page.evaluate(() => document.getElementById('feier').classList.contains('e180')));

/* Zwei Aufnahmen zwischen zwei Abfragen: die 60 steckt nicht in der
   allerletzten, wird aber trotzdem gefeiert (positionsweiser Vergleich). */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  window.Effekte.aus();
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  const leg = fremd.legs[fremd.legs.length - 1];
  const p = D.activePlayer(D.activeLeg(S.game), S.game);
  const q = fremd.p.find((x) => x !== p);
  leg.visits.push({ p, s: 60, d: 3, b: false, c: false, o: 0 });
  leg.visits.push({ p: q, s: 45, d: 3, b: false, c: false, o: 0 });
  D.liveUebernehmen({ id: S.game.id, seq: 6, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' });
  D.render();
});
check('eine 60 vor der letzten Aufnahme wird auch gefeiert', (await page.evaluate(() => document.getElementById('feier').classList.contains('e60'))));

/* Konflikt, bei dem der andere genau dieselbe Aufnahme eingetragen hat:
   kein "bitte nochmal eintragen" (das waere eine Doppelbuchung). */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  D.ui().overlay = null;
  const p = D.activePlayer(D.activeLeg(S.game), S.game);
  S.game.legs[S.game.legs.length - 1].visits.push({ p, s: 26, d: 3, b: false, c: false, o: 0 });
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  D.liveUebernehmen({ id: S.game.id, seq: 7, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' }, true);
  D.render();
});
check('Konflikt mit derselben Aufnahme: kein Nochmal-eintragen-Dialog',
  await page.evaluate(() => !window.__dart.ui().overlay));
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  const p = D.activePlayer(D.activeLeg(S.game), S.game);
  S.game.legs[S.game.legs.length - 1].visits.push({ p, s: 41, d: 3, b: false, c: false, o: 0 });
  fremd.legs[fremd.legs.length - 1].visits.push({ p, s: 85, d: 3, b: false, c: false, o: 0 });
  D.liveUebernehmen({ id: S.game.id, seq: 8, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' }, true);
  D.render();
});
check('Konflikt mit abweichender Aufnahme: Hinweis erscheint',
  await page.evaluate(() => { const o = window.__dart.ui().overlay; return !!o && o.type === 'hinweis'; }));

/* Der eigene Stand kommt per Abfrage zurueck, waehrend hier schon weiter
   getippt wird: die laufende Eingabe bleibt stehen. */
{
  const erg = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    D.ui().overlay = null;
    const echt = window.DartKonto;
    window.DartKonto = Object.assign({}, echt || {}, { nutzer: () => ({ id: 'u_ich' }) });
    const eigen = JSON.parse(JSON.stringify(S.game));
    delete eigen.online;
    D.ui().input = '4';
    const visits = S.game.legs[S.game.legs.length - 1].visits.length;
    D.liveUebernehmen({ id: S.game.id, seq: 9, state: eigen, geaendertVon: 'u_ich', geaendertVonName: 'Ich' });
    const out = { input: D.ui().input, seq: S.game.online.seq, visits: S.game.legs[S.game.legs.length - 1].visits.length === visits };
    window.DartKonto = echt;
    return out;
  });
  check('eigener Stand aus der Abfrage loescht die laufende Eingabe nicht', erg.input === '4' && erg.seq === 9 && erg.visits, JSON.stringify(erg));
}
/* Dasselbe Konto auf einem zweiten Geraet hat eingetragen: der Stand bringt
   etwas mit, das hier fehlt - dann wird er uebernommen (sonst schoeben sich
   zwei Geraete die Aufnahme endlos gegenseitig weg). */
{
  const erg = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const echt = window.DartKonto;
    window.DartKonto = Object.assign({}, echt || {}, { nutzer: () => ({ id: 'u_ich' }) });
    const zweit = JSON.parse(JSON.stringify(S.game));
    delete zweit.online;
    const p = D.activePlayer(D.activeLeg(S.game), S.game);
    zweit.legs[zweit.legs.length - 1].visits.push({ p, s: 100, d: 3, b: false, c: false, o: 0 });
    const vorher = S.game.legs[S.game.legs.length - 1].visits.length;
    D.liveUebernehmen({ id: S.game.id, seq: 9.5, state: zweit, geaendertVon: 'u_ich', geaendertVonName: 'Ich' });
    const nachher = D.state().game.legs[D.state().game.legs.length - 1].visits.length;
    window.DartKonto = echt;
    return { vorher, nachher };
  });
  check('Eintrag vom zweiten eigenen Geraet wird uebernommen', erg.nachher === erg.vorher + 1, JSON.stringify(erg));
}
/* Der andere korrigiert eine fruehere Aufnahme; eine spaetere 60 steht
   schon im Leg - sie wird nicht ein zweites Mal gefeiert. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const leg = S.game.legs[S.game.legs.length - 1];
  const p = D.activePlayer(leg, S.game);
  leg.visits.push({ p, s: 45, d: 3, b: false, c: false, o: 0 });
  leg.visits.push({ p: S.game.p.find((x) => x !== p), s: 60, d: 3, b: false, c: false, o: 0 });
  D.save();
  window.Effekte.aus();
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  const fl = fremd.legs[fremd.legs.length - 1];
  fl.visits[fl.visits.length - 2].s = 41;
  D.liveUebernehmen({ id: S.game.id, seq: 9.7, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' });
  D.render();
});
check('eine Korrektur weiter vorn feiert die spaetere 60 nicht nochmal', !(await page.evaluate(() => document.getElementById('feier').classList.contains('e60'))));

/* Spielende beim anderen ersetzt jeden offenen Dialog. */
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  D.ui().input = '';
  D.ui().overlay = { type: 'hinweis', titel: 'x', text: 'y' };
  const fremd = JSON.parse(JSON.stringify(S.game));
  delete fremd.online;
  const leg = fremd.legs[fremd.legs.length - 1];
  leg.winner = fremd.p[0]; fremd.done = true; fremd.winner = fremd.p[0]; fremd.at = Date.now();
  D.liveUebernehmen({ id: S.game.id, seq: 10, state: fremd, geaendertVon: 'u_fremd', geaendertVonName: 'Tobi' });
  D.render();
});
check('Spielende beim anderen zeigt den Glueckwunsch, auch ueber einem Hinweis',
  await page.evaluate(() => { const o = window.__dart.ui().overlay; return !!o && o.type === 'game-done'; }));
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.ui().overlay = null; D.save(); D.setScreen('setup'); });

/* ---------- Jedes Format: Tastenfeld ganz im Bild, nichts scrollt ---------- */
});

await gruppe('Spielbild passt auf jedes Format ohne Scrollen', async () => {
{
  const vorher = page.viewportSize();
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 170; D.ui().modeOverride = null; D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(60);   // 141: Einzel-Darts
  const formate = [[1280, 800], [1024, 600], [800, 1280], [1194, 834], [360, 640], [412, 915], [844, 390]];
  for (const [w, h] of formate) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const lage = await page.evaluate(() => {
      const unten = (sel) => document.querySelector(sel).getBoundingClientRect().bottom;
      return {
        darts: unten('#lz-spiel .lz-ed button:last-child'),
        seite: document.documentElement.scrollHeight <= window.innerHeight + 1 && document.body.scrollHeight <= window.innerHeight + 1,
        tasteH: document.querySelector('#lz-spiel .lz-ed button[data-num="5"]').getBoundingClientRect().height,
        innen: window.innerHeight
      };
    });
    check(w + 'x' + h + ': Einzel-Dart-Tasten ganz im Bild, Seite scrollt nicht',
      lage.darts <= lage.innen + 0.5 && lage.seite && lage.tasteH >= 28,
      JSON.stringify(lage));
    await modus('total');
    const okLage = await page.evaluate(() => ({
      ok: document.querySelector('#lz-spiel .lz-tasten button[data-key="ok"]').getBoundingClientRect().bottom, innen: window.innerHeight,
      tasteH: document.querySelector('#lz-spiel .lz-tasten button[data-key="5"]').getBoundingClientRect().height
    }));
    check(w + 'x' + h + ': OK-Taste ganz im Bild', okLage.ok <= okLage.innen + 0.5 && okLage.tasteH >= 28, JSON.stringify(okLage));
    await modus('darts');
  }
  await page.setViewportSize(vorher);
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.save(); D.setScreen('setup'); });
}

/* ---------- Gaeste raeumen sich auch im laufenden Betrieb weg ---------- */
});

await gruppe('Gaeste: weg nach dem Abend, aber nie mitten im Turnier', async () => {
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null;
  const alt = Date.now() - 13 * 3600 * 1000;
  S.profiles.push({ id: 'gast_alt', name: 'Laura', gast: true, avatar: null, hue: 3, created: alt });
  S.lineup = [D.activeProfiles()[0].id, 'gast_alt'];
  D.save(); D.setScreen('stats');
});
await page.evaluate(() => window.__dart.setScreen('setup'));
check('ein Gast von gestern ohne Spiel verschwindet beim Betreten des Setups', await page.evaluate(() => {
  const S = window.__dart.state();
  return !S.profiles.some((p) => p.id === 'gast_alt') && S.lineup.indexOf('gast_alt') < 0;
}));
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  const alt = Date.now() - 13 * 3600 * 1000;
  /* Der Gast kommt frisch an den Abend, das Turnier laeuft dann ueber die Frist hinaus. */
  S.profiles.push({ id: 'gast_turnier', name: 'Laura', gast: true, avatar: null, hue: 3, created: Date.now() });
  S.lineup = [D.activeProfiles()[0].id, D.activeProfiles()[1].id, 'gast_turnier'];
  S.mode = '501';
  D.save(); D.setScreen('setup');
});
await page.locator('[data-action="start-game"]').click();
check('Turnier mit dem Gast laeuft', await page.evaluate(() => window.__dart.state().matches.length > 0));
await page.evaluate(() => {
  const p = window.__dart.state().profiles.find((x) => x.id === 'gast_turnier');
  p.created = Date.now() - 13 * 3600 * 1000;
  window.__dart.save();
});
await page.evaluate(() => window.__dart.setScreen('setup'));
check('im laufenden Turnier bleibt der alte Gast sichtbar', await page.evaluate(() => {
  const p = window.__dart.state().profiles.find((x) => x.id === 'gast_turnier');
  return !!p && !p.hidden;
}));
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.matches = []; S.tour = null; S.current = null;
  S.profiles = S.profiles.filter((p) => p.id !== 'gast_turnier');
  S.lineup = S.lineup.filter((id) => id !== 'gast_turnier');
  D.save(); D.setScreen('setup');
});

});

await gruppe('Diagramm: jede Linie eine eigene Farbe, auch wenn alle Profile denselben Ton haben', async () => {
{
  const farben = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const alt = S.profiles.map((p) => p.hue);
    S.profiles.forEach((p) => { p.hue = 145; });
    const reihen = D.chartSeries('501');
    S.profiles.forEach((p, i) => { p.hue = alt[i]; });
    return reihen.map((r) => r.color);
  });
  check('Linien unterscheiden sich trotz gleicher Profilfarbe', farben.length < 2 || new Set(farben).size === farben.length, JSON.stringify(farben));
}

});

await gruppe('Diagramm-Legende: Durchschnitt der gezeigten Spiele', async () => {
await page.evaluate(() => { window.__dart.ui().boardMode = '501'; window.__dart.ui().board = 'avg'; });
await rangAuf();
check('unter dem Diagramm steht ein Ø ohne Spielzahl', await page.evaluate(() => {
  const l = document.querySelector('#board-chart .chart-legend');
  return !!l && /Ø\s*\d/.test(l.textContent) && !/Spiel/.test(l.textContent);
}));
check('der Ø ist der Durchschnitt ueber die Spiele, nicht der letzte Wert', await page.evaluate(() => {
  const D = window.__dart;
  const s = D.chartSeries ? D.chartSeries('501') : null;
  if (!s || !s.length) return true;
  const r = s.find((x) => x.points.length >= 2) || s[0];
  const last = r.points[r.points.length - 1];
  const legende = document.querySelector('#board-chart .chart-legend').textContent;
  return legende.indexOf('Ø ' + r.mittel.toFixed(1)) >= 0 && (r.points.length < 2 || Math.abs(r.mittel - last) < 0.05 || legende.indexOf('Ø ' + last.toFixed(1)) < 0 || r.mittel.toFixed(1) === last.toFixed(1));
}));

/* ---------- Turnier-Auswertung und keine Doppelzaehlung ---------- */
});

await gruppe('Turnier: Endstand nachschauen, geteiltes Turnier zaehlt nur einmal', async () => {
tVor = await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null;
  const ids = D.activeProfiles().slice(0, 3).map((p) => p.id);
  const v = (p, s, c) => ({ p, s, d: 3, b: false, c: !!c, o: 0 });
  const leg = (a, b, sieger) => sieger === a
    ? { starter: a, visits: [v(a, 180), v(b, 60), v(a, 180), v(b, 60), v(a, 141, true)], winner: a, start: 501 }
    : { starter: a, visits: [v(a, 60), v(b, 180), v(a, 60), v(b, 180), v(a, 60), v(b, 141, true)], winner: b, start: 501 };
  const mk = (id, a, b, sieger) => ({ id, round: 1, p: [a, b], starter: a, legs: [leg(a, b, sieger)], done: true, winner: sieger, at: Date.now() - 3600e3 });
  const matches = [mk('tm1', ids[0], ids[1], ids[0]), mk('tm2', ids[1], ids[2], ids[1]), mk('tm3', ids[0], ids[2], ids[0])];
  S.history.unshift({ id: 'turnier_x', at: Date.now() - 3600e3, lineup: ids, settings: { start: 501, bestOf: 1 }, matches, winner: ids[0] });
  D.save();
  const c = D.career();
  return { ids, won: ids.map((id) => c[id].won), avg: ids.map((id) => +c[id].avg.toFixed(2)) };
});
await page.evaluate(() => { window.__dart.ui().boardMode = '501'; });
await rangAuf();
check('in der Spieleliste steht eine Turnierzeile', (await page.locator('#match-log .turnier-row').count()) >= 1);
await page.locator('#board-log-knopf').click();
await page.locator('#match-log .turnier-row[data-id="turnier_x"]').click();
check('Turnier-Endstand oeffnet sich', await visible('#screen-summary') && (await textKlein('#summary-box')).includes('turnier'));
check('drei Spalten mit Siegen und Legs, der Sieger zuerst', (await page.locator('#summary-box .st-kopf .st-sp').count()) === 3 &&
  (await page.locator('#summary-box .st-kopf .st-sp').first().innerText()).includes('2 Siege'));
check('Ø des Siegers steht in seiner Spalte und leuchtet', await page.evaluate(() => {
  const zeile = document.querySelector('#summary-box .st-zeile');
  const v = zeile.querySelectorAll('.st-v');
  return zeile.textContent.includes('3-Dart-Average') && parseFloat(v[0].textContent) > 0 && v[0].classList.contains('best');
}));
check('die einzelnen Spiele sind aufgelistet', (await page.locator('#summary-box .st-item.tap').count()) === 3);
await page.locator('#summary-box .st-item.tap').first().click();
check('ein Spiel daraus laesst sich oeffnen', (await textKlein('#summary-box')).includes('3-dart-average') && !(await textKlein('#summary-box')).includes('endstand'));

/* Dasselbe Turnier laeuft hier noch als geteilte Kopie (anderes Geraet hat
   abgeschlossen): es darf nicht doppelt zaehlen -- und das Abschliessen hier
   legt keinen zweiten Eintrag an. */
tDoppel = await page.evaluate((vor) => {
  const D = window.__dart, S = D.state();
  const h = S.history.find((x) => x.id === 'turnier_x');
  S.tour = { start: 501, bestOf: 1, players: vor.ids.slice(), geteilt: true, sid: 'turnier_x', cursor: 5, beendet: true };
  S.matches = JSON.parse(JSON.stringify(h.matches));
  D.save();
  const c = D.career();
  const won = vor.ids.map((id) => c[id].won);
  D.action('finish-tournament');
  const c2 = D.career();
  return { won, wonNach: vor.ids.map((id) => c2[id].won), eintraege: S.history.filter((x) => x.id === 'turnier_x').length, tour: S.tour, matches: S.matches.length };
}, tVor);
check('laufende Kopie eines archivierten Turniers zaehlt nicht doppelt', JSON.stringify(tDoppel.won) === JSON.stringify(tVor.won), JSON.stringify(tDoppel));
check('Abschliessen legt keinen zweiten Eintrag an und raeumt auf', tDoppel.eintraege === 1 && tDoppel.tour === null && tDoppel.matches === 0 &&
  JSON.stringify(tDoppel.wonNach) === JSON.stringify(tVor.won), JSON.stringify(tDoppel));

/* Ein Turnier, in dem nichts gespielt wurde, hinterlaesst keinen Eintrag. */
tLeer = await page.evaluate((vor) => {
  const D = window.__dart, S = D.state();
  const n = S.history.length;
  S.lineup = vor.ids.slice(); S.mode = '501'; D.save(); D.setScreen('setup');
  D.action('start-game');
  const laeuft = S.matches.length;
  D.action('finish-tournament');
  return { laeuft, n, nach: S.history.length };
}, tVor);
check('leeres Turnier wird nicht archiviert', tLeer.laeuft === 3 && tLeer.nach === tLeer.n, JSON.stringify(tLeer));
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.history = S.history.filter((x) => x.id !== 'turnier_x'); D.save(); D.setScreen('setup'); });

/* ---------- Geist in der Aufstellung ---------- */
});

await gruppe('Aufstellung: ausgeblendeter Gast kann nicht mitspielen', async () => {
{
  const g = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null;
    const ids = D.activeProfiles().slice(0, 2).map((p) => p.id);
    /* Ausgeblendeter Gast, dessen Kennung in der Aufstellung haengen blieb -- doppelt. */
    S.profiles.push({ id: 'geist', name: 'Laura', gast: true, hidden: true, avatar: null, hue: 2, created: Date.now() });
    S.lineup = [ids[0], 'geist', ids[1], 'geist'];
    S.mode = 'quick'; S.settings.bestOf = 1;
    D.save(); D.setScreen('setup');
    return { ids, lineup: S.lineup.slice() };
  });
  check('beim Betreten des Setups ist der Geist aus der Aufstellung', g.lineup.length === 2 && g.lineup.indexOf('geist') < 0, JSON.stringify(g.lineup));
  await page.evaluate(() => { const S = window.__dart.state(); S.lineup.push('geist'); window.__dart.save(); });
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  check('auch beim Start eines Spiels bleibt er draussen', await page.evaluate(() => {
    const g2 = window.__dart.game();
    return !!g2 && g2.players.length === 2 && g2.players.indexOf('geist') < 0;
  }));
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.profiles = S.profiles.filter((p) => p.id !== 'geist'); D.save(); D.setScreen('setup');
  });
}

/* ---------- Ton & Feiern abschaltbar ---------- */
});

await gruppe('Ton & Feiern: Feiern lassen sich abschalten', async () => {
{
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null;
    S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
    S.mode = 'quick'; S.settings.bestOf = 1; S.settings.dartModeFrom = 170;
    D.save(); D.setScreen('setup');
  });
  check('die Karte Ton & Feiern steht im Setup', await visible('#settings-ton'));
  await page.locator('#settings-ton [data-key="feiern"]').click();
  check('Feiern aus ist gespeichert', await page.evaluate(() => window.__dart.state().settings.feiern === 0));
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  await page.evaluate(() => { document.getElementById('feier').innerHTML = ''; });
  await typeScore(60);
  check('mit Feiern aus bleibt die 60 ohne Loewe', !(await page.evaluate(() => document.getElementById('feier').classList.contains('e60'))));
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.settings.feiern = 1; S.game = null; D.save(); D.setScreen('setup');
  });
}

/* ---------- Zurueck-Taste ---------- */
});

await gruppe('Zurueck-Taste verlaesst die App nicht aus Versehen', async () => {
{
  await navTo('stats');
  await page.goBack();
  await page.waitForTimeout(150);
  check('Zurueck aus der Statistik fuehrt ins Setup', await page.evaluate(() => window.__dart.state().screen === 'setup'));
  check('die Seite ist noch da', page.url().startsWith('http'));
  await page.locator('#screen-setup [data-action="new-profile"]').click();
  await page.goBack();
  await page.waitForTimeout(150);
  check('Zurueck schliesst zuerst einen offenen Dialog', await page.evaluate(() => !window.__dart.ui().overlay));
}

/* ---------- Kein Spiel laeuft laenger als 12 Stunden ---------- */
});

await gruppe('Altes Spiel: nach 12 Stunden still beendet, nicht gespeichert', async () => {
{
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null;
    S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
    S.mode = 'quick'; S.settings.bestOf = 1;
    D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  await typeScore(100);
  const vorher = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const hatUhr = !!S.gameSeit && S.gameSeit.id === S.game.id && typeof S.gameSeit.seit === 'number' && !('seit' in S.game);
    S.gameSeit.seit = Date.now() - 13 * 3600 * 1000;
    D.save();
    return { hatUhr, archiv: S.history.length };
  });
  check('ein neues Spiel bekommt seinen Startzeitpunkt', vorher.hatUhr);
  await page.reload();
  await page.waitForTimeout(300);
  const nachher = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const o = D.ui().overlay;
    return { game: S.game, screen: S.screen, archiv: S.history.length, hinweis: !!o && o.type === 'hinweis' };
  });
  check('nach 13 Stunden ist das angefangene Spiel weg', nachher.game === null && nachher.screen === 'setup', JSON.stringify(nachher));
  check('und es wurde nicht gespeichert', nachher.archiv === vorher.archiv);
  check('und kein Hinweis-Fenster dazu', !nachher.hinweis);

  /* Ein frisches Spiel bleibt natuerlich stehen. */
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  await typeScore(60);
  await page.reload();
  await page.waitForTimeout(300);
  check('ein Spiel von eben ueberlebt das Neuladen', await page.evaluate(() => !!window.__dart.state().game));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.ui().overlay = null; D.save(); D.setScreen('setup'); });
}

});

await gruppe('Spiele sauber beenden: alte Session still gespeichert, Entschiedenes nie haengend', async () => {
  const pid = await page.evaluate(() => window.__dart.activeProfiles()[0].id);
  const legsAus = (id, n, offen) => {
    const v = (sc, extra) => Object.assign({ p: id, s: sc, d: 3, b: false, c: false }, extra || {});
    const legs = [];
    for (let i = 0; i < n; i++) legs.push({ starter: id, winner: id, visits: [v(180), v(180), v(141, { c: true })] });
    if (offen) legs.push({ starter: id, winner: null, visits: [v(60)] });
    return legs;
  };
  /* 1) Eine 13 Stunden alte Session mit zwei fertigen Legs: die zwei kommen
     still ins Archiv, das offene Leg nicht. */
  await page.evaluate(({ pid, legs }) => {
    const D = window.__dart, S = D.state();
    S.game = { id: 'altses1', kind: 'quick', session: true, p: [pid], players: [pid], start: 501, bestOf: 1, saetzeBestOf: 1,
      spieldauer: { modus: 1, saetze: 1, legs: 1, alle: true }, starter: pid, started: true, done: false, winner: null, at: Date.now() - 13 * 3600e3, legs };
    S.gameSeit = { id: 'altses1', seit: Date.now() - 13 * 3600e3 };
    S.screen = 'game'; D.save();
  }, { pid, legs: legsAus(pid, 2, true) });
  await page.reload();
  await page.waitForTimeout(300);
  const r1 = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), h = S.history.find((x) => x.id === 'altses1');
    return { game: S.game, screen: S.screen, overlay: D.ui().overlay, legs: h ? h.matches[0].legs.length : -1, session: !!(h && h.session) };
  });
  check('alte Session: die fertigen Legs liegen im Archiv, das offene nicht', r1.legs === 2 && r1.session, JSON.stringify(r1));
  check('alte Session: kein Spiel mehr offen, Startseite, kein Hinweis', r1.game === null && r1.screen === 'setup' && !r1.overlay, JSON.stringify(r1));
  check('keine Fortsetzen-Box', !(await visible('#resume-box')));

  /* 2) Ein entschiedenes Spiel, das nur nie weggetippt wurde (Browser zu
     auf der Ergebnis-Seite): beim naechsten Start sofort gespeichert. */
  await page.evaluate(({ pid, legs }) => {
    const D = window.__dart, S = D.state();
    S.game = { id: 'fertig1', kind: 'quick', p: [pid], players: [pid], start: 501, bestOf: 1, saetzeBestOf: 1,
      spieldauer: { modus: 1, saetze: 1, legs: 1, alle: true }, starter: pid, started: true, done: true, winner: pid, at: Date.now() - 600e3, legs };
    S.gameSeit = { id: 'fertig1', seit: Date.now() - 600e3 };
    S.screen = 'summary'; D.save();
  }, { pid, legs: legsAus(pid, 1, false) });
  await page.reload();
  await page.waitForTimeout(300);
  const r2 = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    return { game: S.game, screen: S.screen, overlay: D.ui().overlay, h: S.history.some((x) => x.id === 'fertig1') };
  });
  check('entschiedenes Spiel: beim Start still im Archiv, nichts haengt', r2.h && r2.game === null && r2.screen === 'setup' && !r2.overlay, JSON.stringify(r2));
  check('und keine Fortsetzen-Box "Ergebnis noch nicht gespeichert"', !(await visible('#resume-box')));

  /* 3) Ein entschiedenes Spiel, dessen Ergebnis-Seite man per Startseite
     verlaesst: sofort gespeichert, keine Fortsetzen-Box. */
  await page.evaluate(({ pid, legs }) => {
    const D = window.__dart, S = D.state();
    S.game = { id: 'fertig2', kind: 'quick', p: [pid], players: [pid], start: 501, bestOf: 1, saetzeBestOf: 1,
      spieldauer: { modus: 1, saetze: 1, legs: 1, alle: true }, starter: pid, started: true, done: true, winner: pid, at: Date.now(), legs };
    D.save(); D.setScreen('setup');
  }, { pid, legs: legsAus(pid, 1, false) });
  const r3 = await page.evaluate(() => { const S = window.__dart.state(); return { game: S.game, h: S.history.some((x) => x.id === 'fertig2') }; });
  check('Ergebnis-Seite verlassen: das Spiel ist gespeichert, nichts mehr offen', r3.h && r3.game === null, JSON.stringify(r3));
  check('und die Fortsetzen-Box bleibt weg', !(await visible('#resume-box')));

  /* 4) Ein Hinweis-Fenster laesst sich ohne Maus mit Enter schliessen. */
  await page.evaluate(() => { const D = window.__dart; D.ui().overlay = { type: 'hinweis', titel: 'Test', text: 'Nur ein Test.' }; D.render(); document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
  await page.keyboard.press('Enter');
  check('Enter schliesst ein Hinweis-Fenster ohne Maus', await page.evaluate(() => !window.__dart.ui().overlay));
});

await gruppe('Erster Start: Willkommen-Karte', async () => {
{
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    window.__archivMerker = S.history; S.history = []; S.game = null; S.matches = []; S.tour = null;
    delete S.settings.willkommenWeg;
    D.save(); D.setScreen('setup');
  });
  check('ohne ein einziges Spiel erklaert eine Karte die drei Schritte', await visible('#willkommen'));
  await page.locator('[data-action="willkommen-weg"]').click();
  check('Verstanden blendet sie fuer immer aus', !(await visible('#willkommen')) &&
    await page.evaluate(() => window.__dart.state().settings.willkommenWeg === 1));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.history = window.__archivMerker; D.save(); D.setScreen('setup'); });
}

/* ---------- Ligaspiel: Ergebnisse, Bericht, erst dann abgeschlossen ---------- */
});

await gruppe('Ligaspiel endet erst mit dem unterschriebenen Bericht', async () => {
{
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.save(); D.setScreen('liga'); });
  await ligaSpielStarten();
  for (let i = 0; i < 4; i++) {
    await page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Abschluss' + i);
    await page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Test' + i);
  }
  await page.locator('[data-action="liga-los"]').click();
  const termin = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.matches.forEach((m) => {
      m.starter = m.p[0];
      m.legs = [{ starter: m.p[0], visits: [], winner: m.p[0] }, { starter: m.p[1], visits: [], winner: m.p[0] }];
      m.done = true; m.winner = m.p[0]; m.at = Date.now();
    });
    D.save(); D.setScreen('tournament');
    return S.tour.liga.terminId;
  });
  check('alle Einzel gespielt: der Weg geht zu Ergebnissen und Bericht',
    await visible('#la-fuss [data-action="to-winner"]'));
  await navTo('setup');
  check('der Spiel-Tab beendet das Ligaspiel nicht, sondern zeigt die Ergebnisse',
    (await visible('#screen-winner')) && await page.evaluate(() => window.__dart.state().matches.length === 16));
  check('Man of the Match fuer beide Teams', (await page.locator('#ls-ende .la-motm').count()) === 2 && (await textKlein('#ls-ende')).includes('man of the match'));
  check('ohne einen Wurf gibt es keine Rekorde (nichts wird geschaetzt)', (await page.locator('#ls-ende .la-rekord').count()) === 0);
  check('kein "Ligaspiel abschliessen" ohne Bericht', !(await visible('#screen-winner [data-action="finish-tournament"]')));
  await page.locator('#ls-ende [data-action="liga-bericht"]').first().click();
  check('weiter zum Spielbericht', await visible('#screen-bericht'));
  await page.locator('#la-bericht [data-bf="2"]').click();
  await page.keyboard.type('Handkorrektur');
  await page.evaluate(() => {
    const D = window.__dart;
    D.ui().overlay = { type: 'bericht-versand', adressen: ['spielbericht@steeldart-muenchen.de', '', ''] };
    D.render();
  });
  await page.locator('[data-action="bericht-ohne-senden"]').click();
  const nach = await page.evaluate((t) => {
    const S = window.__dart.state();
    const h = S.history.find((x) => x.liga && x.liga.terminId === t);
    return { laeuft: S.matches.length, archiv: !!h, zu: !!(h && h.liga.abgeschlossen) };
  }, termin);
  check('danach ist das Ligaspiel abgeschlossen und archiviert', nach.laeuft === 0 && nach.archiv && nach.zu, JSON.stringify(nach));
  check('nach dem Abschliessen geht es in die Auswertung im Liga-Bereich (Julius 28.11.)', (await visible('#screen-liga')) &&
    !(await page.evaluate(() => document.getElementById('liga-auswertung').classList.contains('hidden'))) && !(await page.evaluate(() => window.__dart.ui().overlay)));
  await page.locator('#liga-auswertung [data-action="liga-auswertung-zu"]').click();
  check('„Zum Spielplan“ fuehrt in den Spielplan', (await visible('#screen-liga')) && !(await page.evaluate(() => document.getElementById('liga-plan').classList.contains('hidden'))));
  await page.evaluate((t) => { const D = window.__dart; D.setScreen('liga'); D.action('liga-bericht', { getAttribute: () => t }); }, termin);
  check('Handkorrekturen im Bogen ueberstehen den Abschluss', (await text('#bericht-blatt')).includes('Handkorrektur'));
  await page.evaluate(() => { window.__dart.ui().bericht = null; window.__dart.setScreen('liga'); });
  check('rechts in der Liste steht der Spieltag mit Ergebnis',
    /\d+ : \d+\s*[SUN]\b/.test(await page.locator('#liga-liste .liga-spieltag').first().innerText()));
  await ligaTipp(termin);
  const karte = page.locator('#liga-karte');
  check('links steht der Spieltag als abgeschlossen', (await karte.innerText()).includes('Abgeschlossen'));
  check('und laesst sich nicht nochmal starten', (await karte.locator('[data-action="liga-spiel"]').count()) === 0);
  await page.evaluate(() => { window.__dart.ui().bericht = null; });
  check('Ergebnisse (Auswertung im Liga-Bereich) und Bericht bleiben einsehbar',
    (await karte.locator('.lk-knoepfe [data-action="liga-auswertung"]').count()) === 1 && (await karte.locator('[data-action="liga-bericht"]').count()) === 1);
  /* Ein alter Eintrag ohne gespieltes Einzel sperrt den Spieltag nicht. */
  const startbar = await page.evaluate((t) => {
    const D = window.__dart, S = D.state();
    const h = S.history.find((x) => x.liga && x.liga.terminId === t);
    h.matches.forEach((m) => { m.done = false; m.winner = null; m.legs = []; });
    /* GAME ON gibt es nur am Spieltag selbst (Handy-Block 2). */
    window.__ligaHeute = window.LIGA_DATEN.liga.termine.find((x) => x.id === t).tag;
    D.save(); D.setScreen('liga');
    const da = !!document.querySelector('#liga-karte [data-action="liga-spiel"]');
    window.__ligaHeute = '2026-10-01'; D.render();
    return da;
  }, termin);
  check('ein Eintrag ohne gespieltes Einzel laesst den Spieltag startbar', startbar);
  await page.evaluate((t) => {
    const D = window.__dart, S = D.state();
    S.history = S.history.filter((x) => !(x.liga && x.liga.terminId === t));
    S.profiles = S.profiles.filter((p) => !(p.voll || '').startsWith('Abschluss'));
    D.save(); D.setScreen('setup');
  }, termin);
}

});

await gruppe('Einmalige Korrektur: Spielbericht 1. Spieltag', async () => {
{
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null;
    const ids = D.activeProfiles().slice(0, 4).map((p) => p.id);
    S.profiles.push({ id: 'k_g1', name: 'Gast Eins', voll: 'Gast Eins', gast: true, avatar: null, hue: 5, created: Date.now() });
    const matches = [];
    for (let i = 0; i < 16; i++) {
      const id = i === 12 ? 'yn2rfle' : 'k' + i;
      matches.push({ id, round: Math.floor(i / 4) + 1, p: [ids[i % 4], 'k_g1'], posPaar: i === 12 ? [3, 0] : [i % 4, 0], starter: ids[i % 4],
        legs: [{ starter: ids[i % 4], visits: [], winner: ids[i % 4] }, { starter: 'k_g1', visits: [], winner: ids[i % 4] }], done: true, winner: ids[i % 4], at: Date.now() - 1000 * (16 - i) });
    }
    const sig = document.createElement('canvas'); sig.width = 20; sig.height = 10;
    const bild = sig.toDataURL('image/png');
    S.history.unshift({ id: 'vdmmbu0', at: Date.now(), lineup: ids.concat(['k_g1']), settings: { start: 501, bestOf: 3 }, matches, winner: null,
      liga: { terminId: 'st01', nr: 1, gegner: 'TSV Dachau 1865 4', heim: true, wir: ids, sie: ['k_g1'], heimSpieler: ids, gastSpieler: ['k_g1'],
        posH: ids, posG: ['k_g1'], ort: 'Bar Sehnsucht', tag: '2026-10-06', abgeschlossen: Date.now(), unterschriften: { heim: bild, gast: bild } } });
    D.save();
  });
  await page.reload();
  await page.waitForTimeout(400);
  await page.evaluate(() => { const D = window.__dart; D.ui().bericht = 'st01'; D.berichtNeu(); D.setScreen('bericht'); });
  const k = await page.evaluate(() => ({
    zeile: (document.querySelector('#bericht-blatt [data-kf="einzel-12"]') || {}).textContent,
    nach: document.querySelector('#bericht-blatt td[data-feld="nachmeldungen"]').textContent.replace(/\s+/g, ' '),
    prot: document.querySelector('#bericht-blatt td[data-feld="proteste"]').textContent.replace(/\s+/g, ' '),
    final: document.getElementById('bericht-blatt').classList.contains('final'),
    einmal: !!window.__dart.state().history.find((h) => h.id === 'vdmmbu0').liga.korrekturSt01
  }));
  check('im unterschriebenen Bericht steht jetzt H5 – G1', k.zeile === 'H5 – G1', JSON.stringify(k));
  /* Ein Gast, den dieses Geraet nur mit ganzem Namen kennt (kam vom anderen
     iPad), steht trotzdem getrennt in Vorname und Name. */
  const gastZeile = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const p = S.profiles.find((x) => x.id === 'k_g1'); delete p.voll; p.name = 'Vincent von Frankenberg';
    D.berichtNeu(); D.setScreen('bericht');
    const zellen = document.querySelectorAll('#bericht-blatt .b-spieler')[1].querySelectorAll('tr')[1].querySelectorAll('td');
    return [zellen[0].textContent, zellen[1].textContent];
  });
  check('Gastnamen stehen getrennt in Vorname und Name (auch mit "von")', gastZeile[0] === 'Vincent' && gastZeile[1] === 'von Frankenberg', JSON.stringify(gastZeile));
  check('Nachmeldungen und Proteste: nein angekreuzt', k.nach.includes('nein X') && k.prot.includes('nein X'), JSON.stringify(k));
  check('der Bericht bleibt final und die Korrektur laeuft nur einmal', k.final && k.einmal, JSON.stringify(k));
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.history = S.history.filter((h) => h.id !== 'vdmmbu0');
    S.profiles = S.profiles.filter((p) => p.id !== 'k_g1');
    D.ui().bericht = null; D.save(); D.setScreen('setup');
  });
}

});

await gruppe('Kaiwen: Team-Checkout, Regeln, Rekord und PB', async () => {
{
  const vpKw = page.viewportSize();
  await page.setViewportSize({ width: 1133, height: 744 });
  await page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.setScreen('setup'); });
  await page.locator('[data-action="set-mode"][data-value="kaiwen"]').click();
  check('Kaiwen laesst sich starten und hat seine Einstellungen', !(await page.locator('[data-action="start-game"]').isDisabled()) && (await visible('#settings-kaiwen')) &&
    (await textKlein('[data-action="start-game"]')).includes('game on'));
  /* Drei in der Aufstellung: Start mit Hinweis gesperrt. */
  for (let i = 0; i < 5 && (await page.locator('.roster-item.selected').count()) < 3; i++) await page.locator('.roster-item:not(.selected)').first().click();
  await page.locator('[data-action="start-game"]').click();
  check('mit drei Spielern erklaert ein Hinweis: hoechstens zwei', (await text('#overlay-card')).includes('höchstens zwei') && (await page.evaluate(() => window.__dart.state().screen)) === 'setup');
  await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
  await reduceLineupToTwo();
  await page.locator('[data-action="start-game"]').click();
  await page.waitForTimeout(150);
  check('zu zweit startet Kaiwen ohne Ausbullen, Reihenfolge wie gewaehlt', (await page.evaluate(() => window.__dart.state().screen)) === 'kaiwen' && (await visible('#screen-kaiwen')));
  const kst = () => page.evaluate(() => window.__dart.kaiwenState());
  const [kA, kB] = await page.evaluate(() => window.__dart.game().players);
  const kwKey = async (txt) => { for (const c of txt) await page.locator(`#kw-pad-total .kw-keys button[data-key="${c}"]`).click(); await page.locator('#kw-pad-total .kw-keys button[data-key="ok"]').click(); };
  /* Nach der Finish-Frage gilt kurz die Eingabesperre gegen Doppeltipps (settling). */
  const kwCo = async (n) => { await page.locator(`[data-action="co-darts"][data-n="${n}"]`).click(); await page.waitForTimeout(200); };
  let ks = await kst();
  check('Start: Score 120, Rest 120, A wirft, 9 Darts frei', ks.zahl === 120 && ks.rest === 120 && ks.werfer === kA && ks.dartsVersuch === 0);
  check('die 9 Darts stehen als drei Gruppen mit Werfernamen', (await page.locator('#kw-ziel .kw-gruppe').count()) === 3 && (await page.locator('#kw-ziel .kw-dot').count()) === 9 &&
    (await textKlein('#kw-ziel .kw-gruppe >> nth=1')).includes((await page.evaluate((id) => window.__dart.profile(id).name, kB)).toLowerCase()));
  check('Rekord steht klein am Rand (120 zum Start)', (await text('#kw-rekord')).includes('120'));
  await kwKey('60'); ks = await kst();
  check('A wirft 60: Rest 60, jetzt B, 6 Darts uebrig', ks.rest === 60 && ks.werfer === kB && ks.dartsVersuch === 3);
  await kwKey('20'); await kwKey('40');
  check('40 auf Rest 40: die Frage nach der Dartzahl wie im X01', (await page.locator('[data-action="co-darts"]').count()) === 3);
  await kwCo(2); ks = await kst();
  check('120 gecheckt: weiter mit 130, der Naechste (B) beginnt, Verlauf merkt den Check', ks.zahl === 130 && ks.rest === 130 && ks.werfer === kB && ks.verlauf.length === 1 && ks.verlauf[0].check && ks.verlauf[0].zahl === 120);
  check('ein +10 steht kurz am Score und der erste Rekord des Spiels bekommt das Banner', (await text('#kw-ziel')).includes('+10') && (await page.locator('#kw-ziel .kw-banner').count()) === 1 &&
    (await text('#kw-rekord')).includes('130'));
  check('der Rest pulsiert gruen nach dem Check, der Score bleibt beim Rekord-Banner gold; oben steht PB vor Rekord mit Pokal vor der Zahl', (await page.locator('#kw-ziel .kw-rest.erfolg').count()) === 1 && (await page.locator('#kw-ziel .kw-score-zahl.gold').count()) === 1 && (await page.locator('#kw-ziel .kw-score-zahl.erfolg').count()) === 0 &&
    (await page.evaluate(() => { const k = document.querySelectorAll('#kw-rekord .kw-rek-text'); return k.length === 2 && k[0].textContent.startsWith('PB Team') && k[0].textContent.includes('130') && !!k[1].querySelector('.kw-rek-zeile .kw-pokal + .kw-rek-zahl'); })));
  check('zuletzt zeigt nur die Zahl, keinen Haken', (await text('#kw-team')).includes('40') && !(await text('#kw-team')).includes('✓'));
  check('der Verlauf-Chip ist nur gruen, ohne Haken, keine Summe daneben; der Untertitel nennt Runde 2', (await page.locator('#kw-verlauf .kw-chip.ok').count()) === 1 && !(await text('#kw-verlauf')).includes('✓') &&
    (await page.locator('#kw-verlauf .kw-chip.summe').count()) === 0 && (await textKlein('#kw-sub')).includes('runde 2'));
  await kwKey('0'); await kwKey('0'); await kwKey('0'); ks = await kst();
  check('Fehlversuch: 129, A beginnt (die Reihenfolge laeuft durch)', ks.zahl === 129 && ks.werfer === kA && !ks.verlauf[1].check);
  check('nach dem Fehlversuch pulsiert der Rest rot, der Chip ist rot ohne Kreuz', (await page.locator('#kw-ziel .kw-rest.fehl').count()) === 1 && (await page.locator('#kw-verlauf .kw-chip.nein').count()) === 1 && !(await text('#kw-verlauf')).includes('✗'));
  await kwKey('89'); await kwKey('40'); await kwCo(2); ks = await kst();
  check('129 gecheckt: weiter mit 139', ks.zahl === 139 && ks.verlauf.length === 3 && ks.verlauf[2].check);
  /* Bust in Aufnahme 1 */
  await kwKey('180'); ks = await kst();
  check('Bust in Aufnahme 1: Rest bleibt 139, der Partner macht weiter, 6 Darts uebrig', ks.rest === 139 && ks.zahl === 139 && ks.werfer === kB && ks.dartsVersuch === 3 && ks.visitNr === 1);
  await kwKey('100'); await kwKey('20'); ks = await kst();
  check('nach 9 Darts ohne Finish (mit Bust in der ersten Aufnahme): 138', ks.zahl === 138 && ks.werfer === kB);
  /* Bust in Aufnahme 3 */
  await kwKey('100'); await kwKey('20'); ks = await kst();
  check('Rest 18 vor der dritten Aufnahme', ks.rest === 18 && ks.visitNr === 2);
  await kwKey('20'); ks = await kst();
  check('Bust in Aufnahme 3: Versuch verloren, 137', ks.zahl === 137 && ks.rest === 137 && ks.verlauf[ks.verlauf.length - 1].zahl === 138 && !ks.verlauf[ks.verlauf.length - 1].check);
  /* Check in Aufnahme 1 */
  check('A beginnt den Versuch auf 137', ks.werfer === kA);
  await kwKey('137'); await kwCo(3); ks = await kst();
  check('Check in Aufnahme 1: 147, der Naechste (B) startet die neue Zahl mit 9 Darts', ks.zahl === 147 && ks.werfer === kB && ks.dartsVersuch === 0);
  const rek1 = await page.evaluate(() => window.__dart.kaiwenRekord());
  check('Rekord und PB stehen sofort auf 147', rek1.zahl === 147 && (await page.evaluate((id) => window.__dart.kaiwenPB(id, false), kA)) === 147 && (await text('#kw-team')).includes('147'));
  /* Undo ueber das Versuchsende hinweg */
  await page.locator('#kw-pad-total .kw-keys button[data-key="del"]').click(); ks = await kst();
  check('Undo nimmt den Check zurueck: wieder 137, A am Wurf, die Aufnahme steht im Feld', ks.zahl === 137 && ks.rest === 137 && ks.werfer === kA && (await text('#kw-display')).trim() === '137');
  check('Rekord und PB gehen mit zurueck', (await page.evaluate(() => window.__dart.kaiwenRekord().zahl)) === 139 && (await page.evaluate((id) => window.__dart.kaiwenPB(id, false), kA)) === 139);
  await page.locator('#kw-pad-total .kw-keys button[data-key="ok"]').click(); await kwCo(3); ks = await kst();
  check('nochmal gecheckt: 147 und Rekord 147', ks.zahl === 147 && (await page.evaluate(() => window.__dart.kaiwenRekord().zahl)) === 147);
  /* Neuladen: der Stand bleibt */
  await page.reload(); await page.waitForFunction(() => window.__dart);
  ks = await kst();
  check('nach dem Neuladen geht es auf dem Kaiwen-Bildschirm mit 147 weiter', (await page.evaluate(() => window.__dart.state().screen)) === 'kaiwen' && ks.zahl === 147 && ks.werfer === kB);
  /* Einzel-Darts */
  await page.locator('[data-action="kw-swap"]').click();
  check('der Wechsel zeigt das Einzel-Darts-Feld', await visible('#kw-pad-darts') && !(await visible('#kw-pad-total')));
  await page.locator('#kw-pad-darts .num-grid button.mult[data-mult="3"]').click();
  await page.locator('#kw-pad-darts .num-grid button[data-num="20"]').click(); ks = await kst();
  check('T20 als Einzeldart: Rest 87, ein Dart der Aufnahme offen', ks.rest === 87 && ks.offen.length === 1 && ks.dartsVersuch === 1);
  await page.locator('#kw-pad-darts [data-action="undo-game"]').click(); ks = await kst();
  check('Undo nimmt den einzelnen Dart zurueck', ks.rest === 147 && ks.offen.length === 0);
  await page.locator('#kw-pad-darts .num-grid button.mult[data-mult="3"]').click();
  await page.locator('#kw-pad-darts .num-grid button[data-num="20"]').click();
  await page.locator('#kw-pad-darts [data-action="kw-end-visit"]').click(); ks = await kst();
  check('OK fuellt die Aufnahme mit Fehlwuerfen auf: 60 gebucht, jetzt A', ks.rest === 87 && ks.offen.length === 0 && ks.werfer === kA && ks.dartsVersuch === 3);
  /* Fernsteuerung: Tastatur - und zwar auch, wenn das Tastenfeld gerade auf
     Einzel-Darts steht (Julius 15.11., DRT-053: nach dem Wechsel zurueck in
     den Tastaturmodus kam keine Ziffer mehr an). */
  check('das Tastenfeld steht noch auf Einzel-Darts', await visible('#kw-pad-darts'));
  await page.locator('.kw-pad-kopf [data-action="kw-fern"]').click();
  check('Fernsteuerung: Board-Anzeige ohne Tastenfeld', await page.evaluate(() => document.getElementById('screen-kaiwen').classList.contains('fern')) && !(await visible('#kw-pad-total')) && !(await visible('#kw-pad-darts')));
  await page.keyboard.type('45');
  check('die Ziffern erscheinen in der Anzeige, obwohl das Tastenfeld auf Einzel-Darts stand', (await text('#kw-ff-display')).trim() === '45', await text('#kw-ff-display'));
  await page.keyboard.press('Enter'); ks = await kst();
  check('45 per Tastatur gebucht: Rest 42', ks.rest === 42 && ks.werfer === kB);
  await page.keyboard.press('Escape');
  check('Escape beendet die Fernsteuerung, das Tastenfeld steht wieder auf Einzel-Darts', !(await page.evaluate(() => document.getElementById('screen-kaiwen').classList.contains('fern'))) && (await visible('#kw-pad-darts')));
  /* Angefangene Einzel-Darts-Aufnahme: die Fernsteuerung bucht nichts, sondern sagt es. */
  await page.locator('#kw-pad-darts .num-grid button[data-num="1"]').click();
  await page.locator('.kw-pad-kopf [data-action="kw-fern"]').click();
  await page.keyboard.type('5'); ks = await kst();
  check('mit angefangener Einzel-Darts-Aufnahme bleibt die Ziffer ohne Wirkung und die Anzeige erklaert es', ks.offen.length === 1 && (await text('#kw-ff-error')).includes('Einzel-Darts'), await text('#kw-ff-error'));
  await page.keyboard.press('Escape');
  await page.locator('#kw-pad-darts [data-action="undo-game"]').click(); ks = await kst();
  check('Dart zurueck, dann auf Punkte', ks.offen.length === 0 && ks.rest === 42);
  await page.locator('[data-action="kw-swap"]').click();
  /* Finish-Frage per Tastatur in der Fernsteuerung: Rest 42, "42" Enter, dann "2". */
  await page.locator('.kw-pad-kopf [data-action="kw-fern"]').click();
  await page.keyboard.type('42'); await page.keyboard.press('Enter');
  check('die Finish-Frage erscheint auch in der Fernsteuerung und bleibt offen', (await page.locator('#overlay-card [data-action="co-darts"]').count()) >= 2 && (await page.evaluate(() => window.__dart.ui().overlay && window.__dart.ui().overlay.type === 'checkout-darts')));
  await page.keyboard.press('2'); ks = await kst();
  check('die Ziffer 2 bucht den Check mit zwei Darts: 157, naechster Versuch', ks.zahl === 157 && ks.dartsVersuch === 0 && (await page.evaluate(() => !window.__dart.ui().overlay)));
  /* Enter auf leerem Feld bucht in der Fernsteuerung nichts (Audit 17.11.:
     ein doppeltes Enter verschenkte eine Aufnahme als 0). */
  await page.keyboard.press('Enter'); ks = await kst();
  check('Enter auf leerem Feld bucht in der Kaiwen-Fernsteuerung keine 0', ks.zahl === 157 && ks.dartsVersuch === 0);
  /* Clear, Minus und Shift in der Fernsteuerung, wie im X01. */
  await page.keyboard.down('Shift'); await page.waitForTimeout(80);
  check('Shift gedrueckt zeigt die Aufnahmen des Versuchs gross', (await visible('#kw-verlauf-gross')) && (await text('#kw-verlauf-gross')).includes('157'));
  await page.keyboard.up('Shift'); await page.waitForTimeout(80);
  check('losgelassen ist die Liste wieder weg', !(await visible('#kw-verlauf-gross')));
  await page.keyboard.type('100'); await page.keyboard.press('NumLock'); ks = await kst();
  check('Clear bucht den eingetippten Rest (157 -> 100, also 57 Punkte)', ks.rest === 100 && ks.dartsVersuch === 3, 'Rest ' + ks.rest + ', Darts ' + ks.dartsVersuch);
  await page.keyboard.press('-'); ks = await kst();
  check('Minus bucht einen Bust: Rest bleibt 100, die Aufnahme ist weg', ks.rest === 100 && ks.dartsVersuch === 6);
  await page.evaluate(() => { const g = window.__dart.game(); const v = g.versuche[g.versuche.length - 1]; v.visits = []; v.offen = []; window.__dart.save(); window.__dart.render(); }); ks = await kst();
  await page.keyboard.press('Escape');
  /* Frage per Tipp beantworten, dann im Einzel-Darts-Modus Enter druecken: kein Absturz. */
  await kwKey('117'); ks = await kst();
  check('117 auf 157: Rest 40', ks.rest === 40);
  await kwKey('40'); await kwCo(2); ks = await kst();
  check('40 gecheckt per Tipp auf die Frage: 167', ks.zahl === 167 && ks.dartsVersuch === 0);
  await page.locator('[data-action="kw-swap"]').click();
  await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  check('Enter danach im Einzel-Darts-Modus tut nichts und wirft keinen Fehler', !(await visible('#save-warning')) && errors.length === 0 && (await kst()).zahl === 167 && (await kst()).offen.length === 0, errors.join(' | '));
  /* Bull-Kanten per Einzeldart: Bull (25) auf 40 bustet nicht (Rest 15), D-Bull auf 50 ist ein Check. */
  await page.evaluate(() => { const g = window.__dart.game(); const v = g.versuche[g.versuche.length - 1]; v.zahl = 50; v.visits = []; v.offen = []; window.__dart.save(); window.__dart.render(); });
  await page.locator('#kw-pad-darts .num-grid button.mult[data-mult="2"]').click();
  check('Kaiwen wie X01: mit Double steht D Bull, daneben Bust, kein "Bull ×2"', (await text('#kw-pad-darts .num-grid button.bull')).replace(/\s/g, '') === 'DBull' &&
    (await page.locator('#kw-pad-darts [data-action="kw-bust"]').count()) === 1 && !(await text('#kw-pad-darts')).includes('×2'));
  await page.locator('#kw-pad-darts .num-grid button[data-num="25"]').click(); ks = await kst();
  check('Doppel-Bull auf 50 ist ein Check mit einem Dart: 60', ks.zahl === 60 && ks.verlauf[ks.verlauf.length - 1].check);
  await page.locator('#kw-pad-darts .num-grid button[data-num="25"]').click();
  await page.locator('#kw-pad-darts .num-grid button[data-num="25"]').click(); ks = await kst();
  check('zweimal Bull auf 60: Rest 10, zwei Darts offen', ks.rest === 10 && ks.offen.length === 2);
  await page.locator('#kw-pad-darts .num-grid button[data-num="10"]').click(); ks = await kst();
  check('Single 10 auf 10 ist Rest 0 ohne Doppel: Bust, Rest wieder 60', ks.rest === 60 && ks.offen.length === 0 && ks.visitNr === 1);
  await page.locator('#kw-pad-darts .num-grid button[data-num="20"]').click();
  await page.locator('#kw-pad-darts [data-action="kw-bust"]').click(); ks = await kst();
  check('Bust-Taste nach einer 20: Rest bleibt 60, die Aufnahme ist um', ks.rest === 60 && ks.offen.length === 0 && ks.visitNr === 2);
  await page.locator('[data-action="kw-swap"]').click();
  check('Punkte-Eingabe auf 60: Bust steht in der Schnellwahl, 81 und 85 machen Platz', (await page.locator('#kw-quick [data-action="kw-bust"]').count()) === 1 &&
    (await page.locator('#kw-quick [data-value="81"], #kw-quick [data-value="85"]').count()) === 0 && (await page.locator('#kw-quick [data-value="26"]').count()) === 1);
  check('der Finish-Weg ist in der Punkte-Eingabe ein Knopf', (await page.locator('#kw-team [data-action="kw-finish-weg"]').count()) === 1);
  const kwWeg = await page.locator('#kw-team [data-action="kw-finish-weg"]').getAttribute('data-weg');
  await page.locator('#kw-team [data-action="kw-finish-weg"]').click(); ks = await kst();
  check('ein Tipp auf den Finish-Weg checkt 60 ohne Rückfrage: 70', ks.zahl === 70 && ks.dartsVersuch === 0 && ks.verlauf[ks.verlauf.length - 1].check &&
    !(await page.evaluate(() => window.__dart.ui().overlay)), kwWeg);
  /* Untergrenze: auf 2 geht es nach einem Fehlversuch nicht tiefer. */
  await page.evaluate(() => { const g = window.__dart.game(); const v = g.versuche[g.versuche.length - 1]; v.zahl = 2; v.visits = []; v.offen = []; window.__dart.save(); window.__dart.render(); });
  await kwKey('0'); await kwKey('0'); await kwKey('0'); ks = await kst();
  check('Untergrenze 2: nach dem Fehlversuch bleibt es bei 2', ks.zahl === 2);
  /* Testspieler setzen keinen Rekord. */
  const kwRekVor = await page.evaluate(() => window.__dart.kaiwenRekord().zahl);
  await page.evaluate((id) => { const S = window.__dart.state(); const p = S.profiles.find((x) => x.id === id); p.test = true; const g = window.__dart.game(); const v = g.versuche[g.versuche.length - 1]; v.zahl = 300; v.visits = []; v.offen = []; window.__dart.save(); window.__dart.render(); }, kA);
  await kwKey('170'); await kwKey('130'); await kwCo(3); ks = await kst();
  check('ein Testspieler erreicht 310, der Rekord der App bleibt davon unberuehrt', ks.zahl === 310 && (await page.evaluate(() => window.__dart.kaiwenRekord().zahl)) === kwRekVor &&
    (await page.evaluate(() => !(window.__dart.state().rekorde && window.__dart.state().rekorde.kaiwen && window.__dart.state().rekorde.kaiwen.zahl > 200))));
  await page.evaluate((id) => { const p = window.__dart.state().profiles.find((x) => x.id === id); delete p.test; const g = window.__dart.game(); g.versuche.splice(-2, 2); g.versuche.push({ zahl: 167, visits: [], offen: [] }); window.__dart.save(); window.__dart.render(); }, kA);
  /* Beenden und Auswertung */
  await page.locator('.kw-pad-kopf [data-action="game-menu"]').click();
  await page.locator('[data-action="kw-ende"]').click();
  const kwSum = await text('#summary-box');
  check('Spiel beenden zeigt die Zusammenfassung: hoechste Zahl, Versuche, Checks, Rekord', kwSum.includes('167') && kwSum.toLowerCase().includes('versuche') && kwSum.toLowerCase().includes('checks') && kwSum.toLowerCase().includes('rekord'), kwSum.slice(0, 400));
  await page.locator('#summary-actions [data-action="finish-game"]').click();
  check('Kaiwen gespeichert', (await page.evaluate(() => window.__dart.state().history.filter((h) => h.kind === 'kaiwen').length)) === 1);
  const kwCar = await carr();
  check('Karriere: PB Team 167 fuer beide, sieben Checks verteilt (einer per Finish-Weg)', kwCar[kA].kwBestTeam === 167 && kwCar[kB].kwBestTeam === 167 && kwCar[kA].kwChecks + kwCar[kB].kwChecks === 7, JSON.stringify([kwCar[kA].kwChecks, kwCar[kB].kwChecks]));
  await rangAuf();
  await page.locator('[data-action="board-mode"][data-value="kaiwen"]').click();
  check('die Rangliste hat eine Kaiwen-Auswertung', (await text('#stats-rang')).includes('167'));
  check('die Rekorde-Karte zeigt den Kaiwen-Rekord mit Namen, keine RTW-Werte', (await text('#records')).includes('Rekord') && (await text('#records')).includes('PB Team') && !(await text('#records')).includes('Wenigste Darts'));
  await page.locator('#board-log-knopf').scrollIntoViewIfNeeded();
  await page.locator('#board-log-knopf').click();
  check('die Spiele-Liste nennt hoechste Zahl und Checks statt eines Siegers', (await text('#board-log')).includes('höchste Zahl') && !(await text('#board-log')).includes('Unbekannt'));
  await page.locator('[data-action="board-log-zu"]').click();
  /* Solo */
  await page.evaluate(() => window.__dart.setScreen('setup'));
  for (let i = 0; i < 5 && (await page.locator('.roster-item.selected').count()) > 1; i++) await page.locator('.roster-item.selected').nth(1).click();
  await page.locator('[data-action="start-game"]').click(); await page.waitForTimeout(150);
  ks = await kst();
  check('Solo: einer wirft alle drei Aufnahmen', ks.werfer === kA && ks.zahl === 120);
  await kwKey('0'); await kwKey('0'); ks = await kst();
  check('nach zwei Aufnahmen immer noch derselbe am Wurf', ks.werfer === kA && ks.dartsVersuch === 6);
  await kwKey('0'); ks = await kst();
  check('Solo-Fehlversuch: 119, wieder derselbe', ks.zahl === 119 && ks.werfer === kA);
  check('PB Solo ist getrennt vom Team-PB', (await page.evaluate((id) => window.__dart.kaiwenPB(id, true), kA)) === 120 && (await text('#kw-rekord')).toUpperCase().includes('PB SOLO') && !(await text('#kw-team')).includes('PB'));
  await page.locator('.kw-pad-kopf [data-action="game-menu"]').click();
  await page.locator('[data-action="kw-ende"]').click();
  await page.locator('#summary-actions [data-action="finish-game"]').click();
  check('zwei Kaiwen-Spiele im Archiv, der Rekord bleibt 167', (await page.evaluate(() => window.__dart.state().history.filter((h) => h.kind === 'kaiwen').length)) === 2 &&
    (await page.evaluate(() => window.__dart.kaiwenRekord().zahl)) === 167);
  await page.setViewportSize(vpKw);
}

});

await gruppe('Hunter: Maeusejagd, Startfelder, Fangen, Varianten, Solo', async () => {
{
  const vpHu = page.viewportSize();
  await page.setViewportSize({ width: 1133, height: 744 });
  await page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.state().game = null; D.setScreen('setup'); });
  await page.locator('[data-action="set-mode"][data-value="hunter"]').click();
  check('Hunter laesst sich starten, drei Spielarten zur Wahl', !(await page.locator('[data-action="start-game"]').isDisabled()) &&
    (await page.locator('#settings-hunter [data-setting="hunterVariante"] button').count()) === 3);
  /* Sechs Profile fuer die Startfelder; die Zusatzprofile gehen am Ende wieder weg. */
  const huIds = await page.evaluate(() => {
    const S = window.__dart.state();
    const neu = ['Anna', 'Bert', 'Cleo', 'Dana'].map((n, i) => ({ id: 'hu_' + i, name: n, voll: n, avatar: null, hue: 60 + i * 50, created: Date.now(), gast: true, dauer: true }));
    neu.forEach((p) => S.profiles.push(p));
    const ids = S.profiles.slice(0, 2).map((p) => p.id).concat(neu.map((p) => p.id));
    S.lineup = ids.slice(0, 2); window.__dart.save(); window.__dart.render();
    return ids;
  });
  const hst = () => page.evaluate(() => window.__dart.hunterState());
  const huFelder = () => page.evaluate(() => { const s = window.__dart.hunterState(); const R = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]; return window.__dart.game().players.map((id) => R[s.pos[id]]); });
  const huStart = async (n, startPos) => {
    await page.evaluate((ids) => { const S = window.__dart.state(); S.game = null; S.lineup = ids; window.__dart.save(); window.__dart.setScreen('setup'); }, huIds.slice(0, n));
    await page.locator('[data-action="start-game"]').click();
    await page.waitForTimeout(120);
    if (startPos) await page.evaluate((sp) => { const g = window.__dart.game(); g.startPos = sp; window.__dart.save(); window.__dart.render(); }, startPos);
  };
  const huDart = (num, mult) => page.locator(`#hu-pad [data-num="${num}"][data-mult="${mult}"]`).click();
  const erwartet = { 2: [20, 3], 3: [20, 15, 16], 4: [20, 6, 3, 8], 5: [20, 13, 2, 7, 14], 6: [20, 4, 15, 3, 16, 9] };
  for (const n of [2, 3, 4, 5, 6]) {
    await huStart(n);
    check('Startfelder fuer ' + n + ' Spieler: ' + erwartet[n].join(', '), JSON.stringify(await huFelder()) === JSON.stringify(erwartet[n]), JSON.stringify(await huFelder()));
  }
  check('die Scheibe steht mit 20 Segmenten und einem Marker je Spieler', (await page.locator('#hu-scheibe .hu-seg').count()) === 20 && (await page.locator('#hu-marker .hu-mark').count()) === 6 &&
    (await page.evaluate(() => window.__dart.state().screen)) === 'hunter' && !(await visible('#screen-bulloff')));
  /* Normal: Treffer rueckt ein Feld, Fehlwurf bleibt. */
  await page.evaluate(() => { window.__dart.state().settings.hunterVariante = 0; });
  await huStart(2);
  const [hA, hB] = huIds;
  let s = await hst();
  check('A beginnt auf der 20, Ziel steht gross in der Mitte: 20, darunter wen er jagt', s.werfer === hA && (await text('#hu-ziel .hu-ziel-zahl')).trim() === '20' && (await text('#hu-ziel .hu-ziel-sub')).includes('Jagt'));
  check('Kopf: Runde 1, Untertitel nennt Variante, Spieler und wer im Spiel ist', (await text('#hu-box')).includes('Runde') && (await text('#hu-box')).includes('1') && (await textKlein('#hu-sub')).includes('2 im spiel'));   // Kopfzeile in Versalien (Entwurf)
  check('Normal: nur eine grosse Taste (jeder Ring zaehlt) und Miss, kein Doppel/Triple, kein Weiter', (await page.locator('#hu-pad .hu-key.gross').count()) === 1 && (await page.locator('#hu-pad [data-mult="2"], #hu-pad [data-mult="3"]').count()) === 0 &&
    (await text('#hu-pad .hu-key.gross')).includes('dann 1') && (await page.locator('#screen-hunter [data-action="hu-end-visit"]').count()) === 0 && (await page.locator('#hu-pad [data-action="hu-bust"]').count()) === 1);
  check('die Scheibe traegt klassische Farben: Rot und Gruen in den Ringen, die Marker zeigen Kuerzel', await page.evaluate(() => {
    const f = (sel) => getComputedStyle(document.querySelector(sel)).fill;
    return f('#hu-scheibe .hu-seg.rot:not(.ziel) path.double') === 'rgb(200, 48, 44)' && f('#hu-scheibe .hu-seg.gruen path.double') === 'rgb(31, 138, 76)' && /^[A-Z0-9]{1,3}$/.test(document.querySelector('#hu-marker .hu-punkt').textContent.trim());
  }));
  check('Marker-Winkel folgen den Feldern', (await page.evaluate(() => getComputedStyle(document.querySelector('#hu-marker .hu-mark')).getPropertyValue('--w').trim())) === '0deg');
  await huDart(20, 1); s = await hst();
  check('Treffer rueckt 1 Feld weiter (20 -> 1), der naechste Dart geht aufs neue Ziel', (await huFelder())[0] === 1 && (await page.locator('#hu-pad [data-num="1"][data-mult="1"]').count()) === 1);
  await page.waitForTimeout(350);
  check('das Zielsegment leuchtet in Blau (Single dunkler, Ringe hell)', await page.evaluate(() => getComputedStyle(document.querySelector('#hu-scheibe .hu-seg.ziel path.single.aussen')).fill === 'rgb(47, 134, 176)' && getComputedStyle(document.querySelector('#hu-scheibe .hu-seg.ziel path.double')).fill === 'rgb(169, 228, 255)'));
  await huDart(0, 1); s = await hst();
  check('Fehlwurf bleibt stehen', (await huFelder())[0] === 1 && s.inVisit === 2);
  await page.evaluate(() => window.__dart.spielDart(3, 1)); s = await hst();
  check('Normal: ein Triple (per Tastatur) bringt auch nur 1 Feld (1 -> 18), danach ist B dran', (await huFelder())[0] === 18 && s.werfer === hB && s.inVisit === 0);
  check('der Chip von A zeigt die letzte Aufnahme, der von B ist aktiv und zeigt sein Ziel', (await text('#hu-liste .hu-chip >> nth=0')).includes('20 0 T1') && (await page.locator('#hu-liste .hu-chip.aktiv').count()) === 1 && (await text('#hu-liste .hu-chip.aktiv')).includes('3'));
  check('der Chip zeigt die MPR live (A: 2 Treffer aus 3 Darts = 2.00)', (await text('#hu-liste .hu-chip >> nth=0')).includes('MPR 2.00'));
  await huDart(0, 1); await huDart(0, 1); await huDart(0, 1); s = await hst();
  check('dreimal Miss: die Aufnahme ist voll, wieder A, Runde 2', s.werfer === hA && (await page.evaluate(() => window.__dart.game().throws.length)) === 6 && (await text('#hu-box')).includes('2'));
  await page.keyboard.press('1'); s = await hst();
  check('Tastatur: 1 ist ein Single aufs Ziel (18 -> 4)', (await huFelder())[0] === 4 && s.inVisit === 1);
  await page.keyboard.press('Space'); s = await hst();
  check('Tastatur: Leertaste ist ein Miss, das Feld bleibt', (await huFelder())[0] === 4 && s.inVisit === 2 && (await page.evaluate(() => window.__dart.game().throws.slice(-1)[0].n)) === 0);
  await page.keyboard.press('Backspace'); s = await hst();
  check('Tastatur: Backspace nimmt den Dart zurueck', s.inVisit === 1 && (await page.evaluate(() => window.__dart.game().throws.length)) === 7);
  await page.keyboard.press('3'); s = await hst();
  check('Tastatur: 3 ist ein Triple aufs Ziel (Normal: 1 Feld, 4 -> 13)', (await huFelder())[0] === 13 && s.inVisit === 2 && (await page.evaluate(() => window.__dart.game().throws.slice(-1)[0].m)) === 3);
  await page.keyboard.press('Enter'); s = await hst();
  check('Tastatur: Enter ist Bust, der Rest der Aufnahme verfaellt und B ist dran', s.inVisit === 0 && s.werfer === hB && (await page.evaluate(() => window.__dart.game().throws.length)) === 9);
  await page.locator('#hu-pad [data-action="hu-bust"]').click(); s = await hst();
  check('die Bust-Taste tut dasselbe (drei Fehlwuerfe fuer B, wieder A)', s.inVisit === 0 && s.werfer === hA && (await page.evaluate(() => window.__dart.game().throws.length)) === 12);
  /* Wrap ueber die 5 zurueck auf die 20: der Marker dreht vorwaerts weiter (342 -> 360),
     ein Gegner 19 Felder voraus (also 1 hinter mir) wird dabei nicht gefangen. */
  await huStart(2, [19, 18]);
  const huWinkel = (id) => page.evaluate((pid) => parseInt(document.querySelector('#hu-marker .hu-mark[data-id="' + pid + '"]').style.getPropertyValue('--w'), 10), id);
  const wVor = await huWinkel(hA);
  await huDart(5, 1); s = await hst();
  check('Wrap: von der 5 auf die 20, der Verfolger bleibt im Spiel', (await huFelder())[0] === 20 && !s.raus[hB] && s.vorne.abstand === 18);
  check('der Marker dreht 18 Grad vorwaerts weiter statt fast eine Runde zurueck', (await huWinkel(hA)) - wVor === 18, wVor + ' -> ' + (await huWinkel(hA)));
  /* Fang bei genau gleichem Feld, zu zweit gewinnt der erste Fang. */
  await huStart(2, [0, 1]);
  await huDart(20, 1); s = await hst();
  check('Einholen reicht: A erreicht das Feld von B, B ist gefangen, A gewinnt', !!s.raus[hB] && s.winner === hA && (await page.evaluate(() => window.__dart.game().done)) &&
    (await text('#overlay-card')).includes('Glückwunsch'));
  check('der gefangene Marker ist ausgegraut, das Fang-Banner nennt Faenger und Gefangenen', await page.evaluate(() => document.querySelector('#hu-marker .hu-mark[data-id="' + window.__dart.game().players[1] + '"]').classList.contains('raus')) &&
    (await text('#hu-fang')).toLowerCase().includes('fängt'));
  await page.locator('#overlay-card [data-action="undo-game"]').click(); s = await hst();
  check('Undo ueber den Fang hinweg: B wieder im Spiel, Positionen zurueck', !s.raus[hB] && !s.winner && (await huFelder())[0] === 20 && !(await page.evaluate(() => window.__dart.game().done)));
  /* Leben: mit 3 Leben steigt der Gefangene 5 Felder hinter dem Jaeger wieder ein (Julius 01.01.). */
  await page.evaluate(() => { window.__dart.state().settings.hunterLeben = 3; });
  await huStart(2, [0, 1]);
  check('Leben 3 steht am Spiel, der Untertitel nennt es', (await page.evaluate(() => window.__dart.game().leben)) === 3 && (await textKlein('#hu-sub')).includes('3 leben'));
  await huDart(20, 1); s = await hst();
  check('erster Fang: B bleibt im Spiel und steht 5 Felder hinter A (Feld 14), A hat 1 Fang, kein Sieger', !s.raus[hB] && s.gefangen[hB] === 1 && (await huFelder())[1] === 14 && s.faenge[hA] === 1 && !s.winner && !(await page.evaluate(() => window.__dart.game().done)));
  check('der Chip zeigt die restlichen Leben als Herzen und das Banner den Fang', (await text('#hu-liste')).includes('♥♥') && (await text('#hu-fang')).toLowerCase().includes('fängt'));
  /* Der Wiedereinstieg im Einzelnen, direkt an der Regel: [Startplaetze, Variante, Wurf] -> Felder. */
  const einstieg = (start, variante, m, alt) => page.evaluate(([start, variante, m, alt]) => {
    const D = window.__dart, g = D.game(), merk = JSON.stringify(g);
    g.players = start.map((_, i) => 'e' + i); g.startPos = start; g.variante = variante; g.leben = 3; g.throws = [{ n: 20, m }];
    if (alt) delete g.einstieg;
    const st = D.hunterState(), aus = g.players.map((id) => st.pos[id]);
    Object.keys(g).forEach((k) => delete g[k]); Object.assign(g, JSON.parse(merk));
    return aus;
  }, [start, variante, m, alt]);
  const abstand = (von, zu) => (zu - von + 20) % 20;
  check('ein Spiel von vor der neuen Regel rechnet weiter mit „gegenueber“', JSON.stringify(await einstieg([0, 1], 'normal', 1, true)) === '[1,11]', JSON.stringify(await einstieg([0, 1], 'normal', 1, true)));
  let ein = await einstieg([0, 1], 'boost', 3);
  check('Boost: 7 Felder hinter dem Jaeger', ein[0] === 3 && ein[1] === 16, JSON.stringify(ein));
  ein = await einstieg([0, 1, 14], 'normal', 1);
  check('ein Verfolger direkt dahinter: der Gefangene landet nicht vor dessen Nase (mindestens 5 Felder)', abstand(ein[2], ein[1]) >= 5 && abstand(ein[0], ein[1]) >= 5, JSON.stringify(ein));
  ein = await einstieg([0, 1, 2], 'boost', 3);
  check('zwei mit einem Dart gefangen: verschiedene Felder, keiner sitzt dem anderen im Nacken', ein[1] !== ein[2] && abstand(ein[2], ein[1]) >= 3 && abstand(ein[1], ein[2]) >= 3, JSON.stringify(ein));
  ein = await einstieg([0, 1, 4, 8, 12, 16], 'normal', 1);
  check('zu sechst: jeder steht auf seinem eigenen Feld, hinter dem Gefangenen ist so viel Platz wie moeglich (mindestens 2)', new Set(ein).size === 6 && [0, 2, 3, 4, 5].every((i) => abstand(ein[i], ein[1]) >= 2), JSON.stringify(ein));
  await page.evaluate(() => { window.__dart.state().settings.hunterLeben = 1; });
  /* Boost: Doppel 2, Triple 3 Felder; mit einem Dart zwei Gegner ueberspringen. */
  await page.evaluate(() => { window.__dart.state().settings.hunterVariante = 1; });
  await huStart(3, [0, 5, 10]);
  const hC = huIds[2];
  check('Boost: Single gross, Doppel +2 und Triple +3 als Tasten mit dem naechsten Feld, dazu Miss und Bust', (await page.locator('#hu-pad .hu-key').count()) === 5 && (await text('#hu-pad [data-mult="2"]')).includes('+2 · dann 18') && (await text('#hu-pad [data-mult="3"]')).includes('+3 · dann 4'));
  await huDart(20, 2); s = await hst();
  check('Boost: Doppel bringt 2 Felder (20 -> 18)', (await huFelder())[0] === 18 && !s.raus[hB]);
  await huDart(18, 3); s = await hst();
  check('Triple bringt 3 Felder und faengt B auf dem Weg (Index 2 -> 5)', (await huFelder())[0] === 6 && !!s.raus[hB] && s.faenge[hA] === 1 && !s.raus[hC]);
  check('ab drei Spielern geht es weiter, der Faenger wirft seine Aufnahme zu Ende', !s.winner && s.werfer === hA && s.inVisit === 2 && s.aktiv.length === 2);
  await huDart(0, 1); s = await hst();
  check('danach ueberspringt die Reihenfolge den Gefangenen: C ist dran', s.werfer === hC);
  await huStart(3, [0, 1, 2]);
  await huDart(20, 3); s = await hst();
  check('ein Triple ueber zwei Gegner faengt beide, A ist der Letzte und gewinnt', !!s.raus[hB] && !!s.raus[hC] && s.winner === hA);
  await page.locator('#overlay-card [data-action="open-summary"]').click();
  const huSum = await text('#summary-box');
  check('die Zusammenfassung nennt Gewinner, Faenge, Darts und Trefferquote', huSum.toLowerCase().includes('gewinnt die jagd') && huSum.toLowerCase().includes('fänge') && huSum.toLowerCase().includes('mpr') && huSum.toLowerCase().includes('doppelfang'), huSum.slice(0, 400));
  await page.locator('#summary-actions [data-action="finish-game"]').click();
  /* Handicap: Stufe Doppel rueckt bei Single nicht weiter. */
  await page.evaluate(() => { window.__dart.state().settings.hunterVariante = 2; });
  await page.evaluate((ids) => { const S = window.__dart.state(); S.lineup = ids; window.__dart.save(); window.__dart.setScreen('setup'); }, huIds.slice(0, 2));
  await page.locator('[data-setting="hunterVariante"] button[data-value="2"]').click();
  check('Handicap zeigt je Spieler die Stufen Single, Doppel, Triple', (await page.locator('#hu-handicap [data-action="hu-handicap"]').count()) === 6);
  await page.locator(`#hu-handicap [data-action="hu-handicap"][data-id="${hA}"][data-value="2"]`).click();
  await page.locator('[data-action="start-game"]').click(); await page.waitForTimeout(120);
  check('A braucht das Doppel: Ziel D20, nur der Doppelring leuchtet, die grosse Taste ist das Doppel', (await text('#hu-ziel .hu-ziel-zahl')).trim() === 'D20' &&
    (await page.locator('#hu-scheibe .hu-seg.ziel.nur-double').count()) === 1 && (await page.locator('#hu-pad [data-num="20"][data-mult="1"]').count()) === 0 && (await page.locator('#hu-pad .hu-key.gross[data-mult="2"]').count()) === 1);
  await page.waitForTimeout(350);
  check('auf der Scheibe leuchtet wirklich nur der Doppelring (berechnete Farbe)', await page.evaluate(() => {
    const seg = document.querySelector('#hu-scheibe .hu-seg.ziel');
    const f = (sel) => getComputedStyle(seg.querySelector(sel)).fill;
    return f('path.double') === 'rgb(169, 228, 255)' && f('path.triple') !== 'rgb(169, 228, 255)' && f('path.single.aussen') !== 'rgb(47, 134, 176)' && f('path.single.aussen') !== 'rgb(169, 228, 255)';
  }));
  await page.evaluate(() => window.__dart.spielDart(1, 20)); s = await hst();
  check('ein Single zaehlt fuer Stufe Doppel nicht', (await huFelder())[0] === 20 && s.treffer[hA] === 0);
  await huDart(20, 2); s = await hst();
  check('das Doppel bringt 1 Feld (kein Boost bei Handicap)', (await huFelder())[0] === 1);
  /* Solo: einmal rund um die Scheibe, Darts zaehlen, Bestwert. */
  await page.evaluate(() => { window.__dart.state().settings.hunterVariante = 0; });
  await huStart(1);
  s = await hst();
  check('Solo: Start auf 20, Feld 1 von 20, noch 20 Felder, Bestwert im Kopf', s.werfer === hA && (await text('#hu-liste')).includes('Feld 1 von 20') && (await text('#hu-ziel')).includes('noch 20 Felder') && (await text('#hu-box')).includes('Bestwert'));
  for (let i = 0; i < 20; i++) { const ziel = (await huFelder())[0]; await huDart(ziel, 1); }
  s = await hst();
  check('nach 20 Treffern ist die Runde durch: 20 Darts, Spiel zu Ende', !!s.fertig && s.fertig.darts === 20 && (await page.evaluate(() => window.__dart.game().done)));
  check('der erste Durchlauf ist der Bestwert', (await page.evaluate((id) => window.__dart.hunterBest(id, 'normal'), hA)) === 20 && (await page.evaluate(() => !!window.__dart.game().bestNeu)));
  await page.locator('#overlay-card [data-action="open-summary"]').click();
  check('Solo-Zusammenfassung nennt die Darts', (await text('#summary-box')).includes('20 Darts'));
  await page.locator('#summary-actions [data-action="finish-game"]').click();
  await huStart(1);
  await huDart(0, 1); await huDart(0, 1);
  for (let i = 0; i < 20; i++) { const ziel = (await huFelder())[0]; await huDart(ziel, 1); }
  check('22 Darts sind kein neuer Bestwert, 20 bleibt', (await page.evaluate((id) => window.__dart.hunterBest(id, 'normal'), hA)) === 20 && !(await page.evaluate(() => !!window.__dart.game().bestNeu)));
  await page.locator('#overlay-card [data-action="undo-game"]').click();
  await page.evaluate(() => { const g = window.__dart.game(); g.bestNeu = 19; window.__dart.save(); });
  await page.locator('#screen-hunter [data-action="undo-game"]').click();
  check('Undo nimmt einen gemerkten Bestwert mit zurueck', !(await page.evaluate(() => !!window.__dart.game().bestNeu)));
  { const ziel = (await huFelder())[0]; await huDart(ziel, 1); await huDart(ziel === 5 ? 20 : (await huFelder())[0], 1); }
  await page.locator('#overlay-card [data-action="open-summary"]').click();
  await page.locator('#summary-actions [data-action="finish-game"]').click();
  const huCar = await carr();
  check('Karriere: Siege, Faenge und Solo-Bestwert', huCar[hA].huWins === 1 && huCar[hA].huFaenge === 2 && huCar[hA].huBest.normal === 20, JSON.stringify([huCar[hA].huWins, huCar[hA].huFaenge, huCar[hA].huBest]));
  await rangAuf();
  await page.locator('[data-action="board-mode"][data-value="hunter"]').click();
  check('die Rangliste hat eine Hunter-Auswertung mit Solo-Bestwert', (await text('#stats-rang')).includes('20 Darts'));
  /* Mehr als sechs: Hinweis. */
  await page.evaluate((ids) => { const S = window.__dart.state(); S.profiles.push({ id: 'hu_x', name: 'Extra', avatar: null, hue: 5, created: Date.now(), gast: true, dauer: true }); S.lineup = ids.concat(['hu_x']); window.__dart.save(); window.__dart.setScreen('setup'); }, huIds);
  await page.locator('[data-action="start-game"]').click();
  check('mit sieben Spielern erklaert ein Hinweis: hoechstens sechs', (await text('#overlay-card')).includes('höchstens sechs'));
  await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
  await page.evaluate((ids) => {
    const S = window.__dart.state(); const weg = ids.slice(2).concat(['hu_x']);
    S.profiles = S.profiles.filter((p) => !weg.includes(p.id)); S.lineup = ids.slice(0, 2); S.game = null;
    S.history = S.history.filter((h) => h.kind !== 'hunter'); window.__dart.save(); window.__dart.setScreen('setup');
  }, huIds);
  await page.setViewportSize(vpHu);
}

});

await gruppe('Kaiwen: ein laufendes Spiel geht beim Start eines anderen nicht verloren', async () => {
{
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; D.ui().overlay = null; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); D.save(); D.setScreen('setup'); });
  await page.locator('[data-action="set-mode"][data-value="kaiwen"]').click();
  await page.locator('[data-action="start-game"]').click(); await page.waitForTimeout(150);
  for (const c of '60') await page.locator(`#kw-pad-total .kw-keys button[data-key="${c}"]`).click();
  await page.locator('#kw-pad-total .kw-keys button[data-key="ok"]').click();
  const kwId = await page.evaluate(() => window.__dart.game().id);
  await page.locator('.kw-pad-kopf [data-action="game-menu"]').click();
  await page.locator('#kw-menu-overlay [data-action="leave-game"]').click();
  check('Spiel verlassen laesst das Kaiwen-Spiel offen (Setup)', (await page.evaluate(() => window.__dart.state().screen)) === 'setup' && (await page.evaluate(() => !!window.__dart.game())));
  await page.locator('[data-action="set-mode"][data-value="hunter"]').click();
  await page.locator('[data-action="start-game"]').click(); await page.waitForTimeout(150);
  check('ein anderes Spiel starten sichert das Kaiwen-Spiel samt Aufnahme ins Archiv', await page.evaluate((id) => { const h = window.__dart.state().history.find((x) => x.id === id); return !!h && h.kind === 'kaiwen' && Array.isArray(h.versuche) && h.versuche[0].visits.length === 1 && h.versuche[0].visits[0].s === 60; }, kwId));
  await page.evaluate((id) => { const D = window.__dart, S = D.state(); S.game = null; S.history = S.history.filter((x) => x.id !== id); D.save(); D.setScreen('setup'); }, kwId);
}

});

await gruppe('Oeffentliche Webseite (webseite.html): Spieltag, Termine, Ergebnisse, Tabelle, Anmelden', async () => {
{
  const wp = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const wfehler = [];
  wp.on('pageerror', (e) => wfehler.push(String(e)));
  const wurzel = BASE.replace(/\/[^/]*$/, '');
  await wp.goto(wurzel + '/webseite.html');
  await wp.waitForSelector('#termine-liste .termin');
  const wtext = async (sel) => (await wp.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  check('die Kopfzeile zeigt Marke und Anmelden', (await wtext('.marke-name')).toLowerCase().includes('blink') && (await wtext('#nav-anmelden')) === 'Anmelden');
  check('oben steht der naechste Spieltag mit Datum, Gegner und Lokal', await wp.evaluate(() => {
    const t = document.querySelector('#naechster').textContent;
    const D = window.LIGA_DATEN; const h = new Date(); const heute = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0');
    const n = D.liga.termine.filter((x) => x.tag && x.tag >= heute && !(D.spieltage[x.id] || []).some((g) => g.gast && (g.heim === 'Blink 180' || g.gast === 'Blink 180')))[0];
    return !n || (t.includes(n.ort) && t.includes(n.heim === 'Blink 180' ? n.gast : n.heim) && t.includes(n.tag.slice(8, 10) + '.' + n.tag.slice(5, 7) + '.'));
  }));
  check('der Countdown hat vier Felder mit Zahlen', (await wp.locator('#cd .cd-zahl').count()) === 4 &&
    (await wp.locator('#cd .cd-zahl').allInnerTexts()).every((z) => /^\d+$/.test(z.trim())));
  check('alle 18 Ligatermine stehen in der Liste, genau einer ist der naechste',
    (await wp.locator('#termine-liste .termin').count()) === 18 && (await wp.locator('#termine-liste .termin.naechster').count()) === 1);
  check('der gespielte 1. Spieltag traegt sein Ergebnis', (await wtext('#termine-liste .termin[data-termin="st01"] .rechts')) === '7 : 9');
  check('spielfreie Spieltage stehen als solche da', (await wp.locator('#termine-liste .termin:not([data-termin])').count()) === 2 &&
    (await wtext('#termine-liste .termin:not([data-termin])')).includes('Spielfrei'));
  const juengstes = await wp.evaluate(() => {
    const D = window.LIGA_DATEN; const alle = [];
    Object.keys(D.spieltage).forEach((id) => D.spieltage[id].forEach((g) => { if (g.gast && g.einzel && !g.verschoben) alle.push(g); }));
    alle.sort((a, b) => (a.tag < b.tag ? 1 : a.tag > b.tag ? -1 : 0));
    return alle[0];
  });
  check('die Ergebnisse zeigen die gespielten Spiele der Liga, das juengste zuerst', (await wp.locator('#ergebnisse-liste .ergebnis').count()) >= 3 &&
    (await wtext('#ergebnisse-liste .ergebnis >> nth=0')).includes(juengstes.heim) && (await wtext('#ergebnisse-liste .ergebnis >> nth=0')).includes(juengstes.einzel.replace(':', ' : ')),
    (await wtext('#ergebnisse-liste .ergebnis >> nth=0')) + ' | erwartet ' + juengstes.heim + ' ' + juengstes.einzel);
  check('unser 9:7 bei den Voodoo Darters (3. Spieltag) steht in den Ergebnissen', (await wtext('#ergebnisse-liste')).includes('Voodoo Darters') && (await wtext('#ergebnisse-liste')).includes('7 : 9'));
  check('die Tabelle hat neun Teams und hebt Blink 180 hervor', (await wp.locator('#tabelle-zeilen .tz').count()) === 9 &&
    (await wtext('#tabelle-zeilen .tz.wir')).includes('Blink 180'));
  check('kein Live-Block ohne laufendes Spiel', !(await wp.locator('#live').isVisible()));
  await wp.locator('[data-action="livescoring"]').click();
  check('Livescoring ohne Spiel erklaert sich', (await wtext('.toast')).includes('Spieltag'));
  /* Anmelden und Registrieren */
  await wp.locator('#nav-anmelden').click();
  check('Anmelden oeffnet den Mitglieder-Dialog mit E-Mail und Passwort', await wp.locator('#login').isVisible() &&
    await wp.locator('#form-login input[name="email"]').isVisible() && !(await wp.locator('#form-register').isVisible()));
  await wp.locator('.login-tabs [data-tab="register"]').click();
  check('der Reiter "Mit Code registrieren" zeigt Code, Vor- und Nachnamen', await wp.locator('#form-register input[name="code"]').isVisible() &&
    await wp.locator('#form-register input[name="nach"]').isVisible() && !(await wp.locator('#form-login').isVisible()));
  await wp.keyboard.press('Escape');
  check('Escape schliesst den Dialog', !(await wp.locator('#login').isVisible()));
  await wp.goto(wurzel + '/webseite.html?einladung=e_abcdefgh12345');
  await wp.waitForSelector('#termine-liste .termin');
  check('ein Einladungs-Link oeffnet das Registrieren mit eingetragenem Code', await wp.locator('#form-register').isVisible() &&
    (await wp.locator('#form-register input[name="code"]').inputValue()) === 'e_abcdefgh12345' && !wp.url().includes('einladung='));
  /* Spieltag laeuft: der Live-Stand ersetzt den Countdown. */
  const H = ['u_h1', 'u_h2'], G = ['u_g1', 'u_g2'];
  const namen = { u_h1: 'Markus Schäfer', u_h2: 'Kevin Wolf', u_g1: 'Julius', u_g2: 'Sepp' };
  const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false, c: false }, extra || {});
  const turnier = {
    status: 'offen', start: 501, bestOf: 3,
    liga: { terminId: 'st02', nr: 2, gegner: 'Dart Artists Germering II', heim: false, ort: 'Cobblers Irish Pub', tag: '2026-10-23', uebung: false },
    namen,
    matches: [{ id: 'm0', round: 1, p: [H[0], G[0]], posPaar: [0, 0], scheibe: 'S1' }, { id: 'm1', round: 1, p: [H[1], G[1]], posPaar: [1, 1], scheibe: 'S2' }],
    ergebnisse: { m0: { id: 'm0', p: [H[0], G[0]], winner: G[0], done: true, legs: [
      { starter: H[0], winner: G[0], visits: [v(H[0], 60), v(G[0], 180), v(H[0], 100), v(G[0], 140), v(H[0], 45), v(G[0], 121, { c: true })] },
      { starter: G[0], winner: G[0], visits: [v(G[0], 140), v(H[0], 60), v(G[0], 180), v(H[0], 100), v(G[0], 100), v(H[0], 41), v(G[0], 81, { c: true })] }
    ] } },
    live: [{ matchId: 'm1', stand: { p: [H[1], G[1]], starter: H[1], start: 501, legs: [{ starter: H[1], visits: [v(H[1], 100), v(G[1], 60)], winner: null }], darts: [] }, alter: 1000 }],
    stand: Date.now()
  };
  apiMock['/api/oeffentlich/liga'] = { tabelle: null, stand: null, live: { zuschauer: 'abcdefgh1234', status: 'offen', nr: 2, gegner: 'Dart Artists Germering II', heim: false, ort: 'Cobblers Irish Pub', tag: '2026-10-23' } };
  apiMock['/api/zuschauer/abcdefgh1234'] = { turnier };
  await wp.goto(wurzel + '/webseite.html');
  await wp.waitForSelector('#live:not(.hidden) .board');
  check('am Spieltag steht der Live-Block statt des Countdowns', !(await wp.locator('#naechster').isVisible()) &&
    (await wtext('#live .live-marke')).toLowerCase().includes('live') && (await wtext('#live .live-wo')).toLowerCase().includes('2. spieltag'));
  check('der Stand zaehlt die gewonnenen Einzel, Blink 180 vorn', (await wtext('#live .punkte')) === '0 : 1' && (await wtext('#live .team.wir')).toLowerCase().includes('blink 180') &&
    (await wtext('#live .live-zahl')).includes('1 von 2'));
  check('das laufende Board zeigt Rest, Average und wer dran ist', (await wp.locator('#live .board').count()) === 1 &&
    (await wtext('#live .board .bs:nth-child(2) .rest')) === '401' && (await wtext('#live .board .bs:nth-child(3) .rest')) === '441' &&
    (await wp.locator('#live .board .bs.dran .name').innerText()).includes('Kevin Wolf') && (await wtext('#live .board-kopf')).toLowerCase().includes('board 2'));
  check('ohne offene Einzel kein "Als Naechstes"', !(await wtext('#live')).includes('Als Nächstes'));
  check('Ergebnisse heute und Highlights stehen', (await wtext('#live .he')).includes('H1 Markus Schäfer') && (await wtext('#live .he .erg')) === '0:2' &&
    (await wtext('#live .hl')).includes('180er') && (await wtext('#live .lk:last-child')).includes('121 Julius'));
  check('der naechste Termin traegt das Live-Schild', (await wtext('#termine-liste .termin.naechster.live .rechts')).toLowerCase().includes('live'));
  turnier.matches.push({ id: 'm2', round: 1, p: [H[0], G[1]], posPaar: [2, 2], scheibe: 'S1' });
  await wp.goto(wurzel + '/webseite.html');
  await wp.waitForSelector('#live:not(.hidden) .he.kommt');
  check('kommende Einzel stehen mit Board unter "Als Naechstes"', (await wtext('#live .he.kommt')).includes('H3 Markus Schäfer') && (await wtext('#live .he.kommt .erg')) === 'Board 1');
  turnier.matches.pop();
  turnier.status = 'beendet'; turnier.live = [];
  apiMock['/api/oeffentlich/liga'].live.status = 'beendet';
  await wp.goto(wurzel + '/webseite.html');
  await wp.waitForSelector('#live.vorbei');
  check('nach dem Spiel bleibt der Endstand stehen', (await wtext('#live .live-marke')).toLowerCase().includes('endstand') && (await wtext('#live .live-leer')).includes('beendet'));
  delete apiMock['/api/oeffentlich/liga']; delete apiMock['/api/zuschauer/abcdefgh1234'];
  check('die Webseite laeuft ohne JS-Fehler', wfehler.length === 0, wfehler.join(' | '));
  await wp.close();
}

/* ---------- Audit 08.11.2026 (Pakete L18, L21-L23, D1, D11) ---------- */

});

await gruppe('Audit 11/2026: Dialoge sind Dialoge - Semantik, Fokus, inert, Esc (D1, D11)', async () => {
{
  await page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.ui().menu = false; D.setScreen('setup'); });
  await page.locator('#screen-setup [data-action="new-profile"]').click();
  check('#overlay traegt role=dialog, aria-modal und zeigt per aria-labelledby auf seine Ueberschrift', await page.evaluate(() => {
    const ov = document.getElementById('overlay'), l = ov.getAttribute('aria-labelledby');
    return ov.getAttribute('role') === 'dialog' && ov.getAttribute('aria-modal') === 'true' && !!l &&
      !!document.getElementById(l) && document.getElementById('overlay-card').contains(document.getElementById(l));
  }));
  check('der Fokus liegt nach dem Oeffnen im Dialog, im ersten Eingabefeld', await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && document.getElementById('overlay-card').contains(a) && a.tagName === 'INPUT';
  }), await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
  check('die Bildschirme und die Navigation dahinter sind inert, der Dialog nicht', await page.evaluate(() =>
    document.getElementById('screen-setup').hasAttribute('inert') && document.getElementById('nav').hasAttribute('inert') &&
    !document.getElementById('overlay').hasAttribute('inert')));
  await page.keyboard.press('Escape');
  check('Escape im leeren Feld schliesst den Dialog sofort (nicht erst beim zweiten Mal)', !(await visible('#overlay-card')));
  check('danach ist nichts mehr inert', await page.evaluate(() =>
    !document.getElementById('screen-setup').hasAttribute('inert') && !document.getElementById('nav').hasAttribute('inert')));
  check('der Fokus ist zurueck auf dem Knopf, der den Dialog geoeffnet hat', await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && a.getAttribute('data-action') === 'new-profile';
  }), await page.evaluate(() => document.activeElement ? document.activeElement.outerHTML.slice(0, 80) : '-'));
  /* Dialog mit Text im Feld: Escape verlaesst nur das Feld (wie bisher). */
  await page.locator('#screen-setup [data-action="new-profile"]').click();
  await page.focus('#overlay-card [data-role="profile-name"]');
  await page.keyboard.type('Ab');
  await page.keyboard.press('Escape');
  check('mit Text im Feld verlaesst Escape nur das Feld', await visible('#overlay-card'));
  await page.keyboard.press('Escape');
  check('das zweite Escape schliesst', !(await visible('#overlay-card')));
}

});

await gruppe('Audit 11/2026: alle Highlights je Leg, Man of the Day bei Gleichstand (L18, L23)', async () => {
{
  const r = await page.evaluate(() => {
    const D = window.__dart;
    const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false, c: false }, extra || {});
    const A = 'hlA', B = 'hlB';
    const leg = (winner, visits) => ({ starter: A, winner, visits });
    const m = { id: 'hlm', p: [A, B], done: true, winner: A, legs: [
      /* A: 9-Darter mit 141 */
      leg(A, [v(A, 180), v(B, 60), v(A, 180), v(B, 60), v(A, 141, { c: true })]),
      /* A: 11-Darter mit 101 (letzte Aufnahme 2 Darts) */
      leg(A, [v(A, 100), v(B, 60), v(A, 100), v(B, 60), v(A, 100), v(B, 60), v(A, 101, { c: true, d: 2 })]),
      /* B: 12 Darts, Finish 41 (kein High-Finish), zwei 180er */
      leg(B, [v(A, 60), v(B, 180), v(A, 60), v(B, 180), v(A, 60), v(B, 100), v(A, 60), v(B, 41, { c: true })])
    ] };
    const hl = D.legHighlights([m], 501, [A, B]);
    const st = (id, name, won, lw, ll, darts, avg) => ({ id, name, matches: 4, won, legsWon: lw, legsLost: ll, darts, avg });
    const gleich = D.manOfTheDay(['a', 'b', 'c'], { a: st('a', 'Anna', 3, 6, 2, 90, 61.2), b: st('b', 'Bernd', 3, 6, 2, 90, 61.2), c: st('c', 'Carl', 2, 5, 4, 90, 70) });
    const legDiff = D.manOfTheDay(['a', 'b'], { a: st('a', 'Anna', 3, 6, 3, 90, 61.2), b: st('b', 'Bernd', 3, 6, 2, 90, 55) });
    const nurErgebnis = D.manOfTheDay(['a', 'b'], { a: st('a', 'Anna', 3, 6, 2, 90, 61.2), b: st('b', 'Bernd', 3, 6, 2, 0, 0) });
    const lang = D.mitteilungsZeilen(['<b>High-Finishes:</b> ' + Array.from({ length: 20 }, (_, i) => (100 + i) + ' Spielername Lang').join(' · ')]);
    return {
      a: hl[A], b: hl[B],
      gleich: { namen: gleich.namen, text: D.manOfTheDayText(gleich) },
      legDiff: { id: legDiff.id, geteilt: legDiff.geteilt.length, text: D.manOfTheDayText(legDiff) },
      nurErgebnis: { geteilt: nurErgebnis.geteilt.length },
      lang
    };
  });
  check('je Spieler stehen ALLE Finishes ab 100, absteigend', JSON.stringify(r.a.finishes) === '[141,101]' && r.b.finishes.length === 0, JSON.stringify(r.a));
  check('je Spieler stehen ALLE Shortlegs bis 21 Darts, aufsteigend', JSON.stringify(r.a.shortlegs) === '[9,11]' && JSON.stringify(r.b.shortlegs) === '[12]', JSON.stringify(r.a) + JSON.stringify(r.b));
  check('180er werden je Spieler gezaehlt', r.a.s180 === 2 && r.b.s180 === 2);
  check('Man of the Day bei exaktem Gleichstand: geteilt, beide Namen, "je"', r.gleich.namen.join('&') === 'Anna&Bernd' && r.gleich.text === 'geteilt: Anna & Bernd (je 3 Siege)', r.gleich.text);
  check('gleich viele Siege: die Leg-Differenz entscheidet vor dem Average', r.legDiff.id === 'b' && r.legDiff.geteilt === 0 && r.legDiff.text === 'Bernd (3 Siege)', JSON.stringify(r.legDiff));
  check('ein Nur-Ergebnis-Spieler (Average 0) verliert den Titel nicht still an den Average', r.nurErgebnis.geteilt === 1);
  check('Mitteilungszeilen brechen vor 160 Zeichen um und tragen die Rubrik weiter', r.lang.length > 1 && r.lang.every((z) => z.length <= 160) &&
    r.lang[0].startsWith('High-Finishes: ') && r.lang[1].startsWith('High-Finishes (weiter): '), JSON.stringify(r.lang.map((z) => z.length)));
}

});

await gruppe('Audit 11/2026: Spielbericht und Bogen nennen beide Shortlegs eines Spielers (L18)', async () => {
{
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const wir = D.activeProfiles().slice(0, 4).map((p) => p.id);
    const sie = ['hlg1', 'hlg2', 'hlg3', 'hlg4'];
    sie.forEach((id, i) => { if (!S.profiles.some((p) => p.id === id)) S.profiles.push({ id, name: 'Gegner ' + (i + 1), voll: 'Gegner Nummer' + (i + 1), avatar: null, hue: 100, created: Date.now(), gast: true, dauer: true }); });
    const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false, c: false }, extra || {});
    const A = wir[0], B = sie[0];
    const leg = (winner, visits) => ({ starter: A, winner, visits });
    S.game = null;
    S.tour = { start: 501, bestOf: 3, players: wir.concat(sie), liga: {
      terminId: 'uebung', nr: 0, gegner: 'Testgegner', heim: true, uebung: true, wir, sie,
      heimSpieler: wir.slice(), gastSpieler: sie.slice(), posH: wir.slice(), posG: sie.slice(),
      ort: 'Bar Sehnsucht', tag: '', finish: true, zeitVon: Date.now(), zeitBis: null } };
    S.matches = [{ id: 'hlm1', round: 1, p: [A, B], starter: A, posPaar: [0, 0], scheibe: 'S1', done: true, winner: A, at: Date.now(), legs: [
      leg(A, [v(A, 180), v(B, 60), v(A, 180), v(B, 60), v(A, 141, { c: true })]),
      leg(A, [v(A, 100), v(B, 60), v(A, 100), v(B, 60), v(A, 100), v(B, 60), v(A, 101, { c: true, d: 2 })])
    ] }];
    S.current = null; D.ui().overlay = null; D.ui().bericht = null;
    D.setScreen('tournament');
  });
  const karte = await page.evaluate(() => document.querySelector('#ligaspiel .la-hl').innerText.replace(/\s+/g, ' '));
  check('die Highlights der Uebersicht nennen beide Shortlegs und beide Finishes', karte.includes('9 D') && karte.includes('11 D') &&
    karte.includes('141') && karte.includes('101'), karte);
  await page.evaluate(() => { const D = window.__dart; D.berichtNeu(); D.setScreen('bericht'); });
  const blatt = await page.evaluate(() => {
    const t = document.getElementById('bericht-blatt').textContent;
    return { darter: (t.match(/-Darter/g) || []).length, f141: t.includes('141 Finish'), f101: t.includes('101 Finish'),
      zeilen: document.querySelectorAll('.b-hl tr').length };
  });
  check('der Bogen fuehrt jedes Shortleg in einer eigenen Zeile', blatt.darter === 2 && blatt.f141 && blatt.f101, JSON.stringify(blatt));
  check('der Bogen hat weiter mindestens sieben Highlight-Zeilen je Seite', blatt.zeilen >= 14, String(blatt.zeilen));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.matches = []; S.tour = null; S.current = null; D.ui().bericht = null; D.setScreen('setup'); });
}

});

/* Ligaspiel-Ablauf (Redesign Nov. 2026): Start an der anderen Scheibe mit
   Rueckfrage, hell und dunkel ohne Ueberlauf auf Handy, iPad hoch und quer. */
await gruppe('Ligaspiel-Ablauf: Scheiben-Rueckfrage, hell/dunkel ohne Ueberlauf', async () => {
{
  const bauen = async (screen) => page.evaluate((scr) => {
    const D = window.__dart, S = D.state();
    const wir = D.activeProfiles().slice(0, 4).map((p) => p.id);
    const sie = ['abg1', 'abg2', 'abg3', 'abg4'];
    sie.forEach((id, i) => { if (!S.profiles.some((p) => p.id === id)) S.profiles.push({ id, name: 'Ablauf ' + (i + 1), voll: 'Ablauf Gegnerin' + (i + 1), avatar: null, hue: 30, created: Date.now(), gast: true, dauer: true }); });
    const EIN = [[0, 0], [1, 1], [2, 2], [3, 3], [0, 1], [1, 0], [2, 3], [3, 2], [2, 0], [3, 1], [1, 2], [0, 3], [3, 0], [2, 1], [0, 2], [1, 3]];
    const SB = ['S1', 'S2', 'S1', 'S2', 'S1', 'S2', 'S1', 'S2', 'S2', 'S1', 'S1', 'S2', 'S1', 'S2', 'S2', 'S1'];
    const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false }, extra || {});
    S.game = null;
    if (!('__dsOrig' in window)) window.__dsOrig = window.DartSync || null;
    /* Kein Server: das geteilte Spiel nur vortaeuschen, alles andere bleibt
       (im Einzeldatei-Buendel gibt es DartSync gar nicht). */
    if (window.__dsOrig) window.DartSync = Object.assign({}, window.__dsOrig, { turnier: Object.assign({}, window.__dsOrig.turnier || {}, { takt() {}, abgleich() { return Promise.resolve(); }, beanspruchen() { return Promise.reject({}); },
      ergebnis() { return Promise.resolve(); }, ende() { return Promise.resolve(); }, planAendern() { return Promise.resolve({}); }, herzschlag() {} }) });
    S.tour = { start: 501, bestOf: 3, players: wir.concat(sie), geteilt: true, sid: 'abl1', meineScheibe: 'S2', liga: {
      terminId: 'st09', nr: 9, gegner: 'TSV Oberpframmern', heim: true, wir, sie, heimSpieler: wir.slice(), gastSpieler: sie.slice(),
      posH: wir.slice(), posG: sie.slice(), ort: 'Bar Sehnsucht', tag: '2027-01-12', finish: false, zeitVon: Date.now(), zeitBis: null } };
    S.matches = EIN.map((pp, i) => ({ id: 'abm' + i, round: Math.floor(i / 4) + 1, p: [wir[pp[0]], sie[pp[1]]], starter: null, posPaar: pp.slice(), scheibe: SB[i], legs: [], done: false, winner: null, at: null }));
    const fertig = scr === 'tournament' ? [0, 1, 2] : S.matches.map((m, i) => i);
    fertig.forEach((i) => { const m = S.matches[i]; const A = m.p[0], B = m.p[1];
      m.legs = [{ starter: A, winner: A, visits: [v(A, 180), v(B, 60), v(A, 140), v(B, 60), v(A, 141, { c: true })] }, { starter: B, winner: A, visits: [v(B, 60), v(A, 100), v(B, 60), v(A, 140), v(B, 60), v(A, 121), v(B, 60), v(A, 140, { c: true })] }];
      m.done = true; m.winner = A; m.at = Date.now(); m.starter = A; });
    S.current = null; D.ui().overlay = null; D.ui().bericht = null; D.ui().laScheibe = null;
    D.berichtNeu(); D.setScreen(scr);
  }, screen);
  await bauen('tournament');
  /* Entwurf "Ligaspiel 11" (Julius 28.11. abends): oben Stand und Highlights,
     darunter Scheibe 1 links, Scheibe 2 rechts, die eigene als "dieses iPad". */
  check('Uebersicht nach Entwurf: oben Stand und Highlights, darunter Scheibe 1 und 2, hier S2 als „dieses iPad“, unten die Wechsel', await page.evaluate(() => {
    const o = document.querySelector('#ligaspiel .la-oben'), sp = [...document.querySelectorAll('#ligaspiel .la-scheiben .la-scheibe')];
    return !!o.querySelector('.la-stand') && !!o.querySelector('.la-hl') && sp.length === 2 &&
      /SCHEIBE 1/.test(sp[0].querySelector('.la-scheibe-kopf').textContent) && !/dieses iPad/.test(sp[0].querySelector('.la-scheibe-kopf').textContent) &&
      /SCHEIBE 2/.test(sp[1].querySelector('.la-scheibe-kopf').textContent) && /dieses iPad/.test(sp[1].querySelector('.la-scheibe-kopf').textContent) &&
      !!document.querySelector('#ligaspiel .la-unten #la-fuss') && !document.querySelector('#ligaspiel .la-reiter-knopf');
  }));
  check('GAME ON der anderen Scheibe ist blass', await page.evaluate(() => [...document.querySelectorAll('#ligaspiel .la-gameon')].every((b) => b.classList.contains('fremd') === (b.getAttribute('data-action') === 'la-andere-scheibe'))));
  check('ohne Live-Link steht oben kein LIVE', (await page.locator('#ligaspiel .la-live').count()) === 0);
  check('vorn steht, wer zuerst bullt: Einzel 2 (Gast bullt zuerst) zeigt den Gast links', await page.evaluate(() => {
    const z = document.querySelector('#ligaspiel .la-einzel[data-id="abm1"] .la-namen .la-spieler .la-pos');
    return z && /^G/.test(z.textContent);
  }));
  const fremd = page.locator('#ligaspiel [data-action="la-andere-scheibe"]').first();
  const fremdId = await fremd.getAttribute('data-id');
  check('ein Einzel der anderen Scheibe fragt erst nach', (await page.evaluate((id) => window.__dart.state().matches.find((m) => m.id === id).scheibe, fremdId)) === 'S1' &&
    (await page.locator('#ligaspiel .la-scheibe:nth-child(2) [data-action="la-andere-scheibe"]').count()) === 0);
  await fremd.click();
  const frage = (await textKlein('#overlay-card'));
  check('Rueckfrage: geplant fuer Scheibe 1, an Scheibe 2 starten?', frage.includes('geplant für scheibe 1') && frage.includes('an scheibe 2 starten') && frage.includes('bleibt es beim bogen'), frage);
  await page.locator('#overlay-card [data-action="ov-cancel"]').click();
  check('Abbrechen startet nichts', await page.evaluate(() => !window.__dart.state().current && !window.__dart.ui().overlay));
  await fremd.click();
  await page.locator('#overlay-card [data-action="open-match"]').click();
  await page.waitForTimeout(300);
  check('HIER STARTEN oeffnet das Einzel hier, der Bogen behaelt seine Scheibe', await page.evaluate((id) => {
    const S = window.__dart.state(), m = S.matches.find((x) => x.id === id);
    return S.current === id && (S.screen === 'bulloff' || S.screen === 'game') && m.scheibe === 'S1';
  }, fremdId));
  /* hell und dunkel, Handy, iPad hoch und quer: nichts ragt heraus, und hell gilt nur hier. */
  const ueberlauf = [], vpVorher = page.viewportSize();
  for (const vp of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize(vp);
    for (const hell of [0, 1]) {
      for (const scr of ['tournament', 'winner', 'bericht']) {
        await bauen(scr);
        const r = await page.evaluate((h) => {
          const D = window.__dart; D.state().settings.hell = h; D.render();
          const de = document.documentElement;
          return { breit: de.scrollWidth > de.clientWidth + 1, hell: de.getAttribute('data-hell'), bereich: de.classList.contains('t-bereich') };
        }, hell);
        if (r.breit || r.hell !== String(hell) || !r.bereich) ueberlauf.push(vp.width + '/' + scr + '/hell' + hell + ':' + JSON.stringify(r));
      }
      await page.evaluate((h) => { const D = window.__dart; D.ui().overlay = { type: 'confirm-reset' }; D.state().settings.hell = h; D.setScreen('tournament'); }, hell);
      const dlg = await page.evaluate(() => { const c = document.getElementById('overlay-card').getBoundingClientRect(); return c.right <= window.innerWidth + 1 && c.left >= -1 && document.getElementById('overlay').classList.contains('la'); });
      if (!dlg) ueberlauf.push(vp.width + '/beenden/hell' + hell);
      await page.evaluate(() => { window.__dart.ui().overlay = null; });
    }
  }
  check('Uebersicht, Spielende, Bericht und Dialog: hell und dunkel ohne Ueberlauf auf 390, 820x1180 und 1180x820', ueberlauf.length === 0, ueberlauf.join(' | '));
  await page.setViewportSize(vpVorher);
  check('Spiel starten folgt hell (Entwurf "Spiel"), seit 30.11. auch die Statistik', await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    if ('__dsOrig' in window) { if (window.__dsOrig) window.DartSync = window.__dsOrig; delete window.__dsOrig; }
    S.matches = []; S.tour = null; S.current = null; S.settings.hell = 1; D.ui().overlay = null; D.setScreen('setup');
    const start = document.documentElement.getAttribute('data-hell') === '1' && document.documentElement.classList.contains('t-bereich');
    D.setScreen('stats');
    const stats = document.documentElement.getAttribute('data-hell') === '1' && document.documentElement.classList.contains('t-bereich');
    D.setScreen('setup');
    return start && stats;
  }));
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.settings.hell = 0; S.profiles = S.profiles.filter((p) => !/^abg/.test(p.id)); D.ui().overlay = null; D.ui().bericht = null;
    if ('__dsOrig' in window) { if (window.__dsOrig) window.DartSync = window.__dsOrig; delete window.__dsOrig; }
    D.setScreen('setup');
  });
}

});

/* Rueckmeldung Julius 28.11. abends (DRT-105): Wechselregel je Position,
   Ruecktausch bleibt stehen, Abbruch mitten im Einzel als w.o. mit den
   geworfenen Legs, Auswertung im Liga-Bereich, Spielplan-Kopf fest. */
await gruppe('Ligaspiel 28.11.: Wechselpaare, Abbruch w.o., Auswertung im Liga-Bereich', async () => {
{
  const vpVorher = page.viewportSize();
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const wir = D.activeProfiles().slice(0, 4).map((p) => p.id);
    const sie = ['wpg1', 'wpg2', 'wpg3', 'wpg4', 'wpg5', 'wpg6'];
    sie.forEach((id, i) => { if (!S.profiles.some((p) => p.id === id)) S.profiles.push({ id, name: 'Paar ' + (i + 1), voll: 'Paar Gegner' + (i + 1), avatar: null, hue: 30, created: Date.now(), gast: true, dauer: true }); });
    const EIN = [[0, 0], [1, 1], [2, 2], [3, 3], [0, 1], [1, 0], [2, 3], [3, 2], [2, 0], [3, 1], [1, 2], [0, 3], [3, 0], [2, 1], [0, 2], [1, 3]];
    const SB = ['S1', 'S2', 'S1', 'S2', 'S1', 'S2', 'S1', 'S2', 'S2', 'S1', 'S1', 'S2', 'S1', 'S2', 'S2', 'S1'];
    S.game = null;
    S.tour = { start: 501, bestOf: 3, players: wir.concat(sie.slice(0, 4)), liga: {
      terminId: 'st09', nr: 9, gegner: 'TSV Oberpframmern', heim: true, wir, sie: sie.slice(0, 4), heimSpieler: wir.slice(), gastSpieler: sie.slice(0, 4),
      posH: wir.slice(), posG: sie.slice(0, 4), ort: 'Bar Sehnsucht', tag: '2027-01-12', finish: false, zeitVon: Date.now(), zeitBis: null } };
    S.matches = EIN.map((pp, i) => ({ id: 'wpm' + i, round: Math.floor(i / 4) + 1, p: [wir[pp[0]], sie[pp[1]]], starter: null, posPaar: pp.slice(), scheibe: SB[i], legs: [], done: false, winner: null, at: null }));
    const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false }, extra || {});
    [0, 1, 2, 3].forEach((i) => { const m = S.matches[i], A = m.p[0], B = m.p[1];
      m.legs = [{ starter: A, winner: A, visits: [v(A, 180), v(B, 60), v(A, 180), v(B, 60), v(A, 141, { c: true })] }, { starter: B, winner: A, visits: [v(B, 60), v(A, 180), v(B, 60), v(A, 180), v(B, 60), v(A, 141, { c: true })] }];
      m.done = true; m.winner = A; m.at = Date.now(); m.starter = A; });
    S.current = null; D.ui().overlay = null; D.setScreen('tournament');
  });
  const wechsel = (seite, pos, id) => page.evaluate(([s, p, i]) => { const D = window.__dart; D.ui().overlay = null;
    D.action('la-ruecktausch', { getAttribute: (n) => n === 'data-seite' ? s : n === 'data-pos' ? String(p) : n === 'data-id' ? i : null });
    const o = D.ui().overlay; return o && o.type === 'hinweis' ? o.text : ''; }, [seite, pos, id]);
  /* wpg5 kommt fuer wpg4 (G4) und wirft in Einzel 12 (H1 gegen G4) an. */
  check('Wechsel G4: wpg5 fuer wpg4 geht', (await wechsel('G', 3, 'wpg5')) === '');
  await page.evaluate(() => { const S = window.__dart.state(), m = S.matches[11]; m.starter = m.p[0]; m.legs = [{ starter: m.p[0], winner: null, visits: [{ p: m.p[1], s: 60, d: 3, b: false }] }]; });
  check('das Paar G4 ist gebunden: wpg6 fuer wpg5 wird abgelehnt', /nur noch zurückgetauscht/.test(await wechsel('G', 3, 'wpg6')));
  check('und der Ausgewechselte darf nicht fuer einen anderen einspringen (wpg4 auf G1)', /zurücktauschen|bisherigen Position/.test(await wechsel('G', 0, 'wpg4')));
  check('wpg6 fuer wpg1 auf G1 geht weiter', (await wechsel('G', 0, 'wpg6')) === '');
  check('Ruecktausch wpg4 fuer wpg5 auf G4 geht', (await wechsel('G', 3, 'wpg4')) === '');
  check('nach dem Ruecktausch bleibt der Wechsel stehen, die Namen drehen sich (rein wpg4, raus wpg5)', await page.evaluate(() => {
    const D = window.__dart; D.ui().overlay = null; D.render();
    const z = [...document.querySelectorAll('#ligaspiel .la-wechselzeile')];
    return z.length === 2 && z.some((x) => /G4/.test(x.querySelector('.rein').textContent) && /G5/.test(x.querySelector('.raus').textContent));
  }));
  /* Abbruch mitten im Einzel 12: G-Spieler fuehrt 1:0 und geht - H gewinnt 2:1 w.o. */
  await page.evaluate(() => {
    const D = window.__dart, S = D.state(), m = S.matches[11], A = m.p[0], B = m.p[1];
    const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false }, extra || {});
    m.legs = [{ starter: A, winner: B, visits: [v(A, 60), v(B, 180), v(A, 60), v(B, 180), v(A, 60), v(B, 141, { c: true })] }, { starter: B, winner: null, visits: [v(B, 100)] }];
    S.current = m.id; D.setScreen('game');
  });
  await page.evaluate(() => window.__dart.action('game-menu', {}));
  check('im Ligaspiel steht im Menue "Abbrechen · w.o. werten"', await page.locator('#game-menu-wo').isVisible());
  await page.locator('#game-menu-wo').click();
  const wer = await page.evaluate(() => window.__dart.state().matches[11].p[1]);
  await page.locator(`#overlay-card [data-action="la-aufgabe-wahl"][data-wer="${wer}"]`).click();
  check('der Dialog sagt das Ergebnis voraus: 2 : 1 w.o.', /gewinnt 2 : 1 w\.o\./.test(await page.locator('#overlay-card').innerText()));
  await page.locator('#overlay-card [data-action="liga-aufgabe-ok"]').click();
  check('Aufgabe gebucht: Sieger H, Legs bleiben, zurueck in der Uebersicht', await page.evaluate(() => {
    const S = window.__dart.state(), m = S.matches[11];
    return m.done && m.aufgabe === m.p[1] && m.winner === m.p[0] && !m.kampflos && m.legs.length === 2 && S.screen === 'tournament' && !S.current;
  }));
  check('in der Uebersicht 2 : 1 mittig, w.o. rechts daneben', await page.evaluate(() => {
    const e = document.querySelector('#ligaspiel .la-einzel[data-id="wpm11"] .la-erg');
    const sm = e && e.querySelector('small');
    return !!e && /2 : 1|1 : 2/.test(e.textContent) && !!sm && sm.textContent === 'w.o.' && getComputedStyle(sm).position === 'absolute';
  }));
  check('der Stand zaehlt die aufgefuellten Legs (Legs 10 : 1)', /Legs 10 : 1/.test(await page.locator('#la-stand').innerText()), await page.locator('#la-stand').innerText());
  /* Auswertung im Liga-Bereich aus dem Archiv. */
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.matches.forEach((m) => { if (!m.done) { m.done = true; m.kampflos = true; m.winner = m.p[0]; m.legs = []; m.at = Date.now(); } });
    S.tour.liga.abgeschlossen = Date.now();
    S.history.unshift({ id: 'wp-archiv', at: Date.now(), lineup: S.tour.players.slice(), settings: { start: 501, bestOf: 3 }, matches: S.matches, liga: S.tour.liga });
    S.tour = null; S.matches = []; S.current = null;
    D.setScreen('liga');
    D.action('liga-auswertung', { getAttribute: (n) => n === 'data-id' ? 'wp-archiv' : null });
  });
  check('"Ergebnisse" oeffnet die Auswertung im Liga-Bereich (Liga-Kopf, Endstand, alle Einzel)', await page.evaluate(() => {
    const a = document.getElementById('liga-auswertung'), t = a.innerText;
    return window.__dart.state().screen === 'liga' && !a.classList.contains('hidden') && document.getElementById('liga-plan').classList.contains('hidden') &&
      /BLINK 180 GEWINNT/.test(t) && /ALLE EINZEL/.test(t) && document.documentElement.classList.contains('in-liga') && !window.__dart.state().tour;
  }));
  await page.locator('#liga-auswertung [data-action="liga-auswertung-zu"]').click();
  check('"Zum Spielplan" fuehrt zurueck', await page.evaluate(() => !window.__dart.ui().ligaAuswertung && !document.getElementById('liga-plan').classList.contains('hidden')));
  check('Spielplan am iPad quer: Liga-Kopf und Karte sind fest (sticky)', await page.evaluate(() =>
    getComputedStyle(document.getElementById('liga-kopf')).position === 'sticky' && getComputedStyle(document.getElementById('liga-karte')).position === 'sticky'));
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.history = S.history.filter((h) => h.id !== 'wp-archiv'); S.profiles = S.profiles.filter((p) => !/^wpg/.test(p.id));
    D.ui().overlay = null; D.setScreen('setup');
  });
  await page.setViewportSize(vpVorher);
}
});

/* Testlauf vor dem Spieltag (Julius, 10.11.): das Uebungsspiel geht weiter
   zum Spielbericht wie ein echtes, der Versand ist aber nur mit der eigenen
   Adresse vorbelegt, merkt sich nichts und sagt dem Team nichts. */
await gruppe('Uebungsspiel als Testlauf: Bericht und Versand ohne Ligaleitung', async () => {
{
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const wir = D.activeProfiles().slice(0, 4).map((p) => p.id);
    const sie = ['tlg1', 'tlg2', 'tlg3', 'tlg4'];
    sie.forEach((id, i) => { if (!S.profiles.some((p) => p.id === id)) S.profiles.push({ id, name: 'Test ' + (i + 1), avatar: null, hue: 120, created: Date.now(), gast: true, dauer: true }); });
    const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false, c: false }, extra || {});
    const A = wir[0], B = sie[0];
    S.settings.berichtMails = ['spielbericht@steeldart-muenchen.de', 'tc@gegner.de', ''];
    S.game = null;
    S.tour = { start: 501, bestOf: 3, players: wir.concat(sie), liga: {
      terminId: 'uebung', nr: 0, gegner: 'Testgegner', heim: true, uebung: true, wir, sie,
      heimSpieler: wir.slice(), gastSpieler: sie.slice(), posH: wir.slice(), posG: sie.slice(),
      ort: 'Bar Sehnsucht', tag: '', finish: true, zeitVon: Date.now(), zeitBis: null } };
    S.matches = [{ id: 'tlm1', round: 1, p: [A, B], starter: A, posPaar: [0, 0], scheibe: 'S1', done: true, winner: A, at: Date.now(), legs: [
      { starter: A, winner: A, visits: [v(A, 180), v(B, 60), v(A, 180), v(B, 60), v(A, 141, { c: true })] },
      { starter: B, winner: A, visits: [v(B, 60), v(A, 180), v(B, 60), v(A, 180), v(B, 60), v(A, 141, { c: true })] }
    ] }];
    S.current = null; D.ui().overlay = null; D.ui().bericht = null;
    D.setScreen('winner');
  });
  const wb = await page.evaluate(() => document.getElementById('ls-ende').innerText.replace(/\s+/g, ' '));
  check('der Ergebnis-Bildschirm des Uebungsspiels fuehrt weiter zum Spielbericht und nennt den Testlauf',
    wb.includes('Übungsspiel') && /weiter zum spielbericht/i.test(wb) && wb.includes('Testlauf') && wb.includes('nichts geht an die Ligaleitung'), wb);
  const rk = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ls-ende .la-rekord')].map((e) => [e.querySelector('small').textContent.trim(), e.querySelector('b').textContent.trim()])));
  check('Rekorde der Begegnung aus den Wuerfen: hoechste Aufnahme 180, hoechstes Finish 141, bestes Leg 9 Darts',
    rk['HÖCHSTE AUFNAHME'] === '180' && rk['HÖCHSTES FINISH'] === '141' && rk['BESTES LEG'] === '9 Darts', JSON.stringify(rk));
  check('keine Doppelquote, wenn die Darts aufs Doppel nicht erfasst sind', !('BESTE DOPPELQUOTE' in rk), JSON.stringify(rk));
  check('Man of the Match mit Begruendung und Werten', (await textKlein('#ls-ende .la-motm-paar')).includes('man of the match') && (await page.locator('#ls-ende .la-motm-werte b').count()) >= 1);
  const dq = await page.evaluate(() => {
    const D = window.__dart, A = 'dqa', B = 'dqb';
    const k = (n, m) => ({ n, m });
    /* A wirft jeden Dart einzeln (301): 180, dann 81 mit dem dritten Dart daneben aufs D20, dann S20 und D10 -
       drei Darts aufs Doppel, einer sitzt. */
    const voll = { id: 'dq1', p: [A, B], done: true, winner: A, legs: [{ start: 301, starter: A, winner: A, visits: [
      { p: A, s: 180, d: 3, b: false, k: [k(20, 3), k(20, 3), k(20, 3)] }, { p: B, s: 60, d: 3, b: false },
      { p: A, s: 81, d: 3, b: false, k: [k(20, 3), k(7, 3), k(0, 0)] }, { p: B, s: 60, d: 3, b: false },
      { p: A, s: 40, d: 2, b: false, c: true, k: [k(20, 1), k(10, 2)] }] }] };
    const ohne = JSON.parse(JSON.stringify(voll)); ohne.legs[0].visits.forEach((v) => { delete v.k; });
    return { voll: (D.laRekorde([voll], 501).doppel || {}).wert || null, ohne: D.laRekorde([ohne], 501).doppel || null };
  });
  check('die Doppelquote zaehlt nur, wo jeder Dart erfasst ist (1 / 3), sonst gibt es keine', dq.voll === '1 / 3' && dq.ohne === null, JSON.stringify(dq));
  await page.evaluate(() => { const D = window.__dart; D.ui().bericht = null; D.berichtVersandOeffnen(); });
  const vd = await page.evaluate(() => ({
    text: document.getElementById('overlay-card').innerText.replace(/\s+/g, ' '),
    werte: [...document.querySelectorAll('#overlay-card input[data-role="bericht-mail"]')].map((i) => i.value),
    platzhalter: document.querySelector('#overlay-card input[data-role="bericht-mail"]').getAttribute('placeholder')
  }));
  check('der Versand-Dialog ist ein Testlauf: keine Ligaleitung, keine gemerkten Adressen, eigene Adresse als Platzhalter',
    /testlauf/i.test(vd.text) && vd.werte.every((w) => w === '') && vd.platzhalter === 'deine Adresse', JSON.stringify(vd));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); D.ui().overlay = null; S.matches = []; S.tour = null; S.current = null; D.ui().bericht = null;
    S.profiles = S.profiles.filter((p) => !/^tlg/.test(p.id)); delete S.settings.berichtMails; D.setScreen('setup'); });
}

});

await gruppe('Audit 11/2026: v2-Altstand wird auf v3 gehoben, neuere Staende bleiben unangetastet, altes Spiel behaelt Legs (L21, L22)', async () => {
{
  const alt = {
    v: 2, screen: 'setup', settings: { start: 501, bestOf: 1, dartModeFrom: 170 }, mode: '501', game: null,
    profiles: [{ id: 'alt1', name: 'Alt-Anna', avatar: null, created: 1700000000000 }, { id: 'alt2', name: 'Alt-Bernd', avatar: null, created: 1700000000000 }],
    lineup: ['alt1', 'alt2'], matches: [], current: null,
    history: [{ id: 'alth1', at: 1700000000000, lineup: ['alt1', 'alt2'], settings: { start: 501, bestOf: 1 }, winner: 'alt1',
      matches: [{ id: 'altm1', p: ['alt1', 'alt2'], starter: 'alt1', done: true, winner: 'alt1', at: 1700000000000, legs: [
        { starter: 'alt1', winner: 'alt1', visits: [{ p: 'alt1', s: 180, d: 3, b: false, c: false }, { p: 'alt2', s: 26, d: 3, b: false, c: false },
          { p: 'alt1', s: 180, d: 3, b: false, c: false }, { p: 'alt2', s: 26, d: 3, b: false, c: false }, { p: 'alt1', s: 141, d: 3, b: false, c: true }] }] }] }]
  };
  const p2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const f2 = [];
  p2.on('pageerror', (e) => f2.push(String(e)));
  /* Nur beim ersten Laden setzen: das Init-Skript laeuft bei jedem Reload
     erneut und wuerde sonst die spaeteren Umbauten (altes Spiel, v4) ueberschreiben. */
  await p2.addInitScript((stand) => { if (!localStorage.getItem('dart-turnier-v1')) localStorage.setItem('dart-turnier-v1', JSON.stringify(stand)); }, alt);
  await p2.goto(BASE);
  await p2.waitForSelector('#screen-setup');
  const r = await p2.evaluate(() => {
    const D = window.__dart, S = D.state();
    D.save();
    const g = JSON.parse(localStorage.getItem('dart-turnier-v1'));
    const c = D.career();
    return { v: g.v, namen: S.profiles.map((p) => p.name), hist: S.history.length, quick: S.settings.quickModus, ton: S.settings.ton,
      hue: typeof S.profiles[0].hue, hinweis: !!document.getElementById('lade-hinweis'), s180: c.alt1 ? c.alt1.s180 : -1, tourn: c.alt1 ? c.alt1.tournaments : -1 };
  });
  check('Profile und Archiv des v2-Stands sind da', r.namen.includes('Alt-Anna') && r.namen.includes('Alt-Bernd') && r.hist === 1, JSON.stringify(r));
  check('der Stand ist jetzt als v3 gespeichert, die Defaults stehen fest drin', r.v === 3 && r.quick === 0 && r.ton === 1 && r.hue === 'number', JSON.stringify(r));
  check('kein Lade-Hinweis, die Karriere rechnet aus dem Altbestand', !r.hinweis && r.s180 === 2 && r.tourn === 1, JSON.stringify(r));
  /* L22: ein 13 Stunden altes Schnelles Spiel mit einem fertigen Leg. */
  await p2.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('dart-turnier-v1'));
    const v = (p, sc, extra) => Object.assign({ p, s: sc, d: 3, b: false, c: false }, extra || {});
    s.game = { id: 'altq1', kind: 'quick', p: ['alt1', 'alt2'], players: ['alt1', 'alt2'], start: 501, bestOf: 3, starter: 'alt1', started: true, done: false, winner: null, at: Date.now() - 13 * 3600e3,
      legs: [{ starter: 'alt1', winner: 'alt1', visits: [v('alt1', 180), v('alt2', 60), v('alt1', 180), v('alt2', 60), v('alt1', 141, { c: true })] },
        { starter: 'alt2', winner: null, visits: [v('alt2', 100)] }] };
    s.gameSeit = { id: 'altq1', seit: Date.now() - 13 * 3600e3 };
    s.mode = 'quick'; s.screen = 'game';
    localStorage.setItem('dart-turnier-v1', JSON.stringify(s));
  });
  await p2.reload();
  await p2.waitForSelector('#screen-setup');
  const alt2 = await p2.evaluate(() => {
    const D = window.__dart, S = D.state();
    const h = S.history.find((x) => x.id === 'altq1');
    const o = D.ui().overlay;
    return { weg: S.game === null, h: !!h, abgebrochen: !!(h && h.abgebrochen), legs: h ? h.matches[0].legs.length : -1, text: o ? o.text : '' };
  });
  check('das alte, nicht zu Ende gespielte Schnelle Spiel ist samt Ergebnissen weg', alt2.weg && !alt2.h, JSON.stringify(alt2));
  check('ohne Hinweis', alt2.text === '', alt2.text);
  /* Ein Stand aus einer NEUEREN Version: nicht anfassen, nichts speichern. */
  await p2.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('dart-turnier-v1'));
    s.v = 4; s.profiles[0].name = 'Zukunft';
    localStorage.setItem('dart-turnier-v1', JSON.stringify(s));
  });
  await p2.reload();
  await p2.waitForSelector('#screen-setup');
  const neuer = await p2.evaluate(() => {
    const D = window.__dart;
    D.save();
    const g = JSON.parse(localStorage.getItem('dart-turnier-v1'));
    const bar = document.getElementById('lade-hinweis');
    return { v: g.v, name: g.profiles[0].name, hinweis: bar ? bar.textContent : '' };
  });
  check('ein Stand einer neueren Version bleibt unangetastet, auch nach save()', neuer.v === 4 && neuer.name === 'Zukunft', JSON.stringify(neuer));
  check('und oben steht der Hinweis auf die neuere App-Version', neuer.hinweis.includes('neueren App-Version'), neuer.hinweis);
  check('die zweite Seite laeuft ohne JS-Fehler', f2.length === 0, f2.join(' | '));
  await p2.close();
}

});

/* ================= Handy-Block 2 (Julius, 08.11.2026) ================= */

await gruppe('Schnelles X01 zu zweit: zwischen den Legs Statistik und vorzeitiges Ende (Julius, 10.11.)', async () => {
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; S.settings.bestOf = 5; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  if (await visible('#screen-bulloff')) await page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
  await modus('total');
  const vorneId = await page.evaluate(() => window.__dart.currentMatch().p[0]);
  const dartsVor = await page.evaluate((id) => { const c = window.__dart.career()[id]; return c ? c.darts : 0; }, vorneId);
  check('vor dem ersten Leg steht kein "Spiel beenden" im Menue', await page.evaluate(() => document.getElementById('game-menu-session').classList.contains('hidden')));
  /* Leg 1 an den Anwerfenden: 180, 180, 141. */
  await typeScore(180); await typeScore(60); await typeScore(180); await typeScore(45); await typeScore(141);
  await coDarts();
  check('der Leg-Dialog zeigt den Average des ganzen Spiels ("Ø Spiel")', (await text('#overlay-card')).includes('Ø Spiel'));
  check('"Spiel beenden & speichern" steht als dritter Knopf im Dialog', (await page.locator('#overlay-card [data-action="spiel-ende"]').count()) === 1);
  await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
  check('im Spielmenue steht jetzt "Spiel beenden & speichern"', await page.evaluate(() => {
    const k = document.getElementById('game-menu-session');
    return !k.classList.contains('hidden') && k.textContent.trim() === 'Spiel beenden & speichern';
  }));
  /* Leg 2 angefangen, dann Schluss: das fertige Leg bleibt, das offene faellt weg. */
  await typeScore(100);
  const gameId = await page.evaluate(() => window.__dart.state().game.id);
  await page.evaluate(() => window.__dart.action('spiel-ende'));
  check('nach "Spiel beenden" steht die Auswertung', await page.evaluate(() => window.__dart.state().screen === 'summary' && !window.__dart.state().game));
  const eintrag = await page.evaluate((id) => {
    const h = window.__dart.state().history.find((e) => e.id === id);
    return h ? { abgebrochen: !!h.abgebrochen, winner: h.winner, legs: h.matches[0].legs.length } : null;
  }, gameId);
  check('im Archiv: ohne Sieger, als abgebrochen, nur das fertige Leg', !!eintrag && eintrag.abgebrochen && eintrag.winner === null && eintrag.legs === 1, JSON.stringify(eintrag));
  check('die 9 Darts des fertigen Legs zaehlen im Verlauf des Siegers, die 3 des offenen nicht', await page.evaluate(([id, vor]) => {
    const c = window.__dart.career()[id]; return !!c && c.darts === vor + 9;
  }, [vorneId, dartsVor]));
  await page.evaluate(() => { const D = window.__dart; D.ui().summary = null; D.setScreen('setup'); });
});

await gruppe('Solo-Session am iPad quer: Zahlen mittig, kleines Eingabefeld, Tabelle und Balken rechts (Julius, 10.11.)', async () => {
  const vpVor = page.viewportSize();
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = [D.activeProfiles()[0].id]; S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  await modus('turnier');
  await page.keyboard.type('180'); await page.keyboard.press('Enter');
  await page.keyboard.type('180'); await page.keyboard.press('Enter');
  await page.keyboard.type('141'); await page.keyboard.press('Enter');
  await coDarts();
  await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
  await page.keyboard.type('100'); await page.keyboard.press('Enter');
  check('quer mit Tastatur: neben der Karte die Tabelle Leg | Session | Gesamt (Entwurf SchnellSoloTastatur)', await page.evaluate(() => {
    const t = document.querySelector('#lz-spiel .lz-ses-tab .ss-tabelle');
    const kopf = t ? Array.from(t.querySelectorAll('thead th')).map((e) => e.textContent).join('|') : '';
    return kopf === '|Leg|Session|Gesamt' && getComputedStyle(t).display !== 'none';
  }));
  const tab = await page.evaluate(() => Array.from(document.querySelectorAll('#lz-spiel .lz-ses-tab .ss-tabelle tbody tr')).map((r) => Array.from(r.children).map((c) => c.textContent).join('|')).join(' / '));
  check('Leg 100,0 · Session 150,3 (601 Punkte in 12 Darts) · Darts 3 bzw. 12', tab.includes('Ø|100,0|150,3|') && tab.includes('Darts|3|12|'), tab);
  check('zwei Balken: das fertige Leg (167) und das laufende (100, heller)', await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('#lz-spiel .ss-chart rect.bar'));
    const w = Array.from(document.querySelectorAll('#lz-spiel .ss-chart text.wert')).map((e) => e.textContent).join(',');
    return b.length === 2 && !b[0].classList.contains('offen') && b[1].classList.contains('offen') && w === '167,100';
  }));
  check('Legende mit Session- und Gesamt-Linie', (await text('#lz-spiel .ss-legende')).includes('Session') && (await text('#lz-spiel .ss-legende')).includes('Gesamt'));
  check('Karte links, Tabelle rechts, unten die getippte Zahl gross', await page.evaluate(() => {
    const k = document.querySelector('#lz-spiel .lz-karte').getBoundingClientRect(), t = document.querySelector('#lz-spiel .lz-ses-tab').getBoundingClientRect();
    const f = document.querySelector('#lz-spiel .lz-fuss').getBoundingClientRect();
    return k.right <= t.left + 1 && f.top >= k.bottom - 1 && parseFloat(getComputedStyle(document.querySelector('#lz-spiel .lz-fuss .lz-strich, #lz-spiel .lz-fuss .lz-tipp')).height) >= 60;
  }));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.ui().overlay = null; D.ui().turnier = false; D.save(); D.setScreen('setup'); });
  await page.setViewportSize(vpVor);
});

await gruppe('Ligaspiel-Start: Gastspieler und Nachmeldung fuer beide Teams, feste Empfaenger (Julius, 11.11.)', async () => {
{
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.save(); D.setScreen('liga'); });
  await ligaSpielStarten();
  const typText = (seite, i) => page.evaluate(([s, k]) => (document.querySelector('#overlay-card .ls-typ[data-seite="' + s + '"][data-i="' + k + '"]') || {}).textContent, [seite, i]);
  check('jede eigene Position hat einen Status-Knopf, vorbelegt "gemeldet"',
    (await page.locator('#overlay-card .ls-typ[data-seite="wir"]').count()) === 4 && (await typText('wir', 0)) === 'gemeldet');
  check('und jede Gegner-Zeile auch', (await page.locator('#overlay-card .ls-typ[data-seite="gegner"]').count()) === 4 && (await typText('gegner', 3)) === 'gemeldet');
  /* Am Handy schob die Chip-Zeile den Dialog auf 560 px, der Status-Knopf lag
     ausserhalb des Bilds (24.11.). */
  check('am Handy passt der Start-Dialog in die Breite, alle Status-Knoepfe sind im Bild', await page.evaluate(() => {
    const k = document.getElementById('overlay-card').getBoundingClientRect();
    const t = [...document.querySelectorAll('#overlay-card .ls-typ, #overlay-card .ls-kader .chip')].map((e) => e.getBoundingClientRect());
    return innerWidth === 390 && k.right <= innerWidth && t.length > 8 && t.every((r) => r.left >= 0 && r.right <= innerWidth);
  }));
  /* Volle Namen in der Auswahl; wer keinen hat, bekommt zwei Felder (24.11.). */
  const vf = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), w = D.ui().overlay.draft.wir;
    const a = S.profiles.find((p) => p.id === w[0]), b = S.profiles.find((p) => p.id === w[1]);
    window.__vollAlt = [a.id, a.voll, b.id, b.voll];
    a.voll = 'Anna Vollname'; b.voll = null; D.render();
    const opt = document.querySelector('[data-role="liga-pos"][data-i="0"]').selectedOptions[0].textContent;
    const optB = document.querySelector('[data-role="liga-pos"][data-i="1"]').selectedOptions[0].textContent;
    return { opt, optB, name: b.name, bId: b.id, fA: !!document.querySelector('[data-role="liga-voll-vor"][data-id="' + a.id + '"]'), fB: !!document.querySelector('[data-role="liga-voll-vor"][data-id="' + b.id + '"]') };
  });
  check('die Auswahl zeigt den vollen Namen, ohne ihn den Anzeigenamen mit zwei Feldern darunter',
    vf.opt === 'Anna Vollname' && vf.optB === vf.name && !vf.fA && vf.fB, JSON.stringify(vf));
  await page.locator(`[data-role="liga-voll-vor"][data-id="${vf.bId}"]`).fill('Berta');
  /* Position 4: jemand ohne Konto - "Anderer Name", als Gastspieler. */
  await page.locator('[data-role="liga-pos"][data-i="3"]').selectOption('__name');
  check('"Anderer Name" oeffnet Vor- und Nachname und stellt Gastspieler ein',
    (await page.locator('[data-role="liga-wir-vor"][data-i="3"]').count()) === 1 && (await typText('wir', 3)) === 'Gastspieler', await typText('wir', 3));
  check('das Neuzeichnen behaelt den getippten Vornamen', (await page.locator(`[data-role="liga-voll-vor"][data-id="${vf.bId}"]`).inputValue()) === 'Berta');
  await page.locator('[data-action="liga-los"]').click();
  check('ohne Namen geht es nicht los', (await text('#overlay-card')).includes('Position 4: bitte Vor- und Nachnamen'));
  await page.locator('[data-role="liga-wir-vor"][data-i="3"]').fill('Gustav');
  await page.locator('[data-role="liga-wir-nach"][data-i="3"]').fill('Gastmann');
  for (let i = 0; i < 4; i++) {
    await page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Typ');
    await page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Gegner' + (i + 1));
  }
  /* Ein zweiter Gastspieler bei uns: die SWO erlaubt einen je Team. */
  await page.locator('#overlay-card .ls-typ[data-seite="wir"][data-i="0"]').click();
  check('Antippen wechselt auf Gastspieler', (await typText('wir', 0)) === 'Gastspieler');
  await page.locator('[data-action="liga-los"]').click();
  check('zwei Gastspieler in einem Team gehen nicht', (await text('#overlay-card')).includes('Höchstens ein nicht gemeldeter Gastspieler'));
  await page.locator('#overlay-card .ls-typ[data-seite="wir"][data-i="0"]').click();
  await page.locator('#overlay-card .ls-typ[data-seite="wir"][data-i="0"]').click();
  check('zweimal weiter steht wieder "gemeldet"', (await typText('wir', 0)) === 'gemeldet');
  /* Gegner 2 ist neu zu melden. */
  await page.locator('#overlay-card .ls-typ[data-seite="gegner"][data-i="1"]').click();
  await page.locator('#overlay-card .ls-typ[data-seite="gegner"][data-i="1"]').click();
  await page.locator('[data-action="liga-los"]').click();
  check('halber voller Name: GAME ON wartet auf den Nachnamen', (await text('#overlay-card')).includes('bitte Vor- und Nachnamen eintragen, er wird im Profil gespeichert'), await text('#overlay-card .edit-error'));
  await page.locator(`[data-role="liga-voll-nach"][data-id="${vf.bId}"]`).fill('Nachgetragen');
  check('Gegner 2 steht auf "neu melden"', (await typText('gegner', 1)) === 'neu melden');
  await page.locator('[data-action="liga-los"]').click();
  const nmStart = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), o = D.ui().overlay, lg = S.tour && S.tour.liga;
    return { tour: !!lg, typ: o && o.type, id: o && o.draft && o.draft.id, sie1: lg && lg.sie[1], start: !!(o && o.draft && o.draft.start),
      fest: !!(o && o.draft && o.draft.teamFest), nach: o && o.draft && o.draft.nach, gast: lg && D.ligaTyp(lg, lg.wir[3]), gastName: lg && D.profile(lg.wir[3]).voll, gegner: lg && lg.gegner };
  });
  check('das Ligaspiel steht, und die Nachmeldung von Gegner 2 oeffnet sich sofort (Team fest, Name drin)',
    nmStart.tour && nmStart.typ === 'nachmeldung' && nmStart.id === nmStart.sie1 && nmStart.start && nmStart.fest && nmStart.nach === 'Gegner2', JSON.stringify(nmStart));
  check('der nachgetragene Name ist im Profil gespeichert', await page.evaluate((id) => window.__dart.profile(id).voll === 'Berta Nachgetragen', vf.bId));
  check('unser vierter ist der Gastspieler Gustav Gastmann', nmStart.gast === 'gast' && nmStart.gastName === 'Gustav Gastmann', JSON.stringify(nmStart));
  check('"Spaeter" statt Abbrechen', (await text('#overlay-card .la-dlg-fuss')).includes('Später'));
  await page.locator('#overlay-card .la-dlg-fuss [data-action="ov-cancel"]').click();
  check('Spaeter schliesst den Bogen, die Nachmeldung bleibt offen', await page.evaluate(() => {
    const D = window.__dart, lg = D.state().tour.liga; return !D.ui().overlay && D.ligaTyp(lg, lg.sie[1]) === 'neu' && !(lg.nachmeldungen || []).length;
  }));
  /* Wechsel: auch wer aus dem Kader kommt, kann nicht gemeldeter Gastspieler
     sein. Gustav ist schon der eine Gast - der zweite geht nicht. */
  const wSeite = await page.evaluate(() => (window.__dart.state().tour.liga.heim ? 'H' : 'G'));
  await page.locator('#ligaspiel [data-action="roster-change"]').click();
  await page.locator(`[data-action="liga-wechsel-pos"][data-seite="${wSeite}"][data-pos="0"]`).click();
  const kaderKnopf = page.locator('#overlay-card [data-action="liga-wechsel-neu"]').first();
  const kaderId = await kaderKnopf.getAttribute('data-id');
  await kaderKnopf.click();
  await page.locator('[data-action="liga-neu-typ"][data-value="gast"]').click();
  await page.locator('[data-action="liga-wechsel-ok"]').click();
  check('ein zweiter Gastspieler aus dem Kader wird abgelehnt', (await text('#overlay-card')).includes('Höchstens ein nicht gemeldeter Gastspieler'));
  await page.evaluate(() => { const D = window.__dart, lg = D.state().tour.liga; delete lg.typen[lg.wir[3]]; });
  await page.locator('[data-action="liga-wechsel-ok"]').click();
  check('ohne anderen Gast steht der Kader-Spieler als Gastspieler auf der Position', await page.evaluate(([s, id]) => {
    const D = window.__dart, lg = D.state().tour.liga;
    return (s === 'H' ? lg.posH : lg.posG)[0] === id && D.ligaTyp(lg, id) === 'gast' && D.ui().overlay.type === 'liga-wechsel';
  }, [wSeite, kaderId]));
  await page.evaluate(([s, id]) => { const D = window.__dart, lg = D.state().tour.liga; delete lg.typen[id]; lg.typen[lg.wir[3]] = 'gast'; D.ui().overlay = null; D.save(); D.setScreen('tournament'); }, [wSeite, kaderId]);
  /* Wechsel beim Gegner: der normale Fall ist ein gemeldeter Spieler aus
     seinem Kader (Julius, 24.11.: es gab nur Gastspieler und Nachmeldung). */
  {
    const gSeite = wSeite === 'H' ? 'G' : 'H';
    const merk = await page.evaluate((s) => { const lg = window.__dart.state().tour.liga; return JSON.stringify({ lg, m: window.__dart.state().matches, p: window.__dart.state().tour.players }); }, gSeite);
    await page.locator('#ligaspiel [data-action="roster-change"]').click();
    await page.locator(`[data-action="liga-wechsel-pos"][data-seite="${gSeite}"][data-pos="2"]`).click();
    const kn = page.locator('#overlay-card [data-action="liga-wechsel-neu"][data-name]');
    check('der Kader des Gegners steht zur Auswahl', (await kn.count()) > 0);
    const drei = await page.locator('#overlay-card [data-action="liga-neu-typ"]').allInnerTexts();
    check('drei Status: gemeldet, Gastspieler, neu melden', drei.join('|').toLowerCase() === 'gemeldet|gastspieler|neu melden', drei.join('|'));
    check('ein neuer Name kommt ueber "Neu"', (await page.locator('[data-role="liga-neu-name"]').count()) === 0);
    await page.locator('[data-action="la-wechsel-neu-name"]').click();
    await page.locator('[data-role="liga-neu-name"]').fill('Ganz');
    await page.locator('[data-role="liga-neu-nach"]').fill('Fremd');
    check('ein unbekannter Name steht auf "neu melden"', (await page.locator('[data-action="liga-neu-typ"].active').getAttribute('data-value')) === 'neu');
    const ersterName = await page.evaluate(() => {
      const info = window.LIGA_DATEN.teamInfo[window.__dart.state().tour.liga.gegner];
      return [...document.querySelectorAll('#overlay-card [data-name]')].map((b) => b.getAttribute('data-name')).find((n) => !info.spieler.some((x) => x.name === '*' + n));
    });
    await page.locator(`#overlay-card [data-name="${ersterName}"]`).click();
    check('ein Kader-Spieler steht auf "gemeldet", der getippte Name ist weg', (await page.locator('[data-action="liga-neu-typ"].active').getAttribute('data-value')) === 'gemeldet' &&
      (await page.locator('[data-role="liga-neu-name"]').inputValue()) === '');
    await page.locator('[data-role="liga-neu-name"]').fill('X');
    check('Tippen waehlt den Kader-Spieler wieder ab', await page.evaluate(() => !window.__dart.ui().overlay.draft.neuName && !document.querySelector('#overlay-card .dl-wahl.active')));
    const teile = ersterName.split(' ');
    await page.locator('[data-role="liga-neu-name"]').fill(teile[0].toLowerCase());
    await page.locator('[data-role="liga-neu-nach"]').fill(teile.slice(1).join(' '));
    check('ein getippter Kader-Name steht auf "gemeldet"', (await page.locator('[data-action="liga-neu-typ"].active').getAttribute('data-value')) === 'gemeldet');
    await page.locator('[data-action="liga-wechsel-ok"]').click();
    check('der Gegner-Wechsel gilt ohne Nachmeldung und ohne Gast-Status', await page.evaluate(([s, n]) => {
      const D = window.__dart, lg = D.state().tour.liga, id = (s === 'H' ? lg.posH : lg.posG)[2];
      return D.profile(id).voll === n && D.ligaTyp(lg, id) === '' && D.ui().overlay.type === 'liga-wechsel' && !(lg.nachmeldungen || []).length;
    }, [gSeite, ersterName]));
    /* Eigener Kader-Spieler als Nachmeldung: oeffnet den Nachmelde-Bogen. */
    await page.locator(`[data-action="liga-wechsel-pos"][data-seite="${wSeite}"][data-pos="1"]`).click();
    const kb = page.locator('#overlay-card [data-action="liga-wechsel-neu"][data-id]').first();
    if (await kb.count()) {
      await kb.click();
      const bank = await page.locator('[data-action="liga-neu-typ"][data-value="neu"]').isDisabled();
      if (!bank) {
        await page.locator('[data-action="liga-neu-typ"][data-value="neu"]').click();
        for (const f of await page.locator('#overlay-card .la-zwei [data-role^="liga-voll"]').all()) if (!(await f.inputValue())) await f.fill('Test');
        await page.locator('[data-action="liga-wechsel-ok"]').click();
        check('Kader-Spieler mit "neu melden" landet im Nachmelde-Bogen', await page.evaluate(() => window.__dart.ui().overlay.type === 'nachmeldung'), await page.evaluate(() => JSON.stringify(window.__dart.ui().overlay)));
        await page.locator('[data-action="nm-abbrechen"]').click();
      }
    }
    await page.evaluate((m) => {
      const D = window.__dart, S = D.state(), v = JSON.parse(m);
      S.tour.liga = v.lg; S.matches = v.m; S.tour.players = v.p; delete S.nmOffen;
      D.ui().overlay = null; D.save(); D.setScreen('tournament');
    }, merk);
  }
  /* Im Spielbericht steht der Gastspieler als "(Gast)". */
  await page.evaluate(() => { const D = window.__dart; D.ui().bericht = null; D.berichtNeu(); D.setScreen('bericht'); });
  check('auf dem Bogen steht hinter dem Gastspieler "(Gast)"', (await text('#bericht-blatt')).includes('Gastmann (Gast)'));
  /* Unterschreiben geht erst, wenn die offene Nachmeldung erledigt ist. */
  await page.evaluate(() => { const S = window.__dart.state(); S.matches.forEach((m) => { m.done = true; m.winner = m.p[0]; m.at = Date.now(); }); window.__dart.save(); });
  await page.locator('#screen-bericht [data-action="bericht-unterschreiben"]').click();
  const nmVor = await page.evaluate(() => { const o = window.__dart.ui().overlay; return { typ: o && o.type, fehler: o && o.fehler, id: o && o.draft && o.draft.id }; });
  check('vor den TC-Unterschriften verlangt die App die fehlende Nachmeldung', nmVor.typ === 'nachmeldung' && /fehlt noch die Nachmeldung von Typ Gegner2/.test(nmVor.fehler || ''), JSON.stringify(nmVor));
  await page.locator('[data-action="nm-wahl"][data-feld="g"][data-value="m"]').click();
  await malen();
  await page.locator('[data-action="nm-weiter"]').click();
  check('nach der Unterschrift steht Gegner 2 auf Seite 2, nichts ist mehr offen', await page.evaluate(() => {
    const D = window.__dart, lg = D.state().tour.liga;
    return (lg.nachmeldungen || []).some((n) => n.id === lg.sie[1] && n.nach === 'Gegner2' && !!n.unterschrift) &&
      document.querySelector('#bericht-blatt .b-nach').textContent.includes('Gegner2');
  }));
  check('und auf Seite 1 steht "(nachgem.)" dahinter', (await text('#bericht-blatt')).includes('Gegner2 (nachgem.)'));
  check('der Hinweis sagt, dass die Person in der Aufstellung steht', (await text('#overlay-card')).includes('steht in der Aufstellung'));
  await page.locator('#overlay-card [data-action="ov-hinweis-zu"]').click();
  /* Versand: beide TCs und die Ligaleitung stehen fest, die Gegner-Adresse
     kommt aus dem Gedaechtnis je Team, eine Zeile bleibt frei. */
  await page.evaluate((gegner) => {
    const D = window.__dart, S = D.state();
    S.settings.berichtFest = ['tc1@blink.de', 'tc2@blink.de', ''];
    S.settings.gegnerMails = {}; S.settings.gegnerMails[gegner] = 'tc@gegner.de';
    D.save(); D.berichtVersandOeffnen();
  }, nmStart.gegner);
  const mails = await page.evaluate(() => Array.from(document.querySelectorAll('[data-role="bericht-mail"]')).map((e) => e.value));
  const rollen = await page.evaluate(() => Array.from(document.querySelectorAll('#overlay-card .la-mail-rolle')).map((e) => e.textContent.trim()));
  check('fuenf Zeilen: beide TCs, Ligaleitung (Udo), TC Gegner (gemerkt), eine freie',
    JSON.stringify(mails) === JSON.stringify(['tc1@blink.de', 'tc2@blink.de', 'spielbericht@steeldart-muenchen.de', 'tc@gegner.de', '']), JSON.stringify(mails));
  check('die Rollen stehen ueber den Feldern, mit den TC-Namen laut Ligaleitung',
    rollen.length === 5 && rollen[0].includes('TC Blink 180') && rollen[0].includes('Michael Schmeiß') && rollen[1].includes('Tobias Thomas') &&
    rollen[2].includes('Ligaleitung') && rollen[3].startsWith('TC ' + nmStart.gegner) && rollen[0].endsWith('fest') && !rollen[3].endsWith('fest'), JSON.stringify(rollen));
  const gemerkt = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), lg = S.tour.liga;
    D.berichtEmpfaengerMerken(lg, ['tc1@blink.de', 'neu-tc2@blink.de', 'spielbericht@steeldart-muenchen.de', ' tc-neu@gegner.de ', '']);
    return { fest: S.settings.berichtFest, gegner: S.settings.gegnerMails[lg.gegner] };
  });
  check('nach dem Versand sind die festen Zeilen und die Gegner-Adresse je Team gemerkt',
    gemerkt.fest[1] === 'neu-tc2@blink.de' && gemerkt.gegner === 'tc-neu@gegner.de', JSON.stringify(gemerkt));
  /* Versand ueber den Server: die Mail ist raus, das Spiel abgeschlossen
     (Spieltag 5: "fertig is not a function" nach erfolgreichem Versand). */
  {
    const anz = await page.evaluate(() => {
      const D = window.__dart, K = window.DartKonto || {};
      window.__echtKonto = window.DartKonto; window.__rufe = [];
      window.DartKonto = Object.assign({}, K, { nutzer: () => ({ id: 'u_t', name: 'T', email: 't@t.de' }), mailBereit: () => true, gesperrt: () => false, darfBearbeiten: () => true,
        ruf: (m, p, b) => { window.__rufe.push(p); return Promise.resolve(p === '/api/liga/bericht-mail' ? { von: 'blink180@wirtschaftln.de' } : {}); } });
      D.berichtVersandOeffnen();
      return D.state().history.length;
    });
    await page.locator('[data-action="bericht-senden"]').click();
    /* Seit 28.11.: nach dem Versand die Auswertung im Liga-Bereich, der Hinweis steht oben darin. */
    await page.waitForFunction(() => { const o = window.__dart.ui().overlay; return (o && o.fehler) || !!window.__dart.ui().ligaAuswertung; }, null, { timeout: 15000 });
    const nach = await page.evaluate(() => {
      const D = window.__dart, o = D.ui().overlay || {};
      return { scr: D.state().screen, aus: !!D.ui().ligaAuswertung, text: D.ui().ligaAuswertungHinweis || '', fehler: o.fehler, rufe: window.__rufe.filter((p) => p === '/api/liga/bericht-mail').length,
        zu: D.state().history.some((x) => x.liga && x.liga.berichtVersandt && x.liga.abgeschlossen), n: D.state().history.length,
        zeigt: document.getElementById('liga-auswertung').textContent.includes('Die Mail mit dem PDF ist raus') };
    });
    check('Senden ueber den Server: einmal geschickt, kein Fehler, Ligaspiel abgeschlossen, weiter in der Auswertung mit Hinweis',
      nach.scr === 'liga' && nach.aus && /Die Mail mit dem PDF ist raus/.test(nach.text) && nach.zeigt && !nach.fehler && nach.rufe === 1 && nach.zu && nach.n === anz + 1, JSON.stringify(nach));
    await page.evaluate(() => {
      const D = window.__dart, S = D.state();
      window.DartKonto = window.__echtKonto; delete window.__echtKonto; delete window.__rufe;
      S.history = S.history.filter((x) => !(x.liga && x.liga.berichtVersandt)); D.ui().overlay = null; D.ui().bericht = null; D.save();
    });
  }
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.profiles = S.profiles.filter((p) => !/^(Typ Gegner|Gustav Gastmann)/.test(p.voll || p.name));
    S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.ui().bericht = null; D.save(); D.setScreen('setup');
  });
}
});

await gruppe('Meine Stats als Dashboard: Kennzahlen, Diagramme, Doppel-Board, Rekorde, Filter (Julius, 11.11.)', async () => {
/* Zwoelf Spiele mit Einzel-Darts auf die Doppel: acht in einem Turnier vor
   zehn Wochen, vier in einem Ligaspiel vor zwei Tagen. Jedes dritte Spiel
   geht verloren. */
const dash = await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null;
  /* Ein eigenes Profil, damit keine Spiele aus frueheren Gruppen hineinzaehlen. */
  S.profiles.push({ id: 'dash_me', name: 'Dash-Tester', avatar: null, created: Date.now() });
  const ids = ['dash_me'].concat(D.activeProfiles().slice(0, 2).map((p) => p.id));
  const me = ids[0];
  const v = (p, s, c, k) => Object.assign({ p, s, d: 3, b: false, c: !!c, o: 0 }, k ? { k } : {});
  /* 180, 180, dann 141 = T20 T19 D12: nur der dritte Dart ist ein Versuch auf ein Doppel (D12) und trifft. */
  const legSieg = (a, b) => ({ starter: a, start: 501, winner: a, visits: [v(a, 180), v(b, 60), v(a, 180), v(b, 60), v(a, 141, true, [{ m: 3, n: 20 }, { m: 3, n: 19 }, { m: 2, n: 12 }])] });
  /* 180, 180, 109 (Rest 32), dann 16 (D16 vorbei, zweimal D8 vorbei), dann D8. */
  const legZaeh = (a, b) => ({ starter: a, start: 501, winner: a, visits: [v(a, 180), v(b, 60), v(a, 180), v(b, 60), v(a, 109), v(b, 60),
    v(a, 16, false, [{ m: 1, n: 16 }, { m: 0, n: 0 }, { m: 0, n: 0 }]), v(b, 60), v(a, 16, true, [{ m: 2, n: 8 }])] });
  const legNied = (a, b) => ({ starter: a, start: 501, winner: b, visits: [v(a, 60), v(b, 180), v(a, 60), v(b, 180), v(a, 60), v(b, 141, true, [{ m: 3, n: 20 }, { m: 3, n: 19 }, { m: 2, n: 12 }])] });
  const tag = 864e5, jetzt = Date.now(), spiele = [];
  for (let i = 0; i < 12; i++) {
    const gegner = ids[1 + (i % 2)], sieg = i % 3 !== 2;
    spiele.push({ id: 'dash' + i, round: 1, p: [me, gegner], starter: me, done: true, winner: sieg ? me : gegner, at: jetzt - (12 - i) * 6 * tag,
      legs: sieg ? [legSieg(me, gegner), legZaeh(me, gegner)] : [legNied(me, gegner)] });
  }
  S.history.unshift({ id: 'dash_turnier', at: jetzt - 70 * tag, lineup: ids, settings: { start: 501, bestOf: 3 }, matches: spiele.slice(0, 8), winner: me });
  S.history.unshift({ id: 'dash_liga', at: jetzt - 2 * tag, lineup: ids, settings: { start: 501, bestOf: 3 }, matches: spiele.slice(8), winner: null,
    liga: { terminId: 'dash_termin', nr: 99, gegner: 'DC Testteam', heim: true, wir: [me], sie: [ids[1], ids[2]] } });
  /* Dazu ein Schnelles X01 zu dritt, gestern: beide Legs gewinnt der Dritte. */
  S.history.unshift({ id: 'dash_quick', kind: 'quick', at: jetzt - tag, lineup: ids, settings: { start: 501, bestOf: 3 }, winner: ids[2],
    matches: [{ id: 'dashq', kind: 'quick', round: 1, p: ids, starter: me, done: true, winner: ids[2], at: jetzt - tag, legs: [legNied(me, ids[2]), legNied(me, ids[2])] }] });
  D.save();
  const reihe = D.spielerSpiele(me);
  const g9 = reihe.filter((s) => s.id === 'dash9')[0];
  const q = reihe[reihe.length - 1];
  return { me, n: reihe.length, modi: reihe.map((s) => s.modus), q: { modus: q.modus, gegnerId: q.gegnerId, gegner: q.gegner, legsWon: q.legsWon, legsLost: q.legsLost, won: q.won }, g9: g9 && { team: g9.team, won: g9.won, doppel: g9.doppel, legsWon: g9.legsWon, legsLost: g9.legsLost, avg: +g9.st.avg.toFixed(2) },
    liga: D.statsSumme(reihe.filter((s) => s.modus === 'liga')) };
});
check('die Spielreihe kennt alle dreizehn Spiele, aelteste zuerst, Turnier vor Liga, zuletzt das Schnelle',
  dash.n === 13 && dash.modi.lastIndexOf('turnier') < dash.modi.indexOf('liga') && dash.modi[12] === 'quick', dash.modi.join(','));
check('zu dritt: beide Gegner genannt, kein Duell-Gegner, beide fremd gewonnenen Legs verloren',
  dash.q.gegnerId === null && dash.q.gegner.includes(' / ') && dash.q.legsWon === 0 && dash.q.legsLost === 2 && dash.q.won === false, JSON.stringify(dash.q));
check('ein Ligaspiel traegt Gegner-Team, Sieg, Legs und seinen Average',
  !!dash.g9 && dash.g9.team === 'DC Testteam' && dash.g9.won === true && dash.g9.legsWon === 2 && dash.g9.legsLost === 0 && dash.g9.avg > 100, JSON.stringify(dash.g9));
check('je Doppel Treffer und Versuche wie die Doppelquote: D12 1/1, D16 0/1, D8 1/3',
  !!dash.g9 && JSON.stringify(dash.g9.doppel['12']) === '[1,1]' && JSON.stringify(dash.g9.doppel['16']) === '[0,1]' && JSON.stringify(dash.g9.doppel['8']) === '[1,3]', JSON.stringify(dash.g9 && dash.g9.doppel));
check('die Summe: vier Ligaspiele, Average punktgenau, Doppelquote 4 von 10, Siegquote 50 %',
  dash.liga.n === 4 && dash.liga.matches === 4 && dash.liga.win === 50 && dash.liga.hits === 4 && dash.liga.att === 10 && dash.liga.avg > 100, JSON.stringify(dash.liga));
/* Audit 17.11.: Spielerliste/Rangliste (career) und Statistik-Reiter
   (spielerSpiele) werten dieselben Partien - auch eine mit "Spiel beenden &
   speichern" abgelegte (done: false) mit ihrem fertigen 9-Darter, und ein
   angefangenes Leg zaehlt nirgends. */
const gleich = await page.evaluate((me) => {
  const D = window.__dart, S = D.state(), ids = D.activeProfiles().map((p) => p.id), b = ids.find((x) => x !== me);
  const v = (p, s, c) => ({ p, s, d: 3, b: false, c: !!c, o: 0 });
  S.history.unshift({ id: 'gleich_q', kind: 'quick', at: Date.now() - 1000, lineup: [me, b], settings: { start: 501, bestOf: 3 }, winner: null, abgebrochen: true,
    matches: [{ id: 'gleich_m', kind: 'quick', p: [me, b], starter: me, done: false, winner: null, at: Date.now() - 1000,
      legs: [{ starter: me, start: 501, winner: me, visits: [v(me, 180), v(b, 60), v(me, 180), v(b, 60), v(me, 141, true)] },
             { starter: b, start: 501, winner: null, visits: [v(b, 60), v(me, 180)] }] }] });
  const c = D.career()[me], reihe = D.spielerSpiele(me), sum = D.statsSumme(reihe);
  const s180 = reihe.reduce((n, x) => n + x.st.s180, 0), darts = reihe.reduce((n, x) => n + x.st.darts, 0);
  const g = reihe.find((x) => x.id === 'gleich_m');
  S.history.shift(); D.save();
  return { c180: c.s180, s180, cDarts: c.darts, darts, cAvg: +c.avg.toFixed(2), sAvg: +sum.avg.toFixed(2), da: !!g, won: g && g.won, best: c.bestLeg };
}, dash.me);
check('Spielerliste und Statistik-Reiter zaehlen dieselben 180er, Darts und denselben Average, die abgelegte Partie steht ohne Sieg in der Reihe, das angefangene Leg zaehlt nicht',
  gleich.c180 === gleich.s180 && gleich.cDarts === gleich.darts && gleich.cAvg === gleich.sAvg && gleich.da && gleich.won === null && gleich.best === 9, JSON.stringify(gleich));

await page.evaluate((id) => { const D = window.__dart; D.ui().profile = id; D.ui().profilPanel = 'stats'; D.ui().statsFilter = null; D.setScreen('profile'); }, dash.me);
check('die Tafel oeffnet mit dem Dashboard: Filter-Chips, acht Kennzahlen, dreizehn Karten',
  await visible('#profile-detail .st-dash') && (await page.locator('#profile-detail .st-chip').count()) >= 6 &&
  (await page.locator('#profile-detail .st-kpi').count()) === 8 && (await page.locator('#profile-detail .st-karte').count()) === 13);
/* Karten animieren erst, wenn sie ins Bild scrollen - fuer die Pruefung jede einmal ins Bild holen. */
const insBild = async (sel, ms) => { await page.locator(sel).scrollIntoViewIfNeeded(); await page.waitForTimeout(ms || 2100); };
const kpiText = (await text('#profile-detail .st-kpis')).toLowerCase();
check('Kennzahlen: Average, First 9, Doppelquote, Siegquote, 180er, hoechstes Finish, bestes Leg mit Vergleich',
  ['ø 3-dart-average', 'first 9', 'doppelquote', 'siegquote', '180er', 'höchstes finish', 'bestes leg', 'vs. letzte 10'].every((t) => kpiText.includes(t)), kpiText.slice(0, 200));
await page.waitForTimeout(1700);
check('die Zahlen zaehlen hoch und stehen dann am Ziel (eine Nachkommastelle, Komma)', await page.evaluate(() => {
  const v = document.querySelector('#profile-detail .st-kpi .v .z');
  return Math.abs(parseFloat(v.textContent.replace(',', '.')) - parseFloat(v.getAttribute('data-zahl'))) < 0.06 && /^\d+,\d$/.test(v.textContent.trim());
}));
await insBild('#st-avg');
check('Average-Verlauf: Linie gezogen, gleitender Schnitt, Trendlinie, bester Punkt, Legende', await page.evaluate(() => {
  const k = document.getElementById('st-avg');
  const glanz = k.querySelector('path.st-glanz');
  return !!k.querySelector('[data-st-chart="avg"]') && !!k.querySelector('.st-trend') && parseFloat(glanz.style.strokeDashoffset) === 0 &&
    k.textContent.includes('Best ') && k.textContent.includes('Trend ') && k.querySelectorAll('circle.st-pt').length === 13;
}));
await insBild('#st-form', 600);
check('Form-Ring mit Siegquote, Bilanz, Serie und zehn Pillen', await page.evaluate(() => {
  const k = document.getElementById('st-form');
  return !!k.querySelector('.st-ring') && k.textContent.includes('8 : 5') && k.textContent.includes('in Folge') && k.querySelectorAll('.st-pill').length === 10;
}));
check('Spielerprofil als Radar mit sechs Achsen und zwei Flaechen', (await page.locator('#st-radar polygon').count()) === 6 && (await text('#st-radar')).includes('Konstanz'));
await insBild('#st-doppel', 1600);
check('Doppel-Board: Ring je Doppel, Bull, Balken fuer D8, D12, D16 und die Finish-Kette', await page.evaluate(() => {
  const k = document.getElementById('st-doppel'), t = k.textContent;
  return !!k.querySelector('.st-board') && k.querySelectorAll('.st-board path.st-fade').length === 20 && t.includes('D8') && t.includes('D12') && t.includes('D16') && t.includes('Finish-Kette') &&
    [...k.querySelectorAll('.st-fill')].every((f) => parseFloat(f.style.width) > 0 || parseFloat(f.getAttribute('data-w')) === 0);
}));
await insBild('#st-rekorde', 400);
check('Liga-Bilanz, weitere Spielarten und alle Zahlen stehen als Karten dabei', await page.evaluate(() => {
  const lb = document.getElementById('st-ligabilanz'), sa = document.getElementById('st-spielarten'), z = document.getElementById('st-zahlen');
  return !!lb && lb.textContent.includes('Liga-Bilanz') && !!sa && sa.textContent.includes('Noch nichts außer X01') &&
    !!z && z.querySelectorAll('.st-zgr').length === 4 && z.querySelectorAll('.st-zl').length > 10;
}));
check('Big Scores je Monat als gestapelte Balken, Doppelquote im Verlauf, Modi-Vergleich, Aktivitaet, Gegnerbilanz, Rekorde',
  (await page.locator('#st-big g.st-growY').count()) >= 2 && (await page.locator('#st-dbltrend path.st-draw').count()) === 1 &&
  (await text('#st-modi')).includes('Liga') && (await text('#st-modi')).includes('Turnier') &&
  (await text('#st-kalender')).includes('Legs an') && (await page.locator('#st-gegner tbody tr').count()) === 2 /* nur Duelle */ &&
  (await text('#st-rekorde')).toLowerCase().includes('bester average') && (await text('#st-rekorde')).includes('vs.'));
await insBild('#st-form', 300);
await page.locator('#st-form .st-pill').last().hover();
await page.waitForTimeout(250);
check('ein Zeiger ueber einer Form-Pille zeigt Datum und Leg-Stand', await page.evaluate(() => {
  const t = document.getElementById('st-tip');
  return !!t && t.classList.contains('an') && /\d : \d/.test(t.textContent);
}));
await insBild('#st-avg', 300);
await page.locator('#st-avg [data-st-chart="avg"]').hover({ position: { x: 150, y: 80 } });
await page.waitForTimeout(250);
check('ueber dem Average-Verlauf nennt der Tooltip Spiel und Schnitt, der Cursor steht', await page.evaluate(() => {
  const t = document.getElementById('st-tip');
  return t.classList.contains('an') && t.textContent.includes('Schnitt (5)') && document.querySelector('#st-avg .st-cursor').getAttribute('opacity') === '1';
}));
await page.locator('#profile-detail .st-chip[data-wert="liga"]').click();
check('Filter Liga: nur die vier Ligaspiele, Kennzahl und Gegnerbilanz folgen',
  (await page.locator('#profile-detail .st-kpi:nth-child(8) .z').getAttribute('data-zahl')) === '4' && (await page.locator('#profile-detail .st-chip.on[data-wert="liga"]').count()) === 1);
await page.locator('#profile-detail .st-chip[data-wert="10"]').click();
check('Letzte 10 dazu: beide Filter bleiben beim Neuzeichnen gewaehlt',
  (await page.locator('#profile-detail .st-chip.on[data-wert="10"]').count()) === 1 && (await page.locator('#profile-detail .st-chip.on[data-wert="liga"]').count()) === 1);
await page.locator('#profile-detail .st-chip[data-wert="alle"]').click();
await page.locator('#profile-detail .st-chip[data-wert="0"]').click();
check('zurueck auf Alle: wieder dreizehn Punkte im Verlauf', (await page.locator('#st-avg circle.st-pt').count()) === 13);
await page.evaluate(() => window.__dart.render());
check('ein Neuzeichnen aus anderem Anlass steht still statt alles noch einmal zu animieren', (await page.locator('#profile-detail .st-dash.st-still').count()) === 1);
check('Scoring, Finishing, Bilanz und die letzten Spiele stehen in der Karte "Alle Zahlen"',
  (await text('#st-zahlen')).toLowerCase().includes('finishing') && (await text('#st-zahlen')).includes('Niederlage') && (await page.locator('#st-zahlen .st-zl').count()) > 20);
await page.evaluate(() => {
  const D = window.__dart, S = D.state();
  S.history = S.history.filter((h) => !/^dash_/.test(h.id));
  S.profiles = S.profiles.filter((p) => p.id !== 'dash_me');
  D.ui().profilPanel = null; D.ui().statsFilter = null; D.save(); D.setScreen('setup');
});
});

await gruppe('Reiter Statistik: Person mit Spieler-Chips und aufklappbaren Spielarten, Mannschaft mit Crew und Rangliste (Julius, 11.11.)', async () => {
/* Der Erste im Kader hat Cricket und Round the World gespielt (siehe "Statistik nach Spielmodus"). */
const erster = await page.evaluate(() => {
  const D = window.__dart, c = D.statsCrew()[0];
  D.ui().stats = { ebene: 'person', spieler: c.id, umfang: 'liga', kader: 'avg', liga: 'punkte', auf: {} };
  D.ui().statsFilter = null; D.ui().boardMode = '501';
  D.setScreen('stats');
  return { id: c.id, name: c.name, cricket: D.career()[c.id].cricketGames, rtw: D.career()[c.id].rtwGames };
});
/* Seit 03.12. im Liga-Stil nach dem Entwurf StatPerson / StatTeam (Julius):
   Spielerwahl als Aufklappliste, Segmente Zeitraum und Person / Team,
   grosser Kopf, sechs Kacheln ohne Kreise, neue Karten In Zahlen und
   Persoenliche Bestwerte; weg sind Spieler-Chips, Profil-Knopf, Spielarten-Karte. */
check('die Person: Kopf mit Profilbild und Namen, die Aufklappliste nennt den Gewaehlten, keine Spieler-Chips mehr',
  (await text('#stats-main .st-held')).toLowerCase().includes(erster.name.toLowerCase()) && (await page.locator('#stats-main .st-held .av').count()) === 1 &&
  (await text('#stats-main .st-wahl .lst-wahl-knopf')).toLowerCase().includes(erster.name.toLowerCase()) && (await page.locator('#stats-main .st-spieler').count()) === 0 &&
  (await page.locator('#stats-main .st-seg-ebene button.on[data-wert="person"]').count()) === 1);
{
  const d = await page.evaluate(() => {
    const s = document.getElementById('screen-stats');
    const h = s.querySelector('.st-karte h3'), k = s.querySelector('#stats-main .st-kpi');
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2705}\u{2728}\u{2694}\u{2696}\u{26A1}\u{23F1}]/u;
    return { emoji: emoji.test(s.textContent) ? (s.textContent.match(emoji) || [])[0] : '', vor: getComputedStyle(h, '::before').content,
      blase: getComputedStyle(k, '::after').display, balken: getComputedStyle(k, '::before').width, titel: getComputedStyle(h).textTransform,
      knoepfe: [...s.querySelectorAll('#stats-main .st-seg-ebene button')].map((b) => b.textContent.trim()).join('|'),
      zeit: [...s.querySelectorAll('#stats-main .st-seg:not(.st-seg-ebene) button')].map((b) => b.textContent.trim()).join('|'),
      alterSchalter: !!s.querySelector('#stats-ebene:not(.hidden)') };
  });
  check('Design (Julius, 03.12.): keine Emojis, Kacheln ohne Kreis mit Balken links, Kartentitel gross, Segmente Person|Team und Letzte 10|Letzte 30|Alle',
    d.emoji === '' && d.vor === 'none' && d.blase === 'none' && d.balken === '4px' && d.titel === 'uppercase' && d.knoepfe === 'Person|Team' &&
    d.zeit === 'Letzte 10|Letzte 30|Alle' && !d.alterSchalter, JSON.stringify(d));
  const z = await page.evaluate(() => {
    const k = [...document.querySelectorAll('#stats-main .st-kpi')];
    const avg = k.length && k[0].querySelector('.z') ? k[0].querySelector('.z').textContent.trim() : '';
    return { avg: avg, davor: k.some((x) => /letzte \d+ vs\. davor/.test(x.textContent)), n: k.length, hf: k.length ? k[k.length - 1].textContent : '' };
  });
  check('sechs Kennzahlen mit einer Nachkommastelle und Komma, Hoechstes Finish mit bestem Leg',
    /^\d+,\d$/.test(z.avg) && !z.davor && z.n === 6 && /bestes Leg \d+ Darts/.test(z.hf), JSON.stringify(z));
}
{
  const kk = await page.evaluate(() => {
    const r = document.getElementById('st-radar'), g = document.getElementById('st-gegner'), k = document.getElementById('st-kalender');
    const iz = document.getElementById('st-inzahlen'), bw = document.getElementById('st-bestwerte');
    const gz = g && g.querySelector('tbody td:last-child');
    return { radar: !!r && r.textContent.includes('Rest des Teams') && r.querySelectorAll('polygon').length >= 6, gegner: !!gz && /\d+ %/.test(gz.textContent),
      kal: !!k && k.classList.contains('breit'), iz: iz ? iz.querySelectorAll('.st-iz').length : 0, bw: bw ? bw.textContent.slice(0, 400) : '', bwBreit: !!bw && bw.classList.contains('breit'),
      alt: ['st-spielarten', 'st-ligabilanz', 'st-zahlen', 'st-modi', 'st-rekorde'].filter((id) => document.getElementById(id)).join(',') };
  });
  check('Spielerprofil Rot gegen Blau, Gegnerbilanz mit Prozent, Aktivitaet breit, In Zahlen und Persoenliche Bestwerte (mit den anderen Spielarten), keine alten Karten',
    kk.radar && kk.gegner && kk.kal && kk.iz >= 5 && kk.bwBreit && kk.bw.includes('Bester Average') && (kk.bw.includes('Cricket') || kk.bw.includes('Round the World')) && kk.alt === '', JSON.stringify(kk));
}
const zweiter = await page.evaluate(() => window.__dart.statsCrew()[1].id);
await page.locator('#stats-main .st-wahl .lst-wahl-knopf').click();
check('die Spielerwahl klappt auf: der Kader nach Average, der Beste zuerst', await page.evaluate(() => {
  const z = [...document.querySelectorAll('#stats-main .st-pop .lst-pop-zeile')];
  const w = z.map((x) => parseFloat(x.querySelector('.sv').textContent.replace(',', '.'))).filter((v) => !isNaN(v));
  return z.length >= 2 && w.every((v, i) => !i || w[i - 1] >= v) && document.querySelector('#stats-main .st-pop').textContent.includes('NACH AVERAGE');
}));
await page.locator('#stats-main .st-pop [data-action="stats-spieler"][data-wert="' + zweiter + '"]').click();
check('ein Tipp in der Liste wechselt die Person und klappt zu', (await page.evaluate(() => window.__dart.ui().stats.spieler)) === zweiter &&
  (await page.locator('#stats-main .st-pop').count()) === 0);

await page.locator('#stats-main .st-seg-ebene [data-wert="team"]').click();
check('Team: Kopf, sechs Kennzahlen, Kader im Vergleich, Team-Form, Aktivitaet, Rekorde der Crew, darunter die Rangliste je Spielart',
  (await text('#stats-main .st-held')).includes('STATISTIK · TEAM') &&
  (await page.locator('#stats-main .st-kpi').count()) === 6 && (await page.locator('#st-kadervergleich .st-krow').count()) >= 2 &&
  (await visible('#st-kalender')) && (await page.locator('#st-crewform').count()) === 1 && (await page.locator('#st-crewrekorde .st-rec').count()) >= 3 &&
  (await visible('#stats-rang')) && (await page.locator('#board-kacheln .bk-kachel').count()) >= 10 &&
  (await page.locator('#stats-main .st-seg-ebene button.on[data-wert="team"]').count()) === 1 && (await page.locator('#st-spieltage').count()) === 0);
await page.locator('#st-kadervergleich .st-chip[data-wert="win"]').click();
check('eine Kennzahl im Kader-Vergleich: Siegquote mit Prozent, die Seite zeichnet still', (await page.locator('#st-kadervergleich .st-chip.on[data-wert="win"]').count()) === 1 &&
  (await page.locator('#st-kadervergleich .st-kwert').first().innerText()).includes('%') && (await page.locator('#stats-main .st-dash.st-still').count()) === 1);
await page.locator('#st-kadervergleich .st-krow').first().click();
check('ein Tipp im Kader-Vergleich oeffnet die Person', (await page.locator('#stats-main .st-seg-ebene button.on[data-wert="person"]').count()) === 1 && (await visible('#stats-main .st-held')));
await page.evaluate(() => { const D = window.__dart; D.ui().stats = null; D.ui().statsFilter = null; D.setScreen('setup'); });
});

await gruppe('Handy-Block 2: Solo-Session - Leg um Leg, Statistik ueber alle Legs, Beenden archiviert', async () => {
  const soloStart = () => page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = [D.activeProfiles()[0].id]; S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; S.settings.bestOf = 3; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
  });
  await soloStart();
  check('im Setup steht allein nur "Session", keine Legs-Wahl', (await visible('#setting-session')) && !(await visible('#setting-bestof')));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); D.setScreen('setup'); });
  check('zu zweit ist die Legs-Wahl wieder da', (await visible('#setting-bestof')) && !(await visible('#setting-session')));
  await soloStart();
  const sessId = await page.evaluate(() => window.__dart.state().lineup[0]);
  const cVor = await page.evaluate((id) => { const c = window.__dart.career()[id]; return { darts: c.darts, won: c.won, matches: c.matches }; }, sessId);
  await page.locator('[data-action="start-game"]').click();
  check('die Session laeuft: der Kopf sagt "Session · Leg 1"', (await textKlein('#lz-spiel .lz-zeile')).includes('session') && (await textKlein('#lz-spiel .lz-zeile')).includes('leg 1'));
  check('das Spiel traegt das Session-Zeichen, die Legs-Wahl (Best of 3) gilt nicht', await page.evaluate(() => {
    const m = window.__dart.currentMatch(); return m.session === true && m.bestOf === 1;
  }));
  check('im Menue steht "Session beenden"', await page.evaluate(() => !document.getElementById('game-menu-session').classList.contains('hidden')));
  /* Leg 1 in 9 Darts: 180, 180, 141. */
  await typeScore(180); await typeScore(180); await typeScore(141);
  await coDarts();
  check('nach dem Leg: kein Sieg, die Session laeuft, das naechste Leg steht schon', await page.evaluate(() => {
    const m = window.__dart.currentMatch();
    return !m.done && m.legs.length === 2 && !!m.legs[0].winner && !m.legs[1].winner;
  }));
  check('der Dialog zeigt "Leg 1 in 9 Darts" und acht Session-Kacheln',
    (await textKlein('#overlay-card')).includes('leg 1 in 9 darts') && (await page.locator('#overlay-card .ss-kacheln .ss').count()) === 8);
  check('"Weiter", "Eingabe rueckgaengig" und "Session beenden" stehen zur Wahl - kein Zwang zu einem "Nochmal"',
    (await page.locator('#overlay-card [data-action="ov-next-leg"]').count()) === 1 &&
    (await page.locator('#overlay-card [data-action="undo"]').count()) === 1 &&
    (await page.locator('#overlay-card [data-action="session-ende"]').count()) === 1 &&
    !(await textKlein('#overlay-card')).includes('nochmal'));
  check('ohne Autodarts laeuft keine Uhr im Knopf', (await page.locator('#overlay-card .leg-auto-uhr').count()) === 0);
  await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
  check('Kopf zaehlt "Leg 2", die Karte "Legs 1"', (await textKlein('#lz-spiel .lz-zeile')).includes('leg 2') &&
    await page.evaluate(() => { const w = document.querySelector('#lz-spiel .lz-karte .lz-wert'); return w.querySelector('span').textContent === 'Legs' && w.querySelector('b').textContent === '1'; }));
  /* Leg 2 in 14 Darts: 100, 100, 100, 100, 101 (das Finish mit zwei Darts). */
  await typeScore(100); await typeScore(100); await typeScore(100); await typeScore(100); await typeScore(101);
  await coDarts();
  check('der Dialog zeigt "Leg 2 in 14 Darts"', (await textKlein('#overlay-card')).includes('leg 2 in 14 darts'));
  const kacheln = await page.evaluate(() => Array.from(document.querySelectorAll('#overlay-card .ss-kacheln .ss'))
    .map((e) => e.querySelector('span').textContent + '=' + e.querySelector('b').textContent).join(' | '));
  check('Session-Statistik ueber beide Legs: 2 Legs, Ø 130,7 (1002 Punkte / 23 Darts), bestes Leg 9 Darts, 2x 180, Finish 141, 23 Darts, hoechste 180, First 9 133,5',
    kacheln === 'Legs=2 | Ø=130,7 | Bestes Leg=9 Darts | 180er=2 | Höchstes Finish=141 | Darts=23 | Höchste Aufnahme=180 | First 9=133,5', kacheln);
  /* Der Dialog bleibt stehen, bis er weggetippt wird (Julius, 09.11.) -
     das dritte Leg laeuft darunter trotzdem schon. */
  await page.waitForTimeout(1500);
  check('der Dialog bleibt stehen, das dritte Leg laeuft darunter schon', await page.evaluate(() => {
    const D = window.__dart, m = D.currentMatch(); return D.ui().overlay && D.ui().overlay.type === 'leg-done' && m.legs.length === 3;
  }));
  await page.locator('#overlay-card [data-action="ov-next-leg"]').click();
  check('"Weiter" schliesst ihn', await page.evaluate(() => !window.__dart.ui().overlay));
  check('Kopf zaehlt "Leg 3"', (await textKlein('#lz-spiel .lz-zeile')).includes('leg 3'));
  /* Ein angefangenes drittes Leg faellt beim Beenden weg. */
  await typeScore(60);
  await page.locator('#lz-spiel [data-action="game-menu"]').click();
  await page.locator('#game-menu-session').click();
  check('"Session beenden" im Menue fuehrt zur Auswertung "Session beendet"',
    (await visible('#screen-summary')) && (await textKlein('#summary-box')).includes('session beendet') && (await textKlein('#summary-box')).includes('session'));
  check('im Archiv liegt die Session mit zwei fertigen Legs, ohne Sieger, nicht als abgebrochen', await page.evaluate(() => {
    const S = window.__dart.state(), h = S.history[0];
    return !S.game && h.kind === 'quick' && h.session === true && !h.abgebrochen && h.winner === null &&
      h.matches[0].legs.length === 2 && h.matches[0].done === true;
  }));
  const cNach = await page.evaluate((id) => { const c = window.__dart.career()[id]; return { darts: c.darts, won: c.won, matches: c.matches }; }, sessId);
  check('in der Karriere zaehlen die 23 Darts der fertigen Legs (das angefangene dritte Leg nicht), kein Sieg, kein Spiel in der Bilanz',
    cNach.darts - cVor.darts === 23 && cNach.won === cVor.won && cNach.matches === cVor.matches, JSON.stringify([cVor, cNach]));
  /* Ohne ein einziges fertiges Leg gibt es nichts zu sichern: der Abbruch-Dialog fragt. */
  await soloStart();
  await page.locator('[data-action="start-game"]').click();
  await typeScore(60);
  await page.locator('#lz-spiel [data-action="game-menu"]').click();
  await page.locator('#game-menu-session').click();
  check('ohne fertiges Leg: einfach beendet, ohne Rueckfrage, zurueck auf der Startseite', await page.evaluate(() => {
    const D = window.__dart, S = D.state(); return !D.ui().overlay && S.screen === 'setup';
  }));
  check('verworfen: kein Spiel, kein neuer Archiv-Eintrag', await page.evaluate(() => { const S = window.__dart.state(); return !S.game && S.history[0].session === true && S.history[0].matches[0].legs.length === 2; }));
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.settings.bestOf = 1; D.save(); D.setScreen('setup'); });
});

await gruppe('Handy-Block 2: Solo-Tastatur-Modus - Eingabefeld und Session-Tabelle statt Tastenfeld', async () => {
  const vp = page.viewportSize();
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = [D.activeProfiles()[0].id]; S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  check('der ⌨-Knopf steht auch allein', await visible('#lz-spiel [data-action="game-fern"]'));
  await modus('turnier');
  check('Tastenfeld weg, unten die getippte Zahl, neben der Karte die Session (Entwurf SchnellSoloTastatur)',
    !(await padIst('total')) && !(await padIst('darts')) && (await visible('#lz-spiel .lz-fuss .lz-tipp-feld')) &&
    (await visible('#lz-spiel .lz-ses-tab')) && (await page.locator('#lz-spiel .lz-tasten').count()) === 0);
  const zeilen = await page.evaluate(() => Array.from(document.querySelectorAll('#lz-spiel .ss-tabelle tbody th')).map((e) => e.textContent).join(' | '));
  check('die Tabelle: Ø, First 9, Darts, 180er, Hoechste, Finish', zeilen === 'Ø | First 9 | Darts | 180er | Höchste | Finish', zeilen);
  await page.keyboard.type('180'); await page.keyboard.press('Enter');
  check('die Tastatur bucht wie am Board: Rest 321', (await rest(0)) === '321', await rest(0));
  const leg = await page.evaluate(() => Array.from(document.querySelectorAll('#lz-spiel .ss-tabelle tbody tr')).map((r) => r.children[1].textContent).join(' | '));
  check('die Spalte Leg rechnet mit: Ø 180,0, First 9 180,0, 3 Darts, 1x 180, hoechste 180, noch kein Finish', leg === '180,0 | 180,0 | 3 | 1 | 180 | –', leg);
  check('die Karte zeigt die 180 vorn', (await karte(0).locator('.lz-neu').innerText()) === '180');
  /* Am Handy ohne Tastatur: ein Tipp auf die Zahl holt ueber das versteckte
     Feld die Zifferntastatur - getippt wird dann dort. */
  await page.locator('#lz-spiel .lz-fuss .lz-tipp-feld').click();
  check('ein Tipp auf die Zahl fokussiert das Eingabefeld', await page.evaluate(() => document.activeElement && document.activeElement.id === 'key-input'));
  await page.keyboard.type('60');
  check('im Feld getippt: unten steht 60', (await text('#lz-spiel .lz-fuss .lz-tipp')).trim() === '60');
  await page.keyboard.press('Enter');
  check('Enter im Feld bucht: Rest 261', (await rest(0)) === '261', await rest(0));
  await page.keyboard.press('Backspace');
  check('Loeschen im leeren Feld nimmt die Aufnahme zurueck: Rest 321', (await rest(0)) === '321', await rest(0));
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  for (const [w, h] of [[844, 390], [390, 844], [1180, 820]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const lage = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const k = r('#lz-spiel .lz-karte'), t = r('#lz-spiel .lz-ses-tab'), f = r('#lz-spiel .lz-fuss');
      return { k: [k.left, k.right, k.top, k.bottom].map(Math.round), t: [t.left, t.top].map(Math.round), fBottom: Math.round(f.bottom), innen: window.innerHeight,
        scroll: document.documentElement.scrollHeight <= window.innerHeight + 1, restPx: parseFloat(getComputedStyle(document.querySelector('#lz-spiel .lz-rest')).fontSize) };
    });
    const nebeneinander = lage.t[0] >= lage.k[1] - 1, untereinander = lage.t[1] >= lage.k[3] - 1;
    check(w + 'x' + h + ': Karte und Session-Tabelle ' + (w > h ? 'nebeneinander' : 'untereinander') + ', die Zahl unten im Bild, nichts scrollt, der Rest gross',
      (w > h ? nebeneinander : untereinander) && lage.fBottom <= lage.innen + 0.5 && lage.scroll && lage.restPx >= 40, JSON.stringify(lage));
  }
  await page.locator('#lz-spiel [data-action="game-fern"]').click();
  check('⌨ fuehrt zurueck zum Tastenfeld', await padIst('total'));
  await page.setViewportSize(vp);
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.save(); D.setScreen('setup'); });
});

await gruppe('Allein im Punkte-Modus: die Restzahl ist gross - quer am iPad und am Handy, hochkant am Handy', async () => {
  const vp = page.viewportSize();
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = [D.activeProfiles()[0].id]; S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  await page.keyboard.type('25'); await page.keyboard.press('Enter');
  check('Rest 476 nach der 25', (await rest(0)) === '476', await rest(0));
  const lage = () => page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const k = r('#lz-spiel .lz-karte'), z = r('#lz-spiel .lz-rest'), ok = r('#lz-spiel .lz-tasten button[data-key="ok"]');
    return { kOben: k.top, kUnten: k.bottom, kLinks: k.left, kRechts: k.right, zOben: z.top, zUnten: z.bottom, zLinks: z.left, zRechts: z.right,
      restPx: parseFloat(getComputedStyle(document.querySelector('#lz-spiel .lz-rest')).fontSize), okUnten: ok.bottom, innen: window.innerHeight,
      scroll: document.documentElement.scrollHeight <= window.innerHeight + 1 };
  });
  for (const [name, w, h, mind] of [['iPad quer', 1194, 834, 150], ['Handy quer', 844, 390, 90], ['Handy hochkant', 390, 844, 90]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const g = await lage();
    check(name + ': die Restzahl ist mindestens ' + mind + ' px gross', g.restPx >= mind, JSON.stringify(g));
    check(name + ': nichts ragt aus der Karte, OK im Bild, nichts scrollt',
      g.zOben >= g.kOben - 1 && g.zUnten <= g.kUnten + 1 && g.zLinks >= g.kLinks - 1 && g.zRechts <= g.kRechts + 1 && g.okUnten <= g.innen + 0.5 && g.scroll, JSON.stringify(g));
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(150);
  const body = await page.evaluate(() => getComputedStyle(document.body).paddingLeft + ' ' + getComputedStyle(document.body).paddingRight);
  check('im Spiel ohne Schutzzone kein Seitenrand (env-Fallback 0)', body === '0px 0px', body);
  await page.setViewportSize(vp);
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.save(); D.setScreen('setup'); });
  check('ausserhalb des Spiels sind die Seitenpolster 12 px - der max()-Ausdruck mit den Insets parst', await page.evaluate(() => getComputedStyle(document.body).paddingLeft === '12px' && getComputedStyle(document.body).paddingRight === '12px'));
});

await gruppe('Spielplan am Handy: die Spieltage als Karten zum Wischen, jeder sagt zu oder ab', async () => {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    window.__ligaHeute = '2026-11-20';
    /* Drei Vereinskonten und ein Gast-Konto im Kader; der Server-Ersatz
       kennt zwei Antworten zum 5. Spieltag (24.11.): Tobi dabei, Max nicht. */
    S.profiles.push({ id: 'u_ich', name: 'Ich', hue: 10, created: Date.now() }, { id: 'u_tobi', name: 'Tobi', hue: 20, created: Date.now() },
      { id: 'u_max', name: 'Max', hue: 30, created: Date.now() }, { id: 'u_gastk', name: 'Besuch', hue: 40, gastKonto: true, created: Date.now() });
    const Z = { st05: [{ id: 'u_tobi', name: 'Tobi', hue: 20, status: 'dabei' }, { id: 'u_max', name: 'Max', hue: 30, status: 'absage' }] };
    window.__echt = { sync: window.DartSync, konto: window.DartKonto };
    window.DartSync = Object.assign({ statusText: () => '' }, window.DartSync || {}, { kasse: null, liga: {
      zusagen: () => Promise.resolve(Z),
      zusage: (id, st) => {
        Z[id] = (Z[id] || []).filter((a) => a.id !== 'u_ich');
        if (st) Z[id].push({ id: 'u_ich', name: 'Ich', hue: 10, status: st });
        return Promise.resolve(Z);
      }
    } });
    window.DartKonto = new Proxy({ nutzer: () => ({ id: 'u_ich' }) }, { get: (t, k) => (k in t ? t[k] : () => null) });
    D.ui().ligaTab = 'plan'; D.ui().ligaWahl = null;
    D.setScreen('setup'); D.setScreen('liga');
  });
  await page.waitForFunction(() => document.querySelector('#liga-karte .lk-crew-titel'));
  const lage = () => page.evaluate(() => {
    const kar = document.getElementById('liga-karussell'), karte = document.getElementById('liga-karte');
    const kr = kar.getBoundingClientRect(), r = karte ? karte.getBoundingClientRect() : null;
    return { imStreifen: !!karte && karte.parentNode === kar, id: karte && karte.getAttribute('data-id'), karten: kar.children.length,
      mittig: !!r && Math.abs((r.left + r.right) / 2 - (kr.left + kr.right) / 2) < 2, sichtbar: !!karte && karte.offsetParent !== null,
      hoehe: Math.round(kr.height), kHoehe: r ? Math.round(r.height) : 0, ui: window.__dart.ui().ligaWahl,
      zeilen: Array.from(document.querySelectorAll('#liga-liste .liga-spieltag')).map((z) => z.getAttribute('data-id')),
      wahl: Array.from(document.querySelectorAll('#liga-liste .liga-spieltag.wahl')).map((z) => z.getAttribute('data-id')).join(','),
      roh: karte ? karte.textContent : '',
      text: karte ? Array.from(karte.querySelectorAll('.lk-crew-titel')).map((el) => el.textContent.trim() + ' ' +
        Array.from(el.nextElementSibling.querySelectorAll('.lt-person')).map((p) => p.lastChild.textContent.trim()).join(' ')).join(' | ') : '' };
  });
  const mitTag = await page.evaluate(() => window.LIGA_DATEN.liga.termine.filter((t) => t.tag).map((t) => t.id));
  let g = await lage();
  check('am Handy steht der 5. Spieltag als Karte im Streifen, mittig eingerastet', g.imStreifen && g.id === 'st05' && g.mittig && g.sichtbar && g.wahl === 'st05', JSON.stringify(g).slice(0, 300));
  check('jeder Spieltag mit Datum hat eine Karte, die Nachbarkarten schauen am Rand herein', g.karten === mitTag.length && await page.evaluate(() => {
    const k = document.getElementById('liga-karte'), n = k.nextElementSibling, v = k.previousElementSibling, b = window.innerWidth;
    const nl = n.getBoundingClientRect().left, vr = v.getBoundingClientRect().right;
    return nl < b && nl > b - 40 && vr > 0 && vr < 40;
  }));
  /* Die Hoehe gleitet (0,32 s), wenn die Karte waechst - etwa wenn die Zusagen ankommen. */
  const hochGenug = await page.waitForFunction(() => {
    const k = document.getElementById('liga-karussell'), c = document.getElementById('liga-karte');
    const h = k.getBoundingClientRect().height, kh = c.getBoundingClientRect().height;
    return h >= kh && h <= kh + 24;
  }, null, { timeout: 2000 }).then(() => true).catch(() => false);
  g = await lage();
  check('der Streifen ist so hoch wie die Karte im Bild', hochGenug, g.hoehe + ' / ' + g.kHoehe);
  check('die Liste zeigt die vergangenen Spieltage oben und die kommenden darunter (Julius, 28.11.)',
    ['st01', 'st02', 'st03', 'st04'].every((id) => g.zeilen.indexOf(id) >= 0 && g.zeilen.indexOf(id) < g.zeilen.indexOf('st05')) &&
    g.zeilen.slice(g.zeilen.indexOf('st05') + 1).length >= 3 && g.zeilen.slice(g.zeilen.indexOf('st05') + 1).every((id) => id > 'st05'), g.zeilen.join(','));
  check('Dabei mit Tobi, Noch keine Antwort mit mir, Abgesagt mit Max - das Gast-Konto fehlt',
    /DABEI Tobi/.test(g.text) && /ABGESAGT Max/.test(g.text) && /NOCH KEINE ANTWORT Ich/.test(g.text) && !g.text.includes('Besuch') && /1 von 4 dabei/.test(g.roh), g.text);
  check('Max ist als Absage markiert', await page.evaluate(() => { const p = Array.from(document.querySelectorAll('#liga-karte .lt-person')).find((e) => e.textContent.includes('Max')); return !!p && p.classList.contains('absage'); }));
  const knoepfe = page.locator('#liga-karte [data-action="liga-zusage"]');
  const knopfText = await page.evaluate(() => Array.from(document.querySelectorAll('#liga-karte [data-action="liga-zusage"]')).map((b) => b.textContent.trim()).join('|'));
  check('Kommst du? DABEI oder KANN NICHT, keins gewaehlt', (await knoepfe.count()) === 2 && knopfText === 'DABEI|KANN NICHT' &&
    (await page.locator('#liga-karte [data-action="liga-zusage"].an').count()) === 0 && /Kommst du\?/.test(g.roh));
  await page.locator('#liga-karte [data-action="liga-zusage"][data-status="absage"]').click();
  await page.waitForFunction(() => /Du kannst nicht/.test(document.getElementById('liga-karte').textContent));
  g = await lage();
  check('Kann nicht: ich stehe bei Abgesagt, keine offene Antwort mehr, die Frage ist weg',
    /ABGESAGT Max Ich/.test(g.text) && !g.text.includes('NOCH KEINE ANTWORT') && (await knoepfe.count()) === 0, g.text);
  check('nach der Antwort steht der Streifen noch beim 5. Spieltag', g.id === 'st05' && g.mittig, JSON.stringify(g).slice(0, 200));
  await page.locator('#liga-karte [data-action="liga-aendern"]').click();
  check('ändern zeigt die Frage wieder, KANN NICHT ist gewaehlt', (await page.locator('#liga-karte [data-action="liga-zusage"][data-status="absage"].an').count()) === 1);
  await page.locator('#liga-karte [data-action="liga-zusage"][data-status="absage"]').click();
  await page.waitForTimeout(150);
  g = await lage();
  check('nochmal auf KANN NICHT getippt: nichts aendert sich, die Antwort bleibt', /ABGESAGT Max Ich/.test(g.text) && /Du kannst nicht/.test(g.roh), g.text);
  await page.locator('#liga-karte [data-action="liga-aendern"]').click();
  await page.locator('#liga-karte [data-action="liga-zusage"][data-status="dabei"]').click();
  await page.waitForFunction(() => /2 von 4 dabei/.test(document.getElementById('liga-karte').textContent));
  g = await lage();
  check('DABEI: 2 von 4 mit Tobi und mir, bei Abgesagt nur noch Max', /DABEI Tobi Ich/.test(g.text) && /ABGESAGT Max$/.test(g.text) && /Du bist dabei/.test(g.roh), g.text);
  /* Wischen: eine Karte weiter - die rastet ein und ist der gewaehlte Spieltag. */
  const naechste = await page.evaluate(() => {
    const k = document.getElementById('liga-karussell'), c = document.getElementById('liga-karte');
    k.scrollBy({ left: c.nextElementSibling.offsetLeft - c.offsetLeft });
    return c.nextElementSibling.getAttribute('data-id');
  });
  const gewischt = await page.waitForFunction((id) => window.__dart.ui().ligaWahl === id && document.getElementById('liga-karte').getAttribute('data-id') === id &&
    (document.querySelector('#liga-liste .liga-spieltag.wahl') || {}).getAttribute && document.querySelector('#liga-liste .liga-spieltag.wahl').getAttribute('data-id') === id, naechste, { timeout: 3000 }).then(() => true).catch(() => false);
  g = await lage();
  check('gewischt: die naechste Karte rastet ein, die Liste markiert ihren Spieltag', gewischt && g.mittig && g.wahl === naechste, JSON.stringify(g).slice(0, 200));
  /* Ein Abgleich mitten im Wischen (neu zeichnen, waehrend der Streifen
     laeuft) wirft ihn nicht zurueck. */
  const mitten = await page.evaluate(() => new Promise((ok) => {
    const k = document.getElementById('liga-karussell'), c = document.getElementById('liga-karte'), n = c.nextElementSibling;
    k.scrollBy({ left: n.offsetLeft - c.offsetLeft });
    requestAnimationFrame(() => { window.__dart.render(); ok(n.getAttribute('data-id')); });
  }));
  await page.waitForTimeout(600);
  g = await lage();
  check('ein Neuzeichnen mitten im Wischen wirft den Streifen nicht zurueck', g.id === mitten && g.mittig && g.wahl === mitten, JSON.stringify(g).slice(0, 200));
  await ligaTipp('st02');
  const getippt = await page.waitForFunction(() => {
    const k = document.getElementById('liga-karussell'), c = document.getElementById('liga-karte');
    if (!c || c.getAttribute('data-id') !== 'st02') return false;
    const kr = k.getBoundingClientRect(), r = c.getBoundingClientRect();
    return Math.abs((r.left + r.right) / 2 - (kr.left + kr.right) / 2) < 2;
  }, null, { timeout: 3000 }).then(() => true).catch(() => false);
  g = await lage();
  check('ein Tipp auf den 2. Spieltag laesst den Streifen zu seiner Karte gleiten', getippt && g.roh.includes('Germering') && g.wahl === 'st02', JSON.stringify(g).slice(0, 200));
  /* Tablet: wieder zwei Spalten, die Karte links. */
  await page.setViewportSize({ width: 1133, height: 744 });
  await page.waitForTimeout(150);
  check('am Tablet steht die Karte wieder links in der Spalte, der Streifen ist weg', await page.evaluate(() => {
    const k = document.getElementById('liga-karte'), kar = document.getElementById('liga-karussell');
    return k.parentNode.classList.contains('liga-spalten') && k.parentNode.firstElementChild === k && k.offsetParent !== null &&
      kar.offsetParent === null && kar.children.length === 0 && /Germering/.test(k.textContent);
  }));
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    window.DartSync = window.__echt.sync; window.DartKonto = window.__echt.konto; delete window.__echt; delete window.__ligaHeute;
    S.profiles = S.profiles.filter((p) => ['u_ich', 'u_tobi', 'u_max', 'u_gastk'].indexOf(p.id) < 0);
    D.ui().ligaWahl = null; D.ui().ligaZu = false; D.save(); D.setScreen('setup');
  });
  await page.setViewportSize(vp);
});

await gruppe('Handy-Block 2: Tastatur hochkant - drei Spieler', async () => {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.lineup = D.activeProfiles().slice(0, 3).map((p) => p.id); S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
  });
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  await modus('turnier');
  await page.keyboard.type('60'); await page.keyboard.press('Enter');
  await page.waitForTimeout(600);   // der Wechsel zur Tastatur gleitet kurz herein (skaliert)
  const lage = await page.evaluate(() => {
    const karten = Array.from(document.querySelectorAll('#lz-spiel .lz-karte'));
    return {
      k: karten.map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }),
      namen: Array.from(document.querySelectorAll('#lz-spiel .lz-k-name b')).map((e) => ({ sw: e.scrollWidth, cw: e.clientWidth })),
      wuerfe: Array.from(document.querySelectorAll('#lz-spiel .lz-karte .lz-neu')).map((e) => e.textContent).join(','),
      fussTop: document.querySelector('#lz-spiel .lz-fuss').getBoundingClientRect().top,
      fussBottom: document.querySelector('#lz-spiel .lz-fuss').getBoundingClientRect().bottom,
      aktiv: document.querySelectorAll('#lz-spiel .lz-karte.aktiv').length, innen: window.innerHeight, breite: window.innerWidth,
      scroll: document.documentElement.scrollHeight <= window.innerHeight + 1
    };
  });
  check('drei Karten im Bild, keine ragt seitlich heraus', lage.k.length === 3 && lage.k.every((r) => r.left >= 0 && r.right <= lage.breite + 0.5), JSON.stringify(lage.k));
  check('kein Name ist abgeschnitten', lage.namen.every((n) => n.sw <= n.cw + 1), JSON.stringify(lage.namen));
  check('die letzte Aufnahme steht in der Karte (60)', lage.wuerfe === '60', lage.wuerfe);
  check('der Werfer ist markiert, die getippte Zahl steht unten, nichts scrollt',
    lage.aktiv === 1 && lage.fussTop >= Math.max(...lage.k.map((r) => r.bottom)) - 1 && lage.fussBottom <= lage.innen + 0.5 && lage.scroll, JSON.stringify(lage));
  await page.locator('#lz-spiel [data-action="game-fern"]').click();
  await page.setViewportSize(vp);
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; D.save(); D.setScreen('setup'); });
});

await gruppe('Handy-Block 2: Punkte-Modus hochkant - Abstand zum Kopf, Rand, lange Namen', async () => {
  const vp = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const alterName = await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    const vier = D.activeProfiles().slice(0, 4);
    const alt = vier[3].name; vier[3].name = 'Harrypotter';
    S.game = null; S.lineup = vier.map((p) => p.id); S.mode = 'quick';
    S.settings.start = 501; S.settings.dartModeFrom = 0; D.ui().modeOverride = null; D.ui().turnier = false;
    D.save(); D.setScreen('setup');
    return alt;
  });
  await page.locator('[data-action="start-game"]').click();
  await bullOffGo();
  await page.waitForTimeout(700);   // das Spielbild gleitet nach dem Ausbullen herein
  const lage = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const karten = Array.from(document.querySelectorAll('#lz-spiel .lz-karte'));
    const name = Array.from(document.querySelectorAll('#lz-spiel .lz-k-name b')).find((e) => /harrypotter/i.test(e.textContent));
    const px = (sel) => Math.min.apply(null, Array.from(document.querySelectorAll(sel)).map((e) => parseFloat(getComputedStyle(e).fontSize)));
    return {
      kopfUnten: r('#lz-spiel .lz-kopf').bottom, kartenOben: r('#lz-spiel .lz-karten').top,
      links: karten[0].getBoundingClientRect().left, rechts: window.innerWidth - Math.max(...karten.map((k) => k.getBoundingClientRect().right)),
      name: name ? { sw: name.scrollWidth, cw: name.clientWidth } : null,
      klein: px('#lz-spiel .lz-wert span'), wert: px('#lz-spiel .lz-wert b'),
      okUnten: r('#lz-spiel .lz-tasten button[data-key="ok"]').bottom, innen: window.innerHeight
    };
  });
  check('zwischen Kopf und Karten liegen mindestens 4 px', lage.kartenOben - lage.kopfUnten >= 4, JSON.stringify(lage));
  check('die Karten stehen mindestens 8 px vom linken und rechten Rand', lage.links >= 8 && lage.rechts >= 8, JSON.stringify(lage));
  check('HARRYPOTTER ist nicht abgeschnitten', !!lage.name && lage.name.sw <= lage.name.cw + 1, JSON.stringify(lage.name));
  check('Kleingedrucktes nie unter 11 px', lage.klein >= 11 && lage.wert >= 11, JSON.stringify(lage));
  check('das Tastenfeld bleibt ganz im Bild', lage.okUnten <= lage.innen + 0.5, JSON.stringify(lage));
  await page.setViewportSize(vp);
  await page.evaluate((alt) => {
    const D = window.__dart, S = D.state();
    D.activeProfiles()[3].name = alt; S.game = null; D.save(); D.setScreen('setup');
  }, alterName);
});

await gruppe('Eigenes Ligaspiel zaehlt sofort, bis die Ligaleitung es eintraegt (Julius, 25.11.)', async () => {
  const r = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), L = window.LIGA_DATEN;
    const merk = JSON.stringify({ history: S.history, profiles: S.profiles, game: S.game, matches: S.matches, tour: S.tour });
    S.game = null; S.matches = []; S.tour = null; S.history = S.history.filter((h) => !h.liga);
    const t = L.liga.termine.find((x) => x.gast && x.tag && (L.spieltage[x.id] || []).some((s) => (s.heim === L.liga.team || s.gast === L.liga.team) && s.gast && !s.einzel && !s.verschoben));
    const daheim = t.heim === L.liga.team, gegner = daheim ? t.gast : t.heim;
    const vorTab = L.tabelleAus(L.spieltage, L.teams).zeilen.find((z) => z.team === L.liga.team);
    const er = L.einzelranglisteAus(L.spieltage), bekannt = er.find((z) => z.team === L.liga.team && !z.gast);
    const id = (n) => 'lt_' + n, namen = {};
    const wir = [0, 1, 2, 3].map((i) => id('w' + i)), sie = [0, 1, 2, 3].map((i) => id('g' + i));
    wir.forEach((x, i) => { namen[x] = i ? 'Unser Spieler' + i : bekannt.name; });
    sie.forEach((x, i) => { namen[x] = 'Gegner Nummer' + i; });
    wir.concat(sie).forEach((x) => S.profiles.push({ id: x, name: namen[x], voll: namen[x], gast: true, hidden: true, hue: 1, avatar: null, created: 1 }));
    const heim = daheim ? wir : sie, gast = daheim ? sie : wir;
    const matches = Array.from({ length: 16 }, (_, i) => {
      const h = heim[i % 4], g = gast[(i + Math.floor(i / 4)) % 4], wirSieg = i < 10, sieger = wirSieg ? (daheim ? h : g) : (daheim ? g : h);
      const leg = (w) => ({ starter: w, winner: w, start: 501, visits: [{ p: w, s: 180, d: 3 }, { p: w, s: 180, d: 3 }, { p: w, s: 141, d: 3, c: true }] });
      return { id: 'm' + i, round: 1, p: [h, g], starter: h, legs: [leg(sieger), leg(sieger)], done: true, winner: sieger, at: 5 + i };
    });
    const lg = { terminId: t.id, nr: t.nr, gegner, heim: daheim, wir: wir.slice(), sie: sie.slice(), heimSpieler: heim.slice(), gastSpieler: gast.slice(), tag: t.tag, typen: { [sie[0]]: 'gast' }, abgeschlossen: 1 };
    const eintrag = { id: 'ligaeigen', at: Date.now(), lineup: wir.concat(sie), settings: { start: 501, bestOf: 3 }, matches, liga: lg, namen };
    S.history.unshift(eintrag);
    D.ui().overlay = null; D.ui().ligaTab = 'tabelle'; D.setScreen('liga');
    const sp = D.ligaSpieltage()[t.id].find((x) => x.eigen);
    const tab = L.tabelleAus(D.ligaSpieltage(), L.teams).zeilen.find((z) => z.team === L.liga.team);
    const er2 = L.einzelranglisteAus(D.ligaSpieltage());
    const aus = {
      ergebnis: sp && (daheim ? sp.einzel : sp.einzel.split(':').reverse().join(':')), legs: sp && sp.legs, partien: sp && sp.partien.length,
      punkte: tab.punkte - vorTab.punkte, spiele: tab.spiele - vorTab.spiele,
      eineZeile: er2.filter((z) => z.team === L.liga.team && z.name === bekannt.name).length, mehr: er2.find((z) => z.team === L.liga.team && z.name === bekannt.name).siege - bekannt.siege,
      gast: er2.some((z) => z.name === 'Gegner Nummer0' && z.gast), hl: sp && sp.highlights.length, text: document.getElementById('lt-stand').textContent,
      tabelle: document.getElementById('lt-tabelle').textContent.includes(L.liga.team)
    };
    /* Befunde der Kritik: Schreibweise, Heimrecht, Verlegung, Vorsaison, zwei Eintraege, Geschwister, Kurzname. */
    const unsere = () => D.ligaSpieltage()[t.id].filter((x) => x.gast && (x.heim === L.liga.team || x.gast === L.liga.team));
    const wirE = () => { const z = unsere()[0]; return z.eigen ? (z.heim === L.liga.team ? z.einzel : z.einzel.split(':').reverse().join(':')) : null; };
    lg.gegner = 'Ganz andere Schreibweise';
    aus.schreibweise = unsere().length === 1 && wirE() === '10:6' && !L.tabelleAus(D.ligaSpieltage(), L.teams).zeilen.some((z) => z.team === lg.gegner);
    lg.gegner = gegner;
    {
      const rd = L.spieltage[t.id], k = rd.findIndex((x) => x.heim === t.heim && x.gast === t.gast), was = rd[k];
      rd[k] = Object.assign({}, was, { heim: was.gast, gast: was.heim });
      aus.heimrecht = unsere().length === 1 && wirE() === '10:6';
      const seite = unsere()[0].heim === L.liga.team ? 0 : 1;
      aus.heimrecht = aus.heimrecht && unsere()[0].partien.every((p) => /Unser Spieler/.test(p[seite]) || p[seite] === bekannt.name) && unsere()[0].partien.every((p) => /Gegner Nummer/.test(p[1 - seite]));
      rd[k] = Object.assign({}, was, { verschoben: true });
      aus.verlegt = wirE() === '10:6' && L.tabelleAus(D.ligaSpieltage(), L.teams).zeilen.find((z) => z.team === L.liga.team).spiele === vorTab.spiele + 1;
      rd[k] = was;
    }
    lg.tag = String(Number(t.tag.slice(0, 4)) - 1) + t.tag.slice(4);
    aus.vorsaison = !unsere()[0].eigen;
    lg.tag = t.tag;
    S.history.unshift({ id: 'abgebrochen', at: Date.now() + 1, lineup: [], settings: { start: 501, bestOf: 3 }, matches: matches.map((m, i) => Object.assign({}, m, { done: i === 0 })), liga: Object.assign({}, lg), namen });
    aus.zwei = wirE() === '10:6';
    S.history.shift();
    {
      const teile = bekannt.name.split(' '), nach = teile[teile.length - 1];
      const z = (x) => L.einzelranglisteAus(D.ligaSpieltage()).filter((y) => y.team === L.liga.team && y.name === x);
      const setz = (idx, n) => { namen[wir[idx]] = n; const p = S.profiles.find((x) => x.id === wir[idx]); p.name = n; p.voll = n; };
      setz(1, teile[0].charAt(0) + 'xx ' + nach);
      aus.geschwister = z(bekannt.name).length === 1 && z(teile[0].charAt(0) + 'xx ' + nach).length === 1;
      setz(1, 'Unser Spieler1');
      lg.typen[wir[2]] = 'neu'; setz(2, 'Neu ' + nach); setz(0, 'Ganz Anderer');
      aus.neu = z('Neu ' + nach).length === 1 && z(bekannt.name)[0].siege === bekannt.siege;
      delete lg.typen[wir[2]]; setz(2, 'Unser Spieler2');
      setz(0, teile[0]);
      aus.kurz = z(bekannt.name).length === 1 && z(bekannt.name)[0].siege > bekannt.siege && !z(teile[0]).length;
      setz(0, bekannt.name);
    }
    const heil = matches[3].legs; matches[3].legs = null;
    try { D.render(); aus.kaputt = !unsere()[0].eigen; } catch (e) { aus.kaputt = false; }
    matches[3].legs = heil;
    /* Sobald die Ligaleitung ein Ergebnis hat, gilt ihres. */
    const orig = L.spieltage[t.id], i = orig.findIndex((x) => x.heim === t.heim && x.gast === t.gast), alt = orig[i];
    orig[i] = Object.assign({}, alt, { einzel: '8:8', legs: '20:20' });
    aus.ligaleitung = !D.ligaSpieltage()[t.id].some((x) => x.eigen);
    orig[i] = alt;
    matches[15].done = false;
    aus.unfertig = !D.ligaSpieltage()[t.id].some((x) => x.eigen);
    const m = JSON.parse(merk); Object.assign(S, m); D.ui().ligaTab = 'plan'; D.save(); D.setScreen('setup');
    return aus;
  });
  check('Ergebnis, Legs und 16 Einzel stehen im Spieltag', r.ergebnis === '10:6' && r.partien === 16 && /^\d+:\d+$/.test(r.legs), JSON.stringify(r));
  check('Tabelle: ein Spiel und zwei Punkte mehr', r.spiele === 1 && r.punkte === 2, JSON.stringify(r));
  check('Einzelrangliste: dieselbe Person bleibt eine Zeile und bekommt ihre Siege dazu', r.eineZeile === 1 && r.mehr > 0, JSON.stringify(r));
  check('Gastspieler bleibt Gast, Highlights sind dabei', r.gast && r.hl > 0, JSON.stringify(r));
  check('die Tabelle sagt, dass das Ergebnis aus der App kommt', /unser Ergebnis aus der App/.test(r.text) && r.tabelle, r.text);
  check('mit Ergebnis der Ligaleitung gilt ihres', r.ligaleitung);
  check('ein unfertiges Ligaspiel zaehlt dort noch nicht', r.unfertig);
  check('andere Schreibweise des Gegners zaehlt nicht doppelt', r.schreibweise);
  check('getauschtes Heimrecht: wie die Ligaleitung, richtig herum', r.heimrecht);
  check('ein verlegtes, gespieltes Spiel zaehlt', r.verlegt);
  check('die Vorsaison zaehlt nicht', r.vorsaison);
  check('ein abgebrochener Eintrag verdeckt den fertigen nicht', r.zwei);
  check('gleicher Nachname und Anfangsbuchstabe: zwei Leute bleiben zwei', r.geschwister);
  check('wer nachgemeldet ist, wird niemandem aus dem Kader zugeschlagen', r.neu);
  check('ein Kurzname landet beim richtigen Kaderspieler', r.kurz);
  check('ein kaputter Eintrag legt nichts lahm', r.kaputt);
});

await gruppe('Ergebnisse eines Ligaspiels: lesbar statt acht Spalten (Julius, 26.11.)', async () => {
  for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(() => {
      const D = window.__dart, S = D.state(), merk = JSON.stringify({ history: S.history, profiles: S.profiles });
      const wir = ['ew0', 'ew1', 'ew2', 'ew3'], sie = ['eg0', 'eg1', 'eg2', 'eg3'], namen = {};
      wir.concat(sie).forEach((x, i) => { namen[x] = ['Lena Langername', 'Tobias Thomas', 'Michael Schmeiß', 'Dominik Uhl', 'Hans Gegnermann', 'Peter Pfeil', 'Sabine Doppel', 'Kurt Kurz'][i]; S.profiles.push({ id: x, name: namen[x].split(' ')[0], voll: namen[x], gast: i > 3, hidden: i > 3, hue: i * 40, created: 1 }); });
      const leg = (w) => ({ starter: w, winner: w, start: 501, visits: [{ p: w, s: 180, d: 3 }, { p: w, s: 180, d: 3 }, { p: w, s: 141, d: 3, c: true }] });
      const matches = Array.from({ length: 16 }, (_, i) => { const a = wir[i % 4], b = sie[(i + (i >> 2)) % 4], s = i < 10 ? a : b; return { id: 'em' + i, round: (i >> 2) + 1, p: [a, b], starter: a, legs: [leg(s), leg(s)], done: true, winner: s, at: 1 }; });
      S.history.unshift({ id: 'ergliga', at: Date.now(), lineup: wir.concat(sie), settings: { start: 501, bestOf: 3 }, matches, namen, liga: { terminId: 'st09', nr: 9, gegner: 'DCO', heim: true, wir, sie, heimSpieler: wir, gastSpieler: sie, typen: {}, abgeschlossen: 1 } });
      D.ui().summary = { kind: 'turnier', id: 'ergliga' }; D.setScreen('summary');
      const box = document.getElementById('summary-box');
      const namenZellen = [...box.querySelectorAll('.st-ltab .st-lwer')];
      const aus = {
        stand: [...box.querySelector('.st-stand').children].map((e) => e.textContent.trim()).join(' '),
        zeilen: namenZellen.length, voll: namenZellen.every((e) => e.scrollWidth <= e.clientWidth + 1 && !/…/.test(e.textContent)) && namenZellen.some((e) => e.textContent === 'Lena Langername'),
        schmal: namenZellen.every((e) => e.getBoundingClientRect().width >= 60),
        spiele: box.querySelectorAll('.st-paar').length, durchgaenge: box.querySelectorAll('.st-lkopf').length,
        breite: document.documentElement.scrollWidth <= innerWidth
      };
      const m = JSON.parse(merk); S.history = m.history; S.profiles = m.profiles; D.save(); D.setScreen('setup');
      return aus;
    });
    check(w + ' px: Endstand der Teams oben, acht Spielerzeilen mit vollen Namen, 16 Spiele in vier Durchgaengen',
      r.stand === 'Blink 180 10 : 6 DCO' && r.zeilen === 8 && r.voll && r.schmal && r.spiele === 16 && r.durchgaenge === 4 && r.breite, JSON.stringify(r));
  }
  await page.setViewportSize({ width: 1180, height: 820 });
});

await gruppe('Autodarts-Grossanzeige am breiten Monitor (Julius, 26.11.)', async () => {
  const lage = () => page.evaluate(() => { const g = document.getElementById('gross'); return { an: !!g && !g.hidden, text: g && !g.hidden ? g.innerText.replace(/\s+/g, ' ') : '', hell: !!document.querySelector('#gross .g-buehne.hell'), zurueck: !document.getElementById('gross-zurueck').hidden }; });
  await page.evaluate(() => {
    window.__adEcht = window.DartAutodarts;
    const D = window.__dart, S = D.state(), ids = D.activeProfiles().slice(0, 2).map((p) => p.id);
    window.__grossMerk = JSON.stringify({ game: S.game, hell: S.settings.hell });
    S.game = { id: 'gg', kind: 'quick', start: 501, bestOf: 3, p: ids, players: ids, starter: ids[0], legs: [{ starter: ids[0], start: 501, visits: [{ p: ids[0], s: 100, d: 3 }, { p: ids[1], s: 60, d: 3 }] }], done: false, started: true };
    D.ui().darts = []; D.ui().overlay = null; D.setScreen('game');
  });
  await page.setViewportSize({ width: 1720, height: 720 });
  check('ohne Autodarts: normales Spielbild', !(await lage()).an);
  await page.evaluate(() => { window.DartAutodarts = { an: () => true, lage: () => ({ farbe: 'gruen', text: 'Autodarts bereit' }), oeffnen() {} }; window.__dart.render(); });
  const a = await lage();
  check('mit Autodarts am breiten Monitor: Grossanzeige mit beiden Spielern, Rest und Zustand', a.an && /401/.test(a.text) && /441/.test(a.text) && /Autodarts bereit/.test(a.text) && /BEST OF 3/.test(a.text), a.text.slice(0, 300));
  await page.locator('#gross [data-action="gross-aus"]').click();
  check('„Eingabe“ blendet sie fuer Korrekturen aus, ein Knopf fuehrt zurueck', !(await lage()).an && (await lage()).zurueck);
  await page.locator('#gross-zurueck').click();
  check('zurueck zur Grossanzeige', (await lage()).an);
  await page.evaluate(() => { const D = window.__dart; D.state().settings.hell = 1; D.render(); });
  check('Darstellung hell', (await lage()).hell);
  /* Allein (Session, Julius 07.12.): Scheibe wie im Kaiwen, Aufnahme gross
     vor den letzten Aufnahmen, rechts Dieses Leg gegen Alle mit Pfeilen und
     die letzten sechs Legs von heute. */
  const solo = await page.evaluate(() => {
    const D = window.__dart, S = D.state(), id = D.activeProfiles()[0].id;
    S.settings.hell = 0;
    const leg = (arr) => ({ starter: id, winner: id, start: 501, visits: arr.map((x, i) => ({ p: id, s: x, d: 3, c: i === arr.length - 1 })) });
    const fertig = []; for (let i = 0; i < 8; i++) fertig.push(leg([100, 81, 140, 60, 80, 40]));
    S.game = { id: 'gso', kind: 'quick', session: true, start: 501, bestOf: 1, p: [id], players: [id], starter: id, done: false, started: true,
      legs: fertig.concat([{ starter: id, start: 501, visits: [{ p: id, s: 100, d: 3 }, { p: id, s: 60, d: 3 }, { p: id, s: 140, d: 3 }, { p: id, s: 100, d: 3 }] }]) };
    D.ui().darts = []; D.render();
    const g = document.getElementById('gross'), q = (x) => g.querySelectorAll(x);
    const vor = { kopf: [...q('.g-tab thead th')].map((e) => e.textContent).join('|'), pfeile: q('.g-tab .g-pf.hoch, .g-tab .g-pf.runter').length,
      diagramme: q('.g-diagramm').length, balken: q('.g-diagramm rect').length, live: q('.g-diagramm rect.g-live').length,
      kacheln: q('.g-kacheln .g-k').length, dunkel: q('.g-scheibe-rahmen .ck-dunkel').length, jetzt: q('.g-jetzt').length };
    D.spielDart(3, 20); const h1 = g.querySelector('.g-diagramm rect.g-live').getAttribute('height');
    D.spielDart(1, 1); const h2 = g.querySelector('.g-diagramm rect.g-live').getAttribute('height');
    const nach = { jetzt: (g.querySelector('.g-verlauf .g-jetzt') || {}).textContent, erstes: g.querySelector('.g-verlauf').firstElementChild.className, h1, h2 };
    D.ui().darts = []; D.render();
    return { vor, nach };
  });
  check('allein: Tabelle nur Dieses Leg und Alle, mit Pfeil', solo.vor.kopf === '|DIESES LEG|ALLE|' && solo.vor.pfeile >= 1, JSON.stringify(solo.vor));
  check('allein: ein Diagramm mit den letzten sechs Legs, das laufende live', solo.vor.diagramme === 1 && solo.vor.balken === 6 && solo.vor.live === 1, JSON.stringify(solo.vor));
  check('allein: drei Kaesten, Scheibe nur mit dem Ziel in Farbe', solo.vor.kacheln === 3 && solo.vor.dunkel >= 19 && solo.vor.jetzt === 0, JSON.stringify(solo.vor));
  check('allein: die Aufnahme zaehlt gross vorn in der Reihe hoch, der Balken bewegt sich mit', solo.nach.jetzt === '61' && /g-jetzt/.test(solo.nach.erstes) && solo.nach.h1 !== solo.nach.h2, JSON.stringify(solo.nach));
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForFunction(() => { const g = document.getElementById('gross'); return !g || g.hidden; }, null, { timeout: 3000 }).catch(() => {});
  check('am iPad (kein breiter Monitor) bleibt das normale Spielbild', !(await lage()).an, JSON.stringify([await page.evaluate(() => [innerWidth, innerHeight, window.__dart.state().screen])]));
  await page.evaluate(() => { const D = window.__dart, S = D.state(), m = JSON.parse(window.__grossMerk); window.DartAutodarts = window.__adEcht; S.game = m.game; S.settings.hell = m.hell; D.save(); D.setScreen('setup'); });
});

await gruppe('Handy-Block 2: GAME ON nur am Spieltag', async () => {
  await page.evaluate(() => {
    const D = window.__dart, S = D.state();
    S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.ui().ligaWahl = 'st05';
    D.save(); D.setScreen('liga'); D.ui().ligaTab = 'plan'; D.render();
  });
  check('die Karte zeigt den 5. Spieltag (24.11.)', (await textKlein('#liga-karte')).includes('spieltag 5 von'));
  await ligaHeute('2026-11-20');
  check('vor dem Spieltag: kein GAME ON', (await page.locator('#liga-karte [data-action="liga-spiel"]').count()) === 0);
  await ligaHeute('2026-11-24');
  check('am Spieltag selbst steht Game Day', (await page.locator('#liga-karte [data-action="liga-spiel"]').count()) === 1 &&
    (await textKlein('#liga-karte [data-action="liga-spiel"]')).includes('game day'));
  await ligaHeute('2026-11-25');
  check('danach: "Von Hand nachtragen" statt GAME ON', (await page.locator('#liga-karte [data-action="liga-spiel"]').count()) === 1 &&
    (await textKlein('#liga-karte [data-action="liga-spiel"]')).includes('nachtragen'));
  await ligaHeute('2026-10-01');
  await page.evaluate(() => { const D = window.__dart; D.ui().ligaWahl = null; D.setScreen('setup'); });
});

await gruppe('Live-Ticker (live.html): Handy, Browser, Fernseher, hell/dunkel, nur Ergebnisse, ohne Namen', async () => {
  /* Ein Ligaspiel wie am Spielabend: 16 Einzel, 9 fertig, zwei laufen
     (Scheibe 1 und 2), auf G4 wurde ab Einzel 12 G5 eingewechselt. */
  const wurzel = BASE.replace(/\/[^/]*$/, '');
  const EZ = [[0,0],[1,1],[2,2],[3,3],[0,1],[1,0],[2,3],[3,2],[2,0],[3,1],[1,2],[0,3],[3,0],[2,1],[0,2],[1,3]];
  const SCH = ['S1','S2','S1','S2','S1','S2','S1','S2','S2','S1','S1','S2','S1','S2','S2','S1'];
  const ERG = [[2,1],[0,2],[2,0],[1,2],[2,1],[2,0],[2,1],[0,2],null,[0,2]];
  const H = ['u_h1','u_h2','u_h3','u_h4'], G = ['g1','g2','g3','g4','g5'];
  const NAMEN = { u_h1: 'Lenas B.', u_h2: 'Dominik', u_h3: 'Tobi', u_h4: 'Julius', g1: 'René Mai', g2: 'Stefan Edelbauer', g3: 'Andreas Sedlbauer', g4: 'Florian Janetschko', g5: 'Stephan Uhrig' };
  const v = (p, s, extra) => Object.assign({ p, s, d: 3, b: false, c: false }, extra || {});
  const baue = (opt) => {
    const matches = EZ.map((pp, i) => ({ id: 'm' + i, round: Math.floor(i / 4) + 1, p: [H[pp[0]], i >= 11 && pp[1] === 3 ? 'g5' : G[pp[1]]], posPaar: pp.slice(), scheibe: SCH[i] }));
    const ergebnisse = {};
    ERG.forEach((e, i) => {
      if (!e) return;
      const m = matches[i], legs = [];
      for (let k = 0; k < e[0] + e[1]; k++) {
        const w = k < e[0] ? m.p[0] : m.p[1], l = w === m.p[0] ? m.p[1] : m.p[0];
        legs.push({ starter: m.p[k % 2], winner: w, visits: opt.erg ? [] : [v(w, i === 0 && k === 0 ? 180 : 140), v(l, 60), v(w, 140), v(l, 45), v(w, 100), v(l, 85), v(w, i === 4 && k === 0 ? 121 : 61, { c: true, dd: 16 })] });
      }
      ergebnisse[m.id] = { id: m.id, p: m.p, winner: e[0] > e[1] ? m.p[0] : m.p[1], done: true, legs, at: i };
    });
    const p8 = matches[8].p, p10 = matches[10].p;
    const live = opt.erg ? [] : [
      { matchId: 'm8', stand: { p: p8, starter: p8[0], start: 501, legs: [{ starter: p8[0], winner: null, visits: [v(p8[0], 100), v(p8[1], 60), v(p8[0], 85)] }], darts: [] }, alter: 0 },
      { matchId: 'm10', stand: { p: p10, starter: p10[0], start: 501, legs: [{ starter: p10[0], winner: null, visits: [v(p10[0], 140)] }], darts: [{ m: 3, n: 20, v: 60 }] }, alter: 0 }
    ];
    const namen = {};
    Object.keys(NAMEN).forEach((id) => { namen[id] = opt.ohne ? (id[0] === 'u' ? 'H' + id.slice(-1) : 'G' + id.slice(-1)) : NAMEN[id]; });
    return { status: 'offen', start: 501, bestOf: 3, ohneNamen: !!opt.ohne, namen, matches, ergebnisse, live, stand: Date.now(),
      liga: { terminId: 'st07', nr: 7, gegner: 'TSV Oberpframmern', heim: true, ort: 'Bar Sehnsucht', tag: '2027-01-12', uebung: false,
        wir: H, sie: G, heimSpieler: H, gastSpieler: G, nurErgebnis: !!opt.erg, ohneNamen: !!opt.ohne } };
  };
  apiMock['/api/zuschauer/tickerlive01'] = { turnier: baue({}) };
  apiMock['/api/zuschauer/tickererg001'] = { turnier: baue({ erg: true }) };
  apiMock['/api/zuschauer/tickeranon01'] = { turnier: baue({ ohne: true }) };
  const lfehler = [];
  const oeffne = async (w, h, schema, pfad) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: schema });
    const lp = await ctx.newPage();
    lp.on('pageerror', (e) => lfehler.push(String(e)));
    lp.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) lfehler.push(m.text()); });
    await lp.goto(wurzel + '/live.html' + pfad);
    await lp.waitForSelector('.lt [data-stand]', { timeout: 8000 });
    return lp;
  };
  const lage = (lp) => lp.evaluate(() => {
    const st = document.querySelector('[data-stand]').getBoundingClientRect();
    return { layout: document.body.dataset.layout, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      sh: document.documentElement.scrollHeight, ih: innerHeight, stand: document.querySelector('[data-stand]').textContent.replace(/\s/g, ''),
      standSichtbar: st.width > 0 && st.top >= 0 && st.bottom <= innerHeight, bg: getComputedStyle(document.body).backgroundColor,
      text: document.getElementById('ticker').innerText };
  });
  const HELL = 'rgb(246, 243, 241)', DUNKEL = 'rgb(13, 10, 11)';

  /* Handy */
  let lp = await oeffne(390, 844, 'light', '#tickerlive01');
  let l = await lage(lp);
  check('Handy (390): Handy-Ansicht, kein seitlicher Ueberlauf, Stand 5:4 oben sichtbar', l.layout === 'handy' && l.sw <= l.cw && l.stand === '5:4' && l.standSichtbar, JSON.stringify([l.layout, l.sw, l.cw, l.stand]));
  check('Handy: hell folgt dem Geraet', l.bg === HELL, l.bg);
  check('Handy: beide laufenden Einzel mit Rest, Scheibe 1 zuerst', (await lp.locator('.scheibe.live').count()) === 2 &&
    (await lp.locator('.scheibe.live .b-scheibe').first().innerText()).toLowerCase().includes('scheibe 1') &&
    (await lp.locator('.scheibe.live[data-einzel="9"] .b-rest').allInnerTexts()).join(',') === '316,441', (await lp.locator('.scheibe.live[data-einzel="9"] .b-rest').allInnerTexts()).join(','));
  check('Handy: wer dran ist, ist markiert; Ø und "zuletzt" stehen dabei', (await lp.locator('.scheibe.live[data-einzel="9"] .b-zeile.dran .b-name').innerText()).toLowerCase() === 'rené mai' &&
    /zuletzt 85/.test(await lp.locator('.scheibe.live[data-einzel="9"] .b-zeile').first().innerText()));
  check('Handy: laufende Darts zaehlen schon im Rest (140 + T20)', (await lp.locator('.scheibe.live[data-einzel="11"] .b-rest').allInnerTexts()).join(',') === '361,441',
    (await lp.locator('.scheibe.live[data-einzel="11"] .b-rest').allInnerTexts()).join(','));
  check('Handy: Ergebnisse (juengstes zuerst), Als Naechstes und Rekorde', (await lp.locator('.h-block.historie .k-ez').count()) === 5 &&
    (await lp.locator('.h-block.historie .k-ez .nr').first().innerText()) === '10' && (await lp.locator('.h-block.naechste .k-ez').count()) === 4 &&
    /Bester Average/.test(l.text) && /Höchste Aufnahme/.test(l.text));
  await lp.context().close();

  /* Browser hell und dunkel */
  lp = await oeffne(1180, 820, 'light', '#tickerlive01');
  l = await lage(lp);
  check('Browser (1180): Web-Ansicht, kein seitlicher Ueberlauf, Stand sichtbar', l.layout === 'web' && l.sw <= l.cw && l.stand === '5:4' && l.standSichtbar, JSON.stringify([l.layout, l.sw, l.cw]));
  check('Browser: hell', l.bg === HELL, l.bg);
  check('Browser: alle 16 Einzel in vier Durchgaengen, zwei LIVE mit Scheibe', (await lp.locator('.w-liste.alle .w-ez').count()) === 16 &&
    (await lp.locator('.w-liste.alle .durchgang').count()) === 4 && (await lp.locator('.w-liste.alle .chip.live').count()) === 2 &&
    (await lp.locator('.w-liste.alle .w-ez').nth(8).innerText()).includes('LIVE · S2'));
  check('Browser: Als Naechstes je Scheibe zwei, mit Scheibe', (await lp.locator('.w-liste.naechste .w-ez').count()) === 4 &&
    /S1/.test(await lp.locator('.w-liste.naechste').innerText()) && /S2/.test(await lp.locator('.w-liste.naechste').innerText()));
  check('Browser: 16 Punkte-Striche, Heim-Siege blau, zwei live', (await lp.locator('.pille').count()) === 16 && (await lp.locator('.pille.live').count()) === 2 &&
    (await lp.locator('.pille.heim').count()) === 5);
  check('Browser: Man of the Day, Highlights (180er, High Finish 121) und Statistik je Team', (await lp.locator('.motd-k').count()) === 2 &&
    /180er/.test(await lp.locator('.w-hl').innerText()) && /121/.test(await lp.locator('.w-hl').innerText()) &&
    (await lp.locator('.s-team').count()) === 2 && (await lp.locator('.s-zeile').count()) === 9);
  check('Browser: Verlauf mit den Darts, die gerade fliegen', /Dominik 140 · Andreas wirft: T20/.test(await lp.locator('.scheibe.live[data-einzel="11"] .b-verlauf').innerText()));
  await lp.context().close();
  lp = await oeffne(1180, 820, 'dark', '#tickerlive01');
  l = await lage(lp);
  check('Browser dunkel: folgt dem Geraet, Live-Karte mit weissem Rahmen', l.bg === DUNKEL &&
    (await lp.locator('.scheibe.live').first().evaluate((e) => getComputedStyle(e).boxShadow)).includes('rgb(255, 255, 255)'), l.bg);
  await lp.goto(wurzel + '/live.html?hell=1#tickerlive01');
  await lp.waitForSelector('.lt [data-stand]');
  check('?hell=1 erzwingt hell trotz dunklem Geraet', (await lage(lp)).bg === HELL);
  await lp.context().close();
  lp = await oeffne(768, 1024, 'light', '?hell=0#tickerlive01');
  l = await lage(lp);
  check('?hell=0 erzwingt dunkel; iPad hoch (768) ohne seitlichen Ueberlauf', l.bg === DUNKEL && l.layout === 'web' && l.sw <= l.cw, JSON.stringify([l.bg, l.sw, l.cw]));
  await lp.context().close();

  /* Fernseher */
  lp = await oeffne(1920, 1080, 'dark', '#tickerlive01');
  l = await lage(lp);
  check('Fernseher (1920x1080): TV-Ansicht ohne Scrollen, Stand sichtbar', l.layout === 'tv' && l.sw <= l.cw && l.sh <= l.ih && l.stand === '5:4' && l.standSichtbar,
    JSON.stringify([l.layout, l.sw, l.cw, l.sh, l.ih]));
  check('Fernseher: zwei Scheiben, Ergebnisse, Als Naechstes, Rekorde', (await lp.locator('.t-scheiben .scheibe.live').count()) === 2 &&
    (await lp.locator('.t-unten .t-spalte').count()) === 3 && /Rekorde des Abends/i.test(l.text));
  check('Fernseher: der Rahmen fuellt das Bild (zoom 1,3)', await lp.evaluate(() => {
    const r = document.querySelector('.tv-rahmen').getBoundingClientRect();
    return Math.abs(r.width - innerWidth) < 2 && Math.abs(r.height - innerHeight) < 2;
  }));
  check('Fernseher: Impressum-Fuss ausgeblendet', !(await lp.locator('.seiten-fuss').isVisible()));
  await lp.locator('[data-aktion="voll"]').click();
  l = await lage(lp);
  check('Vollbild: nur Stand und die beiden Scheiben, ohne Ueberlauf', (await lp.locator('.tv-rahmen.voll .v-scheibe.live').count()) === 2 &&
    (await lp.locator('.t-unten').count()) === 0 && l.sw <= l.cw && l.sh <= l.ih && l.standSichtbar);
  check('Vollbild: der Rest passt in seine Spalte', await lp.evaluate(() => [...document.querySelectorAll('.v-rest')].every((e) => e.scrollWidth <= e.clientWidth + 1)));
  await lp.locator('[data-aktion="voll"]').click();
  check('Vollbild wieder aus', (await lp.locator('.tv-rahmen.voll').count()) === 0 && (await lp.locator('.t-unten').count()) === 1);
  await lp.context().close();
  lp = await oeffne(1280, 800, 'light', '?tv=1#tickerlive01');
  l = await lage(lp);
  check('?tv=1 erzwingt die TV-Ansicht auch am Laptop, ohne Scrollen', l.layout === 'tv' && l.sw <= l.cw && l.sh <= l.ih && l.standSichtbar && l.bg === HELL);
  await lp.context().close();

  /* Aus der App (?app=1): am iPad die iPad-Seite des Entwurfs mit "Zurück",
     am Handy die Handy-Ansicht mit der Leiste "Zur App". */
  lp = await oeffne(1180, 820, 'dark', '?app=1&hell=1#tickerlive01');
  l = await lage(lp);
  check('App am iPad quer (?app=1): iPad-Ansicht ohne Scrollen, Stand sichtbar, hell per ?hell=1', l.layout === 'app' && l.sw <= l.cw && l.sh <= l.ih &&
    l.stand === '5:4' && l.standSichtbar && l.bg === HELL, JSON.stringify([l.layout, l.sw, l.cw, l.sh, l.ih, l.bg]));
  check('App: "Zurück" im Kopf fuehrt in die App, keine zweite Leiste, kein Impressum-Fuss', (await lp.locator('.t-kopf a.zurueck[href="index.html"]').isVisible()) &&
    !(await lp.locator('.zur-app').isVisible()) && !(await lp.locator('.seiten-fuss').isVisible()));
  check('App: zwei Scheiben nebeneinander, Ergebnisse, Als Naechstes, Rekorde', (await lp.locator('.app-rahmen .t-scheiben .scheibe.live').count()) === 2 &&
    (await lp.locator('.app-rahmen .t-spalte').count()) === 3 && await lp.evaluate(() => {
      const k = [...document.querySelectorAll('.t-scheiben .scheibe')].map((e) => e.getBoundingClientRect());
      return Math.abs(k[0].top - k[1].top) < 2;
    }));
  await lp.locator('[data-aktion="voll"]').click();
  l = await lage(lp);
  check('App-Vollbild: Stand und beide Scheiben, ohne Scrollen und Ueberlauf', (await lp.locator('.app-rahmen.voll .v-scheibe.live').count()) === 2 &&
    l.sw <= l.cw && l.sh <= l.ih && l.standSichtbar);
  await lp.locator('[data-aktion="voll"]').click();
  check('App-Vollbild wieder aus', (await lp.locator('.app-rahmen.voll').count()) === 0 && (await lp.locator('.app-rahmen .t-unten').count()) === 1);
  await lp.setViewportSize({ width: 820, height: 1180 });
  await lp.waitForFunction(() => !!document.querySelector('.app-rahmen.schmal'));
  l = await lage(lp);
  check('App am iPad hoch: untereinander, ohne seitlichen Ueberlauf, Stand oben', l.layout === 'app' && l.sw <= l.cw && l.standSichtbar && await lp.evaluate(() => {
    const k = [...document.querySelectorAll('.t-scheiben .scheibe')].map((e) => e.getBoundingClientRect());
    return k[1].top > k[0].bottom;
  }), JSON.stringify([l.sw, l.cw]));
  await lp.locator('[data-aktion="voll"]').click();
  l = await lage(lp);
  check('App-Vollbild hoch: kein Ueberlauf, Rest passt', l.sw <= l.cw && await lp.evaluate(() => [...document.querySelectorAll('.v-rest')].every((e) => e.scrollWidth <= e.clientWidth + 1)));
  await lp.setViewportSize({ width: 390, height: 844 });
  await lp.waitForSelector('.lt-handy');
  check('App am Handy (?app=1): Handy-Ansicht mit der Leiste "Zur App"', (await lp.locator('.zur-app').isVisible()) && (await lage(lp)).sw <= 390);
  await lp.context().close();
  lp = await oeffne(1180, 820, 'light', '?app=1#tickererg001');
  l = await lage(lp);
  check('App, nur Ergebnisse (LsLiveErg iPad): Durchgaenge und Wechsel ohne Scrollen, kein Vollbild-Knopf', l.layout === 'app' && (await lp.locator('.app-rahmen .e-runde').count()) === 4 &&
    (await lp.locator('.app-rahmen .wx-zeile').count()) === 1 && (await lp.locator('[data-aktion="voll"]').count()) === 0 && l.sh <= l.ih && l.sw <= l.cw);
  await lp.context().close();

  /* Nur Ergebnisse */
  lp = await oeffne(1180, 820, 'light', '#tickererg001');
  l = await lage(lp);
  check('Nur Ergebnisse (Browser): vier Durchgaenge mit Leg-Staenden, keine Scheiben-Karten', (await lp.locator('.e-runde').count()) === 4 &&
    (await lp.locator('.e-ez').count()) === 16 && (await lp.locator('.scheibe').count()) === 0 && /nur Ergebnisse/.test(l.text) && l.sw <= l.cw);
  check('Nur Ergebnisse: der Wechsel G4 → G5 steht da', (await lp.locator('.wx-zeile').count()) === 1 && (await lp.locator('.wx-zeile').innerText()).includes('G4 → G5') &&
    (await lp.locator('.wx-zeile').innerText()).includes('Stephan Uhrig'));
  await lp.setViewportSize({ width: 1920, height: 1080 });
  await lp.waitForSelector('.lt-tv.erg');
  l = await lage(lp);
  check('Nur Ergebnisse am Fernseher: ohne Scrollen', l.layout === 'tv' && l.sh <= l.ih && l.sw <= l.cw && l.standSichtbar);
  await lp.setViewportSize({ width: 390, height: 844 });
  await lp.waitForSelector('.lt-handy');
  l = await lage(lp);
  check('Nur Ergebnisse am Handy: Durchgaenge, kein Ueberlauf', (await lp.locator('.h-runde').count()) === 4 && l.sw <= l.cw);
  await lp.context().close();

  /* Live ohne Namen: der Server liefert Kennungen, der Ticker doppelt sie nicht */
  lp = await oeffne(390, 844, 'dark', '#tickeranon01');
  l = await lage(lp);
  check('Ohne Namen: keine Namen, nur Kennungen, keine doppelte Position', !/René|Dominik|Tobi|Lenas|Stephan/.test(l.text) && /\bH1\b/.test(l.text) &&
    (await lp.locator('.b-pos').count()) === 0 && (await lp.locator('.scheibe.live .b-name').first().innerText()) === 'H2');
  await lp.context().close();
  delete apiMock['/api/zuschauer/tickerlive01']; delete apiMock['/api/zuschauer/tickererg001']; delete apiMock['/api/zuschauer/tickeranon01'];
  check('Live-Ticker ohne JS-Fehler', lfehler.length === 0, lfehler.join(' | '));
});

await gruppe('Ligaspiel: Zaehlen nach Entwurf (Redesign Nov. 2026)', async () => {
/* Ein Ligaspiel im Zustand des Entwurfs: Einzel 5 (H1 gegen G2), Leg 2,
   Lena am Wurf mit Rest 141 (bzw. 40), Stefan mit 220. */
const lzBau = (o) => page.evaluate((o) => {
  const D = window.__dart, S = D.state(), U = D.ui();
  const W = ['lzt_h1', 'lzt_h2', 'lzt_h3', 'lzt_h4'], G = ['lzt_g1', 'lzt_g2', 'lzt_g3', 'lzt_g4'];
  if (!S.profiles.some((p) => p.id === 'lzt_h1')) {
    ['Lena Becker', 'Dominik Uhl', 'Tobias Thomas', 'Julius Klinzer'].forEach((n, i) => S.profiles.push({ id: W[i], name: 'LZ' + n.split(' ')[0], voll: n, hue: 20 + 60 * i, created: Date.now() }));
    ['René Mai', 'Stefan Edelbauer', 'Andreas Sedlbauer', 'Florian Janetschko'].forEach((n, i) => S.profiles.push({ id: G[i], name: n, voll: n, hue: 200 + 30 * i, gast: true, dauer: true, created: Date.now() }));
  }
  const E = [[0, 0], [1, 1], [2, 2], [3, 3], [0, 1], [1, 0], [2, 3], [3, 2], [2, 0], [3, 1], [1, 2], [0, 3], [3, 0], [2, 1], [0, 2], [1, 3]];
  const SB = ['S1', 'S2', 'S1', 'S2', 'S1', 'S2', 'S1', 'S2', 'S2', 'S1', 'S1', 'S2', 'S1', 'S2', 'S2', 'S1'];
  S.game = null;
  S.tour = { start: 501, bestOf: 3, players: W.concat(G), liga: { terminId: 'lztest', nr: 7, gegner: 'TSV Oberpframmern', heim: true, wir: W.slice(), sie: G.slice(),
    heimSpieler: W.slice(), gastSpieler: G.slice(), posH: W.slice(), posG: G.slice(), ort: 'Bar Sehnsucht', tag: '2027-01-12', finish: o.finish !== false, zeitVon: Date.now(), zeitBis: null, typen: {} } };
  S.matches = E.map((p, i) => ({ id: 'lzm' + i, round: Math.floor(i / 4) + 1, p: [W[p[0]], G[p[1]]], starter: null, posPaar: p.slice(), scheibe: SB[i], legs: [], done: false, winner: null, at: null }));
  const m = S.matches[4], L = m.p[0], St = m.p[1];
  const v = (p, s, x) => Object.assign({ p, s, d: 3, b: false, c: false, o: 0 }, x || {});
  m.starter = L;
  m.legs = [{ starter: L, start: 501, winner: null, visits: [] }];
  [60, 45, 100, 60, 41, 54].forEach((z, i) => { m.legs[0].visits.push(v(L, z)); m.legs[0].visits.push(v(St, [41, 60, 45, 26, 28, 81][i])); });
  if (o.rest40) { m.legs[0].visits.push(v(L, 60)); m.legs[0].visits.push(v(St, 0, { b: true, o: 60 })); m.legs[0].visits.push(v(L, 41)); m.legs[0].visits.push(v(St, 0, { b: true, o: 60 })); }
  S.current = m.id;
  S.settings.dartModeFrom = 0;
  S.settings.hell = o.hell ? 1 : 0;
  U.turnier = !!o.tast; S.settings.turnierModus = U.turnier ? 1 : 0;
  U.input = ''; U.overlay = null; U.menu = false; U.warnung = null; U.error = ''; U.lzArt = null; U.lzRein = null;
  S.screen = o.screen || 'game';
  D.render();
}, o);
const lzBesuche = () => page.evaluate(() => window.__dart.activeLeg(window.__dart.currentMatch()).visits.length);
const lzAmWurf = () => page.evaluate(() => { const D = window.__dart, m = D.currentMatch(); return D.activePlayer(D.activeLeg(m), m); });
const lzMeldung = () => page.evaluate(() => (document.querySelector('#lz-spiel .lz-meldung') || {}).textContent || '');
const lzAlt = await page.evaluate(() => ({ dmf: window.__dart.state().settings.dartModeFrom, hell: window.__dart.state().settings.hell }));

/* --- Normale Spiele bleiben, wie sie sind --- */
await lzBau({ hell: 1 });
await page.evaluate(() => { const S = window.__dart.state(); window.__lzLiga = S.tour.liga; delete S.tour.liga; window.__dart.render(); });
check('ohne Ligaspiel (Redesign 29.11.): dasselbe neue Spielbild, aber ohne Teamstand, Kopfzeile "Turnier"', await page.evaluate(() =>
  document.getElementById('screen-game').classList.contains('lz') && document.querySelectorAll('#lz-spiel .lz-karte').length === 2 &&
  !document.querySelector('#lz-spiel .lz-stand') && /^turnier · /i.test(document.querySelector('#lz-spiel .lz-zeile').textContent.trim())));
await page.evaluate(() => { const S = window.__dart.state(); S.tour.liga = window.__lzLiga; delete window.__lzLiga; window.__dart.render(); });
check('im Ligaspiel: eigenes Spielbild, die alten Behaelter leer', await page.evaluate(() =>
  document.getElementById('screen-game').classList.contains('lz') && document.querySelectorAll('#lz-spiel .lz-karte').length === 2 &&
  !document.querySelector('#scoreboard .pcard') && !document.querySelector('#quick-row button')));
check('hell gilt im Ligaspiel (Darstellung hell), die Flaeche ist hell', await page.evaluate(() =>
  document.documentElement.getAttribute('data-hell') === '1' && getComputedStyle(document.getElementById('lz-spiel')).backgroundColor === 'rgb(246, 243, 241)'));
check('Kopf nach Entwurf: Einzel, Scheibe, Best of, Startpunkte und der Teamstand', await page.evaluate(() => {
  const t = document.querySelector('#lz-spiel .lz-kopf').innerText.toLowerCase();
  return t.includes('einzel 5 von 16') && t.includes('scheibe 1') && t.includes('best of 3') && t.includes('501') && t.includes('oberpframmern');
}));
check('Karten: Name mit Bogen-Position, Legs, Schnitt, Rest, sechs Aufnahmen (die juengste vorn)', await page.evaluate(() => {
  const k = document.querySelectorAll('#lz-spiel .lz-karte');
  const a = k[0].innerText.toLowerCase();
  return k[0].classList.contains('aktiv') && !k[1].classList.contains('aktiv') && a.includes('lena b.') && a.includes('h1') &&
    k[1].innerText.includes('G2') && a.includes('legs') && a.includes('schnitt') && k[0].querySelector('.lz-rest').textContent === '141' &&
    k[0].querySelector('.lz-neu').textContent === '54' && k[0].querySelectorAll('.lz-alt span').length === 5;
}));
check('der Finish-Weg steht beim Spieler am Wurf und bucht per Tipp', await page.evaluate(() => {
  const w = document.querySelector('#lz-spiel .lz-karte.aktiv [data-action="finish-weg"]');
  return !!w && w.textContent.replace(/\s/g, '') === 'T20T19D12';
}));

check('auch mit "Einzel-Darts ab Rest 170" bleibt das Ligaspiel bei der Punkte-Eingabe', await page.evaluate(() => {
  const D = window.__dart, S = D.state(); S.settings.dartModeFrom = 170; D.ui().modeOverride = 'darts'; D.render();
  const ok = !document.querySelector('#lz-spiel.lz-darts') && !!document.querySelector('#lz-spiel .lz-tasten') && !document.querySelector('#lz-spiel [data-action="game-swap"]');
  S.settings.dartModeFrom = 0; D.ui().modeOverride = null; D.render();
  return ok;
}));

/* --- Ueber dem Rest: sofort ueberworfen, keine Rueckfrage (Julius 28.11.) - von Hand --- */
const okHand = '#lz-spiel .lz-tasten button[data-key="ok"]';
for (const z of ['1', '6', '0']) await page.locator(`#lz-spiel .lz-tasten button[data-key="${z}"]`).click();
await page.locator(okHand).click();
check('mehr als der Rest: OK bucht gleich ueberworfen, 0 Punkte, drei Darts, Rest wie vor der Aufnahme, keine Warnung', await page.evaluate(() => {
  const D = window.__dart, l = D.activeLeg(D.currentMatch()), v = l.visits[l.visits.length - 1];
  return l.visits.length === 13 && v.b === true && v.s === 0 && v.o === 160 && v.d === 3 && !v.c && D.ui().input === '' && !D.ui().warnung;
}) && (await rest(0)) === '141' && (await lzAmWurf()) === 'lzt_g2' && !(await lzMeldung()));
await page.locator('#lz-spiel .lz-tasten button[data-key="del"]').click();
check('Zurueck nimmt genau diese eine Aufnahme zurueck', (await lzBesuche()) === 12 && (await lzAmWurf()) === 'lzt_h1' && (await rest(0)) === '141');
await page.evaluate(() => { window.__dart.ui().input = ''; window.__dart.render(); });
for (const z of ['1', '9', '1']) await page.locator(`#lz-spiel .lz-tasten button[data-key="${z}"]`).click();
check('mehr als 180 von Hand: steht rot da, "Höchstens 180"', (await lzMeldung()).includes('Höchstens 180') &&
  await page.evaluate(() => window.__dart.ui().input === '191' && !!document.querySelector('#lz-spiel .lz-tipp.rot')));
await page.locator(okHand).click();
await page.waitForTimeout(300);
await page.locator(okHand).click();
check('und OK bucht sie nie', (await lzBesuche()) === 12 && (await rest(0)) === '141');
await page.evaluate(() => { window.__dart.ui().input = ''; window.__dart.render(); });

/* --- Mit Tastatur --- */
await page.setViewportSize({ width: 1180, height: 820 });
await lzBau({ tast: true });
check('mit Tastatur (iPad quer): zwei Karten nebeneinander, unten die Zahl, dunkel', await page.evaluate(() => {
  const k = document.querySelectorAll('#lz-spiel .lz-karte');
  return document.getElementById('lz-spiel').classList.contains('lz-tast') && k[0].getBoundingClientRect().top === k[1].getBoundingClientRect().top &&
    !!document.querySelector('#lz-spiel .lz-fuss .lz-strich') && document.documentElement.getAttribute('data-hell') === '0';
}));
await page.setViewportSize({ width: 390, height: 844 });
await page.keyboard.type('191');
check('Tastatur: 191 steht gleich rot mit "Höchstens 180"', (await lzMeldung()).includes('Höchstens 180') && (await lzMeldung()).includes('neu tippen'));
await page.keyboard.press('Enter');
check('Enter bucht sie nicht', (await lzBesuche()) === 12);
await page.keyboard.type('99');
check('neue Ziffer nach der Warnung faengt die Zahl neu an (ohne Loeschen)', await page.evaluate(() => window.__dart.ui().input === '99') && !(await lzMeldung()));
for (let i = 0; i < 2; i++) await page.keyboard.press('Backspace');
await page.keyboard.type('179'); await page.keyboard.press('Enter');
check('unmoegliche Summe: "179 ist nicht möglich" mit den anderen', (await lzMeldung()).includes('179 ist nicht möglich') && (await lzMeldung()).includes('163') && (await lzBesuche()) === 12);
await page.keyboard.type('16');
check('Loeschen korrigiert (Ziffer weg, Warnung weg)', await page.evaluate(() => window.__dart.ui().input === '16') && !(await lzMeldung()));
await page.keyboard.type('0'); await page.keyboard.press('Enter');
check('Tastatur: mehr als der Rest bucht mit dem ersten Enter ueberworfen, Rest bleibt 141, Gast am Wurf', await page.evaluate(() => {
  const D = window.__dart, l = D.activeLeg(D.currentMatch()), v = l.visits[l.visits.length - 1];
  return l.visits.length === 13 && v.b && v.o === 160 && v.s === 0;
}) && (await rest(0)) === '141' && (await lzAmWurf()) === 'lzt_g2' && !(await lzMeldung()));
await page.keyboard.press('Backspace');
check('Loeschen im leeren Feld nimmt genau sie zurueck', (await lzBesuche()) === 12 && (await lzAmWurf()) === 'lzt_h1');

/* --- Checkout: Doppel-Frage je nach Einstellung Finish-Anzeigen --- */
await lzBau({ tast: true, rest40: true, finish: true });
await page.keyboard.type('40'); await page.keyboard.press('Enter');
check('Checkout im Ligaspiel nach Entwurf: Leiste, 40, "Mit wie vielen Darts?"', await page.evaluate(() => {
  const ov = document.getElementById('overlay'), t = ov.innerText.toLowerCase();
  return ov.classList.contains('lz') && !ov.classList.contains('gross') && t.includes('7. spieltag') && t.includes('mit wie vielen darts') &&
    t.includes('d20 ist klar') && document.querySelectorAll('#overlay-card [data-action="co-darts"]').length === 3;
}));
await page.keyboard.press('Enter');
check('Enter ohne Wahl bucht nichts', await page.evaluate(() => window.__dart.ui().overlay && window.__dart.ui().overlay.type === 'checkout-darts') && (await lzBesuche()) === 16);
await page.keyboard.press('2');
check('mit Finish-Anzeigen: bei 2 Darts folgt "Auf welchem Doppel?", D20 vorgewaehlt', await page.evaluate(() => {
  const o = window.__dart.ui().overlay;
  return o && o.type === 'checkout-doppel' && o.dp === 20 && !!document.querySelector('#overlay-card .lz-dp-gross.an[data-d="20"]');
}));
await page.keyboard.press('ArrowRight');
check('Pfeil waehlt das naechste Doppel', await page.evaluate(() => window.__dart.ui().overlay.dp === 10));
await page.keyboard.press('Backspace');
check('Loeschen fuehrt zurueck zur Dartzahl (2 gewaehlt)', await page.evaluate(() => { const o = window.__dart.ui().overlay; return o && o.type === 'checkout-darts' && o.gew === 2; }));
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
check('Enter bestaetigt das Leg: 2 Darts auf D20', await page.evaluate(() => {
  const l = window.__dart.currentMatch().legs[0], v = l.visits[l.visits.length - 1];
  return v.c && v.d === 2 && v.dd === 20 && l.winner === 'lzt_h1';
}));
check('Leg gewonnen nach Entwurf: Rest, Darts, Doppel, Statistik, wer anwirft', await page.evaluate(() => {
  const t = document.getElementById('overlay-card').innerText;
  return window.__dart.ui().overlay.type === 'leg-done' && /leg an lena b\./i.test(t) && t.includes('40 Rest mit 2 Darts auf D20') &&
    t.includes('Average') && t.includes('Höchste Aufnahme') && t.includes('Leg 2 wirft Stefan Edelbauer an.');
}));
await page.keyboard.press('ArrowLeft');
check('nach links waehlt "Eingabe rückgängig"', await page.evaluate(() => /rückgängig/.test(document.querySelector('#overlay-card .wahl').textContent)));
await page.keyboard.press('Enter');
check('und nimmt den Checkout zurueck (ein Schritt)', (await lzBesuche()) === 16 && await page.evaluate(() => !window.__dart.ui().overlay && !window.__dart.currentMatch().legs[0].winner));
await page.evaluate(() => { window.__dart.ui().input = ''; window.__dart.render(); });
await page.keyboard.type('40'); await page.keyboard.press('Enter');
check('kein Knopf "Leg bestätigen" mehr (Julius 28.11.)', await page.evaluate(() => !document.querySelector('#overlay-card [data-action="co-ok"]')));
await page.keyboard.press('1');
check('die Taste 1 bucht sofort 1 Dart auf D20 (eindeutig), ohne Bestätigen', await page.evaluate(() => {
  const l = window.__dart.currentMatch().legs[0], v = l.visits[l.visits.length - 1];
  return v.c && v.d === 1 && v.dd === 20 && window.__dart.ui().overlay && window.__dart.ui().overlay.type !== 'checkout-darts';
}));

await lzBau({ tast: false, rest40: true, finish: false });
check('ohne Finish-Anzeigen: kein Finish-Weg im Spielbild', await page.evaluate(() => !document.querySelector('#lz-spiel .lz-weg')));
await typeScore(40);
check('ohne Finish-Anzeigen: kein "ist klar" in der Dartzahl-Frage', await page.evaluate(() => {
  const t = document.getElementById('overlay-card').innerText;
  return !t.includes('ist klar');
}));
await page.locator('#overlay-card [data-action="co-darts"][data-n="2"]').click();
check('ohne Finish-Anzeigen folgt nach der Dartzahl die Doppel-Frage (Julius 03.12.)', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; return !!o && o.type === 'checkout-doppel' && o.n === 2 && !!document.querySelector('#overlay-card [data-action="co-doppel"]');
}));
await page.locator('#overlay-card [data-action="co-doppel"]').first().click();
check('der Tipp aufs Doppel bucht 2 Darts mit Doppel', await page.evaluate(() => {
  const l = window.__dart.currentMatch().legs[0], v = l.visits[l.visits.length - 1];
  return v.c && v.d === 2 && !!v.dd;
}));
/* Julius 29.11.: geht das Finish nur mit drei Darts, entfaellt die Frage nach der Dartzahl. */
await lzBau({ tast: true, finish: true });
await page.keyboard.type('141'); await page.keyboard.press('Enter');
check('141 (nur mit 3 Darts): gleich „Auf welchem Doppel?“, keine Dartzahl-Frage', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; return !!o && o.type === 'checkout-doppel' && o.n === 3 && !document.querySelector('#overlay-card [data-action="co-darts"]');
}));
await page.locator('#overlay-card [data-action="co-doppel"]').first().click();
check('der Tipp aufs Doppel bucht 3 Darts', await page.evaluate(() => {
  const l = window.__dart.currentMatch().legs[0], v = l.visits[l.visits.length - 1];
  return v.c && v.d === 3 && !!v.dd && window.__dart.ui().overlay && window.__dart.ui().overlay.type === 'leg-done';
}));
await lzBau({ tast: true, finish: false });
await page.keyboard.type('141'); await page.keyboard.press('Enter');
check('ohne Finish-Anzeigen: 141 fragt gleich „Auf welchem Doppel?“', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; return !!o && o.type === 'checkout-doppel' && o.n === 3;
}));
await page.keyboard.press('Enter');
check('Enter bucht das vorgewaehlte Doppel, „Leg gewonnen“ steht', await page.evaluate(() => {
  const l = window.__dart.currentMatch().legs[0], v = l.visits[l.visits.length - 1], o = window.__dart.ui().overlay;
  return v.c && v.d === 3 && !!v.dd && !!o && o.type === 'leg-done';
}));
/* Julius 29.11.: Feiern im Ligaspiel im Standard aus, im Zahnrad bzw. am Game Day an. */
await page.waitForFunction(() => !document.getElementById('feier').classList.contains('an'), null, { timeout: 8000 }).catch(() => {});
await lzBau({ tast: true, finish: false });
await page.keyboard.type('60'); await page.keyboard.press('Enter');
await page.waitForTimeout(200);
check('Ligaspiel: im Standard keine Feier bei 60', await page.evaluate(() => !document.getElementById('feier').classList.contains('an') && window.__dart.state().tour.liga.feiern !== true));
await page.evaluate(() => { window.__dart.state().tour.liga.feiern = true; });
await page.keyboard.type('60'); await page.keyboard.press('Enter');
check('eingeschaltet feiert auch das Ligaspiel die 60', await page.waitForFunction(() => document.getElementById('feier').classList.contains('an'), null, { timeout: 3000 }).then(() => true).catch(() => false));
await page.evaluate(() => { window.__dart.state().tour.liga.feiern = false; });

/* --- Korrektur, Zwischenstand, Tastenbelegung --- */
await lzBau({});
await page.locator('#lz-spiel .lz-karte.aktiv button.lz-neu').click();
check('ein Tipp auf die letzte Aufnahme oeffnet "Aufnahme korrigieren" nach Entwurf', await page.evaluate(() =>
  window.__dart.ui().overlay.type === 'edit-visit' && document.getElementById('overlay').classList.contains('lz') &&
  document.getElementById('overlay-card').innerText.includes('Eingetragen waren 54 Punkte für Lena Becker.')));
for (const z of ['1', '9', '0']) await page.locator(`#overlay-card [data-editkey="${z}"]`).click();
check('mehr als 180: "Das wären 190 Punkte, mehr als 180."', (await text('#overlay-card')).includes('Das wären 190 Punkte, mehr als 180.'));
for (let i = 0; i < 3; i++) await page.locator('#overlay-card [data-editkey="del"]').click();
for (const z of ['4', '5']) await page.locator(`#overlay-card [data-editkey="${z}"]`).click();
await page.locator('#overlay-card [data-editkey="ok"]').click();
check('Übernehmen korrigiert 54 auf 45 (Rest 150)', !(await page.evaluate(() => window.__dart.ui().overlay)) && (await rest(0)) === '150');
await page.locator('#lz-spiel [data-action="lz-stand"]').click();
check('Tipp auf den Teamstand: Zwischenstand gross, mit dem laufenden Einzel', await page.evaluate(() => {
  const t = document.getElementById('overlay-card').innerText;
  return window.__dart.ui().overlay.type === 'team-stand' && !!document.querySelector('#overlay-card .lz-dlg-st') && /läuft gerade/i.test(t) && t.includes('150') && t.includes('220');
}));
await page.keyboard.press('Enter');
check('Enter schliesst ihn', await page.evaluate(() => !window.__dart.ui().overlay));
await page.locator('#lz-spiel [data-action="lz-info"]').click();
check('der Info-Knopf erklaert die Tastenbelegung', (await text('#overlay-card')).includes('Überworfen buchen') && (await text('#overlay-card')).includes('Teamstand groß zeigen'));
await page.keyboard.press('Escape');
check('Esc schliesst die Tastenbelegung', await page.evaluate(() => !window.__dart.ui().overlay));
await page.locator('#lz-spiel [data-action="game-fern"]').click();
check('der Wechsel zur Tastatur gleitet herein (Entwurf ZaehlenWechsel)', await page.evaluate(() =>
  document.getElementById('lz-spiel').classList.contains('lz-tast') && document.getElementById('lz-spiel').classList.contains('lz-rein-tast')));

/* --- Ausbullen: "Nicht da? w.o. werten" --- */
await lzBau({ screen: 'bulloff' });
await page.evaluate(() => { const D = window.__dart, S = D.state(); S.current = 'lzm5'; D.render(); });
check('Ausbullen im Ligaspiel nach Entwurf mit "Nicht da? w.o. werten"', await page.evaluate(() =>
  document.getElementById('screen-bulloff').classList.contains('lz') && !!document.querySelector('#lz-bo-fuss .lz-bo-wo') &&
  document.querySelectorAll('#bulloff-buttons [data-action="pick-starter"]').length === 2 && !document.querySelector('#bulloff-buttons .te-hint')));
check('Ausbullen-Reihenfolge: jeder bullt zweimal zuerst (vorne in der Ansicht) und zweimal als Zweiter, S1 und S2 gegengleich', await page.evaluate(() => {
  const D = window.__dart, S = D.state(), zuerst = {}, je = [];
  for (const m of S.matches) {
    S.current = m.id; D.render();
    const b = [...document.querySelectorAll('#bulloff-buttons [data-action="pick-starter"]')].map((x) => x.getAttribute('data-id'));
    if (b.length !== 2 || b.slice().sort().join() !== m.p.slice().sort().join()) return false;
    zuerst[b[0]] = (zuerst[b[0]] || 0) + 1; je.push(b[0] === m.p[0] ? 'H' : 'G');
  }
  S.current = 'lzm5'; D.render();
  const ids = S.tour.liga.wir.concat(S.tour.liga.sie);
  const paare = [0, 2, 4, 6, 8, 10, 12, 14].every((i) => je[i] !== je[i + 1]);
  return ids.every((id) => zuerst[id] === 2) && je[0] === 'H' && je[1] === 'G' && paare &&
    S.matches.every((m) => m.p[0].startsWith('lzt_h'));
}));
await page.locator('#lz-bo-fuss .lz-bo-wo').click();
check('der Link oeffnet den w.o.-Dialog fuer dieses Einzel', await page.evaluate(() => {
  const o = window.__dart.ui().overlay; return o && o.type === 'liga-kampflos' && o.id === 'lzm5';
}));
/* Ablauf-Dialog (LsWo): erst antippen, wer fehlt, dann W.O. WERTEN. */
await page.locator('#overlay-card [data-action="la-wo-wahl"]').nth(1).click();
await page.locator('#overlay-card [data-action="liga-kampflos-wer"]').first().click();
check('nach der Wertung geht es in die Uebersicht, das Einzel ist kampflos', (await visible('#screen-tournament')) && await page.evaluate(() => {
  const m = window.__dart.state().matches[5]; return m.done && m.kampflos;
}));

/* --- Hell und dunkel ohne Ueberlauf, Fingerziele mindestens 44 px --- */
for (const vp of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 1366, height: 1024 }]) {
  await page.setViewportSize(vp);
  /* Groessere iPads: alles waechst im selben Mass (Julius 28.11.), nie kleiner. */
  /* Das resize-Ereignis kommt nach setViewportSize nicht immer sofort an:
     auf den Wert warten statt einmal zu lesen (Kritik 28.11.). */
  check('Skalierung bei ' + vp.width + 'x' + vp.height, await page.waitForFunction((w) => {
    const z = getComputedStyle(document.documentElement).getPropertyValue('--t-zoom').trim();
    return w === 1366 ? z === '1.15' : (z === '' || z === '1');
  }, vp.width, { timeout: 3000 }).then(() => true).catch(() => false));
  for (const hell of [0, 1]) {
    for (const tast of [false, true]) {
      await lzBau({ hell, tast });
      const befund = await page.evaluate(() => {
        const box = document.getElementById('lz-spiel'), fehler = [];
        if (document.documentElement.scrollWidth > window.innerWidth + 1) fehler.push('Seite breiter als der Bildschirm');
        if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) fehler.push('Spielbild laeuft ueber ' + box.scrollWidth + 'x' + box.scrollHeight);
        document.querySelectorAll('#lz-spiel .lz-karte').forEach((k, i) => {
          if (k.scrollHeight > k.clientHeight + 1 || k.scrollWidth > k.clientWidth + 1) fehler.push('Karte ' + i + ' laeuft ueber');
        });
        const b = box.getBoundingClientRect();
        document.querySelectorAll('#lz-spiel button').forEach((k) => {
          const r = k.getBoundingClientRect();
          if (r.width < 44 || r.height < 44) fehler.push('Knopf ' + (k.getAttribute('data-key') || k.getAttribute('data-action') || k.textContent) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
          if (r.right > b.right + 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1) fehler.push('Knopf ausserhalb: ' + k.textContent);
        });
        return fehler;
      });
      check(`${vp.width}x${vp.height} ${hell ? 'hell' : 'dunkel'} ${tast ? 'Tastatur' : 'von Hand'}: kein Ueberlauf, Knoepfe ab 44 px`, befund.length === 0, befund.slice(0, 4).join('; '));
    }
  }
  await lzBau({ tast: true, rest40: true, hell: 1 });
  await page.keyboard.type('40'); await page.keyboard.press('Enter');
  await page.keyboard.press('2');
  const coBefund = await page.evaluate(() => {
    const d = document.querySelector('#overlay-card .lz-dlg'), r = d.getBoundingClientRect(), fehler = [];
    if (r.left < -1 || r.right > window.innerWidth + 1) fehler.push('Dialog breiter als der Bildschirm');
    d.querySelectorAll('button').forEach((k) => { const q = k.getBoundingClientRect(); if (q.height < 44 || q.width < 44) fehler.push(k.textContent + ' ' + Math.round(q.width) + 'x' + Math.round(q.height)); });
    return fehler;
  });
  check(`${vp.width}x${vp.height}: die Doppel-Frage passt, Knoepfe ab 44 px`, coBefund.length === 0, coBefund.slice(0, 4).join('; '));
}
await page.setViewportSize({ width: 390, height: 844 });

/* Aufraeumen */
await page.evaluate((alt) => {
  const D = window.__dart, S = D.state(), U = D.ui();
  U.overlay = null; U.turnier = false; U.input = ''; U.warnung = null;
  S.settings.turnierModus = 0; S.settings.dartModeFrom = alt.dmf; S.settings.hell = alt.hell;
  S.tour = null; S.matches = []; S.current = null; S.game = null;
  S.profiles = S.profiles.filter((p) => String(p.id).indexOf('lzt_') !== 0);
  S.lineup = D.activeProfiles().filter((p) => !p.gast).slice(0, 4).map((p) => p.id);
  D.setScreen('setup');
}, lzAlt);
});

await gruppe('Qualitaetscheck 07.12.: Light-Mode-Menue, Hunter-Treffer, Kaiwen hochkant', async () => {
  const vpQc = page.viewportSize();
  const hellAlt = await page.evaluate(() => window.__dart.state().settings.hell);
  const starte = async (modus) => {
    await page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.ui().menu = false; D.state().game = null; D.state().current = null; D.setScreen('setup'); });
    await page.locator(`[data-action="set-mode"][data-value="${modus}"]`).click();
    await reduceLineupToTwo();
    await page.locator('[data-action="start-game"]').click();
    await page.waitForTimeout(200);
    await bullOffGo();
    await page.waitForTimeout(200);
  };
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.evaluate(() => { const D = window.__dart; D.state().settings.hell = 1; D.state().settings.dartModeFrom = 170; D.save(); });
  /* X01-Menue hell: der gewaehlte Wert "Einzel-Darts ab Rest" ist nur ein Ring, keine dunkle Flaeche. */
  await starte('quick');
  await page.locator('.screen.active [data-action="game-menu"]:visible').first().click();
  await page.waitForTimeout(200);
  const gmFarbe = await page.evaluate(() => { const b = document.querySelector('#game-menu-eingabe .gm-ein-seg button.active[data-value="170"]'); if (!b) return null; const cs = getComputedStyle(b); return { bg: cs.backgroundColor, fg: cs.color, hell: document.documentElement.dataset.hell }; });
  check('X01-Menue hell: gewaehlte Grenze ohne dunkle Flaeche, Schrift dunkel', !!gmFarbe && gmFarbe.hell === '1' && gmFarbe.bg === 'rgba(0, 0, 0, 0)' && gmFarbe.fg !== 'rgb(255, 255, 255)', JSON.stringify(gmFarbe));
  await page.locator('#game-menu-overlay [data-action="game-menu-zu"]').click();
  /* Hunter: Darts mit Autodarts-Position stehen als Punkte auf der Scheibe, Darts ohne Position nicht. */
  await starte('hunter');
  await page.evaluate(() => { const D = window.__dart, g = D.state().game;
    g.throws.push({ n: 20, m: 1, ax: 0, ay: 0.7 }, { n: 20, m: 3, ax: 0.02, ay: 0.61 }, { n: 5, m: 1 }); D.save(); D.render(); });
  await page.waitForTimeout(200);
  const huPunkte = await page.evaluate(() => [...document.querySelectorAll('#hu-darts .hu-dart')].map((c) => ({ x: +c.getAttribute('cx'), y: +c.getAttribute('cy') })));
  const huR = (p) => Math.sqrt(p.x * p.x + p.y * p.y);
  check('Hunter: zwei Autodarts-Treffer als Punkte, der Dart ohne Position nicht', huPunkte.length === 2, JSON.stringify(huPunkte));
  check('Hunter: S20 im aeusseren Single-Ring (64-81), T20 im Triple-Ring (58-64), beide oben', huPunkte.length === 2 && huR(huPunkte[0]) > 64 && huR(huPunkte[0]) < 81 && huR(huPunkte[1]) >= 58 && huR(huPunkte[1]) <= 64 && huPunkte.every((p) => p.y < 0 && Math.abs(p.x) < 12), JSON.stringify(huPunkte));
  check('Hunter: nach dem dritten Dart bleibt die Aufnahme gedimmt stehen', await page.evaluate(() => document.getElementById('hu-darts').classList.contains('vorher')));
  /* Kaiwen hochkant (iPhone, iPad): Schnelltasten mind. 44 px, keine Ziffer ragt ueber ihre Taste. */
  await starte('kaiwen');
  for (const vp of [{ width: 390, height: 844 }, { width: 820, height: 1180 }]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(250);
    const kwBefund = await page.evaluate(() => {
      const fehler = [];
      document.querySelectorAll('#kw-quick button, #kw-pad-total .kw-keys button').forEach((b) => {
        const r = b.getBoundingClientRect();
        if (r.height < 44) fehler.push(b.textContent + ' nur ' + Math.round(r.height) + ' px hoch');
        if (b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) fehler.push(b.textContent + ' ragt ueber die Taste');
      });
      return fehler;
    });
    check(`Kaiwen ${vp.width}x${vp.height}: Tasten ab 44 px, Schrift passt`, kwBefund.length === 0, kwBefund.slice(0, 4).join('; '));
  }
  await page.setViewportSize(vpQc);
  await page.evaluate((h) => { const D = window.__dart; D.ui().overlay = null; D.ui().menu = false; D.state().game = null; D.state().current = null; D.state().settings.hell = h; D.save(); D.setScreen('setup'); }, hellAlt);
});

/* Neue App-Version (sw.js meldet sw-neue-version): im Setup still neu laden,
   mitten im Spiel nur eine Zeile, zurueck im Setup dann von selbst. Gibt es
   im Einzeldatei-Build nicht (kein Service Worker). */
await gruppe('Neue Version laedt von selbst', async () => {
  if (process.env.TARGET) return;
  const melden = (cache) => page.evaluate((c) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { typ: 'sw-neue-version', cache: c } })), cache);
  await page.evaluate(() => { try { sessionStorage.removeItem('dart-sw-neu-geladen'); } catch (e) {} window.__dart.ui().overlay = null; window.__dart.setScreen('setup'); window.__vorUpdate = 1; });
  await Promise.all([page.waitForEvent('load', { timeout: 10000 }), melden('dart-turnier-test1')]);
  await page.waitForFunction(() => window.__dart, null, { timeout: 10000 });
  check('im Setup: still neu geladen, keine Zeile', !(await page.evaluate(() => window.__vorUpdate)) && !(await visible('#neue-version')));
  /* Dieselbe Version nochmal: kein zweites automatisches Neuladen. */
  await page.evaluate(() => { window.__vorUpdate = 1; });
  await melden('dart-turnier-test1');
  await page.waitForTimeout(400);
  check('je Version hoechstens einmal automatisch', (await page.evaluate(() => window.__vorUpdate)) === 1 && await visible('#neue-version'));
  await page.evaluate(() => { document.getElementById('neue-version').remove(); });
  /* Mitten im Spiel: nur die Zeile. */
  await page.evaluate(() => { window.__dart.setScreen('stats'); window.__dart.ui().overlay = { type: 'hinweis', titel: 'x', text: 'y' }; window.__dart.render(); window.__vorUpdate = 2; });
  await melden('dart-turnier-test2');
  await page.waitForTimeout(400);
  check('mit offenem Dialog: nur die Zeile, kein Neuladen', (await page.evaluate(() => window.__vorUpdate)) === 2 && /nach dem Spiel/.test(await text('#neue-version')));
  await Promise.all([page.waitForEvent('load', { timeout: 10000 }), page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.render(); })]);
  await page.waitForFunction(() => window.__dart, null, { timeout: 10000 });
  check('Dialog zu: laedt dann von selbst', !(await page.evaluate(() => window.__vorUpdate)));
  await page.evaluate(() => { try { sessionStorage.removeItem('dart-sw-neu-geladen'); } catch (e) {} });
});

await gruppe('Spielende und Spielmenü nur mit der Tastatur (Julius 22.12.)', async () => {
  /* Ohne Fernsteuerung (so steht es mit Autodarts): "Glückwunsch" ging nur mit der Maus weiter. */
  await page.evaluate(() => { const D = window.__dart, S = D.state(); D.ui().overlay = null; D.ui().menu = false; D.ui().turnier = false; S.game = null; S.lineup = [D.activeProfiles()[0].id]; S.settings.feiern = 0; D.save(); D.setScreen('setup'); });
  await page.locator('[data-action="set-mode"][data-value="cricket"]').first().click();
  await page.locator('[data-action="start-game"]:visible').first().click();
  await page.waitForTimeout(300);
  await page.evaluate(() => { const D = window.__dart; [[3, 20], [3, 19], [3, 18], [3, 17], [3, 16], [3, 15], [2, 25], [1, 25]].forEach((w) => D.spielDart(w[0], w[1])); });
  await page.waitForTimeout(500);
  check('Cricket allein ausgemacht: Dialog offen, "Weiter zur Spielstatistik" ist markiert', await page.evaluate(() => (window.__dart.ui().overlay || {}).type === 'game-done' &&
    document.activeElement && document.activeElement.getAttribute('data-action') === 'open-summary'), await page.evaluate(() => JSON.stringify([(window.__dart.ui().overlay || {}).type, document.activeElement && document.activeElement.outerHTML.slice(0, 80)])));
  await page.keyboard.press('ArrowDown');
  check('Pfeil runter markiert "Letzten Dart zurück"', await page.evaluate(() => document.activeElement.getAttribute('data-action') === 'undo-game'));
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('Enter führt zur Spielstatistik', await page.evaluate(() => window.__dart.state().screen === 'summary' && !window.__dart.ui().overlay), await page.evaluate(() => window.__dart.state().screen));
  /* Spielmenü: links von "Weiterspielen" liegt "Spiel verlassen", nicht der breite Knopf darüber. */
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); D.save(); D.setScreen('setup'); });
  await page.locator('[data-action="set-mode"][data-value="finisher"]').first().click();
  await page.locator('[data-action="start-game"]:visible').first().click();
  await page.waitForTimeout(300);
  for (let i = 0; i < 3 && await page.evaluate(() => window.__dart.state().screen === 'bulloff'); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(200); }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowLeft');
  check('Finisher › Esc › Pfeil links: "Spiel verlassen" ist markiert', await page.evaluate(() => !!window.__dart.ui().menu && document.activeElement.getAttribute('data-action') === 'leave-game'),
    await page.evaluate(() => (document.activeElement.textContent || '').trim().slice(0, 40)));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('Enter verlässt das Spiel', await page.evaluate(() => window.__dart.state().screen === 'setup'), await page.evaluate(() => window.__dart.state().screen));
  /* Eigene Taste als Enter (Einstellungen › Tastatur): kommt als nachgebautes Ereignis und muss den markierten Knopf trotzdem drücken. */
  await page.evaluate(() => { window.__dart.ui().overlay = { type: 'hinweis', titel: 'Test', text: 'Nur ein Hinweis.' }; window.__dart.render(); });
  await page.waitForTimeout(150);
  const nachgebaut = await page.evaluate(() => { const el = document.activeElement; const imDialog = !!(el && el.closest && el.closest('#overlay') && el.tagName === 'BUTTON');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); return [imDialog, !window.__dart.ui().overlay]; });
  check('nachgebautes Enter drückt den markierten Knopf im Hinweis-Fenster', nachgebaut[0] && nachgebaut[1], JSON.stringify(nachgebaut));
  /* Setup: anliegende Knöpfe in einer Reihe werden nicht übersprungen. */
  await page.evaluate(() => { const D = window.__dart, S = D.state(); S.mode = 'quick'; S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id); D.save(); D.setScreen('setup'); });
  const reihe = await page.evaluate(() => { const k = Array.from(document.querySelectorAll('#karte-einstellungen .options')).map((o) => Array.from(o.querySelectorAll('button')).filter((b) => b.offsetParent)).filter((l) => l.length >= 3)[0];
    if (!k) return 'keine Reihe mit drei Knöpfen'; k[0].focus(); return k.length; });
  if (typeof reihe === 'number') {
    await page.keyboard.press('ArrowRight');
    check('Pfeil rechts geht in einer Reihe zum direkten Nachbarn', await page.evaluate(() => { const k = Array.from(document.querySelectorAll('#karte-einstellungen .options')).map((o) => Array.from(o.querySelectorAll('button')).filter((b) => b.offsetParent)).filter((l) => l.length >= 3)[0]; return document.activeElement === k[1]; }),
      await page.evaluate(() => (document.activeElement.textContent || '').trim()));
  } else check('Pfeil rechts geht in einer Reihe zum direkten Nachbarn', false, reihe);
});

await gruppe('Fehlerfreiheit', async () => {
check('keine JS-Fehler', errors.length === 0, errors.join(' | '));

});

await browser.close();
server.close();
console.log(`\n${failures === 0 ? 'Alle Tests bestanden' : failures + ' Test(s) fehlgeschlagen'}`);
process.exit(failures === 0 ? 0 : 1);
