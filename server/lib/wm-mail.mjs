/*
 * Erinnerungs-Mail zum WM-Tippspiel (Julius 14.12.2026): Wer fuer die
 * naechste Session noch Spiele ohne Tipp hat, bekommt 3 Stunden vor dem
 * Beginn der Session (Tipp-Schluss je Spiel beim Anwurf) EINE Mail im WM-Design mit den
 * offenen Paarungen und einem Knopf direkt ins Tippen. Je Konto und
 * Session hoechstens einmal (Tabelle wm_erinnerung, Migration 038), je
 * Konto abschaltbar (wm_teilnahme.erinnerung, WM > Zahnrad).
 * Laeuft der Server zum 3-Stunden-Punkt nicht, geht die Mail spaeter raus,
 * aber nie in den letzten 15 Minuten vor dem Schluss.
 */
import { escapeHtml, istAdresse, maskiere } from './mail.mjs';

export const VORLAUF_MS = 3 * 3600e3;
export const LETZTE_MS = 15 * 60e3;
function kurz(n) { const t = String(n || '').trim().split(/\s+/); return t[t.length - 1] || ''; }

const F = { bg: '#062a1a', karte: '#0d3a24', karte2: '#134a2e', linie: '#24633b', text: '#f6faf3', leise: '#bcd6c2', gold: '#f2e600', aussenHell: '#e7efe9' };
const SCHRIFT = "'Barlow', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const TITEL = "'Anton', Impact, 'Arial Narrow Bold', 'Arial Black', Helvetica, Arial, sans-serif";
function flaeche(f) { return 'background-color:' + f + ';background-image:linear-gradient(' + f + ',' + f + ');'; }

/* Uhrzeit und Tag in Berliner Zeit (der Container rechnet in UTC). */
export function berlin(ms) {
  const d = new Date(ms);
  const teile = Object.fromEntries(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
    .formatToParts(d).map((p) => [p.type, p.value]));
  return { tag: teile.weekday + ', ' + teile.day + '.' + teile.month + '.', zeit: teile.hour + ':' + teile.minute };
}

/* Sessions, deren Erinnerung jetzt faellig ist: Map start -> [Spiele]. */
export function faelligeSessions(spiele, zaehlt, t) {
  const s = new Map();
  for (const m of spiele) {
    /* Spiele ohne Termin (sessionStart fehlt) erinnern nicht: sonst je grober Zeit eine eigene Mail. */
    if (!m.a || !m.b || m.start == null || m.sessionStart == null || m.fertig || m.ausfall || !zaehlt(m)) continue;
    const k = m.sessionStart != null ? m.sessionStart : m.start;
    if (t >= m.start) continue; /* dieses Spiel ist schon gesperrt */
    if (t < k - VORLAUF_MS || t > k - LETZTE_MS) continue;
    if (!s.has(k)) s.set(k, []);
    s.get(k).push(m);
  }
  return s;
}

