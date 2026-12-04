# Bereitstellen

Die App kann auf zwei Arten laufen. Beides ist gültig, such dir aus, was du brauchst.

| | **Nur Dateien** | **Mit Server** |
|---|---|---|
| Was nötig ist | irgendein Webserver | Docker auf einem kleinen VPS |
| Accounts | nein | ja, Anmeldung per Einladungscode |
| Statistik | nur auf dem Gerät, das mitschreibt | bei jedem unter seinem Namen |
| Offline | vollständig | vollständig (Spiele werden nachgereicht) |

Der Spielbetrieb ist in beiden Fällen identisch – die Kontoschicht (`js/auth.js`,
`js/sync.js`) schaltet sich still ab, wenn kein Server antwortet.

---

# Variante A: nur Dateien

Kein Build, kein Node zur Laufzeit, keine Datenbank.

```bash
# auf dem Server
git clone https://github.com/JuliusKlinzer/Dart-app-.git /var/www/darts
cd /var/www/darts && git pull   # später aktualisieren
```

Gebraucht werden `index.html`, `webseite.html`, `live.html`, `impressum.html`, `datenschutz.html`, `css/`, `js/`, `icons/`,
`fonts/`, `manifest.webmanifest` und `sw.js`. Der Node-Server liefert unter `/` die
öffentliche Webseite aus, die App liegt unter `/index.html`; ein reiner Dateiserver
müsste `webseite.html` als Index nehmen.

**HTTPS ist Pflicht**, sonst funktionieren Service Worker und damit der
Offline-Betrieb nicht (Ausnahme: `localhost`).

Caddy:

```
darts.deine-domain.de {
    root * /var/www/darts
    file_server
    encode gzip
}
```

nginx:

```nginx
server {
    listen 80;
    server_name darts.deine-domain.de;
    root /var/www/darts;
    index index.html;

    # Der Service Worker darf nicht im Browser-Cache festhängen,
    # sonst sehen die Geräte Updates erst viel später.
    location = /sw.js {
        add_header Cache-Control "no-cache";
    }
}
```

Danach `certbot --nginx -d darts.deine-domain.de`.

**GitHub Pages** tut es genauso: Repo-Einstellungen → Pages → Branch wählen.
Die App läuft dann unter `https://juliusklinzer.github.io/Dart-app-/`.
Der Konto-Knopf bleibt dabei unsichtbar – dort steht kein Server dahinter.

---

# Variante B: mit Server (darts.wirtschaftln.de)

Läuft auf demselben Hetzner-VPS wie Wirtschaftln (CPX12), nach demselben
Muster wie das Firmengolf-Staging: eigener Container am
gemeinsamen `edge`-Netz, **kein veröffentlichter Port**, der Wirtschaftln-Caddy
ist der einzige Eingang.

Harte Regel wie dort: **Wirtschaftln darf nichts merken.**

**Server-Adresse:** Die IP steht bewusst nicht im Repo. Sie liegt lokal in
`.env` im Repo-Wurzelverzeichnis (Vorlage: [`.env.example`](.env.example)),
`deploy/deploy.sh` liest sie von dort. Für die Befehle in dieser Anleitung
einmal pro Terminal setzen:

```bash
export DARTS_SERVER="$(grep '^DARTS_SERVER=' .env | cut -d= -f2-)"   # z. B. root@<server-ip>
```

### Wo Darts und Wirtschaftln sich berühren – und wo nicht

