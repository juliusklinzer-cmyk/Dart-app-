# Autodarts an die Dart-App anschließen (Windows- oder Linux-PC)

Autodarts erkennt die Darts mit den drei Kameras. Die Brücke liest jeden erkannten
Dart sofort aus und gibt ihn an die App im Browser weiter, die ihn wie einen Tipp
bucht. Normalerweise läuft alles auf demselben PC an der Scheibe, die App im Browser auf
diesem PC. Soll der PC zu bleiben, zählt stattdessen ein Tablet (siehe „Auf dem Tablet
spielen“). Die Kameras und Autodarts brauchen in beiden Fällen den PC.

```
Kameras ──USB──> Autodarts Desktop ──(127.0.0.1:3180)──> Brücke ──(127.0.0.1:3190)──> App im Browser
```

Ein Mac geht nicht: Autodarts Desktop gibt es nur für Windows und Linux.

## Einmal einrichten

1. **Autodarts Desktop** von autodarts.io installieren und starten.
   - Steck jede Kamera an einen eigenen USB-Port am PC, nicht alle an einen Hub.
     Windows macht sonst bei mehreren Kameras Ärger.
   - Anmelden, Board anlegen, dann bei „Set up cameras“ die drei „USB Camera“
     zuordnen und „Calibrate“ tippen, bis alle drei Rahmen grün sind.
2. **Die App** in Chrome oder Edge auf diesem PC öffnen (`https://darts.wirtschaftln.de/index.html`),
   anmelden, Einstellungen › **Autodarts**.
3. Dort **„Brücke herunterladen (Windows)“** tippen und die Datei
   `autodarts-bruecke.exe` doppelklicken. Node.js braucht es nicht.
   - Warnt Windows („Der Computer wurde durch Windows geschützt“), wähle
     „Weitere Informationen“ › „Trotzdem ausführen“. Die Datei ist nicht signiert.
   - Im schwarzen Fenster fragt die Brücke einmal: „Soll die Brücke ab jetzt mit
     Windows starten?“ Mit **J** und Enter startet sie ab jetzt nach dem Anmelden von
     selbst, klein unten in der Taskleiste. Umschalten geht später in der App
     (Einstellungen › Autodarts › „Mit Windows starten“).
   - Linux: In der App `autodarts-bruecke.mjs` laden und mit Node.js (ab 18) starten:
     `node autodarts-bruecke.mjs`.
   - Für Entwickler: `bruecke.mjs` aus diesem Ordner mit `node bruecke.mjs` oder
     `start-windows.bat` geht weiter. Die EXE baut `node baue-exe.mjs`.

## Auf eine neue Version bringen

Seit **1.1.0** (29.11.2026) schickt die Brücke zu jedem Dart auch die Stelle, an der er
steckt. Daraus rechnet die App die Autodarts-Statistik (Heatmap, Abstand, Streuung,
Tendenz) und setzt im Dartvergleich die Darts an ihre echte Stelle. Zum Aktualisieren das
Fenster der Brücke schließen, die neue `autodarts-bruecke.exe` aus der App laden und
doppelklicken (läuft der Autostart, zieht sie die Kopie dafür gleich mit). Steht im
Fenster 1.5.0, passt es (1.5.0 braucht es nur fürs Tablet). Erst 1.3.0 liest die Stelle so, wie Autodarts Desktop sie liefert
(`coordsX`/`coordsY`), und kann Autodarts aus der App neu starten und kalibrieren. Ältere
Brücken zählen weiter, nur ohne Stellen.

## Jedes Mal

1. Autodarts Desktop starten und dort die Erkennung starten.
2. Startet die Brücke nicht mit Windows: Doppelklick auf **`autodarts-bruecke.exe`**.
   Im schwarzen Fenster steht dann:
   - `Autodarts-Brücke 1.5.0 auf http://127.0.0.1:3190, Quelle http://127.0.0.1:3180`
   - wenige Augenblicke später `Board Manager verbunden`
   - danach bei jedem Wurf eine Zeile wie `dart T20 (1. Dart)`

   Lass das Fenster offen.
3. In **Chrome oder Edge** die App öffnen und wie immer anmelden.
4. Einstellungen › **Autodarts** (oder im Startbild bei „Eingabe“ Autodarts wählen)
   zeigt vier Schritte (Brücke läuft, Autodarts verbunden, Erkennung läuft
   und ist kalibriert, Testwurf erkannt). Sind alle grün, **„Einschalten“** tippen.
   - Der Browser fragt beim ersten Mal, ob die Seite auf Geräte im lokalen
     Netzwerk bzw. auf Apps auf diesem Gerät zugreifen darf. Wähle **Zulassen**.
   - Aus Versehen „Blockieren“ gedrückt? Dann auf das Schloss links in der
     Adresszeile, „Website-Einstellungen“, den Punkt „Lokales Netzwerk“ bzw.
     „Apps auf diesem Gerät“ auf „Zulassen“ stellen und die Seite neu laden.
   - Eingeschaltet steht bei „Eingabe“ nur noch **Autodarts**: jedes Spiel an diesem
     Gerät zählt über die Kameras, oben steht der Zustand (grün „Autodarts bereit“).
