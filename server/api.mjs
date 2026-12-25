/*
 * JSON-API der Dart-App. Alles unter /api.
 *
 * Grundsatz: hier steht KEINE Dart-Regel. Ein Spiel kommt als fertiger
 * Archiv-Eintrag an, wird unveraendert abgelegt und unveraendert wieder
 * herausgegeben. Wer mitgespielt hat, steht zusaetzlich in `game_players` --
 * nur damit man "alle Spiele von X" abfragen kann.
 */
import { randomBytes, createHash } from 'node:crypto';
import { nextSeq, transaktion, zaehler } from './lib/db.mjs';
import { hashPassword, verifyPassword, checkPassword, braucheNeuHash } from './lib/password.mjs';
import { kontoLoeschen, EHEMALIG } from './lib/konto-loeschen.mjs';
import { maskiere } from './lib/mail.mjs';
import * as sess from './lib/session.mjs';
import * as limit from './lib/ratelimit.mjs';
import * as relay from './lib/relay.mjs';
import * as livestrom from './lib/livestrom.mjs';
import { sendJson, sendFehler, leseCookies, leseJson, clientIp, HttpFehler, MAX_BODY_KLEIN } from './lib/http.mjs';
import { istAdresse, adresse } from './lib/mail.mjs';
import { erstelleMitteilungen, THEMEN, KANAELE } from './lib/mitteilungen.mjs';
import { wmRouten } from './lib/wm-api.mjs';
import { autodartsRouten } from './lib/autodarts-funk.mjs';
import { neueAnmeldungMelden } from './lib/wm-mail.mjs';
import { ladeWmDaten } from './lib/wm.mjs';

const KINDS = new Set(['501', 'cricket', 'rtw', 'finisher', 'kaiwen', 'hunter', 'vergleich', 'tournament']);
const MAX_SPIELER = 16;
const SEITE = 200; // Spiele pro Abruf

/* Kosten eines fehlgeschlagenen Logins simulieren, damit man an der Antwortzeit
   nicht ablesen kann, ob es die E-Mail ueberhaupt gibt. */
const BLIND = hashPassword(randomBytes(16).toString('hex'));

