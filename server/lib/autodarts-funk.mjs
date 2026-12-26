/*
 * Autodarts am Tablet: reicht die Ereignisse der Autodarts-Bruecke (PC an der
 * Scheibe) an ein anderes Geraet desselben Kontos weiter. Der bisherige Weg
 * (App im Browser auf demselben PC, http://127.0.0.1:3190) braucht das nicht
 * und laeuft unveraendert ohne Server.
 *
 *   Bruecke --POST /api/autodarts/bruecke--> Server --SSE--> Tablet
 *   Tablet --POST .../steuern--> Server --SSE--> Bruecke --> Autodarts
 *
 * Die Bruecke weist sich mit einem Schluessel aus (Authorization: Bearer), den
 * die App beim Koppeln fuer das angemeldete Konto holt; in der Datenbank liegt
 * nur sein Hash. Alles andere steht im Arbeitsspeicher, Wuerfe werden nicht
 * gespeichert. Der Server kennt keine Dart-Regeln: er prueft nur die Form.
 *
 * Laufnummern: jeder Start der Bruecke hat eine Kennung (lauf), ihre Ereignisse
 * zaehlen darin hoch (seq). Die SSE-id ist "lauf.seq"; damit liefert der Strom
 * nach einem Funkloch nach. Was aelter ist als ALT_MS, kommt nicht mehr: der
 * Spieler hat es dann laengst von Hand eingetragen ("verpasst"). Jedes
 * Ereignis traegt dazu die Zeit des Wurfs (wurf) und die des Servers (jetzt):
 * hat der Spieler inzwischen von Hand gebucht, verwirft die App den Nachzuegler.
 *
 * Zwei Wege zur Kopplung: die App im Browser am PC holt den Schluessel selbst
 * (POST boards), oder das Tablet zeigt einen sechsstelligen Code (POST code),
 * den man am PC in den Einrichter der Bruecke tippt (POST verbinden, ohne
 * Anmeldung). Der Code gilt eine halbe Stunde und genau einmal.
 *
 * Es zaehlt immer nur EIN Geraet je Board: uebernimmt ein zweites (nehmen=…),
 * bekommt das erste "abgeloest" und hoert auf.
 */
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { sendJson, leseJson, clientIp, HttpFehler, MAX_BODY_KLEIN } from './http.mjs';
import * as limit from './ratelimit.mjs';

const PULS_MS = Number(process.env.DARTS_AD_PULS_MS) || 5e3;
const STILL_MS = 17e3;         // so lange ohne Meldung: PC weg (zugeklappt, eingeschlafen)
const STILL_LEER_MS = 100e3;   // hoert niemand zu, meldet sich die Bruecke seltener
const ALT_MS = 45e3;
const PUFFER_MAX = 100;
const HOERER_MAX = 6;
const BOARDS_MAX = 5;
const CODE_MS = 1800e3;
const CODE_NACH_MS = 3600e3;   // eingeloest: so lange erfaehrt es ein eingeschlafenes Tablet noch
const BEFEHLE = ['neustart', 'kalibrieren', 'reset'];
const TYPEN = new Set(['dart', 'korrektur', 'entfernt', 'ziehen', 'unbekannt', 'verpasst', 'status']);

const hash = (t) => createHash('sha256').update(t).digest('hex');
const text = (w, max) => String(w == null ? '' : w).replace(/[\u0000-\u001f]/g, ' ').slice(0, max);
const ganz = (w, von, bis) => (Number.isInteger(w) && w >= von && w <= bis ? w : null);

