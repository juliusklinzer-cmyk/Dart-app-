/*
 * Mailversand: MIME-Aufbau, der SMTP-Dialog gegen einen eigenen Mini-Server
 * (ohne TLS, nur im Test) und die Erinnerungs-Mails vor dem Spieltag mit
 * einem Mailer, der nur mitschreibt.
 *
 *   node tests/mail.mjs
 */
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mimeBauen, smtpSenden, erstelleMailer, adresse, kodiereKopf, istAdresse, textZuHtml, htmlBrief, escapeHtml } from '../server/lib/mail.mjs';
import { ladeLigaDaten } from '../server/lib/liga.mjs';
import { openDb } from '../server/lib/db.mjs';
import { createApi } from '../server/api.mjs';
import { hashPassword } from '../server/lib/password.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let fehler = 0;
function check(name, ok, extra) { console.log((ok ? '  ✓ ' : '  ✗ ') + name + (ok || !extra ? '' : ' ' + extra)); if (!ok) fehler++; }

/* ---------- 1. Adressen, Kopfzeilen, MIME ---------- */
console.log('Mail: Adressen und MIME');
check('Name und Adresse werden getrennt', JSON.stringify(adresse('Blink 180 <Blink180@wirtschaftln.de>')) === JSON.stringify({ name: 'Blink 180', adresse: 'blink180@wirtschaftln.de' }));
check('nackte Adresse bleibt', adresse('dart@wirtschaftln.de').adresse === 'dart@wirtschaftln.de' && adresse('dart@wirtschaftln.de').name === '');
check('Adressform', istAdresse('a.b@c.de') && !istAdresse('kein@mail') && !istAdresse('x y@z.de'));
check('ASCII-Betreff bleibt, Umlaute werden RFC-2047-kodiert', kodiereKopf('Spielbericht 3') === 'Spielbericht 3' && /^=\?UTF-8\?B\?.+\?=$/.test(kodiereKopf('Grüße')));
/* Langer Betreff mit Umlauten: viele encoded-words von hoechstens 75
   Zeichen, gefaltet; zusammengesetzt wieder der Originaltext. */
const lang = ('Spielbericht 4. Spieltag: Blink 180 – d`Haberer 2, Grüße aus der Bar Sehnsucht, Über-Öl-Äpfel ').repeat(3).slice(0, 200);
const kodiert = kodiereKopf(lang);
const woerter = kodiert.split('\r\n ');
const zurueck = woerter.map((w) => { const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(w); return m ? Buffer.from(m[1], 'base64').toString('utf8') : '\u0000'; }).join('');
check('200 Zeichen Betreff: ' + woerter.length + ' encoded-words, jedes hoechstens 75 Zeichen, Faltung mit CRLF+Leerzeichen', lang.length === 200 && woerter.length > 3 && woerter.every((w) => w.length <= 75 && /^=\?UTF-8\?B\?/.test(w)));
check('zusammengesetzt ergibt sich der Betreff unveraendert (kein Schnitt in einer UTF-8-Folge)', zurueck === lang);
const pdf = Buffer.from('%PDF-1.4 test');
const mime = mimeBauen({ von: 'Blink 180 <blink180@wirtschaftln.de>', an: ['liga@beispiel.de', 'TC <tc@beispiel.de>'], cc: ['blink180@wirtschaftln.de'], antwortAn: 'blink180@wirtschaftln.de',
  betreff: 'Spielbericht 3. Spieltag: Voodoo Darters – Blink 180', text: 'Hallo,\n\nanbei der Bericht.\n\nViele Grüße\nBlink 180', anhaenge: [{ name: 'Spielbericht_Spieltag3 Voodoo.pdf', typ: 'application/pdf', inhalt: pdf }], id: 'test123' });
