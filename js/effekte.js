/* Wurf-Effekte: ein Vollbild-Motiv je besonderer Zahl (Regeln in README,
   "Wurf-Effekte"). app.js entscheidet, wann gefeiert wird (feiere), hier steht
   nur, wie es aussieht und klingt.
   Effekte.zeige(zahl, ausgemacht, davor)  davor = über dem Leg-Dialog
   Effekte.bust(karte, alter)              Stempel auf einer Karte, alter in ms
   Effekte.spricht(zahl)                   ruft der Effekt die Zahl gerade selbst aus?
   Effekte.buehne                          Element, das bei jedem Einschlag mitbebt */
(function () {
  var box = document.getElementById('feier'), wahl = 0, ctx = null, aus_ = null, laufend = [], api;
  var g, gh, gv, B, H, E;            // Leinwand, Breite, Höhe, Einheit (1 % der kürzeren Seite)
  var tag = false, teile = [], plan = [], dauernd = null, uhr = 0, ende = 0, bild = 0, letzte = 0, wecker = 0;
  var R = Math.random;
  function zw(a, b) { return a + R() * (b - a); }
  function aus(l) { return l[R() * l.length | 0]; }

  /* ================= Teilchen ================= */
  var tupfer = {};
  function tupf(farbe) {        // weicher Lichtfleck, je Farbe einmal gemalt
    if (tupfer[farbe]) return tupfer[farbe];
    var k = document.createElement('canvas'), x = k.getContext('2d'); k.width = k.height = 64;
    var v = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    v.addColorStop(0, farbe); v.addColorStop(.35, farbe + 'aa'); v.addColorStop(1, farbe + '00');
    x.fillStyle = v; x.fillRect(0, 0, 64, 64);
    return (tupfer[farbe] = k);
  }
  /* Weiß ist auf dem hellen Schleier unsichtbar: Funken nehmen dort Farbe an, Konfetti ein helles Silberblau. */
  function hell() { return document.documentElement.dataset.hell === '1'; }
  function neu(p) { p.a = 0; if (p.f === '#ffffff' && tag) p.f = p.art === 'fetzen' ? '#b4c8d8' : p.f2 || '#9db8cb'; if (teile.length < 900) teile.push(p); }
  function funken(x, y, n, farben, tempo, o) {
    o = o || {};
    for (var i = 0; i < n; i++) {
      var w = o.w === undefined ? R() * 6.283 : o.w + zw(-1, 1) * (o.streu || .5), v = tempo * E * zw(.25, 1);
      neu({ f2: farben[0], h: o.h, art: o.art || 'funke', x: x, y: y, vx: Math.cos(w) * v, vy: Math.sin(w) * v, g: (o.g === undefined ? 90 : o.g) * E, z: o.z === undefined ? 1.6 : o.z, l: zw(.5, 1) * (o.l || .9), s: (o.s || .55) * E * zw(.6, 1.3), f: aus(farben), d: R() * 6, dv: zw(-12, 12) });
    }
  }
  function rauch(x, y, n, farbe, tempo, o) {
    o = o || {};
    for (var i = 0; i < n; i++) {
      var w = o.w === undefined ? R() * 6.283 : o.w + zw(-1, 1) * (o.streu || .5), v = tempo * E * zw(.2, 1);
      neu({ art: 'rauch', x: x, y: y, vx: Math.cos(w) * v, vy: Math.sin(w) * v, g: (o.g || 0) * E, z: o.z || 2.2, l: zw(.6, 1) * (o.l || 1), s: (o.s || 14) * E * zw(.6, 1.2), f: farbe, k: o.k || .5 });
    }
  }
  function welle(x, y, farbe, r, l) { neu({ art: 'welle', x: x, y: y, vx: 0, vy: 0, g: 0, z: 0, l: l || .5, s: r * E, f: farbe }); }

  /* Zwei Leinwände: Wellen und Rauch hinter dem Motiv, der Rest davor. */
  function male(dt) {
    var i, p, q, hell = [], voll = [], hinten = [];
    for (i = teile.length; i--;) {
      p = teile[i]; p.a += dt;
      if (p.a >= p.l || p.y > H * 1.3) { teile[i] = teile[teile.length - 1]; teile.pop(); continue; }
      p.vy += p.g * dt; q = Math.exp(-p.z * dt); p.vx *= q; p.vy *= q; p.x += p.vx * dt; p.y += p.vy * dt; p.d += p.dv * dt;
      (p.h || /^(welle|rauch)$/.test(p.art) ? hinten : p.art === 'funke' || p.art === 'feuer' ? hell : voll).push(p);
    }
    g = gh; g.clearRect(0, 0, B, H); hinten.forEach(eins_); g.globalAlpha = 1;
    g = gv; g.clearRect(0, 0, B, H); voll.forEach(eins_); g.globalCompositeOperation = 'lighter'; hell.forEach(eins_);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
  function eins_(p) {
    var t = p.a / p.l, s;
    if (p.art === 'funke') {
      g.globalAlpha = 1 - t * t; g.strokeStyle = p.f; g.lineCap = 'round'; g.lineWidth = p.s * (1 - t * .6);
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * .045, p.y - p.vy * .045); g.stroke();
    } else if (p.art === 'welle') {
      s = 1 - Math.pow(1 - t, 3); g.globalAlpha = (1 - t) * .9; g.strokeStyle = p.f; g.lineWidth = p.s * .08 * (1 - t) + 1;
      g.beginPath(); g.arc(p.x, p.y, p.s * s, 0, 6.283); g.stroke();
    } else if (p.art === 'rauch') {
      s = p.s * (.5 + t * 1.6); g.globalAlpha = p.k * Math.min(1, t * 8) * (1 - t); g.drawImage(tupf(p.f), p.x - s, p.y - s, s * 2, s * 2);
    } else if (p.art === 'feuer') {
      s = p.s * (1 - t * .75); g.globalAlpha = Math.min(1, t * 10) * (1 - t) * .33;
      g.drawImage(tupf(t < .22 ? '#ffd24a' : t < .5 ? '#ff7a14' : '#d42a08'), p.x - s, p.y - s * 2.3, s * 2, s * 4.6);
    } else if (p.art === 'fetzen') {
      g.globalAlpha = Math.min(1, (1 - t) * 4); g.fillStyle = p.f; g.save(); g.translate(p.x, p.y); g.rotate(p.d); g.scale(1, Math.cos(p.d * 2.3)); g.fillRect(-p.s, -p.s * .55, p.s * 2, p.s * 1.1); g.restore();
    } else if (p.art === 'tropfen') {
      g.globalAlpha = Math.min(1, (1 - t) * 3); g.fillStyle = p.f; g.save(); g.translate(p.x, p.y); g.rotate(Math.atan2(p.vy, p.vx)); s = 1 + Math.min(2, Math.hypot(p.vx, p.vy) / (90 * E)); g.beginPath(); g.ellipse(0, 0, p.s * s, p.s, 0, 0, 6.283); g.fill(); g.restore();
    }
  }

  /* Ein Schritt der Uhr: fällige Ereignisse, Dauerquellen, Teilchen. */
  function schritt(dt) {
    uhr += dt;
    while (plan.length && plan[0][0] <= uhr) plan.shift()[1]();
    if (dauernd) dauernd(uhr, dt);
    male(dt);
    if (uhr >= ende) schluss();
  }
  function lauf(jetzt) { bild = requestAnimationFrame(lauf); var dt = Math.min(.05, (jetzt - letzte) / 1000 || 0); letzte = jetzt; schritt(dt); }

  /* Der Einschlag: Welle, Funken, und der Spielstand dahinter bebt. */
  function beben(k) {
    var b = api.buehne; if (!b || !b.animate) return;
    var s = function (x, y, z) { return { transform: 'translate(' + x * k + 'px,' + y * k + 'px) scale(' + (1 + z * k) + ')' }; };
    b.animate([s(0, 0, 0), s(-7, 9, .022), s(8, -6, .012), s(-5, 4, .006), s(0, 0, 0)], { duration: 300, easing: 'ease-out' });
  }
  function schlag(x, y, farben, k) {
    welle(x, y, farben[0], 75 * k, .55); welle(x, y, '#ffffff', 48 * k, .4);
    funken(x, y, 70 * k, farben.concat('#ffffff'), 260 * k, { z: 2.4, g: 60 }); beben(k);
  }

  /* ================= Motive ================= */
  function glas(v, zu, k) {
    return '<div class="glas" style="--v:' + v + 's;--zu:' + zu + ';--k:' + k + 'deg"><svg viewBox="0 0 200 250"><path d="M14 14 H186 L162 240 H38 Z" fill="#dffcec" fill-opacity=".16" stroke="#fff" stroke-width="8" stroke-linejoin="round"/><path d="M26 58 H174 L157 206 H43 Z" fill="#1fb866"/><path d="M26 58 H174 L166 128 H34 Z" fill="#4be393" opacity=".7"/><ellipse cx="100" cy="58" rx="74" ry="11" fill="#b9ffd6"/>' +
      '<text x="100" y="196" text-anchor="middle" font-family="Anton,sans-serif" font-size="142" fill="#fff" stroke="#075c30" stroke-width="7" paint-order="stroke">1</text><path d="M40 82 L52 196" stroke="#fff" stroke-opacity=".75" stroke-width="9" stroke-linecap="round"/></svg></div>';
  }
  /* ================= Klänge ================= */
  function ton(q, d) { q.connect(d); d.connect(aus_); laufend.push(q); }
  function note(t, von, nach, dauer, art, laut) {
    var o = ctx.createOscillator(), v = ctx.createGain(), T = ctx.currentTime + t;
    o.type = art; o.frequency.setValueAtTime(von, T); o.frequency.exponentialRampToValueAtTime(nach, T + dauer);
    v.gain.setValueAtTime(.0001, T); v.gain.exponentialRampToValueAtTime(laut, T + .012); v.gain.exponentialRampToValueAtTime(.0001, T + dauer);
    ton(o, v); o.start(T); o.stop(T + dauer + .02);
  }
  function rauschen(t, dauer, laut, freq, schwell) {
    var n = Math.ceil(ctx.sampleRate * dauer), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) { var x = i / n; d[i] = (R() * 2 - 1) * (schwell ? Math.sin(Math.PI * Math.pow(x, .6)) : Math.pow(1 - x, 2.5)); }
    var q = ctx.createBufferSource(), f = ctx.createBiquadFilter(), v = ctx.createGain(); q.buffer = b; f.type = schwell ? 'bandpass' : 'lowpass'; f.frequency.value = freq; f.Q.value = .8; v.gain.value = laut;
    q.connect(f); ton(f, v); q.start(ctx.currentTime + t); laufend.push(q);
  }
  function pauke(t, k) { k = k || 1; note(t, 150, 42, .42, 'sine', .9 * k); note(t, 75, 34, .5, 'triangle', .5 * k); rauschen(t, .14, .5 * k, 1800); }
  /* Echte Aufnahmen. Vorab entschlüsselt, damit schon der erste Wurf klingt. */
  var platten = {};
  function plattenLaden() {
    var O = window.OfflineAudioContext || window.webkitOfflineAudioContext, K = window.EffektKlang; if (!O || !K) return;
    Object.keys(K).forEach(function (n) {
      var s = atob(K[n]), b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
      try { new O(1, 1, 44100).decodeAudioData(b.buffer, function (p) { platten[n] = p; }, function () { /* dann das Rauschen */ }); } catch (e) { /* dito */ }
    });
  }
  function platte(n, t, laut, tempo) {
    if (!platten[n]) return false;
    var q = ctx.createBufferSource(), v = ctx.createGain(); q.buffer = platten[n]; q.playbackRate.value = tempo || 1; v.gain.value = laut; ton(q, v); q.start(ctx.currentTime + t); return v.gain;
  }
  function kurve(t, dauer) { if (!platte('jubel', t, .8)) { rauschen(t, dauer, .9, 750, true); rauschen(t, dauer, .5, 1500, true); } }
  var RUF = 1.31;                   // Sekunde, in der der Ansager bei „eighty“ ankommt
  var TON = {
    60: function () { kurve(.1, 1.8); },
    26: function () { platte('wehen', 0, .1); },
    69: function () { platte('hehe', 1.45, 1); },
    3: function () {
      [[.3, 1]].forEach(function (t) { rauschen(t[0] - .2, .18, .12, 1200, true); note(t[0], 110, 45, .16, 'sine', .35); if (!platte('matsch', t[0], 1.5, t[1])) rauschen(t[0], .3, 1, 900); });
      if (!platte('buh', .45, 1)) rauschen(1, 1.6, .5, 420, true);
    },
    111: function () { [.3, .6, .9].forEach(function (t) { pauke(t, .9); note(t, 2100, 2080, .25, 'sine', .14); }); [2637, 3520, 4400].forEach(function (f) { note(1.33, f, f, .9, 'sine', .13); }); kurve(1.3, 1.1); },
    110: function () { platte('polizei', 0, 1.1); },
    112: function () { platte('feuerwehr', 0, .7); },
    120: function () { platte('melodie', 0, 1); pauke(.2, .8); pauke(1.74, .7); },
    140: function () { platte('konfetti', .1, .9); platte('konfetti', .75, .7, 1.12); if (!platte('toben', 0, 1.2)) rauschen(0, 2.6, .9, 1100, true); },
    170: function () { rauschen(.05, .7, .8, 1400); pauke(1.75, 1.3); rauschen(1.6, 1, 1, 900); pauke(2.1, .8); pauke(2.55, .8); kurve(1.7, 1.6); },
    /* Der Ansager zieht die Zahl hoch; bei „eighty“ reißt das Publikum die Schilder hoch. */
    180: function () { var e = RUF; platte('ansager', 0, 1); [.1, .38, .66].forEach(function (k) { pauke(e * k, .45); }); pauke(e, 1); if (!platte('toben', e, .45)) rauschen(e, 2.2, .4, 1100, true); platte('konfetti', e, .5); }
  };

  /* ================= Ablauf je Zahl ================= */
  var nacht = '<div class="nacht"></div>', licht = '<div class="licht"><i></i><i></i></div><div class="schein"></div>', hw = '<canvas></canvas>', lw = '<canvas></canvas>';
  var BLAU = ['#3fa9e6', '#a9e4ff'], GOLD = ['#ffc14d', '#ff8a1f'], BUNT = ['#e5484d', '#46aad7', '#ffc14d', '#3fbf7f', '#e763c8', '#ff8a3d', '#ffffff'];
  function rakete(x, y) { return function () { var f = [aus(BUNT), aus(BUNT)]; welle(x * B, y * H, f[0], 34, .5); funken(x * B, y * H, 60, f.concat('#ffffff'), 190, { z: 2.6, g: 50, l: 1.1 }); funken(x * B, y * H, 22, BUNT, 170, { art: 'fetzen', z: 1.4, g: 70, l: 2, s: 1.3 }); }; }
  var BLAULICHT = { d: 2.8, klasse: 'blaulicht', html: nacht + hw + '<div class="blau l"></div><div class="blau r"></div>' + lw, zeit: function () { return []; } };
  var typ = R() * 15 | 0;            // 69: 3 Gesichter mal 5 Wege, 15 Auftritte ohne Wiederholung
  var AKT = {
    /* Aus der Mitte kommen nur Welle und Beben. Konfetti fliegt von allen Rändern herein und bleibt hinter dem Logo. */
    60: { d: 2.2, html: nacht + licht + hw + '<div class="mitte"><div class="loewe echo"></div><div class="loewe echo zwei"></div><div class="loewe haupt"></div></div>' + lw,
      zeit: function (x, y) {
        function puls(k) { welle(x, y, BLAU[0], 75 * k, .55); welle(x, y, '#ffffff', 48 * k, .4); beben(k); }
        function rein(n) { for (var i = 0; i < n; i++) { var s = i % 4, bx = s < 2 ? s * B : R() * B, by = s < 2 ? R() * H * .85 : s === 2 ? 0 : H, w = Math.atan2(H * zw(.25, .6) - by, B * zw(.3, .7) - bx);
          funken(bx, by, 1, ['#3fa9e6', '#1f7fd0', '#a9e4ff', '#ffffff', '#ffffff'], (s < 2 ? B : H) / E * 1.7, { h: true, art: 'fetzen', w: w, streu: .3, g: 45, z: 1.7, l: 2, s: 1.35 }); } }
        return [[.2, function () { puls(1.15); rein(90); rauch(x, y, 14, '#2f8fd0', 160, { s: 15, k: .45 }); }], [.42, function () { puls(.85); rein(40); }], [.92, function () { puls(1.05); rein(90); }]]; },
      /* Bengalos in den unteren Ecken */
      immer: function (t, dt) { if (t < .15 || t > 1.5) return; [0, 1].forEach(function (r) { var w = r ? -2.05 : -1.09, bx = r ? B * .96 : B * .04; for (var n = dt * 130; n > R(); n--) funken(bx, H, 1, ['#ffffff', '#a9e4ff', '#3fa9e6'], 330, { h: true, w: w, streu: .22, g: 130, z: 1.1, l: .9, s: .5 }); if (R() < dt * 26) rauch(bx, H, 1, '#4db2ea', 150, { w: w, streu: .35, s: 17, k: .5, l: 1.3, z: 1.2 }); }); } },
    26: { d: 2.1, html: hw + '<div class="ballen"><b><i></i></b></div>' + lw, zeit: function () { return []; } },
    67: { d: 2.7, html: nacht + hw + lw + '<div class="mitte"><div class="sechs"><b>SIX</b><b>SEVEN</b></div></div><div class="arm l"><div><i></i></div></div><div class="arm r"><div><i></i></div></div>',
      zeit: function () { return []; } },
    69: { d: 3, html: function () { typ++; return hw + lw + '<div class="gesicht g' + (typ % 3 + 1) + ' w' + (typ % 5 + 1) + '"><b><i></i></b></div>'; },
      zeit: function () { return []; } },
    3: { d: 2.4, html: nacht + hw + [['50%', '46%', 0, -20, '-30vw']].map(function (t) { return '<div class="tomate" style="--x:' + t[0] + ';--y:' + t[1] + ';--v:' + t[2] + 's;--k:' + t[3] + 'deg;--vx:' + t[4] + '"><i></i><b></b></div>'; }).join('') + lw,
      zeit: function () { return [[.5, .46, .31]].map(function (t, i) { return [t[2], function () { var x = t[0] * B, y = t[1] * H; beben(1 + i * .25); funken(x, y, 60, ['#c81a0c', '#a5120a', '#de2f18'], 300, { art: 'tropfen', g: 190, z: 1.1, l: 1.3, s: .6 }); }]; }); } },
    111: { d: 2.4, html: nacht + licht + hw + '<div class="mitte"><div class="glaeser">' + glas(.12, '7vh', 9) + glas(.42, '0', 0) + glas(.72, '-7vh', -9) + '</div></div>' + lw,
      zeit: function (x, y) { var w = Math.min(B * .98, H * 1.35) / 3, o = y - w * .45, G = ['#35d07f', '#b9ffd6', '#1fb866']; return [-1, 0, 1].map(function (k, i) { return [.3 + i * .3, function () { beben(.9); welle(x + k * w, y + w * .6, '#35d07f', 45, .45); funken(x + k * w, o, 34, G, 170, { art: 'tropfen', w: -1.57, streu: .7, g: 260, z: .5, l: 1.1, s: .9 }); }]; }).concat([[1.33, function () { schlag(x, o, ['#35d07f', '#b9ffd6'], 1.2); funken(x, o, 110, G, 260, { art: 'tropfen', w: -1.57, streu: 1.3, g: 260, z: .5, l: 1.4, s: 1.2 }); }]]); } },
    110: BLAULICHT, 112: BLAULICHT,
    /* Shanghai: Einfach-, Doppel- und Dreifach-20. Getippt zählt jede 120; mit
       Autodarts nur, wenn wirklich alle drei Felder getroffen sind. */
    120: { d: 3, html: nacht + licht + hw + '<div class="mitte"><div class="drache echo"></div><div class="drache haupt"></div></div>' + lw,
      zeit: function (x, y) { var F = ['#ffc14d', '#ff5a3c'];
        return [[.2, function () { schlag(x, y, F, 1.2); rauch(x, y, 12, '#c8321a', 160, { s: 15, k: .45 }); }], [.71, rakete(.14, .24)], [.84, function () { beben(.7); }], [1.22, rakete(.86, .22)], [1.35, function () { beben(.7); }],
          [1.74, function () { schlag(x, y, F, 1.05); }], [1.9, rakete(.1, .7)], [2.1, rakete(.9, .72)]]; },
      immer: function (t, dt) { if (t < .2 || t > 2.5) return; for (var n = dt * 60; n > R(); n--) funken(R() * B, H, 1, ['#ffd24a', '#ffb020', '#ff5a3c'], 210, { w: -1.57, streu: .35, g: -20, z: .5, l: 1.5, s: .35 }); } },
    /* Ab 140 ohne eigenen Effekt: das Publikum springt auf, Konfetti von beiden Seiten. */
    140: { d: 3, html: '<div class="saal"></div>' + hw + '<div class="fans hinten"><i></i></div><div class="fans"><i></i></div>' + lw,
      zeit: function () { function salve(k) { return function () { [[.01, -1.12], [.99, -2.02]].forEach(function (r) {
          funken(r[0] * B, H * .8, 55 * k, BUNT, 430, { art: 'fetzen', w: r[1], streu: .4, g: 110, z: 1.4, l: 2.4, s: 1.25 }); funken(r[0] * B, H * .8, 18 * k, GOLD.concat('#ffffff'), 330, { w: r[1], streu: .35, g: 120, z: 1.6 }); }); }; }
        return [[.12, salve(1)], [.77, salve(.8)]]; } },
    170: { d: 3.3, html: nacht + licht + hw + '<div class="fx"><div class="fy"><i></i></div></div>' + lw + '<div class="mitte"><div class="gross">BIG<br>FISH!</div></div>',
      zeit: function (x) { var W = ['#1fc3e6', '#a9f2ff', '#ffffff', '#0b7fb0']; function platsch(px, n, k) { return function () { funken(px, H, n * 1.5, W, 380 * k, { w: -1.57, streu: .75, g: 300, z: .5, l: 1.5, s: .8 }); funken(px, H, n * .3, ['#c8f6ff', '#ffffff'], 330 * k, { art: 'tropfen', w: -1.57, streu: .8, g: 280, z: .4, l: 1.6, s: .6 }); rauch(px, H, 22, '#8fe6fa', 200 * k, { w: -1.57, streu: .9, s: 16, k: .55 }); welle(px, H, '#a9f2ff', 80 * k, .6); beben(k); }; }
        return [[.28, platsch(B * .16, 130, 1)], [1.62, platsch(B * .84, 190, 1.35)], [1.93, function () { schlag(x, H / 2, ['#1fc3e6', '#a9f2ff'], 1.3); }], [2.18, function () { beben(.8); }], [2.6, function () { beben(.8); }]]; },
      immer: function (t, dt) { if (t < .3 || t > 1.6) return; var f = box.querySelector('.fy'); if (!f) return; f = f.getBoundingClientRect(); for (var n = dt * 120; n > R(); n--) funken(zw(f.left, f.right), zw(f.top + f.height * .4, f.bottom), 1, ['#c8f6ff', '#5fd8f0'], 40, { g: 260, z: .3, l: .8, s: .5 }); } },
    180: { d: 4.4, html: function () { var e = RUF; AKT[180].d = e + 2.5; box.style.setProperty('--e', e + 's'); return nacht + licht + hw + '<div class="mitte"><div class="ziffern"><b style="--v:calc(var(--e) * .1 - .05s);--z:#e5484d">1</b><b style="--v:calc(var(--e) * .38 - .14s);--z:#46aad7">8</b><b style="--v:calc(var(--e) * .66 - .14s);--z:#ffc14d">0</b></div></div><div class="fans hinten"><i></i></div><div class="schilder"><i></i></div>' + lw; },
      zeit: function (x) { var w = Math.min(B * .5, H * .54) * .46, y = H * .3, e = RUF;
        function salve() { [[.01, -1.12], [.99, -2.02]].forEach(function (r) { funken(r[0] * B, H * .8, 65, BUNT, 450, { art: 'fetzen', w: r[1], streu: .4, g: 110, z: 1.3, l: 2.6, s: 1.4 }); }); }
        return [[e * .1 + .1, function () { schlag(x - w, y, ['#e5484d', '#ff9a8a'], .8); }], [e * .38, function () { schlag(x, y, ['#46aad7', '#a9e4ff'], .8); }], [e * .66, function () { schlag(x + w, y, GOLD, .9); }],
          [e, function () { schlag(x, y, ['#ffc14d', '#ffffff'], 1.4); salve(); }], [e + .3, rakete(.13, .22)], [e + .5, rakete(.87, .18)], [e + .75, salve], [e + .8, rakete(.3, .12)], [e + 1.05, rakete(.7, .14)], [e + 1.3, rakete(.5, .1)]]; } }
  };
  function stumm() { laufend.forEach(function (o) { try { if (o.stop) o.stop(); } catch (e) { /* schon zu Ende */ } }); laufend = []; }
  function schluss() { clearTimeout(wecker); cancelAnimationFrame(bild); bild = 0; plan = []; teile = []; dauernd = null; box.className = 'feier'; box.innerHTML = ''; }
  /* Klang ueber den Kontext von js/sound.js: den weckt schon der Tipp auf OK. */
  function klang(fn) {
    if (!api.ton || !window.DartSound || !window.DartSound.mit) return;
    var meins = ++wahl, seit = Date.now();
    window.DartSound.mit(function (c) {
      if (meins !== wahl || Date.now() - seit > 700) return;   // abgebrochen, abgeloest oder zu spaet (iOS weckt den Ton manchmal erst beim naechsten Tipp)
      if (!aus_) { aus_ = c.createDynamicsCompressor(); var v = c.createGain(); v.gain.value = .7; aus_.connect(v); v.connect(c.destination); }
      ctx = c;
      try { fn(); } catch (e) { /* ohne Ton geht es auch */ }
    });
  }
  /* Bilder, Aufnahmen und Schrift beim ersten Spielbild laden, sonst fehlen
     sie beim ersten Wurf - und wer nur die Liga liest, laedt nichts.
     Im Einzeldatei-Buendel stecken die Bilder schon im CSS (ORDNER leer). */
  var ORDNER = 'icons/', bilder = null;   // festhalten, sonst wirft der Browser sie wieder weg
  function bereit() {
    if (bilder) return; bilder = [];
    plattenLaden();
    if (ORDNER) ['1860', 'effekt-hand', 'effekt-marlin', 'effekt-tomate', 'effekt-klatscher', 'effekt-gesicht1', 'effekt-gesicht2', 'effekt-gesicht3', 'effekt-heuballen', 'effekt-drache', 'effekt-publikum', 'effekt-schilder'].forEach(function (n) { var b = new Image(); b.src = ORDNER + n + '.webp'; if (b.decode) b.decode().catch(function () { /* fehlt eben */ }); bilder.push(b); });
    if (document.fonts && document.fonts.load) document.fonts.load('40px Anton');
  }
  /* Laeuft eine Feier ueber dem Leg-Dialog, beendet der erste Tipp oder
     Tastendruck nur sie - sonst traefe er einen Knopf, den niemand sieht. */
  function davor() { return box.classList.contains('davor'); }
  var schluck = 0;
  ['pointerdown', 'pointerup', 'click', 'keydown'].forEach(function (art) {
    window.addEventListener(art, function (ev) {
      if (davor() && (art === 'pointerdown' || art === 'keydown')) {
        if (art === 'keydown' && /^(Shift|Control|Alt|Meta)$/.test(ev.key)) return;
        api.aus(); schluck = art === 'pointerdown' ? Date.now() + 700 : 0;
      } else if (!(art !== 'keydown' && schluck > Date.now())) return;
      if (art === 'click') schluck = 0;
      ev.preventDefault(); ev.stopImmediatePropagation();
    }, true);
  });

  window.Effekte = api = {
    ton: true, buehne: null, bereit: bereit, schritt: schritt, anhalten: function () { cancelAnimationFrame(bild); },
    laeuft: function () { return box.classList.contains('an'); }, davor: davor,
    spricht: function (z) { return z === 180 && api.ton && box.classList.contains('e180'); },
    /* Ausgemacht mit 3 oder 26 ist nicht lahm, dann fliegt und weht nichts.
       Ab 140 jubelt das Publikum, wenn die Zahl nichts Eigenes hat. Die 170 (Big Fish) gibt es nur beim Ausmachen. */
    welche: function (z, aus) { return (z === 26 || z === 3) && aus ? 0 : z === 170 && !aus ? 140 : AKT[z] ? z : z >= 140 && z <= 180 ? 140 : 0; },
    zeige: function (z, aus, davor) {
      z = api.welche(z, aus); var a = AKT[z]; if (!a) return false;
      bereit(); schluss(); stumm(); tag = hell();
      var ruhig = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.innerHTML = typeof a.html === 'function' ? a.html() : a.html; box.className = 'feier an ' + (a.klasse || 'e' + z) + (davor ? ' davor' : '');
      B = innerWidth; H = innerHeight; E = Math.min(B, H) / 100;
      var dpr = Math.min(1.5, window.devicePixelRatio || 1), l = [].map.call(box.querySelectorAll('canvas'), function (c) { c.width = B * dpr; c.height = H * dpr; var x = c.getContext('2d'); x.scale(dpr, dpr); return x; });
      gh = l[0]; gv = l[l.length - 1];
      uhr = 0; ende = ruhig ? 1.4 : a.d; plan = ruhig ? [] : a.zeit(B / 2, H / 2); dauernd = ruhig ? null : a.immer || null;
      letzte = performance.now(); bild = requestAnimationFrame(lauf);
      /* Ruckelt das Geraet, laeuft uhr langsamer als das CSS: dann raeumt der
         Wecker auf, sonst schluckte die leere Feier den naechsten Tipp. */
      wecker = setTimeout(schluss, ende * 1000 + 150);
      if (TON[z]) klang(TON[z]);
      return true;
    },
    /* Bust: klein, nur in der Karte des Werfers. Das Wort knallt als Stempel drauf. */
    bust: function (karte, alter) {
      alter = alter || 0;
      var hoch = karte.offsetHeight, breit = karte.offsetWidth, rest = karte.querySelector('.lz-rest');
      karte.style.setProperty('--sv', -alter + 'ms'); karte.classList.add('bust-karte');
      karte.insertAdjacentHTML('beforeend', '<div class="stempel" aria-hidden="true"><b>Bust</b></div>');
      var st = karte.lastElementChild;
      /* Liegende Karte: rechts neben den Rest. Hochkant oder schmal: mittig. */
      if (breit < hoch * 1.6 || !rest) st.style.paddingLeft = '0';
      st.style.setProperty('--st', Math.max(26, Math.min(hoch * .42, breit * (breit < hoch * 1.6 ? .3 : .19), 160)) + 'px');
      setTimeout(function () { karte.classList.remove('bust-karte'); st.remove(); }, 1800 - alter);
      if (!alter) klang(function () { note(.12, 170, 48, .2, 'sine', .85); note(.12, 95, 40, .16, 'triangle', .5); rauschen(.12, .07, .7, 2600); });
    },
    aus: function () { wahl++; schluss(); stumm(); }
  };
})();
