/*
 * Konto-Schicht: Anmelden, Registrieren, Roster, Zuordnung alter Profile.
 *
 * Diese Datei ist OPTIONAL. Ohne Server – Einzeldatei-Bündel, index.html per
 * Doppelklick – meldet sie sich gar nicht erst an, und die App läuft wie
 * bisher rein lokal weiter. Deshalb steht hier auch keine Spiellogik.
 *
 * Angedockt wird ausschließlich über window.__dart (siehe js/app.js).
 */
(function () {
  'use strict';

  // Ohne Server gibt es niemanden, bei dem man sich anmelden könnte.
  if (location.protocol.indexOf('http') !== 0) return;

  var D = null;                    // Brücke zu app.js
  var nutzer = null;               // angemeldeter Account oder null
  var ehemalige = [];              // Kennungen geloeschter Konten
  var EHEMALIG = 'Ehemaliges Mitglied';
  var roster = [];                 // alle Accounts
  var ansicht = 'login';           // login | register | vergessen | neu | konto | passwort | zuordnung
  var reset = null;                // ?passwort=TOKEN aus der Mail: { token, name, gueltig }
  var sitzungHinterLink = null;    // per Passwort-Link gekommen, obwohl die Sitzung noch lebt: der angemeldete Nutzer
  var meldung = '';                // Fehler- oder Erfolgstext
  var meldungArt = 'fehler';
  var beschaeftigt = false;
  /* Eigenes Profil geaendert, aber noch nicht hochgeladen. Der Merker
     ueberlebt einen Reload (localStorage): seit der Finish-Tabelle haengen
     an einer offenen Aenderung vierzig gezaehlte Darts und eine Rechnung. */
  var PROFIL_OFFEN = 'dart-turnier-profil-offen';
  var profilOffen = false;
  try { profilOffen = localStorage.getItem(PROFIL_OFFEN) === '1'; } catch (e) { /* egal */ }
  function profilOffenSetzen(an) {
    profilOffen = an;
    try { if (an) localStorage.setItem(PROFIL_OFFEN, '1'); else localStorage.removeItem(PROFIL_OFFEN); } catch (e) { /* egal */ }
  }
  var gesperrtFlag = false;        // Anmeldung noetig, bevor die App benutzbar ist
  var einladung = null;            // { token, art, von, gueltig } aus ?einladung=... im Link

  var SICHERUNG = 'dart-turnier-vor-anmeldung';

  /* ================= Server ================= */

  function ruf(methode, pfad, body, extra) {
    var opt = {
      method: methode,
      headers: { 'X-Darts-App': '1' },
      // Ohne credentials schickt der Browser das Session-Cookie nicht mit,
      // wenn die Seite von einer anderen Herkunft geladen wurde.
      credentials: 'same-origin'
    };
    // keepalive: die Anfrage ueberlebt das Wegschalten/Sperren der Seite.
    if (extra && extra.keepalive) opt.keepalive = true;
    if (body !== undefined) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(pfad, opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (daten) {
        if (!res.ok) {
          var e = new Error(daten.fehler || 'Der Server hat die Anfrage abgelehnt.');
          e.status = res.status;
          e.daten = daten;   // z. B. der aktuelle Stand bei 409 im Online-Spiel
          throw e;
        }
        return daten;
      });
    });
  }

  /* ================= Profile und Roster ================= */

  function istAccount(id) { return String(id).indexOf('u_') === 0; }

  /* Nur das eigene Profil und Gastspieler lassen sich hier ändern. */
  function darfBearbeiten(id) {
    if (!istAccount(id)) return true;
    return !!nutzer && id === nutzer.id;
  }

  /*
   * Eigenes Profil geändert (Name, Bild, Farbe). Muss zum Server, sonst
   * überschreibt der nächste Abgleich die Änderung wieder mit dem alten Stand.
   * Solange das nicht durch ist, gilt der lokale Stand – siehe profilOffen.
   */
  function profilGeaendert(id) {
    if (!nutzer || id !== nutzer.id) return;
    profilOffenSetzen(true);
    sichereProfil().catch(function (e) {
      /* Kein Netz: bleibt offen und geht beim nächsten Abgleich raus. */
      /* Von einem anderen Geraet abgemeldet: sagen, statt still zu scheitern.
         Die Aenderung bleibt hier stehen und geht nach dem Anmelden raus. */
      if (e && e.status === 401 && D && D.ui && !D.ui().overlay) {
        D.ui().overlay = { type: 'hinweis', titel: 'Nicht mehr angemeldet', text: 'Dieses Gerät wurde abgemeldet. Deine Änderung ist hier gespeichert und wird übertragen, sobald du dich neu anmeldest (Seite neu laden).' };
        D.render();
      }
    });
  }

  /* Neue E-Mail (Anmeldename) fuer das eigene Konto - der Server prueft
     Form und ob sie frei ist. Das aktuelle Passwort muss mit: eine
     uebernommene Session allein soll die Anmeldeadresse nicht umbiegen
     koennen (sonst waere das Konto per Passwort-Reset dauerhaft weg). */
  function emailAendern(email, passwort) {
    if (!nutzer) return Promise.reject(new Error('Nicht angemeldet.'));
    if (!passwort) return Promise.reject(new Error('Bitte gib dein aktuelles Passwort ein, um die E-Mail zu ändern.'));
    return ruf('PATCH', '/api/me', { email: email, password: passwort }).then(function (daten) {
      nutzer = daten.nutzer;
      merkeServer(nutzer);
      neuZeichnen(true);
    });
  }

  /* Einstellungen › Team (DRT-135): nach dem Speichern von Team oder Rollen
     den eigenen Stand frisch holen - Teamname, Logo-Stand und die eigene
     Rolle stehen im Profil. */
  function auffrischen() {
    if (!nutzer) return Promise.resolve(null);
    return ruf('GET', '/api/me').then(function (daten) {
      if (!daten || !daten.nutzer || !nutzer || daten.nutzer.id !== nutzer.id) return null;
      nutzer = daten.nutzer;
      merkeServer(nutzer);
      return nutzer;
    });
  }

  /* Immer nur ein PATCH zur Zeit: der naechste vergleicht erst gegen die
     Antwort des vorigen, sonst ginge "hin und gleich zurueck" verloren. */
  var profilLauf = null;
  function sichereProfil() {
    var warte = profilLauf ? profilLauf.catch(function () {}) : Promise.resolve();
    var lauf = warte.then(sichereProfilJetzt);
    profilLauf = lauf;
    var fertig = function () { if (profilLauf === lauf) profilLauf = null; };
    lauf.then(fertig, fertig);
    return lauf;
  }
  function sichereProfilJetzt() {
    if (!nutzer) return Promise.resolve();
    var p = D.profile(nutzer.id);
    if (!p) return Promise.resolve();
    /* Den vollen Namen nur mitschicken, wenn hier einer steht (oder er hier
       bewusst geleert wurde): ein Geraet mit altem Stand wuerde sonst einen
       inzwischen von einem Kollegen nachgetragenen Namen loeschen. */
    var weg = !!p.vollWeg;
    var soll = { name: p.name, avatar: p.avatar, hue: p.hue, dbl: p.dbl || null, voll: p.voll || (weg ? '' : undefined), finish: p.finish || null,
      kuerzel: p.kuerzel || null, wurfhand: p.wurfhand || null };
    /* Nur schicken, was hier anders ist als der zuletzt bekannte Stand des
       Servers: sonst ueberschreibt dieses Geraet mit seinem alten Namen, was
       ein zweites Geraet inzwischen geaendert hat (Haertetest 26.12.). */
    var gleich = function (a, b) { return JSON.stringify(a == null || a === '' ? null : a) === JSON.stringify(b == null || b === '' ? null : b); };
    /* Das Finish-Profil wird lokal ergaenzt (Spielweise): den Serverstand
       genauso ergaenzen, sonst gaelte es immer als geaendert. */
    var ist = { finish: nutzer.finish ? JSON.parse(JSON.stringify(nutzer.finish)) : null, dbl: nutzer.dbl };
    try { if (D.finishNachruesten) D.finishNachruesten(ist); } catch (e) { ist.finish = nutzer.finish; }
    var body = {};
    Object.keys(soll).forEach(function (k) { if (soll[k] !== undefined && !gleich(soll[k], k === 'finish' ? ist.finish : nutzer[k])) body[k] = soll[k]; });
    if (!Object.keys(body).length) {
      if (p.voll || weg) delete p.vollWeg;
      profilOffenSetzen(false);
      return Promise.resolve();
    }
    return ruf('PATCH', '/api/me', body).then(function (daten) {
      nutzer = daten.nutzer;
      if (weg && !p.voll) delete p.vollWeg;
      if (p.voll) delete p.vollWeg;
      profilOffenSetzen(false);
    });
  }

  /* Voller Name eines Kollegen, der noch keinen hinterlegt hat (Aufstellung
     im Ligaspiel). Ohne Netz bleibt er hier stehen und geht mit dem naechsten
     Kader-Abruf raus. */
  var VOLL_OFFEN = 'dart-voll-offen';
  function vollOffen() {
    try { var o = JSON.parse(localStorage.getItem(VOLL_OFFEN) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }
  function vollOffenSetzen(id, voll) {
    var o = vollOffen();
    if (voll) o[id] = voll; else delete o[id];
    try { if (Object.keys(o).length) localStorage.setItem(VOLL_OFFEN, JSON.stringify(o)); else localStorage.removeItem(VOLL_OFFEN); } catch (e) { /* dann eben ohne Nachreichen */ }
  }
  function vollSenden(id, voll) {
    return ruf('POST', '/api/konto/voller-name', { id: id, voll: voll }).then(function () { vollOffenSetzen(id, null); }, function (e) {
      /* Abgelehnt (z. B. inzwischen selbst eingetragen): nicht noch einmal. */
      if (e && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) vollOffenSetzen(id, null);
    });
  }
  function vollNachtragen(id, voll) {
    if (nutzer && id === nutzer.id) { profilGeaendert(id); return; }
    /* Erst merken: steht die Anmeldung noch aus, geht er spaeter raus. */
    vollOffenSetzen(id, voll);
    if (nutzer) vollSenden(id, voll);
  }

  /* Profilbilder landen in einem style-Attribut (avatarHTML). Nur was
     wirklich wie ein Bild aussieht, kommt durch – ein Anführungszeichen oder
     eine Klammer darin wäre ein Weg, fremdes Skript einzuschleusen. Dieselbe
     Regel prüft der Server; hier fängt sie Altbestand ab, der vor der
     Prüfung gespeichert wurde. */
  var BILD_MUSTER = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/]+=*$/;
  function sauberesBild(a) {
    return typeof a === 'string' && a.length <= 400000 && BILD_MUSTER.test(a) ? a : null;
  }

  /* Jeder Account braucht ein Profil, sonst taucht er in Aufstellung und
     Rangliste nicht auf – career() zählt nur über S.profiles. */
  function rosterInProfile() {
    var S = D.state();
    var nachId = {};
    S.profiles.forEach(function (p) { nachId[p.id] = p; });

    var eigenesNachgeruestet = false;
    var offen = vollOffen();
    var vollVon = function (r) { return (String(r.voll || '').trim().indexOf(' ') > 0 ? r.voll : offen[r.id] || r.voll) || null; };
    roster.forEach(function (r) {
      var p = nachId[r.id];
      if (p) {
        // Eigenes Konto mit altem Lieblingsdoppel, aber ohne Finish-Profil
        // auf dem Server: die uebersetzte Gruppe einmal hochschicken.
        if (nutzer && r.id === nutzer.id && r.dbl && !r.finish) eigenesNachgeruestet = true;
        // Eigenes Profil mit noch nicht hochgeladener Änderung: der lokale
        // Stand ist der neuere und darf nicht plattgemacht werden.
        if (profilOffen && nutzer && r.id === nutzer.id) return;
        /* Der Kader ist der frische Serverstand: auch der Vergleichsstand fuer
           sichereProfil() zieht mit, sonst ginge ein Zurueckaendern nie hoch. */
        if (nutzer && r.id === nutzer.id) {
          ['name', 'avatar', 'hue', 'dbl', 'finish', 'kuerzel', 'wurfhand'].forEach(function (k) { if (r[k] !== undefined) nutzer[k] = r[k]; });
          if (r.voll !== undefined) nutzer.voll = r.voll || null;
        }
        p.name = r.name;
        p.avatar = sauberesBild(r.avatar);
        if (typeof r.hue === 'number' && r.hue >= 0) p.hue = r.hue;
        // Das Lieblingsdoppel gehoert dem Account, nicht dem Geraet: so gilt
        // es auch, wenn ein Kollege den Abend auf seinem iPad mitschreibt.
        p.dbl = r.dbl || null;
        // Lieblingsgruppen und die eigene Finish-Tabelle (Checkout-Engine)
        // gehoeren ebenfalls zum Account. Ein Konto, das nur das alte
        // Lieblingsdoppel kennt, wird hier wie beim Laden in die Gruppe
        // uebersetzt (8 -> D16) - sonst verloere es seinen Favoriten.
        p.finish = r.finish && typeof r.finish === 'object' ? r.finish : null;
        if (D.finishNachruesten) D.finishNachruesten(p);
        p.kuerzel = r.kuerzel || null;
        p.wurfhand = r.wurfhand || null;
        // Der buergerliche Name ebenso -- er steht auf dem Spielbericht.
        p.voll = vollVon(r);
        p.hidden = false;
        // Testkonto: kommt nur bei dem an, der es sehen darf -- und zaehlt
        // dort in keine Statistik.
        p.test = !!r.test;
        // Gast-Konto (eigener Gast-Code): sichtbar und mit Statistik, aber
        // kein Ligaspieler.
        p.gastKonto = !!r.gastKonto;
      } else {
        S.profiles.push({
          id: r.id, name: r.name, avatar: sauberesBild(r.avatar),
          hue: typeof r.hue === 'number' && r.hue >= 0 ? r.hue : D.freeHue(),
          dbl: r.dbl || null,
          finish: r.finish && typeof r.finish === 'object' ? r.finish : null,
          kuerzel: r.kuerzel || null,
          wurfhand: r.wurfhand || null,
          voll: vollVon(r),
          test: !!r.test,
          gastKonto: !!r.gastKonto,
          created: Date.now()
        });
        if (D.finishNachruesten) D.finishNachruesten(S.profiles[S.profiles.length - 1]);
      }
    });
    if (eigenesNachgeruestet && !profilOffen) profilGeaendert(nutzer.id);

    /*
     * Ein Account, der nicht mehr im Kader steht, ist stillgelegt worden.
     * Sein Profil gehört dann nicht mehr in die Aufstellung.
     *
     * Hat er nie gespielt oder sind seine Spiele weg, fliegt das Profil ganz
     * raus – sonst sammeln sich unter "Spieler" Karteileichen mit dem
     * Vermerk „ausgeblendet", die niemand mehr loswird. Hängen noch Spiele
     * daran, wird es nur ausgeblendet: im Archiv steht bloß die Kennung,
     * ohne Profil stünde dort „Unbekannt".
     */
    /* Geloeschte Konten: Name und Bild auch in alten Spielen weg. */
    var weg = {};
    ehemalige.forEach(function (id) { weg[id] = 1; });
    S.profiles.forEach(function (p) {
      if (!weg[p.id]) return;
      p.name = EHEMALIG; p.voll = null; p.avatar = null; p.kuerzel = null; p.wurfhand = null; p.finish = null; p.dbl = null;
      p.hidden = true;
    });
    /* Mitgereiste Namen in den Spielen auch - sonst laedt das Geraet sie
       beim naechsten Hochladen wieder hoch. Und raus aus der Aufstellung. */
    if (ehemalige.length) {
      S.history.forEach(function (h) {
        if (h && h.namen && typeof h.namen === 'object') ehemalige.forEach(function (id) { if (h.namen[id]) h.namen[id] = EHEMALIG; });
      });
      S.lineup = S.lineup.filter(function (id) { return !weg[id]; });
    }

    var imKader = {};
    roster.forEach(function (r) { imKader[r.id] = 1; });
    var raus = {};
    S.profiles.forEach(function (p) {
      if (!istAccount(p.id) || imKader[p.id]) return;
      if (D.letztesSpielAm(p.id)) p.hidden = true;
      else raus[p.id] = 1;
    });
    if (Object.keys(raus).length) {
      S.profiles = S.profiles.filter(function (p) { return !raus[p.id]; });
      S.lineup = S.lineup.filter(function (id) { return !raus[id]; });
    }

    D.save();
  }

  /* Lokale Profile, zu denen wir noch nicht wissen, wer das ist. */
  function offeneZuordnung() {
    return D.state().profiles.filter(function (p) {
      return !istAccount(p.id) && !p.gast && !p.hidden;
    });
  }

  function holeRoster() {
    // Erst die eigene offene Aenderung hochschicken, dann den Stand holen --
    // sonst holt man sich den alten Namen zurueck, den man gerade geaendert hat.
    var vorlauf = profilOffen ? sichereProfil().catch(function () {}) : Promise.resolve();
    var offen = vollOffen();
    if (nutzer) Object.keys(offen).forEach(function (id) {
      vorlauf = vorlauf.then(function () { return vollSenden(id, offen[id]); });
    });
    return vorlauf.then(function () {
      return ruf('GET', '/api/users');
    }).then(function (daten) {
      roster = daten.nutzer || [];
      ehemalige = Array.isArray(daten.ehemalige) ? daten.ehemalige : [];
      rosterInProfile();
    });
  }

  /* ================= Anmeldezustand ================= */

  function nachAnmeldung(neuerNutzer) {
    nutzer = neuerNutzer;
    mitteilungenStand = null;
    setzeSchranke(false);
    merkeServer(nutzer);
    /* Tipp-Gast (Einladung zum WM-Tippspiel): nur der WM-Bereich - keine
       Spielerliste, kein Abgleich der Spiele, der Server sagt dazu ohnehin 403. */
    if (nutzer && nutzer.nurWm) {
      roster = [];
      ansicht = 'konto';
      letzterSchluessel = null;
      D.setScreen('wm');
      return Promise.resolve();
    }
    return holeRoster().then(function () {
      if (window.DartSync) window.DartSync.angemeldet(nutzer);
      /* Vorauswahl fuer den Spielstart: nur ich - oder das letzte Spiel des Abends. */
      if (D.lineupVorbelegen && D.lineupVorbelegen()) D.save();
      if (offeneZuordnung().length) {
        // Erst klären, wer wer ist – danach geht es in die App.
        ansicht = 'zuordnung';
        letzterSchluessel = null;
        D.setScreen('konto');
      } else {
        // Ganz normaler Anmeldevorgang: nach dem Anmelden ist man drin.
        ansicht = 'konto';
        letzterSchluessel = null;
        D.setScreen('setup');
      }
    });
  }

  function abmelden() {
    // Erst die Schranke setzen, dann rendern – sonst blitzt die App kurz auf.
    function zurueckZurAnmeldung() {
      nutzer = null;
      roster = [];
      setzeSchranke(true);
      merkeServer(null);
      if (window.DartSync) window.DartSync.abgemeldet();
      ansicht = 'login'; mitteilungenStand = null;
      setzeMeldung('Du bist abgemeldet. Deine Spiele bleiben auf diesem Gerät gespeichert.', 'ok');
      neuZeichnen();
    }
    /* Vorher das Push-Abo dieses Geraets loesen - solange die Session noch
       gilt, denn der Server nimmt das Abmelden des Abos nur angemeldet an.
       Sonst bekaeme das Bar-iPad weiter die Mitteilungen des Vorgaengers,
       bis sich der Naechste anmeldet. Klappt es nicht (kein Netz, kein
       Service Worker, der `ready` nie aufloest), geht es nach drei Sekunden
       trotzdem weiter: das Abmelden darf daran nie haengen bleiben. */
    var pushWeg;
    try { pushWeg = pushAbmelden(); } catch (e) { pushWeg = Promise.resolve(); }
    var frist = new Promise(function (loese) { setTimeout(loese, 3000); });
    return Promise.race([pushWeg.catch(function () {}), frist]).then(function () {
      return ruf('POST', '/api/logout');
    }).then(zurueckZurAnmeldung).catch(function () {
      // Ohne Netz lässt sich die Session serverseitig nicht beenden. Auf
      // diesem Gerät abmelden ist trotzdem richtig – der Server räumt die
      // Session spätestens nach 90 Tagen selbst weg.
      zurueckZurAnmeldung();
    });
  }

  /* ================= Zuordnung alter Profile ================= */

  /*
   * Beim ersten Anmelden zeigt die Historie noch auf lokale Kennungen. Wer
   * hier einem Account zugeordnet wird, dessen Vergangenheit wandert mit –
   * einmalig und unumkehrbar, deshalb vorher eine Sicherung wegschreiben.
   */
  function zuordnungSpeichern(box) {
    var map = {};
    var gaeste = [];
    box.querySelectorAll('select[data-profil]').forEach(function (sel) {
      var lokal = sel.getAttribute('data-profil');
      if (sel.value === 'gast') gaeste.push(lokal);
      else if (sel.value) map[lokal] = sel.value;
    });

    // Denselben Account zweimal zu vergeben würde zwei Historien
    // ineinanderschieben, die nicht zusammengehören.
    var belegt = {};
    for (var lokal in map) {
      if (belegt[map[lokal]]) {
        setzeMeldung('Ein Account kann nur einem Profil zugeordnet werden. Bitte nochmal prüfen.', 'fehler');
        neuZeichnen(true);
        return;
      }
      belegt[map[lokal]] = 1;
    }

    try {
      localStorage.setItem(SICHERUNG, localStorage.getItem('dart-turnier-v1') || '');
    } catch (e) {
      // Kein Platz für die Sicherung: dann lieber nichts umschreiben.
      setzeMeldung('Es liess sich keine Sicherung anlegen. Bitte Speicherplatz freigeben.', 'fehler');
      neuZeichnen(true);
      return;
    }

    gaeste.forEach(function (id) {
      var p = D.profile(id);
      if (p) p.gast = true;
    });
    if (Object.keys(map).length) D.ersetzeSpielerIds(map);
    D.save();

    ansicht = 'konto';
    setzeMeldung('Zuordnung gespeichert. Deine bisherigen Spiele zählen jetzt auf die Accounts.', 'ok');
    // Die zugeordneten Spiele gehören jetzt Accounts – also hochladen.
    if (window.DartSync) window.DartSync.nachZuordnung();
    neuZeichnen();
  }

  /* ================= Zeichnen ================= */

  function setzeMeldung(text, art) {
    meldung = text;
    meldungArt = art || 'fehler';
  }

  function esc(s) { return D.esc(String(s == null ? '' : s)); }

  /*
   * Was die Ansicht ausmacht – und ausdrücklich NICHT `beschaeftigt`: sonst
   * würde das Formular beim Absenden neu aufgebaut und die eingetippten
   * Felder wären leer, bevor sie ausgelesen sind.
   */
  /*
   * Woran erkennt man, dass sich der Konto-Bildschirm geändert hat?
   *
   * Nur an Ansicht und Nutzer zu hängen war zu wenig: ein frisch
   * hochgeladenes Profilbild änderte davon nichts, also blieb die Karte
   * stehen und zeigte weiter den leeren Kreis. Dasselbe galt für den Namen,
   * das Lieblingsdoppel und für Bilder der Kollegen in der Mitspieler-Liste.
   *
   * Beim eigenen Profil steht das Bild selbst im Schlüssel – es ist dieselbe
   * Zeichenkette wie beim letzten Mal, der Vergleich kostet also nichts. Beim
   * Kader reicht die Länge: dort geht es nur darum, ein Neuzeichnen
   * auszulösen.
   */
  function ansichtSchluessel() {
    var eigen = nutzer && D ? D.profile(nutzer.id) : null;
    var einl = einladung ? '|e:' + einladung.token + ':' + (einladung.art || '') + ':' + (einladung.gueltig === undefined ? '?' : einladung.gueltig ? 1 : 0) : '';
    var kader = roster.map(function (r) {
      return r.id + ':' + (r.avatar ? r.avatar.length : 0) + ':' + (r.name || '') + ':' + (r.dbl || 0);
    }).join(',');
    var rs = reset ? '|r:' + (reset.gueltig === undefined ? '?' : reset.gueltig ? 1 : 0) + ':' + (reset.name || '') : '';
    return ansicht + einl + rs + '|' + (nutzer ? nutzer.id : '-') + '|' + kader +
      '|' + (eigen ? eigen.name : '') + '|' + (eigen ? eigen.dbl || 0 : 0) +
      '|' + (eigen && eigen.avatar ? eigen.avatar : '');
  }

  /* `auto` ist der autocomplete-Wert: damit bieten Passwort-Manager beim
     Anmelden das gespeicherte Passwort an und schlagen beim Registrieren
     ein neues vor, statt beides zu raten. */
  function feld(id, label, typ, hinweis, auto) {
    return '<label class="konto-feld"><span>' + esc(label) + '</span>' +
      '<input id="' + id + '" type="' + typ + '" autocapitalize="none" autocorrect="off" spellcheck="false"' +
      (auto ? ' autocomplete="' + auto + '"' : '') + (id === 'konto-name' ? ' maxlength="30"' : '') +
      (hinweis ? ' placeholder="' + esc(hinweis) + '"' : '') + '></label>';
  }

  function htmlLogin() {
    /* Passwort vergessen: Adresse eingeben, Link kommt per Mail. */
    if (ansicht === 'vergessen') {
      return '<div class="card konto-karte">' +
        '<h2>Passwort vergessen</h2>' +
        '<p class="hint">Gib die E-Mail-Adresse deines Kontos ein. Du bekommst einen Link, mit dem du ein neues Passwort setzt – er gilt eine Stunde.</p>' +
        feld('konto-email', 'E-Mail', 'email', null, 'email') +
        '<button class="btn primary full" data-action="konto-vergessen-senden">Link schicken</button>' +
        '<button class="btn ghost full" data-action="konto-tab-login">Zurück zur Anmeldung</button>' +
        '</div>';
    }
    /* Aus der Mail gekommen: neues Passwort setzen. */
    if (ansicht === 'neu' && reset) {
      if (reset.gueltig === false) {
        return '<div class="card konto-karte">' +
          '<h2>Link abgelaufen</h2>' +
          '<p class="hint">Dieser Link ist abgelaufen oder schon benutzt. Fordere einfach einen neuen an.</p>' +
          '<button class="btn primary full" data-action="konto-vergessen">Neuen Link anfordern</button>' +
          '<button class="btn ghost full" data-action="konto-tab-login">Zur Anmeldung</button>' +
          '</div>';
      }
      return '<div class="card konto-karte">' +
        '<h2>Neues Passwort</h2>' +
        '<p class="hint">' + (reset.name ? 'Hallo ' + esc(reset.name) + ', vergib' : 'Vergib') + ' ein neues Passwort für dein Konto. Andere Geräte werden dabei abgemeldet.</p>' +
        feld('konto-pass-neu', 'Neues Passwort', 'password', 'mindestens 8 Zeichen', 'new-password') +
        feld('konto-pass-neu2', 'Nochmal', 'password', null, 'new-password') +
        '<button class="btn primary full" data-action="konto-passwort-setzen">Passwort setzen</button>' +
        '<button class="btn ghost full" data-action="konto-tab-login">Abbrechen</button>' +
        '</div>';
    }
    return '<div class="card konto-karte">' +
      '<div class="konto-tabs">' +
        '<button class="' + (ansicht === 'login' ? 'active' : '') + '" data-action="konto-tab-login">Anmelden</button>' +
        '<button class="' + (ansicht === 'register' ? 'active' : '') + '" data-action="konto-tab-register">Neu hier</button>' +
      '</div>' +
      (ansicht === 'register'
        ? (einladung && einladung.gueltig
          /* Per Link gekommen: der Code steckt im Token, nichts abzutippen. */
          ? '<p class="hint konto-einladung">' + (einladung.unsicher
              ? 'Du bist eingeladen – leg dir ein Konto an.'
              : 'Einladung von <b>' + esc(einladung.von || 'der Mannschaft') + '</b> – ' +
                (einladung.art === 'wm' ? 'zum <b>WM-Tippspiel</b>. Mit diesem Konto siehst du nur den WM-Bereich: Spielplan, deine Tipps und die Rangliste'
                  : einladung.art === 'mitglied' ? 'als Vereinsmitglied' : 'als Gast (mitspielen und Statistik, keine Liga)') + '. Leg dir ein Konto an.') + '</p>' +
            (einladung.art === 'wm' && !einladung.unsicher ? '<p class="hint">Wir speichern nur Name, E-Mail und deine Tipps, damit das Tippspiel läuft. Andere Mitspielende sehen deinen Namen, deine Tipps (ab Spielbeginn) und deine Punkte. Löschen kannst du das Konto jederzeit unter Einstellungen › Konto.</p>' : '') +
            '<input id="konto-invite" type="hidden" value="' + esc(einladung.token) + '">'
          : (einladung && einladung.gueltig === false
              ? '<p class="hint fehler">Dieser Einladungs-Link ist abgelaufen oder schon benutzt. Lass dir einen neuen schicken – oder nimm den Einladungscode aus der Gruppe.</p>'
              : '<p class="hint">Du brauchst den Einladungscode aus der Gruppe.</p>') +
            feld('konto-invite', 'Einladungscode', 'text', null, 'off')) +
          feld('konto-name', 'Anzeigename', 'text', 'wie dich alle nennen', 'nickname') +
          feld('konto-email', 'E-Mail', 'email', null, 'email') +
          feld('konto-pass', 'Passwort', 'password', 'mindestens 8 Zeichen', 'new-password') +
          '<button class="btn primary full" data-action="konto-register">Account anlegen</button>' +
          '<p class="hint">Mit der Registrierung gilt unsere <a href="datenschutz.html" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">Datenschutzerklärung</a>.</p>'
        : feld('konto-email', 'E-Mail', 'email', null, 'email') +
          feld('konto-pass', 'Passwort', 'password', null, 'current-password') +
          '<button class="btn primary full" data-action="konto-login">Anmelden</button>' +
          '<button class="btn ghost full" data-action="konto-vergessen">Passwort vergessen?</button>') +
      '<p class="hint">Einmal angemeldet, läuft die App auch ohne Netz weiter – ' +
        'die Spiele werden nachgereicht, sobald wieder Empfang da ist.</p>' +
      '</div>';
  }

  function htmlZuordnung() {
    var offen = offeneZuordnung();
    var frei = roster.slice();
    var zeilen = offen.map(function (p) {
      var opt = ['<option value="gast">— bleibt Gastspieler —</option>'];
      frei.forEach(function (r) {
        // Sich selbst schlägt man als Erstes vor: gleicher Name, gleiche Person.
        var passt = r.name.toLowerCase() === p.name.toLowerCase();
        opt.push('<option value="' + esc(r.id) + '"' + (passt ? ' selected' : '') + '>' + esc(r.name) + '</option>');
      });
      return '<div class="zuordnung-zeile">' +
        D.avatarHTML(p, 'sm') +
        '<div class="who"><div class="nm">' + esc(p.name) + '</div>' +
        '<div class="sm">lokales Profil</div></div>' +
        '<select data-profil="' + esc(p.id) + '">' + opt.join('') + '</select>' +
        '</div>';
    }).join('');

    return '<div class="card konto-karte">' +
      '<h2>Wer ist wer?</h2>' +
      '<p class="hint">Auf diesem Gerät gibt es Spieler aus der Zeit vor der Anmeldung. ' +
      'Ordne sie den Accounts zu, dann zählen ihre bisherigen Spiele dort weiter. ' +
      'Wer keinen Account hat, bleibt Gastspieler – das geht weiterhin.</p>' +
      zeilen +
      '<p class="hint">Das lässt sich später nicht mehr ändern. Eine Sicherung des ' +
      'jetzigen Standes wird vorher angelegt.</p>' +
      '<button class="btn primary full" data-action="konto-zuordnung-speichern">Zuordnung übernehmen</button>' +
      '</div>';
  }

  /* Das eigene Profil (Spielerausweis, Finish-Weg, Konto-Kachel) zeichnet
     app.js unter "Profil". Diese Karte bleibt fuer den Rueckweg nach dem
     Passwortwechsel und fuer Geraete ohne das neue Profil. */
  function htmlKonto() {
    var offen = offeneZuordnung().length;
    var syncText = window.DartSync ? window.DartSync.langText() : '';
    return '<div class="card konto-karte">' +
      '<div class="konto-kopf">' +
        D.avatarHTML(D.profile(nutzer.id), 'md') +
        '<div class="who"><div class="nm">' + esc(nutzer.name) + '</div>' +
        '<div class="sm">' + esc(nutzer.email) + '</div></div>' +
      '</div>' +
      (syncText ? '<p class="hint">' + esc(syncText) + '</p>' : '') +
      '<button class="btn full" data-action="konto-profil-seite">Zum Profil</button>' +
      (offen ? '<button class="btn full" data-action="konto-zuordnen">Alte Profile zuordnen (' + offen + ')</button>' : '') +
      '<button class="btn ghost full" data-action="konto-passwort">Passwort ändern</button>' +
      '<button class="btn ghost full" data-action="konto-logout">Abmelden</button>' +
      '<button class="btn ghost full" data-action="konto-loeschen">Konto löschen</button>' +
      '</div>';
  }

  function htmlPasswort() {
    return '<div class="card konto-karte">' +
      '<h2>Passwort ändern</h2>' +
      feld('konto-pass-alt', 'Bisheriges Passwort', 'password', null, 'current-password') +
      feld('konto-pass-neu', 'Neues Passwort', 'password', 'mindestens 8 Zeichen', 'new-password') +
      '<p class="hint">Deine anderen Geräte werden dabei abgemeldet.</p>' +
      '<button class="btn primary full" data-action="konto-passwort-speichern">Speichern</button>' +
      '<button class="btn ghost full" data-action="konto-zurueck">Zurück</button>' +
      '</div>';
  }

  /* Konto loeschen (Art. 17 DSGVO): mit Passwort bestaetigen. */
  function htmlLoeschen() {
    return '<div class="card konto-karte">' +
      '<h2>Konto löschen</h2>' +
      '<p class="hint">Gelöscht werden deine E-Mail-Adresse, dein Name, dein Bild, dein Passwort, ' +
        'deine Zusagen, Benachrichtigungen und die Spiele, die du allein eingetragen und gespielt hast. ' +
        'Spiele mit anderen Mitgliedern bleiben für sie erhalten, dort steht dann „Ehemaliges Mitglied“. ' +
        'Unterschriebene Spielberichte der Liga bleiben, wie die Ligaleitung sie bekommen hat.</p>' +
      '<p class="hint">Das lässt sich nicht rückgängig machen. Auf diesem Gerät bleiben deine Spiele gespeichert, bis du die Website-Daten im Browser löschst.</p>' +
      feld('konto-loesch-pass', 'Passwort zur Bestätigung', 'password', null, 'current-password') +
      '<button class="btn danger full" data-action="konto-loeschen-ok">Konto endgültig löschen</button>' +
      '<button class="btn ghost full" data-action="konto-zurueck">Abbrechen</button>' +
      '</div>';
  }

  var letzterSchluessel = null;

  function render() {
    var box = document.getElementById('konto-inhalt');
    if (!box) return;
    var schluessel = ansichtSchluessel();
    // Nur neu aufbauen, wenn sich die Ansicht wirklich ändert – sonst wären
    // halb getippte Passwörter nach jedem render() weg.
    if (schluessel !== letzterSchluessel) {
      letzterSchluessel = schluessel;
      var inhalt = nutzer
        ? (ansicht === 'zuordnung' ? htmlZuordnung() : ansicht === 'passwort' ? htmlPasswort() : ansicht === 'loeschen' ? htmlLoeschen() : '')
        : htmlLogin();
      /* Live-Region: Vorleser sagen "Passwort falsch" an, statt dass die
         Meldung stumm ueber dem Formular erscheint. Einmal beim Aufbau,
         der Text wird unten nur noch ausgetauscht. */
      box.innerHTML = '<p id="konto-meldung" class="konto-meldung hidden" role="status" aria-live="polite"></p>' + inhalt;
    }
    var m = document.getElementById('konto-meldung');
    if (m) {
      m.textContent = meldung;
      m.className = 'konto-meldung ' + meldungArt + (meldung ? '' : ' hidden');
    }
  }

  /*
   * `nurKonto` zeichnet nur diesen Bildschirm neu. Ohne das Flag geht der
   * Auftrag an app.js – nötig, wenn sich auch anderswo etwas geändert hat
   * (Nav-Knopf, Aufstellung im Setup, Rangliste).
   */
  function neuZeichnen(nurKonto) {
    letzterSchluessel = null;
    /* Angemeldet wohnt alles in den Einstellungen (app.js): dort haengen
       die Zeilen am Stand dieser Datei, also immer ganz neu zeichnen. */
    render();
    if (!nurKonto || nutzer) window.__dart.render();
  }

  /* Name dieses Geraets fuer "Angemeldete Geraete" (Einstellungen): Art
     und Browser, als App vom Home-Bildschirm "App". iPads melden sich in
     Safari als Mac - mit Touch sind sie ein iPad. */
  function geraetName() {
    var ua = navigator.userAgent || '';
    var ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var art = ipad ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android-Handy' : 'Android-Tablet')
      : /Windows/.test(ua) ? 'Windows-PC' : /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux-PC' : 'Gerät';
    var app = false;
    try { app = !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)); } catch (e) { app = false; }
    var br = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
    return art + (app ? ' · App' : br ? ' · ' + br : '');
  }

  function wert(id) {
    var el = document.getElementById(id);
    return el ? el.value : '';
  }

  /* ================= Aktionen ================= */

  function fehlerZeigen(e) {
    setzeMeldung(e && e.message ? e.message : 'Keine Verbindung zum Server.', 'fehler');
    beschaeftigt = false;
    neuZeichnenMitFeldern();
  }
  /* Das Formular wird neu gebaut: was schon eingetippt war, bleibt stehen. */
  function neuZeichnenMitFeldern() {
    var alt = {}, box = document.getElementById('konto-inhalt');
    if (box) box.querySelectorAll('input[id]').forEach(function (i) { if (i.type !== 'hidden') alt[i.id] = i.value; });
    neuZeichnen(true);
    Object.keys(alt).forEach(function (id) { var i = document.getElementById(id); if (i && i.type !== 'hidden' && !i.value) i.value = alt[id]; });
  }

  function aktion(name, el) {
    if (beschaeftigt) return;
    switch (name) {
      case 'konto-tab-login':
        ansicht = 'login'; setzeMeldung('');
        /* "Abbrechen" auf dem Passwort-Link, obwohl noch angemeldet: zurück in die App. */
        if (sitzungHinterLink) { var zurueck = sitzungHinterLink; sitzungHinterLink = null; reset = null; nachAnmeldung(zurueck); neuZeichnen(true); break; }
        neuZeichnen(true); break;
      case 'konto-tab-register':
        ansicht = 'register'; setzeMeldung(''); neuZeichnen(true); break;
      case 'konto-vergessen':
        ansicht = 'vergessen'; setzeMeldung(''); neuZeichnen(true); break;
      case 'konto-vergessen-senden': {
        var vgMail = wert('konto-email');
        beschaeftigt = true; setzeMeldung('Schicke den Link …', 'ok'); render();
        ruf('POST', '/api/passwort-vergessen', { email: vgMail })
          .then(function () {
            beschaeftigt = false; ansicht = 'login';
            setzeMeldung('Wenn es ein Konto mit dieser Adresse gibt, ist die Mail unterwegs. Der Link gilt eine Stunde – schau notfalls im Spam nach.', 'ok');
            neuZeichnen(true);
          })
          .catch(fehlerZeigen);
        break;
      }
      case 'konto-passwort-setzen': {
        var pn1 = wert('konto-pass-neu'), pn2 = wert('konto-pass-neu2');
        if (pn1 !== pn2) { setzeMeldung('Die beiden Passwörter sind nicht gleich.', 'fehler'); neuZeichnenMitFeldern(); break; }
        beschaeftigt = true; setzeMeldung('Setze das Passwort …', 'ok'); render();
        ruf('POST', '/api/passwort-neu', { token: reset ? reset.token : '', passwort: pn1, geraet: geraetName() })
          .then(function (daten) {
            beschaeftigt = false; reset = null; ansicht = 'login'; sitzungHinterLink = null;
            setzeMeldung('');
            return nachAnmeldung(daten.nutzer);
          })
          .catch(fehlerZeigen);
        break;
      }
      case 'konto-zurueck':
        /* Zurueck in Einstellungen › Konto und Zugang. */
        ansicht = 'konto'; setzeMeldung('');
        neuZeichnen(true); break;
      case 'konto-profil-seite':
        if (nutzer && D.eigenesProfil) D.eigenesProfil();
        break;
      case 'konto-zuordnen':
        ansicht = 'zuordnung'; setzeMeldung(''); D.setScreen('konto'); neuZeichnen(true); break;

      case 'konto-login': {
        // Erst lesen, dann zeichnen – nie umgekehrt.
        var anmeldung = { email: wert('konto-email'), password: wert('konto-pass'), geraet: geraetName() };
        beschaeftigt = true; setzeMeldung('Melde an …', 'ok'); render();
        ruf('POST', '/api/login', anmeldung)
          .then(function (daten) {
            beschaeftigt = false;
            setzeMeldung('');
            return nachAnmeldung(daten.nutzer);
          })
          .catch(fehlerZeigen);
        break;
      }

      case 'konto-register': {
        var anmeldedaten = {
          invite: wert('konto-invite'),
          name: wert('konto-name'),
          email: wert('konto-email'),
          password: wert('konto-pass'),
          hue: D.freeHue(),
          geraet: geraetName()
        };
        beschaeftigt = true; setzeMeldung('Lege den Account an …', 'ok'); render();
        ruf('POST', '/api/register', anmeldedaten)
          .then(function (daten) {
            beschaeftigt = false;
            setzeMeldung('');
            return nachAnmeldung(daten.nutzer);
          })
          .catch(fehlerZeigen);
        break;
      }

      case 'konto-logout':
        beschaeftigt = true;
        abmelden().catch(fehlerZeigen).then(function () { beschaeftigt = false; });
        break;

      /* Benachrichtigungen: je Thema Push und Mail, nur Push oder aus; Push
         auf diesem Geraet ein- und ausschalten; alle Beispiele an sich
         selbst. Der Dialog wohnt in app.js (Overlay "mitteilungen"). */
      case 'konto-mitteilungen':
        mitteilungenStand = null;
        D.ui().overlay = { type: 'mitteilungen' }; D.render();
        mitteilungenLaden().then(function () { D.render(); }).catch(function (e) {
          D.ui().overlay = { type: 'hinweis', titel: 'Benachrichtigungen', text: e && e.message ? e.message : 'Keine Verbindung zum Server.' };
          D.render();
        });
        break;
      case 'konto-mitteilung-kanal': {
        var kThema = el.getAttribute('data-thema'), kKanal = el.getAttribute('data-kanal');
        var kBody = {}; kBody[kThema] = kKanal;
        if (mitteilungenStand) { mitteilungenStand.einstellungen[kThema] = kKanal; D.render(); }
        ruf('PUT', '/api/mitteilungen/einstellungen', kBody).then(function (d) {
          if (mitteilungenStand) mitteilungenStand.einstellungen = d.einstellungen;
          D.render();
        }).catch(function (e) { mitteilungMeldung('Nicht gespeichert: ' + (e && e.message ? e.message : 'keine Verbindung')); });
        break;
      }
      case 'konto-push-an':
        beschaeftigt = true;
        pushAnmelden().then(function () { beschaeftigt = false; return mitteilungenLaden(); })
          .then(function () { mitteilungMeldung('Push ist an. Mitteilungen kommen jetzt auf dieses Gerät.'); })
          .catch(function (e) { beschaeftigt = false; mitteilungMeldung(e && e.message ? e.message : 'Push ließ sich nicht einschalten.'); });
        break;
      case 'konto-push-aus':
        beschaeftigt = true;
        pushAbmelden().then(function () { beschaeftigt = false; return mitteilungenLaden(); })
          .then(function () { mitteilungMeldung('Push ist auf diesem Gerät aus.'); })
          .catch(function (e) { beschaeftigt = false; mitteilungMeldung(e && e.message ? e.message : 'Push ließ sich nicht ausschalten.'); });
        break;

      case 'konto-passwort':
        /* Der Knopf sitzt seit dem Profil-Umbau in der Konto-Kachel des
           Profils - die Maske wohnt weiter im Konto-Bildschirm. */
        ansicht = 'passwort'; setzeMeldung(''); D.setScreen('konto'); neuZeichnen(true); break;

      case 'konto-loeschen':
        ansicht = 'loeschen'; setzeMeldung(''); D.setScreen('konto'); neuZeichnen(true); break;

      case 'konto-loeschen-ok': {
        var lPass = wert('konto-loesch-pass');
        if (!lPass) { setzeMeldung('Bitte dein Passwort eingeben.', 'fehler'); neuZeichnen(true); break; }
        beschaeftigt = true; setzeMeldung('Lösche das Konto …', 'ok'); render();
        var lId = nutzer.id;
        var pushVorher;
        try { pushVorher = pushAbmelden(); } catch (e) { pushVorher = Promise.resolve(); }
        Promise.race([pushVorher.catch(function () {}), new Promise(function (l) { setTimeout(l, 3000); })])
          .then(function () { return ruf('POST', '/api/konto/loeschen', { password: lPass }); })
          .then(function () {
            beschaeftigt = false;
            /* Eigenes Profil auf diesem Geraet anonymisieren wie bei den
               anderen; Spiele allein verschwinden mit dem naechsten Abgleich. */
            var S = D.state();
            S.profiles.forEach(function (p) {
              if (p.id === lId) { p.name = EHEMALIG; p.voll = null; p.avatar = null; p.kuerzel = null; p.wurfhand = null; p.finish = null; p.dbl = null; p.hidden = true; }
            });
            S.history.forEach(function (h) { if (h && h.namen && h.namen[lId]) h.namen[lId] = EHEMALIG; });
            S.lineup = S.lineup.filter(function (id) { return id !== lId; });
            D.save();
            nutzer = null; roster = [];
            setzeSchranke(true); merkeServer(null);
            if (window.DartSync) window.DartSync.abgemeldet();
            ansicht = 'login'; mitteilungenStand = null;
            setzeMeldung('Dein Konto ist gelöscht.', 'ok');
            neuZeichnen();
          })
          .catch(fehlerZeigen);
        break;
      }

      case 'konto-passwort-speichern':
        beschaeftigt = true;
        ruf('POST', '/api/password', { alt: wert('konto-pass-alt'), neu: wert('konto-pass-neu') })
          .then(function () {
            beschaeftigt = false;
            ansicht = 'konto';
            /* Die anderen Geraete sind jetzt abgemeldet: Liste neu holen. */
            if (D.ui) D.ui().einstGeraete = null;
            setzeMeldung('Passwort geändert. Andere Geräte wurden abgemeldet.', 'ok');
            neuZeichnen(true);
          })
          .catch(fehlerZeigen);
        break;

      case 'konto-profil':
        // Derselbe Dialog wie unter Spieler -- eine Maske, ein Verhalten.
        D.action('edit-profile', { getAttribute: function () { return nutzer.id; } });
        break;

      case 'konto-zuordnung-speichern':
        zuordnungSpeichern(document.getElementById('konto-inhalt'));
        break;
    }
  }

  /* ================= Anmeldeschranke ================= */

  /*
   * Wer hier landet, muss sich anmelden, bevor die App benutzbar ist.
   *
   * Der Haken daran ist der Offline-Betrieb: in der Kneipe darf die App nicht
   * aussperren, nur weil das WLAN weg ist. Deshalb merken wir uns zwei Dinge
   * dauerhaft — dass hinter dieser Adresse ein Dart-Server steht, und wer
   * zuletzt angemeldet war. Daraus ergeben sich vier Fälle:
   *
   *   Server antwortet, Session gültig   -> rein
   *   Server antwortet, keine Session    -> Schranke
   *   Server kennt /api/me nicht (404)   -> gar kein Dart-Server, rein lokal
   *                                         (GitHub Pages, Variante A)
   *   Kein Netz                          -> war schon mal angemeldet? rein.
   *                                         Sonst Schranke mit Hinweis.
   */
  var MERKER = 'dart-turnier-konto';

  function merkerLesen() {
    try {
      var m = JSON.parse(localStorage.getItem(MERKER) || '{}');
      return m && typeof m === 'object' ? m : {};
    } catch (e) { return {}; }
  }

  function merkerSchreiben(m) {
    try { localStorage.setItem(MERKER, JSON.stringify(m)); } catch (e) { /* egal */ }
  }

  function merkeServer(angemeldeter) {
    merkerSchreiben({ serverBekannt: true, nutzer: angemeldeter || null });
  }

  function gesperrt() { return gesperrtFlag; }

  function setzeSchranke(an) {
    gesperrtFlag = an;
    document.body.classList.toggle('gesperrt', an);
  }

  /*
   * Es gibt einen Dart-Server. Damit kommt der Kader von dort, und die vier
   * Startspieler aus der lokalen Zeit haben ausgedient – die räumt app.js
   * weg, solange sie nie geworfen haben. Gleichzeitig verabschieden sich
   * Gäste, deren Abend vorbei ist.
   */
  function aufraeumen() {
    if (!D) return;
    D.platzhalterEntfernen();
    D.gaesteAufraeumen();
  }

  function anmelden() {
    aufraeumen();
    window.DartKonto = {
      render: render,
      aktion: aktion,
      ruf: ruf,
      nutzer: function () { return nutzer; },
      auffrischen: auffrischen,
      roster: function () { return roster; },
      holeRoster: holeRoster,
      darfBearbeiten: darfBearbeiten,
      profilGeaendert: profilGeaendert,
      vollNachtragen: vollNachtragen,
      emailAendern: emailAendern,
      gesperrt: gesperrt,
      /* Kann der Server Mails verschicken (Brevo eingerichtet)? */
      mailBereit: function () { return mailBereit; },
      /* Stand der Benachrichtigungen fuer den Dialog (null = laedt noch). */
      mitteilungenStand: function () { return mitteilungenStand; },
      /* Fuer Einstellungen (app.js): Mitteilungen laden ohne Dialog, welche
         Maske gerade offen ist, wie viele alte Profile noch zuzuordnen sind,
         und der Name dieses Geraets fuer die Liste der Anmeldungen. */
      mitteilungenLaden: function () { return mitteilungenLaden(); },
      ansicht: function () { return ansicht; },
      offeneZuordnung: function () { return nutzer ? offeneZuordnung().length : 0; },
      geraetName: geraetName,
      /* Push fuer den WM-Bereich (auch WM-Gaeste): an/aus auf diesem Geraet. */
      pushMoeglich: pushMoeglich,
      pushHier: function () {
        return Promise.all([mitteilungenStand ? Promise.resolve(mitteilungenStand) : mitteilungenLaden(), pushAbo()]).then(function (x) {
          return !!(x[1] && (x[0].abos || []).indexOf(x[1].endpoint) >= 0);
        });
      },
      pushAnmelden: function () { return (mitteilungenStand ? Promise.resolve() : mitteilungenLaden()).then(pushAnmelden).then(function () { return mitteilungenLaden(); }); },
      pushAbmelden: function () { return pushAbmelden().then(function () { return mitteilungenLaden(); }); }
    };
  }

  /* ================= Start ================= */

  /* ?einladung=TOKEN im Link (QR-Code oder geteilter Link aus dem
     Gast-Dialog): merken, aus der Adresse nehmen, nachsehen, was es ist. */
  function einladungLesen() {
    var m = /[?&]einladung=([A-Za-z0-9_.~%-]+)/.exec(location.search || '');
    if (!m) return;
    var token;
    try { token = decodeURIComponent(m[1]); } catch (e) { token = ''; }
    /* Kaputt kodiert oder kein Token: dann ist es keine Einladung. */
    einladung = /^e_[A-Za-z0-9_-]{8,40}$/.test(token) ? { token: token, art: '', von: '', gueltig: undefined } : null;
    try { history.replaceState(history.state, '', location.pathname + (location.hash || '')); } catch (e) { /* egal */ }
  }

  /* ?passwort=TOKEN aus der Mail "Neues Passwort": merken, aus der Adresse
     nehmen, beim Server nachsehen, ob der Link noch gilt. */
  function resetLesen() {
    var m = /[?&]passwort=([A-Za-z0-9_.~%-]+)/.exec(location.search || '');
    if (!m) return;
    var token;
    try { token = decodeURIComponent(m[1]); } catch (e) { token = ''; }
    reset = /^p_[A-Za-z0-9_-]{20,60}$/.test(token) ? { token: token, name: '', gueltig: undefined } : null;
    try { history.replaceState(history.state, '', location.pathname + (location.hash || '')); } catch (e) { /* egal */ }
  }
  function resetNachsehen() {
    if (!reset) return Promise.resolve();
    return ruf('GET', '/api/passwort-neu/' + encodeURIComponent(reset.token)).then(function (d) {
      reset.gueltig = !!d.gueltig; reset.name = d.name || '';
    }).catch(function () {
      /* Funkloch: das Formular trotzdem zeigen, der Server sagt beim Setzen Bescheid. */
      reset.gueltig = true;
    });
  }

  function einladungNachsehen() {
    if (!einladung) return Promise.resolve();
    return ruf('GET', '/api/einladungen/' + encodeURIComponent(einladung.token)).then(function (d) {
      einladung.art = d.art; einladung.von = d.von; einladung.gueltig = !!d.gueltig;
    }).catch(function (e) {
      /* Nur ein klares Nein vom Server heisst "abgelaufen" - bei Funkloch
         oder zu vielen Anfragen bleibt der Link eingetragen, der Server
         prueft ihn beim Anlegen des Kontos ohnehin noch einmal. */
      if (e && (e.status === 404 || e.status === 403 || e.status === 410)) einladung.gueltig = false;
      else { einladung.gueltig = true; einladung.unsicher = true; }
    });
  }

  var mailBereit = false;

  /* ================= Benachrichtigungen (Push) ================= */
  var mitteilungenStand = null;
  function mitteilungMeldung(text) {
    var o = D.ui().overlay;
    if (o && o.type === 'mitteilungen') o.meldung = text;
    else if (D.state().screen === 'einst') D.ui().einstMeldung = text;
    else D.ui().overlay = { type: 'hinweis', titel: 'Benachrichtigungen', text: text };
    D.render();
  }
  function b64urlZuBytes(s) {
    var rest = (4 - s.length % 4) % 4, p = '';
    while (p.length < rest) p += '=';
    var b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
    var a = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return a;
  }
  function pushMoeglich() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }
  function pushAbo() {
    if (!pushMoeglich()) return Promise.resolve(null);
    return navigator.serviceWorker.ready.then(function (r) { return r.pushManager.getSubscription(); }).catch(function () { return null; });
  }
  function mitteilungenLaden() {
    return Promise.all([ruf('GET', '/api/mitteilungen'), pushAbo()]).then(function (x) {
      mitteilungenStand = x[0];
      var abo = x[1];
      mitteilungenStand.pushHier = !!(abo && (mitteilungenStand.abos || []).indexOf(abo.endpoint) >= 0);
      mitteilungenStand.pushMoeglich = pushMoeglich();
      return mitteilungenStand;
    });
  }
  function pushAnmelden() {
    if (!pushMoeglich()) {
      return Promise.reject(new Error('Dieses Gerät kann keine Push-Mitteilungen. Am iPhone: die App vom Home-Bildschirm öffnen (ab iOS 16.4).'));
    }
    if (!mitteilungenStand || !mitteilungenStand.vapid) return Promise.reject(new Error('Push ist auf dem Server nicht eingerichtet.'));
    return Notification.requestPermission().then(function (erg) {
      if (erg !== 'granted') throw new Error('Mitteilungen wurden nicht erlaubt. Das lässt sich in den Einstellungen des Geräts ändern.');
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlZuBytes(mitteilungenStand.vapid) });
    }).then(function (abo) {
      var j = abo.toJSON();
      return ruf('POST', '/api/push/abo', { endpoint: j.endpoint, keys: j.keys, geraet: String(navigator.userAgent || '').slice(0, 120) });
    });
  }
  function pushAbmelden() {
    return pushAbo().then(function (abo) {
      if (!abo) return null;
      var ep = abo.endpoint;
      return abo.unsubscribe().then(function () { return ruf('POST', '/api/push/abo/weg', { endpoint: ep }); });
    });
  }

  function start() {
    D = window.__dart;
    if (!D) return;
    einladungLesen();
    resetLesen();
    /* Enter bzw. „Los“ auf der Handy-Tastatur sendet das Formular ab. */
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      var box = document.getElementById('konto-inhalt'), z = ev.target;
      if (!box || !z || z.tagName !== 'INPUT' || !box.contains(z)) return;
      var knopf = (z.closest('.konto-karte') || box).querySelector('button.primary[data-action]');
      if (knopf && !knopf.disabled) { ev.preventDefault(); knopf.click(); }
    });

    ruf('GET', '/api/me').then(function (daten) {
      anmelden();
      mailBereit = !!daten.mail;
      merkeServer(daten.nutzer);
      if (daten.nutzer && reset) {
        /* Passwort-Link, obwohl die Sitzung noch lebt (Michi, 10.11.: Passwort
           weg, aber im Browser noch angemeldet - die App sprang einfach in die
           Spielerübersicht). Der Link zählt: gültig führt er zum neuen
           Passwort, sonst geht es normal in die App. */
        einladung = null;
        sitzungHinterLink = daten.nutzer;
        setzeSchranke(true);
        ansicht = 'neu';
        window.__dart.render();
        resetNachsehen().then(function () {
          if (reset && reset.gueltig) { neuZeichnen(true); return; }
          reset = null; ansicht = 'login'; sitzungHinterLink = null;
          /* nachAnmeldung setzt den Nutzer sofort - gleich neu zeichnen, damit
             nicht das Formular stehen bleibt, bis der Kader da ist. */
          var weiter = nachAnmeldung(daten.nutzer);
          neuZeichnen(true);
          return weiter;
        });
      } else if (daten.nutzer) {
        setzeSchranke(false);
        einladung = null;   // schon angemeldet: der Link ist fuer neue Konten
        nachAnmeldung(daten.nutzer);
      } else {
        setzeSchranke(true);
        /* Per Einladung gekommen: gleich das Registrieren zeigen; per
           Passwort-Link: gleich das neue Passwort. */
        ansicht = reset ? 'neu' : einladung ? 'register' : 'login';
        window.__dart.render();
        einladungNachsehen().then(function () { if (einladung) neuZeichnen(true); });
        resetNachsehen().then(function () { if (reset) neuZeichnen(true); });
      }
    }).catch(function (e) {
      /* 5xx (Deploy, Neustart): der Server ist nur kurz weg - wie ein
         Netzfehler, sonst bliebe das Geraet bis zum Neuladen ohne Konto. */
      if (e && e.status && e.status < 500) {
        // Der Server antwortet, kennt aber /api/me nicht. Also steht hier gar
        // kein Dart-Server – die App bleibt die rein lokale App, ohne Hinweis.
        return;
      }
      // Netzwerkfehler. Ob das eine Schranke rechtfertigt, weiß nur der Merker.
      var m = merkerLesen();
      if (!m.serverBekannt) return;   // nie einen Server gesehen: lokal weiter

      anmelden();
      if (m.nutzer) {
        // War angemeldet. Der Abend läuft weiter, der Abgleich holt später auf.
        setzeSchranke(false);
        nutzer = m.nutzer;
        if (window.DartSync && !nutzer.nurWm) window.DartSync.angemeldet(nutzer);
        window.__dart.render();
      } else {
        setzeSchranke(true);
        ansicht = 'login';
        setzeMeldung('Keine Verbindung. Zum Anmelden brauchst du einmal Netz.', 'fehler');
        window.__dart.render();
      }
    });
  }

  /*
   * Vorentscheidung, noch bevor app.js zum ersten Mal zeichnet: Wer beim
   * letzten Mal einen Dart-Server gesehen hat und nicht angemeldet war,
   * bekommt sofort die Schranke. Ohne das blitzt die App eine halbe Sekunde
   * lang auf, bis /api/me geantwortet hat.
   *
   * Der Server-Check korrigiert das gleich darauf in beide Richtungen.
   */
  var vorab = merkerLesen();
  if (vorab.serverBekannt && !vorab.nutzer) setzeSchranke(true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
