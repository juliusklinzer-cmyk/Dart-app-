/*
 * Darts-WM mit Tippspiel (Reiter "WM", Julius 13.12.2026).
 *
 * Die festen Daten (Auslosung, Spielplan Runde 1, Format, Fristen) stehen in
 * js/wm-daten.js - einem Browser-Skript, das hier wie js/liga-daten.js mit
 * einem leeren window geladen wird. Alles, was sich im Turnier aendert
 * (Ergebnisse, Ansetzungen ab Runde 2, Live-Stand, Quoten), liegt in der
 * Tabelle wm_spiel und kommt von Hand (Team-Admins in der App) oder spaeter
 * aus einer Datenquelle (siehe quelleAbgleich unten).
 *
 * Punkte und Rangliste werden bei jedem Abruf neu gerechnet - nichts wird
 * gespeichert, also kann auch nichts doppelt zaehlen, und eine Korrektur
 * eines Ergebnisses wirkt sofort ueberall.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const RUNDEN = ['R1', 'R2', 'R3', 'R4', 'VF', 'HF', 'F'];
const PRAEFIX = { R1: 'r1', R2: 'r2', R3: 'r3', R4: 'r4', VF: 'vf', HF: 'hf', F: 'f' };
export const BONUS_ARTEN = ['hf1', 'hf2', 'hf3', 'hf4', 'wm'];

export function ladeWmDaten(appDir) {
  const datei = path.join(appDir || APP_DIR, 'js', 'wm-daten.js');
  const fenster = {};
  vm.runInNewContext(fs.readFileSync(datei, 'utf8'), { window: fenster, globalThis: fenster }, { filename: datei });
  return fenster.WM_DATEN || null;
}

/* Beginn einer Session als Zeitstempel (ms). Die WM liegt ganz in der
   Winterzeit, deshalb fest +01:00. */
export function sessionBeginn(daten, tag, s) {
  if (!tag || !s) return null;
  const extra = daten.sessionZeiten && daten.sessionZeiten[tag];
  const zeit = (extra && extra[s]) || daten.sessions[s];
  if (!zeit) return null;
  const t = Date.parse(tag + 'T' + zeit + ':00+01:00');
  return Number.isFinite(t) ? t : null;
}

/* Frueheste Session eines Tages (ms) oder null. */
export function tagBeginn(daten, tag) {
  let frueh = null;
  ['N', 'A'].forEach((s) => { const b = sessionBeginn(daten, tag, s); if (b != null && (frueh == null || b < frueh)) frueh = b; });
  return frueh;
}

function rundeVonId(id) {
  const p = String(id).split('-')[0];
  return RUNDEN.find((r) => PRAEFIX[r] === p) || null;
}