export function mailInhalt({ name, start, offen, url, titel }) {
  const b = berlin(start);
  const n = offen.length;
  const betreff = n === 1 ? 'WM-Tippspiel: 1 Tipp fehlt noch (erstes Spiel ' + b.zeit + ' Uhr)' : 'WM-Tippspiel: ' + n + ' Tipps fehlen noch (erstes Spiel ' + b.zeit + ' Uhr)';
  const text = 'Hallo ' + name + ',\n\n' +
    'für die Session am ' + b.tag + ' ab ' + b.zeit + ' Uhr ' + (n === 1 ? 'fehlt noch dein Tipp:' : 'fehlen noch ' + n + ' Tipps:') + '\n\n' +
    offen.map((m) => '  ' + m.a + ' – ' + m.b).join('\n') + '\n\n' +
    'Tippen geht bis ' + b.zeit + ' Uhr, danach ist die Session gesperrt und ein fehlender Tipp zählt 0 Punkte.\n\n' +
    'Jetzt tippen: ' + url + '\n\n' +
    'Diese Erinnerung kannst du in der App abstellen: WM › Zahnrad › Erinnerungen.';
  const zeilen = offen.map((m, i) => '<tr><td style="padding:11px 16px;' + (i ? 'border-top:1px solid ' + F.linie + ';' : '') + 'font-family:' + SCHRIFT + ';font-size:16px;font-weight:700;color:' + F.text + ';">' +
    escapeHtml(m.a) + ' <span style="color:' + F.leise + ';font-weight:400;">–</span> ' + escapeHtml(m.b) + '</td>' +
    '<td align="right" style="padding:11px 16px;' + (i ? 'border-top:1px solid ' + F.linie + ';' : '') + 'font-family:' + SCHRIFT + ';font-size:15px;color:' + F.leise + ';white-space:nowrap;">– : –</td></tr>').join('');
  const html = '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>' + escapeHtml(betreff) + '</title></head>' +
    '<body style="margin:0;padding:0;background-color:' + F.aussenHell + ';">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;">' + escapeHtml(n + (n === 1 ? ' Spiel' : ' Spiele') + ' ohne Tipp – erstes Spiel ' + b.zeit + ' Uhr') + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="' + flaeche(F.aussenHell) + '"><tr><td align="center" style="padding:24px 12px 32px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">' +
    '<tr><td bgcolor="' + F.bg + '" style="' + flaeche(F.bg) + 'border-radius:18px;border:1px solid ' + F.linie + ';">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    '<tr><td style="padding:22px 24px 0;"><div style="height:4px;width:56px;border-radius:2px;' + flaeche(F.gold) + '"></div>' +
    '<p style="margin:14px 0 0;font-family:' + SCHRIFT + ';font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + F.gold + ';">' + escapeHtml(titel || 'Darts-WM') + ' · Tippspiel</p></td></tr>' +
    '<tr><td style="padding:10px 24px 6px;"><h1 style="margin:0 0 6px;font-family:' + TITEL + ';font-size:30px;line-height:1.1;font-weight:400;text-transform:uppercase;color:' + F.text + ';">' +
    (n === 1 ? '1 Tipp fehlt noch' : escapeHtml(String(n)) + ' Tipps fehlen noch') + '</h1>' +
    '<p style="margin:0 0 18px;font-family:' + SCHRIFT + ';font-size:16px;line-height:1.5;color:' + F.leise + ';">Hallo ' + escapeHtml(name) + ', die Session am <b style="color:' + F.text + ';">' + escapeHtml(b.tag) + '</b> beginnt um <b style="color:' + F.gold + ';">' + escapeHtml(b.zeit) + ' Uhr</b>. Jedes Spiel kannst du bis zu seinem eigenen Anwurf tippen.</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="' + F.karte + '" style="' + flaeche(F.karte) + 'border:1px solid ' + F.linie + ';border-radius:12px;border-collapse:separate;margin:0 0 20px;">' + zeilen + '</table>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 10px;"><tr><td bgcolor="' + F.gold + '" style="border-radius:999px;' + flaeche(F.gold) + '">' +
    '<a href="' + escapeHtml(url) + '" style="display:inline-block;padding:14px 26px;font-family:' + SCHRIFT + ';font-size:16px;font-weight:800;color:' + F.bg + ';text-decoration:none;border-radius:999px;">Jetzt tippen &rarr;</a></td></tr></table>' +
    '<p style="margin:0 0 22px;font-family:' + SCHRIFT + ';font-size:14px;line-height:1.5;color:' + F.leise + ';">Ein fehlender Tipp zählt 0 Punkte.</p></td></tr></table></td></tr>' +
    '<tr><td style="padding:16px 10px 0;font-family:' + SCHRIFT + ';font-size:13px;line-height:1.5;color:#5d7466;">Du bekommst diese Mail, weil du beim WM-Tippspiel in Okki Liga mitmachst. Abstellen: in der App WM › Zahnrad › Erinnerungen.</td></tr>' +
    '</table></td></tr></table></body></html>';
  return { betreff, text, html };
}

