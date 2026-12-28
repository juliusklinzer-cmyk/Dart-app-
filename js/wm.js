/*
 * Reiter "WM": Darts-WM 2026/27 mit Tippspiel (Entwurf "WM", 13.12.2026).
 *
 * Eigener Bereich wie die Liga: oben nur die WM-Reiter (Spielplan,
 * Tippspiel, Rangliste, Regeln), an Stelle des Logos ein Zurueck-Pfeil in
 * die App (am Handy nicht - dort steht unten die normale Leiste).
 *
 * Daten: GET /api/wm (server/lib/wm-api.mjs). Ohne Server (Doppelklick,
 * Einzeldatei) zeigt der Reiter nur Runde 1 aus js/wm-daten.js, ohne Tipps.
 * Gesperrt und gerechnet wird immer auf dem Server; hier nur angezeigt.
 *
 * Sichtbar im Menue von WM_DATEN.menueAb bis menueBis (zwei Wochen nach
 * dem Finale), danach nur noch als Rueckblick in der Statistik.
 */
(function () {
  'use strict';
  var D = window.WM_DATEN;
  if (!D) return;

  var K_STAND = 'okki-wm-stand';
  var K_INTRO = 'okki-wm-intro';
  var K_ERKL = 'okki-wm-erklaert';
  /* Einmalige Entschuldigung zum falschen Spielplan vom 23.12. (Julius 23.12.); nach dem 27.12. kommt sie nicht mehr. */
  var K_SORRY = 'okki-wm-sorry-2312', SORRY_BIS = Date.parse('2026-12-28T00:00:00+01:00');
  var K_TON = 'okki-wm-ton';
  var K_HOME = 'okki-wm-home-weg';
  var K_PLATZ = 'okki-wm-platz';
  var K_FERTIG = 'okki-wm-fertig';
  var TAKT = 60000;
  /* Offizielles WM-Logo (Julius 13.12.): nur in der Eingangs-Animation. */
  var LOGO = 'icons/wm-logo.webp';

  var api = { tonAn: function () { return true; }, render: function () {}, zu: function () {} };
  var W = {
    tab: 'plan', tag: null, detail: null, stand: null, quelle: null, laedt: false, fehler: '',
    versatz: 0, geladenAm: 0, bonusWahl: null, einladung: null, meldung: '', erkl: 0, einst: false,
    aktiv: false, timer: null, zuletztFertig: null, neuFertig: {}, platzVorher: null,
    entwurf: {}, tippStatus: {}, speichert: false, sperrUhr: null, mehr: {}, mehrLaedt: {}, tzAuf: null, bonusEntwurf: {}, bonusStatus: {}
  };
  window.addEventListener('beforeunload', function (ev) {
    if (Object.keys(W.entwurf).length || Object.keys(W.bonusEntwurf).length) { ev.preventDefault(); ev.returnValue = ''; }
  });
  document.addEventListener('change', function (ev) {
    if (ev.target && ev.target.id === 'wm-nk') { W.nkSpiel = ev.target.value || null; zeichnen(); }
  });
  /* Tipp-Auswahl schliesst bei Tipp daneben und mit Escape. */
  document.addEventListener('click', function (ev) {
    if (!W.tzAuf) return;
    var t = ev.target;
    if (t && t.closest && (t.closest('.wm-tz-pop') || t.closest('.wm-tz-wahl'))) return;
    W.tzAuf = null; zeichnen();
  }, true);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && W.tzAuf) { W.tzAuf = null; zeichnen(); } else if (ev.key === 'Escape' && W.erkl) { W.erkl = 0; schreib(K_ERKL, '1'); zeichnen(); } });

  function lies(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function schreib(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* voll/privat */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function $(id) { return document.getElementById(id); }
  function jetzt() { return Date.now() + W.versatz; }
  function heuteIso(t) {
    var d = new Date(t == null ? jetzt() : t);
    try { return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }); } catch (e) { return d.toISOString().slice(0, 10); }
  }
  var WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  var WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  function tagDatum(iso) { return new Date(iso + 'T12:00:00'); }
  function kurzDatum(iso) { var p = iso.split('-'); return Number(p[2]) + '.' + Number(p[1]) + '.'; }
  function wochentag(iso, lang) { return (lang ? WT_LANG : WT)[tagDatum(iso).getDay()]; }
  function sessionZeit(tag, s) {
    var x = D.sessionZeiten && D.sessionZeiten[tag];
    return (x && x[s]) || D.sessions[s] || '';
  }
  /* "20.12., 13:45 Uhr" aus einem ISO-Zeitpunkt mit +01:00 */
  function zeitText(iso) { var t = iso.slice(0, 10), h = iso.slice(11, 16); return kurzDatum(t) + ', ' + h + ' Uhr'; }
  /* Beginn eines Spiels: Session-Beginn plus eine Stunde je Spiel davor. */
  function relTag(iso) {
    var h = heuteIso(), mo = heuteIso(jetzt() + 86400e3);
    return iso === h ? 'Heute, ' : iso === mo ? 'Morgen, ' : '';
  }
  function dauerText(ms) {
    var min = Math.max(1, Math.round(ms / 60000));
    if (min < 60) return min + ' Min.';
    var h = Math.floor(min / 60);
    if (h < 48) return h + ' Std.' + (h < 6 && min % 60 ? ' ' + (min % 60) + ' Min.' : '');
    return Math.round(h / 24) + ' Tagen';
  }
  /* Kopf einer Session in der Tippabgabe: wann Tipp-Schluss ist und ob schon zu. */
  function uhrVon(ms) { return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)); }
  function schlussText(m) { return m.start != null ? uhrVon(m.start) : spielZeit(m); }
  function sessionKopf(m) {
    var t = jetzt();
    if (!m.tag) {
      var zuO = m.start != null && t >= m.start;
      return '<div class="wm-tzkopf' + (zuO ? ' zu' : '') + '"><span>' + esc(rundeName(m.runde)) + ' · Termin folgt</span><span class="wm-tzschluss">' + (zuO ? 'gesperrt' : m.start != null ? 'Tipp-Schluss spätestens ' + esc(tagUhr(m.start)) : '') + '</span></div>';
    }
    var txt = relTag(m.tag) + wochentag(m.tag) + ' ' + kurzDatum(m.tag) + ' · ' + (m.s === 'N' ? 'Nachmittag' : 'Abend');
    var zu = m.start != null && t >= m.start;
    var rechts = !m.zaehlt ? 'zählt nicht' : zu ? 'Tipp-Schluss je Spiel beim Anwurf' : 'Tipp-Schluss je Spiel beim Anwurf · erstes in ' + dauerText(m.start - t);
    return '<div class="wm-tzkopf' + (zu ? ' zu' : '') + '"><span>' + esc(txt) + '</span><span class="wm-tzschluss">' + esc(rechts) + '</span></div>';
  }
  function spielZeit(m) {
    if (m.zeit) return m.zeit; /* offizielle Anwurfzeit laut PDC */
    if (m.start != null && typeof Intl !== 'undefined') return uhrVon(m.start); /* Server: Plan/Schaetzung, frueheste */
    var z = sessionZeit(m.tag, m.s);
    if (!z) return '';
    var p = z.split(':'), h = Number(p[0]) + Math.max(0, (m.nr || 1) - 1);
    return (h < 10 ? '0' : '') + h + ':' + p[1];
  }
  function euro(n) { return (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0).replace('.', ',') + ' €'; }
  function nachname(n) { var t = String(n || '').split(' '); return t.length > 1 ? t.slice(1).join(' ') : n; }
  function rundeName(r) { return (D.runden[r] && D.runden[r].name) || r; }
  /* Name einer Seite; steht der Spieler noch nicht fest: die zwei Möglichen, sonst „tbd“ (Julius 19.12.). */
  function seitenName(m, i, kurz) {
    var n = i ? m.b : m.a;
    if (n) return kurz ? nachname(n) : n;
    var k = (i ? m.kannB : m.kannA) || [];
    return k.length === 2 ? k.map(nachname).join(' / ') : 'tbd';
  }
  /* Seiten der Tippabgabe: Spieltage mit Spielen, danach je Runde die Spiele ohne Termin. */
  function tippSeite(m) { return m.tag || 'ohne:' + m.runde; }
  function tippSeiten() {
    var sp = W.stand.spiele, l = D.tage.filter(function (t) { return sp.some(function (m) { return m.tag === t.tag; }); }).map(function (t) { return t.tag; });
    Object.keys(D.runden).forEach(function (r) { if (sp.some(function (m) { return !m.tag && m.runde === r && m.zaehlt; })) l.push('ohne:' + r); });
    /* nach Zeit: eine Runde ohne Termin steht vor den spaeteren Spieltagen */
    var wann = {};
    sp.forEach(function (m) { var k = tippSeite(m), t = m.start != null ? m.start : Date.parse((m.tag || '2099-01-01') + 'T12:00:00+01:00'); if (wann[k] == null || t < wann[k]) wann[k] = t; });
    l.sort(function (x, y) { return (wann[x] || 0) - (wann[y] || 0) || (x.indexOf('ohne:') === 0 ? 1 : 0) - (y.indexOf('ohne:') === 0 ? 1 : 0); });
    return l;
  }
  function tagUhr(ms) { return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) + ' Uhr'; }
  function schlussSatz(m) {
    if (!m.tag || m.startGrob) return 'Tipp-Schluss: spätestens ' + tagUhr(m.start) + ' (Termin folgt, dann zum Anwurf dieses Spiels).';
    return 'Tipp-Schluss: ' + relTag(m.tag) + wochentag(m.tag) + ' ' + kurzDatum(m.tag) + ', ' + esc(schlussText(m)) + ' Uhr (Anwurf dieses Spiels).';
  }
  function saetze(r) { return (D.runden[r] && D.runden[r].saetze) || 3; }

  /* ---------- Zeitfenster ---------- */
  function sichtbar() { var h = heuteIso(Date.now()); return h >= D.menueAb && h <= D.menueBis; }
  function rueckblick() { return heuteIso(Date.now()) > D.menueBis; }

  /* ---------- Daten ---------- */
  function konto() { return window.DartKonto && window.DartKonto.nutzer ? window.DartKonto.nutzer() : null; }

  /* Ohne Server: Runde 1 aus den festen Daten. */
  function offlineStand() {
    var sp = D.r1.map(function (x) {
      var z = sessionZeit(x.tag, x.s);
      var start = Date.parse(x.tag + 'T' + z + ':00+01:00');
      var m = { id: x.id, runde: 'R1', q: x.q, a: x.a, b: x.b, sa: x.sa || null, tag: x.tag, s: x.s, nr: x.nr, start: start, erg: x.erg || null, live: false };
      m.fertig = !!(m.erg && (m.erg.a === 3 || m.erg.b === 3));
      m.sieger = m.fertig ? (m.erg.a > m.erg.b ? m.a : m.b) : null;
      return m;
    });
    return { wm: D, jetzt: Date.now(), spiele: sp, ausgeschieden: [], ich: null, bonus: null, rangliste: [], topf: null, paypal: '' };
  }

  function cacheLaden() {
    if (W.stand) return;
    var roh = lies(K_STAND);
    if (roh) {
      try {
        var s = JSON.parse(roh);
        var k = konto();
        if (s && s.spiele && (!s.ich || !k || s.ich.id === k.id)) { W.stand = s; W.quelle = 'cache'; W.versatz = 0; return; }
      } catch (e) { /* kaputt: neu holen */ }
    }
    W.stand = offlineStand(); W.quelle = 'offline';
  }

  function fertigMerken(s) {
    var jetztFertig = {};
    s.spiele.forEach(function (m) { if (m.fertig) jetztFertig[m.id] = 1; });
    var vorher = W.zuletztFertig;
    if (!vorher) { try { vorher = JSON.parse(lies(K_FERTIG) || 'null'); } catch (e) { vorher = null; } }
    W.neuFertig = {};
    if (vorher) Object.keys(jetztFertig).forEach(function (id) { if (!vorher[id]) W.neuFertig[id] = 1; });
    W.zuletztFertig = jetztFertig;
    schreib(K_FERTIG, JSON.stringify(jetztFertig));
  }

  function laden(still) {
    if (!window.DartKonto || !konto()) { cacheLaden(); if (!still) zeichnen(); return Promise.resolve(); }
    if (W.laedt) return W.laedt;
    W.laedt = window.DartKonto.ruf('GET', '/api/wm').then(function (s) {
      W.laedt = false;
      W.versatz = (s.jetzt || Date.now()) - Date.now(); setTimeout(navLive, 0);
      W.stand = s; W.quelle = 'server'; W.fehler = ''; W.geladenAm = Date.now();
      fertigMerken(s);
      schreib(K_STAND, JSON.stringify(s));
      zeichnen(true);
    }).catch(function (e) {
      W.laedt = false;
      cacheLaden();
      W.fehler = e && e.status ? (e.message || 'Der Server hat abgelehnt.') : 'Keine Verbindung – du siehst den letzten Stand.';
      zeichnen(true);
    });
    return W.laedt;
  }

  function senden(methode, pfad, body, ok) {
    if (!window.DartKonto) return Promise.resolve();
    return window.DartKonto.ruf(methode, pfad, body).then(function (d) {
      if (ok) ok(d);
      return laden(true);
    }).catch(function (e) {
      W.meldung = (e && e.message) || 'Das hat nicht geklappt.';
      laden(true);
    });
  }

  function spiel(id) { return W.stand ? W.stand.spiele.filter(function (m) { return m.id === id; })[0] : null; }
  function offen(m) {
    if (!W.stand || !W.stand.ich || !m.offen) return false;
    return m.start == null || jetzt() < m.start;
  }

  /* ---------- Bausteine ---------- */
  var PFEIL = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';

  function ergebnisse(runde) {
    var n = saetze(runde), a = [], b = [];
    for (var i = 0; i < n; i++) { a.push([n, i]); b.push([i, n]); }
    return { a: a, b: b };
  }

  function tippChips(m, mein, gross) {
    var e = ergebnisse(m.runde);
    function chip(x) {
      var an = mein && mein.a === x[0] && mein.b === x[1];
      return '<button type="button" class="wm-chip' + (an ? ' an' : '') + '" data-action="wm-tipp" data-id="' + m.id + '" data-a="' + x[0] + '" data-b="' + x[1] + '" aria-pressed="' + (an ? 'true' : 'false') + '">' + x[0] + ':' + x[1] + '</button>';
    }
    return '<div class="wm-chips' + (gross ? ' gross' : '') + '">' +
      '<div class="wm-chipreihe"><span class="wm-chipname">' + esc(m.a || (m.kannA || []).length === 2 ? seitenName(m, 0, true) : 'links') + '</span>' + e.a.map(chip).join('') + '</div>' +
      '<div class="wm-chipreihe"><span class="wm-chipname">' + esc(m.b || (m.kannB || []).length === 2 ? seitenName(m, 1, true) : 'rechts') + '</span>' + e.b.map(chip).join('') + '</div>' +
      '</div>';
  }

  /* Kompakte Tipp-Zeile (Julius 13.12.): Spieler links, Auswahl "– : –" in
     der Mitte, Spieler rechts. Nach der Wahl springt der Fokus zum naechsten Spiel. */
  function tippZeile(m) {
    var e = ergebnisse(m.runde), gespeichert = m.meinTipp, kann = offen(m) && W.stand.ich && W.stand.ich.dabei;
    var ent = kann ? W.entwurf[m.id] : undefined;
    var mein = ent !== undefined ? ent : gespeichert;
    var zustand = W.tippStatus[m.id];
    var rechts;
    if (kann) {
      /* Eigene Auswahl statt <select>: klappt direkt unter dem Feld auf
         (iOS zeigt das native Auswahlrad sonst unten am Bildschirm). */
      var auf = W.tzAuf === m.id;
      /* Links untereinander die Siege des linken Spielers (3:0, 3:1, 3:2), rechts die des rechten (0:3, 1:3, 2:3) – Julius 14.12. */
      var nE = e.a.length;
      var pop = auf ? '<span class="wm-tz-pop" role="listbox" aria-label="Ergebnis wählen" style="grid-template-rows:repeat(' + nE + ',auto)' + (mein ? ' auto' : '') + '">' + e.a.concat(e.b).map(function (x) {
        var an = mein && mein.a === x[0] && mein.b === x[1];
        return '<button type="button" role="option" aria-selected="' + !!an + '" class="' + (an ? 'an' : '') + '" data-action="wm-tz-setzen" data-id="' + m.id + '" data-wert="' + x[0] + ':' + x[1] + '">' + x[0] + ' : ' + x[1] + '</button>';
      }).join('') + (mein ? '<button type="button" class="weg" style="grid-row:' + (nE + 1) + '" data-action="wm-tz-setzen" data-id="' + m.id + '" data-wert="">Tipp löschen</button>' : '') + '</span>' : '';
      /* Gespeichert = der Tipp steht schlicht im Feld (Julius 13.12.); markiert wird nur „geändert, nicht gespeichert“ und Fehler. */
      var stText = ent !== undefined ? 'nicht gespeichert' : zustand && zustand.fehler ? esc(zustand.fehler) : '';
      rechts = '<span class="wm-tz-rechts"><button type="button" class="wm-tz-wahl' + (ent !== undefined ? ' entwurf' : '') + (auf ? ' auf' : '') + '" id="wm-tz-' + m.id + '" data-action="wm-tz-auf" data-id="' + m.id + '" aria-haspopup="listbox" aria-expanded="' + auf + '" aria-label="Tipp ' + esc(seitenName(m, 0)) + ' gegen ' + esc(seitenName(m, 1)) + '">' + (mein ? mein.a + ' : ' + mein.b : '– : –') + '</button>' + pop +
        (stText ? '<small class="wm-tz-st' + (ent !== undefined ? ' offen' : ' fehler') + '">' + stText + '</small>' : '') + '</span>';
    } else {
      var p = m.meinePunkte;
      mein = gespeichert;
      rechts = '<span class="wm-tz-fest"><b class="' + (p > 0 ? (p >= D.punkte.exakt ? 'exakt' : 'treffer') : '') + (m.punkteVorl ? ' vorl' : '') + '"' + (m.punkteVorl ? ' title="vorläufig, solange das Spiel läuft"' : '') + '>' + (mein ? mein.a + ':' + mein.b : '–') + (p > 0 ? '<sub>' + p + '</sub>' : '') + '</b>' +
        (m.erg ? '<small>' + (m.live ? 'live ' : 'Ergebnis ') + ergHtml(m, 'mini') + '</small>' : '<small>' + (!m.zaehlt ? 'zählt nicht' : m.start != null && jetzt() >= m.start ? '🔒 gesperrt' + (mein ? '' : ' · kein Tipp') : 'noch nicht tippbar') + '</small>') + '</span>';
    }
    function name(n, sieg, i) { return '<button type="button" class="wm-tz-name' + (sieg ? ' sieg' : '') + '" data-action="wm-detail" data-id="' + m.id + '">' + ava(m, i, 'klein wm-nur-gross') + '<span' + ((i ? m.b : m.a) ? '' : ' class="wm-tbd"') + '>' + esc(n) + '</span></button>'; }
    var q = (m.tag && m.s ? '<span class="wm-tz-uhr">' + (m.zeit ? '' : 'ca. ') + esc(spielZeit(m)) + '</span>' : '') +
      (m.quoten && !begonnen(m) ? '<span class="wm-qk"><i>1</i>' + quote(m.quoten[0]) + pfeil(m, 0) + '</span><span class="wm-qk"><i>2</i>' + quote(m.quoten[1]) + pfeil(m, 1) + '</span>' : '') +
      (m.bz && m.bz.prognose && !begonnen(m) ? '<span class="wm-tz-prog" title="ELO-Prognose">' + m.bz.prognose[0] + ':' + m.bz.prognose[1] + ' %</span>' : '');
    return '<div class="wm-tz' + (mein ? ' getippt' : '') + (kann ? '' : ' fest') + (ent !== undefined ? ' entwurf' : '') + '">' + name(seitenName(m, 0), m.fertig && m.sieger === m.a, 0) + name(seitenName(m, 1), m.fertig && m.sieger === m.b, 1) + rechts +
      (q ? '<div class="wm-tz-q">' + q + '</div>' : '') + '</div>';
  }
  /* Entwurf (noch nicht gespeichert). Gleich dem gespeicherten Tipp = kein Entwurf. */
  function entwurfSetzen(id, wert) {
    var m = spiel(id);
    if (!m) return;
    var t = wert ? wert.split(':').map(Number) : null;
    var neu = t ? { a: t[0], b: t[1] } : null;
    var alt = m.meinTipp || null;
    if ((!neu && !alt) || (neu && alt && neu.a === alt.a && neu.b === alt.b)) delete W.entwurf[id];
    else W.entwurf[id] = neu;
    delete W.tippStatus[id];
    zeichnen();
  }
  function entwuerfe() { return Object.keys(W.entwurf); }
  /* Eine Speicher-Leiste fuer Spiel- und Bonus-Tipps (beide nur per „Speichern“). */
  function speicherLeiste() {
    var n = entwuerfe().length + Object.keys(W.bonusEntwurf).length;
    if (!n && !W.speichert) return '';
    return '<div class="wm-speichern" role="region" aria-label="Tipps speichern"><span><b>' + n + (n === 1 ? ' Tipp' : ' Tipps') + ' nicht gespeichert</b><small>Gespeichert wird nur bis zum Tipp-Schluss.</small></span>' +
      '<button type="button" class="wm-knopf leise" data-action="wm-entwurf-weg"' + (W.speichert ? ' disabled' : '') + '>Verwerfen</button>' +
      '<button type="button" class="wm-knopf" data-action="wm-speichern"' + (W.speichert ? ' disabled' : '') + '>' + (W.speichert ? 'Speichert …' : 'Tipps speichern') + '</button></div>';
  }
  /* Gesperrte Spiele verlieren ihren Entwurf: nach dem Tipp-Schluss wird nichts mehr gespeichert. */
  function entwuerfePruefen() {
    if (!W.stand) return;
    if (Object.keys(W.bonusEntwurf).length && D.bonusSchluss && jetzt() >= Date.parse(D.bonusSchluss)) {
      Object.keys(W.bonusEntwurf).forEach(function (k) { W.bonusStatus[k] = { fehler: 'zu spät – nicht gespeichert' }; });
      W.bonusEntwurf = {};
      W.meldung = 'Bonus-Schluss: nicht gespeicherte Bonus-Tipps sind verfallen.';
    }
    entwuerfe().forEach(function (id) {
      var m = spiel(id);
      if (!m || !offen(m)) {
        delete W.entwurf[id];
        if (m) W.tippStatus[id] = { fehler: 'zu spät – nicht gespeichert' };
        W.meldung = 'Tipp-Schluss: nicht gespeicherte Tipps sind verfallen.';
      }
    });
  }
  /* Alle Entwuerfe speichern. Der Server entscheidet (Serverzeit), was noch geht. */
  function tippsSpeichern() {
    entwuerfePruefen();
    var ids = entwuerfe(), bonusArten = Object.keys(W.bonusEntwurf);
    if ((!ids.length && !bonusArten.length) || W.speichert) { zeichnen(); return; }
    W.speichert = true; zeichnen();
    var fehler = 0;
    var kette = ids.reduce(function (pr, id) {
      return pr.then(function () {
        var t = W.entwurf[id];
        return window.DartKonto.ruf('PUT', '/api/wm/tipp/' + id, t ? { a: t.a, b: t.b } : { a: null }).then(function () {
          var m = spiel(id); if (m) m.meinTipp = t;
          delete W.entwurf[id]; delete W.tippStatus[id];
        }, function (e) {
          fehler++;
          if (e && e.status === 409) { delete W.entwurf[id]; W.tippStatus[id] = { fehler: 'zu spät – nicht gespeichert' }; }
          else W.tippStatus[id] = { fehler: (e && e.status) ? (e.message || 'abgelehnt') : 'kein Netz – noch nicht gespeichert' };
        });
      });
    }, Promise.resolve());
    kette = bonusArten.reduce(function (pr, art) {
      return pr.then(function () {
        var nameB = W.bonusEntwurf[art];
        return window.DartKonto.ruf('PUT', '/api/wm/bonus', { art: art, spieler: nameB }).then(function () {
          var b = W.stand.bonus;
          if (b) { b.mein = b.mein || {}; if (nameB) b.mein[art] = nameB; else delete b.mein[art]; }
          delete W.bonusEntwurf[art]; delete W.bonusStatus[art];
        }, function (e) {
          fehler++;
          if (e && e.status === 409) { delete W.bonusEntwurf[art]; W.bonusStatus[art] = { fehler: 'zu spät – nicht gespeichert' }; }
          else W.bonusStatus[art] = { fehler: (e && e.status) ? (e.message || 'abgelehnt') : 'kein Netz – noch nicht gespeichert' };
        });
      });
    }, kette);
    var gesamt = ids.length + bonusArten.length;
    kette.then(function () {
      W.speichert = false;
      /* Erfolg: keine Meldung, der Tipp steht einfach im Feld (Julius 13.12.). */
      if (fehler) W.meldung = (gesamt - fehler) + ' von ' + gesamt + ' Tipps gespeichert. Die markierten bitte prüfen.';
      if (!fehler && api.tonAn() && window.DartSound && window.DartSound.tipp) window.DartSound.tipp();
      return laden(true);
    });
  }

  function punkteText(p) { return p == null ? '' : (p > 0 ? '+' + p : '0'); }

  /* ---------- Spielerfotos (Wikimedia Commons, freie Lizenz) ---------- */
  var FLAGGE3 = { ENG: '\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F', SCO: '\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC73\uDB40\uDC63\uDB40\uDC74\uDB40\uDC7F',
    WAL: '\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC77\uDB40\uDC6C\uDB40\uDC73\uDB40\uDC7F', WLS: '\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC77\uDB40\uDC6C\uDB40\uDC73\uDB40\uDC7F' };
  var ISO3 = { NED: 'NL', NLD: 'NL', GER: 'DE', DEU: 'DE', BEL: 'BE', AUT: 'AT', POL: 'PL', IRL: 'IE', NIR: 'GB', GBR: 'GB', AUS: 'AU', NZL: 'NZ', USA: 'US', CAN: 'CA', RSA: 'ZA', ZAF: 'ZA', JPN: 'JP', CHN: 'CN', PHI: 'PH', PHL: 'PH',
    SWE: 'SE', DEN: 'DK', DNK: 'DK', NOR: 'NO', FIN: 'FI', LTU: 'LT', LAT: 'LV', LVA: 'LV', EST: 'EE', CZE: 'CZ', SVK: 'SK', HUN: 'HU', CRO: 'HR', HRV: 'HR', POR: 'PT', PRT: 'PT', ESP: 'ES', FRA: 'FR', ITA: 'IT', SUI: 'CH', CHE: 'CH',
    BRA: 'BR', ARG: 'AR', IND: 'IN', HKG: 'HK', SGP: 'SG', MAS: 'MY', MYS: 'MY', THA: 'TH', KOR: 'KR', BAH: 'BH', BHR: 'BH', ISR: 'IL', GIB: 'GI', BUL: 'BG', BGR: 'BG', ROU: 'RO', SRB: 'RS', SLO: 'SI', SVN: 'SI', GRE: 'GR', GRC: 'GR', UKR: 'UA', KEN: 'KE' };
  /* Bzzoiro nutzt eigene Kuerzel fuer die britischen Landesteile (SX = Schottland). */
  var BZ_LAND = { SX: 'SCO', SC: 'SCO', SCT: 'SCO', EN: 'ENG', WA: 'WAL', WL: 'WAL', NI: 'GB', NIR: 'GB', NX: 'GB', XE: 'ENG', XS: 'SCO', XW: 'WAL' };
  var LANDNAME = { SCO: 'Schottland', ENG: 'England', WAL: 'Wales', GB: 'Nordirland', NL: 'Niederlande', DE: 'Deutschland', BE: 'Belgien', AT: 'Österreich', PL: 'Polen', IE: 'Irland', AU: 'Australien', NZ: 'Neuseeland',
    US: 'USA', CA: 'Kanada', ZA: 'Südafrika', JP: 'Japan', CN: 'China', PH: 'Philippinen', SE: 'Schweden', DK: 'Dänemark', NO: 'Norwegen', FI: 'Finnland', LT: 'Litauen', LV: 'Lettland', CZ: 'Tschechien', HU: 'Ungarn',
    HR: 'Kroatien', PT: 'Portugal', ES: 'Spanien', FR: 'Frankreich', IT: 'Italien', CH: 'Schweiz', HK: 'Hongkong', SG: 'Singapur', MY: 'Malaysia', TH: 'Thailand', KR: 'Südkorea', BH: 'Bahrain', IL: 'Israel', GI: 'Gibraltar',
    BG: 'Bulgarien', RO: 'Rumänien', RS: 'Serbien', SI: 'Slowenien', GR: 'Griechenland', UA: 'Ukraine', KE: 'Kenia', IN: 'Indien', BR: 'Brasilien', AR: 'Argentinien', EE: 'Estland', SK: 'Slowakei' };
  function landKurz(c) {
    c = String(c || '').toUpperCase().replace(/^GB-/, '');
    c = BZ_LAND[c] || c;
    if (c.length === 3 && !FLAGGE3[c]) c = ISO3[c] || c;
    return c;
  }
  function landName(c) { var k = landKurz(c); return LANDNAME[k] || k || ''; }
  function flagge(c) {
    c = landKurz(c);
    if (FLAGGE3[c]) return FLAGGE3[c];
    if (c.length === 3) c = ISO3[c] || '';
    if (!/^[A-Z]{2}$/.test(c)) return '';
    return String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65, 0x1F1E6 + c.charCodeAt(1) - 65);
  }
  function initialen(n) {
    var t = String(n || '').trim().split(/\s+/);
    return ((t[0] || '').charAt(0) + (t.length > 1 ? t[t.length - 1].charAt(0) : '')).toUpperCase();
  }
  /* Foto oder (ohne freies Bild) Initialen mit Flagge. i = 0 fuer a, 1 fuer b. */
  function ava(m, i, klasse) {
    var n = i ? m.b : m.a;
    if (!n) return '';
    var f = m.fotos && m.fotos[i], land = m.bz && m.bz.land && m.bz.land[i];
    var fl = flagge(land);
    if (f) return '<span class="wm-ava ' + (klasse || '') + '"><img src="/api/wm/bild/' + f.k + '?v=' + f.v + '" alt="" loading="lazy" decoding="async">' + (fl ? '<i>' + fl + '</i>' : '') + '</span>';
    return '<span class="wm-ava leer ' + (klasse || '') + '" aria-hidden="true"><b>' + esc(initialen(n)) + '</b>' + (fl ? '<i>' + fl + '</i>' : '') + '</span>';
  }
  function fotoNachweis(m) {
    /* Bildnachweis nur, wo die Lizenz ihn verlangt (Wikimedia, CC BY/BY-SA). */
    var f = (m.fotos || []).filter(function (x) { return x && x.lizenz !== 'Bzzoiro'; });
    if (!f.length) return '';
    return '<p class="wm-klein wm-fotonachweis">Fotos: ' + f.map(function (x) {
      return '<a href="https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(String(x.datei).replace(/ /g, '_')) + '" target="_blank" rel="noopener">' + esc(x.urheber) + (x.lizenz ? ', ' + esc(x.lizenz) : '') + '</a> (Wikimedia Commons)';
    }).join(' · ') + '</p>';
  }

  function karte(m) {
    var fertig = m.fertig, live = m.live && m.erg;
    var mitte;
    if (m.ausfall) mitte = '<span class="wm-ausfall">fällt aus</span>';
    else if (fertig) mitte = ergHtml(m, W.neuFertig[m.id] ? 'wm-neu' : '');
    else if (live) mitte = '<span class="wm-live">LIVE</span>' + ergHtml(m) + liveZusatz(m);
    else if (m.tag && m.s) mitte = '<span class="wm-zeit plan">' + esc(spielZeit(m)) + '<small>Uhr</small></span>';
    else mitte = '<span class="wm-zeit plan">–</span>';
    /* Spielplan (Julius 13.12.): je Spieler Foto bzw. Initialen mit Flagge und PDC-Rang. */
    function seite(name, seed, gewonnen, verloren, i) {
      var rang = m.bz && m.bz.rang ? m.bz.rang[i] : null;
      var land = m.bz && m.bz.land ? landName(m.bz.land[i]) : '';
      var zusatz = rang ? '#' + rang : (seed ? 'Setzplatz ' + seed : '');
      return '<span class="wm-spieler' + (i ? ' rechts' : '') + (gewonnen ? ' sieg' : '') + (verloren ? ' raus' : '') + '">' +
        (name ? ava(m, i, 'plan') : '<span class="wm-ava leer plan" aria-hidden="true"><b>?</b></span>') +
        '<span class="wm-sn"><span class="wm-name">' + (name ? esc(name) : '<em>offen</em>') + '</span>' +
        (zusatz || land ? '<small class="wm-rg">' + (zusatz ? '<b>' + esc(zusatz) + '</b>' : '') + (land ? '<span class="wm-land">' + esc(land) + '</span>' : '') + '</small>' : '') +
        '</span></span>';
    }
    var unten = '';
    if (m.meinTipp) {
      unten = '<span class="wm-mein">Dein Tipp ' + m.meinTipp.a + ':' + m.meinTipp.b + (m.meinePunkte != null ? ' · <b class="' + (m.meinePunkte > 0 ? 'plus' : '') + '">' + punkteText(m.meinePunkte) + '</b>' + (m.punkteVorl ? ' live' : '') : '') + '</span>';
    } else if (offen(m) && W.stand.ich && W.stand.ich.dabei) {
      unten = '<span class="wm-mein offen">Noch nicht getippt</span>';
    }
    return '<button type="button" class="wm-karte' + (live ? ' ist-live' : '') + '" data-action="wm-detail" data-id="' + m.id + '">' +
      '<span class="wm-zeile">' + seite(m.a, m.sa, fertig && m.sieger === m.a, fertig && m.sieger !== m.a, 0) +
      '<span class="wm-mitte">' + mitte + '</span>' +
      seite(m.b, m.sb, fertig && m.sieger === m.b, fertig && m.sieger !== m.b, 1) + '</span>' +
      (unten ? '<span class="wm-unten">' + unten + '</span>' : '') + '</button>';
  }

  /* Legs im laufenden Satz und Satznummer, soweit geliefert. */
  function liveZusatz(m) {
    var bz = m.bz || {}, t = [];
    if (m.liveLegs && m.liveLegs[0] != null) t.push('Legs ' + m.liveLegs[0] + ':' + m.liveLegs[1]);
    var satz = bz.aktSatz || (m.erg ? m.erg.a + m.erg.b + 1 : null);
    if (satz && satz <= 2 * saetze(m.runde) - 1) t.push(satz + '. Satz');
    return t.map(function (x) { return '<small class="wm-lz">' + esc(x) + '</small>'; }).join('');
  }
  function liveSpiele() { return W.stand ? W.stand.spiele.filter(function (m) { return m.live && m.erg; }) : []; }

  /* ---------- Spielplan ---------- */
  function standardTag() {
    var h = heuteIso();
    var tage = D.tage.map(function (t) { return t.tag; });
    if (tage.indexOf(h) >= 0) return h;
    if (h < tage[0]) return tage[0];
    for (var i = 0; i < tage.length; i++) if (tage[i] > h) return tage[i];
    return tage[tage.length - 1];
  }

  function htmlPlan() {
    if (!W.tag) W.tag = standardTag();
    var s = W.stand;
    var heute = heuteIso();
    var leiste = D.tage.map(function (t) {
      var n = s.spiele.filter(function (m) { return m.tag === t.tag; }).length;
      return '<button type="button" class="wm-tag' + (t.tag === W.tag ? ' an' : '') + (t.tag === heute ? ' heute' : '') + '" data-action="wm-tag" data-tag="' + t.tag + '" aria-pressed="' + (t.tag === W.tag) + '">' +
        '<small>' + (t.tag === heute ? 'Heute' : wochentag(t.tag)) + '</small><b>' + kurzDatum(t.tag) + '</b><i>' + (n ? n + ' Sp.' : esc(t.runde === 'F' ? 'Finale' : t.runde)) + '</i></button>';
    }).join('');
    var tagInfo = D.tage.filter(function (t) { return t.tag === W.tag; })[0] || { runde: '' };
    var amTag = s.spiele.filter(function (m) { return m.tag === W.tag; });
    var sess = ['N', 'A'].map(function (k) {
      var ms = amTag.filter(function (m) { return m.s === k; }).sort(function (x, y) { return (x.nr || 9) - (y.nr || 9); });
      if (!ms.length) return '';
      return '<section class="wm-session"><h3>' + (k === 'N' ? 'Nachmittag' : 'Abend') + ' <span>' + esc(sessionZeit(W.tag, k)) + ' Uhr</span></h3>' +
        ms.map(karte).join('') + '</section>';
    }).join('');
    if (sess && amTag.length && amTag.every(function (m) { return !m.zaehlt && m.start != null; }) && W.quelle !== 'offline') sess = '<p class="wm-klein">Diese Spiele zählen nicht fürs Tippspiel (vor dem Tippstart am ' + zeitText(D.tippStart) + ').</p>' + sess;
    if (!sess) sess = '<p class="wm-leer">Für diesen Tag sind noch keine Begegnungen angesetzt.' + ' Sie erscheinen automatisch, sobald die PDC sie ansetzt.' + '</p>';
    /* Spiele der Runde dieses Tages ohne Termin */
    var ohne = s.spiele.filter(function (m) { return m.runde === tagInfo.runde && !m.tag; });
    var ohneHtml = '';
    if (ohne.length && W.quelle !== 'offline') {
      ohneHtml = '<section class="wm-session wm-ohne"><h3>' + esc(rundeName(tagInfo.runde)) + ' · noch ohne Termin</h3>' + ohne.map(karte).join('') + '</section>';
    }
    var jetztLive = liveSpiele();
    var liveKopf = jetztLive.length ? '<section class="wm-session wm-jetzt-live"><h3><span class="wm-live">LIVE</span> Jetzt am Board <span class="wm-nur-gross">antippen für alle Werte</span></h3>' + jetztLive.map(karte).join('') + '</section>' : '';
    return liveKopf + '<div class="wm-tage" id="wm-tage">' + leiste + '</div>' +
      '<div class="wm-tagkopf"><h2>' + wochentag(W.tag, true) + ', ' + kurzDatum(W.tag) + '</h2><span>' + esc(rundeName(tagInfo.runde)) + '</span></div>' +
      sess + ohneHtml;
  }

  /* ---------- Detail ---------- */
  function htmlDetail() {
    var m = spiel(W.detail);
    if (!m) { W.detail = null; return htmlPlan(); }
    var s = W.stand, ich = s.ich;
    var kopf = '<button type="button" class="wm-zurueck-text" data-action="wm-detail-zu">' + PFEIL + '<span>' + (m.tag ? wochentag(m.tag) + ' ' + kurzDatum(m.tag) : 'Zurück') + '</span></button>';
    var info = rundeName(m.runde) + ' · Best of ' + (2 * saetze(m.runde) - 1) + ' Sätze' +
      (m.tag ? ' · ' + wochentag(m.tag, true) + ', ' + kurzDatum(m.tag) + (m.s ? ', ' + sessionZeit(m.tag, m.s) + ' Uhr' + (m.nr ? ' (Spiel ' + m.nr + ', ' + (m.zeit ? 'Anwurf ' : 'ca. ') + spielZeit(m) + ' Uhr)' : '') : '') : ' · Termin folgt');
    function seite(name, seed, avg, gew, i) {
      return '<div class="wm-dseite' + (gew ? ' sieg' : '') + '">' + ava(m, i, 'gross') + '<b>' + (name ? esc(name) : '<em>' + '</em>') + '</b>' + (seed ? '<small>Gesetzt ' + seed + '</small>' : '<small>&nbsp;</small>') +
        (avg ? '<span class="wm-avg">Ø ' + String(avg).replace('.', ',') + '</span>' : '') + '</div>';
    }
    var vonText = function (von) { return von && von.length ? 'Sieger ' + von.map(nachname).map(esc).join(' / ') : ''; };
    var mitte = m.erg ? ergHtml(m, 'gross') + (m.live ? '<span class="wm-live">LIVE</span>' + liveZusatz(m) : '<small>Endstand</small>')
      : '<span class="wm-zeit gross">' + (m.tag && m.s ? esc(sessionZeit(m.tag, m.s)) : '–') + '</span><small>' + (m.start ? 'Session-Beginn' : '') + '</small>';
    var html = kopf + '<div class="wm-detail"><p class="wm-dinfo">' + esc(info) + '</p>' +
      '<div class="wm-duell">' + seite(m.a || (m.kannA && m.kannA.length > 2 ? 'tbd' : vonText(m.vonA)), m.sa, m.erg && m.erg.avgA, m.fertig && m.sieger === m.a, 0) +
      '<div class="wm-dmitte">' + mitte + '</div>' +
      seite(m.b || (m.kannB && m.kannB.length > 2 ? 'tbd' : vonText(m.vonB)), m.sb, m.erg && m.erg.avgB, m.fertig && m.sieger === m.b, 1) + '</div>';
    if (!m.a || !m.b) {
      var kannListe = function (titel, k) { return '<div><h4>' + esc(titel) + '</h4><ul>' + (k || []).map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>'; };
      html += '<section class="wm-block wm-kann"><h3>Wer hier spielen kann</h3><div class="wm-kann-spalten">' +
        kannListe(m.a ? m.a : 'Links (' + ((m.kannA || []).length) + ' möglich)', m.a ? [] : m.kannA) + kannListe(m.b ? m.b : 'Rechts (' + ((m.kannB || []).length) + ' möglich)', m.b ? [] : m.kannB) + '</div></section>';
    }
    if (m.quoten) html += '<p class="wm-quoten">Quoten' + (m.quoteStand && /Buchmacher/.test(m.quoteStand) ? ' (' + esc(m.quoteStand.split(' · ')[0]) + ')' : '') + ': ' + esc(nachname(m.a)) + ' <b>' + m.quoten[0] + '</b>' + pfeil(m, 0) + ' · ' + esc(nachname(m.b)) + ' <b>' + m.quoten[1] + '</b>' + pfeil(m, 1) + '</p>';
    if (m.erg && m.erg.statistik) html += htmlStatistik(m);
    else if (m.bz && m.bz.stats) html += htmlBzStatistik(m);
    html += htmlMehr(m) + fotoNachweis(m);

    /* Tippen */
    if (W.quelle === 'offline') {
      html += '<p class="wm-hinweis">Zum Tippen bitte mit Konto und Netz öffnen.</p>';
    } else if (!m.zaehlt && m.start != null) {
      html += '<p class="wm-hinweis">Dieses Spiel zählt nicht fürs Tippspiel – getippt wird ab der Session am ' + zeitText(D.tippStart) + '.</p>';
    } else if (offen(m)) {
      if (ich && ich.dabei) {
        var dEnt = W.entwurf[m.id], dTipp = dEnt !== undefined ? dEnt : m.meinTipp, dSt = W.tippStatus[m.id];
        html += '<section class="wm-block"><h3>Dein Tipp</h3>' + tippChips(m, dTipp, true) +
          '<p class="wm-klein">' + (dEnt !== undefined ? '<span class="wm-gold">Noch nicht gespeichert.</span> ' : dSt && dSt.fehler ? '<b class="wm-fehler-text">' + esc(dSt.fehler) + '</b> ' : m.meinTipp ? 'Dein Tipp: <b>' + m.meinTipp.a + ':' + m.meinTipp.b + '</b>. ' : 'Noch kein Tipp. ') +
          schlussSatz(m) + (m.a && m.b ? '' : ' Du tippst auf die Seite im Turnierbaum: Der Tipp gilt für den, der dort ankommt.') +
          (dTipp ? ' <button type="button" class="wm-link" data-action="wm-tipp-weg" data-id="' + m.id + '">Tipp löschen</button>' : '') + '</p>' +
          (entwuerfe().length ? '<div class="wm-knoepfe"><button type="button" class="wm-knopf" data-action="wm-speichern"' + (W.speichert ? ' disabled' : '') + '>' + (W.speichert ? 'Speichert …' : 'Tipp speichern') + '</button></div>' : '') + '</section>';
      } else if (ich && ich.darfBeitreten) {
        html += '<section class="wm-block"><p>Mittippen? Einsatz ' + euro(D.einsatz) + ', alles läuft hier in der App.</p><button type="button" class="wm-knopf" data-action="wm-dabei">Am Tippspiel teilnehmen</button></section>';
      }
    } else if (m.meinTipp) {
      html += '<p class="wm-hinweis">Dein Tipp: <b>' + m.meinTipp.a + ':' + m.meinTipp.b + '</b>' + (m.meinePunkte != null ? ' · ' + punkteText(m.meinePunkte) + ' Punkte' + (m.punkteVorl ? ' (vorläufig, solange das Spiel läuft)' : '') : ' · gesperrt') + '</p>';
    } else if (m.zaehlt && m.a && m.b && m.start != null && !m.erg && ich && ich.dabei) {
      html += '<p class="wm-hinweis">Tipp-Schluss war um ' + esc(schlussText(m)) + ' Uhr (Anwurf dieses Spiels). Für dieses Spiel geht kein Tipp mehr.</p>';
    } else if (!m.a || !m.b) {
      html += '<p class="wm-hinweis">Dieses Spiel ist gerade nicht tippbar.</p>';
    }
    /* Tipps der anderen (erst ab Beginn der Session) */
    if (m.tipps && m.tipps.length) {
      html += '<section class="wm-block"><h3>Alle Tipps</h3><div class="wm-tippliste">' + m.tipps.map(function (t) {
        return '<div class="wm-tippzeile' + (ich && t.id === ich.id ? ' ich' : '') + '"><span>' + esc(t.name) + '</span><b>' + t.a + ':' + t.b + '</b><i class="' + (t.punkte > 0 ? 'plus' : '') + (t.vorl ? ' vorl' : '') + '">' + (t.punkte == null ? '' : punkteText(t.punkte)) + '</i></div>';
      }).join('') + '</div></section>';
    }
    return html + '</div>';
  }

  /* Quoten-Trend: fallend = mehr Geld auf diesen Spieler. */
  function pfeil(m, i) {
    var t = m.bz && m.bz.trend && m.bz.trend[i];
    return t === 'fallend' ? '<i class="wm-trend runter" title="Quote fällt">▼</i>' : t === 'steigend' ? '<i class="wm-trend hoch" title="Quote steigt">▲</i>' : '';
  }
  /* Live-Statistik von Bzzoiro (falls geliefert); offiziell kommt sie nach dem Spiel von der PDC. */
  function htmlBzStatistik(m) {
    var a = m.bz.stats[0] || {}, b = m.bz.stats[1] || {};
    function z(v, nk, proz) { return v == null ? '–' : (nk ? Number(v).toFixed(2).replace('.', ',') : proz ? Number(v).toFixed(1).replace('.', ',') : String(v)) + (proz ? ' %' : ''); }
    var zeilen = [['Average', z(a.avg, 1), z(b.avg, 1), a.avg, b.avg], ['180er', z(a.s180), z(b.s180), a.s180, b.s180], ['140+', z(a.s140), z(b.s140), a.s140, b.s140],
      ['100+', z(a.s100), z(b.s100), a.s100, b.s100], ['Checkout-Quote', z(a.coProz, 0, 1), z(b.coProz, 0, 1), a.coProz, b.coProz], ['Höchstes Finish', z(a.coHoch), z(b.coHoch), a.coHoch, b.coHoch]]
      .filter(function (r) { return r[1] !== '–' || r[2] !== '–'; });
    if (!zeilen.length) return '';
    return '<section class="wm-block wm-stat"><h3>Statistik ' + (m.live ? '<span class="wm-live">LIVE</span>' : '') + '</h3><div class="wm-stat-kopf"><span>' + esc(nachname(m.a)) + '</span><span></span><span>' + esc(nachname(m.b)) + '</span></div>' +
      zeilen.map(function (r) {
        var ba = r[3] != null && r[4] != null && r[3] > r[4], bb = r[3] != null && r[4] != null && r[4] > r[3];
        return '<div class="wm-stat-zeile"><b class="' + (ba ? 'vorn' : '') + '">' + esc(r[1]) + '</b><span>' + esc(r[0]) + '</span><b class="' + (bb ? 'vorn' : '') + '">' + esc(r[2]) + '</b></div>';
      }).join('') + '</section>';
  }
  /* Alles Weitere zu einem Spiel: Satzverlauf, Anwurf, Spieler (Rang, ELO),
     Prognose, Quoten je Buchmacher, Direktvergleich. */
  function htmlMehr(m) {
    if (!m.a || !m.b) return '';
    var bz = m.bz || {}, html = '';
    var na = esc(nachname(m.a)), nb = esc(nachname(m.b));
    if (bz.saetze && bz.saetze.length) {
      html += '<section class="wm-block"><h3>Satzverlauf</h3><div class="wm-saetze">' + bz.saetze.map(function (x, i) {
        return '<span class="' + (x[0] > x[1] ? 'a' : x[1] > x[0] ? 'b' : '') + '"><small>' + (i + 1) + '.</small><b>' + x[0] + ':' + x[1] + '</b></span>';
      }).join('') + '</div><p class="wm-klein">Legs je Satz, ' + na + ' zuerst.</p></section>';
    }
    var zeilen = [];
    if (bz.rang && (bz.rang[0] || bz.rang[1])) zeilen.push(['PDC-Rangliste', bz.rang[0] ? '#' + bz.rang[0] : '–', bz.rang[1] ? '#' + bz.rang[1] : '–', bz.rang[0] && bz.rang[1] ? bz.rang[0] < bz.rang[1] : null]);
    if (bz.land && (bz.land[0] || bz.land[1])) zeilen.push(['Land', (flagge(bz.land[0]) + ' ' + (landName(bz.land[0]) || '–')).trim(), (flagge(bz.land[1]) + ' ' + (landName(bz.land[1]) || '–')).trim(), null]);
    var kr = bz.karriere || [null, null];
    function kz(feld, text, einheit) {
      var x = kr[0] && kr[0][feld], y = kr[1] && kr[1][feld];
      if (x == null && y == null) return;
      var f = function (v) { return v == null ? '–' : String(v).replace('.', ',') + (einheit || ''); };
      zeilen.push([text, f(x), f(y), x != null && y != null && x !== y ? x > y : null]);
    }
    kz('avg', 'Karriere-Average'); kz('co', 'Checkout-Quote', ' %'); kz('s180', '180er pro Spiel'); kz('legs', 'Legs gewonnen', ' %');
    /* ELO ganz unten (Julius 13.12.) */
    if (bz.elo && (bz.elo[0] || bz.elo[1])) zeilen.push(['ELO', bz.elo[0] || '–', bz.elo[1] || '–', bz.elo[0] && bz.elo[1] ? bz.elo[0] > bz.elo[1] : null]);
    if (bz.anwurf) zeilen.push(['Anwurf', bz.anwurf === 'a' ? '●' : '', bz.anwurf === 'b' ? '●' : '', null]);
    if (zeilen.length) {
      html += '<section class="wm-block wm-stat"><h3>Spieler</h3><div class="wm-stat-kopf"><span>' + na + '</span><span></span><span>' + nb + '</span></div>' + zeilen.map(function (r) {
        return '<div class="wm-stat-zeile"><b class="' + (r[3] === true ? 'vorn' : '') + '">' + esc(r[1]) + '</b><span>' + esc(r[0]) + '</span><b class="' + (r[3] === false ? 'vorn' : '') + '">' + esc(r[2]) + '</b></div>';
      }).join('') + '</section>';
    }
    if (bz.prognose && !m.fertig) {
      /* Namen und Prozente stehen ueber dem Balken, damit nichts verschwindet. */
      html += '<section class="wm-block"><h3>Prognose (ELO)</h3><div class="wm-prog-kopf"><span><b>' + bz.prognose[0] + ' %</b> ' + na + '</span><span>' + nb + ' <b>' + bz.prognose[1] + ' %</b></span></div>' +
        '<div class="wm-prog"><span style="width:' + bz.prognose[0] + '%"></span><span style="width:' + bz.prognose[1] + '%"></span></div></section>';
    }
    /* Buchmacher und Direktvergleich werden einmal nachgeladen. */
    var mehr = W.mehr[m.id];
    if (!mehr && !W.mehrLaedt[m.id] && window.DartKonto && W.quelle === 'server') {
      W.mehrLaedt[m.id] = true;
      window.DartKonto.ruf('GET', '/api/wm/spiel/' + m.id + '/mehr').then(function (d) { W.mehr[m.id] = d || {}; W.mehrLaedt[m.id] = false; if (W.detail === m.id) zeichnen(); }, function () { W.mehrLaedt[m.id] = false; });
    }
    if (mehr && mehr.h2h && mehr.h2h.n) {
      var h = mehr.h2h;
      html += '<section class="wm-block wm-stat"><h3>Direktvergleich</h3><div class="wm-stat-kopf"><span>' + na + '</span><span></span><span>' + nb + '</span></div>' +
        '<div class="wm-stat-zeile"><b class="' + (h.siege[0] > h.siege[1] ? 'vorn' : '') + '">' + h.siege[0] + '</b><span>Siege (' + h.n + ' Duelle)</span><b class="' + (h.siege[1] > h.siege[0] ? 'vorn' : '') + '">' + h.siege[1] + '</b></div>' +
        (h.avg && (h.avg[0] || h.avg[1]) ? '<div class="wm-stat-zeile"><b class="' + (h.avg[0] > h.avg[1] ? 'vorn' : '') + '">' + (h.avg[0] ? String(h.avg[0]).replace('.', ',') : '–') + '</b><span>Average in den Duellen</span><b class="' + (h.avg[1] > h.avg[0] ? 'vorn' : '') + '">' + (h.avg[1] ? String(h.avg[1]).replace('.', ',') : '–') + '</b></div>' : '') +
        (h.letzte && h.letzte.length ? '<div class="wm-h2h">' + h.letzte.map(function (x) {
          return '<div><span>' + esc(x.datum ? kurzDatum(x.datum) + x.datum.slice(0, 4) : '') + '</span><span>' + esc(x.turnier) + (x.runde ? ' · ' + esc(x.runde) : '') + '</span><b>' + (x.saetze[0] != null ? x.saetze[0] + ':' + x.saetze[1] : '') + '</b><i>' + (x.sieger === 'a' ? na : x.sieger === 'b' ? nb : '') + '</i></div>';
        }).join('') + '</div>' : '') + '</section>';
    } else if (mehr && mehr.h2h) {
      html += '<p class="wm-klein">Direktvergleich: die beiden haben noch nie gegeneinander gespielt.</p>';
    }
    if (mehr && mehr.buchmacher && mehr.buchmacher.length && !begonnen(m)) {
      function pf(x) { return x === 'SHORTENING' ? ' <i class="wm-trend runter">▼</i>' : x === 'DRIFTING' ? ' <i class="wm-trend hoch">▲</i>' : ''; }
      html += '<section class="wm-block"><h3>Quoten je Buchmacher</h3><div class="wm-buch"><div class="kopf"><span></span><b>' + na + '</b><b>' + nb + '</b></div>' +
        mehr.buchmacher.map(function (b) { return '<div><span>' + esc(b.n) + '</span><b>' + b.q[0] + pf(b.m[0]) + '</b><b>' + b.q[1] + pf(b.m[1]) + '</b></div>'; }).join('') +
        '</div><p class="wm-klein">▼ Quote fällt (mehr Geld auf den Spieler), ▲ steigt. Stand ' + (mehr.quotenStand ? new Date(mehr.quotenStand).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '') + '. Nur zur Info.</p></section>';
    }
    return html;
  }

  /* Spiel-Statistik (nach der Session aus dem Match Centre uebernommen) */
  function htmlStatistik(m) {
    var st = m.erg.statistik, a = st.a || {}, b = st.b || {};
    function z(v, nk) { return v == null ? '–' : (nk ? Number(v).toFixed(2).replace('.', ',') : String(v)); }
    function co(q) {
      if (q.coVers == null && q.coTreffer == null) return '–';
      var t = q.coTreffer != null ? q.coTreffer : 0, v = q.coVers || 0;
      return t + '/' + v + (v ? ' · ' + (Math.round(t / v * 1000) / 10).toString().replace('.', ',') + ' %' : '');
    }
    var zeilen = [
      ['Average', z(a.avg, 1), z(b.avg, 1), a.avg, b.avg],
      ['First 9', z(a.f9, 1), z(b.f9, 1), a.f9, b.f9],
      ['180er', z(a.s180), z(b.s180), a.s180, b.s180],
      ['140+', z(a.s140), z(b.s140), a.s140, b.s140],
      ['100+', z(a.s100), z(b.s100), a.s100, b.s100],
      ['Checkouts', co(a), co(b), a.coVers ? a.coTreffer / a.coVers : null, b.coVers ? b.coTreffer / b.coVers : null],
      ['Höchstes Finish', z(a.coHoch), z(b.coHoch), a.coHoch, b.coHoch]
    ].filter(function (r) { return r[1] !== '–' || r[2] !== '–'; });
    if (!zeilen.length) return '';
    return '<section class="wm-block wm-stat"><h3>Statistik</h3><div class="wm-stat-kopf"><span>' + esc(nachname(m.a)) + '</span><span></span><span>' + esc(nachname(m.b)) + '</span></div>' +
      zeilen.map(function (r) {
        var ba = r[3] != null && r[4] != null && r[3] > r[4], bb = r[3] != null && r[4] != null && r[4] > r[3];
        return '<div class="wm-stat-zeile"><b class="' + (ba ? 'vorn' : '') + '">' + esc(r[1]) + '</b><span>' + esc(r[0]) + '</span><b class="' + (bb ? 'vorn' : '') + '">' + esc(r[2]) + '</b></div>';
      }).join('') + '</section>';
  }

  /* Ergebnis von Hand (Team-Admin): so lange keine Datenquelle angeschlossen ist. */
  function htmlPflege(m) {
    var e = m.erg || {};
    return '<section class="wm-block wm-pflege"><h3>' + esc(m.a) + ' – ' + esc(m.b) + '</h3>' +
      '<div class="wm-felder">' +
      '<label>' + esc(nachname(m.a)) + ' Sätze<input id="wm-pa" type="number" inputmode="numeric" min="0" max="' + saetze(m.runde) + '" value="' + (e.a != null ? e.a : '') + '"></label>' +
      '<label>' + esc(nachname(m.b)) + ' Sätze<input id="wm-pb" type="number" inputmode="numeric" min="0" max="' + saetze(m.runde) + '" value="' + (e.b != null ? e.b : '') + '"></label>' +
      '<label>Ø ' + esc(nachname(m.a)) + '<input id="wm-aa" type="text" inputmode="decimal" value="' + (e.avgA != null ? String(e.avgA).replace('.', ',') : '') + '"></label>' +
      '<label>Ø ' + esc(nachname(m.b)) + '<input id="wm-ab" type="text" inputmode="decimal" value="' + (e.avgB != null ? String(e.avgB).replace('.', ',') : '') + '"></label>' +
      '</div>' +
      '<label class="wm-check"><input id="wm-live" type="checkbox"' + (m.live ? ' checked' : '') + '> läuft noch (Zwischenstand, zählt noch nicht)</label>' +
      '<div class="wm-felder"><label>Legs ' + esc(nachname(m.a)) + '<input id="wm-la" type="number" inputmode="numeric" min="0" max="5" value="' + (m.liveLegs && m.liveLegs[0] != null ? m.liveLegs[0] : '') + '"></label>' +
      '<label>Legs ' + esc(nachname(m.b)) + '<input id="wm-lb" type="number" inputmode="numeric" min="0" max="5" value="' + (m.liveLegs && m.liveLegs[1] != null ? m.liveLegs[1] : '') + '"></label></div>' +
      '<div class="wm-knoepfe"><button type="button" class="wm-knopf" data-action="wm-erg" data-id="' + m.id + '">Speichern</button>' +
      (m.erg ? '<button type="button" class="wm-knopf leise" data-action="wm-erg-weg" data-id="' + m.id + '">Ergebnis löschen</button>' : '') + '</div>' +
      /* Notknopf: laeuft ein Spiel schon und ist noch tippbar, hier sofort sperren. */
      (m.fertig ? '' : '<h3>Tipps</h3><p class="wm-klein">' + (m.offen ? 'Dieses Spiel ist noch tippbar.' : 'Dieses Spiel ist gesperrt.') + '</p><div class="wm-knoepfe">' +
        (m.offen ? '<button type="button" class="wm-knopf" data-action="wm-zu" data-id="' + m.id + '">Tipps jetzt sperren</button>'
          : (!m.erg && !m.live ? '<button type="button" class="wm-knopf leise" data-action="wm-auf" data-id="' + m.id + '">Sperre aufheben</button>' : '')) + '</div>') +
      (m.runde !== 'R1' ? htmlAnsetzen(m, true) : '') + '</section>';
  }

  function htmlAnsetzen(m, innen) {
    var opt = D.tage.map(function (t) { return '<option value="' + t.tag + '"' + (m.tag === t.tag ? ' selected' : '') + '>' + wochentag(t.tag) + ' ' + kurzDatum(t.tag) + ' · ' + esc(t.runde) + '</option>'; }).join('');
    var inhalt = '<h3>' + (innen ? 'Termin' : 'Ansetzen') + '</h3><div class="wm-felder">' +
      '<label>Tag<select id="wm-st"><option value="">–</option>' + opt + '</select></label>' +
      '<label>Session<select id="wm-ss"><option value="N"' + (m.s === 'N' ? ' selected' : '') + '>Nachmittag</option><option value="A"' + (m.s === 'A' ? ' selected' : '') + '>Abend</option></select></label>' +
      '<label>Spiel Nr.<input id="wm-sn" type="number" inputmode="numeric" min="1" max="8" value="' + (m.nr || '') + '"></label></div>' +
      '<button type="button" class="wm-knopf leise" data-action="wm-ansetzen" data-id="' + m.id + '">Termin speichern</button>';
    return innen ? inhalt : '<section class="wm-block wm-pflege">' + inhalt + '</section>';
  }

  /* ---------- Tippspiel ---------- */
  function htmlTipp() {
    var s = W.stand, ich = s.ich;
    if (W.quelle === 'offline' || !ich) return '<p class="wm-leer">Zum Tippspiel brauchst du ein Konto und einmal Netz.</p>';
    var html = '';
    if (!ich.dabei) {
      html += '<section class="wm-block wm-teil"><h2>Tippspiel zur WM</h2>' +
        '<ul><li>Jede Begegnung ab 14.12. exakt tippen (Sätze).</li><li>Bonus: 4 Halbfinalisten und der Weltmeister.</li>' +
        '<li>Einsatz ' + euro(D.einsatz) + '. Platz 1 bekommt den Topf abzüglich ' + euro(D.einsatz) + ', Platz 2 seinen Einsatz zurück.</li></ul>' +
        (ich.darfBeitreten ? '<button type="button" class="wm-knopf" data-action="wm-dabei">Am Tippspiel teilnehmen</button>' : '<p class="wm-hinweis">Beitreten ging bis zum Beginn von Runde 2.</p>') + '</section>';
      return html;
    }
    /* Tippabgabe: Spieltage blaettern, Bonus als eigener Reiter daneben */
    var tage = tippSeiten();
    var offene = s.spiele.filter(offen);
    var ohne = offene.filter(function (m) { return !m.meinTipp && m.a && m.b; }).length;
    if (!W.tTag || tage.indexOf(W.tTag) < 0) {
      var erst = offene.slice().sort(function (x, y) { return x.start - y.start; })[0];
      W.tTag = erst ? tippSeite(erst) : (tage.length ? tage[tage.length - 1] : null);
    }
    var ti = tage.indexOf(W.tTag);
    var tOhne = W.tTag && W.tTag.indexOf('ohne:') === 0 ? W.tTag.slice(5) : null;
    html += '<div class="wm-treiter"><div class="wm-blatt' + (W.tBonus ? '' : ' an') + '"><button type="button" class="wm-bl" data-action="wm-t-tag" data-dir="-1"' + (ti > 0 ? '' : ' disabled') + ' aria-label="Tag zurück">◀</button>' +
      '<button type="button" class="wm-bl-mitte" data-action="wm-t-bonus" data-wert="0"><b>' + (tOhne ? esc(rundeName(tOhne)) : W.tTag ? relTag(W.tTag) + wochentag(W.tTag) + ' ' + kurzDatum(W.tTag) : '–') + '</b><small>' + (tOhne ? 'Termin folgt' : W.tTag ? esc(rundeName((D.tage.filter(function (t) { return t.tag === W.tTag; })[0] || {}).runde)) : '') + '</small></button>' +
      '<button type="button" class="wm-bl" data-action="wm-t-tag" data-dir="1"' + (ti >= 0 && ti < tage.length - 1 ? '' : ' disabled') + ' aria-label="Tag vor">▶</button></div>' +
      '<button type="button" class="wm-breiter' + (W.tBonus ? ' an' : '') + '" data-action="wm-t-bonus" data-wert="1">Bonus<small>' + (W.stand.bonus && W.stand.bonus.offen ? 'bis ' + kurzDatum(D.bonusSchluss.slice(0, 10)) : 'zu') + '</small></button></div>';
    if (W.tBonus) {
      html += htmlBonus();
    } else {
      var amTag = s.spiele.filter(function (m) { return tippSeite(m) === W.tTag && (m.tag || m.zaehlt); })
        .sort(function (x, y) { return (x.s === y.s ? 0 : x.s === 'N' ? -1 : 1) || (x.nr || 9) - (y.nr || 9) || (x.id < y.id ? -1 : 1); });
      var kopfVor = '';
      html += '<div class="wm-tliste">';
      amTag.forEach(function (m) {
        var k = m.tag ? m.tag + m.s : 'ohne' + m.start;
        if (k !== kopfVor) { kopfVor = k; html += sessionKopf(m); }
        html += tippZeile(m);
      });
      if (!amTag.length) html += '<p class="wm-klein">An diesem Tag ist noch nichts angesetzt.</p>';
      html += '</div>';
      if (amTag.some(function (m) { return !m.a || !m.b; })) html += '<p class="wm-klein">„tbd“ = Spieler steht noch nicht fest. Du tippst auf die Seite im Turnierbaum; antippen zeigt, wer dort landen kann.</p>';
      html += '<p class="wm-qhinweis">Quoten zur Info für deine Tipps' + (ohne ? ' · <b>' + ohne + ' offen ohne Tipp</b>' : '') + '</p>';
      html += speicherLeiste();
    }
    /* Freunde einladen */
    if (ich.darfBeitreten) {
      html += '<section class="wm-block"><h3>Freunde einladen</h3><p class="wm-klein">Auch wer nicht in der Mannschaft ist, kann mittippen: Link schicken, Name und E-Mail eintragen, fertig. Diese Konten sehen nur den WM-Bereich.</p>' +
        (W.einladung ? '<div class="wm-link-box"><input id="wm-einl" type="text" readonly value="' + esc(W.einladung) + '"><button type="button" class="wm-knopf" data-action="wm-einl-teilen">' + (navigator.share ? 'Teilen' : 'Kopieren') + '</button></div>'
          : '<button type="button" class="wm-knopf leise" data-action="wm-einladen">Einladungs-Link erzeugen</button>') + '</section>';
    }
    /* Einsatz: jeder Mitspieler zahlt; einmal bestaetigen, dann ist der Hinweis weg. */
    if (!ich.zahlungErledigt) {
      var pp = s.paypal && /^https:\/\//.test(s.paypal) ? s.paypal : '';
      html += '<div class="wm-einsatz"><span>Einsatz ' + euro(D.einsatz) + ' an die Mannschaftskasse</span>' +
        (pp ? '<a class="wm-link" href="' + esc(pp) + '" target="_blank" rel="noopener" data-action="wm-gemeldet" data-wert="1">Jetzt mit PayPal bezahlen</a>' : '') +
        '<button type="button" class="wm-link" data-action="wm-gemeldet" data-wert="1">Schon erledigt</button></div>';
    }
    return html;
  }

  function htmlBonus() {
    var s = W.stand, b = s.bonus || {}, mein = b.mein || {};
    var raus = {};
    (s.ausgeschieden || []).forEach(function (n) { raus[n] = 1; });
    var arten = [['hf1', 'Halbfinalist Viertel 1'], ['hf2', 'Halbfinalist Viertel 2'], ['hf3', 'Halbfinalist Viertel 3'], ['hf4', 'Halbfinalist Viertel 4'], ['wm', 'Weltmeister']];
    var html = '<section class="wm-block"><h3>Bonus-Tipps <small>' + (b.offen ? 'bis ' + zeitText(D.bonusSchluss) : 'gesperrt') + '</small></h3>' +
      '<p class="wm-bschluss">' + (b.offen ? 'Möglich bis zum Abschluss der ersten Runde: <b>' + wochentag(D.bonusSchluss.slice(0, 10), true) + ', ' + zeitText(D.bonusSchluss) + '</b> (Anwurf Runde 2). Danach gesperrt.' : 'Gesperrt seit Anwurf Runde 2 (' + zeitText(D.bonusSchluss) + ').') + '</p>' +
      '<p class="wm-klein">+' + D.punkte.halbfinalist + ' je richtigem Halbfinalisten (einer pro Turnierviertel), +' + D.punkte.weltmeister + ' für den Weltmeister.</p>';
    arten.forEach(function (x) {
      var bEnt = b.offen ? W.bonusEntwurf[x[0]] : undefined, bSt = W.bonusStatus[x[0]];
      var wahl = bEnt !== undefined ? bEnt : mein[x[0]];
      var stand = '';
      if (wahl && b.stand) {
        if (x[0] === 'wm' && b.stand.weltmeister) stand = b.stand.weltmeister === wahl ? ' ✓' : ' ✗';
        else if (x[0] !== 'wm' && b.stand.halbfinalisten.indexOf(wahl) >= 0) stand = ' ✓';
        else if (raus[wahl]) stand = ' ✗';
      }
      html += '<button type="button" class="wm-bonus' + (W.bonusWahl === x[0] ? ' an' : '') + (bEnt !== undefined ? ' entwurf' : '') + '" data-action="wm-bonus-auf" data-art="' + x[0] + '"' + (b.offen ? '' : ' disabled') + '>' +
        '<span>' + x[1] + (bEnt !== undefined ? '<small class="wm-tz-st offen">nicht gespeichert</small>' : bSt && bSt.fehler ? '<small class="wm-tz-st fehler">' + esc(bSt.fehler) + '</small>' : '') + '</span><b>' + (wahl ? esc(wahl) + stand : (b.offen ? 'wählen' : '–')) + '</b></button>';
      if (W.bonusWahl === x[0] && b.offen) {
        var q = x[0] === 'wm' ? 0 : Number(x[0].slice(2));
        var namen = [];
        D.r1.forEach(function (r) { if (!q || r.q === q) { namen.push([r.a, r.sa]); namen.push([r.b, null]); } });
        namen = namen.filter(function (n) { return !raus[n[0]]; }).sort(function (p, r) { return (p[1] || 99) - (r[1] || 99) || p[0].localeCompare(r[0], 'de'); });
        html += '<div class="wm-auswahl">' + namen.map(function (n) {
          return '<button type="button" class="wm-chip' + (wahl === n[0] ? ' an' : '') + '" data-action="wm-bonus" data-art="' + x[0] + '" data-name="' + esc(n[0]) + '">' + esc(n[0]) + (n[1] ? ' <small>(' + n[1] + ')</small>' : '') + '</button>';
        }).join('') + (wahl ? '<button type="button" class="wm-link" data-action="wm-bonus" data-art="' + x[0] + '" data-name="">Auswahl löschen</button>' : '') + '</div>';
      }
    });
    html += speicherLeiste();
    if (b.alle) {
      html += '<details class="wm-alle"><summary>Bonus-Tipps aller</summary>' + b.alle.map(function (p) {
        var t = p.tipps || {};
        return '<div class="wm-tippzeile"><span>' + esc(p.name) + '</span><small>' + ['hf1', 'hf2', 'hf3', 'hf4'].map(function (k) { return t[k] ? esc(nachname(t[k])) : '–'; }).join(', ') + ' · WM: ' + (t.wm ? esc(nachname(t.wm)) : '–') + '</small></div>';
      }).join('') + '</details>';
    }
    return html + '</section>';
  }

  /* ---------- Tippspiel-Tabellen (Julius 13.12.: Charakter wie in gaengigen
     Tipprunden – Tippuebersicht, Gesamtuebersicht, dichte Tabelle) ---------- */
  /* Ergebnis: Sieger-Score gelb, Verlierer weiss (Julius 13.12.). */
  function ergHtml(m, klasse) {
    if (!m.erg) return '';
    var sa = m.fertig && m.sieger === m.a, sb = m.fertig && m.sieger === m.b;
    return '<span class="wm-erg' + (klasse ? ' ' + klasse : '') + '"><span class="' + (sa ? 'wm-sg' : '') + '">' + m.erg.a + '</span><i>:</i><span class="' + (sb ? 'wm-sg' : '') + '">' + m.erg.b + '</span></span>';
  }
  function kuerzel(n) {
    var t = String(n || '').trim().split(/\s+/);
    var w = t[t.length - 1] || '?';
    return esc(w.slice(0, 3).toUpperCase());
  }
  function quote(q) { return Number(q).toFixed(2).replace('.', ','); }
  /* Spieltage = Tage mit gewerteten Spielen, durchnummeriert ab 1. */
  function spieltage() {
    var s = W.stand, liste = [];
    D.tage.forEach(function (t) {
      var ms = s.spiele.filter(function (m) { return m.tag === t.tag && m.zaehlt; });
      if (ms.length) liste.push({ tag: t.tag, nr: liste.length + 1, spiele: ms.sort(function (x, y) { return (x.s === y.s ? 0 : x.s === 'N' ? -1 : 1) || (x.nr || 9) - (y.nr || 9); }) });
    });
    return liste;
  }
  function begonnen(m) { return m.start != null && m.start <= jetzt(); }
  /* Spieltag, dessen Punkte gerade "P" sind: der letzte, an dem schon gespielt wird. */
  function aktuellerSpieltag(st) {
    var akt = st[0] || null;
    st.forEach(function (x) { if (x.spiele.some(begonnen)) akt = x; });
    return akt;
  }
  /* Spalte B erst, wenn Bonuspunkte moeglich sind: ab dem ersten feststehenden
     Halbfinalisten (Julius 15.12.: vorher immer 0). */
  function mitBonus(rl) {
    var b = W.stand && W.stand.bonus;
    return !!((b && b.stand && ((b.stand.halbfinalisten || []).length || b.stand.weltmeister)) || (rl || []).some(function (z) { return z.bonusPunkte > 0; }));
  }
  function tippVon(m, id) {
    var ich = W.stand.ich;
    if (ich && id === ich.id && m.meinTipp) return { a: m.meinTipp.a, b: m.meinTipp.b, punkte: m.meinePunkte != null ? m.meinePunkte : null, vorl: !!m.punkteVorl };
    var t = (m.tipps || []).filter(function (x) { return x.id === id; })[0];
    return t || null;
  }
  function punkteAmTag(st, id) {
    if (!st) return 0;
    var p = 0;
    st.spiele.forEach(function (m) { var t = tippVon(m, id); if (t && t.punkte) p += t.punkte; });
    return p;
  }
  /* Plaetze vor dem aktuellen Spieltag -> Pfeil mit gewonnenen/verlorenen Plaetzen */
  function platzVorTag(rl, akt) {
    var alt = rl.map(function (z) { return { id: z.id, p: z.punkte - punkteAmTag(akt, z.id) }; });
    alt.sort(function (x, y) { return y.p - x.p; });
    var pl = {}, platz = 0;
    alt.forEach(function (z, i) { if (!i || z.p !== alt[i - 1].p) platz = i + 1; pl[z.id] = platz; });
    return pl;
  }
  function bewegung(alt, neu) {
    if (!alt || alt === neu) return '<span class="wm-bw"></span>';
    return alt > neu ? '<span class="wm-bw hoch">▲' + (alt - neu) + '</span>' : '<span class="wm-bw runter">▼' + (neu - alt) + '</span>';
  }
  function tagLabel(x) { return x ? x.nr + '. Spieltag · ' + wochentag(x.tag) + ' ' + kurzDatum(x.tag) : ''; }
  function blaettern(aktion, label, links, rechts) {
    return '<div class="wm-blatt"><button type="button" class="wm-bl" data-action="' + aktion + '" data-dir="-1"' + (links ? '' : ' disabled') + ' aria-label="Spieltag zurück">◀</button>' +
      '<b>' + label + '</b><button type="button" class="wm-bl" data-action="' + aktion + '" data-dir="1"' + (rechts ? '' : ' disabled') + ' aria-label="Spieltag vor">▶</button></div>';
  }

  /* ---------- Uebersicht: Tippuebersicht je Spieltag + Gesamtuebersicht ---------- */
  function htmlUeber() {
    var s = W.stand, ich = s.ich;
    if (W.quelle === 'offline' || !ich) return '<p class="wm-leer">Die Übersicht gibt es mit Konto und Netz.</p>';
    var rl = s.rangliste || [];
    var st = spieltage();
    if (!st.length || !rl.length) return '<p class="wm-leer">Noch keine Tipps zu zeigen.</p>';
    var art = W.ueArt || 'tag';
    var html = '<div class="wm-seg" role="tablist"><button type="button" role="tab" data-action="wm-ue-art" data-art="tag" class="' + (art === 'tag' ? 'an' : '') + '" aria-selected="' + (art === 'tag') + '">Tippübersicht</button>' +
      '<button type="button" role="tab" data-action="wm-ue-art" data-art="gesamt" class="' + (art === 'gesamt' ? 'an' : '') + '" aria-selected="' + (art === 'gesamt') + '">Gesamtübersicht</button></div>';
    if (art === 'gesamt') return html + htmlGesamt(st, rl);
    var akt = aktuellerSpieltag(st);
    var i = W.ueTag != null ? W.ueTag : st.indexOf(akt);
    if (i < 0 || i >= st.length) i = 0;
    W.ueTag = i;
    var x = st[i];
    html += blaettern('wm-ue-tag', tagLabel(x), i > 0, i < st.length - 1);
    var kopf = '<tr><th class="wm-fix wm-nm">Pos · Name</th>' + x.spiele.map(function (m) {
      return '<th class="wm-sp"><button type="button" data-action="wm-detail" data-id="' + m.id + '"><span class="' + (m.fertig && m.sieger === m.a ? 'wm-fett' : '') + '">' + kuerzel(m.a) + '</span><span class="' + (m.fertig && m.sieger === m.b ? 'wm-fett' : '') + '">' + kuerzel(m.b) + '</span>' +
        (m.erg ? ergHtml(m, 'klein') : '<span class="wm-zt">' + (m.zeit ? '' : 'ca. ') + esc(spielZeit(m)) + '</span>') + '</button></th>';
    }).join('') + '<th class="wm-zahl">P</th>' + (mitBonus(rl) ? '<th class="wm-zahl">B</th>' : '') + '<th class="wm-zahl wm-g">G</th></tr>';
    var zeilen = rl.map(function (z) {
      var p = punkteAmTag(x, z.id);
      return '<tr class="' + (z.id === ich.id ? 'ich' : '') + '"><td class="wm-fix wm-nm"><span class="wm-tp">' + z.platz + '.</span>' + esc(z.name) + '</td>' +
        x.spiele.map(function (m) {
          var t = tippVon(m, z.id);
          if (!t && !begonnen(m) && (m.getippt || []).indexOf(z.id) >= 0) return '<td class="wm-tc verdeckt" title="hat getippt">–:–</td>';
          if (!t) return '<td class="wm-tc leer">' + (begonnen(m) || z.id === ich.id ? '–' : '') + '</td>';
          var kl = (t.punkte > 0 ? (t.punkte >= D.punkte.exakt ? 'exakt' : 'treffer') : 'grau') + (t.vorl ? ' vorl' : '');
          return '<td class="wm-tc ' + kl + '"' + (t.vorl ? ' title="vorläufig, Spiel läuft"' : '') + '>' + t.a + ':' + t.b + (t.punkte > 0 ? '<sub>' + t.punkte + '</sub>' : '') + '</td>';
        }).join('') +
        '<td class="wm-zahl' + (p > 0 ? ' plus' : '') + '">' + p + '</td>' + (mitBonus(rl) ? '<td class="wm-zahl">' + (z.bonusPunkte || 0) + '</td>' : '') + '<td class="wm-zahl wm-g">' + z.punkte + '</td></tr>';
    }).join('');
    html += '<div class="wm-tscroll"><table class="wm-tabelle wm-tue">' + '<thead>' + kopf + '</thead><tbody>' + zeilen + '</tbody></table></div>';
    return html;
  }
  function htmlGesamt(st, rl) {
    var ich = W.stand.ich;
    var bis = st.filter(function (x) { return x.spiele.some(begonnen); });
    if (!bis.length) bis = st.slice(0, 1);
    var tp = bis.map(function (x) {
      var max = 0, je = {};
      rl.forEach(function (z) { var p = punkteAmTag(x, z.id); je[z.id] = p; if (p > max) max = p; });
      return { je: je, max: max };
    });
    var maxB = 0; rl.forEach(function (z) { if ((z.bonusPunkte || 0) > maxB) maxB = z.bonusPunkte; });
    var kopf = '<tr><th class="wm-fix wm-nm">Pos · Name</th>' + bis.map(function (x) { return '<th class="wm-zahl" title="' + esc(tagLabel(x)) + '">' + x.nr + '</th>'; }).join('') +
      (mitBonus(rl) ? '<th class="wm-zahl">B</th>' : '') + '<th class="wm-zahl wm-g">G</th></tr>';
    var zeilen = rl.map(function (z) {
      return '<tr class="' + (z.id === ich.id ? 'ich' : '') + '"><td class="wm-fix wm-nm"><span class="wm-tp">' + z.platz + '.</span>' + esc(z.name) + '</td>' +
        tp.map(function (t) { var p = t.je[z.id]; return '<td class="wm-zahl' + (p && p === t.max ? ' wm-tagsieg' : '') + '">' + p + '</td>'; }).join('') +
        (mitBonus(rl) ? '<td class="wm-zahl' + (maxB && z.bonusPunkte === maxB ? ' wm-tagsieg' : '') + '">' + (z.bonusPunkte || 0) + '</td>' : '') + '<td class="wm-zahl wm-g">' + z.punkte + '</td></tr>';
    }).join('');
    return '<div class="wm-tscroll"><table class="wm-tabelle">' + '<thead>' + kopf + '</thead><tbody>' + zeilen + '</tbody></table></div>' +
      '<p class="wm-klein">Punkte je Spieltag, ' + (mitBonus(rl) ? 'B = Bonus, ' : '') + 'G = gesamt. Gelb = Tagessieger.</p>';
  }

  /* ---------- Tabelle (Rangliste) ---------- */
  function htmlRang() {
    var s = W.stand, ich = s.ich;
    if (W.quelle === 'offline' || !ich) return '<p class="wm-leer">Die Tabelle gibt es mit Konto und Netz.</p>';
    var rl = s.rangliste || [];
    var t = s.topf || { summe: 0, bezahlt: 0, teilnehmer: 0, platz1: 0, platz2: 0 };
    var html = '<section class="wm-topf"><div><small>Topf</small><b>' + euro(t.summe) + '</b><span>' + t.teilnehmer + ' Mitspieler × ' + euro(D.einsatz) + '</span></div>' +
      '<div><small>1. Platz</small><b>' + euro(t.platz1) + '</b></div><div><small>2. Platz</small><b>' + euro(t.platz2) + '</b><span>Einsatz zurück</span></div></section>';
    if (!rl.length) return html + '<p class="wm-leer">Noch niemand dabei. Sei die oder der Erste!</p>';
    var st = spieltage(), akt = aktuellerSpieltag(st), vorTag = platzVorTag(rl, akt);
    var vorher = W.platzVorher || {};
    html += '<p class="wm-tkopf">' + (akt ? 'P = Punkte am ' + esc(tagLabel(akt)) : '') + '</p>';
    html += '<div class="wm-rang" id="wm-rang"><div class="wm-rz wm-rkopf" aria-hidden="true"><span class="wm-pl">Pos</span><span class="wm-bw">+/-</span><span class="wm-rn">Name</span>' +
      '<span class="wm-zahl">P</span>' + (mitBonus(rl) ? '<span class="wm-zahl">B</span>' : '') + '<span class="wm-zahl wm-g">G</span></div>' + rl.map(function (z, i) {
      var alt = vorher[z.id];
      var p = punkteAmTag(akt, z.id);
      return '<div class="wm-rz' + (z.id === ich.id ? ' ich' : '') + (z.platz === 1 ? ' erster' : '') + '" data-rang-id="' + esc(z.id) + '" data-alt="' + (alt && alt !== z.platz ? alt : '') + '" data-index="' + i + '">' +
        '<span class="wm-pl">' + z.platz + '.</span>' + bewegung(vorTag[z.id], z.platz) +
        '<span class="wm-rn"><b>' + esc(z.name) + '</b>' +
        '<small>' + z.exakt + '× exakt' + (z.livePunkte ? ' · <em class="wm-live-p">+' + z.livePunkte + ' live</em>' : '') + (z.gewinn ? ' · <em>' + euro(z.gewinn) + '</em>' : '') + '</small></span>' +
        '<span class="wm-zahl' + (p > 0 ? ' plus' : '') + '">' + p + '</span>' + (mitBonus(rl) ? '<span class="wm-zahl">' + (z.bonusPunkte || 0) + '</span>' : '') + '<span class="wm-zahl wm-g">' + z.punkte + '</span></div>';
    }).join('') + '</div>';
    if (s.bonus && s.bonus.stand && s.bonus.stand.halbfinalisten.length) {
      html += '<p class="wm-klein">Halbfinalisten bisher: ' + s.bonus.stand.halbfinalisten.map(esc).join(', ') + (s.bonus.stand.weltmeister ? ' · Weltmeister: <b>' + esc(s.bonus.stand.weltmeister) + '</b>' : '') + '</p>';
    }
    html += '<p class="wm-klein">P = Punkte am Spieltag, ' + (mitBonus(rl) ? 'B = Bonus, ' : '') + 'G = gesamt. Laufende Spiele zählen vorläufig mit („+2 live“), endgültig mit dem Endergebnis. Gleichstand: zuerst mehr exakte Tipps, dann richtiger Weltmeister, dann mehr richtige Halbfinalisten. Teilen sich mehrere Platz 1, teilen sie den ganzen Topf.</p>';
    return html;
  }

  /* Platzwechsel animieren (FLIP): die Zeilen starten an ihrem alten Platz
     und gleiten an den neuen. */
  function rangAnimieren() {
    var box = $('wm-rang');
    if (!box) return;
    var reduziert = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var zeilen = box.querySelectorAll('.wm-rz');
    var hoehe = zeilen.length ? zeilen[0].getBoundingClientRect().height + 6 : 0;
    var bewegt = false;
    zeilen.forEach(function (z) {
      var alt = Number(z.getAttribute('data-alt')), neu = Number(z.getAttribute('data-index')) + 1;
      if (!alt) return;
      /* alter Platz -> ungefaehre alte Zeile */
      var d = (Math.min(alt, zeilen.length) - neu) * hoehe;
      if (!d) { z.classList.add('wm-blitz'); return; }
      bewegt = true;
      if (reduziert) { z.classList.add('wm-blitz'); return; }
      z.style.transition = 'none';
      z.style.transform = 'translateY(' + d + 'px)';
      z.classList.add('wm-blitz');
    });
    if (!bewegt || reduziert) return platzMerken();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        setTimeout(function () {
          zeilen.forEach(function (z) {
            if (!z.style.transform) return;
            z.style.transition = 'transform .8s cubic-bezier(.2,.9,.2,1)';
            z.style.transform = '';
          });
          if (api.tonAn() && window.DartSound && window.DartSound.klick) window.DartSound.klick();
        }, 350);
      });
    });
    platzMerken();
  }
  function platzMerken() {
    var rl = W.stand && W.stand.rangliste;
    if (!rl || !rl.length) return;
    var m = {};
    rl.forEach(function (z) { m[z.id] = z.platz; });
    schreib(K_PLATZ, JSON.stringify(m));
  }

  /* ---------- Regeln ---------- */
  function htmlRegeln() {
    var P = D.punkte;
    return '<section class="wm-block wm-regeln"><h2>So läuft das Tippspiel</h2>' +
      '<h3>Tippen</h3><ul><li>Jede Begegnung ab dem ' + zeitText(D.tippStart) + ' wird exakt in Sätzen getippt, z. B. 3:1.</li>' +
      '<li><b>Alle Spiele bis zum Finale sind von Anfang an tippbar</b>, auch wenn die Spieler noch nicht feststehen („tbd“). Du tippst dann auf die Seite im Turnierbaum (links oder rechts): Der Tipp gilt für den Spieler, der dort ankommt. Im Spiel steht, wer das sein kann. Ändern geht bis zum Tipp-Schluss. Hat ein Spiel noch keinen Termin, ist spätestens zu Beginn seines Spieltags bzw. der Runde Schluss.</li>' +
      '<li>Tipp auswählen und mit <b>„Tipps speichern“</b> abschicken. Gezählt wird nur, was gespeichert ist. Bis zum Tipp-Schluss kannst du jeden Tipp ändern oder löschen.</li>' +
      '<li><b>Tipp-Schluss ist der Anwurf des jeweiligen Spiels</b>: die offizielle PDC-Zeit, sonst die geplante Zeit aus den Live-Daten oder die geschätzte (Session-Beginn plus eine Stunde je Spiel davor), je nachdem was früher ist. Jedes Spiel lässt sich bis kurz vor seinem eigenen Anwurf tippen und ändern. Beginnt ein Spiel früher, ist es ab dem ersten Live-Stand gesperrt. Gesperrt wird auf dem Server nach Serverzeit, auch für Admins und nachgereichte Tipps aus offenen Fenstern.</li>' +
      '<li>Ein Tipp, der zum Tipp-Schluss noch nicht gespeichert ist, verfällt. Ab dem Tipp-Schluss nimmt der Server nichts mehr an, auch nicht aus einem offenen Fenster oder von einem zweiten Gerät.</li>' +
      '<li>Fremde Tipps sind bis zum Tipp-Schluss für niemanden sichtbar, danach für alle.</li>' +
      '<li>Während ein Spiel läuft, gibt es vorläufige Punkte: ' + P.sieger + ' für alle, die auf den gerade nach Sätzen Führenden getippt haben, bei Gleichstand 0. Sie laufen in Übersicht und Tabelle mit. Mit dem Endergebnis gelten die echten Punkte.</li>' +
      '<li>Wird ein Spiel verlegt, bleibt der Tipp-Schluss beim ursprünglichen Termin. Eine begonnene Session kann nicht auf später verlegt werden.</li>' +
      '<li>Wird eine ganze Session vorgezogen, ist sie ab dem ersten Stand gesperrt. Der Tipp-Schluss liegt nie nach dem tatsächlichen Start.</li>' +
      '<li>Es zählt immer die Uhr des Servers, nie die Uhr deines Handys.</li>' +
      '<li>Kein Tipp abgegeben: 0 Punkte, Nachtragen geht nicht. Niemand kann Tipps anderer eintragen oder ändern.</li>' +
      '<li>Spiele vor dem ' + zeitText(D.tippStart) + ' zählen für niemanden.</li></ul>' +
      '<h3>Punkte</h3><ul><li><b>' + P.exakt + '</b> – exaktes Ergebnis</li>' +
      '<li><b>' + P.sieger + '</b> – richtiger Sieger</li><li><b>0</b> – falscher Sieger oder kein Tipp</li>' +
      '<li>Gewertet wird das offizielle Endergebnis der PDC. Gibt ein Spieler während des Spiels auf, zählt das Ergebnis, das die PDC wertet.</li>' +
      '<li>Fällt ein Spiel aus oder geht kampflos an einen Spieler (Walkover), zählt es für niemanden.</li></ul>' +
      '<h3>Bonus</h3><ul><li>Je ein Halbfinalist pro Turnierviertel: <b>+' + P.halbfinalist + '</b> pro richtigem.</li><li>Weltmeister: <b>+' + P.weltmeister + '</b>.</li><li>Bonus-Tipps gehen nur bis zum Abschluss der ersten Runde, also bis zum Anwurf von Runde 2 am <b>' + zeitText(D.bonusSchluss) + '</b>. Danach sind sie gesperrt (auch auf dem Server) und für alle sichtbar.</li></ul>' +
      '<h3>Einsatz und Gewinn</h3><ul><li>Einsatz ' + euro(D.einsatz) + ' per PayPal an die Mannschaftskasse. Die App bewegt kein Geld.</li>' +
      '<li>Platz 1 bekommt den Topf abzüglich ' + euro(D.einsatz) + ', Platz 2 bekommt seinen Einsatz zurück. Jeder, der mittippt, zahlt den Einsatz; abgehakt wird nichts.</li>' +
      '<li>Gleichstand bei den Punkten: zuerst zählen mehr exakte Tipps, dann der richtige Weltmeister, dann mehr richtige Halbfinalisten.</li>' +
      '<li>Bleibt es danach gleich: Mehrere Erste teilen sich den ganzen Topf, einen Platz 2 gibt es dann nicht. Mehrere Zweite teilen sich den einen Einsatz. Geteilt wird auf 50 Cent abgerundet, der Rest bleibt in der Kasse.</li>' +
      '<li>Einstieg geht bis zum ' + zeitText(D.bonusSchluss) + '. Verpasste Spiele zählen 0 Punkte. Wer schon getippt hat, bleibt bis zum Ende dabei; ein Ausstieg mit Rückzahlung ist nicht vorgesehen.</li></ul>' +
      '<h3>Ergebnisse</h3><ul><li>Die Ergebnisse kommen automatisch (live und nach jeder Session aus dem offiziellen Ergebnis). Nur der Betreiber kann im Notfall korrigieren; jede Änderung wird mit Zeit und Person protokolliert, die Punkte werden sofort neu gerechnet. Das Protokoll unten sehen alle Mitspieler.</li>' +
      '<li>Während der Sessions zeigt die App, wenn verfügbar, den Live-Stand in Sätzen und Legs (ohne Gewähr). Gewertet wird immer das offizielle Endergebnis. Quoten sind nur zur Info und ohne Gewähr.</li></ul>' +
      '<h3>Mitspielen ohne Mannschaft</h3><ul><li>Wer per Tippspiel-Link kommt, sieht nur den WM-Bereich. Gespeichert werden Name, E-Mail und die Tipps; das Konto lässt sich jederzeit löschen.</li></ul>' +
      '<p class="wm-klein">Okki Liga ist ein privates Tippspiel unter Freunden und hat nichts mit dem Veranstalter der WM zu tun.</p></section>' +
      htmlProtokoll();
  }
  /* Protokoll: jede Eintragung, Korrektur, Verlegung und jeder Ausfall, mit Zeit und Person. */
  function htmlProtokoll() {
    var html = '<section class="wm-block wm-protokoll"><h3>Protokoll der Ergebnisse</h3>';
    if (!W.protokoll) return html + '<p class="wm-klein">Wer hat wann welches Ergebnis eingetragen oder geändert? Hier steht alles, auch jeder Eingriff von Hand.</p>' +
      '<button type="button" class="wm-knopf leise" data-action="wm-protokoll"' + (W.protokollLaedt ? ' disabled' : '') + '>' + (W.protokollLaedt ? 'Lädt …' : 'Protokoll zeigen') + '</button></section>';
    if (!W.protokoll.length) return html + '<p class="wm-klein">Noch keine Einträge.</p></section>';
    return html + '<div class="wm-prot-liste">' + W.protokoll.map(function (e) {
      var d = new Date(e.at);
      return '<div class="wm-prot' + (e.hand ? ' hand' : '') + '"><span class="wm-prot-zeit">' + kurzDatum(d.toISOString().slice(0, 10)) + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + '</span>' +
        '<span class="wm-prot-was"><b>' + esc(e.art) + '</b> ' + esc(e.text) + '<small>' + esc(e.paarung) + '</small></span><span class="wm-prot-von">' + esc(e.von) + '</span></div>';
    }).join('') + '</div></section>';
  }

  /* ---------- Anleitung „Zum Home-Bildschirm“ (Julius 14.12.) ---------- */
  function istIos() {
    var ua = navigator.userAgent || '';
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }
  function istAndroid() { return /Android/.test(navigator.userAgent || ''); }
  function alsApp() {
    try { return !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)); } catch (e) { return false; }
  }
  var TEILEN = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  /* immer: auch nach "Erledigt" (in den Einstellungen) zeigen. */
  function htmlHomeAnleitung(immer) {
    if (alsApp() || !(istIos() || istAndroid())) return '';
    if (!immer && lies(K_HOME) === '1') return '';
    var ipad = istIos() && !/iPhone|iPod/.test(navigator.userAgent || '');
    var schritte = istIos()
      ? ['In <b>Safari</b> auf ' + TEILEN + ' <b>Teilen</b> tippen (' + (ipad ? 'oben rechts' : 'unten in der Mitte') + ').', 'Nach unten scrollen und <b>„Zum Home-Bildschirm“</b> wählen.', 'Oben rechts auf <b>Hinzufügen</b> tippen. Fertig: Okki liegt jetzt wie eine App auf dem Home-Bildschirm.']
      : ['Oben rechts auf <b>⋮</b> (Menü) tippen.', '<b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b> wählen.', 'Mit <b>Installieren</b> bestätigen. Fertig: Okki liegt jetzt wie eine App auf dem Startbildschirm.'];
    return '<section class="wm-block wm-home"><h3>Okki auf den Home-Bildschirm</h3>' +
      '<p class="wm-klein">Dann öffnest du das Tippspiel mit einem Tipp' + (istIos() ? ' und bekommst Push-Erinnerungen' : '') + '.</p>' +
      '<ol>' + schritte.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>' +
      (immer ? '' : '<button type="button" class="wm-knopf leise" data-action="wm-home-zu">Erledigt</button>') + '</section>';
  }

  /* ---------- Einstellungen (Zahnrad) ---------- */
  function htmlEinst() {
    var tonAus = lies(K_TON) === '0';
    return '<button type="button" class="wm-zurueck-text" data-action="wm-einst">' + PFEIL + '<span>Fertig</span></button>' +
      '<section class="wm-block"><h2>WM-Einstellungen</h2>' +
      '<label class="wm-check"><input type="checkbox" data-action="wm-ton"' + (tonAus ? '' : ' checked') + '> Sound beim Start</label>' +
      '<div class="wm-knoepfe"><button type="button" class="wm-knopf leise" data-action="wm-intro-nochmal">Intro abspielen</button>' +
      '<button type="button" class="wm-knopf leise" data-action="wm-erkl-nochmal">Erklärung zeigen</button>' +
      (konto() ? '<button type="button" class="wm-knopf leise" data-action="nav" data-screen="einst">Konto und App-Einstellungen</button>' : '') + '</div></section>' +
      htmlErinnerungEinst() + htmlMitspielerEinst() + htmlTestmailEinst() + htmlLiveEinst() + htmlNotkorrektur();
  }
  /* Erinnerung 3 Std. vor jeder Session, wenn Tipps fehlen: per Mail und/oder Push. */
  function htmlErinnerungEinst() {
    var ich = W.stand && W.stand.ich;
    if (!ich || !ich.dabei || !ich.erinnerung) return '';
    var k = window.DartKonto;
    var pushGeht = !!(k && k.pushMoeglich && k.pushMoeglich());
    if (pushGeht && W.pushHier === undefined && k.pushHier) {
      W.pushHier = null;
      k.pushHier().then(function (x) { W.pushHier = x; if (W.einst) zeichnen(); }, function () { W.pushHier = false; if (W.einst) zeichnen(); });
    }
    var pushAn = ich.erinnerung.push && W.pushHier === true;
    return '<section class="wm-block"><h2>Erinnerungen</h2><p class="wm-klein">3 Stunden vor jeder Session, wenn dir dort noch Tipps fehlen.</p>' +
      '<label class="wm-check"><input type="checkbox" data-action="wm-er-mail"' + (ich.erinnerung.mail ? ' checked' : '') + '> per Mail</label>' +
      (pushGeht ? '<label class="wm-check"><input type="checkbox" data-action="wm-er-push"' + (pushAn ? ' checked' : '') + (W.pushHier === null || W.pushLaeuft ? ' disabled' : '') + '> per Push auf diesem Gerät</label>'
        : '<p class="wm-klein">Push geht auf diesem Gerät nicht' + (istIos() ? ' – am iPhone/iPad erst, wenn die App auf dem Home-Bildschirm liegt (siehe unten).' : '.') + '</p>') +
      '</section>' + htmlHomeAnleitung(true);
  }
  function htmlTestmailEinst() {
    var ich = W.stand && W.stand.ich;
    if (!ich || !ich.betreiber) return '';
    return '<section class="wm-block"><h2>Mails testen (nur Betreiber)</h2><p class="wm-klein">Schickt dir die Erinnerung (mit der nächsten Session) und die Info zu einer neuen Anmeldung – nur an deine eigene Adresse.</p>' +
      '<button type="button" class="wm-knopf leise" data-action="wm-testmail"' + (W.testmailLaeuft ? ' disabled' : '') + '>' + (W.testmailLaeuft ? 'Wird geschickt …' : W.testmailOk ? 'Geschickt ✓ – nochmal' : 'Testmails an mich') + '</button></section>';
  }
  /* Notweg nur fuer den Betreiber, falls PDC-Import und Live-Abgleich ausfallen.
     Nie in der Spielansicht; jeder Eingriff steht im Protokoll fuer alle. */
  function htmlNotkorrektur() {
    var ich = W.stand && W.stand.ich;
    if (!ich || !ich.betreiber) return '';
    var opts = W.stand.spiele.filter(function (m) { return m.a && m.b; }).map(function (m) {
      return '<option value="' + m.id + '"' + (W.nkSpiel === m.id ? ' selected' : '') + '>' + (m.tag ? kurzDatum(m.tag) + ' ' : '') + esc(m.a) + ' – ' + esc(m.b) + (m.erg ? ' (' + m.erg.a + ':' + m.erg.b + (m.live ? ' live' : '') + ')' : '') + '</option>';
    }).join('');
    var m = W.nkSpiel ? spiel(W.nkSpiel) : null;
    return '<section class="wm-block"><h2>Notkorrektur (nur Betreiber)</h2><p class="wm-klein">Ergebnisse kommen automatisch. Nur falls Import und Live-Daten ausfallen. Jeder Eingriff steht für alle sichtbar im Protokoll.</p>' +
      '<label class="wm-feld">Spiel<select id="wm-nk" data-action="wm-nk"><option value="">– wählen –</option>' + opts + '</select></label></section>' +
      (m ? htmlPflege(m) : '');
  }
  /* Nur Admins: wer spielt mit, seit wann, über wessen Einladung (gegen Doppelkonten). */
  function htmlMitspielerEinst() {
    var l = W.stand && W.stand.mitspieler;
    if (!l) return '';
    return '<section class="wm-block"><h2>Mitspieler (' + l.length + ')</h2><p class="wm-klein">Wer über welchen Einladungslink kam. Sieht nur ein Admin.</p>' +
      l.slice().sort(function (a, b) { return String(a.seit).localeCompare(String(b.seit)); }).map(function (x) {
        return '<div class="wm-tippzeile"><span>' + esc(x.name) + (x.gast ? ' <small class="wm-gast-tag">Gast</small>' : '') + '</span><small>' +
          (x.einladung ? 'Einladung von ' + esc(x.einladung) : x.gast ? 'Gast-Code' : 'Mannschaft') + (x.seit ? ' · seit ' + kurzDatum(String(x.seit).slice(0, 10)) : '') + '</small></div>';
      }).join('') + '</section>';
  }

  /* Nur Betreiber: Schlüssel für Live-Stände (Bzzoiro). Der Server gibt ihn nie zurück. */
  function htmlLiveEinst() {
    var ich = W.stand && W.stand.ich;
    if (!ich || !ich.betreiber) return '';
    var st = W.liveSt;
    if (!st && !W.liveLaedt && window.DartKonto) {
      W.liveLaedt = true;
      window.DartKonto.ruf('GET', '/api/wm/live').then(function (d) { W.liveSt = d; W.liveLaedt = false; zeichnen(); }, function () { W.liveLaedt = false; });
    }
    var zeile = !st ? 'Status wird geladen …' :
      st.gesetzt ? 'Schlüssel hinterlegt seit ' + esc(new Date(st.seit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })) + '.' +
        (st.letzteAbfrage ? ' Letzte Abfrage ' + esc(new Date(st.letzteAbfrage).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })) + ' Uhr, ' + st.letzteLive + ' WM-Spiel(e) live, ' + st.anfragenHeute + ' Anfragen heute.' : ' Abgefragt wird nur während der Sessions.') +
        (st.letzterFehler ? ' <b class="wm-fehler-text">' + esc(st.letzterFehler) + '</b>' : '') +
        (st.pruefung ? (st.pruefung.ok ? ' <b class="wm-gold">Prüfung: Schlüssel gültig, ' + (st.pruefung.wm ? 'WM gefunden (' + esc(st.pruefung.wm) + ').' : 'aber keine WM in der Turnierliste (' + st.pruefung.turniere + ' Turniere).') + '</b>' : ' <b class="wm-fehler-text">Prüfung: ' + esc(st.pruefung.fehler) + '</b>') : '')
      : 'Kein Schlüssel hinterlegt, Live-Stände sind aus.';
    return '<section class="wm-block"><h2>Live-Stände (nur Betreiber)</h2>' +
      '<p class="wm-klein">Mit einem Schlüssel von Bzzoiro Sports Data holt der Server während der Sessions alle 90 Sekunden Sätze und Legs. Der Schlüssel bleibt auf dem Server und wird nirgends angezeigt.</p>' +
      '<p class="wm-klein">' + zeile + '</p>' +
      '<div class="wm-felder"><label>API-Schlüssel<input id="wm-live-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (st && st.gesetzt ? 'neuen Schlüssel einfügen' : 'Schlüssel einfügen') + '"></label></div>' +
      '<div class="wm-knoepfe"><button type="button" class="wm-knopf" data-action="wm-live-key">Speichern</button>' +
      (st && st.gesetzt ? '<button type="button" class="wm-knopf leise" data-action="wm-live-key-weg">Schlüssel löschen</button>' : '') + '</div></section>';
  }

  /* ---------- Erklaerung beim ersten Oeffnen ---------- */
  var SCHEIBE = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56" fill="#03170e" stroke="#24633b" stroke-width="2"/>' +
    '<circle cx="60" cy="60" r="44" fill="none" stroke="#f2e600" stroke-width="7"/><circle cx="60" cy="60" r="30" fill="none" stroke="#f6faf3" stroke-width="4"/>' +
    '<circle cx="60" cy="60" r="16" fill="none" stroke="#8ee05a" stroke-width="7"/><circle cx="60" cy="60" r="5" fill="#ff6b6f"/>' +
    '<g class="wm-erkl-pfeil"><path d="M62 58 L104 16" stroke="#f6faf3" stroke-width="4" stroke-linecap="round"/><path d="M98 10 L112 6 L108 20 Z" fill="#f2e600"/></g></svg>';
  var ERKL = [
    ['Ally Pally ruft', 'Jeden Tag Darts', 'Alle Spiele, alle Ergebnisse, nach jeder Session mit Average, 180ern und Checkouts. Tage wischen, Spiel antippen, mitfiebern.',
      '<div class="wm-erkl-bild scheibe">' + SCHEIBE + '</div>'],
    ['Dein Tipp, dein Ruhm', 'Sätze tippen', 'Tipp jedes Spiel ab ' + kurzDatum(D.tippStart.slice(0, 10)) + ' bis zum Anwurf, auf Wunsch schon jetzt bis zum Finale. Dazu vier Halbfinalisten und den Weltmeister. Einsatz ' + euro(D.einsatz) + ', Game on.',
      '<div class="wm-erkl-bild chips"><span>3:0</span><span class="an">3:1</span><span>3:2</span></div>'],
    ['Um den Topf', 'Punkte jagen', 'Platz 1 räumt den Topf ab (minus ' + euro(D.einsatz) + '), Platz 2 kriegt den Einsatz zurück. Wer am Ende oben steht, hat ein Jahr lang recht.',
      '<div class="wm-erkl-bild werte"><b><i>' + D.punkte.exakt + '</i>exakt</b><b><i>' + D.punkte.sieger + '</i>Sieger</b><b><i>+' + D.punkte.halbfinalist + '</i>je HF</b><b><i>+' + D.punkte.weltmeister + '</i>Weltmeister</b></div>']
  ];
  function htmlSorry() {
    return '<div class="wm-erkl" role="dialog" aria-modal="true" aria-label="Entschuldigung zum Spielplan vom 23.12."><div class="wm-erkl-karte">' +
      '<div class="wm-erkl-kopf"><span>In eigener Sache</span></div>' +
      '<h2>Sorry!</h2><p>Am 23.12. stand der Spielplan in der falschen Reihenfolge: Abendspiele standen am Nachmittag, und zwei Spiele waren zu früh gesperrt. Das ist behoben, Reihenfolge und Uhrzeiten stimmen wieder.</p>' +
      '<p>Schau bitte kurz, ob deine offenen Tipps passen.</p>' +
      '<button type="button" class="wm-knopf" data-action="wm-sorry-zu">Alles klar</button></div></div>';
  }
  function htmlErkl() {
    var i = W.erkl - 1, x = ERKL[i];
    var letzte = i === ERKL.length - 1;
    var punkte = ERKL.map(function (_, j) { return '<i class="' + (j === i ? 'an' : '') + '"></i>'; }).join('');
    var dabei = W.stand && W.stand.ich && W.stand.ich.dabei;
    return '<div class="wm-erkl" role="dialog" aria-modal="true" aria-label="So funktioniert der WM-Bereich"><div class="wm-erkl-karte" data-schritt="' + (i + 1) + '">' +
      '<div class="wm-erkl-kopf"><span>' + (i + 1) + '/' + ERKL.length + ' · ' + esc(x[0]) + '</span><button type="button" class="wm-link" data-action="wm-erkl-zu">Überspringen</button></div>' +
      x[3] + '<h2>' + esc(x[1]) + '</h2><p>' + esc(x[2]) + '</p><div class="wm-punkte">' + punkte + '</div>' +
      (letzte && !dabei && W.stand && W.stand.ich && W.stand.ich.darfBeitreten ? '<button type="button" class="wm-knopf" data-action="wm-erkl-dabei">Ich bin dabei</button>' : '') +
      '<button type="button" class="wm-knopf' + (letzte && !dabei ? ' leise' : '') + '" data-action="' + (letzte ? 'wm-erkl-zu' : 'wm-erkl-weiter') + '">' + (letzte ? (!dabei && W.stand && W.stand.ich && W.stand.ich.darfBeitreten ? 'Erst mal nur zuschauen' : 'Game on') : 'Weiter') + '</button>' +
      '</div></div>';
  }

  /* ---------- Zeichnen ---------- */
  function zeichnen(vonLaden) {
    var box = $('wm-inhalt');
    if (!box || !W.aktiv) return;
    /* Waehrend jemand tippt (Ergebnis-Felder), nicht unter dem Finger neu zeichnen. */
    var fokus = document.activeElement;
    if (vonLaden && fokus && box.contains(fokus) && /INPUT|SELECT|TEXTAREA/.test(fokus.tagName)) return;
    if (!W.stand) cacheLaden();
    entwuerfePruefen();
    sperrUhrStellen();
    var tabs = $('wm-tabs');
    if (tabs) tabs.querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', !W.einst && b.getAttribute('data-tab') === W.tab); });
    var sub = $('wm-sub');
    if (sub) sub.textContent = W.quelle === 'server' ? 'Stand ' + new Date(W.geladenAm).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : W.quelle === 'cache' ? 'letzter Stand' : '';
    var rangVorher = null;
    if (W.tab === 'rang' && !W.einst && !W.detail) {
      try { rangVorher = JSON.parse(lies(K_PLATZ) || 'null'); } catch (e) { rangVorher = null; }
      W.platzVorher = rangVorher;
    }
    var html = (W.fehler ? '<p class="wm-fehler">' + esc(W.fehler) + '</p>' : '') +
      (W.meldung ? '<p class="wm-fehler" role="alert">' + esc(W.meldung) + ' <button type="button" class="wm-link" data-action="wm-meldung-zu">OK</button></p>' : '');
    if (!W.einst && !W.detail && (W.tab === 'plan' || W.tab === 'tipp')) html += htmlHomeAnleitung(false);
    if (W.einst) html += htmlEinst();
    else if (W.detail) html += htmlDetail();
    else if (W.tab === 'tipp') html += htmlTipp();
    else if (W.tab === 'rang') html += htmlRang();
    else if (W.tab === 'ueber') html += htmlUeber();
    else if (W.tab === 'regeln') html += htmlRegeln();
    else html += htmlPlan();
    if (W.erkl) html += htmlErkl();
    else if (W.sorry && W.stand && W.stand.ich && W.stand.ich.dabei) html += htmlSorry();
    var tageScroll = $('wm-tage') ? $('wm-tage').scrollLeft : null;
    box.innerHTML = html;
    var leiste = $('wm-tage');
    if (leiste) {
      if (tageScroll !== null && !W.tagNeu) leiste.scrollLeft = tageScroll;
      else {
        var an = leiste.querySelector('.an');
        if (an) leiste.scrollLeft = an.offsetLeft - leiste.clientWidth / 2 + an.offsetWidth / 2;
      }
      W.tagNeu = false;
    }
    if (W.tab === 'rang' && !W.einst && !W.detail) rangAnimieren();
    /* Ergebnis-Flip nur einmal zeigen */
    if (Object.keys(W.neuFertig).length) setTimeout(function () { W.neuFertig = {}; }, 1500);
    /* Nach einem Tipp direkt zum naechsten Spiel */
    if (W.naechster) {
      var nx = $(W.naechster); W.naechster = null;
      if (nx) {
        try { nx.focus({ preventScroll: true }); } catch (e) { nx.focus(); }
        nx.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
    /* Offene Auswahl: passt sie nicht unter das Feld, klappt sie nach oben. */
    var popEl = box.querySelector('.wm-tz-pop');
    if (popEl) {
      var leiste = box.querySelector('.wm-speichern');
      var unten = window.innerHeight - (leiste ? leiste.getBoundingClientRect().height + 16 : 0) - (window.innerWidth < 700 ? 76 : 0);
      var pr = popEl.getBoundingClientRect(), feldR = popEl.parentNode.getBoundingClientRect();
      if (pr.bottom > unten && feldR.top - pr.height > 70) popEl.classList.add('oben');
    }
  }

  /* Zum naechsten Tipp-Schluss (oder Bonus-Schluss) neu zeichnen, damit ein
     gesperrtes Spiel sofort gesperrt aussieht, auch ohne Neuladen. */
  function sperrUhrStellen() {
    if (W.sperrUhr) { clearTimeout(W.sperrUhr); W.sperrUhr = null; }
    if (!W.stand || !W.aktiv) return;
    var t = jetzt(), naechste = Infinity;
    W.stand.spiele.forEach(function (m) { if (m.start != null && m.start > t && m.start < naechste) naechste = m.start; });
    var bs = Date.parse(D.bonusSchluss);
    if (bs > t && bs < naechste) naechste = bs;
    if (naechste === Infinity) return;
    W.sperrUhr = setTimeout(function () {
      W.sperrUhr = null;
      var f = document.activeElement;
      if (f && f.blur && /SELECT|INPUT/.test(f.tagName)) f.blur();
      zeichnen(); laden(true);
    }, Math.min(naechste - t + 500, 3600e3));
  }

  function betreten() {
    if (W.aktiv) return;
    W.aktiv = true;
    W.tagNeu = true;
    cacheLaden();
    laden(true);
    /* Startet die App direkt im WM-Bereich (Tippspiel-Konto), ist das Konto beim Betreten
       oft noch nicht da: sofort nachladen, sobald es da ist, statt erst mit dem Takt. */
    if (!konto()) kontoWarten(0);
    /* Laeuft ein Spiel, alle 20 s neu laden (Live-Stand), sonst jede Minute. */
    if (!W.timer) W.timer = setInterval(function () {
      if (!W.aktiv || document.hidden) return;
      if (liveSpiele().length || Date.now() - W.geladenAm >= TAKT) laden(true);
    }, 20000);
    if (lies(K_ERKL) !== '1' && !W.erkl) W.erkl = 1;
    W.sorry = !W.erkl && lies(K_ERKL) === '1' && lies(K_SORRY) !== '1' && Date.now() < SORRY_BIS;
  }
  function kontoWarten(n) {
    if (!W.aktiv || n > 60 || W.quelle === 'server') return;
    if (konto()) { laden(true); return; }
    setTimeout(function () { kontoWarten(n + 1); }, 250);
  }
  function verlassen() {
    if (!W.aktiv) return;
    W.aktiv = false;
    if (W.timer) { clearInterval(W.timer); W.timer = null; }
    W.einst = false; W.bonusWahl = null; W.meldung = '';
  }
  document.addEventListener('visibilitychange', function () { if (W.aktiv && !document.hidden) laden(true); });

  function render(aktiv) {
    if (!aktiv) { verlassen(); return; }
    /* Aus der Erinnerungs-Mail (#wm): gleich ins Tippen. */
    if (window.__wmStartTab) { W.tab = window.__wmStartTab; W.detail = null; W.einst = false; window.__wmStartTab = null; }
    var lk = $('wm-logo-kopf');
    if (lk && !lk.firstChild) { var im = new Image(); im.src = LOGO; im.alt = ''; im.decoding = 'async'; lk.appendChild(im); }
    betreten();
    zeichnen();
  }

  /* ---------- Eingangs-Animation ---------- */
  var DART_SVG = '<svg width="170" height="34" viewBox="0 0 170 34" aria-hidden="true"><path d="M0 17 L30 15 L30 19 Z" fill="#d9d4e3"/><rect x="30" y="12" width="44" height="10" rx="3" fill="#9a93a8"/><path d="M36 12v10M42 12v10M48 12v10M54 12v10M60 12v10" stroke="#6d6680" stroke-width="2"/><rect x="74" y="14.5" width="40" height="5" rx="2" fill="#e5484d"/><path d="M108 17 L170 0 L150 17 L170 34 Z" fill="#f2e600"/></svg>';

  function sound() {
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) { /* egal */ }
    var ac = W.ac || (W.ac = new C());
    if (ac.resume) ac.resume();
    var t = ac.currentTime + 0.03;
    var haupt = ac.createGain();
    haupt.gain.value = 0.7;
    haupt.connect(ac.destination);
    function ton(f0, f1, st, dur, typ, vol) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = typ; o.frequency.setValueAtTime(f0, t + st); o.frequency.exponentialRampToValueAtTime(f1, t + st + dur);
      g.gain.setValueAtTime(0.0001, t + st); g.gain.exponentialRampToValueAtTime(vol, t + st + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + st + dur);
      o.connect(g); g.connect(haupt); o.start(t + st); o.stop(t + st + dur + 0.05);
    }
    function rauschen(st, dur, f0, f1, vol) {
      var b = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate), d = b.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      var q = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
      q.buffer = b; fl.type = 'bandpass'; fl.Q.value = 1.2;
      fl.frequency.setValueAtTime(f0, t + st); fl.frequency.exponentialRampToValueAtTime(f1, t + st + dur);
      g.gain.setValueAtTime(0.0001, t + st); g.gain.exponentialRampToValueAtTime(vol, t + st + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + st + dur);
      q.connect(fl); fl.connect(g); g.connect(haupt); q.start(t + st);
    }
    ton(1300, 900, 0, 0.06, 'sine', 0.15);            // Klick
    rauschen(0.2, 0.5, 300, 2400, 0.22);              // Wusch (Farbwechsel)
    rauschen(0.55, 0.4, 900, 5200, 0.35);             // Pfeil zischt
    ton(150, 40, 0.95, 0.38, 'sine', 0.9);            // Einschlag
    rauschen(0.95, 0.12, 2200, 600, 0.5);
    ton(95, 45, 1.05, 0.5, 'sawtooth', 0.16);         // Bass
    [523, 659, 784, 1047].forEach(function (f, i) { ton(f, f * 1.002, 1.1 + i * 0.05, 1.0, 'triangle', 0.1); });  // Gold-Akkord
  }

  /* knopf: der angetippte Menue-Knopf (dort waechst der Kreis heraus).
     Volle Fassung bei jedem Betreten (Julius 13.12.), Tippen ueberspringt. */
  /* danach: wird aufgerufen, sobald der Grund den Bildschirm deckt (erst dann
     den WM-Bereich zeigen, Julius 13.12.: nichts darf vorher aufblitzen). */
  function intro(knopf, erzwingen, danach) {
    var alt = $('wm-intro');
    if (alt) alt.parentNode.removeChild(alt);
    var reduziert = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var heute = heuteIso(Date.now());
    var voll = true; // Julius 13.12.: bei jedem Betreten die volle Animation (Ueberspringen per Tipp)
    if (reduziert) voll = false;
    schreib(K_INTRO, heute);
    var x = '50%', y = '93%';
    if (knopf && knopf.getBoundingClientRect) {
      var r = knopf.getBoundingClientRect();
      x = Math.round(r.left + r.width / 2) + 'px'; y = Math.round(r.top + r.height / 2) + 'px';
    }
    var el = document.createElement('div');
    el.id = 'wm-intro';
    el.className = 'wm-intro' + (voll ? ' voll' : ' kurz') + (reduziert ? ' still' : '');
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--wm-x', x);
    el.style.setProperty('--wm-y', y);
    el.innerHTML = '<div class="wm-i-grund"></div>' + (voll
      ? '<div class="wm-i-blitz"></div><div class="wm-i-wackel">' +
        '<div class="wm-i-ring r1"></div><div class="wm-i-ring r2"></div><div class="wm-i-ring r3"></div>' +
        '<div class="wm-i-logo"><img src="' + LOGO + '" alt="" draggable="false"></div>' +
        '<div class="wm-i-dart">' + DART_SVG + '</div>' +
        '<div class="wm-i-text"><b class="t1">WM 26/27</b><span class="t3">' + esc(D.ort || 'Alexandra Palace') + ' · 11.12. – 3.1.</span></div></div>' +
        '<button type="button" class="wm-i-weg">Überspringen</button>'
      : '');
    document.body.appendChild(el);
    if (voll && api.tonAn() && lies(K_TON) !== '0') { try { sound(); } catch (e) { /* ohne Ton */ } }
    var dauer = voll ? 2500 : (reduziert ? 250 : 450);
    var fertig = false;
    var weiter = function () { if (fertig) return; fertig = true; if (danach) { try { danach(); } catch (e) { /* egal */ } } };
    setTimeout(weiter, voll ? 680 : (reduziert ? 0 : 320));
    var weg = function () {
      weiter();
      if (!el.parentNode) return;
      el.parentNode.removeChild(el);
    };
    el.addEventListener('click', function (ev) { ev.stopPropagation(); ev.preventDefault(); weg(); }, true);
    setTimeout(weg, dauer);
  }

  /* ---------- Aktionen ---------- */
  function feld(id) { var e = $(id); return e ? e.value.trim() : ''; }

  function aktion(a, el) {
    var id = el && el.getAttribute('data-id');
    switch (a) {
      case 'wm-tab':
        W.tab = el.getAttribute('data-tab'); W.detail = null; W.einst = false; W.bonusWahl = null;
        zeichnen(); window.scrollTo(0, 0); break;
      case 'wm-ue-art': W.ueArt = el.getAttribute('data-art'); zeichnen(); break;
      case 'wm-ue-tag': W.ueTag = (W.ueTag || 0) + Number(el.getAttribute('data-dir')); zeichnen(); break;
      case 'wm-protokoll':
        W.protokollLaedt = true; zeichnen();
        window.DartKonto.ruf('GET', '/api/wm/protokoll').then(function (d) { W.protokoll = d.eintraege || []; }, function (e) { W.meldung = (e && e.message) || 'Protokoll nicht erreichbar.'; })
          .then(function () { W.protokollLaedt = false; zeichnen(); });
        break;
      case 'wm-t-bonus': W.tBonus = el.getAttribute('data-wert') === '1'; W.bonusWahl = null; zeichnen(); break;
      case 'wm-t-tag': {
        var tl = tippSeiten();
        var ti2 = tl.indexOf(W.tTag) + Number(el.getAttribute('data-dir'));
        if (ti2 >= 0 && ti2 < tl.length) W.tTag = tl[ti2];
        W.tBonus = false; zeichnen(); break;
      }
      case 'wm-tag': W.tag = el.getAttribute('data-tag'); W.detail = null; zeichnen(); break;
      case 'wm-detail': W.detail = id; W.einst = false; zeichnen(); window.scrollTo(0, 0); break;
      case 'wm-detail-zu': {
        var m0 = spiel(W.detail);
        if (m0 && m0.tag && W.tab === 'plan') W.tag = m0.tag;
        W.detail = null; zeichnen(); break;
      }
      case 'wm-einst': W.einst = !W.einst; W.detail = null; zeichnen(); break;
      case 'wm-ton': schreib(K_TON, el.checked ? null : '0'); break;
      case 'wm-er-mail':
        senden('PUT', '/api/wm/erinnerung', { mail: el.checked }, function () { if (W.stand && W.stand.ich && W.stand.ich.erinnerung) W.stand.ich.erinnerung.mail = el.checked; zeichnen(); });
        break;
      case 'wm-er-push': {
        var an = el.checked, kk = window.DartKonto;
        if (!kk || !kk.pushAnmelden) break;
        W.pushLaeuft = true; zeichnen();
        (an ? kk.pushAnmelden() : Promise.resolve()).then(function () {
          return window.DartKonto.ruf('PUT', '/api/wm/erinnerung', { push: an });
        }).then(function () {
          W.pushLaeuft = false; W.pushHier = an ? true : W.pushHier;
          if (W.stand && W.stand.ich && W.stand.ich.erinnerung) W.stand.ich.erinnerung.push = an;
          zeichnen();
        }, function (e) {
          W.pushLaeuft = false; W.meldung = (e && e.message) || 'Push ging nicht.'; zeichnen();
        });
        break;
      }
      case 'wm-testmail':
        W.testmailLaeuft = true; zeichnen();
        window.DartKonto.ruf('POST', '/api/wm/testmail', {}).then(function () { W.testmailLaeuft = false; W.testmailOk = true; zeichnen(); },
          function (e) { W.testmailLaeuft = false; W.meldung = (e && e.message) || 'Mail ging nicht.'; zeichnen(); });
        break;
      case 'wm-home-zu': schreib(K_HOME, '1'); zeichnen(); break;
      case 'wm-live-key':
      case 'wm-live-key-weg': {
        var feld = $('wm-live-key');
        var wert = a === 'wm-live-key' ? (feld ? feld.value.trim() : '') : '';
        if (a === 'wm-live-key' && !wert) { W.meldung = 'Bitte erst den Schlüssel einfügen.'; zeichnen(); break; }
        if (feld) feld.value = '';
        window.DartKonto.ruf('PUT', '/api/wm/live', { schluessel: wert }).then(function (d) {
          W.liveSt = d; W.meldung = wert ? 'Schlüssel gespeichert.' : 'Schlüssel gelöscht.'; zeichnen();
        }, function (e) { W.meldung = (e && e.message) || 'Das hat nicht geklappt.'; zeichnen(); });
        break;
      }
      case 'wm-intro-nochmal': intro(el, true); break;
      case 'wm-erkl-nochmal': W.einst = false; W.erkl = 1; zeichnen(); break;
      case 'wm-erkl-weiter': W.erkl++; zeichnen(); break;
      case 'wm-sorry-zu': W.sorry = false; schreib(K_SORRY, '1'); zeichnen(); break;
      case 'wm-erkl-zu': W.erkl = 0; schreib(K_ERKL, '1'); zeichnen(); break;
      case 'wm-erkl-dabei': W.erkl = 0; schreib(K_ERKL, '1'); W.tab = 'tipp'; aktion('wm-dabei', el); break;
      case 'wm-meldung-zu': W.meldung = ''; zeichnen(); break;
      case 'wm-dabei':
        senden('POST', '/api/wm/teilnahme', { dabei: true }, function () { W.tab = 'tipp'; W.detail = null; });
        break;
      case 'wm-tipp':
        entwurfSetzen(id, el.getAttribute('data-a') + ':' + el.getAttribute('data-b'));
        break;
      case 'wm-tz-auf':
        W.tzAuf = W.tzAuf === id ? null : id; zeichnen(); break;
      case 'wm-tz-setzen': {
        var alleW = [].slice.call(document.querySelectorAll('.wm-tz-wahl'));
        var nachW = alleW[alleW.indexOf($('wm-tz-' + id)) + 1];
        W.tzAuf = null;
        if (el.getAttribute('data-wert') && nachW) W.naechster = nachW.id;
        entwurfSetzen(id, el.getAttribute('data-wert'));
        break;
      }
      case 'wm-tipp-weg':
        entwurfSetzen(id, '');
        break;
      case 'wm-bonus-auf': {
        var art = el.getAttribute('data-art');
        W.bonusWahl = W.bonusWahl === art ? null : art; zeichnen(); break;
      }
      case 'wm-bonus': {
        /* Nur Entwurf; gespeichert wird mit „Tipps speichern“ (Julius 13.12.). */
        var artB = el.getAttribute('data-art'), name = el.getAttribute('data-name') || null;
        var altB = (W.stand.bonus && W.stand.bonus.mein && W.stand.bonus.mein[artB]) || null;
        if (name === altB) delete W.bonusEntwurf[artB]; else W.bonusEntwurf[artB] = name;
        delete W.bonusStatus[artB];
        W.bonusWahl = null; zeichnen();
        break;
      }
      case 'wm-gemeldet':
        if (W.stand && W.stand.ich) W.stand.ich.zahlungErledigt = el.getAttribute('data-wert') === '1';
        senden('POST', '/api/wm/gemeldet', { gemeldet: el.getAttribute('data-wert') === '1' });
        break;
      case 'wm-speichern': tippsSpeichern(); break;
      case 'wm-entwurf-weg': W.entwurf = {}; W.tippStatus = {}; W.bonusEntwurf = {}; W.bonusStatus = {}; W.tzAuf = null; zeichnen(); break;
      case 'wm-bezahlt':
        senden('PUT', '/api/wm/bezahlt/' + encodeURIComponent(id), { bezahlt: el.getAttribute('data-wert') === '1' });
        break;
      case 'wm-einladen':
        senden('POST', '/api/einladungen', { art: 'wm' }, function (d) {
          if (d && d.token) W.einladung = location.origin + location.pathname + '?einladung=' + encodeURIComponent(d.token);
        });
        break;
      case 'wm-einl-teilen': {
        var url = W.einladung;
        if (!url) break;
        var text = 'Tipp mit bei unserem WM-Tippspiel (Einsatz ' + euro(D.einsatz) + '):';
        if (navigator.share) navigator.share({ title: 'WM-Tippspiel', text: text, url: url }).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { W.meldung = 'Link kopiert.'; zeichnen(); }, function () {});
        else { var f = $('wm-einl'); if (f) { f.select(); try { document.execCommand('copy'); } catch (e) { /* egal */ } } }
        break;
      }
      case 'wm-erg': {
        var pa = feld('wm-pa'), pb = feld('wm-pb');
        var live = $('wm-live') && $('wm-live').checked;
        if (pa === '' || pb === '') { W.meldung = 'Bitte beide Satzstände eintragen.'; zeichnen(); break; }
        var erg = { a: Number(pa), b: Number(pb), avgA: feld('wm-aa') || null, avgB: feld('wm-ab') || null, live: !!live };
        if (live) { erg.legsA = feld('wm-la') === '' ? null : Number(feld('wm-la')); erg.legsB = feld('wm-lb') === '' ? null : Number(feld('wm-lb')); }
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        senden('PUT', '/api/wm/spiel/' + id, { erg: erg }, function () { W.meldung = live ? 'Zwischenstand gespeichert.' : 'Ergebnis gespeichert.'; });
        break;
      }
      case 'wm-zu':
        senden('PUT', '/api/wm/spiel/' + id, { zu: true }, function () { W.meldung = 'Tipps gesperrt.'; });
        break;
      case 'wm-auf':
        senden('PUT', '/api/wm/spiel/' + id, { zu: false }, function () { W.meldung = 'Sperre aufgehoben.'; });
        break;
      case 'wm-erg-weg':
        senden('PUT', '/api/wm/spiel/' + id, { erg: null }, function () { W.meldung = 'Ergebnis gelöscht.'; });
        break;
      case 'wm-ansetzen': {
        var tag = feld('wm-st') || null;
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        senden('PUT', '/api/wm/spiel/' + id, { tag: tag, s: feld('wm-ss') || null, nr: feld('wm-sn') === '' ? null : Number(feld('wm-sn')) }, function () { W.meldung = 'Termin gespeichert.'; });
        break;
      }
    }
  }

  /* LIVE am Menuepunkt: waehrend der Sessions (TV-Zeit), aus dem Spielplan.
     Dauer = Spiele der Session x 1 Stunde (ohne Angabe 4 Spiele); das
     Finale laeuft nur abends. */
  function sessionsAm(tag) {
    var n = {}, sp = (W.stand && W.stand.spiele) || D.r1;
    sp.forEach(function (m) { if (m.tag === tag && m.s) n[m.s] = Math.max(n[m.s] || 0, m.nr || 1); });
    if (!Object.keys(n).length) {
      var t = null;
      D.tage.forEach(function (x) { if (x.tag === tag) t = x; });
      if (!t) return {};
      if (t.runde === 'F' || t.runde === 'HF') n.A = 2; else if (t.runde === 'R1') return {}; else { n.N = 4; n.A = 4; }
    }
    return n;
  }
  function live() {
    var t = jetzt(), heute = heuteIso(t), gestern = heuteIso(t - 864e5), ja = false;
    [gestern, heute].forEach(function (tag) {
      var n = sessionsAm(tag);
      Object.keys(n).forEach(function (s) {
        var z = sessionZeit(tag, s);
        if (!z) return;
        var a = Date.parse(tag + 'T' + z + ':00+01:00');
        if (t >= a && t < a + n[s] * 36e5) ja = true;
      });
    });
    return ja;
  }
  function navLive() {
    var b = document.getElementById('nav-wm');
    if (b) b.classList.toggle('live', sichtbar() && live());
  }

  window.DartWM = {
    init: function (a) {
      for (var k in a) api[k] = a[k];
      /* Logo vorladen, damit es in der Animation sofort steht. */
      if (sichtbar()) { try { new Image().src = LOGO; } catch (e) { /* egal */ } }
      navLive(); setInterval(navLive, 60000);
    },
    live: live,
    sichtbar: sichtbar,
    rueckblick: rueckblick,
    render: render,
    aktion: aktion,
    intro: intro,
    laden: laden,
    titel: D.titel
  };
})();
