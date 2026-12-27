/* On Fire: der Rand einer Karte, wenn ein Spieler heiss laeuft.
   Dunkle Darstellung: Glut mit wandernder Hitze, oben kleine Flammen, die
   der Rundung der Ecken folgen, dazu ein paar Funken.
   Helle Darstellung (data-hell="1"): Klinge wie ein Laserschwert, weisser
   Kern, elektrisch blauer Schein, der pulsiert, dazu feine Blitze.
   Das Innere der Karte bleibt frei. Gerechnet von einem kleinen Shader
   (WebGL) auf einer eigenen Leinwand, laeuft nur, solange etwas brennt.
   Beim Start entzuendet er sich: unten in der Mitte springt ein Funke an,
   laeuft nach beiden Seiten um die Karte und schlaegt oben zusammen.
   Feuer.karten([{ id, k, an }])   - alle Karten im Bild: Kennung (Leg und Spieler), Element, brennt sie?
                                     Bei jedem Zeichnen rufen; was fehlt, erlischt. */
(function () {
  var FS = [
    'precision highp float;',
    'uniform vec4 R; uniform float T, L, S, Y, Q, E, K, Z;',   // Kasten; Zeit, Flammenhoehe, Staerke, Leinwandhoehe, Punktdichte, Eckenradius, Klinge statt Feuer, Zuendung 0 bis 1
    'float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }',
    'float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * ns(p); p = p * 2.03 + 17.1; a *= .5; } return s / .9375; }',
    // Funken: je Spalte einer, steigt vom Rand auf und verglueht
    'float funke(vec2 p, float breit, float saat){',
    '  float sp = floor(p.x / breit), z = hash(vec2(sp, saat)), t = T * (.28 + .3 * z) + z * 9., f = fract(t), wurf = hash(vec2(sp + floor(t) * 7., saat + 3.));',
    '  if (wurf < .55) return 0.;',
    '  vec2 m = vec2((sp + .5 + .3 * sin(t * 6.28 + z * 20.)) * breit, R.y + 6. - f * L * 2.6);',
    '  return smoothstep(2.1, .3, length(p - m)) * (1. - f) * smoothstep(0., .12, f);',
    '}',
    // Klinge: d = Abstand zum Rand, w = Richtung um die Karte
    'vec4 klinge(vec2 p, float d, float w){',
    '  float puls = .5 + .5 * sin(T * 4.2), lauf = pow(.5 + .5 * cos(w - T * 2.6), 6.), flacker = .93 + .07 * ns(vec2(T * 17., 3.));',
    '  float kraft = (.72 + .28 * puls + .3 * lauf) * flacker, a = abs(d);',
    '  float kern = smoothstep(2.1 + .5 * puls, .7, a);',
    '  float rand = exp(-max(a - 1.4, 0.) / (2.2 + 1.2 * puls + 1.5 * lauf));',
    '  float hof = exp(-a / (d > 0. ? 10. + 7. * puls + 6. * lauf : 6. + 4. * puls)) * .55 * smoothstep(58., 30., a);',
    // Blitze: duenne Linie, die um den Rand zuckt, nur stellenweise und kurz
    '  float zuck = floor(T * 14.), sa = hash(vec2(zuck, 2.)) * 40., aus = (ns(p / 19. + sa) - .5) * 24. + (ns(p / 6. + sa) - .5) * 5.;',
    '  float wo = smoothstep(.6, .78, ns(p / 70. + hash(vec2(floor(T * 5.), 7.)) * 30.));',
    '  float bl = abs(d - aus), blitz = (smoothstep(1.6, .3, bl) + .35 * exp(-bl / 2.5)) * wo * smoothstep(13., 9., a);',
    '  vec3 c = mix(vec3(.0, .36, 1.), vec3(.12, .62, 1.), rand);',
    '  c = mix(c, vec3(.93, .98, 1.), kern);',
    '  return vec4(c, clamp(max(max(kern, rand * kraft), max(hof * kraft, blitz * .9)), 0., 1.));',
    '}',
    // Weg vom Zuendpunkt (unten Mitte) am Rand entlang bis hierher, in Punkten
    'float weg(vec2 p, vec2 hb, vec2 d2){',
    '  vec2 m = p - (R.xy + R.zw) * .5; float x = min(abs(m.x), hb.x), y = clamp(hb.y - m.y, 0., 2. * hb.y);',
    '  if (d2.x > d2.y) return hb.x + y;',
    '  return m.y > 0. ? x : hb.x + 2. * hb.y + hb.x - x;',
    '}',
    'void main(){',
    '  vec2 p = vec2(gl_FragCoord.x, Y - gl_FragCoord.y) / Q;',
    '  vec2 hb = (R.zw - R.xy) * .5, d2 = abs(p - (R.xy + R.zw) * .5) - hb + E;',
    '  float d = length(max(d2, 0.)) + min(max(d2.x, d2.y), 0.) - E;',        // Abstand zum Kartenrand, aussen positiv
    '  float ganz = 2. * (hb.x + hb.y), lauf = Z * (ganz + 60.) - 30., vor = lauf - weg(p, hb, d2);',
    '  float an = Z >= 1. ? 1. : smoothstep(-3., 5., vor);',
    '  float kopf = Z >= 1. ? 0. : exp(-abs(vor) / (vor > 0. ? 34. : 5.)) * exp(-abs(d) / 5.) + exp(-length(vec2(vor * .5, d)) / 11.) * .8;',   // Funke mit Schweif
    '  if (K > .5) { vec2 m = (p - (R.xy + R.zw) * .5) / hb; vec4 k = klinge(p, d, atan(m.y, m.x)); k.a *= an; k.rgb = mix(k.rgb, vec3(.85, .96, 1.), clamp(kopf, 0., 1.)); k.a = max(k.a, clamp(kopf, 0., 1.)); gl_FragColor = vec4(k.rgb * k.a, k.a) * S; return; }',
    '  float hitze = smoothstep(.3, .72, fbm(p / 95. + vec2(T * .16, -T * .22)));',
    '  float glimm = .75 + .25 * ns(p / 22. + T * 1.3);',
    '  float kern = exp(-abs(d) / (1. + 1.5 * hitze)) * (.45 + .55 * hitze) * glimm;',
    '  float hof = exp(-abs(d) / (d > 0. ? 7. + 9. * hitze : 4. + 5. * hitze)) * (.12 + .4 * hitze);',
    // kleine Flammen nur ueber dem oberen Rand, dort wo es heiss ist
    '  float ecke = max(E - min(p.x - R.x, R.z - p.x), 0.), kante = R.y + E - sqrt(max(E * E - ecke * ecke, 0.));',   // Oberkante samt Rundung
    '  float hoch = kante - p.y + 2., zug = fbm(vec2(p.x / 26., p.y / 34. + T * 1.7)) - .5;',
    '  float innen = smoothstep(R.x + E * .15, R.x + E * .8 + 6., p.x) * smoothstep(R.z - E * .15, R.z - E * .8 - 6., p.x);',
    '  float px = p.x + zug * 16., z = L * (.25 + 1.1 * hitze) * (.35 + .9 * ns(vec2(px / 13., T * 1.5)));',
    '  float fl = hoch > 0. ? smoothstep(1., .15, hoch / z + zug * .7) * innen * smoothstep(-1., 2., d + 1.) * .8 : 0.;',
    '  float fu = funke(p, 31., 1.) + funke(p, 47., 5.);',
    '  float w = clamp(kern * 1.1 + fl * (.8 - .45 * clamp(hoch / z, 0., 1.)), 0., 1.);',
    '  vec3 c = mix(vec3(.82, .16, .02), vec3(1., .42, .05), smoothstep(.12, .5, w));',
    '  c = mix(c, vec3(1., .78, .32), smoothstep(.55, 1., w));',
    '  c = mix(c, vec3(1., .7, .25), clamp(fu, 0., 1.));',
    '  c = mix(c, vec3(1., .93, .7), clamp(kopf * 1.2, 0., 1.));',
    '  float a = clamp(max(max(max(kern, hof), max(fl, fu)) * an, kopf), 0., 1.) * S;',
    '  gl_FragColor = vec4(c * a, a);',
    '}'].join('\n');
  var lein, gl, pr, U = {}, zeit = 0, letzte = 0, bild = 0, halt = false, feuer = {}, DICHTE = 1;
  function auf() {
    if (gl !== undefined) return !!gl;
    gl = null;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return false;   // dann nur der ruhige Schein aus dem CSS
    lein = document.createElement('canvas'); lein.className = 'feuer'; lein.setAttribute('aria-hidden', 'true');
    var g = lein.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false });
    if (!g) return false;
    function teil(art, q) { var s = g.createShader(art); g.shaderSource(s, q); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s)); return s; }
    try {
      pr = g.createProgram(); g.attachShader(pr, teil(g.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }')); g.attachShader(pr, teil(g.FRAGMENT_SHADER, FS)); g.linkProgram(pr);
      if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw new Error('link');
    } catch (e) { if (window.console) console.warn('Feuer:', e.message); return false; }
    g.useProgram(pr); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    g.enableVertexAttribArray(0); g.bindAttribLocation(pr, 0, 'a'); g.vertexAttribPointer(g.getAttribLocation(pr, 'a'), 2, g.FLOAT, false, 0, 0);
    ['R', 'T', 'L', 'S', 'Y', 'Q', 'E', 'K', 'Z'].forEach(function (n) { U[n] = g.getUniformLocation(pr, n); });
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.enable(g.SCISSOR_TEST);
    lein.addEventListener('webglcontextlost', function () { gl = undefined; lein.remove(); Object.keys(feuer).forEach(function (id) { feuer[id].s = feuer[id].z = 0; }); cancelAnimationFrame(bild); bild = 0; setTimeout(los, 500); });
    document.body.appendChild(lein); gl = g; return true;
  }
  /* k = Kasten {x, y, b, h}, l = Flammenhoehe, s = Staerke, e = Eckenradius, z = Zuendung */
  function male(k, l, s, e, z) {
    var r = 60, o = l * 3 + 20, x = Math.floor((k.x - r) * DICHTE), y = Math.floor((k.y + k.h + r) * DICHTE), b = Math.ceil((k.b + 2 * r) * DICHTE), h = Math.ceil((k.h + o + r) * DICHTE);
    gl.scissor(x, lein.height - y, b, h);
    gl.uniform4f(U.R, k.x, k.y, k.x + k.b, k.y + k.h); gl.uniform1f(U.E, e);
    gl.uniform1f(U.L, l); gl.uniform1f(U.S, s); gl.uniform1f(U.Z, z); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function schritt(dt) {
    zeit += dt; var B = innerWidth, H = innerHeight, an = false;
    var bw = Math.round(B * DICHTE), bh = Math.round(H * DICHTE);
    if (lein.width !== bw || lein.height !== bh) { lein.width = bw; lein.height = bh; gl.viewport(0, 0, bw, bh); }
    gl.scissor(0, 0, bw, bh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(U.T, zeit % 300); gl.uniform1f(U.Y, bh); gl.uniform1f(U.Q, DICHTE); gl.uniform1f(U.K, document.documentElement.dataset.hell === '1' ? 1 : 0);
    Object.keys(feuer).forEach(function (id) {
      var f = feuer[id];
      if (f.an && !f.z && window.Effekte && window.Effekte.laeuft()) { an = true; return; }   // erst nach dem grossen Effekt
      if (f.an && !f.z) { f.k.classList.add('brennt', 'zuendet'); f.hoch = 0; f.seit = Date.now(); }
      var dauer = document.documentElement.dataset.hell === '1' ? .75 : 1.25;
      if (f.an) { f.s = Math.min(1, f.s + dt / .12); if (f.z < 1) { f.z = Math.min(1, f.z + dt / dauer); if (f.z === 1) f.hoch = 1; } }
      else { f.s = Math.max(0, f.s - dt / .8); if (!f.s) { delete feuer[id]; return; } }
      f.hoch = Math.max(0, (f.hoch || 0) - dt / .9);          // Stichflamme, wenn der Ring sich schliesst
      an = true;
      if (f.s <= 0 || !f.k.isConnected) return;
      var k = ort(f.k); if (!k.b) return;
      male(k, Math.max(9, Math.min(k.h * .085, 26)) * (1 + 1.5 * f.hoch * f.hoch), f.s, (parseFloat(getComputedStyle(f.k).borderTopLeftRadius) || 0) * k.h / (f.k.offsetHeight || k.h), f.z);
    });
    return an;
  }
  function lauf(t) {
    bild = 0; if (halt) return; var dt = (t - letzte) / 1000;
    if (dt < .024) { bild = requestAnimationFrame(lauf); return; }     // rund 30 Bilder je Sekunde genuegen
    letzte = t; if (schritt(Math.min(.06, dt))) bild = requestAnimationFrame(lauf);
  }
  function los() { if (!auf() || bild || halt) return; letzte = performance.now(); bild = requestAnimationFrame(lauf); }
  /* Lage in Bildschirmpunkten. Das Spielbild steckt in einem CSS-zoom, den
     Safari und Chrome bei getBoundingClientRect verschieden verrechnen: an
     der ungezoomten, gleich breiten Buehne gemessen. */
  function ort(k) {
    var r = k.getBoundingClientRect(), z = k.closest('.lz-spiel'), f = 1;
    if (z) { var zb = z.getBoundingClientRect().width, sb = z.parentNode.getBoundingClientRect().width; if (zb) f = sb / zb; }
    return { x: r.left * f, y: r.top * f, b: r.width * f, h: r.height * f };
  }
  window.Feuer = {
    karten: function (liste) {
      var da = {}, ruhig = false;
      liste.forEach(function (e) {
        da[e.id] = 1;
        var f = feuer[e.id];
        if (!f) { if (!e.an) return; f = feuer[e.id] = { s: 0, z: 0 }; }
        f.k = e.k; f.an = !!e.an;
        ruhig = !auf();                                   // ohne WebGL oder mit "Bewegung reduzieren" nur der Schein aus dem CSS
        e.k.classList.toggle('brennt', f.an && (f.z > 0 || ruhig));
        var her = Date.now() - (f.seit || 0);
        if (!f.an || her >= 1300) e.k.classList.remove('zuendet');
        if (f.an && f.z > 0 && her < 1300) { e.k.classList.add('zuendet'); e.k.style.setProperty('--zv', -her + 'ms'); }
      });
      Object.keys(feuer).forEach(function (id) { if (!da[id]) feuer[id].an = false; if (ruhig && !feuer[id].an) delete feuer[id]; });
      if (Object.keys(feuer).length) los();
    },
    anhalten: function (ja) { halt = ja; cancelAnimationFrame(bild); bild = 0; if (!ja) los(); },
    schritt: function (dt) { return gl ? schritt(dt) : false; }
  };
})();