| | getrennt? | warum |
|---|---|---|
| Container, Images | ja | eigenes Compose-Projekt `dart-turnier`; `--remove-orphans` wirkt nur innerhalb davon |
| Datenbank | ja | eigenes Volume `darts-data`, eigene SQLite-Datei |
| Ports | ja | Darts veröffentlicht **keinen** Port, erreichbar nur über das `edge`-Netz |
| Aufräumen nach dem Deploy | ja | `deploy.sh` löscht nur eigene verwaiste Images, kein hostweites `image prune` |
| **Caddy-Konfiguration** | **nein** | ein Site-Block im Wirtschaftln-Caddyfile – deshalb von Hand (Schritt 4) |
| **DNS-Namen im `edge`-Netz** | **nein** | Docker vergibt den *Dienstnamen* als Alias – siehe Warnung unten |
| **Arbeitsspeicher** | **nein** | 2 GB für alles; darum `mem_limit: 320m` und `cpu_shares: 512` |

Die drei unteren Zeilen sind die, auf die es ankommt.

**DNS-Namen — der Fallstrick, der uns am 24.08.2026 erwischt hat.** Docker
Compose vergibt den **Dienstnamen** als DNS-Alias auf *jedem* Netz, dem der
Dienst beitritt. Der Darts-Dienst hieß zuerst `app` – genauso wie der von
Wirtschaftln. Damit zeigte `app` im gemeinsamen `edge`-Netz plötzlich auf den
Darts-Container, der Wirtschaftln-Caddy landete dort auf Port 3000 (wo nichts
lauscht), und wirtschaftln.de lieferte rund eine Minute lang `502`.

Der Dienst heißt jetzt `darts`. **Vor jedem neuen Dienst am `edge`-Netz prüfen,
welche Namen schon belegt sind:**

```bash
ssh "$DARTS_SERVER" "docker network inspect edge --format '{{range .Containers}}{{.Name}} {{end}}'"
# und gegenprüfen, wohin ein Name aus Caddys Sicht zeigt:
ssh "$DARTS_SERVER" "docker exec wirtschaftln-caddy-1 getent hosts app"
```

Belegt sind derzeit: `app`, `caddy` (Wirtschaftln) · `api`, `web`, `fg-api`,
`fg-web` (Firmengolf-Staging) · `darts`, `darts-app` (uns).

**Caddy**: Der Block wird per `caddy reload` eingespielt, nicht per Neustart.
Bei einem Syntaxfehler behält Caddy die alte Konfiguration – trotzdem vorher
`caddy validate` laufen lassen, das kostet zwei Sekunden.

**SSE (Online-Spiel, Kamera-Kopplung)**: `/api/live/<id>/strom` (Online-Spiel)
und – nur mit `DARTS_KAMERA=1` – `/api/kamera/.../strom` sind Dauerströme
(Server-Sent Events). Caddy puffert `text/event-stream` von Haus aus nicht,
und der Server schickt alle 25 s ein Lebenszeichen gegen Idle-Timeouts.
Sollte der Strom hinter dem Proxy trotzdem abreißen oder verzögert ankommen
(`encode gzip zstd` im Site-Block), im Site-Block `reverse_proxy` ein
`flush_interval -1` ergänzen. Beim nächsten Deploy einmal real prüfen: ein
Online-Spiel auf zwei Handys, eine Aufnahme eintragen – sie muss beim anderen
sofort erscheinen, nicht erst nach Sekunden.

**Speicher**: Wirtschaftln hat in seiner Compose-Datei **kein** Limit gesetzt,
läuft also unbegrenzt. Darts ist auf 320 MB gedeckelt und kann folglich nicht
derjenige sein, der die Kiste vollmacht. (320 statt früher 200 MB: seit dem
28.09.2026 rechnen Passwort-Hashes mit scrypt N = 2^17, das braucht beim
Anmelden für einen Augenblick 128 MB.) Zusammen mit dem Firmengolf-Staging
(900 MB an Limits) sind rund 1,2 GB gebunden, der Rest bleibt Wirtschaftln und
dem Betriebssystem. Das passt, ist aber die Stelle, die man nach dem ersten
Deploy anschaut:

```bash
ssh "$DARTS_SERVER" "docker stats --no-stream; free -m"
```

Wird es eng, ist der erste Hebel das Firmengolf-Staging – das ist Wegwerf-Testware,
Wirtschaftln und Darts sind es nicht.

