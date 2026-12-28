/*
 * Test des Reiters "WM" (Tippspiel): Punkte, Sperren, Rangliste, Topf,
 * Tipp-Gaeste per Einladungslink. Startet den Server zweimal gegen eine
 * Wegwerf-Datenbank, jeweils mit fester Uhrzeit (DARTS_WM_JETZT).
 *
 * Aufruf: npm run test:wm
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../server/lib/password.mjs';
import * as W from '../server/lib/wm.mjs';
import { wmLive } from '../server/lib/wm-live.mjs';
import { wmBilder } from '../server/lib/wm-bilder.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.TEST_PORT) || 3197;
const BASIS = 'http://127.0.0.1:' + PORT;
const CODE = 'wm-test-einladung';
let fehler = 0, geprueft = 0;
function ok(b, was) { geprueft++; if (b) console.log('  ok   ' + was); else { fehler++; console.log('  FEHL ' + was); } }
function gleich(ist, soll, was) { ok(JSON.stringify(ist) === JSON.stringify(soll), was + (JSON.stringify(ist) === JSON.stringify(soll) ? '' : ' (war: ' + JSON.stringify(ist) + ', erwartet: ' + JSON.stringify(soll) + ')')); }

function geraet() {
  let cookie = '';
  return {
    async ruf(methode, pfad, body) {
      const kopf = { 'X-Darts-App': '1' };
      if (cookie) kopf.Cookie = cookie;
      if (body !== undefined) kopf['Content-Type'] = 'application/json';
      const res = await fetch(BASIS + pfad, { method: methode, headers: kopf, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const c of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) { const p = c.split(';')[0]; cookie = p.endsWith('=') ? '' : p; }
      let daten = null; try { daten = await res.json(); } catch (e) { /* leer */ }
      return { status: res.status, daten };
    }
  };
}

const IMPORT_TOKEN = 'wm-import-test-token';
async function imp(token, body) {
  const r = await fetch(BASIS + '/api/wm/import', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, daten: await r.json().catch(() => ({})) };
}
async function starte(dbDatei, jetzt, extra) {
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'main.mjs')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DARTS_DB: dbDatei, DARTS_INVITE_HASH: hashPassword(CODE),
      DARTS_SECURE_COOKIES: '0', DARTS_WM_JETZT: jetzt,
      DARTS_WM_IMPORT_HASH: crypto.createHash('sha256').update(IMPORT_TOKEN).digest('hex'), DARTS_LIGA_JETZT_TEST: '1', NODE_ENV: 'test', ...(extra || {}) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('Server abgestuerzt');
    try { if ((await fetch(BASIS + '/api/ping')).ok) return proc; } catch (e) { /* noch nicht */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server kam nicht hoch');
}
function stoppe(proc) { return new Promise((r) => { proc.on('exit', r); proc.kill(); }); }

