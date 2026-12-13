/*
 * Spielerfotos fuer die WM (Julius 13.12.2026): nur frei lizenzierte Bilder
 * von Wikimedia Commons, mit Urheber und Lizenz. Keine Fotos von pdc.tv oder
 * Agenturen.
 *
 * Ablauf (selten, hoechstens einmal pro Woche und beim ersten Start):
 *  1. EINE SPARQL-Abfrage an query.wikidata.org: alle Darts-Spieler mit Bild
 *     (P18) samt Namen und Alternativnamen.
 *  2. Abgleich mit den Namen im WM-Feld (tolerant wie bei den Live-Staenden).
 *  3. Commons-API (bis 50 Dateien je Anfrage): Urheber, Lizenz, Vorschau-URL.
 *  4. Vorschaubild (240 px) einmal laden und in der Datenbank (wm_bild,
 *     Migration 033) ablegen. Ausgeliefert wird es von hier
 *     (GET /api/wm/bild/:key): der Browser spricht nie mit Wikimedia.
 *  5. Wer dort kein freies Foto hat, bekommt das Spielerbild unseres
 *     Datenlieferanten Bzzoiro (/img/darts/player/<id>/, ohne Schluessel).
 *     Deren Lizenz (Abschnitt 6) erlaubt diese Bilder nur zur Kennzeichnung
 *     der Spieler in der App – genau dafuer, nicht fuer Werbung.
 * Spieler ganz ohne Bild bekommen in der App Initialen und Flagge.
 */
import * as W from './wm.mjs';

const UA = 'OkkiLiga/1.0 (https://darts.wirtschaftln.de; privates Tippspiel, Abgleich einmal pro Woche)';
const ALLE_MS = 7 * 24 * 3600e3;
const SPARQL = 'https://query.wikidata.org/sparql';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const BZ_BILD = 'https://sports.bzzoiro.com/img/darts/player/';
const FREI = /^(cc[ -]?by|cc[ -]?by[ -]?sa|cc0|public domain|pd\b|pd-|gfdl|attribution)/i;

const ABFRAGE = `SELECT ?p ?bild ?name (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?alts) WHERE {
  ?p wdt:P106 wd:Q18574233 ; wdt:P18 ?bild ; rdfs:label ?name .
  FILTER(LANG(?name) = "en")
  OPTIONAL { ?p skos:altLabel ?alt . FILTER(LANG(?alt) IN ("en", "de", "nl")) }
} GROUP BY ?p ?bild ?name`;

