/*
 * Autodarts-Anschluss (Test, Julius 22.11.2026): erkannte Darts kommen von
 * der Autodarts-Bruecke auf demselben Rechner (tools/autodarts-bruecke,
 * http://127.0.0.1:3190/ereignisse) und werden wie ein Tipp gebucht - jeder
 * Dart sofort, nicht erst die ganze Aufnahme.
 *
 * Seit dem Entwurf "Spiel" (29.11.2026) fuer alle sichtbar: im Startbild
 * ist Autodarts eine Eingabe neben Standard und Gemischt. Solange es an
 * diesem Geraet nicht eingeschaltet ist und die Einrichtung nicht offen
 * steht, verbindet sich nichts. ?autodarts=aus schaltet es aus.
 *
 * Buchen nur ueber window.__dart.spielDart (dieselben Pruefungen wie ein
 * Tipp). Ist gerade ein Dialog offen (Leg gewonnen, Checkout-Frage), warten
 * die Darts kurz in einer Schlange und werden gebucht, sobald er zu ist.
 * Werden die Darts gezogen, bevor drei erkannt waren, fuellt die App die
 * Aufnahme mit Fehlwuerfen auf. Jedes Ereignis traegt eine Laufnummer der
 * Bruecke; doppelt Ankommendes (Neuverbindung) wird verworfen.
 *
 * Zweiter Weg seit 25.12.2026, als Option: am Tablet zaehlen, der PC an der
 * Scheibe bleibt zu. Dort ist die Bruecke mit dem Konto gekoppelt und schickt
 * dieselben Ereignisse an unseren Server; dieses Geraet hoert sie von dort
 * (cfg.board, server/lib/autodarts-funk.mjs). Alles ab dem Strom ist gleich.
 */