/* Ein Durchgang: sendet faellige Erinnerungen. Liefert die Zahl der Mails. */
export async function erinnerungenSenden({ db, wmId, titel, spiele, zaehlt, jetzt, mailer, push, appUrl }) {
  const mailOk = !!(mailer && mailer.bereit), pushOk = !!(push && push.bereit);
  if (!mailOk && !pushOk) return 0;
  const t = jetzt();
  const sessions = faelligeSessions(spiele(), zaehlt, t);
  if (!sessions.size) return 0;
  const leute = db.prepare("SELECT u.id, u.email, u.display_name AS name, t.erinnerung AS art FROM wm_teilnahme t JOIN users u ON u.id = t.user_id WHERE t.wm_id = ? AND t.erinnerung > 0 AND (u.status IS NULL OR u.status != 'geloescht')").all(wmId);
  const url = String(appUrl || 'https://darts.wirtschaftln.de').replace(/\/+$/, '') + '/#wm';
  let n = 0;
  for (const [start, ms] of sessions) {
    for (const p of leute) {
      const perMail = mailOk && (p.art & 1) && istAdresse(p.email);
      const abos = pushOk && (p.art & 2) ? db.prepare('SELECT id, endpoint, p256dh, auth FROM push_abos WHERE user_id = ?').all(p.id) : [];
      if (!perMail && !abos.length) continue;
      if (db.prepare('SELECT 1 FROM wm_erinnerung WHERE wm_id = ? AND user_id = ? AND session = ?').get(wmId, p.id, start)) continue;
      const getippt = new Set(db.prepare('SELECT spiel_id FROM wm_tipp WHERE wm_id = ? AND user_id = ?').all(wmId, p.id).map((z) => z.spiel_id));
      const offen = ms.filter((m) => !getippt.has(m.id)).sort((x, y) => (x.nr || 9) - (y.nr || 9));
      /* Auch ohne fehlende Tipps merken: dann kommt fuer diese Session nichts mehr. */
      db.prepare('INSERT INTO wm_erinnerung (wm_id, user_id, session, fehlend, gesendet_at) VALUES (?, ?, ?, ?, ?)').run(wmId, p.id, start, offen.length, new Date(t).toISOString());
      if (!offen.length) continue;
      const inhalt = mailInhalt({ name: p.name, start, offen, url, titel });
      let ok = false;
      if (perMail) {
        try {
          await mailer.sende({ von: 'app', an: [p.email], betreff: inhalt.betreff, text: inhalt.text, html: inhalt.html, knopf: { text: 'Jetzt tippen', url } });
          ok = true; n++;
        } catch (e) { console.error('[wm-mail] Erinnerung an ' + maskiere(p.email) + ' fehlgeschlagen: ' + (e && e.message)); }
      }
      for (const abo of abos) {
        try {
          const b = berlin(start);
          const r = await push.sende({ endpoint: abo.endpoint, keys: { p256dh: abo.p256dh, auth: abo.auth } },
            { titel: offen.length === 1 ? 'WM-Tippspiel: 1 Tipp fehlt' : 'WM-Tippspiel: ' + offen.length + ' Tipps fehlen', text: 'Erstes Spiel heute ' + b.zeit + ' Uhr, Tipp-Schluss je Spiel beim Anwurf: ' + offen.map((m) => kurz(m.a) + '–' + kurz(m.b)).join(', '), url, tag: 'wm-erinnerung-' + start });
          if (r.weg) db.prepare('DELETE FROM push_abos WHERE id = ?').run(abo.id);
          else if (r.ok) { ok = true; n++; }
        } catch (e) { console.error('[wm-mail] Push an ' + p.id + ' fehlgeschlagen: ' + (e && e.message)); }
      }
      /* Nichts ging raus: beim naechsten Durchgang noch einmal versuchen. */
      if (!ok) db.prepare('DELETE FROM wm_erinnerung WHERE wm_id = ? AND user_id = ? AND session = ?').run(wmId, p.id, start);
    }
  }
  if (n) console.log('[wm-mail] ' + n + ' Erinnerung(en) verschickt (Mail und Push)');
  return n;
}

