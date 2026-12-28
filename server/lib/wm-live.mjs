/*
 * Live-Stände der WM (Sätze und Legs) von Bzzoiro Sports Data
 * (https://sports.bzzoiro.com/docs/darts/). Läuft nur, wenn ein Betreiber
 * (users.admin) in den WM-Einstellungen einen Schlüssel hinterlegt hat.
 * Der Schlüssel steht nur in der Datenbank (wm_konfig), geht nie an einen
 * Browser zurück und wird nur an sports.bzzoiro.com geschickt.
 *
 * Abgefragt wird nur im Spielfenster (ab 10 Minuten vor einer Session, bis
 * alle Spiele fertig sind), alle TAKT_MS eine Liste der laufenden Spiele plus
 * je laufendem WM-Spiel die Einzelansicht (dort stehen die Legs). Verschwindet
 * ein Spiel aus der Liste, holt der Abgleich einmal sein Endergebnis.
 * Das offizielle Ergebnis bleibt das aus dem Match Centre der PDC: der
 * nächtliche Import überschreibt Live-Werte (Quelle 'live').
 *
 * Zusatzdaten (zusatz(), ebenfalls nur im Spielfenster, sparsam getaktet):
 * Spielplan-Abgleich (Bzzoiro-ID je Spiel, Anwurf, Satzverlauf), Quoten je
 * Buchmacher mit Bewegung, Direktvergleich, ELO-Prognose, PDC-Rangliste.
 * Gespeichert in wm_bz / wm_bz_spieler (Migration 031).
 */
import * as W from './wm.mjs';

const BASIS = 'https://sports.bzzoiro.com/darts/api/v2/';
const TAKT_MS = 45e3;
/* Rund um einen erwarteten Anwurf (5 Min. vorher bis 15 Min. danach, Spiel
   noch ohne Stand) alle 15 s fragen, damit die Sperre am echten Start greift. */
const TAKT_HEISS_MS = 15e3;
const PAUSE_BEI_FEHLER_MS = 15 * 60e3;
/* So oft nach dem Endstand fragen, wenn ein Spiel aus der Live-Liste
   verschwindet (bei 15-45 s Takt rund 30 Min.; Bzzoiro meldet "finished" teils spaet). */
const NACHFRAGEN = 60;
/* Plan-Abgleich (holt auch Endstaende) alle 5 Min., solange ein Spiel als live gilt. */
const PLAN_LIVE_MS = 5 * 60e3;
const FERTIG = new Set(['finished', 'ended', 'completed']);
const TAKTE = { plan: 15 * 60e3, quoten: 60 * 60e3, prognose: 3 * 3600e3, rangliste: 24 * 3600e3 };
const DECKEL_ZUSATZ = 2500; /* ab so vielen Anfragen am Tag nur noch Live-Stände */

