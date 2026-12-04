/*
 * App-Icons von Okki Liga erzeugen (Julius 04.12.2026: Ringe wie eine
 * Dartscheibe, gruener Punkt in der Mitte; spaeter: ohne Schrift, dicke Ringe,
 * weil iOS den Namen ohnehin unter das Icon schreibt).
 *
 *   node tools/okki-icons.mjs
 *
 * Schreibt icons/icon-192.webp, icon-512.webp, icon-maskable-512.webp und
 * apple-touch-icon.png. Das Logo von Blink 180 liegt seitdem als
 * icons/blink180.webp (und blink180-touch.png fuer die Webseite).
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FONT = fs.readFileSync(path.join(ROOT, 'fonts', 'anton-400.woff2')).toString('base64');
// Masse 1:1 aus Julius' Canva-Entwurf (1500er Raster, 04.12.2026).
const svg = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 1500" width="512" height="512"><rect width="1500" height="1500" fill="#212421"/>
<g transform="translate(750 750) scale(${scale}) translate(-750 -750)">
<circle cx="750" cy="750" r="552.86" fill="#f0ece4"/><circle cx="750" cy="750" r="412.71" fill="#212421"/>
<circle cx="750" cy="750" r="367.68" fill="#d50c0c"/><circle cx="750" cy="750" r="217.43" fill="#ffffff"/>
<circle cx="750" cy="750" r="104.21" fill="#256343"/></g></svg>`;
const b = await chromium.launch(); const p = await b.newPage();
await p.setContent(`<style>@font-face{font-family:Anton;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'fonts', 'anton-400.woff2')).toString('base64')})}</style><div id=x></div>`);
const jobs = [['icon-192.webp', 192, 1, 'image/webp'], ['icon-512.webp', 512, 1, 'image/webp'], ['icon-maskable-512.webp', 512, 0.8, 'image/webp'], ['apple-touch-icon.png', 180, 1, 'image/png']];
for (const [name, size, scale, typ] of jobs) {
  const url = await p.evaluate(async ([s, size, typ]) => {
    await document.fonts.load('74px Anton');
    const blob = new Blob([s], { type: 'image/svg+xml' });
    const img = new Image(); img.src = URL.createObjectURL(blob); await img.decode(); await new Promise((r) => setTimeout(r, 300));
    const c = document.createElement('canvas'); c.width = c.height = size;
    c.getContext('2d').drawImage(img, 0, 0, size, size);
    return c.toDataURL(typ, 0.92);
  }, [svg(scale).replace('font-family="Anton"', 'font-family="Anton"'), size, typ]);
  fs.writeFileSync(path.join(ROOT, 'icons', name), Buffer.from(url.split(',')[1], 'base64'));
  console.log(name, fs.statSync(path.join(ROOT, 'icons', name)).size);
}
await b.close();