check('Kopf: From, To mit zwei Empfaengern, Cc, Reply-To, Message-ID', /^From: Blink 180 <blink180@wirtschaftln.de>\r\n/.test(mime) && /\r\nTo: liga@beispiel.de, TC <tc@beispiel.de>\r\n/.test(mime) && /\r\nCc: blink180@wirtschaftln.de\r\n/.test(mime) && /\r\nReply-To: blink180@wirtschaftln.de\r\n/.test(mime) && /Message-ID: <test123@wirtschaftln.de>/.test(mime));
check('Betreff mit Gedankenstrich ist kodiert', /\r\nSubject: =\?UTF-8\?B\?/.test(mime));
const grenze = /boundary="([^"]+)"/.exec(mime)[1];
check('multipart/mixed mit Text und PDF-Anhang, Abschluss-Grenze', mime.split('--' + grenze + '\r\n').length === 3 && mime.endsWith('--' + grenze + '--\r\n') &&
  /Content-Type: application\/pdf; name="Spielbericht_Spieltag3_Voodoo.pdf"/.test(mime) && /Content-Disposition: attachment; filename="Spielbericht_Spieltag3_Voodoo.pdf"/.test(mime));
check('Text ist Base64 und kommt lesbar zurueck', Buffer.from(/text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+\/=\r\n]+)/.exec(mime)[1].replace(/\r\n/g, ''), 'base64').toString('utf8').includes('Viele Grüße'));
check('ohne html-Feld kein HTML-Teil in mimeBauen', !/text\/html/.test(mime));
check('Anhang ist Base64 des PDFs', mime.includes(pdf.toString('base64')));
check('nur CRLF als Zeilenende', !/[^\r]\n/.test(mime));
check('ohne Rundmail-Kennung keine Listen-Kopfzeilen', !/List-Unsubscribe|Auto-Submitted/.test(mime));
const mimeInj = mimeBauen({ von: 'dart@wirtschaftln.de', an: ['Böse <a@beispiel.de>\r\nBcc: boese@beispiel.de'], betreff: 'x', text: 'x', id: 'i1', abmeldeUrl: 'https://darts.test/#konto' });
const kopfInj = mimeInj.split('\r\n\r\n')[0];
check('Zeilenumbruch in einer Adresse erzeugt keine eigene Kopfzeile, To bleibt eine 7-Bit-Zeile', !/^Bcc:/m.test(kopfInj) && kopfInj.split('\r\n').filter((z) => /^To: /.test(z)).length === 1 && /^To: [\x21-\x7e]+\r\n/m.test(mimeInj), JSON.stringify(/^To: .*$/m.exec(mimeInj)));
check('Rundmail: List-Unsubscribe und Auto-Submitted', /\r\nList-Unsubscribe: <https:\/\/darts\.test\/#konto>\r\n/.test(mimeInj) && /\r\nAuto-Submitted: auto-generated\r\n/.test(mimeInj));

/* ---------- 1b. HTML-Brief im Look der App ---------- */
console.log('Mail: HTML-Brief');
const h1 = textZuHtml('Hallo Anna,\n\nSieg <3 & fertig.\nZweite Zeile https://darts.test/x.\n\nAlle Einzel:\nKevin Bauer – Dominik Uhl  1:2\nNur eine Zeile\n\nViele Grüße\nBlink 180');
check('Absaetze, Zeilenumbruch, Escaping', (h1.match(/<p /g) || []).length === 4 && /Sieg &lt;3 &amp; fertig\.<br>Zweite Zeile/.test(h1));
check('Link anklickbar, Punkt bleibt draussen', /<a href="https:\/\/darts\.test\/x" [^>]*>darts\.test\/x<\/a>\./.test(h1));
check('Block "Alle Einzel": Tabelle, zwei Leerzeichen trennen Name und Ergebnis', /ALLE EINZEL|Alle Einzel<\/p>/.test(h1) && /<td [^>]*>Kevin Bauer – Dominik Uhl<\/td><td align="right"[^>]*>1:2<\/td>/.test(h1) && /<td colspan="2"[^>]*>Nur eine Zeile<\/td>/.test(h1));
const brief = htmlBrief({ titel: 'Sieg am 3. Spieltag', kicker: 'Unser Ligaergebnis', text: 'Hallo zusammen,\n\n9 : 7.', knopf: { text: 'Zur App', url: 'https://darts.test/?a=1&b=2' }, vorschau: 'Einzel 9:7', logoUrl: 'https://darts.test/icons/apple-touch-icon.png' });
check('Brief: Logo, Wortmarke, Kicker, Titel, Knopf mit escapter URL, Vorschau, Fuss', /<img src="https:\/\/darts\.test\/icons\/apple-touch-icon\.png"/.test(brief) && /Blink <span[^>]*>180<\/span>/.test(brief) &&
  /Unser Ligaergebnis<\/p>/.test(brief) && /<h1 [^>]*>Sieg am 3\. Spieltag<\/h1>/.test(brief) && /<a href="https:\/\/darts\.test\/\?a=1&amp;b=2" [^>]*>Zur App &rarr;<\/a>/.test(brief) &&
  /Einzel 9:7<\/div>/.test(brief) && /Benachrichtigungen\.<\/td>/.test(brief) && /#e5484d/.test(brief) && /#0d0a0b/.test(brief));
check('Brief: aussen hell mit Dunkelmodus-Regel, Karte schwarz mit blauem Schein', /color-scheme" content="light dark"/.test(brief) && /prefers-color-scheme:dark/.test(brief) && /\[data-ogsb\] \.aussen/.test(brief) && /<body class="aussen" bgcolor="#efeaea"/.test(brief) && brief.includes('radial-gradient(560px 300px at 82% -4%, rgba(64,150,195,0.26)') && /bgcolor="#141011"/.test(brief));
check('Brief ohne Knopf und mit eigenem Fuss', !/<a href/.test(htmlBrief({ titel: 'T', text: 'x', knopf: null, fuss: 'Antworten an <x>' })) && /Antworten an &lt;x&gt;<\/td>/.test(htmlBrief({ titel: 'T', text: 'x', fuss: 'Antworten an <x>' })));
check('Brief ohne Google-Fonts-Abruf', !/fonts\.googleapis|<link /.test(brief));
const briefJs = htmlBrief({ titel: 'T', text: 'x', knopf: { text: 'Klick', url: 'javascript:alert(1)' }, appUrl: 'https://darts.test' });
check('Knopf mit javascript:-Adresse zeigt auf die App, ohne appUrl gibt es keinen Knopf', /<a href="https:\/\/darts\.test" /.test(briefJs) && !/javascript:/.test(briefJs) && !/<a href/.test(htmlBrief({ titel: 'T', text: 'x', knopf: { text: 'K', url: 'data:text/html,x' } })) && /<a href="HTTP:\/\/darts\.test\/x"/.test(htmlBrief({ titel: 'T', text: 'x', knopf: { text: 'K', url: ' HTTP://darts.test/x ' } })));
check('escapeHtml', escapeHtml('<a href="x">\'&\'</a>') === '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
const mime2 = mimeBauen({ von: 'Dart-App <dart@wirtschaftln.de>', an: ['a@beispiel.de'], betreff: 'HTML', text: 'Nur Text', html: '<p>Nur HTML</p>', anhaenge: [{ name: 'a.pdf', typ: 'application/pdf', inhalt: pdf }], id: 'h1' });
const g2 = /multipart\/alternative; boundary="([^"]+)"/.exec(mime2);
check('mit HTML: multipart/alternative (Text, dann HTML) im multipart/mixed, Anhang bleibt eigener Teil', !!g2 && mime2.split('--' + /boundary="([^"]+)"/.exec(mime2)[1] + '\r\n').length === 3 &&
  mime2.split('--' + g2[1] + '\r\n').length === 3 && mime2.indexOf('text/plain') < mime2.indexOf('text/html') && mime2.includes(Buffer.from('<p>Nur HTML</p>').toString('base64')) && mime2.includes(pdf.toString('base64')));
const mime3 = mimeBauen({ von: 'dart@wirtschaftln.de', an: ['a@beispiel.de'], betreff: 'Text', text: 'Nur Text', id: 'h2' });
check('ohne HTML: wie bisher nur Text', !/multipart\/alternative|text\/html/.test(mime3));

/* ---------- 2. SMTP-Dialog gegen einen Mini-Server ---------- */
console.log('Mail: SMTP-Dialog');
const protokoll = [];
let empfangen = '';
const smtp = net.createServer(function (s) {
  let daten = false;
  s.write('220 test.local ESMTP\r\n');
  let rest = '';
  s.on('data', function (d) {
    rest += d.toString('utf8');
    let i;
    while ((i = rest.indexOf('\r\n')) >= 0) {
      const zeile = rest.slice(0, i); rest = rest.slice(i + 2);
      if (daten) {
        if (zeile === '.') { daten = false; s.write('250 2.0.0 Ok: queued as ABC123\r\n'); }
        else empfangen += zeile + '\r\n';
        continue;
      }
      protokoll.push(zeile);
      if (/^EHLO /.test(zeile)) s.write('250-test.local\r\n250-AUTH LOGIN PLAIN\r\n250 8BITMIME\r\n');
      else if (zeile === 'AUTH LOGIN') s.write('334 VXNlcm5hbWU6\r\n');
      else if (zeile === Buffer.from('brevo-user').toString('base64')) s.write('334 UGFzc3dvcmQ6\r\n');
      else if (zeile === Buffer.from('geheim').toString('base64')) s.write('235 2.7.0 Authentication successful\r\n');
      else if (/^MAIL FROM:/.test(zeile)) s.write('250 2.1.0 Ok\r\n');
      else if (/^RCPT TO:/.test(zeile)) s.write('250 2.1.5 Ok\r\n');
      else if (zeile === 'DATA') { daten = true; s.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
      else if (zeile === 'QUIT') { s.write('221 Bye\r\n'); s.end(); }
      else s.write('500 unbekannt\r\n');
    }
  });
});
await new Promise(function (r) { smtp.listen(0, '127.0.0.1', r); });
const port = smtp.address().port;
const r1 = await smtpSenden({ host: '127.0.0.1', port: port, starttls: false, user: 'brevo-user', pass: 'geheim', von: 'blink180@wirtschaftln.de', an: ['a@beispiel.de', 'b@beispiel.de'],
  daten: 'Subject: Test\r\n\r\nZeile 1\n.Punktzeile\nEnde' });
check('Dialog: EHLO, AUTH LOGIN mit Base64, MAIL FROM, zwei RCPT TO, DATA, QUIT', protokoll.join('|') === ['EHLO darts.wirtschaftln.de', 'AUTH LOGIN', Buffer.from('brevo-user').toString('base64'), Buffer.from('geheim').toString('base64'),
  'MAIL FROM:<blink180@wirtschaftln.de>', 'RCPT TO:<a@beispiel.de>', 'RCPT TO:<b@beispiel.de>', 'DATA', 'QUIT'].join('|'), protokoll.join('|'));
check('Daten: LF wird CRLF, Punktzeile verdoppelt, Antwort kommt zurueck', empfangen === 'Subject: Test\r\n\r\nZeile 1\r\n..Punktzeile\r\nEnde\r\n' && /queued as ABC123/.test(r1.antwort), JSON.stringify(empfangen));
let tlsFehler = null;
try { await smtpSenden({ host: '127.0.0.1', port: port, user: 'x', pass: 'y', von: 'a@b.de', an: ['c@d.de'], daten: 'x' }); } catch (e) { tlsFehler = e; }
check('ohne STARTTLS-Angebot bricht der Versand ab (nie Klartext zu Brevo)', !!tlsFehler && /STARTTLS/.test(tlsFehler.message));
const m2 = erstelleMailer({ user: 'brevo-user', key: 'geheim', host: '127.0.0.1', port: port, starttls: false });
protokoll.length = 0; empfangen = '';
const r2 = await m2.sende({ von: 'liga', an: ['tc@beispiel.de'], cc: ['blink180@wirtschaftln.de'], betreff: 'Hallo', text: 'Text' });
check('Mailer: Absender liga, Empfaenger plus Cc im Umschlag, Antwort gesendet', r2.gesendet && protokoll.includes('MAIL FROM:<blink180@wirtschaftln.de>') && protokoll.includes('RCPT TO:<tc@beispiel.de>') && protokoll.includes('RCPT TO:<blink180@wirtschaftln.de>') && /^From: Blink 180 <blink180@wirtschaftln.de>/m.test(empfangen));
check('Mail an Menschen: keine Listen-Kopfzeilen', !/List-Unsubscribe|Auto-Submitted/.test(empfangen));
protokoll.length = 0; empfangen = '';
await m2.sende({ von: 'liga', an: ['TC <tc@beispiel.de>', 'x@y.de\r\nBcc: boese@z.de', 'kein@mail'], betreff: 'Rundmail', text: 'Text', mitteilung: true });
check('Mitteilung: unbrauchbare Adressen fehlen in Umschlag UND Kopf, Anzeigename bleibt, Listen-Kopfzeilen dabei', protokoll.filter((z) => /^RCPT TO:/.test(z)).join() === 'RCPT TO:<tc@beispiel.de>' &&
  /^To: TC <tc@beispiel.de>\r\n/m.test(empfangen) && !/boese|Bcc:/.test(empfangen) && /^List-Unsubscribe: <https:\/\/darts\.wirtschaftln\.de\/#konto>\r\n/m.test(empfangen) && /^Auto-Submitted: auto-generated\r\n/m.test(empfangen), JSON.stringify(empfangen.split('\r\n\r\n')[0]));
const m3 = erstelleMailer({});
const r3 = await m3.sende({ von: 'app', an: ['x@beispiel.de'], betreff: 'Nichts', text: '' });
check('ohne Zugangsdaten: nicht bereit, Mail wird verworfen statt zu scheitern', !m3.bereit && r3.gesendet === false);
smtp.close();

/* ---------- 3. Erinnerungen vor dem Spieltag ---------- */
console.log('Mail: Erinnerungen vor dem Spieltag');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-mail-'));
const db = openDb(path.join(tmp, 't.db'));
const gesendet = [];
const fake = { bereit: true, absender: { liga: 'Blink 180 <blink180@wirtschaftln.de>', app: 'Dart-App <dart@wirtschaftln.de>' }, sende: async function (m) { gesendet.push(m); return { gesendet: true, id: 'x' }; } };
const liga = ladeLigaDaten(ROOT);
check('Liga-Daten laden im Server (18 Termine)', !!liga && liga.liga.termine.length === 18);
const api = createApi(db, { secureCookies: false, mailer: fake, liga: liga, appUrl: 'https://darts.test' });
const jetzt = new Date().toISOString();
const neu = db.prepare('INSERT INTO users (id, email, display_name, password_hash, hue, status, created_at, gast_konto, test, mail_erinnerung) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)');
neu.run('u_a', 'a@beispiel.de', 'Anna', hashPassword('pw'), 'aktiv', jetzt, 0, 0, 1);
neu.run('u_b', 'b@beispiel.de', 'Bert', hashPassword('pw'), 'aktiv', jetzt, 0, 0, 1);
neu.run('u_c', 'c@beispiel.de', 'Carl', hashPassword('pw'), 'aktiv', jetzt, 0, 0, 0);   // abbestellt
neu.run('u_d', 'd@beispiel.de', 'Dora', hashPassword('pw'), 'aktiv', jetzt, 1, 0, 1);   // Gast-Konto
neu.run('u_e', 'e@beispiel.de', 'Emil', hashPassword('pw'), 'gesperrt', jetzt, 0, 0, 1);
/* Carl hat die Mail abbestellt: seit der Mitteilungszentrale (018) ist das das
   Thema "Zusage" nur als Push - und ohne Push-Abo kommt dann nichts. */
api.mitteilungen.setze('u_c', 'zusage', 'push');
const st04 = liga.liga.termine.find((t) => t.id === 'st04');
db.prepare('INSERT INTO liga_zusagen (termin_id, user_id, created_at, status) VALUES (?, ?, ?, ?)').run('st04', 'u_b', jetzt, 'dabei');
const tagMinus = (iso, tage) => new Date(Date.parse(iso + 'T12:00:00Z') - tage * 86400e3).toISOString().slice(0, 10);
/* Der 4. Spieltag (10.11.) liegt frei: der 3. ist 15 Tage davor, der 5. 14 danach -
   so faellt kein anderer Spieltag in die Fenster. */
let n = await api.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 9));
check('9 Tage vorher: nichts', n === 0 && gesendet.length === 0);
n = await api.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 7));
check('7 Tage vorher (Stufe 7): nur Anna - Bert hat zugesagt, Carl abbestellt, Dora Gast, Emil gesperrt', n === 1 && gesendet.length === 1 && gesendet[0].an[0] === 'a@beispiel.de' && gesendet[0].von === 'liga');
check('die Mail nennt Spieltag, Gegner, Datum, Link und den Stand der Zusagen', /4\. Spieltag/.test(gesendet[0].betreff) && /d`Haberer 2/.test(gesendet[0].text) && /https:\/\/darts\.test/.test(gesendet[0].text) && /Bisher dabei: 1 von 4/.test(gesendet[0].text) && /Anna/.test(gesendet[0].text));
n = await api.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 6));
check('am naechsten Tag nicht nochmal (mail_log)', n === 0 && gesendet.length === 1);
n = await api.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 3));
check('3 Tage vorher: zwischen den Stufen, nichts', n === 0 && gesendet.length === 1);
n = await api.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 2));
check('2 Tage vorher (Stufe 2): Anna noch einmal', n === 1 && gesendet.length === 2 && /2 Tagen/.test(gesendet[1].text));
db.prepare('INSERT INTO liga_zusagen (termin_id, user_id, created_at, status) VALUES (?, ?, ?, ?)').run('st05', 'u_a', jetzt, 'dabei');
n = await api.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 1));
check('1 Tag vorher: Stufe 2 schon erledigt, nichts mehr', n === 0);
const ohneMailer = createApi(db, { secureCookies: false, mailer: { bereit: false }, liga: liga });
check('ohne eingerichteten Mailer passiert nichts', (await ohneMailer.mitteilungen.zusageErinnerung(tagMinus(st04.tag, 7))) === 0);
db.close();

/* Absendername des Teams (Einstellungen > Team, DRT-135): Adresse bleibt die
   feste, aus dem Namen fliegt alles, was im Kopf etwas anrichten koennte. */
const vonDatei = path.join(tmp, 'von.jsonl');
const mVon = erstelleMailer({ ausgabe: vonDatei, absenderLiga: 'Blink 180 <blink180@wirtschaftln.de>' });
await mVon.sende({ von: 'liga', vonName: 'Böse "Mannschaft"\r\nBcc: x@y.de <a@b.de>', an: ['tc@beispiel.de'], betreff: 'Test', text: 'x' });
await mVon.sende({ von: 'liga', vonName: 'Pilot Darts München', an: ['tc@beispiel.de'], betreff: 'Test', text: 'x' });
const vons = fs.readFileSync(vonDatei, 'utf8').trim().split('\n').map((z) => JSON.parse(z).von);
check('Absendername ohne Zeilenumbruch, Anfuehrungszeichen und spitze Klammern, Adresse bleibt', vons[0] === 'Böse Mannschaft Bcc x y.de a b.de <blink180@wirtschaftln.de>', vons[0]);
check('ein normaler Teamname steht unveraendert vor der Adresse', vons[1] === 'Pilot Darts München <blink180@wirtschaftln.de>', vons[1]);
const mimeVon = mimeBauen({ von: vons[0], an: ['a@b.de'], betreff: 'x', text: 'x', id: 'i' });
check('und im Kopf gibt es keine zweite Zeile Bcc', !/\r\nBcc:/i.test(mimeVon));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* egal */ }

console.log(fehler ? '\n' + fehler + ' Fehler' : '\nAlle Mail-Tests bestanden');
process.exit(fehler ? 1 : 0);