/* Ein Ereignis der Bruecke auf die bekannten Felder bringen; null = verwerfen. */
export function ereignisPruefen(e) {
  if (!e || typeof e !== 'object' || !TYPEN.has(e.typ)) return null;
  const seq = ganz(e.seq, 1, 1e9);
  if (!seq) return null;
  const d = { seq };
  if (e.typ === 'status') return { typ: e.typ, d: Object.assign(d, { verbunden: !!e.verbunden, board: text(e.board, 60), fehler: text(e.fehler, 200) }) };
  d.aufnahme = ganz(e.aufnahme, 0, 1e9) || 0;
  if (e.typ === 'ziehen' || e.typ === 'verpasst') return { typ: e.typ, d: Object.assign(d, { anzahl: ganz(e.anzahl, 0, 1000) || 0 }) };
  d.nr = ganz(e.nr, 1, 3);
  d.label = text(e.label, 12);
  if (!d.nr) return null;
  if (e.typ === 'dart' || e.typ === 'korrektur') {
    d.m = ganz(e.m, 1, 3); d.n = ganz(e.n, 0, 25);
    if (!d.m || d.n === null || (d.n > 20 && d.n !== 25) || (d.n === 25 && d.m > 2)) return null;
    for (const k of ['x', 'y']) if (typeof e[k] === 'number' && Math.abs(e[k]) < 1000) d[k] = e[k];
  }
  return { typ: e.typ, d };
}