async function main() {
  console.log('Regeln (server/lib/wm.mjs)');
  const d = W.ladeWmDaten();
  gleich(W.tippPunkte(d, { a: 3, b: 1 }, { a: 3, b: 1 }), 3, 'exakt 3:1 = 3');
  gleich(W.tippPunkte(d, { a: 3, b: 0 }, { a: 3, b: 1 }), 2, '3:0 bei 3:1 = 2 (Sieger)');
  gleich(W.tippPunkte(d, { a: 3, b: 2 }, { a: 3, b: 1 }), 2, '3:2 bei 3:1 = 2 (Sieger)');
  gleich(W.tippPunkte(d, { a: 4, b: 0 }, { a: 4, b: 3 }), 2, '4:0 bei 4:3 = 2 (Sieger)');
  gleich(W.tippPunkte(d, { a: 1, b: 3 }, { a: 3, b: 1 }), 0, 'falscher Sieger = 0');
  ok(W.ergebnisGueltig(d, 'R1', 3, 2) && !W.ergebnisGueltig(d, 'R1', 3, 3) && !W.ergebnisGueltig(d, 'R1', 4, 0) && W.ergebnisGueltig(d, 'R3', 4, 0), 'gueltige Ergebnisse je Runde');
  const sp = W.baueSpiele(d, new Map());
  gleich(sp.length, 127, '127 Spiele (64 + 32 + 16 + 8 + 4 + 2 + 1)');
  {
    const r28 = sp.find((m) => m.id === 'r1-28'), st = Date.parse('2026-12-14T20:15:00+01:00');
    ok(r28.start === st && W.tippOffen(d, r28, st - 1) && !W.tippOffen(d, r28, st) && !W.tippOffen(d, r28, st + 3600e3), 'Sperre exakt zum Sessionbeginn 20:15 (eine Millisekunde vorher offen, ab 20:15:00 zu)');
    const r46 = sp.find((m) => m.id === 'r1-46');
    ok(!W.zaehlt(d, r46) && !W.tippOffen(d, r46, Date.parse('2026-12-13T10:00:00+01:00')), 'Spiel vom 13.12. ist nie tippbar');
    const r44 = sp.find((m) => m.id === 'r1-44'), r28b = W.baueSpiele(d, new Map([['r1-28', { tag: '2026-12-16', session: 'A' }]])).find((m) => m.id === 'r1-28');
    ok(r44.start != null && r28b.start === st, 'von Hand verlegtes Spiel behaelt den urspruenglichen Tipp-Schluss');
    /* Frueher Start: ein Stand vor dem Tipp-Schluss sperrt die ganze Session ab diesem Zeitpunkt */
    const frueh = Date.parse('2026-12-14T19:58:00+01:00');
    const spF = W.baueSpiele(d, new Map([['r1-28', { saetze_a: 1, saetze_b: 0, live: 1, begonnen_at: new Date(frueh).toISOString() }]]));
    const gleicheSession = spF.filter((m) => m.tag === r28.tag && m.s === r28.s), anderes = gleicheSession.find((m) => m.id !== 'r1-28');
    ok(gleicheSession.length > 1 && gleicheSession.every((m) => m.start === frueh) && !W.tippOffen(d, anderes, frueh + 1000) && W.tippOffen(d, anderes, frueh - 1000),
      'Spiel laeuft 17 Min. zu frueh: ganze Session ab dem ersten Stand gesperrt');
    const spS = W.baueSpiele(d, new Map([['r1-28', { begonnen_at: '2026-12-14T21:30:00+01:00' }]]));
    ok(spS.find((m) => m.id === 'r1-28').start === st, 'spaeter Stand verschiebt den Tipp-Schluss nie nach hinten');
    /* Tipp-Schluss je Spiel (Julius 14.12.): 3. Spiel der Session (geschaetzt 22:15) bis 22:14:59 offen */
    const r41 = sp.find((m) => m.id === 'r1-41'), a41 = Date.parse('2026-12-14T22:15:00+01:00');
    ok(r41.start === a41 && W.tippOffen(d, r41, a41 - 1) && !W.tippOffen(d, r41, a41) && W.tippOffen(d, r41, st + 3600e3), '3. Spiel ist bis zu seinem eigenen Anwurf 22:15 tippbar, nicht nur bis zum Sessionbeginn');
    const z41 = W.baueSpiele(d, new Map([['r1-41', { zeit: '22:40' }]])).find((m) => m.id === 'r1-41');
    ok(z41.start === Date.parse('2026-12-14T22:40:00+01:00') && z41.planStart === st, 'offizielle PDC-Anwurfzeit bestimmt den Tipp-Schluss');
    const b41 = W.baueSpiele(d, new Map([['r1-41', { bz_beginn: Date.parse('2026-12-14T22:10:00+01:00') }]])).find((m) => m.id === 'r1-41');
    ok(b41.start === Date.parse('2026-12-14T22:10:00+01:00'), 'Bzzoiro-Plan 22:10 vor der Schaetzung 22:15: Tipp-Schluss 22:10');
    const b28 = W.baueSpiele(d, new Map([['r1-28', { bz_beginn: Date.parse('2026-12-14T20:20:00+01:00') }]])).find((m) => m.id === 'r1-28');
    ok(b28.start === st, 'spaeterer Bzzoiro-Plan verschiebt den Schluss nicht nach hinten');
    /* Vorlaeufige Punkte (Julius 14.12.) */
    gleich([W.vorlaeufigePunkte(d, { a: 3, b: 1 }, { a: 1, b: 0 }), W.vorlaeufigePunkte(d, { a: 1, b: 3 }, { a: 1, b: 0 }), W.vorlaeufigePunkte(d, { a: 3, b: 0 }, { a: 1, b: 1 })], [2, 0, 0], 'vorlaeufig: Fuehrender 2, sonst 0, Gleichstand 0');
    const spL = W.baueSpiele(d, new Map([['r1-28', { saetze_a: 1, saetze_b: 0, live: 1, legs_a: 0, legs_b: 0 }]]));
    const rlL = W.rangliste(d, spL, [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }], new Map([['x', new Map([['r1-28', { a: 3, b: 2 }]])], ['y', new Map([['r1-28', { a: 0, b: 3 }]])]]), new Map());
    ok(rlL[0].id === 'x' && rlL[0].punkte === 2 && rlL[0].livePunkte === 2 && rlL[0].exakt === 0 && rlL[1].punkte === 0, 'Tabelle zaehlt laufende Spiele vorlaeufig mit');
    const spE = W.baueSpiele(d, new Map([['r1-28', { saetze_a: 3, saetze_b: 2, live: 0 }]]));
    const rlE = W.rangliste(d, spE, [{ id: 'x', name: 'X' }], new Map([['x', new Map([['r1-28', { a: 3, b: 2 }]])]]), new Map());
    ok(rlE[0].punkte === 3 && rlE[0].livePunkte === 0, 'mit dem Endergebnis die echten Punkte');
    const spX = W.baueSpiele(d, new Map([['r1-28', { begonnen_at: '2026-12-12T21:00:00+01:00' }]]));
    ok(spX.find((m) => m.id === 'r1-28').start === st, 'Stand zwei Tage vorher (falsche Zuordnung) sperrt nicht');
  }
  {
    const z = (id, platz) => ({ id, platz, bezahlt: true });
    const a1 = W.auszahlung(d, [z('a', 1), z('b', 1), z('c', 3), z('d', 4)]);
    ok(a1.get('a') === 10 && a1.get('b') === 10 && !a1.has('c'), 'zwei Erste teilen den ganzen Topf (20 €), kein Zweiter');
    const a2 = W.auszahlung(d, [z('a', 1), z('b', 2), z('c', 2), z('d', 4)]);
    ok(a2.get('a') === 15 && a2.get('b') === 2.5 && a2.get('c') === 2.5 && !a2.has('d'), 'zwei Zweite teilen den einen Einsatz');
  }
  const r201 = sp.find((m) => m.id === 'r2-01');
  gleich([r201.a, r201.b], ['Luke Littler', 'Adam Sevada'], 'Runde 2 aus dem Turnierbaum (Sieger 1 und 2)');
  ok(!W.zaehlt(d, sp.find((m) => m.id === 'r1-01')), 'Spiel vom 11.12. zaehlt nicht (vor Tippstart)');
  {
    gleich([r201.tag, r201.s, r201.nr], ['2026-12-20', 'A', 3], 'Runde 2: fester Termin aus wm-daten.js (termine)');
    ok(r201.start === Date.parse('2026-12-20T22:15:00+01:00'), 'Runde 2: Tipp-Schluss = Session-Beginn + 1 Std. je Spiel davor');
    ok(W.tippOffen(d, r201, Date.parse('2026-12-20T12:00:00+01:00')) && !W.tippOffen(d, r201, r201.start), 'Runde 2 mit Termin ist bis zum Anwurf tippbar');
    const ids = Object.keys(d.termine);
    ok(ids.length === new Set(ids).size && ids.every((id) => sp.some((m) => m.id === id) && d.tage.some((t) => t.tag === d.termine[id].tag)), 'alle festen Termine gehoeren zu einem Spiel und einem Spieltag');
    const plaetze = ids.filter((id) => /^r2/.test(id)).map((id) => d.termine[id].tag + d.termine[id].s + d.termine[id].nr);
    ok(plaetze.length === new Set(plaetze).size, 'kein Platz in einer Session doppelt vergeben');
    const spV = W.baueSpiele(d, new Map([['r2-01', { tag: '2026-12-21', session: 'N', nr: 2 }]]));
    gleich([spV.find((m) => m.id === 'r2-01').tag, spV.find((m) => m.id === 'r2-01').s], ['2026-12-21', 'N'], 'Termin aus der Datenbank geht vor');
    /* Julius 23.12.: Die Reihenfolge eines Tages kommt aus dem Bzzoiro-Plan, sobald er fuer
       jedes Spiel eine eigene Zeit hat; die Schaetzung in termine sperrt kein Abendspiel mittags. */
    {
      const heute = sp.filter((m) => m.tag === '2026-12-23').sort((x, y) => (x.s === y.s ? x.nr - y.nr : x.s === 'N' ? -1 : 1));
      const dreh = heute.slice().reverse(), uhr = ['13:45', '14:50', '15:55', '16:40', '20:20', '21:15', '22:15', '23:15'];
      const bz = (zeiten) => new Map(dreh.map((m, i) => [m.id, { bz_beginn: Date.parse('2026-12-23T' + zeiten[i] + ':00+01:00') }]));
      const spR = W.baueSpiele(d, bz(uhr)), f = (liste, id) => liste.find((m) => m.id === id);
      gleich(dreh.map((m) => { const x = f(spR, m.id); return x.s + x.nr; }), ['N1', 'N2', 'N3', 'N4', 'A1', 'A2', 'A3', 'A4'], 'Bzzoiro-Plan mit eigenen Zeiten bestimmt Session und Platz');
      const spaet = f(spR, dreh[7].id);
      ok(spaet.start === Date.parse('2026-12-23T23:15:00+01:00') && W.tippOffen(d, spaet, Date.parse('2026-12-23T18:00:00+01:00')), 'laut Schaetzung mittags, laut Plan abends: bis zum Anwurf am Abend tippbar, nicht mittags gesperrt');
      const spP = W.baueSpiele(d, bz(uhr.map(() => '13:30')));
      gleich(heute.map((m) => f(spP, m.id).s + f(spP, m.id).nr), heute.map((m) => m.s + m.nr), 'Platzhalter (alle dieselbe Zeit) aendert die Reihenfolge nicht');
      const zH = bz(uhr); zH.set(dreh[0].id, Object.assign({}, zH.get(dreh[0].id), { tag: '2026-12-23', session: 'A', nr: 4 }));
      const spH = W.baueSpiele(d, zH);
      gleich([f(spH, dreh[0].id).s, f(spH, dreh[0].id).nr, f(spH, dreh[1].id).s + f(spH, dreh[1].id).nr], ['A', 4, f(sp, dreh[1].id).s + f(sp, dreh[1].id).nr], 'von Hand gesetzter Termin am Tag: der Bzzoiro-Plan ordnet nichts um');
    }
    /* 26.12.: Runde 3 lag laut Plan auch an anderen Tagen als geschaetzt; Spiele der
       naechsten Runde ohne Plan behalten ihren Platz. */
    {
      const plan = { 'r3-06': '27T13:45', 'r3-02': '27T15:15', 'r3-04': '27T16:45', 'r3-08': '27T20:15', 'r3-03': '27T21:45', 'r3-01': '27T23:15',
        'r3-13': '28T13:45', 'r3-07': '28T15:15', 'r3-10': '28T16:45', 'r3-11': '28T20:15', 'r3-05': '28T21:45', 'r3-09': '28T23:15',
        'r3-14': '29T13:45', 'r3-16': '29T15:15', 'r3-12': '29T16:45', 'r3-15': '29T20:15' };
      const zl = (p) => new Map(Object.entries(p).map(([id, z]) => [id, { bz_beginn: Date.parse('2026-12-' + z + ':00+01:00') }]));
      const sp3 = W.baueSpiele(d, zl(plan)), f = (liste, id) => liste.find((m) => m.id === id);
      const platz = (liste, id) => { const x = f(liste, id); return x.tag.slice(8) + x.s + x.nr; };
      gleich(Object.keys(plan).map((id) => platz(sp3, id)), ['27N1', '27N2', '27N3', '27A1', '27A2', '27A3', '28N1', '28N2', '28N3', '28A1', '28A2', '28A3', '29N1', '29N2', '29N3', '29A1'], 'Runde 3: der Plan ordnet auch ueber Tage hinweg');
      gleich([platz(sp3, 'r4-01'), platz(sp3, 'r4-02')], ['29A3', '29A2'], 'Spiele ohne Plan (naechste Runde) behalten ihren Platz');
      const s8 = f(sp3, 'r3-08');
      ok(s8.start === Date.parse('2026-12-27T20:15:00+01:00') && !W.tippOffen(d, s8, Date.parse('2026-12-27T20:30:00+01:00')), 'laut Schaetzung am 28., laut Plan am 27. abends: schliesst zum Anwurf am 27.');
      ok(f(sp3, 'r3-01').start === Date.parse('2026-12-27T23:15:00+01:00'), 'nach dem Plan geordnet: Tipp-Schluss ist die Zeit im Plan');
      const halb = Object.assign({}, plan); delete halb['r3-05'];
      const spH3 = W.baueSpiele(d, zl(halb));
      gleich(Object.keys(halb).map((id) => platz(spH3, id)), ['27N1', '27N2', '27N3', '27A1', '27A2', '27A3', '28N1', '28N2', '28N3', '28A1', '28A3', '29N1', '29N2', '29N3', '29A1'], 'fehlt im Plan ein Spiel: die anderen ordnen sich trotzdem nach dem Plan');
      ok(f(spH3, 'r3-05').tag === '2026-12-28' && f(spH3, 'r3-05').s === 'A' && f(spH3, 'r3-05').nr === 2, 'das Spiel ohne Zeit bleibt an seinem Platz im Plan (28.12. abends, Spiel 2)');
      /* Julius 27.12.: Stehen die Sieger der Runde 3 fest, haben die Achtelfinals Spieler,
         aber noch keine Zeit im Plan. Runde 3 muss trotzdem nach dem Plan geordnet bleiben
         (Humphries am 28. abends, Schindler am 27. abends). */
      const mitSiegern = zl(plan);
      ['r3-01', 'r3-02', 'r3-03', 'r3-04'].forEach((id) => mitSiegern.set(id, Object.assign({}, mitSiegern.get(id), { saetze_a: 4, saetze_b: 1, live: 0 })));
      const spS = W.baueSpiele(d, mitSiegern);
      gleich(Object.keys(plan).map((id) => platz(spS, id)), ['27N1', '27N2', '27N3', '27A1', '27A2', '27A3', '28N1', '28N2', '28N3', '28A1', '28A2', '28A3', '29N1', '29N2', '29N3', '29A1'], 'Sieger der Runde 3 stehen fest (Achtelfinale mit Spielern, ohne Zeit): Runde 3 bleibt nach dem Plan geordnet');
      gleich([platz(spS, 'r4-01'), platz(spS, 'r4-02')], ['29A3', '29A2'], '…und die Achtelfinals ohne Zeit behalten ihren Platz');
      /* Platzhalter: zwei Achtelfinals bekommen dieselbe Zeit. */
      const mitPlatzhalter = new Map(mitSiegern); ['r4-01', 'r4-02'].forEach((id) => mitPlatzhalter.set(id, { bz_beginn: Date.parse('2026-12-29T20:00:00+01:00') }));
      const spPl = W.baueSpiele(d, mitPlatzhalter);
      gleich(Object.keys(plan).map((id) => platz(spPl, id)), Object.keys(plan).map((id) => platz(spS, id)), 'Platzhalter-Zeiten der naechsten Runde kippen die Ordnung der Runde 3 nicht');
    }
    /* Julius 19.12.: alles bis zum Finale tippbar, auch ohne feste Spieler. */
    const frueh = Date.parse('2026-12-20T12:00:00+01:00');
    /* Seit 20.12. haben alle Spiele einen Termin; die Regeln fuer Spiele ohne Termin bleiben
       fuer Verlegungen bestehen und werden an einem Plan nur mit dem 20./21.12. geprueft. */
    const dO = Object.assign({}, d, { termine: Object.fromEntries(Object.entries(d.termine).filter(([id, t]) => t.tag <= '2026-12-21' || /^(hf|f)-/.test(id))) });
    const spO = W.baueSpiele(dO, new Map());
    const r220 = spO.find((m) => m.id === 'r2-20');
    ok(r220.tag == null && r220.startGrob && r220.start === Date.parse('2026-12-22T13:45:00+01:00') && W.tippOffen(dO, r220, frueh) && !W.tippOffen(dO, r220, r220.start), 'Runde 2 ohne Termin: tippbar bis zum ersten Tag der Runde ohne Ansetzung (22.12.)');
    const spB = W.baueSpiele(dO, new Map([['r2-20', { bz_beginn: Date.parse('2026-12-23T13:30:00+01:00') }], ['r2-21', { bz_beginn: Date.parse('2026-12-20T13:30:00+01:00') }], ['r2-22', { bz_beginn: Date.parse('2026-12-29T21:15:00+01:00') }],
      ['r3-02', { zu_at: '2026-12-27T12:45:00.000Z', tag: '2026-12-29', session: 'A', nr: 4 }]]));
    ok(spB.find((m) => m.id === 'r2-20').start === Date.parse('2026-12-23T13:30:00+01:00'), 'Runde 2 ohne Termin: freier Tag laut Bzzoiro geht vor');
    ok(spB.find((m) => m.id === 'r2-21').start === Date.parse('2026-12-22T13:45:00+01:00'), 'Bzzoiro-Tag, der schon voll angesetzt ist (20.12.), zaehlt nicht');
    ok(spB.find((m) => m.id === 'r2-22').start === Date.parse('2026-12-22T13:45:00+01:00'), 'Bzzoiro-Tag ausserhalb der Runde zaehlt nicht');
    ok(spB.find((m) => m.id === 'r3-02').start === Date.parse('2026-12-27T13:45:00+01:00') && !W.tippOffen(dO, spB.find((m) => m.id === 'r3-02'), Date.parse('2026-12-28T10:00:00+01:00')), 'einmal zu bleibt zu: spaeterer Termin oeffnet das Spiel nicht wieder');
    ok(sp.every((m) => m.tag && m.s && m.nr && !m.startGrob), 'alle Spiele bis zum Finale haben einen festen Termin');
    gleich([sp.find((m) => m.id === 'r4-01').tag, sp.find((m) => m.id === 'r4-01').s, sp.find((m) => m.id === 'r2-29').tag, sp.find((m) => m.id === 'hf-01').start], ['2026-12-29', 'A', '2026-12-23', Date.parse('2027-01-02T20:45:00+01:00')], 'Termine: Achtelfinale 1 am 29.12. abends, van Gerwen am 23.12., Halbfinale 20:45');
    const fin = sp.find((m) => m.id === 'f-01'), r301 = spO.find((m) => m.id === 'r3-01'), vf1 = sp.find((m) => m.id === 'vf-01');
    ok(!fin.a && !fin.b && fin.tag === '2027-01-03' && fin.start === Date.parse('2027-01-03T21:00:00+01:00') && W.zaehlt(d, fin) && W.tippOffen(d, fin, frueh), 'Finale: tbd – tbd, mit Termin, tippbar');
    ok(r301.start === Date.parse('2026-12-27T13:45:00+01:00') && W.tippOffen(dO, r301, frueh) && !W.tippOffen(dO, r301, r301.start), 'Runde 3 ohne Termin: zu ab der ersten Session der Runde');
    ok(fin.kannA.length + fin.kannB.length <= 128 && fin.kannA.length >= 32 && fin.kannA.includes('Luke Littler') && !fin.kannB.includes('Luke Littler'), 'Finale: links alle noch Moeglichen der oberen Haelfte');
    ok(!fin.kannA.some((n) => fin.kannB.includes(n)), 'niemand kann auf beiden Seiten landen');
    gleich(sp.find((m) => m.id === 'r3-01').kannA.slice().sort(), ['Adam Sevada', 'Luke Littler'], 'Runde 3: links die zwei aus dem Zubringer');
    ok(vf1.kannA.length >= 2 && vf1.kannA.every((n) => typeof n === 'string'), 'Viertelfinale: Liste der Moeglichen');
    const raus = new Set(sp.filter((m) => m.fertig).map((m) => (m.sieger === m.a ? m.b : m.a)));
    ok(!fin.kannA.concat(fin.kannB).some((n) => raus.has(n)), 'Ausgeschiedene stehen nicht mehr in der Liste');
    ok(!W.tippOffen(d, Object.assign({}, r301, { ausfall: true }), frueh) && !W.tippOffen(d, Object.assign({}, r301, { live: true }), frueh), 'Ausfall oder laufend: zu');
  }
  gleich(W.topf(d, [{ bezahlt: true }, { bezahlt: true }, { bezahlt: false }]), { summe: 10, bezahlt: 2, teilnehmer: 3, platz1: 5, platz2: 5 }, 'Topf bei 2 Bezahlten');
  gleich(W.topf(d, [{ bezahlt: true }]).platz1, 5, 'Topf bei 1 Bezahltem: Einsatz zurueck');

  {
    const { infoInhalt } = await import('../server/lib/wm-mail.mjs');
    const bs = Date.parse(d.bonusSchluss);
    const i0 = infoInhalt({ name: 'Anna <b>', url: 'https://x.de/#wm', titel: d.titel, bonusSchluss: bs, bonusFehlt: 0 });
    const i5 = infoInhalt({ name: 'Ben', url: 'https://x.de/#wm', titel: d.titel, bonusSchluss: bs, bonusFehlt: 5 });
    const i2 = infoInhalt({ name: 'Cara', url: 'https://x.de/#wm', titel: d.titel, bonusSchluss: bs, bonusFehlt: 2, test: true });
    ok(/13:30 Uhr/.test(i0.betreff) && /Sonntag, 20\.12\./.test(i0.text) && /sind gespeichert/.test(i0.text) && !i0.html.includes('Anna <b>') && i0.html.includes('https://x.de/#wm'), 'Info-Mail: Bonus-Schluss, Stand „gespeichert“, Name maskiert, Link');
    ok(/noch kein Bonus-Tipp/.test(i5.text) && /noch kein Bonus-Tipp/.test(i5.push.text) && /fehlen noch 2 von 5/.test(i2.html) && i2.betreff.startsWith('[Test] '), 'Info-Mail: persoenlicher Bonus-Stand, Test-Kennung');
  }
  console.log('Spielerfotos (server/lib/wm-bilder.mjs, Wikimedia gemockt)');
  {
    const m = new Map([['frederickkrueger', { name: 'Frederick Krueger' }], ['lukelittler', { name: 'Luke Littler' }], ['jonnyclayton', { name: 'Jonny Clayton' }], ['jamesclayton', { name: 'James Clayton' }]]);
    ok(W.spielerFinden(m, 'Fred Krueger').name === 'Frederick Krueger' && W.spielerFinden(m, 'Luke Littler').name === 'Luke Littler', 'Spieler tolerant gefunden (Fred/Frederick)');
    ok(W.spielerFinden(m, 'J. Clayton') === null, 'mehrdeutig (zwei J. Clayton) = kein Treffer');
    const bdb = new DatabaseSync(':memory:');
    for (const f of ['030_wm_konfig.sql', '031_wm_bz.sql', '033_wm_bilder.sql']) bdb.exec(fs.readFileSync(path.join(ROOT, 'server', 'migrations', f), 'utf8'));
    const jpg = Buffer.alloc(2000, 7), urls = [];
    const holen = async (url, art) => {
      urls.push(url);
      if (url.startsWith('https://query.wikidata.org/')) return { results: { bindings: [
        { p: { value: 'http://www.wikidata.org/entity/Q1' }, bild: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Luke%20Littler%202024.jpg' }, name: { value: 'Luke Littler' } },
        { p: { value: 'http://www.wikidata.org/entity/Q2' }, bild: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Krueger.jpg' }, name: { value: 'Frederick Krueger' }, alts: { value: 'Fred Krueger' } },
        { p: { value: 'http://www.wikidata.org/entity/Q3' }, bild: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Unfrei.jpg' }, name: { value: 'Rob Cross' } },
        { p: { value: 'http://www.wikidata.org/entity/Q4' }, bild: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Fremd.jpg' }, name: { value: 'Phil Taylor' } }] } };
      if (url.startsWith('https://commons.wikimedia.org/')) return { query: { pages: [
        { title: 'File:Luke Littler 2024.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/a.jpg', extmetadata: { Artist: { value: '<a href="x">Sandro Halank</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' } } }] },
        { title: 'File:Krueger.jpg', imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b.jpg/250px-b.jpg?utm_source=commons.wikimedia.org', extmetadata: { Artist: { value: 'Jemand' }, LicenseShortName: { value: 'CC BY 2.0' } } }] },
        { title: 'File:Unfrei.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/c.jpg', extmetadata: { Artist: { value: 'X' }, LicenseShortName: { value: 'Fair use' } } }] }] } };
      if (url === 'https://sports.bzzoiro.com/img/darts/player/77/') return { mime: 'image/png', fehlt: true, daten: Buffer.alloc(70) };
      if (art === 'bild') return { mime: 'image/jpeg', daten: jpg };
      throw new Error('unerwartet ' + url);
    };
    bdb.exec("INSERT INTO wm_bz_spieler (name_key, bz_id, name, updated_at) VALUES ('gerwynprice', 55, 'Gerwyn Price', 'x'), ('robcross', 77, 'Rob Cross', 'x')");
    const B = wmBilder({ db: bdb, jetzt: () => Date.parse('2026-12-14T12:00:00Z'), namen: () => ['Luke Littler', 'Fred Krueger', 'Rob Cross', 'Gerwyn Price'], holen });
    const z = await B.abgleich();
    const l = B.liste();
    ok(l.has('lukelittler') && l.has('fredkrueger') && !l.has('robcross') && !l.has('philtaylor'), 'freie Fotos fürs WM-Feld (Fred tolerant), unfreie Lizenz und Fremde ausgelassen');
    ok(z.treffer === 3 && l.get('gerwynprice') && l.get('gerwynprice').lizenz === 'Bzzoiro' && urls.includes('https://sports.bzzoiro.com/img/darts/player/55/'), 'ohne freies Foto: Spielerbild von Bzzoiro; fehlendes Bild (X-Image-Missing) bleibt Initialen');
    ok(l.get('lukelittler').urheber === 'Sandro Halank' && l.get('lukelittler').lizenz === 'CC BY-SA 4.0', 'Urheber ohne HTML und Lizenz gespeichert');
    ok(B.bild('lukelittler').bild.length === 2000 && urls.filter((u) => u.startsWith('https://query.wikidata.org/')).length === 1, 'Bild in der DB, genau eine SPARQL-Abfrage');
    const vorher = urls.length;
    await B.abgleich();
    ok(urls.filter((u, i) => i >= vorher && u.startsWith('https://upload.')).length === 0, 'zweiter Abgleich lädt unveränderte Bilder nicht neu');
  }

  console.log('Live-Stände (server/lib/wm-live.mjs, Bzzoiro gemockt)');
  {
    const ldb = new DatabaseSync(':memory:');
    ldb.exec(fs.readFileSync(path.join(ROOT, 'server', 'migrations', '030_wm_konfig.sql'), 'utf8'));
    ldb.exec(fs.readFileSync(path.join(ROOT, 'server', 'migrations', '031_wm_bz.sql'), 'utf8'));
    const t0 = Date.parse('2026-12-14T20:40:00+01:00');
    const lsp = W.baueSpiele(d, new Map());
    const rufe = [], importe = [];
    const antworten = {
      'matches/live/?limit=50': { count: 2, results: [
        { id: 900, status: 'live', player1: { name: 'Haruki Muramatsu' }, player2: { name: 'Kim Huybrechts' }, player1_sets: 1, player2_sets: 2 },
        { id: 901, status: 'live', player1: { name: 'Max Muster' }, player2: { name: 'Erika Muster' }, player1_sets: 0, player2_sets: 0 }] },
      'matches/900/': { id: 900, status: 'live', player1_sets: 1, player2_sets: 2, player1_legs: 2, player2_legs: 1 }
    };
    const L = wmLive({ db: ldb, wmId: d.id, spiele: () => lsp, jetzt: () => t0,
      eintragImportieren: (e, von, aus) => { importe.push([e, von]); aus.gespeichert.push('x'); },
      holeJson: async (pfad, key) => { rufe.push([pfad, key]); if (!antworten[pfad]) { const f = new Error('HTTP 404'); f.status = 404; throw f; } return antworten[pfad]; } });
    gleich(await L.takt(), null, 'ohne Schluessel keine Abfrage');
    gleich(rufe.length, 0, 'ohne Schluessel kein Aufruf bei Bzzoiro');
    L.schluesselSetzen('test-schluessel-1234567890');
    ok(L.status().gesetzt && !('wert' in L.status()) && !JSON.stringify(L.status()).includes('test-schluessel'), 'Status verraet den Schluessel nicht');
    await L.takt();
    gleich(rufe.map((r) => r[0]), ['matches/live/?limit=50', 'matches/900/'], 'Liste + Einzelansicht nur fuer das WM-Spiel');
    ok(rufe.every((r) => r[1] === 'test-schluessel-1234567890'), 'Schluessel geht an Bzzoiro');
    gleich(importe.map((x) => [x[0].a, x[0].sa, x[0].sb, x[0].legsA, x[0].legsB, x[0].live, x[1]]), [['Haruki Muramatsu', 1, 2, 2, 1, true, 'live']], 'Live-Stand mit Legs, fremdes Turnier ignoriert');
    antworten['matches/live/?limit=50'] = { count: 0, results: [] };
    antworten['matches/900/'] = { id: 900, status: 'finished', player1: { name: 'Haruki Muramatsu' }, player2: { name: 'Kim Huybrechts' }, player1_sets: 1, player2_sets: 3 };
    importe.length = 0;
    await L.takt();
    gleich(importe.map((x) => [x[0].sa, x[0].sb, x[0].live]), [[1, 3, false]], 'verschwundenes Spiel: Endergebnis nachgeholt');
    /* 16.12.: Bzzoiro schreibt "Białecki", unser Plan "Bialecki". */
    gleich(W.namensSchluessel('Sebastian Białecki'), 'sebastianbialecki', 'ł wird l, nicht verschluckt');
    gleich([W.namensSchluessel('Søren Đurić'), W.namensSchluessel('Groß'), W.namensSchluessel('José Müller')], ['sorenduric', 'gross', 'josemuller'], 'ø, đ, ß und Akzente');
    gleich([{ quelle: 'pdc', saetze_a: 3, saetze_b: 1, live: 0 }, { quelle: 'pdc', saetze_a: 1, saetze_b: 1, live: 1 }, { quelle: 'pdc', saetze_a: null, live: 0 }, { quelle: 'live', saetze_a: 3, saetze_b: 1, live: 0 }, {}].map(W.offiziellFertig),
      [true, false, false, false, false], 'nur ein fertiger PDC-Stand ist vor den Live-Daten geschuetzt');
    antworten['matches/live/?limit=50'] = { count: 1, results: [{ id: 902, status: 'live', player1: { name: 'Sebastian Białecki' }, player2: { name: 'Christian Perez' }, player1_sets: 0, player2_sets: 1, player1_legs: 1, player2_legs: 0 }] };
    importe.length = 0;
    await L.takt();
    gleich(importe.map((x) => [x[0].a, x[0].b, x[0].sa, x[0].sb, x[0].live]), [['Sebastian Bialecki', 'Christian Perez', 0, 1, true]], 'Białecki – Perez wird live zugeordnet');
    antworten['matches/live/?limit=50'] = { count: 0, results: [] };
    antworten['matches/902/'] = { id: 902, status: 'finished', player1: { name: 'Sebastian Białecki' }, player2: { name: 'Christian Perez' }, player1_sets: 1, player2_sets: 3 };
    importe.length = 0;
    await L.takt();
    gleich(importe.map((x) => [x[0].a, x[0].sa, x[0].sb, x[0].live]), [['Sebastian Bialecki', 1, 3, false]], '…und sein Endstand auch');
    antworten['tournaments/?limit=100&offset=0'] = { count: 4, results: [{ id: 5, name: 'PDC World Championship 2025' }, { id: 97, name: 'PDC World Championship 2026' }, { id: 1, name: 'World Matchplay 2026' }, { id: 2, name: 'PDC World Championship 26/27' }] };
    const pr = await L.pruefen();
    ok(pr.ok && pr.wm === 'PDC World Championship 26/27' && L.status().pruefung.wm, 'Pruefung beim Speichern findet die richtige WM (26/27, nicht die alte 2025) in der Turnierliste');
    /* Zusatzdaten: Zuordnung tolerant, Ausrichtung gedreht, Quoten/H2H/Prognose/Rang */
    {
      const zdb = new DatabaseSync(':memory:');
      for (const f of ['030_wm_konfig.sql', '031_wm_bz.sql', '033_wm_bilder.sql']) zdb.exec(fs.readFileSync(path.join(ROOT, 'server', 'migrations', f), 'utf8'));
      const tz = Date.parse('2026-12-14T20:10:00+01:00');
      const imp = [];
      const P1 = { id: 11, name: 'Haruki Muramatsu', country_code: 'JP', elo_overall: 1500 }, P2 = { id: 12, name: 'Kimberly Huybrechts', country_code: 'BE', elo_overall: 1700 };
      const ant = {
        'tournaments/?limit=100&offset=0': { results: [{ id: 5, name: 'PDC World Championship 2025' }, { id: 96, name: 'PDC World Championship 25/26' }, { id: 7, name: 'Women\'s World Championship' }, { id: 213, name: 'PDC World Championship 26/27' }] },
        'matches/?tournament=213&limit=100&offset=0': { count: 2, next: 'x', results: [{ id: 950, player1: P1, player2: P2, status: 'scheduled', sets_detail: null, first_to_throw_id: 12, best_of_sets: 5, best_of_legs: 5, stats: { player1: { average: null }, player2: { average: null } } }] },
        'matches/?tournament=213&limit=100&offset=1': { count: 2, next: null, results: [{ id: 6939, player1: { id: 1, name: 'Lukas Wenig' }, player2: { id: 2, name: 'Vicky Pruim' }, status: 'finished', player1_sets: 3, player2_sets: 0, winner_id: 1, best_of_sets: 5, best_of_legs: 5 }] },
        'predictions/?upcoming=true&limit=100&offset=0': { results: [{ match: { id: 950, player1: P1, player2: P2 }, prob_player1_wins: 30, prob_player2_wins: 70, confidence: 'high' }] },
        'rankings/?limit=100&offset=0': { results: [{ position: 21, ranking_type: 'pdc_oom', player: P2 }, { position: 64, ranking_type: 'pdc_oom', player: P1 }, { position: 1, ranking_type: 'andere', player: P1 }] },
        'players/12/': { id: 12, name: 'Kimberly Huybrechts', avg_average: 94.37, avg_checkout_pct: 38.2, avg_180s: 3.1, legs_won_pct: 55 },
        'players/11/': { id: 11, name: 'Haruki Muramatsu' },
        'matches/950/odds/': { source: 'multi', bookmakers: [{ bookmaker: 'Bet365', odds_player1: 3.0, odds_player2: 1.4, movement_player1: 'DRIFTING', movement_player2: 'SHORTENING' }, { bookmaker: 'Unibet', odds_player1: 2.8, odds_player2: 1.44, movement_player1: 'DRIFTING', movement_player2: 'STABLE' }] },
        'matches/950/h2h/': { total_matches: 2, player1_wins: 0, player2_wins: 2, player1_avg: 88.5, player2_avg: 95.25, recent_matches: [{ date: '2025-05-01', tournament: { name: 'Players Championship 9' }, round_name: 'Last 64', winner: 'player2', player1_sets: 2, player2_sets: 6 }] }
      };
      const Z = wmLive({ db: zdb, wmId: d.id, spiele: () => lsp, jetzt: () => tz, eintragImportieren: (e, v) => imp.push(e),
        holeJson: async (pfad) => { if (!ant[pfad]) { const f = new Error('HTTP 404 ' + pfad); f.status = 404; throw f; } return ant[pfad]; } });
      Z.schluesselSetzen('test-schluessel-1234567890');
      gleich(await Z.zusatz(), ['plan', 'prognose', 'rangliste', 'quoten'], 'Zusatz: alle vier Abgleiche liefen');
      const zm = Z.fuerSpiele().get('r1-28');
      ok(zm && zm.anwurf === 'a', 'Zuordnung trotz "Kimberly" statt "Kim", gedreht: Anwurf Huybrechts = unser a');
      gleich(zm.prognose, [70, 30], 'Prognose in unserer Ausrichtung (Huybrechts 70 %)');
      gleich(zm.trend, ['fallend', 'steigend'], 'Quoten-Trend gedreht: Huybrechts faellt, Muramatsu steigt');
      const q = imp.find((e) => e.quoten);
      gleich(q && [q.a, q.b, q.quoten], ['Kim Huybrechts', 'Haruki Muramatsu', [1.42, 2.9]], 'Durchschnittsquote der Buchmacher in unserer Ausrichtung');
      const zf = Z.fuerSpiel('r1-28');
      ok(zf.buchmacher.length === 2 && zf.buchmacher[0].q[0] === 1.4 && zf.h2h.siege[0] === 2 && zf.h2h.avg[0] === 95.25 && zf.h2h.letzte[0].sieger === 'a', 'Buchmacher und Direktvergleich gedreht');
      const spd = Z.spielerDaten();
      ok(spd.kimberlyhuybrechts && spd.kimberlyhuybrechts.rang === 21 && spd.harukimuramatsu.elo === 1500, 'Rangliste und ELO gemerkt');
      const wenig = imp.find((e) => e.a === 'Lukas Wenig' && e.sa === 3 && e.sb === 0 && !e.live);
      ok(!!wenig, 'verpasstes Endergebnis (Seite 2 der Liste, nie live gesehen) wird nachgeholt');
      ok(spd.kimberlyhuybrechts.karriere && spd.kimberlyhuybrechts.karriere.avg === 94.4 && spd.kimberlyhuybrechts.karriere.co === 38.2 && !spd.harukimuramatsu.karriere, 'Karrierewerte nur für bekannte WM-Spieler');
      gleich(await Z.zusatz(), [], 'zweiter Durchgang gleich danach: nichts (Takte)');
      /* Haengt ein Spiel bei uns noch auf "live" (Serverneustart im Spiel),
         holt der Spielplan-Abgleich den Endstand trotzdem. */
      const haengt = lsp.map((m) => (m.a === 'Lukas Wenig' || m.b === 'Lukas Wenig') ? Object.assign({}, m, { erg: { a: 0, b: 1 }, live: true, fertig: false }) : m);
      const imp2 = [];
      const Z2 = wmLive({ db: zdb, wmId: d.id, spiele: () => haengt, jetzt: () => tz, eintragImportieren: (e) => imp2.push(e),
        holeJson: async (pfad) => { if (!ant[pfad]) { const f = new Error('HTTP 404 ' + pfad); f.status = 404; throw f; } return ant[pfad]; } });
      await Z2.zusatz();
      ok(imp2.some((e) => e.a === 'Lukas Wenig' && e.sa === 3 && e.sb === 0 && !e.live), 'haengender Live-Stand wird mit dem Endstand abgeschlossen');
      zdb.close();
    }
    /* 15.12.: Spiel hing auf dem letzten Live-Stand, weil Bzzoiro das Ende spaet meldete.
       Der Plan-Abgleich muss den Endstand trotz Live-Stand holen, und zwar alle 5 Min. */
    {
      const zdb = new DatabaseSync(':memory:');
      for (const f of ['030_wm_konfig.sql', '031_wm_bz.sql', '033_wm_bilder.sql']) zdb.exec(fs.readFileSync(path.join(ROOT, 'server', 'migrations', f), 'utf8'));
      const spLive = W.baueSpiele(d, new Map([['r1-28', { saetze_a: 2, saetze_b: 1, live: 1, legs_a: 1, legs_b: 0 }]]));
      let tz = Date.parse('2026-12-14T21:30:00+01:00');
      const imp = [];
      const fertig = { id: 950, player1: { id: 11, name: 'Haruki Muramatsu' }, player2: { id: 12, name: 'Kim Huybrechts' }, status: 'finished', player1_sets: 1, player2_sets: 3 };
      const ant = {
        'tournaments/?limit=100&offset=0': { results: [{ id: 213, name: 'PDC World Championship 26/27' }] },
        'matches/?tournament=213&limit=100&offset=0': { count: 1, next: null, results: [Object.assign({}, fertig, { status: 'inprogress', player1_sets: 1, player2_sets: 2 })] }
      };
      const Z = wmLive({ db: zdb, wmId: d.id, spiele: () => spLive, jetzt: () => tz, eintragImportieren: (e) => imp.push(e),
        holeJson: async (pfad) => { if (!ant[pfad]) { const f = new Error('HTTP 404 ' + pfad); f.status = 404; throw f; } return ant[pfad]; } });
      Z.schluesselSetzen('test-schluessel-1234567890');
      await Z.zusatz();
      ok(!imp.some((e) => !e.live && e.sa != null), 'solange Bzzoiro "laeuft" meldet: kein Endstand');
      ant['matches/?tournament=213&limit=100&offset=0'] = { count: 1, next: null, results: [fertig] };
      tz += 6 * 60e3;
      const lauf = await Z.zusatz();
      ok(lauf.includes('plan'), 'Plan-Abgleich nach 5 Min. wieder dran, solange ein Spiel live ist');
      const fe = imp.find((e) => !e.live && e.sa != null);
      ok(fe && fe.a === 'Haruki Muramatsu' && fe.sa === 1 && fe.sb === 3, 'Endstand ersetzt den haengenden Live-Stand');
      zdb.close();
    }
    const vorher = rufe.length;
    const L2 = wmLive({ db: ldb, wmId: d.id, spiele: () => lsp, jetzt: () => Date.parse('2026-12-14T09:00:00+01:00'), eintragImportieren: () => {}, holeJson: async () => { rufe.push(['?']); return []; } });
    await L2.takt();
    gleich(rufe.length, vorher, 'ausserhalb der Sessions keine Abfrage');
    /* 28.12.: Humphries war schnell fertig, van Veen – Gurney begann 45 Minuten
       vor der angesetzten Zeit. In der Luecke muss weiter gefragt werden. */
    {
      const abend = lsp.filter((m) => m.tag === '2026-12-14' && m.s === 'A' && m.a && m.b && m.start != null).sort((x, y) => x.start - y.start);
      const erstes = abend[0], zweites = abend[1];
      const luecke = lsp.map((m) => (m.id === erstes.id ? Object.assign({}, m, { fertig: true }) : m));
      const LF = wmLive({ db: ldb, wmId: d.id, spiele: () => luecke, jetzt: () => 0, eintragImportieren: () => {}, holeJson: async () => [] });
      ok(zweites.start - erstes.start >= 30 * 60e3 && LF.imFenster(erstes.start + 20 * 60e3) && erstes.start + 20 * 60e3 < zweites.start - 10 * 60e3,
        'erstes Spiel der Session fertig, das zweite noch nicht dran: Live-Abfrage laeuft weiter');
      ok(!LF.imFenster(erstes.start - 30 * 60e3), 'vor der Session weiterhin keine Abfrage');
      const tL = erstes.start + 20 * 60e3;
      gleich(W.sperreNachReihenfolge(luecke, tL).map((m) => m.id), [zweites.id], 'Spiel davor fertig: das naechste der Session ist zu, auch vor seiner Zeit');
      gleich(W.sperreNachReihenfolge(lsp, tL).length, 0, 'Spiel davor laeuft noch: nichts wird vorzeitig gesperrt');
      gleich(W.sperreNachReihenfolge(luecke, erstes.start - 3600e3).length, 0, 'vor Beginn der Session sperrt die Reihenfolge nichts');
      ok(W.tippOffen(d, zweites, tL), 'ohne die Reihenfolge waere das zweite Spiel noch offen gewesen');
      const ausf = lsp.map((m) => (m.id === zweites.id ? Object.assign({}, m, { ausfall: true }) : m));
      gleich(W.sperreNachReihenfolge(ausf, tL).length, 0, 'erstes Spiel laeuft, zweites faellt aus: das dritte bleibt offen');
      const weit = luecke.map((m) => (m.id === zweites.id ? Object.assign({}, m, { start: tL + 5 * 3600e3 }) : m));
      ok(!W.sperreNachReihenfolge(weit, tL).some((m) => m.id === zweites.id), 'ein Spiel, das erst Stunden spaeter angesetzt ist, sperrt die Reihenfolge nicht');
      /* Waechter */
      gleich(W.pruefeSpielplan(d, lsp, erstes.start - 3600e3, new Map()).length, 0, 'Waechter: sauberer Plan, kein Fund');
      gleich(W.pruefeSpielplan(d, lsp, erstes.start - 3600e3, new Map([[zweites.id, 'live']])).map((f) => [f.id, f.art]), [[zweites.id, 'laeuft-offen']], 'Waechter: laut Bzzoiro live, bei uns offen');
      const spaeter = lsp.find((m) => m.runde === 'R3' && m.tag && m.sessionStart != null);
      const zuFrueh = lsp.map((m) => (m.id === spaeter.id ? Object.assign({}, m, { start: erstes.start }) : m));
      ok(W.pruefeSpielplan(d, zuFrueh, erstes.start + 60e3, new Map()).some((f) => f.id === spaeter.id && f.art === 'frueh-zu'), 'Waechter: Spiel gesperrt, dessen Session erst Tage spaeter beginnt');
      const dopp = lsp.map((m) => (m.id === zweites.id ? Object.assign({}, m, { nr: erstes.nr }) : m));
      ok(W.pruefeSpielplan(d, dopp, erstes.start - 3600e3, new Map()).some((f) => f.art === 'doppelt'), 'Waechter: zwei Spiele auf demselben Platz');
    }
    const L3 = wmLive({ db: ldb, wmId: d.id, spiele: () => lsp, jetzt: () => t0, eintragImportieren: () => {}, holeJson: async () => { const f = new Error('HTTP 402'); f.status = 402; throw f; } });
    await L3.takt();
    ok(/402/.test(L3.status().letzterFehler), 'Fehler 402 wird als Status gemeldet');
    ldb.close();
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-wm-'));
  const dbDatei = path.join(tmp, 'test.db');
  let proc = await starte(dbDatei, '2026-12-14T10:00:00+01:00');
  try {
    console.log('API vor der Session (14.12., 10:00)');
    const anna = geraet(), ben = geraet();
    gleich((await anna.ruf('POST', '/api/register', { invite: CODE, email: 'anna@test.de', name: 'Anna', password: 'geheim-1234567' })).status, 201, 'Anna registriert');
    gleich((await ben.ruf('POST', '/api/register', { invite: CODE, email: 'ben@test.de', name: 'Ben', password: 'geheim-1234567' })).status, 201, 'Ben registriert');
    const db = new DatabaseSync(dbDatei);
    db.prepare("UPDATE users SET rolle = 'admin' WHERE email = 'anna@test.de'").run();
    gleich((await ben.ruf('GET', '/api/wm/live')).status, 403, 'Live-Schluessel: nur Betreiber');
    gleich((await ben.ruf('PUT', '/api/wm/live', { schluessel: 'x'.repeat(30) })).status, 403, 'Live-Schluessel setzen: nur Betreiber');
    db.prepare("UPDATE users SET admin = 1 WHERE email = 'anna@test.de'").run();
    gleich((await anna.ruf('PUT', '/api/wm/live', { schluessel: 'kurz' })).status, 400, 'Live-Schluessel: Unsinn abgelehnt');
    const ls = await anna.ruf('PUT', '/api/wm/live', { schluessel: 'abcdef0123456789abcdef' });
    ok(ls.status === 200 && ls.daten.gesetzt && !JSON.stringify(ls.daten).includes('abcdef0123'), 'Live-Schluessel gespeichert, Antwort ohne Schluessel');
    ok((await anna.ruf('GET', '/api/wm')).daten.ich.betreiber === true && (await ben.ruf('GET', '/api/wm')).daten.ich.betreiber === false, 'betreiber-Flag nur fuer Anna');
    gleich((await anna.ruf('PUT', '/api/wm/live', { schluessel: '' })).daten.gesetzt, false, 'Live-Schluessel geloescht');
    db.prepare("UPDATE users SET admin = 0 WHERE email = 'anna@test.de'").run();
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { erg: { a: 3, b: 1 } })).status, 403, 'Team-Admin (nicht Betreiber) darf keine Ergebnisse eintragen');
    db.prepare("UPDATE users SET admin = 1 WHERE email = 'anna@test.de'").run();
    gleich((await anna.ruf('PUT', '/api/wm/tipp/r1-28', { a: 3, b: 1 })).status, 403, 'Tipp ohne Teilnahme abgelehnt');
    gleich((await anna.ruf('POST', '/api/wm/teilnahme', { dabei: true })).status, 200, 'Anna nimmt teil');
    gleich((await ben.ruf('POST', '/api/wm/teilnahme', { dabei: true })).status, 200, 'Ben nimmt teil');
    gleich((await anna.ruf('PUT', '/api/wm/tipp/r1-28', { a: 3, b: 1 })).status, 200, 'Anna tippt Huybrechts 3:1');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-28', { a: 3, b: 0 })).status, 200, 'Ben tippt 3:0');
    gleich((await anna.ruf('PUT', '/api/wm/tipp/r1-28', { a: 3, b: 3 })).status, 400, 'ungueltiges Ergebnis 3:3 abgelehnt');
    gleich((await anna.ruf('PUT', '/api/wm/tipp/r1-01', { a: 3, b: 0 })).status, 409, 'Spiel vor Tippstart nicht tippbar');
    gleich((await anna.ruf('PUT', '/api/wm/bonus', { art: 'hf1', spieler: 'Luke Littler' })).status, 200, 'Bonus: Littler in Viertel 1');
    gleich((await anna.ruf('PUT', '/api/wm/bonus', { art: 'hf2', spieler: 'Luke Littler' })).status, 400, 'Bonus: falsches Viertel abgelehnt');
    gleich((await anna.ruf('PUT', '/api/wm/bonus', { art: 'hf1', spieler: 'James Wade' })).status, 409, 'Bonus: ausgeschiedener Spieler abgelehnt');
    let g = (await ben.ruf('GET', '/api/wm')).daten;
    const s28 = g.spiele.find((m) => m.id === 'r1-28');
    ok(s28.offen && s28.meinTipp && s28.meinTipp.b === 0, 'Ben sieht seinen offenen Tipp');
    ok(!s28.tipps, 'fremde Tipps vor der Sperre unsichtbar');
    ok(Array.isArray(s28.getippt) && s28.getippt.length >= 2 && s28.getippt.includes(g.ich.id) && s28.getippt.every((x) => typeof x !== 'object'), 'vor der Sperre nur sichtbar, wer getippt hat (ohne Tipp)');
    gleich(g.ich.darfPflegen, false, 'Ben darf keine Ergebnisse pflegen');
    gleich((await ben.ruf('PUT', '/api/wm/spiel/r1-28', { erg: { a: 3, b: 1 } })).status, 403, 'Ergebnis pflegen ohne Admin abgelehnt');

    console.log('WM-Einladung und Tipp-Gast');
    const e = await ben.ruf('POST', '/api/einladungen', { art: 'wm' });
    ok(e.status === 201 && /^e_/.test(e.daten.token), 'Ben erzeugt WM-Link');
    const e2 = await ben.ruf('POST', '/api/einladungen', { art: 'wm' });
    gleich(e2.daten.token, e.daten.token, 'zweiter Abruf liefert denselben Link');
    const cara = geraet(), dirk = geraet();
    gleich((await cara.ruf('POST', '/api/register', { invite: e.daten.token, email: 'cara@test.de', name: 'Cara', password: 'geheim-1234567' })).status, 201, 'Cara registriert ueber WM-Link');
    gleich((await dirk.ruf('POST', '/api/register', { invite: e.daten.token, email: 'dirk@test.de', name: 'Dirk', password: 'geheim-1234567' })).status, 201, 'Dirk nutzt denselben Link');
    const me = (await cara.ruf('GET', '/api/me')).daten;
    ok(me && (me.nutzer || me).nurWm === true, 'Cara ist Tipp-Gast (nurWm)');
    gleich((await cara.ruf('GET', '/api/users')).status, 403, 'Tipp-Gast sieht keine Spielerliste');
    gleich((await cara.ruf('GET', '/api/kasse')).status, 403, 'Tipp-Gast sieht keine Kasse');
    const ul = (await ben.ruf('GET', '/api/users')).daten;
    ok(JSON.stringify(ul).indexOf('Cara') < 0, 'Tipp-Gast steht in keiner Mannschaftsliste');
    g = (await cara.ruf('GET', '/api/wm')).daten;
    ok(g.ich.dabei && g.rangliste.length === 4, 'Cara ist automatisch im Tippspiel der Mannschaft (4 Teilnehmende)');
    gleich((await cara.ruf('PUT', '/api/wm/tipp/r1-28', { a: 1, b: 3 })).status, 200, 'Cara tippt');
    /* Einsatz (Julius 13.12.): jeder Mitspieler zaehlt als bezahlt, Hinweis nur einmal bestaetigen. */
    let gd = (await dirk.ruf('GET', '/api/wm')).daten;
    ok(gd.ich.zahlungErledigt === false && gd.rangliste.every((z) => z.bezahlt === true), 'alle Mitspieler zaehlen als bezahlt, Dirk hat den Hinweis noch');
    gleich(gd.topf.summe, 4 * d.einsatz, 'Topf = Mitspieler x Einsatz, ohne Abhaken');
    gleich((await dirk.ruf('POST', '/api/wm/gemeldet', { gemeldet: true })).status, 200, 'Dirk: Schon erledigt');
    gd = (await dirk.ruf('GET', '/api/wm')).daten;
    gleich(gd.ich.zahlungErledigt, true, 'Hinweis bei Dirk weg');
    ok((await ben.ruf('GET', '/api/wm')).daten.ich.zahlungErledigt === false, 'Ben hat den Hinweis weiterhin');
    /* Verlegen: Sperre bleibt beim urspruenglichen Termin. */
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-40', { tag: '2026-12-15', s: 'A' })).status, 200, 'Admin verlegt r1-40 vor Beginn auf 15.12.');
    const v40 = (await ben.ruf('GET', '/api/wm')).daten.spiele.find((m) => m.id === 'r1-40');
    ok(v40.tag === '2026-12-15' && v40.start === Date.parse('2026-12-14T23:15:00+01:00'), 'verlegtes Spiel: Tipp-Schluss bleibt beim urspruenglichen Anwurf 14.12., 23:15');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-40', { a: 3, b: 0 })).status, 200, 'vor dem Schluss tippbar');
    gleich((await ben.ruf('GET', '/api/wm')).daten.spiele.find((m) => m.id === 'r1-28').tipps, undefined, 'vor dem Schluss keine fremden Tipps sichtbar');
    db.close();
  } finally { await stoppe(proc); }

  /* Erinnerung (Julius 14.12.): 3 Std. vor der Session eine Mail an alle mit fehlenden Tipps, je Session nur einmal, abschaltbar. */
  {
    const mailDatei = path.join(os.tmpdir(), 'wm-erinnerung-' + process.pid + '.jsonl');
    try { fs.unlinkSync(mailDatei); } catch (e) { /* neu */ }
    const vor = new DatabaseSync(dbDatei);
    const leute = vor.prepare("SELECT u.display_name AS n, u.email AS e FROM wm_teilnahme t JOIN users u ON u.id = t.user_id").all();
    vor.prepare("UPDATE wm_teilnahme SET erinnerung = 2 WHERE user_id = (SELECT id FROM users WHERE display_name = 'Cara')").run();
    vor.close();
    proc = await starte(dbDatei, '2026-12-14T17:30:00+01:00', { DARTS_WM_ERINNERUNG_TAKT_MS: '250', DARTS_MAIL_AUSGABE: mailDatei });
    try {
      console.log('Erinnerung 3 Std. vor der Session (14.12., 17:30)');
      await new Promise((r) => setTimeout(r, 1500));
      const mails = fs.existsSync(mailDatei) ? fs.readFileSync(mailDatei, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)) : [];
      ok(mails.length >= 1 && mails.every((m) => /^WM-Tippspiel: \d+ Tipps? fehl/.test(m.betreff) && /#wm$/.test(m.knopf.url)), 'Erinnerungs-Mail mit Betreff und Knopf ins Tippen (' + mails.length + ')');
      const an = mails.map((m) => m.an[0]);
      gleich(new Set(an).size, an.length, 'je Konto und Session nur eine Mail');
      const cara = leute.find((x) => x.n === 'Cara');
      ok(!cara || !an.includes(cara.e), 'wer Mail-Erinnerung abschaltet, bekommt keine');
      ok(mails.every((m) => /Huybrechts|Smith|Cross|Rodriguez|Murschell|Klinge/.test(m.text)), 'Mail nennt die offenen Paarungen');
      /* Neue Anmeldung -> Mail an den Betreiber; Testmails nur an den Betreiber selbst */
      const anna = geraet(), ben = geraet(), eva = geraet();
      await anna.ruf('POST', '/api/login', { email: 'anna@test.de', password: 'geheim-1234567' });
      await ben.ruf('POST', '/api/login', { email: 'ben@test.de', password: 'geheim-1234567' });
      const el = await ben.ruf('POST', '/api/einladungen', { art: 'wm' });
      gleich((await eva.ruf('POST', '/api/register', { invite: el.daten.token, email: 'eva@test.de', name: 'Eva', password: 'geheim-1234567' })).status, 201, 'Eva kommt ueber Bens WM-Link');
      await new Promise((r) => setTimeout(r, 400));
      const alle = fs.readFileSync(mailDatei, 'utf8').trim().split('\n').map((z) => JSON.parse(z));
      const info = alle.filter((m) => /Eva ist neu dabei/.test(m.betreff));
      ok(info.length === 1 && info[0].an[0] === 'anna@test.de' && /von Ben/.test(info[0].text), 'Betreiber bekommt Mail zur neuen Anmeldung (wer, ueber wen)');
      gleich((await ben.ruf('POST', '/api/wm/testmail', {})).status, 403, 'Testmails nur fuer den Betreiber');
      const vorher = alle.length;
      gleich((await anna.ruf('POST', '/api/wm/testmail', {})).status, 200, 'Betreiber schickt sich Testmails');
      const neu = fs.readFileSync(mailDatei, 'utf8').trim().split('\n').map((z) => JSON.parse(z)).slice(vorher);
      ok(neu.length === 2 && neu.every((m) => m.an.length === 1 && m.an[0] === 'anna@test.de' && /^\[Test\]/.test(m.betreff)), 'Testmails: zwei Stueck, nur an den Betreiber');
    } finally { await stoppe(proc); }
    try { fs.unlinkSync(mailDatei); } catch (e) { /* weg */ }
  }

  proc = await starte(dbDatei, '2026-12-14T20:30:00+01:00');
  try {
    console.log('API nach Sessionbeginn (14.12., 20:30)');
    const anna = geraet(), ben = geraet();
    await anna.ruf('POST', '/api/login', { email: 'anna@test.de', password: 'geheim-1234567' });
    await ben.ruf('POST', '/api/login', { email: 'ben@test.de', password: 'geheim-1234567' });
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-28', { a: 3, b: 2 })).status, 409, 'Tipp nach Sessionbeginn gesperrt');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-40', { a: 0, b: 3 })).status, 200, 'verlegtes Spiel bleibt bis zu seinem urspruenglichen Anwurf tippbar');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-41', { a: null })).status, 200, 'Loeschen vor dem eigenen Anwurf erlaubt');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { tag: '2026-12-15', s: 'A' })).status, 409, 'begonnenes Spiel kann nicht auf spaeter verlegt werden');
    let g = (await ben.ruf('GET', '/api/wm')).daten;
    gleich((g.spiele.find((m) => m.id === 'r1-28').tipps || []).length, 3, 'nach der Sperre sieht Ben alle drei Tipps');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { erg: { a: 3, b: 1, avgA: '95,5', avgB: 90 } })).status, 200, 'Anna traegt 3:1 ein');
    g = (await ben.ruf('GET', '/api/wm')).daten;
    const rl = g.rangliste.map((z) => z.name + ':' + z.punkte + ':' + z.platz);
    gleich(rl.slice(0, 3), ['Anna:3:1', 'Ben:2:2', 'Cara:0:3'], 'Rangliste nach dem Ergebnis');
    gleich(g.spiele.find((m) => m.id === 'r1-28').erg.avgA, 95.5, 'Average mit Komma uebernommen');
    gleich(g.topf.summe, 5 * d.einsatz, 'Topf: alle fuenf Mitspieler (mit Eva)');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { erg: { a: 1, b: 3 } })).status, 200, 'Korrektur auf 1:3');
    g = (await ben.ruf('GET', '/api/wm')).daten;
    gleich(g.rangliste[0].name + ':' + g.rangliste[0].punkte, 'Cara:3', 'Korrektur wirkt sofort, nichts doppelt');
    gleich((await anna.ruf('POST', '/api/wm/teilnahme', { dabei: false })).status, 409, 'Austreten mit gesperrtem Tipp abgelehnt');
    /* Import (nach der Session, aus dem Match Centre) */
    gleich((await imp(null, { ergebnisse: [] })).status, 401, 'Import ohne Schluessel abgelehnt');
    gleich((await imp('falsch', { ergebnisse: [] })).status, 401, 'Import mit falschem Schluessel abgelehnt');
    let im = await imp(IMPORT_TOKEN, { ergebnisse: [
      { a: 'Derek Coulson', b: 'Rob Cross', sa: 1, sb: 3, statistik: { a: { avg: 88.1 }, b: { avg: '97,4', f9: 104.7, s180: 4, s140: 9, s100: 20, coVers: 24, coTreffer: 10, coHoch: 144 } } },
      { a: 'Kim Huybrechts', b: 'Haruki Muramatsu', sa: 3, sb: 0 },
      { a: 'Niemand', b: 'Keiner', sa: 3, sb: 0 },
      { a: 'Ross Smith', b: 'Rusty-Jake Rodriguez', sa: 3, sb: 3 }
    ] });
    gleich(im.status, 200, 'Import mit Schluessel');
    gleich([im.daten.gespeichert, im.daten.konflikt, im.daten.unbekannt.length, im.daten.ungueltig.length], [['r1-15'], ['Kim Huybrechts – Haruki Muramatsu'], 1, 1], 'Import: gespeichert, Konflikt mit Handeintrag, unbekannt, ungueltig');
    g = (await ben.ruf('GET', '/api/wm')).daten;
    const s15 = g.spiele.find((m) => m.id === 'r1-15');
    gleich([s15.erg.a, s15.erg.b, s15.erg.avgA, s15.erg.statistik.a.coHoch, s15.erg.statistik.a.f9], [3, 1, 97.4, 144, 104.7], 'Import dreht die Seiten passend zum Spielplan');
    im = await imp(IMPORT_TOKEN, { ergebnisse: [{ a: 'Rob Cross', b: 'Derek Coulson', sa: 3, sb: 1, statistik: { a: { avg: '97,4', f9: 104.7, s180: 4, s140: 9, s100: 20, coVers: 24, coTreffer: 10, coHoch: 144 }, b: { avg: 88.1 } } }] });
    gleich(im.daten.unveraendert, ['r1-15'], 'zweiter Import desselben Stands aendert nichts');
    /* Kicktipp-Regeln (Julius 13.12.) */
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-28', { a: null })).status, 409, 'Tipp loeschen nach Sessionbeginn gesperrt');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r1-41', { a: 3, b: 0 })).status, 409, 'das 2. Spiel ist schon zu Ende: das 3. ist zu, obwohl sein Anwurf erst fuer 22:15 angesetzt ist');
    ok(Array.isArray((await anna.ruf('GET', '/api/wm')).daten.spiele.find((m) => m.id === 'r1-41').tipps), '…und bleibt in der Ansicht zu (Tipps aufgedeckt)');
    gleich((await anna.ruf('PUT', '/api/wm/tipp/' + 'r1-28', { a: 3, b: 1, user: 'Ben' })).status, 409, 'auch Admins koennen nach der Sperre nichts tippen');
    const mitLog = new DatabaseSync(dbDatei);
    const log = mitLog.prepare("SELECT alt, neu, von FROM wm_spiel_log WHERE spiel_id = 'r1-28' ORDER BY id").all();
    gleich(log.length, 2, 'Ergebnis-Protokoll: Eintrag und Korrektur stehen drin');
    ok(JSON.parse(log[1].alt).saetze_a === 3 && JSON.parse(log[1].neu).saetze_a === 1 && !!log[1].von, 'Protokoll zeigt alt, neu und wer');
    mitLog.close();
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { ausfall: true })).status, 200, 'Spiel als Ausfall markiert');
    g = (await ben.ruf('GET', '/api/wm')).daten;
    ok(g.rangliste.every((z) => z.spielPunkte === 0 || z.name !== 'Cara') && g.spiele.find((m) => m.id === 'r1-28').ausfall, 'Ausfall zaehlt fuer niemanden');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { ausfall: false })).status, 200, 'Ausfall zurueckgenommen');
    im = await imp(IMPORT_TOKEN, { ergebnisse: [{ a: 'Michael Smith', b: 'Brody Klinge', zeit: '22:30', quoten: ['1,40', 2.9] }] });
    gleich(im.daten.gespeichert, ['r1-40'], 'Import: Anwurfzeit und Quoten ohne Ergebnis');
    g = (await ben.ruf('GET', '/api/wm')).daten;
    gleich(g.spiele.find((m) => m.id === 'r1-40').zeit, '22:30', 'offizielle Anwurfzeit kommt an');
    /* Julius 19.12.: tippen bis ins Finale, auch ohne feste Spieler. */
    gleich((await ben.ruf('PUT', '/api/wm/tipp/f-01', { a: 7, b: 5 })).status, 200, 'Finale (tbd – tbd) ist tippbar');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r3-01', { a: 4, b: 2 })).status, 200, 'Runde 3 (noch ohne Spieler) ist tippbar');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/f-01', { a: 3, b: 1 })).status, 400, 'Finale: nur Ergebnisse dieser Runde');
    /* Notknopf (Julius 28.12.): Betreiber sperrt ein Spiel sofort und hebt eine irrtuemliche Sperre wieder auf. */
    gleich((await ben.ruf('PUT', '/api/wm/spiel/r3-02', { zu: true })).status, 403, 'Notknopf: nur der Betreiber');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r3-02', { zu: true })).status, 200, 'Notknopf: Betreiber sperrt r3-02 sofort');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r3-02', { a: 4, b: 2 })).status, 409, 'gesperrtes Spiel ist nicht mehr tippbar');
    gleich((await ben.ruf('GET', '/api/wm')).daten.spiele.find((m) => m.id === 'r3-02').offen, false, '…und steht in der Ansicht als zu');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r3-02', { zu: false })).status, 200, 'Sperre aufgehoben (Spiel hat nicht begonnen)');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r3-02', { a: 4, b: 2 })).status, 200, 'danach wieder tippbar');
    gleich((await ben.ruf('PUT', '/api/wm/tipp/r3-02', { a: null })).status, 200, 'Tipp wieder entfernt');
    gleich((await anna.ruf('PUT', '/api/wm/spiel/r1-28', { zu: false })).status, 409, 'ein gespieltes Spiel laesst sich nicht wieder oeffnen');
    const fin2 = (await ben.ruf('GET', '/api/wm')).daten.spiele.find((m) => m.id === 'f-01');
    ok(fin2.offen && fin2.a == null && fin2.kannA.length > 2 && fin2.meinTipp.a === 7 && fin2.tipps === undefined, 'Finale: offen, Liste der Moeglichen, eigener Tipp, fremde Tipps noch verdeckt');
  } finally { await stoppe(proc); }

  console.log('Runde 3 nach dem Anwurf (27.12., 14:00)');
  proc = await starte(dbDatei, '2026-12-27T14:00:00+01:00');
  try {
    const ben2 = geraet();
    gleich((await ben2.ruf('POST', '/api/login', { email: 'ben@test.de', password: 'geheim-1234567' })).status, 200, 'Ben meldet sich an');
    gleich((await ben2.ruf('PUT', '/api/wm/tipp/r3-06', { a: 4, b: 0 })).status, 409, 'Runde 3 ist nach dem Anwurf zu');
    const dbZ = new DatabaseSync(dbDatei);
    gleich((dbZ.prepare("SELECT zu_at FROM wm_spiel WHERE spiel_id = 'r3-06'").get() || {}).zu_at, '2026-12-27T12:45:00.000Z', 'die erste Sperre ist festgehalten (zu_at)');
    dbZ.prepare("INSERT INTO wm_spiel (wm_id, spiel_id, tag, session, nr, updated_at) VALUES ('pdc-wm-2027', 'r3-06', '2026-12-29', 'A', 4, '2026-12-27T13:00:00.000Z') ON CONFLICT (wm_id, spiel_id) DO UPDATE SET tag = excluded.tag, session = excluded.session, nr = excluded.nr").run();
    dbZ.close();
    gleich((await ben2.ruf('PUT', '/api/wm/tipp/r3-06', { a: 4, b: 0 })).status, 409, 'spaeterer Termin oeffnet das Spiel nicht wieder');
    ok(!(await ben2.ruf('GET', '/api/wm')).daten.spiele.find((m) => m.id === 'r3-06').offen, 'und es bleibt in der Ansicht zu');
  } finally { await stoppe(proc); }

  console.log('\n' + (geprueft - fehler) + ' von ' + geprueft + ' Pruefungen ok');
  process.exit(fehler ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