function textOhneHtml(x) {
  return String(x || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function wmBilder({ db, namen, jetzt, holen }) {
  const zustand = { laeuft: false, letzter: null, fehler: null, treffer: 0 };
  const hol = holen || async function (url, art) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: art === 'bild' ? 'image/*' : 'application/json' }, signal: AbortSignal.timeout(30e3) });
    if (!r.ok) { const f = new Error('HTTP ' + r.status); f.status = r.status; throw f; }
    if (art === 'bild') return { mime: r.headers.get('content-type') || '', fehlt: r.headers.get('x-image-missing') === '1', daten: Buffer.from(await r.arrayBuffer()) };
    return r.json();
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  /* 'voll' einmal pro Woche (Q18574233 = Darts-Spieler); 'bz' alle 6 Std., solange Spieler mit Bzzoiro-ID noch ohne Bild sind. */
  function faellig() {
    const z = db.prepare("SELECT updated_at AS t FROM wm_bild WHERE name_key = '_voll'").get();
    if (!z || !z.t || jetzt() - Date.parse(z.t) > ALLE_MS) return 'voll';
    try {
      const fehlt = db.prepare('SELECT COUNT(*) AS n FROM wm_bz_spieler s WHERE s.bz_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM wm_bild b WHERE b.name_key = s.name_key AND b.bild IS NOT NULL)').get().n;
      const bz = db.prepare("SELECT updated_at AS t FROM wm_bild WHERE name_key = '_bz'").get();
      if (fehlt && (!bz || jetzt() - Date.parse(bz.t) > 6 * 3600e3)) return 'bz';
    } catch (e) { /* ohne Bzzoiro-Tabelle */ }
    return null;
  }

  async function abgleich(art) {
    if (zustand.laeuft) return zustand;
    zustand.laeuft = true;
    const voll = art !== 'bz';
    try {
     let ok = 0;
     const stufe = { kandidaten: 0, passend: 0, ohneMeta: 0, unfrei: 0, format: 0, ladefehler: 0, letzterFehler: '' };
     const t = new Date(jetzt()).toISOString();
     if (voll) {
      const r = await hol(SPARQL + '?format=json&query=' + encodeURIComponent(ABFRAGE));
      const zeilen = (r && r.results && r.results.bindings) || [];
      /* Kandidaten: name_key -> { name, qid, datei } (Hauptname und Alternativnamen) */
      const kand = new Map();
      for (const b of zeilen) {
        const qid = String((b.p && b.p.value) || '').split('/').pop();
        const datei = decodeURIComponent(String((b.bild && b.bild.value) || '').split('/').pop()).replace(/_/g, ' ');
        if (!qid || !datei) continue;
        const nm = [b.name && b.name.value].concat(b.alts && b.alts.value ? b.alts.value.split('|') : []).filter(Boolean);
        for (const n of nm) { const k = W.namensSchluessel(n); if (k && !kand.has(k)) kand.set(k, { name: n, qid, datei }); }
      }
      /* Nur Spieler im WM-Feld */
      const passend = new Map();
      for (const n of namen()) {
        const x = W.spielerFinden(kand, n);
        if (x) passend.set(W.namensSchluessel(n), x);
      }
      stufe.kandidaten = kand.size; stufe.passend = passend.size;
      /* Urheber und Lizenz, je 50 Dateien */
      const dateien = Array.from(new Set(Array.from(passend.values()).map((x) => x.datei)));
      const meta = new Map();
      for (let i = 0; i < dateien.length; i += 50) {
        const titel = dateien.slice(i, i + 50).map((d) => 'File:' + d).join('|');
        const c = await hol(COMMONS + '?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=250&titles=' + encodeURIComponent(titel));
        for (const p of (c && c.query && c.query.pages) || []) {
          const ii = p.imageinfo && p.imageinfo[0];
          if (!ii) continue;
          const em = ii.extmetadata || {};
          const v = (k) => (em[k] && em[k].value) || '';
          meta.set(String(p.title).replace(/^File:/, ''), {
            thumb: ii.thumburl || null, urheber: textOhneHtml(v('Artist')) || 'unbekannt',
            lizenz: textOhneHtml(v('LicenseShortName')), lizenzUrl: String(v('LicenseUrl')).slice(0, 200) || null
          });
        }
        await pause(500);
      }
      /* Bilder laden (nur freie Lizenzen) */
      const alt = new Map(db.prepare('SELECT name_key, datei FROM wm_bild WHERE bild IS NOT NULL').all().map((z) => [z.name_key, z.datei]));
      for (const [k, x] of passend) {
        const m = meta.get(x.datei);
        if (!m || !m.thumb) { stufe.ohneMeta++; continue; }
        if (!FREI.test(m.lizenz) || !/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(m.thumb)) { stufe.unfrei++; continue; }
        if (alt.get(k) === x.datei) {
          db.prepare('UPDATE wm_bild SET urheber = ?, lizenz = ?, lizenz_url = ?, updated_at = ? WHERE name_key = ?').run(m.urheber, m.lizenz, m.lizenzUrl, t, k);
          ok++; continue;
        }
        try {
          let b;
          /* upload.wikimedia.org drosselt gelegentlich (429): einmal kurz warten, dann nochmal. */
          try { b = await hol(m.thumb, 'bild'); } catch (e1) { if (e1 && e1.status === 429) { await pause(5000); b = await hol(m.thumb, 'bild'); } else throw e1; }
          if (!/^image\/(jpeg|png|webp)$/.test(b.mime) || b.daten.length > 400e3 || b.daten.length < 500) { stufe.format++; continue; }
          db.prepare('INSERT INTO wm_bild (name_key, qid, datei, urheber, lizenz, lizenz_url, mime, bild, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
            'ON CONFLICT (name_key) DO UPDATE SET qid = excluded.qid, datei = excluded.datei, urheber = excluded.urheber, lizenz = excluded.lizenz, lizenz_url = excluded.lizenz_url, mime = excluded.mime, bild = excluded.bild, updated_at = excluded.updated_at')
            .run(k, x.qid, x.datei, m.urheber, m.lizenz, m.lizenzUrl, b.mime, b.daten, t);
          ok++;
        } catch (e) { stufe.ladefehler++; stufe.letzterFehler = String(e && e.message || e).slice(0, 60); }
        await pause(400);
      }
     }
      /* Rest: Spielerbild von Bzzoiro (nur zur Kennzeichnung, siehe oben) */
      let bz = 0;
      try {
        const spl = new Map(db.prepare('SELECT name_key, bz_id, name FROM wm_bz_spieler WHERE bz_id IS NOT NULL').all().map((z) => [z.name_key, z]));
        const schon = new Set(db.prepare("SELECT name_key FROM wm_bild WHERE bild IS NOT NULL AND (lizenz IS NULL OR lizenz != 'Bzzoiro') ").all().map((z) => z.name_key));
        const altBz = new Map(db.prepare("SELECT name_key, datei FROM wm_bild WHERE bild IS NOT NULL AND lizenz = 'Bzzoiro'").all().map((z) => [z.name_key, z.datei]));
        for (const n of namen()) {
          const k = W.namensSchluessel(n);
          if (!k || schon.has(k)) continue;
          const sp = W.spielerFinden(spl, n);
          if (!sp) continue;
          const datei = 'bz-' + sp.bz_id;
          if (altBz.get(k) === datei) { db.prepare('UPDATE wm_bild SET updated_at = ? WHERE name_key = ?').run(t, k); bz++; continue; }
          try {
            const b = await hol(BZ_BILD + encodeURIComponent(sp.bz_id) + '/', 'bild');
            if (b.fehlt || !/^image\/(jpeg|png|webp)$/.test(b.mime) || b.daten.length > 400e3 || b.daten.length < 500) continue;
            db.prepare('INSERT INTO wm_bild (name_key, qid, datei, urheber, lizenz, lizenz_url, mime, bild, updated_at) VALUES (?, NULL, ?, ?, ?, NULL, ?, ?, ?) ' +
              'ON CONFLICT (name_key) DO UPDATE SET qid = NULL, datei = excluded.datei, urheber = excluded.urheber, lizenz = excluded.lizenz, lizenz_url = NULL, mime = excluded.mime, bild = excluded.bild, updated_at = excluded.updated_at')
              .run(k, datei, 'Bzzoiro Sports Data', 'Bzzoiro', b.mime, b.daten, t);
            bz++;
          } catch (e) { /* einzelnes Bild egal */ }
          await pause(300);
        }
      } catch (e) { /* Tabelle fehlt o. ae.: nur Wikimedia */ }
      ok += bz;
      /* Merken, dass der Abgleich lief */
      /* Gab es Ladefehler (meist Drosselung), den Vollabgleich in einer Stunde wiederholen statt in einer Woche. */
      const tVoll = voll && stufe.ladefehler > 0 ? new Date(jetzt() - ALLE_MS + 3600e3).toISOString() : t;
      for (const k of voll ? ['_voll', '_bz'] : ['_bz']) db.prepare('INSERT INTO wm_bild (name_key, updated_at) VALUES (?, ?) ON CONFLICT (name_key) DO UPDATE SET updated_at = excluded.updated_at').run(k, k === '_voll' ? tVoll : t);
      zustand.treffer = ok; zustand.letzter = t; zustand.fehler = null;
      console.log('[wm-bilder] ' + ok + ' Fotos von ' + namen().length + ' Spielern (' + (ok - bz) + ' Wikimedia Commons, ' + bz + ' Bzzoiro)' + (voll ? ' – Wikimedia: ' + JSON.stringify(stufe) : ''));
    } catch (e) {
      zustand.fehler = String(e && e.message || e).slice(0, 120);
      console.log('[wm-bilder] Abgleich fehlgeschlagen: ' + zustand.fehler);
    } finally { zustand.laeuft = false; }
    return zustand;
  }

  function starten() {
    const lauf = () => { const f = faellig(); if (f) abgleich(f); };
    setTimeout(lauf, 60e3).unref?.();
    setInterval(lauf, 3600e3).unref?.(); /* stuendlich pruefen; was faellig ist, entscheidet faellig() */
  }

  /* name_key -> { urheber, lizenz, lizenzUrl, datei } fuer alle mit Bild */
  function liste() {
    const aus = new Map();
    for (const z of db.prepare('SELECT name_key, datei, urheber, lizenz, lizenz_url, updated_at FROM wm_bild WHERE bild IS NOT NULL').all()) {
      aus.set(z.name_key, { k: z.name_key, datei: z.datei, urheber: z.urheber, lizenz: z.lizenz, lizenzUrl: z.lizenz_url, v: Date.parse(z.updated_at) || 0 });
    }
    return aus;
  }
  function bild(k) {
    return db.prepare('SELECT mime, bild FROM wm_bild WHERE name_key = ? AND bild IS NOT NULL').get(String(k)) || null;
  }
  return { abgleich, starten, liste, bild, zustand: () => zustand };
}
