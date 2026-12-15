/*
 * Durchstich-Test: zwei Accounts, ein gemeinsames Spiel, geteilte Statistik.
 *
 * Aufruf: node tests/konto.mjs
 *
 * Gespielt wird durch die echte Oberflaeche, angemeldet ueber die echten
 * Formulare, abgeglichen ueber den echten Server. Zwei Browser-Kontexte
 * stehen fuer zwei Geraete -- sie teilen sich nichts, auch keinen
 * localStorage.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { hashPassword } from '../server/lib/password.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.TEST_PORT) || 3198;
const BASIS = 'http://127.0.0.1:' + PORT;
const CODE = 'turnier-einladung';

let fehler = 0;
let geprueft = 0;

function group(titel) {
  console.log('\n' + titel);
}
function check(was, bedingung, zusatz) {
  geprueft++;
  if (bedingung) console.log('  ✓ ' + was);
  else {
    fehler++;
    console.log('  ✗ ' + was + (zusatz ? '  ' + zusatz : ''));
  }
}
/*
 * Eine Gruppe von Pruefungen. Wirft eine davon (Timeout, fehlender Knopf),
 * zaehlt das als ein roter Check, und die naechste Gruppe laeuft trotzdem --
 * frueher riss ein einziger Timeout die ganze Suite ab (Audit T-H1). Gruppen
 * bauen teils aufeinander auf (Konten, Spiele): dann duerfen Folgegruppen
 * rot werden, aber sichtbar, nicht als Absturz.
 */
async function gruppe(titel, fn) {
  group(titel);
  try {
    await fn();
  } catch (e) {
    check(titel + ' (Gruppe abgebrochen)', false, String((e && e.message) || e).split('\n').slice(0, 4).join(' | '));
  }
}

async function warteAufServer(proc) {
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('Server ist beim Start abgestuerzt.');
    try {
      const res = await fetch(BASIS + '/api/ping');
      if (res.ok) return;
    } catch (e) { /* noch nicht da */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server kam nicht hoch.');
}

/*
 * Ein Geraet: eigener Browser-Kontext, eigener localStorage.
 *
 * `altbestand` simuliert ein Geraet, auf dem schon vor der Anmeldepflicht
 * gespielt wurde -- genau Julius' Lage. Der Stand wird vor dem ersten Laden
 * hineingeschrieben, so wie ihn die App damals hinterlassen haette.
 */
async function geraet(browser, name, altbestand) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.__ligaHeute = "2026-10-01"; });   // fester Stichtag fuer den Spielplan
  if (altbestand) {
    await ctx.addInitScript((stand) => {
      localStorage.setItem('dart-turnier-v1', JSON.stringify(stand));
    }, altbestand);
  }
  /* Kuerzer als Playwrights 30 s: scheitert eine Gruppe, sollen die
     Folgegruppen nicht minutenlang an jedem Klick haengen. */
  ctx.setDefaultTimeout(10000);
  const page = await ctx.newPage();
  const fehlerLog = [];
  page.on('pageerror', (e) => fehlerLog.push(name + ': ' + e));
  // Seit 11.10.2026 liefert `/` die Webseite -- die App liegt unter /index.html.
  await page.goto(BASIS + '/index.html');
  await page.waitForFunction(() => !!window.__dart);
  return { name, ctx, page, fehlerLog };
}

/* mitZuordnung: nur wenn auf dem Geraet noch Profile mit eigener Historie
   liegen. Auf einem frischen Geraet gibt es nichts zuzuordnen -- die vier
   Startspieler sind dort schon weg, bevor der erste Bildschirm steht. */
async function registriere(g, anzeigename, email, passwort, mitZuordnung) {
  // Kein Klick auf die Navigation noetig: vor der Anmeldung ist sie aus, und
  // der Anmeldebildschirm steht ohnehin schon da.
  await g.page.waitForSelector('[data-action="konto-tab-register"]', { timeout: 10000 });
  await g.page.locator('[data-action="konto-tab-register"]').click();
  await g.page.locator('#konto-invite').fill(CODE);
  await g.page.locator('#konto-name').fill(anzeigename);
  await g.page.locator('#konto-email').fill(email);
  await g.page.locator('#konto-pass').fill(passwort);
  await g.page.locator('[data-action="konto-register"]').click();
  if (mitZuordnung) {
    await g.page.waitForSelector('[data-action="konto-zuordnung-speichern"]', { timeout: 10000 });
  } else {
    // Ohne Zuordnung geht es direkt in die App: die Schranke faellt.
    await g.page.waitForFunction(
      () => !document.body.classList.contains('gesperrt'), null, { timeout: 10000 });
  }
}

async function zuordnungUebernehmen(g) {
  await g.page.locator('[data-action="konto-zuordnung-speichern"]').click();
  await g.page.waitForSelector('#screen-einst .ei-karte [data-action="konto-logout"]', { timeout: 10000 });
}

/* Cricket zu zweit bis zum Sieg des ersten Spielers -- kuerzester echter
   Spielablauf, den die App kennt. */
async function cDart(page, label) {
  if (label === 'MISS') return page.locator('#cricket-grid [data-num="0"]').click();
  const mult = label[0] === 'T' ? 3 : label[0] === 'D' ? 2 : 1;
  const num = parseInt(label.replace(/^[TDS]/, ''), 10);
  return page.locator(`#cricket-grid button[data-num="${num}"][data-mult="${mult}"]`).click();
}

async function spieleCricket(page) {
  await page.locator('[data-action="set-mode"][data-value="cricket"]').click();
  await page.locator('[data-action="start-game"]').click();
  if (await page.locator('[data-action="start-order"]').count()) {
    await page.locator('[data-action="start-order"]').click();
  } else {
    await page.locator('#bulloff-buttons button').first().click();
  }
  await page.waitForSelector('#screen-cricket.active');

  await cDart(page, 'T20'); await cDart(page, 'T19'); await cDart(page, 'T18');
  for (const _ of [1, 2, 3]) await cDart(page, 'MISS');
  await cDart(page, 'T17'); await cDart(page, 'T16'); await cDart(page, 'T15');
  for (const _ of [1, 2, 3]) await cDart(page, 'MISS');
  await cDart(page, 'D25'); await cDart(page, 'S25');

  await page.locator('#overlay-card [data-action="open-summary"]').click();
  await page.locator('#summary-actions [data-action="finish-game"]').click();
}

/* Den Profil-Dialog oeffnen: seit die Aufstellung nur noch auswaehlt, geht
   das ueber "Profil" in der Navigation. Der Reiter fuehrt angemeldet direkt
   auf den eigenen Spielerausweis (#screen-profile), dort steht "Profil
   bearbeiten" -- dieselbe Maske wie unter Spieler. */
/* Laufende Spiele, Turniere und Ligaspiele stehen seit 29.11. im Reiter Online. */
async function zuOnline(g) {
  await g.page.evaluate(() => window.__dart.setScreen('online'));
  await g.page.waitForSelector('#screen-online.active', { timeout: 10000 });
}
/* Am Handy haben die Einstellungen keinen Hauptkopf: erst "Zurück". */
async function navSetup(g) {
  if (await g.page.evaluate(() => window.__dart.state().screen === 'einst')) await g.page.locator('#screen-einst .ei-zurueck').click();
  await g.page.locator('#nav [data-screen="setup"]').click();
}
async function einstBereich(g, bereich) {
  if (!(await g.page.evaluate(() => window.__dart.state().screen === 'einst'))) await g.page.locator('#nav-konto').click();
  await g.page.waitForSelector('#screen-einst.active .ei-bereich[data-value="' + bereich + '"]', { timeout: 10000 });
  await g.page.locator('#screen-einst .ei-bereich[data-value="' + bereich + '"]').click();
}
/* Seit 29.11.: Zahnrad -> Einstellungen › Profil, dort steht das Formular
   direkt; "Speichern" erscheint, sobald etwas geaendert ist. */
async function profilOeffnen(g) {
  await einstBereich(g, 'profil');
  await g.page.waitForSelector('#screen-einst [data-role="profile-name"]', { timeout: 10000 });
}

/* Eingabemodus ueber die Kopf-Knoepfe des Spielbilds (wie in tests/e2e.mjs):
   ⌨ (#game-fern) schaltet die Fernsteuerung/Tastatur, ⇄ (#game-swap)
   wechselt zwischen Punkten und Einzel-Darts. Den alten #mode-toggle mit
   data-mode gibt es seit dem Kopf-Umbau nicht mehr. */
async function modusAuf(page, ziel) {
  const sichtbar = (sel) => page.locator(sel).isVisible();
  /* Ligaspiel: eigenes Spielbild (#lz-spiel), die Knoepfe stehen in seinem Kopf. */
  if (await page.locator('#screen-game.lz.active').count()) {
    if (await page.locator('#lz-spiel.lz-tast').count()) await page.locator('#lz-spiel [data-action="game-fern"]').click();
    const lzIst = (await page.locator('#lz-spiel.lz-darts').count()) ? 'darts' : 'total';
    /* Seit dem Redesign 29.11. wechselt das Menue (•••) Punkte und Einzel-Darts. */
    if (lzIst !== ziel) { await page.locator('#lz-spiel [data-action="game-menu"]').click(); await page.locator('#game-menu-swap').click(); }
    return;
  }
  if (await sichtbar('#pad-key')) await page.locator('#game-fern').click();
  const ist = (await sichtbar('#pad-darts')) ? 'darts' : 'total';
  if (ist !== ziel) await page.locator('#game-swap').click();
}

/* GAME ON steht auf der Spieltag-Karte nur am Spieltag selbst (Handy-Block 2):
   zum Start stellt der Test den Stichtag auf den gewaehlten Termin und danach
   wieder auf den festen Stichtag zurueck (wie tests/e2e.mjs). */
async function ligaSpielStarten(page) {
  const tag = await page.evaluate(() => {
    const w = document.querySelector('#liga-liste .liga-spieltag.wahl');
    const t = window.LIGA_DATEN.liga.termine.find((x) => x.id === (w && w.getAttribute('data-id')));
    return t ? t.tag : null;
  });
  await page.evaluate((t) => { window.__ligaHeute = t; window.__dart.render(); }, tag);
  await page.locator('#liga-karte [data-action="liga-spiel"]').click();
  await page.evaluate(() => { window.__ligaHeute = "2026-10-01"; delete window.__dart.state().ligaTag; window.__dart.render(); });
  /* Konten ohne vollen Namen: die Aufstellung verlangt ihn (24.11.). */
  const f = page.locator('[data-role="liga-voll-vor"]');
  for (let i = 0; i < await f.count(); i++) {
    const id = await f.nth(i).getAttribute('data-id');
    const name = await page.evaluate((x) => window.__dart.profile(x).name, id);
    await f.nth(i).fill(name.slice(0, 20));
    await page.locator(`[data-role="liga-voll-nach"][data-id="${id}"]`).fill('Nachname');
  }
}

/* Den Nachmeldungs-Dialog weglegen, falls er nach einem Wechsel offen ist.
   Nach einem Wechsel bietet er nur "Nachmelden" (Name + Unterschrift) oder
   "Wechsel zuruecknehmen" -- beides wuerde den geprueften Wechsel veraendern,
   deshalb hier direkt am Zustand, wie es die App beim naechsten Laden ueber
   S.nmOffen selbst wieder aufnimmt. */
async function nachmeldungZu(g) {
  await g.page.evaluate(() => {
    const D = window.__dart, o = D.ui().overlay;
    if (o && o.type === 'nachmeldung') { D.ui().overlay = null; D.render(); }
  });
}

/* Punktzahl ueber das Zahlenfeld eintippen -- so wie am Board auch. */
async function typeScoreAuf(page, n) {
  /* Im Ligaspiel steht das Zahlenfeld im eigenen Spielbild. */
  const pad = (await page.locator('#screen-game.lz.active').count()) ? '#lz-spiel .lz-tasten' : '.keypad';
  for (const c of String(n)) await page.locator(pad + ' button[data-key="' + c + '"]').click();
  await page.locator(pad + ' button[data-key="ok"]').click();
}

/* Wartet bis zu `ms` auf eine Bedingung in der Seite und liefert true/false,
   statt zu werfen -- fuer Pruefungen, die ein Ergebnis abwarten. */
async function warteBis(page, fn, arg, ms) {
  return page.waitForFunction(fn, arg, { timeout: ms || 5000 }).then(() => true).catch(() => false);
}