/* ---------- Neue Anmeldung -> Mail an den Betreiber (Julius 14.12.) ---------- */
function betreiber(db) {
  return db.prepare("SELECT id, email, display_name AS name FROM users WHERE admin = 1 AND gast_konto = 0 AND (status IS NULL OR status = 'aktiv')").all().filter((u) => istAdresse(u.email));
}
function rahmen(titelKlein, ueberschrift, innen, fuss) {
  return '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>' + escapeHtml(ueberschrift) + '</title></head>' +
    '<body style="margin:0;padding:0;background-color:' + F.aussenHell + ';">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="' + flaeche(F.aussenHell) + '"><tr><td align="center" style="padding:24px 12px 32px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">' +
    '<tr><td bgcolor="' + F.bg + '" style="' + flaeche(F.bg) + 'border-radius:18px;border:1px solid ' + F.linie + ';padding:22px 24px 20px;">' +
    '<div style="height:4px;width:56px;border-radius:2px;' + flaeche(F.gold) + '"></div>' +
    '<p style="margin:14px 0 0;font-family:' + SCHRIFT + ';font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + F.gold + ';">' + escapeHtml(titelKlein) + '</p>' +
    '<h1 style="margin:10px 0 14px;font-family:' + TITEL + ';font-size:28px;line-height:1.1;font-weight:400;text-transform:uppercase;color:' + F.text + ';">' + escapeHtml(ueberschrift) + '</h1>' +
    innen + '</td></tr>' +
    '<tr><td style="padding:16px 10px 0;font-family:' + SCHRIFT + ';font-size:13px;line-height:1.5;color:#5d7466;">' + escapeHtml(fuss) + '</td></tr>' +
    '</table></td></tr></table></body></html>';
}
function tabelle(reihen) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="' + F.karte + '" style="' + flaeche(F.karte) + 'border:1px solid ' + F.linie + ';border-radius:12px;border-collapse:separate;margin:0 0 18px;">' +
    reihen.map((r, i) => '<tr><td style="padding:10px 16px;' + (i ? 'border-top:1px solid ' + F.linie + ';' : '') + 'font-family:' + SCHRIFT + ';font-size:14px;color:' + F.leise + ';">' + escapeHtml(r[0]) + '</td>' +
      '<td align="right" style="padding:10px 16px;' + (i ? 'border-top:1px solid ' + F.linie + ';' : '') + 'font-family:' + SCHRIFT + ';font-size:15px;font-weight:700;color:' + F.text + ';">' + escapeHtml(r[1]) + '</td></tr>').join('') + '</table>';
}
function knopfHtml(url, text) {
  return '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="' + F.gold + '" style="border-radius:999px;' + flaeche(F.gold) + '">' +
    '<a href="' + escapeHtml(url) + '" style="display:inline-block;padding:13px 24px;font-family:' + SCHRIFT + ';font-size:16px;font-weight:800;color:' + F.bg + ';text-decoration:none;border-radius:999px;">' + escapeHtml(text) + ' &rarr;</a></td></tr></table>';
}

export function anmeldungInhalt({ name, email, nurWm, von, anzahl, titel, url, test }) {
  const wie = nurWm ? 'als Gast über den Tippspiel-Link' + (von ? ' von ' + von : '') : 'aus der Mannschaft';
  const betreff = (test ? '[Test] ' : '') + 'WM-Tippspiel: ' + name + ' ist neu dabei';
  const text = name + ' macht jetzt beim WM-Tippspiel mit (' + wie + ').\n\n' +
    'Name: ' + name + '\nE-Mail: ' + email + '\nMitspieler jetzt: ' + anzahl + '\n\n' +
    'Einsatz noch abhaken, sobald er da ist: ' + url;
  const html = rahmen((titel || 'Darts-WM') + ' · Tippspiel', name + ' ist neu dabei',
    '<p style="margin:0 0 16px;font-family:' + SCHRIFT + ';font-size:16px;line-height:1.5;color:' + F.leise + ';">Neu im Tippspiel, ' + escapeHtml(wie) + '.</p>' +
    tabelle([['Name', name], ['E-Mail', email], ['Mitspieler jetzt', String(anzahl)]]) +
    knopfHtml(url, 'Zum Tippspiel') +
    '<p style="margin:14px 0 0;font-family:' + SCHRIFT + ';font-size:14px;color:' + F.leise + ';">Den Einsatz hakst du in der Tabelle ab, sobald er da ist.</p>',
    'Diese Mail bekommst nur du als Betreiber von Okki Liga.');
  return { betreff, text, html };
}

