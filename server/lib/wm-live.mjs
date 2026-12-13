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
 */
import * as W from './wm.mjs';

const BASIS = 'https://sports.bzzoiro.com/darts/api/v2/';
const TAKT_MS = 90e3;
const PAUSE_BEI_FEHLER_MS = 15 * 60e3;
const FERTIG = new Set(['finished', 'ended', 'completed']);

export function wmLive({ db, wmId, spiele, eintragImportieren, jetzt, holeJson }) {
  const zustand = { letzteAbfrage: null, letzterFehler: null, letzteLive: 0, pauseBis: 0, anfragenHeute: 0, tag: '' };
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
      letzteLive: zustand.letzteLive, anfragenHeute: zustand.anfragenHeute, pruefung: z ? (zustand.pruefung || null) : null };
  }

  /* Spielfenster: ein angesetztes, nicht fertiges Spiel, dessen Session in
     höchstens 10 Minuten beginnt oder vor weniger als 8 Stunden begann. */
  function imFenster(t) {
    return spiele().some((m) => m.a && m.b && m.start != null && !m.fertig && !m.ausfall && t >= m.start - 10 * 60e3 && t <= m.start + 8 * 3600e3);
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
    const e = { a: name(d.player1), b: name(d.player2), sa: zahl(d.player1_sets), sb: zahl(d.player2_sets), live };
    if (live) { e.legsA = zahl(d.player1_legs); e.legsB = zahl(d.player2_legs); }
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
        if (!W.spielZuNamen(spiele(), roh.a, roh.b)) continue;
        let d = m;
        if (m.player1_legs === undefined) {
          try { d = Object.assign({}, m, await anfrage('matches/' + encodeURIComponent(m.id) + '/', key)); } catch (_) { d = m; }
        }
        const e = eintrag(d, true) || roh;
        eintragImportieren(e, 'live', aus);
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
            const e = eintrag(d, false);
            if (e) eintragImportieren(e, 'live', aus);
            beobachtet.delete(id);
          } else if (versuche >= 5) beobachtet.delete(id);
          else beobachtet.set(id, versuche + 1);
        } catch (_) { if (versuche >= 5) beobachtet.delete(id); else beobachtet.set(id, versuche + 1); }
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

  /* Einmal pruefen (beim Speichern des Schluessels): gueltig, Darts frei,
     steht die WM in der Turnierliste? Kostet eine Anfrage. */
  async function pruefen() {
    const key = schluessel();
    if (!key) return null;
    try {
      const r = await anfrage('tournaments/?limit=200', key);
      const liste = Array.isArray(r) ? r : (r && Array.isArray(r.results) ? r.results : []);
      const wm = liste.find((x) => /world championship/i.test(String(x && x.name || '')) && /pdc|26|27/i.test(String(x && x.name || '')));
      zustand.pruefung = { ok: true, wm: wm ? String(wm.name) : null, turniere: liste.length, at: new Date(jetzt()).toISOString() };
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
    setInterval(function () {
      if (laeuft) return;
      laeuft = true;
      takt().catch((e) => console.error('[wm-live]', e)).finally(() => { laeuft = false; });
    }, TAKT_MS).unref();
  }

  return { takt, starten, status, schluesselSetzen, pruefen, imFenster, _wmId: wmId };
}