## Was dahinter steckt

Ein einziger Node-Prozess (`server/main.mjs`) liefert die Seite **und** die API
aus. Keine Laufzeit-Abhängigkeiten: SQLite steckt in der Laufzeit (`node:sqlite`,
ohne Startflag ab Node 22.13 – darum `engines >=22.13` in beiden `package.json`),
Passwörter macht `node:crypto`.

Der Server kennt **keine Dart-Regeln**. Er nimmt fertige Spiele als JSON
entgegen, merkt sich wer mitgespielt hat, und gibt sie wieder heraus.
Gerechnet wird weiterhin im Browser aus den gespeicherten Würfen.

## Einmalige Einrichtung

**1. DNS.** Die Zone `wirtschaftln.de` liegt bei Hetzner (Nameserver
`ns1.your-server.de`, `ns.second-ns.com`, `ns3.second-ns.de`) — je nach Account
unter **robot.hetzner.com → DNS** oder in der **DNS-Console (dns.hetzner.com)**.

| Typ | Name | Wert |
|---|---|---|
| `A` | `darts` | `<server-ip>` (IPv4 des VPS, siehe Hetzner-Konsole) |
| `AAAA` *(optional)* | `darts` | `<server-ipv6>` |

Nur `darts` ins Namensfeld, nicht `darts.wirtschaftln.de` — die Maske hängt die
Zone selbst an, sonst entsteht `darts.wirtschaftln.de.wirtschaftln.de`.

Prüfen, bevor es weitergeht:

```bash
nslookup darts.wirtschaftln.de 8.8.8.8   # muss die Server-IP zeigen
```

Caddy holt das Zertifikat danach selbst. Ein Wildcard-Eintrag existiert nicht
(Stand 24.08.2026), es funkt also nichts dazwischen.

**2. Einladungscode festlegen.**

```bash
npm run invite                  # würfelt einen Code
npm run invite -- dartabend26   # oder einen eigenen
```

Der Code geht an die Kollegen, der ausgegebene Hash auf den Server:

```bash
ssh "$DARTS_SERVER" "mkdir -p /opt/dart-turnier"
# deploy/env.example als Vorlage, dann:
ssh "$DARTS_SERVER" "nano /opt/dart-turnier/.env"
```

Den Klartext-Code irgendwo notieren – aus dem Hash lässt er sich nicht
zurückrechnen.

Seit Oktober 2026 braucht den Code im Alltag kaum noch jemand abzutippen:
Mitglieder laden aus dem Gast-Dialog heraus per **Einladungs-Link** ein (QR-Code
oder Teilen). Der Link trägt ein einmaliges Token (Tabelle `einladungen`,
Migration 014, läuft beim Start automatisch), gilt sieben Tage und legt je nach
Wahl ein Gast-Konto oder ein Vereinsmitglied an – der Code selbst bleibt auf dem
Server.

Weitere Werte in derselben Datei (Vorlage `deploy/env.example`; Pflicht sind
nur der Einladungs-Hash und – für Mail und Push – die Brevo- und VAPID-Zeilen):