export function createApi(db, config) {
  const secure = !!config.secureCookies;
  /* Mitteilungen (Push und Mail je Thema): server/lib/mitteilungen.mjs. */
  /* Mehrere Teams (DRT-134): jedes Konto gehoert zu einem Team, alles
     Team-Interne traegt team_id. Das Gruendungsteam (Blink 180) bekommt
     alle Registrierungen ueber den festen Einladungscode, die oeffentliche
     Webseite und - bis Phase 2 - die Liga-Daten aus js/liga-daten.js. */
  const GRUENDUNGSTEAM = config.team || 'blink180';
  const mitteilungen = config.mitteilungen || erstelleMitteilungen({ db, mailer: config.mailer, push: config.push, liga: () => config.liga, appUrl: config.appUrl, team: GRUENDUNGSTEAM });

  /* Das Team eines Kontos. Ein Konto ohne Team gibt es nach Migration 025
     nicht; der Rueckfall schuetzt nur vor einem halben Nutzer-Objekt. */
  function teamVon(u) {
    return (u && u.team_id) || GRUENDUNGSTEAM;
  }
  let wmDatenCache;
  function wmDaten() {
    if (wmDatenCache === undefined) { try { wmDatenCache = ladeWmDaten(); } catch (e) { wmDatenCache = null; } }
    return wmDatenCache;
  }
  function teamZeile(id) {
    return db.prepare('SELECT id, name, kurzname, sdm_name, status, logo, farbe, lokal, adresse, training, mail_name, updated_at, rollen_uebernommen FROM teams WHERE id = ?').get(id) || null;
  }

  /* ---------- Rollen (DRT-135) ----------
   * Eine feste Rolle je Konto statt Namensabgleich: admin (stellt das Team
   * ein, vergibt Rollen), captain (Liga-Daten holen, steht als TC im
   * Spielbericht), mitglied. Gast ist users.gast_konto, Kassenwart
   * users.kassenwart - je Eigenschaft genau eine Spalte. users.admin ist der
   * Betreiber der App: darf in seinem Team alles, was ein Admin darf. */
  const ROLLEN = ['admin', 'captain', 'mitglied'];
  function rolleVon(u) {
    if (!u) return null;
    if (u.gast_konto) return 'gast';
    if (u.admin) return 'admin';
    return ROLLEN.indexOf(u.rolle) >= 0 ? u.rolle : 'mitglied';
  }
  function istTeamAdmin(u) { return !!u && !u.gast_konto && rolleVon(u) === 'admin'; }

  /* Einmal je Team: die Captains aus dem alten Namensabgleich (TC-1/TC-2
     laut Ligaleitung <-> Kontoname) als feste Rolle uebernehmen. Danach
     zaehlt nur noch die Rolle - wer seinen Namen aendert, wird kein TC. */
  function rollenUebernehmen() {
    for (const t of db.prepare('SELECT id FROM teams WHERE rollen_uebernommen = 0').all()) {
      const alt = captainsLautLiga(t.id);
      if (!alt) continue;
      for (const k of alt) {
        if (!k.id) console.warn('[rollen] ' + k.name + ' ist laut Ligaleitung TC, hat aber kein Konto mit diesem Namen - Rolle Captain in Einstellungen > Team vergeben.');
      }
      transaktion(db, () => {
        for (const k of alt) {
          if (k.id) db.prepare("UPDATE users SET rolle = 'captain' WHERE id = ? AND rolle = 'mitglied' AND gast_konto = 0").run(k.id);
        }
        db.prepare('UPDATE teams SET rollen_uebernommen = 1 WHERE id = ?').run(t.id);
      });
    }
  }

  /* ---------- kleine Bausteine ---------- */

  function nutzer(req) {
    return sess.currentUser(db, leseCookies(req)[sess.COOKIE]);
  }

  function verlangeNutzer(req) {
    const u = nutzer(req);
    if (!u) throw new HttpFehler(401, 'Nicht angemeldet.');
    return u;
  }

  /* Nach aussen geben wir nie den Passwort-Hash oder fremde E-Mails heraus. */
  function finishAus(u) {
    if (!u.finish) return null;
    try { const f = JSON.parse(u.finish); return f && typeof f === 'object' ? f : null; } catch (e) { return null; }
  }
  function oeffentlich(u) {
    return { id: u.id, name: u.display_name, avatar: u.avatar, hue: u.hue, dbl: u.dbl, voll: u.real_name || null, finish: finishAus(u), kuerzel: u.kuerzel || null, wurfhand: u.wurfhand || null, test: u.test ? true : false, gastKonto: u.gast_konto ? true : false };
  }
  function eigenesProfil(u) {
    /* M19: users.mail_erinnerung ist seit Migration 018 nur noch eine alte
       Spalte - was gilt, steht je Thema in `benachrichtigungen`
       (GET /api/mitteilungen). Hier deshalb kein mailErinnerung mehr.
       admin = Admin des eigenen Teams (Rolle), betreiber = users.admin. */
    return { id: u.id, name: u.display_name, email: u.email, avatar: u.avatar, hue: u.hue, dbl: u.dbl, voll: u.real_name || null, finish: finishAus(u), kuerzel: u.kuerzel || null, wurfhand: u.wurfhand || null, seit: u.created_at, kassenwart: u.kassenwart ? true : false, gastKonto: u.gast_konto ? true : false,
      admin: istTeamAdmin(u), betreiber: u.admin ? true : false, rolle: rolleVon(u), ligaPflege: darfLigaPflege(u), team: teamAus(teamVon(u)), nurWm: !!u.nur_wm };
  }
  /* Das Team, wie jedes Mitglied es sieht. Das Logo selbst (bis 200 KB)
     holt die App einmal ueber GET /api/team und merkt es sich bis zum
     naechsten "stand". */
  function teamAus(id) {
    const t = teamZeile(id);
    if (!t) return { id, name: null };
    return { id: t.id, name: t.name, kurzname: t.kurzname || t.name, sdmName: t.sdm_name || t.name, farbe: t.farbe || null,
      lokal: t.lokal || null, training: t.training || null, logo: !!t.logo || t.id === GRUENDUNGSTEAM, stand: t.updated_at || t.id };
  }
  /* Liga-Daten pflegen (Knopf an der Liga-Tabelle): Admins und Captains
     des Teams (feste Rolle, DRT-135). Gast-Konten nie. */
  function darfLigaPflege(u) {
    if (!u || u.gast_konto) return false;
    const r = rolleVon(u);
    return r === 'admin' || r === 'captain';
  }
  function uid(praefix) {
    return praefix + randomBytes(9).toString('base64url');
  }

  /*
   * CSRF: die API spricht ausschliesslich JSON und liegt auf derselben
   * Herkunft wie die Seite. Ein Formular von einer fremden Seite kann diesen
   * Header nicht setzen, ohne dass ein CORS-Preflight dazwischenkommt -- und
   * den beantworten wir nie. Zusammen mit SameSite=Lax reicht das hier.
   */
  function pruefeHerkunft(req) {
    if (req.headers['x-darts-app'] !== '1') {
      throw new HttpFehler(403, 'Diese Anfrage kam nicht aus der App.');
    }
  }

  function pruefeEmail(wert) {
    const e = String(wert || '').trim().toLowerCase();
    if (!e || e.length > 200) throw new HttpFehler(400, 'Bitte eine E-Mail-Adresse angeben.');
    // Bewusst grosszuegig: wir verschicken keine Mails, die Adresse ist nur der
    // Anmeldename. Alles was offensichtlich keine Adresse ist, faellt raus.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) {
      throw new HttpFehler(400, 'Das sieht nicht nach einer E-Mail-Adresse aus.');
    }
    return e;
  }

  function pruefeName(wert) {
    const n = String(wert || '').trim().replace(/\s+/g, ' ');
    if (n.length < 2) throw new HttpFehler(400, 'Der Anzeigename braucht mindestens 2 Zeichen.');
    if (n.length > 30) throw new HttpFehler(400, 'Der Anzeigename darf hoechstens 30 Zeichen haben.');
    return n;
  }

  /* Avatare sind Data-URLs wie im Client. Fremde URLs waeren ein Weg, die
     IP-Adressen aller Mitspieler abzugreifen -- deshalb nur data:image. */
  /* Streng von vorne bis hinten: nach dem Komma nur Base64-Zeichen. Das
     Bild landet bei allen Kollegen in einem style-Attribut -- ein
     Anfuehrungszeichen oder eine Klammer darin waere ein Einfallstor fuer
     fremdes Skript auf jedem Geraet. */
  const AVATAR_MUSTER = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
  const AVATAR_MAX = 400000;
  function pruefeAvatar(wert) {
    if (wert == null || wert === '') return null;
    const a = String(wert);
    if (a.length > AVATAR_MAX) throw new HttpFehler(400, 'Das Bild ist zu gross.');
    if (!AVATAR_MUSTER.test(a)) {
      throw new HttpFehler(400, 'Das Bild hat ein unerwartetes Format.');
    }
    return a;
  }

  /*
   * Lieblingsdoppel: 1..20 oder 25 (Bull), sonst NULL fuer "egal". Der Server
   * kennt keine Dart-Regeln -- er prueft nur, dass hier eine Feldzahl steht
   * und nicht irgendein Wert, der spaeter im Client Unsinn ergibt.
   */
  function pruefeDoppel(wert) {
    if (wert === null || wert === undefined || wert === 0 || wert === '') return null;
    const n = Number(wert);
    if (!Number.isInteger(n)) return null;
    return (n >= 1 && n <= 20) || n === 25 ? n : null;
  }

  /* Finish-Profil (Checkout-Engine): Lieblingsgruppen, Average, Wurftests,
     Spielweise, das kalibrierte Profil und die eigene Tabelle. Der Server
     prueft Form und Groesse, nicht die Dart-Logik -- die lebt im Client.
     Ergebnis: das bereinigte Objekt oder null ("Standardtabelle"). */
  const FINISH_GRUPPEN = new Set(['D20', 'D16', 'D18', 'D12', 'D14', 'Bull']);
  const FINISH_SPIELWEISEN = new Set(['aufnahmen', 'checkout', 'auto']);
  const FINISH_TESTS = new Set(['t20', 'doppel', 'bull', 'triple']);
  const FINISH_MAX = 64 * 1024;
  // Stellwurf-Ziel ">N" nur fuer Reste, die es gibt (2 bis 168).
  const FINISH_ZEILE = /^[TDS]?(\d{1,2}|BULL)( [TDS]?(\d{1,2}|BULL))*( >([2-9]|[1-9]\d|1[0-6]\d))?$/;
  function pruefeFinish(wert) {
    if (wert === null || wert === undefined) return null;
    const kaputt = (was) => new HttpFehler(400, 'Das Finish-Profil ist unbrauchbar (' + was + ').');
    if (typeof wert !== 'object' || Array.isArray(wert)) throw kaputt('kein Objekt');
    if (JSON.stringify(wert).length > FINISH_MAX) throw kaputt('zu gross');
    const out = { gruppen: [] };
    if (wert.gruppen !== undefined) {
      if (!Array.isArray(wert.gruppen)) throw kaputt('Gruppen');
      for (const g of wert.gruppen) {
        if (!FINISH_GRUPPEN.has(g)) throw kaputt('Gruppe ' + String(g).slice(0, 10));
        if (!out.gruppen.includes(g) && out.gruppen.length < 2) out.gruppen.push(g);
      }
    }
    if (wert.avg !== undefined && wert.avg !== null) {
      const a = Number(wert.avg);
      if (!(a > 0 && a <= 180)) throw kaputt('Average');
      out.avg = a;
    }
    if (wert.spielweise !== undefined && wert.spielweise !== null) {
      if (!FINISH_SPIELWEISEN.has(wert.spielweise)) throw kaputt('Spielweise');
      out.spielweise = wert.spielweise;
    }
    if (wert.tests !== undefined && wert.tests !== null) {
      if (typeof wert.tests !== 'object' || Array.isArray(wert.tests)) throw kaputt('Tests');
      out.tests = {};
      for (const [name, z] of Object.entries(wert.tests)) {
        if (!FINISH_TESTS.has(name)) throw kaputt('Test ' + name.slice(0, 10));
        if (z === null) { out.tests[name] = null; continue; }
        if (typeof z !== 'object' || Array.isArray(z)) throw kaputt('Test ' + name);
        const kopie = {};
        for (const [k, v] of Object.entries(z)) {
          if (!/^[a-z0-9_]{1,16}$/.test(k)) throw kaputt('Test ' + name);
          const n = Number(v);
          if (!Number.isInteger(n) || n < 0 || n > 25) throw kaputt('Test ' + name);
          kopie[k] = n;
        }
        out.tests[name] = kopie;
      }
    }
    if (wert.profil !== undefined && wert.profil !== null) {
      if (typeof wert.profil !== 'object' || Array.isArray(wert.profil)) throw kaputt('Profil');
      out.profil = {};
      for (const [k, v] of Object.entries(wert.profil)) {
        if (!/^[a-z_]{1,12}$/.test(k)) throw kaputt('Profil');
        if (k === 'favoriten') {
          if (!Array.isArray(v) || v.length > 12 || v.some((n) => !Number.isInteger(n) || n < 1 || n > 25)) throw kaputt('Favoriten');
          out.profil[k] = v;
        } else if (k === 'ziel') {
          if (v !== 'aufnahmen' && v !== 'checkout') throw kaputt('Ziel');
          out.profil[k] = v;
        } else {
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0 || n > 1000) throw kaputt('Profil');
          out.profil[k] = n;
        }
      }
    }
    for (const feld of ['tabelle', 'tabelleCheckout', 'eigene']) {
      if (wert[feld] === undefined || wert[feld] === null) continue;
      const t = wert[feld];
      if (typeof t !== 'object' || Array.isArray(t)) throw kaputt(feld);
      const kopie = {};
      for (const [rest, zeile] of Object.entries(t)) {
        const r = Number(rest);
        if (!Number.isInteger(r) || r < 2 || r > 170) throw kaputt(feld + ' Rest ' + rest.slice(0, 6));
        if (typeof zeile !== 'string' || zeile.length > 60) throw kaputt(feld + ' ' + r);
        const teile = zeile.split('|');
        if (teile.length !== 3 || teile.some((x) => x !== '' && !FINISH_ZEILE.test(x))) throw kaputt(feld + ' ' + r);
        kopie[r] = zeile;
      }
      out[feld] = kopie;
    }
    if (wert.stand !== undefined && wert.stand !== null) {
      const st = Number(wert.stand);
      if (!Number.isInteger(st) || st < 0) throw kaputt('Stand');
      out.stand = st;
    }
    if (wert.eigeneNr !== undefined && wert.eigeneNr !== null) {
      const nr = Number(wert.eigeneNr);
      if (!Number.isInteger(nr) || nr < 0) throw kaputt('eigeneNr');
      out.eigeneNr = nr;
    }
    return out;
  }

  /* Der buergerliche Name fuer den Spielberichtsbogen: optional, aber wenn,
     dann etwas, das nach Vor- und Nachname aussieht. */
  function pruefeVollName(wert) {
    if (wert === null || wert === undefined || String(wert).trim() === '') return null;
    const n = String(wert).trim().replace(/\s+/g, ' ');
    if (n.length > 60) throw new HttpFehler(400, 'Der Name ist zu lang.');
    return n;
  }

  /* Kuerzel im Avatar: bis drei sichtbare Zeichen, sonst NULL (= aus dem Namen). */
  function pruefeKuerzel(wert) {
    if (wert === null || wert === undefined) return null;
    const k = String(wert).trim().replace(/[\u0000-\u001f<>"'&]/g, '');
    if (k.length > 3) throw new HttpFehler(400, 'Das Kürzel hat höchstens drei Zeichen.');
    return k || null;
  }
  function pruefeWurfhand(wert) {
    if (wert === null || wert === undefined || wert === '') return null;
    if (wert !== 'R' && wert !== 'L') throw new HttpFehler(400, 'Die Wurfhand ist R oder L.');
    return wert;
  }

  function pruefeHue(wert) {
    const h = Number(wert);
    return Number.isFinite(h) ? ((Math.round(h) % 360) + 360) % 360 : 0;
  }

  /* Farbe fuer ein neues Konto: der Wunsch des Geraets zaehlt nur, wenn ihn
     noch niemand hat -- sonst der erste freie Ton der Palette, und wenn alle
     vergeben sind, der am seltensten benutzte. Vorher bekam jeder den
     ersten Ton der leeren Geraeteliste, und alle Linien im Diagramm waren gruen. */
  const FARBEN = [145, 210, 40, 355, 275, 175, 320, 90, 25, 250, 120, 300];
  function freieFarbe(wunsch, teamId) {
    const zaehl = new Map();
    for (const r of db.prepare("SELECT hue FROM users WHERE status = 'aktiv' AND team_id = ?").all(teamId)) {
      zaehl.set(r.hue, (zaehl.get(r.hue) || 0) + 1);
    }
    if (wunsch && !zaehl.has(wunsch)) return wunsch;
    for (const h of FARBEN) if (!zaehl.has(h)) return h;
    return FARBEN.slice().sort((a, b) => (zaehl.get(a) || 0) - (zaehl.get(b) || 0))[0];
  }

  /* ---------- Konto ---------- */

  async function register(req, res) {
    pruefeHerkunft(req);
    const ip = clientIp(req, config.trustProxy);
    const warte = limit.pruefe('reg:' + ip, 5, 3600e3);
    if (warte) {
      throw new HttpFehler(429, 'Zu viele Registrierungen. Bitte in ' + Math.ceil(warte / 60) + ' Minuten nochmal.');
    }
    limit.zaehle('reg:' + ip, 5, 3600e3);

    const body = await leseJson(req, MAX_BODY_KLEIN);
    /* Zwei Codes: der Mannschafts-Code und der Gast-Code. Wer mit dem
       Gast-Code kommt, bekommt ein Gast-Konto (kein Ligaspieler). */
    const code = String(body.invite || '').trim();
    let gastKonto = 0;
    let nurWm = 0;
    /* Die beiden festen Codes gehoeren zum Gruendungsteam; ein Einladungs-
       Link bringt in das Team dessen, der ihn verschickt hat. */
    let teamId = GRUENDUNGSTEAM;
    /* Dritter Weg: ein Einladungs-Link (Token "e_..."), den ein Mitglied aus
       der App heraus verschickt hat. Er legt fest, ob ein Gast-Konto oder
       ein Vereinsmitglied entsteht, und ist danach verbraucht. */
    const einladung = einladungHolen(code);
    if (einladung) {
      if (!einladung.gueltig) throw new HttpFehler(403, 'Dieser Einladungs-Link ist abgelaufen oder schon benutzt.');
      gastKonto = einladung.art === 'gast' || einladung.art === 'wm' ? 1 : 0;
      teamId = einladung.team_id;
      /* WM-Tipp-Gast (Julius 13.12.): eigenes internes Team, sieht nur den
         WM-Bereich; gespielt wird im Tippspiel des Einladenden. */
      if (einladung.art === 'wm') nurWm = 1;
    } else if (!(config.inviteHash && verifyPassword(code, config.inviteHash))) {
      /* Der Gast-Code wird gern klein abgetippt - beides gilt. */
      if (config.gastInviteHash && (verifyPassword(code, config.gastInviteHash) ||
          verifyPassword(code.toUpperCase(), config.gastInviteHash))) gastKonto = 1;
      else throw new HttpFehler(403, 'Der Einladungscode stimmt nicht.');
    }
    const email = pruefeEmail(body.email);
    const name = pruefeName(body.name);
    const schwach = checkPassword(body.password);
    if (schwach) throw new HttpFehler(400, schwach);

    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new HttpFehler(409, 'Fuer diese E-Mail gibt es schon einen Account. Melde dich einfach an.');
    }

    const team = teamZeile(teamId);
    if (!team || team.status !== 'aktiv') throw new HttpFehler(403, 'Dieses Team nimmt gerade keine neuen Konten auf.');

    const id = uid('u_');
    const kontoTeam = nurWm ? 'wm-gast' : teamId;
    db.prepare(
      'INSERT INTO users (id, email, display_name, password_hash, avatar, hue, status, created_at, gast_konto, team_id, nur_wm)' +
        " VALUES (?, ?, ?, ?, NULL, ?, 'aktiv', ?, ?, ?, ?)"
    ).run(id, email, name, hashPassword(body.password), freieFarbe(pruefeHue(body.hue), kontoTeam), new Date().toISOString(), gastKonto, kontoTeam, nurWm);
    if (nurWm) {
      const wd = wmDaten();
      if (wd) {
        db.prepare('INSERT OR IGNORE INTO wm_teilnahme (wm_id, user_id, team_id, bezahlt, created_at, eingeladen_von) VALUES (?, ?, ?, 0, ?, ?)')
          .run(wd.id, id, teamId, new Date().toISOString(), einladung.created_by);
        /* Betreiber bekommt eine Mail: wer ist neu, ueber wessen Link (Julius 14.12.) */
        neueAnmeldungMelden({ db, mailer: config.mailer, appUrl: config.appUrl, wmId: wd.id, titel: wd.titel, userId: id }).catch(() => {});
      }
    }
    /* Ein WM-Link gilt fuer viele Konten - er wird nicht verbraucht. */
    if (einladung && einladung.art !== 'wm') {
      db.prepare('UPDATE einladungen SET used_by = ?, used_at = ? WHERE token = ?').run(id, new Date().toISOString(), einladung.token);
    }

    const token = sess.createSession(db, id, body.geraet);
    limit.loesche('reg:' + ip);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!gastKonto) mitteilungen.neuesMitglied(u).catch(() => {});
    sendJson(res, 201, { nutzer: eigenesProfil(u) }, { 'Set-Cookie': sess.cookieHeader(token, secure) });
  }

  /* ---------- Einladungs-Links ---------- */

  const EINLADUNG_FRIST_MS = 7 * 24 * 3600e3;

  /* Ein Token aus der Tabelle, mit dem Urteil, ob es noch gilt. Alles, was
     nicht wie ein Token aussieht, ist keins (dann greifen die Codes). */
  /* Uhr fuer WM-Einladungen: in Tests dieselbe feste Uhr wie im WM-Bereich (DARTS_WM_JETZT),
     sonst laufen die WM-Tests nach dem echten Bonus-Schluss rot. */
  const wmUhrStart = Date.now();
  const wmJetzt = () => (process.env.DARTS_WM_JETZT ? Date.parse(process.env.DARTS_WM_JETZT) + (Date.now() - wmUhrStart) : Date.now());
  function einladungHolen(token) {
    if (!/^e_[A-Za-z0-9_-]{8,40}$/.test(token)) return null;
    const e = db.prepare('SELECT e.token, e.art, e.created_by, e.expires_at, e.used_by, e.team_id, u.display_name AS von FROM einladungen e JOIN users u ON u.id = e.created_by WHERE e.token = ?').get(token);
    if (!e) return null;
    e.gueltig = (e.art === 'wm' || !e.used_by) && Date.parse(e.expires_at) > (e.art === 'wm' ? wmJetzt() : Date.now());
    return e;
  }

  /* Ein Mitglied (kein Gast-Konto) erzeugt einen Link: art 'gast' fuer ein
     Gast-Konto, 'mitglied' fuer ein neues Vereinsmitglied. */
  async function einladungAnlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const art = body.art === 'mitglied' ? 'mitglied' : body.art === 'wm' ? 'wm' : 'gast';
    /* WM-Tipp-Gaeste duerfen weitere Mittipper einladen (Julius 14.12.), sonst laden Gaeste niemanden ein. */
    if (u.gast_konto && !(u.nur_wm && art === 'wm')) throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du niemanden einladen.');
    const warte = limit.pruefe('einladung:' + u.id, 30, 24 * 3600e3);
    if (warte) throw new HttpFehler(429, 'Genug Einladungen fuer heute. Bitte morgen nochmal.');
    const jetzt = art === 'wm' ? wmJetzt() : Date.now();
    /* WM-Tippspiel: ein Link fuer alle, gueltig bis zum Bonus-Schluss. Wer
       schon einen hat, bekommt denselben wieder. */
    if (art === 'wm') {
      const wd = wmDaten();
      const bis = wd ? Date.parse(wd.bonusSchluss) : 0;
      if (!wd || jetzt >= bis) throw new HttpFehler(409, 'Einladen zum Tippspiel ging nur bis zum Beginn von Runde 2.');
      const alt = db.prepare("SELECT token, expires_at FROM einladungen WHERE art = 'wm' AND created_by = ? AND expires_at > ?").get(u.id, new Date(jetzt).toISOString());
      if (alt) return sendJson(res, 200, { token: alt.token, art, gueltigBis: alt.expires_at });
      const token = uid('e_');
      db.prepare('INSERT INTO einladungen (token, art, created_by, created_at, expires_at, team_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(token, art, u.id, new Date(jetzt).toISOString(), new Date(bis).toISOString(), teamVon(u));
      return sendJson(res, 201, { token, art, gueltigBis: new Date(bis).toISOString() });
    }
    limit.zaehle('einladung:' + u.id, 30, 24 * 3600e3);
    const token = uid('e_');
    db.prepare('INSERT INTO einladungen (token, art, created_by, created_at, expires_at, team_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(token, art, u.id, new Date(jetzt).toISOString(), new Date(jetzt + EINLADUNG_FRIST_MS).toISOString(), teamVon(u));
    sendJson(res, 201, { token, art, gueltigBis: new Date(jetzt + EINLADUNG_FRIST_MS).toISOString() });
  }

  /* Oeffentlich (der Eingeladene ist ja noch nicht angemeldet): wer laedt
     ein, wozu, und gilt der Link noch. Mehr nicht. */
  async function einladungAnsehen(req, res, token) {
    const ip = clientIp(req, config.trustProxy);
    const warte = limit.pruefe('einladung-sehen:' + ip, 60, 3600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Anfragen. Bitte spaeter nochmal.');
    limit.zaehle('einladung-sehen:' + ip, 60, 3600e3);
    const e = einladungHolen(String(token || ''));
    if (!e) throw new HttpFehler(404, 'Diesen Einladungs-Link gibt es nicht.');
    const t = teamZeile(e.team_id);
    sendJson(res, 200, { art: e.art, von: e.von, gueltig: e.gueltig, team: t ? t.name : null });
  }

  async function login(req, res) {
    pruefeHerkunft(req);
    const ip = clientIp(req, config.trustProxy);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const email = String(body.email || '').trim().toLowerCase();
    // Laenger als jede echte Adresse (Registrierung erlaubt 200): gar nicht
    // erst als Schluessel ins Rate-Limit, sonst waere das ein Speicherfresser.
    if (email.length > 200) throw new HttpFehler(400, 'Bitte eine E-Mail-Adresse angeben.');

    /* S9: der Konto-Zaehler haengt an IP und Adresse. Ein Zaehler nur je
       Adresse liesse einen Fremden mit fuenf Fehlversuchen ein Konto fuer
       alle sperren - auch fuer den Besitzer am anderen Ende der Stadt. */
    const eimer = [
      ['login-ip:' + ip, 10, 900e3],
      ['login-mail:' + ip + ':' + email, 5, 900e3]
    ];
    for (const [schluessel, max, fenster] of eimer) {
      const warte = limit.pruefe(schluessel, max, fenster);
      if (warte) {
        throw new HttpFehler(429, 'Zu viele Fehlversuche. Bitte in ' + Math.ceil(warte / 60) + ' Minuten nochmal.');
      }
    }

    const u = email ? db.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
    // Auch ohne Treffer einmal rechnen: sonst verraet die Antwortzeit, welche
    // Adressen es ueberhaupt gibt.
    const passt = u ? verifyPassword(String(body.password || ''), u.password_hash) : verifyPassword('x', BLIND);

    if (!u || !passt || u.status !== 'aktiv') {
      for (const [schluessel, max, fenster] of eimer) limit.zaehle(schluessel, max, fenster);
      throw new HttpFehler(401, 'E-Mail oder Passwort stimmt nicht.');
    }

    for (const [schluessel] of eimer) limit.loesche(schluessel);
    // Hash aus der Zeit mit kleinerem Arbeitsfaktor: jetzt, wo das Passwort
    // im Klartext vorliegt, still auf den aktuellen Stand bringen.
    if (braucheNeuHash(u.password_hash)) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(body.password)), u.id);
    }
    /* Anmeldung nach mehr als 30 Tagen Pause: Sicherheitshinweis per Mail. */
    if (u.last_login_at && Date.now() - Date.parse(u.last_login_at) > 30 * 86400e3) mitteilungen.konto(u, 'anmeldung').catch(() => {});
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), u.id);
    const token = sess.createSession(db, u.id, body.geraet);
    sendJson(res, 200, { nutzer: eigenesProfil(u) }, { 'Set-Cookie': sess.cookieHeader(token, secure) });
  }

  /* M5: schickt die App { endpoint } mit (PushSubscription.endpoint dieses
     Geraets), fliegt das Push-Abo mit raus. Sonst bekaeme das Bar-iPad die
     Pushs des Abgemeldeten weiter, bis sich der Naechste anmeldet. Ohne
     Koerper wie bisher. */
  async function logout(req, res) {
    pruefeHerkunft(req);
    const u = nutzer(req);
    const body = req.headers['content-length'] && req.headers['content-length'] !== '0'
      ? await leseJson(req, MAX_BODY_KLEIN) : {};
    if (u && body && typeof body.endpoint === 'string' && body.endpoint) {
      db.prepare('DELETE FROM push_abos WHERE user_id = ? AND endpoint = ?').run(u.id, body.endpoint.slice(0, 1000));
    }
    sess.destroySession(db, leseCookies(req)[sess.COOKIE]);
    if (u) anwesend.delete(u.id);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': sess.clearCookieHeader(secure) });
  }

  /* Angemeldete Geraete (Einstellungen › Konto und Zugang): Liste der
     eigenen Sitzungen mit Name, seit wann und zuletzt benutzt - ohne Token,
     nur mit einer daraus abgeleiteten Kennung. */
  async function sitzungenListe(req, res) {
    const u = verlangeNutzer(req);
    sendJson(res, 200, { sitzungen: sess.sitzungenVon(db, u.id, leseCookies(req)[sess.COOKIE]) });
  }
  /* Ein anderes Geraet abmelden ({ id }) oder alle anderen ({ andere: true }). */
  async function sitzungAbmelden(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = (await leseJson(req, MAX_BODY_KLEIN)) || {};
    const eigenes = leseCookies(req)[sess.COOKIE];
    if (body.andere === true) sess.destroyOtherSessions(db, u.id, eigenes);
    else {
      const id = typeof body.id === 'string' && /^[0-9a-f]{16}$/.test(body.id) ? body.id : '';
      if (!id || !sess.sitzungAbmelden(db, u.id, id, eigenes)) throw new HttpFehler(404, 'Dieses Gerät ist nicht (mehr) angemeldet.');
    }
    sendJson(res, 200, { sitzungen: sess.sitzungenVon(db, u.id, eigenes) });
  }
  /* Name des eigenen Geraets nachtragen (Sitzungen von vor dem 29.11.). */
  async function sitzungBenennen(req, res) {
    pruefeHerkunft(req);
    verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    sess.geraetSetzen(db, leseCookies(req)[sess.COOKIE], body ? body.geraet : null);
    sendJson(res, 200, { ok: true });
  }

  async function me(req, res) {
    const u = nutzer(req);
    /* mail: ob der Server Mails verschicken kann (Brevo eingerichtet) - die
       App zeigt dann "Senden" ueber den Server und die Mail-Einstellungen. */
    sendJson(res, 200, { nutzer: u ? eigenesProfil(u) : null, mail: !!(config.mailer && config.mailer.bereit) });
  }

  /* Anzeigename, Bild und Farbe aendern -- der Client hat dafuer schon eine Maske. */
  async function profilAendern(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req);
    const name = body.name === undefined ? u.display_name : pruefeName(body.name);
    const avatar = body.avatar === undefined ? u.avatar : pruefeAvatar(body.avatar);
    const hue = body.hue === undefined ? u.hue : pruefeHue(body.hue);
    const dbl = body.dbl === undefined ? u.dbl : pruefeDoppel(body.dbl);
    const voll = body.voll === undefined ? u.real_name : pruefeVollName(body.voll);
    const finishObj = body.finish === undefined ? undefined : pruefeFinish(body.finish);
    const finish = finishObj === undefined ? u.finish : finishObj === null ? null : JSON.stringify(finishObj);
    const kuerzel = body.kuerzel === undefined ? u.kuerzel : pruefeKuerzel(body.kuerzel);
    const wurfhand = body.wurfhand === undefined ? u.wurfhand : pruefeWurfhand(body.wurfhand);
    /* Neue E-Mail (Anmeldename): Form pruefen, und sie darf niemandem sonst gehoeren. */
    let email = u.email;
    if (body.email !== undefined) {
      email = pruefeEmail(body.email);
      if (email !== u.email && db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(email, u.id)) {
        throw new HttpFehler(409, 'Diese E-Mail-Adresse gehört schon zu einem anderen Konto.');
      }
    }
    /* S4: die Adresse ist der Anmeldename und der Weg zum Passwort-Reset.
       Wer sie wechselt, weist sich mit dem aktuellen Passwort aus (Feld
       `password`) - eine uebernommene Session allein reicht nicht. Die
       alte Adresse erfaehrt es per Mail, damit der Besitzer es merkt. */
    const alteAdresse = u.email;
    if (email !== alteAdresse) {
      if (body.password === undefined || body.password === null || body.password === '') {
        throw new HttpFehler(400, 'Zum Ändern der E-Mail-Adresse bitte das aktuelle Passwort angeben.');
      }
      pwPruefBremse(u);
      const voll2 = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id);
      if (!verifyPassword(String(body.password), voll2.password_hash)) {
        limit.zaehle('pw-pruef:' + u.id, 5, 900e3);
        throw new HttpFehler(403, 'Das Passwort stimmt nicht.');
      }
    }
    db.prepare('UPDATE users SET display_name = ?, avatar = ?, hue = ?, dbl = ?, real_name = ?, finish = ?, kuerzel = ?, wurfhand = ?, email = ? WHERE id = ?')
      .run(name, avatar, hue, dbl, voll, finish, kuerzel, wurfhand, email, u.id);
    if (email !== alteAdresse && config.mailer && config.mailer.bereit) {
      config.mailer.sende({
        von: 'app', an: [alteAdresse], betreff: 'Deine E-Mail-Adresse bei Okki Liga wurde geändert', kicker: 'Konto und Sicherheit',
        knopf: { text: 'Okki Liga öffnen', url: config.appUrl || 'https://darts.wirtschaftln.de' },
        text: 'Hallo ' + u.display_name + ',\n\ndeine E-Mail-Adresse bei Okki Liga wurde auf ' + email + ' geändert. ' +
          'Warst du das nicht, melde dich bei Julius.\n\nOkki Liga'
      }).catch((e) => console.error('[mail] Hinweis E-Mail-Wechsel an ' + maskiere(alteAdresse) + ' fehlgeschlagen: ' + (e && e.message)));
    }
    /* M19: `mailErinnerung` aus aelteren App-Staenden wird ignoriert - die
       Erinnerungen stellt man unter Benachrichtigungen (Thema zusage) ein. */
    const frisch = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    sendJson(res, 200, { nutzer: eigenesProfil(frisch) });
  }

  /* Wer schon angemeldet ist (z. B. eine uebernommene Sitzung am Bar-iPad),
     darf das Passwort trotzdem nicht beliebig oft raten: 5 Fehlversuche je
     Viertelstunde und Konto, fuer E-Mail-Wechsel, Passwortwechsel und
     Konto loeschen gemeinsam. */
  function pwPruefBremse(u) {
    if (limit.pruefe('pw-pruef:' + u.id, 5, 900e3)) throw new HttpFehler(429, 'Zu viele falsche Passwörter. Bitte in einer Viertelstunde noch einmal.');
  }

  async function passwortAendern(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    pwPruefBremse(u);
    const voll = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id);
    if (!verifyPassword(String(body.alt || ''), voll.password_hash)) {
      limit.zaehle('pw-pruef:' + u.id, 5, 900e3);
      throw new HttpFehler(403, 'Das bisherige Passwort stimmt nicht.');
    }
    const schwach = checkPassword(body.neu);
    if (schwach) throw new HttpFehler(400, schwach);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.neu), u.id);
    // Andere Geraete abmelden: wer das Passwort aendert, will genau das.
    sess.destroyOtherSessions(db, u.id, leseCookies(req)[sess.COOKIE]);
    mitteilungen.konto(voll, 'passwort').catch(() => {});
    sendJson(res, 200, { ok: true });
  }

  /* Konto selbst loeschen (Art. 17 DSGVO). Wie beim Wechsel der E-Mail
     weist man sich mit dem Passwort aus; eine uebernommene Sitzung allein
     reicht nicht. */
  async function kontoSelbstLoeschen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    pwPruefBremse(u);
    const voll = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id);
    if (!verifyPassword(String(body.password || ''), voll.password_hash)) {
      limit.zaehle('pw-pruef:' + u.id, 5, 900e3);
      throw new HttpFehler(403, 'Das Passwort stimmt nicht.');
    }
    const r = kontoLoeschen(db, u.id);
    /* Runden und Anwesenheit gehen mit. */
    anwesend.delete(u.id);
    db.prepare("UPDATE online_lobbys SET status = 'zu', updated_at = ? WHERE created_by = ? AND status = 'wartet'").run(new Date().toISOString(), u.id);
    db.prepare('DELETE FROM online_anfragen WHERE user_id = ?').run(u.id);
    console.log('[konto] Konto ' + u.id + ' auf eigenen Wunsch geloescht (' + (r.ganz ? 'ganz' : 'Huelle') + ', ' + r.grabsteine + ' Spiele weg)');
    sendJson(res, 200, { ok: true, spieleWeg: r.grabsteine, spieleBleiben: r.geteilt }, { 'Set-Cookie': sess.clearCookieHeader(secure) });
  }

  /* ---------- Passwort vergessen: Link per Mail ----------
   * Wer sein Passwort nicht mehr weiss, bekommt einen Link an die Adresse
   * seines Kontos (Julius, 10.11.: "Michi kann kein neues Passwort machen").
   * Gespeichert ist nur der Hash des Tokens, der Link gilt eine Stunde und
   * einmal; ob es die Adresse gibt, verraet die Antwort nicht. Mit dem neuen
   * Passwort ist man direkt angemeldet, alle anderen Geraete fliegen raus,
   * und der Sicherheitshinweis "Passwort geaendert" geht wie beim normalen
   * Wechsel raus. */
  const RESET_GUELTIG_MS = 3600e3;
  function resetHash(token) { return createHash('sha256').update(String(token)).digest('hex'); }
  function resetEintrag(token) {
    if (!/^p_[A-Za-z0-9_-]{20,60}$/.test(String(token || ''))) return null;
    const z = db.prepare('SELECT r.*, u.display_name, u.status FROM passwort_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?').get(resetHash(token));
    if (!z || z.used_at || z.status !== 'aktiv' || Date.parse(z.expires_at) < Date.now()) return null;
    return z;
  }
  async function passwortVergessen(req, res) {
    pruefeHerkunft(req);
    const ip = clientIp(req, config.trustProxy);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || email.length > 200 || !istAdresse(email)) throw new HttpFehler(400, 'Bitte deine E-Mail-Adresse angeben.');
    if (!(config.mailer && config.mailer.bereit)) {
      throw new HttpFehler(503, 'Der Mailversand ist auf dem Server nicht eingerichtet – bitte Julius um ein neues Passwort.');
    }
    const eimer = [['reset-ip:' + ip, 5, 900e3], ['reset-mail:' + email, 3, 3600e3]];
    for (const [k, max, f] of eimer) {
      const warte = limit.pruefe(k, max, f);
      if (warte) throw new HttpFehler(429, 'Zu viele Anfragen. Bitte in ' + Math.ceil(warte / 60) + ' Minuten nochmal.');
    }
    for (const [k, max, f] of eimer) limit.zaehle(k, max, f);
    db.prepare('DELETE FROM passwort_resets WHERE expires_at < ?').run(new Date(Date.now() - 86400e3).toISOString());
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (u && u.status === 'aktiv') {
      const token = 'p_' + randomBytes(24).toString('base64url');
      const jetzt = Date.now();
      db.prepare('DELETE FROM passwort_resets WHERE user_id = ?').run(u.id);
      db.prepare('INSERT INTO passwort_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .run(resetHash(token), u.id, new Date(jetzt).toISOString(), new Date(jetzt + RESET_GUELTIG_MS).toISOString());
      const link = String(config.appUrl || 'https://darts.wirtschaftln.de').replace(/\/+$/, '') + '/index.html?passwort=' + encodeURIComponent(token);
      config.mailer.sende({
        von: 'app', an: [u.email], betreff: 'Neues Passwort für Okki Liga', kicker: 'Konto und Sicherheit',
        knopf: { text: 'Neues Passwort setzen', url: link },
        text: 'Hallo ' + u.display_name + ',\n\njemand hat für dein Konto bei Okki Liga ein neues Passwort angefordert. ' +
          'Mit diesem Link setzt du eines – er gilt eine Stunde und nur einmal:\n\n' + link + '\n\n' +
          'Warst du das nicht, ignoriere diese Mail einfach – dein Passwort bleibt, wie es ist.\n\nOkki Liga'
      }).catch((e) => console.error('[mail] Passwort-Link an ' + maskiere(u.email) + ' fehlgeschlagen: ' + (e && e.message)));
    }
    /* Immer dieselbe Antwort - ob es die Adresse gibt, bleibt Sache des Kontos. */
    sendJson(res, 200, { ok: true });
  }
  async function passwortNeuPruefen(req, res, token) {
    let roh = token;
    try { roh = decodeURIComponent(token); } catch (e) { roh = ''; }
    const z = resetEintrag(roh);
    res.setHeader('Cache-Control', 'no-store');
    sendJson(res, 200, z ? { gueltig: true, name: z.display_name } : { gueltig: false });
  }
  async function passwortNeuSetzen(req, res) {
    pruefeHerkunft(req);
    const ip = clientIp(req, config.trustProxy);
    const warte = limit.pruefe('reset-neu:' + ip, 10, 900e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Versuche. Bitte in ' + Math.ceil(warte / 60) + ' Minuten nochmal.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const z = resetEintrag(body.token);
    if (!z) {
      limit.zaehle('reset-neu:' + ip, 10, 900e3);
      throw new HttpFehler(400, 'Dieser Link ist abgelaufen oder schon benutzt. Fordere bitte einen neuen an.');
    }
    const schwach = checkPassword(body.passwort);
    if (schwach) throw new HttpFehler(400, schwach);
    db.prepare('UPDATE users SET password_hash = ?, last_login_at = ? WHERE id = ?').run(hashPassword(body.passwort), new Date().toISOString(), z.user_id);
    db.prepare('UPDATE passwort_resets SET used_at = ? WHERE token_hash = ?').run(new Date().toISOString(), z.token_hash);
    sess.destroyOtherSessions(db, z.user_id, null);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(z.user_id);
    mitteilungen.konto(u, 'passwort').catch(() => {});
    const sitzung = sess.createSession(db, u.id, body.geraet);
    sendJson(res, 200, { nutzer: eigenesProfil(u) }, { 'Set-Cookie': sess.cookieHeader(sitzung, secure) });
  }

  /* Testkonten sieht, wer sieht_test hat -- und ein Testkonto selbst, sonst
     verloere es beim Anmelden sein eigenes Profil und seine eigenen Spiele. */
  function siehtTest(u) { return u.sieht_test || u.test ? 1 : 0; }

  /* ---------- Mindestform der Spielinhalte ----------
     Der Server rechnet nicht mit, aber er nimmt nur an, was die App auch
     wirklich zeichnen kann. Ein einziger kaputter Eintrag (z. B.
     "matches": null) laege sonst auf jedem Geraet und legte die App dort
     lahm. Kennungen landen im Client in HTML-Attributen -- deshalb duerfen
     sie nur aus harmlosen Zeichen bestehen. */
  const ID_MUSTER = /^[A-Za-z0-9_-]{1,40}$/;
  const KIND_MUSTER = /^[a-z0-9]{1,20}$/;
  const MAX_EINTRAEGE_LISTE = 2000;
  function istId(x) { return typeof x === 'string' && ID_MUSTER.test(x); }
  function istObjekt(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function kaputt(was) { return new HttpFehler(400, 'Der Spielinhalt ist unbrauchbar (' + was + ').'); }
  function idListe(x, was, nullErlaubt) {
    if (!Array.isArray(x) || x.length > 64 || !x.every((v) => istId(v) || (nullErlaubt && v === null))) {
      throw kaputt(was);
    }
  }
  function liste(x, was) {
    if (!Array.isArray(x) || x.length > MAX_EINTRAEGE_LISTE) throw kaputt(was);
  }
  function namensListe(x, was) {
    if (x === undefined || x === null) return;
    if (!istObjekt(x)) throw kaputt(was);
    for (const [k, v] of Object.entries(x)) {
      if (!istId(k) || typeof v !== 'string' || v.length > 60) throw kaputt(was);
    }
  }
  function pruefePartie(m, was) {
    if (!istObjekt(m) || !istId(m.id)) throw kaputt(was + ': Kennung');
    if (m.p !== undefined) idListe(m.p, was + ': Spieler', true);
    if (m.legs !== undefined) liste(m.legs, was + ': Legs');
    if (m.winner !== undefined && m.winner !== null && !istId(m.winner)) throw kaputt(was + ': Sieger');
    /* Die Scheibe steht im Ligaspiel-Ablauf im Markup (Kritik 28.11.). */
    if (m.scheibe !== undefined && m.scheibe !== null && m.scheibe !== 'S1' && m.scheibe !== 'S2') throw kaputt(was + ': Scheibe');
  }

  /* Dartvergleich (DRT-049): hoechstens zwei Legs mit je bis zu 400 Darts,
     jeder Dart Stelle in mm (oder null), Feld n/m, Ziel z. Die Clients
     zeichnen fremde Eintraege direkt ins Profil - deshalb hier so streng
     wie spielGueltig() im Client. */
  function pruefeVergleich(p) {
    liste(p.legs, 'Legs');
    if (!p.legs.length || p.legs.length > 2) throw kaputt('Legs');
    const zahl = (v) => typeof v === 'number' && Number.isFinite(v);
    for (const l of p.legs) {
      if (!istObjekt(l) || (l.set !== 0 && l.set !== 1)) throw kaputt('Leg');
      liste(l.darts, 'Darts');
      if (l.darts.length > 400) throw kaputt('Darts');
      for (const d of l.darts) {
        if (!istObjekt(d)) throw kaputt('Dart');
        if (!((d.x === null && d.y === null) || (zahl(d.x) && zahl(d.y) && Math.abs(d.x) <= 400 && Math.abs(d.y) <= 400))) throw kaputt('Dart: Stelle');
        if (!zahl(d.n) || !(d.n === 0 || d.n === 25 || (Number.isInteger(d.n) && d.n >= 1 && d.n <= 20))) throw kaputt('Dart: Feld');
        if (!Number.isInteger(d.m) || d.m < 0 || d.m > 3) throw kaputt('Dart: Ring');
        if (d.z !== undefined && !(typeof d.z === 'string' && d.z.length <= 8)) throw kaputt('Dart: Ziel');
      }
    }
    if (p.start !== undefined && p.start !== 301 && p.start !== 501) throw kaputt('Startwert');
    if (p.prog !== undefined && p.prog !== 'lang' && p.prog !== 'kurz') throw kaputt('Programm');   // Zielprogramm (DRT-051)
    if (p.programm !== undefined) {   // beim Werfen umgestellte Ziele (DRT-052)
      liste(p.programm, 'Ziele');
      if (p.programm.length > 40 || !p.programm.every((z) => typeof z === 'string' && z.length <= 4 && (z === 'Bull' || /^[TDS]?\d{1,2}$/.test(z)))) throw kaputt('Ziele');
    }
    if (p.sets !== undefined) {
      liste(p.sets, 'Sets');
      if (p.sets.length > 2 || !p.sets.every((s) => typeof s === 'string' && s.length <= 40)) throw kaputt('Sets');
    }
    if (p.serie !== undefined && !(typeof p.serie === 'string' && p.serie.length <= 40)) throw kaputt('Serie');
  }

  /* Ein Archiv-Eintrag, wie archiveGame()/archiveTournament() ihn bauen. */
  function pruefeSpielInhalt(art, p) {
    if (!istObjekt(p)) throw kaputt('kein Objekt');
    if (p.kind !== undefined && (typeof p.kind !== 'string' || !KIND_MUSTER.test(p.kind))) throw kaputt('Spielart');
    if (p.winner !== undefined && p.winner !== null && !istId(p.winner)) throw kaputt('Sieger');
    namensListe(p.namen, 'Namen');
    if (art === 'tournament') {
      idListe(p.lineup, 'Aufstellung');
      liste(p.matches, 'Partien');
      p.matches.forEach((m) => pruefePartie(m, 'Partie'));
      if (p.settings !== undefined && !istObjekt(p.settings)) throw kaputt('Einstellungen');
      return;
    }
    idListe(p.players, 'Spieler');
    if (p.lineup !== undefined) idListe(p.lineup, 'Aufstellung');
    if (art === 'finisher') liste(p.rounds, 'Runden');
    else if (art === 'kaiwen') liste(p.versuche, 'Versuche');
    else if (art === 'cricket' || art === 'rtw' || art === 'hunter') liste(p.throws, 'Wuerfe');
    else if (art === 'vergleich') pruefeVergleich(p);   // Dartvergleich: zwei Legs mit Einzeldarts (DRT-049)
    else if (p.throws !== undefined) liste(p.throws, 'Wuerfe');
  }

  /* Spielplan eines geteilten Turniers (planZuMatches im Client). */
  function pruefePlan(plan) {
    if (!istObjekt(plan)) throw new HttpFehler(400, 'Der Spielplan fehlt.');
    if (plan.players !== undefined) idListe(plan.players, 'Spielplan: Spieler');
    liste(plan.matches, 'Spielplan: Partien');
    plan.matches.forEach((m) => pruefePartie(m, 'Spielplan'));
    namensListe(plan.gaeste, 'Spielplan: Gaeste');
    if (plan.raus !== undefined) idListe(plan.raus, 'Spielplan: Abgemeldete');
  }

  /* S7: Legs eines 501-Stands, wie der Zuschauer-Ticker (js/live.js,
     js/webseite.js) sie rechnet und ohne Escaping ins Markup schreibt:
     visits[].s und .d, darts[].v, start. Was dort steht, muss eine Zahl
     sein - ein String waere im Ticker fremdes Markup, in der Rechnung
     Unsinn ("501" - "60" geht, "501" + ... nicht). */
  function istZahlOderLeer(v) { return v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v)); }
  function pruefeLegZahlen(st, was) {
    if (!istZahlOderLeer(st.start)) throw kaputt(was + ': Startwert');
    for (const leg of Array.isArray(st.legs) ? st.legs : []) {
      if (!istObjekt(leg)) throw kaputt(was + ': Leg');
      if (leg.winner !== undefined && leg.winner !== null && !istId(leg.winner)) throw kaputt(was + ': Leg-Sieger');
      if (leg.visits !== undefined) {
        liste(leg.visits, was + ': Aufnahmen');
        for (const v of leg.visits) {
          if (!istObjekt(v) || !istZahlOderLeer(v.s) || !istZahlOderLeer(v.d)) throw kaputt(was + ': Aufnahme');
        }
      }
    }
    if (st.darts !== undefined) {
      liste(st.darts, was + ': Darts');
      for (const d of st.darts) if (!istObjekt(d) || !istZahlOderLeer(d.v)) throw kaputt(was + ': Dart');
    }
  }

  /* Laufender Spielstand (S.game im Client). */
  function pruefeLiveForm(st, kind) {
    if (kind === 'quick') {
      idListe(st.p, 'Spieler');
      liste(st.legs, 'Legs');
      pruefeLegZahlen(st, 'Stand');
    } else {
      idListe(st.players, 'Spieler');
      if (kind === 'finisher') liste(st.rounds, 'Runden');
      else if (kind === 'kaiwen') liste(st.versuche, 'Versuche');
      else liste(st.throws, 'Wuerfe');
    }
    if (st.winner !== undefined && st.winner !== null && !istId(st.winner)) throw kaputt('Sieger');
  }

  /* ---------- Mengen je Konto ----------
     Niemand spielt 200 Spiele am Tag. Die Grenze schuetzt die Datenbank
     (und damit alle Geraete, die sie abgleichen) vor einem Konto, das
     amok laeuft -- ob aus Bosheit oder wegen eines Fehlers im Client. */
  const MAX_INHALT = 300 * 1024;
  /* Ausnahme: das Archiv eines ganzen Turnierabends. Zehn Spieler jeder gegen
     jeden sind 45 Partien; mit Einzeldarts kommen da gut 350 KB zusammen.
     Das darf nicht an der Grenze fuer ein einzelnes Spiel scheitern. */
  const MAX_TURNIER_ARCHIV = 1024 * 1024;
  const TAG = 864e5;
  const KONTINGENT = {
    spiele: Number(config.kontingentSpiele) || 200,
    live: Number(config.kontingentLive) || 5000
  };
  function kontingentPruefen(u, art) {
    if (limit.pruefe('tag-' + art + ':' + u.id, KONTINGENT[art], TAG)) {
      throw new HttpFehler(429, 'Fuer heute hat dieses Konto genug geschrieben. Morgen geht es weiter.');
    }
  }
  function kontingentZaehlen(u, art) {
    limit.zaehle('tag-' + art + ':' + u.id, KONTINGENT[art], TAG);
  }

  /* Den buergerlichen Namen eines Kollegen nachtragen, der noch keinen hat:
     der Spielbericht verlangt ihn, und wer aufstellt, kennt ihn. Nur aus der
     Mannschaft (kein Gast-Konto), nur fuer Mannschaftskonten, und nie ueber
     einen schon vollstaendigen Namen hinweg - den aendert nur sein Besitzer. */
  async function vollerNameNachtragen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Das geht nur mit einem Mannschaftskonto.');
    const warte = limit.pruefe('voll:' + u.id, 60, TAG);
    if (warte) throw new HttpFehler(429, 'Für heute sind genug Namen nachgetragen.');
    const body = await leseJson(req);
    const voll = typeof body.voll === 'string' ? pruefeVollName(body.voll) : null;
    if (!voll || voll.indexOf(' ') < 0 || /[<>\u0000-\u001f]/.test(voll)) throw new HttpFehler(400, 'Bitte Vor- und Nachnamen angeben.');
    limit.zaehle('voll:' + u.id, 60, TAG);
    const z = typeof body.id === 'string'
      ? db.prepare("SELECT id, real_name FROM users WHERE id = ? AND status = 'aktiv' AND gast_konto = 0 AND team_id = ? AND (test = 0 OR ? = 1)").get(body.id, teamVon(u), siehtTest(u))
      : null;
    if (!z) throw new HttpFehler(404, 'Dieses Konto gibt es nicht.');
    if (String(z.real_name || '').trim().indexOf(' ') >= 0) throw new HttpFehler(409, 'Dort ist schon ein voller Name hinterlegt.');
    db.prepare('UPDATE users SET real_name = ? WHERE id = ?').run(voll, z.id);
    sendJson(res, 200, { ok: true });
  }

  /* Roster: alle aktiven Accounts, damit man Kollegen ins Turnier waehlen kann.
     Testkonten (test = 1) sieht nur, wer sieht_test hat -- fuer alle anderen
     gibt es sie nicht. */
  async function nutzerListe(req, res) {
    const u = verlangeNutzer(req);
    const alle = db
      .prepare(
        "SELECT id, display_name, real_name, avatar, hue, dbl, finish, kuerzel, wurfhand, test, gast_konto FROM users WHERE status = 'aktiv'" +
          ' AND team_id = ? AND (test = 0 OR ? = 1)' +
          ' ORDER BY display_name COLLATE NOCASE'
      )
      .all(teamVon(u), siehtTest(u));
    /* Geloeschte Konten: nur die Kennung, damit die Geraete Namen und Bild
       in alten Spielen durch „Ehemaliges Mitglied“ ersetzen. */
    const ehemalige = db.prepare("SELECT id FROM users WHERE status = 'geloescht' AND team_id = ?").all(teamVon(u)).map((z) => z.id);
    /* Gast-Konten brauchen die buergerlichen Namen nicht (die stehen nur
       auf dem Spielbericht, den Gaeste nicht schreiben). */
    const liste = alle.map(oeffentlich);
    if (u.gast_konto) liste.forEach((n) => { if (n.id !== u.id) n.voll = null; });
    sendJson(res, 200, { nutzer: liste, ehemalige });
  }

  /* ---------- Spiele ---------- */

  async function spielHochladen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_TURNIER_ARCHIV + 64 * 1024);

    const id = String(body.id || '');
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw new HttpFehler(400, 'Die Spiel-Kennung ist unbrauchbar.');
    if (!KINDS.has(String(body.kind))) throw new HttpFehler(400, 'Unbekannte Spielart.');
    if (!body.payload || typeof body.payload !== 'object') throw new HttpFehler(400, 'Der Spielinhalt fehlt.');
    if (u.gast_konto && body.payload.liga && !body.payload.liga.uebung) {
      throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du Ligaspiele verfolgen, aber nicht eintragen.');
    }
    const at = Number(body.at);
    if (!Number.isFinite(at) || at <= 0) throw new HttpFehler(400, 'Der Zeitstempel fehlt.');

    const spieler = Array.isArray(body.players) ? body.players : [];
    if (!spieler.length || spieler.length > MAX_SPIELER) {
      throw new HttpFehler(400, 'Die Besetzung des Spiels ist unbrauchbar.');
    }

    // Schon da? Dann ist das ein wiederholter Versuch aus der Warteschlange --
    // freundlich mit demselben Ergebnis antworten statt zu meckern.
    const team = teamVon(u);
    const da = db.prepare('SELECT seq, recorded_by, deleted_at, team_id FROM games WHERE id = ?').get(id);
    /* Die Kennung vergibt das Geraet zufaellig; gehoert sie schon einem
       anderen Team, ist das kein Wiederholungsversuch. */
    if (da && da.team_id !== team) throw new HttpFehler(409, 'Diese Spiel-Kennung ist schon vergeben.');
    /* `ersetzen`: das Online-Spiel wurde schon archiviert, dann kam vom Server
       ein 409 (der andere hatte noch etwas geaendert) und es wurde erneut
       beendet. Die zweite Fassung darf die erste ersetzen -- aber nur, wer
       sie selbst eingetragen hat (O21-Folge). Sonst wie bisher: harmlos. */
    const ersetzen = da && body.ersetzen === true && da.recorded_by === u.id && !da.deleted_at;
    if (da && !ersetzen) return sendJson(res, 200, { ok: true, seq: da.seq, schonDa: true });

    pruefeSpielInhalt(String(body.kind), body.payload);
    /* Ein Mitspieler hat sein Konto inzwischen geloescht (Spiel offline
       gespielt oder Turnier lief noch): das Spiel trotzdem annehmen, sonst
       fehlte es allen anderen. Sein Name reist nicht mit. */
    const ehemalig = new Set();
    for (const p of spieler) {
      if (!p || !p.userId) continue;
      const z = db.prepare('SELECT status, team_id FROM users WHERE id = ?').get(String(p.userId));
      if (z && z.team_id !== team) throw new HttpFehler(400, 'Ein Mitspieler ist kein bekannter Account.');
      if (!z || z.status === 'geloescht') ehemalig.add(String(p.userId));
    }
    if (ehemalig.size && body.payload.namen && typeof body.payload.namen === 'object') {
      for (const id of ehemalig) if (id in body.payload.namen) body.payload.namen[id] = EHEMALIG;
    }
    const inhalt = JSON.stringify(body.payload);
    if (inhalt.length > (String(body.kind) === 'tournament' ? MAX_TURNIER_ARCHIV : MAX_INHALT)) {
      throw new HttpFehler(413, 'Das Spiel ist zu gross.');
    }
    kontingentPruefen(u, 'spiele');   // auch beim Ersetzen: jede Fassung zaehlt

    const zeilen = spieler.map(function (p, i) {
      if (p && p.userId) {
        if (ehemalig.has(String(p.userId))) {
          const da2 = db.prepare('SELECT id FROM users WHERE id = ?').get(String(p.userId));
          return da2 ? { pos: i, user_id: da2.id, guest_name: null } : { pos: i, user_id: null, guest_name: EHEMALIG };
        }
        const treffer = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'aktiv' AND team_id = ?").get(String(p.userId), team);
        if (!treffer) throw new HttpFehler(400, 'Ein Mitspieler ist kein bekannter Account.');
        return { pos: i, user_id: treffer.id, guest_name: null };
      }
      const gast = String((p && p.guestName) || '').trim();
      if (!gast || gast.length > 30) throw new HttpFehler(400, 'Ein Gastspieler hat keinen brauchbaren Namen.');
      return { pos: i, user_id: null, guest_name: gast };
    });

    const seq = transaktion(db, function () {
      const s = nextSeq(db);
      if (ersetzen) {
        db.prepare('UPDATE games SET seq = ?, kind = ?, payload = ?, client_at = ? WHERE id = ?')
          .run(s, String(body.kind), inhalt, at, id);
        db.prepare('DELETE FROM game_players WHERE game_id = ?').run(id);
      } else {
        db.prepare(
          'INSERT INTO games (id, seq, kind, payload, recorded_by, client_at, created_at, team_id)' +
            ' VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(id, s, String(body.kind), inhalt, u.id, at, new Date().toISOString(), team);
      }
      const einfuegen = db.prepare('INSERT INTO game_players (game_id, pos, user_id, guest_name) VALUES (?, ?, ?, ?)');
      for (const z of zeilen) einfuegen.run(id, z.pos, z.user_id, z.guest_name);
      return s;
    });
    kontingentZaehlen(u, 'spiele');
    if (ersetzen) return sendJson(res, 200, { ok: true, seq, ersetzt: true });

    sendJson(res, 201, { ok: true, seq });
  }

  /*
   * Alle Spiele, an denen ich beteiligt war oder die ich eingetragen habe,
   * ab dem Cursor. Geloeschte kommen als Grabstein mit, damit sie auf allen
   * Geraeten verschwinden.
   */
  async function spieleHolen(req, res, url) {
    const u = verlangeNutzer(req);
    const since = Math.max(0, Number(url.searchParams.get('since')) || 0);

    /* Alle Spiele der Mannschaft, nicht nur die eigenen: Rangliste und
       Statistik muessen auf jedem Geraet dasselbe zeigen - sonst fehlt
       bei Lenas das Spiel, das Wuidara allein geschrieben hat.
       Ausnahme Testspiele (ein Testkonto beteiligt): die bekommt nur, wer
       sieht_test hat. Grabsteine gehen immer raus -- ein frueher verteiltes
       Testspiel muss ueberall wieder verschwinden. */
    const zeilen = db
      .prepare(
        'SELECT g.id, g.seq, g.kind, g.payload, g.client_at, g.deleted_at,' +
          '       g.recorded_by, r.display_name AS recorder_name' +
          '  FROM games g' +
          '  JOIN users r ON r.id = g.recorded_by' +
          ' WHERE g.seq > ? AND g.team_id = ?' +
          '   AND (g.deleted_at IS NOT NULL OR ? = 1 OR NOT EXISTS (' +
          '         SELECT 1 FROM game_players gp JOIN users tu ON tu.id = gp.user_id' +
          '          WHERE gp.game_id = g.id AND tu.test = 1))' +
          ' ORDER BY g.seq' +
          ' LIMIT ?'
      )
      .all(since, teamVon(u), siehtTest(u), SEITE + 1);

    const mehr = zeilen.length > SEITE;
    const seite = mehr ? zeilen.slice(0, SEITE) : zeilen;

    /* Gast-Konten bekommen in den Spielen die Anzeigenamen statt der
       buergerlichen Namen (namen[id] traegt sonst den vollen Namen). */
    const anzeige = u.gast_konto ? new Map(db.prepare('SELECT id, display_name FROM users WHERE team_id = ?').all(teamVon(u)).map((x) => [x.id, x.display_name])) : null;
    const spiele = seite.map(function (z) {
      if (z.deleted_at) return { id: z.id, seq: z.seq, geloescht: true };
      if (anzeige) {
        const pl = JSON.parse(z.payload);
        if (pl && pl.namen && typeof pl.namen === 'object') {
          for (const id of Object.keys(pl.namen)) if (anzeige.has(id)) pl.namen[id] = anzeige.get(id);
        }
        return { id: z.id, seq: z.seq, kind: z.kind, at: z.client_at, payload: pl, eingetragenVon: z.recorded_by, eingetragenVonName: z.recorder_name };
      }
      return {
        id: z.id,
        seq: z.seq,
        kind: z.kind,
        at: z.client_at,
        payload: JSON.parse(z.payload),
        eingetragenVon: z.recorded_by,
        eingetragenVonName: z.recorder_name
      };
    });

    const cursor = seite.length ? seite[seite.length - 1].seq : since;
    sendJson(res, 200, { spiele, cursor, mehr });
  }

  /* Fehleingaben zurueckziehen. Nur wer das Spiel eingetragen hat, darf das --
     sonst koennte jeder die Statistik der anderen aufraeumen. */
  async function spielLoeschen(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const g = db.prepare('SELECT id, recorded_by, deleted_at FROM games WHERE id = ? AND team_id = ?').get(id, teamVon(u));
    if (!g) throw new HttpFehler(404, 'Dieses Spiel gibt es nicht.');
    if (g.recorded_by !== u.id) {
      throw new HttpFehler(403, 'Nur wer das Spiel eingetragen hat, kann es zurueckziehen.');
    }
    if (g.deleted_at) return sendJson(res, 200, { ok: true, schonWeg: true });

    transaktion(db, function () {
      db.prepare('UPDATE games SET deleted_at = ?, seq = ? WHERE id = ?').run(
        new Date().toISOString(),
        nextSeq(db),
        id
      );
    });
    sendJson(res, 200, { ok: true });
  }

  /* ---------- Geteilte Turniere ---------- */
  /*
   * Ein Turnier, zwei Scheiben, zwei Geraete. Der Server verwahrt den
   * Spielplan und die fertigen Partien -- gerechnet wird weiterhin nur im
   * Client. Seine einzige eigene Aufgabe: dafuer sorgen, dass nicht zwei
   * Geraete dieselbe Partie mitschreiben.
   */

  /* Eine Partie, die jemand beansprucht und dann nicht zu Ende spielt, darf
     das Turnier nicht blockieren. Nach dieser Frist darf sie ein anderer
     uebernehmen -- lang genug fuer eine echte Partie, kurz genug, dass ein
     leergelaufener Akku den Abend nicht aufhaelt. */
  /* Wie lange ein Anspruch ohne Lebenszeichen gilt. Das spielende Geraet
     erneuert ihn alle anderthalb Minuten (Herzschlag); bleibt der zehn
     Minuten aus, ist es weg (geschlossen, abgestuerzt) und das andere
     Geraet darf die Partie uebernehmen. */
  const CLAIM_FRIST = Number(config.claimFristMs) || 10 * 60000;

  function turnierId(wert) {
    const id = String(wert || '');
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) throw new HttpFehler(400, 'Die Turnier-Kennung ist unbrauchbar.');
    return id;
  }

  /* Turniere anderer Teams gibt es fuer ein Konto nicht (404, nicht 403). */
  function verlangeTurnier(id, u) {
    const t = db.prepare('SELECT * FROM tournaments WHERE id = ? AND team_id = ?').get(id, teamVon(u));
    if (!t) throw new HttpFehler(404, 'Dieses Turnier gibt es nicht.');
    return t;
  }

  /* Nur wer mitspielt, darf mitschreiben. */
  function verlangeTeilnahme(t, u) {
    const da = db.prepare('SELECT 1 FROM tournament_players WHERE tournament_id = ? AND user_id = ?')
      .get(t.id, u.id);
    if (!da) throw new HttpFehler(403, 'Du spielst in diesem Turnier nicht mit.');
  }

  function partieZeile(r) {
    return {
      matchId: r.match_id,
      claimedBy: r.claimed_by,
      claimedByName: r.claimed_by ? (namen.get(r.claimed_by) || null) : null,
      claimedAt: r.claimed_at,
      /* Alter des Anspruchs nach der Uhr des Servers - die Geraete-Uhren
         gehen nicht gleich. */
      claimAlter: r.claimed_at ? Math.max(0, Date.now() - r.claimed_at) : null,
      result: r.result ? JSON.parse(r.result) : null,
      seq: r.seq
    };
  }

  /* Kleiner Namens-Cache: die Partien-Liste braucht zu jedem Anspruch einen
     Namen, und das sind immer dieselben zehn Leute. */
  const namen = new Map();
  /* Testkonten haben fuer alle, die sie nicht sehen duerfen, keinen Namen --
     wie ueberall sonst auch. */
  /* Nur das eigene Team: wer hier keinen Namen hat, ist fuer das Konto
     nicht da (Anwesenheit, Online-Runden). */
  function namenLaden(u) {
    namen.clear();
    for (const r of db.prepare('SELECT id, display_name FROM users WHERE team_id = ? AND (test = 0 OR ? = 1)').all(teamVon(u), u ? siehtTest(u) : 0)) {
      namen.set(r.id, r.display_name);
    }
  }

  /* Zuschauer-Schluessel: wird beim ersten Bedarf vergeben (auch fuer
     Turniere von vor dem Live-Ticker). */
  function zuschauerSchluessel(t) {
    if (t.zuschauer) return t.zuschauer;
    const k = randomBytes(12).toString('base64url');
    db.prepare('UPDATE tournaments SET zuschauer = ? WHERE id = ? AND zuschauer IS NULL').run(k, t.id);
    t.zuschauer = db.prepare('SELECT zuschauer FROM tournaments WHERE id = ?').get(t.id).zuschauer;
    return t.zuschauer;
  }

  /* Laufende Einzel fuer den Live-Ticker: nur im Arbeitsspeicher (kostet
     nichts, ein Neustart verliert hoechstens ein paar Sekunden Livestand).
     Schluessel Turnier -> Partie -> { stand, at, von }. */
  const liveEinzel = new Map();
  function liveEinzelSetzen(tid, mid, wert) {
    let t = liveEinzel.get(tid);
    if (!t) { t = new Map(); liveEinzel.set(tid, t); }
    if (wert) t.set(mid, wert); else t.delete(mid);
    if (!t.size) liveEinzel.delete(tid);
  }

  function turnierAntwort(t, seit, u) {
    namenLaden(u);
    const zeilen = db
      .prepare('SELECT * FROM tournament_matches WHERE tournament_id = ? AND seq > ? ORDER BY seq')
      .all(t.id, Number(seit) || 0);
    const hoechste = db
      .prepare('SELECT MAX(seq) AS m FROM tournament_matches WHERE tournament_id = ?')
      .get(t.id).m || 0;
    return {
      id: t.id,
      plan: JSON.parse(t.plan),
      status: t.status,
      angelegtVon: t.created_by,
      angelegtVonName: namen.get(t.created_by) || null,
      partien: zeilen.map(partieZeile),
      cursor: hoechste,
      claimFrist: CLAIM_FRIST,
      zuschauer: zuschauerSchluessel(t)
    };
  }

  async function turnierAnlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_INHALT + 64 * 1024);
    const id = turnierId(body.id);
    if (!body.plan || typeof body.plan !== 'object') throw new HttpFehler(400, 'Der Spielplan fehlt.');

    // Schon da? Dann war das ein zweiter Versuch aus der Warteschlange --
    // den Stand bekommt aber nur, wer auch mitspielt.
    const da = db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id);
    if (da) {
      if (da.team_id !== teamVon(u)) throw new HttpFehler(409, 'Diese Turnier-Kennung ist schon vergeben.');
      verlangeTeilnahme(da, u);
      return sendJson(res, 200, { turnier: turnierAntwort(da, 0, u), schonDa: true });
    }
    pruefePlan(body.plan);
    if (u.gast_konto && body.plan.liga && !body.plan.liga.uebung) {
      throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du Ligaspiele verfolgen, aber nicht anlegen.');
    }
    const planText = JSON.stringify(body.plan);
    if (planText.length > MAX_INHALT) throw new HttpFehler(413, 'Der Spielplan ist zu gross.');
    kontingentPruefen(u, 'spiele');

    const mitspieler = Array.isArray(body.players) ? body.players : [];
    const konten = [];
    for (const p of mitspieler) {
      const treffer = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'aktiv' AND team_id = ?").get(String(p), teamVon(u));
      if (treffer) konten.push(treffer.id);
    }
    // Der Anlegende gehoert immer dazu, auch wenn er selbst nicht mitwirft --
    // sonst saehe er sein eigenes Turnier nicht mehr.
    if (!konten.includes(u.id)) konten.push(u.id);

    transaktion(db, function () {
      db.prepare('INSERT INTO tournaments (id, plan, created_by, created_at, team_id) VALUES (?, ?, ?, ?, ?)')
        .run(id, planText, u.id, new Date().toISOString(), teamVon(u));
      const ins = db.prepare('INSERT INTO tournament_players (tournament_id, user_id) VALUES (?, ?)');
      for (const k of konten) ins.run(id, k);
    });
    kontingentZaehlen(u, 'spiele');
    sendJson(res, 201, { turnier: turnierAntwort(verlangeTurnier(id, u), 0, u) });
  }

  /* Alle offenen Turniere, an denen ich beteiligt bin. */
  function turniereListe(req, res) {
    const u = verlangeNutzer(req);
    const zeilen = db
      .prepare(
        "SELECT t.* FROM tournaments t JOIN tournament_players p ON p.tournament_id = t.id" +
          " WHERE p.user_id = ? AND t.team_id = ? AND t.status = 'offen' ORDER BY t.created_at DESC LIMIT 10"
      )
      .all(u.id, teamVon(u));
    sendJson(res, 200, { turniere: zeilen.map((t) => turnierAntwort(t, 0, u)) });
  }

  function turnierHolen(req, res, id, url) {
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(id), u);
    verlangeTeilnahme(t, u);
    sendJson(res, 200, { turnier: turnierAntwort(t, url.searchParams.get('since'), u) });
  }

  /*
   * Partie beanspruchen. Wer sie hat, schreibt sie mit; bei den anderen
   * steht "laeuft bei X" statt eines Start-Knopfes. Ein zweiter Versuch
   * desselben Geraets ist in Ordnung -- das ist bloss ein Neuladen.
   */
  async function partieBeanspruchen(req, res, treffer) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(treffer[0]), u);
    verlangeTeilnahme(t, u);
    /* 409 immer mit Grund, damit das Geraet richtig reagiert: 'beendet'
       (Turnier zu), 'gespielt' (Ergebnis liegt vor), 'belegt' (anderes
       Geraet spielt die Partie). */
    if (t.status !== 'offen') return sendJson(res, 409, { fehler: 'Dieses Turnier ist beendet.', grund: 'beendet' });
    const mid = turnierId(treffer[1]);

    const jetzt = Date.now();
    const da = db.prepare('SELECT * FROM tournament_matches WHERE tournament_id = ? AND match_id = ?')
      .get(t.id, mid);
    if (da && da.result) return sendJson(res, 409, { fehler: 'Diese Partie ist schon gespielt.', grund: 'gespielt', turnier: turnierAntwort(t, 0, u) });
    if (da && da.claimed_by && da.claimed_by !== u.id && jetzt - (da.claimed_at || 0) < CLAIM_FRIST) {
      namenLaden(u);
      return sendJson(res, 409, { fehler: (namen.get(da.claimed_by) || 'Jemand') + ' schreibt diese Partie gerade mit.', grund: 'belegt', turnier: turnierAntwort(t, 0, u) });
    }

    transaktion(db, function () {
      const s = zaehler(db, 'tournament_seq');
      db.prepare(
        'INSERT INTO tournament_matches (tournament_id, match_id, claimed_by, claimed_at, seq, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(tournament_id, match_id) DO UPDATE SET' +
          ' claimed_by = excluded.claimed_by, claimed_at = excluded.claimed_at,' +
          ' seq = excluded.seq, updated_at = excluded.updated_at'
      ).run(t.id, mid, u.id, jetzt, s, new Date().toISOString());
    });
    sendJson(res, 200, { turnier: turnierAntwort(t, 0, u) });
  }

  /* Anspruch zurueckgeben, ohne gespielt zu haben (zurueck aus der Partie). */
  async function partieFreigeben(req, res, treffer) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(treffer[0]), u);
    verlangeTeilnahme(t, u);
    const mid = turnierId(treffer[1]);
    const da = db.prepare('SELECT * FROM tournament_matches WHERE tournament_id = ? AND match_id = ?')
      .get(t.id, mid);
    // Nur den eigenen Anspruch, und nur solange nichts eingetragen ist.
    if (da && !da.result && da.claimed_by === u.id) {
      transaktion(db, function () {
        const s = zaehler(db, 'tournament_seq');
        db.prepare(
          'UPDATE tournament_matches SET claimed_by = NULL, claimed_at = NULL, seq = ?, updated_at = ?' +
            ' WHERE tournament_id = ? AND match_id = ?'
        ).run(s, new Date().toISOString(), t.id, mid);
      });
    }
    sendJson(res, 200, { turnier: turnierAntwort(t, 0, u) });
  }

  /* Ergebnis eintragen. Wortgleich das, was der Client als Partie fuehrt. */
  async function partieErgebnis(req, res, treffer) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(treffer[0]), u);
    verlangeTeilnahme(t, u);
    const mid = turnierId(treffer[1]);
    const body = await leseJson(req, MAX_INHALT + 64 * 1024);
    if (!body.result || typeof body.result !== 'object') throw new HttpFehler(400, 'Das Ergebnis fehlt.');

    const da = db.prepare('SELECT * FROM tournament_matches WHERE tournament_id = ? AND match_id = ?')
      .get(t.id, mid);
    /* Ein Ergebnis ist das Wertvollste, was es gibt: Liegt fuer die Partie
       noch keins vor, wird es angenommen - egal, wer sie gerade beansprucht
       (der Anspruch regelt nur, wer spielt). Ein schon vorliegendes
       Ergebnis darf nur sein Schreiber ersetzen (Korrektur nach Undo). */
    if (da && da.result && da.claimed_by && da.claimed_by !== u.id) {
      namenLaden(u);
      return sendJson(res, 409, { fehler: (namen.get(da.claimed_by) || 'Jemand') + ' hat diese Partie schon eingetragen.',
        grund: 'gespielt', turnier: turnierAntwort(t, 0, u) });
    }
    // Das Ergebnis ersetzt im Client die Partie als Ganzes: also muss es
    // auch eine sein -- und zwar genau diese.
    pruefePartie(body.result, 'Ergebnis');
    if (body.result.id !== mid) throw kaputt('Ergebnis gehoert zu einer anderen Partie');
    if (!Array.isArray(body.result.legs)) throw kaputt('Ergebnis ohne Legs');
    pruefeLegZahlen(body.result, 'Ergebnis');   // S7: der Ticker rechnet und zeigt auch fertige Einzel
    const ergebnisText = JSON.stringify(body.result);
    if (ergebnisText.length > MAX_INHALT) throw new HttpFehler(413, 'Das Ergebnis ist zu gross.');
    kontingentPruefen(u, 'spiele');

    transaktion(db, function () {
      const s = zaehler(db, 'tournament_seq');
      db.prepare(
        'INSERT INTO tournament_matches (tournament_id, match_id, claimed_by, claimed_at, result, seq, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(tournament_id, match_id) DO UPDATE SET' +
          ' claimed_by = excluded.claimed_by, result = excluded.result,' +
          ' seq = excluded.seq, updated_at = excluded.updated_at'
      ).run(t.id, mid, u.id, Date.now(), ergebnisText, s, new Date().toISOString());
      liveEinzelSetzen(t.id, mid, null);   // fertig: nicht mehr live
      /* Kommt ein Ergebnis erst nach dem Ende (Funkloch beim Checkout), wird
         es auch ins Archiv des Turniers nachgetragen; die Geraete holen den
         geaenderten Archiv-Eintrag beim naechsten Abgleich (stand steigt). */
      if (t.status !== 'offen') {
        const archiv = db.prepare('SELECT id, payload FROM games WHERE id = ? AND team_id = ? AND deleted_at IS NULL').get(t.id, t.team_id);
        if (archiv) {
          const pl = JSON.parse(archiv.payload);
          if (Array.isArray(pl.matches)) {
            const i = pl.matches.findIndex((m) => m && m.id === mid);
            if (i >= 0) {
              pl.matches[i] = body.result;
              pl.stand = (Number(pl.stand) || 0) + 1;
              db.prepare('UPDATE games SET payload = ?, seq = ? WHERE id = ?').run(JSON.stringify(pl), nextSeq(db), archiv.id);
            }
          }
        }
      }
    });
    kontingentZaehlen(u, 'spiele');
    sendJson(res, 200, { turnier: turnierAntwort(t, 0, u) });
  }

  /* Spielplan eines laufenden geteilten Turniers aendern - fuer den
     Spielerwechsel im Ligaspiel an zwei iPads und fuer Nachzuegler im
     freien Turnier (neue Partien kommen dazu). Der Plan traegt einen Zaehler
     (planStand): wer gegen einen veralteten Plan schreibt, bekommt 409 mit
     dem aktuellen Stand, statt den Wechsel des anderen Geraets zu
     ueberschreiben. Die Partien selbst (Kennungen, Ergebnisse) bleiben. */
  async function turnierPlanAendern(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(id), u);
    verlangeTeilnahme(t, u);
    if (t.status !== 'offen') throw new HttpFehler(409, 'Das Turnier ist schon beendet.');
    const body = await leseJson(req, MAX_INHALT + 64 * 1024);
    pruefePlan(body.plan);
    if (u.gast_konto && body.plan.liga && !body.plan.liga.uebung) {
      throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du Ligaspiele verfolgen, aber nicht aendern.');
    }
    const alt = JSON.parse(t.plan);
    const altStand = Number(alt.planStand) || 0;
    if ((Number(body.basis) || 0) !== altStand) {
      return sendJson(res, 409, { fehler: 'Der Spielplan wurde gerade auf dem anderen Gerät geändert.', turnier: turnierAntwort(t, 0, u) });
    }
    /* Partien duerfen dazukommen (Nachzuegler im freien Turnier, Julius
       09.12.: seine Spiele standen sonst nur auf dem Geraet, an dem er
       nachgetragen wurde), aber keine darf verschwinden - Ergebnisse
       haengen an ihren Kennungen. */
    const neuIds = new Set(body.plan.matches.map((m) => m.id));
    if (neuIds.size !== body.plan.matches.length) throw new HttpFehler(400, 'Eine Partie steht doppelt im Spielplan.');
    if ((alt.matches || []).some((m) => !neuIds.has(m.id))) throw new HttpFehler(400, 'Partien des Spielplans duerfen nicht wegfallen.');
    const neu = Object.assign({}, body.plan, { planStand: altStand + 1 });
    const planText = JSON.stringify(neu);
    if (planText.length > MAX_INHALT) throw new HttpFehler(413, 'Der Spielplan ist zu gross.');
    /* S2: `t` stammt von vor dem await auf den Koerper - in der Zeit kann
       das andere iPad seinen Wechsel komplett durchgebracht haben. Deshalb
       entscheidet wie beim Live-Spiel das UPDATE selbst: es greift nur,
       solange in der Datenbank noch der gelesene planStand steht. */
    let geschrieben = false;
    try {
      transaktion(db, function () {
        const r = db.prepare(
          "UPDATE tournaments SET plan = ? WHERE id = ? AND status = 'offen' AND COALESCE(json_extract(plan, '$.planStand'), 0) = ?"
        ).run(planText, t.id, altStand);
        if (!r.changes) throw NICHTS;
        /* Wer neu im Plan steht und ein Konto hat, sieht das Turnier jetzt auch. */
        const ins = db.prepare('INSERT OR IGNORE INTO tournament_players (tournament_id, user_id) VALUES (?, ?)');
        for (const p of Array.isArray(neu.players) ? neu.players : []) {
          const k = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'aktiv' AND team_id = ?").get(String(p), teamVon(u));
          if (k) ins.run(t.id, k.id);
        }
        geschrieben = true;
      });
    } catch (e) {
      if (e !== NICHTS) throw e;
    }
    const frisch = verlangeTurnier(t.id, u);
    if (!geschrieben) {
      if (frisch.status !== 'offen') throw new HttpFehler(409, 'Das Turnier ist schon beendet.');
      return sendJson(res, 409, { fehler: 'Der Spielplan wurde gerade auf dem anderen Gerät geändert.', turnier: turnierAntwort(frisch, 0, u) });
    }
    sendJson(res, 200, { turnier: turnierAntwort(frisch, 0, u) });
  }

  /* ---------- Liga-Tag (Game Day, DRT-080) ----------
     Vor dem Ligaspiel richten zwei iPads gemeinsam die Aufstellung ein. Der
     Server verwahrt die Felder (je Feld gewinnt der letzte Schreiber), weiss,
     welches Geraet an welcher Scheibe steht, und sorgt dafuer, dass aus der
     Vorbereitung genau EIN geteiltes Turnier wird - auch wenn beide Geraete
     um 20:00 gleichzeitig starten. */
  const LIGA_TAG_FRIST = 3 * TAG;
  /* Positionen 0-3 spielen, 4-7 sind Ersatz (Redesign Nov. 2026); Unterschriften nur 0-3. */
  const LIGA_TAG_FELD = /^(?:[wg][0-7]|n[wg][0-3]|opt)$/;
  const LIGA_TAG_SIGNATUR = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
  /* Wann sich ein Geraet zuletzt gemeldet hat: nur im Speicher, sonst waere
     jede Abfrage ein Schreibvorgang. */
  const ligaTagGesehen = new Map();

  function ligaTagText(v, max, was) {
    const t = v === undefined || v === null ? '' : v;
    if (typeof t !== 'string' || t.length > max) throw new HttpFehler(400, 'Game Day: ' + was + ' ist unbrauchbar.');
    return t;
  }
  /* Nur bekannte Formen, in fester Reihenfolge - der Client vergleicht die
     Werte als Text. */
  function ligaTagWert(k, v) {
    if (v === null) {
      if (k[0] === 'n') return null;
      throw new HttpFehler(400, 'Game Day: Feld ist unbrauchbar.');
    }
    if (!istObjekt(v)) throw new HttpFehler(400, 'Game Day: Feld ist unbrauchbar.');
    if (k === 'opt') {
      return { bestOf: v.bestOf === 5 ? 5 : 3, finish: !!v.finish, nurErgebnis: !!v.nurErgebnis, ohneNamen: !!v.ohneNamen, feiern: v.feiern === true };
    }
    if (k[0] === 'n') {
      const bild = ligaTagText(v.unterschrift, 60 * 1024, 'Unterschrift');
      if (!LIGA_TAG_SIGNATUR.test(bild)) throw new HttpFehler(400, 'Game Day: Unterschrift ist unbrauchbar.');
      const pid = ligaTagText(v.pid, 64, 'Spieler');   // Konto-Spieler: haengt an der Kennung, nicht am Namen
      if (pid && !/^[A-Za-z0-9_-]+$/.test(pid)) throw new HttpFehler(400, 'Game Day: Spieler ist unbrauchbar.');
      return { pid, vor: ligaTagText(v.vor, 30, 'Vorname'), nach: ligaTagText(v.nach, 30, 'Nachname'),
        u18: v.u18 === 'ja' ? 'ja' : 'nein', g: ['w', 'm', 'd'].includes(v.g) ? v.g : '', unterschrift: bild };
    }
    const typ = v.typ === 'gast' || v.typ === 'neu' ? v.typ : '';
    const aus = { id: '', vor: ligaTagText(v.vor, 30, 'Vorname'), nach: ligaTagText(v.nach, 30, 'Nachname'), typ };
    if (k[0] === 'w') {
      aus.id = ligaTagText(v.id, 64, 'Spieler');
      if (aus.id && !/^[A-Za-z0-9_-]+$/.test(aus.id)) throw new HttpFehler(400, 'Game Day: Spieler ist unbrauchbar.');
      aus.name = ligaTagText(v.name, 60, 'Name');
    }
    return aus;
  }

  /* Wer darf: nur Mitglieder. Gast-Konten duerfen die buergerlichen Namen
     nicht sehen. Testkonten haben ihren eigenen Liga-Tag - ein Probelauf
     startet nie das echte Spiel. */
  function ligaTagZugang(req, roh) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du Ligaspiele verfolgen, aber nicht vorbereiten.');
    /* "-p": die Probe vor dem Spieltag (Uebungsspiel als Game Day, Julius
       28.11.) - ein eigener Game Day, der den echten nie beruehrt. */
    const m = /^(st\d{2})-(\d{4}-\d{2}-\d{2})(-p)?$/.exec(String(roh || ''));
    if (!m || !ligaTermine().some((t) => t && t.id === m[1])) throw new HttpFehler(404, 'Diesen Spieltag gibt es im Spielplan nicht.');
    return { u, team: teamVon(u), id: m[0] + (u.test ? '-test' : ''), probe: !!m[3] };
  }
  function ligaTagGeraet(wert) {
    const g = String(wert || '');
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(g)) throw new HttpFehler(400, 'Game Day: Geraet ist unbrauchbar.');
    return g;
  }
  /* Ein Game Day je Team und Spieltag (Migration 025: Schluessel team_id + id). */
  function ligaTagZeile(team, id) {
    const r = db.prepare('SELECT * FROM liga_tage WHERE team_id = ? AND id = ?').get(team, id);
    return r
      ? { team, id, stand: r.stand, felder: JSON.parse(r.felder), plaetze: JSON.parse(r.plaetze), turnierId: r.turnier_id }
      : { team, id, stand: 0, felder: {}, plaetze: {}, turnierId: null };
  }
  function ligaTagSchreiben(t) {
    db.prepare(
      'INSERT INTO liga_tage (team_id, id, stand, felder, plaetze, turnier_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)' +
        ' ON CONFLICT(team_id, id) DO UPDATE SET stand = excluded.stand, felder = excluded.felder, plaetze = excluded.plaetze,' +
        ' turnier_id = excluded.turnier_id, updated_at = excluded.updated_at'
    ).run(t.team, t.id, t.stand, JSON.stringify(t.felder), JSON.stringify(t.plaetze), t.turnierId, new Date().toISOString());
  }
  function ligaTagTurnier(t) {
    if (!t.turnierId) return null;
    const z = db.prepare('SELECT * FROM tournaments WHERE id = ? AND team_id = ?').get(t.turnierId, t.team);
    return z && z.status === 'offen' ? z : null;
  }
  function ligaTagAntwort(t, geraet, seit) {
    const jetzt = Date.now();
    const plaetze = {};
    let meiner = null;
    for (const s of ['S1', 'S2']) {
      const p = t.plaetze[s];
      if (!p) { plaetze[s] = null; continue; }
      if (p.geraet === geraet) meiner = s;
      const gesehen = ligaTagGesehen.get(t.team + ':' + t.id + ':' + p.geraet) || p.seit || 0;
      const wer = db.prepare('SELECT display_name, real_name FROM users WHERE id = ?').get(p.user);
      plaetze[s] = { meiner: p.geraet === geraet, bereit: !!p.bereit, teile: p.bereit ? p.teile || '' : '', alter: Math.max(0, jetzt - gesehen),
        name: wer ? wer.real_name || wer.display_name : '',
        /* GAME ON gedrueckt (wartet auf die Bestaetigung der anderen Scheibe). */
        gameOn: !!(p.bereit && p.gameOn), gameOnAlter: p.bereit && p.gameOn ? Math.max(0, jetzt - p.gameOn) : 0 };
    }
    const felder = {};
    /* Unterschriften nur an die beiden iPads, nicht an Handys, die nachschauen. */
    for (const k of Object.keys(t.felder)) {
      if (t.felder[k].s > seit && (k[0] !== 'n' || meiner)) felder[k] = t.felder[k].v;
    }
    const turnier = ligaTagTurnier(t);
    return { id: t.id, stand: t.stand, felder, plaetze, meiner, turnier: turnier ? turnier.id : null, gespielt: !!t.turnierId && !turnier, jetzt };
  }

  /* Ein Aufruf fuer alles: melden, Platz nehmen, bereit, Felder schreiben -
     und als Antwort alles, was seit `seit` neu ist. */
  async function ligaTagAbgleich(req, res, roh) {
    const { u, team, id, probe } = ligaTagZugang(req, roh);
    const body = await leseJson(req, 600 * 1024);
    const geraet = ligaTagGeraet(body.geraet);
    const warte = limit.pruefe('liga-tag:' + u.id, 6000, 3600e3);
    if (warte) throw new HttpFehler(429, 'Bitte etwas langsamer.');
    limit.zaehle('liga-tag:' + u.id, 6000, 3600e3);
    const lesen = (roh) => {
      const aus = {};
      if (roh === undefined) return aus;
      if (!istObjekt(roh)) throw new HttpFehler(400, 'Game Day: Felder sind unbrauchbar.');
      for (const k of Object.keys(roh)) {
        if (!LIGA_TAG_FELD.test(k)) throw new HttpFehler(400, 'Game Day: Feld ist unbrauchbar.');
        aus[k] = ligaTagWert(k, roh[k]);
      }
      return aus;
    };
    /* `felder`: hier eingetragen, der letzte Schreiber gewinnt. `vorschlag`:
       nur die Vorbelegung eines Geraets - gilt nur, wo noch nichts steht. */
    const neu = lesen(body.felder), vorschlag = lesen(body.vorschlag);
    const wahl = body.platz === 'S1' || body.platz === 'S2' ? body.platz : body.platz === 'keiner' ? 'keiner' : null;
    let t, belegt = false;
    transaktion(db, function () {
      t = ligaTagZeile(team, id);
      /* Probe (Julius 28.11.: "damit ich immer testen kann"): ist ihr
         Uebungsspiel gespielt, faengt sie beim naechsten Abgleich frisch an -
         ohne Plaetze, Aufstellung und Spiel. Stand 0 zeigt beiden iPads,
         dass sie neu beginnt. Der echte Game Day bleibt, wie er ist. */
      if (probe && t.turnierId && !ligaTagTurnier(t)) {
        t.stand = 0; t.felder = {}; t.plaetze = {}; t.turnierId = null;
        ligaTagSchreiben(t);
      }
      let anders = false;
      if (!t.stand && Object.keys(neu).length) {
        db.prepare('DELETE FROM liga_tage WHERE updated_at < ?').run(new Date(Date.now() - LIGA_TAG_FRIST).toISOString());
      }
      const meiner = ['S1', 'S2'].find((s) => t.plaetze[s] && t.plaetze[s].geraet === geraet) || null;
      if (wahl === 'keiner') {
        if (meiner) { delete t.plaetze[meiner]; anders = true; }
      } else if (wahl && wahl !== meiner) {
        const anderer = t.plaetze[wahl];
        if (anderer && !body.uebernehmen) belegt = true;
        else {
          const eigen = meiner ? t.plaetze[meiner] : { geraet, user: u.id, bereit: false, seit: Date.now() };
          /* Wer schon an der anderen Scheibe steht, tauscht. */
          if (meiner) { if (anderer) t.plaetze[meiner] = anderer; else delete t.plaetze[meiner]; }
          eigen.user = u.id;
          t.plaetze[wahl] = eigen;
          anders = true;
        }
      }
      const jetztMeiner = ['S1', 'S2'].find((s) => t.plaetze[s] && t.plaetze[s].geraet === geraet) || null;
      /* Laeuft das Spiel schon, gibt es kein "Bereit" und keine Unterschriften
         mehr: der Haken startete spaeter ein verworfenes Spiel neu, die
         Unterschrift bliebe hier liegen (sie gehoert jetzt ins Spiel). */
      const laeuft = !!ligaTagTurnier(t);
      /* Schreiben darf nur, wer an einer Scheibe steht - ein Handy, das nur
         nachschaut, veraendert nichts. */
      if (jetztMeiner) {
        const schreiben = {};
        for (const k of Object.keys(vorschlag)) if (!t.felder[k]) schreiben[k] = vorschlag[k];
        for (const k of Object.keys(neu)) {
          if (!t.felder[k] || JSON.stringify(t.felder[k].v) !== JSON.stringify(neu[k])) schreiben[k] = neu[k];
        }
        if (laeuft) for (const k of Object.keys(schreiben)) if (k[0] === 'n') delete schreiben[k];
        const ks = Object.keys(schreiben);
        if (ks.length) {
          t.stand++;
          for (const k of ks) t.felder[k] = { v: schreiben[k], s: t.stand };
          anders = true;
          /* Wer eine schon bestaetigte Seite aendert, nimmt deren "Bereit" zurueck. */
          for (const [zeichen, seite] of [['w', 'wir'], ['g', 'gegner']]) {
            if (!ks.some((k) => k[0] === zeichen)) continue;
            for (const s of ['S1', 'S2']) {
              const p = t.plaetze[s];
              if (p && p.bereit && (p.teile === seite || p.teile === 'beide')) p.bereit = false;
            }
          }
          /* Jede Aenderung nimmt ein gedruecktes GAME ON zurueck. */
          for (const s of ['S1', 'S2']) if (t.plaetze[s]) t.plaetze[s].gameOn = 0;
        }
      }
      if (jetztMeiner && typeof body.bereit === 'boolean') {
        const p = t.plaetze[jetztMeiner];
        const soll = body.bereit && !laeuft;
        const teile = ['wir', 'gegner', 'beide'].includes(body.teile) ? body.teile : '';
        if (p.bereit !== soll || (soll && p.teile !== teile)) {
          p.bereit = soll; p.teile = teile; anders = true;
          if (!soll) for (const s of ['S1', 'S2']) if (t.plaetze[s]) t.plaetze[s].gameOn = 0;
        }
      }
      /* GAME ON (Redesign Nov. 2026): eine bereite Scheibe drueckt, die andere
         bestaetigt und startet. false (Abbrechen, "Noch nicht") nimmt jedes
         gedrueckte GAME ON zurueck - das darf jede der beiden Scheiben. */
      if (jetztMeiner && typeof body.gameOn === 'boolean') {
        if (body.gameOn) {
          const p = t.plaetze[jetztMeiner];
          /* Nochmal gedrueckt frischt es auf (sonst galt es nach 3 Minuten als alt). */
          if (p.bereit && !laeuft) { p.gameOn = Date.now(); anders = true; }
        } else {
          for (const s of ['S1', 'S2']) if (t.plaetze[s] && t.plaetze[s].gameOn) { t.plaetze[s].gameOn = 0; anders = true; }
        }
      }
      if (anders) ligaTagSchreiben(t);
    });
    if (ligaTagGesehen.size > 500) ligaTagGesehen.clear();
    ligaTagGesehen.set(team + ':' + id + ':' + geraet, Date.now());
    sendJson(res, 200, { tag: ligaTagAntwort(t, geraet, Number(body.seit) || 0), belegt });
  }

  /* Start (mit Plan) oder Einsteigen (ohne): liefert immer dasselbe Turnier. */
  async function ligaTagStart(req, res, roh) {
    const { u, team, id, probe } = ligaTagZugang(req, roh);
    const body = await leseJson(req, MAX_INHALT + 64 * 1024);
    const geraet = ligaTagGeraet(body.geraet);
    let planText = null, sid = null;
    if (body.plan !== undefined) {
      pruefePlan(body.plan);
      const lg = body.plan.liga;
      /* Der echte Game Day startet nur ein echtes Ligaspiel, die Probe nur
         ein Uebungsspiel (es zaehlt nirgends und bekommt keinen Live-Link). */
      if (!istObjekt(lg) || !!lg.uebung !== probe || lg.terminId !== id.slice(0, 4)) throw new HttpFehler(400, 'Der Plan gehoert nicht zu diesem Spieltag.');
      sid = turnierId(body.id);
      planText = JSON.stringify(body.plan);
      if (planText.length > MAX_INHALT) throw new HttpFehler(413, 'Der Spielplan ist zu gross.');
    }
    let turnier = null, neu = false, grund = null;
    try { transaktion(db, function () {
      const t = ligaTagZeile(team, id);
      if (!['S1', 'S2'].some((s) => t.plaetze[s] && t.plaetze[s].geraet === geraet)) {
        throw new HttpFehler(403, 'Bitte erst eine Scheibe waehlen.');
      }
      const ins = db.prepare('INSERT OR IGNORE INTO tournament_players (tournament_id, user_id) VALUES (?, ?)');
      turnier = ligaTagTurnier(t);
      if (turnier) { ins.run(turnier.id, u.id); return; }
      if (!planText) { grund = 'laeuft-nicht'; throw NICHTS; }
      /* Von selbst (20:00) nur, wenn jede besetzte Scheibe bereit ist und
         zusammen beide Aufstellungen bestaetigt sind. */
      if (body.auto) {
        const besetzt = ['S1', 'S2'].map((s) => t.plaetze[s]).filter(Boolean);
        const hat = (seite) => besetzt.some((p) => p.teile === seite || p.teile === 'beide');
        if (!besetzt.every((p) => p.bereit) || !hat('wir') || !hat('gegner')) { grund = 'nicht-bereit'; throw NICHTS; }
      }
      /* Zwei Scheiben: gestartet wird nur, solange beide bereit sind und ein
         GAME ON steht (hoechstens zehn Minuten alt). Hat die eine Scheibe es
         zurueckgenommen oder die Aufstellung geaendert, startet die
         Bestaetigung der anderen nichts aus altem Stand (Kritik 28.11.). */
      const zwei = ['S1', 'S2'].every((s) => t.plaetze[s]);
      if (zwei && (!['S1', 'S2'].every((s) => t.plaetze[s].bereit) ||
          !['S1', 'S2'].some((s) => t.plaetze[s].gameOn && Date.now() - t.plaetze[s].gameOn < 600000))) { grund = 'kein-gameon'; throw NICHTS; }
      /* Immer nur aus dem aktuellen Stand: hat das andere iPad inzwischen
         etwas geaendert, holt sich dieses erst die Aenderung. */
      if ((Number(body.stand) || 0) !== t.stand) { grund = 'stand'; throw NICHTS; }
      /* Heute schon einmal gespielt (oder verworfen): nur ausdruecklich. */
      if (t.turnierId && !body.auto && !body.nochmal) { grund = 'gespielt'; throw NICHTS; }
      if (db.prepare('SELECT 1 FROM tournaments WHERE id = ?').get(sid)) { grund = 'kennung'; throw NICHTS; }
      kontingentPruefen(u, 'spiele');
      db.prepare('INSERT INTO tournaments (id, plan, created_by, created_at, team_id) VALUES (?, ?, ?, ?, ?)')
        .run(sid, planText, u.id, new Date().toISOString(), team);
      const konten = new Set([u.id]);
      for (const p of Array.isArray(body.plan.players) ? body.plan.players : []) konten.add(String(p));
      for (const s of ['S1', 'S2']) if (t.plaetze[s]) konten.add(t.plaetze[s].user);
      for (const k of konten) {
        if (db.prepare("SELECT 1 FROM users WHERE id = ? AND status = 'aktiv' AND team_id = ?").get(k, team)) ins.run(sid, k);
      }
      /* Gestartet: die Bereit-Haken fallen (sonst startete ein verworfenes
         Spiel sofort neu), die Unterschriften stehen jetzt im Plan. */
      t.turnierId = sid;
      for (const s of ['S1', 'S2']) if (t.plaetze[s]) { t.plaetze[s].bereit = false; t.plaetze[s].gameOn = 0; }
      for (const k of Object.keys(t.felder)) if (k[0] === 'n') delete t.felder[k];
      t.stand++;
      ligaTagSchreiben(t);
      turnier = verlangeTurnier(sid, u);
      neu = true;
    }); } catch (e) { if (e !== NICHTS) throw e; }
    if (grund) {
      return sendJson(res, 409, { grund, fehler: {
        'laeuft-nicht': 'Das Ligaspiel läuft noch nicht.',
        'nicht-bereit': 'Es ist noch nicht jede Scheibe bereit.',
        'kein-gameon': 'Die andere Scheibe hat GAME ON zurückgenommen oder die Aufstellung geändert. Bitte dort nochmal GAME ON drücken.',
        stand: 'Die Aufstellung wurde gerade geändert. Bitte nochmal tippen.',
        gespielt: 'Dieses Ligaspiel wurde heute schon gestartet und beendet. Nochmal tippen legt ein neues an.',
        kennung: 'Bitte nochmal tippen.'
      }[grund] });
    }
    if (neu) kontingentZaehlen(u, 'spiele');
    sendJson(res, neu ? 201 : 200, { turnier: turnierAntwort(turnier, 0, u), neu });
  }

  /* Laufender Stand eines Einzels fuer die Zuschauer (vom spielenden
     Geraet nach jeder Aufnahme, gedrosselt). */
  async function partieLive(req, res, treffer) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(treffer[0]), u);
    verlangeTeilnahme(t, u);
    const mid = turnierId(treffer[1]);
    const body = await leseJson(req, 96 * 1024);
    const schluessel = 'live-einzel:' + u.id;
    const warte = limit.pruefe(schluessel, 3000, 600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Live-Meldungen.');
    limit.zaehle(schluessel, 3000, 600e3);
    const da = db.prepare('SELECT result FROM tournament_matches WHERE tournament_id = ? AND match_id = ?').get(t.id, mid);
    if (t.status !== 'offen' || (da && da.result) || !body.stand) {
      liveEinzelSetzen(t.id, mid, null);
      return sendJson(res, 200, { ok: true });
    }
    const st = body.stand;
    if (!istObjekt(st) || !Array.isArray(st.legs) || !Array.isArray(st.p)) throw kaputt('Live-Stand');
    pruefeLegZahlen(st, 'Live-Stand');   // S7: landet ungeschuetzt im Ticker
    liveEinzelSetzen(t.id, mid, { stand: st, at: Date.now(), von: u.id });
    sendJson(res, 200, { ok: true });
  }

  /* Der Live-Ticker: alles zu einem Turnier, ohne Konto, nur lesend - wer
     den geheimen Schluessel kennt. Bericht-Daten (Unterschriften,
     Nachmeldungen, Korrekturen) gehen hier bewusst nicht raus. */
  const ZUSCHAUER_TAGE = 30;
  function zuschauerAnsicht(req, res, treffer) {
    /* O24: der Ticker fragt alle 4 s (150 je 10 min), die Webseite alle 6 s.
       Im Lokal haengen alle Zuschauer hinter einer WLAN-Adresse - 1200
       reichten fuer acht; 6000 fuer rund vierzig. */
    const ip = clientIp(req, config.trustProxy);
    const warte = limit.pruefe('zuschauer:' + ip, 6000, 600e3);
    if (warte) throw new HttpFehler(429, 'Bitte etwas langsamer.');
    limit.zaehle('zuschauer:' + ip, 6000, 600e3);
    const k = String(Array.isArray(treffer) ? treffer[0] : treffer || '');
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(k)) throw new HttpFehler(404, 'Diesen Live-Ticker gibt es nicht.');
    const t = db.prepare('SELECT * FROM tournaments WHERE zuschauer = ?').get(k);
    if (!t) throw new HttpFehler(404, 'Diesen Live-Ticker gibt es nicht.');
    /* DRT-008: der Link verfaellt 30 Tage nach Spielende (offene, laengst
       vergessene Turniere 30 Tage nach dem Anlegen). */
    const bezug = Date.parse(t.status === 'beendet' && t.ended_at ? t.ended_at : t.created_at);
    if (Number.isFinite(bezug) && Date.now() - bezug > ZUSCHAUER_TAGE * 864e5) {
      throw new HttpFehler(404, 'Dieser Live-Ticker ist abgelaufen.');
    }
    const plan = JSON.parse(t.plan);
    const lg = plan.liga || null;
    /* "Live ohne Namen" (plan.liga.ohneNamen === true): kein einziger Name
       geht raus, weder unserer noch der des Gegners - an ihrer Stelle die
       Bogen-Kennung (H1-H8 / G1-G8). Gefiltert wird hier, nicht erst im
       Ticker: das JSON ist oeffentlich. Fehlt der Schalter, wie bisher. */
    const ohneNamen = !!(lg && lg.ohneNamen === true);
    const liga = lg ? {
      terminId: lg.terminId, nr: lg.nr, gegner: lg.gegner, heim: !!lg.heim, ort: lg.ort || '', tag: lg.tag || '',
      uebung: !!lg.uebung, wir: lg.wir || [], sie: lg.sie || [],
      heimSpieler: lg.heimSpieler || [], gastSpieler: lg.gastSpieler || [], zeitVon: lg.zeitVon || null,
      nurErgebnis: !!lg.nurErgebnis, ohneNamen
    } : null;
    /* Spielstaende nur mit den Feldern, die Ticker und Webseite zeichnen.
       Das Ergebnis ist das Partie-Objekt des Geraets; was dort sonst noch
       haengt (z. B. belegtVon mit dem vollen Namen des anderen Schreibers),
       bleibt hier. */
    const nummer = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const kennungVon = (v) => (v === null || v === undefined ? null : String(v));
    const aufnahme = (v) => {
      const o = { p: kennungVon(v && v.p), s: nummer(v && v.s), d: nummer(v && v.d), b: !!(v && v.b), c: !!(v && v.c) };
      if (v && typeof v.dd === 'number' && Number.isFinite(v.dd)) o.dd = v.dd;
      /* Nur Feld und Faktor: die Autodarts-Positionen (ax/ay/z) braucht der
         oeffentliche Ticker nicht und bekommt sie nicht (Kritik 29.11.). */
      if (v && Array.isArray(v.k)) o.k = v.k.slice(0, 3).map((x) => ({ m: nummer(x && x.m), n: nummer(x && x.n) }));
      return o;
    };
    const spielstand = (m) => {
      if (!istObjekt(m)) return null;
      const o = {
        id: kennungVon(m.id), p: Array.isArray(m.p) ? m.p.map(kennungVon) : [], starter: kennungVon(m.starter),
        done: !!m.done, winner: kennungVon(m.winner), kampflos: !!m.kampflos, ergebnis: !!m.ergebnis, void: !!m.void,
        legs: (Array.isArray(m.legs) ? m.legs : []).filter(istObjekt).map((l) => ({
          starter: kennungVon(l.starter), winner: kennungVon(l.winner), ergebnis: !!l.ergebnis,
          visits: (Array.isArray(l.visits) ? l.visits : []).filter(istObjekt).map(aufnahme)
        }))
      };
      if (typeof m.start === 'number' && Number.isFinite(m.start)) o.start = m.start;
      if (typeof m.at === 'number' && Number.isFinite(m.at)) o.at = m.at;
      /* Abbruch mitten im Einzel (DRT-105): der Sieger bekommt die fehlenden Legs. */
      if (m.aufgabe) o.aufgabe = kennungVon(m.aufgabe);
      if (Array.isArray(m.darts)) o.darts = m.darts.filter(istObjekt).slice(0, 3).map((d) => ({ m: nummer(d.m), n: nummer(d.n), v: nummer(d.v) }));
      return o;
    };
    const zeilen = db.prepare('SELECT match_id, result FROM tournament_matches WHERE tournament_id = ?').all(t.id);
    const ergebnisse = {};
    for (const z of zeilen) if (z.result) ergebnisse[z.match_id] = spielstand(JSON.parse(z.result));
    /* Namen: Konten mit Anzeigenamen, Gaeste wie eingetragen -
       nur wer in einer Partie steht (nicht die Bank und Nachgemeldete). */
    const inPartie = new Set();
    for (const m of (plan.matches || []).concat(Object.values(ergebnisse))) for (const p of (m && m.p) || []) inPartie.add(String(p));
    for (const w of (liveEinzel.get(t.id) || new Map()).values()) for (const p of (w.stand && w.stand.p) || []) inPartie.add(String(p));
    /* Bogen-Kennung: Platz in der Bogen-Liste (Wechselspieler stehen
       hinten, also H5-H8), sonst die Position aus dem Spielplan. */
    const bogen = (liste) => (Array.isArray(liste) ? liste : []).map((x) => String(x && typeof x === 'object' ? x.id : x));
    const heimBogen = bogen(lg && lg.heimSpieler), gastBogen = bogen(lg && lg.gastSpieler);
    const kennung = (id) => {
      const s = String(id);
      if (heimBogen.indexOf(s) >= 0) return 'H' + (heimBogen.indexOf(s) + 1);
      if (gastBogen.indexOf(s) >= 0) return 'G' + (gastBogen.indexOf(s) + 1);
      for (const m of plan.matches || []) {
        const i = m && Array.isArray(m.p) ? m.p.map(String).indexOf(s) : -1;
        const pos = i === 0 || i === 1 ? Number(m.posPaar && m.posPaar[i]) : NaN;
        if (Number.isInteger(pos) && pos >= 0 && pos < 8) return (i === 0 ? 'H' : 'G') + (pos + 1);
      }
      return 'Spieler';
    };
    const namenListe = {};
    for (const id of Array.isArray(plan.players) ? plan.players : []) {
      if (!inPartie.has(String(id))) continue;
      if (ohneNamen) namenListe[id] = kennung(id);
      else if (String(id).indexOf('u_') === 0) {
        const n = db.prepare('SELECT display_name FROM users WHERE id = ? AND team_id = ?').get(String(id), t.team_id);
        namenListe[id] = (n && n.display_name) || 'Spieler';
      }
      else namenListe[id] = (plan.gaeste && plan.gaeste[id]) || 'Gast';
    }
    const jetzt = Date.now();
    const live = [];
    const lt = liveEinzel.get(t.id);
    if (lt && t.status === 'offen') {
      for (const [mid, w] of lt) {
        if (ergebnisse[mid] || jetzt - w.at > 15 * 60000) continue;   // fertig oder seit 15 min still
        const stand = spielstand(w.stand);
        if (stand) live.push({ matchId: mid, stand, alter: jetzt - w.at });
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    sendJson(res, 200, {
      turnier: {
        status: t.status, start: plan.start || 501, bestOf: plan.bestOf || 3, liga, namen: namenListe, ohneNamen,
        matches: (plan.matches || []).map((m) => ({ id: m.id, round: m.round, p: m.p, posPaar: m.posPaar || null, scheibe: m.scheibe || null })),
        ergebnisse, live, stand: jetzt
      }
    });
  }

  /* Oeffentlicher Stand fuer die Webseite (ohne Konto): die Ligatabelle,
     wie sie die Mannschaft pflegt, und - falls gerade ein geteiltes
     Ligaspiel laeuft - der Zuschauer-Schluessel dazu. Ein am selben Abend
     beendetes Spiel bleibt sechs Stunden als Endstand stehen. Uebungsspiele
     und alles aelter als zwoelf Stunden zaehlen nicht. */
  function oeffentlicheLiga(req, res) {
    const ip = clientIp(req, config.trustProxy);
    const warte = limit.pruefe('oeffentlich:' + ip, 600, 600e3);
    if (warte) throw new HttpFehler(429, 'Bitte etwas langsamer.');
    limit.zaehle('oeffentlich:' + ip, 600, 600e3);
    /* Die Webseite ist die des Gruendungsteams - Ligaspiele anderer Teams
       tauchen hier nicht auf. */
    const z = db.prepare('SELECT daten, updated_at FROM liga_tabelle WHERE team_id = ?').get(GRUENDUNGSTEAM);
    let live = null;
    const seit = new Date(Date.now() - 12 * 3600e3).toISOString();
    const endeSeit = new Date(Date.now() - 6 * 3600e3).toISOString();
    const offen = db.prepare(
      "SELECT * FROM tournaments WHERE team_id = ? AND ((status = 'offen' AND created_at > ?) OR (status = 'beendet' AND ended_at > ?)) " +
      "ORDER BY CASE status WHEN 'offen' THEN 0 ELSE 1 END, created_at DESC").all(GRUENDUNGSTEAM, seit, endeSeit);
    for (const t of offen) {
      let plan;
      try { plan = JSON.parse(t.plan); } catch (e) { continue; }
      const lg = plan && plan.liga;
      if (!lg || lg.uebung) continue;
      /* Alle Einzel gespielt, nur der Bericht fehlt noch: das Turnier bleibt
         offen, bis er abgeschlossen ist (bis zu 36 Stunden) - laufen tut da
         aber nichts mehr. Sonst stand in jeder App "Ligaspiel läuft". */
      const status = t.status === 'offen' && turnierOffenePartien(t, plan) === 0 ? 'beendet' : t.status;
      live = { zuschauer: zuschauerSchluessel(t), status, nr: lg.nr || null, gegner: lg.gegner || '', heim: !!lg.heim, ort: lg.ort || '', tag: lg.tag || '' };
      break;
    }
    res.setHeader('Cache-Control', 'no-store');
    sendJson(res, 200, { tabelle: z ? JSON.parse(z.daten) : null, stand: z ? z.updated_at : null, live });
  }

  async function turnierBeenden(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const t = verlangeTurnier(turnierId(id), u);
    verlangeTeilnahme(t, u);
    if (t.status === 'offen') {
      db.prepare("UPDATE tournaments SET status = 'beendet', ended_at = ? WHERE id = ?")
        .run(new Date().toISOString(), t.id);
    }
    sendJson(res, 200, { turnier: turnierAntwort(verlangeTurnier(t.id, u), 0, u) });
  }

  /* ---------- Liga-Zusagen ---------- */
  /*
   * Wer ist beim Spieltag dabei? Die Termine selbst kennt nur der Client
   * (LIGA in js/app.js) -- hier steht je Termin-Kennung nur die Liste der
   * Zusagen. Sichtbar fuer alle Angemeldeten, aendern kann jeder nur die
   * eigene Zusage.
   */

  function ligaTerminId(wert) {
    const id = String(wert || '');
    if (!/^[a-z0-9-]{2,40}$/.test(id)) throw new HttpFehler(400, 'Diesen Spieltag gibt es nicht.');
    return id;
  }

  /* Ohne Profilbilder: die hat jedes Geraet schon aus dem Kader. Mit den
     Bildern war die Antwort auf eine Zusage ueber 2 MB gross (alle Termine,
     je Zusage das Foto) - am iPad im Mobilfunk mehrere Sekunden. */
  function ligaAlleZusagen(ich) {
    const zeilen = db.prepare(
      'SELECT z.termin_id, z.status, u.id, u.display_name, u.hue' +
      '  FROM liga_zusagen z JOIN users u ON u.id = z.user_id' +
      ' WHERE z.team_id = ? AND u.team_id = z.team_id AND (u.test = 0 OR ? = 1)' +
      ' ORDER BY z.created_at'
    ).all(teamVon(ich), siehtTest(ich));
    const je = {};
    for (const z of zeilen) {
      if (!je[z.termin_id]) je[z.termin_id] = [];
      je[z.termin_id].push({ id: z.id, name: z.display_name, hue: z.hue, status: z.status || 'dabei' });
    }
    return je;
  }

  /* ---------- Spielbericht: feste Empfaenger ----------
   * Drei Adressen stehen bei jedem Versand fest (Julius, 11.11.): unsere
   * beiden Teamcaptains (laut Ligaleitung TC-1/TC-2; die Adresse kommt vom
   * Konto, das so heisst) und die Ligaleitung. Einmal im Dialog geaendert,
   * gilt die Liste fuer alle Geraete. Die Adresse des gegnerischen TC wird
   * je Team gemerkt - beim Rueckspiel und in der naechsten Saison steht sie
   * schon im Dialog. */
  const LIGALEITUNG_MAIL = 'spielbericht@steeldart-muenchen.de';
  function empfaengerSetzen(team, schluessel, wert, userId) {
    db.prepare(
      'INSERT INTO liga_empfaenger (team_id, schluessel, wert, updated_at, updated_by) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT (team_id, schluessel) DO UPDATE SET wert = excluded.wert, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
    ).run(team, schluessel, wert, new Date().toISOString(), userId);
  }
  /* Die Captains laut Ligaleitung (TC-1/TC-2) mit dem Konto, das so heisst
     (buergerlicher oder Anzeigename, Gross/Klein egal). Nur noch fuer die
     einmalige Uebernahme in die feste Rolle (rollenUebernehmen). Die
     Liga-Daten (js/liga-daten.js) sind bis Phase 3 die des Gruendungsteams. */
  function captainsLautLiga(teamId) {
    if (teamId !== GRUENDUNGSTEAM) return [];
    const lg = config.liga || {};
    const team = lg.liga && lg.liga.team;
    const info = team && lg.teamInfo ? lg.teamInfo[team] : null;
    if (!info) return null;   // Liga-Daten fehlen: spaeter noch einmal versuchen
    const tcs = (info.spieler || [])
      .filter((s) => /^TC/i.test(String(s.info || '')))
      .sort((a, b) => String(a.info).localeCompare(String(b.info)))
      .slice(0, 2);
    const norm = (s) => String(s || '').replace(/^\*/, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const konten = db.prepare("SELECT id, display_name, real_name, email FROM users WHERE status = 'aktiv' AND gast_konto = 0 AND team_id = ?").all(teamId);
    return tcs.map((s) => {
      const n = norm(s.name);
      const k = konten.find((u) => norm(u.real_name) === n) || konten.find((u) => norm(u.display_name) === n) || null;
      return { id: k ? k.id : null, name: String(s.name || '').replace(/^\*/, '').trim(), email: k ? k.email : null };
    });
  }
  /* Unsere Teamcaptains: Konten mit der Rolle captain (DRT-135), die zwei
     ersten nach Name. Sie stehen als feste Empfaenger im Spielbericht. */
  function teamcaptains(teamId) {
    return db.prepare("SELECT display_name, real_name, email FROM users WHERE team_id = ? AND rolle = 'captain' AND status = 'aktiv' AND gast_konto = 0 AND test = 0 ORDER BY COALESCE(real_name, display_name) COLLATE NOCASE LIMIT 2")
      .all(teamId).map((k) => ({ name: k.real_name || k.display_name, email: k.email }));
  }
  /* ---------- Liga-Daten jetzt holen (Julius, 28.11.) ----------
   * Der Server holt die Ergebnisse der Ligaleitung ohnehin stuendlich (eigene
   * Liga und die Ligen 1 bis 5 samt Highlights). Der Knopf an der Tabelle
   * stoesst beide Abgleiche sofort an - nur fuer TCs und den Admin. Es laeuft
   * immer nur ein Abruf; wer innerhalb einer Minute noch einmal drueckt,
   * bekommt das letzte Ergebnis (die Seite der Ligaleitung nicht ueberrennen). */
  let ligaJetztLauf = null, ligaJetztZuletzt = 0, ligaJetztErgebnis = null;
  async function ligaJetztAktualisieren(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (!darfLigaPflege(u)) throw new HttpFehler(403, 'Die Liga-Daten holen nur die Teamcaptains und der Admin.');
    if (typeof config.ligaJetzt !== 'function') throw new HttpFehler(503, 'Der Abgleich mit der Ligaleitung ist auf diesem Server aus.');
    /* Gemerkt wird nur ein Erfolg - nach einem Fehler darf gleich wieder
       gefragt werden (Kritik 28.11.: sonst hiess es "alles aktuell"). */
    if (!ligaJetztLauf && ligaJetztErgebnis && Date.now() - ligaJetztZuletzt < 60e3) {
      return sendJson(res, 200, Object.assign({}, ligaJetztErgebnis, { eben: true }));
    }
    if (!ligaJetztLauf) {
      ligaJetztLauf = Promise.resolve()
        .then(() => config.ligaJetzt())
        .catch((e) => ({ ok: false, fehler: String((e && e.message) || e) }))
        .then((r) => {
          ligaJetztLauf = null;
          if (r && r.ok !== false) { ligaJetztErgebnis = r; ligaJetztZuletzt = Date.now(); }
          return r;
        });
    }
    const r = await ligaJetztLauf;
    if (!r || r.ok === false) throw new HttpFehler(502, 'Die Seite der Ligaleitung ist gerade nicht erreichbar. Die Daten bleiben auf dem alten Stand.');
    sendJson(res, 200, r);
  }

  function empfaengerStand(team) {
    const tc = teamcaptains(team);
    const fest = [tc[0] && tc[0].email ? tc[0].email : '', tc[1] && tc[1].email ? tc[1].email : '', LIGALEITUNG_MAIL];
    const z = db.prepare('SELECT wert FROM liga_empfaenger WHERE team_id = ? AND schluessel = ?').get(team, 'fest');
    if (z) {
      try {
        const liste = JSON.parse(z.wert);
        /* Eine leere gespeicherte Zeile heisst: Voreinstellung behalten. */
        if (Array.isArray(liste)) liste.slice(0, 3).forEach((a, i) => { if (a) fest[i] = String(a); });
      } catch (e) { /* kaputter Eintrag: Voreinstellung */ }
    }
    const gegner = {};
    for (const g of db.prepare("SELECT schluessel, wert FROM liga_empfaenger WHERE team_id = ? AND schluessel LIKE 'gegner:%'").all(team)) {
      gegner[g.schluessel.slice(7)] = g.wert;
    }
    return { fest, tc, ligaleitung: LIGALEITUNG_MAIL, gegner };
  }
  async function ligaEmpfaengerHolen(req, res) {
    const u = verlangeNutzer(req);
    /* Gast-Konten verschicken keine Spielberichte und brauchen die
       Adressen der Captains und Gegner nicht: nur die Namen. */
    if (u.gast_konto) {
      const st = empfaengerStand(teamVon(u));
      return sendJson(res, 200, { fest: ['', '', st.ligaleitung], tc: st.tc.map((t) => ({ name: t.name, email: null })), ligaleitung: st.ligaleitung, gegner: {} });
    }
    sendJson(res, 200, empfaengerStand(teamVon(u)));
  }
  async function ligaEmpfaengerSpeichern(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du die Empfaenger ansehen, aber nicht aendern.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const putz = (a) => String(a || '').trim().toLowerCase();
    const fest = body.fest === undefined ? null : body.fest;
    if (fest !== null && (!Array.isArray(fest) || fest.length > 3 || !fest.every((a) => !putz(a) || istAdresse(putz(a))))) {
      throw new HttpFehler(400, 'Feste Empfaenger: bis zu drei gueltige Mailadressen (leer = Voreinstellung).');
    }
    const gegner = body.gegner === undefined ? null : body.gegner;
    if (gegner !== null && (typeof gegner !== 'object' || Array.isArray(gegner) || Object.keys(gegner).length > 30 ||
        !Object.keys(gegner).every((t) => t.trim().length >= 2 && t.length <= 80 && (!putz(gegner[t]) || istAdresse(putz(gegner[t])))))) {
      throw new HttpFehler(400, 'Gegner-Adressen: je Team eine gueltige Mailadresse (leer loescht sie).');
    }
    transaktion(db, () => {
      if (fest) empfaengerSetzen(teamVon(u), 'fest', JSON.stringify(fest.map(putz)), u.id);
      if (gegner) {
        for (const t of Object.keys(gegner)) {
          const a = putz(gegner[t]);
          if (a) empfaengerSetzen(teamVon(u), 'gegner:' + t.trim(), a, u.id);
          else db.prepare('DELETE FROM liga_empfaenger WHERE team_id = ? AND schluessel = ?').run(teamVon(u), 'gegner:' + t.trim());
        }
      }
    });
    sendJson(res, 200, empfaengerStand(teamVon(u)));
  }

  async function ligaZusagen(req, res) {
    const u = verlangeNutzer(req);
    sendJson(res, 200, { zusagen: ligaAlleZusagen(u) });
  }

  async function ligaZusageSetzen(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const termin = ligaTerminId(id);
    /* Spieltage (st01 ...) sind Sache der Ligaspieler; Gast-Konten sagen
       nur zum Training zu. */
    if (u.gast_konto && /^st\d+$/.test(termin)) {
      throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du Ligaspiele verfolgen, aber nicht mitspielen.');
    }
    const daten = await leseJson(req);
    /* Zwei Formen: das alte { dabei: bool } der Spieltage (false loescht)
       und { status: 'dabei'|'unsicher'|'absage' } des Trainings - dort ist
       auch die Absage eine Antwort, die alle sehen sollen. */
    let status = null;
    if (typeof daten.status === 'string') {
      if (['dabei', 'unsicher', 'absage'].indexOf(daten.status) < 0) {
        throw new HttpFehler(400, 'Unbekannter Zusage-Status.');
      }
      status = daten.status;
    } else if (daten.dabei) {
      status = 'dabei';
    }
    if (status) {
      db.prepare(
        'INSERT INTO liga_zusagen (termin_id, user_id, created_at, status, team_id) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT (termin_id, user_id) DO UPDATE SET status = excluded.status, team_id = excluded.team_id'
      ).run(termin, u.id, new Date().toISOString(), status, teamVon(u));
    } else {
      db.prepare('DELETE FROM liga_zusagen WHERE termin_id = ? AND user_id = ?').run(termin, u.id);
    }
    sendJson(res, 200, { zusagen: ligaAlleZusagen(u) });
  }

  /* ---------- Mails: Spielbericht, Testmail, Erinnerungen ---------- */

  function mailer() {
    const m = config.mailer;
    if (!m || !m.bereit) throw new HttpFehler(503, 'Mailversand ist auf dem Server nicht eingerichtet.');
    return m;
  }

  /* Der unterschriebene Spielbericht als PDF an Ligaleitung und Gegner -
     vom Server, Absender die Liga-Adresse mit dem Namen des Teams, Kopie ins
     eigene Postfach. Die
     Gegner-Adresse tippt der Kapitaen am Spieltag ein; eine Erlaubtliste
     (Audit S3) hat Julius am 08.11. ausdruecklich abgelehnt - der Versand
     muss ohne Freigabe an anderer Stelle gehen. Schutz bleibt: Login,
     Header-Filter, hoechstens fuenf Adressen und 10 Mails je Stunde. */
  async function ligaBerichtMail(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto geht das nicht.');
    const warte = limit.pruefe('bericht-mail:' + u.id, 10, 3600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Mails. Bitte in ' + Math.ceil(warte / 60) + ' Minuten nochmal.');
    const body = await leseJson(req, 6 * 1024 * 1024);
    const an = Array.isArray(body.an) ? body.an.map((a) => String(a || '').trim().toLowerCase()).filter(Boolean) : [];
    if (!an.length || an.length > 5 || !an.every(istAdresse)) throw new HttpFehler(400, 'Bitte 1 bis 5 gültige Mailadressen angeben.');
    const m = mailer();
    const betreff = String(body.betreff || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    if (!betreff) throw new HttpFehler(400, 'Ohne Betreff geht keine Mail raus.');
    const text = String(body.text || '').slice(0, 5000);
    const anhaenge = [];
    if (body.pdf !== undefined && body.pdf !== null && body.pdf !== '') {
      if (typeof body.pdf !== 'string' || body.pdf.length > 4.2e6) throw new HttpFehler(400, 'Das PDF ist zu groß (höchstens 3 MB).');
      const inhalt = Buffer.from(body.pdf, 'base64');
      if (inhalt.length < 8 || inhalt.subarray(0, 5).toString('latin1') !== '%PDF-') throw new HttpFehler(400, 'Der Anhang ist kein PDF.');
      let name = String(body.name || 'Spielbericht.pdf').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);
      if (!/\.pdf$/i.test(name)) name += '.pdf';
      anhaenge.push({ name, typ: 'application/pdf', inhalt });
    }
    limit.zaehle('bericht-mail:' + u.id, 10, 3600e3);
    /* Absender: die feste Adresse des Servers mit dem Namen des Teams
       (Einstellungen > Team, DRT-135). */
    const t = teamZeile(teamVon(u)) || {};
    const vonName = t.mail_name || t.name || null;
    const von = vonName ? vonName + ' <' + adresse(m.absender.liga).adresse + '>' : m.absender.liga;
    await m.sende({
      von: 'liga', vonName, an, cc: [m.absender.liga], betreff, text, anhaenge, kicker: 'Spielbericht',
      fuss: 'Gesendet mit Okki Liga' + (t.name ? ' von ' + t.name : '') + '. Antworten gehen an ' + adresse(m.absender.liga).adresse + '.'
    });
    sendJson(res, 200, { gesendet: true, von });
  }

  /* Eine Testmail an die eigene Adresse: zeigt, ob Brevo, Absender und
     Postfach zusammenpassen. */
  async function mailProbe(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const m = mailer();
    const warte = limit.pruefe('mail-probe:' + u.id, 3, 3600e3);
    if (warte) throw new HttpFehler(429, 'Drei Testmails pro Stunde reichen. Bitte in ' + Math.ceil(warte / 60) + ' Minuten nochmal.');
    limit.zaehle('mail-probe:' + u.id, 3, 3600e3);
    await m.sende({
      von: 'app', an: [u.email], betreff: 'Testmail von Okki Liga', kicker: 'Testmail',
      knopf: { text: 'Okki Liga öffnen', url: config.appUrl || 'https://darts.wirtschaftln.de' },
      text: 'Hallo ' + u.display_name + ',\n\ndiese Mail kommt von Okki Liga (' + (config.appUrl || 'https://darts.wirtschaftln.de') + '). ' +
        'Wenn du sie liest, passt alles: Brevo, Absender und dein Postfach.\n\n' +
        'Spielberichte und Erinnerungen vor dem Spieltag kommen von ' + m.absender.liga + ', alles Allgemeine von ' + m.absender.app + '.\n\nViele Grüße\nOkki Liga'
    });
    sendJson(res, 200, { gesendet: true, von: m.absender.app, an: u.email });
  }

  /* ---------- Mitteilungen: Einstellungen, Push-Abos, Ereignisse ---------- */

  async function mitteilungenStand(req, res) {
    const u = verlangeNutzer(req);
    sendJson(res, 200, {
      themen: THEMEN.map((t) => ({ id: t.id, titel: t.titel, text: t.text, standard: t.standard, fest: !!t.fest })),
      einstellungen: mitteilungen.einstellungen(u.id), kanaele: KANAELE,
      push: mitteilungen.pushBereit, mail: mitteilungen.mailBereit, vapid: mitteilungen.vapid,
      abos: mitteilungen.abos(u.id).map((x) => x.endpoint)
    });
  }

  async function mitteilungenEinstellen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    /* M18: alle Themen in einer Transaktion - sonst blieben bei einem
       unbekannten Kanal in der Mitte die ersten Zeilen gespeichert, und die
       App zeigte nach dem 400er einen anderen Stand als gemeint. */
    try {
      transaktion(db, function () {
        for (const k of Object.keys(body || {})) mitteilungen.setze(u.id, k, String(body[k]));
      });
    } catch (e) {
      if (e instanceof HttpFehler) throw e;
      throw new HttpFehler(400, e.message);
    }
    sendJson(res, 200, { einstellungen: mitteilungen.einstellungen(u.id) });
  }

  /* Push-Dienste der Browser: Apple (Safari, iOS), Google (Chrome, Edge,
     Brave, Samsung), Mozilla (Firefox), Microsoft (Edge-Altbestand). */
  const PUSH_HOSTS = [
    /(^|\.)push\.apple\.com$/,
    /^fcm\.googleapis\.com$/,
    /(^|\.)push\.services\.mozilla\.com$/,
    /(^|\.)notify\.windows\.com$/
  ];
  function pushDienstErlaubt(endpoint) {
    let url;
    try { url = new URL(endpoint); } catch (e) { return false; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    const host = url.hostname.toLowerCase();
    return PUSH_HOSTS.some((m) => m.test(host));
  }

  /* Ein Push-Abo dieses Geraets (PushSubscription.toJSON()). Hoechstens zehn
     je Konto, die aeltesten fliegen raus. */
  async function pushAboAnlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const endpoint = String(body.endpoint || '');
    const keys = body.keys && typeof body.keys === 'object' ? body.keys : {};
    /* S5: der Server ruft den Endpunkt spaeter selbst auf (Web Push). Ohne
       Beschraenkung waere das eine blinde Anfrage an jede Adresse, die ein
       Konto hier eintraegt - auch 127.0.0.1. Also nur https und nur die
       Push-Dienste der Browser, die es gibt.
       M8: p256dh sind 65 Bytes, auth 16 Bytes - base64url ohne Fuellzeichen
       87 bzw. 22 Zeichen. Kuerzere Schluessel scheitern bei jedem Versand
       an der Verschluesselung und blieben sonst ewig liegen. */
    if (!/^https:\/\/[^\s"'<>]{10,1000}$/.test(endpoint) || !pushDienstErlaubt(endpoint) ||
        !/^[A-Za-z0-9_-]{87}$/.test(String(keys.p256dh || '').replace(/=+$/, '')) ||
        !/^[A-Za-z0-9_-]{22}$/.test(String(keys.auth || '').replace(/=+$/, ''))) {
      throw new HttpFehler(400, 'Das Push-Abo ist unbrauchbar.');
    }
    db.prepare(
      'INSERT INTO push_abos (user_id, endpoint, p256dh, auth, geraet, created_at) VALUES (?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, geraet = excluded.geraet'
    ).run(u.id, endpoint, String(keys.p256dh), String(keys.auth), String(body.geraet || '').slice(0, 120) || null, new Date().toISOString());
    db.prepare('DELETE FROM push_abos WHERE user_id = ? AND id NOT IN (SELECT id FROM push_abos WHERE user_id = ? ORDER BY id DESC LIMIT 10)').run(u.id, u.id);
    sendJson(res, 200, { ok: true, abos: mitteilungen.abos(u.id).map((x) => x.endpoint) });
  }

  async function pushAboLoeschen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, MAX_BODY_KLEIN);
    db.prepare('DELETE FROM push_abos WHERE user_id = ? AND endpoint = ?').run(u.id, String(body.endpoint || ''));
    sendJson(res, 200, { ok: true, abos: mitteilungen.abos(u.id).map((x) => x.endpoint) });
  }

  /* Ereignis aus der App (Ergebnis, Anpfiff, Rekord, Bericht offen): der
     Server baut den Text und verteilt; der Schluessel haelt jedes Ereignis
     je Konto auf einmal, auch wenn zwei iPads es melden. */
  /* M3/S6: was die App melden darf, bevor mitteilungen.mjs den Text baut.
     Jedes Konto (auch eine alte Session auf dem Bar-iPad) erreicht damit
     alle - deshalb nur echte Spieltage, nur Links in die App, nur die drei
     Rekordarten, kurze Texte, und je Spieltag hoechstens zwei Ergebnis-
     bzw. Anpfiff-Meldungen am Tag. */
  const EREIGNIS_ARTEN = new Set(['ergebnis', 'live', 'rekord', 'bericht-offen']);
  const REKORD_ARTEN = new Set(['Höchstes Finish', 'Höchste Aufnahme', 'Kürzestes Leg']);
  const EREIGNIS_TEXTE = { gegner: 60, ort: 60, name: 40, wert: 12, einheit: 12, mod: 80, art: 40 };
  function ligaTermine() {
    const lg = config.liga && config.liga.liga;
    return lg && Array.isArray(lg.termine) ? lg.termine : [];
  }
  function pruefeEreignis(art, d) {
    if (!EREIGNIS_ARTEN.has(art)) throw new HttpFehler(400, 'Unbekanntes Ereignis.');
    if (!istObjekt(d)) throw new HttpFehler(400, 'Zum Ereignis fehlen die Daten.');
    for (const [feld, max] of Object.entries(EREIGNIS_TEXTE)) {
      const w = d[feld];
      if (w === undefined || w === null) continue;
      if ((typeof w !== 'string' && typeof w !== 'number') || String(w).length > max) {
        throw new HttpFehler(400, 'Das Feld "' + feld + '" ist zu lang oder unbrauchbar.');
      }
    }
    if (d.hl !== undefined && (!Array.isArray(d.hl) || d.hl.length > 6 || !d.hl.every((x) => typeof x === 'string' && x.length <= 160))) {
      throw new HttpFehler(400, 'Die Highlights sind unbrauchbar.');
    }
    if (d.einzel !== undefined && (!Array.isArray(d.einzel) || d.einzel.length > 16 ||
        !d.einzel.every((e) => istObjekt(e) && String(e.h == null ? '' : e.h).length <= 40 && String(e.g == null ? '' : e.g).length <= 40 && String(e.score == null ? '' : e.score).length <= 12))) {
      throw new HttpFehler(400, 'Die Einzel sind unbrauchbar.');
    }
    /* Spieltag: nur eine Kennung aus dem Spielplan (st01 ...). Fuer
       Ergebnis und Anpfiff Pflicht, beim offenen Bericht nur der Schluessel. */
    let termin = null;
    if (d.termin !== undefined && d.termin !== null && d.termin !== '') {
      if (typeof d.termin !== 'string' || !ligaTermine().some((t) => t && t.id === d.termin)) {
        throw new HttpFehler(400, 'Diesen Spieltag gibt es im Spielplan nicht.');
      }
      termin = d.termin;
    }
    if ((art === 'ergebnis' || art === 'live') && !termin) throw new HttpFehler(400, 'Ohne Spieltag keine Meldung.');
    /* Link nur in die App selbst (Live-Ticker). Alles andere waere ein
       Phishing-Knopf mit Vereinsabsender. */
    if (art === 'live' && d.link !== undefined && d.link !== null && d.link !== '') {
      let ziel = null;
      try { ziel = new URL(String(d.link)); } catch (e) { ziel = null; }
      const app = new URL(config.appUrl || 'https://darts.wirtschaftln.de');
      if (!ziel || ziel.origin !== app.origin || String(d.link).length > 200) {
        throw new HttpFehler(400, 'Der Link muss zu Okki Liga führen.');
      }
    }
    if (art === 'rekord' && !REKORD_ARTEN.has(String(d.art))) throw new HttpFehler(400, 'Unbekannte Rekordart.');
    return termin;
  }

  async function mitteilungEreignis(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto geht das nicht.');
    const warte = limit.pruefe('ereignis:' + u.id, 30, 3600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Mitteilungen. Bitte spaeter nochmal.');
    limit.zaehle('ereignis:' + u.id, 30, 3600e3);
    const body = await leseJson(req, 64 * 1024);
    const art = String(body.art || '');
    const termin = pruefeEreignis(art, body.daten);
    /* Je Spieltag und Tag hoechstens zwei Ergebnis- bzw. Anpfiff-Meldungen,
       egal von welchem Konto: einmal echt, einmal Korrektur. */
    const tagesSchluessel = (art === 'ergebnis' || art === 'live')
      ? 'ereignis:' + teamVon(u) + ':' + art + ':' + termin + ':' + new Date().toISOString().slice(0, 10) : null;
    if (tagesSchluessel && limit.pruefe(tagesSchluessel, 2, TAG)) {
      throw new HttpFehler(429, 'Diese Meldung ist fuer den Spieltag heute schon zweimal rausgegangen.');
    }
    let n;
    try { n = await mitteilungen.ereignis(u, art, body.daten); } catch (e) { throw new HttpFehler(400, e.message); }
    if (tagesSchluessel) limit.zaehle(tagesSchluessel, 2, TAG);
    sendJson(res, 200, { ok: true, n });
  }

  /* ---------- Ligatabelle ---------- */
  /* Ein manuell gepflegter JSON-Blob: der Client baut die Tabelle, der
     Server verwahrt nur den letzten Stand. */

  async function ligaTabelleHolen(req, res) {
    const u = verlangeNutzer(req);
    const z = db.prepare('SELECT daten, updated_at FROM liga_tabelle WHERE team_id = ?').get(teamVon(u));
    sendJson(res, 200, z
      ? { tabelle: JSON.parse(z.daten), stand: z.updated_at }
      : { tabelle: null, stand: null });
  }

  async function ligaTabelleSpeichern(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    /* S1: die Tabelle gehoert zur Liga - Gast-Konten lesen sie nur. */
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du die Ligatabelle ansehen, aber nicht aendern.');
    const body = await leseJson(req);
    /* Der Client rechnet mit { zeilen: [...] } - alles andere wuerde beim
       Rendern jeden Reiter zerschiessen, also gar nicht erst annehmen. */
    if (body.tabelle !== null && body.tabelle !== undefined &&
        (typeof body.tabelle !== 'object' || !Array.isArray(body.tabelle.zeilen))) {
      throw new HttpFehler(400, 'Unbrauchbare Tabellendaten.');
    }
    const daten = JSON.stringify(body.tabelle || null);
    if (daten.length > 20000) throw new HttpFehler(400, 'Die Tabelle ist zu gross.');
    db.prepare(
      'INSERT INTO liga_tabelle (team_id, daten, updated_at, updated_by) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT (team_id) DO UPDATE SET daten = excluded.daten, updated_at = excluded.updated_at, updated_by = excluded.updated_by'
    ).run(teamVon(u), daten, new Date().toISOString(), u.id);
    sendJson(res, 200, { ok: true });
  }

  /* ---------- Vereinskasse ---------- */
  /* Das Kassenbuch wie die Excel-Vorlage der Kassenwartin: jede Buchung mit
     Datum, Beschreibung, Kategorie und Betrag (Cent, positiv = Einnahme),
     dazu Kassenjahr und Anfangsbestand. Alle Angemeldeten sehen das Buch und
     tragen Einzahlungen und Ausgaben direkt ein; eigene Buchungen darf jeder
     wieder loeschen. Der Kassenwart (users.kassenwart) aendert und loescht
     jede Buchung, stellt Kassenjahr und Anfangsbestand ein und bucht
     Beitraege fuer andere. */
  const KASSE_EIN = ['Mitgliedsbeiträge', 'Startgelder Turniere', 'Spenden', 'Sponsoring', 'Sonstige Einnahmen'];
  const KASSE_AUS = ['Turnierkosten', 'Ausrüstung/Dartpfeile', 'Getränke/Verpflegung', 'Raummiete', 'Verbandsgebühren', 'Sonstige Ausgaben'];

  function kasseKonfig(team) {
    const k = {};
    for (const r of db.prepare('SELECT name, wert FROM kasse_konfig WHERE team_id = ?').all(team)) k[r.name] = r.wert;
    return {
      jahr: Number(k.jahr) || new Date().getFullYear(),
      anfangsbestand: Math.trunc(Number(k.anfangsbestand)) || 0,
      beitrag: Math.trunc(Number(k.beitrag)) || 5000,
      paypal: k.paypal || ''
    };
  }
  function verlangeKassenwart(u) {
    if (!u.kassenwart) throw new HttpFehler(403, 'Nur der Kassenwart darf im Kassenbuch schreiben.');
  }

  async function kasseHolen(req, res) {
    const u = verlangeNutzer(req);
    /* S1: das Kassenbuch (Saldo, Buchungen, Beitragsstand aller Mitglieder)
       ist Vereinssache - Gast-Konten zahlen keinen Beitrag und sehen es nicht. */
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto geht das Kassenbuch nichts an.');
    const team = teamVon(u);
    const konfig = kasseKonfig(team);
    /* Buchungen von oder fuer Testkonten sieht (und zaehlt) nur, wer
       Testkonten sehen darf. */
    const st = siehtTest(u);
    const OHNE_TEST = ' k.team_id = ? AND (? = 1 OR (NOT EXISTS (SELECT 1 FROM users tu WHERE tu.id = k.user_id AND tu.test = 1)' +
      ' AND NOT EXISTS (SELECT 1 FROM users tm WHERE tm.id = k.mitglied AND tm.test = 1)))';
    const zeilen = db.prepare(
      'SELECT k.id, k.betrag, k.text, k.datum, k.kategorie, k.mitglied, k.created_at, k.user_id,' +
      '       u.display_name AS von, m.display_name AS mitglied_name' +
      '  FROM kasse k JOIN users u ON u.id = k.user_id' +
      '  LEFT JOIN users m ON m.id = k.mitglied' +
      ' WHERE' + OHNE_TEST +
      ' ORDER BY k.datum, k.id'
    ).all(team, st);
    const summe = db.prepare('SELECT COALESCE(SUM(betrag), 0) s FROM kasse k WHERE' + OHNE_TEST).get(team, st).s;
    /* Gruendungsbeitrag: wer von den aktiven Mitgliedern hat ihn schon
       bezahlt? Summe der Mitgliedsbeitraege je Mitglied. Testkonten
       zaehlen als Mitglieder nicht -- und sehen tut sie ohnehin nur der Tester.
       Gast-Konten zahlen keinen Beitrag und stehen deshalb nicht in der Liste. */
    const bezahlt = new Map();
    for (const r of db.prepare("SELECT mitglied, SUM(betrag) s, MAX(datum) d FROM kasse WHERE team_id = ? AND kategorie = 'Mitgliedsbeiträge' AND mitglied IS NOT NULL GROUP BY mitglied").all(team)) {
      bezahlt.set(r.mitglied, { summe: r.s, datum: r.d });
    }
    const mitglieder = db.prepare(
      "SELECT id, display_name, avatar, hue FROM users WHERE status = 'aktiv' AND test = 0 AND gast_konto = 0 AND team_id = ? ORDER BY display_name COLLATE NOCASE"
    ).all(team).map((m) => ({
      id: m.id, name: m.display_name, avatar: m.avatar, hue: m.hue,
      gezahlt: (bezahlt.get(m.id) || {}).summe || 0,
      am: (bezahlt.get(m.id) || {}).datum || null
    }));
    const kassenwarte = db.prepare("SELECT display_name FROM users WHERE kassenwart = 1 AND status = 'aktiv' AND team_id = ? AND (test = 0 OR ? = 1) ORDER BY display_name COLLATE NOCASE")
      .all(team, st).map((r) => r.display_name);
    sendJson(res, 200, {
      saldo: konfig.anfangsbestand + summe,
      summe,
      konfig,
      kassenwarte,
      darfBuchen: true,
      kassenwart: !!u.kassenwart,
      kategorien: { ein: KASSE_EIN, aus: KASSE_AUS },
      mitglieder,
      eintraege: zeilen.map((z) => ({
        id: z.id, betrag: z.betrag, text: z.text, datum: z.datum, kategorie: z.kategorie,
        mitglied: z.mitglied, mitgliedName: z.mitglied_name || null,
        at: z.created_at, von: z.von, meins: z.user_id === u.id
      }))
    });
  }

  function pruefeDatum(wert) {
    const s = String(wert || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(s + 'T12:00:00Z');
    return Number.isNaN(d.getTime()) ? null : s;
  }

  /* Eine Buchung pruefen -- fuer Anlegen und Aendern dieselben Regeln. */
  function pruefeBuchung(body, u) {
    const betrag = Math.trunc(Number(body.betrag));
    if (!Number.isFinite(betrag) || betrag === 0 || Math.abs(betrag) > 1000000) {
      throw new HttpFehler(400, 'Der Betrag ist unbrauchbar.');
    }
    const text = String(body.text || '').trim().slice(0, 80);
    if (!text) throw new HttpFehler(400, 'Wofuer war das? Bitte eine Beschreibung angeben.');
    const kategorie = String(body.kategorie || '').trim();
    const liste = betrag > 0 ? KASSE_EIN : KASSE_AUS;
    if (!liste.includes(kategorie)) throw new HttpFehler(400, 'Bitte eine Kategorie aus der Liste waehlen.');
    const datum = pruefeDatum(body.datum) || new Date().toISOString().slice(0, 10);
    let mitglied = null;
    if (body.mitglied) {
      const m = db.prepare("SELECT id, gast_konto FROM users WHERE id = ? AND status = 'aktiv' AND team_id = ?").get(String(body.mitglied), teamVon(u));
      if (!m) throw new HttpFehler(400, 'Dieses Mitglied gibt es nicht.');
      if (m.gast_konto && kategorie === 'Mitgliedsbeiträge') throw new HttpFehler(400, 'Gast-Konten zahlen keinen Mitgliedsbeitrag.');
      /* Den Beitrag eines anderen bucht nur der Kassenwart -- den eigenen jeder. */
      if (m.id !== u.id && !u.kassenwart) throw new HttpFehler(403, 'Den Beitrag eines anderen traegt nur der Kassenwart ein.');
      mitglied = m.id;
    }
    return { betrag, text, kategorie, datum, mitglied };
  }

  async function kasseBuchen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto kannst du nichts in die Kasse buchen.');   // S1
    const b = pruefeBuchung(await leseJson(req), u);
    db.prepare('INSERT INTO kasse (user_id, betrag, text, datum, kategorie, mitglied, created_at, team_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(u.id, b.betrag, b.text, b.datum, b.kategorie, b.mitglied, new Date().toISOString(), teamVon(u));
    /* Buchung auf das Konto eines anderen: der erfaehrt es (Thema Kasse). */
    if (b.mitglied && b.mitglied !== u.id) mitteilungen.kasseBuchung(b.mitglied, b, u.display_name).catch(() => {});
    return kasseHolen(req, res);
  }

  /* Aendern darf nur der Kassenwart -- er verwaltet das Buch. */
  async function kasseAendern(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    verlangeKassenwart(u);
    const z = db.prepare('SELECT id FROM kasse WHERE id = ? AND team_id = ?').get(Number(id), teamVon(u));
    if (!z) throw new HttpFehler(404, 'Diese Buchung gibt es nicht.');
    const b = pruefeBuchung(await leseJson(req), u);
    db.prepare('UPDATE kasse SET betrag = ?, text = ?, datum = ?, kategorie = ?, mitglied = ? WHERE id = ?')
      .run(b.betrag, b.text, b.datum, b.kategorie, b.mitglied, Number(id));
    return kasseHolen(req, res);
  }

  /* Loeschen: die eigene Buchung jeder, jede Buchung der Kassenwart. */
  async function kasseLoeschen(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const z = db.prepare('SELECT id, user_id FROM kasse WHERE id = ? AND team_id = ?').get(Number(id), teamVon(u));
    if (!z) throw new HttpFehler(404, 'Diese Buchung gibt es nicht.');
    if (z.user_id !== u.id && !u.kassenwart) throw new HttpFehler(403, 'Fremde Buchungen loescht nur der Kassenwart.');
    db.prepare('DELETE FROM kasse WHERE id = ?').run(Number(id));
    return kasseHolen(req, res);
  }

  /* Kassenjahr und Anfangsbestand -- die gelben Felder der Vorlage. */
  async function kasseEinstellen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    verlangeKassenwart(u);
    const body = await leseJson(req);
    const team = teamVon(u);
    const st = db.prepare('INSERT INTO kasse_konfig (team_id, name, wert) VALUES (?, ?, ?) ON CONFLICT(team_id, name) DO UPDATE SET wert = excluded.wert');
    const setze = { run: (name, wert) => st.run(team, name, wert) };
    if (body.jahr !== undefined) {
      const jahr = Math.trunc(Number(body.jahr));
      if (jahr < 2000 || jahr > 2100) throw new HttpFehler(400, 'Das Kassenjahr ist unbrauchbar.');
      setze.run('jahr', String(jahr));
    }
    if (body.anfangsbestand !== undefined) {
      const ab = Math.trunc(Number(body.anfangsbestand));
      if (!Number.isFinite(ab) || Math.abs(ab) > 100000000) throw new HttpFehler(400, 'Der Anfangsbestand ist unbrauchbar.');
      setze.run('anfangsbestand', String(ab));
    }
    return kasseHolen(req, res);
  }

  /* ---------- Kamera-Relay ----------
     Vermittelt Ereignisse zwischen iPad ("tisch") und iPhone ("linse").
     Wie ueberall gilt: der Server kennt keine Dart-Regeln. Er prueft nur,
     dass hier ein plausibles Ereignis steht, und reicht es weiter. */

  const KAMERA_TYPEN = {
    linse: new Set(['hallo', 'status', 'dart', 'aufnahmeEnde', 'korrektur']),
    tisch: new Set(['spielstand', 'abgelehnt'])
  };

  function pruefeRaumCode(code) {
    if (!/^[A-Z2-9]{6}$/.test(String(code || ''))) {
      throw new HttpFehler(400, 'Der Raumcode besteht aus 6 Zeichen.');
    }
    return code;
  }

  /* Wer Codes durchprobiert, laeuft ins Limit -- der Code ist das Geheimnis
     des Raums, also darf Raten nicht billig sein. Ereignisse brauchen dagegen
     Luft: der Tisch schickt alle 5 s einen Spielstand, dazu jeder Dart --
     ein Spielabend darf daran nie scheitern. */
  const KAMERA_LIMITS = { raum: 60, strom: 120, ereignis: 2400 };
  function kameraLimit(req, was) {
    const ip = clientIp(req, config.trustProxy);
    const s = 'kamera-' + was + ':' + ip;
    const warte = limit.pruefe(s, KAMERA_LIMITS[was], 600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Versuche. Bitte ' + warte + ' s warten.');
    limit.zaehle(s, KAMERA_LIMITS[was], 600e3);
  }

  async function kameraRaum(req, res) {
    pruefeHerkunft(req);
    kameraLimit(req, 'raum');
    const body = await leseJson(req);
    const code = pruefeRaumCode(body.code);
    const token = String(body.token || '');
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
      throw new HttpFehler(400, 'Das Raum-Token ist unbrauchbar.');
    }
    if (!relay.raumAnlegen(code, token)) {
      throw new HttpFehler(409, 'Dieser Code gehoert schon einem anderen Geraet.');
    }
    /* seq: aktueller Stand des Raums, damit der Client sein Wasserzeichen
       nach einem Server-Neustart zuruecksetzen kann. */
    sendJson(res, 200, { ok: true, code, seq: relay.raumSeq(code) });
  }

  /* SSE: ein EventSource kann keine eigenen Header setzen, deshalb hier ohne
     pruefeHerkunft -- der Raumcode in der URL ist die Eintrittskarte. */
  async function kameraStrom(req, res, code, url) {
    kameraLimit(req, 'strom');
    const rolle = url.searchParams.get('rolle');
    if (rolle !== 'tisch' && rolle !== 'linse') {
      throw new HttpFehler(400, 'Die Rolle fehlt (tisch oder linse).');
    }
    if (!relay.anhoeren(code, rolle, req, res, url.searchParams.get('ab'))) {
      throw new HttpFehler(404, 'Diesen Raum gibt es nicht (mehr).');
    }
  }

  async function kameraEreignis(req, res, code) {
    pruefeHerkunft(req);
    kameraLimit(req, 'ereignis');
    if (!relay.raumOffen(code)) throw new HttpFehler(404, 'Diesen Raum gibt es nicht (mehr).');
    const body = await leseJson(req);
    const von = body.von;
    if (von !== 'tisch' && von !== 'linse') throw new HttpFehler(400, 'Der Absender fehlt.');
    const typ = String(body.typ || '');
    if (!KAMERA_TYPEN[von].has(typ)) throw new HttpFehler(400, 'Dieses Ereignis kennt der Raum nicht.');
    const daten = body.daten && typeof body.daten === 'object' ? body.daten : {};
    if (JSON.stringify(daten).length > 4000) throw new HttpFehler(413, 'Das Ereignis ist zu gross.');
    if (typ === 'dart' || typ === 'korrektur') {
      const mult = Number(daten.mult), num = Number(daten.num);
      if (!Number.isInteger(mult) || mult < 1 || mult > 3 ||
          !Number.isInteger(num) || num < 0 || num > 25 || (num > 20 && num !== 25) ||
          (num === 25 && mult > 2)) {   // Triple-Bull gibt es nicht
        throw new HttpFehler(400, 'So einen Dart gibt es nicht.');
      }
    }
    const seq = relay.ereignis(code, von, typ, daten);
    if (!seq) throw new HttpFehler(404, 'Diesen Raum gibt es nicht (mehr).');
    sendJson(res, 200, { ok: true, seq });
  }

  /* ---------- Online-Spiel ---------- */
  /*
   * Ein Schnelles Spiel oder Finisher an zwei Orten. Der Spielstand liegt
   * als Ganzes hier; jede Aenderung ersetzt ihn komplett und zaehlt `seq`
   * hoch. Wer schreibt, nennt die Version, die er kennt -- stimmt sie nicht
   * mehr, war der andere schneller: 409 samt aktuellem Stand, und der Client
   * uebernimmt den statt ihn zu ueberschreiben.
   *
   * Kein Dart-Wissen: `state` ist das JSON, das der Client als S.game
   * fuehrt. Der Server prueft nur Groesse, Mitgliedschaft und Version.
   */
  /* Seit 29.11. geht jede Spielart online (Julius): auch Kaiwen und Hunter. */
  const LIVE_KINDS = new Set(['quick', 'finisher', 'cricket', 'rtw', 'kaiwen', 'hunter']);
  /* Ein Online-Spiel mit Einzeldarts braucht rund 120 Byte je Aufnahme;
     "First to 9" mit vier Spielern kommt weit ueber 128 KB. 256 KB wie
     bisher -- ein Stand, der hier abgewiesen wird, legt das Spiel lahm. */
  const LIVE_MAX_STATE = 256 * 1024;
  const LIVE_FRIST = 24 * 3600e3;
  const TURNIER_FRIST = 48 * 3600e3;

  function verlangeLive(id, u) {
    const g = db.prepare('SELECT * FROM live_games WHERE id = ? AND team_id = ?').get(id, teamVon(u));
    if (!g) throw new HttpFehler(404, 'Dieses Online-Spiel gibt es nicht.');
    return g;
  }

  function verlangeLiveTeilnahme(g, u) {
    const da = db.prepare('SELECT 1 FROM live_game_players WHERE game_id = ? AND user_id = ?').get(g.id, u.id);
    if (!da) throw new HttpFehler(403, 'Du spielst in diesem Spiel nicht mit.');
  }

  function liveState(wert, id, kind) {
    if (!wert || typeof wert !== 'object' || Array.isArray(wert)) throw new HttpFehler(400, 'Der Spielstand fehlt.');
    // Der Stand muss zu diesem Spiel gehoeren -- sonst koennte ein Mitspieler
    // dem anderen ein anderes Spiel (oder eine andere Spielart) unterschieben.
    if (wert.id !== id || wert.kind !== kind) throw new HttpFehler(400, 'Der Spielstand passt nicht zu diesem Spiel.');
    pruefeLiveForm(wert, kind);
    const text = JSON.stringify(wert);
    if (text.length > LIVE_MAX_STATE) throw new HttpFehler(413, 'Der Spielstand ist zu gross.');
    return text;
  }

  /* Ein Spiel schliessen -- mit Versionssprung, damit jedes Geraet das Ende
     beim naechsten Nachfragen auch bekommt. Optional mit Schlussstand.
     Nur ein noch offenes Spiel: gibt die neue Version zurueck, oder 0, wenn
     es schon zu war (dann bleibt alles, wie es ist). Muss in einer
     Transaktion laufen -- bei 0 rollt der Aufrufer den Zaehler zurueck. */
  function liveSchliessen(id, userId, state) {
    const s = zaehler(db, 'live_seq');
    const jetzt = new Date().toISOString();
    const r = state
      ? db.prepare("UPDATE live_games SET state = ?, status = 'zu', seq = ?, updated_by = ?, ended_at = ?, updated_at = ? WHERE id = ? AND status = 'offen'")
        .run(state, s, userId, jetzt, jetzt, id)
      : db.prepare("UPDATE live_games SET status = 'zu', seq = ?, updated_by = ?, ended_at = ?, updated_at = ? WHERE id = ? AND status = 'offen'")
        .run(s, userId, jetzt, jetzt, id);
    return r.changes ? s : 0;
  }

  /* Antwort. Der Stand selbst kommt nur mit, wenn er neuer ist als das, was
     der Client schon kennt -- der Takt fragt alle paar Sekunden, und meistens
     hat sich nichts getan. */
  function liveAntwort(g, seit, u) {
    namenLaden(u);
    const spieler = db.prepare('SELECT user_id FROM live_game_players WHERE game_id = ?').all(g.id)
      .map((r) => r.user_id);
    const neu = g.seq > (Number(seit) || 0);
    const antwort = {
      id: g.id,
      kind: g.kind,
      status: g.status,
      seq: g.seq,
      angelegtVon: g.created_by,
      angelegtVonName: namen.get(g.created_by) || null,
      geaendertVon: g.updated_by,
      geaendertVonName: g.updated_by ? (namen.get(g.updated_by) || null) : null,
      spieler,
      spielerNamen: spieler.map((id) => namen.get(id) || null),
      kurz: g.kurz || null,
      at: g.created_at
    };
    if (neu) antwort.state = JSON.parse(g.state);
    return antwort;
  }

  /* Der Konflikt-Pfad: "der andere war schneller", samt dem Stand, der
     jetzt gilt. Genau diese Form erwartet js/sync.js beim 409. */
  function liveKonflikt(res, g, u) {
    namenLaden(u);
    return sendJson(res, 409, {
      fehler: (namen.get(g.updated_by) || 'Jemand') + ' war schneller.',
      spiel: liveAntwort(g, 0, u)
    });
  }

  /* Rollback-Signal innerhalb einer Transaktion: nichts geaendert. */
  const NICHTS = Symbol('nichts');

  async function liveAnlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const body = await leseJson(req, LIVE_MAX_STATE + 16 * 1024);
    const id = turnierId(body.id);
    if (!LIVE_KINDS.has(body.kind)) throw new HttpFehler(400, 'Diese Spielart geht nicht online.');

    // Schon da? Dann war das ein zweiter Versuch (Neuladen, Warteschlange).
    const da = db.prepare('SELECT * FROM live_games WHERE id = ?').get(id);
    if (da) {
      if (da.team_id !== teamVon(u)) throw new HttpFehler(409, 'Diese Spiel-Kennung ist schon vergeben.');
      verlangeLiveTeilnahme(da, u);
      return sendJson(res, 200, { spiel: liveAntwort(da, 0, u), schonDa: true });
    }
    const state = liveState(body.state, id, body.kind);
    kontingentPruefen(u, 'live');

    const mitspieler = Array.isArray(body.players) ? body.players : [];
    const konten = [];
    for (const p of mitspieler) {
      const treffer = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'aktiv' AND team_id = ?").get(String(p), teamVon(u));
      if (treffer && !konten.includes(treffer.id)) konten.push(treffer.id);
    }
    if (!konten.includes(u.id)) konten.push(u.id);
    if (konten.length < 2) throw new HttpFehler(400, 'Online braucht mindestens einen Mitspieler mit Konto.');

    const jetzt = new Date().toISOString();
    const geschlossen = [];
    transaktion(db, function () {
      // Ein Mensch spielt ein Online-Spiel zur Zeit: was er selbst noch offen
      // hat, ist damit vorbei (liegengeblieben oder "Nochmal spielen").
      for (const alt of db.prepare("SELECT id FROM live_games WHERE created_by = ? AND status = 'offen'").all(u.id)) {
        const s = liveSchliessen(alt.id, u.id, null);
        if (s) geschlossen.push([alt.id, s]);
      }
      const s = zaehler(db, 'live_seq');
      db.prepare(
        'INSERT INTO live_games (id, kind, state, seq, created_by, updated_by, created_at, updated_at, kurz, team_id)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, body.kind, state, s, u.id, u.id, jetzt, jetzt, kurzZeile(body.kurz), teamVon(u));
      const ins = db.prepare('INSERT INTO live_game_players (game_id, user_id) VALUES (?, ?)');
      for (const k of konten) ins.run(id, k);
    });
    kontingentZaehlen(u, 'live');
    for (const [gid, s] of geschlossen) livestrom.melden(gid, s, 'zu');
    sendJson(res, 201, { spiel: liveAntwort(verlangeLive(id, u), 0, u) });
  }

  /* ---------- Reiter "Online" ----------
     Wer gerade die App offen hat (Herzschlag alle 30 s, gilt 2 Minuten, nur
     im Speicher - nach einem Neustart fuellt sich die Liste wieder), alle
     laufenden Online-Spiele mit ihrer Kurzzeile, eigene Runden, die auf
     Mitspieler warten, und die Anfragen dazu. */
  const ONLINE_MS = Number(process.env.DARTS_ONLINE_MS) || 120e3;
  const anwesend = new Map();   // user_id -> { zuletzt, wo, art }
  /* Ein Online-Spiel gibt es nur, solange mindestens ein Mitspieler online
     ist und es niemand beendet (Julius 15.12.2026). "Online" heisst: sein
     Herzschlag ist frisch, oder das Spiel wurde eben erst geschrieben.
     Sind alle weg, verschwindet es sofort aus "Läuft gerade"; nach
     LIVE_LEER_MS ohne jemanden schliesst es der Server endgueltig
     (livePruefeLeer). Die Frist ist mit Absicht lang: ein geschlossenes,
     nicht entschiedenes Spiel verwirft die App beim naechsten Abgleich
     ("abgebrochen") - eine Essenspause mit dunklen iPads oder ein WLAN-
     Ausfall in der Kneipe darf das laufende Spiel nicht kosten. Wer in der
     Zeit zurueckkommt, spielt weiter, und es steht wieder in der Liste.
     Nach einem Neustart des Servers beginnt die Frist neu. */
  const LIVE_LEER_MS = Number(process.env.DARTS_LIVE_LEER_MS) || 3 * 3600e3;
  const leerSeit = new Map();   // game_id -> seit wann niemand mehr da ist
  function liveJemandDa(spieler, updatedAt, jetzt) {
    if (jetzt - Date.parse(updatedAt) <= ONLINE_MS) return true;
    return spieler.some((id) => { const a = anwesend.get(id); return !!a && jetzt - a.zuletzt <= ONLINE_MS; });
  }
  function livePruefeLeer() {
    const jetzt = Date.now();
    const mitSpielern = db.prepare('SELECT user_id FROM live_game_players WHERE game_id = ?');
    const offen = db.prepare("SELECT id, created_by, updated_at FROM live_games WHERE status = 'offen'").all();
    const offenIds = new Set(offen.map((g) => g.id));
    for (const id of leerSeit.keys()) if (!offenIds.has(id)) leerSeit.delete(id);
    const zu = [];
    for (const g of offen) {
      if (liveJemandDa(mitSpielern.all(g.id).map((r) => r.user_id), g.updated_at, jetzt)) { leerSeit.delete(g.id); continue; }
      if (!leerSeit.has(g.id)) leerSeit.set(g.id, jetzt);
      else if (jetzt - leerSeit.get(g.id) >= LIVE_LEER_MS) zu.push(g);
    }
    if (!zu.length) return;
    const geschlossen = [];
    transaktion(db, function () {
      for (const g of zu) {
        const s = liveSchliessen(g.id, g.created_by, null);
        if (s) geschlossen.push([g.id, s]);
        leerSeit.delete(g.id);
      }
    });
    for (const [gid, s] of geschlossen) livestrom.melden(gid, s, 'zu');
  }
  const leerTakt = setInterval(function () {
    try { livePruefeLeer(); } catch (e) { console.error('Leere Online-Spiele pruefen fehlgeschlagen:', e); }
  }, Math.min(60e3, Math.max(500, Math.round(LIVE_LEER_MS / 3))));
  leerTakt.unref();
  function kurzZeile(x) {
    if (typeof x !== 'string') return null;
    const n = Array.from(x.normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 120).join('');
    return n || null;
  }
  const WO = new Set(['setup', 'online', 'liga', 'stats', 'players', 'einst', 'spiel', 'turnier', 'ligaspiel']);
  /* Bremse: der Herzschlag kommt hoechstens alle 6 s, Runden und Anfragen
     sind selten - wer viel mehr schickt, wartet (429). */
  function onlineBremse(u, art, max, fenster) {
    const warte = limit.pruefe('online-' + art + ':' + u.id, max, fenster);
    if (warte) throw new HttpFehler(429, 'Zu viele Anfragen. Bitte kurz warten.');
    limit.zaehle('online-' + art + ':' + u.id, max, fenster);
  }
  function onlineStand(u) {
    const jetzt = Date.now();
    for (const [id, a] of anwesend) if (jetzt - a.zuletzt > ONLINE_MS) anwesend.delete(id);
    namenLaden(u);
    const leute = [...anwesend.entries()]
      .filter(([id]) => namen.has(id))
      .map(([id, a]) => ({ id, name: namen.get(id), wo: a.wo, art: a.art }))
      .sort((a, b) => (a.id === u.id) - (b.id === u.id) || String(a.name).localeCompare(String(b.name), 'de'));
    /* Ohne den Spielstand selbst (bis 256 KB je Spiel) - nur Kopf und Kurzzeile. */
    const mitSpielern = db.prepare('SELECT user_id FROM live_game_players WHERE game_id = ?');
    const spiele = db.prepare("SELECT id, kind, status, seq, created_by, created_at, updated_at, kurz FROM live_games WHERE status = 'offen' AND team_id = ? ORDER BY updated_at DESC LIMIT 20").all(teamVon(u))
      .map((g) => {
        const spieler = mitSpielern.all(g.id).map((r) => r.user_id);
        return { da: liveJemandDa(spieler, g.updated_at, jetzt), id: g.id, kind: g.kind, status: g.status, seq: g.seq, angelegtVon: g.created_by, angelegtVonName: namen.get(g.created_by) || null,
          spieler, spielerNamen: spieler.map((id) => namen.get(id) || null), kurz: g.kurz || null, at: g.created_at };
      })
      /* Nur Spiele, bei denen noch jemand online ist (siehe liveJemandDa). */
      .filter((g) => g.da && (g.spieler.every((id) => namen.has(id)) || g.spieler.includes(u.id)))
      .map(({ da, ...g }) => g);
    /* Eine Runde wartet nur, solange der Ersteller da ist (App offen) -
       oder sie ist noch keine 10 Minuten alt. */
    const lobbys = db.prepare("SELECT l.* FROM online_lobbys l JOIN users us ON us.id = l.created_by WHERE l.status = 'wartet' AND us.status = 'aktiv' AND l.team_id = ? AND l.created_at > ? ORDER BY l.created_at DESC LIMIT 20")
      .all(teamVon(u), new Date(jetzt - 6 * 3600e3).toISOString())
      .filter((l) => namen.has(l.created_by) && (anwesend.has(l.created_by) || jetzt - Date.parse(l.created_at) < 600e3))
      .map((l) => {
        const anfragen = db.prepare('SELECT user_id, status FROM online_anfragen WHERE ziel = ? ORDER BY created_at').all(l.id)
          .filter((a) => namen.has(a.user_id));
        const eigen = l.created_by === u.id;
        return {
          id: l.id, kind: l.kind, einst: l.einst, von: l.created_by, vonName: namen.get(l.created_by), at: l.created_at,
          mit: anfragen.filter((a) => a.status === 'ja').map((a) => ({ id: a.user_id, name: namen.get(a.user_id) })),
          /* Wer anfragt, sieht nur seine eigene Anfrage; der Ersteller alle. */
          anfragen: eigen ? anfragen.filter((a) => a.status === 'offen').map((a) => ({ id: a.user_id, name: namen.get(a.user_id) })) : [],
          meine: (anfragen.find((a) => a.user_id === u.id) || {}).status || null
        };
      });
    /* Eigene Runden, die gerade gestartet wurden: wer zugelassen war, soll
       gleich zum Spiel kommen. */
    const gestartet = db.prepare(
      "SELECT l.id, l.kind, l.live_id, l.created_by FROM online_lobbys l JOIN online_anfragen a ON a.ziel = l.id" +
        " WHERE l.status = 'gestartet' AND a.user_id = ? AND a.status = 'ja' AND l.updated_at > ?"
    ).all(u.id, new Date(jetzt - 600e3).toISOString()).map((l) => ({ id: l.id, kind: l.kind, live: l.live_id, vonName: namen.get(l.created_by) || null }));
    return { leute, spiele, lobbys, gestartet };
  }
  /* Herzschlag und Stand in einem: die App ruft das alle paar Sekunden im
     Reiter Online, sonst alle 30 s. */
  async function onlineHerz(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    onlineBremse(u, 'herz', 30, 60e3);
    const body = (await leseJson(req, MAX_BODY_KLEIN)) || {};
    anwesend.set(u.id, { zuletzt: Date.now(), wo: WO.has(body.wo) ? body.wo : 'setup', art: LIVE_KINDS.has(body.art) || body.art === 'hunter' || body.art === 'kaiwen' || body.art === '501' ? body.art : null });
    sendJson(res, 200, body.nurHerz ? { ok: true } : onlineStand(u));
  }
  async function onlineLobbyAnlegen(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (u.gast_konto) throw new HttpFehler(403, 'Mit einem Gast-Konto lässt sich keine Runde aufmachen.');
    onlineBremse(u, 'runde', 20, 3600e3);
    const body = (await leseJson(req, MAX_BODY_KLEIN)) || {};
    const id = turnierId(body.id);
    /* Online gehen die freien Spielarten und das X01 Turnier (geteilt). */
    if (!LIVE_KINDS.has(body.kind) && body.kind !== '501') throw new HttpFehler(400, 'Diese Spielart geht nicht online.');
    const jetzt = new Date().toISOString();
    transaktion(db, function () {
      /* Eine wartende Runde je Mensch: die alte ist damit zu. */
      db.prepare("UPDATE online_lobbys SET status = 'zu', updated_at = ? WHERE created_by = ? AND status = 'wartet' AND id != ?").run(jetzt, u.id, id);
      db.prepare('INSERT OR IGNORE INTO online_lobbys (id, kind, einst, created_by, status, created_at, updated_at, team_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, body.kind, kurzZeile(body.einst), u.id, 'wartet', jetzt, jetzt, teamVon(u));
    });
    sendJson(res, 201, onlineStand(u));
  }
  function verlangeLobby(id, u) {
    const l = db.prepare('SELECT * FROM online_lobbys WHERE id = ? AND team_id = ?').get(turnierId(id), teamVon(u));
    if (!l) throw new HttpFehler(404, 'Diese Runde gibt es nicht mehr.');
    return l;
  }
  /* Mitspielen anfragen (oder die eigene Anfrage zuruecknehmen). */
  async function onlineAnfrage(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const l = verlangeLobby(id, u);
    if (l.status !== 'wartet') throw new HttpFehler(409, 'Diese Runde wartet nicht mehr auf Mitspieler.');
    if (l.created_by === u.id) throw new HttpFehler(400, 'Das ist deine eigene Runde.');
    onlineBremse(u, 'anfrage', 60, 3600e3);
    const body = (await leseJson(req, MAX_BODY_KLEIN)) || {};
    const jetzt = new Date().toISOString();
    /* Zuruecknehmen geht, solange nicht abgelehnt - sonst liesse sich eine
       Ablehnung mit Zuruecknehmen und neu Anfragen umgehen. */
    if (body.zurueck === true) db.prepare("DELETE FROM online_anfragen WHERE ziel = ? AND user_id = ? AND status != 'nein'").run(l.id, u.id);
    else db.prepare("INSERT INTO online_anfragen (ziel, user_id, status, created_at, updated_at) VALUES (?, ?, 'offen', ?, ?) ON CONFLICT(ziel, user_id) DO UPDATE SET status = CASE WHEN status = 'nein' THEN 'nein' ELSE status END, updated_at = excluded.updated_at")
      .run(l.id, u.id, jetzt, jetzt);
    sendJson(res, 200, onlineStand(u));
  }
  /* Der Ersteller laesst zu ({ user, ja: true }), lehnt ab, startet
     ({ start: liveId }) oder schliesst ({ zu: true }). */
  async function onlineLobbyAendern(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const l = verlangeLobby(id, u);
    if (l.created_by !== u.id) throw new HttpFehler(403, 'Nur wer die Runde aufgemacht hat, entscheidet.');
    const body = (await leseJson(req, MAX_BODY_KLEIN)) || {};
    const jetzt = new Date().toISOString();
    if (body.zu === true) {
      db.prepare("UPDATE online_lobbys SET status = 'zu', updated_at = ? WHERE id = ?").run(jetzt, l.id);
    } else if (typeof body.start === 'string') {
      if (l.status !== 'wartet') throw new HttpFehler(409, 'Diese Runde laeuft schon oder ist zu.');
      /* Das Spiel dazu: beim Turnier das geteilte Turnier, sonst das Online-Spiel. */
      const live = l.kind === '501'
        ? db.prepare("SELECT id FROM tournaments WHERE id = ? AND created_by = ? AND status = 'offen'").get(turnierId(body.start), u.id)
        : db.prepare("SELECT id FROM live_games WHERE id = ? AND created_by = ? AND kind = ? AND status = 'offen'").get(turnierId(body.start), u.id, l.kind);
      if (!live) throw new HttpFehler(400, 'Das Online-Spiel zu dieser Runde fehlt.');
      db.prepare("UPDATE online_lobbys SET status = 'gestartet', live_id = ?, updated_at = ? WHERE id = ?").run(live.id, jetzt, l.id);
    } else {
      if (l.status !== 'wartet') throw new HttpFehler(409, 'Diese Runde wartet nicht mehr auf Mitspieler.');
      const wer = String(body.user || '');
      const r = db.prepare("UPDATE online_anfragen SET status = ?, updated_at = ? WHERE ziel = ? AND user_id = ?").run(body.ja === true ? 'ja' : 'nein', jetzt, l.id, wer);
      if (!r.changes) throw new HttpFehler(404, 'Diese Anfrage gibt es nicht.');
      db.prepare('UPDATE online_lobbys SET updated_at = ? WHERE id = ?').run(jetzt, l.id);
    }
    sendJson(res, 200, onlineStand(u));
  }

  /* Alle offenen Online-Spiele, an denen ich beteiligt bin. */
  function liveListe(req, res) {
    const u = verlangeNutzer(req);
    const zeilen = db
      .prepare(
        "SELECT g.* FROM live_games g JOIN live_game_players p ON p.game_id = g.id" +
          " WHERE p.user_id = ? AND g.team_id = ? AND g.status = 'offen' ORDER BY g.created_at DESC LIMIT 10"
      )
      .all(u.id, teamVon(u));
    // Ohne Stand: die Liste wird im Setup alle paar Sekunden geholt, der
    // Stand kommt erst beim Mitspielen (GET /api/live/:id).
    sendJson(res, 200, { spiele: zeilen.map((g) => liveAntwort(g, g.seq, u)) });
  }

  function liveHolen(req, res, id, url) {
    const u = verlangeNutzer(req);
    const g = verlangeLive(turnierId(id), u);
    verlangeLiveTeilnahme(g, u);
    sendJson(res, 200, { spiel: liveAntwort(g, url.searchParams.get('since'), u) });
  }

  /*
   * Live-Strom (Server-Sent Events): "es gibt Version N". Anmeldung und
   * Teilnahme wie beim GET oben. Ein EventSource schickt das Session-Cookie
   * mit, kann aber keine eigenen Header setzen -- deshalb wie jeder GET
   * ohne pruefeHerkunft. Vertrag: siehe lib/livestrom.mjs.
   */
  function liveStrom(req, res, id) {
    const u = verlangeNutzer(req);
    const g = verlangeLive(turnierId(id), u);
    verlangeLiveTeilnahme(g, u);
    const schluessel = 'live-strom:' + u.id;
    // Grosszuegig: EventSource verbindet sich nach jedem Funkloch neu, und
    // ein 429 hier beendet den Strom fuer immer (dann bleibt nur Polling).
    const warte = limit.pruefe(schluessel, 300, 600e3);
    if (warte) throw new HttpFehler(429, 'Zu viele Verbindungen. Bitte ' + warte + ' s warten.');
    limit.zaehle(schluessel, 300, 600e3);
    livestrom.anhoeren(g.id, req, res, g.seq, g.status);
  }

  /* Neuer Stand. Nur gegen die bekannte Version -- sonst 409 mit dem Stand,
     der inzwischen gilt.

     Wichtig: waehrend der Koerper ankommt (await), kann ein zweiter PUT
     komplett durchlaufen. Deshalb entscheidet nicht ein vorher gelesener
     Stand, sondern das UPDATE selbst: es greift nur, wenn `seq` in der
     Datenbank noch die Version ist, gegen die geschrieben wurde. */
  async function liveSchreiben(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const g = verlangeLive(turnierId(id), u);
    verlangeLiveTeilnahme(g, u);
    if (g.status !== 'offen') throw new HttpFehler(409, 'Dieses Spiel ist beendet.');
    const body = await leseJson(req, LIVE_MAX_STATE + 16 * 1024);
    const state = liveState(body.state, g.id, g.kind);
    const basis = Number(body.seq);
    if (!Number.isFinite(basis)) throw new HttpFehler(400, 'Die Version fehlt.');
    kontingentPruefen(u, 'live');

    let neu = 0;
    try {
      neu = transaktion(db, function () {
        const s = zaehler(db, 'live_seq');
        const r = db.prepare(
          "UPDATE live_games SET state = ?, seq = ?, updated_by = ?, updated_at = ?, kurz = COALESCE(?, kurz) WHERE id = ? AND seq = ? AND status = 'offen'"
        ).run(state, s, u.id, new Date().toISOString(), kurzZeile(body.kurz), g.id, basis);
        if (!r.changes) throw NICHTS;   // Zaehler zurueckrollen
        return s;
      });
    } catch (e) {
      if (e !== NICHTS) throw e;
    }

    const frisch = verlangeLive(g.id, u);
    if (!neu) {
      if (frisch.status !== 'offen') throw new HttpFehler(409, 'Dieses Spiel ist beendet.');
      return liveKonflikt(res, frisch, u);
    }
    kontingentZaehlen(u, 'live');
    livestrom.melden(g.id, neu, 'offen');
    sendJson(res, 200, { spiel: liveAntwort(frisch, 0, u) });
  }

  /* Zu -- gespeichert oder abgebrochen. Der letzte Stand bleibt abrufbar,
     damit das andere Geraet das Ende noch mitbekommt. War das Spiel schon
     zu (der andere war schneller), bleibt dessen Schlussstand stehen, und
     die Antwort zeigt ihn -- ein zweites "Ende" ist kein Fehler. */
  async function liveEnde(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    const g = verlangeLive(turnierId(id), u);
    verlangeLiveTeilnahme(g, u);
    // Der Schlussstand darf mitkommen -- in einem Rutsch, damit "Speichern"
    // nicht mit dem letzten PUT um die Wette laeuft.
    const body = req.headers['content-length'] && req.headers['content-length'] !== '0'
      ? await leseJson(req, LIVE_MAX_STATE + 16 * 1024) : {};
    const state = body && body.state ? liveState(body.state, g.id, g.kind) : null;
    /* Schickt der Client die Version mit, gegen die sein Schlussstand
       gerechnet ist, gilt dieselbe Regel wie beim PUT: hat der andere
       inzwischen etwas eingetragen (z. B. den Checkout zurueckgenommen),
       wird nicht ueberschrieben, sondern 409 mit dem geltenden Stand.
       Ohne `seq` (aeltere App-Staende) wie bisher. */
    const basis = body && body.seq !== undefined && body.seq !== null ? Number(body.seq) : null;
    if (basis !== null && !Number.isFinite(basis)) throw new HttpFehler(400, 'Die Version fehlt.');
    let neu = 0;
    let konflikt = false;
    try {
      neu = transaktion(db, function () {
        /* Auch ohne eigenen Schlussstand: wer nur `seq` schickt, will mit dem
           Stand schliessen, den er kennt - ist der Server weiter, 409. */
        if (basis !== null) {
          const jetzt = db.prepare('SELECT seq, status FROM live_games WHERE id = ?').get(g.id);
          if (jetzt.status === 'offen' && jetzt.seq !== basis) { konflikt = true; throw NICHTS; }
        }
        const s = liveSchliessen(g.id, u.id, state);
        if (!s) throw NICHTS;
        return s;
      });
    } catch (e) {
      if (e !== NICHTS) throw e;
    }
    if (konflikt) return liveKonflikt(res, verlangeLive(g.id, u), u);
    if (neu) livestrom.melden(g.id, neu, 'zu');
    sendJson(res, 200, { spiel: liveAntwort(verlangeLive(g.id, u), 0, u) });
  }

  /* Wie viele Partien des Plans noch kein Ergebnis haben. */
  function turnierOffenePartien(t, plan) {
    const fertig = new Set(db.prepare('SELECT match_id FROM tournament_matches WHERE tournament_id = ? AND result IS NOT NULL')
      .all(t.id).map((r) => r.match_id));
    return ((plan && plan.matches) || []).filter((m) => m && !fertig.has(m.id)).length;
  }

  /* Vergessene Online-Spiele schliessen sich nach einem Tag von selbst. */
  function liveAufraeumen() {
    const grenze = new Date(Date.now() - LIVE_FRIST).toISOString();
    const geschlossen = [];
    transaktion(db, function () {
      /* Geteilte Turniere, an denen seit zwei Tagen niemand mehr etwas
         getan hat, sind vergessen: das Schliessen beim letzten Geraet ging
         verloren (kein Netz) oder das Geraet ist weg. Die App gibt einem
         Ligaspiel selbst 36 Stunden fuer den Bericht. Offen blieben sie
         sonst fuer immer in der Liste - "Ligaspiel läuft" (07.12.). */
      const turnierGrenze = new Date(Date.now() - TURNIER_FRIST).toISOString();
      db.prepare(
        "UPDATE tournaments SET status = 'beendet', ended_at = ? WHERE status = 'offen' AND created_at < ?" +
          ' AND NOT EXISTS (SELECT 1 FROM tournament_matches m WHERE m.tournament_id = tournaments.id AND m.updated_at >= ?)'
      ).run(new Date().toISOString(), turnierGrenze, turnierGrenze);
      for (const g of db.prepare("SELECT id, created_by FROM live_games WHERE status = 'offen' AND updated_at < ?").all(grenze)) {
        const s = liveSchliessen(g.id, g.created_by, null);
        if (s) geschlossen.push([g.id, s]);
      }
      // Geschlossene Spiele braucht nach einer Woche niemand mehr: der
      // Archiv-Eintrag liegt laengst unter /api/games.
      const weg = new Date(Date.now() - 7 * LIVE_FRIST).toISOString();
      db.prepare("DELETE FROM live_games WHERE status = 'zu' AND updated_at < ?").run(weg);
      // Einladungs-Links, die seit einem Monat abgelaufen sind, braucht niemand mehr.
      db.prepare('DELETE FROM einladungen WHERE expires_at < ?').run(new Date(Date.now() - 30 * 86400e3).toISOString());
      // Runden des Reiters Online und ihre Anfragen nach einem Tag weg.
      const rundeWeg = new Date(Date.now() - 86400e3).toISOString();
      db.prepare('DELETE FROM online_anfragen WHERE ziel IN (SELECT id FROM online_lobbys WHERE created_at < ?)').run(rundeWeg);
      db.prepare('DELETE FROM online_lobbys WHERE created_at < ?').run(rundeWeg);
      // Liga-Tage (Namen der Gegner, Unterschriften) nach drei Tagen weg.
      db.prepare('DELETE FROM liga_tage WHERE updated_at < ?').run(new Date(Date.now() - LIGA_TAG_FRIST).toISOString());
    });
    for (const [gid, s] of geschlossen) livestrom.melden(gid, s, 'zu');
  }

  /* Liga-Webseite (Vorschau, liga.html): alle Ligen der Ligaleitung, nur
     fuer Angemeldete. Die Daten haelt server/lib/liga-gesamt.mjs. */
  function ligaGesamt(req, res) {
    verlangeNutzer(req);
    const daten = config.ligaGesamt ? config.ligaGesamt() : null;
    if (!daten) throw new HttpFehler(404, 'Noch keine Liga-Daten.');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    sendJson(res, 200, daten);
  }

  /* ---------- Team-Einstellungen und Rollen (DRT-135) ----------
   * Name, Kurzname, Logo, Farbe, Lokal, Training, SDM-Name und Absender der
   * Spielberichte stehen je Team in `teams` (Migration 026). Ansehen darf
   * jedes Mitglied, aendern nur ein Admin des Teams. */
  const LOGO_MAX = 300000;
  function teamVoll(id, u) {
    const t = teamZeile(id);
    if (!t) throw new HttpFehler(404, 'Dieses Team gibt es nicht.');
    return Object.assign(teamAus(id), {
      logoBild: t.logo || null, adresse: t.adresse || null, mailName: t.mail_name || t.name,
      /* Was wirklich gespeichert ist (leer = Voreinstellung), fuer das Formular. */
      roh: { kurzname: t.kurzname || '', sdmName: t.sdm_name || '', mailName: t.mail_name || '' },
      darfAendern: istTeamAdmin(u)
    });
  }
  async function teamHolen(req, res) {
    const u = verlangeNutzer(req);
    sendJson(res, 200, { team: teamVoll(teamVon(u), u) });
  }
  async function teamAendern(req, res) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (!istTeamAdmin(u)) throw new HttpFehler(403, 'Das Team stellt nur ein Admin des Teams ein.');
    const body = await leseJson(req, 512 * 1024);
    const t = teamZeile(teamVon(u));
    const text = (wert, min, max, feld, leerErlaubt) => {
      if (wert === undefined) return undefined;
      const v = String(wert == null ? '' : wert).replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!v && leerErlaubt) return null;
      if (v.length < min || v.length > max) throw new HttpFehler(400, feld + ': ' + min + ' bis ' + max + ' Zeichen.');
      return v;
    };
    const neu = {
      name: text(body.name, 2, 40, 'Teamname', false),
      kurzname: text(body.kurzname, 2, 16, 'Kurzname', true),
      sdm_name: text(body.sdmName, 2, 60, 'Name bei der Ligaleitung', true),
      lokal: text(body.lokal, 2, 60, 'Spiellokal', true),
      adresse: text(body.adresse, 5, 120, 'Adresse', true),
      training: text(body.training, 2, 30, 'Name des Trainings', true),
      mail_name: text(body.mailName, 2, 40, 'Absendername', true)
    };
    if (body.farbe !== undefined) {
      const f = body.farbe == null || body.farbe === '' ? null : String(body.farbe).toLowerCase();
      if (f !== null && !/^#[0-9a-f]{6}$/.test(f)) throw new HttpFehler(400, 'Farbe bitte als #rrggbb.');
      neu.farbe = f;
    }
    if (body.logo !== undefined) {
      if (body.logo == null || body.logo === '') neu.logo = null;
      else {
        const l = String(body.logo);
        if (l.length > LOGO_MAX) throw new HttpFehler(400, 'Das Logo ist zu groß (höchstens etwa 200 KB).');
        if (!AVATAR_MUSTER.test(l)) throw new HttpFehler(400, 'Das Logo hat ein unerwartetes Format (PNG, JPEG oder WebP).');
        neu.logo = l;
      }
    }
    const felder = Object.keys(neu).filter((k) => neu[k] !== undefined);
    if (!felder.length) throw new HttpFehler(400, 'Nichts zu ändern.');
    db.prepare('UPDATE teams SET ' + felder.map((k) => k + ' = ?').join(', ') + ', updated_at = ? WHERE id = ?')
      .run(...felder.map((k) => neu[k]), new Date().toISOString(), t.id);
    sendJson(res, 200, { team: teamVoll(t.id, u) });
  }

  /* Alle Konten des Teams mit Rolle - fuer Einstellungen > Team > Rollen.
     Mitglieder sehen die Liste, nur Admins aendern sie. Ohne E-Mails. */
  function mitgliederListe(teamId, u) {
    /* Gast-Konten sehen wie im Kader keine buergerlichen Namen. */
    const voll = !u.gast_konto;
    return db.prepare("SELECT id, display_name, real_name, avatar, hue, rolle, admin, kassenwart, gast_konto, test FROM users WHERE status = 'aktiv' AND team_id = ? AND (test = 0 OR ? = 1) ORDER BY display_name COLLATE NOCASE")
      .all(teamId, siehtTest(u)).map((k) => ({ id: k.id, name: k.display_name, voll: voll ? k.real_name || null : null, avatar: k.avatar, hue: k.hue,
        rolle: rolleVon(k), kassenwart: !!k.kassenwart, betreiber: !!k.admin, test: !!k.test }));
  }
  async function teamMitglieder(req, res) {
    const u = verlangeNutzer(req);
    sendJson(res, 200, { mitglieder: mitgliederListe(teamVon(u), u), darfAendern: istTeamAdmin(u) });
  }
  async function teamRolleSetzen(req, res, id) {
    pruefeHerkunft(req);
    const u = verlangeNutzer(req);
    if (!istTeamAdmin(u)) throw new HttpFehler(403, 'Rollen vergibt nur ein Admin des Teams.');
    const k = db.prepare("SELECT id, rolle, admin, gast_konto, kassenwart FROM users WHERE id = ? AND team_id = ? AND status = 'aktiv'").get(String(id), teamVon(u));
    if (!k) throw new HttpFehler(404, 'Dieses Konto gibt es im Team nicht.');
    const body = await leseJson(req, MAX_BODY_KLEIN);
    const rolle = body.rolle === undefined ? null : String(body.rolle);
    if (rolle !== null && ['admin', 'captain', 'mitglied', 'gast'].indexOf(rolle) < 0) throw new HttpFehler(400, 'Unbekannte Rolle.');
    if (k.admin && rolle !== null && rolle !== 'admin') throw new HttpFehler(400, 'Der Betreiber der App bleibt Admin seines Teams.');
    const kasse = body.kassenwart === undefined ? null : !!body.kassenwart;
    transaktion(db, () => {
      if (rolle !== null) {
        db.prepare('UPDATE users SET rolle = ?, gast_konto = ? WHERE id = ?')
          .run(rolle === 'gast' ? 'mitglied' : rolle, rolle === 'gast' ? 1 : 0, k.id);
        if (rolle === 'gast') db.prepare('UPDATE users SET kassenwart = 0 WHERE id = ?').run(k.id);
      }
      if (kasse !== null) {
        const gast = rolle === null ? !!k.gast_konto : rolle === 'gast';
        if (kasse && gast) throw new HttpFehler(400, 'Ein Gast führt keine Kasse.');
        db.prepare('UPDATE users SET kassenwart = ? WHERE id = ?').run(kasse ? 1 : 0, k.id);
      }
      /* Ein Team ohne Admin kann sich nicht mehr selbst einstellen. */
      const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE team_id = ? AND status = 'aktiv' AND gast_konto = 0 AND (rolle = 'admin' OR admin = 1)").get(teamVon(u)).n;
      if (!admins) throw new HttpFehler(400, 'Das Team braucht mindestens einen Admin.');
    });
    sendJson(res, 200, { mitglieder: mitgliederListe(teamVon(u), u), darfAendern: true });
  }

  /* Das Logo eines Teams als Bild (DRT-135, Julius 04.12.: ist ein
     Mannschaftslogo hochgeladen, wird es das App-Icon dieses Teams). Ohne
     Anmeldung abrufbar, weil iOS das Icon beim "Zum Home-Bildschirm" ohne
     Cookie holt; ein Logo ist ohnehin kein Geheimnis. */
  function teamLogoBild(id) {
    const z = db.prepare('SELECT logo, updated_at FROM teams WHERE id = ?').get(String(id || ''));
    const m = z && z.logo ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(z.logo) : null;
    return m ? { typ: m[1], daten: Buffer.from(m[2], 'base64'), stand: z.updated_at || '' } : null;
  }
  async function teamLogoAusliefern(req, res, id) {
    const b = teamLogoBild(id);
    if (!b) throw new HttpFehler(404, 'Dieses Team hat kein eigenes Logo.');
    res.writeHead(200, { 'Content-Type': b.typ, 'Content-Length': b.daten.length, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : b.daten);
  }

  /* ---------- Verteiler ---------- */

  const TID = '([A-Za-z0-9_-]{4,64})';

  const routen = [
    ['POST', /^\/api\/register$/, register],
    ['POST', /^\/api\/login$/, login],
    ['POST', /^\/api\/logout$/, logout],
    ['GET', /^\/api\/me$/, me],
    ['GET', /^\/api\/sitzungen$/, sitzungenListe],
    ['POST', /^\/api\/sitzungen\/abmelden$/, sitzungAbmelden],
    ['POST', /^\/api\/sitzungen\/dieses$/, sitzungBenennen],
    ['PATCH', /^\/api\/me$/, profilAendern],
    ['POST', /^\/api\/password$/, passwortAendern],
    ['POST', /^\/api\/konto\/loeschen$/, kontoSelbstLoeschen],
    ['POST', /^\/api\/konto\/voller-name$/, vollerNameNachtragen],
    ['POST', /^\/api\/passwort-vergessen$/, passwortVergessen],
    ['GET', /^\/api\/passwort-neu\/([A-Za-z0-9_.%-]{10,120})$/, passwortNeuPruefen],
    ['POST', /^\/api\/passwort-neu$/, passwortNeuSetzen],
    ['POST', /^\/api\/einladungen$/, einladungAnlegen],
    ['GET', /^\/api\/einladungen\/([A-Za-z0-9_-]{4,64})$/, einladungAnsehen],
    ['GET', /^\/api\/users$/, nutzerListe],
    ['POST', /^\/api\/games$/, spielHochladen],
    ['GET', /^\/api\/games$/, spieleHolen],
    ['DELETE', /^\/api\/games\/([A-Za-z0-9_-]{4,64})$/, spielLoeschen],

    ['GET', /^\/api\/team$/, teamHolen],
    ['PATCH', /^\/api\/team$/, teamAendern],
    ['GET', /^\/api\/team\/mitglieder$/, teamMitglieder],
    ['GET', /^\/api\/teams\/([a-z0-9-]{3,30})\/logo$/, teamLogoAusliefern],
    ['PUT', /^\/api\/team\/mitglieder\/([A-Za-z0-9_-]{4,64})$/, teamRolleSetzen],

    ['GET', /^\/api\/liga\/zusagen$/, ligaZusagen],
    ['GET', /^\/api\/liga\/empfaenger$/, ligaEmpfaengerHolen],
    ['PUT', /^\/api\/liga\/empfaenger$/, ligaEmpfaengerSpeichern],
    ['GET', /^\/api\/kasse$/, kasseHolen],
    ['POST', /^\/api\/kasse$/, kasseBuchen],
    ['DELETE', /^\/api\/kasse\/(\d{1,12})$/, kasseLoeschen],
    ['PATCH', /^\/api\/kasse\/konfig$/, kasseEinstellen],
    ['PATCH', /^\/api\/kasse\/(\d{1,12})$/, kasseAendern],
    ['GET', /^\/api\/liga\/tabelle$/, ligaTabelleHolen],
    ['PUT', /^\/api\/liga\/tabelle$/, ligaTabelleSpeichern],
    ['PUT', /^\/api\/liga\/zusagen\/([a-z0-9-]{2,40})$/, ligaZusageSetzen],
    ['POST', /^\/api\/liga\/bericht-mail$/, ligaBerichtMail],
    ['POST', /^\/api\/liga\/aktualisieren$/, ligaJetztAktualisieren],
    ['POST', /^\/api\/liga\/tag\/([a-z0-9-]{8,20})$/, ligaTagAbgleich],
    ['POST', /^\/api\/liga\/tag\/([a-z0-9-]{8,20})\/start$/, ligaTagStart],
    ['POST', /^\/api\/mail\/probe$/, mailProbe],
    ['GET', /^\/api\/mitteilungen$/, mitteilungenStand],
    ['PUT', /^\/api\/mitteilungen\/einstellungen$/, mitteilungenEinstellen],
    ['POST', /^\/api\/mitteilungen\/ereignis$/, mitteilungEreignis],
    ['POST', /^\/api\/push\/abo$/, pushAboAnlegen],
    ['POST', /^\/api\/push\/abo\/weg$/, pushAboLoeschen],

    ['POST', /^\/api\/tournaments$/, turnierAnlegen],
    ['GET', /^\/api\/tournaments$/, turniereListe],
    ['GET', new RegExp('^\\/api\\/tournaments\\/' + TID + '$'), turnierHolen],
    ['POST', new RegExp('^\\/api\\/tournaments\\/' + TID + '\\/ende$'), turnierBeenden],
    ['POST', new RegExp('^\\/api\\/tournaments\\/' + TID + '\\/plan$'), turnierPlanAendern],
    ['PUT', new RegExp('^\\/api\\/tournaments\\/' + TID + '\\/matches\\/' + TID + '\\/live$'), partieLive],
    ['GET', /^\/api\/zuschauer\/([A-Za-z0-9_-]{1,64})$/, zuschauerAnsicht],
    ['GET', /^\/api\/oeffentlich\/liga$/, oeffentlicheLiga],
    ['GET', /^\/api\/liga-gesamt$/, ligaGesamt],
    ['POST', new RegExp('^\\/api\\/tournaments\\/' + TID + '\\/matches\\/' + TID + '\\/claim$'), partieBeanspruchen],
    ['POST', new RegExp('^\\/api\\/tournaments\\/' + TID + '\\/matches\\/' + TID + '\\/frei$'), partieFreigeben],
    ['PUT', new RegExp('^\\/api\\/tournaments\\/' + TID + '\\/matches\\/' + TID + '$'), partieErgebnis],

    ['POST', /^\/api\/online$/, onlineHerz],
    ['POST', /^\/api\/online\/runde$/, onlineLobbyAnlegen],
    ['POST', new RegExp('^\\/api\\/online\\/runde\\/' + TID + '\\/anfrage$'), onlineAnfrage],
    ['POST', new RegExp('^\\/api\\/online\\/runde\\/' + TID + '$'), onlineLobbyAendern],
    ...wmRouten({ db, verlangeNutzer, teamVon, istTeamAdmin, mailer: config.mailer, push: config.push, appUrl: config.appUrl }),
    ...autodartsRouten({ db, config, verlangeNutzer, pruefeHerkunft }),
    ['POST', /^\/api\/live$/, liveAnlegen],
    ['GET', /^\/api\/live$/, liveListe],
    ['GET', new RegExp('^\\/api\\/live\\/' + TID + '$'), liveHolen],
    ['PUT', new RegExp('^\\/api\\/live\\/' + TID + '$'), liveSchreiben],
    ['GET', new RegExp('^\\/api\\/live\\/' + TID + '\\/strom$'), liveStrom],
    ['POST', new RegExp('^\\/api\\/live\\/' + TID + '\\/ende$'), liveEnde]
  ];

  /* Die Kamera-Kopplung ist abgeschaltet (js/kamera.js wird nicht geladen).
     Ihre Routen brauchen keine Anmeldung -- also gibt es sie nur, wenn
     jemand sie ausdruecklich einschaltet: DARTS_KAMERA=1. */
  if (config.kamera) {
    routen.push(
      ['POST', /^\/api\/kamera\/raum$/, kameraRaum],
      ['GET', /^\/api\/kamera\/raum\/([A-Z2-9]{6})\/strom$/, kameraStrom],
      ['POST', /^\/api\/kamera\/raum\/([A-Z2-9]{6})\/ereignis$/, kameraEreignis]
    );
  }

  const WM_GAST_ERLAUBT = /^\/api\/(wm(\/|$)|me$|login$|logout$|register$|konto\/|passwort-|password$|sitzungen|ping$|einladungen(\/|$)|mitteilungen$|push\/abo)/;
  async function handleApi(req, res, url) {
    if (url.pathname === '/api/ping') return sendJson(res, 200, { ok: true });

    /* Gleitende Session: wer die App benutzt, bleibt angemeldet. Hoechstens
       einmal am Tag gibt es dafuer ein frisches Cookie (und einen
       Schreibvorgang). Login/Logout setzen ihr eigenes Cookie und
       ueberschreiben dieses. */
    const token = leseCookies(req)[sess.COOKIE];
    if (token && sess.auffrischen(db, token)) {
      res.setHeader('Set-Cookie', sess.cookieHeader(token, secure));
    }

    /* WM-Tipp-Gaeste (users.nur_wm) sehen nur den WM-Bereich und ihr Konto -
       keine Spieler, Spiele, Kasse oder Liga einer Mannschaft. */
    if (token && !WM_GAST_ERLAUBT.test(url.pathname)) {
      const g = nutzer(req);
      if (g && g.nur_wm) return sendFehler(res, 403, 'Mit einem Tippspiel-Konto gibt es nur den WM-Bereich.');
    }

    let pfadPasst = false;
    for (const [methode, muster, fn] of routen) {
      const treffer = muster.exec(url.pathname);
      if (!treffer) continue;
      pfadPasst = true;
      if (req.method !== methode) continue;
      try {
        // Alle Fangstellen durchreichen: /api/tournaments/:id/matches/:mid hat
        // zwei. Routen ohne Fangstelle bekommen weiterhin die URL.
        await fn(req, res, treffer.length > 2 ? treffer.slice(1) : (treffer[1] !== undefined ? treffer[1] : url), url);
      } catch (e) {
        if (e instanceof HttpFehler) return sendFehler(res, e.code, e.text);
        console.error('API-Fehler:', e);
        return sendFehler(res, 500, 'Auf dem Server ist etwas schiefgegangen.');
      }
      return;
    }
    if (pfadPasst) return sendFehler(res, 405, 'Diese Methode ist hier nicht vorgesehen.');
    sendFehler(res, 404, 'Diesen Weg gibt es nicht.');
  }
  rollenUebernehmen();
  /* Kamen die Liga-Daten erst nach dem Start (stuendlicher Abgleich), holt
     main.mjs die einmalige Uebernahme danach nach. */
  handleApi.rollenUebernehmen = rollenUebernehmen;
  handleApi.teamLogoBild = teamLogoBild;   // fuer das Manifest je Team (main.mjs)
  handleApi.aufraeumen = liveAufraeumen;
  handleApi.nutzer = nutzer;   // fuer die nur Angemeldeten gezeigten Seiten (main.mjs)
  handleApi.erinnerungen = (heute) => mitteilungen.jobs(heute);
  handleApi.mitteilungen = mitteilungen;
  return handleApi;
}
