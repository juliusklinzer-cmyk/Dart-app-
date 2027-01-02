/*
 * Alle Suiten nacheinander, Abbruch beim ersten Fehler.
 *
 *   node tests/alle.mjs          (npm run test:alle; deploy/deploy.sh ruft es auf)
 *
 * Reihenfolge: erst die schnellen Node-Suiten (Engine, Liga, Mail,
 * Mitteilungen), dann der Browser gegen index.html, dann das Buendel bauen
 * und dieselben Browser-Tests gegen dart-turnier.html, zuletzt Server-API
 * und Konto (zwei Geraete, dauert am laengsten). Das Buendel wird hier
 * gebaut, damit die Einzeldatei nie ungeprueft bleibt -- genau das war die
 * Luecke des Audits vom 08.11.2026 (T-H2).
 *
 * Kein npm, kein cross-env: jede Suite startet als eigener Node-Prozess mit
 * derselben Laufzeit (process.execPath), die Umgebung wird je Schritt
 * ergaenzt. So laeuft es auf Windows, in WSL und im Deploy gleich.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const SCHRITTE = [
  { name: 'Checkout-Engine', skript: 'tests/checkout-engine.mjs' },
  { name: 'Liga-Daten', skript: 'tests/liga-daten.mjs' },
  { name: 'Mail', skript: 'tests/mail.mjs' },
  { name: 'Mitteilungen', skript: 'tests/mitteilungen.mjs' },
  { name: 'Browser: index.html', skript: 'tests/e2e.mjs' },
  { name: 'Autodarts-Brücke', skript: 'tests/autodarts.mjs' },
  { name: 'Autodarts hängt: Wächter und Neustart', skript: 'tests/autodarts-waechter.mjs' },
  { name: 'Autodarts am Tablet', skript: 'tests/autodarts-tablet.mjs' },
  { name: 'Einzeldatei bauen', skript: 'build-single.mjs' },
  { name: 'Browser: dart-turnier.html', skript: 'tests/e2e.mjs', env: { TARGET: 'dart-turnier.html' } },
  { name: 'Server-API', skript: 'tests/api.mjs' },
  { name: 'WM-Tippspiel', skript: 'tests/wm.mjs' },
  { name: 'Mehrere Teams: Migration und Trennung', skript: 'tests/teams.mjs' },
  { name: 'Liga-Webseite (Vorschau)', skript: 'tests/liga-seite.mjs' },
  { name: 'Konto: zwei Geraete', skript: 'tests/konto.mjs' },
  { name: 'Game Day: zwei iPads', skript: 'tests/ligatag.mjs' },
  /* Abschlusstest (Julius 28.11.): ein ganzer Ligaabend an zwei iPads. */
  { name: 'Ligaabend: GAME DAY bis Spielbericht', skript: 'tests/ligaspiel-abschluss.mjs' },
  { name: 'Probe vor dem Spieltag: Übungsspiel als Game Day', skript: 'tests/ligatag-probe.mjs' }
];

/*
 * Schnellspur (Julius 20.12.2026): Hat sich seit dem letzten Deploy nur der
 * WM-Bereich oder nur Text (README, BACKLOG) geaendert, laufen nur Syntax,
 * Buendel und die WM-Suite. Alles andere: volle Runde. "Seit dem letzten
 * Deploy" = Git-Marke `deployt`, die deploy/deploy.sh nach jedem Erfolg
 * setzt; dazu zaehlt alles, was noch nicht committet ist. Ohne Marke, bei
 * einem Git-Fehler oder mit DARTS_TESTS=alle laeuft immer alles.
 */