/* Waechter-Alarm: schlichte Mail an den Betreiber. */
export async function alarmMelden({ db, mailer, appUrl, zeilen }) {
  if (!mailer || !mailer.bereit || !zeilen.length) return 0;
  const url = String(appUrl || 'https://darts.wirtschaftln.de').replace(/\/+$/, '') + '/#wm';
  const text = 'Im WM-Tippspiel passt etwas nicht zusammen:\n\n' + zeilen.map((z) => '- ' + z).join('\n') + '\n\nNotknopf: WM › Zahnrad › Notkorrektur › Spiel wählen › „Tipps jetzt sperren“ bzw. „Sperre aufheben“.\n' + url;
  let n = 0;
  for (const b of betreiber(db)) {
    try { await mailer.sende({ von: 'app', an: [b.email], betreff: 'WM-Tippspiel: bitte prüfen (' + zeilen.length + ')', text }); n++; } catch (e) { console.error('[wm-mail] Alarm an ' + maskiere(b.email) + ' fehlgeschlagen: ' + (e && e.message)); }
  }
  return n;
}

/* Nach einer neuen Teilnahme (Registrierung per WM-Link oder Beitritt aus der Mannschaft). */
export async function neueAnmeldungMelden({ db, mailer, appUrl, wmId, titel, userId }) {
  if (!mailer || !mailer.bereit) return 0;
  const u = db.prepare('SELECT u.id, u.email, u.display_name AS name, u.nur_wm, t.eingeladen_von FROM users u JOIN wm_teilnahme t ON t.user_id = u.id AND t.wm_id = ? WHERE u.id = ?').get(wmId, userId);
  if (!u) return 0;
  const von = u.eingeladen_von ? ((db.prepare('SELECT display_name AS n FROM users WHERE id = ?').get(u.eingeladen_von) || {}).n || null) : null;
  const anzahl = db.prepare('SELECT COUNT(*) AS n FROM wm_teilnahme WHERE wm_id = ?').get(wmId).n;
  const url = String(appUrl || 'https://darts.wirtschaftln.de').replace(/\/+$/, '') + '/#wm';
  const inhalt = anmeldungInhalt({ name: u.name, email: u.email, nurWm: !!u.nur_wm, von, anzahl, titel, url });
  let n = 0;
  for (const b of betreiber(db)) {
    if (b.id === u.id) continue;
    try { await mailer.sende({ von: 'app', an: [b.email], betreff: inhalt.betreff, text: inhalt.text, html: inhalt.html }); n++; } catch (e) { console.error('[wm-mail] Anmelde-Info an ' + maskiere(b.email) + ' fehlgeschlagen: ' + (e && e.message)); }
  }
  return n;
}

/* Testmails an EINE Adresse (Betreiber): Erinnerung mit der naechsten Session und eine Anmelde-Info. */
export async function testMailsSenden({ db, mailer, appUrl, titel, spiele, zaehlt, jetzt, an }) {
  if (!mailer || !mailer.bereit) throw new Error('Mailversand ist auf dem Server nicht eingerichtet.');
  const t = jetzt();
  const url = String(appUrl || 'https://darts.wirtschaftln.de').replace(/\/+$/, '') + '/#wm';
  const kommend = spiele().filter((m) => m.a && m.b && m.start != null && m.start > t && !m.fertig && !m.ausfall && zaehlt(m)).sort((x, y) => x.start - y.start);
  const sk = (m) => (m.sessionStart != null ? m.sessionStart : m.start);
  const start = kommend.length ? sk(kommend[0]) : t + 3 * 3600e3;
  const offen = kommend.filter((m) => sk(m) === start);
  const e = mailInhalt({ name: an.name, start, offen: offen.length ? offen : [{ a: 'Luke Littler', b: 'Gerwyn Price' }], url, titel });
  await mailer.sende({ von: 'app', an: [an.email], betreff: '[Test] ' + e.betreff, text: e.text, html: e.html });
  const a = anmeldungInhalt({ name: 'Marie Beispiel', email: 'marie@example.de', nurWm: true, von: an.name, anzahl: db.prepare('SELECT COUNT(*) AS n FROM wm_teilnahme').get().n + 1, titel, url, test: true });
  await mailer.sende({ von: 'app', an: [an.email], betreff: a.betreff, text: a.text, html: a.html });
  return 2;
}

/* ---------- Einmalige Info an alle Mittipper (Julius 20.12.2026) ----------
 * Bonus-Tipps nur noch bis zum Anwurf von Runde 2, und: ab jetzt ist jedes
 * Spiel bis zum Finale tippbar. Versand ueber server/scripts/wm-infomail.mjs,
 * erst als Test an den Betreiber, dann nach Freigabe an alle. Je Konto nur
 * einmal (wm_erinnerung, session = INFO_SCHLUESSEL). */
