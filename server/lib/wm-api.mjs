/*
 * API des Reiters "WM" (Darts-WM mit Tippspiel). Eingehaengt in
 * server/api.mjs; die Regeln stehen in server/lib/wm.mjs.
 *
 *   GET  /api/wm                 alles fuer den Reiter (Spiele, eigene Tipps,
 *                                Tipps der anderen ab Sperre, Rangliste, Topf)
 *   POST /api/wm/teilnahme       { dabei: true|false }
 *   PUT  /api/wm/tipp/:spiel     { a, b } oder { a: null } zum Loeschen
 *   PUT  /api/wm/bonus           { art: hf1..hf4|wm, spieler | null }
 *   PUT  /api/wm/spiel/:spiel    Ergebnis/Ansetzung pflegen (Team-Admin)
 *   PUT  /api/wm/bezahlt/:konto  { bezahlt } (Kassenwart oder Team-Admin)
 *   POST /api/wm/gemeldet  { gemeldet } (Einsatz-Hinweis erledigt: PayPal oder „schon bezahlt“)
 *   GET  /api/wm/live          Status der Live-Stände (nur Betreiber)
 *   PUT  /api/wm/live          { schluessel } Bzzoiro-Schlüssel setzen/löschen (nur Betreiber;
 *                              der Schlüssel geht nie zurück an den Browser)
 *
 * Gesperrt wird nach der Uhr des Servers, nie nach der des Geraets.
 */
import { HttpFehler, sendJson, leseJson, MAX_BODY_KLEIN } from './http.mjs';
import crypto from 'node:crypto';
import * as W from './wm.mjs';
import { wmLive } from './wm-live.mjs';
import { wmBilder } from './wm-bilder.mjs';
import { alarmMelden, erinnerungenSenden, neueAnmeldungMelden, testMailsSenden } from './wm-mail.mjs';