| Variable | Vorgabe | Wirkung |
|---|---|---|
| `DARTS_INVITE_HASH` | – (Pflicht) | Hash des Einladungscodes aus `npm run invite`. |
| `DARTS_GAST_INVITE_HASH` | leer | zweiter Code für Gast-Konten (kein Ligaspieler). Leer = keine Gast-Registrierung per Code; Einladungs-Links aus der App gehen trotzdem. |
| `BREVO_SMTP_USER`, `BREVO_SMTP_KEY` | leer | Brevo-SMTP-Zugang. Ohne beide verschickt die App keine Mails. |
| `DARTS_MAIL_LIGA` | `Blink 180 <blink180@wirtschaftln.de>` | Absender für Spielberichte und Spieltag-Erinnerungen. |
| `DARTS_MAIL_APP` | `Okki Liga <dart@wirtschaftln.de>` | Absender für alles Allgemeine (Anzeigename seit 04.12.2026 „Okki Liga“; steht in der .env des Servers ein eigener Wert, gilt der); die Adresse ist auch der VAPID-Kontakt. |
| `DARTS_APP_URL` | `https://darts.wirtschaftln.de` | Adresse der App in Mails und Push (Links, Logo). |
| `DARTS_VAPID_PUBLIC`, `DARTS_VAPID_PRIVATE` | leer | Schlüsselpaar für Web Push aus `node server/scripts/vapid.mjs`. Ohne beide keine Push-Mitteilungen; ein neues Paar heißt: alle Geräte schalten Push neu ein. |
| `DARTS_KAMERA=1` | aus | schaltet das Kamera-Relay (Projekt Linse) ein – die Routen brauchen keine Anmeldung und bleiben aus, solange `js/kamera.js` nicht geladen wird. |
| `DARTS_KONTINGENT_SPIELE` | 200 | Tagesgrenze gespeicherter Spiele je Konto (nur für Tests gedacht). |
| `DARTS_KONTINGENT_LIVE` | 5000 | Tagesgrenze der Live-Schreibvorgänge je Konto (nur für Tests gedacht). |
| `DARTS_CLAIM_FRIST_MS` | 600000 (10 min) | Frist ohne Lebenszeichen, nach der ein geteiltes Einzel als hängengeblieben gilt und ein anderes iPad übernehmen darf (die Tests setzen 3000). |
| `DARTS_SSE_PULS_MS` | 25000 | Keepalive-Takt des Live-Stroms (SSE). |
| `DARTS_BACKUP_DIR` | `/data/backups` (neben der DB) | Ordner für die Stände von `server/scripts/backup.mjs` im Container. |
| `DARTS_LIGA_IMPORT` | an bei `NODE_ENV=production` | Stündlicher Abgleich mit steeldart-muenchen.de (`server/lib/liga.mjs`): neue Ergebnisse landen als `liga-sdm.js` neben der Datenbank (`/data`) und werden statt der Repo-Fassung ausgeliefert. `1` erzwingt (auch lokal), `0` verbietet. |
| `DARTS_LIGA_IMPORT_MIN` | `60` | Takt des Abgleichs in Minuten. |
| `DARTS_MAIL_AUSGABE` | leer | Nur Tests und lokales Probieren: Mails als JSON-Zeilen in diese Datei schreiben statt zu Brevo (der Mailer gilt dann als eingerichtet). Nie auf dem Server setzen. |
| `DARTS_BACKUP_OFFSITE` | leer | rsync-Ziel für die zweite Kopie der Sicherung, gelesen von `backup.sh` auf dem Host (siehe Backup). |
| `DARTS_DEMO_PASSWORT` | zufällig | gemeinsames Passwort der Demo-Konten aus `server/scripts/demo.mjs`; nur das Skript liest es. |
| `PORT`, `HOST`, `DARTS_DB`, `DARTS_TRUST_PROXY`, `DARTS_SECURE_COOKIES`, `NODE_ENV` | von `compose.yml` gesetzt | Port 3002, Adresse 0.0.0.0, Datenbank `/data/darts.db`, X-Forwarded-For von Caddy glauben, Session-Cookie nur über HTTPS, Produktion. Nicht in die `.env` – `compose.yml` setzt sie fest; lokal (`node server/main.mjs`) gelten die Vorgaben 3002 / `server/data/darts.db` / Cookies ohne Secure. |

**3. Deployen.**

```bash
bash deploy/deploy.sh
```