const NUR_WM = /^(js\/wm[^/]*\.js|css\/wm\.css|server\/lib\/wm[^/]*\.mjs|server\/scripts\/wm-[^/]*\.mjs|server\/migrations\/\d+_wm_[^/]*\.sql|tests\/wm\.mjs|icons\/wm-[^/]*)$/;
const EGAL = /^(README\.md|BACKLOG\.md|CLAUDE\.md|audit-[^/]*\/.*|dart-turnier\.html|build\/artifact\.html|sw\.js)$/;
function geaendert() {
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) throw new Error((r.stderr || 'git ' + args.join(' ')).trim());
    return r.stdout.split('\n').filter((z) => z.trim());
  };
  const seit = git(['diff', '--name-only', 'deployt', 'HEAD']).map((z) => z.trim());
  const offen = git(['status', '--porcelain']).map((z) => z.slice(3).split(' -> ').pop().replace(/^"|"$/g, ''));
  return Array.from(new Set(seit.concat(offen)));
}
function auswahl() {
  if (process.env.DARTS_TESTS === 'alle') return { schritte: SCHRITTE, grund: 'DARTS_TESTS=alle' };
  let dateien;
  try { dateien = geaendert(); } catch (e) { return { schritte: SCHRITTE, grund: 'kein Stand vom letzten Deploy (' + e.message.split('\n')[0] + ')' }; }
  const fremd = dateien.filter((f) => !NUR_WM.test(f) && !EGAL.test(f));
  /* sw.js zaehlt nur als "egal", wenn sonst nur WM-Dateien dabei sind (CACHE hochgezaehlt). */
  if (fremd.length) return { schritte: SCHRITTE, grund: 'geaendert ausserhalb des WM-Bereichs: ' + fremd.slice(0, 5).join(', ') + (fremd.length > 5 ? ' …' : '') };
  if (!dateien.length) return { schritte: SCHRITTE, grund: 'nichts geaendert seit dem letzten Deploy' };
  const kurz = [
    { name: 'Syntax aller Skripte', syntax: true },
    ...SCHRITTE.filter((s) => s.skript === 'build-single.mjs' || s.skript === 'tests/wm.mjs')
  ];
  return { schritte: kurz, grund: 'nur WM-Bereich/Text geaendert (' + dateien.length + ' Dateien) – Schnellspur; volle Runde mit DARTS_TESTS=alle' };
}
function syntaxPruefen() {
  const r = spawnSync('git', ['ls-files', 'js/*.js', 'sw.js', 'server/*.mjs', 'server/lib/*.mjs', 'tests/*.mjs', '*.mjs'], { cwd: ROOT, encoding: 'utf8' });
  const dateien = r.stdout.split('\n').filter(Boolean);
  for (const f of dateien) {
    const c = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { cwd: ROOT, encoding: 'utf8' });
    if (c.status !== 0) { console.error(c.stderr); return 1; }
  }
  console.log('  ' + dateien.length + ' Dateien ohne Syntaxfehler');
  return dateien.length ? 0 : 1;
}

const wahl = auswahl();
const LISTE = wahl.schritte;
console.log('Testumfang: ' + LISTE.length + ' von ' + SCHRITTE.length + ' Suiten – ' + wahl.grund);
const start = Date.now();
for (const [i, s] of LISTE.entries()) {
  if (s.syntax) {
    console.log(`\n══ ${i + 1}/${LISTE.length} ${s.name} ══`);
    if (syntaxPruefen() !== 0) { console.error('\nFEHLER: Syntaxfehler. Abbruch.'); process.exit(1); }
    continue;
  }
  console.log(`\n══ ${i + 1}/${LISTE.length} ${s.name} (${s.skript}) ══`);
  const t = Date.now();
  const erg = spawnSync(process.execPath, [path.join(ROOT, s.skript)], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...(s.env || {}) }
  });
  const dauer = Math.round((Date.now() - t) / 1000);
  if (erg.error) {
    console.error(`\nFEHLER: ${s.name} liess sich nicht starten: ${erg.error.message}`);
    process.exit(1);
  }
  if (erg.status !== 0) {
    console.error(`\nFEHLER: ${s.name} ist nach ${dauer} s rot (Exit ${erg.status ?? erg.signal}). Abbruch.`);
    process.exit(erg.status || 1);
  }
  console.log(`── ${s.name}: gruen nach ${dauer} s ──`);
}
console.log(`\n${LISTE.length === SCHRITTE.length ? 'Alle' : 'Schnellspur:'} ${LISTE.length} Suiten gruen, ${Math.round((Date.now() - start) / 1000)} s insgesamt.`);
