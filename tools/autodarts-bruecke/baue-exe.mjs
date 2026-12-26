#!/usr/bin/env node
/*
 * Baut die Autodarts-Bruecke als eine Windows-Datei (autodarts-bruecke.exe),
 * die ohne installiertes Node.js laeuft: Node "Single Executable
 * Application" (SEA). Laeuft auf Linux, macOS und Windows, braucht Netz
 * (node.exe von nodejs.org, postject von npm) und dieselbe Node-Version wie
 * das Ziel - deshalb wird genau die node.exe zur laufenden Version geholt.
 *
 *   node tools/autodarts-bruecke/baue-exe.mjs                 nach build/bruecke/
 *   node tools/autodarts-bruecke/baue-exe.mjs --aus download  anderer Ordner
 *   node tools/autodarts-bruecke/baue-exe.mjs --ziel linux    Linux-Datei (zum Pruefen)
 *
 * Dazu das Installationsprogramm okki-autodarts-setup.exe (setup.nsi, braucht
 * makensis, Debian/Ubuntu: apt install nsis). Fehlt makensis, faellt es weg;
 * mit --setup ist das ein Fehler.
 *
 * Im Docker-Image (deploy/Dockerfile) laeuft das in einer eigenen Stufe; der
 * Server liefert das Ergebnis unter /download/autodarts-bruecke.exe aus.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const POSTJECT = 'postject@1.0.0-alpha.6';
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function arg(name, vorgabe) {
  const i = process.argv.indexOf('--' + name);
  return i < 0 || process.argv[i + 1] === undefined ? vorgabe : process.argv[i + 1];
}
const AUS = path.resolve(arg('aus', path.join(HIER, '..', '..', 'build', 'bruecke')));
const ZIEL = arg('ziel', 'win');
const ARBEIT = path.join(AUS, '.arbeit');
fs.mkdirSync(ARBEIT, { recursive: true });

/* ---------- 1. ESM -> CommonJS (SEA startet nur CommonJS) ---------- */
export function zuCommonJs(quelle) {
  let s = quelle.replace(/^#!.*\n/, '');
  s = s.replace(/^import (\w+) from '(node:[\w/]+)';$/gm, "const $1 = require('$2');");
  s = s.replace(/^import \{ ([\w, ]+) \} from '(node:[\w/]+)';$/gm, "const { $1 } = require('$2');");
  s = s.replace(/^export (function|const|let|async function) /gm, '$1 ');
  s = s.replace(/^const IST_EXE = false;/m, 'const IST_EXE = true;');
  if (/^\s*(import|export)\s/m.test(s)) throw new Error('bruecke.mjs hat ein import/export, das baue-exe.mjs nicht umschreiben kann.');
  if (!/^const IST_EXE = true;/m.test(s)) throw new Error('Marke "const IST_EXE = false;" fehlt in bruecke.mjs.');
  return s;
}

/* ---------- 2. Authenticode-Signatur der node.exe entfernen ----------
   Nach dem Einbetten stimmt sie nicht mehr; eine kaputte Signatur ist fuer
   Windows schlimmer als keine. Wie "signtool remove /s", nur ohne Windows:
   Eintrag 4 (Security) im Datenverzeichnis nullen, Zertifikat abschneiden. */
export function signaturEntfernen(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('keine PE-Datei');
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dirs = opt + (magic === 0x20b ? 112 : 96);
  const eintrag = dirs + 4 * 8;
  const off = buf.readUInt32LE(eintrag), groesse = buf.readUInt32LE(eintrag + 4);
  if (!off || !groesse) return buf;
  buf.writeUInt32LE(0, eintrag); buf.writeUInt32LE(0, eintrag + 4);
  return off + groesse >= buf.length - 8 ? buf.subarray(0, off) : buf;
}

/* ---------- 3. Ohne schwarzes Fenster ----------
   Subsystem im PE-Kopf von Konsole (3) auf Windows (2): die EXE startet
   unsichtbar, bedient wird sie ueber ihre Seite http://127.0.0.1:3190/. */
export function ohneKonsole(buf) {
  const stelle = buf.readUInt32LE(0x3c) + 24 + 68;
  if (buf.readUInt16LE(stelle) !== 3) throw new Error('unerwartetes Subsystem ' + buf.readUInt16LE(stelle));
  buf.writeUInt16LE(2, stelle);
  return buf;
}

async function laden(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function nodeBinary() {
  const v = process.version;
  if (ZIEL === 'linux') return process.execPath;
  const datei = path.join(ARBEIT, 'node-' + v + '-win-x64.exe');
  if (!fs.existsSync(datei)) {
    console.log('Lade node.exe ' + v + ' …');
    const [exe, summen] = await Promise.all([
      laden('https://nodejs.org/dist/' + v + '/win-x64/node.exe'),
      laden('https://nodejs.org/dist/' + v + '/SHASUMS256.txt')
    ]);
    const soll = (String(summen).match(/^([0-9a-f]{64})\s+win-x64\/node\.exe$/m) || [])[1];
    const ist = crypto.createHash('sha256').update(exe).digest('hex');
    if (!soll || soll !== ist) throw new Error('Prüfsumme von node.exe stimmt nicht (' + ist + ')');
    fs.writeFileSync(datei, exe);
  }
  return datei;
}

function setupBauen(exe) {
  const version = (fs.readFileSync(path.join(HIER, 'bruecke.mjs'), 'utf8').match(/^const VERSION = '([\d.]+)';/m) || [])[1];
  const aus = path.join(AUS, 'okki-autodarts-setup.exe');
  try {
    execFileSync('makensis', ['-V2', '-INPUTCHARSET', 'UTF8', '-DVERSION=' + version, '-DEXE=' + exe, '-DHIER=' + HIER, '-DAUS=' + aus, path.join(HIER, 'setup.nsi')], { stdio: 'inherit' });
    console.log('Fertig: ' + aus + ' (' + (fs.statSync(aus).size / 1048576).toFixed(1) + ' MB)');
  } catch (e) {
    if (e.code === 'ENOENT' && !process.argv.includes('--setup')) { console.log('makensis fehlt: ohne Installationsprogramm.'); return; }
    throw e.code === 'ENOENT' ? new Error('makensis fehlt (apt install nsis).') : e;
  }
}

async function main() {
  const quelle = fs.readFileSync(path.join(HIER, 'bruecke.mjs'), 'utf8');
  const cjs = path.join(ARBEIT, 'bruecke.cjs');
  fs.writeFileSync(cjs, zuCommonJs(quelle));
  const blob = path.join(ARBEIT, 'bruecke.blob');
  const konfig = path.join(ARBEIT, 'sea-config.json');
  fs.writeFileSync(konfig, JSON.stringify({ main: cjs, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
  execFileSync(process.execPath, ['--experimental-sea-config', konfig], { stdio: 'inherit' });

  const basis = await nodeBinary();
  const ziel = path.join(AUS, ZIEL === 'linux' ? 'autodarts-bruecke-linux' : 'autodarts-bruecke.exe');
  let roh = fs.readFileSync(basis);
  if (ZIEL !== 'linux') roh = ohneKonsole(signaturEntfernen(roh));
  fs.writeFileSync(ziel, roh);
  fs.chmodSync(ziel, 0o755);
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(npx, ['--yes', POSTJECT, ziel, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE, '--overwrite'],
    { stdio: 'inherit', shell: process.platform === 'win32' });
  fs.copyFileSync(path.join(HIER, 'LICENSE-autodarts-dartcounter-bridge.txt'), path.join(AUS, 'LICENSE-autodarts-dartcounter-bridge.txt'));
  fs.copyFileSync(path.join(HIER, 'bruecke.mjs'), path.join(AUS, 'autodarts-bruecke.mjs'));
  if (ZIEL !== 'linux') setupBauen(ziel);
  const mb = (fs.statSync(ziel).size / 1048576).toFixed(1);
  console.log('Fertig: ' + ziel + ' (' + mb + ' MB, Node ' + process.version + ')');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('FEHLER:', e.message || e); process.exit(1); });
}