export function autodartsRouten({ db, config, verlangeNutzer, pruefeHerkunft }) {
  const funk = new Map();   // boardId -> Zustand im Arbeitsspeicher

  const codes = new Map();  // Konto -> { nr, code, bis, board }

  function stand(id) {
    let f = funk.get(id);
    if (!f) {
      f = { bruecke: null, da: false, zuletzt: 0, lauf: '', seq: 0, version: '', zustand: { verbunden: false, board: '', fehler: '' },
        puffer: [], hoerer: new Map(), hoererSeit: 0, aktiv: '', aktivZeit: 0, versatz: null, geprueft: Date.now(), genommen: [], wartend: new Map() };
      funk.set(id, f);
    }
    return f;
  }
  function sse(res, typ, daten, id) {
    if (res.writableEnded || res.destroyed) return;
    try { res.write((id ? 'id: ' + id + '\n' : '') + 'event: ' + typ + '\ndata: ' + JSON.stringify(daten) + '\n\n'); } catch (e) { /* schon zu */ }
  }
  function kopf(res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.on('error', () => {});   // Gegenstelle weg: 'close' raeumt auf
    res.write('retry: 1500\n\n');
  }
  function hallo(f) {
    return Object.assign({ jetzt: Date.now(), bruecke: f.da, lauf: f.lauf, seq: f.seq, version: f.version, steuern: f.da ? BEFEHLE : [] }, f.zustand);
  }
  const anAlle = (f, typ, daten, id) => { for (const res of f.hoerer.keys()) sse(res, typ, daten, id); };
  function daSetzen(f, da) {
    if (f.da === da) return;
    f.da = da;
    if (!da) for (const w of f.wartend.values()) w({ ok: false, fehler: 'Der PC an der Scheibe ist nicht verbunden' });
    anAlle(f, 'hallo', hallo(f));
  }
  /* Kopplung weg (getrennt, Konto geloescht): alle Stroeme zu. */
  function schliessen(id) {
    const f = funk.get(id);
    if (!f) return;
    funk.delete(id);
    /* Erst leeren: das Schliessen der einen Seite darf nichts mehr an die andere schreiben. */
    const b = f.bruecke, hoerer = [...f.hoerer.keys()];
    f.bruecke = null; f.da = false; f.hoerer.clear();
    if (b) { sse(b, 'getrennt', {}); try { b.end(); } catch (e) { /* zu */ } }
    for (const res of hoerer) { sse(res, 'getrennt', {}); try { res.end(); } catch (e) { /* zu */ } }
    for (const w of f.wartend.values()) w({ ok: false, fehler: 'Die Kopplung wurde getrennt' });
  }

  const puls = setInterval(() => {
    const jetzt = Date.now();
    for (const [id, f] of funk) {
      /* Kopplung geloescht oder Konto gesperrt/geloescht (auch per Skript)? */
      if (jetzt - f.geprueft > 60e3) {
        f.geprueft = jetzt;
        if (!db.prepare("SELECT 1 FROM autodarts_boards b JOIN users u ON u.id = b.user_id WHERE b.id = ? AND u.status = 'aktiv'").get(id)) { schliessen(id); continue; }
      }
      if (f.da && jetzt - (f.hoerer.size ? Math.max(f.zuletzt, f.hoererSeit) : f.zuletzt) > (f.hoerer.size ? STILL_MS : STILL_LEER_MS)) {
        const b = f.bruecke; f.bruecke = null;
        if (b) try { b.end(); } catch (e) { /* zu */ }
        daSetzen(f, false);
      }
      if (f.bruecke) sse(f.bruecke, 'puls', {});
      /* Als Ereignis, nicht als Kommentar: nur so merkt die Seite Stille. */
      for (const [res, h] of f.hoerer) { sse(res, 'puls', { jetzt }); if (h.zaehlt) f.aktivZeit = jetzt; }
      if (!f.bruecke && !f.hoerer.size && jetzt - f.zuletzt > 3600e3) funk.delete(id);
    }
  }, PULS_MS);
  puls.unref();

  /* ---------- App (angemeldet) ---------- */
  function meins(req, id) {
    const u = verlangeNutzer(req);
    const b = db.prepare('SELECT id, name FROM autodarts_boards WHERE id = ? AND user_id = ?').get(String(id), u.id);
    if (!b) throw new HttpFehler(404, 'Diese Scheibe ist nicht (mehr) mit deinem Konto verbunden.');
    return b;
  }
  function liste(req, res) {
    const u = verlangeNutzer(req);
    const boards = db.prepare('SELECT id, name FROM autodarts_boards WHERE user_id = ? ORDER BY created_at').all(u.id);
    sendJson(res, 200, { boards: boards.map((b) => ({ id: b.id, name: b.name, da: !!(funk.get(b.id) && funk.get(b.id).da) })) });
  }
  function erstellen(userId, roherName) {
    const name = text(roherName, 40).trim() || 'PC an der Scheibe';
    /* Die aeltesten weichen: sonst sperrten vergessene Kopplungen die neue aus. */
    const alte = db.prepare('SELECT id FROM autodarts_boards WHERE user_id = ? ORDER BY created_at DESC').all(userId).slice(BOARDS_MAX - 1);
    for (const a of alte) { db.prepare('DELETE FROM autodarts_boards WHERE id = ?').run(a.id); schliessen(a.id); }
    const id = 'ad_' + randomBytes(9).toString('hex');
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO autodarts_boards (id, user_id, token_hash, name, created_at) VALUES (?, ?, ?, ?, ?)').run(id, userId, hash(token), name, new Date().toISOString());
    return { id, name, token };
  }
  async function anlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    sendJson(res, 200, erstellen(u.id, body.name));
  }

  /* ---------- Kopplung per Code ---------- */
  function codesAufraeumen() {
    const jetzt = Date.now();
    for (const [uid, c] of codes) if (c.bis <= jetzt) codes.delete(uid);
  }
  function codeAnlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const warte = limit.pruefe('autodarts-code:' + u.id, 20, 600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Codes. Bitte ' + warte + ' s warten.');
    limit.zaehle('autodarts-code:' + u.id, 20, 600e3);
    codesAufraeumen();
    let code;
    do { code = String(randomInt(0, 1e6)).padStart(6, '0'); } while ([...codes.values()].some((c) => !c.board && c.code === code));
    const nr = randomBytes(6).toString('hex');
    codes.set(u.id, { nr, code, bis: Date.now() + CODE_MS, board: null });
    sendJson(res, 200, { nr, code, sekunden: CODE_MS / 1000 });
  }
  /* Das Tablet fragt nach, solange es den Code zeigt. Holte inzwischen ein
     anderes Geraet des Kontos einen, gilt dieser (nr) nicht mehr. */
  function codeStand(req, res, url) {
    const u = verlangeNutzer(req);
    codesAufraeumen();
    let c = codes.get(u.id);
    if (c && c.nr !== url.searchParams.get('nr')) c = null;
    sendJson(res, 200, { offen: !!c && !c.board, sekunden: c ? Math.ceil((c.bis - Date.now()) / 1000) : 0, board: c ? c.board : null });
  }
  /* Vom Einrichter am PC, ohne Anmeldung: wer den Code kennt, haengt seine
     Bruecke an das Konto - mehr nicht, er sieht und liest nichts daraus.
     Gegen Durchprobieren eine Grenze je Adresse und eine fuer alle. */
  async function codeEinloesen(req, res) {
    const grenzen = [['autodarts-verbinden:' + clientIp(req, config.trustProxy), 10], ['autodarts-verbinden', 300]];
    for (const [k, n] of grenzen) {
      const warte = limit.pruefe(k, n, 600e3);
      if (warte) throw new HttpFehler(429, 'Zu viele Versuche. Bitte ' + Math.ceil(warte / 60) + ' Minuten warten.');
    }
    const body = await leseJson(req, MAX_BODY_KLEIN);
    /* Erst jetzt, in einem Zug: waehrend der Rumpf ankam, koennen andere
       Versuche gezaehlt worden sein. */
    for (const [k, n] of grenzen) {
      if (limit.pruefe(k, n, 600e3)) throw new HttpFehler(429, 'Zu viele Versuche. Bitte ein paar Minuten warten.');
      limit.zaehle(k, n, 600e3);
    }
    const code = String(body.code == null ? '' : body.code).replace(/\D/g, '');
    codesAufraeumen();
    const treffer = code.length === 6 && [...codes].find(([, c]) => !c.board && c.code === code);
    if (!treffer || !db.prepare("SELECT 1 FROM users WHERE id = ? AND status = 'aktiv'").get(treffer[0])) {
      throw new HttpFehler(404, 'Dieser Code gilt nicht (mehr). Am Tablet einen neuen holen.');
    }
    const neu = erstellen(treffer[0], body.name);
    limit.loesche(grenzen[0][0]);
    treffer[1].board = { id: neu.id, name: neu.name };
    treffer[1].bis = Date.now() + CODE_NACH_MS;
    sendJson(res, 200, neu);
  }
  function loeschen(req, res, id) {
    pruefeHerkunft(req);
    const b = meins(req, id);
    db.prepare('DELETE FROM autodarts_boards WHERE id = ?').run(b.id);
    schliessen(b.id);
    sendJson(res, 200, { ok: true });
  }
  /* Wie der Strom der Bruecke (/ereignisse), nur ueber den Server. */
  function strom(req, res, id, url) {
    const b = meins(req, id);
    const f = stand(b.id);
    const q = url.searchParams;
    const geraet = text(q.get('geraet'), 40), nehmen = text(q.get('nehmen'), 40), zaehlt = q.get('zaehlt') === '1';
    kopf(res);
    if (zaehlt) {
      /* "nehmen" ist eine Einmal-Nummer: der Browser verbindet sich mit
         derselben Adresse neu und darf dabei nichts zurueckerobern. */
      const neu = nehmen && !f.genommen.includes(nehmen);
      if (neu) { f.genommen.push(nehmen); if (f.genommen.length > 50) f.genommen.shift(); }
      /* Das zaehlende Geraet ist seit zwei Minuten weg: dann ohne Nachfrage. */
      if (neu || !f.aktiv || (f.aktiv !== geraet && Date.now() - f.aktivZeit > 120e3)) {
        f.aktiv = geraet;
        for (const [r, h] of f.hoerer) if (h.zaehlt && h.geraet !== geraet) { f.hoerer.delete(r); sse(r, 'abgeloest', {}); try { r.end(); } catch (e) { /* zu */ } }
      } else if (f.aktiv !== geraet) { sse(res, 'abgeloest', {}); res.end(); return; }
      f.aktivZeit = Date.now();
    }
    while (f.hoerer.size >= HOERER_MAX) { const alt = f.hoerer.keys().next().value; f.hoerer.delete(alt); try { alt.end(); } catch (e) { /* zu */ } }
    /* Erst nachliefern, dann hallo: dessen seq hiesse sonst "alles gesehen". */
    const ab = /^([\w-]{1,40})\.(\d{1,9})$/.exec(String(req.headers['last-event-id'] || q.get('ab') || ''));
    if (ab && ab[1] === f.lauf) {
      let weg = 0;
      for (const p of f.puffer) {
        if (p.d.seq <= Number(ab[2])) continue;
        if (Date.now() - p.at > ALT_MS) { if (p.typ === 'dart') weg++; continue; }
        if (weg) { sse(res, 'verpasst', { anzahl: weg }); weg = 0; }
        sse(res, p.typ, Object.assign({ wurf: p.at, jetzt: Date.now() }, p.d), f.lauf + '.' + p.d.seq);
      }
      if (weg) sse(res, 'verpasst', { anzahl: weg });
    }
    sse(res, 'hallo', hallo(f), f.lauf ? f.lauf + '.' + f.seq : '');
    if (!f.hoerer.size) f.hoererSeit = Date.now();
    f.hoerer.set(res, { geraet, zaehlt });
    if (f.bruecke) sse(f.bruecke, 'wach', {});   // ab jetzt oefter melden
    const weg = () => f.hoerer.delete(res);
    req.on('close', weg); res.on('close', weg);
  }
  async function steuern(req, res, id, url) {
    pruefeHerkunft(req);
    const b = meins(req, id);
    const befehl = url.searchParams.get('befehl') || '';
    if (!BEFEHLE.includes(befehl)) throw new HttpFehler(400, 'Diesen Befehl gibt es nicht.');
    const f = stand(b.id);
    if (!f.da || !f.bruecke) return sendJson(res, 200, { ok: false, befehl, fehler: 'Der PC an der Scheibe ist nicht verbunden' });
    if (f.wartend.size >= 5) throw new HttpFehler(429, 'Autodarts arbeitet noch am letzten Befehl.');
    const nr = randomBytes(6).toString('hex');
    const antwort = await new Promise((fertig) => {
      const t = setTimeout(() => fertig({ ok: false, fehler: 'Der PC an der Scheibe hat nicht geantwortet' }), 20e3);
      f.wartend.set(nr, (a) => { clearTimeout(t); fertig(a); });
      sse(f.bruecke, 'befehl', { nr, befehl });
    });
    f.wartend.delete(nr);
    sendJson(res, 200, Object.assign({ befehl }, antwort));
  }

  /* ---------- Bruecke (Schluessel statt Anmeldung) ---------- */
  function brueckeBoard(req) {
    const ip = clientIp(req, config.trustProxy);
    const warte = limit.pruefe('autodarts-ip:' + ip, 60, 600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Versuche. Bitte ' + warte + ' s warten.');
    const t = /^Bearer ([\w-]{20,100})$/.exec(String(req.headers.authorization || ''));
    const b = t && db.prepare("SELECT b.id FROM autodarts_boards b JOIN users u ON u.id = b.user_id WHERE b.token_hash = ? AND u.status = 'aktiv'").get(hash(t[1]));
    if (!b) { limit.zaehle('autodarts-ip:' + ip, 60, 600e3); throw new HttpFehler(401, 'Diese Kopplung gilt nicht mehr.'); }
    return b.id;
  }
  function brueckeStrom(req, res) {
    const f = stand(brueckeBoard(req));
    const alt = f.bruecke;
    kopf(res);
    f.bruecke = res; f.zuletzt = Date.now(); f.versatz = null;
    if (alt) try { alt.end(); } catch (e) { /* zu */ }
    const weg = () => { if (f.bruecke === res) { f.bruecke = null; daSetzen(f, false); } };
    req.on('close', weg); res.on('close', weg);
    sse(res, 'bereit', {});
  }
  async function brueckeMelden(req, res) {
    const id = brueckeBoard(req);
    const warte = limit.pruefe('autodarts-board:' + id, 6000, 600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Ereignisse. Bitte ' + warte + ' s warten.');
    limit.zaehle('autodarts-board:' + id, 6000, 600e3);
    const body = await leseJson(req, 64 * 1024);
    const lauf = text(body.lauf, 40);
    if (!/^[\w-]{4,40}$/.test(lauf)) throw new HttpFehler(400, 'Die Kennung der Brücke fehlt.');
    const f = stand(id);
    f.zuletzt = Date.now();
    /* Uhr der Bruecke gegen unsere: die kleinste Differenz ist die ohne
       Verzoegerung. So faellt auch ein POST auf, der unterwegs hing. */
    if (Number.isFinite(body.jetzt)) { const v = f.zuletzt - body.jetzt; if (f.versatz === null || v < f.versatz) f.versatz = v; }
    const neuerLauf = f.lauf !== lauf;
    if (neuerLauf) { f.lauf = lauf; f.seq = 0; f.puffer = []; }
    const z = body.zustand && typeof body.zustand === 'object' ? body.zustand : {};
    f.version = text(body.version, 20);
    f.zustand = { verbunden: !!z.verbunden, board: text(z.board, 60), fehler: text(z.fehler, 200) };
    const liste = (Array.isArray(body.ereignisse) ? body.ereignisse : []).slice(0, 250);
    /* Neuer Lauf: die Geraete erfahren ihn, bevor seine Ereignisse kommen. */
    if (neuerLauf) {
      f.seq = Math.max(0, (liste.length ? ganz(liste[0] && liste[0].seq, 1, 1e9) || 1 : (ganz(body.seq, 0, 1e9) || 0) + 1) - 1);
      anAlle(f, 'hallo', hallo(f));
    }
    for (const roh of liste) {
      const e = ereignisPruefen(roh);
      if (!e || e.d.seq <= f.seq) continue;   // doppelt angekommen
      f.seq = e.d.seq;
      const jetzt = Date.now(), at = Number.isFinite(roh.zeit) && f.versatz !== null ? Math.min(jetzt, roh.zeit + f.versatz) : jetzt;
      f.puffer.push({ typ: e.typ, d: e.d, at });
      if (f.puffer.length > PUFFER_MAX) f.puffer.shift();
      anAlle(f, e.typ, Object.assign({ wurf: at, jetzt }, e.d), lauf + '.' + e.d.seq);
    }
    for (const a of (Array.isArray(body.antworten) ? body.antworten : []).slice(0, 10)) {
      const w = a && f.wartend.get(String(a.nr));
      if (w) w(a.ok ? { ok: true } : { ok: false, fehler: text(a.fehler, 200) || 'hat nicht geklappt' });
    }
    if (f.bruecke) daSetzen(f, true);
    sendJson(res, 200, { ok: true, hoert: f.hoerer.size > 0 });
  }
  function brueckeWeg(req, res) {
    const id = brueckeBoard(req);
    db.prepare('DELETE FROM autodarts_boards WHERE id = ?').run(id);
    schliessen(id);
    sendJson(res, 200, { ok: true });
  }

  const ID = '(ad_[0-9a-f]{18})';
  return [
    ['GET', /^\/api\/autodarts\/boards$/, liste],
    ['POST', /^\/api\/autodarts\/boards$/, anlegen],
    ['GET', /^\/api\/autodarts\/code$/, (req, res, url) => codeStand(req, res, url)],
    ['POST', /^\/api\/autodarts\/code$/, codeAnlegen],
    ['POST', /^\/api\/autodarts\/verbinden$/, codeEinloesen],
    ['DELETE', new RegExp('^/api/autodarts/boards/' + ID + '$'), loeschen],
    ['GET', new RegExp('^/api/autodarts/boards/' + ID + '/strom$'), strom],
    ['POST', new RegExp('^/api/autodarts/boards/' + ID + '/steuern$'), steuern],
    ['GET', /^\/api\/autodarts\/bruecke$/, brueckeStrom],
    ['POST', /^\/api\/autodarts\/bruecke$/, brueckeMelden],
    ['DELETE', /^\/api\/autodarts\/bruecke$/, brueckeWeg]
  ];
}
