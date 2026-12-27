/*
 * Der Score-Ansager fuer Spiele mit Autodarts (Julius 27.12.2026): sagt am
 * Ende der Aufnahme die Punkte an, dazu "Game on" zum Start des Legs und
 * "Game shot" beim Finish. Die Stimme ist computererzeugt (Higgsfield,
 * ElevenLabs, Stimme "H"), keine Aufnahme und kein Klon eines echten Ansagers.
 *
 * Je Ansage eine Datei in ansager/. Sie werden zum Spielstart geladen
 * (rund 3 MB) und bleiben verpackt im Speicher; entpackt wird erst beim
 * Ansagen. Der AudioContext kommt aus js/sound.js. Fehlt diese Datei oder
 * eine Ansage (Einzeldatei-Buendel, kein Netz), bleibt es einfach still.
 * WANN angesagt wird, entscheidet js/app.js.
 */
(function () {
  'use strict';
  var ORDNER = 'ansager/';
  var WORTE = ['game-on', 'game-shot', 'game-shot-match', 'no-score'];
  /* Mit drei Darts nicht zu werfen - dafuer gibt es keine Datei. */
  var UNMOEGLICH = [163, 166, 169, 172, 173, 175, 176, 178, 179];
  var SPAET_MS = 4000;      // so spaet passt eine Ansage nicht mehr zum Spiel
  var GLEICHZEITIG = 6;     // Ladevorgaenge beim Vorausladen
  var dateien = {};         // Schluessel -> Promise auf den ArrayBuffer
  var geladen = false;
  var nr = 0, uhr = null, laufend = null;

  function hole(key) {
    if (!dateien[key]) {
      dateien[key] = fetch(ORDNER + key + '.mp3').then(function (r) {
        if (!r.ok) throw new Error('Ansage fehlt: ' + key);
        return r.arrayBuffer();
      });
      /* Beim naechsten Mal neu versuchen. */
      dateien[key].catch(function () { delete dateien[key]; });
    }
    return dateien[key];
  }

  function laden() {
    if (geladen || typeof fetch !== 'function') return;
    geladen = true;
    var offen = WORTE.slice();
    for (var n = 180; n >= 1; n--) if (UNMOEGLICH.indexOf(n) < 0) offen.push(String(n));
    function weiter() {
      var key = offen.shift();
      if (key) hole(key).then(weiter, weiter);   // was fehlt, holt sage() noch einmal
    }
    for (var i = 0; i < GLEICHZEITIG; i++) weiter();
  }

  function still() {
    nr++;
    if (uhr) { clearTimeout(uhr); uhr = null; }
    if (laufend) { try { laufend.stop(); } catch (e) { /* schon zu Ende */ } laufend = null; }
  }

  /* Eine Ansage nach warteMs. Eine neue loest die laufende ab. */
  function sage(key, warteMs) {
    still();
    var S = window.DartSound;
    if (!S || !S.mit || typeof fetch !== 'function') return;
    var meine = nr, bis = Date.now() + (warteMs || 0) + SPAET_MS;
    var gilt = function () { return meine === nr && Date.now() < bis; };
    uhr = setTimeout(function () {
      uhr = null;
      hole(key).then(function (roh) {
        if (!gilt()) return;
        S.mit(function (ctx) {
          if (!gilt()) return;
          /* decodeAudioData verbraucht den Puffer, darum eine Kopie. */
          ctx.decodeAudioData(roh.slice(0), function (b) {
            if (!gilt()) return;
            var q = ctx.createBufferSource();
            q.buffer = b;
            q.connect(ctx.destination);
            q.onended = function () { if (laufend === q) laufend = null; };
            laufend = q;
            q.start();
          }, function () { /* bleibt still */ });
        });
      }).catch(function () { /* bleibt still */ });
    }, warteMs || 0);
  }

  window.DartAnsager = { laden: laden, sage: sage, still: still };
})();