5. Spiel starten wie immer und werfen.
   - Jeder Dart wird sofort gebucht.
   - Ziehst du die Darts, bevor drei erkannt waren, weil einer herausgefallen ist,
     zählen die fehlenden als daneben.
   - Falsch erkannt? Korrigiere wie gewohnt mit ← und tippe dann den richtigen
     Dart. Ist die Aufnahme schon gebucht, nimmt ← in X01 die ganze Aufnahme zurück.
   - Nach einem Bust oder Finish bucht die App weitere Darts derselben Aufnahme
     nicht mehr. Ein kurzer Hinweis sagt das.
   - Darts, die du wirfst, während ein Dialog offen ist, etwa „Leg gewonnen“,
     warten. Sie werden gebucht, sobald der Dialog zu ist.
   - Lass nur **ein** Browserfenster mit der App offen. Jedes offene Fenster bucht
     mit, auch wenn Autodarts darüber liegt.

## Auf dem Tablet spielen (ab Brücke 1.5.0)

Der PC an der Scheibe erkennt nur noch die Darts, gezählt und angezeigt wird auf dem Tablet.
Beide Geräte brauchen Internet und dasselbe Konto, das gleiche WLAN ist nicht nötig. Ohne diese
Einrichtung bleibt alles wie oben beschrieben.

1. Am PC in der App: Einstellungen › Autodarts › **„Auf dem Tablet spielen“ › Einrichten**.
   Danach kann der Browser am PC zu. Autodarts Desktop und die Brücke müssen laufen, am besten
   beide mit Windows starten.
2. Am Tablet mit demselben Konto anmelden, Einstellungen › Autodarts, bei der Scheibe
   **„Hier zählen“** tippen. Oben steht „Autodarts bereit“.
3. Laptop zuklappen: vorher in Windows (Systemsteuerung › Energieoptionen › „Auswählen, was
   beim Zuklappen des Computers geschehen soll“) **„Nichts unternehmen“** wählen, Energie sparen
   auf „Nie“ stellen und das Netzteil anstecken. Schläft der Laptop, sind die Kameras aus.

Es zählt immer nur ein Gerät. Tippt ein zweites „Hier zählen“, übernimmt es, und das erste
zeigt „Ein anderes Gerät zählt“. War die Verbindung länger als 45 Sekunden weg, werden Darts von
davor nicht mehr gebucht; das Tablet sagt, wie viele fehlen. Trennen geht am PC („Trennen“) oder
am Tablet („Ausschalten“, dann „Entfernen“).

## Ohne Kameras ausprobieren

Doppelklick auf **`start-demo-windows.bat`**. Dort tippst du die Darts selbst ein
und drückst jeweils Enter:

| Eingabe | Bedeutung |
|---|---|
| `T20`, `D16`, `S5` | ein Feld |
| `25` | Single Bull |
| `BULL` | Bullseye |
| `M` | daneben |
| `x` | Darts ziehen |

In der App erscheinen die Darts genauso wie später von den Kameras.

## Was der Zustand oben bedeutet (nur wenn eingeschaltet)

| Anzeige | Bedeutung | Was tun |
|---|---|---|
| rot „Brücke nicht erreichbar“ | das schwarze Fenster läuft nicht | `autodarts-bruecke.exe` starten |
| gelb „Autodarts nicht verbunden“ | Autodarts Desktop läuft nicht | Autodarts starten |
| gelb „Erkennung gestoppt“ | die Erkennung ist aus | in Autodarts die Erkennung starten |
| gelb „Pfeile ziehen“ | Autodarts wartet auf das Ziehen | Darts ziehen |
| grün „Autodarts bereit“ | alles gut | werfen |

Hakt etwas, tippe `http://127.0.0.1:3190/status` in die Adresszeile des Browsers.
Dort stehen die letzten Ereignisse als Text. Kopier den Inhalt und schick ihn an
den, der die App betreut.

Die Adresse der Brücke in der Karte bleibt `http://127.0.0.1:3190`. Andere Adressen
lässt die App aus Sicherheitsgründen nicht zu.

## Wenn keine Darts ankommen

Geprüft am 25.11.2026 mit Autodarts Desktop 2.1.1: Die Würfe kommen lokal an. Sollte
eine spätere Version sie nicht mehr ausliefern, steht in
der Karte, die beim Antippen des Punkts aufgeht: „Board meldet Würfe, aber ohne
Liste“. Sag mir dann Bescheid. Der Plan B ist dann der Weg über die
Autodarts-Cloud mit dem fertigen Werkzeug darts-caller, das sich mit deinem
Konto anmeldet.