/* Gueltiges Ergebnis einer Runde: genau einer hat die Gewinnsaetze. */
export function ergebnisGueltig(daten, runde, a, b) {
  const n = daten.runden[runde] && daten.runden[runde].saetze;
  if (!n || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return false;
  return (a === n && b < n) || (b === n && a < n);
}

/* Reihenfolge eines Spieltags aus dem echten Plan (Julius 23.12.: die
   geschaetzte Reihenfolge in wm-daten.js war falsch, zwei Abendspiele
   sperrten mittags und deckten alle Tipps auf). Hat Bzzoiro fuer jedes Spiel
   des Tages eine eigene Anwurfzeit an diesem Tag, bestimmt sie Session und
   Platz; die Schaetzung in `termine` gilt nur noch, solange der Plan fehlt
   oder ein Platzhalter ist (alle Spiele mit derselben Zeit). Von Hand
   gesetzte Termine in der Datenbank bleiben unberuehrt.
   26.12.: In Runde 3 lagen Spiele laut Plan auch an anderen Tagen als
   geschaetzt. Darum wird ueber alle Tage geordnet, zwischen denen der Plan
   Spiele tauscht; Spiele ohne feste Spieler (noch kein Plan) behalten ihren Platz. */
function ordneNachBzzoiro(daten, alle, zeilen) {
  const kand = alle.filter((m) => m.runde !== 'R1' && m.tag && m.s);
  const bzTag = (m) => (Number.isFinite(m.bzBeginn) ? new Date(m.bzBeginn + 3600e3).toISOString().slice(0, 10) : null);
  /* Tage, zwischen denen der echte Plan Spiele tauscht, gehoeren zusammen
     (26.12.: Runde 3 lag laut Bzzoiro an anderen Tagen als geschaetzt). */
  const eltern = new Map();
  const wurzel = (t) => { if (!eltern.has(t)) eltern.set(t, t); let w = t; while (eltern.get(w) !== w) w = eltern.get(w); eltern.set(t, w); return w; };
  kand.forEach((m) => { const w = wurzel(m.tag), t = bzTag(m); if (t && t !== m.tag) eltern.set(wurzel(t), w); });
  const gruppen = new Map();
  kand.forEach((m) => { const w = wurzel(m.tag); if (!gruppen.has(w)) gruppen.set(w, []); gruppen.get(w).push(m); });
  /* Platzhalter-Uhrzeit einer Runde: Bzzoiro setzt Spiele ohne Termin alle auf
     dieselbe Uhrzeit (Achtelfinale: 21:30). Steht sie bei zwei Spielen eines
     Tages, ist sie auch bei einem einzelnen Spiel eines anderen Tages keine echte Zeit. */
  const uhr = (m) => m.runde + '|' + new Date(m.bzBeginn).toISOString().slice(11, 16);
  const proZeit = new Map();
  kand.forEach((m) => { if (Number.isFinite(m.bzBeginn)) proZeit.set(m.runde + '|' + m.bzBeginn, (proZeit.get(m.runde + '|' + m.bzBeginn) || 0) + 1); });
  const platzhalter = new Set();
  kand.forEach((m) => { if (Number.isFinite(m.bzBeginn) && proZeit.get(m.runde + '|' + m.bzBeginn) > 1) platzhalter.add(uhr(m)); });
  gruppen.forEach((liste) => {
    if (liste.some((m) => { const z = zeilen.get(m.id); return !!(z && (z.tag || z.session || z.nr != null || z.zeit)); })) return;
    const tage = Array.from(new Set(liste.map((m) => m.tag)));
    /* 27.12.: Ein einzelnes Spiel ohne brauchbare Zeit darf die Ordnung der
       anderen nicht kippen. Sobald die Sieger der Runde 3 feststanden, hatten
       die Achtelfinals Spieler, aber noch keine Zeit; daraufhin fiel die ganze
       Runde 3 auf die geschaetzten Tage zurueck (Humphries stand am falschen
       Abend). Jetzt gilt je Spiel: hat es eine eigene Zeit an einem Tag der
       Gruppe, bestimmt sie Tag, Session und Platz; alle anderen (keine Zeit,
       Platzhalter mit gleicher Zeit, Tag ausserhalb) behalten ihren Platz. */
    const anzahl = new Map();
    liste.forEach((m) => { if (Number.isFinite(m.bzBeginn)) anzahl.set(m.bzBeginn, (anzahl.get(m.bzBeginn) || 0) + 1); });
    const mit = liste.filter((m) => Number.isFinite(m.bzBeginn) && anzahl.get(m.bzBeginn) === 1 && !platzhalter.has(uhr(m)) && tage.includes(bzTag(m)));
    const ohne = liste.filter((m) => !mit.includes(m));
    if (!mit.length) return;
    const neu = [];
    for (const tag of tage) {
      const plan = liste.filter((m) => m.tag === tag);
      const hatN = plan.some((m) => m.s === 'N'), hatA = plan.some((m) => m.s === 'A');
      const sA = sessionBeginn(daten, tag, 'A');
      const amTag = mit.filter((m) => bzTag(m) === tag).sort((x, y) => x.bzBeginn - y.bzBeginn)
        .map((m) => ({ m, tag, s: hatA && (!hatN || (sA != null && m.bzBeginn >= sA - 90 * 60e3)) ? 'A' : 'N', fest: true }));
      for (const s of ['N', 'A']) {
        const bleibt = plan.filter((m) => m.s === s && ohne.includes(m)).sort((x, y) => x.nr - y.nr);
        const frei = plan.filter((m) => m.s === s && !ohne.includes(m)).map((m) => m.nr).sort((x, y) => x - y);
        const hier = amTag.filter((x) => x.s === s);
        if (hier.length === frei.length) hier.forEach((x, i) => { x.nr = frei[i]; });
        else {
          /* Die Session ist laut Plan anders voll als geschaetzt: die echte Zeit
             gilt, Spiele ohne Zeit ruecken dahinter. */
          hier.forEach((x, i) => { x.nr = i + 1; });
          bleibt.forEach((m, i) => { neu.push({ m, tag, s, nr: hier.length + i + 1, fest: false }); });
        }
      }
      neu.push(...amTag);
    }
    neu.forEach((x) => { x.m.tag = x.tag; x.m.planTag = x.tag; x.m.s = x.s; x.m.planS = x.s; x.m.nr = x.nr; if (x.fest) x.m.bzFest = true; });
  });
}

/* Alle Spiele: Runde 1 aus den festen Daten, danach der Turnierbaum.
   zeilen = wm_spiel-Zeilen (Map spiel_id -> Zeile). */
export function baueSpiele(daten, zeilen) {
  const alle = [];
  const nachId = new Map();
  function mische(m) {
    const z = zeilen.get(m.id);
    if (z) {
      if (z.tag) m.tag = z.tag;
      if (z.session) m.s = z.session;
      if (z.nr != null) m.nr = z.nr;
      if (z.a_name) m.a = z.a_name;
      if (z.b_name) m.b = z.b_name;
      if (z.saetze_a != null && z.saetze_b != null) {
        m.erg = { a: z.saetze_a, b: z.saetze_b, avgA: z.avg_a, avgB: z.avg_b };
        if (z.verlauf) { try { m.erg.saetze = JSON.parse(z.verlauf); } catch (e) { /* egal */ } }
        if (z.statistik) { try { m.erg.statistik = JSON.parse(z.statistik); } catch (e) { /* egal */ } }
      } else if (z.saetze_a === null && z.saetze_b === null && z.quelle === 'hand-geloescht') {
        delete m.erg;
      }
      m.live = !!z.live;
      if (m.live) m.liveLegs = [z.legs_a, z.legs_b];
      if (z.quote_a && z.quote_b) { m.quoten = [z.quote_a, z.quote_b]; if (z.quote_stand) m.quoteStand = z.quote_stand; }
      if (z.zeit) m.zeit = z.zeit;
      if (z.ausfall) m.ausfall = true;
      if (z.begonnen_at) m.begonnen = Date.parse(z.begonnen_at);
      if (Number.isFinite(z.bz_beginn)) m.bzBeginn = z.bz_beginn;
      if (z.zu_at) { const zu = Date.parse(z.zu_at); if (Number.isFinite(zu)) m.zuAt = zu; }
    }
    /* Ein Ergebnis zaehlt erst als Endstand, wenn es gueltig ist und das
       Spiel nicht mehr laeuft. */
    m.fertig = !!(m.erg && !m.live && !m.ausfall && ergebnisGueltig(daten, m.runde, m.erg.a, m.erg.b));
    m.sieger = m.fertig ? (m.erg.a > m.erg.b ? m.a : m.b) : null;
    alle.push(m);
    nachId.set(m.id, m);
  }
  daten.r1.forEach(function (x) {
    const m = { id: x.id, runde: 'R1', q: x.q, a: x.a, b: x.b, sa: x.sa || null, sb: null, tag: x.tag, s: x.s, nr: x.nr, planTag: x.tag, planS: x.s };
    if (x.erg) m.erg = Object.assign({}, x.erg);
    mische(m);
  });
  /* Setzplaetze fuer spaetere Runden nachschlagen */
  const setz = new Map();
  daten.r1.forEach((x) => { if (x.sa) setz.set(x.a, x.sa); });
  let vorher = daten.r1.map((x) => x.id);
  for (let r = 1; r < RUNDEN.length; r++) {
    const runde = RUNDEN[r];
    const jetzt = [];
    for (let j = 0; j < vorher.length / 2; j++) {
      const v1 = nachId.get(vorher[2 * j]), v2 = nachId.get(vorher[2 * j + 1]);
      const id = PRAEFIX[runde] + '-' + String(j + 1).padStart(2, '0');
      const m = {
        id, runde, q: v1.q === v2.q ? v1.q : null,
        a: v1.sieger, b: v2.sieger,
        vonA: v1.sieger ? null : [v1.a, v1.b].filter(Boolean), vonB: v2.sieger ? null : [v2.a, v2.b].filter(Boolean),
        vonIds: [v1.id, v2.id], tag: null, s: null, nr: null
      };
      /* Fester Termin aus js/wm-daten.js (termine); die Datenbank geht vor. */
      /* Wer auf dieser Seite landen kann, solange der Zubringer offen ist
         (Julius 19.12.: tippen bis ins Finale, „tbd“ mit allen Moeglichen). */
      const kann = (v) => (v.sieger ? [v.sieger] : (v.kannA || [v.a]).concat(v.kannB || [v.b]).filter(Boolean));
      m.kannA = kann(v1); m.kannB = kann(v2);
      const termin = daten.termine && daten.termine[id];
      if (termin) { m.tag = termin.tag; m.s = termin.s; m.nr = termin.nr; m.planTag = termin.tag; m.planS = termin.s; if (termin.zeit) m.zeit = termin.zeit; }
      mische(m);
      m.sa = m.a ? setz.get(m.a) || null : null;
      m.sb = m.b ? setz.get(m.b) || null : null;
      jetzt.push(id);
    }
    vorher = jetzt;
  }
  ordneNachBzzoiro(daten, alle, zeilen);
  /* Setzplatz auch fuer b in Runde 1 (ungesetzt) */
  /* Tipp-Schluss = Anwurf des einzelnen Spiels (Julius 14.12., ersetzt
     „Beginn der Session“): offizielle Zeit der PDC, sonst Schaetzung
     Session-Beginn + 1 Std. je Spiel davor. Laeuft ein Spiel frueher
     (Live-Stand), sperrt es ab dann. Wird ein Spiel von Hand auf spaeter
     verlegt, bleibt die Sperre beim urspruenglichen Termin. */
  alle.forEach((m) => {
    const sess = sessionBeginn(daten, m.tag, m.s);
    const planSess = m.planTag ? sessionBeginn(daten, m.planTag, m.planS) : null;
    m.sessionStart = planSess != null && sess != null && planSess < sess ? planSess : sess;
    let anwurf = null;
    if (sess != null) {
      anwurf = sess + Math.max(0, (m.nr || 1) - 1) * 3600e3;
      if (m.zeit && /^\d{1,2}:\d{2}$/.test(m.zeit)) {
        const z = Date.parse(m.tag + 'T' + m.zeit.padStart(5, '0') + ':00+01:00');
        /* nur plausible offizielle Zeiten (am Session-Tag, nicht vor der Session) */
        if (Number.isFinite(z) && z >= sess && z < sess + 12 * 3600e3) anwurf = z;
      } else if (m.bzBeginn != null && m.bzBeginn >= sess - 60 * 60e3 && m.bzBeginn < sess + 12 * 3600e3) {
        /* ohne offizielle Zeit: Bzzoiro-Plan, wenn er frueher liegt als die Schaetzung */
        /* nach dem echten Plan geordnet: dessen Zeit gilt (Runde 3 liegt 90 Min. auseinander) */
        anwurf = m.bzFest ? m.bzBeginn : Math.min(anwurf, m.bzBeginn);
      }
    }
    if (planSess != null && anwurf != null && planSess < sess) anwurf = Math.min(anwurf, planSess + Math.max(0, (m.nr || 1) - 1) * 3600e3);
    /* Noch ohne Termin (spaetere Runden): tippbar bis zum Tag laut Bzzoiro,
       sonst bis zur ersten Session der Runde. Mit dem echten Termin gilt der. */
    if (anwurf == null && m.runde !== 'R1') {
      /* Tage der Runde, an denen noch nichts angesetzt ist (ein Tag mit Terminen gilt als voll). */
      const tageR = (daten.tage || []).filter((t) => t.runde === m.runde).map((t) => t.tag);
      const frei = tageR.filter((tag) => !alle.some((x) => x.tag === tag));
      const tage = frei.length ? frei : tageR;
      const bzTag = Number.isFinite(m.bzBeginn) ? new Date(m.bzBeginn + 3600e3).toISOString().slice(0, 10) : null;
      let grob = null;
      if (bzTag && tage.includes(bzTag)) { const tb = tagBeginn(daten, bzTag); grob = tb != null ? Math.min(tb, m.bzBeginn) : m.bzBeginn; }
      else tage.forEach((tag) => { const tb = tagBeginn(daten, tag); if (tb != null && (grob == null || tb < grob)) grob = tb; });
      if (grob != null) { anwurf = grob; m.startGrob = true; }
    }
    m.start = anwurf;
    m.anwurfPlan = anwurf; /* angesetzte Zeit, auch wenn das Spiel frueher gesperrt wird (fuer den Waechter) */
    delete m.planTag; delete m.planS; delete m.bzBeginn; delete m.bzFest;
  });
  /* Frueher Start: Beginnt eine Session vor ihrem Plan (vorverlegt), sperrt
     sie ganz ab dem ersten Stand. Ein einzelnes Spiel mit Stand sperrt ab
     seinem Beginn. Nur Staende hoechstens 6 Std. vor dem Plan zaehlen. */
  const frueh = new Map();
  alle.forEach((m) => {
    if (m.begonnen == null || !m.tag || !m.s) return;
    const k = m.tag + m.s;
    if (!frueh.has(k) || m.begonnen < frueh.get(k)) frueh.set(k, m.begonnen);
  });
  alle.forEach((m) => {
    /* Ob ein Spiel zaehlt, haengt am geplanten Session-Termin. */
    m.planStart = m.sessionStart != null ? m.sessionStart : (m.startGrob ? m.start : null);
    const nah = (x, ref) => x != null && ref != null && x < ref && x >= ref - 6 * 3600e3;
    const b = m.tag && m.s ? frueh.get(m.tag + m.s) : null;
    if (nah(b, m.sessionStart)) m.start = Math.min(m.start, b);
    if (nah(m.begonnen, m.start)) m.start = m.begonnen;
    /* Einmal zu bleibt zu: ein spaeter eingetragener Termin oeffnet kein Spiel wieder. */
    if (m.zuAt != null && (m.start == null || m.zuAt < m.start)) m.start = m.zuAt;
    delete m.begonnen;
  });
  return alle;
}

/* Sperre nach Reihenfolge (Julius 28.12.: van Veen – Gurney begann 45 Minuten
   vor der angesetzten Zeit und blieb tippbar). Die Zeiten ab dem zweiten Spiel
   einer Session sind nur Schaetzungen: Ist das Spiel davor in derselben Session
   zu Ende (oder ausgefallen), ist das naechste zu, egal was die Uhr sagt.
   Liefert die Spiele, die jetzt zu sperren sind. */
export function sperreNachReihenfolge(spiele, t) {
  const gruppen = new Map();
  spiele.forEach((m) => {
    if (!m.tag || !m.s || m.start == null || m.ausfall) return; /* Ausgefallene zaehlen nicht zur Kette */
    const k = m.tag + m.s;
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(m);
  });
  const zu = [];
  gruppen.forEach((g) => {
    /* nach der Zeit, nicht nach dem geschaetzten Platz */
    g.sort((x, y) => (x.start - y.start) || ((x.nr || 0) - (y.nr || 0)));
    const i = g.findIndex((m) => !m.fertig);
    if (i < 1) return; /* noch keins fertig oder alle fertig */
    const m = g[i], davor = g[i - 1];
    if (m.live || t >= m.start) return;
    if (m.sessionStart == null || t < m.sessionStart) return;
    /* nur wenn das Spiel davor wirklich dran war (kein vorab eingetragenes Ergebnis)
       und das naechste in Reichweite ist: nie ein Spiel, das erst Stunden spaeter kommt */
    if (t < davor.start || m.start - t > 2 * 3600e3) return;
    zu.push(m);
  });
  return zu;
}

/* Waechter (Julius 28.12.): Dinge, die nicht zusammenpassen, bevor es ein
   Mitspieler merkt. bzStatus = Map spiel_id -> Status laut Bzzoiro.
   Liefert [{ id, art, text }]. */
const BZ_LAEUFT = new Set(['live', 'inprogress', 'in_progress', 'finished', 'ended', 'completed']);
export function pruefeSpielplan(daten, spiele, t, bzStatus) {
  const funde = [];
  const wer = (m) => (m.a || 'offen') + ' – ' + (m.b || 'offen');
  const nrGesehen = new Map();
  spiele.forEach((m) => {
    if (m.fertig || m.ausfall || !zaehlt(daten, m)) return;
    const st = bzStatus && bzStatus.get(m.id);
    if (tippOffen(daten, m, t) && st && BZ_LAEUFT.has(String(st))) {
      funde.push({ id: m.id, art: 'laeuft-offen', text: wer(m) + ' läuft laut Bzzoiro schon (' + st + '), war bei uns aber noch tippbar. Jetzt gesperrt.' });
    }
    if (!m.live && !m.erg && m.start != null && t >= m.start &&
        ((m.sessionStart != null && m.sessionStart - t > 3 * 3600e3) || (m.anwurfPlan != null && m.anwurfPlan - t > 2.5 * 3600e3))) {
      funde.push({ id: m.id, art: 'frueh-zu', text: wer(m) + ' ist gesperrt, obwohl es erst am ' + m.tag + ' um ' + new Date((m.anwurfPlan != null ? m.anwurfPlan : m.sessionStart) + 3600e3).toISOString().slice(11, 16) + ' Uhr angesetzt ist.' });
    }
    if (m.tag && m.s && m.nr != null) {
      const k = m.tag + m.s + m.nr;
      if (nrGesehen.has(k)) funde.push({ id: m.id, art: 'doppelt', text: wer(m) + ' und ' + wer(nrGesehen.get(k)) + ' stehen am ' + m.tag + ' auf demselben Platz.' });
      else nrGesehen.set(k, m);
    }
  });
  return funde;
}

/* Punkte fuer einen Tipp. */
export function tippPunkte(daten, tipp, erg) {
  if (!tipp || !erg) return 0;
  const P = daten.punkte;
  if (tipp.a === erg.a && tipp.b === erg.b) return P.exakt;
  const tSieg = tipp.a > tipp.b ? 'a' : 'b', eSieg = erg.a > erg.b ? 'a' : 'b';
  if (tSieg !== eSieg) return 0;
  return P.sieger;
}

export function zaehlt(daten, m) {
  const plan = m.planStart !== undefined ? m.planStart : m.start;
  return plan != null && plan >= Date.parse(daten.tippStart) && !m.ausfall;
}

export function tippOffen(daten, m, jetzt) {
  /* Auch ohne feststehende Spieler (Julius 19.12.): getippt wird auf die Seite im Turnierbaum. */
  return !!(m.start != null && zaehlt(daten, m) && jetzt < m.start && !m.fertig && !m.live && !m.ausfall);
}

/* Halbfinalisten (Sieger der Viertelfinals) und Weltmeister, soweit bekannt. */
export function bonusStand(spiele) {
  const hf = spiele.filter((m) => m.runde === 'VF' && m.sieger).map((m) => m.sieger);
  const vfFertig = spiele.filter((m) => m.runde === 'VF').every((m) => m.fertig);
  const fin = spiele.find((m) => m.runde === 'F');
  return { halbfinalisten: hf, alleHf: vfFertig, weltmeister: fin && fin.sieger ? fin.sieger : null };
}

/* Rangliste: Punkte, dann exakte Tipps, dann Weltmeister richtig, dann
   richtige Halbfinalisten. Gleichstand = gleicher Platz. */
/* Vorlaeufige Punkte waehrend ein Spiel laeuft (Julius 14.12.): Wer auf den
   aktuell nach Saetzen Fuehrenden getippt hat, bekommt vorlaeufig die
   Sieger-Punkte, alle anderen 0, bei Gleichstand alle 0. Mit dem
   Endergebnis gelten die echten Punkte. */
export function laeuftMitStand(daten, m) {
  return !!(m.live && m.erg && !m.fertig && !m.ausfall && zaehlt(daten, m) && Number.isInteger(m.erg.a) && Number.isInteger(m.erg.b));
}
export function vorlaeufigePunkte(daten, tipp, erg) {
  if (!tipp || !erg || erg.a === erg.b) return 0;
  return (tipp.a > tipp.b) === (erg.a > erg.b) ? daten.punkte.sieger : 0;
}

export function rangliste(daten, spiele, teilnehmer, tippsNachNutzer, bonusNachNutzer) {
  const bs = bonusStand(spiele);
  const P = daten.punkte;
  const gewertet = spiele.filter((m) => m.fertig && zaehlt(daten, m));
  const laufend = spiele.filter((m) => laeuftMitStand(daten, m));
  const zeilen = teilnehmer.map(function (t) {
    const tipps = tippsNachNutzer.get(t.id) || new Map();
    let punkte = 0, exakt = 0, sieger = 0, getippt = 0;
    gewertet.forEach(function (m) {
      const tp = tipps.get(m.id);
      if (!tp) return;
      getippt++;
      const p = tippPunkte(daten, tp, m.erg);
      punkte += p;
      if (p === P.exakt) exakt++;
      if (p > 0) sieger++;
    });
    let livePunkte = 0;
    laufend.forEach(function (m) { const tp = tipps.get(m.id); if (tp) livePunkte += vorlaeufigePunkte(daten, tp, m.erg); });
    punkte += livePunkte;
    const bonus = bonusNachNutzer.get(t.id) || {};
    let bonusPunkte = 0, hfRichtig = 0;
    ['hf1', 'hf2', 'hf3', 'hf4'].forEach(function (k) {
      if (bonus[k] && bs.halbfinalisten.indexOf(bonus[k]) >= 0) { bonusPunkte += P.halbfinalist; hfRichtig++; }
    });
    const wmRichtig = !!(bonus.wm && bs.weltmeister && bonus.wm === bs.weltmeister);
    if (wmRichtig) bonusPunkte += P.weltmeister;
    return { id: t.id, name: t.name, avatar: t.avatar || null, hue: t.hue, bezahlt: true,
      punkte: punkte + bonusPunkte, spielPunkte: punkte, livePunkte, bonusPunkte, exakt, sieger, getippt, hfRichtig, wmRichtig };
  });
  zeilen.sort(function (x, y) {
    return y.punkte - x.punkte || y.exakt - x.exakt || (y.wmRichtig - x.wmRichtig) || y.hfRichtig - x.hfRichtig || x.name.localeCompare(y.name, 'de');
  });
  let platz = 0;
  zeilen.forEach(function (z, i) {
    const v = zeilen[i - 1];
    if (!v || v.punkte !== z.punkte || v.exakt !== z.exakt || v.wmRichtig !== z.wmRichtig || v.hfRichtig !== z.hfRichtig) platz = i + 1;
    z.platz = platz;
  });
  return zeilen;
}

/* Topf: Jeder, der mittippt, zaehlt als bezahlt (Julius 13.12.), also
   Mitspieler x Einsatz. Platz 2 bekommt den Einsatz zurueck, Platz 1
   den Rest. Gleichstand nach allen Kriterien (Punkte, exakte Tipps,
   Weltmeister, Halbfinalisten): Mehrere Erste teilen den ganzen Topf, dann
   gibt es keinen Zweiten; mehrere Zweite teilen den Einsatz-Rueckfluss
   (auf 50 Cent abgerundet, der Rest bleibt in der Kasse). */
export function topf(daten, zeilen) {
  const bezahlt = zeilen.filter((z) => z.bezahlt);
  const summe = bezahlt.length * daten.einsatz;
  const res = { summe, bezahlt: bezahlt.length, teilnehmer: zeilen.length, platz1: 0, platz2: 0 };
  if (bezahlt.length < 2) { res.platz1 = summe; return res; }
  res.platz2 = daten.einsatz;
  res.platz1 = summe - daten.einsatz;
  return res;
}

export function teilen(betrag, anzahl) {
  if (anzahl <= 1) return betrag;
  return Math.floor((betrag / anzahl) * 2) / 2;
}

/* Wer bekaeme wie viel, wenn jetzt Schluss waere (nur Bezahlte). Teilen sich
   mehrere Platz 1, bekommen sie zusammen den ganzen Topf. */
export function auszahlung(daten, zeilen) {
  const t = topf(daten, zeilen);
  const bez = zeilen.filter((z) => z.bezahlt);
  const aus = new Map();
  if (!bez.length || !t.summe) return aus;
  const erstePl = bez[0].platz;
  const erste = bez.filter((z) => z.platz === erstePl);
  if (erste.length > 1 || bez.length < 2) {
    erste.forEach((z) => aus.set(z.id, teilen(t.summe, erste.length)));
    return aus;
  }
  aus.set(erste[0].id, t.platz1);
  const rest = bez.filter((z) => z.platz !== erstePl);
  const zweitePl = rest[0].platz;
  const zweite = rest.filter((z) => z.platz === zweitePl);
  zweite.forEach((z) => aus.set(z.id, teilen(t.platz2, zweite.length)));
  return aus;
}

/* Statistik eines Spiels (wie im Match Centre von pdc.tv): je Spieler
   avg, f9 (First 9), s180, s140, s100, coVers, coTreffer, coHoch. Alles
   Unbekannte faellt weg; nur Zahlen in vernuenftigen Grenzen. */
const STAT_FELDER = { avg: [0, 180], f9: [0, 180], s180: [0, 99], s140: [0, 199], s100: [0, 299], coVers: [0, 299], coTreffer: [0, 99], coHoch: [2, 170] };
export function statistikSaeubern(roh) {
  if (!roh || typeof roh !== 'object') return null;
  const aus = {};
  for (const seite of ['a', 'b']) {
    const q = roh[seite];
    if (!q || typeof q !== 'object') continue;
    const z = {};
    for (const [k, [min, max]] of Object.entries(STAT_FELDER)) {
      if (q[k] === undefined || q[k] === null || q[k] === '') continue;
      const n = Number(String(q[k]).replace(',', '.'));
      if (Number.isFinite(n) && n >= min && n <= max) z[k] = Math.round(n * 100) / 100;
    }
    if (Object.keys(z).length) aus[seite] = z;
  }
  return Object.keys(aus).length ? aus : null;
}
/* Steht in der Zeile aus wm_spiel schon der offizielle Endstand der PDC? */
export function offiziellFertig(z) { return !!z && z.quelle === 'pdc' && z.saetze_a != null && !z.live; }
/* Buchstaben, die NFD nicht in Grundbuchstabe + Zeichen zerlegt. Ohne sie
   wurde aus "Białecki" "biaecki", und das Spiel am 16.12. fand niemand. */
const OHNE_ZERLEGUNG = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th', ı: 'i' };
/* Spiel zu zwei Namen finden (Reihenfolge egal); dreht die Seiten, wenn noetig. */
export function namensSchluessel(n) {
  return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[łøđðßæœþı]/g, (c) => OHNE_ZERLEGUNG[c]).replace(/[^a-z]/g, '');
}
/* Eintrag zu einem Spielernamen in einer Map name_key -> x finden: erst
   exakt, sonst eindeutig ueber Nachname + gleichen Anfangsbuchstaben des
   Vornamens ("Fred" / "Frederick Krueger"). */
