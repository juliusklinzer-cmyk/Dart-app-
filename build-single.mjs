/*
 * Baut aus index.html + CSS + JS eine einzelne, in sich geschlossene HTML-Datei.
 * Aufruf: npm run build
 *
 * Erzeugt:
 *   dart-turnier.html        komplette Seite (AirDrop, Mailanhang, USB-Stick)
 *   build/artifact.html      nur der Seiteninhalt, zum Veröffentlichen als Web-Seite
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const base64 = (p) => fs.readFileSync(path.join(ROOT, p)).toString('base64');

/*
 * Schriften und Logo wandern als data:-URL mit in die Datei. Sonst wären es
 * Verweise auf Nachbarordner, die es neben einer per AirDrop verschickten
 * Einzeldatei nicht gibt – die Datei sähe dann nackt aus. Kostet rund 100 KB,
 * dafür ist sie wirklich in sich geschlossen.
 */
const einbetten = (p, typ) => 'data:' + typ + ';base64,' + base64(p);

const css = (read('css/styles.css') + '\n' + read('css/effekte.css'))
  .replace(/url\('\.\.\/fonts\/([^']+)'\)/g,
    (_, datei) => "url('" + einbetten('fonts/' + datei, 'font/woff2') + "')")
  // Das Logo steht als Hintergrundbild genau einmal im CSS – deshalb landet
  // es hier auch nur einmal in der Datei, egal an wie vielen Stellen es
  // angezeigt wird.
  .replace(/url\('\.\.\/icons\/([^']+)'\)/g,
    (_, datei) => "url('" + einbetten('icons/' + datei, 'image/webp') + "')")
  // Reiter "WM" (css/wm.css) haengt einfach hinten an.
  + '\n' + read('css/wm.css');
// js/kamera.js bleibt bewusst draussen: die Kamera-Kopplung braucht den
// Server als Vermittler - in der Einzeldatei gaebe es nur einen toten Knopf.
// Die Checkout-Engine liegt doppelt im Buendel: als Skript auf der Seite und
// als Quelltext fuer den Blob-Worker (eine Einzeldatei hat keine Nachbardatei,
// aus der ein Worker laden koennte). "</" wird entschaerft, damit der Text den
// Script-Block nicht beendet.
const engineSrc = read('js/checkout-engine.js');
const workerSrc = read('js/checkout-worker.js').replace(/^importScripts\([^\n]*\n/m, '');
const quelltext = (t) => JSON.stringify(t).replace(/<\//g, '<\\/');
/* Die Ligadaten kommen von fremder Seite: ein "</script>" in einem Namen
   wuerde das Inline-Skript im Buendel beenden. */
const js = [read('js/liga-sdm.js').replace(/<\//g, '<\\/'), read('js/liga-daten.js'), read('js/sound.js'),
  /* Wurf-Effekte: die Bilder stecken schon im CSS, nichts vorab laden. */
  read('js/klang.js'), read('js/effekte.js').replace("ORDNER = 'icons/'", "ORDNER = ''"), read('js/feuer.js'), engineSrc,
  'window.__CHECKOUT_ENGINE_SRC = ' + quelltext(engineSrc) + ';\nwindow.__CHECKOUT_WORKER_SRC = ' + quelltext(workerSrc) + ';',
  read('js/checkout.js'),
  /* Reiter "WM": ohne Server nur der Spielplan aus js/wm-daten.js; das Logo
     der Eingangs-Animation kommt eingebettet (keine Nachbardatei). */
  read('js/wm-daten.js').replace(/<\//g, '<\\/'), read('js/wm.js').replace("'icons/wm-logo.webp'", () => JSON.stringify(einbetten('icons/wm-logo.webp', 'image/webp'))),
  read('js/app.js')]
  // Ohne Nachbardateien gibt es keinen Service Worker zu registrieren. Der
  // Block (mit Update-Logik, eigene Funktionen darin) endet mit der
  // schliessenden Klammer auf Einrueckung 2 vor dem Test-Kommentar.
  .join('\n')
  .replace(/\n  if \('serviceWorker' in navigator[\s\S]*?\n  \}\n(?=\n  \/\/ Für Tests)/, '\n');
if (/serviceWorker\.register|sw-neue-version/.test(js)) throw new Error('Service-Worker-Block im Buendel nicht entfernt');

const html = read('index.html');
const body = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>')).trim()
  .replace(/\n\s*<script src="[^"]+"><\/script>/g, '')
  // Ohne Server gibt es keine Konten. Der Abschnitt bliebe nicht nur tot
  // liegen, er verwiese auch auf ein Logo, das neben der Einzeldatei nicht
  // existiert – das gibt beim Öffnen eine Fehlermeldung in der Konsole.
  .replace(/\n\s*<!-- =+ KONTO =+ -->[\s\S]*?<\/section>/, '')
  // Die Kommentare zu den weggelassenen Skripten (Online-Schicht, Kamera)
  // gehoeren mit raus -- sie beschreiben Dateien, die es im Buendel nicht gibt.
  .replace(/\n\s*<!-- Optionale Online-Schicht[\s\S]*?-->/, '')
  .replace(/\n\s*<!-- Kamera-Kopplung \("Linse"\)[\s\S]*?-->/, '')
  .replace(/\n\s*<!-- <script src="js\/kamera\.js"><\/script> -->/, '');

/*
 * Der <head> kommt Zeile fuer Zeile aus index.html, damit Theme-Farbe,
 * Viewport und die iOS-Statusleiste nie wieder auseinanderlaufen (Audit
 * 08.11.2026, T-M1: hier standen noch #0e1116 und black-translucent, waehrend
 * index.html laengst #0d0a0b und black hatte). Nur die <link>-Zeilen fallen
 * weg -- Manifest, Icons und Stylesheet sind Nachbardateien, die es neben
 * einer Einzeldatei nicht gibt; das Stylesheet kommt eingebettet. Ein
 * einzeiliger Kommentar direkt ueber so einem Link erklaert nur ihn und
 * geht mit.
 */
const kopfZeilen = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>')).split('\n');
const kopf = [];
for (const zeile of kopfZeilen) {
  if (/^\s*<link\b/.test(zeile)) {
    if (kopf.length && /^\s*<!--.*-->\s*$/.test(kopf[kopf.length - 1])) kopf.pop();
    continue;
  }
  kopf.push(zeile);
}
const head = kopf.join('\n').trim();
const titel = (html.match(/<title>[^<]*<\/title>/) || ['<title>Okki Liga</title>'])[0];
const viewport = (html.match(/<meta name="viewport"[^>]*>/) || [''])[0];

const fragment = [
  titel,
  viewport,
  `<style>\n${css}\n</style>`,
  body,
  `<script>\n${js}\n</script>`
].join('\n');

const page = [
  '<!DOCTYPE html>',
  '<html lang="de">',
  '<head>',
  head,
  `<style>\n${css}\n</style>`,
  '</head>',
  '<body>',
  body,
  `<script>\n${js}\n</script>`,
  '</body>',
  '</html>'
].join('\n');

fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dart-turnier.html'), page);
fs.writeFileSync(path.join(ROOT, 'build/artifact.html'), fragment);

const kb = (s) => Math.round(s.length / 1024) + ' KB';
console.log(`dart-turnier.html   ${kb(page)}`);
console.log(`build/artifact.html ${kb(fragment)}`);