(function () {
  'use strict';

  var SCHLUESSEL = 'dart-autodarts-v1';
  var VORGABE = 'http://127.0.0.1:3190';
  var SCHLANGE_MAX_MS = 20000;   // aelter wartende Darts verfallen (gehoeren zu nichts mehr)

  var cfg = laden();
  try {
    var q = new URLSearchParams(location.search).get('autodarts');
    if (q === 'an') { cfg.frei = true; speichern(); }
    if (q === 'aus') { cfg.an = false; speichern(); }
  } catch (e) { /* alter Browser */ }

  var D = null;
  var strom = null;
  var verbunden = false;     // EventSource offen
  var board = { verbunden: false, board: '', fehler: '' };
  var letzteSeq = 0;
  var brueckeVersion = '';
  var schlange = [];         // { typ: 'dart'|'ziehen', m, n, label, at }
  var verlauf = [];          // die letzten Darts fuer die Anzeige
  var neuTimer = null;
  var panelAuf = false;
  var einstAuf = false;      // Einstellungen › Autodarts offen (app.js)
  var einstStand = '';       // zuletzt an app.js gemeldeter Stand
  var autostart = null;      // { moeglich, an } von der Bruecke (ab 1.2.0), sonst null
  var autostartFehler = '';
  var steuerBar = [];        // Befehle, die die Bruecke an Autodarts weiterreicht (ab 1.3.0)
  var steuerLaeuft = '';     // gerade gesendeter Befehl
  var kopplung = null;       // Bruecke am selben PC: mit einem Konto gekoppelt? (ab 1.5.0)
  var kopplungFehler = '', kopplungLaeuft = false;
  var brueckeDa = true;      // ueber den Server: ist der PC an der Scheibe da?
  var abgeloest = false;     // ein anderes Geraet zaehlt gerade
  var lauf = '';             // Kennung des Bruecken-Starts (nur ueber den Server)
  var boards = null;         // gekoppelte Scheiben des Kontos, null = noch nicht geholt
  var code = null;           // { nr, text } sechsstelliger Code fuer den Einrichter am PC (ab 1.6.0)
  var codeFehler = '', codeLaeuft = false, codeTimer = null;
  var boardsFehler = '', boardsLaeuft = false, boardsZeit = 0;
  var funkVersuch = 0;
  var nehmen = '';           // Einmal-Nummer: dieses Geraet uebernimmt das Zaehlen (nur nach einem Tipp)
  var gehoert = 0;           // wann zuletzt etwas vom Server kam
  var versatz = null;        // eigene Uhr minus Uhr des Servers
  var handZeit = 0, handSig = '';   // wann die Aufnahme zuletzt ohne Autodarts weiterging
  function zufall() { return Math.random().toString(36).slice(2, 12) + Date.now().toString(36); }
  /* Autodarts Desktop gibt es nur fuer Windows und Linux. Am iPad, iPhone
     oder Mac sucht die Einrichtung deshalb gar nicht erst nach der Bruecke
     (DRT-115), sie sagt nur, dass es den PC an der Scheibe braucht. */
  var UA = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  var PC = /Windows NT|Linux|CrOS/.test(UA) && !/Android|iPhone|iPad/.test(UA);

  /* geprueft: an diesem Geraet kam schon einmal ein erkannter Dart an
     (Testwurf beim Einrichten) - erst dann laesst es sich einschalten. */
  function laden() {
    try {
      var z = JSON.parse(localStorage.getItem(SCHLUESSEL) || '{}');
      return { frei: !!z.frei, an: !!z.an, geprueft: !!z.geprueft || (!!z.an && !z.board), adresse: typeof z.adresse === 'string' && z.adresse ? z.adresse : VORGABE,
        board: z.board && /^ad_[0-9a-f]{18}$/.test(z.board.id) ? { id: z.board.id, name: String(z.board.name || '') } : null,
        geraet: typeof z.geraet === 'string' ? z.geraet : '' };
    } catch (e) { return { frei: false, an: false, geprueft: false, adresse: VORGABE, board: null, geraet: '' }; }
  }
  function speichern() {
    try { localStorage.setItem(SCHLUESSEL, JSON.stringify(cfg)); } catch (e) { /* privat */ }
  }

  /* ================= Eine Verbindung je Browser =================
     Chrome laesst je Adresse hoechstens sechs Verbindungen gleichzeitig zu,
     ueber alle Tabs und Fenster zusammen. Am Dart-PC (Chrome --kiosk, keine
     Tableiste) sammelten sich unsichtbare Tabs der App, jeder mit seinem
     Ereignis-Strom zur Bruecke - beim sechsten kam die sichtbare Seite nicht
     mehr durch: "Brücke nicht erreichbar" (07.12.). Darum haelt nur der Tab
     mit der Sperre die Verbindung. Ein sichtbarer Tab nimmt sie sich, die
     anderen warten in der Reihe und uebernehmen, wenn er geht. */
  var SPERRE = 'okki-autodarts-bruecke';
  var sperren = null;
  try { if (navigator.locks && typeof navigator.locks.request === 'function') sperren = navigator.locks; } catch (e) { /* alter Browser */ }
  var habeSperre = !sperren;  // ohne Web Locks wie bisher: jeder Tab verbindet
  var sperreHalter = null;    // { frei } der gehaltenen Sperre
  var sperreWarten = null;    // { abbrechen } der wartenden Anfrage
  function sichtbar() { return typeof document === 'undefined' || document.visibilityState !== 'hidden'; }
  function brauchtVerbindung() { return cfg.an || panelAuf || einstAuf; }
  function sperreAnfordern(nehmen) {
    if (!sperren || habeSperre) return;
    if (sperreWarten && !nehmen) return;
    if (sperreWarten) { sperreWarten.abbrechen(); sperreWarten = null; }
    var halter = { frei: null, freiwillig: false };
    var opt = {};
    var warten = { abbrechen: function () { halter.freiwillig = true; } };
    if (nehmen) opt.steal = true;
    else if (typeof AbortController === 'function') {
      var ac = new AbortController(); opt.signal = ac.signal;
      warten.abbrechen = function () { halter.freiwillig = true; try { ac.abort(); } catch (e) { /* egal */ } };
    }
    if (!nehmen) sperreWarten = warten;
    var p;
    try {
      p = sperren.request(SPERRE, opt, function () {
        if (sperreWarten === warten) sperreWarten = null;
        /* Abgebrochen, aber trotzdem dran (ohne AbortController): gleich wieder frei. */
        if (halter.freiwillig) return;
        return new Promise(function (frei) {
          halter.frei = frei;
          sperreHalter = halter; habeSperre = true;
          verbinden();
        });
      });
    } catch (e) { sperren = null; habeSperre = true; sperreWarten = null; verbinden(); return; }
    p.then(ende, ende);
    function ende() {
      if (sperreWarten === warten) sperreWarten = null;
      if (sperreHalter !== halter) return;   // nie bekommen oder schon abgegeben
      /* Ein anderer (sichtbarer) Tab hat sie genommen: Strom zu, hinten anstellen. */
      sperreHalter = null; habeSperre = false;
      trennen();
      if (brauchtVerbindung()) sperreAnfordern(false);
      zeichnen();
    }
  }
  function sperreAbgeben() {
    if (!sperren) return;
    if (sperreWarten) { sperreWarten.abbrechen(); sperreWarten = null; }
    if (sperreHalter) { var h = sperreHalter; sperreHalter = null; habeSperre = false; h.freiwillig = true; if (h.frei) h.frei(); }
  }
  /* Alles zu: Strom und Sperre (Autodarts aus, Einrichtung zu). */
  function aufhoeren() { trennen(); sperreAbgeben(); }

  /* ================= Verbindung ================= */
  function basis() { return cfg.board ? '/api/autodarts/boards/' + cfg.board.id : cfg.adresse.replace(/\/+$/, ''); }
  function stromAdresse() {
    if (!cfg.board) return basis() + '/ereignisse' + (cfg.an ? '?an=1' : '');
    /* Neu aufgebaut (nicht vom Browser selbst): sagen, was schon da war. */
    return basis() + '/strom?geraet=' + cfg.geraet + (cfg.an ? '&zaehlt=1&nehmen=' + nehmen : '') + (lauf ? '&ab=' + lauf + '.' + letzteSeq : '');
  }
  /* Andere Quelle (lokale Bruecke, andere Scheibe): deren Laufnummern und
     offene Aufnahmen haben mit den bisherigen nichts zu tun. */
  function quelleSetzen(b) {
    trennen();
    cfg.board = b;
    if (b && !cfg.geraet) cfg.geraet = zufall();
    speichern();
    letzteSeq = 0; lauf = ''; bindung = null; abgelegtA = null; schlange = []; geparkt = []; geradeGeladen = false; verlauf = [];
    board = { verbunden: false, board: '', fehler: '' }; steuerBar = []; brueckeVersion = ''; kopplung = null; autostart = null;
    abgeloest = false; brueckeDa = true; funkVersuch = 0; nehmen = b ? zufall() : ''; versatz = null;
  }
  /* Jede Nachricht vom Server traegt seine Uhrzeit; die kleinste Differenz ist
     die ohne Verzoegerung. */
  function uhr(d) {
    gehoert = Date.now();
    if (d && typeof d.jetzt === 'number') { var v = gehoert - d.jetzt; if (versatz === null || v < versatz) versatz = v; }
  }
  function handSehen() {
    var s = D ? (D.aufnahmeSchluessel() || '') + '#' + D.offeneAufnahme() : '';
    if (s !== handSig) { handSig = s; handZeit = Date.now(); }
  }
  /* Kam ein Wurf mit Verspaetung, und der Spieler hat seitdem von Hand
     weitergezaehlt, steht er schon da - sonst bekaeme ihn der Naechste. */
  function ueberholt(d) {
    if (!cfg.board || !cfg.an) return false;
    uhr(d);
    if (typeof d.wurf !== 'number' || versatz === null) return false;
    var wurf = d.wurf + versatz;
    handSehen();
    if (Date.now() - wurf < 3000 || handZeit <= wurf) return false;
    if (d.label) hinweis(d.label + ' kam verspätet an und ist nicht gebucht – bitte die Aufnahme prüfen.');
    return true;
  }
  /* Ein eingeschlafenes iPad oder ein WLAN-Wechsel laesst den Strom "offen",
     obwohl nichts mehr kommt: nach Stille neu verbinden. */
  function wachen(ms) {
    if (cfg.board && strom && !abgeloest && habeSperre && Date.now() - gehoert > ms) { funkVersuch = 0; verbinden(); }
  }
  setInterval(function () { wachen(13000); }, 2000);
  function ruf(methode, pfad, body) {
    var K = window.DartKonto;
    if (!K || !K.ruf || !K.nutzer || !K.nutzer()) return Promise.reject(new Error('Dafür musst du angemeldet sein.'));
    return K.ruf(methode, pfad, body);
  }
  function neuZeichnen() { if (einstAuf && window.__dart) window.__dart.render(); }
  function boardsHolen(frisch) {
    if (boardsLaeuft || (!frisch && Date.now() - boardsZeit < 10000)) return;
    boardsLaeuft = true; boardsZeit = Date.now();
    ruf('GET', '/api/autodarts/boards').then(function (d) {
      boards = Array.isArray(d.boards) ? d.boards : []; boardsFehler = '';
      /* Am PC getrennt oder anderes Konto: diese Scheibe gibt es hier nicht mehr. */
      if (cfg.board && !boards.some(function (b) { return b.id === cfg.board.id; })) getrennt();
    }).catch(function (e) { boardsFehler = e && e.message ? e.message : 'Keine Verbindung zum Server.'; })
      .then(function () { boardsLaeuft = false; neuZeichnen(); });
  }
  /* Scheibe per Code verbinden: dieses Geraet zeigt ihn, am PC tippt man ihn
     in den Einrichter der Bruecke. Danach zaehlt gleich dieses Geraet. */
  function codeFragen() {
    clearTimeout(codeTimer); codeTimer = null;
    if (!code) return;
    if (!einstAuf) { code = null; return; }
    var mein = code;
    ruf('GET', '/api/autodarts/code?nr=' + code.nr).then(function (d) {
      if (code !== mein) return;
      if (d.board) {
        code = null; codeFehler = '';
        boards = (boards || []).filter(function (b) { return b.id !== d.board.id; }).concat([{ id: d.board.id, name: d.board.name, da: true }]);
        window.DartAutodarts.boardWaehlen(d.board.id);
        boardsHolen(true); neuZeichnen();
      } else if (!d.offen) { code = null; codeFehler = 'Der Code gilt nicht mehr. Hol dir einen neuen.'; boardsHolen(true); neuZeichnen(); }
    }).catch(function () { /* Funkloch: gleich noch einmal */ })
      .then(function () { if (code === mein) codeTimer = setTimeout(codeFragen, 2000); });
  }
  function getrennt() {
    var war = cfg.an;
    cfg.an = false; quelleSetzen(null); sperreAbgeben(); zeichnen();
    if (war) hinweis('Die Scheibe ist nicht mehr mit deinem Konto verbunden. Autodarts ist hier aus.');
    if (window.__dart) window.__dart.render();
  }
  /* Verbunden wird, wenn Autodarts an ist oder gerade eingerichtet wird. */
  function verbinden() {
    trennen();
    if (!brauchtVerbindung()) { sperreAbgeben(); zeichnen(); return; }
    if (!habeSperre) { sperreAnfordern(sichtbar()); zeichnen(); return; }
    if (cfg.board && abgeloest) { zeichnen(); return; }
    try {
      strom = new EventSource(stromAdresse());
    } catch (e) { board.fehler = 'Adresse ungültig'; zeichnen(); return; }
    gehoert = Date.now();
    strom.onopen = function () { verbunden = true; gehoert = Date.now(); zeichnen(); };
    strom.addEventListener('puls', function (e) { uhr(json(e)); });
    strom.onerror = function () {
      verbunden = false; zeichnen();
      /* EventSource versucht es selbst wieder; ist sie endgueltig zu, neu aufbauen. */
      if (strom && strom.readyState === 2 && !neuTimer) neuTimer = setTimeout(function () {
        neuTimer = null; verbinden();
        /* Der Server hat abgelehnt: gibt es die Scheibe im Konto noch? */
        if (cfg.board) boardsHolen();
      }, cfg.board ? Math.min(60000, 3000 * Math.pow(2, Math.min(5, funkVersuch++))) : 3000);
    };
    strom.addEventListener('hallo', function (e) {
      var d = json(e); if (!d) return;
      brueckeVersion = d.version || '';
      steuerBar = Array.isArray(d.steuern) ? d.steuern : [];
      if (cfg.board) {
        uhr(d); brueckeDa = !!d.bruecke; funkVersuch = 0;
        /* Neuer Start der Bruecke: ihre Laufnummern beginnen von vorn. */
        if (d.lauf && lauf && d.lauf !== lauf) { letzteSeq = 0; bindung = null; abgelegtA = null; schlange = []; geparkt = []; }
        if (d.lauf) lauf = d.lauf;
        if (d.lauf && !letzteSeq && typeof d.seq === 'number') letzteSeq = d.seq;
      }
      kopplung = !cfg.board && d.kopplung && typeof d.kopplung === 'object' ? d.kopplung : null;
      autostart = d.autostart && typeof d.autostart === 'object' ? { moeglich: !!d.autostart.moeglich, an: !!d.autostart.an } : null;
      /* Die Bruecke wurde neu gestartet: ihre Laufnummern beginnen bei 0. */
      if (!cfg.board && typeof d.seq === 'number' && d.seq < letzteSeq) { letzteSeq = d.seq; if (geradeGeladen) { bindung = null; abgelegtA = null; schlange = []; geparkt = []; } }
      /* Waehrend des Neuladens kam etwas an, das die Bruecke nicht nachliefert. */
      if (geradeGeladen && cfg.an && bindung && typeof d.seq === 'number' && d.seq > letzteSeq) { letzteSeq = d.seq; hinweis('Beim Neuladen kam etwas von Autodarts – bitte die Aufnahme prüfen.'); }
      geradeGeladen = false;
      board = { verbunden: !!d.verbunden, board: d.board || '', fehler: d.fehler || '' };
      wacheSehen();
      zeichnen();
    });
    strom.addEventListener('kopplung', function (e) { var d = json(e); if (!d || cfg.board) return;
      /* Eben per Code ans Tablet gekoppelt: hier nicht mehr mitzaehlen, sonst
         buchten beide. Von Hand laesst es sich wieder einschalten. */
      var eben = d.an && kopplung && !kopplung.an && cfg.an && !kopplungLaeuft;
      kopplung = d;
      if (eben) { cfg.an = false; speichern(); hinweis('Gezählt wird jetzt auf dem Tablet. Autodarts ist hier aus.'); verbinden(); if (window.__dart) window.__dart.render(); return; }
      zeichnen();
    });
    /* Nur ueber den Server: */
    strom.addEventListener('abgeloest', function () { abgeloest = true; trennen(); zeichnen(); });
    strom.addEventListener('getrennt', function () { getrennt(); });
    strom.addEventListener('verpasst', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      if (cfg.an) hinweis((d.anzahl === 1 ? 'Ein Dart kam' : d.anzahl + ' Darts kamen') + ' wegen der Verbindung nicht an – bitte von Hand eintragen.');
    });
    strom.addEventListener('status', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      board = { verbunden: !!d.verbunden, board: d.board || '', fehler: d.fehler || '' };
      wacheSehen();
      zeichnen();
      ziehenNachReset();
    });
    strom.addEventListener('dart', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      verlauf.push(d.label); if (verlauf.length > 6) verlauf.shift();
      wacheVersuche = 0;   // es wird wieder erkannt
      /* Beim Einrichten (noch aus): nur der Testwurf, gebucht wird nichts. */
      if (!cfg.an) { if (!cfg.geprueft && !cfg.board) { cfg.geprueft = true; speichern(); } zeichnen(); return; }
      if (ueberholt(d)) return;
      schlange.push({ typ: 'dart', a: d.aufnahme, nr: d.nr, m: Number(d.m), n: Number(d.n), label: d.label, at: Date.now(),
        pos: typeof d.x === 'number' && typeof d.y === 'number' && isFinite(d.x) && isFinite(d.y) ? { x: d.x, y: d.y } : null });
      abarbeiten();
    });
    strom.addEventListener('ziehen', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      if (!cfg.an) { verlauf.push('|'); if (verlauf.length > 6) verlauf.shift(); zeichnen(); return; }
      if (ueberholt(d)) return;
      schlange.push({ typ: 'ziehen', a: d.aufnahme, at: Date.now(), pause: /^(calibrat|start|stopp|offline|error|initiali)/i.test(board.board || ''), leer: leertGerade() });
      verlauf.push('|'); if (verlauf.length > 6) verlauf.shift();
      abarbeiten();
    });
    strom.addEventListener('entfernt', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      if (!cfg.an) return;
      if (ueberholt(d)) return;
      schlange.push({ typ: 'entfernt', a: d.aufnahme, nr: d.nr, label: d.label, at: Date.now() });
      abarbeiten();
    });
    strom.addEventListener('korrektur', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      if (!cfg.an) return;
      if (ueberholt(d)) return;
      schlange.push({ typ: 'korrektur', a: d.aufnahme, nr: d.nr, m: Number(d.m), n: Number(d.n), label: d.label, at: Date.now() });
      abarbeiten();
    });
    strom.addEventListener('unbekannt', function (e) {
      var d = json(e); if (!d || !neu(d)) return;
      hinweis('Dart ' + d.nr + ' nicht lesbar (' + d.label + ') – bitte von Hand eintragen.');
    });
    zeichnen();
  }
  function trennen() {
    if (strom) { try { strom.close(); } catch (e) { /* egal */ } }
    strom = null; verbunden = false;
    if (neuTimer) { clearTimeout(neuTimer); neuTimer = null; }
  }
  function json(e) { try { return JSON.parse(e.data); } catch (x) { return null; } }
  function neu(d) {
    if (typeof d.seq !== 'number') return true;
    if (d.seq <= letzteSeq) return false;
    letzteSeq = d.seq;
    return true;
  }

  /* ================= Buchen =================
     Jede Aufnahme der Bruecke (Nummer a) wird an genau eine Aufnahme der App
     gebunden: an die, die beim ersten Dart von a offen ist (ihr Schluessel).
     Ist diese App-Aufnahme vorbei (Bust, Finish, drei Darts, neues Leg),
     gehoeren weitere Darts von a zu nichts mehr - sie werden verworfen statt
     dem naechsten Spieler gebucht. Ziehen fuellt nur die gebundene Aufnahme
     auf. Ein offener Dialog/Menue sperrt; solange die Sperre steht, altern
     wartende Darts nicht (verfallen erst 20 s nach ihrem Ende, mit Hinweis). */
  /* bindung: { a, schluessel, n, basis, verworfen, kuerzerSeit, wartetNeu, altA, uebrig }
       n      Darts dieser Brücken-Aufnahme, die in der App stehen
       basis  Darts, die schon vor ihr in der App-Aufnahme standen (nach
              einem Zuruecksetzen zaehlt Autodarts von vorn weiter)
       uebrig Darts von a, die verworfen wurden, weil die Aufnahme stand
              (Bust) - wird der Bust korrigiert, kommen sie doch noch */
  var bindung = null;
  function neueBindung(a, schluessel, basis) {
    return { a: a, schluessel: schluessel, n: 0, basis: basis || 0, verworfen: false, kuerzerSeit: 0, wartetNeu: false, altA: null, uebrig: [] };
  }
  /* Darts einer gebundenen Aufnahme, die kommen, waehrend die App gerade
     nicht im Spiel ist (Spiel verlassen, Startseite, Statistik): sie warten
     hier, bis genau diese Aufnahme wieder offen ist, und werden dann
     gebucht - auch das Ziehen. Vorher gingen sie verloren, und die App lag
     danach um einen Dart neben Autodarts (Julius 15.12.: "immer ein Pfeil
     zu viel oder zu wenig, dauerhaft Pfeile ziehen"). */
  var geparkt = [];
  var abgelegtA = null;      // Aufnahme der Bruecke, ueber die der Spieler von Hand hinweg ist
  var bullA = null;          // Aufnahme der Bruecke, deren Pfeile vom Ausbullen noch stecken
  var GEPARKT_MAX_MS = 30 * 60000;
  function vorbei(b) { return /#vorbei$/.test(b.schluessel); }
  function gesperrt(ui) { return !!(ui.overlay || ui.menu); }
  function gehalten() { return !!(D.aufnahmeGehalten && D.aufnahmeGehalten()); }
  function vonHand() { return !!(D && D.vonHand && D.vonHand()); }
  /* X01: ein Pfeil der Aufnahme ist angetippt und wird gerade ersetzt. */
  function feldKorr() { return !!(D && D.feldKorr && D.feldKorr()); }
  /* Ausser im X01 bucht der dritte Dart (oder ein Bust, ein Finish) die
     Aufnahme sofort. Nimmt der Spieler ihn zurueck, waehrend die Pfeile noch
     stecken, ist sie wieder offen - dann gehoert sie wieder zu dieser
     Aufnahme der Bruecke, und der Abgleich unten setzt Autodarts zurueck.
     Vorher blieb sie "vorbei", und Autodarts zaehlte keinen Dart mehr. */
  function wiederOffen() {
    if (bindung && bindung.beendet && vorbei(bindung) && D.aufnahmeSchluessel() === bindung.beendet) bindung.schluessel = bindung.beendet;
  }
  /* Welche App-Aufnahmen nacheinander offen waren. Daran sieht man, dass der
     Spieler mit "Zurück" in eine fruehere gegangen ist, waehrend ein Dart
     der spaeteren noch steckt: dann zaehlen neue Darts fuer die offene, und
     Autodarts wird zurueckgesetzt (frueher wurden sie alle verworfen). */
  var folge = [];
  function kern(b) { return b.schluessel.replace(/#vorbei$/, ''); }
  function spielVon(s) { return s.split('|').slice(0, 2).join('|'); }
  function folgen() {
    var s = D && D.aufnahmeSchluessel();
    if (!s || s === folge[folge.length - 1]) return;
    var i = folge.lastIndexOf(s);
    if (i < 0) { folge.push(s); if (folge.length > 60) folge.shift(); }
    else {
      var weg = folge.splice(i + 1);
      if (bindung && bindung.a !== null && bindung.verworfen !== true && bindung.n > 0 && weg.indexOf(kern(bindung)) >= 0 && spielVon(kern(bindung)) === spielVon(s)) bindung.frueher = true;
    }
    if (!bindung) return;
    if (s === kern(bindung)) bindung.frueher = false;
    /* Die fruehere steht, und es geht in der spaeteren weiter, deren Darts noch stecken. */
    if (bindung.wartetNeu && bindung.heim === s) { bindung.schluessel = s; bindung.heim = null; }
  }
  /* Die fruehere Aufnahme ist mit einem Dart voll geworden, bevor Autodarts
     zurueckgesetzt war: in der spaeteren (heim) steckt deren Dart noch. */
  function nachzuholen(s) { return !!bindung && !!s && vorbei(bindung) && bindung.nachholen && bindung.heim === s; }
  function umbinden(s) {
    bindung.heim = kern(bindung); bindung.schluessel = s; bindung.beendet = null;
    bindung.basis = Math.max(0, D.offeneAufnahme()); bindung.n = 0;
    bindung.frei = true; bindung.frueher = false; bindung.nachholen = true; bindung.kuerzerSeit = 0; bindung.uebrig = [];
  }
  /* Die Pfeile sind schon gezogen, das Ziehen wartet nur noch (Korrektur von
     Hand oder Spiel verlassen). Autodarts ist dann leer, zurueckzusetzen
     gibt es nichts - sonst gaelte das Ziehen als Leeren der Liste, und der
     naechste Spieler wuerfe in die alte Aufnahme. */
  function ziehenWartet() {
    function z(x) { return x.typ === 'ziehen' && x.a === bindung.a; }
    return !!bindung && (schlange.some(z) || geparkt.some(z));
  }
  /* Neu geladen mitten in der Aufnahme: ohne Gedaechtnis wuesste die App
     nicht mehr, welche Darts noch stecken. */
  var MERKEN = 'dart-autodarts-lauf', gemerkt = '', geradeGeladen = false;
  function merken() {
    var t = JSON.stringify({ b: bindung, f: folge, s: schlange, g: geparkt, q: letzteSeq, l: lauf, o: cfg.board ? cfg.board.id : '', u: bullA });
    if (t === gemerkt) return;
    gemerkt = t;
    try { sessionStorage.setItem(MERKEN, JSON.stringify({ at: Date.now(), d: t })); } catch (e) { /* voll oder gesperrt */ }
  }
  function erinnern() {
    try {
      var r = JSON.parse(sessionStorage.getItem(MERKEN) || 'null');
      if (!r || Date.now() - r.at > GEPARKT_MAX_MS) return;
      var d = JSON.parse(r.d), jetzt = Date.now();
      if (!d || ![d.f, d.s, d.g].every(Array.isArray) || typeof d.q !== 'number' || (d.b && (typeof d.b.schluessel !== 'string' || !Array.isArray(d.b.uebrig)))) return;
      if ((d.o || '') !== (cfg.board ? cfg.board.id : '')) return;
      lauf = typeof d.l === 'string' ? d.l : '';
      bindung = d.b || null; folge = d.f || []; geparkt = d.g || []; letzteSeq = d.q || 0;
      schlange = d.s || []; schlange.forEach(function (x) { x.at = jetzt; });
      bullA = typeof d.u === 'number' || typeof d.u === 'string' ? d.u : null;
      if (bindung) bindung.kuerzerSeit = 0;
      geradeGeladen = true;
    } catch (e) { /* nichts gemerkt */ }
  }
  erinnern();
  function neuerWurfWartet() {
    for (var i = 0; i < schlange.length; i++) {
      if (schlange[i].typ !== 'ziehen') continue;
      for (var j = i + 1; j < schlange.length; j++) if (schlange[j].typ === 'dart' && schlange[j].a !== schlange[i].a) return true;
    }
    return false;
  }
  function soll(b) { return b.basis + b.n; }   // so viele Darts muesste die App-Aufnahme haben
  function abarbeiten() {
    if (!D) return;
    if (cfg.board) handSehen();
    buchen();
    /* Was Autodarts gebucht hat, ist keine Aenderung von Hand. */
    if (cfg.board) handSig = (D.aufnahmeSchluessel() || '') + '#' + D.offeneAufnahme();
  }
  function buchen() {
    var jetzt = Date.now();
    var ui = D.ui();
    /* Session: hinter dem Dialog "Leg gewonnen" (mit Uhr) wartet schon ein
       Pfeil einer NEUEN Aufnahme - dann startet das naechste Leg sofort
       (Julius 22.12.). Sicher ist das nur, wenn die Pfeile des Checkouts
       gezogen wurden und DANACH ein Pfeil einer anderen Aufnahme kam; eine
       Fehlmeldung beim Ziehen oder ein von Hand gebuchtes Finish startet
       nichts - dann laeuft die Uhr im Knopf ab. */
    if (ui.overlay && !ui.menu && ui.overlay.type === 'leg-done' && ui.overlay.autoBis && D.legAutoWeiter && neuerWurfWartet()) {
      D.legAutoWeiter(); ui = D.ui();
    }
    if (gesperrt(ui)) { schlange.forEach(function (x) { x.at = jetzt; }); zeichnen(); return; }
    folgen(); wiederOffen();
    var sNow = D.aufnahmeSchluessel();
    /* Geparkte Darts: ist ihre Aufnahme wieder offen (und stehen dort noch
       genau die Darts von vorher), nach vorn in die Schlange; steht eine
       andere Aufnahme offen oder passt die Zahl nicht mehr, verfallen sie. */
    if (geparkt.length) {
      if (!bindung || (sNow && sNow !== bindung.schluessel) || jetzt - geparkt[0].geparktAm > GEPARKT_MAX_MS) geparkt = [];
      else if (sNow === bindung.schluessel) {
        /* Steht mehr da als gedacht (von Hand eingetippt), verfallen die
           Darts - das Ziehen gilt trotzdem. Steht weniger da, hat der
           Spieler vorher einen falschen zurueckgenommen: alles gilt. */
        if (D.offeneAufnahme() > soll(bindung)) {
          if (geparkt.some(function (x) { return x.typ === 'dart'; })) hinweis('Autodarts-Darts aus der Zwischenzeit passen nicht mehr – bitte die Aufnahme prüfen.');
          geparkt = geparkt.filter(function (x) { return x.typ === 'ziehen'; });
          if (!geparkt.length) bindung.schluessel += '#vorbei';
        }
        if (geparkt.length) {
          geparkt.forEach(function (x) { x.at = jetzt; });
          schlange = geparkt.concat(schlange); geparkt = [];
        }
      }
    }
    /* Ein Bust wurde korrigiert (die Aufnahme steht nicht mehr): die
       danach geworfenen Darts derselben Aufnahme doch noch buchen. */
    if (bindung && bindung.uebrig.length && sNow === bindung.schluessel && !(D.aufnahmeGehalten && D.aufnahmeGehalten()) && D.offeneAufnahme() === soll(bindung)) {
      bindung.uebrig.forEach(function (x) { x.at = jetzt; });
      schlange = bindung.uebrig.concat(schlange); bindung.uebrig = [];
    }
    /* Auch ein verdecktes Fenster bucht (Autodarts Desktop liegt am selben
       PC oft darueber). Deshalb: nur EIN Fenster mit der App offen lassen. */
    while (schlange.length) {
      ui = D.ui();
      if (gesperrt(ui)) { schlange.forEach(function (x) { x.at = jetzt; }); break; }
      folgen();
      var x = schlange[0];
      if (jetzt - x.at > SCHLANGE_MAX_MS) { schlange.shift(); if (x.typ === 'dart') hinweis(x.label + ' kam zu spät und ist nicht gebucht.'); continue; }
      /* Ausbullen (DRT-167): solange vor dem Spielstart gebullt wird, gehoert
         jeder Dart dem Ausbullen - gemessen ('auto') oder nur gemerkt
         ('hand'). Gebucht wird nichts. Die Aufnahme der Bruecke merken:
         stecken ihre Pfeile beim Spielstart noch, zaehlt kein weiterer Dart
         dieser Aufnahme ins Spiel - erst nach dem Ziehen. */
      var bo = D.bullOffen ? D.bullOffen() : '';
      if (bo) {
        schlange.shift();
        if (x.typ === 'dart') { bullA = x.a; if (bo === 'auto') D.bullDart({ m: x.m, n: x.n, pos: x.pos, a: x.a, nr: x.nr }); }
        else if (x.typ === 'ziehen') {
          if (x.a === bullA) bullA = null;
          if (bindung && (bindung.a === x.a || (bindung.wartetNeu && bindung.altA === x.a))) bindung = null;
          D.bullZiehen();
        } else if (x.typ === 'entfernt' && bo === 'auto' && x.a === bullA) D.bullZurueck();
        continue;
      }
      if (bullA !== null && x.a !== undefined) {
        if (x.a === bullA) {
          schlange.shift();
          if (x.typ === 'ziehen') bullA = null;
          else if (x.typ === 'dart') hinweis('Erst die Pfeile vom Ausbullen ziehen – ' + x.label + ' nicht gebucht.');
          continue;
        }
        bullA = null;
      }
      if (abgelegtA !== null && x.typ !== 'ziehen') {
        if (x.a === abgelegtA) { schlange.shift(); if (x.typ === 'dart') hinweis('Aufnahme ist schon vorbei – ' + x.label + ' nicht gebucht.'); continue; }
        abgelegtA = null;
      }
      var gebunden = !!bindung && bindung.a !== null && bindung.a === x.a;
      /* Das echte Ziehen nach einem Zuruecksetzen (Brücke ab 1.4.0 oder der
         Zustand "Takeout" von Autodarts): gehoert zur alten Nummer. */
      var nachReset = !!bindung && bindung.wartetNeu && x.typ === 'ziehen' && x.a === bindung.altA;
      var schluessel = D.aufnahmeSchluessel();
      /* Spiel gerade nicht auf dem Schirm, die Aufnahme aber noch offen:
         parken statt verwerfen. */
      if ((gebunden || nachReset) && !schluessel && !vorbei(bindung) && bindung.verworfen !== true) {
        schlange.shift();
        if (geparkt.length < 8) { x.geparktAm = jetzt; geparkt.push(x); }
        continue;
      }
      if (x.typ === 'ziehen') {
        /* Die Erkennung ist stehen geblieben (gestoppt, startet, kalibriert):
           die Bruecke beendet ihre Aufnahme, gezogen hat aber niemand. Die
           Aufnahme hier bleibt offen und geht danach weiter - vorher stand
           sie voller Fehlwuerfe da. */
        /* x.leer: unser eigenes Zuruecksetzen hat die Liste geleert, auch wenn
           der Dart erst waehrenddessen kam - ebenfalls kein Ziehen. */
        if (gebunden && (x.pause || x.leer)) bindung.verworfen = true;
        /* Gerade wird diese Aufnahme von Hand korrigiert: nicht mit
           Fehlwuerfen auffuellen, sondern warten, bis sie steht oder der
           Spieler zu Autodarts zurueckgeht. Wirft schon der Naechste
           (Dart einer neuen Aufnahme), gilt das Ziehen sofort. */
        /* Wird ein angetippter Pfeil ersetzt (X01), wartet das Ziehen auch
           bei einer stehenden Aufnahme - sonst waere sie mit dem falschen
           Pfeil gebucht, bevor die Wahl getroffen ist. */
        if (((gebunden && bindung.verworfen !== true) || nachReset) && bindung.schluessel === schluessel && vonHand() &&
            ((D.offeneAufnahme() < 3 && !gehalten()) || feldKorr()) && !schlange.some(function (y) { return y.typ === 'dart' && y.a !== x.a; })) {
          schlange.forEach(function (y) { y.at = jetzt; });
          break;
        }
        schlange.shift();
        /* Die App hat Autodarts wegen einer Korrektur zurueckgesetzt: dieses
           Ziehen ist nur das Leeren der Liste. Die App-Aufnahme bleibt offen;
           der naechste Dart von Autodarts gehoert noch zu ihr. */
        if (gebunden && bindung.verworfen === true) {
          bindung.altA = bindung.a; bindung.a = null; bindung.wartetNeu = true;
          bindung.basis = Math.max(0, D.offeneAufnahme()); bindung.n = 0; bindung.verworfen = false; bindung.kuerzerSeit = 0; bindung.uebrig = [];
          continue;
        }
        /* In einer frueheren Aufnahme, und gezogen wird nur der Pfeil der
           spaeteren (Scheibe frei machen): die fruehere bleibt offen. */
        var nurFrei = !!bindung && !!bindung.frei;
        if ((gebunden || nachReset) && bindung.schluessel === schluessel && !nurFrei) D.aufnahmeAuffuellen();
        if (gebunden || nachReset) bindung = null;
        continue;
      }
      if (x.typ === 'korrektur') {
        /* Autodarts hat einen Dart der Aufnahme umgestellt: steht sie noch
           (laeuft oder wartet aufs Ziehen) und wurde in der App nichts von
           Hand geaendert, stellt die App ihn mit um. */
        schlange.shift();
        if (gebunden && !bindung.verworfen && bindung.schluessel === schluessel && D.offeneAufnahme() === soll(bindung) && x.nr <= bindung.n && D.dartKorrigieren && D.dartKorrigieren(bindung.basis + x.nr, x.m, x.n)) {
          hinweis('Autodarts hat Dart ' + (bindung.basis + x.nr) + ' auf ' + x.label + ' korrigiert – in der App auch.');
          if (D.aufnahmeSchluessel() !== schluessel) bindung.schluessel = schluessel + '#vorbei';
        } else hinweis('Autodarts hat einen Dart auf ' + x.label + ' korrigiert – bitte prüfen.');
        continue;
      }
      if (x.typ === 'entfernt') {
        schlange.shift();
        if (gebunden && !bindung.verworfen && bindung.schluessel === schluessel && bindung.n === x.nr && D.offeneAufnahme() === soll(bindung)) {
          D.letztenDartZurueck();
          bindung.n--;
          hinweis('Autodarts hat einen Dart zurückgenommen – in der App auch.');
        } else {
          if (gebunden && bindung.n >= x.nr) bindung.n = x.nr - 1;
          hinweis('Autodarts hat einen Dart zurückgenommen – bitte prüfen.');
        }
        continue;
      }
      /* Dart */
      if (gebunden && (bindung.frueher || nachzuholen(schluessel)) && schluessel && bindung.verworfen !== true && !gehalten()) umbinden(schluessel);
      /* Erster Dart nach dem Zuruecksetzen: gehoert zur selben App-Aufnahme. */
      if (!gebunden && bindung && bindung.wartetNeu && bindung.schluessel === schluessel && !gehalten()) {
        bindung.basis = Math.max(0, D.offeneAufnahme()); bindung.n = 0;
        bindung.a = x.a; bindung.wartetNeu = false; bindung.altA = null;
        gebunden = true;
      }
      /* Steht in X01 noch die letzte Aufnahme (drei Darts oder Bust, nicht
         gezogen)? Ein weiterer Dart derselben Aufnahme der Bruecke (nach
         einem Bust weitergeworfen) zaehlt nicht; der erste Dart einer neuen
         bucht sie (das Ziehen kam nicht an) und gilt dann dem Naechsten. */
      if (D.aufnahmeGehalten && D.aufnahmeGehalten()) {
        if (gebunden) {
          schlange.shift();
          if (bindung.schluessel === schluessel && bindung.uebrig.length < 3) bindung.uebrig.push(x);
          hinweis('Aufnahme ist schon vorbei – ' + x.label + ' nicht gebucht.');
          continue;
        }
        D.aufnahmeAuffuellen();
        bindung = null;
        continue;
      }
      if (D.offeneAufnahme() < 0 || !schluessel) { schlange.shift(); hinweis('Kein Spiel am Wurf – ' + x.label + ' nicht gebucht.'); continue; }
      if (gebunden && bindung.schluessel !== schluessel) {
        schlange.shift();
        hinweis('Aufnahme ist schon vorbei – ' + x.label + ' nicht gebucht.');
        continue;
      }
      if (!gebunden) bindung = neueBindung(x.a, schluessel, 0);
      /* Ein angefangener Punktewert im Feld wuerde sonst neben den Darts stehen. */
      ui.input = '';
      /* Mit Position (Bruecke ab 1.1.0): die Statistik weiss, wo der Dart sass. */
      var ok = D.spielDart(x.m, x.n, x.pos ? { ax: x.pos.x, ay: x.pos.y } : null);
      if (!ok) {
        /* Schonfrist (Dialog gerade zu, Bildschirmwechsel): gleich nochmal. */
        if (jetzt - x.at < 1500) { setTimeout(abarbeiten, 120); break; }
        schlange.shift();
        hinweis(x.label + ' konnte nicht gebucht werden.');
        continue;
      }
      schlange.shift();
      bindung.n++; bindung.frei = false;
      /* Weiterer Dart derselben Aufnahme der Bruecke? Nur wenn die App-Aufnahme noch laeuft. */
      if (D.aufnahmeSchluessel() !== schluessel) { bindung.beendet = schluessel; bindung.schluessel = schluessel + '#vorbei'; }
    }
    merken();
    zeichnen();
  }
  /* Nach einem Zuruecksetzen meldet die Brücke 1.3.0 das echte Ziehen nicht
     (ihre Liste ist leer). Der Zustand "Takeout" von Autodarts sagt es aber:
     dann wie ein Ziehen behandeln. */
  function ziehenNachReset() {
    if (!bindung || !bindung.wartetNeu || !cfg.an) return;
    if (!/takeout\s*(in\s*progress|started)|takeoutinprogress|takeoutstarted/i.test(board.board || '')) return;
    if (schlange.some(function (x) { return x.typ === 'ziehen' && x.a === bindung.altA; })) return;
    schlange.push({ typ: 'ziehen', a: bindung.altA, at: Date.now() });
    abarbeiten();
  }

  /* ================= Abgleich nach einer Korrektur =================
     Nimmt der Spieler in der App einen Dart zurueck, den Autodarts gezaehlt
     hat (Fehlerkennung, z. B. beim Ziehen), steht er bei Autodarts noch in
     der Liste. Nach drei Darts erkennt Autodarts aber keinen weiteren - der
     letzte echte Dart fehlte dann. Darum: hat die App eine Weile weniger
     Darts als Autodarts in dieser Aufnahme, wird Autodarts zurueckgesetzt.
     Es zaehlt danach von vorn, und der naechste Dart landet in der App
     hinter den schon stehenden. Das Leeren der Liste ist kein Ziehen.
     Waehrend von Hand korrigiert wird, etwas laenger warten (zurueck und
     neu eintippen soll kein Zuruecksetzen ausloesen). */
  function abgleichen() {
    if (D && cfg.an) { folgen(); wiederOffen(); merken(); }
    if (!D || !bindung || bindung.verworfen || bindung.wartetNeu || !cfg.an) return;
    var schl = D.aufnahmeSchluessel(), nach = nachzuholen(schl);
    if (vorbei(bindung) && !bindung.frueher && !nach) return;
    var offen = D.offeneAufnahme();
    var faellig = bindung.frueher || nach || (bindung.nachholen && schl === bindung.schluessel) ? !gehalten() : schl === bindung.schluessel && offen < soll(bindung);
    if (!schl || offen < 0 || !faellig || ziehenWartet() || gesperrt(D.ui())) { bindung.kuerzerSeit = 0; return; }
    if (!bindung.kuerzerSeit) { bindung.kuerzerSeit = Date.now(); return; }
    var warten = vonHand() ? 3000 : 1200;
    if (Date.now() - bindung.kuerzerSeit < warten) return;
    if (!verbunden && (bindung.frueher || nach)) return;   // erst wieder verbinden
    if (bindung.frueher || nach) umbinden(schl);
    var b = bindung;
    b.nachholen = false;
    if (steuerBar.indexOf('reset') < 0 || !verbunden) {
      b.verworfen = 'ohne';
      hinweis('Autodarts zählt noch ' + b.n + ' Darts. Nach dem Ziehen stimmt es wieder.');
      return;
    }
    b.verworfen = true;
    b.uebrig = [];
    steuern('reset', function (ok) {
      if (ok) hinweis('Autodarts zählt neu – der nächste Dart ist Dart ' + (offen + 1) + '.');
      else { if (bindung === b) b.verworfen = 'fehler'; hinweis('Autodarts ließ sich nicht zurücksetzen. Nach dem Ziehen stimmt es wieder.'); }
    }, true);
  }
  /* Autodarts zuruecksetzen, in jeder Spielart: Autodarts leert
     seine Liste und zaehlt von vorn, die Aufnahme in der App bleibt, wie sie
     ist. Auch das ist kein Ziehen - sonst fuellte es mit Fehlwuerfen auf. */
  function zuruecksetzen(fertig) {
    if (!cfg.an || steuerLaeuft) { if (fertig) fertig(false); return; }
    if (!verbunden || !board.verbunden) { hinweis(lage().text + ' – neu starten geht gerade nicht.'); if (fertig) fertig(false); return; }
    if (steuerBar.indexOf('reset') < 0) { hinweis('Diese Brücke kann Autodarts nicht zurücksetzen. Neue Brücke: Einstellungen › Autodarts.'); if (fertig) fertig(false); return; }
    var b = bindung && !bindung.wartetNeu && (bindung.n > 0 || bindung.nachholen) && !ziehenWartet() ? bindung : null, vorher = b ? b.verworfen : false;
    if (b && b.frueher) umbinden(D.aufnahmeSchluessel());
    if (b) { b.nachholen = false; b.verworfen = true; b.uebrig = []; }
    steuern('reset', function (ok) {
      if (!ok && b && bindung === b && b.verworfen === true) b.verworfen = vorher;
      if (fertig) fertig(ok);
    }, true);
  }

  /* ================= Ein Knopf: "Autodarts neu starten" =================
     Julius 01.01.2027: eine Auswahl statt Zuruecksetzen, Kalibrieren und
     Erkennung neu starten. Haengt Autodarts beim Ziehen, genuegt das schnelle
     Zuruecksetzen. Hilft das nicht, steht es aus einem anderen Grund oder
     wird der Knopf gleich noch einmal gedrueckt, startet die Erkennung ganz
     neu (stop/start). Zurueckgesetzt wird immer zuerst: nur so ist die
     Wurfliste danach leer, und die Aufnahme in der App bleibt stehen. */
  var knopfZeit = 0;
  function erkennungNeu(fertig) {
    if (steuerBar.indexOf('neustart') < 0) { if (fertig) fertig(false); return; }
    steuern('neustart', fertig, true);
  }
  function ganzNeu(fertig) { zuruecksetzen(function () { erkennungNeu(fertig); }); }
  function neuStarten() {
    if (!cfg.an || steuerLaeuft) return;
    if (!verbunden || !board.verbunden || steuerBar.indexOf('reset') < 0) { zuruecksetzen(); return; }
    var jetzt = Date.now(), nochmal = jetzt - knopfZeit < 60000, art = wacheArt();
    knopfZeit = jetzt;
    function voll(ok) { hinweis(ok ? 'Autodarts startet neu. Gleich geht es weiter, die Aufnahme hier bleibt stehen.' : 'Autodarts ließ sich nicht neu starten. Läuft Autodarts Desktop am PC?'); }
    if (nochmal || (art !== 'hand' && art !== 'steckt')) { hinweis('Autodarts startet neu …'); ganzNeu(voll); return; }
    zuruecksetzen(function (ok) {
      if (ok) hinweis('Autodarts neu gestartet. Die Aufnahme hier bleibt stehen.');
      setTimeout(function () { if (!ok || (wacheArt() && Date.now() - wacheSeit > WACHE.pruefen * 0.6)) erkennungNeu(voll); }, ok ? WACHE.pruefen : 0);
    });
  }

  /* ================= Waechter gegen Haenger =================
     Eine kurze Beruehrung oder ein Schatten sieht fuer Autodarts aus wie eine
     Hand: es wechselt auf "Takeout in progress" und zaehlt bis zum Ende davon
     keinen Dart. Manchmal kommt es von selbst nicht zurueck. Echtes Ziehen
     dauert rund 0,3 bis 2,5 s (gemessen in ha-autodarts, PR 172); wer laenger
     so steht, haengt. Erste Hilfe ist reset (dasselbe wie "Reset" in
     Autodarts), die zweite stop/start - eine dauerhaft gemeldete Hand (Licht
     geaendert) loest nachweislich nur das. Danach nur noch ein Hinweis, kein
     endloses Neustarten. */
  var WACHE = { hand: 5000, steckt: 30000, steht: 6000, nochmal: 8000, pruefen: 2500, ruhe: 10000, weiter: 700 };
  var wacheWas = '', wacheSeit = 0, wacheVersuche = 0, wacheTakt = 0;
  /* Laeuft unser Zuruecksetzen noch, oder war es gerade (ueber den Server kommt
     die geleerte Liste etwas spaeter)? Zeigt Autodarts eine Hand, wird gezogen. */
  var resetZeit = 0;
  function leertGerade() { return (resetZeit === Infinity || Date.now() - resetZeit < (cfg.board ? 2500 : 700)) && wacheArt() !== 'hand'; }
  /* Beim Eintreffen des Zustands, nicht erst im Takt: in einem gedrosselten
     Fenster saehen zwei kurze Ziehen sonst aus wie eine lange Hand. */
  function wacheSehen() { var art = wacheArt(); if (art !== wacheWas) { wacheWas = art; wacheSeit = Date.now(); } }
  function wacheArt() {
    var k = String(board.board || '').toLowerCase().replace(/[^a-z]/g, '');
    if (/^takeout(inprogress|started)/.test(k)) return 'hand';
    if (k === 'takeout') return 'steckt';      // drei Darts gezaehlt, das Ziehen nie gesehen
    return k === 'stopped' ? 'steht' : '';
  }
  function wacheAn() {
    return !!(D && cfg.an && habeSperre && !abgeloest && verbunden && board.verbunden && steuerBar.indexOf('reset') >= 0 &&
      (D.aufnahmeSchluessel() || (D.bullOffen && D.bullOffen())));
  }
  function bewachen() {
    var jetzt = Date.now(), art = wacheArt();
    wacheSehen();
    if (!wacheAn() || jetzt - wacheTakt > 5000) wacheSeit = jetzt;   // kein Spiel oder gerade aufgewacht
    wacheTakt = jetzt;
    if (!art) { if (!steuerLaeuft && jetzt - wacheSeit > WACHE.ruhe) wacheVersuche = 0; return; }
    if (steuerLaeuft) { wacheSeit = jetzt; return; }
    if (wacheVersuche > 2 || jetzt - wacheSeit < (wacheVersuche ? Math.max(WACHE.nochmal, WACHE[art]) : WACHE[art])) return;
    wacheSeit = jetzt; wacheVersuche++;
    if (wacheVersuche > 2) {
      hinweis(art === 'steht' ? 'Die Erkennung startet nicht. Bitte am PC in Autodarts nachsehen.' : 'Autodarts sieht dauernd eine Bewegung. Steht etwas vor der Kamera oder hat sich das Licht geändert?');
      return;
    }
    if (wacheVersuche === 2 || art === 'steht') { hinweis('Autodarts hängt und startet neu …'); ganzNeu(wiederDa); return; }
    zuruecksetzen(function (ok) { if (ok && art === 'hand') hinweis('Autodarts hing und zählt wieder.'); });
  }
  /* Steht noch eine angefangene Aufnahme: sagen, wo es weitergeht - wer in der
     Zwischenzeit geworfen hat, traegt es nach oder geht auf "Weiter". */
  function wiederDa(ok) {
    var n = ok && D ? D.offeneAufnahme() : 0;
    if (n > 0 && n < 3) hinweis('Autodarts zählt wieder. Weiter mit Dart ' + (n + 1) + ' dieser Aufnahme.');
  }
  /* Der Spieler ist von Hand weitergegangen ("Weiter", Aufnahme getippt),
     Autodarts haelt aber noch die alte Aufnahme: bis zum Ziehen zaehlte es
     dort keinen Dart des Naechsten. Wie "Next" in Autodarts: zuruecksetzen. */
  var weiterSeit = 0;
  function weitergegangen() {
    var b = bindung, schl = wacheAn() ? D.aufnahmeSchluessel() : null;
    var los = !!b && !!schl && b.a !== null && b.n > 0 && !b.verworfen && !b.wartetNeu && !b.frueher && !b.nachholen && !b.frei && !vorbei(b) &&
      schl !== b.schluessel && spielVon(schl) === spielVon(b.schluessel) && !schlange.length && !steuerLaeuft && wacheArt() !== 'hand' && !gesperrt(D.ui());
    if (!los) { weiterSeit = 0; return; }
    if (!weiterSeit) { weiterSeit = Date.now(); return; }
    if (Date.now() - weiterSeit < WACHE.weiter) return;
    weiterSeit = 0; bindung = null; abgelegtA = b.a;
    steuern('reset', function (ok) { if (!ok && !bindung) { abgelegtA = null; b.verworfen = 'ohne'; bindung = b; } }, true);
  }
  setInterval(function () { bewachen(); weitergegangen(); }, 250);
  /* Beim Korrigieren steht "Zurück zu Autodarts" ueber den Tasten. Wo dafuer
     kein Platz ist (Cricket hochkant), wird der Knopf oben dazu. */
  function zurueckOben() {
    if (!cfg.an || !vonHand()) return false;
    return !Array.prototype.some.call(document.querySelectorAll('.screen.active [data-action="ad-zurueck"]'), function (b) { return b.offsetWidth > 0 && b.offsetHeight > 0; });
  }
  var handStand = false;
  setInterval(function () {
    if (zurueckOben() !== handStand) { handStand = !handStand; if (handStand && panelAuf) schliessen(); else zeichnen(); }
  }, 120);
  setInterval(function () { if (schlange.length || geparkt.length || (bindung && bindung.uebrig.length)) abarbeiten(); if (D && cfg.board) handSehen(); abgleichen(); }, 120);

  /* ================= Anzeige ================= */
  var chip = null, panel = null, hinweisBox = null, hinweisTimer = null;
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function aufbauen() {
    var stil = el('style');
    stil.textContent =
      '.ad-chip{position:fixed;left:0;right:0;margin:0 auto;width:max-content;top:4px;z-index:2147483000;display:flex;align-items:center;gap:8px;padding:6px 12px;opacity:.9;border-radius:999px;' +
      'background:rgba(20,16,17,.92);border:1px solid #3a3032;color:#e8e2e2;font:600 13px/1 var(--font-cond,system-ui);letter-spacing:.04em;cursor:pointer;min-height:30px;white-space:nowrap}' +
      '.ad-chip i{width:10px;height:10px;border-radius:50%;background:#666;flex:none}.ad-chip.gruen i{background:#3ccf7a}.ad-chip.gelb i{background:#e6b93a}.ad-chip.rot i{background:#e5484d}' +
      '.ad-chip.hand{min-height:44px;padding:6px 18px;opacity:1;background:#f2eeee;border-color:#f2eeee;color:#151011;font-size:15px}' +
      '.ad-chip .ad-v{opacity:.75;font-weight:500}' +
      '.ad-panel{position:fixed;left:0;right:0;margin:0 auto;top:42px;z-index:2147483001;width:min(360px,calc(100vw - 20px));padding:16px;border-radius:16px;background:#151112;border:1px solid #3a3032;color:#e8e2e2;font:15px/1.4 var(--font-body,system-ui);box-shadow:0 12px 40px rgba(0,0,0,.5)}' +
      '.ad-panel h3{margin:0 0 8px;font:700 18px var(--font-cond,system-ui);letter-spacing:.03em}.ad-panel p{margin:6px 0;color:#bdb4b4}.ad-panel label{display:block;margin:10px 0 4px;font-size:13px;color:#9a8f90}' +
      '.ad-panel input{width:100%;box-sizing:border-box;padding:10px;border-radius:10px;border:1px solid #3a3032;background:#0e0b0c;color:#fff;font:15px ui-monospace,monospace}' +
      '.ad-panel .ad-zeile{display:flex;gap:8px;margin-top:12px}.ad-panel button{flex:1;min-height:44px;border-radius:12px;border:1px solid #3a3032;background:#221b1d;color:#fff;font:700 15px var(--font-cond,system-ui);cursor:pointer}' +
      '.ad-panel button.an{background:#f2eeee;color:#111}.ad-panel button:disabled{opacity:.4;cursor:default}.ad-panel code{font-size:13px;color:#e8e2e2}' +
      '.ad-chip[hidden]{display:none}.ad-schritte{list-style:none;margin:12px 0;padding:0;display:flex;flex-direction:column;gap:8px}' +
      '.ad-schritte li{display:flex;gap:10px;align-items:flex-start}.ad-schritte i{flex:none;width:22px;height:22px;border-radius:50%;border:2px solid #3a3032;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:13px;color:#06140b}' +
      '.ad-schritte li.ok i{background:#3ccf7a;border-color:#3ccf7a}.ad-schritte b{display:block;font-weight:600;color:#e8e2e2}.ad-schritte small{display:block;color:#9a8f90;font-size:13px}' +
      '.ad-klein{font-size:13px}.ad-mehr{margin-top:12px}.ad-mehr summary{cursor:pointer;color:#9a8f90;font-size:13px;min-height:32px}' +
      '.ad-hinweis{position:fixed;left:50%;top:52px;pointer-events:none;transform:translateX(-50%);z-index:2147483002;max-width:min(520px,calc(100vw - 32px));padding:10px 14px;border-radius:12px;background:#2a1d1f;border:1px solid #e5484d;color:#fff;font:600 14px/1.35 var(--font-body,system-ui)}' +
      '.ad-hinweis[hidden]{display:none}';
    document.head.appendChild(stil);
    chip = el('button', 'ad-chip'); chip.type = 'button'; chip.setAttribute('aria-label', 'Autodarts');
    chip.addEventListener('click', function () { if (zurueckOben()) { window.__dart.action('ad-zurueck'); handStand = false; zeichnen(); return; } if (panelAuf) schliessen(); else oeffnen(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && panelAuf) { e.preventDefault(); schliessen(); } }, true);
    panel = el('div', 'ad-panel'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Autodarts');
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-ad]'); if (!b) return;
      var was = b.getAttribute('data-ad');
      if (was === 'an') {
        if (!cfg.an && !cfg.board && !schritte().every(function (x) { return x.ok; })) return;
        cfg.an = !cfg.an; speichern(); verbinden();
        if (window.__dart) window.__dart.render();
      }
      if (was === 'speichern') { var i = panel.querySelector('input'); cfg.adresse = (i.value || VORGABE).trim(); speichern(); verbinden(); }
      if (was === 'nehmen') { uebernehmen(); return; }
      if (was === 'zu') { schliessen(); return; }
      if (was === 'neu') { if (cfg.an) neuStarten(); else steuern('neustart'); return; }
      zeichnen();
    });
    hinweisBox = el('div', 'ad-hinweis'); hinweisBox.hidden = true; hinweisBox.setAttribute('role', 'status');
    document.body.appendChild(chip); document.body.appendChild(panel); document.body.appendChild(hinweisBox);
  }
  function hinweis(text) {
    if (!hinweisBox) return;
    hinweisBox.textContent = text; hinweisBox.hidden = false;
    if (hinweisTimer) clearTimeout(hinweisTimer);
    hinweisTimer = setTimeout(function () { hinweisBox.hidden = true; }, 4500);
  }
  function lage() {
    if (cfg.board && abgeloest) return { farbe: 'gelb', text: 'Ein anderes Gerät zählt', mehr: 'Diese Scheibe zählt gerade auf einem anderen Gerät mit. Hier übernehmen: Autodarts antippen.' };
    if (cfg.board && habeSperre) {
      if (!verbunden) return { farbe: 'rot', text: 'Keine Verbindung zum Server', mehr: 'Hat dieses Gerät Internet und bist du angemeldet?' };
      if (!brueckeDa) return { farbe: 'rot', text: 'PC an der Scheibe nicht verbunden', mehr: 'Ist der PC an, im WLAN und nicht eingeschlafen? Beim Zuklappen muss Windows auf „Nichts unternehmen“ stehen, und die Brücke muss laufen.' };
    }
    if (!verbunden && !habeSperre) return { farbe: 'gelb', text: 'Brücke in anderem Fenster', mehr: 'Ein anderes Fenster dieser App hält gerade die Verbindung zur Brücke. Dieses hier übernimmt, sobald es vorne ist.' };
    if (!verbunden) return { farbe: 'rot', text: 'Brücke nicht erreichbar', mehr: 'Läuft die Brücke (Startmenü › Okki Liga)? Hat der Browser den Zugriff auf dieses Gerät erlaubt (Schloss links in der Adresszeile › Website-Einstellungen)?' };
    if (!board.verbunden) return { farbe: 'gelb', text: 'Autodarts nicht verbunden', mehr: 'Autodarts Desktop starten und dort die Erkennung starten.' };
    var b = (board.board || '').toLowerCase();
    if (/takeout/.test(b)) return { farbe: 'gelb', text: 'Pfeile ziehen' };
    if (/^calibrat/.test(b)) return { farbe: 'gelb', text: 'Autodarts kalibriert …', mehr: 'Kurz warten, bis die Erkennung wieder läuft.' };
    if (/^start/.test(b)) return { farbe: 'gelb', text: 'Autodarts startet …' };
    if (!/throw|takeout/.test(b)) return { farbe: 'gelb', text: 'Erkennung gestoppt', mehr: 'In Autodarts Desktop die Erkennung starten.' };
    return { farbe: 'gruen', text: 'Autodarts bereit' };
  }
  /* Die vier Schritte der Einrichtung, jeweils erledigt oder nicht. */
  function schritte() {
    var b = (board.board || '').toLowerCase();
    return [
      { ok: verbunden, text: 'Brücke läuft', mehr: 'Installationsprogramm herunterladen und ausführen.' },
      { ok: verbunden && board.verbunden, text: 'Autodarts Desktop verbunden', mehr: 'Autodarts Desktop starten.' },
      { ok: verbunden && board.verbunden && /throw|takeout/.test(b), text: 'Erkennung läuft und ist kalibriert', mehr: 'In Autodarts kalibrieren (alle drei Rahmen grün) und die Erkennung starten.' },
      { ok: cfg.geprueft, text: 'Testwurf erkannt', mehr: 'Einen Dart werfen. Er wird beim Einrichten nicht gebucht.' }
    ];
  }
  var SPIEL_SCREENS = ['game', 'cricket', 'rtw', 'finisher', 'kaiwen', 'hunter'];
  var spielStand = '';   // zuletzt im Spielbild gezeigter Zustand
  function zeichnen() {
    if (!chip) return;
    var l = lage();
    /* Im Spiel nur, wenn Autodarts an ist: der Zustand, klein oben. */
    chip.hidden = !cfg.an;
    var hand = zurueckOben();
    chip.className = 'ad-chip ' + l.farbe + (hand ? ' hand' : '');
    chip.setAttribute('aria-label', hand ? 'Zurück zu Autodarts' : 'Autodarts');
    var letzte = verlauf.slice(-3).filter(function (x) { return x !== '|'; }).join(' ');
    chip.innerHTML = hand ? '<span>‹ Zurück zu Autodarts</span>' : '<i></i><span>' + esc(l.text) + '</span>' + (letzte ? '<span class="ad-v">' + esc(letzte) + '</span>' : '') +
      (schlange.length ? '<span class="ad-v">· ' + schlange.length + ' wartet</span>' : '');
    panel.hidden = !panelAuf;
    /* Einstellungen › Autodarts zeigt die Schritte selbst: bei jeder
       Aenderung neu zeichnen lassen. */
    if (einstAuf && window.__dart && window.__dart.render) {
      var sig = JSON.stringify([cfg.an, lage().text, schritte().map(function (x) { return x.ok; }), verlauf.length, autostart && autostart.moeglich, autostart && autostart.an, kopplung, brueckeVersion]);
      if (sig !== einstStand && !(document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName))) { einstStand = sig; window.__dart.render(); }
    }
    /* Im Spiel steht der Zustand auch ueber der Scheibe (X01, Grossanzeige,
       Cricket, RTW, Finisher): aendert er sich, sofort neu zeichnen - sonst
       blieb dort der alte Stand bis zum naechsten Dart (Julius 07.12.). */
    if (cfg.an && window.__dart && window.__dart.state && window.__dart.render &&
        SPIEL_SCREENS.indexOf(window.__dart.state().screen) >= 0 && l.text !== spielStand) {
      spielStand = l.text;
      if (!(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) window.__dart.render();
    }
    if (window.__dart && window.__dart.state && window.__dart.state().screen === 'setup' && !(document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName))) {
      var karte = document.getElementById('karte-einstellungen');
      var text = cfg.an ? l.text : 'aus';
      if (karte && karte.getAttribute('data-ad-stand') !== text) window.__dart.render();
    }
    if (!panelAuf) return;
    var fokus = document.activeElement && panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
    if (fokus) return;   // nicht unter dem Tippen neu zeichnen
    var st = schritte(), fertig = st.every(function (x) { return x.ok; });
    panel.innerHTML = '<h3>Autodarts an diesem Gerät</h3>' +
      '<p>' + (cfg.an ? 'Eingeschaltet: jedes Spiel an diesem Gerät zählt über die Kameras. Von Hand nur noch korrigieren.'
        : 'Die Kameras erkennen jeden Dart, die App bucht ihn. Erst wenn alles grün ist, lässt es sich einschalten.') + '</p>' +
      (cfg.board ? '<p><b>' + esc(cfg.board.name) + '</b>: ' + esc(l.text) + '.' + (l.mehr ? ' ' + esc(l.mehr) : '') + '</p><ol hidden>' : '<ol class="ad-schritte">') + st.map(function (x) {
        return '<li class="' + (x.ok ? 'ok' : '') + '"><i aria-hidden="true">' + (x.ok ? '✓' : '') + '</i><span><b>' + esc(x.text) + '</b>' + (x.ok ? '' : '<small>' + esc(x.mehr) + '</small>') + '</span></li>';
      }).join('') + '</ol>' +
      (verlauf.length ? '<p class="ad-klein">Zuletzt erkannt: <code>' + esc(verlauf.join(' ')) + '</code></p>' : '') +
      '<div class="ad-zeile">' +
        (cfg.an ? '<button type="button" data-ad="an">Ausschalten</button>'
          : '<button type="button" data-ad="an" class="an"' + (fertig || cfg.board ? '' : ' disabled') + '>Einschalten</button>') +
        '<button type="button" data-ad="zu">Schließen</button></div>' + steuerKnoepfe() +
      (cfg.board ? '' : '<details class="ad-mehr"><summary>Adresse der Brücke</summary><input id="ad-adresse" value="' + esc(cfg.adresse) + '" spellcheck="false" autocomplete="off" aria-label="Adresse der Brücke">' +
        '<div class="ad-zeile"><button type="button" data-ad="speichern">Verbinden</button></div><p class="ad-klein">Brücke ' + (brueckeVersion ? esc(brueckeVersion) : '–') + '</p></details>');
  }
  /* Autodarts haengt (Kreis nicht gruen)? Aus der App neu starten oder
     kalibrieren, ohne an den PC (Julius 07.12.). Die Bruecke reicht nur
     diese festen Befehle an den Board Manager weiter. */
  var STEUER_TEXT = { neustart: 'Autodarts neu starten', kalibrieren: 'Kalibrieren', reset: 'Zurücksetzen' };
  function steuern(befehl, fertig, leise) {
    if (steuerLaeuft || steuerBar.indexOf(befehl) < 0) { if (fertig) fertig(false); return; }
    steuerLaeuft = befehl; if (befehl === 'reset') resetZeit = Infinity; zeichnen();
    if (!leise) hinweis((STEUER_TEXT[befehl] || befehl) + ' – an Autodarts geschickt …');
    fetch(basis() + '/steuern?befehl=' + encodeURIComponent(befehl), cfg.board ? { method: 'POST', headers: { 'X-Darts-App': '1' }, credentials: 'same-origin' } : { method: 'POST' })
      .then(function (r) { return r.json().catch(function () { return { ok: r.ok }; }); })
      .then(function (d) {
        if (leise) return !!(d && d.ok);
        if (d && d.ok) hinweis(befehl === 'kalibrieren' ? 'Autodarts kalibriert. Scheibe frei lassen, bis der Kreis grün ist.' : (STEUER_TEXT[befehl] || befehl) + ': erledigt.');
        else hinweis('Autodarts: ' + ((d && d.fehler) || 'hat nicht geklappt') + '.');
        return !!(d && d.ok);
      })
      .catch(function () { if (!leise) hinweis('Die Brücke hat nicht geantwortet.'); return false; })
      .then(function (ok) { steuerLaeuft = ''; if (befehl === 'reset') resetZeit = ok ? Date.now() : 0; zeichnen(); if (fertig) fertig(ok); });
  }
  function steuerKnoepfe() {
    if (cfg.board && abgeloest) return '<div class="ad-zeile"><button type="button" data-ad="nehmen" class="an">Hier übernehmen</button></div>';
    if (!verbunden || !board.verbunden || !steuerBar.length) return '';
    return '<div class="ad-zeile"><button type="button" data-ad="neu"' + (steuerLaeuft ? ' disabled' : '') + '>' + (steuerLaeuft ? '…' : 'Autodarts neu starten') + '</button></div>';
  }
  function uebernehmen() { abgeloest = false; nehmen = zufall(); verbinden(); }
  function oeffnen() {
    panelAuf = true;
    if (!strom) verbinden(); else zeichnen();
    var b = panel.querySelector('button:not([disabled])');
    if (b) b.focus();
  }
  function schliessen() {
    panelAuf = false;
    if (!cfg.an && !einstAuf) aufhoeren();
    zeichnen();
  }

  /* ================= Start ================= */
  function start() {
    D = window.__dart;
    if (!D || !D.spielDart || !D.offeneAufnahme || !D.aufnahmeSchluessel) { setTimeout(start, 200); return; }
    aufbauen();
    verbinden();
    /* Wird ein wartender Tab sichtbar, holt er sich die Verbindung. */
    document.addEventListener('visibilitychange', function () {
      if (sichtbar() && brauchtVerbindung() && !habeSperre) sperreAnfordern(true);
      if (sichtbar()) wachen(6000);
    });
    window.addEventListener('online', function () { wachen(6000); });
    /* Aus dem Zurueck-Speicher (bfcache) wiederhergestellt: neu verbinden. */
    window.addEventListener('pagehide', function () { aufhoeren(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) verbinden(); });
  }
  window.DartAutodarts = {
    zustand: function () { return { sperre: habeSperre, an: cfg.an, geprueft: cfg.geprueft, verbunden: verbunden, board: board, schlange: schlange.length, letzteSeq: letzteSeq, verlauf: verlauf.slice(), geparkt: geparkt.length, bindung: bindung ? { a: bindung.a, n: bindung.n, basis: bindung.basis, verworfen: bindung.verworfen, wartetNeu: bindung.wartetNeu, uebrig: bindung.uebrig.length } : null, bull: bullA }; },
    verbinden: verbinden,
    /* Fuer app.js: ist Autodarts an diesem Geraet an, und wie steht es? */
    an: function () { return cfg.an; },
    /* Aus dem Startbild: ein schon eingerichtetes Geraet (Testwurf erkannt)
       gleich einschalten - sonst false, dann oeffnet app.js die Einrichtung. */
    einschalten: function () {
      if (!cfg.geprueft && !cfg.board) return false;
      abgeloest = false; nehmen = zufall();
      cfg.an = true; speichern(); verbinden();
      return true;
    },
    /* Neustart und Kalibrieren ueber die Bruecke (ab 1.3.0). */
    steuerBar: function () { return verbunden && board.verbunden ? steuerBar.slice() : []; },
    steuern: steuern,
    neuStarten: neuStarten,
    wache: WACHE,   // Fristen des Waechters (Tests verkuerzen sie)
    ausschalten: function () { if (!cfg.an) return; cfg.an = false; speichern(); verbinden(); },
    lage: function () { return cfg.an ? lage() : { farbe: '', text: 'aus' }; },
    oeffnen: function () { if (panel) oeffnen(); },
    /* Fuer Einstellungen › Autodarts (app.js): Stand, Verbindung waehrend
       die Seite offen ist, Einschalten wenn alles gruen, Adresse. */
    status: function () {
      return { an: cfg.an, geprueft: cfg.geprueft, verbunden: verbunden, lage: lage(), schritte: schritte(), adresse: cfg.adresse, version: brueckeVersion,
        board: cfg.board ? { id: cfg.board.id, name: cfg.board.name } : null, abgeloest: abgeloest,
        kopplung: kopplung, kopplungFehler: kopplungFehler, kopplungLaeuft: kopplungLaeuft,
        boards: boards, boardsFehler: boardsFehler, code: code ? code.text : '', codeFehler: codeFehler, codeLaeuft: codeLaeuft,
        pc: PC, autostart: verbunden ? autostart : null, autostartFehler: autostartFehler, verlauf: verlauf.slice(-6).filter(function (x) { return x !== '|'; }) };
    },
    boardsHolen: boardsHolen,
    uebernehmen: uebernehmen,
    /* Am Tablet: diese gekoppelte Scheibe zaehlt hier. */
    boardWaehlen: function (id) {
      var b = (boards || []).filter(function (x) { return x.id === id; })[0] || (cfg.board && cfg.board.id === id ? cfg.board : null);
      if (!b) return;
      quelleSetzen({ id: b.id, name: b.name });
      cfg.an = true; speichern(); verbinden();
    },
    codeHolen: function () {
      if (codeLaeuft) return;
      codeLaeuft = true; codeFehler = ''; code = null; neuZeichnen();
      ruf('POST', '/api/autodarts/code').then(function (d) {
        code = { nr: String(d.nr), text: String(d.code) };
        codeTimer = setTimeout(codeFragen, 2000);
      }).catch(function (e) { codeFehler = e && e.message ? e.message : 'Keine Verbindung zum Server.'; })
        .then(function () { codeLaeuft = false; neuZeichnen(); });
    },
    codeWeg: function () { code = null; codeFehler = ''; clearTimeout(codeTimer); neuZeichnen(); },
    /* Zurueck zur Bruecke am selben PC. */
    boardWeg: function () { cfg.an = false; quelleSetzen(null); if (PC) verbinden(); else { sperreAbgeben(); zeichnen(); } },
    /* Kopplung ganz loesen, vom Tablet oder PC aus. */
    boardLoeschen: function (id) {
      ruf('DELETE', '/api/autodarts/boards/' + id).catch(function (e) { boardsFehler = e.message; }).then(function () { boardsHolen(true); });
    },
    /* Am PC an der Scheibe: die Bruecke mit dem angemeldeten Konto koppeln.
       Danach zaehlt dieses Fenster nicht mehr selbst mit - einschalten
       laesst es sich jederzeit wieder. */
    koppeln: function (an, fertig) {
      if (kopplungLaeuft || !kopplung) return;
      kopplungLaeuft = true; kopplungFehler = '';
      var ziel = cfg.adresse.replace(/\/+$/, '') + '/koppeln';
      function anBruecke(d) {
        return fetch(ziel, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
          .then(function (r) { return r.json(); }, function () { throw new Error('Die Brücke hat nicht geantwortet.'); })
          .then(function (k) { if (k.fehler) throw new Error(k.fehler); kopplung = k; });
      }
      (an ? ruf('POST', '/api/autodarts/boards', { name: kopplung.rechner }).then(function (d) {
        return anBruecke({ id: d.id, token: d.token, name: d.name }).then(function () {
          if (cfg.an) { cfg.an = false; speichern(); verbinden(); }
        }, function (e) { ruf('DELETE', '/api/autodarts/boards/' + d.id).catch(function () {}); throw e; });
      }) : anBruecke({ weg: true }))
        .catch(function (e) { kopplungFehler = e && e.message ? e.message : 'Hat nicht geklappt.'; })
        .then(function () { kopplungLaeuft = false; boardsHolen(true); if (fertig) fertig(); });
      if (fertig) fertig();
    },
    /* "Mit Windows starten" schaltet die Bruecke selbst (nur ihre EXE). */
    autostartSetzen: function (an, fertig) {
      autostartFehler = '';
      fetch(cfg.adresse.replace(/\/+$/, '') + '/autostart?an=' + (an ? '1' : '0'), { method: 'POST' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && typeof d.an === 'boolean') autostart = { moeglich: !!d.moeglich, an: d.an };
          if (d && d.fehler) autostartFehler = String(d.fehler);
        })
        .catch(function () { autostartFehler = 'Die Brücke hat nicht geantwortet.'; })
        .then(function () { if (fertig) fertig(); });
    },
    einrichtung: function (auf) {
      if (einstAuf === !!auf) return;
      einstAuf = !!auf; einstStand = '';
      /* Erst nach dem laufenden Zeichnen verbinden - sonst zeichnete die
         App mitten in sich selbst noch einmal (Kritik 29.11.). */
      if (einstAuf) boardsHolen(true);
      if (einstAuf && (PC || cfg.an || cfg.board)) setTimeout(function () { if (einstAuf && !strom) verbinden(); }, 0);
      else if (!cfg.an && !panelAuf) aufhoeren();
    },
    einschaltenFertig: function () {
      if (cfg.an || !schritte().every(function (x) { return x.ok; })) return false;
      cfg.an = true; speichern(); verbinden();
      return true;
    },
    adresseSetzen: function (a) {
      cfg.adresse = String(a || '').trim() || VORGABE; speichern(); verbinden();
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