export function wmRouten({ db, verlangeNutzer, teamVon, istTeamAdmin, mailer, push, appUrl }) {
  let daten = null;
  try { daten = W.ladeWmDaten(); } catch (e) { console.error('[wm] js/wm-daten.js nicht lesbar:', e.message); }
  /* Nur fuer Tests: Uhr startet bei DARTS_WM_JETZT und laeuft dann normal weiter. */
  const uhrStart = Date.now();
  const jetzt = () => (process.env.DARTS_WM_JETZT ? Date.parse(process.env.DARTS_WM_JETZT) + (Date.now() - uhrStart) : Date.now());

  function brauchDaten() {
    if (!daten) throw new HttpFehler(503, 'Die WM-Daten fehlen auf dem Server.');
    return daten;
  }
  function zeilen() {
    const m = new Map();
    for (const z of db.prepare('SELECT * FROM wm_spiel WHERE wm_id = ?').all(daten.id)) m.set(z.spiel_id, z);
    /* Geplante Anwurfzeit laut Bzzoiro (Julius 14.12.: 22:15-Spiel lief schon
       22:13, Bzzoiro hatte 22:10). Fliesst in den Tipp-Schluss ein. */
    try {
      for (const b of db.prepare('SELECT spiel_id, info FROM wm_bz WHERE info IS NOT NULL').all()) {
        let beginn = null;
        try { beginn = JSON.parse(b.info).beginn; } catch (_) { beginn = null; }
        const ms = typeof beginn === 'string' ? Date.parse(beginn) : NaN;
        if (!Number.isFinite(ms)) continue;
        const z = m.get(b.spiel_id) || {};
        m.set(b.spiel_id, Object.assign({}, z, { bz_beginn: ms }));
      }
    } catch (_) { /* wm_bz fehlt (alte DB) */ }
    return m;
  }
  function spiele(tFest) {
    const sp = W.baueSpiele(daten, zeilen());
    /* Gesperrte Spiele ab Runde 2 festhalten, bevor jemand fremde Tipps sieht:
       ein spaeterer Termin oeffnet sie nicht wieder (zu_at). */
    const t = tFest != null ? tFest : jetzt();
    /* Spiel davor fertig: das naechste der Session ist zu, auch vor seiner angesetzten Zeit. */
    const reihe = new Set();
    for (const m of W.sperreNachReihenfolge(sp, t)) { m.start = t - 1; reihe.add(m.id); }
    for (const m of sp) {
      if ((m.runde === 'R1' && !reihe.has(m.id)) || m.zuAt != null || m.start == null || t < m.start) continue;
      try {
        const iso = new Date(m.start).toISOString();
        db.prepare("INSERT INTO wm_spiel (wm_id, spiel_id, live, quelle, updated_at, zu_at) VALUES (?, ?, 0, 'pdc', ?, ?) " +
          'ON CONFLICT (wm_id, spiel_id) DO UPDATE SET zu_at = excluded.zu_at WHERE wm_spiel.zu_at IS NULL').run(daten.id, m.id, iso, iso);
        m.zuAt = m.start;
      } catch (e) { console.error('[wm] zu_at nicht gespeichert:', m.id, e.message); }
    }
    return sp;
  }
  function teilnahme(u) {
    return db.prepare('SELECT bezahlt, gemeldet_at, team_id, erinnerung FROM wm_teilnahme WHERE wm_id = ? AND user_id = ?').get(daten.id, u.id) || null;
  }
  function darfPflegen(u) { return !!u && !u.gast_konto && (!!u.admin || istTeamAdmin(u)); }
  /* Ergebnisse kommen aus PDC-Import und Live-Abgleich. Von Hand nur der
     Betreiber als Notweg (Julius 13.12.: sonst kann jeder Ergebnisse eintragen);
     jeder Eingriff steht im Protokoll fuer alle. */
  function darfKorrigieren(u) { return !!u && !!u.admin && !u.gast_konto; }
  function darfKasse(u) { return !!u && !u.gast_konto && (!!u.kassenwart || istTeamAdmin(u)); }
  function ausgeschieden(sp) {
    const raus = new Set();
    sp.forEach((m) => { if (m.fertig) raus.add(m.sieger === m.a ? m.b : m.a); });
    return raus;
  }

  async function holen(req, res) {
    const u = verlangeNutzer(req);
    brauchDaten();
    const t = jetzt();
    const sp = spiele(t);
    /* Tipp-Gaeste spielen im Tippspiel der Mannschaft, die sie eingeladen hat. */
    const meinTeil = teilnahme(u);
    const team = (meinTeil && meinTeil.team_id) || teamVon(u);
    const pp = db.prepare("SELECT wert FROM kasse_konfig WHERE team_id = ? AND name = 'paypal'").get(team);
    const teiln = db.prepare(
      "SELECT t.user_id AS id, t.bezahlt, t.gemeldet_at, t.created_at AS seit, t.eingeladen_von, u.nur_wm, u.gast_konto, u.display_name AS name, u.hue, u.kuerzel FROM wm_teilnahme t JOIN users u ON u.id = t.user_id " +
      "WHERE t.wm_id = ? AND t.team_id = ? AND u.status = 'aktiv' AND (u.test = 0 OR ? = 1)"
    ).all(daten.id, team, u.test ? 1 : 0);
    const ids = new Set(teiln.map((x) => x.id));
    const tippsNach = new Map();
    for (const r of db.prepare('SELECT user_id, spiel_id, a, b FROM wm_tipp WHERE wm_id = ?').all(daten.id)) {
      if (!ids.has(r.user_id) && r.user_id !== u.id) continue;
      if (!tippsNach.has(r.user_id)) tippsNach.set(r.user_id, new Map());
      tippsNach.get(r.user_id).set(r.spiel_id, { a: r.a, b: r.b });
    }
    const bonusNach = new Map();
    for (const r of db.prepare('SELECT user_id, art, spieler FROM wm_bonus WHERE wm_id = ?').all(daten.id)) {
      if (!ids.has(r.user_id) && r.user_id !== u.id) continue;
      if (!bonusNach.has(r.user_id)) bonusNach.set(r.user_id, {});
      bonusNach.get(r.user_id)[r.art] = r.spieler;
    }
    const rl = W.rangliste(daten, sp, teiln, tippsNach, bonusNach);
    const aus = W.auszahlung(daten, rl);
    rl.forEach((z) => { z.gewinn = aus.get(z.id) || 0; });
    const namen = new Map(teiln.map((x) => [x.id, x.name]));
    const meine = tippsNach.get(u.id) || new Map();
    const bonusZu = t >= Date.parse(daten.bonusSchluss);
    const raus = ausgeschieden(sp);
    const ichDabei = ids.has(u.id);

    /* Zusatzdaten von Bzzoiro (falls Schluessel da): Live-Verlauf, Prognose, Quoten-Trend, Rang/ELO. */
    const bzMap = live ? live.fuerSpiele() : new Map();
    const spl = live ? live.spielerDaten() : {};
    const splMap = new Map(Object.entries(spl));
    const spInfo = (n) => (n ? W.spielerFinden(splMap, n) : null);
    const fotos = bilder ? bilder.liste() : new Map();
    const foto = (n) => { const f = n ? fotos.get(W.namensSchluessel(n)) : null; return f ? { k: f.k, v: f.v, urheber: f.urheber, lizenz: f.lizenz, datei: f.datei } : null; };
    const spieleAus = sp.map(function (m) {
      const o = {
        id: m.id, runde: m.runde, q: m.q, a: m.a, b: m.b, sa: m.sa, sb: m.sb, vonA: m.vonA || null, vonB: m.vonB || null,
        kannA: m.a ? null : (m.kannA || null), kannB: m.b ? null : (m.kannB || null), startGrob: !!m.startGrob,
        tag: m.tag, s: m.s, nr: m.nr, start: m.start, erg: m.erg || null, live: !!m.live, liveLegs: m.liveLegs || null,
        quoten: m.start != null && t < m.start ? (m.quoten || null) : null, quoteStand: m.quoteStand || null,
        zeit: m.zeit || null, ausfall: !!m.ausfall,
        fertig: m.fertig, sieger: m.sieger, zaehlt: W.zaehlt(daten, m), offen: W.tippOffen(daten, m, t)
      };
      const bz = Object.assign({}, bzMap.get(m.id) || {});
      const ia = spInfo(m.a), ib = spInfo(m.b);
      if (ia || ib) {
        bz.rang = [ia && ia.rang, ib && ib.rang]; bz.elo = [ia && ia.elo, ib && ib.elo]; bz.land = [ia && ia.land, ib && ib.land];
        if ((ia && ia.karriere) || (ib && ib.karriere)) bz.karriere = [(ia && ia.karriere) || null, (ib && ib.karriere) || null];
      }
      const fa = foto(m.a), fb = foto(m.b);
      if (fa || fb) o.fotos = [fa, fb];
      /* Quoten/Prognose nur bis zum Tipp-Schluss (danach zaehlt der Ausgang). */
      if (!(m.start != null && t < m.start)) { delete bz.trend; }
      if (Object.keys(bz).length) o.bz = bz;
      const mt = meine.get(m.id);
      const vorl = W.laeuftMitStand(daten, m);
      if (mt) {
        o.meinTipp = mt;
        if (m.fertig && o.zaehlt) o.meinePunkte = W.tippPunkte(daten, mt, m.erg);
        else if (vorl) { o.meinePunkte = W.vorlaeufigePunkte(daten, mt, m.erg); o.punkteVorl = true; }
      }
      /* Vor der Sperre nur, WER schon getippt hat (Julius 14.12.: „– : –“ statt leer),
         nie der Tipp selbst. */
      if (ichDabei && o.zaehlt && !(m.start != null && t >= m.start)) {
        o.getippt = [];
        tippsNach.forEach(function (tipps, uid) { if (tipps.has(m.id) && namen.has(uid)) o.getippt.push(uid); });
      }
      /* Fremde Tipps erst nach der Sperre (Beginn der Session). */
      if (ichDabei && o.zaehlt && m.start != null && t >= m.start) {
        o.tipps = [];
        tippsNach.forEach(function (tipps, uid) {
          const x = tipps.get(m.id);
          if (!x || !namen.has(uid)) return;
          o.tipps.push({ id: uid, name: namen.get(uid), a: x.a, b: x.b, punkte: m.fertig ? W.tippPunkte(daten, x, m.erg) : vorl ? W.vorlaeufigePunkte(daten, x, m.erg) : null, vorl: vorl || undefined });
        });
      }
      return o;
    });

    const bonusAlle = bonusZu ? teiln.map((x) => ({ id: x.id, name: x.name, tipps: bonusNach.get(x.id) || {} })) : null;
    sendJson(res, 200, {
      wm: {
        id: daten.id, titel: daten.titel, ort: daten.ort, von: daten.von, bis: daten.bis, menueAb: daten.menueAb, menueBis: daten.menueBis,
        tippStart: daten.tippStart, bonusSchluss: daten.bonusSchluss, einsatz: daten.einsatz, punkte: daten.punkte,
        runden: daten.runden, tage: daten.tage, sessions: daten.sessions, sessionZeiten: daten.sessionZeiten || {}, favoriten: daten.favoriten || []
      },
      jetzt: t,
      spiele: spieleAus,
      ausgeschieden: Array.from(raus),
      paypal: (pp && pp.wert) || '',
      ich: { id: u.id, name: u.display_name, nurWm: !!u.nur_wm, dabei: ichDabei, erinnerung: meinTeil ? { mail: !!(meinTeil.erinnerung & 1), push: !!(meinTeil.erinnerung & 2) } : null, bezahlt: true, zahlungErledigt: !!((meinTeil || {}).gemeldet_at || (meinTeil || {}).bezahlt), darfPflegen: darfPflegen(u), darfKasse: darfKasse(u), betreiber: !!u.admin && !u.gast_konto,
        darfBeitreten: t < Date.parse(daten.bonusSchluss) },
      bonus: { mein: bonusNach.get(u.id) || {}, offen: !bonusZu, stand: W.bonusStand(sp), alle: bonusAlle },
      rangliste: rl,
      /* Wer kam wie dazu (gegen Doppelkonten) – nur fuer Admins. */
      mitspieler: darfPflegen(u) ? teiln.map((x) => ({ id: x.id, name: x.name, seit: x.seit, gast: !!(x.nur_wm || x.gast_konto),
        einladung: x.eingeladen_von ? (db.prepare('SELECT display_name FROM users WHERE id = ?').get(x.eingeladen_von) || {}).display_name || 'gelöschtes Konto' : null })) : null,
      topf: W.topf(daten, rl)
    });
  }

  async function teilnahmeSetzen(req, res) {
    const u = verlangeNutzer(req);
    brauchDaten();
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const t = jetzt();
    const jetztIso = new Date(t).toISOString();
    if (body.dabei) {
      if (t >= Date.parse(daten.bonusSchluss)) throw new HttpFehler(409, 'Beitreten ging nur bis zum Beginn von Runde 2.');
      const neu = db.prepare('INSERT OR IGNORE INTO wm_teilnahme (wm_id, user_id, team_id, bezahlt, created_at) VALUES (?, ?, ?, 0, ?)')
        .run(daten.id, u.id, teamVon(u), jetztIso);
      /* Betreiber bekommt eine Mail (Julius 14.12.) */
      if (neu.changes) neueAnmeldungMelden({ db, mailer, appUrl, wmId: daten.id, titel: daten.titel, userId: u.id }).catch(() => {});
    } else {
      if (u.nur_wm) throw new HttpFehler(409, 'Mit einem Tippspiel-Konto bist du immer dabei. Zum Aufhören das Konto löschen.');
      /* Austreten nur nach versehentlichem Beitritt: wer schon einen Tipp
         (oder Bonus-Tipp) gespeichert hat, bleibt dabei – kein Aussteigen,
         wenn es schlecht laeuft (Julius 13.12.). */
      const hatTipp = db.prepare('SELECT 1 FROM wm_tipp WHERE wm_id = ? AND user_id = ? UNION ALL SELECT 1 FROM wm_bonus WHERE wm_id = ? AND user_id = ? LIMIT 1').get(daten.id, u.id, daten.id, u.id);
      if (hatTipp) throw new HttpFehler(409, 'Austreten geht nicht mehr: du hast schon getippt. Wer tippt, bleibt bis zum Ende dabei.');
      db.prepare('DELETE FROM wm_teilnahme WHERE wm_id = ? AND user_id = ?').run(daten.id, u.id);
      db.prepare('DELETE FROM wm_tipp WHERE wm_id = ? AND user_id = ?').run(daten.id, u.id);
      db.prepare('DELETE FROM wm_bonus WHERE wm_id = ? AND user_id = ?').run(daten.id, u.id);
    }
    sendJson(res, 200, { ok: true });
  }

  async function tippSetzen(req, res, spielId) {
    const u = verlangeNutzer(req);
    brauchDaten();
    if (!teilnahme(u)) throw new HttpFehler(403, 'Erst am Tippspiel teilnehmen.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const m = spiele().find((x) => x.id === spielId);
    if (!m) throw new HttpFehler(404, 'Dieses Spiel gibt es nicht.');
    const t = jetzt();
    if (!W.tippOffen(daten, m, t)) {
      throw new HttpFehler(409, m.start != null && t >= m.start ? 'Zu spät: die Session läuft schon.' : 'Dieses Spiel ist (noch) nicht tippbar.');
    }
    if (body.a === null) {
      db.prepare('DELETE FROM wm_tipp WHERE wm_id = ? AND user_id = ? AND spiel_id = ?').run(daten.id, u.id, m.id);
      return sendJson(res, 200, { ok: true });
    }
    const a = Number(body.a), b = Number(body.b);
    if (!W.ergebnisGueltig(daten, m.runde, a, b)) throw new HttpFehler(400, 'Dieses Ergebnis gibt es in dieser Runde nicht.');
    db.prepare('INSERT INTO wm_tipp (wm_id, user_id, spiel_id, a, b, updated_at) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (wm_id, user_id, spiel_id) DO UPDATE SET a = excluded.a, b = excluded.b, updated_at = excluded.updated_at')
      .run(daten.id, u.id, m.id, a, b, new Date(t).toISOString());
    sendJson(res, 200, { ok: true, tipp: { a, b } });
  }

  async function bonusSetzen(req, res) {
    const u = verlangeNutzer(req);
    brauchDaten();
    if (!teilnahme(u)) throw new HttpFehler(403, 'Erst am Tippspiel teilnehmen.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const t = jetzt();
    if (t >= Date.parse(daten.bonusSchluss)) throw new HttpFehler(409, 'Die Bonus-Tipps sind seit Beginn von Runde 2 gesperrt.');
    const art = String(body.art || '');
    if (W.BONUS_ARTEN.indexOf(art) < 0) throw new HttpFehler(400, 'Unbekannter Bonus-Tipp.');
    if (body.spieler === null) {
      db.prepare('DELETE FROM wm_bonus WHERE wm_id = ? AND user_id = ? AND art = ?').run(daten.id, u.id, art);
      return sendJson(res, 200, { ok: true });
    }
    const name = String(body.spieler || '');
    const imFeld = daten.r1.find((x) => x.a === name || x.b === name);
    if (!imFeld) throw new HttpFehler(400, 'Diesen Spieler gibt es bei der WM nicht.');
    if (art !== 'wm' && imFeld.q !== Number(art.slice(2))) throw new HttpFehler(400, 'Der Spieler steht in einem anderen Turnierviertel.');
    if (ausgeschieden(spiele()).has(name)) throw new HttpFehler(409, name + ' ist schon ausgeschieden.');
    db.prepare('INSERT INTO wm_bonus (wm_id, user_id, art, spieler, updated_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT (wm_id, user_id, art) DO UPDATE SET spieler = excluded.spieler, updated_at = excluded.updated_at')
      .run(daten.id, u.id, art, name, new Date(t).toISOString());
    sendJson(res, 200, { ok: true });
  }

  async function spielPflegen(req, res, spielId) {
    const u = verlangeNutzer(req);
    brauchDaten();
    if (!darfKorrigieren(u)) throw new HttpFehler(403, 'Ergebnisse kommen automatisch. Korrigieren darf nur der Betreiber.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const m = spiele().find((x) => x.id === spielId);
    if (!m) throw new HttpFehler(404, 'Dieses Spiel gibt es nicht.');
    const alt = db.prepare('SELECT * FROM wm_spiel WHERE wm_id = ? AND spiel_id = ?').get(daten.id, m.id) || {};
    /* Notknopf (Julius 28.12.): Tipps eines Spiels sofort sperren bzw. eine
       irrtuemliche Sperre aufheben, solange das Spiel nicht begonnen hat. */
    if (body.zu !== undefined) {
      const iso = new Date(jetzt()).toISOString();
      if (body.zu) {
        db.prepare("INSERT INTO wm_spiel (wm_id, spiel_id, live, quelle, updated_at, zu_at) VALUES (?, ?, 0, 'pdc', ?, ?) " +
          'ON CONFLICT (wm_id, spiel_id) DO UPDATE SET zu_at = excluded.zu_at WHERE wm_spiel.zu_at IS NULL').run(daten.id, m.id, iso, iso);
      } else {
        if (m.fertig || m.live || m.erg || alt.begonnen_at) throw new HttpFehler(409, 'Das Spiel läuft schon oder ist fertig, die Sperre bleibt.');
        db.prepare('UPDATE wm_spiel SET zu_at = NULL WHERE wm_id = ? AND spiel_id = ?').run(daten.id, m.id);
        /* Bleibt die Ursache (Zeit erreicht, Spiel davor fertig), ist es sofort wieder zu: das sagen, nicht "ok". */
        const t2 = jetzt();
        const danach = spiele(t2).find((x) => x.id === m.id);
        if (!danach || !W.tippOffen(daten, danach, t2)) throw new HttpFehler(409, 'Das Spiel bleibt gesperrt: seine Zeit ist erreicht oder das Spiel davor ist schon zu Ende.');
      }
      console.log('[wm] Sperre von Hand ' + (body.zu ? 'gesetzt' : 'aufgehoben') + ':', m.id, 'von', u.id);
      return sendJson(res, 200, { ok: true });
    }
    const neu = Object.assign({ tag: null, session: null, nr: null, a_name: null, b_name: null, saetze_a: null, saetze_b: null, avg_a: null, avg_b: null,
      verlauf: null, statistik: null, live: 0, legs_a: null, legs_b: null, quote_a: null, quote_b: null }, alt);
    if (body.tag !== undefined) {
      if (body.tag !== null && !daten.tage.some((x) => x.tag === body.tag)) throw new HttpFehler(400, 'An diesem Tag wird nicht gespielt.');
      neu.tag = body.tag;
    }
    if (body.s !== undefined) {
      if (body.s !== null && body.s !== 'N' && body.s !== 'A') throw new HttpFehler(400, 'Session ist N oder A.');
      neu.session = body.s;
    }
    if (body.nr !== undefined) neu.nr = body.nr === null ? null : Math.max(1, Math.min(8, Number(body.nr) || 1));
    /* Eine Session, die schon begonnen hat, kann nicht verlegt werden: sonst
       ginge ein gesperrtes Spiel (mit sichtbaren Tipps) wieder auf. */
    if ((body.tag !== undefined || body.s !== undefined) && m.start != null && jetzt() >= m.start &&
        (neu.tag !== (alt.tag ?? null) || neu.session !== (alt.session ?? null))) {
      const neuStart = W.sessionBeginn(daten, neu.tag || m.tag, neu.session || m.s);
      if (neuStart == null || neuStart > m.start) throw new HttpFehler(409, 'Die Session hat schon begonnen, das Spiel kann nicht mehr auf später verlegt werden.');
    }
    if (body.ausfall !== undefined) neu.ausfall = body.ausfall ? 1 : 0;
    if (body.zeit !== undefined) {
      if (body.zeit !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.zeit))) throw new HttpFehler(400, 'Zeit als HH:MM.');
      neu.zeit = body.zeit;
    }
    if (body.erg !== undefined) {
      if (body.erg === null) {
        neu.saetze_a = null; neu.saetze_b = null; neu.avg_a = null; neu.avg_b = null; neu.verlauf = null; neu.statistik = null; neu.live = 0;
        neu.quelle = 'hand-geloescht';
      } else {
        const a = Number(body.erg.a), b = Number(body.erg.b);
        const live = !!body.erg.live;
        if (live ? !(a >= 0 && b >= 0) : !W.ergebnisGueltig(daten, m.runde, a, b)) throw new HttpFehler(400, 'Dieses Ergebnis gibt es in dieser Runde nicht.');
        neu.saetze_a = a; neu.saetze_b = b; neu.live = live ? 1 : 0;
        const avg = (x) => (x === undefined || x === null || x === '' ? null : Math.round(Number(String(x).replace(',', '.')) * 100) / 100);
        neu.avg_a = avg(body.erg.avgA); neu.avg_b = avg(body.erg.avgB);
        if (neu.avg_a !== null && !(neu.avg_a > 0 && neu.avg_a < 181)) throw new HttpFehler(400, 'Average zwischen 0 und 180.');
        if (neu.avg_b !== null && !(neu.avg_b > 0 && neu.avg_b < 181)) throw new HttpFehler(400, 'Average zwischen 0 und 180.');
        neu.legs_a = live && body.erg.legsA != null ? Number(body.erg.legsA) : null;
        neu.legs_b = live && body.erg.legsB != null ? Number(body.erg.legsB) : null;
        if (body.erg.statistik !== undefined) { const st = W.statistikSaeubern(body.erg.statistik); neu.statistik = st ? JSON.stringify(st) : null; }
        neu.quelle = 'hand';
      }
    }
    schreibeSpiel(m.id, neu, u.id);
    sendJson(res, 200, { ok: true });
  }

  const ERG_FELDER = ['saetze_a', 'saetze_b', 'live', 'ausfall', 'a_name', 'b_name', 'tag', 'session'];
  function schreibeSpiel(spielId, neu, von) {
    const alt = db.prepare('SELECT * FROM wm_spiel WHERE wm_id = ? AND spiel_id = ?').get(daten.id, spielId) || {};
    const jetztIso = new Date(jetzt()).toISOString();
    /* Erster Stand = Spiel hat begonnen; bleibt fuer immer (auch wenn das Ergebnis geloescht wird). */
    const begonnen = alt.begonnen_at || (neu.saetze_a != null && neu.saetze_b != null ? jetztIso : null);
    db.prepare('INSERT INTO wm_spiel (wm_id, spiel_id, tag, session, nr, a_name, b_name, saetze_a, saetze_b, avg_a, avg_b, verlauf, statistik, live, legs_a, legs_b, quote_a, quote_b, quelle, geaendert_von, updated_at, ausfall, zeit, quote_stand, begonnen_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (wm_id, spiel_id) DO UPDATE SET ' +
      'tag = excluded.tag, session = excluded.session, nr = excluded.nr, a_name = excluded.a_name, b_name = excluded.b_name, saetze_a = excluded.saetze_a, saetze_b = excluded.saetze_b, ' +
      'avg_a = excluded.avg_a, avg_b = excluded.avg_b, verlauf = excluded.verlauf, statistik = excluded.statistik, live = excluded.live, legs_a = excluded.legs_a, legs_b = excluded.legs_b, ' +
      'quote_a = excluded.quote_a, quote_b = excluded.quote_b, quelle = excluded.quelle, geaendert_von = excluded.geaendert_von, updated_at = excluded.updated_at, ' +
      'ausfall = excluded.ausfall, zeit = excluded.zeit, quote_stand = excluded.quote_stand, begonnen_at = excluded.begonnen_at')
      .run(daten.id, spielId, neu.tag ?? null, neu.session ?? null, neu.nr ?? null, neu.a_name ?? null, neu.b_name ?? null, neu.saetze_a ?? null, neu.saetze_b ?? null, neu.avg_a ?? null, neu.avg_b ?? null,
        neu.verlauf ?? null, neu.statistik || null, neu.live ? 1 : 0, neu.legs_a ?? null, neu.legs_b ?? null, neu.quote_a ?? null, neu.quote_b ?? null, neu.quelle || 'hand', von, jetztIso,
        neu.ausfall ? 1 : 0, neu.zeit ?? null, neu.quote_stand ?? null, begonnen);
    /* Protokoll: jede Aenderung am Ergebnis (Saetze, live, Ausfall, Paarung). */
    const geaendert = ERG_FELDER.some((k) => (alt[k] ?? null) !== (neu[k] === undefined ? null : (k === 'live' || k === 'ausfall' ? (neu[k] ? 1 : 0) : neu[k])));
    if (geaendert) {
      const bild = (z) => JSON.stringify(Object.fromEntries(ERG_FELDER.map((k) => [k, z[k] ?? null])));
      db.prepare('INSERT INTO wm_spiel_log (wm_id, spiel_id, alt, neu, von, quelle, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(daten.id, spielId, alt.spiel_id ? bild(alt) : null, bild(neu), von || 'import', neu.quelle || 'hand', jetztIso);
    }
  }

  /* Ergebnisse gesammelt eintragen (nach jeder Session, aus dem Match Centre
     von pdc.tv). Erlaubt fuer Team-Admins oder mit dem Import-Schluessel
     (Authorization: Bearer ...; auf dem Server steht nur sein SHA-256 in
     DARTS_WM_IMPORT_HASH). Der Schluessel darf NUR das hier.
     Body: { ergebnisse: [{ a, b, sa, sb, live?, legsA?, legsB?, statistik? }] }
     Spiele werden ueber die beiden Namen gefunden; ein von Hand gesetztes
     anderes Ergebnis wird nicht ueberschrieben (Konflikt). */
  function importErlaubt(req) {
    const h = String(req.headers.authorization || '');
    const soll = String(process.env.DARTS_WM_IMPORT_HASH || '').trim().toLowerCase();
    if (h.startsWith('Bearer ') && /^[0-9a-f]{64}$/.test(soll)) {
      const ist = crypto.createHash('sha256').update(h.slice(7).trim()).digest();
      if (crypto.timingSafeEqual(ist, Buffer.from(soll, 'hex'))) return 'import';
    }
    const u = verlangeNutzer(req);
    if (!darfKorrigieren(u)) throw new HttpFehler(403, 'Ergebnisse kommen automatisch. Korrigieren darf nur der Betreiber.');
    return u.id;
  }
  /* Ein Eintrag (aus dem Import oder vom Live-Abgleich); Ergebnis landet in aus. */
  function eintragImportieren(e, von, aus) {
    const auto = von === 'import' || von === 'live';
    const autoQuelle = von === 'live' ? 'live' : 'pdc';
    const name = (e && e.a) + ' – ' + (e && e.b);
    const treffer = W.spielZuNamen(spiele(), e && e.a, e && e.b);
    if (!treffer) { aus.unbekannt.push(name); return; }
    const m = treffer.spiel, dreh = treffer.gedreht;
    const alt0 = db.prepare('SELECT * FROM wm_spiel WHERE wm_id = ? AND spiel_id = ?').get(daten.id, m.id) || {};
    /* Nur Anwurfzeit, Quoten oder Ausfall (ohne Saetze): vor dem Spiel. */
    const meta = Object.assign({ tag: null, session: null, nr: null, a_name: null, b_name: null, verlauf: null, quote_a: null, quote_b: null }, alt0);
    let metaNeu = false;
    if (e.zeit !== undefined && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(e.zeit)) && meta.zeit !== e.zeit) { meta.zeit = e.zeit; metaNeu = true; }
    if (Array.isArray(e.quoten) && e.quoten.length === 2) {
      let q = e.quoten.map((x) => Math.round(Number(String(x).replace(',', '.')) * 100) / 100);
      if (dreh) q = [q[1], q[0]];
      if (q.every((x) => x >= 1.01 && x <= 1000) && (meta.quote_a !== q[0] || meta.quote_b !== q[1])) {
        meta.quote_a = q[0]; meta.quote_b = q[1]; meta.quote_stand = typeof e.quoteStand === 'string' ? e.quoteStand.slice(0, 40) : new Date(jetzt()).toISOString(); metaNeu = true;
      }
    }
    if (e.ausfall !== undefined && !!e.ausfall !== !!meta.ausfall) { meta.ausfall = e.ausfall ? 1 : 0; metaNeu = true; }
    if (e.sa === undefined && e.sb === undefined) {
      if (metaNeu) { meta.quelle = alt0.quelle || (auto ? autoQuelle : 'hand'); schreibeSpiel(m.id, meta, auto ? null : von); aus.gespeichert.push(m.id); }
      else aus.unveraendert.push(m.id);
      return;
    }
    let a = Number(e.sa), b = Number(e.sb);
    if (dreh) [a, b] = [b, a];
    const live = !!e.live;
    if (live ? !(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0) : !W.ergebnisGueltig(daten, m.runde, a, b)) { aus.ungueltig.push(name); return; }
    let st = W.statistikSaeubern(e.statistik);
    if (st && dreh) st = { a: st.b, b: st.a };
    const alt = db.prepare('SELECT * FROM wm_spiel WHERE wm_id = ? AND spiel_id = ?').get(daten.id, m.id) || {};
    if (alt.quelle === 'hand' && alt.saetze_a != null && !alt.live && (alt.saetze_a !== a || alt.saetze_b !== b)) { aus.konflikt.push(name); return; }
    /* Der offizielle PDC-Endstand bleibt: Bzzoiro haengt manchmal hinterher. */
    const pdcFest = von === 'live' && W.offiziellFertig(alt);
    if (pdcFest && (live || alt.saetze_a !== a || alt.saetze_b !== b)) { aus.unveraendert.push(m.id); return; }
    const neu = Object.assign({}, meta);
    neu.saetze_a = a; neu.saetze_b = b; neu.live = live ? 1 : 0;
    neu.legs_a = live && e.legsA != null ? Number(e.legsA) : null;
    neu.legs_b = live && e.legsB != null ? Number(e.legsB) : null;
    if (dreh) [neu.legs_a, neu.legs_b] = [neu.legs_b, neu.legs_a];
    neu.avg_a = st && st.a && st.a.avg != null ? st.a.avg : (alt.avg_a ?? null);
    neu.avg_b = st && st.b && st.b.avg != null ? st.b.avg : (alt.avg_b ?? null);
    neu.statistik = st ? JSON.stringify(st) : (alt.statistik || null);
    neu.quelle = pdcFest ? 'pdc' : auto ? autoQuelle : 'hand';
    const gleich = !metaNeu && alt.saetze_a === a && alt.saetze_b === b && !!alt.live === live && (alt.statistik || null) === neu.statistik && (alt.legs_a ?? null) === neu.legs_a && (alt.legs_b ?? null) === neu.legs_b;
    if (gleich) { aus.unveraendert.push(m.id); return; }
    schreibeSpiel(m.id, neu, auto ? null : von);
    aus.gespeichert.push(m.id);
  }

  async function importieren(req, res) {
    brauchDaten();
    const von = importErlaubt(req);
    const body = await leseJson(req, 256 * 1024);
    const liste = Array.isArray(body.ergebnisse) ? body.ergebnisse.slice(0, 200) : [];
    const aus = { gespeichert: [], unveraendert: [], unbekannt: [], ungueltig: [], konflikt: [] };
    for (const e of liste) eintragImportieren(e, von, aus);
    sendJson(res, 200, aus);
  }

  async function bezahltSetzen(req, res, kontoId) {
    const u = verlangeNutzer(req);
    brauchDaten();
    if (!darfKasse(u)) throw new HttpFehler(403, 'Den Einsatz hakt der Kassenwart oder ein Team-Admin ab.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const r = db.prepare('UPDATE wm_teilnahme SET bezahlt = ?, gemeldet_at = CASE WHEN ? = 1 THEN gemeldet_at ELSE NULL END WHERE wm_id = ? AND user_id = ? AND team_id = ?')
      .run(body.bezahlt ? 1 : 0, body.bezahlt ? 1 : 0, daten.id, String(kontoId), teamVon(u));
    if (!r.changes) throw new HttpFehler(404, 'Diese Person spielt nicht mit.');
    sendJson(res, 200, { ok: true });
  }

  /* Einsatz: Jeder, der mittippt, zaehlt als bezahlt (Julius 13.12.). Der
     Spieler bestaetigt nur einmal „bezahlt“ (PayPal oder schon erledigt),
     damit der Hinweis verschwindet. */
  async function gemeldetSetzen(req, res) {
    const u = verlangeNutzer(req);
    brauchDaten();
    const body = await leseJson(req, MAX_BODY_KLEIN);
    if (!teilnahme(u)) throw new HttpFehler(409, 'Du spielst noch nicht mit.');
    const an = body.gemeldet !== false;
    db.prepare('UPDATE wm_teilnahme SET gemeldet_at = ? WHERE wm_id = ? AND user_id = ?').run(an ? new Date(jetzt()).toISOString() : null, daten.id, u.id);
    sendJson(res, 200, { ok: true });
  }

  /* Erinnerungen (Mail/Push) an- und abschalten: { mail: bool, push: bool }. */
  async function erinnerungSetzen(req, res) {
    const u = verlangeNutzer(req);
    brauchDaten();
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const alt = teilnahme(u);
    if (!alt) throw new HttpFehler(409, 'Du spielst noch nicht mit.');
    const mail = body.mail === undefined ? !!(alt.erinnerung & 1) : !!body.mail;
    const pu = body.push === undefined ? !!(alt.erinnerung & 2) : !!body.push;
    db.prepare('UPDATE wm_teilnahme SET erinnerung = ? WHERE wm_id = ? AND user_id = ?').run((mail ? 1 : 0) | (pu ? 2 : 0), daten.id, u.id);
    sendJson(res, 200, { mail, push: pu });
  }
  /* Testmails nur an den Betreiber selbst: so sehen die WM-Mails aus. */
  async function testMail(req, res) {
    const u = verlangeNutzer(req);
    if (!darfKorrigieren(u)) throw new HttpFehler(403, 'Das darf nur der Betreiber der App.');
    brauchDaten();
    try {
      const n = await testMailsSenden({ db, mailer, appUrl, titel: daten.titel, spiele, zaehlt: (m) => W.zaehlt(daten, m), jetzt, an: { email: u.email, name: u.display_name } });
      sendJson(res, 200, { gesendet: n });
    } catch (e) { throw new HttpFehler(503, (e && e.message) || 'Mail ging nicht.'); }
  }
  /* Erinnerung 3 Std. vor jeder Session an alle mit fehlenden Tipps (lib/wm-mail.mjs). */
  if (daten && process.env.DARTS_WM_ERINNERUNG_AUS !== '1' && (process.env.NODE_ENV !== 'test' || process.env.DARTS_WM_ERINNERUNG_TAKT_MS)) {
    let laeuft = false;
    setInterval(function () {
      if (laeuft) return;
      laeuft = true;
      erinnerungenSenden({ db, wmId: daten.id, titel: daten.titel, spiele, zaehlt: (m) => W.zaehlt(daten, m), jetzt, mailer, push, appUrl })
        .catch((e) => console.error('[wm-mail]', e && e.message)).finally(() => { laeuft = false; });
    }, Number(process.env.DARTS_WM_ERINNERUNG_TAKT_MS) || 5 * 60e3).unref();
  }

  /* Waechter (Julius 28.12.): jede Minute pruefen, ob etwas nicht zusammenpasst.
     Laeuft ein Spiel laut Bzzoiro und ist bei uns offen, wird es sofort gesperrt.
     Jeder Fund geht einmal als Mail an den Betreiber. */
  const gemeldet = new Set();
  function waechter() {
    const t = jetzt();
    const bz = new Map();
    try {
      for (const b of db.prepare('SELECT spiel_id, info FROM wm_bz WHERE info IS NOT NULL').all()) { try { const s = JSON.parse(b.info).status; if (s) bz.set(b.spiel_id, s); } catch (_) { /* egal */ } }
    } catch (_) { /* wm_bz fehlt */ }
    const neu = [];
    for (const f of W.pruefeSpielplan(daten, spiele(t), t, bz)) {
      if (f.art === 'laeuft-offen') {
        const iso = new Date(t).toISOString();
        db.prepare("INSERT INTO wm_spiel (wm_id, spiel_id, live, quelle, updated_at, zu_at) VALUES (?, ?, 0, 'pdc', ?, ?) " +
          'ON CONFLICT (wm_id, spiel_id) DO UPDATE SET zu_at = excluded.zu_at WHERE wm_spiel.zu_at IS NULL').run(daten.id, f.id, iso, iso);
      }
      const k = f.art + ':' + f.id;
      if (gemeldet.has(k)) continue;
      gemeldet.add(k);
      console.error('[wm-waechter]', f.art, f.id, f.text);
      neu.push(f.text);
    }
    return neu;
  }
  if (daten && process.env.NODE_ENV !== 'test') {
    setInterval(function () {
      let neu = [];
      try { neu = waechter(); } catch (e) { console.error('[wm-waechter]', e && e.message); }
      if (neu.length) alarmMelden({ db, mailer, appUrl, zeilen: neu }).catch((e) => console.error('[wm-waechter]', e && e.message));
    }, 60e3).unref();
  }

  /* Live-Stände (Bzzoiro). Nur der Betreiber (users.admin) sieht/setzt das. */
  const live = daten ? wmLive({ db, wmId: daten.id, spiele, eintragImportieren, jetzt }) : null;
  if (live) live.starten();
  function verlangeBetreiber(req) {
    const u = verlangeNutzer(req);
    if (!u.admin || u.gast_konto) throw new HttpFehler(403, 'Das darf nur der Betreiber der App.');
    if (!live) throw new HttpFehler(503, 'Die WM-Daten fehlen auf dem Server.');
    return u;
  }
  async function spielMehr(req, res, spielId) {
    verlangeNutzer(req);
    brauchDaten();
    const m = spiele().find((x) => x.id === spielId);
    if (!m) throw new HttpFehler(404, 'Dieses Spiel gibt es nicht.');
    sendJson(res, 200, (live && live.fuerSpiel(m.id)) || { buchmacher: [], h2h: null });
  }
  async function liveStatus(req, res) {
    verlangeBetreiber(req);
    sendJson(res, 200, live.status());
  }
  async function liveSetzen(req, res) {
    verlangeBetreiber(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const k = typeof body.schluessel === 'string' ? body.schluessel.trim() : '';
    if (k && !/^[A-Za-z0-9._-]{16,200}$/.test(k)) throw new HttpFehler(400, 'Das sieht nicht wie ein Bzzoiro-Schlüssel aus.');
    live.schluesselSetzen(k || null);
    if (k) await live.pruefen();
    sendJson(res, 200, live.status());
  }

  /* Protokoll fuer alle Mitspieler (Julius 13.12.: der Betreiber tippt selbst
     mit, also muss jeder sehen koennen, wer wann was am Ergebnis gedreht hat).
     Zwischenstaende aus dem Live-Abgleich fallen weg, Eingriffe von Hand nie. */
  async function protokoll(req, res) {
    const u = verlangeNutzer(req);
    brauchDaten();
    if (!teilnahme(u) && !darfPflegen(u)) throw new HttpFehler(403, 'Das Protokoll sehen die Mitspieler.');
    const sp = new Map(spiele().map((m) => [m.id, m]));
    const namen = new Map();
    const nameVon = (id) => {
      if (!namen.has(id)) { const r = db.prepare('SELECT display_name FROM users WHERE id = ?').get(id); namen.set(id, r ? r.display_name : 'gelöschtes Konto'); }
      return namen.get(id);
    };
    const zeilen = db.prepare('SELECT spiel_id, alt, neu, von, quelle, at FROM wm_spiel_log WHERE wm_id = ? ORDER BY id DESC LIMIT 2000').all(daten.id);
    const aus = [];
    for (const z of zeilen) {
      let a = null, n = null;
      try { a = z.alt ? JSON.parse(z.alt) : null; n = z.neu ? JSON.parse(z.neu) : null; } catch (e) { continue; }
      if (!n) continue;
      const hand = z.von && z.von !== 'import';
      if (n.live && !hand) continue;
      const erg = (x) => (x && x.saetze_a != null && x.saetze_b != null ? x.saetze_a + ':' + x.saetze_b : null);
      const ea = a && !a.live ? erg(a) : null, en = erg(n);
      let art, text;
      if (!!(a && a.ausfall) !== !!n.ausfall) { art = n.ausfall ? 'Ausfall' : 'wieder gewertet'; text = n.ausfall ? 'zählt für niemanden' : 'zählt wieder'; }
      else if (en && n.live) { art = 'Zwischenstand'; text = en; }
      else if (ea && !en) { art = 'Ergebnis gelöscht'; text = 'war ' + ea; }
      else if (ea && en && ea !== en) { art = 'Korrektur'; text = ea + ' → ' + en; }
      else if (en && !ea) { art = 'Ergebnis'; text = en; }
      else if (a && ((a.tag || null) !== (n.tag || null) || (a.session || null) !== (n.session || null))) { art = 'Termin'; text = (n.tag || '–') + ' ' + (n.session === 'N' ? 'Nachmittag' : n.session === 'A' ? 'Abend' : ''); }
      else if (a && ((a.a_name || null) !== (n.a_name || null) || (a.b_name || null) !== (n.b_name || null))) { art = 'Paarung'; text = (n.a_name || '?') + ' – ' + (n.b_name || '?'); }
      else continue;
      const m = sp.get(z.spiel_id);
      aus.push({ at: z.at, spiel: z.spiel_id, paarung: m ? (m.a || '?') + ' – ' + (m.b || '?') : z.spiel_id, art, text,
        von: hand ? nameVon(z.von) : z.quelle === 'live' ? 'Live-Daten' : 'PDC-Ergebnis', hand: !!hand });
      if (aus.length >= 300) break;
    }
    sendJson(res, 200, { eintraege: aus });
  }

  /* Spielerfotos (Wikimedia Commons, freie Lizenz), aus der eigenen Datenbank ausgeliefert. */
  const bilder = daten && process.env.NODE_ENV !== 'test' && process.env.DARTS_WM_BILDER_AUS !== '1'
    ? wmBilder({ db, jetzt, namen: () => Array.from(new Set(spiele().flatMap((m) => [m.a, m.b]).filter(Boolean))) }) : null;
  if (bilder) bilder.starten();
  async function fotoHolen(req, res, key) {
    verlangeNutzer(req);
    const b = bilder && bilder.bild(key);
    if (!b) throw new HttpFehler(404, 'Kein Foto.');
    res.writeHead(200, { 'Content-Type': b.mime, 'Content-Length': b.bild.length, 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' });
    res.end(Buffer.from(b.bild));
  }

  const SID = '([a-z0-9]{1,3}-[0-9]{2})';
  return [
    ['GET', /^\/api\/wm$/, holen],
    ['GET', /^\/api\/wm\/protokoll$/, protokoll],
    ['GET', /^\/api\/wm\/bild\/([a-z]{2,60})$/, fotoHolen],
    ['POST', /^\/api\/wm\/teilnahme$/, teilnahmeSetzen],
    ['PUT', new RegExp('^\\/api\\/wm\\/tipp\\/' + SID + '$'), tippSetzen],
    ['PUT', /^\/api\/wm\/bonus$/, bonusSetzen],
    ['POST', /^\/api\/wm\/import$/, importieren],
    ['PUT', new RegExp('^\\/api\\/wm\\/spiel\\/' + SID + '$'), spielPflegen],
    ['POST', /^\/api\/wm\/gemeldet$/, gemeldetSetzen],
    ['PUT', /^\/api\/wm\/erinnerung$/, erinnerungSetzen],
    ['POST', /^\/api\/wm\/testmail$/, testMail],
    ['GET', /^\/api\/wm\/live$/, liveStatus],
    ['GET', new RegExp('^\\/api\\/wm\\/spiel\\/' + SID + '\\/mehr$'), spielMehr],
    ['PUT', /^\/api\/wm\/live$/, liveSetzen],
    ['PUT', /^\/api\/wm\/bezahlt\/([A-Za-z0-9_-]{1,64})$/, bezahltSetzen]
  ];
}