export function wmLive({ db, wmId, spiele, eintragImportieren, jetzt, holeJson }) {
  const zustand = { letzteAbfrage: null, letzterFehler: null, letzteLive: 0, pauseBis: 0, anfragenHeute: 0, tag: '' };
  const gemeldetUnbekannt = new Set();
  const beobachtet = new Map(); /* bzzoiro-id -> Versuche fürs Endergebnis */

  const holen = holeJson || async function (pfad, schluessel) {
    const r = await fetch(BASIS + pfad, {
      headers: { Authorization: 'Token ' + schluessel, Accept: 'application/json', 'User-Agent': 'OkkiLiga/1' },
      signal: AbortSignal.timeout(15e3)
    });
    if (!r.ok) { const f = new Error('HTTP ' + r.status); f.status = r.status; throw f; }
    return r.json();
  };

  function schluessel() {
    const z = db.prepare("SELECT wert FROM wm_konfig WHERE name = 'bzzoiro_key'").get();
    return z && z.wert ? z.wert : null;
  }
  function schluesselSetzen(wert) {
    const jetztIso = new Date().toISOString();
    if (!wert) { db.prepare("DELETE FROM wm_konfig WHERE name = 'bzzoiro_key'").run(); }
    else db.prepare("INSERT INTO wm_konfig (name, wert, updated_at) VALUES ('bzzoiro_key', ?, ?) ON CONFLICT (name) DO UPDATE SET wert = excluded.wert, updated_at = excluded.updated_at").run(wert, jetztIso);
    zustand.letzterFehler = null; zustand.pauseBis = 0; zustand.pruefung = null;
  }
  function status() {
    const z = db.prepare("SELECT updated_at FROM wm_konfig WHERE name = 'bzzoiro_key'").get();
    return { gesetzt: !!z, seit: z ? z.updated_at : null, letzteAbfrage: zustand.letzteAbfrage, letzterFehler: zustand.letzterFehler,
      letzteLive: zustand.letzteLive, anfragenHeute: zustand.anfragenHeute, pruefung: z ? (zustand.pruefung || null) : null,
      zugeordnet: zustand.zugeordnet ?? null, letzterZusatz: zustand.letzterZusatz || null, zusatzHinweis: zustand.zusatzHinweis || null };
  }

  /* Spielfenster: ein angesetztes, nicht fertiges Spiel, dessen Session in
     höchstens 10 Minuten beginnt oder vor weniger als 8 Stunden begann. */
  /* Beginn der Session eines Spiels: der frueheste Start am selben Tag in
     derselben Session. Geht ein Spiel schnell zu Ende, faengt das naechste
     frueher an als angesetzt (28.12.2026: van Veen – Gurney 45 Minuten vor der
     Zeit von Bzzoiro), deshalb zaehlt die Session und nicht die Einzelzeit. */
  function sessionBeginn(m, alle) {
    let fr = m.sessionStart != null && m.sessionStart < m.start ? m.sessionStart : m.start;
    if (m.tag && m.s) for (const x of alle) if (x.tag === m.tag && x.s === m.s && x.start != null && x.start < fr) fr = x.start;
    return fr;
  }
  function imFenster(t) {
    const alle = spiele();
    return alle.some((m) => m.a && m.b && m.start != null && !m.fertig && !m.ausfall && t >= sessionBeginn(m, alle) - 10 * 60e3 && t <= m.start + 8 * 3600e3);
  }

  function heiss(t) {
    try {
      const alle = spiele();
      /* Auch zwischen zwei Spielen einer laufenden Session: keines live, das naechste kann jederzeit beginnen. */
      const sess = (m) => alle.filter((x) => m.tag && m.s && x.tag === m.tag && x.s === m.s);
      /* Luecke: in der Session ist schon ein Spiel fertig, keines laeuft, und m ist das naechste. */
      const luecke = (m) => { const g = sess(m); return g.some((x) => x.fertig) && !g.some((x) => x.live) && !g.some((x) => !x.fertig && !x.ausfall && x.start != null && x.start < m.start); };
      return alle.some((m) => m.a && m.b && m.start != null && !m.live && !m.fertig && !m.ausfall &&
        ((t >= m.start - 5 * 60e3 && t <= m.start + 15 * 60e3) || (t >= sessionBeginn(m, alle) && t < m.start && luecke(m))));
    } catch (_) { return false; }
  }

  function name(p) { return p && typeof p === 'object' ? String(p.name || '') : String(p || ''); }
  function zahl(x) { const n = Number(x); return Number.isInteger(n) && n >= 0 ? n : undefined; }

  async function anfrage(pfad, key) {
    const tag = new Date(jetzt()).toISOString().slice(0, 10);
    if (zustand.tag !== tag) { zustand.tag = tag; zustand.anfragenHeute = 0; }
    zustand.anfragenHeute++;
    return holen(pfad, key);
  }

  function eintrag(d, live) {
    /* Namen auf unsere Schreibweise bringen (Bzzoiro: "Frederick Krueger", wir: "Fred Krueger"). */
    let a = name(d.player1), b = name(d.player2);
    const t = W.spielZuNamenTolerant(spiele(), a, b);
    if (t) { a = t.gedreht ? t.spiel.b : t.spiel.a; b = t.gedreht ? t.spiel.a : t.spiel.b; }
    const e = { a, b, sa: zahl(d.player1_sets), sb: zahl(d.player2_sets), live };
    if (live) {
      /* Legs im laufenden Satz. Bzzoiro liefert teils den Stand des letzten
         Satzes (z. B. 3 bei "first to 3") oder null: nur Plausibles zeigen. */
      const bis = zahl(d.best_of_legs) ? Math.ceil(d.best_of_legs / 2) : 3;
      const la = d.player1_legs == null ? 0 : zahl(d.player1_legs), lb = d.player2_legs == null ? 0 : zahl(d.player2_legs);
      if (la !== undefined && lb !== undefined && la < bis && lb < bis && (d.player1_legs != null || d.player2_legs != null)) { e.legsA = la; e.legsB = lb; }
    }
    if (e.sa === undefined || e.sb === undefined) return null;
    return e;
  }

  async function takt() {
    const key = schluessel();
    const t = jetzt();
    if (!key || t < zustand.pauseBis || !imFenster(t)) return null;
    const aus = { gespeichert: [], unveraendert: [], unbekannt: [], ungueltig: [], konflikt: [] };
    try {
      const liste = await anfrage('matches/live/?limit=50', key);
      const laufend = Array.isArray(liste) ? liste : (liste && Array.isArray(liste.results) ? liste.results : []);
      const jetztIds = new Set();
      let wmLive = 0;
      for (const m of laufend.slice(0, 20)) {
        if (!m || !m.id) continue;
        const roh = eintrag(m, true);
        if (!roh) continue;
        /* Nur WM-Spiele (gleiche Namen wie im Spielplan); andere Turniere ignorieren. */
        if (!W.spielZuNamenTolerant(spiele(), roh.a, roh.b)) {
          if (/world championship/i.test(String(m.tournament && m.tournament.name || '')) && !gemeldetUnbekannt.has(String(m.id))) {
            gemeldetUnbekannt.add(String(m.id));
            console.error('[wm-live] WM-Spiel nicht zugeordnet:', name(m.player1), '–', name(m.player2));
          }
          continue;
        }
        let d = m;
        if (m.player1_legs === undefined) {
          try { d = Object.assign({}, m, await anfrage('matches/' + encodeURIComponent(m.id) + '/', key)); } catch (_) { d = m; }
        }
        const e = eintrag(d, true) || roh;
        eintragImportieren(e, 'live', aus);
        infoMerken(d);
        wmLive++;
        jetztIds.add(String(m.id));
        beobachtet.set(String(m.id), 0);
      }
      /* Aus der Liste verschwunden: Endergebnis einmal nachholen. */
      for (const [id, versuche] of beobachtet) {
        if (jetztIds.has(id)) continue;
        try {
          const d = await anfrage('matches/' + encodeURIComponent(id) + '/', key);
          if (d && FERTIG.has(String(d.status))) {
            infoMerken(d);
            const e = eintrag(d, false);
            if (e) eintragImportieren(e, 'live', aus);
            beobachtet.delete(id);
          } else if (versuche >= NACHFRAGEN) beobachtet.delete(id);
          else beobachtet.set(id, versuche + 1);
        } catch (_) { if (versuche >= NACHFRAGEN) beobachtet.delete(id); else beobachtet.set(id, versuche + 1); }
      }
      zustand.letzteAbfrage = new Date(t).toISOString();
      zustand.letzteLive = wmLive;
      zustand.letzterFehler = null;
    } catch (e) {
      zustand.letzteAbfrage = new Date(t).toISOString();
      const s = e && e.status;
      zustand.letzterFehler = s === 401 ? 'Schlüssel ungültig (401).' : s === 402 ? 'Darts ist im Bzzoiro-Konto nicht freigeschaltet (402).' :
        s === 429 ? 'Zu viele Anfragen (429), Tageslimit erreicht?' : 'Abfrage fehlgeschlagen: ' + ((e && e.message) || 'unbekannt');
      if (s === 401 || s === 402 || s === 429) zustand.pauseBis = t + PAUSE_BEI_FEHLER_MS;
      console.error('[wm-live]', zustand.letzterFehler);
    }
    return aus;
  }

  /* ---------- Zusatzdaten ---------- */
  const zuletzt = { plan: 0, quoten: 0, prognose: 0, rangliste: 0 };
  function jsonOder(x) { try { return x ? JSON.parse(x) : null; } catch (_) { return null; } }
  function bzZeile(spielId) { return db.prepare('SELECT * FROM wm_bz WHERE spiel_id = ?').get(spielId) || null; }
  function bzNachId(bzId) { return db.prepare('SELECT * FROM wm_bz WHERE bz_id = ?').get(Number(bzId)) || null; }
  /* Bzzoiro-Spiel unserem Spiel zuordnen (ueber die Namen). */
  function zuordnen(d) {
    if (!d || !d.id) return null;
    const t = W.spielZuNamenTolerant(spiele(), name(d.player1), name(d.player2));
    if (!t) return null;
    db.prepare('INSERT INTO wm_bz (spiel_id, bz_id, gedreht) VALUES (?, ?, ?) ON CONFLICT (spiel_id) DO UPDATE SET bz_id = excluded.bz_id, gedreht = excluded.gedreht')
      .run(t.spiel.id, Number(d.id), t.gedreht ? 1 : 0);
    spielerMerken(d.player1); spielerMerken(d.player2);
    return t;
  }
  function spielerMerken(p, extra) {
    if (!p || typeof p !== 'object' || !p.name) return;
    const k = W.namensSchluessel(p.name);
    if (!k) return;
    const alt = db.prepare('SELECT * FROM wm_bz_spieler WHERE name_key = ?').get(k) || {};
    const elo = Number.isFinite(Number(p.elo_overall ?? p.elo)) && (p.elo_overall ?? p.elo) != null ? Math.round(Number(p.elo_overall ?? p.elo)) : (alt.elo ?? null);
    const rang = extra && extra.rang != null ? extra.rang : (alt.rang ?? null);
    db.prepare('INSERT INTO wm_bz_spieler (name_key, bz_id, name, land, elo, rang, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (name_key) DO UPDATE SET ' +
      'bz_id = excluded.bz_id, name = excluded.name, land = excluded.land, elo = excluded.elo, rang = excluded.rang, updated_at = excluded.updated_at')
      .run(k, p.id != null ? Number(p.id) : (alt.bz_id ?? null), String(p.name).slice(0, 80), p.country_code ? String(p.country_code).slice(0, 3) : (alt.land ?? null), elo, rang, new Date(jetzt()).toISOString());
    /* Derselbe Spieler unter einem alten Schluessel ("biaecki"): weg, sonst findet die Suche zwei. */
    if (p.id != null) db.prepare('DELETE FROM wm_bz_spieler WHERE bz_id = ? AND name_key <> ? AND name = ?').run(Number(p.id), k, String(p.name).slice(0, 80));
  }
  /* Satzverlauf, Anwurf, aktueller Satz (Bzzoiro-Ausrichtung). */
  function infoMerken(d) {
    if (!d || !d.id) return;
    let z = bzNachId(d.id);
    if (!z) { if (!zuordnen(d)) return; z = bzNachId(d.id); if (!z) return; }
    const alt = jsonOder(z.info) || {};
    const saetze = typeof d.sets_detail === 'string' && d.sets_detail.trim()
      ? d.sets_detail.split(',').map((x) => x.trim().split('-').map(Number)).filter((x) => x.length === 2 && x.every((n) => Number.isInteger(n) && n >= 0 && n < 20)).slice(0, 13)
      : (alt.saetze || null);
    const p1 = d.player1 && d.player1.id, p2 = d.player2 && d.player2.id;
    const anwurf = d.first_to_throw_id == null ? (alt.anwurf ?? null) : (Number(d.first_to_throw_id) === Number(p1) ? 1 : Number(d.first_to_throw_id) === Number(p2) ? 2 : (alt.anwurf ?? null));
    spielerMerken(d.player1); spielerMerken(d.player2);
    const stat = (x) => {
      if (!x || typeof x !== 'object') return null;
      const f = (v, max) => { const n = Number(v); return v != null && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null; };
      const o = { avg: f(x.average, 180), coProz: f(x.checkout_pct, 100), s180: f(x['180s'], 99), s140: f(x['140_plus'], 999), s100: f(x['100_plus'], 999), coHoch: f(x.highest_checkout, 170) };
      return Object.values(o).some((v) => v != null) ? o : null;
    };
    const st1 = stat(d.stats && d.stats.player1), st2 = stat(d.stats && d.stats.player2);
    const info = {
      stats: st1 || st2 ? [st1, st2] : (alt.stats || null),
      runde: d.round_name ? String(d.round_name).slice(0, 40) : (alt.runde ?? null),
      bestOfLegs: zahl(d.best_of_legs) ?? alt.bestOfLegs ?? null,
      quoten: Number(d.odds_player1) >= 1.01 && Number(d.odds_player2) >= 1.01 ? [Number(d.odds_player1), Number(d.odds_player2)] : (alt.quoten || null),
      status: d.status ? String(d.status).slice(0, 20) : (alt.status ?? null),
      saetze, anwurf,
      aktSatz: zahl(d.current_set) ?? alt.aktSatz ?? null,
      bestOfSets: zahl(d.best_of_sets) ?? alt.bestOfSets ?? null,
      beginn: typeof d.match_date === 'string' ? d.match_date.slice(0, 30) : (alt.beginn ?? null)
    };
    db.prepare('UPDATE wm_bz SET info = ?, info_at = ? WHERE bz_id = ?').run(JSON.stringify(info), new Date(jetzt()).toISOString(), Number(d.id));
  }
  function liste(r) { return Array.isArray(r) ? r : (r && Array.isArray(r.results) ? r.results : []); }
  async function turnierId(key) {
    if (zustand.turnier) return zustand.turnier;
    /* Die Liste enthaelt auch alte WMs ("PDC World Championship 2025", "25/26").
       Unsere: Saison aus dem ersten Spieltag (2026 -> "26/27" oder "2027"),
       sonst die aktive mit der hoechsten id. Nie einfach den ersten Treffer. */
    const l = await seiten('tournaments/', key, 5);
    const wms = l.filter((x) => /world championship/i.test(String(x && x.name || '')) && !/women|youth|senior|wdf|bdo|world cup|junior/i.test(String(x.name)));
    const tage = spiele().map((m) => m.tag).filter(Boolean).sort();
    const y = tage.length ? Number(tage[0].slice(0, 4)) : new Date(jetzt()).getUTCFullYear();
    const yy = String(y % 100).padStart(2, '0'), yy1 = String((y + 1) % 100).padStart(2, '0');
    const saison = new RegExp('\\b(' + yy + '\\s*/\\s*' + yy1 + '|' + (y + 1) + ')\\b');
    const wm = wms.find((x) => saison.test(String(x.name))) ||
      wms.filter((x) => x.is_active !== false).sort((a, b) => Number(b.id) - Number(a.id))[0];
    if (wm) { zustand.turnier = wm.id; zustand.turnierName = String(wm.name); }
    zustand.turnierAnzahl = l.length;
    return zustand.turnier || null;
  }
  /* Alle Seiten einer Liste (die API kappt limit; weiter, solange "next" da ist). */
  async function seiten(pfad, key, max) {
    const aus = [];
    let off = 0;
    for (let i = 0; i < (max || 10); i++) {
      const r = await anfrage(pfad + (pfad.includes('?') ? '&' : '?') + 'limit=100&offset=' + off, key);
      const l = liste(r);
      aus.push(...l);
      if (!r || !r.next || !l.length) break;
      off += l.length;
    }
    return aus;
  }
  async function planAbgleich(key) {
    const tid = await turnierId(key);
    if (!tid) { zustand.zusatzHinweis = 'WM nicht in der Turnierliste gefunden.'; return; }
    let n = 0;
    {
      const l = await seiten('matches/?tournament=' + encodeURIComponent(tid), key, 15);
      for (const d of l) {
        if (!zuordnen(d)) continue;
        n++;
        infoMerken(d);
        /* Endstand gleich mitnehmen, falls noch keiner da ist (offiziell bleibt PDC)
           oder das Spiel bei uns noch als laufend steht (Serverneustart mitten
           im Spiel, verpasstes Ende). */
        if (FERTIG.has(String(d.status))) {
          const t = W.spielZuNamenTolerant(spiele(), name(d.player1), name(d.player2));
          /* Auch wenn schon ein Live-Stand da ist (15.12.: Spiel blieb auf dem letzten
             Live-Stand haengen, weil Bzzoiro das Ende erst spaet meldete). */
          if (t && !t.spiel.fertig) { const e = eintrag(d, false); if (e) eintragImportieren(e, 'live', { gespeichert: [], unveraendert: [], unbekannt: [], ungueltig: [], konflikt: [] }); }
        }
        if (d.status === 'walkover') {
          const t = W.spielZuNamenTolerant(spiele(), name(d.player1), name(d.player2));
          if (t && !t.spiel.ausfall) eintragImportieren({ a: t.spiel.a, b: t.spiel.b, ausfall: true }, 'live', { gespeichert: [], unveraendert: [], unbekannt: [], ungueltig: [], konflikt: [] });
        }
      }
    }
    zustand.zugeordnet = n;
  }
  /* Kommende Spiele (Tipp-Schluss in den naechsten 36 Stunden), nach Startzeit. */
  function kommende(t, stunden) {
    return spiele().filter((m) => m.a && m.b && m.start != null && !m.fertig && !m.live && !m.ausfall && m.start > t - 6 * 3600e3 && m.start < t + stunden * 3600e3)
      .sort((x, y) => x.start - y.start);
  }
  async function quotenAbgleich(key, t) {
    let n = 0;
    for (const m of kommende(t, 36)) {
      if (n >= 24) break;
      const z = bzZeile(m.id);
      if (!z) continue;
      if (m.start <= t) continue; /* laufende/gesperrte Spiele: Quoten bleiben wie zum Tipp-Schluss */
      n++;
      const r = await anfrage('matches/' + encodeURIComponent(z.bz_id) + '/odds/', key);
      const bm = Array.isArray(r && r.bookmakers) ? r.bookmakers : [];
      const kurz = bm.map((b) => ({ n: String(b.bookmaker || b.bookmaker_slug || '').slice(0, 40), q1: Number(b.odds_player1), q2: Number(b.odds_player2),
        m1: b.movement_player1 || null, m2: b.movement_player2 || null, at: b.updated_at || null }))
        .filter((b) => b.n && b.q1 >= 1.01 && b.q2 >= 1.01 && b.q1 < 1000 && b.q2 < 1000).slice(0, 30);
      /* Zusatzmaerkte (Over/Under Legs, 180er) kurz merken */
      const maerkte = (Array.isArray(r && r.markets) ? r.markets : []).filter((x) => x && x.market_kind === 'OU').slice(0, 6).map((x) => {
        const preise = Array.isArray(x.prices) ? x.prices : [];
        return { fam: String(x.market_family || '').slice(0, 30), linie: x.market_line ?? null, anzahl: preise.length };
      });
      db.prepare('UPDATE wm_bz SET quoten = ?, quoten_at = ? WHERE spiel_id = ?').run(JSON.stringify({ quelle: r && r.source || null, bm: kurz, maerkte }), new Date(t).toISOString(), m.id);
      if (kurz.length) {
        const mittel = (k) => Math.round((kurz.reduce((s2, b) => s2 + b[k], 0) / kurz.length) * 100) / 100;
        const q = z.gedreht ? [mittel('q2'), mittel('q1')] : [mittel('q1'), mittel('q2')];
        eintragImportieren({ a: m.a, b: m.b, quoten: q, quoteStand: 'Ø ' + kurz.length + ' Buchmacher · ' + new Date(t).toISOString() }, 'live', { gespeichert: [], unveraendert: [], unbekannt: [], ungueltig: [], konflikt: [] });
      }
    }
  }
  async function h2hAbgleich(key, t) {
    let n = 0;
    for (const m of kommende(t, 48)) {
      if (n >= 12) break;
      const z = bzZeile(m.id);
      if (!z || z.h2h_at) continue;
      n++;
      const r = await anfrage('matches/' + encodeURIComponent(z.bz_id) + '/h2h/', key);
      const h = {
        n: zahl(r && r.total_matches) ?? 0, s1: zahl(r && r.player1_wins) ?? 0, s2: zahl(r && r.player2_wins) ?? 0,
        avg1: Number.isFinite(Number(r && r.player1_avg)) && r.player1_avg != null ? Math.round(Number(r.player1_avg) * 100) / 100 : null,
        avg2: Number.isFinite(Number(r && r.player2_avg)) && r.player2_avg != null ? Math.round(Number(r.player2_avg) * 100) / 100 : null,
        letzte: (Array.isArray(r && r.recent_matches) ? r.recent_matches : []).slice(0, 6).map((x) => ({
          datum: String(x.date || '').slice(0, 10), turnier: String(x.tournament && x.tournament.name || '').slice(0, 60), runde: String(x.round_name || '').slice(0, 30),
          sieger: x.winner === 'player1' ? 1 : x.winner === 'player2' ? 2 : null, s1: zahl(x.player1_sets) ?? null, s2: zahl(x.player2_sets) ?? null }))
      };
      db.prepare('UPDATE wm_bz SET h2h = ?, h2h_at = ? WHERE spiel_id = ?').run(JSON.stringify(h), new Date(t).toISOString(), m.id);
    }
  }
  async function prognoseAbgleich(key, t) {
    {
      const l = await seiten('predictions/?upcoming=true', key, 5);
      for (const p of l) {
        const mt = p && p.match;
        if (!mt || !mt.id) continue;
        let z = bzNachId(mt.id);
        if (!z) { if (!zuordnen(mt)) continue; z = bzNachId(mt.id); }
        if (!z) continue;
        spielerMerken(mt.player1); spielerMerken(mt.player2);
        const pr = { p1: Number(p.prob_player1_wins), p2: Number(p.prob_player2_wins), stufe: p.confidence ? String(p.confidence).slice(0, 12) : null };
        if (!(pr.p1 >= 0 && pr.p1 <= 100 && pr.p2 >= 0 && pr.p2 <= 100)) continue;
        db.prepare('UPDATE wm_bz SET prognose = ?, prognose_at = ? WHERE bz_id = ?').run(JSON.stringify(pr), new Date(t).toISOString(), Number(mt.id));
      }
    }
  }
  async function ranglisteAbgleich(key) {
    /* ?type=PDC liefert nichts; ohne Filter kommt die Order of Merit (ranking_type "pdc_oom"). */
    for (const x of await seiten('rankings/', key, 3)) if (x && x.player && (!x.ranking_type || x.ranking_type === 'pdc_oom')) spielerMerken(x.player, { rang: zahl(x.position) ?? null });
    /* Karrierewerte (Average, Checkout-Quote, 180er je Spiel, Legs gewonnen)
       nur fuer Spieler, die wir schon kennen (WM-Feld). */
    /* Je Lauf hoechstens 60 Spieler einzeln (players/<id>/), zuerst die ohne Werte. */
    const offen = db.prepare('SELECT name_key, bz_id FROM wm_bz_spieler WHERE bz_id IS NOT NULL ORDER BY (karriere IS NOT NULL), updated_at LIMIT 60').all();
    const n = (x, max) => { const v = Number(x); return Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : null; };
    for (const z of offen) {
      let p;
      try { p = await anfrage('players/' + encodeURIComponent(z.bz_id) + '/', key); } catch (e) { if (e && e.status === 404) continue; throw e; }
      if (!p || typeof p !== 'object') continue;
      const kr = { avg: n(p.avg_average, 180), co: n(p.avg_checkout_pct, 100), s180: n(p.avg_180s, 50), legs: n(p.legs_won_pct, 100) };
      if (Object.values(kr).some((v) => v != null)) db.prepare('UPDATE wm_bz_spieler SET karriere = ? WHERE name_key = ?').run(JSON.stringify(kr), z.name_key);
    }
  }
  /* Ein Durchgang Zusatzdaten: jede Art nur, wenn ihr Takt um ist. Fehler je Art einzeln. */
  async function zusatz() {
    const key = schluessel();
    const t = jetzt();
    if (!key || t < zustand.pauseBis || zustand.anfragenHeute > DECKEL_ZUSATZ) return null;
    /* Ausserhalb der Spielzeiten trotzdem abgleichen (Zuordnung, Endstaende, Rang),
       nur seltener: hoechstens stuendlich je Art. */
    const fenster = imFenster(t);
    const erledigt = [];
    const jobs = [['plan', () => planAbgleich(key)], ['prognose', () => prognoseAbgleich(key, t)], ['rangliste', () => ranglisteAbgleich(key)],
      ['quoten', async () => { await quotenAbgleich(key, t); await h2hAbgleich(key, t); }]];
    for (const [art, job] of jobs) {
      let takt = fenster ? TAKTE[art] : Math.max(TAKTE[art], 60 * 60e3);
      if (art === 'plan') { try { if (spiele().some((m) => m.live)) takt = PLAN_LIVE_MS; } catch (_) { /* egal */ } }
      if (t - zuletzt[art] < takt) continue;
      zuletzt[art] = t;
      try { await job(); erledigt.push(art); } catch (e) {
        const s2 = e && e.status;
        console.error('[wm-live] Zusatz ' + art + ':', (e && e.message) || e);
        if (s2 === 401 || s2 === 402 || s2 === 429) { zustand.pauseBis = t + PAUSE_BEI_FEHLER_MS; zustand.letzterFehler = 'Zusatzdaten: HTTP ' + s2; break; }
      }
    }
    zustand.letzterZusatz = new Date(t).toISOString();
    return erledigt;
  }

  /* Fuer GET /api/wm: kompakte Zusatzdaten je Spiel in UNSERER Ausrichtung (a/b). */
  function fuerSpiele() {
    const aus = new Map();
    for (const z of db.prepare('SELECT * FROM wm_bz').all()) {
      const g = !!z.gedreht;
      const dreh = (x, y) => (g ? [y, x] : [x, y]);
      const info = jsonOder(z.info), q = jsonOder(z.quoten), h = jsonOder(z.h2h), p = jsonOder(z.prognose);
      const o = {};
      if (info) {
        if (info.saetze) o.saetze = info.saetze.map((x) => dreh(x[0], x[1]));
        if (info.anwurf) o.anwurf = (info.anwurf === 1) !== g ? 'a' : 'b';
        if (info.aktSatz != null) o.aktSatz = info.aktSatz;
        if (info.stats) o.stats = dreh(info.stats[0], info.stats[1]);
        if (info.bestOfLegs) o.bestOfLegs = info.bestOfLegs;
        if (info.status) o.status = info.status;
        if (info.quoten) o.liveQuoten = dreh(info.quoten[0], info.quoten[1]);
      }
      if (p) o.prognose = dreh(Math.round(p.p1), Math.round(p.p2));
      if (q && q.bm && q.bm.length) {
        const trend = (k) => { const c = { SHORTENING: 0, DRIFTING: 0 }; q.bm.forEach((b) => { if (c[b[k]] != null) c[b[k]]++; }); return c.SHORTENING > c.DRIFTING ? 'fallend' : c.DRIFTING > c.SHORTENING ? 'steigend' : null; };
        o.trend = dreh(trend('m1'), trend('m2'));
        o.buchmacher = q.bm.length;
      }
      if (h && h.n) o.h2h = { n: h.n, siege: dreh(h.s1, h.s2) };
      aus.set(z.spiel_id, o);
    }
    return aus;
  }
  /* Fuer GET /api/wm/spiel/:id/mehr: alles zu einem Spiel. */
  function fuerSpiel(spielId) {
    const z = bzZeile(spielId);
    if (!z) return null;
    const g = !!z.gedreht;
    const dreh = (x, y) => (g ? [y, x] : [x, y]);
    const q = jsonOder(z.quoten), h = jsonOder(z.h2h);
    return {
      buchmacher: q && q.bm ? q.bm.map((b) => ({ n: b.n, q: dreh(b.q1, b.q2), m: dreh(b.m1, b.m2) })) : [],
      quotenStand: z.quoten_at || null,
      h2h: h ? { n: h.n, siege: dreh(h.s1, h.s2), avg: dreh(h.avg1, h.avg2),
        letzte: (h.letzte || []).map((x) => ({ datum: x.datum, turnier: x.turnier, runde: x.runde, sieger: x.sieger == null ? null : ((x.sieger === 1) !== g ? 'a' : 'b'), saetze: dreh(x.s1, x.s2) })) } : null
    };
  }
  function spielerDaten() {
    const aus = {};
    for (const z of db.prepare('SELECT * FROM wm_bz_spieler').all()) aus[z.name_key] = { name: z.name, rang: z.rang ?? null, elo: z.elo ?? null, land: z.land || null, karriere: jsonOder(z.karriere) };
    return aus;
  }

  /* Einmal pruefen (beim Speichern des Schluessels): gueltig, Darts frei,
     steht die WM in der Turnierliste? Kostet eine Anfrage. */
  async function pruefen() {
    const key = schluessel();
    if (!key) return null;
    try {
      zustand.turnier = null; zustand.turnierName = null;
      const id = await turnierId(key);
      zustand.pruefung = { ok: true, wm: id ? zustand.turnierName : null, turniere: zustand.turnierAnzahl || 0, at: new Date(jetzt()).toISOString() };
      zustand.letzterFehler = null;
    } catch (e) {
      const s = e && e.status;
      zustand.pruefung = { ok: false, at: new Date(jetzt()).toISOString(),
        fehler: s === 401 ? 'Schlüssel ungültig (401).' : s === 402 ? 'Darts ist im Bzzoiro-Konto nicht freigeschaltet (402).' : s === 429 ? 'Tageslimit erreicht (429).' : 'Bzzoiro nicht erreichbar: ' + ((e && e.message) || 'unbekannt') };
    }
    return zustand.pruefung;
  }

  function starten() {
    if (process.env.DARTS_WM_LIVE_AUS === '1') return;
    let laeuft = false;
    let zuletztTakt = 0;
    setInterval(function () {
      if (laeuft) return;
      const t = jetzt();
      if (t - zuletztTakt < (heiss(t) ? TAKT_HEISS_MS : TAKT_MS) - 500) return;
      zuletztTakt = t;
      laeuft = true;
      takt().then(() => zusatz()).catch((e) => console.error('[wm-live]', e)).finally(() => { laeuft = false; });
    }, TAKT_HEISS_MS).unref();
  }

  return { takt, zusatz, starten, status, schluesselSetzen, pruefen, imFenster, fuerSpiele, fuerSpiel, spielerDaten, _wmId: wmId };
}
