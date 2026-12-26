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

1. Am PC an der Scheibe im Browser **`darts.wirtschaftln.de/scheibe`** öffnen. Es lädt
   `autodarts-bruecke.exe`. Datei doppelklicken, Node.js braucht es nicht.
   - Warnt Windows („Der Computer wurde durch Windows geschützt“), wähle
     „Weitere Informationen“ › „Trotzdem ausführen“. Die Datei ist nicht signiert.
2. Im Browser öffnet sich der **Einrichter** (`http://127.0.0.1:3190`). Er hakt von selbst ab, was
   erledigt ist, und zeigt, was noch fehlt:
   - **Autodarts läuft:** Fehlt es, führt der Knopf zur Download-Seite von Autodarts.
   - **Kameras erkennen die Darts:** in Autodarts anmelden, Board anlegen, die drei Kameras
     zuordnen, „Calibrate“ drücken, Erkennung starten. Steck jede Kamera an einen eigenen
     USB-Port, nicht alle an einen Hub.
   - **Wo willst du zählen?** Auf diesem Bildschirm oder auf dem Tablet.
   - **Tablet verbinden** (nur Tablet): am Tablet Einstellungen › Autodarts › „Scheibe verbinden“
     tippen und den sechsstelligen Code hier eingeben. Das Tablet zählt danach sofort.
   - **App auf diesem Bildschirm** (nur Bildschirm): einmal öffnen, anmelden, Einstellungen ›
     Autodarts › „Einschalten“. Fragt der Browser nach dem lokalen Netzwerk: Zulassen.
   - **Zugeklappt weiterlaufen** (nur Tablet, freiwillig): Der Laptop bleibt am Netzteil wach.
     „Zurückstellen“ holt die alten Energie-Einstellungen wieder.
   - **Was soll nach dem Hochfahren von selbst starten?**
     - „Alles“: Autodarts, die Brücke, die Erkennung und, wenn am Bildschirm gezählt wird, die App
       im Vollbild (Alt+F4 schließt sie).
     - „Nur die Brücke“ (Voreinstellung) oder „Nichts“.

Die Brücke hat kein Fenster. Den Einrichter öffnest du jederzeit wieder mit einem Doppelklick auf
die Datei oder über `http://127.0.0.1:3190`; dort lässt sie sich auch beenden.

**Was nicht automatisch geht:** die Windows-Anmeldung (soll der PC ohne Passwort hochfahren, stellst
du das in Windows selbst ein), Autodarts installieren und anmelden, die Kameras zuordnen.

**Linux:** `autodarts-bruecke.mjs` aus der App laden und mit Node.js (ab 18) starten:
`node autodarts-bruecke.mjs`, dann `http://127.0.0.1:3190` öffnen. Autostart und Zuklappen
stellst du dort selbst ein. Für Entwickler: `bruecke.mjs` geht mit `node bruecke.mjs` oder
`start-windows.bat`, die EXE baut `node baue-exe.mjs`.

## Auf eine neue Version bringen

Neue `autodarts-bruecke.exe` laden und doppelklicken. Sie beendet die alte, übernimmt Kopplung und
Autostart und zeigt ihre Version unten im Einrichter. Meldet sie, dass noch eine ältere läuft,
schließ deren Fenster (bis 1.5.0 schwarz, unten in der Taskleiste) und starte sie noch einmal.
Ältere Brücken zählen weiter; Trefferstellen gibt es ab 1.3.0, das Tablet ab 1.5.0, den Einrichter
ab 1.6.0.

## Jedes Mal

Hast du „Alles“ gewählt, genügt es, den PC hochzufahren. Sonst:

1. Autodarts Desktop starten und dort die Erkennung starten.
2. Startet die Brücke nicht mit Windows: Doppelklick auf **`autodarts-bruecke.exe`**.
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

1. Am Tablet anmelden, Einstellungen › Autodarts › **„Scheibe verbinden“**.
2. Den Code am PC im Einrichter eingeben (siehe „Einmal einrichten“). Das Tablet zählt sofort.

Ist die App am PC schon offen und angemeldet, geht es auch dort: Einstellungen › Autodarts ›
„Auf dem Tablet spielen“ › Einrichten, danach am Tablet „Hier zählen“.

Zum Zuklappen im Einrichter „Zugeklappt weiterlaufen“ einschalten und das Netzteil stecken lassen.
Schläft der Laptop, sind die Kameras aus.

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
| rot „Brücke nicht erreichbar“ | die Brücke läuft nicht | `autodarts-bruecke.exe` starten |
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
