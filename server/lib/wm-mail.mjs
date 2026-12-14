/*
 * Erinnerungs-Mail zum WM-Tippspiel (Julius 14.12.2026): Wer fuer die
 * naechste Session noch Spiele ohne Tipp hat, bekommt 3 Stunden vor dem
 * Tipp-Schluss (= Beginn der Session) EINE Mail im WM-Design mit den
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
    if (!m.a || !m.b || m.start == null || m.fertig || m.ausfall || !zaehlt(m)) continue;
    if (t < m.start - VORLAUF_MS || t > m.start - LETZTE_MS) continue;
    if (!s.has(m.start)) s.set(m.start, []);
    s.get(m.start).push(m);
  }
  return s;
}

export function mailInhalt({ name, start, offen, url, titel }) {
  const b = berlin(start);
  const n = offen.length;
  const betreff = n === 1 ? 'WM-Tippspiel: 1 Tipp fehlt noch (Schluss ' + b.zeit + ' Uhr)' : 'WM-Tippspiel: ' + n + ' Tipps fehlen noch (Schluss ' + b.zeit + ' Uhr)';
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
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;">' + escapeHtml(n + (n === 1 ? ' Spiel' : ' Spiele') + ' ohne Tipp – Schluss ' + b.zeit + ' Uhr') + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="' + flaeche(F.aussenHell) + '"><tr><td align="center" style="padding:24px 12px 32px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">' +
    '<tr><td bgcolor="' + F.bg + '" style="' + flaeche(F.bg) + 'border-radius:18px;border:1px solid ' + F.linie + ';">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    '<tr><td style="padding:22px 24px 0;"><div style="height:4px;width:56px;border-radius:2px;' + flaeche(F.gold) + '"></div>' +
    '<p style="margin:14px 0 0;font-family:' + SCHRIFT + ';font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + F.gold + ';">' + escapeHtml(titel || 'Darts-WM') + ' · Tippspiel</p></td></tr>' +
    '<tr><td style="padding:10px 24px 6px;"><h1 style="margin:0 0 6px;font-family:' + TITEL + ';font-size:30px;line-height:1.1;font-weight:400;text-transform:uppercase;color:' + F.text + ';">' +
    (n === 1 ? '1 Tipp fehlt noch' : escapeHtml(String(n)) + ' Tipps fehlen noch') + '</h1>' +
    '<p style="margin:0 0 18px;font-family:' + SCHRIFT + ';font-size:16px;line-height:1.5;color:' + F.leise + ';">Hallo ' + escapeHtml(name) + ', die Session am <b style="color:' + F.text + ';">' + escapeHtml(b.tag) + '</b> beginnt um <b style="color:' + F.gold + ';">' + escapeHtml(b.zeit) + ' Uhr</b>. Dann ist Tipp-Schluss.</p>' +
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
            { titel: offen.length === 1 ? 'WM-Tippspiel: 1 Tipp fehlt' : 'WM-Tippspiel: ' + offen.length + ' Tipps fehlen', text: 'Tipp-Schluss heute ' + b.zeit + ' Uhr: ' + offen.map((m) => kurz(m.a) + '–' + kurz(m.b)).join(', '), url, tag: 'wm-erinnerung-' + start });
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