export const INFO_SCHLUESSEL = 2026122001;
export function infoInhalt({ name, url, titel, bonusSchluss, bonusFehlt, test }) {
  const b = berlin(bonusSchluss);
  const betreff = (test ? '[Test] ' : '') + 'WM-Tippspiel: Bonus-Tipps bis ' + b.zeit + ' Uhr, und neu: tippen bis ins Finale';
  const bonusSatz = bonusFehlt > 0
    ? (bonusFehlt >= 5 ? 'Bei dir ist noch kein Bonus-Tipp gespeichert.' : 'Bei dir ' + (bonusFehlt === 1 ? 'fehlt noch 1 von 5 Bonus-Tipps.' : 'fehlen noch ' + bonusFehlt + ' von 5 Bonus-Tipps.'))
    : 'Deine fünf Bonus-Tipps sind gespeichert. Ändern kannst du sie bis dahin noch.';
  const text = 'Hallo ' + name + ',\n\nzwei Dinge zum Tippspiel:\n\n' +
    '1. Bonus-Tipps bis ' + b.tag + ' ' + b.zeit + ' Uhr\n' +
    'Vier Halbfinalisten und der Weltmeister. Mit dem Anwurf der 2. Runde ist Schluss, danach geht nichts mehr. ' + bonusSatz + '\n\n' +
    '2. Neu: tippen bis ins Finale\n' +
    'Ab sofort kannst du jedes Spiel bis zum Finale schon jetzt tippen. Steht ein Spieler noch nicht fest, steht dort „tbd“. ' +
    'Du tippst dann auf die Seite im Turnierbaum, und der Tipp gilt für den, der dort ankommt. Antippen zeigt, wer das sein kann. ' +
    'Jeden Tipp kannst du bis zum Anwurf des Spiels ändern. Hat ein Spiel noch keinen Termin, ist spätestens zu Beginn seines Spieltags Schluss.\n' +
    'Du musst nichts vorab tippen: Wie bisher reicht es, vor jedem Spiel zu tippen.\n\n' +
    'Zum Tippspiel: ' + url;
  const absatz = (t) => '<p style="margin:0 0 12px;font-family:' + SCHRIFT + ';font-size:16px;line-height:1.5;color:' + F.leise + ';">' + t + '</p>';
  const kasten = (nr, kopf, innen) => '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="' + F.karte + '" style="' + flaeche(F.karte) + 'border:1px solid ' + F.linie + ';border-radius:12px;border-collapse:separate;margin:0 0 16px;"><tr><td style="padding:16px 18px 6px;">' +
    '<p style="margin:0 0 4px;font-family:' + SCHRIFT + ';font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + F.gold + ';">' + escapeHtml(nr) + '</p>' +
    '<h2 style="margin:0 0 10px;font-family:' + TITEL + ';font-size:22px;line-height:1.15;font-weight:400;text-transform:uppercase;color:' + F.text + ';">' + kopf + '</h2>' + innen + '</td></tr></table>';
  const stark = (t) => '<b style="color:' + F.text + ';">' + escapeHtml(t) + '</b>';
  const html = rahmen((titel || 'Darts-WM') + ' · Tippspiel', 'Zwei Dinge zum Tippspiel',
    absatz('Hallo ' + escapeHtml(name) + ', kurz das Wichtigste:') +
    kasten('Heute', 'Bonus-Tipps bis <span style="color:' + F.gold + ';">' + escapeHtml(b.zeit) + ' Uhr</span>',
      absatz('Vier Halbfinalisten und der Weltmeister. Schluss ist am ' + stark(b.tag) + ' um ' + stark(b.zeit + ' Uhr') + ' mit dem Anwurf der 2. Runde, danach geht nichts mehr.') +
      absatz('<b style="color:' + (bonusFehlt > 0 ? F.gold : F.text) + ';">' + escapeHtml(bonusSatz) + '</b>')) +
    kasten('Neu', 'Tippen bis ins Finale',
      absatz('Ab sofort kannst du ' + stark('jedes Spiel bis zum Finale') + ' schon jetzt tippen.') +
      absatz('Steht ein Spieler noch nicht fest, steht dort ' + stark('„tbd“') + '. Du tippst dann auf die Seite im Turnierbaum, und der Tipp gilt für den, der dort ankommt. Antippen zeigt, wer das sein kann.') +
      absatz('Jeden Tipp kannst du bis zum Anwurf des Spiels ändern. Hat ein Spiel noch keinen Termin, ist spätestens zu Beginn seines Spieltags Schluss.') +
      absatz('Du musst nichts vorab tippen: Wie bisher reicht es, vor jedem Spiel zu tippen.')) +
    knopfHtml(url, 'Zum Tippspiel'),
    'Du bekommst diese Mail, weil du beim WM-Tippspiel in Okki Liga mitmachst.');
  return { betreff, text, html, push: { titel: 'WM-Tippspiel: Bonus-Tipps bis ' + b.zeit + ' Uhr', text: (bonusFehlt > 0 ? bonusSatz + ' ' : '') + 'Neu: Ab sofort sind alle Spiele bis zum Finale tippbar.' } };
}