/* Wartet, bis die Warteschlange leer ist (oder gibt auf). */
async function warteAufUpload(page, sekunden) {
  for (let i = 0; i < sekunden * 10; i++) {
    const offen = await page.evaluate(() => (window.DartSync ? window.DartSync.wartend() : 0));
    if (offen === 0) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-konto-'));
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DARTS_DB: path.join(tmp, 'test.db'),
      DARTS_INVITE_HASH: hashPassword(CODE),
      DARTS_SECURE_COOKIES: '0',
      DARTS_CLAIM_FRIST_MS: '3000',    // haengengebliebene Einzel: im Test nach 3 s statt 10 min
      DARTS_MAIL_AUSGABE: path.join(tmp, 'mails.jsonl'),   // Mails landen in einer Datei (Passwort-Link)
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (d) => process.stderr.write('  [server] ' + d));

  /* Browser: PW_CHROMIUM aus der Umgebung, sonst der Playwright-Standard.
     Der alte Windows-Pfad gilt nur noch als Rueckfall, wenn er wirklich da
     ist -- so laeuft die Suite auch in WSL oder auf dem Server. */
  const altPfad = path.join(
    os.homedir(),
    'AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe'
  );
  const browserPfad = process.env.PW_CHROMIUM || (fs.existsSync(altPfad) ? altPfad : '');
  let browser;

  try {
    await warteAufServer(proc);
    /* Die Fake-Kamera von Chromium liefert ein Testbild - so laesst sich die
       Kamera-Vorschau der Linse ohne echte Hardware pruefen. */
    const start = {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
    };
    if (browserPfad) start.executablePath = browserPfad;
    browser = await chromium.launch(start);

    const julius = await geraet(browser, 'Julius');
    const tobi = await geraet(browser, 'Tobi');
    /* Von mehreren Gruppen gebraucht -- deshalb ausserhalb der Gruppen. */
    let tobiId = null, juliusId = null, lenas = null;

    await gruppe('Ohne Anmeldung kommt niemand in die App', async () => {
      await julius.page.waitForSelector('[data-action="konto-login"]', { timeout: 10000 });
      check('Anmeldebildschirm steht sofort da', await julius.page.locator('#screen-konto').isVisible());
      check('Navigation ist aus', await julius.page.locator('#nav').isHidden());
      check('kein Blick aufs Turnier', await julius.page.locator('#screen-setup').isHidden());
      check('kein Blick auf die Rangliste', await julius.page.locator('#screen-stats').isHidden());
      check('kein Blick auf die Spieler', await julius.page.locator('#screen-players').isHidden());
      check('Schranke ist gesetzt', await julius.page.evaluate(() => document.body.classList.contains('gesperrt')));
      check('DartKonto vorhanden', await julius.page.evaluate(() => !!window.DartKonto));
      check('DartSync vorhanden', await julius.page.evaluate(() => !!window.DartSync));

    });
    await gruppe('Mannschaftslogo', async () => {
      await julius.page.waitForSelector('.konto-logo img');
      check('Logo steht über dem Login', await julius.page.locator('.konto-logo img').isVisible());
      /* `complete` allein reicht nicht – ein kaputtes Bild ist auch "complete".
         naturalWidth > 0 heisst: wirklich dekodiert. Das Bild laedt mit
         decoding="async", also darauf warten statt blind nachzuschauen. */
      const logoDa = await julius.page
        .waitForFunction(() => {
          const i = document.querySelector('.konto-logo img');
          return !!i && i.complete && i.naturalWidth > 0;
        }, null, { timeout: 10000 })
        .then(() => true)
        .catch(() => false);
      check('Logo ist wirklich geladen', logoDa);
      const iconAntwort = await julius.page.evaluate(async () => {
        const res = await fetch('icons/icon-192.webp');
        return { ok: res.ok, typ: res.headers.get('content-type') };
      });
      check('App-Icon wird ausgeliefert', iconAntwort.ok === true);
      check('mit richtigem Inhaltstyp', iconAntwort.typ === 'image/webp', String(iconAntwort.typ));
      const manifest = await julius.page.evaluate(async () => (await fetch('manifest.webmanifest')).json());
      check('Manifest trägt den App-Namen Okki Liga (Julius 04.12.)', manifest.short_name === 'Okki Liga', manifest.short_name);
      check('Manifest hat ein maskable-Icon',
        manifest.icons.some((i) => i.purpose === 'maskable'));

    });
    await gruppe('Impressum und Datenschutz', async () => {
      for (const [datei, titel] of [['impressum.html', 'Impressum'], ['datenschutz.html', 'Datenschutz']]) {
        const res = await fetch(BASIS + '/' + datei);
        const html = await res.text();
        check('/' + datei + ' liefert 200', res.status === 200, String(res.status));
        check('/' + datei + ' ist HTML', /^text\/html/.test(res.headers.get('content-type') || ''), res.headers.get('content-type'));
        check('/' + datei + ' trägt die Überschrift', html.includes('<h1>' + titel + '</h1>'));
        check('/' + datei + ' lädt nichts von fremden Servern',
          !/<(script|link|img)[^>]+(src|href)="https?:/i.test(html));
      }
      const seite = await (await fetch(BASIS + '/')).text();
      check('Webseite verlinkt das Impressum', /<a [^>]*href="impressum\.html"/.test(seite));
      check('Webseite verlinkt die Datenschutzerklärung', /<a [^>]*href="datenschutz\.html"/.test(seite));
      const live = await (await fetch(BASIS + '/live.html')).text();
      check('Live-Ticker verlinkt beides', /href="impressum\.html"/.test(live) && /href="datenschutz\.html"/.test(live));
      check('App zeigt die Links unter der Anmeldung',
        (await julius.page.locator('#screen-konto a[href="impressum.html"]').isVisible()) &&
        (await julius.page.locator('#screen-konto a[href="datenschutz.html"]').isVisible()));
      await julius.page.click('[data-action="konto-tab-register"]');
      check('Registrieren nennt die Datenschutzerklärung',
        await julius.page.locator('#konto-inhalt a[href="datenschutz.html"]').isVisible());
      await julius.page.click('[data-action="konto-tab-login"]');
    });
    await gruppe('Registrierung mit falschem Code', async () => {
      await julius.page.locator('[data-action="konto-tab-register"]').click();
      await julius.page.locator('#konto-invite').fill('falsch');
      await julius.page.locator('#konto-name').fill('Julius');
      await julius.page.locator('#konto-email').fill('julius@example.de');
      await julius.page.locator('#konto-pass').fill('turnierabend2026');
      await julius.page.locator('[data-action="konto-register"]').click();
      await julius.page.waitForTimeout(400);
      check('Fehlermeldung erscheint',
        (await julius.page.locator('#konto-meldung').textContent()).includes('Einladungscode'));
      check('kein Account angelegt', await julius.page.evaluate(() => !window.DartKonto.nutzer()));

    });
    await gruppe('Registrierung, beide Geräte', async () => {
      /*
       * Die vier Startspieler (Lenas, Tobi, Domi, Julius) sind ein Erbe aus der
       * Zeit ohne Login. Sobald ein Dart-Server antwortet, kommt der Kader von
       * dort – und niemand soll beim ersten Anmelden gefragt werden, welcher
       * von vier Erfundenen er ist.
       */
      check('die Startspieler sind schon vor dem Anmelden weg',
        (await julius.page.evaluate(() => window.__dart.state().profiles.length)) === 0,
        JSON.stringify(await julius.page.evaluate(() =>
          window.__dart.state().profiles.map((p) => p.name))));

      await registriere(julius, 'Julius', 'julius@example.de', 'turnierabend2026');
      check('kein Zuordnungs-Schirm auf einem frischen Gerät',
        (await julius.page.locator('[data-action="konto-zuordnung-speichern"]').count()) === 0);
      const nachher = await julius.page.evaluate(() => window.__dart.state().profiles);
      check('Julius ist jetzt ein Account',
        nachher.some((p) => p.name === 'Julius' && p.id.indexOf('u_') === 0));
      check('kein Profil doppelt',
        new Set(nachher.map((p) => p.id)).size === nachher.length);
      check('nur der eigene Account steht in der Liste', nachher.length === 1,
        'waren: ' + nachher.length);
      check('kein Gast dabei', nachher.filter((p) => p.gast).length === 0);

    });
    await gruppe('Nach der Anmeldung ist die App offen', async () => {
      check('Schranke ist gefallen',
        !(await julius.page.evaluate(() => document.body.classList.contains('gesperrt'))));
      check('Navigation ist da', await julius.page.locator('#nav').isVisible());
      check('Konto-Knopf sichtbar', await julius.page.locator('#nav-konto').isVisible());
      await navSetup(julius);
      check('Turnier-Bildschirm erreichbar', await julius.page.locator('#screen-setup').isVisible());

    });
    await gruppe('X01 mit 301, 501 und 701', async () => {
      check('Modus heisst X01',
        (await julius.page.locator('#mode-select button[data-value="501"]').textContent()).trim() === 'X01 Turnier');
      check('vier Startpunkte zur Wahl (201 bis 701)',
        (await julius.page.locator('[data-setting="start"] button').count()) === 4);
      await julius.page.locator('[data-setting="start"] button[data-value="701"]').click();
      check('701 laesst sich waehlen',
        (await julius.page.evaluate(() => window.__dart.state().settings.start)) === 701);
      await julius.page.reload();
      await julius.page.waitForFunction(() => !!window.__dart && !document.body.classList.contains('gesperrt'));
      check('701 uebersteht einen Neustart',
        (await julius.page.evaluate(() => window.__dart.state().settings.start)) === 701);
      await julius.page.locator('[data-setting="start"] button[data-value="501"]').click();

      await registriere(tobi, 'Tobi', 'tobi@example.de', 'dreifachzwanzig');
      check('Tobi ist angemeldet',
        await tobi.page.evaluate(() => window.DartKonto.nutzer().name === 'Tobi'));

    });
    await gruppe('Kollegen tauchen ohne Neuladen auf', async () => {
      // Nach dem Anmelden landet man im Turnier, nicht im Konto – also hin.
      await julius.page.locator('#nav-konto').click();
      await julius.page.evaluate(() => window.DartSync.jetzt());
      await julius.page.waitForTimeout(600);
      check('Julius sieht Tobis Account', await julius.page.evaluate(() =>
        window.DartKonto.roster().some((r) => r.name === 'Tobi')));
      tobiId = await julius.page.evaluate(() =>
        window.DartKonto.roster().find((r) => r.name === 'Tobi').id);
      juliusId = await julius.page.evaluate(() => window.DartKonto.nutzer().id);

      /*
       * Der Fehler vom 24.08.2026: Ein hochgeladenes Profilbild war nach dem
       * naechsten Abgleich weg. Es wurde nur lokal gespeichert, und
       * rosterInProfile() hat es danach mit dem leeren Serverwert ueberschrieben.
       */
    });
    await gruppe('Profilbild bleibt', async () => {
      await navSetup(julius);
      /* In der Aufstellung wird nur ausgewaehlt -- kein Stift neben irgendeinem
         Namen, auch nicht neben dem eigenen. Das Profil pflegt man im Konto. */
      check('in der Aufstellung gibt es keinen Bearbeiten-Knopf mehr',
        (await julius.page.locator('#roster .edit').count()) === 0);
      /* Das Zahnrad oeffnet angemeldet die Einstellungen (29.11.): Profil,
         Konto und Zugang, Team, Spiel, Mitteilungen, Darstellung. */
      await julius.page.locator('#nav-konto').click();
      await julius.page.waitForSelector('#screen-einst.active', { timeout: 10000 });
      check('das Zahnrad oeffnet die Einstellungen mit Profil, Konto und Mitteilungen',
        await julius.page.evaluate(() => {
          const b = [...document.querySelectorAll('#screen-einst .ei-bereich')].map((x) => x.getAttribute('data-value'));
          return window.__dart.state().screen === 'einst' && ['profil', 'konto', 'team', 'spiel', 'push', 'darst'].every((k) => b.includes(k)) &&
            !!document.querySelector('#screen-einst [data-role="profile-name"]');
        }));
      /* Darstellung hell/dunkel: eigener Bereich in den Einstellungen. */
      await julius.page.locator('#screen-einst .ei-bereich[data-value="darst"]').click();
      await julius.page.locator('#screen-einst [data-action="le-wert"][data-k="modus"][data-value="1"]').click();
      check('Darstellung hell in den Einstellungen umschaltbar', await julius.page.evaluate(() =>
        window.__dart.state().settings.hell === 1 && document.documentElement.getAttribute('data-hell') === '1' &&
        !!document.querySelector('#screen-einst [data-k="modus"][data-value="1"].active')));
      await julius.page.locator('#screen-einst [data-action="le-wert"][data-k="modus"][data-value="0"]').click();
      check('und zurueck auf dunkel', await julius.page.evaluate(() => window.__dart.state().settings.hell === 0));
      /* Angemeldete Geraete: die Liste kommt vom Server, dieses Geraet traegt seinen Namen. */
      await julius.page.locator('#screen-einst .ei-bereich[data-value="konto"]').click();
      await julius.page.waitForFunction(() => /Gerät/.test((document.querySelector('#screen-einst .ei-karte') || {}).textContent || '') &&
        !!(window.__dart.ui().einstGeraete && window.__dart.ui().einstGeraete.liste), null, { timeout: 10000 });
      check('Konto und Zugang: E-Mail, Passwort, Geraete mit diesem Geraet', await julius.page.evaluate(() => {
        const t = document.querySelector('#screen-einst .ei-karte').textContent;
        const g = window.__dart.ui().einstGeraete.liste;
        return t.includes('julius@example.de') && t.includes('Passwort') && g.some((x) => x.dieses);
      }));

      /* Weg seit dem Profil-Umbau: Flaeche "Profil bearbeiten" -> "Foto
         aendern" -> Flaeche "Foto anpassen" (Galerie = #avatar-input) ->
         "Uebernehmen" -> "Speichern". */
      await profilOeffnen(julius);
      await julius.page.locator('[data-action="pe-foto"]').click();
      await julius.page.waitForSelector('[data-action="foto-ok"]', { timeout: 10000 });
      await julius.page.locator('#avatar-input').setInputFiles({
        name: 'foto.png',
        mimeType: 'image/png',
        // 1x1-PNG; der Ausschnitt wird ohnehin auf 220x220 JPEG gebracht.
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64'
        )
      });
      await julius.page.waitForSelector('[data-action="foto-ok"]:not([disabled])', { timeout: 10000 });
      await julius.page.locator('[data-action="foto-ok"]').click();
      check('das Foto liegt im Entwurf der Bearbeiten-Flaeche',
        await warteBis(julius.page, () => {
          const d = window.__dart.ui().profilEdit;
          return !!(d && d.avatar);
        }));
      await julius.page.locator('[data-action="pe-speichern"]').click();
      await warteBis(julius.page, (id) => {
        const p = window.__dart.state().profiles.find((x) => x.id === id);
        return !!(p && p.avatar);
      }, juliusId);

      const bildLokal = await julius.page.evaluate((id) => {
        const p = window.__dart.state().profiles.find((x) => x.id === id);
        return p && p.avatar ? p.avatar.slice(0, 22) : null;
      }, juliusId);
      check('Bild ist lokal gespeichert', bildLokal === 'data:image/jpeg;base64', String(bildLokal));

      /*
       * Der Fehler vom 25.08.2026: hochgeladen, gespeichert, beim Server
       * angekommen -- und im Konto stand trotzdem weiter der leere Kreis. Die
       * Konto-Ansicht wird nur neu gebaut, wenn sich ihr Schluessel aendert,
       * und das Bild stand nicht darin. Geprueft wird deshalb hier, vor jedem
       * Neuladen: danach zeichnet die App ohnehin von vorn.
       */
      check('das Bild steht sofort im Profil der Einstellungen, ohne Neuladen',
        await julius.page.evaluate(() => {
          const kopf = document.querySelector('#screen-einst .ei-av .av');
          return !!kopf && (kopf.getAttribute('style') || '').indexOf('url(data:image') >= 0;
        }),
        await julius.page.evaluate(() => {
          const k = document.querySelector('#screen-einst .ei-av');
          return k ? k.innerHTML.slice(0, 80) : 'kein Bild';
        }));

      // Genau der Moment, in dem es vorher verschwunden ist.
      await julius.page.evaluate(() => window.DartSync.jetzt());
      await julius.page.waitForTimeout(1200);
      check('Bild überlebt den Abgleich', await julius.page.evaluate((id) => {
        const p = window.__dart.state().profiles.find((x) => x.id === id);
        return !!(p && p.avatar);
      }, juliusId));

      await julius.page.reload();
      await julius.page.waitForFunction(() => !!window.__dart && !document.body.classList.contains('gesperrt'));
      check('Bild überlebt einen Neustart', await julius.page.evaluate((id) => {
        const p = window.__dart.state().profiles.find((x) => x.id === id);
        return !!(p && p.avatar);
      }, juliusId));

      // Und es liegt wirklich beim Server, nicht nur im Browser.
      check('Bild ist beim Server angekommen', await julius.page.evaluate(async () => {
        const res = await fetch('/api/me', { headers: { 'X-Darts-App': '1' } });
        const d = await res.json();
        return !!(d.nutzer && d.nutzer.avatar);
      }));

      /*
       * Der Fehler vom 25.08.2026: hochgeladen, gespeichert, beim Server
       * angekommen -- und im Konto stand trotzdem weiter der leere Kreis. Die
       * Konto-Ansicht wird nur neu gebaut, wenn sich ihr Schluessel aendert,
       * und das Bild stand nicht darin.
       */


      check('Tobi sieht Julius mit Bild', await tobi.page.evaluate(async (id) => {
        await window.DartSync.jetzt();
        const p = window.__dart.state().profiles.find((x) => x.id === id);
        return !!(p && p.avatar);
      }, juliusId));

    });
    await gruppe('Julius schreibt für beide mit', async () => {
      await julius.page.evaluate(([a, b]) => {
        const S = window.__dart.state();
        S.lineup = [a, b];
        window.__dart.setScreen('setup');
      }, [juliusId, tobiId]);
      check('Aufstellung sind zwei Accounts',
        (await julius.page.evaluate(() => window.__dart.state().lineup)).length === 2);
      await spieleCricket(julius.page);
      check('Spiel liegt im Archiv',
        (await julius.page.evaluate(() => window.__dart.state().history.length)) === 1);
      check('Warteschlange wurde geleert', await warteAufUpload(julius.page, 10));

    });
    await gruppe('Tobi bekommt das Spiel auf sein Gerät', async () => {
      // Nach dem Anmelden steht man im Turnier, nicht im Konto -- also hin.
      await tobi.page.locator('#nav-konto').click();
      await tobi.page.evaluate(() => window.DartSync.jetzt());
      await tobi.page.waitForTimeout(1200);
      const tobiHist = await tobi.page.evaluate(() => window.__dart.state().history);
      check('Spiel ist angekommen', tobiHist.length === 1, 'Historie: ' + tobiHist.length);
      check('mit allen Würfen', tobiHist[0] && Array.isArray(tobiHist[0].throws) && tobiHist[0].throws.length > 0);
      check('Herkunft ist vermerkt', tobiHist[0] && tobiHist[0].von === 'Julius');
      const tobiCar = await tobi.page.evaluate(() => window.__dart.career());
      check('Tobis Karriere zählt das Spiel', tobiCar[tobiId] && tobiCar[tobiId].cricketGames === 1,
        JSON.stringify(tobiCar[tobiId] && tobiCar[tobiId].cricketGames));
      check('Julius steht bei Tobi als Sieger',
        tobiCar[juliusId] && tobiCar[juliusId].cricketWins === 1);

    });
    await gruppe('Ohne Netz wird weitergespielt', async () => {
      await julius.ctx.setOffline(true);
      await julius.page.evaluate(([a, b]) => {
        const S = window.__dart.state();
        S.lineup = [a, b];
        window.__dart.setScreen('setup');
      }, [juliusId, tobiId]);
      await spieleCricket(julius.page);
      check('zweites Spiel ist trotzdem gespeichert',
        (await julius.page.evaluate(() => window.__dart.state().history.length)) === 2);
      await julius.page.waitForTimeout(500);
      check('es wartet auf den Upload',
        (await julius.page.evaluate(() => window.DartSync.wartend())) === 1);
      check('die Statuszeile sagt das auch', await julius.page.locator('#sync-status').isVisible());

      await julius.ctx.setOffline(false);
      await julius.page.evaluate(() => window.DartSync.jetzt());
      check('nach der Rückkehr ins Netz geht es raus', await warteAufUpload(julius.page, 15));
      check('Statuszeile verschwindet wieder', await julius.page.locator('#sync-status').isHidden());

      await tobi.page.evaluate(() => window.DartSync.jetzt());
      await tobi.page.waitForTimeout(1200);
      check('auch das nachgereichte Spiel kommt bei Tobi an',
        (await tobi.page.evaluate(() => window.__dart.state().history.length)) === 2);

    });
    await gruppe('Abmelden', async () => {
      await einstBereich(tobi, 'konto');
      await tobi.page.locator('#screen-einst .ei-karte [data-action="konto-logout"]').click();
      await tobi.page.waitForSelector('[data-action="konto-login"]', { timeout: 10000 });
      check('Tobi ist abgemeldet', await tobi.page.evaluate(() => !window.DartKonto.nutzer()));
      check('die Schranke ist wieder da',
        await tobi.page.evaluate(() => document.body.classList.contains('gesperrt')));
      check('Navigation wieder aus', await tobi.page.locator('#nav').isHidden());
      check('seine Spiele bleiben auf dem Gerät',
        (await tobi.page.evaluate(() => window.__dart.state().history.length)) === 2);
      await tobi.page.reload();
      await tobi.page.waitForSelector('[data-action="konto-login"]', { timeout: 10000 });
      check('nach dem Neustart bleibt zu',
        await tobi.page.evaluate(() => document.body.classList.contains('gesperrt')));
      /* Anmeldeseite (13.12.): das zuletzt hier angemeldete Team steht oben,
         in einer schmalen Spalte statt ueber die volle Breite. */
      const kopf = await tobi.page.evaluate(() => ({
        team: JSON.parse(localStorage.getItem('darts.loginTeam') || 'null'),
        wort: document.querySelector('#konto-kopf .wort').textContent.trim(),
        titel: document.title
      }));
      check('das Gerät merkt sich das Team für die Anmeldeseite', !!(kopf.team && kopf.team.id && kopf.team.name), JSON.stringify(kopf.team));
      check('die Anmeldeseite zeigt den Teamnamen', kopf.team && kopf.wort === (kopf.team.kurz || kopf.team.name), kopf.wort);
      await tobi.page.setViewportSize({ width: 1366, height: 1024 });
      const breite = await tobi.page.evaluate(() => document.querySelector('#konto-inhalt .konto-karte').getBoundingClientRect().width);
      check('am iPad quer ist das Formular schmal (≤ 440 px)', breite > 300 && breite <= 440, String(breite));
      await tobi.page.setViewportSize({ width: 390, height: 844 });

    });
    await gruppe('Session übersteht einen Neustart der App', async () => {
      await julius.page.reload();
      await julius.page.waitForFunction(() => !!window.DartKonto && !!window.DartKonto.nutzer(), null, { timeout: 10000 });
      check('Julius ist noch angemeldet',
        await julius.page.evaluate(() => window.DartKonto.nutzer().name === 'Julius'));
      check('Zuordnung wird nicht nochmal verlangt',
        (await julius.page.evaluate(() => window.__dart.state().screen)) !== 'zuordnung');
      check('die Startspieler kommen auch nach dem Neustart nicht zurück',
        await julius.page.evaluate(() => !window.__dart.state().profiles
          .some((p) => ['Lenas', 'Domi'].indexOf(p.name) >= 0)));

      /*
       * Ein Gast ist der Besuch von heute Abend: kein Account, gehoert dem
       * Geraet, und nach dem Abend raeumt er sich selbst weg. Wer schon
       * geworfen hat, wird nur ausgeblendet -- geloescht stuende im Archiv
       * "Unbekannt".
       */
      /*
       * Das Lieblingsdoppel gehoert dem Account, nicht dem Geraet. Sonst
       * bekaeme Tobi Julius' Doppel vorgeschlagen, sobald Julius den Abend
       * mitschreibt -- und genau das ist der Normalfall.
       */
      /*
       * Die Doppel-Warnung meldete bisher jede Wiederholung derselben
       * Besetzung -- also den Normalfall. Gemeint war immer nur der Fall, dass
       * zwei Leute denselben Abend aufgeschrieben haben.
       */
      /*
       * Zwei Scheiben, zwei Geraete, ein Turnier. Julius legt es an, Tobi
       * sieht es ohne Einladung und uebernimmt eine andere Partie. Beide
       * Ergebnisse stehen danach bei beiden.
       */
    });
    await gruppe('Geteiltes Turnier an zwei Scheiben', async () => {
      await navSetup(julius);
      /* Drei Spieler, damit der Plan mehr als eine Partie hat -- und einer
         davon ein Gast, denn genau so sieht ein echter Abend aus. */
      const turnierGast = await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        const g = { id: 'gast-alfons', name: 'Alfons', avatar: null, hue: 40, created: Date.now(), gast: true };
        if (!S.profiles.some((p) => p.id === g.id)) S.profiles.push(g);
        S.lineup = S.profiles.filter((p) => !p.hidden).map((p) => p.id).slice(0, 3);
        S.matches = [];
        D.setScreen('setup');
        return g.id;
      });
      await julius.page.locator('[data-action="set-mode"][data-value="501"]').click();
      check('die Teilen-Einstellung ist angemeldet sichtbar',
        await julius.page.locator('#setting-geteilt').isVisible());
      await julius.page.locator('#setting-geteilt [data-value="1"]').click();
      await julius.page.locator('[data-action="start-game"]').click();
      await julius.page.waitForTimeout(900);
      check('Julius spielt ein geteiltes Turnier',
        await julius.page.evaluate(() => !!window.__dart.state().tour.geteilt));
      const sid = await julius.page.evaluate(() => window.__dart.state().tour.sid);
      check('es hat eine Kennung beim Server', !!sid);

      // Tobi meldet sich wieder an -- er war beim Abmelde-Test ausgeloggt.
      await tobi.page.locator('#konto-email').fill('tobi@example.de');
      await tobi.page.locator('#konto-pass').fill('dreifachzwanzig');
      await tobi.page.locator('[data-action="konto-login"]').click();
      await tobi.page.waitForFunction(() => !document.body.classList.contains('gesperrt'), null, { timeout: 10000 });
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(800);
      check('im Startbild steht eine Zeile zum Reiter Online', (await tobi.page.locator('#beitreten-box').isVisible()) &&
        /Turnier/.test(await tobi.page.locator('#beitreten-liste .beitreten-online').innerText()));
      await zuOnline(tobi);
      check('Tobi sieht das Turnier ohne Einladung, mit dem Namen dessen, der es angelegt hat',
        (await tobi.page.locator('#screen-online .on-laeuft').innerText()).includes('Julius'));
      await tobi.page.locator('[data-action="turnier-beitreten"]').click();
      await tobi.page.waitForTimeout(500);
      check('nach dem Beitreten steht er im Turnier',
        await tobi.page.evaluate((id) => window.__dart.state().tour.sid === id, sid));
      const planGleich = await tobi.page.evaluate(() => window.__dart.state().matches.map((m) => m.id).join(','));
      const planJulius = await julius.page.evaluate(() => window.__dart.state().matches.map((m) => m.id).join(','));
      check('beide haben denselben Spielplan', planGleich === planJulius, planGleich + ' vs ' + planJulius);
      /* Der Gast gehoert Julius' Geraet -- ohne seinen Namen im Plan stuende
         bei Tobi ueberall "Unbekannt". */
      check('der Gastspieler kommt mit Namen mit',
        await tobi.page.evaluate((id) => window.__dart.profile(id).name === 'Alfons', turnierGast));
      check('und ist bei Tobi als Gast markiert',
        await tobi.page.evaluate((id) => window.__dart.profile(id).gast === true, turnierGast));

      /* Julius nimmt die erste Partie. Tobi darf sie danach nicht mehr. */
      const ersteId = await julius.page.evaluate(() => window.__dart.state().matches[0].id);
      await julius.page.locator('#schedule .match-row [data-action="open-match"][data-id="' + ersteId + '"]').click();
      await julius.page.waitForTimeout(700);
      check('Julius ist in der Partie',
        (await julius.page.evaluate(() => window.__dart.state().screen)) !== 'tournament');
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich());
      await tobi.page.waitForTimeout(600);
      await tobi.page.evaluate(() => window.__dart.render());
      check('bei Tobi steht "läuft bei Julius"',
        (await tobi.page.locator('#schedule').innerText()).toLowerCase().replace(/\s+/g, ' ').includes('läuft bei julius'),   // CSS: Versalien, "bei …" in eigener Zeile
        (await tobi.page.locator('#schedule').innerText()).replace(/\n/g, ' | ') + ' // ' +
          await tobi.page.evaluate(() => JSON.stringify(window.__dart.state().matches.map((m) => ({ id: m.id, belegtVon: m.belegtVon || null, done: !!m.done })))));
      check('und kein Start-Knopf mehr dafuer',
        (await tobi.page.locator('#schedule .match-row [data-action="open-match"][data-id="' + ersteId + '"]').count()) === 0);

      /* Tobi nimmt eine andere Partie und spielt sie zu Ende. */
      const zweiteId = await tobi.page.evaluate(() => window.__dart.state().matches[1].id);
      await tobi.page.locator('#schedule .match-row [data-action="open-match"][data-id="' + zweiteId + '"]').click();
      await tobi.page.waitForTimeout(700);
      check('Tobi kommt in seine Partie',
        (await tobi.page.evaluate(() => window.__dart.state().screen)) !== 'tournament');
      // Bull-Off, dann ein Leg im Schnelldurchlauf.
      if (await tobi.page.locator('#bulloff-buttons button:not(.bo-mv)').count()) {
        await tobi.page.locator('#bulloff-buttons button:not(.bo-mv)').first().click();
      }
      await tobi.page.evaluate(() => {
        const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
        // Kuerzeste ehrliche Abkuerzung: Stand setzen, Checkout ueber die App.
        leg.visits.push({ p: m.p[0], s: 461, d: 9, b: false, c: false, o: 0 });
        leg.visits.push({ p: m.p[1], s: 0, d: 3, b: false, c: false, o: 0 });
        D.save(); D.render();
      });
      /* Rest 40: die App ist auf Einzel-Darts umgeschaltet, also D20 tippen. */
      await tobi.page.locator('#lz-spiel .lz-ed button.mult[data-mult="2"]').click();
      await tobi.page.locator('#lz-spiel .lz-ed button[data-num="20"]').click();
      if (await tobi.page.locator('#overlay-card [data-action="co-darts"]').count()) {
        await tobi.page.locator('#overlay-card [data-action="co-darts"]').first().click();
        if (await tobi.page.locator('#overlay-card [data-action="co-doppel"]').count()) await tobi.page.locator('#overlay-card [data-action="co-doppel"]').first().click();
        if (await tobi.page.locator('#overlay-card [data-action="co-ok"]').count()) await tobi.page.locator('#overlay-card [data-action="co-ok"]').click();
      }
      await tobi.page.waitForTimeout(900);
      check('Tobis Partie ist entschieden',
        await tobi.page.evaluate((id) => {
          const m = window.__dart.state().matches.find((x) => x.id === id);
          return !!(m && m.done);
        }, zweiteId));

      await julius.page.evaluate(() => window.DartSync.turnier.abgleich());
      await julius.page.waitForTimeout(600);
      check('Julius bekommt Tobis Ergebnis', await julius.page.evaluate((id) => {
        const m = window.__dart.state().matches.find((x) => x.id === id);
        return !!(m && m.done && m.winner);
      }, zweiteId));
      check('und es steht in seiner Tabelle', await julius.page.evaluate(() => {
        return window.__dart.standings().some((s) => s.won > 0);
      }));

      /* Aufraeumen: Turnier beenden und beide Geraete zurueck ins Setup, damit
         die folgenden Gruppen nicht in einer laufenden Partie starten. */
      await julius.page.evaluate(async () => {
        await window.DartSync.turnier.ende();
        const D = window.__dart, S = D.state();
        S.matches = []; S.tour = null; S.current = null; S.game = null;
        D.setScreen('setup');
      });
      await tobi.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        S.matches = []; S.tour = null; S.current = null; S.game = null;
        D.setScreen('setup');
      });
      check('danach steht das Turnier nicht mehr zum Beitreten', await julius.page.evaluate(async () => {
        const liste = await window.DartSync.turnier.offen();
        return liste.length === 0;
      }));

      /*
       * Ein stillgelegtes Konto verschwindet aus dem Kader. Sein Profil bleibt
       * liegen -- alte Spiele koennen noch darauf zeigen -- aber es gehoert
       * nicht mehr in die Aufstellung. Ohne das staende es dort fuer immer,
       * und aendern kann man es als Fremder ja auch nicht.
       */
    });
    await gruppe('Stillgelegte Konten verschwinden aus der Aufstellung', async () => {
      await julius.page.evaluate(() => {
        const S = window.__dart.state();
        S.profiles.push({ id: 'u_ehemaliger', name: 'Ehemaliger', avatar: null, hue: 10, created: Date.now() });
        window.__dart.save();
      });
      check('das Profil ist erst einmal da',
        await julius.page.evaluate(() => !!window.__dart.profile('u_ehemaliger')));
      await julius.page.evaluate(() => window.DartKonto.holeRoster());
      await julius.page.waitForTimeout(400);
      /* Ohne ein einziges Spiel haengt nichts daran -- dann fliegt das Profil
         ganz raus, statt als Karteileiche mit dem Vermerk "ausgeblendet"
         unter Spieler stehen zu bleiben. */
      check('ohne Spiele ist es ganz weg',
        await julius.page.evaluate(() =>
          !window.__dart.state().profiles.some((p) => p.id === 'u_ehemaliger')));
      check('und auch aus der Aufstellung raus',
        await julius.page.evaluate(() =>
          !window.__dart.state().lineup.includes('u_ehemaliger')));
      check('wer im Kader steht, bleibt unangetastet',
        await julius.page.evaluate((id) => !window.__dart.profile(id).hidden, tobiId));
      await julius.page.evaluate(() => {
        const S = window.__dart.state();
        S.profiles = S.profiles.filter((p) => p.id !== 'u_ehemaliger');
        window.__dart.save();
      });

    });
    await gruppe('Doppel-Warnung nur bei zwei Schreibern', async () => {
      const warnung = () => julius.page.evaluate(() => window.DartSync.langText());
      const setzeVerlauf = (eintraege) => julius.page.evaluate((liste) => {
        const S = window.__dart.state();
        S.sicherung = JSON.stringify(S.history);
        S.history = liste;
        window.__dart.save();
      }, eintraege);
      const jetztMs = Date.now();
      /* Vollstaendig geformte Eintraege: career() rechnet ueber die Historie,
         ein Eintrag ohne Wurfliste wuerde beim naechsten Zeichnen krachen. */
      const paar = (vonA, vonB) => [
        { id: 'd1', kind: 'cricket', at: jetztMs, players: ['x', 'y'], scoring: false, throws: [], winner: 'x', von: vonA },
        { id: 'd2', kind: 'cricket', at: jetztMs + 60000, players: ['y', 'x'], scoring: false, throws: [], winner: 'y', von: vonB }
      ].map((e) => (e.von ? e : (delete e.von, e)));

      await setzeVerlauf(paar(null, null));
      check('zwei Partien derselben Leute vom selben Schreiber: keine Warnung',
        !(await warnung()).includes('Achtung'), await warnung());
      await setzeVerlauf(paar(null, 'Tobi'));
      check('einmal selbst, einmal von Tobi: Warnung',
        (await warnung()).includes('Achtung'), await warnung());
      check('und sie sagt, worum es geht',
        (await warnung()).includes('von zwei Leuten aufgeschrieben'), await warnung());
      await setzeVerlauf(paar('Lenas', 'Tobi'));
      check('auch aus der Sicht eines Dritten',
        (await warnung()).includes('Achtung'), await warnung());
      await setzeVerlauf(paar('Tobi', 'Tobi'));
      check('zweimal von Tobi geholt heisst nicht doppelt eingetragen',
        !(await warnung()).includes('Achtung'), await warnung());
      await julius.page.evaluate(() => {
        const S = window.__dart.state();
        S.history = JSON.parse(S.sicherung);
        delete S.sicherung;
        window.__dart.save();
      });
      check('der echte Verlauf ist unversehrt zurueck',
        (await julius.page.evaluate(() => window.__dart.state().history.length)) > 0);

    });
    await gruppe('Eigene Finish-Wege reisen mit dem Account', async () => {
      /* Seit 15.12.2026 gibt es keine Lieblingsgruppe mehr: fuer alle gilt die
         uebliche Checkout-Tabelle, eigene Wege je Rest stehen in der
         Finish-Tabelle (p.finish.eigene) und gehoeren zum Account. */
      await navSetup(julius);
      await einstBereich(julius, 'spiel');
      await julius.page.waitForSelector('#screen-einst.active [data-action="profil-tabelle"]', { timeout: 10000 });
      check('Einstellungen › Spiel: Finish-Tabelle ja, Lieblingsgruppe und Ermitteln nein',
        (await julius.page.locator('#screen-einst [data-action="profil-gruppen"]').count()) === 0 &&
        (await julius.page.locator('#screen-einst [data-action="finish-ermitteln"]').count()) === 0);
      await julius.page.evaluate((id) => {
        const D = window.__dart, p = D.profile(id);
        p.finish = p.finish || { gruppen: [] };
        p.finish.eigene = { 81: 'T15 D18||' };
        p.finish.eigeneNr = (p.finish.eigeneNr || 0) + 1;
        window.DartKonto.profilGeaendert(id);
        D.save();
      }, juliusId);
      check('der eigene Weg ist beim Server angekommen', await warteBis(julius.page, async () => {
        const r = await fetch('/api/me', { headers: { 'X-Darts-App': '1' } });
        return JSON.stringify((await r.json()).nutzer.finish || {}).includes('T15 D18');
      }));
      /* Tobis Geraet ist an dieser Stelle abgemeldet – geprueft wird deshalb
         am Kader, den der Server ausliefert. */
      check('er steht im Kader, den alle anderen bekommen, und nur bei Julius', await julius.page.evaluate(async (id) => {
        const r = await fetch('/api/users', { headers: { 'X-Darts-App': '1' } });
        const kader = (await r.json()).nutzer;
        return JSON.stringify(kader.find((n) => n.id === id).finish || {}).includes('T15 D18') &&
          kader.filter((n) => n.id !== id).every((n) => !JSON.stringify(n.finish || {}).includes('T15 D18'));
      }, juliusId));
      check('fremde Profile gibt es hier gar nicht zu bearbeiten',
        (await julius.page.locator('#roster .edit').count()) === 0);
      await julius.page.evaluate((id) => {
        const D = window.__dart, p = D.profile(id);
        p.finish.eigene = {}; p.finish.eigeneNr = (p.finish.eigeneNr || 0) + 1;
        window.DartKonto.profilGeaendert(id); D.save();
      }, juliusId);
      check('und laesst sich wieder loeschen', await warteBis(julius.page, async () => {
        const r = await fetch('/api/me', { headers: { 'X-Darts-App': '1' } });
        return !JSON.stringify((await r.json()).nutzer.finish || {}).includes('T15 D18');
      }));

    });
    await gruppe('Gäste', async () => {
      await navSetup(julius);
      await julius.page.locator('#screen-setup [data-action="new-profile"]').click();
      await julius.page.locator('[data-role="profile-name"]').fill('Onkel Heinz');
      await julius.page.locator('[data-action="save-profile"]').click();
      const gastId = await julius.page.evaluate(() =>
        (window.__dart.state().profiles.find((p) => p.name === 'Onkel Heinz') || {}).id);
      check('von Hand angelegt heisst angemeldet: Gast',
        await julius.page.evaluate((id) => !!window.__dart.profile(id).gast, gastId));
      check('Gast trägt ein Abzeichen in der Aufstellung',
        (await julius.page.locator('.roster-item[data-id="' + gastId + '"] .gast-marke').count()) === 1);
      check('der eigene Account nicht',
        (await julius.page.locator('.roster-item[data-id="' + juliusId + '"] .gast-marke').count()) === 0);
      check('Gäste stehen unter den Accounts', await julius.page.evaluate((id) => {
        const ids = [...document.querySelectorAll('.roster-item')].map((e) => e.getAttribute('data-id'));
        return ids[ids.length - 1] === id;
      }, gastId));
      check('ein Gast landet nicht in "Wer ist wer?"',
        (await julius.page.locator('[data-action="konto-zuordnung-speichern"]').count()) === 0);

      /* Gaeste bearbeitet man unter Spieler -- dort steht die ganze Liste. */
      await julius.page.locator('#nav [data-screen="players"]').click();
      await julius.page.locator('.player-card[data-id="' + gastId + '"]').click();
      if (await julius.page.locator('#players-schnell').isVisible()) await julius.page.locator('#players-schnell [data-action="open-profile"]').click();
      await julius.page.locator('[data-action="edit-current-profile"]').click();
      check('ein Gast ohne Spiel lässt sich richtig löschen',
        (await julius.page.locator('[data-action="delete-profile"]').count()) === 1);
      await julius.page.locator('[data-action="ov-cancel"]').click();

      /* Abend vorbei: der Gast wurde vor mehr als zwölf Stunden angelegt und
         hat nie geworfen. Beim nächsten Start ist er weg. */
      await julius.page.evaluate((id) => {
        window.__dart.profile(id).created = Date.now() - 20 * 3600 * 1000;
        window.__dart.save();
      }, gastId);
      await julius.page.reload();
      await julius.page.waitForFunction(() => !!window.DartKonto && !!window.DartKonto.nutzer(), null, { timeout: 10000 });
      check('ein Gast ohne Spiel ist am nächsten Tag weg',
        await julius.page.evaluate((id) => !window.__dart.state().profiles.some((p) => p.id === id), gastId));

      /* Derselbe Ablauf, aber der Gast hat mitgespielt: dann darf er nicht
         verschwinden, sonst stuende in der Spielstatistik "Unbekannt". */
      await julius.page.locator('#screen-setup [data-action="new-profile"]').click();
      await julius.page.locator('[data-role="profile-name"]').fill('Tante Erna');
      await julius.page.locator('[data-action="save-profile"]').click();
      const ernaId = await julius.page.evaluate(() => {
        const S = window.__dart.state();
        const p = S.profiles.find((x) => x.name === 'Tante Erna');
        p.created = Date.now() - 20 * 3600 * 1000;
        S.history.unshift({
          id: 'gastspiel', kind: 'cricket', at: Date.now() - 19 * 3600 * 1000,
          players: [p.id], scoring: true, throws: [], winner: p.id
        });
        window.__dart.save();
        return p.id;
      });
      await julius.page.reload();
      await julius.page.waitForFunction(() => !!window.DartKonto && !!window.DartKonto.nutzer(), null, { timeout: 10000 });
      check('ein Gast mit Spiel bleibt erhalten',
        await julius.page.evaluate((id) => !!window.__dart.state().profiles.find((p) => p.id === id), ernaId));
      check('er ist aber ausgeblendet',
        await julius.page.evaluate((id) => window.__dart.profile(id).hidden === true, ernaId));
      check('und steht nicht mehr in der Aufstellung',
        (await julius.page.locator('.roster-item[data-id="' + ernaId + '"]').count()) === 0);
      check('sein Name steht weiterhin in der Historie',
        await julius.page.evaluate((id) => window.__dart.profile(id).name === 'Tante Erna', ernaId));
      // Aufraeumen, damit die folgenden Pruefungen auf ihren Zahlen bleiben.
      await julius.page.evaluate((id) => {
        const S = window.__dart.state();
        S.history = S.history.filter((e) => e.id !== 'gastspiel');
        S.profiles = S.profiles.filter((p) => p.id !== id);
        window.__dart.save();
      }, ernaId);

      /*
       * Das eigentliche Versprechen: was vor der Anmeldepflicht gespielt wurde,
       * geht nicht verloren. Drittes Geraet, auf dem schon ein Spiel liegt --
       * genau die Lage jedes Geraets, das die App vor den Accounts hatte.
       */
    });
    await gruppe('Spiele von vor der Anmeldung zaehlen weiter', async () => {
      const altbestand = {
        v: 2,
        screen: 'setup',
        settings: { start: 501, bestOf: 1, dartModeFrom: 170, cricketScoring: 1 },
        mode: '501',
        game: null,
        profiles: [
          { id: 'altlena', name: 'Lenas', avatar: null, hue: 145, created: 1 },
          { id: 'alttobi', name: 'Tobi', avatar: null, hue: 210, created: 2 }
        ],
        lineup: [],
        matches: [],
        current: null,
        history: [{
          id: 'altspiel1',
          kind: 'cricket',
          at: Date.now() - 86400000,
          players: ['altlena', 'alttobi'],
          scoring: true,
          // Lenas macht alles zu: 20-15 per Triple, dann Bull. Tobi wirft daneben.
          throws: [
            { n: 20, m: 3 }, { n: 19, m: 3 }, { n: 18, m: 3 },
            { n: 0, m: 0 }, { n: 0, m: 0 }, { n: 0, m: 0 },
            { n: 17, m: 3 }, { n: 16, m: 3 }, { n: 15, m: 3 },
            { n: 0, m: 0 }, { n: 0, m: 0 }, { n: 0, m: 0 },
            { n: 25, m: 2 }, { n: 25, m: 1 }
          ],
          winner: 'altlena'
        }]
      };
      lenas = await geraet(browser, 'Lenas', altbestand);
      check('Altbestand ist da', (await lenas.page.evaluate(() => window.__dart.state().history.length)) === 1);
      check('aber die App bleibt trotzdem zu',
        await lenas.page.evaluate(() => document.body.classList.contains('gesperrt')));
      check('nichts wartet auf Upload, solange niemand angemeldet ist',
        (await lenas.page.evaluate(() => window.DartSync.wartend())) === 0);

      await registriere(lenas, 'Lenas', 'lenas@example.de', 'einhundertachtzig', true);
      await zuordnungUebernehmen(lenas);
      check('das alte Spiel geht nach der Zuordnung raus', await warteAufUpload(lenas.page, 15));

      /* Tobi ist seit dem geteilten Turnier schon wieder angemeldet -- dann
         gibt es hier nichts auszufuellen. */
      if (await tobi.page.locator('#konto-email').isVisible()) {
        await tobi.page.locator('#konto-email').fill('tobi@example.de');
        await tobi.page.locator('#konto-pass').fill('dreifachzwanzig');
        await tobi.page.locator('[data-action="konto-login"]').click();
      }
      // Nach dem Anmelden faellt die Schranke und man landet im Turnier –
      // nicht mehr auf dem Konto-Bildschirm.
      await tobi.page.waitForFunction(
        () => !document.body.classList.contains('gesperrt'), null, { timeout: 10000 }
      );
      check('Anmelden bringt direkt in die App', await tobi.page.locator('#screen-setup').isVisible());
      await tobi.page.evaluate(() => window.DartSync.jetzt());
      await tobi.page.waitForTimeout(1500);
      check('Tobi bekommt auch das Spiel von vor Lenas Anmeldung',
        (await tobi.page.evaluate(() => window.__dart.state().history.length)) === 3,
        'Historie: ' + (await tobi.page.evaluate(() => window.__dart.state().history.length)));
      const tobiCar2 = await tobi.page.evaluate(() => window.__dart.career());
      check('und es zaehlt in seiner Karriere',
        tobiCar2[tobiId] && tobiCar2[tobiId].cricketGames === 3,
        String(tobiCar2[tobiId] && tobiCar2[tobiId].cricketGames));

      /*
       * Online-Spiel: Julius und Tobi stehen an zwei Scheiben und
       * telefonieren. Julius macht ein Schnelles Spiel online auf, Tobi
       * sieht es im Setup und steigt ein. Beide sehen jeden Wurf, beide
       * tragen ein -- und wer gegen einen veralteten Stand schreibt, bekommt
       * den gueltigen zurueck statt ihn zu ueberschreiben.
       */
    });
    await gruppe('Online-Spiel: Schnelles Spiel an zwei Orten', async () => {
      await julius.page.evaluate((tid) => {
        const D = window.__dart, S = D.state();
        S.game = null; S.matches = []; S.tour = null; S.current = null;
        S.lineup = [window.DartKonto.nutzer().id, tid];
        S.settings.start = 301; S.settings.dartModeFrom = 0;
        D.setScreen('setup');
      }, tobiId);
      await julius.page.locator('[data-action="set-mode"][data-value="quick"]').click();
      check('die Online-Einstellung ist im Schnellen Spiel sichtbar',
        await julius.page.locator('#settings-online').isVisible());
      await julius.page.locator('[data-action="set-mode"][data-value="501"]').click();
      check('im Turnier gibt es sie nicht',
        await julius.page.locator('#settings-online').isHidden());
      await julius.page.locator('[data-action="set-mode"][data-value="quick"]').click();
      await julius.page.locator('#settings-online [data-value="1"]').click();
      check('der Hinweis nennt, bei wem das Spiel auftauchen wird',
        (await julius.page.locator('#online-hint').innerText()).includes('Tobi'));
      await julius.page.locator('[data-action="start-game"]').click();
      await julius.page.waitForTimeout(900);
      check('Julius ist im Bull-Off', await julius.page.locator('#screen-bulloff').isVisible());
      const liveSid = await julius.page.evaluate(() => {
        const g = window.__dart.state().game;
        return g && g.online && !g.online.wartet ? g.online.sid : null;
      });
      check('das Spiel liegt beim Server', !!liveSid);

      /* Tobi ist im Setup -- der Takt dort findet das Spiel von allein. */
      await tobi.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        S.game = null; S.matches = []; S.tour = null; S.current = null;
        D.setScreen('setup');
      });
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(800);
      check('Tobi sieht das Online-Spiel ohne Einladung',
        await tobi.page.locator('#beitreten-box').isVisible());
      await zuOnline(tobi);
      const beitrittText = await tobi.page.locator('#screen-online .on-laeuft').innerText();
      check('als Schnelles Spiel von Julius',
        /schnelles (spiel|x01)/i.test(beitrittText) && beitrittText.includes('Julius'), beitrittText);
      await tobi.page.locator('[data-action="live-beitreten"]').click();
      await tobi.page.waitForTimeout(400);
      check('nach dem Mitspielen haengt Tobi am selben Spiel',
        await tobi.page.evaluate((id) => {
          const g = window.__dart.state().game;
          return !!(g && g.online && g.online.sid === id);
        }, liveSid));
      check('und steht wie Julius im Bull-Off', await tobi.page.locator('#screen-bulloff').isVisible());

      /* Julius wirft aus: er faengt an. Bei Tobi springt der Bildschirm um. */
      await julius.page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
      await julius.page.waitForTimeout(700);
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(300);
      check('Tobi landet im Spiel, sobald Julius den Anwurf gewaehlt hat',
        await tobi.page.locator('#screen-game').isVisible());
      check('die Kopfzeile sagt, mit wem es online laeuft',
        (await tobi.page.locator('#lz-spiel .lz-zeile').innerText()).toLowerCase().includes('online'),
        await tobi.page.locator('#lz-spiel .lz-zeile').innerText());

      /* Beide tippen Gesamtpunkte -- von frueheren Gruppen kann noch die
         Einzel-Dart-Eingabe eingestellt sein. */
      await modusAuf(julius.page, 'total');
      await modusAuf(tobi.page, 'total');
      await tobi.page.evaluate(() => { window.__dart.state().settings.dartModeFrom = 0; });

      /* Julius traegt 60 ein -- Tobi sieht den Rest. */
      await typeScoreAuf(julius.page, 60);
      await julius.page.waitForTimeout(700);
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(300);
      const tobiSieht = await tobi.page.evaluate(() => {
        const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
        return leg.visits.length === 1 && leg.visits[0].s === 60 && D.remainingIn(leg, m.p[0]) === 241;
      });
      check('Tobi sieht Julius’ Aufnahme und den Rest 241', tobiSieht);
      check('und es hat bei Tobi geklopft', await tobi.page.evaluate(() => !!window.__dart.ui().klopfen));
      await tobi.page.evaluate(() => { window.__dart.ui().klopfen = 0; });

      /* Tobi traegt fuer sich 100 ein -- Julius sieht es. */
      await typeScoreAuf(tobi.page, 100);
      await tobi.page.waitForTimeout(700);
      await julius.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await julius.page.waitForTimeout(300);
      const juliusSieht = await julius.page.evaluate(() => {
        const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
        return leg.visits.length === 2 && leg.visits[1].s === 100 && D.remainingIn(leg, m.p[1]) === 201;
      });
      check('Julius sieht Tobis Aufnahme und dessen Rest 201', juliusSieht);
      check('und bei Julius hat es geklopft', await julius.page.evaluate(() => !!window.__dart.ui().klopfen));
      check('bei Julius ist wieder Julius am Wurf', await julius.page.evaluate(() => {
        const D = window.__dart, m = D.currentMatch();
        return D.activePlayer(D.activeLeg(m), m) === m.p[0];
      }));

      /* Wer gegen einen alten Stand schreibt, verliert nichts Fremdes: Tobi
         tippt mit einer veralteten Version, der Server sagt "Julius war
         schneller", und Tobi uebernimmt den gueltigen Stand. */
      /* Tobis Stand von VOR Julius' naechster Aufnahme festhalten -- die
         Live-Verbindung wuerde ihn sonst sofort auffrischen. */
      await tobi.page.evaluate(() => { window.__alterStand = JSON.parse(JSON.stringify(window.__dart.state().game)); });
      await typeScoreAuf(julius.page, 41);            // Julius: 241 -> 200
      await julius.page.waitForTimeout(700);
      await tobi.page.evaluate(() => {
        // Tobi hat den letzten Stand noch nicht geholt und traegt trotzdem ein.
        const D = window.__dart, S = D.state();
        S.game = window.__alterStand;
        S.game.legs[0].visits.push({ p: S.game.p[1], s: 26, d: 3, b: false, c: false, o: 0 });
        D.save();
      });
      await tobi.page.waitForTimeout(900);
      await tobi.page.evaluate(() => { window.__dart.ui().klopfen = 0; });
      const tobiNachKonflikt = await tobi.page.evaluate(() => {
        const D = window.__dart, m = D.currentMatch(), leg = D.activeLeg(m);
        return { n: leg.visits.length, letzte: leg.visits[leg.visits.length - 1].s, overlay: D.ui().overlay && D.ui().overlay.type };
      });
      check('der veraltete Eintrag wird nicht uebernommen, der gueltige Stand schon',
        tobiNachKonflikt.n === 3 && tobiNachKonflikt.letzte === 41, JSON.stringify(tobiNachKonflikt));
      check('und Tobi bekommt gesagt, dass Julius schneller war',
        tobiNachKonflikt.overlay === 'hinweis');
      await tobi.page.locator('[data-action="ov-hinweis-zu"]').click();

      /* Zu Ende: Tobi checkt 201 nicht, Julius macht die 200 mit 180 und D10. */
      await typeScoreAuf(tobi.page, 60);              // Tobi: 201 -> 141
      await tobi.page.waitForTimeout(700);
      await julius.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await julius.page.waitForTimeout(300);
      await typeScoreAuf(julius.page, 180);           // Julius: 200 -> 20
      await julius.page.waitForTimeout(700);
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(300);
      await typeScoreAuf(tobi.page, 100);             // Tobi: 141 -> 41
      await tobi.page.waitForTimeout(700);
      await julius.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await julius.page.waitForTimeout(300);
      await modusAuf(julius.page, 'total');
      await typeScoreAuf(julius.page, 20);
      if (await julius.page.locator('#overlay-card [data-action="co-darts"]').count()) {
        await julius.page.locator('#overlay-card [data-action="co-darts"]').first().click();
        if (await julius.page.locator('#overlay-card [data-action="co-doppel"]').count()) await julius.page.locator('#overlay-card [data-action="co-doppel"]').first().click();
        if (await julius.page.locator('#overlay-card [data-action="co-ok"]').count()) await julius.page.locator('#overlay-card [data-action="co-ok"]').click();
      }
      await julius.page.waitForTimeout(900);
      check('Julius hat ausgemacht', await julius.page.evaluate(() => window.__dart.state().game.done));
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(300);
      check('Tobi sieht das Spielende samt Glueckwunsch an Julius',
        await tobi.page.evaluate(() => {
          const D = window.__dart, o = D.ui().overlay;
          return D.state().game.done && !!o && o.type === 'game-done';
        }));

      /* Julius speichert. Bei Tobi schliesst sich das Spiel von selbst und
         liegt genauso in der Statistik -- als ein Spiel, nicht als zwei. */
      await julius.page.locator('#overlay-card [data-action="open-summary"]').click();
      await julius.page.locator('#summary-actions [data-action="finish-game"]').click();
      await julius.page.waitForTimeout(600);
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(400);
      check('bei Tobi ist das Spiel danach zu und gespeichert',
        await tobi.page.evaluate((id) => {
          const S = window.__dart.state();
          return !S.game && S.history.some((h) => h.id === id);
        }, liveSid));
      check('Julius hat denselben Eintrag', await julius.page.evaluate((id) =>
        window.__dart.state().history.some((h) => h.id === id), liveSid));
      await tobi.page.evaluate(() => window.DartSync.jetzt());
      await julius.page.evaluate(() => window.DartSync.jetzt());
      await julius.page.waitForTimeout(1500);
      check('und in der Historie steht es genau einmal', await julius.page.evaluate((id) =>
        window.__dart.state().history.filter((h) => h.id === id).length === 1, liveSid));
      check('Julius hat den Sieg', await julius.page.evaluate((jid) =>
        window.__dart.career()[jid].won >= 1, juliusId));
      if (await tobi.page.locator('[data-action="ov-hinweis-zu"]').count()) {
        await tobi.page.locator('[data-action="ov-hinweis-zu"]').click();
      }

      /* Dieselbe Mechanik traegt jede freie Spielart: Cricket online, Tobi
         steigt ein, ein Dart von Julius kommt bei Tobi an, einer von Tobi bei
         Julius. */
    });
    await gruppe('Online-Spiel: Cricket an zwei Orten', async () => {
      await julius.page.evaluate((tid) => {
        const D = window.__dart, S = D.state();
        S.game = null; S.lineup = [window.DartKonto.nutzer().id, tid]; S.settings.online = 1;
        D.setScreen('setup');
      }, tobiId);
      await julius.page.locator('[data-action="set-mode"][data-value="cricket"]').click();
      check('die Online-Einstellung gibt es auch im Cricket',
        await julius.page.locator('#settings-online').isVisible());
      await julius.page.locator('[data-action="set-mode"][data-value="rtw"]').click();
      check('und im Round the World', await julius.page.locator('#settings-online').isVisible());
      await julius.page.locator('[data-action="set-mode"][data-value="cricket"]').click();
      await julius.page.locator('[data-action="start-game"]').click();
      await julius.page.waitForTimeout(900);
      await julius.page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
      await julius.page.waitForTimeout(700);
      const cricketSid = await julius.page.evaluate(() => {
        const g = window.__dart.state().game;
        return g && g.online && !g.online.wartet ? g.online.sid : null;
      });
      check('das Cricket liegt beim Server', !!cricketSid);
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(800);
      await zuOnline(tobi);
      check('Tobi sieht es als Cricket', /cricket/i.test(await tobi.page.locator('#screen-online .on-laeuft').innerText()));
      await tobi.page.locator('[data-action="live-beitreten"]').click();
      await tobi.page.waitForTimeout(600);
      check('Tobi steht im Cricket', await tobi.page.locator('#screen-cricket').isVisible());
      check('die Kopfzeile sagt online', (await tobi.page.locator('#cricket-sub').innerText()).toLowerCase().includes('online'));   // Kopfzeile in Versalien
      await cDart(julius.page, 'T20');
      await julius.page.waitForTimeout(700);
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(300);
      check('Julius’ T20 kommt bei Tobi an',
        await tobi.page.evaluate(() => window.__dart.state().game.throws.length === 1));
      await cDart(tobi.page, 'T19');
      await tobi.page.waitForTimeout(700);
      await julius.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await julius.page.waitForTimeout(300);
      check('Tobis T19 kommt bei Julius an',
        await julius.page.evaluate(() => window.__dart.state().game.throws.length === 2));
      /* Aufraeumen: Julius bricht ab, bei Tobi schliesst sich das Spiel. */
      await julius.page.evaluate(() => {
        const D = window.__dart; D.ui().overlay = { type: 'confirm-discard-game' }; D.render();
      });
      await julius.page.locator('[data-action="ov-discard-game"]').click();
      await julius.page.waitForTimeout(600);
      await tobi.page.evaluate(() => window.DartSync.live.abgleich().then((neu) => { if (neu) window.__dart.render(); }));
      await tobi.page.waitForTimeout(400);
      check('bei Tobi ist das abgebrochene Spiel weg',
        await tobi.page.evaluate(() => !window.__dart.state().game));
      if (await tobi.page.locator('[data-action="ov-hinweis-zu"]').count()) {
        await tobi.page.locator('[data-action="ov-hinweis-zu"]').click();
      }
      await julius.page.evaluate(() => { window.__dart.state().settings.online = 0; });
      await tobi.page.evaluate(() => { window.__dart.state().settings.online = 0; });

      /*
       * Kamera-Kopplung: Julius' iPad schaltet in den Kamera-Modus, Tobis
       * Geraet spielt das iPhone am Stativ (Fern-Eingabe, spaeter echte
       * Kamera-Erkennung). Zwei echte Browser-Kontexte, echter Server,
       * echtes SSE -- genau der Weg eines Spielabends.
       *
       * Die Kamera-Schicht ist zurzeit abgeschaltet (js/kamera.js wird in
       * index.html nicht geladen). Solange das so ist, prueft der Test nur,
       * dass sie wirklich weg ist; kommt sie zurueck, laeuft der Rest wieder.
       */
    });
    await gruppe('Konto selbst löschen', async () => {
      const weg = await geraet(browser, 'Weg');
      try {
        await registriere(weg, 'Wegzug', 'wegzug@example.de', 'abschied2026');
        await einstBereich(weg, 'konto');
        await weg.page.waitForSelector('#screen-einst.active [data-action="konto-loeschen"]', { timeout: 10000 });
        await weg.page.locator('#screen-einst [data-action="konto-loeschen"]').click();
        await weg.page.waitForSelector('#konto-loesch-pass', { timeout: 10000 });
        check('die Maske erklärt, was bleibt', (await weg.page.locator('#konto-inhalt').innerText()).includes('Ehemaliges Mitglied'));
        await weg.page.locator('#konto-loesch-pass').fill('falsch-falsch');
        await weg.page.locator('[data-action="konto-loeschen-ok"]').click();
        await weg.page.waitForFunction(() => /stimmt nicht/.test(document.getElementById('konto-inhalt').innerText), null, { timeout: 10000 });
        check('falsches Passwort: nichts passiert', await weg.page.evaluate(() => !!window.DartKonto.nutzer()));
        await weg.page.locator('#konto-loesch-pass').fill('abschied2026');
        await weg.page.locator('[data-action="konto-loeschen-ok"]').click();
        await weg.page.waitForSelector('[data-action="konto-login"]', { timeout: 10000 });
        check('danach abgemeldet mit Hinweis', (await weg.page.locator('#konto-inhalt').innerText()).includes('Konto ist gelöscht'));
        check('…auf dem Anmeldebild, die Einstellungen sind zu', await weg.page.evaluate(() =>
          document.getElementById('screen-konto').classList.contains('active') && !document.getElementById('screen-einst').classList.contains('active') &&
          document.getElementById('nav').classList.contains('hidden')));
        check('die Schranke ist zu', await weg.page.evaluate(() => document.body.classList.contains('gesperrt')));
        await weg.page.locator('#konto-email').fill('wegzug@example.de');
        await weg.page.locator('#konto-pass').fill('abschied2026');
        await weg.page.locator('[data-action="konto-login"]').click();
        await weg.page.waitForFunction(() => /stimm|falsch|nicht/i.test(document.getElementById('konto-inhalt').innerText), null, { timeout: 10000 });
        check('Anmelden geht nicht mehr', await weg.page.evaluate(() => !window.DartKonto.nutzer()));
        check('keine Skriptfehler', weg.fehlerLog.length === 0, weg.fehlerLog.join(' | '));
      } finally {
        await weg.ctx.close();
      }
    });
    const kameraAn = await julius.page.evaluate(() => !!window.DartKamera).catch(() => false);
    if (!kameraAn) await gruppe('Kamera-Kopplung ist abgeschaltet', async () => {
      check('kein Kamera-Knopf', (await julius.page.locator('[data-action="game-kamera"]').count()) === 0 ||
        await julius.page.locator('[data-action="game-kamera"]').isHidden());
      check('kein Koppeln-Link im Setup', (await julius.page.locator('[data-kamera="linse-auf"]').count()) === 0);
    });
    if (kameraAn) await gruppe('Kamera-Kopplung: iPhone als Fern-Eingabe', async () => {
      await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        S.game = null; S.matches = []; S.tour = null; S.current = null;
        S.lineup = D.activeProfiles().slice(0, 2).map((p) => p.id);
        S.mode = '501'; S.settings.start = 501; S.settings.bestOf = 1;
        D.setScreen('setup');
      });
      await julius.page.locator('[data-action="start-game"]').click();
      await julius.page.locator('#schedule .match-row .go:not(.wo)').first().click();
      await julius.page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
      check('der Kamera-Knopf ist mit Server sichtbar',
        (await julius.page.locator('[data-action="game-kamera"]').count()) > 0);
      await julius.page.locator('[data-action="game-kamera"]').click();
      await julius.page.waitForSelector('#kamera-dialog .code', { timeout: 10000 });
      const kameraCode = (await julius.page.locator('#kamera-dialog .code').innerText()).trim();
      check('der Koppel-Dialog zeigt einen 6er-Code', /^[A-Z2-9]{6}$/.test(kameraCode), kameraCode);
      await julius.page.locator('[data-kamera="dialog-zu"]').click();

      await tobi.page.evaluate(() => window.DartKamera.linse(''));
      await tobi.page.locator('#kamera-code').fill(kameraCode);
      await tobi.page.locator('[data-kamera="verbinden"]').click();
      await tobi.page.waitForSelector('#kamera-linse .grid', { timeout: 10000 });
      check('das iPhone zeigt die Fern-Eingabe', await tobi.page.locator('#kamera-linse .grid').isVisible());

      await tobi.page.locator('[data-kamera="mult"][data-m="3"]').click();
      await tobi.page.locator('[data-kamera="dart"][data-n="20"]').click();
      let dartKam = true;
      await julius.page.waitForFunction(() => {
        const u = window.__dart.ui();
        return u.darts.length === 1 && u.darts[0].v === 60;
      }, null, { timeout: 10000 }).catch(() => { dartKam = false; });
      check('die T20 vom iPhone steht auf dem iPad', dartKam);

      let standKam = true;
      await tobi.page.waitForFunction(() => {
        const el = document.querySelector('#kamera-linse .rest');
        return el && el.textContent === '441';
      }, null, { timeout: 10000 }).catch(() => { standKam = false; });
      check('das iPhone zeigt den neuen Rest 441', standKam);

      /* Der Chip auf dem iPad weiss, dass die Linse dran ist. */
      check('der Status-Chip meldet das iPhone verbunden',
        (await julius.page.locator('#kamera-chip').innerText()).includes('verbunden'));

      /* Ein offener Dialog blockiert Kamera-Darts genauso wie Fingertipps -
         sonst wuerde ein Phantom-Dart ins gerade gewonnene Leg gebucht. */
      await julius.page.evaluate(() => { window.__dart.ui().overlay = { type: 'test-riegel' }; });
      await tobi.page.locator('[data-kamera="dart"][data-n="5"]').click();
      let abgelehnt = true;
      await tobi.page.waitForFunction(() => {
        const n = document.querySelector('#kamera-linse .notiz');
        return n && n.textContent.length > 0;
      }, null, { timeout: 10000 }).catch(() => { abgelehnt = false; });
      check('bei offenem Dialog lehnt das iPad ab und die Linse erfaehrt es', abgelehnt);
      check('gebucht wurde dabei nichts',
        (await julius.page.evaluate(() => window.__dart.ui().darts.length)) === 1);
      await julius.page.evaluate(() => { window.__dart.ui().overlay = null; });

      /* Unsichere Erkennung (niedrige oder fehlende Konfidenz) bucht nie. */
      await tobi.page.evaluate((code) => fetch('/api/kamera/raum/' + code + '/ereignis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Darts-App': '1' },
        body: JSON.stringify({ von: 'linse', typ: 'dart', daten: { mult: 3, num: 19, konfidenz: 0.4 } })
      }), kameraCode);
      await tobi.page.evaluate((code) => fetch('/api/kamera/raum/' + code + '/ereignis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Darts-App': '1' },
        body: JSON.stringify({ von: 'linse', typ: 'dart', daten: { mult: 3, num: 19 } })
      }), kameraCode);
      await julius.page.waitForTimeout(1200);
      check('niedrige und fehlende Konfidenz werden nicht gebucht',
        (await julius.page.evaluate(() => window.__dart.ui().darts.length)) === 1);

      /* Kamera-Modus aus und wieder an: die Ringpuffer-Nachlieferung darf den
         laengst gebuchten Dart nicht noch einmal buchen (Wasserzeichen). */
      await modusAuf(julius.page, 'darts');
      await julius.page.locator('[data-action="game-kamera"]').click();
      await julius.page.waitForSelector('#kamera-dialog .code', { timeout: 10000 });
      await julius.page.locator('[data-kamera="dialog-zu"]').click();
      await julius.page.waitForTimeout(1500);
      check('nach Aus- und Einschalten wird nichts doppelt gebucht',
        (await julius.page.evaluate(() => window.__dart.ui().darts.length)) === 1);

      /* Kamera-Vorschau: die Fake-Kamera des Browsers liefert ein Testbild. */
      await tobi.page.locator('[data-kamera="kamera-an"]').click();
      let bildDa = true;
      await tobi.page.waitForFunction(() => {
        const v = document.getElementById('kamera-video');
        return v && v.videoWidth > 0;
      }, null, { timeout: 10000 }).catch(() => { bildDa = false; });
      check('die Kamera-Vorschau zeigt ein Bild', bildDa);

      /* Erkennung: laedt lazy nach und verlangt zuerst eine Kalibrierung. Die
         Fake-Kamera liefert nur ein Testbild - Darts erkennen kann sie nicht,
         aber Homographie und Wertung lassen sich exakt pruefen. */
      await tobi.page.locator('[data-kamera="cv-an"]').click();
      let cvDa = true;
      await tobi.page.waitForFunction(() => !!window.DartLinse, null, { timeout: 10000 })
        .catch(() => { cvDa = false; });
      check('die Erkennung (linse-cv.js) laedt nach', cvDa);
      let kalibDa = true;
      await tobi.page.waitForSelector('#linse-kalib', { timeout: 10000 }).catch(() => { kalibDa = false; });
      check('ohne gemerkte Kalibrierung oeffnet die Kalibrier-Ansicht', kalibDa);

      const mathe = await tobi.page.evaluate(() => {
        const I = window.DartLinse._intern;
        /* Synthetische Kamera: verschoben, skaliert, leicht verzerrt. Die
           Homographie muss das exakt zurueckrechnen. */
        const px = (p) => ({ x: 400 + 1.5 * p.x + 0.2 * p.y, y: 300 - 1.4 * p.y + 0.1 * p.x });
        const H = I.homographie(I.KALIB.map(px), I.KALIB);
        const w = (mm) => { const b = px(mm); return I.wertung(I.anwenden(H, b.x, b.y)); };
        return {
          t20: w({ x: 0, y: 103 }),
          d3: w({ x: 0, y: -166 }),
          bull: w({ x: 1, y: -2 }),
          s11: w({ x: -120, y: 0 }),
          miss: w({ x: 0, y: 195 })
        };
      });
      check('T20 oben wird als Triple 20 gewertet', mathe.t20.mult === 3 && mathe.t20.num === 20,
        JSON.stringify(mathe.t20));
      check('unten aussen ist Doppel 3', mathe.d3.mult === 2 && mathe.d3.num === 3, JSON.stringify(mathe.d3));
      check('die Mitte ist Doppel-Bull', mathe.bull.mult === 2 && mathe.bull.num === 25);
      check('links auf Bull-Hoehe liegt die 11', mathe.s11.mult === 1 && mathe.s11.num === 11,
        JSON.stringify(mathe.s11));
      check('weit draussen ist Miss', mathe.miss.num === 0);

      /* Automatische Board-Erkennung: der Ellipsen-Fit muss eine bekannte
         Ellipse exakt zurueckrechnen - Grundlage der Auto-Kalibrierung. */
      const auto = await tobi.page.evaluate(() => {
        const I = window.DartLinse._intern;
        // gedrehte Ellipse: Mitte (400,300), Halbachsen 210/180, 20 Grad
        const a = 210, b = 180, w = 20 * Math.PI / 180;
        const pts = [];
        for (let i = 0; i < 60; i++) {
          const t = i / 60 * 2 * Math.PI;
          const ex = a * Math.cos(t), ey = b * Math.sin(t);
          pts.push({
            x: 400 + ex * Math.cos(w) - ey * Math.sin(w),
            y: 300 + ex * Math.sin(w) + ey * Math.cos(w)
          });
        }
        const ell = I.passeEllipse(pts);
        if (!ell) return null;
        // Probe: ein Boardpunkt am Doppelring (170 mm) muss wieder auf der
        // Ellipse landen - Abstand des rueckgerechneten Punkts zur Punktwolke.
        const p = I.boardZuBild(ell, 0, 9, 170);
        const nah = Math.min(...pts.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
        return { cx: ell.cx, cy: ell.cy, rMin: ell.rMin, rMax: ell.rMax, nah };
      });
      check('der Ellipsen-Fit findet Mittelpunkt und Achsen',
        auto && Math.abs(auto.cx - 400) < 1 && Math.abs(auto.cy - 300) < 1 &&
        Math.abs(auto.rMax - 210) < 2 && Math.abs(auto.rMin - 180) < 2,
        JSON.stringify(auto));
      check('ein Boardpunkt landet wieder auf der Ellipse', auto && auto.nah < 12,
        auto && String(auto.nah));

      /* Die ganze Auto-Kalibrierung an einer kuenstlichen Scheibe: rot/gruene
         Ringe, 10 Grad geneigt (Ellipse), Board 4 Grad verdreht - die
         Erkennung muss alle vier Kalibrierpunkte samt Drehung wiederfinden. */
      const autoVoll = await tobi.page.evaluate(() => {
        const I = window.DartLinse._intern;
        const b = 800, h = 600;
        const maske = new Uint8Array(b * h);
        const cx = 400, cy = 290, phi = 4 * Math.PI / 180, neig = 10 * Math.PI / 180;
        const M = [[Math.cos(neig) * 230, -Math.sin(neig) * 200],
                   [Math.sin(neig) * 230, Math.cos(neig) * 200]];
        const bildpunkt = (grad, rMm) => {
          const t = grad * Math.PI / 180 + phi;
          const u = [Math.sin(t), -Math.cos(t)];
          const s = rMm / 170;
          return {
            x: cx + s * (M[0][0] * u[0] + M[0][1] * u[1]),
            y: cy + s * (M[1][0] * u[0] + M[1][1] * u[1])
          };
        };
        for (let th = 0; th < 360; th += 0.1) {
          const farbe = Math.floor(((th + 9) % 360) / 18) % 2 === 0 ? 1 : 2;
          for (const [von, bis] of [[162, 170], [99, 107]]) {
            for (let r = von; r <= bis; r += 0.5) {
              const p = bildpunkt(th, r);
              const x = Math.round(p.x), y = Math.round(p.y);
              if (x >= 0 && y >= 0 && x < b && y < h) maske[y * b + x] = farbe;
            }
          }
        }
        const erg = I.autoAusMaske({ maske, b, h });
        if (!erg) return null;
        const fehler = [9, 99, 189, 279].map((g, i) => {
          const soll = bildpunkt(g, 170);
          return Math.hypot(erg.punkte[i].x - soll.x, erg.punkte[i].y - soll.y);
        });
        return { fehler: fehler.map((f) => Math.round(f * 10) / 10), guete: erg.guete };
      });
      check('die Auto-Erkennung findet die Scheibe samt Drehung',
        autoVoll && Math.max(...autoVoll.fehler) < 8, JSON.stringify(autoVoll));
      await tobi.page.evaluate(() => window.DartLinse.stop());

      /* Trennen und aufraeumen -- die App bleibt danach die normale App. */
      await tobi.page.locator('[data-kamera="linse-zu"]').click();
      await modusAuf(julius.page, 'darts');
      check('der Chip verschwindet mit dem Kamera-Modus',
        await julius.page.locator('#kamera-chip').isHidden());
      await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        S.game = null; S.matches = []; S.tour = null; S.current = null;
        D.setScreen('setup');
      });
    });

    await gruppe('Geteiltes Ligaspiel: Spielerwechsel an zwei iPads', async () => {
      await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null;
        D.save(); D.setScreen('liga');
      });
      await ligaSpielStarten(julius.page);
      for (let i = 0; i < 4; i++) {
        await julius.page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Geteilt' + i);
        await julius.page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Gegner' + i);
      }
      await julius.page.locator('[data-action="liga-geteilt"][data-value="1"]').click();
      await julius.page.locator('[data-action="liga-los"]').click();
      await julius.page.waitForTimeout(1200);
      const lsid = await julius.page.evaluate(() => window.__dart.state().tour.sid);
      check('Julius spielt das Ligaspiel geteilt', !!lsid);
      await tobi.page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.save(); D.setScreen('setup'); });
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(900);
      await zuOnline(tobi);
      await tobi.page.locator('#screen-online [data-action="turnier-beitreten"]').first().click();
      await tobi.page.waitForTimeout(800);
      check('Tobi ist im selben Ligaspiel', await tobi.page.evaluate((id) => window.__dart.state().tour.sid === id, lsid));

      /* Volle Namen (24.11.): von Julius nachgetragen, auf Tobis Geraet da -
         und ein veraltetes Profil auf Tobis Geraet loescht ihn nicht. */
      await tobi.page.waitForTimeout(600);
      const vollTobi = await tobi.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        return S.tour.players.filter((id) => id.indexOf('u_') === 0).map((id) => D.profile(id).voll);
      });
      check('Tobis Geraet kennt die nachgetragenen vollen Namen', vollTobi.length > 0 && vollTobi.every((v) => /\S \S/.test(v || '')), JSON.stringify(vollTobi));
      const nachPatch = await tobi.page.evaluate(async () => {
        const K = window.DartKonto, p = window.__dart.profile(K.nutzer().id);
        const vor = p.voll; p.voll = null; K.profilGeaendert(p.id);
        await new Promise((r) => setTimeout(r, 700));
        await K.holeRoster();
        return { vor, nach: window.__dart.profile(K.nutzer().id).voll };
      });
      check('ein Profil ohne vollen Namen am alten Geraet loescht ihn nicht', !!nachPatch.vor && nachPatch.nach === nachPatch.vor, JSON.stringify(nachPatch));

      /* Tobi nimmt H2 - G2 und bullt aus (laeuft also bei ihm). */
      const tobiMatch = await tobi.page.evaluate(() => window.__dart.state().matches.find((m) => m.posPaar[0] === 1 && m.posPaar[1] === 1).id);
      await tobi.page.locator('#ligaspiel [data-action="open-match"][data-id="' + tobiMatch + '"]').click();
      await tobi.page.waitForTimeout(800);
      await tobi.page.locator('#bulloff-buttons [data-action="pick-starter"]').first().click();
      await tobi.page.waitForTimeout(400);
      const tobiVorher = await tobi.page.evaluate((id) => JSON.stringify(window.__dart.state().matches.find((m) => m.id === id).p), tobiMatch);

      /* Julius wechselt auf G2 (Tobis laufendes Einzel ist auch G2) und auf G1. */
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich());
      await julius.page.waitForTimeout(600);
      for (const [pos, name, nach] of [[0, 'Ersatz', 'Eins'], [1, 'Ersatz', 'Zwei']]) {
        await julius.page.evaluate(([p, n, z]) => {
          const D = window.__dart;
          D.ui().overlay = { type: 'liga-wechsel-zu', seite: D.state().tour.liga.heim ? 'G' : 'H', pos: p, eigene: false, draft: { name: n, nach: z } };
          D.render();
        }, [pos, name, nach]);
        await julius.page.locator('[data-action="liga-wechsel-ok"]').click();
        await julius.page.waitForTimeout(900);
      }
      /* Ein Wechsel auf einen neuen Namen oeffnet seit dem Liga-Umbau die
         Nachmeldung fuer den Bogen (Jugend, Unterschrift) -- das ist kein
         Fehler, nur ein weiterer Dialog, der hier zugeht. */
      check('Julius: kein Fehler beim Wechsel im geteilten Spiel', await julius.page.evaluate(() => {
        const o = window.__dart.ui().overlay; return !o || o.type === 'liga-wechsel' || o.type === 'nachmeldung';
      }), await julius.page.evaluate(() => JSON.stringify(window.__dart.ui().overlay)));
      await nachmeldungZu(julius);
      check('der Plan beim Server hat den Wechsel', await julius.page.evaluate(() => (window.__dart.state().tour.planStand || 0) >= 2));

      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich());
      await tobi.page.waitForTimeout(800);
      const beiTobi = await tobi.page.evaluate((id) => {
        const D = window.__dart, S = D.state();
        const lg = S.tour.liga, seiteIdx = lg.heim ? 1 : 0;
        const namen = (m) => (D.profile(m.p[seiteIdx]) || {}).voll || '';
        const g1 = S.matches.filter((m) => m.posPaar[seiteIdx] === 0 && !m.done);
        const g2 = S.matches.filter((m) => m.posPaar[seiteIdx] === 1 && !m.done && m.id !== id);
        return {
          g1: g1.every((m) => namen(m) === 'Ersatz Eins'),
          g2: g2.every((m) => namen(m) === 'Ersatz Zwei'),
          eigenes: JSON.stringify(S.matches.find((m) => m.id === id).p),
          stand: S.tour.planStand
        };
      }, tobiMatch);
      check('Tobi uebernimmt den Wechsel auf G1 in allen offenen Einzeln', beiTobi.g1, JSON.stringify(beiTobi));
      check('und auf G2 - ausser in seinem laufenden Einzel', beiTobi.g2, JSON.stringify(beiTobi));
      check('sein laufendes Einzel bleibt unangetastet', beiTobi.eigenes === tobiVorher, beiTobi.eigenes + ' vs ' + tobiVorher);
      check('Tobi kennt den neuen Planstand', beiTobi.stand >= 2);
      check('die Wechselpaare (G1, G2) reisen mit dem Plan zu Tobi', await tobi.page.evaluate(() => {
        const lg = window.__dart.state().tour.liga, s = lg.heim ? 'G' : 'H';
        const w = (lg.wechsel || []).filter((x) => x.seite === s);
        return w.some((x) => x.pos === 0) && w.some((x) => x.pos === 1);
      }), await tobi.page.evaluate(() => JSON.stringify(window.__dart.state().tour.liga.wechsel || null)));

      /* Und umgekehrt: Tobi wechselt, Julius bekommt es. */
      await tobi.page.locator('#screen-game [data-action="to-tournament"]').click().catch(() => {});
      await tobi.page.evaluate(() => {
        const D = window.__dart;
        D.ui().overlay = { type: 'liga-wechsel-zu', seite: D.state().tour.liga.heim ? 'G' : 'H', pos: 3, eigene: false, draft: { name: 'Ersatz', nach: 'Vier', typ: 'gast' } };
        D.render();
      });
      await tobi.page.locator('[data-action="liga-wechsel-ok"]').click();
      await tobi.page.waitForTimeout(900);
      await nachmeldungZu(tobi);
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich());
      await julius.page.waitForTimeout(800);
      check('Tobis Wechsel kommt bei Julius an', await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state(), idx = S.tour.liga.heim ? 1 : 0;
        return S.matches.filter((m) => m.posPaar[idx] === 3 && !m.done).every((m) => (D.profile(m.p[idx]) || {}).voll === 'Ersatz Vier');
      }));
      check('und zwar als Gastspieler, auch auf Julius Geraet', await julius.page.evaluate(() => {
        const D = window.__dart, lg = D.state().tour.liga;
        return D.ligaTyp(lg, (lg.heim ? lg.posG : lg.posH)[3]) === 'gast';
      }));

      /* Nachmeldung: wer auf einem iPad unterschreibt, steht auch am anderen
         im Bericht (Spieltag 5: dort fehlte sie). */
      await julius.page.evaluate(() => {
        const D = window.__dart; D.ui().overlay = null; D.ui().bericht = null; D.setScreen('bericht');
      });
      await julius.page.locator('#la-bericht [data-action="liga-nachmelden"]').click();
      await julius.page.locator('[data-role="nm-nach"]').fill('Nachgemeldet');
      await julius.page.locator('[data-role="nm-vor"]').fill('Nora');
      await julius.page.locator('[data-action="nm-wahl"][data-feld="g"][data-value="w"]').click();
      await julius.page.evaluate(() => { window.__dart.ui().overlay.striche = [[[0.1, 0.5], [0.3, 0.3], [0.5, 0.6], [0.7, 0.4], [0.8, 0.5]]]; });
      /* Gleichzeitig wechselt Tobi: Julius' Plan trifft auf einen neueren
         (409) - die Nachmeldung darf dabei nicht verloren gehen. */
      await tobi.page.evaluate(() => {
        const D = window.__dart;
        D.ui().overlay = { type: 'liga-wechsel-zu', seite: D.state().tour.liga.heim ? 'G' : 'H', pos: 2, eigene: false, draft: { name: 'Ersatz', nach: 'Drei', typ: '' } };
        D.render();
      });
      await tobi.page.locator('[data-action="liga-wechsel-ok"]').click();
      await tobi.page.waitForTimeout(900);
      check('ein gemeldeter Ersatz braucht keine Nachmeldung', await tobi.page.evaluate(() => (window.__dart.ui().overlay || {}).type === 'liga-wechsel'));
      await tobi.page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.render(); });
      await julius.page.locator('[data-action="nm-weiter"]').click();
      await julius.page.waitForTimeout(1800);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich());
      await tobi.page.waitForTimeout(800);
      const nmBeide = [];
      for (const g of [julius, tobi]) nmBeide.push(await g.page.evaluate(() => {
        const D = window.__dart, lg = D.state().tour.liga, n = (lg.nachmeldungen || []).find((x) => x.nach === 'Nachgemeldet');
        return { da: !!n && !!n.unterschrift, team: !!n && (n.team === 'H' ? lg.heimSpieler : lg.gastSpieler).includes(n.id), typ: n && D.ligaTyp(lg, n.id),
          name: n && (D.profile(n.id) || {}).voll, ersatz: D.profile((lg.heim ? lg.posG : lg.posH)[2]).voll };
      }));
      check('die Nachmeldung steht auf beiden iPads, samt Team, Status und Tobis Wechsel', nmBeide.every((x) => x.da && x.team && x.typ === 'neu' && x.name === 'Nora Nachgemeldet' && x.ersatz === 'Ersatz Drei'), JSON.stringify(nmBeide));
      await tobi.page.evaluate(() => { const D = window.__dart; D.ui().overlay = null; D.ui().bericht = null; D.setScreen('bericht'); });
      check('Tobis Bericht zeigt sie auf Seite 2 und auf Seite 1 als nachgemeldet', await tobi.page.evaluate(() => {
        const b = document.getElementById('bericht-blatt');
        return b.querySelector('.b-nach').textContent.includes('Nachgemeldet') && !!b.querySelector('.b-nach img') && b.textContent.includes('Nachgemeldet (nachgem.)') &&
          /ja\s+X/.test(b.querySelector('td[data-feld="nachmeldungen"]').textContent);
      }));
      for (const g of [julius, tobi]) await g.page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.setScreen('tournament'); });

      /* Wechsel im Funkloch, waehrend das andere iPad den Plan aendert: der
         eigene Wechsel wird darauf neu aufgesetzt statt still zu verschwinden. */
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await julius.page.waitForTimeout(400);
      await julius.page.context().setOffline(true);
      /* Acht stehen schon auf dem Bogen: die Ersten kommen von der Bank zurueck. */
      const wechsel = (g, pos) => g.page.evaluate((p) => {
        const D = window.__dart, lg = D.state().tour.liga;
        D.ui().overlay = { type: 'liga-wechsel-zu', seite: lg.heim ? 'G' : 'H', pos: p, eigene: false, draft: { neu: (lg.heim ? lg.gastSpieler : lg.heimSpieler)[p] } };
        D.render();
        document.querySelector('[data-action="liga-wechsel-ok"]').click();
        return (D.ui().overlay || {}).fehler || '';
      }, pos);
      check('Wechsel im Funkloch geht', (await wechsel(julius, 0)) === '');
      await julius.page.waitForTimeout(500);
      check('und der am anderen iPad', (await wechsel(tobi, 2)) === '');
      await tobi.page.waitForTimeout(1200);
      await tobi.page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.render(); });
      await julius.page.context().setOffline(false);
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await julius.page.waitForTimeout(1800);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await tobi.page.waitForTimeout(800);
      const funkBeide = [];
      for (const g of [julius, tobi]) funkBeide.push(await g.page.evaluate(() => {
        const D = window.__dart, S = D.state(), lg = S.tour.liga, idx = lg.heim ? 1 : 0, l = lg.heim ? lg.posG : lg.posH;
        const t = lg.heim ? lg.gastSpieler : lg.heimSpieler;
        return { p0: l[0] === t[0], p2: l[2] === t[2], offen: !!S.tour.planOffen,
          m: S.matches.filter((m) => m.posPaar[idx] === 0 && !m.done && !m.legs.some((x) => x.visits.length)).every((m) => m.p[idx] === l[0]),
          nm: (lg.nachmeldungen || []).length, ov: (D.ui().overlay || {}).titel || '' };
      }));
      check('Wechsel im Funkloch und Wechsel am anderen iPad gelten beide, auf beiden Geraeten',
        funkBeide.every((x) => x.p0 && x.p2 && x.m && !x.offen && x.nm === 1 && x.ov === ''), JSON.stringify(funkBeide));
      for (const g of [julius, tobi]) await g.page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.setScreen('tournament'); });

      /* Beide TCs haben unterschrieben: eine spaete Nachmeldung vom anderen
         iPad aendert den Bogen hier nicht mehr. */
      const finalStand = await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state(), lg = S.tour.liga, n0 = lg.nachmeldungen[0];
        lg.unterschriften = { heim: n0.unterschrift, gast: n0.unterschrift };
        const plan = { matches: [], players: S.tour.players.slice(), planStand: (S.tour.planStand || 0) + 5,
          liga: Object.assign({}, JSON.parse(JSON.stringify(lg)), { nachmeldungen: [n0, Object.assign({}, n0, { id: 'spaet1', nach: 'Spaet' })] }) };
        const echt = S.tour.planStand;
        D.uebernehmeTurnier({ id: S.tour.sid, plan, partien: [] });
        const n = lg.nachmeldungen.length;
        delete lg.unterschriften; S.tour.planStand = echt; D.save();
        return n;
      });
      check('ein von beiden TCs unterschriebener Bogen nimmt keine Nachmeldung mehr an', finalStand === 1, String(finalStand));

      /* Ebenso kein spaeteres Ergebnis vom anderen iPad: dort fehlen die
         Unterschriften, die Ruecknahme des letzten Einzels ging noch (DRT-082). */
      const finalErgebnis = await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state(), lg = S.tour.liga;
        const i = S.matches.findIndex((x) => x.p.length === 2 && !x.void);
        const vorher = JSON.parse(JSON.stringify(S.matches[i]));
        const m = S.matches[i];
        m.legs = [{ starter: m.p[0], visits: [], winner: m.p[0] }, { starter: m.p[1], visits: [], winner: m.p[0] }];
        m.done = true; m.winner = m.p[0]; m.at = Date.now() - 60000; m.gemeldet = true;
        const fremd = JSON.parse(JSON.stringify(m));
        fremd.winner = m.p[1]; fremd.at = Date.now(); fremd.legs.forEach((l) => { l.winner = m.p[1]; });
        lg.unterschriften = { heim: 'x', gast: 'x' };
        D.uebernehmeTurnier({ id: S.tour.sid, plan: { matches: [], players: S.tour.players.slice(), planStand: S.tour.planStand || 0 },
          partien: [{ matchId: m.id, result: fremd }] });
        const bleibt = S.matches[i].winner === S.matches[i].p[0];
        delete lg.unterschriften;
        S.matches[i] = vorher; D.save();
        return bleibt;
      });
      check('ein von beiden TCs unterschriebener Bogen nimmt kein spaeteres Ergebnis vom anderen iPad an', finalErgebnis);

      /* Funkloch beim Checkout: Tobis Einzel ist bei ihm fertig, das Ergebnis
         kam aber nie beim Server an. Der naechste Abgleich reicht es nach. */
      await tobi.page.evaluate((id) => {
        const D = window.__dart, S = D.state();
        const m = S.matches.find((x) => x.id === id);
        m.legs = [{ starter: m.p[0], visits: [], winner: m.p[0] }, { starter: m.p[1], visits: [], winner: m.p[0] }];
        m.done = true; m.winner = m.p[0]; m.at = Date.now();
        delete m.gemeldet;
        D.save();
      }, tobiMatch);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich());
      await tobi.page.waitForTimeout(1500);
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich());
      await julius.page.waitForTimeout(800);
      check('ein nie angekommenes Ergebnis wird beim naechsten Abgleich nachgereicht',
        await julius.page.evaluate((id) => !!(window.__dart.state().matches.find((m) => m.id === id) || {}).done, tobiMatch));

      for (const g of [julius, tobi]) {
        await g.page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.save(); D.setScreen('setup'); });
      }
    });

    await gruppe('Geteiltes Ligaspiel: gleicher Stand auf beiden iPads, auch nach Funkloch', async () => {
      const leeren = (g) => g.page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.save(); D.setScreen('setup'); });
      await leeren(julius); await leeren(tobi);
      await julius.page.evaluate(() => window.__dart.setScreen('liga'));
      await ligaSpielStarten(julius.page);
      for (let i = 0; i < 4; i++) {
        await julius.page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Funk' + i);
        await julius.page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Loch' + i);
      }
      await julius.page.locator('[data-action="liga-geteilt"][data-value="1"]').click();
      await julius.page.locator('[data-action="liga-los"]').click();
      await julius.page.waitForTimeout(1200);
      const fsid = await julius.page.evaluate(() => window.__dart.state().tour.sid);
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(900);
      await zuOnline(tobi);
      await tobi.page.locator('#screen-online [data-action="turnier-beitreten"]').first().click();
      await tobi.page.waitForTimeout(800);
      check('beide iPads sind im selben Ligaspiel', await tobi.page.evaluate((id) => window.__dart.state().tour.sid === id, fsid));
      {
        /* Wer nicht mitspielt, sieht das laufende Ligaspiel in der App und kann zuschauen. */
        const merkTobi = await tobi.page.evaluate(() => { const S = window.__dart.state(); const m = JSON.stringify({ t: S.tour, m: S.matches, c: S.current }); return m; });
        await tobi.page.evaluate(() => { const D = window.__dart, S = D.state(); S.tour = null; S.matches = []; S.current = null; D.save(); D.setScreen('setup'); });
        await tobi.page.evaluate(() => window.__dart.ligaLiveHolen());
        check('am Geraet ohne das Spiel: das Startbild zeigt "Ligaspiel laeuft" und fuehrt direkt zum Live-Ticker', await warteBis(tobi.page, () => { const z = document.querySelector('#beitreten-box:not(.hidden) .beitreten-online'); return !!z && /Ligaspiel/.test(z.textContent) && z.getAttribute('data-action') === 'live-ansehen' && !!z.getAttribute('data-k'); }, null, 5000), await tobi.page.evaluate(() => (document.getElementById('beitreten-box') || {}).outerHTML));
        await tobi.page.evaluate(() => window.__dart.setScreen('online'));
        check('im Reiter Online: "Zuschauen" beim Ligaspiel', await warteBis(tobi.page, () => !!document.querySelector('#screen-online .on-liga [data-action="live-ansehen"]'), null, 5000));
        check('"Als Board beitreten" statt "Mitmachen" beim Ligaspiel', /als board beitreten/i.test(await tobi.page.locator('#screen-online .on-liga').innerText()));
        await tobi.page.evaluate(() => window.__dart.setScreen('liga'));
        check('im Liga-Reiter traegt der Spieltag LIVE und den Knopf', await warteBis(tobi.page, () => !!document.querySelector('#liga-karte [data-action="live-ansehen"]'), null, 5000));
        await tobi.page.locator('#liga-karte [data-action="live-ansehen"]').click();
        await tobi.page.waitForSelector('.stand', { timeout: 10000 });
        check('der Ticker aus der App hat einen Weg zurueck', (await tobi.page.locator('.zur-app').innerText()).includes('Zur App'));
        await tobi.page.locator('.zur-app').click();
        await tobi.page.waitForFunction(() => window.__dart && window.DartSync && window.DartKonto && window.DartKonto.nutzer(), null, { timeout: 15000 });
        await tobi.page.evaluate((m) => { const v = JSON.parse(m), S = window.__dart.state(); S.tour = v.t; S.matches = v.m; S.current = v.c; window.__dart.save(); window.__dart.setScreen('tournament'); }, merkTobi);
        }
      const ids = await julius.page.evaluate(() => window.__dart.state().matches.map((m) => m.id));
      const fertigHier = (g, id) => g.page.evaluate((id) => {
        const D = window.__dart, S = D.state(), m = S.matches.find((x) => x.id === id);
        m.legs = [{ starter: m.p[0], visits: [], winner: m.p[0] }, { starter: m.p[1], visits: [], winner: m.p[0] }];
        m.done = true; m.winner = m.p[0]; m.at = Date.now(); delete m.gemeldet; D.save();
        return window.DartSync.turnier.ergebnis(m).then(() => true, () => false);
      }, id);
      const istFertig = (g, id) => g.page.evaluate((id) => !!(window.__dart.state().matches.find((m) => m.id === id) || {}).done, id);

      /* 1) Tobi steht im Spielbericht. Julius beendet ein Einzel OHNE Netz. */
      await tobi.page.evaluate(() => { const D = window.__dart; D.ui().bericht = null; D.setScreen('bericht'); });
      await julius.page.context().setOffline(true);
      await fertigHier(julius, ids[0]);
      await julius.page.waitForTimeout(300);
      check('ohne Netz kommt das Ergebnis nicht an', !(await istFertig(tobi, ids[0])));
      await julius.page.context().setOffline(false);   // "online" -> sofort abgleichen und nachreichen
      /* Tobi holt es mit seinem naechsten Takt - im Spielbericht! Statt
         blind 9 s zu schlafen: bis zu 15 s auf den Zustand warten. */
      check('sobald Julius wieder Netz hat, steht es bei Tobi - auch im Spielbericht',
        await warteBis(tobi.page, (id) => !!(window.__dart.state().matches.find((m) => m.id === id) || {}).done, ids[0], 15000));

      /* 2) Tobi faellt mitten im Einzel aus: Julius kann es nach der Frist uebernehmen. */
      await tobi.page.evaluate(() => window.__dart.setScreen('tournament'));
      await tobi.page.locator('#ligaspiel [data-action="open-match"][data-id="' + ids[1] + '"]').click();
      await tobi.page.waitForTimeout(800);
      check('Tobi spielt das zweite Einzel', await tobi.page.evaluate((id) => window.__dart.state().current === id, ids[1]));
      await tobi.page.context().setOffline(true);
      await julius.page.evaluate(() => { window.__dart.setScreen('tournament'); return window.DartSync.turnier.abgleich(true); });
      await julius.page.waitForTimeout(500);
      await julius.page.evaluate(() => window.__dart.render());
      check('waehrend Tobi spielt: "laeuft bei Tobi", kein Start-Knopf',
        (await julius.page.locator('#ligaspiel').innerText()).toLowerCase().includes('läuft bei s2') &&
        (await julius.page.locator('#ligaspiel [data-action="open-match"][data-id="' + ids[1] + '"]').count()) === 0 &&
        (await julius.page.locator('#ligaspiel .la-zustand[title*="Tobi"]').count()) >= 1);
      await julius.page.waitForTimeout(4000);            // Frist im Test: 3 s ohne Lebenszeichen (DARTS_CLAIM_FRIST_MS)
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await julius.page.waitForTimeout(500);
      await julius.page.evaluate(() => window.__dart.render());
      check('nach der Frist: "haengengeblieben?" mit Uebernehmen',
        (await julius.page.locator('#ligaspiel').innerText()).toLowerCase().includes('hängengeblieben'));
      await julius.page.locator('#ligaspiel [data-action="open-match"][data-id="' + ids[1] + '"]').click();
      await julius.page.waitForTimeout(900);
      check('Julius uebernimmt das Einzel', await julius.page.evaluate((id) => window.__dart.state().current === id, ids[1]));
      /* Zuschauer-Link: ohne Konto, sieht das laufende Einzel mit LIVE und Rest. */
      {
        await julius.page.evaluate((id) => {
          const D = window.__dart, S = D.state(), m = S.matches.find((x) => x.id === id);
          m.starter = m.starter || m.p[0];
          if (!m.legs.length) m.legs.push({ starter: m.starter, visits: [] });
          m.legs[m.legs.length - 1].visits.push({ p: m.starter, s: 100, d: 3, b: false, c: false, o: 0 });
          D.save();
        }, ids[1]);
        await julius.page.waitForTimeout(2500);
        const token = await julius.page.evaluate(() => window.__dart.state().tour.zuschauer);
        check('das Ligaspiel hat einen Zuschauer-Link', /^[A-Za-z0-9_-]{10,}$/.test(token || ''));
        const zctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const zp = await zctx.newPage();
        await zp.goto(BASIS + '/live.html#' + token);
        await zp.waitForSelector('.stand', { timeout: 10000 });
        const ztext = await zp.locator('#ticker').innerText();
        check('Zuschauer sieht ohne Login das Einzel als LIVE (Handy-Ansicht)', /live/i.test(ztext) && (await zp.locator('.lt-handy .scheibe.live').count()) === 1, ztext.slice(0, 300));
        check('"Als Naechstes" zeigt kommende Einzel', (await zp.locator('.h-block.naechste .k-ez').count()) >= 2);
        check('ohne die App kein Knopf zurueck', (await zp.locator('.zur-app').count()) === 0);
        check('mit dem Rest nach der Aufnahme (401)', (await zp.locator('.scheibe.live .b-rest').allInnerTexts()).includes('401'));
        check('und den Gastnamen', ztext.includes('Funk'));
        /* Im Browser (breit) traegt "Als Naechstes" die Scheibe: je Scheibe zwei. */
        await zp.setViewportSize({ width: 1180, height: 820 });
        await zp.waitForSelector('.lt-web .w-liste.naechste', { timeout: 5000 });
        const zn = await zp.locator('.w-liste.naechste').innerText();
        check('"Als Naechstes" zeigt kommende Einzel mit Scheibe', (await zp.locator('.w-liste.naechste .w-ez').count()) >= 2 && /\bS1\b/.test(zn) && /\bS2\b/.test(zn), zn);
        await zp.goto(BASIS + '/live.html#falsch123456');
        await zp.waitForTimeout(1500);
        check('falscher Link: freundlicher Hinweis statt Daten', (await zp.locator('.fehler-seite').count()) === 1);
        await zctx.close();
      }
      /* Julius' Anspruch auffrischen: sein Geraet schickt den Herzschlag nur
         alle 88 s (11 Takte), die Test-Frist ist 3 s -- ohne Lebenszeichen
         saehe der Server auch Julius' Einzel als haengengeblieben und liesse
         Tobi es einfach zuruecknehmen. */
      await julius.page.evaluate(() => window.DartSync.turnier.herzschlag());
      await julius.page.waitForTimeout(400);
      await tobi.page.context().setOffline(false);
      await tobi.page.waitForTimeout(800);
      await tobi.page.evaluate(() => window.DartSync.turnier.herzschlag());
      await tobi.page.waitForTimeout(1200);
      check('Tobi erfaehrt beim naechsten Lebenszeichen, dass Julius uebernommen hat', await warteBis(tobi.page, () => {
        const o = window.__dart.ui().overlay; return !!o && o.titel === 'Einzel übernommen' && window.__dart.state().current === null;
      }, null, 6000), await tobi.page.evaluate(() => JSON.stringify({ overlay: window.__dart.ui().overlay, current: window.__dart.state().current, screen: window.__dart.state().screen })));
      await tobi.page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.render(); });

      /* 3) Eine Luecke im Abgleich heilt der volle Abgleich. */
      await tobi.page.evaluate(() => { window.__dart.state().tour.cursor = 99999999; });
      await fertigHier(julius, ids[2]);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich());
      check('mit kaputtem Cursor fehlt das Ergebnis erst', !(await istFertig(tobi, ids[2])));
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await tobi.page.waitForTimeout(300);
      check('der volle Abgleich holt es nach', await istFertig(tobi, ids[2]));

      /* 4) Tobi schliesst das Ligaspiel ab - Julius' Kopie raeumt sich auf. */
      for (const id of ids.slice(1)) await fertigHier(julius, id);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await tobi.page.waitForTimeout(500);
      check('bei Tobi sind alle 16 Einzel fertig', await tobi.page.evaluate(() => window.__dart.state().matches.every((m) => m.done)));
      await tobi.page.evaluate(() => {
        const D = window.__dart, lg = D.state().tour.liga;
        const c = document.createElement('canvas'); c.width = 10; c.height = 5; const b = c.toDataURL('image/png');
        lg.unterschriften = { heim: b, gast: b }; D.ui().bericht = null; D.save(); D.setScreen('bericht');
        D.ui().overlay = { type: 'bericht-versand', adressen: ['spielbericht@steeldart-muenchen.de', '', ''] }; D.render();
      });
      await tobi.page.locator('[data-action="bericht-ohne-senden"]').click();
      await tobi.page.waitForTimeout(1500);
      check('bei Tobi ist das Ligaspiel abgeschlossen', await tobi.page.evaluate((id) => {
        const S = window.__dart.state(); return S.tour === null && S.history.some((h) => h.id === id && h.liga && h.liga.abgeschlossen);
      }, fsid));
      await julius.page.evaluate(() => window.DartSync.jetzt());
      await julius.page.waitForTimeout(2000);
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await julius.page.waitForTimeout(800);
      /* Seit 28.11.: mitten im Ligaspiel geht es in die Auswertung im
         Liga-Bereich, der Hinweis steht dort oben (sonst als Dialog). */
      check('Julius\' Kopie raeumt sich auf und sagt Bescheid', await julius.page.evaluate((id) => {
        const S = window.__dart.state(), U = window.__dart.ui(), o = U.overlay;
        return (S.tour === null || !S.tour || S.tour.sid !== id) && S.history.some((h) => h.id === id) &&
          ((!!o && /abgeschlossen/.test(o.titel || '')) || (U.ligaAuswertung === id && /abgeschlossen/.test(U.ligaAuswertungHinweis || '')));
      }, fsid), await julius.page.evaluate(() => JSON.stringify({ tour: !!window.__dart.state().tour, ov: window.__dart.ui().overlay })));
      await leeren(julius); await leeren(tobi);
    });

    /* Spieltag 5 (DCO, 24.11.): G5 kam als Gastspieler, der G6 musste neu
       gemeldet werden, unterschrieb - und fehlte auf dem Bogen. */
    await gruppe('Geteiltes Ligaspiel: erst ein Gast, dann eine Nachmeldung beim Wechsel', async () => {
      const leeren = (g) => g.page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.save(); D.setScreen('setup'); });
      await leeren(julius); await leeren(tobi);
      await julius.page.evaluate(() => window.__dart.setScreen('liga'));
      await ligaSpielStarten(julius.page);
      for (let i = 0; i < 4; i++) {
        await julius.page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Spieltag' + i);
        await julius.page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Fuenf' + i);
      }
      await julius.page.locator('[data-action="liga-geteilt"][data-value="1"]').click();
      await julius.page.locator('[data-action="liga-los"]').click();
      await julius.page.waitForTimeout(1200);
      const gsid = await julius.page.evaluate(() => window.__dart.state().tour.sid);
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(900);
      await zuOnline(tobi);
      await tobi.page.locator('#screen-online [data-action="turnier-beitreten"][data-id="' + gsid + '"]').click();
      await tobi.page.waitForTimeout(800);
      const wechsel = async (g, pos, name, nach, typ) => {
        await g.page.evaluate((w) => {
          const D = window.__dart;
          D.ui().overlay = { type: 'liga-wechsel-zu', seite: D.state().tour.liga.heim ? 'G' : 'H', pos: w[0], eigene: false, draft: { name: w[1], nach: w[2], typ: w[3] } };
          D.render();
        }, [pos, name, nach, typ]);
        await g.page.locator('[data-action="liga-wechsel-ok"]').click();
        await g.page.waitForTimeout(700);
      };
      await tobi.page.evaluate(() => { const D = window.__dart, S = D.state(), h = S.history.find((e) => e.liga); if (!h) {
        S.history.push({ id: 'altbericht', at: 1, lineup: [], matches: [], settings: { start: 501, bestOf: 3 }, liga: { terminId: 'st09', nr: 9, gegner: 'Alt', heim: true, wir: [], sie: [], heimSpieler: [], gastSpieler: [] } });
        D.ui().bericht = 'st09'; } else D.ui().bericht = h.liga.terminId;
        D.setScreen('bericht'); D.setScreen('tournament'); });
      /* Am iPad der Gegner: erst der Gast, dann die Nachmeldung. */
      await wechsel(tobi, 0, 'Gerd', 'Gast', 'gast');
      await tobi.page.evaluate(() => { window.__dart.ui().overlay = null; window.__dart.render(); });
      await wechsel(tobi, 1, 'Zweiter', 'Gastversuch', 'gast');
      check('ein zweiter Gastspieler wird abgelehnt', await tobi.page.evaluate(() => /Gast/.test((window.__dart.ui().overlay || {}).fehler || '')));
      await wechsel(tobi, 1, 'Nino', 'Neuling', 'neu');
      check('die Nachmeldung fragt gleich nach der Unterschrift', await tobi.page.evaluate(() => (window.__dart.ui().overlay || {}).type === 'nachmeldung'));
      await tobi.page.locator('[data-action="nm-wahl"][data-feld="g"][data-value="m"]').click();
      await tobi.page.evaluate(() => { window.__dart.ui().overlay.striche = [[[0.1, 0.5], [0.3, 0.3], [0.5, 0.6], [0.7, 0.4], [0.8, 0.5]]]; });
      await tobi.page.locator('[data-action="nm-weiter"]').click();
      await tobi.page.waitForTimeout(1500);
      /* Auf Tobis iPad war vorher ein alter Bericht offen (UI.bericht): die
         Nachmeldung gehoert trotzdem ins laufende Spiel. */
      check('die Nachmeldung liegt im laufenden Spiel, nicht in einem alten Bericht', await tobi.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        return /ist nachgemeldet/.test((D.ui().overlay || {}).titel || '') && (S.tour.liga.nachmeldungen || []).length === 1 &&
          S.history.every((h) => !h.liga || !(h.liga.nachmeldungen || []).some((n) => n.nach === 'Neuling'));
      }));
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich());
      await julius.page.waitForTimeout(900);
      const blatt = (g) => g.page.evaluate(() => {
        const D = window.__dart, lg = D.state().tour.liga;
        D.ui().overlay = null; D.ui().bericht = null; D.setScreen('bericht');
        const b = document.getElementById('bericht-blatt');
        const sp = [...b.querySelectorAll('.b-spieler')][lg.heim ? 1 : 0];
        const z = [...sp.querySelectorAll('tr')].slice(1).map((r) => r.textContent.replace(/\s+/g, ' ').trim());
        const nm = b.querySelector('.b-nach');
        return { fuenf: z[4], sechs: z[5], seite2: nm.textContent.includes('Neuling') && nm.querySelectorAll('img').length === 1,
          kreuz: /ja\s+X/.test(b.querySelector('td[data-feld="nachmeldungen"]').textContent) };
      });
      const passt = (x) => /GerdGast \(Gast\)/.test(x.fuenf) && /NinoNeuling \(nachgem\.\)/.test(x.sechs) && x.seite2 && x.kreuz;
      check('auch das noch gezeichnete Blatt des alten Berichts bekommt sie nicht', await tobi.page.evaluate(() => {
        const D = window.__dart, alt = D.ui().bericht;
        D.ui().overlay = null; D.setScreen('bericht');
        const gut = D.ui().bericht === alt && !!alt && !document.getElementById('bericht-blatt').textContent.includes('Neuling');
        D.setScreen('tournament');
        return gut;
      }));
      const a = await blatt(tobi), b = await blatt(julius);
      check('am iPad der Nachmeldung: 5 ist Gast, 6 nachgemeldet, Seite 2 mit Unterschrift, Kreuz bei ja', passt(a), JSON.stringify(a));
      check('am anderen iPad genauso', passt(b), JSON.stringify(b));
      await julius.page.reload();
      await julius.page.waitForTimeout(1200);
      const c = await blatt(julius);
      check('und nach dem Neuladen auch', passt(c), JSON.stringify(c));
      await tobi.page.evaluate(() => { const D = window.__dart, S = D.state(); D.ui().bericht = null; S.history = S.history.filter((h) => h.id !== 'altbericht'); D.save(); });
      await leeren(julius); await leeren(tobi);
    });

    await gruppe('Geteiltes Ligaspiel: Befunde der Pruefung (kein Ergebnis geht verloren)', async () => {
      const leeren = (g) => g.page.evaluate(() => { const D = window.__dart, S = D.state(); S.game = null; S.matches = []; S.tour = null; S.current = null; D.ui().overlay = null; D.save(); D.setScreen('setup'); });
      await leeren(julius); await leeren(tobi);
      await julius.page.evaluate(() => window.__dart.setScreen('liga'));
      await ligaSpielStarten(julius.page);
      for (let i = 0; i < 4; i++) {
        await julius.page.locator(`[data-role="liga-gegner"][data-i="${i}"]`).fill('Pruef' + i);
        await julius.page.locator(`[data-role="liga-gegner-nach"][data-i="${i}"]`).fill('Fall' + i);
      }
      await julius.page.locator('[data-action="liga-geteilt"][data-value="1"]').click();
      await julius.page.locator('[data-action="liga-los"]').click();
      await julius.page.waitForTimeout(1200);
      const psid = await julius.page.evaluate(() => window.__dart.state().tour.sid);
      await tobi.page.evaluate(() => window.__dart.turnierListeAktualisieren());
      await tobi.page.waitForTimeout(900);
      await zuOnline(tobi);
      await tobi.page.locator('#screen-online [data-action="turnier-beitreten"]').first().click();
      await tobi.page.waitForTimeout(800);
      const ids = await julius.page.evaluate(() => window.__dart.state().matches.map((m) => m.id));
      const sieger = (g, id) => g.page.evaluate((id) => { const m = window.__dart.state().matches.find((x) => x.id === id); return m && m.done ? m.p.indexOf(m.winner) : -1; }, id);

      /* A) Julius checkt im Funkloch aus; Tobi "uebernimmt" das scheinbar
            haengengebliebene Einzel und geht ohne Wurf zurueck. */
      await julius.page.evaluate(() => window.__dart.setScreen('tournament'));
      await julius.page.locator('#ligaspiel [data-action="open-match"][data-id="' + ids[0] + '"]').click();
      await julius.page.waitForTimeout(800);
      await julius.page.context().setOffline(true);
      await julius.page.evaluate((id) => {
        const D = window.__dart, S = D.state(), m = S.matches.find((x) => x.id === id);
        m.starter = m.p[0];
        m.legs = [{ starter: m.p[0], visits: [], winner: m.p[0] }, { starter: m.p[1], visits: [], winner: m.p[0] }];
        m.done = true; m.winner = m.p[0]; m.at = Date.now(); delete m.gemeldet; D.save();
        return window.DartSync.turnier.ergebnis(m).catch(() => {});
      }, ids[0]);
      await julius.page.waitForTimeout(4000);            // Frist (3 s) verstreichen lassen
      await tobi.page.evaluate(() => { window.__dart.setScreen('tournament'); return window.DartSync.turnier.abgleich(true); });
      await tobi.page.waitForTimeout(400);
      await tobi.page.evaluate(() => window.__dart.render());
      await tobi.page.locator('#ligaspiel [data-action="open-match"][data-id="' + ids[0] + '"]').click();
      await tobi.page.waitForTimeout(900);
      await tobi.page.locator('#screen-bulloff [data-action="to-tournament"]').click();
      await tobi.page.waitForTimeout(800);
      await julius.page.context().setOffline(false);
      await julius.page.waitForTimeout(2500);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await tobi.page.waitForTimeout(500);
      check('A) Julius\' Funkloch-Ergebnis kommt trotz Uebernahme an', (await sieger(tobi, ids[0])) === 0);

      /* B) Korrektur ohne Netz wird nicht vom alten Ergebnis ueberschrieben. */
      await julius.page.evaluate((id) => {
        const D = window.__dart, S = D.state(), m = S.matches.find((x) => x.id === id);
        m.legs = [{ starter: m.p[0], visits: [], winner: m.p[0] }, { starter: m.p[1], visits: [], winner: m.p[0] }];
        m.done = true; m.winner = m.p[0]; m.at = Date.now(); delete m.gemeldet; D.save();
        return window.DartSync.turnier.ergebnis(m);
      }, ids[1]);
      await julius.page.waitForTimeout(500);
      await julius.page.context().setOffline(true);
      await julius.page.evaluate((id) => {
        const D = window.__dart, S = D.state(), m = S.matches.find((x) => x.id === id);
        m.korrektur = Date.now(); m.gemeldet = false;            // wie nach Zuruecknehmen
        m.legs = [{ starter: m.p[0], visits: [], winner: m.p[1] }, { starter: m.p[1], visits: [], winner: m.p[1] }];
        m.winner = m.p[1]; m.at = Date.now() + 1; delete m.korrektur; D.save();   // neu ausgecheckt
        return window.DartSync.turnier.ergebnis(m).catch(() => {});
      }, ids[1]);
      await julius.page.context().setOffline(false);
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich(true));   // voller Abgleich, dann Nachreichen
      await julius.page.waitForTimeout(2000);
      check('B) die Korrektur bleibt bei Julius stehen', (await sieger(julius, ids[1])) === 1);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await tobi.page.waitForTimeout(500);
      check('B) und kommt bei Tobi an', (await sieger(tobi, ids[1])) === 1);

      /* C) Zwei Wechsel kurz hintereinander - und einer ohne Netz. */
      for (const [pos, nach] of [[2, 'Drei'], [3, 'Vier']]) {
        await julius.page.evaluate(([p, n]) => {
          const D = window.__dart;
          D.ui().overlay = { type: 'liga-wechsel-zu', seite: D.state().tour.liga.heim ? 'G' : 'H', pos: p, eigene: false, draft: { name: 'Schnell', nach: n } };
          D.render();
        }, [pos, nach]);
        await julius.page.locator('[data-action="liga-wechsel-ok"]').click();
      }
      await julius.page.waitForTimeout(1500);
      await julius.page.context().setOffline(true);
      await julius.page.evaluate(() => {
        const D = window.__dart;
        D.ui().overlay = { type: 'liga-wechsel-zu', seite: D.state().tour.liga.heim ? 'G' : 'H', pos: 1, eigene: false, draft: { name: 'Offline', nach: 'Zwei' } };
        D.render();
      });
      await julius.page.locator('[data-action="liga-wechsel-ok"]').click();
      await julius.page.waitForTimeout(500);
      check('C) kein "Wechsel nicht uebernommen" bei schnellen Wechseln', await julius.page.evaluate(() => {
        const o = window.__dart.ui().overlay; return !o || o.titel !== 'Wechsel nicht übernommen';
      }));
      await julius.page.context().setOffline(false);
      await julius.page.waitForTimeout(500);
      await julius.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await julius.page.waitForTimeout(1500);
      await tobi.page.evaluate(() => window.DartSync.turnier.abgleich(true));
      await tobi.page.waitForTimeout(600);
      check('C) alle drei Wechsel kommen bei Tobi an', await tobi.page.evaluate(() => {
        const D = window.__dart, S = D.state(), idx = S.tour.liga.heim ? 1 : 0;
        const nm = (pos) => S.matches.filter((m) => m.posPaar[idx] === pos && !m.done).every((m) => (D.profile(m.p[idx]) || {}).voll === ({ 1: 'Offline Zwei', 2: 'Schnell Drei', 3: 'Schnell Vier' })[pos]);
        return nm(1) && nm(2) && nm(3);
      }));

      /* D) Mitten im Einzel wird nichts weggeraeumt. */
      const nichtWeg = await tobi.page.evaluate((sid) => {
        const D = window.__dart, S = D.state();
        const m = S.matches.find((x) => !x.done);
        m.legs = [{ starter: m.p[0], visits: [{ p: m.p[0], s: 60, d: 3, b: false, c: false, o: 0 }], winner: null }];
        S.current = m.id;
        S.history.unshift({ id: sid, at: Date.now(), lineup: [], settings: { start: 501, bestOf: 3 }, matches: S.matches.map((x) => Object.assign({}, x, { done: true })), winner: null, liga: S.tour.liga });
        D.uebernehmeTurnier({ id: sid, plan: { matches: [] }, status: 'beendet', partien: [] });
        const ok = !!S.tour && S.tour.sid === sid;
        S.history = S.history.filter((h) => h.id !== sid); m.legs = []; S.current = null; delete S.tour.beendet; D.save();
        return ok;
      }, psid);
      check('D) mitten im Einzel raeumt das Ende des anderen nichts weg', nichtWeg);

      /* E) Ein vom Server nachgetragenes Archiv kommt auf dem Geraet an. */
      const archivNeu = await julius.page.evaluate(() => {
        const D = window.__dart, S = D.state();
        S.history.unshift({ id: 'arch_x', kind: '501', at: Date.now(), lineup: [], settings: { start: 501, bestOf: 1 }, matches: [{ id: 'a1', p: ['u_x', 'u_y'], legs: [], done: false }], winner: null });
        D.uebernehmeSpiele([{ id: 'arch_x', payload: { kind: '501', at: Date.now(), lineup: [], stand: 1, settings: { start: 501, bestOf: 1 },
          matches: [{ id: 'a1', p: ['u_x', 'u_y'], legs: [{ winner: 'u_x', visits: [] }], done: true, winner: 'u_x' }], winner: null } }]);
        const h = S.history.find((x) => x.id === 'arch_x');
        const ok = h.matches[0].done === true && h.stand === 1;
        S.history = S.history.filter((x) => x.id !== 'arch_x'); D.save();
        return ok;
      });
      check('E) ein nachgetragenes Archiv aktualisiert den Eintrag auf dem Geraet', archivNeu);
      await leeren(julius); await leeren(tobi);
    });

    await gruppe('Passwort-Link, obwohl noch angemeldet (Michi, 10.11.)', async () => {
      /* Passwort weg, aber im Browser lebt die Sitzung noch: der Link aus der
         Mail muss trotzdem zum Formular fuehren statt in die Spielerübersicht. */
      async function linkHolen() {
        const res = await fetch(BASIS + '/api/passwort-vergessen', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Darts-App': '1' },
          body: JSON.stringify({ email: 'julius@example.de' })
        });
        check('Link angefordert', res.status === 200, 'Status ' + res.status);
        const zeilen = fs.readFileSync(path.join(tmp, 'mails.jsonl'), 'utf8').trim().split('\n');
        const mail = JSON.parse(zeilen[zeilen.length - 1]);
        const m = /[?&]passwort=([A-Za-z0-9_.%-]+)/.exec(JSON.stringify(mail));
        check('Mail mit Link an Julius', Array.isArray(mail.an) && mail.an.includes('julius@example.de') && !!m, mail.betreff);
        return m ? decodeURIComponent(m[1]) : '';
      }
      const angemeldet = await julius.page.evaluate(() => !!(window.DartKonto && window.DartKonto.nutzer()));
      check('Julius ist noch angemeldet', angemeldet);
      const token = await linkHolen();
      await julius.page.goto(BASIS + '/index.html?passwort=' + encodeURIComponent(token));
      await julius.page.waitForFunction(() => /Neues Passwort/.test((document.getElementById('konto-inhalt') || {}).textContent || ''));
      const gesperrt = await julius.page.evaluate(() => document.body.classList.contains('gesperrt'));
      check('Link führt angemeldet zum Formular „Neues Passwort“', gesperrt);
      await julius.page.locator('[data-action="konto-tab-login"]').click();
      await julius.page.waitForFunction(() => !document.body.classList.contains('gesperrt'));
      const nochDrin = await julius.page.evaluate(() => !!(window.DartKonto && window.DartKonto.nutzer()));
      check('Abbrechen führt zurück in die App, weiter angemeldet', nochDrin);
      await julius.page.goto(BASIS + '/index.html?passwort=' + encodeURIComponent(token));
      await julius.page.waitForFunction(() => /Neues Passwort/.test((document.getElementById('konto-inhalt') || {}).textContent || ''));
      await julius.page.locator('#konto-pass-neu').fill('neuesturnier2026');
      await julius.page.locator('#konto-pass-neu2').fill('neuesturnier2026');
      await julius.page.locator('[data-action="konto-passwort-setzen"]').click();
      await julius.page.waitForFunction(() => !document.body.classList.contains('gesperrt') && !!(window.DartKonto && window.DartKonto.nutzer()));
      const wer = await julius.page.evaluate(() => window.DartKonto.nutzer().name);
      check('neues Passwort gesetzt, direkt angemeldet', wer === 'Julius', wer);
      const login = await fetch(BASIS + '/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Darts-App': '1' },
        body: JSON.stringify({ email: 'julius@example.de', password: 'neuesturnier2026' })
      });
      check('Anmeldung mit dem neuen Passwort geht', login.status === 200, 'Status ' + login.status);
      /* Abgelaufener oder falscher Link bei lebender Sitzung: normal in die App. */
      await julius.page.goto(BASIS + '/index.html?passwort=p_' + 'x'.repeat(32));
      await julius.page.waitForFunction(() => !!window.__dart);
      await julius.page.waitForFunction(() => !document.body.classList.contains('gesperrt') && !!(window.DartKonto && window.DartKonto.nutzer()));
      const kein = await julius.page.waitForFunction(() => !/Neues Passwort|Link abgelaufen/.test((document.getElementById('konto-inhalt') || {}).textContent || '')).then(() => true, () => false);
      check('ungültiger Link bei lebender Sitzung: App öffnet normal', kein);
    });

    await gruppe('Vorauswahl beim Spielstart: nur ich, am Abend das letzte Spiel', async () => {
      /* Julius (10.11.): auf dem Geraet waren immer irgendwelche Spieler
         vorgewaehlt. Angemeldet soll nur der eigene Spieler gewaehlt sein,
         nach dem ersten Spiel des Abends dessen Aufstellung. */
      const neu = await geraet(browser, 'neu');
      await neu.page.locator('#konto-email').fill('julius@example.de');
      await neu.page.locator('#konto-pass').fill('neuesturnier2026');
      await neu.page.locator('[data-action="konto-login"]').click();
      await neu.page.waitForFunction(() => !document.body.classList.contains('gesperrt') && !!(window.DartKonto && window.DartKonto.nutzer()));
      const ich = await neu.page.evaluate(() => window.DartKonto.nutzer().id);
      const lineup1 = await neu.page.evaluate(() => window.__dart.state().lineup.slice());
      check('frisches Geraet: nur der eigene Spieler gewaehlt', lineup1.length === 1 && lineup1[0] === ich, JSON.stringify(lineup1));
      const anzahl = await neu.page.locator('.roster-item.selected').count();
      check('auch in der Spielerliste nur einer markiert', anzahl === 1, 'markiert: ' + anzahl);
      /* Ein Spiel von vorhin an diesem Abend: dessen Aufstellung gilt weiter. */
      const tobiId = await neu.page.evaluate(() => (window.__dart.activeProfiles().find((p) => p.name === 'Tobi') || {}).id);
      check('Tobi steht im Kader', !!tobiId);
      await neu.page.evaluate(([a, b]) => {
        const S = window.__dart.state();
        S.history.push({ id: 'abend_1', kind: 'quick', at: Date.now() - 20 * 60e3, players: [b, a], lineup: [b, a], winner: a, matches: [] });
        S.lineup = [a];
        window.__dart.save();
      }, [ich, tobiId]);
      await neu.page.reload();
      await neu.page.waitForFunction(() => !!window.__dart && !document.body.classList.contains('gesperrt') && !!(window.DartKonto && window.DartKonto.nutzer()));
      await neu.page.waitForFunction(() => window.__dart.state().lineup.length === 2);
      const lineup2 = await neu.page.evaluate(() => window.__dart.state().lineup.slice());
      check('Spiel von vorhin: dessen Aufstellung in derselben Reihenfolge', lineup2[0] === tobiId && lineup2[1] === ich, JSON.stringify(lineup2));
      /* Das Spiel ist von gestern: wieder nur ich. */
      await neu.page.evaluate(() => {
        const S = window.__dart.state();
        const e = S.history.find((h) => h.id === 'abend_1');
        e.at = Date.now() - 20 * 3600e3;
        window.__dart.save();
      });
      await neu.page.reload();
      await neu.page.waitForFunction(() => !!window.__dart && !document.body.classList.contains('gesperrt') && !!(window.DartKonto && window.DartKonto.nutzer()));
      await neu.page.waitForFunction(() => window.__dart.state().lineup.length === 1);
      const lineup3 = await neu.page.evaluate(() => window.__dart.state().lineup.slice());
      check('Spiel von gestern zaehlt nicht: nur ich', lineup3.length === 1 && lineup3[0] === ich, JSON.stringify(lineup3));
      /* Laufendes Spiel bleibt unangetastet. */
      await neu.page.evaluate(([a, b]) => {
        const S = window.__dart.state();
        S.history = S.history.filter((h) => h.id !== 'abend_1');
        S.lineup = [a, b];
        window.__dart.save();
      }, [ich, tobiId]);
      const unveraendert = await neu.page.evaluate(() => {
        const S = window.__dart.state();
        S.game = { id: 'lauf', kind: 'quick', done: false, players: S.lineup.slice(), p: S.lineup.slice(), legs: [] };
        const geaendert = window.__dart.lineupVorbelegen();
        S.game = null;
        return !geaendert && S.lineup.length === 2;
      });
      check('laufendes Spiel: Auswahl bleibt', unveraendert);
      neu.fehlerLog.forEach((f) => julius.fehlerLog.push(f));
      await neu.ctx.close();
    });

    await gruppe('Fehlerfreiheit', async () => {
      const alleFehler = julius.fehlerLog.concat(tobi.fehlerLog, lenas ? lenas.fehlerLog : []);
      check('keine JS-Fehler', alleFehler.length === 0, alleFehler.join(' | '));
    });
  } finally {
    if (browser) await browser.close();
    proc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (proc.exitCode === null) proc.kill('SIGKILL');
    try {
      /* Unter Windows haelt der eben beendete Server die DB manchmal noch fest. */
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* Wegwerf-Ordner */ }
    } catch (e) { /* Wegwerf-Verzeichnis */ }
  }

  console.log('\n' + (fehler ? fehler + ' von ' + geprueft + ' Prüfungen fehlgeschlagen' : 'Alle ' + geprueft + ' Prüfungen bestanden'));
  process.exit(fehler ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