Das Skript baut lokal (der 2-GB-Server baut nie selbst), lässt vorher alle
Suiten laufen (`node tests/alle.mjs`: Checkout-Engine, Liga-Daten, Mail,
Mitteilungen, Browser gegen `index.html`, dann das frisch gebaute
`dart-turnier.html`, Server-API, Konto mit zwei Geräten – Abbruch beim ersten
Fehler; `DARTS_SKIP_TESTS=1` überspringt sie laut und bewusst), schiebt das
Image per SSH rüber und macht eine Rauchprobe. Bis hierher
ist Wirtschaftln nicht angefasst worden — der Container läuft, ist aber von
außen noch nicht erreichbar.

**4. Caddy — der einzige Schritt, der Wirtschaftln berührt.**

Der Site-Block liegt fertig in [`deploy/Caddyfile.snippet`](deploy/Caddyfile.snippet),
**bewusst nicht** automatisch eingetragen: der Wirtschaftln-Caddy ist der einzige
Eingang für `wirtschaftln.de`, eine kaputte Konfiguration nimmt die Seite mit.

Den Block ans Ende von `Wirtschaftln/deploy/Caddyfile` anfügen, hochladen — und
**vor** dem Neuladen prüfen:

```bash
cd ~/projects/Wirtschaftln
rsync -az --exclude node_modules --exclude .next --exclude 'app/data' \
  --exclude .git --exclude 'deploy/.env' ./ "$DARTS_SERVER":/opt/wirtschaftln/

# Erst validieren …
ssh "$DARTS_SERVER" "cd /opt/wirtschaftln && \
  docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile"

# … und nur bei "Valid configuration" neu laden:
ssh "$DARTS_SERVER" "cd /opt/wirtschaftln && \
  docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile"
```

`caddy reload` tauscht die Konfiguration im laufenden Betrieb — kein Neustart,
keine Unterbrechung für Wirtschaftln. Bei einem Fehler behält Caddy die alte
Konfiguration und die Seite bleibt oben.

Reihenfolge einhalten: DNS (Schritt 1) vor dem Caddy-Block, sonst versucht Caddy
im Minutentakt vergeblich ein Zertifikat zu holen. Wirtschaftln läuft dabei
weiter — Caddy behandelt Zertifikate je Site getrennt — aber die Logs sind dann
unbrauchbar.

## Updates einspielen

```bash
bash deploy/deploy.sh
```

Migrationen laufen beim Start automatisch, jede `.sql`-Datei genau einmal
(Bookkeeping in `migrations`). Die Datenbank liegt im Volume `darts-data` und
übersteht jedes Redeploy.

Bei Änderungen an `css/`, `js/` oder `index.html`: **`CACHE` in `sw.js`
hochzählen** (`v2`, `v3`, …), sonst bekommen installierte Geräte das Update nie.

## Testkonten

Zum Ausprobieren nach einem Deploy gibt es Testkonten (`users.test = 1`) – derzeit
„Test Eins“ und „Test Zwei“, von Migration `009_testkonten.sql` markiert. Sie und
jedes Spiel mit ihrer Beteiligung bekommt nur, wer `users.sieht_test = 1` hat
(derzeit nur Julius). Alle anderen Geräte kennen die Testspieler nicht, ihre
Spiele laufen dort nie ein; frühere Testspiele hat die Migration als Grabsteine
zurückgezogen, sie verschwinden beim nächsten Abgleich überall. Auf dem Gerät des
Testers zählen Testspiele in keine Statistik (Marke „Test“ in der Spielerliste).

```bash
# weiteres Testkonto markieren / Marke entfernen
ssh "$DARTS_SERVER" "cd /opt/dart-turnier && docker compose -f compose.yml exec darts    node server/scripts/testkonto.mjs test3@blink180.de"          # --aus nimmt sie zurück
# jemandem die Testkonten zeigen
ssh "$DARTS_SERVER" "cd /opt/dart-turnier && docker compose -f compose.yml exec darts    node server/scripts/testkonto.mjs --sieht kollege@example.de"
```

Bisherige Spiele eines frisch markierten Kontos bleiben stehen – die zieht bei
Bedarf `server/scripts/spiel-zurueckziehen.mjs` zurück.