/* an = null: alle Mittipper (je Konto einmal); sonst nur diese eine Adresse als Test. */
export async function infoSenden({ db, mailer, push, appUrl, wmId, titel, bonusSchluss, an }) {
  if (!mailer || !mailer.bereit) throw new Error('Mailversand ist auf dem Server nicht eingerichtet.');
  const url = String(appUrl || 'https://darts.wirtschaftln.de').replace(/\/+$/, '') + '/#wm';
  const fehlt = (id) => 5 - db.prepare('SELECT COUNT(*) AS n FROM wm_bonus WHERE wm_id = ? AND user_id = ?').get(wmId, id).n;
  const aus = { mails: 0, pushes: 0, schonDa: 0, ohneAdresse: 0, fehler: 0 };
  if (an) {
    const e = infoInhalt({ name: an.name, url, titel, bonusSchluss, bonusFehlt: an.id ? fehlt(an.id) : 0, test: true });
    await mailer.sende({ von: 'app', an: [an.email], betreff: e.betreff, text: e.text, html: e.html });
    aus.mails = 1;
    return aus;
  }
  const pushOk = !!(push && push.bereit);
  const leute = db.prepare("SELECT u.id, u.email, u.display_name AS name, t.erinnerung AS art FROM wm_teilnahme t JOIN users u ON u.id = t.user_id WHERE t.wm_id = ? AND (u.status IS NULL OR u.status != 'geloescht')").all(wmId);
  for (const p of leute) {
    if (db.prepare('SELECT 1 FROM wm_erinnerung WHERE wm_id = ? AND user_id = ? AND session = ?').get(wmId, p.id, INFO_SCHLUESSEL)) { aus.schonDa++; continue; }
    const e = infoInhalt({ name: p.name, url, titel, bonusSchluss, bonusFehlt: fehlt(p.id) });
    let ok = false;
    if (istAdresse(p.email)) {
      try { await mailer.sende({ von: 'app', an: [p.email], betreff: e.betreff, text: e.text, html: e.html }); aus.mails++; ok = true; }
      catch (err) { aus.fehler++; console.error('[wm-mail] Info an ' + maskiere(p.email) + ' fehlgeschlagen: ' + (err && err.message)); }
    } else aus.ohneAdresse++;
    if (pushOk && (p.art & 2)) {
      for (const abo of db.prepare('SELECT id, endpoint, p256dh, auth FROM push_abos WHERE user_id = ?').all(p.id)) {
        try {
          const r = await push.sende({ endpoint: abo.endpoint, keys: { p256dh: abo.p256dh, auth: abo.auth } }, { titel: e.push.titel, text: e.push.text, url, tag: 'wm-info-' + INFO_SCHLUESSEL });
          if (r.weg) db.prepare('DELETE FROM push_abos WHERE id = ?').run(abo.id);
          else if (r.ok) { aus.pushes++; ok = true; }
        } catch (err) { console.error('[wm-mail] Info-Push an ' + p.id + ' fehlgeschlagen: ' + (err && err.message)); }
      }
    }
    if (ok) db.prepare('INSERT INTO wm_erinnerung (wm_id, user_id, session, fehlend, gesendet_at) VALUES (?, ?, ?, 0, ?)').run(wmId, p.id, INFO_SCHLUESSEL, new Date().toISOString());
  }
  return aus;
}