export function spielerFinden(map, name) {
  const k = namensSchluessel(name);
  if (!k) return null;
  if (map.has(k)) return map.get(k);
  const t = String(name).trim().split(/\s+/);
  const nn = namensSchluessel(t[t.length - 1]), v = namensSchluessel(t[0]).slice(0, 1);
  let treffer = null, n = 0;
  for (const [key, x] of map) {
    if (!x || !x.name) continue;
    const u = String(x.name).trim().split(/\s+/);
    if (namensSchluessel(u[u.length - 1]) === nn && namensSchluessel(u[0]).slice(0, 1) === v) { treffer = x; n++; }
  }
  return n === 1 ? treffer : null;
}
/* Wie spielZuNamen, aber tolerant fuer andere Schreibweisen der Vornamen
   ("Fred" / "Frederick", "Van" / "van"): erst exakt, dann ueber beide
   Nachnamen (letztes Wort), nur wenn genau ein Spiel passt. */
function nachnameSchluessel(n) {
  const t = String(n || '').trim().split(/\s+/);
  return namensSchluessel(t[t.length - 1]);
}
export function spielZuNamenTolerant(spiele, a, b) {
  const genau = spielZuNamen(spiele, a, b);
  if (genau) return genau;
  const na = nachnameSchluessel(a), nb = nachnameSchluessel(b);
  if (!na || !nb) return null;
  const treffer = [];
  for (const m of spiele) {
    if (!m.a || !m.b) continue;
    const ma = nachnameSchluessel(m.a), mb = nachnameSchluessel(m.b);
    if (ma === na && mb === nb) treffer.push({ spiel: m, gedreht: false });
    else if (ma === nb && mb === na) treffer.push({ spiel: m, gedreht: true });
  }
  return treffer.length === 1 ? treffer[0] : null;
}
export function spielZuNamen(spiele, a, b) {
  const ka = namensSchluessel(a), kb = namensSchluessel(b);
  if (!ka || !kb) return null;
  for (const m of spiele) {
    if (!m.a || !m.b) continue;
    const ma = namensSchluessel(m.a), mb = namensSchluessel(m.b);
    if (ma === ka && mb === kb) return { spiel: m, gedreht: false };
    if (ma === kb && mb === ka) return { spiel: m, gedreht: true };
  }
  return null;
}