## Kassenwart

Eintragen darf im Kassenbuch jeder Angemeldete; ändern, fremde Buchungen löschen
und einstellen darf nur, wer die Rolle `kassenwart` hat (Migration 011 setzt sie
für Lenas und Julius). Weitere Kassenwarte oder Entzug der Rolle:

```bash
ssh "$DARTS_SERVER" "cd /opt/dart-turnier && docker compose -f compose.yml exec darts \
   node server/scripts/kassenwart.mjs kollege@example.de"          # --aus nimmt die Rolle
```

Kassenjahr, Anfangsbestand, Beitragshöhe und PayPal-Link liegen in der Tabelle
`kasse_konfig`; Jahr und Anfangsbestand stellt der Kassenwart in der App ein.

## Passwort vergessen

Es werden keine Mails verschickt – das läuft über dich:

```bash
ssh "$DARTS_SERVER" \
  "cd /opt/dart-turnier && docker compose -f compose.yml exec darts \
   node server/scripts/reset-password.mjs kollege@example.de neuesPasswort2026"
```

Alle Geräte dieses Kontos werden dabei abgemeldet.

## Backup

Die SQLite-Datei läuft im WAL-Modus – **nie** roh kopieren.
`server/scripts/backup.mjs` nutzt `VACUUM INTO` und behält die letzten 14
Stände unter `/data/backups` im Volume. Profilbilder liegen als Data-URLs mit in
der Datenbank, sind also automatisch mitgesichert.

Das Volume allein ist keine Sicherung: stirbt der Server, ist beides weg.
Deshalb gibt es [`deploy/backup.sh`](deploy/backup.sh) für den **Host** (das
Deploy legt es nach `/opt/dart-turnier/backup.sh`). Es

1. lässt `backup.mjs` im Container laufen,
2. spiegelt die Stände nach `/opt/dart-turnier/backups-lokal`,
3. kopiert sie per `rsync` auf einen **zweiten Rechner**, wenn in
   `/opt/dart-turnier/.env` `DARTS_BACKUP_OFFSITE` steht (z. B.
   `backup@nas.example.de:/volume1/darts/`). Der Server braucht dafür einen
   SSH-Schlüssel ohne Passphrase, der auf dem Ziel eingetragen ist.

Einrichten, einmalig auf dem Server:

```bash
ssh "$DARTS_SERVER"
crontab -e
# Zeile ergänzen – täglich 04:30:
30 4 * * * /opt/dart-turnier/backup.sh >> /opt/dart-turnier/backup.log 2>&1
# einmal von Hand laufen lassen und das Log ansehen:
/opt/dart-turnier/backup.sh && tail /opt/dart-turnier/backup.log
```

Eine alte Crontab-Zeile mit `docker cp darts-app:/data/backups ./backups-offsite`
bitte ersetzen – sie legte bei jedem Lauf einen weiteren Unterordner an.

### Wiederherstellen

Ein Stand ist eine vollständige SQLite-Datei (`darts-JJJJ-MM-TTTHH-MM-SS.db`).
Zurückspielen, auf dem Server:

```bash
cd /opt/dart-turnier
ls backups-lokal/                          # gewünschten Stand aussuchen
STAND=darts-2026-09-28T04-30-00.db         # ← anpassen

# 1. Anhalten – nur Darts, Wirtschaftln läuft weiter.
docker compose -f compose.yml down

# 2. Im Volume: aktuellen Stand beiseitelegen, WAL-Reste weg, Sicherung rein.
#    Der Wegwerf-Container sieht das Volume unter /data und die Sicherung unter /b.
docker run --rm -v dart-turnier_darts-data:/data -v "$PWD/backups-lokal":/b:ro alpine sh -c "
  cp /data/darts.db /data/darts.db.vor-restore-\$(date +%Y%m%d%H%M) &&
  rm -f /data/darts.db-wal /data/darts.db-shm &&
  cp /b/$STAND /data/darts.db &&
  chown 1000:1000 /data/darts.db"

# 3. Wieder starten und prüfen.
docker compose -f compose.yml up -d
sleep 4 && docker exec darts-app node -e "fetch('http://127.0.0.1:3002/api/ping').then(r=>console.log('ping', r.status))"
```

Danach in der App anmelden und „Jetzt abgleichen" antippen. Geräte, die nach
dem Sicherungszeitpunkt noch Spiele hochgeladen hatten, schicken sie **nicht**
von selbst noch einmal – die stehen dort als „oben" markiert. Die Spiele sind
auf den Geräten aber vorhanden; im Zweifel ist der Stand vom Vorabend das
kleinere Übel.

**Einmal üben**, ohne den Server anzufassen – einen Stand lokal öffnen:

```bash
scp "$DARTS_SERVER":/opt/dart-turnier/backups-lokal/darts-*.db /tmp/probe.db   # einen Stand holen
DARTS_DB=/tmp/probe.db DARTS_INVITE_HASH=x npm run server
# http://localhost:3002 → mit dem eigenen Konto anmelden, Spiele und Kasse ansehen
```

## Nach jedem Deploy kurz prüfen

1. `docker compose -f /opt/dart-turnier/compose.yml ps` → `darts-app` ist `Up (healthy)`
2. `docker stats --no-stream` → bleibt Luft für Wirtschaftln?
3. https://darts.wirtschaftln.de öffnen → Seite lädt, TLS-Schloss ok
4. Anmelden → Konto-Bildschirm zeigt den eigenen Namen
5. „Jetzt abgleichen" antippen → „Alles auf dem neuesten Stand."
6. https://wirtschaftln.de öffnen → läuft unverändert

## Darts wieder abschalten

Falls die Kiste doch zu eng wird oder etwas klemmt – in dieser Reihenfolge,
Wirtschaftln merkt davon nichts:

```bash
# 1. Container stoppen. Das Volume mit der Datenbank bleibt.
ssh "$DARTS_SERVER" "cd /opt/dart-turnier && docker compose -f compose.yml down"

# 2. Site-Block aus Wirtschaftln/deploy/Caddyfile entfernen, hochladen, prüfen, neu laden
ssh "$DARTS_SERVER" "cd /opt/wirtschaftln && \
  docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile && \
  docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile"
```

Damit ist der Zustand von vorher wiederhergestellt. Die Spieldaten liegen
weiterhin im Volume `dart-turnier_darts-data` und auf jedem Gerät im
`localStorage` – die App läuft dort einfach wieder als lokale App weiter.
Erst `docker volume rm dart-turnier_darts-data` wirft die Serverdaten weg.

## Lokal entwickeln

```bash
npm run invite -- testcode123
DARTS_INVITE_HASH='<der ausgegebene Hash>' npm run server
# http://localhost:3002
```

Cookies sind lokal ohne `Secure` gesetzt, sonst käme die Session über
`http://` nie beim Browser an.

> Unter WSL: den Server **innerhalb** von WSL starten. Über den
> `\\wsl.localhost`-Netzwerkpfad von Windows aus scheitert SQLite am
> Dateisperren (SMB), die Datenbank meldet dann „database is locked".

---

## Auf den Geräten einrichten

Jeder öffnet die Adresse einmal im Browser und wählt im Teilen-Menü
**„Zum Home-Bildschirm"**. Danach startet die App ohne Browserleiste, mit
eigenem Icon, und funktioniert auch ohne Netz.

Wichtig: **Immer dieselbe Adresse benutzen.** Der lokale Spielstand hängt am
Browser und damit an der Adresse – wer mal über die eine und mal über eine
andere URL spielt, hat zwei getrennte Bestände. Bei Variante B gleichen sich
die abgeschlossenen Spiele über den Account zwar wieder ab, das laufende
Turnier aber nicht.
