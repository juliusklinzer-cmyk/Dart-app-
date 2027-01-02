# 🎯 Blink 180 – Dart Turnier

Schnelle Dart-App für den Abend mit der Mannschaft: X01-Turnier jeder gegen jeden,
Cricket für die ganze Runde, Round the World als Training und **Finisher** als
gezieltes Finish-Training – mit Finish-Vorschlägen, dauerhaften Spielerprofilen und
Ranglisten.

Läuft komplett offline im Browser, ohne Installation. Wahlweise ganz ohne Server auf
dem eigenen Gerät – oder mit Anmeldung, dann hat jeder seine eigene Karriere, egal auf
wessen iPad mitgeschrieben wurde (siehe [Anmelden und gemeinsam spielen](#anmelden-und-gemeinsam-spielen)).

## Loslegen

**Am schnellsten:** `index.html` im Browser öffnen (Doppelklick reicht).

**Auf Handy oder iPad als App:** Die Dateien irgendwo hosten (z. B. GitHub Pages:
Repo-Einstellungen → Pages → Branch auswählen), Seite im Browser öffnen und über das
Teilen-Menü „Zum Home-Bildschirm“ hinzufügen. Danach startet sie ohne Browserleiste
wie eine native App und funktioniert auch ohne Internet.

**iPad:** Hoch- und Querformat werden unterstützt. Das X01-Spielbild ist
**Querformat zuerst** gebaut (Entwurf „X01 Redesign“, Oktober 2026): links die
Spieler untereinander (ab drei Spielern im 2×2-Raster), rechts die Eingabe, beides in
voller Höhe – auf dem iPad Pro, dem iPad mini und am Handy quer dieselbe Anordnung,
alle Maße wachsen mit der Höhe des Bildschirms. Hochkant am Handy stehen die Spieler
oben und das Zahlenfeld darunter. Das Spielbild ist **fest im Rahmen** – auf jedem
Format, nichts scrollt aus dem Bild, im Notfall werden die Tasten flacher. Tasten und
Schrift werden auf Tablets automatisch größer, Doppeltipp-Zoom ist auf Buttons
deaktiviert. In allen Spielbildern (X01, Cricket, Round the World, Finisher, Kaiwen,
Hunter) löst jeder Knopf schon beim **Aufsetzen des Fingers** aus (`pointerdown`), nicht
erst beim Loslassen – auch wenn der Finger dabei leicht rutscht. Listen und Formulare
außerhalb der Spielbilder bleiben beim normalen Tipp, damit Scrollen nichts auslöst. Split View funktioniert ebenfalls – bei schmaler Spalte schaltet die App
auf das Handy-Layout um.

Lokal testen: `npm start` (Server auf http://localhost:8080).

**Auf eigener Domain für die ganze Gruppe:** siehe [DEPLOY.md](DEPLOY.md) – Subdomain
mit HTTPS, „Zum Home-Bildschirm“ auf jedem Gerät, Updates per `git pull`.

## Spielmodi

Der Modus wird im Setup gewählt, die Aufstellung gilt für alle vier gleich.

**Das Startbild** (Entwurf „Spiel“, November 2026, hell und dunkel wie die Liga):
Oben der **Kopf** – Logo, die Reiter SPIEL · LIGA · STATISTIK · SPIELER in Anton
und rechts das **Zahnrad** (Konto und Einstellungen; den Reiter „Profil“ gibt es
nicht mehr). Am Handy hochkant steht im Kopf der Name der Seite, die vier Reiter
sitzen als Leiste mit Symbolen unten. Darunter drei Spalten: links die
**Spielart** mit Symbol (Schnelles X01, X01 Turnier, Kaiwen, Finisher, Round the
World, Hunter, Cricket), in der Mitte die **Spieler** als Kacheln in zwei Spalten
(die Zahl im blauen Kreis ist die Reihenfolge der Auswahl, also die
Wurf-Reihenfolge; „N gewählt“ zählt mit; angemeldet ist beim Öffnen nur der eigene
Spieler gewählt, lief an diesem Abend auf dem Gerät schon ein Spiel, dessen
Aufstellung – ein laufendes Spiel bleibt unangetastet), rechts die
**Einstellungen**: Name der Spielart mit einem Satz dazu, dann die Zeilen
(Beschriftung klein darüber, die Optionen in einer dunklen Leiste), unten **Ton**
als zwei Haken (Klänge, Feiern) und darunter GAME ON im Farbverlauf. Ausgewählt
heißt überall: weißer Ring ohne Fläche (hell: schwarzer Ring). Je nach Spielart
steht an den Spielerkacheln der Bestwert: bei Kaiwen PB allein und PB Team, beim
Finisher die höchste weggemachte Zahl, bei Round the World und Cricket die MPR;
der Beste der Liste in Gold. Angemeldet kommt im Turnier die Zeile **Boards** (1
oder 2 Boards = geteiltes Turnier) dazu, bei den freien Spielen **Spielort**
(Lokal / Online); ohne Konto fehlen beide.

**Startpunkte** sind ein Rad (29.11.): 201 · 301 · 501 · 701 seitlich wischen, was in
der Mitte steht, gilt; beim Drehen klickt es leise wie beim Glücksrad (nur mit Klängen).
Antippen dreht einen Wert in die Mitte.

**„Eingabe“** steht bei jeder Spielart: *Tastatur* (Sinnbild, im X01, Kaiwen und
Finisher) startet gleich in der Fernsteuerung (Board-iPad), *Standard* nimmt immer
die Aufnahme als Zahl, *Gemischt* (nur X01) schaltet ab der gewählten
Restpunktzahl auf Einzel-Darts um, *Autodarts* zählt über die Kameras (seit 29.11.
für alle sichtbar, gilt für das ganze Gerät und jede Spielart). Wer Autodarts zum
ersten Mal wählt, landet in Einstellungen › Autodarts mit den vier Schritten; ist das Gerät
schon eingerichtet, schaltet der Tipp es gleich ein. Darunter steht dann
„Autodarts einrichten“ mit dem Zustand; ein Tipp auf eine andere Eingabe schaltet
Autodarts wieder aus. Im Spiel lässt sich jederzeit wechseln.

Am Tablet und am quergedrehten Handy steht das Bild fest im Rahmen, innen scrollen
nur die Listen; auf großen iPads wächst alles im selben Maß wie in der Liga. Am
iPad hochkant stehen die Spielarten oben in zwei Reihen, darunter Spieler und
Einstellungen nebeneinander. Am quergedrehten Handy sind die Spalten schmal, die
Spielerkacheln ohne Bestwert, und Boards, Spielort, Eingabe, Einzel-Darts und Ton
stehen als eine Zeile („Gemischt ab 170 · Klänge, Feiern“) – ein Tipp klappt sie
auf. Hochkant am Handy steht alles untereinander.

Cricket, Round the World, Finisher und das Schnelle X01 gehen auch **allein** –
als Training gegen sich selbst. Allein wird nicht ausgebullt, es geht direkt los,
und der Spielbildschirm zeigt eine große Karte mit Finish-Vorschlag. Nur das
X01-Turnier braucht mindestens zwei Spieler, es ist ja jeder gegen jeden.

### Schnelles X01

Alle ausgewählten Spieler an einem Board, reihum, 501 (oder 301/701) Double Out –
ohne Spielplan. Startpunkte und Einzel-Dart-Grenze teilt es sich mit dem Turnier.
**Legs** wählt man wie im Turnier: **1 Leg**, **Best of 3** oder **Best of 5** –
gewonnen hat, wer die meisten Legs hat; vorbei ist das Spiel, sobald keiner mehr
aufholen kann (Best of 3 bei 2:0, Julius 03.12.2026). Bei Gleichstand nach allen Legs
(ab drei Spielern möglich) geht es weiter, bis einer vorne liegt. Ältere Spiele mit Sätzen aus der
früheren Spieldauer-Einstellung bleiben im Archiv lesbar. Der Anwurf wandert Leg für Leg weiter, der Kopf zählt Satz und
Leg mit, die Spielerfelder zeigen den Stand, und am Ende eines Satzes sagt der Dialog
„Satz an …“. Nach jedem Leg zeigt der Dialog eine **Kurzstatistik des Legs** (Average,
Darts, höchste Aufnahme, Finish je Spieler) direkt über „Nächstes Leg“ – ebenso nach
dem letzten Leg beim Glückwunsch; bei Best of 3/5 steht darunter **Ø Spiel**, der
Average über alle bisherigen Legs. Wer keine Lust mehr hat, beendet das Spiel dort
(**„Spiel beenden & speichern“**, auch im Spielmenü •••, sobald ein Leg entschieden
ist): die fertigen Legs kommen ohne Sieger ins Archiv, ein angefangenes fällt weg,
danach steht die Auswertung. In der
Statistik zählt das ganze Spiel als ein Sieg, jedes Leg fließt in Average und
Rekorde ein. Die Einstellung bleibt gespeichert, bis sie geändert wird.
Im Spielmenü ••• lässt sich außerdem mitten im Spiel die **gemischte Eingabe** an- oder
ausschalten und wählen, ab welchem Rest (100, 140, 170, 180) Dart für Dart getippt wird
(Julius 03.12.2026; nicht im Ligaspiel, mit Tastatur oder Autodarts). Die Wahl gilt
sofort und bleibt als Vorgabe für die nächsten Spiele.

**Allein: Session** (Handy-Block 2, November 2026). Mit genau einem Spieler gibt es
keine Legs-Wahl, im Setup steht nur „Session“: 501 (oder die gewählte Startzahl)
ohne Leg-Ziel. Ist ein Leg ausgemacht, läuft das nächste sofort; der Dialog danach
zeigt kurz das Leg („Leg 3 in 15 Darts“) und die **Session-Zahlen über alle Legs**
(Legs, Ø, bestes Leg, 180er, höchstes Finish, Darts, höchste Aufnahme, First 9) und
bleibt stehen, bis er weggetippt wird – „Weiter“, „Eingabe rückgängig“ oder
„Session beenden“. **Mit Autodarts** (seit 07.12.) zählt im Knopf „Nächstes Leg“ eine
Uhr 10 Sekunden herunter (seit 22.12., vorher 30), danach geht es von selbst weiter; fliegt vorher der erste Pfeil des neuen Legs, startet es sofort und der Pfeil zählt; ein Tipp auf den Knopf
startet sofort, „Eingabe rückgängig“ hält die Uhr an. Beendet wird die Session jederzeit im Spielmenü
(•••, **Session beenden**): die fertigen Legs kommen wie ein Übungsspiel ins Archiv
(„X01 · Session“, ohne Sieger – ein Solo zählt wie bisher nicht als Sieg, wohl aber
in Average und Rekorde), ein angefangenes Leg fällt weg, danach steht die Auswertung.
Ohne ein einziges fertiges Leg fragt stattdessen der Abbruch-Dialog. Der Kopf zählt
„Session · Leg 4“, die Karte „Legs 3“. **Am iPad quer im Tastatur-Modus** stehen Rest
und letzte Aufnahme als Paar in der Mitte der Karte; rechts ist das Eingabefeld klein
und die getippte Zahl groß, darunter die Tabelle **Leg | Session | Gesamt** (Ø, First 9,
Darts, 180er, höchste Aufnahme, Finish – Gesamt ist der eigene Verlauf über alle
Spiele) und ein Balkendiagramm mit dem Average je Leg (das laufende heller), einer
Linie für den Session-Schnitt und einer gestrichelten für den Gesamt-Schnitt, plus die
Abweichung als Zahl.

### X01 Turnier (jeder gegen jeden)

Der Hauptmodus, siehe Ablauf und Eingabe unten.

### Cricket

Alle ausgewählten Spieler spielen gleichzeitig an einem Board. Die Zahlen 20, 19, 18,
17, 16, 15 und Bull müssen je dreimal getroffen werden – ein Double zählt zwei
Treffer, ein Triple drei, das einfache Bull einen und das Doppel-Bull zwei. Die
Markierungen stehen wie am Board: `/`, `✕`, `⊗` für zu.

- **Mit Punkten** (Standard): Wer eine Zahl zugemacht hat, sammelt mit weiteren
  Treffern darauf Punkte in Höhe des Feldwerts – aber nur so lange, wie die Zahl bei
  mindestens einem Mitspieler noch offen ist. Gewonnen hat, wer alle sieben Felder zu
  hat **und** dabei mindestens so viele Punkte wie alle anderen hat.
- **Ohne Punkte**: Wer zuerst alle sieben Felder zumacht, gewinnt.

Vor dem Spiel wird wie im Turnier ausgeworfen. Bei zwei Spielern reicht ein Tipp auf
den Anfänger; ab drei Spielern legt der Bull-Wurf die **ganze Reihenfolge** fest –
dafür steht jeder Teilnehmer in einer Zeile und lässt sich mit ▲/▼ verschieben, dann
startet das Spiel mit einem Tipp.

Das Spielbild nach dem Entwurf **„Cricket“** (Spiel Teil 2, seit 29.11.2026, hell und
dunkel): links **die Tafel** – die Zahlen 20 bis 15 und Bull groß ohne Kasten, je Spieler
eine Spalte mit seiner Karte oben (Bild, Name, **MPR** dieses Spiels und **PB** = beste MPR
in einem Spiel ab 9 Darts), darunter die Marken (/, ✕, ⊗; zu = blau leuchtend) und ganz
unten die Zeile **PKT** (ohne Punkte-Modus „Zu“ mit dem Fortschritt in Prozent der 21
Marken). Die Spalte des Spielers am Wurf hat Flächen, die übrigen stehen frei und
gedimmt. Rechts oben **Aufnahme** mit den drei Darts (nach drei Darts bleibt die Aufnahme
des Vorgängers gedimmt stehen, bis der Nächste wirft), daneben „Cricket · Runde n“ und
der **Crew-Rekord** (beste MPR in einem Spiel). Darunter **neben jeder Zeile die Tasten**
Single, Double und Triple für genau diese Zahl, in der Bull-Zeile Bull, Bull ×2 und
**Miss**, ganz unten **←** (letzter Dart zurück) und **OK** (beendet die Aufnahme, fehlende
Darts zählen als daneben – blau, sobald ein Dart in der Aufnahme steht). Oben links öffnet
**•••** das Menü. Eine Zahl, die bei **allen** Spielern zu ist, bringt nichts mehr: sie ist
durchgestrichen und grau, ihre Tasten gedimmt. Ab **fünf Spielern** stehen vier Spalten auf
der Tafel – wer gerade geworfen hat, wer am Wurf ist und die zwei nächsten –, die neue
Spalte schiebt von rechts herein, und die Zeile über der Aufnahme nennt, wer danach kommt.
**Hochkant** (Handy) steht die Aufnahme als Spalte rechts neben den Karten und die Tasten
als Block unter der Tafel (Spalten 20 … 15 und Bull, Reihen Single/Double/Triple,
darunter ← und OK). **Mit Autodarts** stehen die Punkte groß in den Karten, rechts die
Scheibe (nur die noch offenen Cricket-Felder in Farbe) mit den Darts der Aufnahme, drei
Felder „Pfeil 1–3“ und „Aufnahme korrigieren“ (holt für diese Aufnahme die Tasten).
**Am Desktop mit Autodarts (seit v329)** steht über der Scheibe mittig „Cricket · Runde n“ und
das eine Autodarts-Feld, darunter nur die drei Kacheln (Tipp = von Hand korrigieren); allein
und zu dritt ist die Tafel schmal und die Scheibe größer, ab vier Spielern entfällt die Scheibe,
alle Spieler stehen als feste Spalten da (nichts rückt weiter); oben steht nur der Name (klein
MPR) und beim Werfer darunter die drei Kästchen der Aufnahme, die Punkte stehen in einer
eigenen Zeile unter Bull, so hoch wie die Zeilen 20 bis Bull (seit v330, Höhe seit v331; siehe „Spielansichten mit Autodarts am Desktop“).
Abweichungen vom Entwurf: Die rote Taste heißt **Miss** statt „Bust“ (im Cricket gibt es
kein Bust, sie bucht einen Fehlwurf); das Menü bleibt vorerst „Spiel verlassen /
Weiterspielen“ (Austragen und Nachmelden mitten im Spiel stehen im Backlog).

### Round the World (Training)

Einmal im Uhrzeigersinn um die Scheibe – 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16,
8, 11, 14, 9, 12, 5, 20 – und zum Schluss Bull. Im Setup lässt sich unter „Reihenfolge“
auch 1 bis 20 wählen; Spiele von vor dem 21.11.2026 tragen keine Reihenfolge und werden
so nachgerechnet, wie sie geworfen wurden (1 bis 20). Getroffen wird immer nur die
eigene aktuelle Zahl:

- **Single** – ein Feld weiter
- **Double** – eine Zahl wird übersprungen
- **Triple** – zwei Zahlen werden übersprungen

Wer über die letzte Zahl hinausspringt, landet auf Bull. Mit dem Bull-Treffer ist die eigene
Aufnahme beendet, die angefangene Runde wird aber zu Ende gespielt – so ist der
spätere Startplatz nicht benachteiligt. Es gewinnt, wer den Bull mit den wenigsten
Darts getroffen hat. Brauchen mehrere gleich wenige Darts, entscheidet ein Stechen:
jeder wirft einen Dart auf den Bull, wer am nächsten dran ist, gewinnt.
Das Spielbild nach dem Entwurf **„Round the World“** (Spiel Teil 2, seit 29.11.2026, hell
und dunkel): oben die Zeile „Round the World · Boost · Uhrzeigersinn · Runde n“ mit dem
**Rekord** der Crew (wenigste Darts bis Bull, je Einfach/Boost), rechts •••. Links je
Spieler Name mit **PB** (eigener Bestwert in Darts), groß die **Zahl, die dran ist**, und
daneben Station, Darts und Treffer; der Spieler am Wurf steht in der Karte, die übrigen
gedimmt (ab drei Spielern als flache Zeilen). Darunter für den Spieler am Wurf die
**Stationen** (21 Felder, geschaffte gefüllt, die aktuelle umrandet), **Treffer je Runde**
und **Trefferquote** gegen den eigenen Schnitt, die **Hochrechnung** bis Bull und der
**Bestwert** mit dem Abstand dazu („3 Darts voraus“) – verglichen nur mit Spielen derselben
Spielart. Rechts „Ziel · Pfeil n von 3“ und „Boost an“. Hochkant steht die Aufnahme unter
den Spielern, die Stationen als schmale Leiste darüber. **Mit Autodarts** rechts statt der
Tasten die Scheibe (nur die Zahl, die dran ist, in Farbe) mit den Darts der Aufnahme,
„Pfeil 1–3“ und „Aufnahme korrigieren“ (holt für diese Aufnahme die Tasten).
**Am Desktop mit Autodarts (seit v329)** steht je Spieler nur der Name, klein die Treffer je
Runde und groß die Zahl, die dran ist; beim Werfer darunter die drei Kacheln. Station, Darts,
Treffer und der untere Statistikbereich entfallen dort. Die Scheibe rechts ist deutlich größer,
und auf ihr steht je Spieler ein Punkt in seiner Farbe (mit Anfangsbuchstabe) auf dem Feld, auf
dem er steht.

Auch hier wird vorher der Anwerfer ausgeworfen. Die Eingabe zeigt immer nur die Zahl,
die gerade dran ist: groß und hell umrandet die Zahl selbst, im Boost darunter Double
und Triple, unten Miss – jede Taste mit dem Hinweis, wohin der Treffer führt („dann 7“).
Nach jedem Dart springt die Anzeige auf die neue Zahl, nach drei Darts auf den nächsten
Spieler. Unten stehen **←** (letzter Dart zurück), **Miss** (ein Dart daneben) und der
Abschluss der Aufnahme: vor dem ersten Dart **Bust** (alle drei daneben), danach
**Weiter** (der Rest daneben). Im Einfach-Modus gibt es zusätzlich die
**Schnelleingabe** „Treffer in der Aufnahme“ mit 1 bis 3 – ein Tipp bucht so viele
Treffer und den Rest als Fehlwürfe; die Reihenfolge innerhalb der Aufnahme ändert dort
nichts. Auf Bull bleiben nur „Bull“, Miss und der Abschluss. Im Profil und am Spielende
steht zusätzlich „Treffer je Runde“.

### Finisher (Finish-Training)

Der Modus für genau den Teil, der im echten Spiel am längsten dauert: das Auschecken.

Die App zieht jede Runde eine **Zufallszahl zwischen 6 und 120**. Alle Spieler starten
auf derselben Zahl und spielen sie ganz normal herunter – Double Out, Bust-Regeln wie
im X01. Kein Scoring-Teil, nur Finishen.

- Wer zuerst auscheckt, gewinnt die Runde.
- **Wer in dieser Runde noch nicht dran war, darf gleichziehen.** Eine Runde endet
  erst, wenn alle gleich viele Aufnahmen hatten – der spätere Startplatz ist also
  nicht benachteiligt.
- Checken mehrere in derselben Runde aus, entscheidet ein **Stechen auf Bull**: einmal
  werfen, und wer näher dran war, wird angetippt (messen kann die App das nicht, am
  Board sieht man es sofort).
- Gespielt wird auf 3, 5 oder 10 Punkte.

Seit 29.11.2026 nach dem Entwurf **„Finisher“** (Spiel Teil 2, hell und dunkel): oben die
Zeile „Finisher · Double Out · auf 5 Punkte · Runde n“ mit dem **Rekord** der Crew (höchste
gecheckte Zahl), links je Spieler Name mit **PB** (eigene höchste Zahl), die Punkte als
**Kreise** („2 von 5 Punkten“), groß der Rest, daneben Darts und Aufnahmen und beim
Spieler am Wurf die Felder der Aufnahme (Treffer grün, der Weg blau zum Antippen, ohne
Finish der Stellwurf mit „auf …“). Wer am Wurf ist, steht in der Karte. Wer durch ist,
trägt einen Haken statt einer Zahl. Rechts ••• (Menü), darunter „Zahl 70 · noch 52“, die
Summe der Aufnahme und die drei **Pfeile**; nach jedem Finish **rollt die neue Zahl** in
der Mitte des Bildes aus. Darunter das Einzel-Darts-Feld mit Double/Triple
als Schalter, Bull (mit Double **D Bull**), **Bust** (die offenen Darts daneben, der
Rest springt auf den Stand vor der Aufnahme), 1 bis 20, **←** (Dart für Dart zurück – über eine
Rundengrenze hinweg auch eine schon entschiedene Runde samt gezogener Zahl), **0**
und **OK** (füllt die Aufnahme mit Fehlwürfen auf). Unter ••• schaltet **Fernsteuerung**
auf die Board-Anzeige: die Karten in Plakatgröße mit dem Finish-Weg jedes Spielers,
unten die letzten Aufnahmen und eine große Eingabe-Anzeige; ein Tipp auf den
Finish-Weg des Spielers am Wurf bucht ihn Dart für Dart. Getippt wird wie im X01
die **Aufnahme als Zahl** (85, Enter) – die App trägt die passenden Darts ein und
füllt mit Fehlwürfen auf; wer bustet, bustet; beim Finish fragt sie nach der Dartzahl
(1/2/3). Löschen nimmt Ziffern und dann Darts zurück, **⇄** oben rechts oder Esc
führen zur Eingabe zurück. Checken mehrere in derselben Runde aus, fragt ein Dialog,
wer beim Stechen näher am Bull war.

Seit 01.01.2027 (v339): Steht der Rundensieger fest, weil die Nachwerfer verfehlt haben,
wird er zuerst kurz gefeiert („Runde gewonnen“, Name, „40 in 1 Dart“, sein neuer Punkt), erst
danach rollt die neue Zahl (`finisherRundenSieg`, 2,6 s; der nächste Dart oder ← bricht
ab). Ein **Bust** lässt in Finisher und Kaiwen den Rahmen der Karte kurz rot leuchten, dazu
kommt das Feld „Bust“ (`bustZeigen`, 1,7 s, ohne Bewegung bei reduzierter Animation).

In der Rangliste zählt der Modus **gewonnene Runden**, **Ø Darts je Finish**, das
schnellste Finish und die höchste weggemachte Zahl.

## Liga-Spielplan

Welche Seite eines Einzels unsere ist, entscheidet im Zweifel die Bogen-Position
(links Heim, rechts Gast) – ein nachgetragener Wechsel, der in der Aufstellung
fehlt, zählt damit richtig und wird in die Aufstellung übernommen (1. Spieltag:
Konradson statt Michi stand sonst auf der falschen Seite, 8:8 statt 7:9).

**Redesign November 2026 (Entwurf „Liga Spielplan, iPad quer und Laptop“, hell
und dunkel):** Die Liga ist ein eigener Bereich ohne Hauptnavigation. Oben das
seit 13.12. wie im WM-Bereich ein Zurück-Pfeil mit der Marke „Liga“ an Stelle des Logos (zurück in die App),
daneben nur die Liga-Reiter; der frühere Knopf **Zum Training** ist damit weg. Am Handy hochkant bleibt
es wie seit 2.12.: oben das Logo, unten die Leiste wie im Rest der App (Spiel · Liga · Statistik · Spieler). Das weiße Liga-Schild
ist so groß wie die Reiter, und ab dem Tablet trägt auch der Eintrag „Liga“ im Hauptmenü dieses Schild. Ab dem Tablet stehen
„Liga“ und „WM“ ganz rechts im Hauptmenü neben dem Zahnrad, weil beide in eigene Bereiche führen; am Handy bleibt
die Leiste unten Spiel · Liga · WM · Statistik · Spieler (WM in der Mitte). Dann die Reiter in Versalien, rechts die Zeile zum
Reiter („SDM 4er Liga 5 · Saison 2026/27“) und das Zahnrad: es öffnet seit
29.11. die Einstellungen der App im Bereich **Team** (siehe Einstellungen unten). Die Farben kommen aus
Tokens `--t-*` in `css/styles.css`, umgeschaltet über `html[data-hell]`; der Rest
der App folgt mit seinem Redesign. **Spielplan:** links die Karte zum Spieltag –
„Spieltag 6 von 18 · Auswärts“, groß Tag und Monat, Wochentag, 20:00 und wann,
der Gegner mit Tabellenplatz und Siegen, Lokal mit Adresse und Route, dann
„3 von 4 dabei“ mit vier Balken (dazu Punkte für Ersatz ab dem fünften) und den
Gruppen Dabei, Noch keine Antwort, Abgesagt mit Foto. Darunter „Du bist dabei ·
ändern“ bzw. die Frage „Kommst du? DABEI · KANN NICHT“ und am Spieltag der Knopf
GAME DAY. Rechts der eigene Platz (führt zur Tabelle) und die Spieltage mit Logo,
Zusagen bzw. Ergebnis: oben die vergangenen mit Stand und dem Kästchen S/U/N wie in der
Statistik (Julius 28.11.; die Karte eines vergangenen Spieltags zeigt statt des Datums das
Ergebnis groß mit Kästchen, das Datum klein darunter),
darunter die kommenden (auf acht Zeilen aufgefüllt, mindestens vier); „Ganze
Saison“ zeigt alle 18 mit den spielfreien, „In den Kalender“ lädt alle Termine.
Das Lokal trägt die rote Stecknadel wie im Training; oben rechts in der Karte stehen zwei
runde Knöpfe: Route in Karten und „In den Kalender“ für diesen Spieltag (Julius 28.11.). **Am iPad quer und am PC** (Karte und
Liste nebeneinander, ab 1060 px quer) bleiben Liga-Kopf und Karte stehen, nur die Spieltage
rechts rollen (beide `position: sticky`, eine sehr hohe Karte rollt in sich).
**Am Handy** (unter 700 px) stehen alle Spieltage als Karten in einem Streifen
über der Liste: seitlich wischen wechselt den Spieltag, die Karte rastet mittig
ein, links und rechts schaut die Nachbarkarte herein. Die eingerastete Karte ist
der gewählte Spieltag (in der Liste markiert); ein Tipp auf eine Zeile lässt den
Streifen zu ihrer Karte gleiten, ein Tipp auf die hereinschauende Nachbarkarte
holt sie in die Mitte. Der Streifen ist so hoch wie die Karte im Bild, beim
Wischen gleitet die Höhe mit. Im ganzen Liga-Bereich gibt ein Knopf beim Tipp
**Seit 20.12.2026 (v313):** Am Handy sind Spielplan und Training kleiner gesetzt, Schriften und Spielerbilder gehen mit
der Bildschirmbreite mit. Die Spieltag-Karte ist immer genau so hoch wie der Platz zwischen Kopf und Menü
(`lgEinpassen` in `js/app.js`); passt ihr Inhalt nicht, wird er je Karte verkleinert (`--lgz`, bis zur Hälfte),
erst danach rollt die Karte in sich.
kurz nach und wird blasser, statt hell aufzublitzen (der Blitz sah auf Reitern
ohne eigene Fläche wie ein weißes Viereck aus). Die Gegner tragen die Abzeichen aus dem Entwurf
(`TEAM_ABZEICHEN` in `js/app.js`), wer keins hat, bekommt eins aus Kürzel und
Farbton. Was unten zur Fassung vom Oktober steht, gilt weiter für die übrigen
Reiter und für Live, Ergebnisse und Nachtrag.

**Training** (Entwurf „Liga Training“): links das gewählte DiensDarts mit Logo der
Sehnsucht, Datum, Route und den Gruppen Dabei, Noch keine Antwort und Kann nicht
(„Unsicher“ gibt es nicht mehr; alte Antworten „unsicher“ zählen als noch keine
Antwort), darunter „Du bist dabei · ändern“ bzw. „Kommst du? DABEI · KANN NICHT“
und rechts oben der Kalender-Knopf. Rechts die nächsten sechs Dienstage ohne
Ligaspiel (antippen wählt) und das Übungs-Ligaspiel: gegen ein zweites eigenes Team,
gegen Bots (Stärke im Dialog) oder gegen den nächsten Gegner. **Gegen den nächsten Gegner**
ist seit 28.11. die **Probe des Spieltags** und läuft genau wie der Abend selbst über den
**Game Day** (Julius: „einfach den Spieltag simulieren, damit ich nochmal testen kann“):
Einstellungen (Namen im Live-Ticker, Finish-Anzeigen, Best of …), Scheibe wählen,
Wartebereich mit Aufstellung beider Teams, BEREIT, GAME ON und „LOS GEHT'S“ an beiden
iPads – nur heute statt am Spieltag, oben „Probe als Übungsspiel“, zurück geht es ins
Training. Am Server hat die Probe einen eigenen Game Day (Kennung `st06-<heute>-p`), der
echte Spieltag bleibt unberührt; gestartet wird ein **Übungsspiel** (`uebung`, `probe`):
es zählt nirgends, bekommt keinen öffentlichen Live-Link, der Bericht geht nur an dich.
Am Spieltag selbst gibt es keine Probe (dann läuft der echte Game Day über den Spielplan),
und ein laufendes Spiel muss erst abgeschlossen sein. Der alte Startdialog bietet nur
noch Team B und Bots. Die Probe lässt sich beliebig oft testen (Julius 28.11.): ihr Anpfiff
liegt immer eine Stunde nach ihrem Start (Countdown und Texte nennen die echte Uhrzeit), und
ist ihr Übungsspiel gespielt, setzt der Server die Probe beim nächsten Öffnen zurück (keine
Plätze, keine Aufstellung, kein Spiel, Stand 0); beide iPads erkennen das am Stand und fangen
mit der Vorab-Seite frisch an (`ligaTagProbeFrisch`). Der echte Game Day bleibt unberührt.
Test: `tests/ligatag-probe.mjs` (zwei iPads, echter Server).

**Kasse** (Entwurf „Liga Kasse“): links der Kassenstand mit Anfangsbestand,
Einnahmen und Ausgaben, „Kasse führt“, „BUCHUNG ERFASSEN“ (das Formular klappt in der
Karte auf) und PayPal; darunter der Gründungsbeitrag mit Fotos und Haken (wer die
Kasse führt, bucht einen offenen Beitrag mit einem Tipp aufs Foto, alle anderen
melden „Ich habe eingezahlt“). Rechts das Kassenbuch als Tabelle Nr · Datum ·
Buchung · Betrag · Saldo mit Endbestand; eine Zeile antippen zeigt „Ändern“ und
„Löschen“, wo man darf.

**Regeln** (Entwurf „Liga Regeln“): zwei Spalten „Für Neue: die wichtigsten Fragen“
und „Aus der Regelecke“ (von Udo), als Akkordeon – immer nur eine Antwort offen, die
erste ist aufgeklappt. Die Frage zu Auf- und Abstieg steht dabei.

**Tabelle** (Entwurf „Liga Tabelle“): oben die Ligawahl SDM 4er Liga 1 bis 5 (unsere
aus `LIGA_DATEN`, die anderen vier aus den Gesamtdaten der Ligaleitung, `GET
/api/liga-gesamt`, nur angemeldet; ohne Verbindung ein Hinweis, neuer Versuch nach einer
Minute). **„Daten aktualisieren“** (nur Teamcaptains laut Ligaleitung, TC-1/TC-2, und der
Admin; Julius 28.11.): holt die Ergebnisse der Ligaleitung sofort statt erst zur vollen
Stunde – unsere Liga und die Ligen 1 bis 5 samt Highlights (`POST /api/liga/aktualisieren`,
der Server prüft die Rolle, ein Abruf zur Zeit – auch gegen den stündlichen –, ein zweiter
Druck in derselben Minute nach einem Erfolg holt nicht noch einmal, nach einem Fehler schon;
kommt nur ein Teil an, sagt der Knopf das, nach zwei Minuten ohne Antwort gibt er auf). Ohne Claude oder sonstige API: es ist derselbe Abgleich, den der Server
stündlich macht. Der Admin ist eine Rolle am Konto (`users.admin`, Migration 022 setzt
Julius, `server/scripts/admin.mjs` setzt oder nimmt sie); in den Liga-Einstellungen steht
dann „Admin“ bzw. „Teamcaptain“. Die Tabelle mit Logo, S · U · N, Einzel, Legs, Punkten; Platz 1 und 2 grün
(Aufstieg, nicht in Liga 1), die letzten beiden rot (Abstieg, nicht in Liga 5); unsere
Zeile hervorgehoben; jedes Team, das den Platz gewechselt hat, trägt ▲/▼ mit der Zahl
der Plätze, unseres auch das = (Julius 28.11.), seit dem vorigen gespielten Spieltag (die Zeilen gleiten
einmal an ihren Platz). Ein Tipp auf ein Team öffnet in unserer Liga seine
Mannschaftsstatistik, in den anderen seine Teamseite. Darunter ein Spieltag zum
Blättern (Start: der letzte gespielte; als gespielt gilt eine Runde, wenn mehr als die
Hälfte ihrer Spiele ein Ergebnis hat), ein Tipp öffnet die **Begegnung** (seit 29.11.
hell und dunkel wie die Liga): Kopf mit beiden Logos und dem Stand, darunter alle Einzel
und Doppel mit Legs, bei unseren in der App gespielten Spielen der Average je Spieler,
die Highlights des Abends und „Ganze Auswertung“ (die Turnier-Auswertung des Spieltags). Rechts die
gemeldeten Highlights (High Finishes, Shortlegs mit Datum, 180er der Saison), in den
Ligen 1 bis 4 aus den Spielberichten der Gesamtdaten (seit 28.11.; vorher stand dort nur
„keine Highlights“). Die
Einzelrangliste steht seitdem in der Statistik.

**Teamseite** (Entwurf „Liga Team“): eigene Seite über den Reitern – Logo, Name, Lokal
mit Adresse (Route), Platz und Punkte; links die Spieler mit TC-1/TC-2 und Gast,
rechts alle Spiele der Saison (@ = auswärts, gespielte antippen zeigt die Einzel).
Erreichbar über den Gegner in der Spieltag-Karte und über die Tabellen anderer Ligen.

**Liga-Einstellungen** (Entwurf „Liga Einstellungen“): seit 29.11. in den
Einstellungen der App unter **Team** untereinander – Vereinsheim, Training, Team und
Rollen, Ligaspiel, Spielbericht, Kasse; die Darstellung hat dort einen eigenen Bereich. Einstellbar sind die Darstellung (automatisch, hell, dunkel; seit 29.11. auch in allen Spielbildern
außer den Board-Anzeigen, seit 30.11. in Spieler, Profil und Statistik – dort sind die festen
Farben für hell abgedunkelt, damit jeder Text mindestens 3:1, Werte meist 4,5:1 haben; gilt für
dich auf diesem Gerät), die Ligaspiel-Voreinstellungen für neue Game Days an diesem
Gerät (`S.settings.ligaVor`: Legs, Finish-Anzeigen, Live mit/ohne Namen,
Mitschreiben) und – für wen die Kasse führt – Kassenjahr und Anfangsbestand (im
Reiter Kasse). Vereinsheim, Training, Rollen und Spielbericht stehen zum Nachsehen da
(mit Schloss); ändern lassen sie sich seit 04.12. in Einstellungen › Team (Admin).

Der Reiter **Liga** (Entwurf „Liga · Spielplan“, Oktober 2026) trägt denselben
Kopf wie überall: der des Setups (Marke, Navigation als Text-Reiter), darunter
die Liga-Zeile mit Saison und den Reitern Spielplan · Training · Tabelle ·
Statistik · Kasse · Regeln. Die große Spieltag-Karte zeigt alles ohne Scrollen –
„Mannschaft gegen Mannschaft“ ist bewusst klein gehalten, damit mindestens zwei
Reihen Teilnehmer Platz haben (Julius, Oktober 2026). Der Spielplan der Saison
steht fest im Client (`LIGA` in `js/liga-daten.js`, gemeinsam mit der Webseite). **Links groß der nächste Spieltag**
(oder der angetippte): Datum, Spieltag, Heim/Auswärts, 20:00 Uhr, Lokal mit Pin,
oben rechts Route in Maps und „in den Kalender“, darunter Heim gegen Gast mit Logo
bzw. Team-Kürzel, dann die Antworten in drei Gruppen – **Dabei · n / 4**, **Kann
nicht** (rot gerahmt) und **Noch keine Antwort** (blass; alle Vereinskonten im Kader,
die weder zu- noch abgesagt haben – so sieht der Kapitän, wer nur noch nicht
geschaut hat) – und unten die zwei Knöpfe **Bin dabei** / **Kann nicht** (jeder im
Team antwortet aktiv; ein Entweder-oder: die gewählte Antwort bleibt gedrückt, ein
Tipp auf die andere wechselt, austragen gibt es nicht) – und
**nur am Spieltag selbst** darunter **Game Day**
(Vorbereitung und Start des Ligaspiels, siehe „Game Day“; an allen anderen Tagen stehen dort nur die Zusagen, damit
niemand Tage vorher aus Versehen den Spielabend anlegt – das Übungsspiel im
Trainings-Reiter geht jederzeit). Die
Zusagen färben die Karte: unter 4 rot, genau 4 gelb, ab 5 grün. **Läuft das
Ligaspiel**, wird die Karte zum LIVE-Schild mit Punktestand, Legs, „Zum Ligaspiel“
und „Live zuschauen“ (Ticker). Gespielte Spieltage zeigen Ergebnis, „Ergebnisse“
und „Spielbericht“. **Rechts alle Spieltage** kompakt: Nummer, Datum, Gegner, Lokal,
rechts das Ergebnis (gespielt), die Zusagen (2 / 4) oder LIVE; ein Tipp zeigt den
Spieltag links groß, Spielfrei-Runden gedimmt. **Am Handy** (unter 700 px) gibt es
keine zwei Spalten (seit 28.11.2026: die Spieltage als Karten zum Wischen, siehe
oben). Beim Öffnen des Spielplans ist der nächste Spieltag gewählt. **„Alle in den Kalender“** lädt alle
Termine als iCal-Datei (ganztägig). Die Zusagen liegen auf dem Server und sind für
alle gleich; ohne Server bleibt der Spielplan lesbar, nur das Eintragen entfällt.
Am Tablet steht das Bild fest im Rahmen, die Liste scrollt innen; am Handy quer
bleibt nur die große Karte. Die übrigen Reiter folgen demselben Aufbau (links groß,
rechts die Liste, am Handy untereinander): **Training** zeigt links DiensDarts
(nächster Dienstag, Bar Sehnsucht mit Maps und Kalender, Abstimmung „Bin dabei /
Unsicher / Kann nicht“ und wer kommt) und rechts das Übungs-Ligaspiel mit Vorwahl
„Zweites eigenes Team“ oder „Gegen Bots“ samt Bot-Stärke. **Tabelle** zeigt links oben unseren Platz
als Band (Zahl, daneben Punkte, Legs und Abstand zur Spitze), darunter die Ligatabelle
und den Stand; rechts Alle Spiele, Einzelrangliste und Highlights – am Computer rollt
diese Spalte als Ganzes, damit alles erreichbar bleibt. **Statistik** ist die Liga-Statistik
nach den Entwürfen LigaStTeam, LigaStRang und LigaStSpieler (Mannschaft, Spieler-Rangliste,
Einzelstatistik; siehe [Liga › Statistik](#liga--statistik-redesign-november-2026)).
**Kasse** zeigt links
den Kassenstand (Anfang, Einnahmen, Ausgaben) und „Buchung erfassen“, rechts das
Kassenbuch und die Gründungsbeiträge als Chips. **Regeln** stehen in zwei Spalten
(FAQ für Neue, Udos Regelecke) als aufklappbare Karten.
Der Reiter **Tabelle** rechnet die Ligatabelle aus den Ergebnissen aller Spieltage
(`LIGA_SPIELTAGE` in `js/liga-daten.js`, `LIGA_DATEN.tabelleAus`): Sieg 2 Punkte,
Unentschieden 1, Reihenfolge nach Punkten, Leg-Differenz, Einzel-Differenz, Name.
Alle neun Teams stehen drin, auch ohne Spiel. Die Webseite rechnet dieselbe Tabelle.
Nichts wird mehr von Hand gepflegt; der alte Server-Stand (`PUT /api/liga/tabelle`)
bleibt ungenutzt.

**Alle Spiele des Spieltags:** Im Reiter **Tabelle** stehen rechts (Karte „Alle Spiele“) je Spieltag die Paarungen aller Teams mit Ergebnis (Einzel, dahinter Legs),
Spielfrei gedimmt, Verschobenes mit neuem Datum. Die Spieltage-Liste zeigt an
vergangenen Spielen nur unseren Stand mit **Sieg**, **Niederlage** oder
**Unentschieden** darunter – einen Link zu allen Spielen gibt es dort nicht mehr, die
stehen in der Tabelle (Julius, 09.11.). Unsere
Spieltag-Karte bleibt frei davon (Julius). Unser eigenes Spiel ist umrandet und
führt zu den Ergebnissen. Ein Tipp auf ein fremdes Spiel öffnet die
16 Einzel wie auf dem Spielberichtsbogen (Gastspieler gekennzeichnet, Sieger
hervorgehoben) samt Highlights. Gezeigt werden die Spieltage mit Ergebnis und der
nächste; „Alle 18 Spieltage zeigen“ klappt den Rest auf.

**Daten der Ligaleitung:** Spielplan, Ergebnisse, alle Spielberichte (16 Einzel,
Highlights) und die Mannschaftsseiten (Lokal, Adresse, Spielerliste) kommen von
steeldart-muenchen.de. `node tools/liga-import.mjs` holt sie und schreibt
`js/liga-sdm.js` (`window.LIGA_SDM`); mit `--pruefen` rechnet das Skript Tabelle und
Einzelrangliste nach und vergleicht Zeile für Zeile mit der Webseite (`npm run liga`).
`js/liga-daten.js` mischt dazu, was die Webseite nicht weiß (`LIGA_HAND`: unsere
Bogen-Aufstellung H1–H8/G1–G8, notfalls ein Ergebnis vom Papierbogen, bevor es die
Ligaleitung hat) und gleicht unsere Termine mit dem Spielplan ab (Verlegungen).
**Aufstiegsplätze:** Platz 1 und 2 stehen in allen Tabellen grün (SWO Punkt 2, sobald das Team ein Spiel hat; auf der Liga-Webseite ab der 2. Liga).
**Eigene Spiele sofort:** Ein in der App fertig gespieltes Ligaspiel dieser Saison zählt in
Tabelle, Einzelrangliste, Highlights, Liga-Statistik und Spieltagsliste sofort
(`ligaSpieltage()`), auf den beteiligten iPads nach dem letzten Einzel, sonst mit dem
Abschluss. Hat die Ligaleitung ein Ergebnis, gilt ausschließlich ihres. Namen werden dem
Kader zugeordnet (ganz, sonst eindeutig), Gäste und Nachgemeldete nur bei vollem Treffer.
**Von selbst aktuell:** Der Server macht denselben Import stündlich
(`server/lib/liga-import.mjs`, `server/lib/liga.mjs`): meist ein einziger Abruf des
Spielplans, nur neue Spielberichte werden nachgeladen, einmal am Tag alles. Ändert
sich etwas, schreibt er `liga-sdm.js` neben die Datenbank (Volume `/data`, überlebt
ein Deploy) und liefert ab sofort diese Fassung als `/js/liga-sdm.js` aus – es gilt
immer die mit dem jüngeren Stand, Repo oder Server. Erinnerungen und die
Tabellen-Mitteilung lesen denselben Stand; nach einer Änderung läuft der
Mitteilungs-Job sofort. Der Service Worker holt `js/liga-sdm.js` zuerst vom Netz
(Cache nur offline), und die App lädt die Datei beim Öffnen des Liga-Reiters
höchstens alle 15 Minuten nach (als `<script>`, eval verbietet die CSP) und
zeichnet bei Änderung neu – ein tagelang offenes iPad bleibt so nicht beim alten
Stand. Fehler (Netz, geändertes Layout der Ligaleitung) lassen die alte Datei
stehen und landen im Log. Schalter: `DARTS_LIGA_IMPORT` (an in Produktion, `1`
erzwingt, `0` verbietet), Takt `DARTS_LIGA_IMPORT_MIN` (60). Der Import von Hand
(`npm run liga`) bleibt für die Repo-Fassung: Rückfallebene, Einzeldatei-Bündel, Tests.
Passt eine Seite nicht (Spielbericht ohne 16 Einzel, Teamseite ohne Spielerliste),
gibt der Import nur eine Warnung aus und lässt die Stelle leer; nur ein kaputter
Spielplan bricht ab.

Die **Einzelrangliste** der ganzen Liga (alle Spieler aller Teams, Punkte nach dem
Schlüssel der Ligaleitung: Sieger 2 Punkte plus Leg-Differenz, also 2:0 = 4 und
2:1 = 3, Verlierer seine gewonnenen Legs) steht seit dem Redesign als
**Spieler-Rangliste** in Liga › Statistik (erst 15 und unsere übrigen, dann alle;
unsere Leute hervorgehoben, Gäste markiert); im Reiter **Tabelle** stehen die
**Highlights** der Liga (180er je Spieler, kürzeste Legs, höchste Finishes). Ein Tipp auf ein Team in
der Ligatabelle öffnet Lokal mit Adresse, Spielerliste (TC = Team-Captain) und alle
Spiele des Teams; gespielte führen zu den 16 Einzeln. Liegt unser eigenes Spiel bei
der Ligaleitung vor, bietet die Spieltag-Karte „Spielbericht übernehmen“ von selbst an.

**Mails und Push aus der App (Benachrichtigungen):** Der Server verschickt Mails über
Brevo (SMTP-Relay mit STARTTLS, eigener kleiner Client in `server/lib/mail.mjs`, keine
Abhängigkeit) und Push-Mitteilungen per Web Push (VAPID und aes128gcm selbst gerechnet in
`server/lib/push.mjs`; der Service Worker zeigt sie an, ein Tipp öffnet die App). Zwei
Mail-Absender: **blink180@wirtschaftln.de** für alles rund um die Liga und
**dart@wirtschaftln.de** für Allgemeines. Zugangsdaten und Schlüssel nur in der `.env` auf
dem Server (`BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, `DARTS_VAPID_PUBLIC`,
`DARTS_VAPID_PRIVATE` aus `node server/scripts/vapid.mjs`; siehe `deploy/env.example`).
Ohne sie bleibt der Server stumm, die App zeigt es im Dialog an.

Jede Mail geht als Text **und** als HTML im Look der App raus (multipart/alternative):
schwarze Karte mit blauem Schein, Logo und Wortmarke, Kicker in Rot (das
Thema), Titel in Anton, roter Knopf („Jetzt abstimmen“, „Zum Live-Ticker“ …). Außen folgt die
Seite dem Postfach (hell oder dunkel). Outlook rechnet im Dunkelmodus Farben um, deshalb liegt
jede Fläche zusätzlich als Farbverlauf darunter, den es nicht anfasst. Nichts wird doppelt gepflegt:
`textZuHtml()` in `server/lib/mail.mjs` baut das HTML aus dem Text – Leerzeile = Absatz, ein
Absatz, dessen erste Zeile mit „:“ endet, wird zur Liste mit Überschrift, zwei Leerzeichen in
einer Listenzeile trennen Name (links) und Ergebnis (rechts, fett), Links werden anklickbar.
Der Text bleibt die Wahrheit und reicht jedem Leser, der HTML abschaltet.

Die **Mitteilungszentrale** (`server/lib/mitteilungen.mjs`) verteilt elf Themen, jedes je
Konto als **Push + Mail, nur Push oder aus** (Profil → Konto → **Benachrichtigungen**; dort
auch „Push auf diesem Gerät einschalten“ – am iPhone nur in der installierten App).
Voreinstellungen: Zusage zum Spieltag fehlt (4–7 und 1–2
Tage vorher) und DiensDarts-Umfrage fehlt (3 Tage vorher, Samstag; Gast-Konten dabei;
entfällt an Dienstagen mit Ligaspiel): Push + Mail. Unser Ligaergebnis (beim Abschluss des Ligaspiels: Endstand, alle Einzel,
Man of the Day, Highlights): Push + Mail. Spieltag morgen (an die Zugesagten, mit
Aufstellung), Tabelle nach komplettem Spieltag der Ligaleitung, neuer Teamrekord
(höchstes Finish, höchste Aufnahme, kürzestes Leg – erkannt auf dem Gerät, das das
Ligaspiel abschließt), Anpfiff mit Ticker-Link, Kasse (Buchung auf dein Konto) und
Spielbericht noch nicht verschickt (nur an den Auslöser): nur Push. Konto und Sicherheit
(Passwort geändert, Anmeldung nach über 30 Tagen Pause): immer per Mail. Neues Mitglied:
aus. Jede Mitteilung geht je Konto nur einmal raus (`mitteilung_log`, der Schlüssel wird
vor dem Versand reserviert), auch wenn zwei iPads gleichzeitig dasselbe melden; die Jobs
laufen alle 30 Minuten (`handleApi.erinnerungen`), rechnen in Berliner Zeit und verschicken
nur zwischen 9 und 21 Uhr. Schlüssel: `zusage:<id>:<tag>:<7|2>`, `morgen:<id>:<tag>`,
`tabelle:<id>:<gewertete Spiele>` (ein Nachholspiel bringt eine zweite Meldung),
`training:tr<JJJJMMTT>`; verschobene Spieltage werden übersprungen, bis das neue Datum
steht. Push-Tag und -Topic sind Thema plus Schlüssel-Hash, damit zwei Kassenbuchungen
nicht zusammenfallen; Mitteilungs-Mails tragen `List-Unsubscribe` (führt zu
Profil → Konto → Benachrichtigungen) und `Auto-Submitted`. Die Termine kommen aus
`js/liga-daten.js` (`server/lib/liga.mjs`). Ereignisse aus der App:
`POST /api/mitteilungen/ereignis` – der Server nimmt nur Termine aus dem Spielplan, Links
auf die eigene Adresse und die drei bekannten Rekordarten an, Ergebnis und Anpfiff
höchstens zweimal je Spieltag und Tag. Alle elf Themen einmal als Beispiel an ein Konto (Mail und
Push, zum Ansehen des Designs): `node server/scripts/beispiele.mjs <e-mail>` auf dem Server –
nur für Julius, einen Knopf dafür gibt es in der App nicht mehr. Tests: `npm run test:mail`,
`npm run test:mitteilungen`.

Der Reiter **Training** ist das Dienstagszuhause: **DiensDarts** – Dart-Training
jeden Dienstag in der Bar Sehnsucht (mit Logo); fällt der Dienstag auf ein
Ligaspiel, gilt die Woche danach. Eine Umfrage fragt je Termin
**Bin dabei / Unsicher / Kann nicht** ab (serverweit, mit Bild und Namen aller,
die kommen). Darunter startet das **Übungs-Ligaspiel**: der komplette
Liga-Ablauf – 16 Einzel in Bogen-Reihenfolge, zwei Scheiben, Team-Stand,
Spielbericht – als **Probelauf gegen den nächsten Gegner** laut Spielplan (seit 28.11.
über den Game Day wie am Spieltag, siehe oben; Gäste
aus dessen Kader-Chips, Ausbullen, Heim/Gast wie am Spieltag, geteilt an zwei
iPads; danach Bericht, Unterschriften und Versand, vorbelegt nur mit der
eigenen Adresse, Betreff „[Test] …“, Adressen werden nicht gemerkt, keine
Mitteilung ans Team), gegen ein zweites eigenes Team **oder gegen Bots** in drei
Stärken (leicht ≈ 38er-Aufnahmen, mittel ≈ 52, schwer ≈ 72; Bots stellen sich
auf Doppel, busten nie und werfen nach kurzer Denkpause von selbst – und nur
im Übungsspiel, nirgendwo sonst). Übungsspiele zählen in **keine** Wertung,
weder Liga noch Classic – Siege gegen leichte Bots wären sonst farmbar; die
Bots sind versteckte Gastprofile und erscheinen in keiner Aufstellung oder
Rangliste. Im Training darf der Löwe übrigens brüllen – nur das echte
Ligaspiel bleibt feierfrei.

Der Reiter **Kasse** ist das **Kassenbuch des Vereins**, aufgebaut wie die
Excel-Vorlage der Kassenwartin: Kassenjahr, „Kasse führt: …“ und Anfangsbestand im
Kopf, darunter der Kassenstand mit Summe Einnahmen und Ausgaben, dann jede Buchung
mit Nr., Datum, Beschreibung, Kategorie (die Kategorienliste der Vorlage: Mitglieds-
beiträge, Startgelder, Spenden, Sponsoring, Sonstige Einnahmen bzw. Turnierkosten,
Ausrüstung/Dartpfeile, Getränke/Verpflegung, Raummiete, Verbandsgebühren, Sonstige
Ausgaben), Betrag und laufendem Saldo, unten die Summen und der Endbestand.
**Jeder Angemeldete trägt Einzahlungen und Ausgaben direkt ein** – sie stehen sofort
im Kassenbuch, eigene Buchungen darf man wieder löschen. Gast-Konten sehen die Kasse
nicht (der Server weist sie ab, wie beim Speichern der Ligatabelle). **Der Kassenwart** (Rolle
auf dem Server, siehe DEPLOY.md) **verwaltet alles**: jede Buchung ändern (✎) oder
löschen, Kassenjahr und Anfangsbestand einstellen, Beiträge für andere buchen. Für
alle steht der Knopf **„Per PayPal ins Vereinskonto einzahlen“** (der PayPal-Pool
des Vereins) da. Die Liste **Gründungsbeitrag** zeigt je Mitglied, ob der Beitrag
(50 €) bezahlt ist (Gast-Konten zahlen keinen Beitrag und fehlen in der Liste); „Ich habe eingezahlt“ bzw. beim Kassenwart „Bezahlt“ bucht ihn
mit Datum als Mitgliedsbeitrag (`/api/kasse`).

## Ligaspiel (SDM-Spielberichtsbogen)

Von jedem Spieltag im Liga-Reiter lässt sich mit **„Ligaspiel starten"** der
Spielabend nach SDM-Spielberichtsbogen aufsetzen: unsere vier **Positionen**
(vorbelegt mit den Zusagen des Termins), die vier Gegner als Namen (sie werden
Gäste dieses Geräts und beim nächsten Aufeinandertreffen wiedererkannt), Best
of 3 oder 5, **Finish-Anzeigen an oder aus** (aus ist Liga-konform, WDF 3.08) –
und auf Wunsch **geteilt an zwei Scheiben**, wie es die SWO ohnehin verlangt.

**Game Day nach dem Redesign (Nov. 2026, Entwürfe „Ligaspiel 1–8“):** Der Game Day ist
eine eigene Seite. Zuerst kommt die **Vorab-Seite „Wie spielt ihr heute?“** (Julius 28.11.
abends): in der App zählen oder nur Ergebnisse (wenn der Gegner, etwa auswärts, mit eigenem
System zählt), ein oder zwei iPads (zwei nur angemeldet und mit Netz), Namen im Live-Ticker,
Best of 3/5 und Finish-Anzeigen; „Ich schaue nur zu“ führt zum Zuschauen. Ist das andere
iPad schon da, hat es eingestellt: dann nur zum Nachsehen. Mit **einem iPad** nimmt das
Gerät gleich Scheibe 1 und trägt beide Teams ein; nur mit **zwei iPads** folgt
**„Wo bist du?“: Scheibe 1, Scheibe 2 oder Zuschauer** (darüber die Einstellungen kurz,
„ändern“ führt zurück; Zuschauer trägt nichts ein und schaut, sobald es läuft, live zu). Dann „Willkommen in
der <Lokal>“ mit der Uhr bis 20:00 (danach rot „über der Zeit“), die beiden Teams mit
Status „In Arbeit“/„Bereit!“ und den **vier Startspielern** (die Ersatzspieler stehen nur in
der Aufstellung, Julius 28.11.), und eine **Challenge** bis es losgeht: eine Zahl unter 100
mit Finishweg, groß; „Neu“ (klein, ohne Rahmen, direkt neben dem Finishweg) würfelt die nächste wie im Finisher (Zufallszahlen rollen gut
eine Sekunde immer langsamer, die neue landet mit kleinem Ruck, der Weg blendet ein).
„Ändern“ am
eigenen Team öffnet die **Aufstellung**: Reihenfolge **H1–H4 bzw. G1–G4 spielen, 5–8
sind Ersatz**, Status je Zeile antippen (gemeldet → Gastspieler → neu melden), Foto
(freiwillig, sonst Platzhalter; bleibt auf diesem Gerät und hängt nach dem Start am
Gast-Profil), × nimmt heraus; daneben der **Kader** in einer Spalte (unsere Konten
nach Skill, also Karriere-Schnitt absteigend, wer noch keinen hat ans Ende; beim Gegner die
Spieler laut Ligaleitung; ein Tipp setzt in die nächste freie Position oder nimmt heraus).
Positionen und Kader stehen im selben Raster gleich hoher Zeilen (Julius 03.12.); jede
Zeile hat rechts einen **Griff**: daran zieht der Finger einen Spieler auf eine Position
(die belegte gibt ihren Spieler frei), eine Position auf eine andere (tauschen) oder zurück
in den Kader (herausnehmen). Ohne Griff zieht eine Bewegung zur Seite oder kurzes Halten,
senkrecht scrollt die Liste. iPad hochkant: Positionen und Kader nebeneinander, Gegner
darunter; Handy: untereinander. Dazu „+ Spieler“ für einen **neuen Spieler** (Name, Anzeigename, Status
Gastspieler oder neu melden, U18, Geschlecht, Foto). Sind alle acht Positionen belegt,
kommt der Neue in die Spielerliste (bei uns als Gastprofil, beim Gegner als Chip vorn im
Kader, beim Start als Ersatz) und lässt sich später einwechseln; die Ersatzspieler vom Game
Day stehen im Wechsel-Dialog vorn. Fehlt einem unserer Spieler der
volle Name für den Bogen, steht das Feld direkt unter seiner Zeile. **BEREIT** prüft die
Seite (mit einem iPad für beide Teams führt es danach zur anderen), holt Unterschriften
für „neu melden“ und schließt das Fenster. Das Zahnrad zeigt die **Einstellungen**
(Finish-Anzeigen ohne/mit, Live
für Zuschauer mit/ohne Namen, Legs, Mitschreiben); sie gelten für beide Scheiben,
Scheibe 2 sieht sie nur. Dort auch „Einwerfen: freies Spiel“ und „Dieses iPad von der
Scheibe abmelden“. **Es startet nichts mehr von selbst:** sind beide Teams bereit,
erscheint **GAME ON** (nach 20:00 groß in der Mitte). Wer drückt, wartet („Warte auf
Scheibe 2“, Abbrechen geht), die andere Scheibe fragt **„Kann es losgehen?“** –
„LOS GEHT'S“ startet auf beiden das erste Einzel mit Ausbullen, „Noch nicht“ nimmt das
GAME ON zurück. Ist die andere Scheibe gerade woanders (freies Spiel, anderer
Bildschirm), kommt die Frage als Hinweis; um 20:00 erinnert ein Hinweis an den Anwurf.
Drücken beide im selben Moment, startet Scheibe 1. Nochmal GAME ON frischt ein
wartendes auf (es gilt drei Minuten). Antwortet die andere Scheibe nicht mehr (Akku,
WLAN; „nicht erreichbar“), steht beim Warten „trotzdem starten“, bzw. ein zweites
GAME ON startet. Der Server startet mit zwei Scheiben nur, solange beide bereit sind
und ein GAME ON steht – hat die eine es zurückgenommen oder geändert, startet
„LOS GEHT'S“ nichts aus altem Stand. Auch mit einem laufenden freien Spiel geht GAME ON
erst an die andere Scheibe; nach dem Start fragt die App, ob das freie Spiel
abgelegt wird. Ein laufendes freies Spiel oder Turnier wird nie still beendet.
Fotos und U18/Geschlecht aus „+ Spieler“ hängen an der Person (herausnehmen
löscht sie), die Einstellungen schlägt nur Scheibe 1 vor. Technik: Felder `w4–w7`/`g4–g7` für Ersatz,
`opt.ohneNamen` (geht als `liga.ohneNamen` in den Plan, der Live-Ticker zeigt dann nur
Kennungen), je Scheibe `gameOn` am Server (nur mit Bereit; jede Änderung, „Bereit“
zurück oder der Start nehmen es zurück; `gameOn: false` darf jede Scheibe senden). Neue
Game Days übernehmen die Ligaspiel-Voreinstellungen aus den Liga-Einstellungen.
Was der folgende Absatz zum Start um 20:00 und zu „Sofort starten“ sagt, ist damit
abgelöst; der Rest gilt weiter.

**Game Day (DRT-080):** Am Spieltag selbst ersetzt der Game Day den Startdialog (im
Nachtrag bleibt er). Er geht den ganzen Tag: über „Game Day“ auf der Spieltag-Karte
oder in der Zeile „Ligaspiel heute“ auf dem Startbild. Jedes iPad wählt seine Scheibe
(Handys, die nur nachschauen, wählen keine und ändern nichts): **Scheibe 1 trägt uns
ein, Scheibe 2 den Gegner**, umschaltbar mit „Hier eintragen“; steht nur ein iPad da,
trägt es beides ein. Beide sehen jederzeit beide Aufstellungen, dazu den Countdown bis
**20:00**. „Bereit“ prüft die eigene Seite, holt die Unterschrift von allen, die „neu
melden“ sind („Später“ geht), und legt die Aufstellung fest („Aufstellung ändern“ löst
das wieder). Danach sind Einwerfen und freie Spiele möglich. Um 20:00 starten beide
Scheiben von selbst und öffnen ihr erstes Einzel mit dem Ausbullen. Fehlt ein „Bereit“
oder läuft noch ein freies Spiel, wartet die App und weist hin; „Zum Ligaspiel“ legt
das Spiel ab (fertige Legs kommen ins Archiv) und wechselt. „Sofort starten“ geht
immer, fragt aber nach, wenn die andere Scheibe noch nicht bereit ist.
Technik: `S.ligaTag` auf dem Gerät, `POST /api/liga/tag/<st06-Datum>` als Abgleich
(je Feld gewinnt der letzte Schreiber, ohne Netz wird nachgereicht) und
`…/start`, das genau ein geteiltes Turnier anlegt, auch bei gleichzeitigem Start.
Scheibe 2 springt nach 10 s ein, wenn Scheibe 1 nicht startet. Tabelle `liga_tage`,
nach drei Tagen gelöscht, Unterschriften schon beim Start; Gast-Konten haben keinen
Zugang, Testkonten ihren eigenen Game Day. Ohne Konto läuft alles auf einem Gerät.

**Spielertypen (SWO):** Jede Zeile beider Teams trägt einen Status-Knopf, der
per Tipp wechselt: **gemeldet** → **Gastspieler** (nicht gemeldet; höchstens einer
je Team und Spiel, höchstens zwei Einsätze pro Saison, dann Nachmeldung) → **neu
melden**. Die Auswahl zeigt bei uns die vollen Namen. Hat jemand keinen hinterlegt, steht
der Anzeigename, und darunter erscheinen Vor- und Nachname: Bei Konten sind sie Pflicht und
werden beim Konto gespeichert (`POST /api/konto/voller-name`, nur solange dort keiner steht;
ohne Netz wird nachgereicht), ebenso beim Einwechseln. Bei uns steht in der Auswahl zusätzlich „Anderer Name (Gast oder neu)“
für jemanden ohne Konto, mit Vor- und Nachname darunter; beim Gegner setzt ein
Kader-Chip, den die Ligaleitung schon als Gast führt (gestrichelt), den Status
von selbst. Zwei Gastspieler in einem Team lehnt der Start ab. Wer „neu melden“
ist, bekommt bei „Bereit“ (im Nachtrag gleich nach dem Start) den Nachmelde-Bogen (Team und Name fest,
„Später“ erlaubt); spätestens vor den Unterschriften der Teamcaptains holt die
App die fehlende Unterschrift nach. Gastspieler stehen im Bogen als „Name
(Gast)“, Nachgemeldete als „Name (nachgem.)“. Der Wechsel-Dialog bietet die drei
Status für jeden an, der neu auf den Bogen kommt; vorbelegt ist „gemeldet“ für alle
aus dem Kader (Gastspieler, wen die Ligaleitung so führt) und „neu melden“ nur für
einen unbekannten getippten Namen.
Der Spielplan sind die **16 Einzel in vier Durchgängen, exakt in der
Reihenfolge des Spielberichtsbogens** (`LIGA_EINZEL`); jede Begegnung steht
als **H1 Name – G1 Name** da, und im Liga-Kontext erscheint der
**bürgerliche Name** aus dem Profil statt des Spitznamens (die SWO will keine
Künstlernamen). Jedes Einzel trägt seine Scheibe (S1/S2); je zwei Einzel laufen parallel, und jeder Spieler beider Teams spielt genau 2× an S1 und 2× an S2. Ist der Abend durch, wird der **Spielbericht am iPad unterschrieben**: „Unterschreiben“ öffnet nacheinander je einen Dialog für TC Heim und TC Gast (mit dem Finger, „Nochmal“ löscht; er geht nur über seine Knöpfe zu), danach die Mailadressen: fünf Zeilen mit Rolle, davon drei fest – unsere beiden Captains (Rolle am Konto, Einstellungen › Team › Rollen) und die Ligaleitung (Udo Kern, spielbericht@steeldart-muenchen.de) –, dazu der TC des Gegners, dessen Adresse die App je Team behält (Rückspiel, nächste Saison), und eine freie Zeile; alles ist änderbar, angemeldet kommt die Liste vom Server (`GET/PUT /api/liga/empfaenger`, Tabelle `liga_empfaenger`) und ist auf allen Geräten dieselbe, sonst gilt, was dieses Gerät zuletzt verschickt hat (die Mail geht an alle eingetragenen Adressen und in Kopie an unser Postfach). „Senden“ macht aus dem Bogen – genau wie er auf dem Bildschirm steht, mit allen Handkorrekturen und Unterschriften – ein zweiseitiges A4-PDF und öffnet das Teilen-Menü; die Adressen sind dann schon kopiert und werden in der Mail nur eingefügt. Ohne Teilen-Menü (Computer) wird das PDF heruntergeladen und die Mail mit Empfängern geöffnet. Ist auf dem Server der **Mailversand** eingerichtet (siehe „Mails aus der App“), schickt „Senden“ die Mail mit dem PDF direkt vom Server: Absender die Liga-Adresse des Servers mit dem Absendernamen des Teams (Einstellungen › Team), Kopie in dieses Postfach, ohne Teilen-Menü; schlägt das fehl, bleibt der Dialog offen und bietet das Teilen-Menü an. Im **Spielbericht** zeigt jede Einzel-Zeile die echte Bogennummer der Spieler: Wer eingewechselt wurde, steht dort als H5–H8 bzw. G5–G8. Bis zur Unterschrift ist jedes Feld anpassbar (auch die Einzel-Bezeichnung), Nachmeldungen und Proteste werden per Tipp auf „ja“ oder „nein“ angekreuzt. Sobald **beide TCs unterschrieben** haben, ist der Bericht **final**: kein Feld lässt sich mehr ändern, oben steht nur noch „Versenden“. **Abschluss:** Nach dem letzten Einzel wird das Ligaspiel nicht beendet. Es kommen zuerst die **Ergebnisse** mit den Highlights beider Teams (jedes Finish ab 100 und jedes gewonnene Leg bis 21 Darts je Spieler, nicht nur das beste; der Bogen wächst bei mehr als sieben Zeilen) und je einem **Man of the Match** (bis November 2026 „Man of the Day“, die Regel ist dieselbe: meiste gewonnene Einzel, dann Leg-Differenz, dann Average; bei Gleichstand geteilt), dann geht es zum Spielbericht. Erst wenn der unterschrieben und verschickt ist (oder „Abschließen ohne Senden“), ist das Ligaspiel abgeschlossen und die App kehrt ins Menü zurück: Es wandert ins Archiv, im Spielplan steht der Spieltag als „Abgeschlossen“ mit Endstand, Ergebnissen und Bericht und lässt sich nicht noch einmal starten. Bis dahin bleibt es komplett offen; auch der Spiel-Tab archiviert es nicht still. Ein Spieltag mit archiviertem, aber noch nicht abgeschlossenem Ligaspiel zeigt „Bericht offen“. Im **geteilten Ligaspiel an zwei iPads** geht der Spielerwechsel als geänderter Spielplan an den Server; das andere iPad übernimmt ihn beim nächsten Abgleich, ein dort laufendes oder fertiges Einzel bleibt unberührt. Fertige Einzel, deren Ergebnis wegen eines Funklochs nicht beim Server ankam, reicht die App bei jedem Abgleich nach. **Nachmeldungen** gehen über „Spieler nachmelden“ im Ligaspiel (oder den Knopf auf Seite 2 des Berichts): Team, Nachname, Vorname, U18 ja/nein und w/m/d, danach unterschreibt die Person mit dem Finger. Sie steht dann mit Unterschrift auf Seite 2, „Nachmeldungen: ja“ ist angekreuzt, und sie gehört zum Team (H5–H8 bzw. G5–G8), einsetzbar über „Spieler wechseln“. Jedes Einzel
**beginnt mit dem Ausbullen** (SWO Punkt 8, Fassung Oktober 2026): der
Gewinner wirft Leg 1 an, danach wechselt der Anwurf. Im Übungs-Ligaspiel gegen
Bots wirft der eigene Spieler ohne Ausbullen an. Die Übersicht zeigt den **Team-Stand** – groß die **Punkte
als Summe der gewonnenen Einzel** (jedes gewonnene Einzel = 1 Punkt, egal ob 2:0 oder 2:1), darunter Einzel und Legs – und die **Highlights** für den Bogen
(180er, High-Finishes ab 100, Shortlegs bis 21 Darts). Die
Wurf-Effekte sind im Ligaspiel (auch im Übungsspiel und in der Probe) im Standard aus –
mitten im Einzel lenkt der Löwe ab. Sind alte Bekannte zu Gast, lassen sie sich je Spiel
einschalten (Julius 29.11.): auf der Vorab-Seite des Game Day („Wurf-Effekte (60, 69, 180 und mehr)“,
reist als Einstellung zum anderen iPad), in den Game-Day-Einstellungen und mitten im Spiel
im Zahnrad der Übersicht (`lg.feiern`, `feiernAn`).

Tritt eine Position nicht an (nur drei gemeldet), wertet ein Tipp auf die
**Namen eines offenen Einzels** („Kampflos werten“: antippen, wer fehlt, dann
„W.O. werten“) es **kampflos**: der Anwesende gewinnt 2:0 (bzw. 3:0) mit vollen
Punkten nach Staffel – in der persönlichen Statistik und Rangliste zählt das
Einzel gar nicht (kein Wurf, kein Sieg, keine Niederlage). Über **„ändern"**
lässt sich die Wertung zurücknehmen; im geteilten Spiel wandert sie sofort
auf das andere Gerät und ist dort nicht mehr rückholbar. Haben **beide TCs den
Spielbericht unterschrieben**, ist das Ligaspiel festgeschrieben: keine Wertung
(kampflos, w.o.), kein eingetragenes Ergebnis, kein Spielerwechsel und kein
„Zurück“ über den letzten Checkout lässt sich mehr ändern, und ein späteres
Ergebnis vom anderen iPad übernimmt dieses Gerät nicht mehr (Dezember 2026).

**Nur Ergebnisse** (Oktober 2026): Zählt der Gegner mit seinem eigenen System,
wird beim Start unter **Mitschreiben** „nur Ergebnisse“ gewählt. Dann trägt
jedes Einzel in der Übersicht den Knopf **Eintragen**: ein Tipp, und die
möglichen Leg-Stände stehen als Kacheln da (Bo3: 2:0, 2:1, 1:2, 0:2 – Heim :
Gast wie auf dem Bogen, der Sieger klein darunter). Das Einzel ist damit fertig,
„ändern“ öffnet die Kacheln noch einmal, „Ergebnis zurücknehmen“ macht es wieder
offen (im geteilten Spiel nicht mehr, sobald das andere Gerät es hat). Die Legs
stehen ohne Würfe im Archiv: Siege, Niederlagen und die Leg-Bilanz zählen in
Liga-Statistik und Rangliste, Average und Darts je Leg gibt es für solche Einzel
nicht (im Verlauf bekommen sie keinen Average-Punkt). Was die Ligaleitung im
Spielbericht als Highlight gemeldet hat – 180er, Shortlegs, Highfinishes –,
rechnet die App für Spieltage ohne einen einzigen Wurf trotzdem in Rangliste
(180er, Bestes Leg, Höchstes Finish, für alle Teams) und Highlights der Saison
ein, zugeordnet über die Reihenfolge der 16 Einzel.
Mitschreiben in der App bleibt daneben möglich („Start“ klein rechts), und
umgekehrt lässt sich in jedem Ligaspiel ein Einzel, das der Gegner gezählt hat,
über **w.o. → „Nur das Ergebnis eintragen“** nachtragen. Bericht, Stand und
Endstand rechnen mit beidem wie immer.

**Nachtragen:** Ein vergangener Spieltag ohne Ligaspiel in der App zeigt auf
seiner Karte eine Statuszeile („Gespielt · Blink 180 10:6 · noch nicht im
Archiv“) mit dem Hinweis, dass erst das Übernehmen Siege in die Statistik und
den Spielbericht bringt – die Zahlen im Spielplan und in der Tabelle kommen ja
nur von der Ligaleitung. Dazu **„Von Hand nachtragen“** – das ist der normale
Start mit „nur Ergebnisse“ vorgewählt – und, sobald die Ligaleitung alle 16
Einzel gemeldet hat (`LIGA_SPIELTAGE` mit `partien`, dazu `aufstellung` für
die Bogen-Listen), **„Spielbericht übernehmen“**: ein Dialog ordnet jedem Bogen-Namen unserer Seite
ein Konto zu (ganzer Name, eindeutiger Vor- oder Nachname werden vorgeschlagen;
wer kein Konto hat, wird über den letzten Eintrag der Liste als dauerhafter Gast
angelegt – in die Liga-Rangliste kommt er erst mit Konto). Der Dialog ist ein
Vollbild wie der Ligaspiel-Start; fehlt eine Zuordnung, nennt die Meldung direkt
über „Übernehmen“ die offenen Namen und markiert ihre Zeilen rot,
die Gegner werden Gäste wie beim Ligaspiel-Start, und mit „Übernehmen“ liegt
das Ligaspiel abgeschlossen im Archiv – 16 Einzel mit Leg-Stand, Positionen,
Scheiben und Bogen-Nummern (G5/G6 für Eingewechselte), Bericht mit
„Nachmeldungen: nein“, angemeldet geht es wie jedes Spiel an den Server. Der
2. Spieltag (Cobblers Irish Pub, 23.10.2026, 10:6 für uns) wurde so
nachgetragen.

**Spielerwechsel** gibt es nach SWO: nur auf derselben Position, höchstens
8 Spieler je Team, der Wechsel greift für alle noch nicht begonnenen Einzel
der Position. Im geteilten Spiel reisen Wechsel und **Nachmeldungen** (samt
Unterschrift) im Spielplan zum anderen iPad, bei gleichzeitigen Änderungen werden die
Nachmeldungen beider Geräte zusammengeführt. Der **Spielbericht** –
Udos Bogen als Blatt – füllt sich automatisch (Teams, Spieler H1–H8/G1–G8
mit Vor- und Nachname aus dem bürgerlichen Namen, Legs je Einzel – kampflose
mit **w.o.** –, rechts das Ergebnis je Einzel wie auf dem Bogen – 1 : 0 oder 0 : 1 –,
Endergebnis als Summe der Legs und Punkte, Spielzeit, Highlights je Seite), jede
Zelle lässt sich antippen und korrigieren, und **„Drucken"** gibt Seite 1
plus das Nachmelde-/Protest-Leerformular als Seite 2 aus. Nach dem Abschluss
bleibt der Bericht über den Spieltag im Liga-Reiter abrufbar. Die Liga-Auswertung
(Mannschaft im Ligavergleich, Spieler-Rangliste mit Wertung, Einzelstatistik jedes
Spielers der Liga) steht im Reiter **Liga › Statistik** (seit 12.11.2026 dort, nicht
mehr im Reiter Statistik). Im Regeln-Reiter der Liga-Seite stehen dazu ein
FAQ für Neue und Udos Regelecke.

**Redesign November 2026 (Ligaspiel-Ablauf, Entwürfe „Ligaspiel 11/12“, „Liste 5a–17“,
„A/B/C“, hell und dunkel):** Übersicht, Dialoge, Spielende und Spielbericht des
Ligaspiels tragen die Tokens `--t-*` und folgen der Darstellung hell/dunkel
(`hellAblauf()` in `js/app.js`; Klassen `la-*`, Regeln in `css/styles.css` hinter
`@@LIGASPIEL-ABLAUF@@`). Das freie Turnier bleibt, wie es ist.
- **Übersicht (Entwurf „Ligaspiel 11“, überarbeitet von Julius am 28.11. abends; Zählen
  und Nur Ergebnisse gleich aufgebaut):** Kopf „LIGASPIEL“ (bzw. „· NUR ERGEBNISSE“) mit
  Spieltag, das LIVE-Schild nur, wenn man wirklich zuschauen kann (Zuschauer-Link vom
  Server), und rechts nur ein **Zahnrad** (Julius 29.11.): darin lassen sich mitten im
  Ligaspiel Finish-Anzeigen und Namen im Live-Ticker umstellen (reist im geteilten Spiel als
  geänderter Spielplan zum anderen iPad und zum Ticker, `planAnwenden` übernimmt `finish` und
  `ohneNamen`), dazu „Vorzeitig beenden“ und „Ligaspiel verlassen“. **Oben** links der Stand groß
  (Logos, Punkte, „9 von 16 Einzel · Legs 11 : 11“), rechts die **Highlights** als vier
  Kacheln (Wert in Gold, darunter „Name · Art“; bei Nur Ergebnisse mit „+ Eintragen“).
  **Darunter zwei Spalten**: Scheibe 1 links, Scheibe 2 rechts, die eigene trägt „dieses
  iPad“, GAME ON bzw. EINGABE der anderen Scheibe ist blass (ein Tipp fragt nach); bei Nur
  Ergebnisse auf einem iPad „Durchgang 1 und 2“ und „Durchgang 3 und 4“. Je Zeile steht
  **vorn, wer zuerst auf Bull wirft** (`LIGA_BULL_ZUERST`), mit Bogennummer (eingewechselt
  = eingekreist), das Ergebnis in der Mitte aus seiner Sicht, „läuft bei S2“, „bei S2
  hängengeblieben? ÜBERNEHMEN“ oder GAME ON/EINGABE (das nächste blau). Bei w.o. bleibt das
  Ergebnis mittig, „w.o.“ steht rechts daneben. **Unten über die ganze Breite die Wechsel**
  („WECHSEL n von 8“, rechts „Spielbericht“ und „WECHSELN / NACHMELDEN“, ist alles
  gespielt „ZUM SPIELENDE“) als Kacheln: ▲ rein mit Position und Name, ▼ raus leise, rechts
  der Rücktausch-Knopf; bis vier Wechsel stehen in einer Reihe doppelt hoch mit vollen Namen
  (rein und raus untereinander), ab dem fünften teilt sich die Reihe in zwei. Auf dem iPad
  quer steht alles fest im Rahmen: die Einzel stehen in voller Höhe unten, der freie Platz
  geht an Stand und Highlights, deren Zahlen, Logos und Werte mit ihrer Kartenhöhe wachsen
  (Container-Einheiten, Julius 29.11.: „schöner für Zuschauer, die weiter weg sitzen“); reicht
  der Platz nicht, rollen die Spalten innen. Schmaler rollt die Seite.
- **Wechselregel (Julius 28.11.):** Je Position gibt es höchstens einen Wechsel. Kommt
  Tobi für Dominik, sind die beiden ein Paar (`lg.wechsel`, reist mit dem Plan zum
  anderen iPad): auf der Position darf nur noch zurückgetauscht werden, und keiner der
  beiden springt für einen anderen ein. Das Paar gilt **sofort** mit dem Wechsel (Julius
  29.11.: „ab dem Zeitpunkt verheiratet“), auch ohne Wurf; nur eine abgebrochene Nachmeldung
  nimmt den Wechsel ganz zurück. Im Wechsel-Dialog stehen gesperrte Spieler gar nicht erst
  da, auf einer gewechselten Position nur der Partner (ohne Kader und „Neu“). Nach einem
  **Rücktausch** bleibt die Wechselzeile stehen, nur die Namen drehen sich.
- **Abbruch mitten im Einzel (Julius 28.11.):** Über die drei Punkte im Spiel „Abbrechen
  · w.o. werten“: wer abbricht oder gehen muss, verliert das Einzel. Die geworfenen Legs
  bleiben in der Statistik, der Gegner bekommt die fehlenden Legs (aus 1:0 für den, der
  geht, wird 1:2; `m.aufgabe`, gezählt über `ligaLegs` in Stand, Bogen, Ergebnis-Mitteilung und
  vorläufiger Liga-Rangliste, im Live-Ticker und auf der Webseite ebenso). Ein Tipp aufs
  Ergebnis zeigt die Wertung; ohne zweites iPad lässt sie sich zurücknehmen (falscher Spieler
  angetippt).
- **Spielbericht:** Die Spielerzeilen H1–H8/G1–G8 enthalten jeden, der laut Spielplan ein
  Einzel spielt, auch wenn die Liste eines iPads ihn nicht kannte (`ligaBogenListe`;
  Julius 28.11.: ein Eingewechselter stand als G4 statt G5).
- **Nach dem Abschluss (Julius 28.11.):** Nach dem Versand (oder „Abschließen ohne
  Senden“) und auf dem anderen iPad geht es in die **Auswertung im Liga-Bereich** statt
  ins Startbild: dasselbe wie das Spielende (Endstand, Man of the Match, alle Einzel,
  Rekorde, Highlights), aus dem Archiv, oben ein grüner Hinweis zum Versand, Knöpfe „Zum
  Spielplan“ und „Spielbericht ansehen“. „Ergebnisse“ an der Spieltag-Karte öffnet sie
  ebenso (`ligaAuswertungZeichnen`). Testspiel gegen ein zweites eigenes Team und gegen
  Bots starten über einen Dialog im neuen Stil, hell und dunkel. Ein Tipp auf die Namen eines offenen Einzels
  öffnet „Kampflos werten“ (dort auch „Nur das Ergebnis eintragen“).
- **Andere Scheibe (Julius, 28.11.):** Ein Einzel darf an der anderen Scheibe
  gestartet werden als laut Bogen geplant, wenn eine Scheibe zu lange braucht. Im
  geteilten Spiel fragt das iPad nach („Einzel 11 · geplant für Scheibe 1 – an
  Scheibe 2 starten?“, HIER STARTEN); die geplante Scheibe sieht es dann als
  laufend. Der Bericht bleibt beim Bogen (die Scheibe des Einzels ändert sich nicht).
- **Vorzeitig beenden (Julius, 28.11.):** Nur noch für den Notfall: alle offenen
  Einzel werden **kampflos für Heim** oder **kampflos für Gast** gewertet (2:0 bzw.
  3:0, ein hier angefangenes Einzel zählt mit, seine Würfe fallen weg wie bei jedem
  kampflosen Einzel – der Dialog sagt es dann). Ein Einzel, das gerade am anderen
  iPad läuft, bleibt unangetastet; hängt es über die Frist (Akku leer), zählt es wie
  ein offenes. Den Knopf gibt es nur, solange ein Einzel offen und der Bericht noch
  nicht von beiden TCs unterschrieben ist. „Was ist passiert?“ ist Pflicht und steht im Spielbericht auf Seite 2
  unter „Proteste und Anmerkungen“ (unter einer schon korrigierten Zeile), „Proteste: ja“
  ist angekreuzt; im geteilten Spiel reist der Grund mit dem Plan zum anderen iPad. Ein so
  gewertetes Einzel bietet beim Antippen „Wertung zurücknehmen“ (nur dieses Einzel) und
  „Vorzeitiges Ende zurücknehmen“ (alle so gewerteten Einzel wieder offen). Ist keins davon
  mehr kampflos, verschwindet der Grund aus dem Bericht (auch aus einer von Hand korrigierten
  Zeile) und „Proteste“ steht wieder wie vorher (Dezember 2026). Danach geht es
  **direkt zum Spielbericht**; abgeschlossen ist das Ligaspiel wie immer erst mit
  Unterschriften und Versand. „Offene Einzel entfallen“ und „verwerfen“ gibt es im
  Ligaspiel nicht mehr; das Übungsspiel kennt sie weiter (entfallen: die gespielten
  Einzel kommen ins Archiv, in der Liga-Wertung zählt nichts).
- **Nur Ergebnisse:** die 16 Einzel in zwei Spalten (Durchgang 1/2 und 3/4), je Einzel
  EINTRAGEN bzw. das Ergebnis zum Ändern; rechts Stand, Highlights, Wechsel und die
  Knöpfe. Der Dialog „Ergebnis eintragen“ wählt erst den Leg-Stand und speichert mit
  SPEICHERN; dazu freiwillig je Spieler **Highlights für den Spielbericht** (180er
  zählen, High Finish 100–170, Shortleg 9–21 Darts, beides nur mit gewonnenem Leg).
  Sie stehen am Einzel (`m.hlHand`) und erscheinen in Übersicht, Spielende und
  Bericht – nicht in Statistik und Rangliste (dort zählen weiter nur Würfe und was
  die Ligaleitung meldet). Im geteilten Spiel reisen sie mit dem Ergebnis zum
  anderen iPad; später ergänzte bleiben auf diesem iPad.
- **Spielende:** Endstand groß („Blink 180 gewinnt“, Einzel, Legs, Punkte für die
  Tabelle), je Team der **Man of the Match** mit Foto, Begründung und drei Werten,
  die **Rekorde der Begegnung** (bester Average in einem Einzel, höchste Aufnahme,
  bestes Leg, höchstes Finish, beste First 9 eines Legs, meiste 100+, längstes
  Einzel; die **Doppelquote** nur aus Einzeln, in denen jeder Dart des Spielers
  erfasst ist – sonst fehlt die Kachel, geschätzt wird nichts) und die Highlights der
  Begegnung (für den Bogen, große Aufnahmen ab 140, schöne Finishes unter 100, beste
  Legs). Bei Nur Ergebnisse stattdessen „Spieler des Abends“, alle Einzel und die von
  Hand eingetragenen Highlights.
- **Spielbericht:** am Bildschirm als Karten (Kopf mit Stand, Spielort und Zeiten,
  Spieler H1–H8/G1–G8, Einzelspiele, Highlights mit „Eintragen“, Angaben ja/nein,
  Seite 2 mit Nachmeldungen und Protesten, nach den Unterschriften „Bericht ist
  final“). Jedes Feld lässt sich antippen und korrigieren; es schreibt in den Bogen
  (`#bericht-blatt`), der unsichtbar daneben steht und weiter PDF, Druck und die
  gemerkten Korrekturen trägt. Unterschrift (Schritte TC Heim → TC Gast) und Versand
  sind mittige Dialoge.
- **Nachmelden:** dazu freiwillig ein **Foto** (Kamera oder Galerie, zugeschnitten wie
  ein Profilbild); es bleibt beim Gastprofil auf diesem iPad und reist nicht mit dem
  Spielplan. Ohne Foto steht ein Platzhalter mit Kürzel.

Die **Turnier-Übersicht** (Entwurf „Turnier Redesign“, überarbeitet Oktober 2026)
trägt dieselbe Kopfleiste wie das Setup, darunter die Titelzeile mit Format,
Spielerzahl und „N von M gespielt“ sowie „Turnier verlassen“. Links der Spielplan
nach Runden in flachen Zeilen: die nächste Partie ist hell umrandet und hat den
roten „Start“- bzw. „Weiter“-Knopf, offene haben dunkle „Start“-Knöpfe, fertige
treten zurück (Sieger fett, „fertig“). Gestartet wird direkt an der Partie – einen
„Nächstes Spiel“-Knopf gibt es nicht; erst wenn alles gespielt ist, erscheint
„Endstand ansehen“. Rechts oben die Tabelle (Siege weiß leuchtend, 0 gedimmt),
darunter die Turnier-Statistik je Spieler in drei Spalten. Im **Ligaspiel** (Entwurf „Ligaspiel“, Oktober 2026)
heißt die Spielplan-Karte „Spielplan · N von 16 gespielt“, die Zeilen tragen H1 bis
H4 (hell) gegen G1 bis G4 (gedeckt), die Scheibe als Schild, „läuft bei …“ für Partien
am anderen Gerät und einen leisen w.o.-Knopf; rechts steht groß der Punktestand der
Teams mit dem Live-Ticker-Knopf (rotes LIVE-Schild), darunter „Für den Spielbericht“
mit 180ern, High-Finishes und Shortlegs als Zeilen sowie „Spieler nachmelden“ und
„Spielbericht ansehen“ (die Turnier-Statistik entfällt dort). Die vier Dialoge des Ligaspiels sind
breite Bogen nach demselben Entwurf: **Spieler wechseln** (Heim und Gast in zwei
Spalten mit Status „gemeldet“, „Einzel läuft auf S1“, „Gastspieler“ oder
„nachgemeldet“; dann „Wechsel auf Position H2“ mit Kacheln: bei uns der Kader, beim
Gegner die Bank auf dem Bogen und sein Kader laut Ligaleitung, dazu ein anderer Name
und der Status gemeldet / Gastspieler / neu melden. „Neu melden“ führt gleich zur
Nachmeldung mit Unterschrift: der Spieler steht dann schon auf dem Bogen, das Team liegt fest,
„Wechsel zurücknehmen“ setzt die alte Besetzung wieder ein), **Spieler nachmelden**
(Team, Name, U18, Geschlecht, Platz auf dem Bogen und das Unterschriftsfeld in einem
Bogen; der Dialog geht nur über seine Knöpfe zu, ein Strich neben das Feld oder die
Zurück-Taste wirft nichts weg, und nach einem Neuladen steht er wieder da, solange der
Spontane noch nicht nachgemeldet ist), **Ligaspiel vorzeitig beenden?** (seit November 2026: siehe unten) und der **Spielbericht** in Kurzfassung (alle Einzel, Summe, Highlights,
„Teilen“ und „Bogen und PDF“ führen zum vollen Bogen).

Der **Sieger-Bildschirm** (Entwurf „Sieger“, Oktober 2026) trägt den Setup-Kopf,
darunter Pokal und „X gewinnt!“. Im Turnier steht das Podest (Zweiter links, Erster
in der Mitte und höher, Dritter rechts, mit Medaille, Siegen, Legs und Average)
neben Endstand und Highlights (180er, High-Finish, Bestes Leg, Höchster Ø); im
Ligaspiel der Punktestand groß und je Team der Man of the Day mit Highlights. Unten
„Zur Übersicht“ und der rote Hauptknopf (Turnier abschließen bzw. Weiter zum
Spielbericht). Am Handy quer entfällt die Endstand-Karte. Spielerwechsel und vorzeitiges Beenden wohnen unten im Spielplan-Kasten.
Am Tablet steht alles fest im Rahmen, der Spielplan scrollt innen; am Handy quer
entfällt die Turnier-Statistik.

**Zählen im Ligaspiel** (Entwurf „Zählen“, Redesign November 2026): Im Ligaspiel
(auch im Übungs-Ligaspiel) hat das X01 ein eigenes Spielbild in den Farben hell/dunkel
(Darstellung im Profil). Kopf: links „Einzel 5 von 16 · Scheibe 1 · Best of 3 · 501“,
rechts der Teamstand (Tipp darauf zeigt den Zwischenstand groß) und runde Knöpfe für
Tastatur, Tastenbelegung und das Menü (•••). Im Ligaspiel gibt es nur die Punkte-Eingabe wie im
Entwurf, keine Einzel-Darts – auch nicht über „Einzel-Darts ab Rest“ (Julius 28.11.; Autodarts
bleibt). **Mit
Tastatur** stehen zwei große Karten nebeneinander – Name mit Bogen-Position (H1/G2),
Legs, Schnitt des laufenden Legs („Leg-Schnitt“, seit 09.12.; der Schnitt des ganzen Einzels steht im Dialog nach dem Leg), der Rest in Plakatgröße, darunter der Finish-Weg (nur mit
Finish-Anzeigen; ein Tipp bucht ihn) und die letzten sechs Aufnahmen, die jüngste groß
vorn (ein Tipp darauf korrigiert sie); unten in der Mitte die getippte Zahl. **Von Hand**
stehen die Karten links untereinander, rechts Meldung, getippte Zahl, Schnellwahl und
Ziffernblock (Tastenfeld 380 bis 440 px, die Karten bekommen den Rest); ein Tipp auf ⌨
wechselt, die neue Ansicht gleitet einmal herein (nur beim Wechsel, nicht bei jeder Eingabe).
Einzelne Darts stehen nur dort, wo sie erfasst wurden (Autodarts) – die Punkte-Eingabe
kennt nur die Summe. **Wurfliste**: kommt eine Aufnahme dazu, gleitet jede Zahl von ihrem
alten an ihren neuen Platz, die bisher jüngste schrumpft dabei weich in die Reihe, die neue
blendet ein, die siebte aus (FLIP mit der Web Animations API, `lzFlugMessen`/`lzFlugStarten`;
ein Neuzeichnen mitten in der Bewegung läuft nahtlos weiter). **Warnungen**: mehr als 180
oder eine unmögliche Summe bleibt rot stehen und wackelt (Enter bucht nie). Mehr als der
Rest ist sofort überworfen (Bust), ohne Rückfrage (Julius 28.11.). Shift oder + gedrückt
zeigt alle Würfe groß, „*“ **gedrückt halten** (oder der Tipp auf den Teamstand) den
**Zwischenstand** mit dem, was gerade läuft; Loslassen führt zurück. Die Dialoge
tragen oben die Leiste des Ligaspiels (Spieltag, Teams mit Stand, Ort und Scheibe) über
dem weichgezeichneten Spielbild: **Checkout** – erst die Dartzahl (1/2/3, „D20 ist klar“),
bei offenem Doppel danach „Auf welchem Doppel?“ (seit 03.12.2026 auch ohne Finish-Anzeigen). Der Tipp auf die
Dartzahl bzw. das Doppel bucht das Leg sofort, „Leg bestätigen“ gibt es nicht mehr
(Julius 28.11.; Tastatur: 1/2/3 bucht, Pfeile wählen, Enter bucht; Löschen führt von der
Doppel-Frage zurück). Geht das Finish nur mit drei Darts (z. B. 141), entfällt die Frage nach
der Dartzahl (Julius 29.11.): gleich „Auf welchem Doppel?“, und steht das Doppel fest,
ist das Leg sofort gebucht; „Zurück“ führt dann zur getippten
Zahl. Das Enter, das den Checkout bucht, schließt „Leg gewonnen“ nicht gleich wieder.
Die Zahlen im Spielbild (Rest, getippte Zahl, Zifferntasten) stehen seit 29.11. wieder in der
Schrift des alten Liga-Modus und des schnellen X01: Barlow Condensed fett statt Anton. Die Tastatur-Wahl im Dialog „Leg gewonnen“ ist ein Ring mit runden
Ecken. Jedes Ligaspiel beginnt am iPad im **Tastatur-Modus** (beim ersten Einzel, am Handy
nicht); wer ihn im Lauf des Abends abschaltet, behält das für die folgenden Einzel.
Weitere Dialoge: **Leg gewonnen** mit Rest, Darts und Doppel (wenn erfasst), Shortleg- bzw.
Highfinish-Hinweis, Kurzstatistik und wer das nächste Leg anwirft, **Ergebnis nach dem
Einzel** mit Sieger, Legs, Average, First 9, 180ern, höchstem Finish, bestem Leg und dem
nächsten Einzel laut Bogen, **Aufnahme korrigieren** mit altem und neuem Wert. Das
**Ausbullen** im Ligaspiel trägt unten „Nicht da? w.o. werten“: es öffnet den
vorhandenen Dialog „Kampflos werten“, danach geht es in die Übersicht. Vorne steht, wer
zuerst auf Bull wirft (`LIGA_BULL_ZUERST`): jeder Spieler beider Teams bullt genau zweimal
zuerst und zweimal als Zweiter, die beiden gleichzeitigen Einzel an S1 und S2 stehen
gegengleich (Einzel 1 Heim, Einzel 2 Gast …). Die Reihenfolge der Partie (Heim, Gast)
bleibt dabei unberührt.

**Größe am iPad**: Die Ligaspiel-Ansichten (Zählen, Ausbullen, Übersicht, Spielende und
ihre Dialoge) sind für 1180 × 820 (quer) bzw. 820 × 1180 (hochkant) gezeichnet. Auf
größeren iPads (Pro 12,9") wächst alles im selben Maß mit (`--t-zoom`, CSS `zoom`,
gerechnet in `darstellungAnwenden`, auch beim Drehen; ändern die Safari-Leisten nur die Höhe
ein Stück, bleibt sie stehen); verkleinert wird nie, damit die Fingerziele mindestens 44 px
bleiben. Dialoge mit Unterschriftsfeld (`.la-sig`) bleiben unvergrößert, weil Safari
Fingerpositionen in vergrößerten Bereichen anders rechnet als Chrome; die Wurflisten-Animation
misst einmal aus, welche Pixel der Browser liefert (`zoomRectVisuell`).

**Statusleiste (iPad/iPhone)**: ohne `apple-mobile-web-app-status-bar-style` färbt iOS sie
in der `theme-color`. Die folgt jetzt der Seite – hell im hellen Bereich (#f6f3f1), sonst
dunkel –, zusammen mit dem deckenden Streifen `.ios-oben` (`--t-bg`); so legt iOS keinen
Glas-Blur über den oberen Rand.

Das **Ausbullen** (Entwurf „Ausbullen“, Oktober 2026) ist auf allen Spielarten
gleich: „Zurück“ oben links, Zielscheibe und Titel mittig, rechts oben der
Zusammenhang („Spiel 3 von 6“, „Cricket · 4 Spieler“). Zu zweit stehen zwei große
Karten – antippen, der wirft an (weißer Rahmen, blauer Schein, „wirft an“). Ab drei
Spielern links alle Namen in Wurf-Reihenfolge antippen, rechts füllt sich die
Reihenfolge, ein Tipp rechts nimmt wieder heraus; der Erste leuchtet, der Startknopf
zählt mit („Noch 2 antippen“) und wird rot, sobald alle stehen. In der Fernsteuerung
dieselben Karten in Plakatgröße, Auswahl per 4/6 und Enter.

Die vorgeschlagenen Felder in der Karte des Werfers sind zugleich Tasten: Antippen bucht
den Dart wie im X01 (in der Fernsteuerung nur Anzeige). Dasselbe gilt für Kaiwen in der
Einzel-Dart-Eingabe.
In der Fernsteuerung bucht die Clear-Taste den eingetippten Rest und Minus einen Bust,
genau wie im X01.

### Kaiwen (Team-Checkout)

Seit 29.11.2026 im Stil des Entwurfs **„Kaiwen“** (Spiel Teil 2, hell und dunkel): oben die
Zeile mit Spielart sowie PB und Rekord, links die Karte mit „Versuch n · Lenas wirft ·
danach Tobi“, groß der **Score** (die Zahl), daneben Rest, Darts („3 von 9“) und die neun
Punkte; darunter die Spieler (zuletzt, PB, beim Werfer der Weg zum Antippen) und der
Verlauf (✓/✗). Rechts die Eingabe wie bisher.

Allein oder zu zweit (Entwurf „Kaiwen“, Oktober 2026): die **Zahl** (zum Start 120)
in einem **Versuch von 9 Darts** finishen, Aufnahmen zu je 3 Darts abwechselnd, solo
wirft einer alle drei. Double Out und Bust wie im X01: Rest unter 0, Rest 1 oder Rest 0
ohne Doppel ist ein Bust, der Rest geht auf den Stand vor der Aufnahme zurück, die
Darts der Aufnahme sind verbraucht, der Nächste macht weiter. **Check: Zahl plus 10**
(übrige Darts verfallen), **nach 9 Darts ohne Finish: Zahl eins runter** (Untergrenze
2). Die Reihenfolge läuft über alle Versuche durch: wirft A, B, A, beginnt B den nächsten
Versuch, und nach einem frühen Check von A startet B die neue Zahl. Mehr als zwei in
der Aufstellung sperrt den Start mit Hinweis. Das Spiel hat kein Ende; „Spiel beenden
und auswerten“ im Menü zeigt die Zusammenfassung (höchste Zahl, Versuche, Checks und
Quote, Checks je Spieler, ob PB oder Rekord gefallen sind) und speichert.

Der Bildschirm zeigt Score und groß den Rest, die 9 Darts des Versuchs als drei
Gruppen mit dem Namen des jeweiligen Werfers, das Team mit PB, letzter Aufnahme (nur die
Zahl, auch beim Finish) und
dem Finish-Weg beim Werfer (Lieblingsdoppel, Darts in der Aufnahme, bis 170; der
Stellwurf nur, wenn im Versuch noch Darts folgen), den Verlauf als grüne und rote Chips
(nur die Zahl; die Runde steht im Untertitel) und rechts die
Eingabe: Punkte (Tastenfeld, Schnellwahl, Finish-Frage nach der Dartzahl, auch per
Tasten 1/2/3) oder Einzel-Darts (Wechsel-Knopf, die Wahl bleibt fürs Spiel), dazu die
Fernsteuerung mit Tastatureingabe (wie im X01: Clear bucht den eingetippten Rest, Minus
einen Bust, Plus oder Shift gedrückt zeigt die Aufnahmen des Versuchs groß). Die Tastatur zählt in
der Fernsteuerung auch dann, wenn das Tastenfeld zuletzt auf Einzel-Darts stand (DRT-053,
Julius 15.11.: nach dem Wechsel zurück kam keine Ziffer mehr an); nur eine angefangene
Einzel-Darts-Aufnahme muss erst dort zu Ende geworfen oder zurückgenommen werden, die
Anzeige sagt es. Testspieler setzen weder Rekord noch PB. In der
Rangliste steht der App-Rekord mit Namen in der Rekorde-Karte, die Spiele-Liste nennt
höchste Zahl und Checks. Nach jedem
Versuch steht kurz „+10“ oder „−1“ am Score. Undo wie im X01, auch über das
Versuchsende hinweg; der Stand übersteht ein Neuladen.

**Rekord und PB:** Der Rekord der ganzen App ist die höchste Startzahl, die je ein
Versuch erreicht hat (Ausgangswert 120), mit Namen und Datum; er wird aus allen
gespeicherten Kaiwen-Spielen (also auf allen Geräten mit Konto) und dem laufenden
Spiel gerechnet, ein Merker in `S.rekorde.kaiwen` überlebt das Archiv-Limit. Beim
ersten Überbieten im Spiel gibt es Banner und wackelnden Pokal, danach nur ein
Aufleuchten der Rekordzahl. Nach jedem Versuch pulsieren Score und Rest kurz grün
(Check) oder rot (verfehlt). Oben rechts steht im Kasten erst der PB (solo der des
Spielers, im Team der beste der Mitspieler), dann der Rekord mit dem Pokal vor der Zahl.
Jeder Spieler hat einen PB solo und einen im Team (steht
in seiner Karte, leuchtet beim Überbieten; fällt zugleich der Rekord, läuft nur die
Rekord-Animation). Undo nimmt Rekord und PB mit zurück. In der Rangliste gibt es die
Kacheln PB Team, PB Solo, Checks, Check-Quote (ab 5 Versuchen) und Versuche.

### Hunter (Mäusejagd auf der Scheibe)

1 bis 6 Spieler, je 3 Darts, reihum in Auswahlreihenfolge (kein Ausbullen). Gespielt
wird in **Board-Reihenfolge im Uhrzeigersinn** (20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3,
19, 7, 16, 8, 11, 14, 9, 12, 5, dann wieder 20), der Bull spielt keine Rolle. Die
**Startfelder** liegen fest: 2 Spieler 20 und 3 · 3 Spieler 20, 15, 16 · 4 Spieler 20,
6, 3, 8 · 5 Spieler 20, 13, 2, 7, 14 · 6 Spieler 20, 4, 15, 3, 16, 9 (Spieler 1 immer
auf der 20). Das Startfeld ist das erste Ziel; ein Treffer rückt weiter, schon der
nächste Dart geht aufs neue Ziel. **Jeder jagt den Vordermann:** Einholen reicht, wer
das Feld eines Gegners vor sich erreicht oder überspringt, fängt ihn (mit Boost alle,
die er überspringt). Gefangene fliegen raus und stehen ausgegraut auf der Scheibe, der
Fänger wirft seine Aufnahme zu Ende, der Letzte gewinnt (zu zweit entscheidet mit einem
Leben der erste Fang). Varianten beim Start: **Normal** (jeder Treffer 1 Feld), **Boost** (Single 1,
Doppel 2, Triple 3 Felder), **Handicap** (je Spieler eine Stufe: jeder Treffer, nur das
Doppel oder nur das Triple zählt, immer 1 Feld). Dazu die **Leben** (1, 3 oder 5): so
oft darf einer gefangen werden; wer gefangen wird und noch Leben hat, steigt seit
01.01.2027 **5 Felder hinter dem Jäger** wieder ein (Boost 7) und kann ihn gleich
selbst jagen. Kommt dort ein anderer dicht von hinten oder sitzt einer direkt davor,
rückt der Platz weiter nach hinten; zu fünft oder sechst ist es notfalls das Feld mit dem meisten
Platz nach hinten (`hunterEinstieg`). Erst der letzte Fang wirft ihn raus. Spiele von
vorher rechnen weiter mit der alten Regel (gegenüber, 10 Felder weiter; `g.einstieg` fehlt). **Solo** ist ein Training: einmal rund
um die Scheibe von der 20 zurück auf die 20, gezählt werden die Darts, der Bestwert je
Spieler und Variante leuchtet bei Verbesserung auf.

Seit 29.11.2026 im Stil des Entwurfs **„Hunter“** (Spiel Teil 2, hell und dunkel): Kopfzeile
in Versalien, Spieler unten als Karten (Name, Fänge, groß die eigene Zahl), rechts die große
Ziel-Taste, Miss und Bust, darunter ← und die drei Darts der Aufnahme.
Der Bildschirm folgt dem Entwurf „Hunter Spiel“: links der Kopf (Menü, Variante,
Spieler, wie viele im Spiel sind, rechts die Runde bzw. solo der Bestwert, der bei
Verbesserung leuchtet), darunter die Scheibe als Spielfeld in klassischen Farben (SVG,
20 Segmente, Zahlen innen am Rand). Das Zielfeld des Werfers leuchtet blau, bei Handicap
nur der zählende Ring; in der Mitte stehen der Werfer, groß sein Ziel („17“, „D17“,
„T17“) und wen er jagt („Jagt Anna · 3 Felder“, solo „noch 8 Felder“). Die Spieler sitzen
als farbige Marker mit Kürzel außen am Rand (auf einem Feld versetzt nebeneinander,
Bewegung als Animation, der Werfer größer mit weißem Ring, Gefangene grau), ein Fang
poppt als Banner über der Scheibe auf („Julius fängt Anna!“). Unter der Scheibe je
Spieler ein Chip mit Farbe, Name, Zielfeld, Fängen, MPR (Treffer je 3 Darts, live) und letzter
Aufnahme (solo Feld, Darts und MPR), bei mehreren Leben die restlichen als Herzen. Rechts Zurück und die drei Darts der Aufnahme, darunter die Tasten fürs
aktuelle Ziel: Boost mit Single groß, Doppel (+2) und Triple (+3), jeweils mit dem
Feld danach; Normal und Handicap mit einer großen Taste („jeder Ring zählt“ bzw. der
zählende Ring), dazu „Miss“ und „Bust“ (der Rest der Aufnahme verfällt, der Nächste ist
dran). Eine Aufnahme endet nach drei Darts oder mit Bust. Tastatur: 1, 2, 3 sind Single,
Doppel, Triple aufs Zielfeld, die Leertaste ein Miss, Enter ein Bust, Backspace oder Z
nimmt den Dart zurück. Undo dartweise, auch über einen Fang hinweg; der Stand
übersteht ein
Neuladen. Die Zusammenfassung nennt Gewinner, Fänge, Darts und Trefferquote je Spieler;
in der Rangliste stehen Siege, Fänge, MPR (Treffer je 3 Darts, ab 30 Darts), Trefferquote (ab 30 Darts), Solo Normal und
Solo Boost.

## Ablauf (X01 Turnier)

1. **Setup** – Antippen, wer heute mitspielt (2 bis 12 Spieler), Startpunkte (301/501/701) und Legs
   pro Spiel wählen. Spieler sind dauerhafte Profile mit Foto, siehe unten.
2. **Spielplan** – Es wird automatisch „jeder gegen jeden“ ausgelost und auf Runden
   verteilt (4 Spieler = 6 Spiele in 3 Runden).
3. **Bull-Off** – Vor jedem Spiel fragt die App, wer näher am Bull war. Dieser Spieler
   wirft im ersten Leg an, danach wird pro Leg abgewechselt. Ausbullen nach Entwurf (seit
   29.11.): zwei Spieler stehen links und rechts; ab drei Spielern zeigt ein Raster je eine
   Karte, die man in der Reihenfolge des Ausbullens antippt („1 · wirft an“, „2 ·
   Reihenfolge“ …; erneutes Antippen nimmt zurück). Mit Tastatur wählen die Ziffern,
   Rücktaste nimmt den letzten zurück, Enter startet.
4. **Spielen** – Eingabe wie unten beschrieben.
5. **Tabelle** – Sortiert nach Siegen, bei Gleichstand nach Leg-Differenz und dann
   nach Average. Sind alle drei Werte gleich, weist der Siegerbildschirm einen
   geteilten Sieg aus.
6. **Turnier-Übersicht (Entwurf, seit 29.11.)** – Oben das Format („Jeder gegen jeden ·
   4 Spieler · 501 Double Out · Best of 3“), LIVE, wenn zugeschaut wird, und das
   **Drei-Punkte-Menü** (seit 03.12.: im Turnier und seiner Übersicht kein oberes Menü
   mehr, das Zahnrad gibt es nur noch für die allgemeinen Einstellungen; die erreicht
   man hier über „Allgemein › Einstellungen“ im Menü). Die Namen stehen fett, der
   rechte rechtsbündig, die Zeilen mit GAME ON haben mehr Abstand.
   Darunter „Alle Spiele · x von y gespielt“: je Zeile die beiden Spieler und in der Mitte
   GAME ON (offen), der Stand (läuft, bei einem anderen Gerät mit „bei …“) oder das
   Ergebnis (antippen öffnet die Spielstatistik); die nächste Partie scrollt ins Bild.
   Daneben die Tabelle und die Highlights (Shortleg, höchste Aufnahme, High Finish, bester
   Average). Das **Menü** sammelt, was früher als Knöpfe auf der Seite stand: Klänge,
   Feiern, Eingabe (Punkte/Einzel-Darts, Einzel-Darts ab Rest), Spieler nachtragen oder
   abmelden, Verlassen, Turnier beenden.
7. **Nachzügler und Frühgeher** – „Spieler nachtragen oder abmelden" im Menü der
   Turnierseite ergänzt einen Spieler samt Spielen gegen alle bisherigen Teilnehmer.
   Die Spiele hängen nicht hinten an, sondern kommen ab der laufenden Runde in den
   Plan: höchstens zwei je Runde, solange er aufholt, danach eins je Runde (reichen die
   geplanten Runden nicht, folgen eigene Runden mit je einem Spiel). Im geteilten
   Turnier geht der erweiterte Plan sofort an den Server (`POST /api/tournaments/:id/plan`
   nimmt neue Partien an, keine darf wegfallen); die anderen Geräte übernehmen Spieler,
   Partien und deren Ergebnisse beim nächsten Abgleich, Tabelle und Sieger sind überall
   gleich. Tragen zwei Geräte gleichzeitig nach, setzt das langsamere auf den Plan des
   schnelleren auf und plant die Partie der beiden Nachzügler dazu. Auch Abmeldungen
   reisen im Plan mit (`raus`).
   Wer früher gehen muss, wird abgemeldet – auch mitten im Spiel über das Menü
   („Spieler muss gehen"). Zur Wahl: **An die Gegner werten** (eine angefangene
   Partie zählt als Aufgabe, die geworfenen Legs bleiben in der Statistik und die
   Legs des Gegners werden in der Tabelle aufgefüllt; jede noch nicht begonnene
   Partie geht kampflos mit z. B. 2:0 an den Gegner) oder **Spiele streichen**
   (entfallen ganz). In der Karriere zählt eine Aufgabe als normaler Sieg, ein w.o.
   gar nicht. Im geteilten Turnier gibt es nur „An die Gegner werten“, das als
   Ergebnis auch beim anderen iPad ankommt; eine Partie, die dort gerade läuft,
   beendet das andere iPad.
8. **Zwei Scheiben** – Im geteilten Turnier (Boards 2) ist jedes iPad eine Scheibe:
   wer anlegt S1, wer beitritt S2, oben im Spielplan umstellbar. Über dem Spielplan
   steht je Scheibe, was dort läuft oder als Nächstes dran ist; vorgeschlagen wird
   die erste offene Partie, deren Spieler gerade nicht an der anderen Scheibe stehen
   (sonst „wartet auf …“). Jede Partie trägt im Spielplan die Scheibe, auf der sie
   läuft oder lief.
9. **Zwischendurch** – Unter dem Spielplan lässt sich ein kurzes Nebenspiel starten
   (seit 03.12.2026 nur **Finisher** und **Schnelles 201**, ein Leg), vorausgewählt sind
   die Spieler, die gerade nicht spielen. Solange das Schnelle 201 läuft, startet keine
   Turnierpartie (es teilt sich den Spielbildschirm), die App bittet erst ums Beenden. Es ist ein normales freies Spiel mit eigener Statistik,
   jederzeit beendbar; „Spiel verlassen“ und „Zum Turnier“ führen zurück in den
   Spielplan. Wird im geteilten Turnier die eigene Scheibe frei, meldet das
   Nebenspiel einmal „Scheibe 2 ist frei“.

## Eingabe

**Punkte-Modus (Standard):** Die geworfene Gesamtpunktzahl der Aufnahme eintippen
(0–180) und mit `OK` bestätigen – immer, es wird nichts automatisch übernommen.
`←` löscht die letzte Ziffer; bei leerem Feld nimmt es die letzte Aufnahme zurück,
also zum Wurf davor und zum vorigen Spieler. Oben steht groß die getippte Zahl,
darunter eine Schnellwahl mit den häufigsten Werten (26, 41, 45, 60, 81, 85), die
sofort bucht; was den Rest überwerfen würde, bleibt grau und gesperrt stehen. Steht
beim Spieler am Wurf ein Finish an, zeigen die **drei Felder in seiner Karte** den Weg
(z. B. T20 T19 D12). Ein **Tipp auf den Weg** bucht ihn als Finish mit genau diesen
Darts – ohne Frage nach Dartzahl und Doppel, auch in der Fernsteuerung. Ohne Finish
bleiben die Felder leer.

Neben dem Rest steht die letzte Aufnahme, darunter kleiner, heller und weichgezeichnet
die vorige: eine neue Aufnahme rollt von oben herein und schiebt die alte eine Zeile
tiefer. Der Average oben rechts ist gut anderthalbmal so groß wie der Name.

**Einzel-Dart-Modus:** Schaltet automatisch um, sobald der Rest im Finish-Bereich
liegt (Standard: ab 170, in den Einstellungen auf 100/180/nie änderbar). Dann wird
Dart für Dart eingegeben: **Double** oder **Triple** sind Schalter oben im Zahlenfeld
(Tipp an, nochmal Tipp aus – keiner an heißt Single, sie schließen sich gegenseitig
aus), dann die Zahl tippen – plus `Bull` (mit Double `D Bull` = 50), `Bust` (die Aufnahme
ist überworfen: 0 Punkte, drei Darts, die schon getippten Darts bleiben dran) und `0` für
den Fehlwurf. Die
Tasten behalten dabei die Feldzahl (18 bleibt 18) und
bekommen ein kleines D bzw. T davor, damit das Zielfeld erkennbar bleibt. Die
vorgeschlagenen Kacheln sind zugleich Tasten: Wer die angesagte 14 trifft, tippt
einfach auf die Kachel „14“, statt sie im Zahlenfeld zu suchen. Geht mit den
restlichen Darts kein Finish mehr, steht in der nächsten Kachel gestrichelt der
**Stellwurf** wie im Finisher (42 Rest → „10“, damit 32 bleibt) – auch antippbar.

**Spielbild nach Entwurf für jedes X01** (Redesign „Spiel“ Teil 2, 29.11.2026, DRT-120):
Turnier, Schnelles X01 und Session zählen im selben Spielbild wie das Ligaspiel
(`#lz-spiel`, hell und dunkel). Was unten über Kopfleiste, Karten und Tastenfeld des
alten Bildes steht, gilt nur noch dort, wo es hier nicht anders steht.
- **Kopf:** links die Zeile je Spielart („Turnier · Spiel 10 von 15 · Best of 3 · 501“,
  „Schnelles Spiel · 3 Spieler · Leg 2 · Best of 3 Legs · 501“, „Session Solo · Leg 5 ·
  501 · Double Out“, online mit „Online mit …“), rechts ⌨ (Tastatur), ⓘ (Tastenbelegung)
  und ••• (Menü). Den Teamstand gibt es nur im Ligaspiel. **Punkte oder Einzel-Darts**
  wechselt man im Menü („Einzel-Darts eingeben“ / „Punkte eingeben“), die Tab-Taste geht
  weiter durch alle Modi; von selbst schaltet „Einzel-Darts ab Rest“ um.
- **Karten:** 1 Spieler eine Karte, darunter „Session heute · seit …“ (Legs, Ø Session,
  bestes Leg, 100+, 140+, Doppelquote bzw. höchstes Finish); 2 wie im Ligaspiel; 3
  untereinander; 4 im Raster 2 × 2; ab 5 stehen vier Karten: wer eben geworfen hat, wer
  am Wurf ist und die zwei nächsten. Je Karte Legs (bei Sätzen auch Sätze, im Schnellen
  Spiel über ein Leg die Darts) und der Leg-Schnitt (Average nur im laufenden Leg,
  Julius 09.12.; den Average des ganzen Spiels zeigen der Dialog nach dem Leg als „Ø Spiel“
  und das Spielende), der Weg als blaue Felder (antippen bucht das
  Finish), die letzten sechs Aufnahmen, die jüngste groß (antippen korrigiert sie).
- **Mit Tastatur:** eine Spalte je Spieler, unten die getippte Zahl; allein neben der
  Karte die Tabelle Leg | Session | Gesamt mit dem Average je Leg. Allein oder am Handy
  holt ein Tipp auf die Zahl die Zifferntastatur des Handys.
- **Punkte:** Schnellwahl 26 · 41 · 45 · 60 · 81 · 85 (in Finish-Nähe macht 85 bzw. was
  nicht mehr geht „Bust“ Platz) und das Ziffernfeld mit blau umrandetem OK wie in der
  Liga.
- **Einzel-Darts** (Entwurf ZaehlenEinzel): oben „Einzel-Darts ab Rest 170“ und die
  Summe der Aufnahme, darunter die drei Pfeile – geworfen („Pfeil 1“) oder als Vorgabe
  aus dem Finish-Weg, der nächste umrandet und antippbar; geht kein Finish mehr, steht
  der **Stellwurf** da („5 · auf 16“). Dann Double · Triple · Miss · Bust, 1 bis 20,
  Löschen · Bull · OK. Am Handy entfallen die drei Pfeile, Weg und Stellwurf stehen als
  Tasten in der Karte.
- **Autodarts:** am Desktop (700 bis 2399 px Breite) die Karten-Ansicht für den Blick vom Oche:
  allein und zu dritt mit Scheibe rechts, zu zweit zwei Boxen ohne Scheibe, ab vier links die
  Spielerliste und rechts die Bühne des Werfers (siehe „Spielansichten mit Autodarts am
  Desktop“ im Abschnitt Autodarts-Anschluss). Ab 2400 px (34 Zoll) allein und zu zweit die
  Großanzeige, ab drei dieselben Karten mit großer Scheibe (siehe „34 Zoll mit Autodarts“).
  Am Handy statt des Tastenfelds die Scheibe mit den Darts der Aufnahme und dem nächsten
  Ziel, darüber „Autodarts bereit“, darunter die drei Pfeile; „Aufnahme korrigieren“
  zeigt für diese Aufnahme das Einzel-Darts-Feld.
- **Dialoge:** Checkout (geht das Finish nur mit drei Darts, gleich das Doppel), Leg
  gewonnen (ab drei Spielern eine Spalte je Spieler; allein mit den Session-Zahlen und
  „Session beenden“) und im Turnier das Spielende mit Sieg, Stand, Werten, „Nächstes
  Spiel“, „Spielstatistik“ und „Letzte Aufnahme zurück“. Das Ende des Schnellen Spiels
  und der Session folgt mit Paket 3.
- **Handy:** hochkant Karten oben, Eingabe unten; auf kleinen Handys (unter 700 px hoch)
  werden die Karten zu Zeilen. Quer stehen die Karten links, die Eingabe rechts.

**Kopfleiste:** Links **•••** öffnet das Menü (Spiel und Stand, **Spiel verlassen**
oder **Weiterspielen** – ein Tipp daneben oder Esc schließt es). In der Mitte stehen
Spiel und Stand. Rechts **⌨** schaltet die Fernsteuerung (Board-Anzeige, siehe
unten) ein und aus – das Zeichen leuchtet blau, solange sie läuft –, und **⇄**
wechselt mit einem Tipp zwischen Punkten und Einzel-Darts. Die **Tab-Taste**
schaltet dieselben Modi im Kreis durch. Allein ist ⌨ der **Tastatur-Modus** (siehe
Fernsteuerung); die Kamera erscheint im Menü nur mit Server (siehe
[Kamera-Kopplung](#kamera-kopplung-linse)). Einen Rücknahme-Knopf im Kopf gibt es
nicht mehr – zurück geht es über **←** im Tastenfeld.

**Handy hochkant** (Handy-Block 2): zwischen Kopfzeile und Spielerkarten liegt
derselbe Abstand wie zwischen den Karten, links und rechts der Seitenrand der App;
ab drei Spielern brechen lange Namen auf zwei Zeilen um statt abgeschnitten zu
werden, und nichts Kleingedrucktes ist kleiner als 11 px.

Links unten im Zahlenfeld sitzt **←** (letzter Dart bzw. letzte Aufnahme zurück),
daneben **0** (Fehlwurf, rot) und rechts das helle **OK**: Es schließt die Aufnahme
mit einem Tipp ab und füllt die fehlenden Darts als Fehlwürfe auf – wer dreimal am
Doppel vorbeiwirft, tippt einmal statt dreimal „0", und die Dart-Zahl (und damit der
Average) stimmt. Die laufende Aufnahme steht dabei in den **drei Feldern der Karte**
des Spielers am Wurf: leer zu Beginn, jeder eingetragene Dart füllt eines (grün, wenn
er den Finish-Vorschlag trifft); in Finish-Nähe zeigen die restlichen Felder den Weg,
das nächste Ziel hell umrandet – die Wartenden haben drei leere Felder. Die
Bull-Tasten heißen einheitlich **Bull** (25) und **Bull ×2** (50), gelb wie überall.

**Fernsteuerung (Turnier-Modus):** Die Riesenanzeige für den Bildschirm, der vorn
am Board hängt. In **Liga-Einzeln** öffnet sie sich am Board-iPad (das sie einmal an
hatte) von selbst; im X01-Turnier und im Schnellen X01 schaltet sie der ⌨-Knopf
bewusst dazu – automatisch startet dort nichts. Die
Karten **bleiben an ihrem Platz** (zu zweit nebeneinander, ab drei Spielern im
2×2-Raster) – nach jeder Aufnahme wandert nur die Markierung zum Nächsten, und ab
drei Spielern nennt die Kopfzeile, wer danach kommt („Danach: Toni · Sepp“). Die
Reste stehen in Plakatgröße (wer nicht dran ist, tritt leicht zurück), der
Finish-Weg erscheint groß in den Feldern des Spielers am Wurf, sobald einer möglich
ist (der Wartende sieht seinen abgedunkelt). Der Rest steht allein und mittig in der
Karte – ohne die kleine letzte Aufnahme daneben –, und unten stehen links und rechts
die **letzten sechs Aufnahmen** je Spieler (Liga-Vorschrift; zu zweit fest links der
erste, rechts der zweite; ab dreien links wer wirft, rechts der Nächste) neben einer
großen Eingabe-Anzeige. Es gibt kein Eingabefeld und keine Tasten – deshalb blendet das iPad auch keine
Tastatur-Systemleiste ein, und die Seite scrollt nie. Alles läuft über die Tastatur:
**Ziffern** tippen, **Enter** bucht, **Löschen** nimmt erst Ziffern und dann
Aufnahmen zurück (auch über den Spielerwechsel hinweg), die Checkout-Abfrage
beantworten **1/2/3**, das nächste Leg startet **Enter**, und **Shift** gedrückt
halten zeigt die große Wurfliste (bis 13 Zeilen je Seite). **Tab** schaltet zum
nächsten Modus weiter (aus dem Turnier-Modus also zurück zu Punkte), **Esc**
(am Magic Keyboard ohne Esc-Taste auch **⌘+.**) beendet ihn direkt – und er
überlebt einen Neustart. **Ziffernblock ohne Pfeiltasten** (z. B. Satechi):
**8/2/4/6** = hoch/runter/links/rechts überall dort, wo Ziffern nichts zählen
(Dialoge, Ausbullen, nächstes Einzel), **/** = Tab, **+** gedrückt halten = Liste aller Würfe, **clear** = Rest buchen (Rest 50, „8“ + clear = 42 geworfen),
**-** = überworfen, **\*** = Team-Zwischenstand groß ein/aus (nur Ligaspiel); die
gewählte Schaltfläche ist bei Tastaturbedienung immer markiert. Das **ganze Einzel läuft über die Tastatur**, und
alle Anzeigen sind auf die Distanz vom Oche (~3 m) ausgelegt: Spielername,
Legs und Ø stehen groß in der Karte, die Dialoge sprechen Plakatgröße.
Nach einem Leg: **Enter** startet das nächste, **Löschen** nimmt die Eingabe
zurück; auch am Spielende wählen die **Pfeiltasten** zwischen Statistik und
„Letzten Dart zurück", Enter bestätigt. Auf dem **Ziffernblock** wirken dort, wo mit Pfeilen gewählt wird (Ausbullen, Leg-, Spiel- und Einzel-Ende), **2 = hoch, 8 = runter, 4 = links, 6 = rechts**; bei der Punkte-Eingabe und der Checkout-Frage bleiben es Ziffern. Das **Ausbullen** füllt am Board den
ganzen Bildschirm (Pfeile wählen, Enter bestimmt den Anwerfer), die
**Checkout-Frage** geht mit 1/2/3 oder Pfeilen + Enter, und die App nimmt am
Board die volle Gerätebreite ein – kein schwarzer Rand, der den Schein
abschneidet. Alle Dialoge füllen dabei den **ganzen Bildschirm** in maximaler
Schrift. Nach dem Einzel erscheint **8 Sekunden groß die Statistik der
Begegnung** (Ø, First 9, 180er, höchstes Finish, bestes Leg beider Spieler), dann geht es
**von selbst in die Übersicht** – im Ligaspiel in jeder Eingabe, sonst nur in der
Fernsteuerung. Enter oder „Zur Übersicht“ geht sofort, „Letzten Dart zurück“ bzw. Löschen
nimmt den Checkout zurück; nach dem letzten Einzel steht vorn „Ergebnisse & Man of the
Day“. Eine Liste der nächsten Begegnungen kommt nicht mehr dazwischen (Julius,
25.11.2026). In der Übersicht ist mit Tastatur das nächste freie Einzel der eigenen Scheibe
markiert (8/2 wählt, Enter startet), und am zuletzt hier gespielten Einzel steht
„Statistik“: dort lässt sich die letzte Aufnahme noch zurücknehmen, im Ligaspiel bis zur
ersten Unterschrift, im geteilten Spiel 15 Minuten lang (Löschen kurz nach der Rückkehr
führt ebenfalls dorthin). Ist alles gespielt, führt Enter zu den Ergebnissen.
Eine eigene Statistik-Seite gibt es in der Fernsteuerung nicht. Ein Tipp ins Bild tut
nichts; das Menü öffnet nur •••, und der ⌨-Knopf oben rechts beendet die
Fernsteuerung – damit niemand ohne Tab und Esc gefangen sitzt.

**Fernsteuerung am Handy hochkant** (Handy-Block 2): statt hoher leerer Säulen steht
**eine Zeile je Spieler** untereinander, volle Breite – links Avatar und Name (ganz,
notfalls zweizeilig) mit Legs und Darts, rechts der Rest groß, darunter die letzten
drei Aufnahmen mit Rest, wie sie unten in den Listen stünden (die haben hochkant
keinen Platz). Der Werfer trägt den Rahmen wie immer, das Eingabefeld bleibt unten.
Am iPad bleibt das Board-Layout.

**Allein: Tastatur-Modus** (Handy-Block 2). Mit einem Spieler schaltet ⌨ nicht auf die
Riesenanzeige, sondern tauscht das Tastenfeld gegen das **Eingabefeld** (quer rechts,
hochkant unten) – an einer echten Tastatur wie am Board (Ziffern, Enter, Löschen), am
Handy holt ein Tipp auf das Feld die Zifferntastatur des Systems. Darunter sechs
**Kacheln**: Average, First 9, Darts im Leg, 180er, höchste Aufnahme, höchstes Finish
(eine Checkout-Quote kennt die App nur aus Einzel-Darts), hochkant darunter die
letzten Aufnahmen als Liste. In der Session sind es die Zahlen der ganzen Session.
Hochkant zeigt die Karte nur den Rest groß und den Finish-Weg, die Aufnahmen stehen
allein in der Liste. **Quer** stehen sie rechts neben dem Rest: die letzte oben, die
vorletzte darunter, mit rotem Balken und dem Drehrad aus dem Punkte-Modus (die neue
kommt von oben, die alte rutscht eine Zeile tiefer); die Liste entfällt, das
Eingabefeld nimmt ihren Platz.

**Klang:** Jede gebuchte Eingabe klingt wie ein Pfeil, der ins Board schlägt –
**„Pomp"** (Julius' eigene Aufnahme, eingebettet in `js/sound.js`): beim
Einzel-Dart je gesetztem Pfeil (auch Double/Triple-Wahl), bei der
Punkte-Eingabe je Buchung (OK, Schnellwahl, Enter am Board),
im Cricket, Round the World und Finisher je Feld, und einmal beim
„OK" der Einzel-Darts. Jeder Tipp auf eine Ziffer, den Umschalter oder Double/Triple
gibt einen **ganz leisen, weichen Tastenton**; jede **Rücknahme gleitet** sanft
nach unten statt zu klicken. Im Online-Spiel klingt die Buchung des anderen auf
dem eigenen Tablet ebenfalls als Pomp, gefolgt vom Klopfen – die Tastentöne
bleiben lokal. War das Tablet zwischendurch dunkel, wacht der Ton von selbst
wieder auf. Im Online-Spiel geht außerdem **jeder einzelne Dart** der
Einzel-Dart-Eingabe sofort an die anderen Geräte: Rest und Kacheln laufen dort
live mit, und wer als Nächster tippt, tippt auf derselben Aufnahme weiter. Eine
**besondere Aufnahme des anderen (siehe „Wurf-Effekte“) wird auf allen Geräten gefeiert**, nicht nur auf dem,
das eintippt – auch wenn zwischen zwei Abfragen mehrere Aufnahmen lagen, beim
60er-Checkout und am Matchende. Geklopft wird **einmal je gebuchter Aufnahme**;
ein einzelner Dart des anderen gibt nur den leisen Einschlag. Die Einzeldarts
des anderen stehen **immer** in den drei Kacheln, egal ob das eigene Gerät auf
Punkte, Einzel-Darts oder Turnier steht – und solange er selbst einträgt,
kann hier niemand seine Darts versehentlich zurücknehmen.

Damit der Wartende nichts verpasst, hält die App im Online-Spiel den
**Bildschirm an** und die Audio-Sitzung offen; beim Aufwecken wird sofort
abgeglichen. Ist der Ton trotzdem gesperrt (iOS nach Neuladen), steht unten
der Knopf **„🔇 Ton an – einmal antippen"**. Fehlt die Verbindung, sagt es eine
Leiste oben, statt nur klein im Kopf; ganz ohne Netz steht dort „Kein Netz“, und
eine Zusage ohne Netz meldet sich statt still zu scheitern. Der Server meldet jede
Änderung sofort über eine Live-Verbindung; reißt sie ab (Deploy, Funkloch), baut die
App sie mit wachsendem Abstand wieder auf, und nur solange sie nicht steht, fragt die
App alle 2,5 s nach. Wer mitten in einer Aufnahme „Mitspielen“ tippt, übernimmt die
schon geworfenen Darts des anderen, statt sie zu löschen. „Speichern und beenden“
schickt den Stand mit Versionsnummer: Hat der andere inzwischen etwas zurückgenommen,
kommt sein Stand zurück und das Spiel läuft weiter, statt die Rücknahme zu
überschreiben; die zweite Fassung ersetzt dann die erste auf dem Server. Haben beide gleichzeitig dieselbe Aufnahme getippt, bleibt sie einmal
stehen – ein „bitte nochmal eintragen" kommt nur, wenn die eigene Eingabe
wirklich fehlt.

**Ton & Feiern** lassen sich im Setup abschalten (Klänge und die
Wurf-Effekte, Standard: beides an). Der Ton startet
nach der ersten Berührung (iOS gibt Audio erst nach einer Geste frei);
Browser ohne AAC bekommen einen synthetischen Ersatzschlag.

**Tastgefühl:** Jede gedrückte Taste **blitzt kurz hell auf** – auch bei
einem 30-Millisekunden-Tipp. So ist am Board immer klar, ob die Eingabe
angekommen ist; wer eine Taste hält, sieht sie erhellt stehen. Dialoge
blenden sanft ein statt aufzupoppen (unter 200 ms, bei reduzierter
Bewegung nur als Farbwechsel).

**Ausbullen ab drei Spielern:** Links stehen alle Namen 🎯, rechts wächst
die Wurf-Reihenfolge – einfach in der Reihenfolge antippen, in der geworfen
wird (wer am nächsten am Bull war, zuerst). Der letzte rückt von selbst
nach, ein Tipp rechts nimmt einen wieder heraus.

**Ausbullen mit Autodarts (seit v325):** Ist Autodarts eingeschaltet und verbunden, misst
die App das Ausbullen selbst. Geworfen wird in der Reihenfolge der Aufstellung, ein Dart je
Spieler; die Karte dessen, der wirft, ist blau umrandet. Jeder Dart gehört dem Nächsten ohne
Wurf, in seiner Karte steht groß der Abstand zur Mitte in Millimetern („23 mm“, zählt kurz
hoch; ohne Bewegung bei „Bewegung reduzieren“). Ein Dart neben der Scheibe steht als
„daneben“ da und zählt als weitester Wurf. Bis drei Spieler bleiben die Pfeile stecken, ab vier
Spielern steht nach jedem Wurf breit „Pfeil ziehen · dann wirft …“ über dem Fuß (seit v326,
Julius 27.12.); die Zeile unter der Überschrift sagt jeweils, was zu tun ist;
wer ohne Ziehen weiterwirft, wird trotzdem gemessen. Die Karten bleiben dabei gleich groß (seit
v327): der Platz für „Pfeil ziehen“ steht ab vier Spielern von Anfang an frei, die Zeile unter
der Überschrift ist so hoch wie ihr längster Text, und die Schrift in den Karten richtet sich
auch nach der Kartenhöhe. Nach drei Darts verlangt Autodarts das
Ziehen („Pfeile ziehen“), erst danach wirft der Nächste. Haben alle
geworfen, gleiten die Karten in die Reihenfolge (kleinster Abstand zuerst, mit Platz, Namen
und Abstand), unten läuft „GAME ON in 3 …“, und das Spiel startet von selbst (Enter startet
sofort). „Ändern“ hält den Countdown an und zeigt das Antippen von Hand mit der gemessenen
Reihenfolge. Bei Gleichstand (gleiche gerundete Millimeter) werfen nur die Betroffenen noch
einmal. Antippen hat immer Vorrang: wer eine Karte antippt oder mit Pfeiltasten, Tab oder
Ziffern wählt, bullt dieses Mal von Hand aus. **Löschen** nimmt den letzten gemessenen Wurf
zurück. Liefert die Brücke keine Koordinaten, bleibt es beim Antippen. Darts vom Ausbullen
werden nie ins Spiel gebucht: stecken sie beim Spielstart noch, zählt das Spiel erst nach
dem Ziehen (ein Wurf davor wird mit Hinweis verworfen). Unten links steht dezent die Lage
von Autodarts („Autodarts bereit“, „Pfeile ziehen“). Geteilte Ligaspiele an zwei Geräten
bullen weiter von Hand aus. Im Code: `bullAuto…`, `bullDart`, `bullOffen` in `js/app.js`
(Stand nur in `UI.bullAuto`, kein Datenmodell), das Abfangen in `buchen()` in
`js/autodarts.js` (`bullA`), Tests in `tests/autodarts.mjs`.

**Wurf-Effekte (Julius 27.12., v332, DRT-171):** Besondere Aufnahmen bekommen ein Motiv im
Vollbild, in jedem Eingabemodus. Grundsatz: groß nur, was selten fällt.

| Aufnahme | Effekt |
|---|---|
| 3 | eine Tomate fliegt aus dem Publikum heran, wird groß und zerplatzt; dazu Buhrufe |
| 26 | ein Heuballen weht unten durch, sonst nichts |
| 60 | der Löwe pulsiert, Stadionlärm, blau-weißes Konfetti vom Bildschirmrand (im Kaiwen auch) |
| 67 | zwei Hände außen, „Six Seven“, ohne Ton |
| 69 | ein Meme-Gesicht kommt jedes Mal anders herein, „Hehe“ |
| 110 / 112 | Rahmen blinkt blau und rot, US-Polizei bzw. US-Feuerwehr |
| 111 | drei Gläser stoßen an |
| 120 | Shanghai: der Drache. Getippt jede 120, mit bekannten Darts (Autodarts, Einzel-Darts) nur mit Single, Double und Triple 20 in einer Aufnahme |
| 140 und jede höhere ohne eigenen Effekt | das Publikum jubelt |
| 170 als Finish | Big Fish: ein Marlin |
| 180 | Ansager (dieselbe Stimme H wie der Score-Ansager) und Publikum mit 180-Schildern (im Kaiwen auch) |

- Mit 3 oder 26 **ausgemacht** kommt nichts. Ein Effekt nimmt keine Klicks an; geht ein Dialog
  auf, wird etwas zurückgenommen oder das Spiel verlassen, ist er sofort vorbei.
- Ein **Finish ab 110** läuft über dem Leg-Dialog bzw. der Siegerseite zu Ende. Der erste Tipp
  oder Tastendruck beendet dann nur den Effekt.
- **On Fire:** Ab 6 Darts im Leg brennt der Rand der Spielerkarte (auch in der Großanzeige),
  solange der Leg-Schnitt bei 70 oder darüber liegt, und die Zahl glüht (seit v334, vorher 9 Darts
  und über 80). Gehört zum Jubel: ist „Feiern“ aus, brennt nichts. Der Rand entzündet sich sichtbar,
  nach einem großen Effekt erst danach. Dunkel Feuer, hell ein elektrisch blauer Rahmen.
- **Bust-Stempel:** nur beim Zahlenfeld, auf der Karte des Werfers. Eine eingegebene 0 zählt auch.
  In der Tastatur-Ansicht und mit Autodarts gibt es ihn nicht.
- Im hellen Design ist der Schleier dahinter weiß. „Bewegung reduzieren“ kürzt alles auf ein
  ruhiges Bild. Schalter wie bisher „Feiern“ (Gerät) bzw. je Ligaspiel (`feiernAn`).
- `feiere` und `effektFuer` in `js/app.js` entscheiden, wann; `js/effekte.js` zeigt. Alle Töne sind
  erzeugt, keine Originalaufnahmen. Ruft ein Effekt die Zahl selbst aus, sagt
  `Effekte.spricht(zahl)` das anderen Ansagen.

**Finish-Vorschlag:** Über der Eingabe steht immer der sinnvollste Weg zum Double-Out
für den aktuellen Rest – und zwar passend zu den *noch verfügbaren* Darts der
Aufnahme (nach einem Dart also der beste 2-Dart-Weg). Der nächste Zielwurf ist grün
markiert, im Einzel-Dart-Modus ist die passende Zahl zusätzlich umrandet.

**Regeln, die die App durchsetzt:**
- Double Out: Wer mit einem Single/Triple auf 0 kommt, hat überworfen.
- Bust bei Rest unter 0 oder Rest 1 – der Stand vor der Aufnahme bleibt stehen. Im
  Ligaspiel fragt die App bei **mehr als dem Rest** erst nach: die Zahl bleibt gelb
  stehen, erst das zweite Enter (bzw. OK) bucht sie als überworfen, Löschen korrigiert.
- Bei Eingabe der Gesamtpunktzahl fragt die App bei einem Finish nach, mit wie vielen
  Darts ausgecheckt wurde (nur die tatsächlich möglichen Anzahlen stehen zur Wahl),
  damit der Average stimmt.
- **Welches Doppel?** (Julius, 12.11.2026, DRT-035): Danach fragt die App, auf welchem
  Doppel zugemacht wurde (auch im Ligaspiel, siehe unten) – per Ausschlussverfahren aus Rest und
  Dartzahl (`doppelKandidaten`): Steht das Doppel fest (32 mit einem Dart = D16), fragt
  sie nicht. Vorn stehen groß die naheliegenden Doppel – bei einem schon finishbaren Rest
  das Doppel selbst (erster Dart vorbei), das halbe nach einem Treffer ins einfache Feld
  und die nach einem Treffer ins Nachbarfeld (32 mit 2 Darts: D16, D8, D12), sonst das
  Doppel aus der Finish-Tabelle und die Lieblingsdoppel –; seit dem 12.11. (Julius) sind
  es genau drei große weiße Knöpfe in einer Reihe (die logischen zuerst, aufgefüllt in der
  Vorzugsreihenfolge), darunter alle anderen, die mit so vielen Darts möglich waren, als
  Raster mit großen Feldern (vier Spalten, quer sechs) – bedienbar mit ausgestrecktem
  Arm –, zum Schluss „Weiß nicht“. Das Doppel steht als
  `dd` an der Aufnahme (1–20, 25 = Bull) und zählt in Doppelquote und Doppel-Analyse:
  war der Rest vor der Aufnahme schon mit einem Dart zu machen, lagen alle Darts der
  Aufnahme auf einem Doppel (der erste auf dem des Rests, die weiteren auf dem
  Finish-Doppel), sonst nur der Finish-Dart. Im Ligaspiel fragt die App seit dem
  03.12.2026 (Julius) immer nach dem Doppel, auch ohne **Finish-Anzeigen** (die steuern
  nur noch Finish-Weg und Hinweise wie „D20 ist klar“).
- Mit 3 Darts unmögliche Summen (179, 178, 176, 175, 173, 172, 169, 166, 163) werden
  abgelehnt. Steht die getippte Zahl rot da (zu hoch oder unmöglich), fängt die nächste
  Ziffer einfach neu an – Löschen ist nicht nötig (Julius 03.12.2026).

**Spielerfeld, Undo & Korrektur:** Jeder Spieler hat eine Karte: oben Avatar, Name
(eine Zeile, bei Überlänge mit Ellipse) und darunter klein **Siege · Sätze · Darts**
(gewonnene Legs, Satzstand nur im Satz-Modus, Darts im laufenden Leg), rechts oben
der Ø. Darunter groß der **Rest**, fest in der Mitte, und rechts daneben **klein die
letzte Aufnahme** („345 | 60“, Bust rot durchgestrichen – eine 0 steht überall wie ein
Bust, auch im Verlauf). Wirft er wieder, rutscht die
alte Zahl wie in einem Drehrad nach unten und verblasst, die neue kommt von oben nach.
Einen Wurfverlauf gibt es im Spielbild nicht mehr – in der Fernsteuerung zeigt ihn
weiterhin Shift. **←** im Tastenfeld nimmt Dart für Dart bzw. Aufnahme für Aufnahme
zurück – auch über ein bereits gewonnenes Leg hinweg. Fällt ein Tippfehler an der
letzten Aufnahme erst später auf, genügt ein Tipp auf die kleine Zahl: Der Wert lässt
sich direkt korrigieren, solange das Leg damit schlüssig bleibt.
Nach jeder Rücknahme steht oben mittig ein Hinweis in den Farben der Darstellung, was
zurückgenommen wurde („Aufnahme 60 von Julius zurückgenommen“), zwei Sekunden lang
mit **Rückgängig**: das stellt den Dart bzw. die Aufnahme wieder her, solange seither
nichts eingegeben wurde. Ein zurückgenommener Checkout lässt sich so nicht
wiederherstellen, dort einfach neu werfen.

**Tastatur (am Laptop):** Ziffern, `Enter` = OK, `Backspace` = löschen, `z` = Undo.

## Autodarts-Anschluss (Test)

**Score-Ansager (seit 27.12.2026, v331, DRT-170):** Zählt Autodarts mit, sagt im X01 eine Stimme die
Aufnahme an, sobald der dritte Dart steckt (nicht erst beim Ziehen), rund 0,35 s nach dem Einschlag.
Niedrige Zahlen kommen ruhig, ab 100 fester, ab 140 laut. Überworfen oder 0 Punkte: „No score“.
Zum Beginn jedes Legs „Game on“ (nach dem Ausbullen), beim Finish „Game shot, and the leg“ bzw.
„… and the match“. Wird die stehende Aufnahme auf eine andere Summe korrigiert, kommt die neue Zahl.
Ruft ein Wurf-Effekt die Zahl selbst (`window.Effekte.spricht`), schweigt der Ansager. Schalter
„Ansager“ neben Klänge und Feiern (Spiel starten, Einstellungen › Spiel, Turnier-Menü), nur sichtbar
mit Autodarts, im Standard an; „Klänge“ aus schaltet auch ihn aus. Cricket und die anderen
Spielarten sagt er nicht an. Technik: `js/ansager.js`, je Ansage eine Datei in `ansager/`
(175 Stück, rund 3 MB, computererzeugte Stimme „H“ über Higgsfield/ElevenLabs, keine Aufnahme und
kein Klon eines echten Ansagers). Geladen wird beim ersten Autodarts-Spiel, danach liegen sie im
Offline-Cache; in `ASSETS` stehen sie bewusst nicht, damit Geräte ohne Autodarts sie nicht laden.
Das Einzeldatei-Bündel hat keinen Ansager.

**Flaches Querformat und viele Spieler (seit 22.12.2026, v315):** Ist das Fenster quer, aber nur
521 bis 819 px hoch (34 Zoll im Browserfenster oder mit Windows-Skalierung, Laptop, kleines iPad
im Safari-Tab), schrumpft das X01-Spielbild als Ganzes auf die vorhandene Höhe (`--t-flach`,
mindestens 0,62; die runden Knöpfe bleiben 44 px). Vorher lief dort der Rahmen des Spielers am
Wurf durch Namen und Zahlen. Round the World richtet Zahl, Name und Werte im Querformat nach der
wirklichen Kartenhöhe (Container-Einheiten), ab drei Spielern gilt das Zeilen-Layout für jede
Spielerzahl; hochkant ab sieben Spielern nur Name und Zahl, die Liste scrollt und hält den Werfer
im Bild. Der Finisher zeigt ab drei Spielern die Punkte-Kreise wieder und setzt hochkant den
Finish-Weg in eine eigene Zeile unter Name und Zahl. Hunter stellt ab fünf Spielern den Namen über
die Zahl (hochkant drei Chips je Zeile, die Scheibe gibt Höhe ab); auf 34 Zoll bleibt die Liste
im Bild, und die Zahl in der Scheibenmitte lässt Name und „Jagt …“ frei. X01 von Hand am iPad
hochkant (solo bis drei Spieler): die Werte stehen in einer Zeile und die Zahl ist kleiner, damit
der Name nicht mehr auf dem Kartenrahmen steht. Offene Randfälle: `BACKLOG.md`, DRT-159.

**34 Zoll mit Autodarts (seit 28.12.2026, v337):** Ab 2400 px Fensterbreite (`zoll34()` in
`js/app.js`, Klasse `z34` am `body`; geprüft auf 3440 × 1440, gelesen vom Oche aus etwa 2,4 m)
gelten für Spiele mit Autodarts dieselben Grundsätze wie am Desktop: die Aufnahme steht nur in
der Karte des Werfers und nirgends ein zweites Mal, die Scheibe ist so groß wie möglich, jeder
Platz bleibt fest. Die drei Felder der Aufnahme sehen in jeder Spielart und bei jeder
Spielerzahl gleich aus: dunkle Fläche, der Wert groß, darunter klein „Pfeil 1“ bis „Pfeil 3“,
der nächste Pfeil hell umrandet, eine Empfehlung (Finish-Weg oder Stellwurf) in Blau. Es gibt
keine gestrichelten Rahmen mehr, und der Stellwurf zeigt nur das Feld („15“), nicht mehr „auf
16“. Unter 2400 px, am Tablet und am Handy ändert sich nichts.
- **X01 allein und zu zweit:** die Großanzeige (unten). Die laufende Aufnahme und die letzten
  sechs Aufnahmen sind größer; die drei Felder der Aufnahme stehen ganz unten in der Karte und
  sind höher, die letzten Aufnahmen direkt darüber, Leg- und Match-Schnitt unter dem Rest. Ist
  das Fenster für die Großanzeige nicht flach genug (unter 1,9:1), gelten die Karten wie ab drei.
- **X01 ab drei:** die Karten vom Desktop (`lz-adk`, dazu `lz-z34`). Zu dritt links die Karten
  (der Werfer größer, der Rest rechts, darunter die Aufnahme), rechts die Scheibe. Ab vier steht
  die Scheibe in der Mitte, die Karten links und rechts davon (zeilenweise: 1 links oben, 2
  rechts oben, 3 links unten, 4 rechts unten).
- **Cricket:** Name, MPR und rechts daneben die Punkte groß in der Karte, darunter beim Werfer
  die drei Felder der Aufnahme (Tipp = von Hand korrigieren). Bis drei Spieler steht rechts nur
  die Scheibe mit einer Zeile darunter (Punkte und Marken dieser Aufnahme, nächste offene
  Zahl); ab vier gibt es keine rechte Seite mehr, die Tafel nimmt die ganze Breite.
- **Round the World:** Aufbau wie am Desktop (`rw3`): links je Spieler eine Karte, rechts die
  große Scheibe; die Aufnahme steht unter der Zahl, auf die geworfen wird.
- **Finisher:** wie am Desktop (`fn3`), die Aufnahme in der Karte. Ab vier bleibt die Scheibe
  und steht in der Mitte (`fn3-mitte`), die Karten links und rechts; in jeder Karte Name,
  darunter die Zahl an derselben Stelle, beim Werfer darunter die drei Felder im Querformat.
- **Kaiwen:** wie am Desktop (`kw4`): die Felder des Wegs links in der Karte, sie füllen sich
  mit den Würfen; die Scheibe nimmt die ganze Höhe, das Autodarts-Feld sitzt in ihrer Ecke.
- **Hunter** (`hu-ad`, seit v339 auf jedem Gerät mit Autodarts): die Scheibe groß in der Mitte,
  die Karten links und rechts (hochkant darunter), beim Werfer die drei Felder der Aufnahme;
  keine Eingabetasten. Ein Tipp auf einen geworfenen Pfeil oder „Aufnahme korrigieren“ im
  Drei-Punkte-Menü holt die Tasten.
Die älteren Ultra-Ansichten (nächster Absatz) gelten damit nur noch für breite Fenster unter
2400 px (ab 1500 px und 1,9:1), soweit dort nicht die Desktop-Ansicht greift, und ohne Autodarts.

**34 Zoll für alle Spielarten (seit 30.11.):** Auf großen Schirmen wachsen die Spielbilder von
Cricket, Round the World, Finisher, Kaiwen und Hunter wie das X01-Spielbild im selben Maß mit
(`--t-zoom`, ab 2400 px Breite bis 1,8-fach, sonst höchstens 1,5). Cricket mit Autodarts bekommt
ab 1500 px und 1,9:1 nach Entwurf „CricketUltra“ eine dritte Spalte: der Spieler am Wurf, die
Aufnahme, Punkte und Marken dieser Aufnahme, die nächste offene Zahl für ihn und für alle. Round the World mit
Autodarts und zwei Spielern zeigt dort nach Entwurf „RtwUltra“ links und rechts je Spieler eine
Tafel (Zahl, Darts der Aufnahme, Stationen, Kennzahlen) und in der Mitte die Scheibe. Der Finisher macht es
genauso (Entwurf „FinisherUltra“: Rest, Weg, Darts der Aufnahme, Punkte als Kreise). Kaiwen (mit Autodarts,
Entwurf „KaiwenUltra“: Karte | Scheibe | PB, Rekord, Team, Verlauf) und Hunter (Entwurf „HunterUltra“:
Ziel und Aufnahme | Scheibe | die anderen Spieler groß) ordnen ihre Teile auf 34 Zoll ebenfalls in
drei Spalten.

**Autodarts in Finisher und Kaiwen (seit 30.11.):** Wie in Cricket und Round the World steht
rechts statt der Tasten die Scheibe mit dem nächsten Ziel des Finish-Wegs, darunter die drei
Pfeile und „Aufnahme korrigieren“ (holt für diese Aufnahme die Tasten). Hunter zeigt seit
v339 mit Autodarts ebenfalls keine Tasten mehr, nur die Scheibe und die Karten. Am Desktop (seit v329) stehen die Würfe in den drei Kacheln des Spielers,
unter der Scheibe steht nichts mehr (siehe „Spielansichten mit Autodarts am Desktop“).

**Kaiwen mit Autodarts (seit 07.12., 43 Zoll):** In der Karte steht groß und mittig die Zahl,
die noch zu werfen ist; sie zählt mit jedem Dart herunter (einen eigenen „Rest“ gibt es dort
nicht mehr). Darunter die drei Aufnahmen als 3er-Blöcke mit Namen. Oben links der
Rundenzähler, oben rechts die Zahl des Versuchs (mit +10/−1). Rechts in der Karte die
Statistik dieses Spiels: Check-Quote (mit Ø Darts je Check und Serie), „Ziel getroffen“ (Dart
genau auf dem Feld des angezeigten Wegs, dazu „richtige Zahl“ in beliebigem Ring) und
Doppel-Quote des Werfers sowie die letzten 10 Runden als Pfeile; sie ersetzen dort die
Verlauf-Chips. Dafür merkt sich jeder Einzeldart sein Ziel (`z`, wie im X01).
Unter der Scheibe stehen neben den drei Pfeilen die Punkte der Aufnahme; vor dem ersten Dart
der nächsten Aufnahme bleibt die letzte gedimmt stehen („Zuletzt“). Solo steht der PB nur
noch oben rechts, nicht mehr zusätzlich beim Spieler.

**Kaiwen breit (seit 07.12., dritte Runde nach dem Test am 34-Zöller):** Ab 1200 px Breite und
Seitenverhältnis 1,5:1 (Fernseher, 34 Zoll; nicht das iPad) drei Spalten, die Scheibe steht in
der Bildmitte genau unter der Autodarts-Anzeige: links die Karte mit Runde, Zahl, großer
Restzahl, den 3er-Blöcken und dem Weg als drei große Kästen („Finish“ bzw. „Stellen auf …“; je
Pfeil das Ziel, schon geworfene Pfeile bleiben leer); in der Mitte die Scheibe und darunter wie
am iPad die drei Pfeile mit den Punkten der Aufnahme; rechts PB und Rekord, daneben oben rechts
rund das Menü ••• und die Tastatur, darunter die Statistik mit den letzten 10 Runden als Pfeile
in einer Reihe (grün hoch = gecheckt, rot runter = verfehlt). Ein Check feiert kurz über der
Zahl („Check! +10“ mit Lichtring und Funken), ein Fehlversuch lässt die Zahl kurz rot leuchten,
daneben −1.

**Treffer an der echten Stelle in allen Spielen (seit 07.12.):** Cricket, Round the World,
Finisher, Kaiwen und Hunter speichern zu jedem Autodarts-Dart die Position (`ax`, `ay`) wie das
X01; die Scheibe zeigt den Dart dort, wo er steckt (Fehlwürfe mit Position daneben), statt in
der Feldmitte. Den Abgleich von Einheit und Achsen liefern die X01-Darts der Mitspieler.
Im Hunter stehen die Darts der laufenden Aufnahme als gelbe Punkte auf der Spielscheibe, nach
dem dritten bleibt die Aufnahme gedimmt stehen bis zum nächsten Dart; die Hunter-Scheibe ist
gezeichnet statt maßstäblich, der Abstand zur Mitte wird deshalb je Ring umgerechnet.

**Großanzeige (34 Zoll, seit 26.11.):** Ist Autodarts an und das Fenster breit (ab 1,9:1,
mindestens 1500 px), zeigt ein X01-Spiel mit einem oder zwei Spielern die Großanzeige nach
Entwurf: Spieler links und rechts (Rest, Aufnahme mit Finish-Weg gestrichelt, ab 2400 px blau gefüllt, letzte
Aufnahmen, Leg- und Match-Average, Legs), in der Mitte die Scheibe mit den Darts der
Aufnahme. Seit 07.12. wie im Kaiwen: nur die Zahl des nächsten Ziels (Finish, Stellwurf,
sonst die 20) in Farbe, der Rest abgedunkelt; vor dem ersten Dart steht die letzte Aufnahme
gedimmt. Die drei Kästen (Weg bzw. geworfene Pfeile) stehen mittig, die laufende Aufnahme
zählt groß vorn in der Reihe der letzten Aufnahmen hoch und rückt mit der nächsten Aufnahme
nach rechts. Der Autodarts-Zustand über der Scheibe ändert sich sofort mit Autodarts, nicht
erst beim nächsten Dart. Allein im Training rechts (seit 04.12., umgebaut 07.12.) eine Tabelle
„Dieses Leg · Alle“ mit dem Abstand als Pfeil (grün ▲ besser, rot ▼ schlechter; Schnitt,
Erste 9, Doppelquote, T20-Quote, Darts/Rekord) und darunter „Legs heute“: die letzten sechs
Legs als Säulen, das laufende steigt und fällt mit jedem Dart, gestrichelt „Ø alle“ hinter den
Säulen. Die Darts der offenen Aufnahme zählen überall schon mit.
Gebaut auf 3440 × 1440 und skaliert. „Eingabe“ oben rechts blendet sie aus (Menü),
„Großanzeige“ unten links holt sie zurück. Hell oder dunkel: im eigenen Profil
in der Konto-Kachel unter „Darstellung“ (gilt vorerst nur hier). Das Livebild der Kameras fehlt noch.

**Fehlwurf ist eine 0 (seit 01.01.2027, v339):** In allen Spielbildern steht ein geworfener
Fehlwurf als „0“ in der Kachel, nicht als „–“ oder „Miss“. Drei Fehlwürfe im X01 zeigen
„0 0 0“ und wie ein Bust „Bust“; gebucht wird unverändert eine 0. Die Tasten heißen weiter „Miss“.

**Aufnahme steht bis zum Ziehen (seit 04.12.):** Im X01 mit Autodarts wird die Aufnahme nach
dem dritten Dart oder einem Bust nicht sofort gebucht: Darts, Summe (bzw. „Bust“, Rest schon
der von vorher) und „Pfeile ziehen“ bleiben stehen, bis Autodarts das Ziehen meldet. Bis dahin
lässt sie sich korrigieren (Dart zurück, „Aufnahme korrigieren“); stellt Autodarts selbst einen
Dart um (`korrektur`), stellt die App ihn mit um und rechnet Bust/Finish neu. Gebucht wird beim
Ziehen, mit „Weiter“ (im Spielbild und in der Großanzeige) oder spätestens mit dem ersten Dart
der nächsten Aufnahme. Weitere Darts nach einem Bust zählen nicht. Wurf-Effekte kommen schon
beim dritten Dart. Ein Finish bucht weiter sofort.

**Korrigieren, zurück, zurücksetzen in jeder Spielart (seit 16.12.; am Desktop seit v329 über
das Autodarts-Feld und das Drei-Punkte-Menü, siehe „Spielansichten mit Autodarts am
Desktop“; ab 2400 px seit v337 genauso, Hunter seit v339 überall):** Am Handy stehen unter der Scheibe
in X01, Cricket, Round the World, Finisher und Kaiwen „Aufnahme korrigieren“ und „Autodarts
zurücksetzen“; die Großanzeige hat
beides oben rechts. Beim Korrigieren führt „Zurück zu Autodarts“ über den Tasten zur Scheibe; wo
dort kein Platz ist (Cricket hochkant), wird der Zustands-Knopf oben in der Mitte dazu. Von
selbst geht es zurück, sobald die korrigierte Aufnahme gebucht ist, beim Verlassen des Spiels und
am Spielende. Wer mit ← in die vorige Aufnahme geht, bleibt bei den Tasten (`UI.adKorr = {id,
nr}`, `adStelle()`, `adVonHand()` in `js/app.js`). Außer im X01 bucht der dritte Dart sofort:
Nimmt man ihn zurück, solange die Pfeile stecken, ist die Aufnahme wieder offen, und die App
setzt Autodarts zurück wie mitten in der Aufnahme (`wiederOffen()` in `js/autodarts.js`).
„Autodarts zurücksetzen“ lässt die Aufnahme in der App stehen und füllt nichts auf. Werden die
Pfeile während der Korrektur gezogen, wartet das Ziehen, bis man zurückgeht oder der Nächste
wirft; so lange wird Autodarts nicht zurückgesetzt. Geht man in eine frühere Aufnahme, während
ein Dart der späteren noch steckt, zählen neue Darts für die offene, und Autodarts wird
zurückgesetzt. Nach dem Neuladen weiß die App weiter, welche Darts stecken (`sessionStorage`
`dart-autodarts-lauf`, 30 min). Tastatur: K schaltet hin und zurück, Entf/⌫ nimmt beim
Korrigieren den letzten Pfeil. Kaiwen: ← über die Aufnahmegrenze nimmt mit Autodarts nur den letzten Pfeil zurück.

**Spielansichten mit Autodarts am Desktop (seit 27.12., v329, zweite Runde v330, dritte v331, DRT-169):** Gilt für Spiele mit
Autodarts auf normalen Bildschirmen (700 bis 2399 px Breite, über 520 px Höhe;
`adDeskFenster` in `js/app.js`). Handy, Spiele ohne Autodarts,
Ausbullen bleiben, wie sie waren (Hunter siehe „34 Zoll mit Autodarts“); 34 Zoll (ab 2400 px) übernimmt seit v337 denselben Aufbau, siehe „34 Zoll mit Autodarts“. Grundsätze: alles vom Oche lesbar, die Zahl, auf
die geworfen wird, so groß wie möglich; keine Statistik (höchstens eine kleine Zeile unter dem
Namen); **genau ein Autodarts-Feld** – mit Scheibe mittig darüber, ohne Scheibe im Kopf –,
der schwebende Chip ist ausgeblendet; ein Tipp auf das Feld öffnet das Menü (Autodarts neu
starten, Aufnahme korrigieren). Die drei Kacheln „Pfeil 1–3“ liegen
in der Box des Spielers, zeigen den Finish-Weg als blaue Vorgabe und füllen sich mit den
Würfen; unter der Scheibe steht nichts mehr (Ausnahme Cricket: die drei Kacheln). Die Links
„Autodarts zurücksetzen“ und „Aufnahme korrigieren“ unter der Scheibe sind weg:
„Autodarts neu starten“ steht im Menü hinter dem Autodarts-Feld, „Aufnahme korrigieren“ zusätzlich als
Eintrag im Drei-Punkte-Menü des Spiels. Ein Tipp auf eine Kachel korrigiert: im X01 als Popup
für genau diesen Pfeil, in den anderen Spielarten holt er für die Aufnahme die Tasten.
**Jeder Spieler hat einen festen Platz**, nichts wird umsortiert; wer am Wurf ist, ist größer
und hell umrandet.
Je Spielart: **X01** allein links die Karte mit dem großen Rest und den Kacheln, rechts die
große Scheibe; zu zweit keine Scheibe, zwei gleich große Boxen nebeneinander (seit v331 auch die
des Werfers nicht breiter, ebenso im Turnier), oben neben dem Namen wie im
Liga-Spiel „Ø Leg“ und Darts (seit v334 bei jeder Spielerzahl, ab drei Spielern in einer Zeile unter dem Namen; beim Wartenden gedimmt die Pfeile der letzten Aufnahme); zu
dritt drei Karten untereinander auf der halben Breite, rechts die Scheibe – der Rest steht bei
allen dreien rechts an derselben Stelle, beim Werfer klappen darunter die Kacheln auf; ab vier
keine Scheibe, links die Liste (Name, Rest), rechts die Bühne des Werfers mit Name, Rest und
Kacheln. **Statt „Aufnahme 79“ (seit v330)** steht über den Kacheln überall die gewohnte Reihe
der Aufnahmen (dieselbe `.lz-auf` wie im Liga-Spiel, seit v331 mittig unter dem Rest): die
jüngste vorn etwas größer, rechts daneben kleiner die älteren, höchstens sechs. Vor dem ersten
Dart steht die letzte fertige Aufnahme vorn; mit dem ersten Dart kommt die laufende links dazu,
schiebt die anderen nach rechts (sie gleiten an ihren Platz, `lzFlug`) und zählt mit jedem Dart
hoch. Steht die Aufnahme bis zum Ziehen, kommen rechts „Pfeile ziehen“ und „Weiter“ dazu.
**Cricket** siehe dort; **Round the World** siehe dort. **Finisher**:
je Spieler Name, Punkte-Kreise, Rest und beim Werfer die drei Kacheln; bis drei Spieler mit
Scheibe, ab vier ohne (zwei Spalten); zu dritt steht die Zahl bei allen rechts an derselben
Stelle, die Kacheln klappen beim Werfer darunter auf. Solange die neue Zahl gewürfelt wird, bleibt sie im
Spielbild verdeckt. **Kaiwen** (ab 1000 px Breite drei Spalten): die neun Darts des Versuchs
bleiben ganz im Bild, die Kästen des Wegs füllen sich mit den Würfen, die Statistik rechts ist
schmal.

**X01 mit Autodarts, Karten-Ansicht (seit 27.12., v323; Aufteilung seit v329 wie oben):**
Technisch ist es die Klasse `lz-adk` (`adKartenPasst`, `ADK_AB` = 1). Die Aufteilung der
Plätze kommt aus `--adk-spuren`. Beim Spielerwechsel gleitet jede Karte von ihrer
alten Größe in die neue
(`adkWechselStarten`, 560 ms, läuft über ein Neuzeichnen hinweg weiter und beginnt nur beim
Wechsel; aus bei „Bewegung reduzieren“). Beim Ausbullen ist das schwebende Autodarts-Feld
ausgeblendet, weil es über der Überschrift stand; die Lage steht dort im Fuß (siehe „Ausbullen mit Autodarts“). In der Bühne stehen der Rest, die Reihe der Aufnahmen (die laufende vorn) und
drei große Kacheln: geworfene Pfeile, sonst die Vorgabe aus dem Finish-Weg in Blau, sonst leer.
Steht die Aufnahme bis zum Ziehen, stehen dort (bei Bust zusätzlich „Bust“, springt kurz rot auf)
„Pfeile ziehen“ und „Weiter“. In jeder Karte stehen unten die letzten Aufnahmen, die jüngste
groß, die älteren laufen nach rechts aus (die jüngste antippen korrigiert sie wie bisher).
**Pfeil korrigieren:** Solange die Pfeile stecken, öffnet ein Tipp auf eine gefüllte Kachel das
Tastenfeld als Popup „Pfeil 2 korrigieren“ über den Karten; die Wahl dort (z. B. Double, 20)
ersetzt genau ihn (`dartKorrigieren`, Bust und Finish werden neu gerechnet) und schließt es.
Esc, „Schließen“ oder ein Tipp daneben brechen ab. Wird währenddessen gezogen, wartet das
Ziehen, bis die Wahl getroffen ist. ⌫ im Popup nimmt wie bisher den letzten Pfeil.
**Lage:** „Autodarts bereit“ (sonst der Zustand) steht als Knopf mittig über der Scheibe, ohne Scheibe oben rechts im Kopf, Taste A; das
Menü bietet „Autodarts neu starten“ und „Aufnahme korrigieren“. Solange es offen ist, bucht Autodarts nichts, die Darts warten.
Der schwebende Autodarts-Chip ist in dieser Ansicht ausgeblendet, solange er nichts verlangt.
Am Handy und in der Großanzeige bleibt die Ansicht mit Scheibe; ab 2400 px stehen die Karten ab drei Spielern mit großer Scheibe. Das Raster
(`.lz-karten[data-akt]`, Klasse `lz-adk` in `css/styles.css`) ist so gebaut, dass andere
Spielarten es übernehmen können.

**Falsch erkannt: korrigieren (seit 15.12.):** Im X01 mit Autodarts führt ein Tipp auf einen
geworfenen Pfeil in der Großanzeige, „Korrigieren“ oben rechts oder die Taste K zum Tastenfeld
„Von Hand“ für die laufende Aufnahme (Pfeil zurück mit ⌫, neu eintippen). Ist die Aufnahme
gebucht, steht wieder die Großanzeige da; „Zurück zu Autodarts“ geht sofort zurück. In der
Großanzeige nimmt Löschen (⌫/Entf) den letzten Pfeil der Aufnahme zurück. Im normalen
Spielbild ist der Tastatur-Knopf oben rechts unter Autodarts derselbe Schalter (von Hand ↔
Autodarts), nie die Fernsteuerung. Autodarts selbst kennt keine Korrektur von außen – die Brücke
liest nur den Board Manager. Hat die App nach einer Rücknahme gut eine Sekunde lang weniger
Darts als Autodarts in dieser Aufnahme (z. B. ein „Dart“ beim Ziehen), setzt sie Autodarts über
die Brücke zurück (`reset`); Autodarts zählt dann von vorn, der nächste Dart landet hinter den
stehenden, und das Leeren der Liste gilt nicht als Ziehen. Eine von Hand geänderte Zahl
(gleich viele Darts) setzt nichts zurück. Ohne Brücke 1.3.0 nur der Hinweis, dass es nach dem
Ziehen wieder stimmt. Nach dem Zurücksetzen ist Autodarts' Liste leer: das echte Ziehen meldet
die Brücke ab 1.4.0 trotzdem (`ziehen` mit `anzahl: 0`), mit 1.3.0 nimmt die App dafür den
Zustand „Takeout in progress“. Darts, die nach einem Bust verworfen wurden, kommen nach einer
Korrektur des Busts doch noch in die Aufnahme (`uebrig`). Geparkte Darts verfallen nach 30 min.

**Autodarts hängt (seit 01.01.2027):** Eine kurze Berührung, ein Schatten oder ein Abpraller sieht
für Autodarts aus wie eine Hand: es steht dann auf „Takeout in progress“ bzw. „Takeout“ und zählt
bis zum Ende davon keinen Dart. Kommt es nicht von selbst zurück, hilft sonst nur „Reset“ in
Autodarts. Die App erledigt das jetzt selbst (`bewachen` in `js/autodarts.js`, nur im laufenden
Spiel, nur das Gerät, das zählt): „Takeout in progress“ länger als 5 s → `reset` (echtes Ziehen
dauert höchstens rund 2,5 s), hält es an → Erkennung ganz neu (`reset`, `neustart`), danach nur
noch ein Hinweis. „Takeout“ (drei Darts, Ziehen nie gesehen) → `reset` nach 30 s; die Aufnahme in
der App bleibt bis zum nächsten Dart oder Ziehen stehen. „Stopped“ länger als 6 s → Erkennung neu.
Geht der Spieler von Hand weiter („Weiter“), setzt die App Autodarts gleich zurück, wie „Next“ in
Autodarts (`weitergegangen`). Bleibt die Erkennung mitten in einer Aufnahme stehen, füllt das
„ziehen“ der Brücke sie nicht mehr mit Fehlwürfen auf. Von Hand gibt es überall nur noch einen
Knopf, **„Autodarts neu starten“** (`neuStarten`): beim Hänger am Ziehen das schnelle
Zurücksetzen, sonst oder beim zweiten Druck innerhalb einer Minute die ganze Erkennung.
Kalibrieren steht nur noch in Einstellungen › Autodarts. Grenze: Eine Berührung nach Dart 1 oder 2
beendet die Aufnahme weiterhin, weil Autodarts sie genauso meldet wie Ziehen („Zurück“ holt sie
wieder). Test: `tests/autodarts-waechter.mjs`.

**Spiel verlassen und wieder rein (seit 15.12.):** Darts und das Ziehen einer schon
angefangenen Aufnahme, die kommen, während die App nicht im Spiel ist, warten (`geparkt`)
und werden gebucht, sobald genau diese Aufnahme wieder offen ist. Vorher gingen sie verloren,
und die App lag danach einen Dart neben Autodarts („Pfeile ziehen“, obwohl Autodarts noch
Darts erwartete). Darts einer neuen Aufnahme außerhalb des Spiels zählen weiter nicht.

**Trefferpunkte (seit 04.12.):** Hat ein Dart eine Position, sitzt sein Punkt auf der Scheibe
(Spielbild und Großanzeige) genau dort, gelb mit dunklem Rand, auch daneben; Einheit und Achsen
wie in der Autodarts-Statistik (`adSvgPunkt`). Ohne Position wie bisher in der Feldmitte.

**Positionen (Brücke 1.1.0, seit 29.11.):** Die Brücke gibt zu jedem Dart die Stelle aus
Autodarts mit (`coords`), die App speichert sie in der Aufnahme (`k[i].ax/ay` als Rohwert,
`z` = Ziel); der Server lässt sie gefiltert durch. Genutzt von der Autodarts-Statistik
(siehe Statistik) und dem Dartvergleich. Ältere Brücken zählen weiter, nur ohne Stellen.

**Echte Positionen und Autodarts steuern (Brücke 1.3.0, seit 07.12.):** Autodarts Desktop
liefert die Stelle nicht als `coords`, sondern flach als `coordsX`/`coordsY` (am Dart-PC
gemessen, normiert auf die Außenkante des Doppelrings, y zur 20; bei `failed: true` 0/0).
Bis 1.2.0 las die Brücke das nicht, deshalb saßen alle Treffer in der Feldmitte. 1.3.0 liest
beides und meldet 0/0 nicht als Position. Während Autodarts kalibriert, startet oder steht
(`Calibrating`, `Starting`, `Stopped`), bucht die Brücke nichts: eine laufende Aufnahme endet
(„ziehen“), was danach noch in der Liste steht, zählt erst nach dem Leeren wieder (vorher kamen
beim Kalibrieren drei Fehlwürfe als Aufnahme an). Neu ist `POST /steuern?befehl=…` (nur mit
erlaubter Herkunft, nur feste Befehle): `neustart` (PUT `/api/stop`, 1,5 s, PUT `/api/start`),
`kalibrieren` (POST `/api/config/calibration/auto`), `reset` (POST `/api/reset`), `start`,
`stop`. Die App nutzt sie, sobald die Brücke sie im `hallo` anbietet: im Spiel als ein Knopf
„Autodarts neu starten“ (siehe „Autodarts hängt“), in Einstellungen › Autodarts die Zeile „Autodarts hängt?“. Oben steht während dessen gelb
„Autodarts kalibriert …“ bzw. „Autodarts startet …“.

**Eine Verbindung je Browser (seit 07.12.):** Chrome lässt je Adresse höchstens sechs
Verbindungen gleichzeitig zu, über alle Tabs und Fenster. Am Dart-PC (Chrome im Kiosk, ohne
Tableiste) sammelten sich unsichtbare Tabs der App, jeder mit eigenem Ereignis-Strom zur
Brücke; beim sechsten kam die sichtbare Seite nicht mehr durch und zeigte „Brücke nicht
erreichbar“. Seitdem hält nur ein Tab die Verbindung (Web Locks, Sperre
`okki-autodarts-bruecke`): ein sichtbarer Tab nimmt sie sich, die anderen trennen sich und
warten, oben steht dort gelb „Brücke in anderem Fenster“. Geht der Tab zu, übernimmt der
nächste. Ohne Web Locks (alte Browser) verbindet jeder Tab wie bisher. Die Brücke blieb dafür
unverändert.

**Ohne Hilfe einrichten (Brücke 1.2.0, seit 04.12.):** Die Brücke gibt es als eine Datei
`autodarts-bruecke.exe` für Windows, ohne Node.js und ohne ZIP. Einstellungen › Autodarts zeigt,
solange keine Brücke 1.2.0 verbunden ist, den Kasten „Autodarts-Brücke“ mit dem Knopf
„Brücke herunterladen (Windows)“ (`/download/autodarts-bruecke.exe`), vier kurzen Schritten
(doppelklicken, Windows-Warnung „Trotzdem ausführen“, „Mit Windows starten?“ mit J, Zugriff
zulassen; seit 1.6.0 führt der Einrichter) und für Linux `autodarts-bruecke.mjs` zum Start mit Node. „Was du brauchst“ sagt, dass
ein Windows- oder Linux-PC an der Scheibe nötig ist. Am iPad, iPhone oder Mac sucht die
Einrichtung nicht nach der Brücke und zeigt gelb „Nur am PC an der Scheibe“ (DRT-115).
- **Mit Windows starten:** Seit 1.6.0 beim ersten Doppelklick von selbst an (vorher Nachfrage im Fenster). Sie kopiert
  sich nach `%LOCALAPPDATA%\Programs\Autodarts-Bruecke` und trägt sich unter
  `HKCU\…\CurrentVersion\Run` ein (ohne Adminrechte, ohne Fenster). Umschalten auch in
  Einstellungen › Autodarts (Zeile „Mit Windows starten“, erscheint nur mit der EXE) und auf
  `http://127.0.0.1:3190/`. Schnittstelle: `GET /autostart` → `{ moeglich, an }`,
  `POST /autostart?an=1|0` nur mit erlaubter Herkunft. Eine von Hand gestartete neuere EXE zieht
  die Kopie für den Autostart mit.
- **Bauen:** `node tools/autodarts-bruecke/baue-exe.mjs` (Node SEA: `bruecke.mjs` wird zu
  CommonJS, node.exe derselben Node-Version von nodejs.org mit Prüfsumme, Signatur entfernt,
  postject). Läuft als eigene Stufe in `deploy/Dockerfile`; der Server liefert den Ordner
  `download/` als Download aus, der Service Worker lässt ihn aus. Die EXE ist nicht signiert,
  deshalb die Windows-Warnung beim ersten Start.

**Installationsprogramm (Brücke 1.7.0, seit 26.12.2026, v320):** `/scheibe` lädt
`okki-autodarts-setup.exe`, ein normales Windows-Installationsfenster (`setup.nsi`, NSIS, gebaut von
`baue-exe.mjs`, ohne Adminrechte). Es fragt, wo gezählt wird, was von selbst startet, ob ein Symbol
auf den Desktop soll und ob der Laptop zugeklappt weiterläuft; nach „Installieren“ nimmt es noch den
Code vom Tablet an und nennt, was von Hand bleibt. Autodarts selbst installiert es nicht mit, dafür
gibt es keine feste Download-Adresse, nur einen Knopf zur Seite des Herstellers.
- Das Fenster fragt nur, eingerichtet wird in `bruecke.mjs`: `--einrichten --wo --auto --zugeklappt`,
  `--code`, `--entfernen`, `--app-fenster`, Ergebnis als INI (`--ergebnis`).
- Vorgewählt ist beim nächsten Mal, was wirklich gilt (`kopplung.json`, `start.json`, `energie.json`,
  Autostart-Eintrag), auch nach einer älteren Brücke. Das Symbol startet die Brücke mit, wenn sie
  nicht läuft.
- Noch einmal starten ändert die Wahl oder bringt eine neue Version; „Auf diesem Bildschirm“ löst
  dabei eine frühere Tablet-Verbindung. Deinstallieren über Windows › Apps nimmt Autostart,
  Energie-Einstellungen, Kopplung und Symbole zurück.
- Im Startmenü-Eintrag steht bewusst kein „Autodarts“, sonst fände die Brücke sich selbst.

**Einrichter (Brücke 1.6.0, seit 26.12.2026, v319):** Die EXE läuft ohne Fenster (Subsystem im
PE-Kopf, `ohneKonsole` in `baue-exe.mjs`) und öffnet beim Doppelklick `http://127.0.0.1:3190/`.
Die Seite hakt Autodarts und Kameras von selbst ab und fragt per Dropdown, wo gezählt wird und was
nach dem Hochfahren von selbst startet. Kurze Adresse zum Laden: `/scheibe`.
- **Tablet per Code:** Das Tablet holt einen Code (`POST /api/autodarts/code`, halbe Stunde, einmal
  gültig, nur im Arbeitsspeicher), der Einrichter löst ihn ein (`POST /api/autodarts/verbinden`, ohne
  Anmeldung, je Adresse 10 und insgesamt 300 Versuche in zehn Minuten). Das Tablet fragt
  `GET /api/autodarts/code` alle 2 s und zählt danach gleich selbst. Die App am PC braucht es nicht.
- **„Alles“ von selbst starten** (`start.json` neben der EXE): Nach dem Anmelden wartet die Brücke
  20 s auf Autodarts, startet es sonst über seinen Eintrag im Startmenü, öffnet beim Zählen am
  Bildschirm die App im Vollbild (Chrome `--kiosk`, sonst Edge `--app --start-fullscreen`; Edge mit
  `--kiosk` würde die Anmeldung löschen) und stößt eine gestoppte Erkennung einmal an. Die
  Windows-Anmeldung selbst bleibt außen vor.
- **Zugeklappt weiterlaufen:** drei `powercfg`-Werte nur für Netzbetrieb, alte Werte in
  `energie.json`, „Zurückstellen“ holt sie zurück.
- **Update:** Eine neuere EXE beendet die laufende ältere und übernimmt.
- Die Schreib-Schnittstellen `/verbinden`, `/energie`, `/start`, `/app`, `/beenden` nimmt die Brücke
  nur von ihrer eigenen Seite an.

**Einrichten (seit 26.11., seit 29.11. für alle):** Im Startbild ist Autodarts eine Eingabe neben Standard und Gemischt (siehe Spielmodi); früher nur freigeschaltet (`?autodarts=an`) stand im Startbild bei den
Einstellungen „Autodarts › Einrichten“. Die Karte prüft vier Schritte: Brücke läuft,
Autodarts verbunden, Erkennung läuft, Testwurf erkannt (beim Einrichten wird nichts
gebucht). Erst dann lässt es sich einschalten. Eingeschaltet zählt jedes Spiel an diesem
Gerät über die Kameras (Spielbild in Einzel-Darts, bei „Eingabe“ steht nur noch
Autodarts), oben steht der Zustand; ausgeschaltet gibt es keinen Knopf im Spiel.

Seit 22.11.2026 kann die App erkannte Darts von **Autodarts** übernehmen, vorerst nur
als Test auf Julius' Windows-PC. Die Kameras hängen an Autodarts Desktop. Die
**Autodarts-Brücke** (`tools/autodarts-bruecke/bruecke.mjs`, Node ohne Abhängigkeiten)
liest den lokalen Board Manager (`http://127.0.0.1:3180/api/state`) im 80-ms-Takt. Sie
meldet jeden neuen Dart sofort als Ereignis auf `http://127.0.0.1:3190/ereignisse`
(SSE, mit CORS für unsere Seite). Die Ereignisse sind `dart`, `ziehen`, `korrektur`,
`unbekannt` und `status`. `js/autodarts.js` hört dort mit und bucht über `spielDart`,
in allen Spielbildern.

- **Für alle sichtbar (seit 29.11.):** Im Startbild ist Autodarts eine Eingabe. Solange
  es an einem Gerät nicht eingeschaltet ist und die Einrichtung nicht offen steht,
  verbindet sich nichts. `?autodarts=aus` schaltet es aus.
- **Bedienung:** Oben in der Mitte zeigt ein Punkt den Zustand:
  - grau „aus“
  - rot „Brücke nicht erreichbar“
  - gelb „Board Manager fehlt“ oder „Darts ziehen“
  - grün „Autodarts bereit“

  Dahinter stehen die letzten Darts. Ein Tipp öffnet die Karte mit Ein/Aus und der
  Adresse.
- **Buchungsregeln:**
  - Jeder Dart wird sofort gebucht.
  - Werden die Darts gezogen, bevor drei erkannt waren, füllt die App die Aufnahme mit
  Fehlwürfen auf (`aufnahmeAuffuellen`).
  - Bei offenem Dialog oder Menü warten die Darts bis zu 20 s in einer Schlange.
  - Doppelt ankommende Ereignisse werden über die Laufnummer verworfen.
  - Jede Aufnahme der Brücke wird an die App-Aufnahme gebunden, die beim ersten Dart
    offen ist (`aufnahmeSchluessel`). Nach Bust, Finish oder drei Darts werden weitere
    Darts derselben Brücken-Aufnahme verworfen, mit Hinweis. Sie landen nie beim
    nächsten Spieler.
  - Nimmt Autodarts einen Fehlalarm zurück (`entfernt`), nimmt die App den Dart auch
    zurück (`letztenDartZurueck`).
  - Ändert Autodarts einen Dart nachträglich (`korrektur`), kommt nur ein Hinweis.
    Die Korrektur macht der Spieler mit ←.
  - Jedes offene Fenster bucht mit, auch ein verdecktes. Deshalb nur eins offen lassen.
  - Nach einer Neuverbindung liefert die Brücke über `Last-Event-ID` nach.
- **Am Tablet zählen (Option, Brücke 1.5.0, seit 25.12.2026):** Der PC an der Scheibe darf zu
  bleiben. Am PC koppelt Einstellungen › Autodarts › „Auf dem Tablet spielen“ die Brücke mit dem
  Konto, am Tablet wählt „Hier zählen“ die Scheibe. Die Brücke schickt dieselben Ereignisse dann
  zusätzlich an den Server (`POST /api/autodarts/bruecke`), der reicht sie per SSE weiter
  (`server/lib/autodarts-funk.mjs`, `GET /api/autodarts/boards/:id/strom`). Ohne Kopplung
  spricht die Brücke mit keinem Server, der lokale Weg ist unverändert.
  - In der Datenbank steht nur die Kopplung (`autodarts_boards`, Schlüssel als Hash), kein Wurf.
    Der Schlüssel liegt am PC in `kopplung.json` neben der EXE (Linux: `~/.config/autodarts-bruecke`).
  - Es zählt ein Gerät je Scheibe; „Hier zählen“ bzw. „Hier übernehmen“ löst das andere ab.
  - Nach einem Funkloch wird nachgeliefert, aber nichts, was älter als 45 s ist („verpasst“).
    Hat der Spieler inzwischen von Hand weitergezählt, verwirft die App den Nachzügler mit Hinweis.
  - Meldet sich die Brücke 17 s nicht (Laptop schläft), steht „PC an der Scheibe nicht verbunden“.
  - Am Tablet bleibt der Bildschirm im Spiel an.
  - Test: `npm run test:autodarts-tablet` (Board Manager nachgebaut, echte Brücke, echter Server).
- **Bestands-Code:** Das Auslesen der beiden `/api/state`-Formate stammt aus
  [autodarts-dartcounter-bridge](https://github.com/nixuuu/autodarts-dartcounter-bridge)
  (MIT), Lizenz im Ordner.
- **CSP:** `connect-src` erlaubt zusätzlich nur `http://127.0.0.1:3190` und
  `http://localhost:3190`. Die Brücke antwortet nur unter diesen Host-Namen (Schutz
  gegen DNS-Rebinding). Im Einzeldatei-Bündel ist der Anschluss nicht enthalten.
- **Einrichten:** Schritt für Schritt in `tools/autodarts-bruecke/ANLEITUNG.md`, dazu
  die Demo ohne Kameras (`start-demo-windows.bat` bzw. `npm run autodarts -- --demo`).
- **Tests:** `npm run test:autodarts` baut einen Board Manager nach (beide Formate),
  startet die echte Brücke und spielt in Chromium X01. Geprüft werden:
  - Einzeldarts kommen in unter einer Sekunde an.
  - Eine 180 wird gebucht.
  - Ziehen füllt auf.
  - Bei offenem Menü wartet ein Dart.
  - Ein Fehlalarm wird zurückgenommen.
  - Nach einem Bust geht kein Dart an die nächste Aufnahme.
  - Ein Checkout per D5 beendet das Leg.
  - Darts hinter dem Leg-Dialog landen im neuen Leg.
  - Ausfälle von Board Manager und Brücke werden angezeigt.
  - Ohne Freischaltung ist nichts zu sehen.

## Kamera-Kopplung (Linse)

Der vierte Eingabemodus: ein **iPhone auf dem Stativ vor dem Board** meldet die
Würfe, das iPad bucht sie. Es fließen nur winzige JSON-Ereignisse über den eigenen
Server (nie Video), deshalb gibt es den Kamera-Knopf nur, wenn die App vom Server
läuft – die Einzeldatei und GitHub Pages bleiben unverändert.

> **Zurzeit abgeschaltet** (seit 07.09.2026): `js/kamera.js` wird in `index.html`
> nicht geladen, und die Relay-Routen des Servers gibt es nur mit der
> Umgebungsvariable `DARTS_KAMERA=1`. Zum Wiedereinschalten beides zurückdrehen.

**Koppeln:** Im Spiel den Modus **Kamera** wählen – das iPad zeigt einen
6-stelligen Code. Auf dem iPhone dieselbe Adresse im Safari öffnen (nicht als
Homescreen-App – dort ist der Kamerazugriff auf iOS wackelig), unten im Setup
**„Dieses Gerät als Kamera / Fern-Eingabe koppeln"** antippen und den Code
eintippen. Die Kopplung überlebt Server-Neustarts und WLAN-Schluckauf: verpasste
Würfe kommen aus einem Puffer nach, doppelt zugestellte werden aussortiert.

**Fern-Eingabe (heute):** Das iPhone zeigt groß, wer dran ist, den Rest und die
laufende Aufnahme – und ein Dart-Tastenfeld. Jeder Tipp landet über denselben Weg
im Spiel wie am iPad selbst, inklusive aller Prüfungen und Undo. Läuft in allen
Modi (X01, Cricket, Round the World, Finisher).

**Kamera-Erkennung (erste Stufe):** Auf dem iPhone **Kamera einschalten** (der
Bildschirm bleibt per Wake Lock an – Ladekabel empfohlen). Bietet das Gerät
echten Kamera-Zoom an, erscheint unter dem Bild ein **Zoom-Regler** – so füllt
das Board auch aus größerem Abstand das Bild. Dann **Erkennung starten**: Die
Linse sucht die Scheibe **selbst** – die rot/grünen Ringe verraten Umriss und
Drehung – und legt ein grünes Gitter darüber; ein Tipp auf **Passt** genügt.
Nur wenn Licht oder Winkel nicht mitspielen, fällt sie auf das Antippen der vier
Doppel-Außenkanten zurück. Danach erkennt sie Einschläge per Differenzbild:
Kamera fest ausrichten (frontal, leicht seitlich versetzt, ~1 m, gleichmäßiges
Licht – Ringlicht ideal) und das Board beim Start frei lassen. Unsicher
Erkanntes (nah am Draht, seltsamer Fleck) bucht das iPad **nicht** automatisch,
sondern meldet es ans iPhone – dann von Hand nachtragen. Nach dem Ziehen der
Darts erkennt die Linse das leere Board und meldet das Aufnahme-Ende. Wandert
das Stativ oder ändert sich der Zoom, kalibriert sie sich neu – ein
„Passt"-Tipp, fertig.

Diese Stufe ist bewusst ohne Maschinenlernen gebaut (null Zusatz-Download); an
den 8-mm-Ringen wird sie sich irren. Der ↺-Button und die Zeilen-Korrektur
bleiben deshalb Teil des Spiels – und liefern nebenbei die Trainingsdaten für
die spätere Modell-Stufe.

## Spielabschluss

Ist ein Spiel entschieden, kommt zuerst der Glückwunsch für den Sieger (mit „Letzten
Dart zurück“). Danach folgt für die schnellen Spiele das **Spielende nach dem Entwurf**
(seit 29.11., hell und dunkel): Pokal mit Strahlen und Titel („LENAS GEWINNT!“), darunter
drei Spalten – links der Endstand (eine Zeile je Spieler mit Kennzahl, der Erste
hervorgehoben; bei zwei Spielern der Vergleich), in der Mitte sechs Highlight-Kacheln,
rechts **Bestleistungen** (neuer Rekord der Crew bzw. persönliche Bestleistung, sonst
„Diesmal kein neuer Rekord …“). Unten „Zur Startseite“ (speichert), „Revanche“ (gleiches
Spiel noch einmal) und „Letzten Dart zurück“ (öffnet das Spiel wieder: mit Einzel-Darts
oder Autodarts genau einen Dart weniger, in der Punkte-Eingabe ohne die letzte Aufnahme). Das Podest mit Medaillen gibt es nicht mehr.

- **Turniersieger**: derselbe Aufbau mit Pokal, Endstand aller Spieler (Siege, Ø) und den
  Turnier-Highlights; Knöpfe „Zur Übersicht“, „Statistik ansehen“, „Neues Turnier“.
- **Session beendet** (X01 allein): Rakete statt Pokal, links groß der Schnitt der
  Session, in der Mitte Legs, bestes Leg, höchste Aufnahme, höchstes Finish, 180er,
  Doppelquote; „Zur Startseite“ und „Neue Session“.

- **Schnelles X01**: Legs und höchstes Finish, Ø; Highlights 180er, High-Finish,
  bestes Leg, höchster Ø, Doppelquote. Seit 09.12. links statt des Endstands die
  **Gegenüberstellung** der Kontrahenten (bis vier Spieler; ab fünf steht sie in voller
  Breite unter den Spalten): Legstand bzw. Sätze, Average des ganzen Spiels, First 9,
  Ø Darts je gewonnenem Leg, bestes Leg, höchste Aufnahme, 180er, 140+, 100+, höchstes
  Finish und Doppelquote; zu zweit gespiegelt, der bessere Wert hell. Der Kopf mit dem
  Pokal ist dann etwas kleiner, und die Seite scrollt, wo der Platz nicht reicht.
- **Cricket**: Felder zu und Punkte, MPR; meiste Marken, höchste MPR, Darts gesamt.
- **Round the World**: durch mit Bull bzw. erreichte Zahl, Darts; beste Quote, Darts
  bis Bull, Darts gesamt.
- **Finisher**: gewonnene Runden, Ø Darts je Finish; höchste Zahl, schnellstes Finish,
  gespielte Runden.
- **Hunter**: Fänge und Darts bzw. „gefangen von“, Trefferquote; Fänge, Doppelfang,
  beste Quote, Darts gesamt.
- **Kaiwen**: kein Sieger, sondern „Score N“ mit dem Team (Checks, Darts, PB);
  höchster Check, PB, Rekord, Versuche; der rote Knopf heißt „Neuer Versuch“.
- **Online** (geteiltes Spiel mit eigenem Konto): Titel aus eigener Sicht („Du
  gewinnst!“, „Knapp dran!“, „Nächstes Mal!“) und die eigene Platzierung als Pille.

Die **Spielstatistik** (nach dem Entwurf „Spielstatistik“) gibt es für Turnierspiele
direkt nach dem Spiel und für jedes gespeicherte Spiel aus der Spieleliste: oben das
Ergebnis als Karte (Spielart und Daten links, in der Mitte der Stand „A 3 : 1 B“ bzw.
„A gewinnt“, rechts der Sieger als Pille; im Archiv der Zurück-Pfeil), darunter alle Werte
als Vergleich mit einer Spalte je Spieler, der beste Wert einer Zeile leuchtet (501:
3-Dart-Average, First 9, höchste Aufnahme, 180/140+/100+, höchstes Finish, Doppelquote,
bestes Leg, Darts; Cricket: MPR, Marken, Punkte, Felder zu, Darts; RTW: erreichte Zahl,
Darts, Treffer, Quote; Finisher: Punkte, Ø Darts, schnellstes Finish, höchste Zahl;
Hunter: Fänge, Darts, Treffer, Quote; Kaiwen: Checks, Darts, PB), rechts der Verlauf (Legs,
Spiele eines Turniers zum Antippen, Runden, Felder, Fänge, Versuche). Im Turnierspiel
stehen unten „Letzte Aufnahme zurücknehmen“, „Zur Tabelle“ und „Nächstes Spiel“ bzw.
„Turnier auswerten“, im Ligaspiel nur „Zur Übersicht“ bzw. „Ergebnisse“. Der Kopf mit der Navigation ist derselbe wie überall, auch im
Konto.

Von dort geht es direkt weiter zum nächsten Spiel bzw. zur Turnierauswertung, oder das
Trainingsspiel wird gespeichert. Dieselbe Auswertung lässt sich später jederzeit über
den Spielverlauf in der Rangliste wieder öffnen.

## Online

**Der Reiter ONLINE** (zwischen SPIEL und LIGA, nur angemeldet, 29.11.2026, hell und
dunkel) zeigt links **wer gerade online ist** (App offen in den letzten 2 Minuten, mit
Ort: im Startbild, in der Liga, „spielt Cricket“ …; die App meldet sich alle 30 s, im
Reiter alle 6 s), in der Mitte **was läuft** und rechts **Online spielen**. Ein
grüner Punkt am Reiter zeigt, dass dort etwas für dich ist.

- **Läuft gerade:** das Ligaspiel (heute: die Game-Day-Zeile; läuft es auf anderen
  Geräten: „Als Board beitreten“ und „Zuschauen“), geteilte Turniere („Mitmachen“),
  alle Online-Spiele mit einer Zeile zum Stand („Julius 301 · Tobi 140 · Legs 1:0“ –
  die schreibende App schickt sie mit, `live_games.kurz`), bei eigenen „Mitspielen“
  bzw. „Fortsetzen“, und Runden anderer, die auf Mitspieler warten („Mitspielen
  anfragen“, „Zurücknehmen“). Ein Online-Spiel steht hier nur, solange mindestens ein
  Mitspieler online ist (Herzschlag der letzten 2 Minuten oder eben gebucht). Sind alle
  weg, verschwindet es sofort; kommt jemand zurück, steht es wieder da. Nach 3 Stunden
  ohne Mitspieler schließt es der Server endgültig (`DARTS_LIVE_LEER_MS`; so lang, damit
  eine Pause oder ein WLAN-Ausfall das laufende Spiel nicht kostet).
- **Online spielen** (seit 29.11. statt „Eigene Runde“, Julius: jede Spielart startet
  aus „Spiel starten“): je Spielart eine Kachel (Schnelles X01, X01 Turnier, Cricket,
  Round the World, Finisher, Kaiwen, Hunter) führt nach „Spiel starten“ mit Spielort
  Online (beim Turnier: 2 Boards, geteilt). Mit einem Mitspieler mit Konto in der
  Aufstellung läuft das Spiel sofort online. Ohne einen solchen **wartet das Spiel im
  Reiter Online** („Dein Spiel wartet“): andere sehen es unter „Läuft gerade“ und fragen
  an, Anfragen erscheinen mit „Zulassen“ und „Ablehnen“; „Los geht’s“ startet mit der
  Aufstellung aus Spiel starten plus allen Zugelassenen – als Online-Spiel bzw. beim
  Turnier als geteiltes Turnier. „Nicht mehr warten“ nimmt das Angebot zurück. Die
  Zugelassenen bekommen „Mitspielen“ bzw. „Mitmachen“. Beim geteilten Turnier spielt
  jede Partie auf einem Gerät (wer sie zuerst beansprucht) – es ist für mehrere Boards
  an einem Ort gedacht, nicht für zwei Spieler an verschiedenen Orten. Deine
  Einstellungen (Boards, Spielort) bleiben dabei unverändert. Eine Runde steht nur, solange
  du die App offen hast (oder in den ersten 10 Minuten); Runden und Anfragen löscht der
  Server nach einem Tag. Eine Ablehnung lässt sich nicht durch neues Anfragen umgehen.
- **Spiel starten** zeigt davon nur noch eine Zeile („1 Spiel läuft · 2 Runden warten ·
  Online ›“); die Game-Day-Zeile bleibt dort. Ein laufendes Ligaspiel der anderen steht
  darüber als eigene Zeile mit Paarung und „Live zuschauen ›“ (direkt in den Live-Ticker).
  Läuft nichts, ist die Karte weg.
- Server: `POST /api/online` (Herzschlag und Stand; wer online ist, steht nur im
  Speicher), `POST /api/online/runde` (aufmachen), `…/runde/:id/anfrage`,
  `…/runde/:id` (zulassen, ablehnen, starten, schließen); Tabellen `online_lobbys`,
  `online_anfragen` (Migration 024). Gast-Konten können anfragen, aber keine Runde
  aufmachen.
- **Noch nicht (Schritt 2):** in ein laufendes X01 ab dem nächsten Leg einsteigen,
  „Nächste Runde mitspielen“ bei den anderen Spielarten, fremden Online-Spielen
  zuschauen, Kaiwen online.

## Einstellungen

**Das Zahnrad oben rechts** (Entwurf „Spiel“, 29.11.2026, hell und dunkel) öffnet die
Einstellungen: am iPad links die Bereiche mit der eigenen Karte (Name, Rolle,
Abmelden), rechts eine Karte mit Zeilen; am Handy eigener Kopf mit „Zurück“ (dahin,
woher man kam), die Bereiche als Leiste zum Wischen (hochkant) bzw. als schmale
Spalte (quer). Ohne Konto gibt es nur Autodarts, Team, Spiel und Darstellung.

- **Profil:** Foto ändern oder entfernen, Avatar-Farbe, Spielername, Kürzel, Vor- und
  Nachname (stehen nur auf Spielberichten und in der Liga), Wurfhand, Finish-Weg
  („Ändern“ springt zu Spiel › Finish). Geändertes speichert „Speichern“ unten in der
  Karte (erscheint, sobald etwas anders ist), „Verwerfen“ nimmt es zurück.
- **Konto und Zugang:** E-Mail ändern (mit aktuellem Passwort), Passwort ändern,
  **Angemeldete Geräte** (`GET /api/sitzungen`: Name des Geräts, z. B. „iPad · App“,
  zuletzt benutzt, seit wann; andere Geräte einzeln oder alle auf einmal abmelden über
  `POST /api/sitzungen/abmelden`; den Namen schickt die App beim Anmelden mit, ältere
  Sitzungen bekommen ihn beim ersten Öffnen der Liste), Profile zuordnen (nur wenn
  offen), **Sicherung** (der ganze Stand dieses Geräts als JSON-Datei), Abgleich,
  Abmelden, Konto löschen. Die Masken für Passwort, Löschen und Zuordnen kommen aus
  `js/auth.js` und stehen in der Karte.
- **Autodarts:** Zustand oben (z. B. „Erkennung gestoppt“), die vier Schritte mit
  Haken, „Was du brauchst und wie es läuft“, Einschalten (erst wenn alles grün ist)
  und die Adresse der Brücke. Solange der Bereich offen ist, sucht die App die Brücke.
- **Team** (seit 04.12.2026, DRT-135): oben **Team** mit Logo (PNG, JPEG oder WebP,
  die App verkleinert auf 256 px), Farbe (für das Logo aus Anfangsbuchstaben, solange
  kein Bild da ist), Teamname, Kurzname (Kopfzeilen, sonst der Name), Name bei der
  Ligaleitung, Absender der Spielberichte, Spiellokal, Adresse und Name des Trainings.
  Ein **Admin** des Teams ändert das und speichert unten („Speichern“/„Verwerfen“),
  alle anderen sehen es als Zeilen. Darunter **Rollen**: jedes Konto des Teams mit
  Admin · Captain · Mitglied · Gast und dem Haken **Kasse** (Kassenwart, kommt zu jeder
  Rolle außer Gast dazu); nur ein Admin ändert sie, der letzte Admin kann sich nicht
  herabstufen. Danach wie bisher Ligaspiel-Voreinstellungen, Spielbericht und Kasse.
  Das Zahnrad in der Liga führt hierher.
- **Spiel:** Finish (Finish-Tabelle
  anpassen, Dartvergleich – Tabelle und Vergleich öffnen sich im eigenen Profil,
  „Fertig“ führt zurück) und die Vorgaben dieses Geräts: Klänge, Feiern, Ansager (mit Autodarts), Eingabe,
  Einzel-Darts ab Rest (dieselben Werte wie in Spiel starten). Darunter **Tastatur an
  diesem Gerät** (Julius 03.12., seit 07.12.2026 je Gerät): Standard ist der Ziffernblock;
  jede Funktion (Ziffern 0–9, OK, Löschen, Rest, Überworfen, Wechsel, Wurfliste,
  Teamstand, Zurück/Menü, Weiter wie Tab, Hoch, Runter, Links, Rechts) lässt sich mit
  „Neu belegen“ und einem Druck auf die gewünschte Taste umlegen. Gespeichert wird am
  Gerät (`S.settings.tasten`, Funktion → `KeyboardEvent.code`), denn jedes Gerät hat sein
  eigenes Eingabegerät. Eine frühere Belegung am Profil (`p.tasten`, Stand 03.12.) wird
  beim ersten Aufruf übernommen; „Von Profil übernehmen“ holt sie auch später. Eine Taste
  hat genau eine Funktion, nicht belegte behalten ihre Standardtaste; verdrängt eine neue
  Taste die Standardtaste einer anderen Funktion (z. B. Hoch auf Block 8 nimmt Ziffer 8 die
  Taste), sagt die App das. „Zurücksetzen“ stellt alles auf den Ziffernblock zurück. Die
  App übersetzt die eigene Taste vor allen anderen Tasten-Lauschern in die Standardtaste.
- **Bedienung per Tastatur** (überall, Julius 07.12.2026): Tab/Shift+Tab und die Pfeile
  wählen, Enter drückt, Esc schließt Dialoge und führt zurück; der gewählte Knopf ist
  immer sichtbar markiert. Im Spielbild öffnet Esc das Menü (•••), der Fokus steht dort
  auf „Weiterspielen“, nie gleich auf „Spiel verlassen“; Tab bleibt im Menü. In Cricket,
  Round the World, Finisher, Kaiwen und Hunter wandern die Pfeile durch das Tastenfeld,
  Enter bucht, und die Markierung bleibt danach am selben Feld. Beim Ausbullen zeigt das
  erste Enter die Markierung, das zweite startet. Ein nachgebautes Tab (Ziffernblock „/“
  oder eine eigene Weiter-Taste) wandert wie ein echtes. Im X01-Spielbild bleiben Tab
  (Eingabe wechseln) und Ziffern der Eingabe vorbehalten.
- **Mitteilungen:** Push auf diesem Gerät ein- oder ausschalten, je Thema Push + Mail,
  nur Push oder aus.
- **Darstellung:** automatisch, hell oder dunkel (gilt für Spiel starten, Liga,
  Ligaspiel und Einstellungen; Statistik und Spieler folgen).

## Spielerprofile

**Der Reiter „Spieler"** (Entwurf „Crew Redesign“, Oktober 2026) trägt den Kopf des
Setups; darunter steht „N im Team · M Gäste“ mit den Filtern **Alle · Team ·
Gäste** und „+ Spieler“. Links alle Spieler als ruhige Karten mit Ø, Siegen und
180ern (Gäste, Gast-Konten, Test und Ausgeblendete tragen eine kleine Marke),
am Tablet rechts die **Schnellansicht** des angetippten Spielers im Stil der
Statistik: Bilanz, die letzten zehn Spiele als Pillen, sechs Kennzahl-Kacheln
(Average, First 9, Doppelquote, 180er, Höchstes Finish, Bestes Leg) und
„Statistik ›“ (Statistik › Einzel dieser Person); „Bearbeiten“ und „Profil ›“
gibt es nur, wo man das Profil auch pflegen darf (eigenes Konto, Gäste ohne
Konto) – fremde Profile sieht niemand (Julius, 12.11.2026). Am Handy (hochkant
wie quer) gibt es nur die Liste; ein Tipp öffnet das eigene Profil, bei allen
anderen die Einzelstatistik. Dasselbe gilt für „Profil“-Tipps in Rangliste und
Statistik: wer das Profil nicht pflegen darf, landet in der Einzelstatistik.

**Das Profil** (Entwurf „Profil“, Oktober 2026) trägt denselben Kopf: oben der
**Spielerausweis** (Foto mit Kamera-Knopf, Name in Plakatschrift, echter Name,
Chips für Status, „seit“, Bilanz und Turniersiege, „Profil bearbeiten“, die Form
der letzten zehn Spiele), darunter drei Kacheln: **Finish-Weg**
(übliche Checkout-Tabelle und „Finish-Tabelle anpassen“, siehe Finish-Wege unten), die Links **Statistik** („Meine Stats“ legt das Dashboard
der Person – Filter, Kennzahlen, Diagramme, Liga-Bilanz, weitere Spielarten und
„Alle Zahlen“, dasselbe wie im Reiter Statistik › Einzel – als Tafel über die Kacheln,
„Fertig“ schließt sie) und **Liga-Statistik** (springt in Liga › Statistik),
und beim eigenen Konto zwei Links in die **Einstellungen** (Konto und Zugang,
Mitteilungen) – E-Mail, Passwort, Geräte, Abmelden und Konto löschen stehen seit 29.11.
dort (siehe Einstellungen). Das Abmelden löst auch das Push-Abo dieses Geräts. „Konto löschen“ verlangt das Passwort und löscht E-Mail, Name, Bild, Passwort, Zusagen, Benachrichtigungen und die allein gespielten Spiele; gemeinsame Spiele bleiben für die anderen und zeigen „Ehemaliges Mitglied“ (`POST /api/konto/loeschen`, die Geräte erfahren die gelöschten Kennungen über `ehemalige` in `/api/users`). Wer sein
Passwort nicht mehr weiß, tippt auf der Anmeldeseite **„Passwort vergessen?“**: Der Server
schickt einen Link an die Konto-Adresse (`POST /api/passwort-vergessen`, Absender dart@,
gilt eine Stunde und einmal, nur der Hash des Tokens liegt in der Datenbank, die Antwort
verrät nicht, ob es die Adresse gibt, höchstens drei Links je Stunde und Adresse). Der Link
öffnet die App mit `?passwort=TOKEN`, dort setzt man ein neues Passwort (`POST
/api/passwort-neu`) und ist direkt angemeldet (auch wenn man in diesem Browser noch
angemeldet war – dann zeigt der Link trotzdem das Formular, „Abbrechen“ führt zurück in die
App); andere Geräte sind abgemeldet, der
Sicherheitshinweis „Passwort geändert“ geht raus. Ohne eingerichteten Mailversand sagt die
App, dass Julius helfen muss. Darunter
listet „Nicht hochgeladen“ Spiele, die der Server endgültig abgelehnt hat, mit Grund. Das **Zahnrad** oben rechts öffnet die Einstellungen; fremde Profile
erreicht man über die Spielerliste. Am Tablet steht alles fest im Rahmen, am Handy
scrollt die Seite.

**Profil bearbeiten** (Entwurf Oktober 2026) ist eine eigene Fläche im Profil:
links das Foto mit „Foto ändern“ und „Entfernen“ und die **Avatar-Farbe** (zwölf
Töne), rechts Spielername, **Kürzel** (bis drei Zeichen, sonst aus dem Namen),
Vor- und Nachname, beim eigenen Konto die **E-Mail** (Anmeldename, der Server prüft
Form und Freiheit) und die **Wurfhand**. „Speichern“ übernimmt alles auf einmal;
Gäste behalten den kleinen Dialog mit Gast-Art und Löschen. **Foto anpassen**
(Kamera-Knopf am Ausweis oder „Foto ändern“): das Bild liegt im Ausschnitt, ziehen
verschiebt es, Zoom per Schieber oder Plus/Minus, rechts die Vorschau in den drei
Größen Profil, Spiel und Liste; „Kamera“ öffnet am Gerät die Kamera, „Galerie“ die
Fotos. „Übernehmen“ schneidet den Kreis auf 220 × 220 zu.

Spieler sind dauerhaft: Name und Foto werden einmal angelegt und gelten für jedes
weitere Turnier. Das Foto kommt aus der Fotomediathek oder direkt von der Kamera und
wird auf 220 × 220 Pixel zugeschnitten, damit der Speicher nicht vollläuft; ohne Foto
zeigt die App die Initialen auf einer aus dem Namen abgeleiteten Farbe.

Neben dem Anzeigenamen nimmt das Profil unter „Echte Namen für die Liga" **Vor-
und Nachnamen** auf (zwei Felder nebeneinander) – sie erscheinen überall im
Liga-Kontext (Spielplan, Spielbildschirm, Spielbericht), damit auf dem Bogen
nichts nachgetragen werden muss. Das Profil zeigt den echten Namen unter dem
Anzeigenamen; gepflegt wird alles über **Bearbeiten** (im Konto oder am Profil).
Auch die **Gegner** eines Ligaspiels werden mit Vor- und Nachnamen erfasst –
die SWO verlangt bürgerliche Namen auf dem Bogen. Der Start-Dialog bietet dafür
den **Kader des Gegners** laut Ligaleitung als Chips an (Mannschaftsseite plus
alle, die laut Spielberichten schon für das Team geworfen haben): ein Tipp füllt
die nächste freie Zeile mit Vor- und Nachname, ein zweiter nimmt den Namen raus;
neue Gesichter tippt man weiter ein.

Wer nicht mehr mitspielt, lässt sich **ausblenden** statt löschen — dann verschwindet
er aus der Aufstellung, seine Ergebnisse bleiben aber in Statistik, Ranglisten und
Spielverlauf erhalten. Ausblenden und Löschen fragen einmal nach; wer im
laufenden Spielplan steht, lässt sich erst nach dem Turnier (oder nach dem
Abmelden über „Spieler im Turnier") ausblenden. Ein neuer Spieler braucht einen
Namen (bis 16 Zeichen); gibt es den Namen schon, fragt die App einmal nach.
Ohne Konto heißt der Knopf „+ Spieler hinzufügen", und ein solches Profil ohne
Spiel lässt sich auch wieder löschen. **Gäste** lassen sich dagegen jederzeit direkt
**löschen**: ohne Spiele spurlos, mit Spielen verschwinden sie sofort aus
Spielerliste, Aufstellung und Rangliste – die Partien der Mitspieler bleiben
in der Historie. Von selbst räumen sich Gäste **nach dem Abend** weg (zwölf
Stunden nach ihrem letzten Spiel): Wer nie geworfen hat, verschwindet ganz, wer
gespielt hat, wird ausgeblendet. Das passiert beim Öffnen der App und jedes Mal,
wenn das Setup gezeigt wird – auch auf einem Tablet, das tagelang offen bleibt.
Steht der Gast noch in einem laufenden Turnier, bleibt er, bis das Turnier
beendet ist; solange lässt er sich auch nicht löschen.

**Gast einladen** (nur angemeldet, nicht mit Gast-Konto): „+ Gastspieler“ fragt
*Temporär* (nach 12 Stunden weg), *Dauerhaft* (nur dieses Gerät) oder **Einladen**.
Einladen holt vom Server einen Link, der als **QR-Code** im Dialog steht und sich
über **Link teilen** verschicken lässt (Teilen-Menü des Geräts, am Computer in die
Zwischenablage). Zur Wahl steht **Gast** (eigenes Konto auf allen Geräten, spielt
mit und hat seine Statistik, aber keine Liga) oder **Vereinsmitglied** (voller
Zugang). Wer den Code scannt oder den Link öffnet, landet direkt beim Registrieren
– „Einladung von … als Gast“ –, der Einladungscode ist schon drin, es fehlen nur
Name, E-Mail und Passwort. Ein Link gilt **sieben Tage und für genau ein Konto**;
der eigentliche Einladungscode wandert dabei nie mit (siehe
`server/migrations/014_einladungen.sql`, `POST /api/einladungen`).

## Statistik und Ranglisten

Jedes gespielte Spiel wird vollständig gespeichert — mit allen Aufnahmen und, im
Einzel-Dart-Modus, jedem einzelnen Dart. Sämtliche Werte werden daraus neu berechnet,
ein Undo korrigiert also auch die Karrierewerte.

**Testspieler zählen nirgends.** Konten, die auf dem Server als Testkonto markiert
sind (Marke „Test“ in der Spielerliste), gibt es nur für den, der sie sehen darf –
alle anderen bekommen weder die Spieler noch ihre Spiele. Und auch bei ihm fließt
kein Spiel mit Testbeteiligung in Karriere, Rangliste, Rekorde, Diagramm oder
Spieleliste. So lässt sich nach einem Update am echten Server ausprobieren, ohne
die Statistik der Mannschaft zu berühren (siehe [DEPLOY.md](DEPLOY.md#testkonten)).

**Im Spielerprofil** (Reiter „Spieler", Tafel „Meine Stats“, Karte „Alle Zahlen“):

| Bereich | Werte |
|---|---|
| Scoring | 3-Dart-Average, First-9-Average, höchste Aufnahme, 180er, 140–179, 100–139, 60–99, Aufnahmen, geworfene Darts |
| Finishing | Doppelquote, Doppelversuche, Checkouts, höchstes Finish, Finishes ab 100, bestes Leg, Ø Darts je gewonnenem Leg (beide nur aus 501er-Legs – ein 301er in sechs Darts ist kein Rekord) |
| Bilanz | Spiele, Siege/Niederlagen, Siegquote, Legs, Turniere, Turniersiege, Ligaspieltage (Spieltage und Nachträge zählen nicht als Turnier), Form der letzten Spiele |

Dazu die letzten Spiele mit Gegner, Ergebnis und Datum.

**Reiter Statistik im Liga-Stil (seit 03.12.2026, Entwürfe StatPerson und StatTeam im
Redesign „Spiel“):** Oben links die Spielerwahl als Aufklappliste (der Kader nach Average,
der Beste zuerst, „(du)“ am eigenen Konto), rechts Zeitraum (Letzte 10, Letzte 30, Alle)
und Person / Team; ausgewählt ist ein Rahmen in Textfarbe. Darunter ein großer Kopf mit
Bild, „STATISTIK · PERSON“, Name und „Mitglied Blink 180 · N Spiele mit Gegner · N Darts
seit Monat Jahr“, dann die Spielart-Chips (eckig), sechs Kacheln ohne Kreise mit einem
Farbbalken links (Average, First 9, Doppelquote, Siegquote, 180er, höchstes Finish mit
bestem Leg) und Karten wie in Liga › Statistik (Titel in Anton). Anordnung:
Spieleraktivität, Average-Entwicklung neben **In Zahlen** (Spiele, Legs, Darts, Aufnahmen
100+, Checks), Form, Spielerprofil, Big Scores, Doppel-Analyse, Doppelquote im Verlauf,
**Persönliche Bestwerte** über alle Spielarten (X01 mit Datum, dazu Cricket-MPR, RTW,
Finisher, Kaiwen, Hunter) und die Gegnerbilanz. Weggefallen sind dort Liga-Bilanz (steht in
Liga › Statistik), die Modus-Karte, Weitere Spielarten, Rekorde und Alle Zahlen sowie der
Knopf „Profil“. Team: Kopf „STATISTIK · TEAM“, sechs Kacheln, Kader im Vergleich, Team-Form,
Aktivität der Crew und **Rekorde der Crew** (Bestwert je Kennzahl mit Namen); darunter
weiter die Rangliste je Spielart. Der folgende Abschnitt beschreibt den Stand davor; die
Karten selbst rechnen unverändert.

**Die Person als Dashboard** (nach Julius' Artefakt „Darts Statistik“, November 2026): Die
Statistik-Tafel im Profil und der Reiter Statistik › Einzel zeigen dasselbe Dashboard aus den
echten Aufnahmen. Oben Filter-Chips für den Modus (Alle, Liga,
Turnier, Schnell, Solo – mit Spielzahl; Übungsspiele zählen wie überall nicht) und den
Zeitraum (letzte 10, letzte 30, alle Spiele); die Spieler-Chips tragen das Profilbild, der
gewählte Chip ist dunkel mit weißem Ring. Dann acht Kennzahlen, die hochzählen –
Average, First 9, Doppelquote, Siegquote, 180er, höchstes Finish, bestes Leg, Spiele –, am
Computer in einer Reihe, mit Komma und einer Nachkommastelle (wie überall in der Statistik,
auch in der Rangliste je Spielart) und klein darunter dem Vergleich „▲ +0,5 vs. letzte 10“
(die letzten zehn Spiele gegen die davor, ab elf Spielen). Dann die Karten, seit dem Abend des
12.11.2026 genau in der Anordnung des Entwurfs „Darts Statistik“ (Julius: „genau wie im
Design“; nur sein Block „Doppel erfassen“ fehlt, die Doppel-Abfrage sitzt im Spiel) –
Kartentitel in Barlow fett, normale Schreibung, kein Anton, kein Symbol, kein Balken:
**Spieleraktivität** (ganz breit, zuerst: 30 Wochen als Kacheln, am Tablet 26, am Handy 17; gezählt
werden Legs, nicht Spiele – eine Session mit zwölf Legs ist ein Spiel, aber ein ganzer Abend
(Julius 15.11.2026); Farbstufen 1–3, 4–8, ab 9 Legs am Tag;
rechts sechs Kennkacheln – diese Woche, Serie in Wochen, diesen Monat, längste Serie,
aktivster Wochentag, Ø je Woche), **Average-Entwicklung** (zwei Spalten breit) (Ø je Spiel, gleitender Schnitt über 5 Spiele in Gold, Trendlinie aus
kleinsten Quadraten mit „Trend ± Punkte“, First 9 dünn, bester Punkt beschriftet; der Zeiger
zeigt je Spiel Datum, Gegner, Ø und Legs), **Form & Siegquote** (Ring, Siege : Niederlagen,
Legs, aktuelle Serie, längste Siegesserie, die letzten zehn als Pillen), **Spielerprofil**
(Netz mit Scoring, First 9, Doppel, Konstanz = Streuung der Averages, Big Scores je Leg,
Siege: der Spieler in Rot gegen den Schnitt der anderen im Kader in Blau – jeder Mitspieler
zählt gleich, derselbe Modus- und Zeitraum-Filter. Die Mitte jeder Achse ist der Teamschnitt
mit Stand 12.11.2026 (`ST_RADAR_STICHTAG`, Spiele davor), die Skala je Achse fest – heute
also ein fast regelmäßiges Sechseck für den Rest des Teams, später wandert es mit, wenn sich
die Mannschaft als Ganzes bewegt), **Doppel-Analyse** (ein Dartboard, dessen äußerer
Ring je Doppel die Trefferquote als Farbe trägt – rot, amber, grün –, ★ markiert die
Finish-Kette aus den Lieblingsgruppen des Profils, rechts die neun meistgeworfenen Doppel als
Balken; gezählt werden nur 301er und 501er, wie bei der Doppelquote: im Einzel-Dart-Modus
jeder Dart als Versuch auf das Doppel, das der Rest vor ihm erlaubt, der Finish-Dart als
Treffer; in der Punkte-Eingabe das erfragte Finish-Doppel – siehe „Welches Doppel?“ im
Abschnitt X01), **Big Scores je
Monat** (100+, 140+, 180 gestapelt), **Doppelquote im Verlauf** (je Monat), **Liga · Turnier
· Schnell · Solo** (Average, Doppel, Siege je Modus, unabhängig vom Modus-Filter),
**Gegnerbilanz** (zwei Spalten breit neben der Liga-Bilanz; Head-to-Head mit Spielen,
„Siege : Niederl.“, Legs, „Dein Ø“ und Siegquote als Prozentzahl – grün über 50 %, gold bei
50 %, rot darunter; Siege durch Spiele gegen diesen Gegner, Spiele ohne Sieger zählen nicht –,
bei Ligagegnern mit Team; die zehn häufigsten, „Weitere N Gegner anzeigen“ klappt den Rest auf)
und **Rekorde** (ganz breit, am Computer acht Kacheln in einer Reihe, die Zahl in Gold über der
Beschriftung: bester Average, beste First 9, höchstes Finish, kürzestes Leg, meiste 180 im
Spiel, beste Doppelquote ab 8 Versuchen, längste Siegesserie, Spiele gesamt – jeweils mit Datum
und Gegner). Reihenfolge im Raster: Aktivität, Average neben Form, Spielerprofil / Big Scores /
Doppelquote, Doppel-Analyse breit, Weitere Spielarten neben den Modi, Rekorde, Gegnerbilanz
neben der Liga-Bilanz, Alle Zahlen. Dazu drei Karten aus dem
erweiterten Artefakt (11. November 2026): **Liga-Bilanz** (Platz in der Einzelrangliste der
Ligaleitung mit Punkten, Einzel und Legs – zugeordnet über den vollen Namen –, dazu Liga-Ø und
Doppelquote aus den Würfen der App, 180er, höchstes Finish und bestes Leg als Bestes aus beiden
Quellen, gemeldete Highfinishes und Shortlegs als Notiz), **Weitere Spielarten** (zwei Spalten
breit, die Arten als 2×2-Kacheln – Cricket, Round the World, Finisher, Kaiwen, Hunter – je ein
Kopf mit den drei wichtigsten Kennzahlen; ein Tipp klappt die Details auf: weitere Kennzahlen
und die letzten fünf Spiele mit Ergebnis) und **Alle Zahlen** (Scoring, Finishing, Bilanz und
die letzten Spiele als kompakte Gruppen – die früheren Einzelkarten). Das Raster hat am
Computer drei Spalten, am Tablet zwei, am Handy eine; „breit“ nimmt die Zeile, „zwei“ zwei
Spalten, und `grid-auto-flow: dense` füllt Lücken; unter Statistik › Mannschaft liegt die
Aktivität der Crew breit, darunter Big Scores neben der Doppelquote (zwei Spalten), damit keine
Lücke bleibt. Alles ist SVG ohne Bibliothek; Linien ziehen
sich, Balken wachsen, Ringe füllen sich und Zahlen zählen hoch, einmal je Auswahl – Kopf,
Chips und Kennzahlen sofort, jede Karte erst, wenn sie ins Bild scrollt. Zeichnet die App die
Seite aus anderem Anlass neu (auch beim Aufklappen) oder wünscht das Gerät „weniger Bewegung“,
steht alles sofort am Ziel. Die Rechnung steckt in `spielerSpiele(pid)` (je Spiel Modus,
Gegner, Legs, Sieg, die Statistik nur dieses Spiels und je Doppel Treffer/Versuche) und
`statsSumme(spiele)`.

**Turniere nachschauen:** In der Spieleliste unter Classic steht zu jedem gespielten
Turnier eine eigene Zeile (🏆). Ein Tipp öffnet den **Endstand** wie am Abend auf dem
Bildschirm: Plätze mit Siegen, Legs und Ø, je Spieler die Turnierwerte (Average,
First 9, höchste Aufnahme, 180/140+/100+, höchstes Finish, bestes Leg), darunter
alle Spiele zum Anklicken. Jedes Spiel eines Turniers zählt als Sieg bzw. Niederlage
für die Beteiligten und fließt mit allen Würfen in Average und Rekorde ein. Ein
geteiltes Turnier („An zwei Scheiben“) zählt dabei genau einmal – auch wenn ein
anderes Gerät es abgeschlossen hat und die eigene Kopie noch offen ist.

Für Cricket kommt die **MPR** (Marks per Round – getroffene Marken je 3 Darts, das
übliche Cricket-Maß) samt Siegen dazu, für Round the World die Bestleistung in Darts
und die Siege.

**Der Reiter „Statistik“** (nach dem erweiterten Artefakt „Darts Statistik“, November 2026;
er ersetzt den Reiter „Rang“; Fassung vom Abend des 12.11.2026: genau nach dem Entwurf –
keine Emojis, keine farbigen Balken links, Kartentitel in Barlow, Komma-Zahlen) trägt den Kopf des
Setups und darunter den kleinen Segment-Schalter **Einzel / Mannschaft** (gewählt: dunkel mit
weißem Ring). Der Reiter ist nur für
uns da. **Einzel** ist das Dashboard von oben, dazu eine Wer-Karte mit Profilbild („Profil ›“
nur, wo man das Profil auch pflegen darf: eigenes Konto, Gäste) und Spieler-Chips für den
ganzen Kader (dieselben Leute wie in der Rangliste: keine Bots, keine Testkonten, Gäste nur
dauerhafte); voreingestellt ist das eigene Konto. **Mannschaft** ist die Crew über alle
Spielarten (unten) mit den Bestenlisten darunter. Die **Liga-Statistik** wohnt seit dem
12.11. im Reiter **Liga › Statistik** (siehe [Liga › Statistik](#liga--statistik-redesign-november-2026)). **Statistik › Mannschaft** ist die
Crew: Spiele (X01 einmal je Spiel, dazu die anderen Arten), Team-Average, First 9, Doppelquote,
180er, höchstes Finish über alle Einsätze des Kaders, **Kader im Vergleich** (Chips für
Average, First 9, Doppelquote, Siegquote, 180er, höchstes Finish, bestes Leg; ein Tipp öffnet
die Einzelstatistik), **Team-Form je Monat** (Säulen = Spiele, Linie = Team-Average),
**Aktivität der Crew** (breit, mit Kennkacheln), **Big Scores je Monat**, **Doppelquote im
Verlauf** (zwei Spalten) – und darunter die **Rangliste je
Spielart**, wie bisher im Reiter „Rang“ (Entwurf „Rangliste Redesign“, zweite Fassung,
Oktober 2026): die Spielart-Reiter Classic, Cricket, RTW, Finisher, Kaiwen und Hunter mit
Spielzahl. Links die **Bestwert-Karten**: je Kennzahl der
beste Wert und wer ihn hält; ein Tipp auf eine Karte zeigt darunter die Liste
aller Spieler zu dieser Kennzahl (Platz 1 bis 3 in Gold, Silber und Bronze, der
Beste leuchtet). Rechts **der Verlauf der letzten 10 Spiele zur gewählten
Kennzahl** – Siege, 180er, 100+ Aufnahmen, Legs und Turniersiege laufen dabei
auf („… gesamt“), Averages stehen je Spiel (die Legende nennt den Schnitt über
die gezeigten Spiele), Bestmarken je Spiel, bei „weniger ist besser“ (Bestes Leg,
RTW, Finisher) steht der kleine Wert oben – und die **Rekorde** mit Pokal.
„Alle Spiele ›“ öffnet den Spielverlauf anstelle der Spalten, „‹ Rangliste“ führt
zurück. Am Handy wischen die Bestwert-Karten seitlich, quer entfallen Verlauf und
Rekorde, hochkant steht alles untereinander. Die Werte sind nach
Spielmodus getrennt – Classic, Cricket und Round the World haben je eigene
Bestenlisten, eigene Rekordtafel und einen eigenen Spielverlauf:

| Modus | Bestenlisten |
|---|---|
| Classic (301/501) | Average, First 9, Doppelquote, höchstes Finish, 180er, höchste Aufnahme, bestes Leg, 100+ Aufnahmen, Siege, Siegquote, Legs, Turniersiege |
| Cricket | MPR, Siege |
| Round the World | Bestes Ergebnis (Darts), Siege |

Über den Listen zeichnet ein **Verlaufsdiagramm** die Entwicklung über die letzten bis
zu 10 Spiele – eine Linie je Spieler in seiner Farbe, links die Skala, unten die
Spiele. Bei Classic ist es der 3-Dart-Average je Spiel, bei Cricket die MPR je Spiel. Unter dem Diagramm stehen die Spieler nach ihrem Schnitt über diese Spiele sortiert: der beste zuerst, der schwächste zuletzt.
Unter dem Diagramm steht je Spieler der **Durchschnitt über genau diese Spiele**
(Punkte durch Darts, nicht der Mittelwert der Einzelwerte) – bei weniger als
zehn Spielen über die vorhandenen.
Jeder Spieler hat eine feste Farbe, die auch sein Avatar trägt.

**Die Modi werden strikt getrennt gerechnet.** Average, First 9, Doppelquote, Finishes,
180er und die gesamte 501-Bilanz stammen ausschließlich aus Classic-Spielen (301/501).
Ein Round-the-World-Training, in dem reihum 1, 2 und 3 geworfen werden, taucht dort
also nirgends auf – es zählt nur in die eigene RTW-Auswertung. Genauso fließen
Cricket-Würfe nur in MPR, Marken und Cricket-Siege.

Zwei Definitionen, damit die Zahlen einordbar sind:

- **First-9-Average**: Average der ersten drei Aufnahmen eines Legs, das übliche Maß
  für den Scoring-Antritt.
- **Doppelquote**: getroffene Finishes je Versuch auf ein *mögliches* Doppel (Rest
  gerade und ≤ 40 oder genau 50). Mit Einzel-Darts (und Autodarts) ist jeder Dart ein
  Versuch. In der Punkte-Eingabe weiß die App nicht, wie viele Darts auf dem Doppel
  lagen; dort zählt jede Aufnahme, die auf einem Doppel begann, als **ein** Versuch –
  ein Checkout als 1/1, eine Aufnahme ohne Checkout als 0/1. Bis 29.11. zählten dort nur
  die Checkouts (immer 1/1), die verfehlten Aufnahmen fehlten – deshalb standen bei
  Ligaspielern 100 % (Julius: Lenas 0/4, 0/3, 1/1, 1/1 – zusammen 2 von 9 = 22 %, die App
zeigte 100 %).

Damit Zufallswerte die Listen nicht verzerren, erscheinen Spieler in den
Durchschnitts-Ranglisten erst ab 9 geworfenen Darts bzw. 3 Doppelversuchen.

**Autodarts-Statistik** (Entwurf „AutodartsStatistik“, seit 29.11.): Wer mit Autodarts
spielt, bekommt in seiner Statistik eine breite Karte **Autodarts**. Die Brücke ab
Version 1.1.0 schickt zu jedem Dart die Position mit, die App speichert sie samt Ziel
(der nächste Dart des Finish-Wegs, sonst T20) in der Aufnahme (`k[i].ax/ay/z`). Einheit
und Achsen gleicht die App selbst ab: Sie nimmt die Deutung, bei der die meisten
Positionen im gemeldeten Feld liegen. Oben die Wahl des Ziels (die fünf häufigsten) und
des Zeitraums (Heute, 30 Tage, Alles). Darunter die **Heatmap** (Ausschnitt um das Ziel,
jeder Dart ein Punkt, dazu dein Mittelpunkt und als Kreis die Streuung), **Abstand und
Streuung** (Ø Abstand zum Ziel in mm, Streuung als Radius um den Mittelpunkt, Treffer im
Zielfeld, Anteil im Zahlenfeld, jeweils mit Vergleich zum Vormonat ab 10 Darts),
**Tendenz** („zu tief, leicht links“ mit Kompass und häufigstem Fehlwurf), **Wohin die
Darts gehen** (Anteil je Feld) und **Ø Abstand je Training** (die letzten 12 Tage, blau
die letzten 7). Darts ohne Position (Tippen, ältere Brücke) zählen hier nicht mit.

Ein Turnier wandert per **„Turnier abschließen"** ins Archiv (die letzten 500 Spiele und Turniere bleiben
gespeichert); abgebrochene Turniere behalten ihre bereits gespielten Spiele in der
Statistik. Ein Schnelles X01 über mehrere Legs lässt sich beim Abbrechen mit
„Gespielte Legs behalten“ ohne Sieger übernehmen (Average, 180er, Finishes zählen).

### Liga › Statistik (Redesign November 2026)

Nach den Entwürfen **LigaStTeam**, **LigaStRang** und **LigaStSpieler**, hell und dunkel
wie die übrigen umgebauten Liga-Reiter (`lstMannschaftHtml`, `lstRanglisteHtml`,
`lstEinzelHtml` in `js/app.js`, CSS-Klassen `lst-`). Oben der Umschalter **Mannschaft ·
Spieler-Rangliste · Einzelstatistik**, rechts die Auswahl **Liga** (SDM 4er Liga 1 bis 5,
derselbe Stand wie in der Tabelle; die anderen Ligen kommen vom Server und haben nur
Spielberichte, keine Würfe), **Mannschaft** und in der Einzelstatistik **Spieler** (erst die
gewählte Mannschaft, dann alle nach Rang). Gerechnet wird aus den Spielberichten der
Ligaleitung (Einzel, Legs, Highlights) samt unserer in der App gespielten, noch nicht
gemeldeten Spiele. **Average, Doppelquote, Rekorde aus Würfen und die Aktivität gibt es
nur für Blink 180** aus der App – Average, Doppelquote und Rekorde aus den Ligaspielen
(keine Übung), die Aktivität aus allen X01-Spielen der Crew. Bei fremden Teams und
Spielern fehlen diese Karten, statt dass etwas erfunden wird. In der Ansicht
**Mannschaft** stehen für Blink 180 seit 29.11. dieselben antippbaren Karten wie in der
Einzelstatistik (Average-Entwicklung, Doppelquote im Verlauf, Big Scores, Doppel-Analyse),
gerechnet aus den Ligaspielen aller zugeordneten Spieler. Die Würfe gehören einem
Liga-Spieler nur, wenn sein Profil eindeutig zu ihm passt: erst der ganze Name, dann ein
Vor- oder Nachname, den es nur einmal gibt; jedes Profil höchstens einmal, Gäste laut
Spielbericht nie. In der hellen Darstellung sind Grün und Rot dunkler als im Entwurf,
damit Text darauf lesbar bleibt.

- **Mannschaft:** Logo und Name, vier Kennzahlen (Tabellenplatz mit Punkten, Einzel mit
  Liga-Schnitt und Rang, Legs mit Rang, bester Spieler nach Wertung), **Form & Siegquote**
  (Ring = Anteil der Punkte, S : U : N, aktuelle und längste Serie ohne Niederlage, die
  letzten zehn Begegnungen), **Spieltag für Spieltag** (ein Tipp zeigt die 16 Einzel),
  **Nächster Gegner** (Platz, Punkte, Einzel, Legs, daheim/auswärts, bester Spieler;
  Blau = wer vorne liegt), **Heim und Auswärts** (Strich = Liga-Schnitt), bei uns
  **Team-Average** je Liga-Einzel (gleitender Schnitt über 5, Trend) und **Doppelquote im
  Verlauf**, **Mannschaftsprofil** (Netz aus Einzel, Legs, Heim, Auswärts, Zu Null = Einzel
  ohne Gegenleg gewonnen, Punkte; Mitte = Schnitt aller Teams), **Einzel** und **Legs
  gewonnen** aller Teams, **Wer holt die Punkte** (Anteil an den gewonnenen Einzeln),
  **Highlights** (Team von Liga gesamt), **Mannschaftsrekorde** und bei uns die
  **Spieleraktivität** (gespielte Legs aller Spieler in der App, 21 Wochen).
- **Spieler-Rangliste:** alle Spieler der Liga mit Einzel, S : N, Quote, **Wertung** =
  (Siege + 2) ÷ (Einzel + 4), Legs und Punkten der Einzelrangliste. **Rang** ist der Platz
  in der ganzen Liga nach Wertung (gleiche Wertung, Punkte und Leg-Differenz teilen sich den
  Platz) und bleibt beim Umsortieren und beim Filtern nach Team stehen. Ein Tipp auf eine
  Spalte sortiert um. Erst die besten 15 und unsere übrigen Spieler (mit „· · ·“
  dazwischen), „Alle N Spieler zeigen“ zeigt alle; unsere Leute hervorgehoben, Gäste laut
  Spielbericht markiert. Ein Name öffnet die Einzelstatistik.
- **Einzelstatistik:** Bild (Profil bei uns, sonst das Team-Abzeichen), Rang im Team und in
  der Liga, **Liga-Bilanz** (Platz, Punkte, Einzel, Legs, bei uns Liga-Ø und Doppelquote aus
  der App, bestes Leg), **Form & Siegquote** (die letzten 12 Einzel), bei uns mit Würfen
  **Average-Entwicklung**, **Doppelquote im Verlauf**, **Big Scores**, **Doppel-Analyse** und
  **Spielerprofil** – seit 28.11. (Julius) genau die Karten der allgemeinen Statistik
  (`stAvgKarte`, `stDblTrendKarte`, `stBigKarte`, `stDoppelKarte`, `stRadarKarte`, über
  `lstStKarte` mit lst-Kennungen), nur mit den Liga-Einzeln aus der App: gleitender Schnitt
  über 5, First 9, Bestwert und Trend, ein Tipp auf die Kurve bzw. das Netz zeigt das Spiel
  bzw. die Achse (`stTipZeiger` gilt auch in `.lst`), Bewegung wie dort (`statsNachRender`);
  dunkel sehen sie aus wie in der Statistik, hell bekommen Raster und Achsen helle Töne; dann
  **Personal Bests** (aus der App und den Spielberichten: Siege und Legs an einem Abend,
  längste Siegesserie), **Gegnerbilanz** (Head-to-Head, bei uns mit eigenem Ø),
  **Rang im Team** und **Umfeld in der Liga**.

**Bewegung wie in der alten Statistik** (Julius 28.11.): einmal je Auswahl gleiten die Karten
18 px herein, die Kennzahlen springen auf, Balken wachsen, Ringe füllen sich und die Zahlen
zählen hoch – jede Karte erst, wenn sie ins Bild scrollt (`lstNachRender`, `.lst-wart`). Wer
den Reiter öffnet, sieht sie wieder; zeichnet ein Abgleich im Hintergrund dasselbe noch
einmal, bleibt die Seite stehen und bricht nichts ab.

Ein Gast-Konto sieht dieselben öffentlichen Namen der Spielberichte, aber keine vollen
Namen aus unseren Profilen. Am Handy steht alles untereinander, die Rangliste zeigt dort
Rang, Spieler mit Team, S : N, Wertung und Punkte.

## Öffentliche Webseite

Unter der Wurzel des Servers (`/`, Datei `webseite.html` mit `css/webseite.css`
und `js/webseite.js`) liegt seit Oktober 2026 die öffentliche Seite im App-Stil
(Entwurf „Webseite“); die App selbst bleibt unter `/index.html` (so steht es als
`start_url` im Manifest, installierte Geräte merken nichts). Ohne Konto sieht man:

- **Nächster Spieltag** groß mit Datum, Paarung, Lokal, „Route zum …“ (Apple
  Maps) und „In den Kalender“ (ICS, 20:00 bis 23:00 Uhr), daneben der
  **Countdown** bis zum Anwurf um 20:00 und der Livescoring-Knopf.
- **Am Spieltag stattdessen der Live-Stand**: sobald ein geteiltes Ligaspiel
  läuft (`GET /api/oeffentlich/liga` liefert den Zuschauer-Schlüssel), zeigt die
  Seite wie der Live-Ticker den Punktestand, die laufenden Boards mit Rest und
  Average, „Als Nächstes“ mit Board, „Ergebnisse heute“ und Highlights (alle 4 s neu).
  Dasselbe „Als Nächstes“ steht im Live-Ticker (zwei Einzel je Board). **In der App**
  sehen Angemeldete, die nicht am spielenden iPad sitzen, das laufende Ligaspiel auf der
  Startseite und im Liga-Reiter mit „Live zuschauen“ (`live.html?app=1#…`, oben geht es
  zurück in die App); „Mitschreiben“ ist nur für das zweite iPad. Ein beendetes Spiel
  bleibt sechs Stunden als Endstand stehen; Übungsspiele zählen nicht.
- **Ligatermine** (alle 18, gespielte mit Ergebnis, der nächste hervorgehoben,
  spielfreie als solche), **Ergebnisse** aller Spiele der Liga (aus
  `LIGA_SPIELTAGE`) und die **Tabelle**, wie sie die Mannschaft in der App
  pflegt (vom Server, sonst der Stand zum Saisonstart).
- **Anmelden** oben rechts (wer schon angemeldet ist, sieht „Zur App“): E-Mail
  und Passwort führen in die App; **Registrieren nur mit Anmeldecode** (Vor- und
  Nachname, der volle Name landet im Profil). Ein Einladungs-Link aus der App
  (`?einladung=…`) öffnet das Registrieren mit eingetragenem Code.

Der Endpunkt gibt keine Namen, Aufstellungen oder Berichte heraus, nur Tabelle,
Spieltag-Kennung und den Zuschauer-Schlüssel.

**Impressum und Datenschutz** (seit 22.11.2026): `impressum.html` und
`datenschutz.html`, statisch, im Stil der Webseite (Regeln am Ende von
`css/webseite.css`), ohne Skript und ohne fremde Ressourcen. Verlinkt aus dem Fuß
der Webseite, dem Fuß des Live-Tickers, dem Registrieren-Formular (Webseite und
App) und unter der Anmeldung in der App (`#screen-konto`, fest in `index.html`).
Grundlage ist die Bestandsaufnahme [docs/datenschutz-bestandsaufnahme.md](docs/datenschutz-bestandsaufnahme.md).
**Wer Daten, Dienste, Fristen oder Sichtbarkeiten ändert, zieht dort und in
`datenschutz.html` nach.** Neue HTML-Seiten brauchen außerdem einen Eintrag in
`ERLAUBT` (`server/main.mjs`) und in der `COPY`-Zeile von `deploy/Dockerfile`.

## Live-Ticker (live.html)

Der Zuschauer-Link eines geteilten Ligaspiels (`live.html#<schlüssel>`, ohne
Konto) holt alle 4 s `GET /api/zuschauer/<schlüssel>` und zeichnet den Abend nach
den Entwürfen vom November 2026 (`js/live.js`, `css/live.css`). Die Ansicht
richtet sich nach dem Bildschirm:

- **Handy** (unter 700 px, Entwurf LsLiveHandy): Kopf mit Spieltag und LIVE,
  Stand mit Logos, je laufendem Einzel eine Scheiben-Karte (Legs, Rest, blauer
  Punkt = am Wurf, „Ø … · zuletzt …“), darunter Ergebnisse (die letzten fünf),
  Als Nächstes und Rekorde des Abends.
- **Browser, Laptop, iPad** (LsLiveWeb): Kopf „Live-Ticker“ mit „aktualisiert
  vor … s“, Stand mit 16 Strichen (blau Heim-Sieg, grau Gast-Sieg, rot gerahmt
  live), „Gerade live“ mit den Scheiben-Karten samt Verlauf der letzten
  Aufnahmen (und den Darts, die gerade fliegen), alle Einzel nach Durchgängen,
  Als Nächstes (zwei je Scheibe), Man of the Day, Highlights (180er, High
  Finishes, Shortlegs, höchste Aufnahme ab 140) und die Statistik des Abends.
- **Fernseher** (ab 1600 px Breite und Seitenverhältnis 1,6, oder `?tv=1`;
  `?tv=0` schaltet es ab; LsLive im Format TV): ein fester Bildschirm ohne
  Scrollen, auf jede Größe skaliert (am 1920er-Fernseher 1,3-fach) – Stand, die
  beiden Scheiben (eine freie Scheibe zeigt, was dort als Nächstes kommt),
  unten Ergebnisse, Als Nächstes und Rekorde (mit Doppelquote ab 3 Versuchen).
  Der Knopf oben rechts (oder `?voll=1`) schaltet das **Vollbild** um: nur
  Stand und die beiden Scheiben, groß.
- **Aus der App** (`live.html?app=1#…`, „Live zuschauen“) ab 700 px Breite
  (Entwurf LsLive im Format iPad): dieselbe Seite wie am Fernseher mit
  „Zurück“ in die App oben links, quer aufs Fenster skaliert (iPad 1180 × 820
  ohne Scrollen), hoch 1:1 mit Scheiben und Listen untereinander. Der Knopf
  oben rechts bzw. `?voll=1` schaltet auch hier das Vollbild (LsLiveVoll) um.
  Am Handy bleibt es die Handy-Ansicht mit der Leiste „Zur App“.

**Nur Ergebnisse** (das Ligaspiel läuft mit `liga.nurErgebnis`, Entwürfe
LsLiveErg): statt der Scheiben die vier Durchgänge mit Leg-Ständen (ein
laufendes Einzel trägt einen blauen Punkt), darunter Highlights und **Wechsel**
(„▲ neu für ▼ alt“, Kennungen wie „G4 → G5“, abgeleitet aus dem Spielplan).

**Hell/dunkel** folgt dem Gerät; `?hell=1` bzw. `?hell=0` legt es fest (die
App hängt den Parameter passend zu ihrer Darstellung an). Farben sind die
Tokens der App (`--t-*`). Parameter im Überblick: `app=1`, `hell=1|0`,
`tv=1|0`, `voll=1`, der Schlüssel steht hinter `#`. Was nicht da ist, bleibt weg: kein Average ohne Würfe, kein
„zuletzt“ ohne Aufnahme, keine Doppelquote ohne Einzeldarts oder Finish-Doppel.

**Live ohne Namen**: Trägt der Plan `liga.ohneNamen: true`, gibt der Server in
`zuschauerAnsicht` (`server/api.mjs`) keinen einzigen Namen heraus, sondern
statt jedes Namens die Bogen-Kennung (H1–H8 / G1–G8, Platz in
`heimSpieler`/`gastSpieler`); der Ticker zeigt dann nur diese. Unabhängig davon
gehen Ergebnisse und Live-Stände nur noch mit den Feldern raus, die Ticker und
Webseite zeichnen (Spieler, Legs, Aufnahmen mit Einzeldarts und Finish-Doppel,
laufende Darts) – was sonst am Partie-Objekt des Geräts hängt (etwa `belegtVon`
mit einem vollen Namen), bleibt beim Server.

## Liga-Webseite (Vorschau, nicht öffentlich)

`liga.html` (mit `css/liga.css`, `js/liga.js`) baut die Seite der Steeldart-Liga
München (steeldart-muenchen.de) im Blink-180-Stil nach – als Vorschlag für den
Liga-Vorstand. Bereiche: **Übersicht** (Neuigkeiten, Zahlen der Saison, nächste
Spiele aller Ligen, letzte Ergebnisse, Tabellenspitze, Termine), **Ligen** (1. bis
5. Liga, je Tabelle mit Form, Spielplan je Spieltag, Einzelrangliste, Highlights,
Teams), **Spielbericht** (16 Einzel, Bilanz je Spieler, Highlights), **Team**
(Spielort mit Karte, Telefon, Webseite, Teamcaptains, Spieler mit Bilanz,
Spielplan), **Spieler** (Suche, Einzel-Bilanz, alle Einzel), **Teams & Lokale**
und **Verein** (Kontakt, Regelecke, Veranstaltungen, Downloads – die
Artikel und PDFs verlinken auf die Originalseite).

- **Nicht öffentlich:** nirgends verlinkt, `noindex`; der Server liefert Seite,
  CSS, Skript und Datendatei nur mit gültiger Anmeldung aus (sonst 404). Aufruf:
  angemeldet `https://darts.wirtschaftln.de/liga.html`, lokal `npm run server`
  und `http://localhost:3002/liga.html`, oder die Datei per Doppelklick (dann mit
  dem Schnappschuss). Nicht im Service Worker.
- **Daten:** `server/lib/liga-gesamt.mjs` liest alle Ligen aus der Navigation,
  Spielpläne, Tabellen, jeden Spielbericht, `teams.html`, die Mannschaftsseiten
  (Spielerlisten), Spielorte und die Vereinsseiten. Der Server holt das in
  Produktion stündlich (Schalter `DARTS_LIGA_GESAMT=1/0`), schonend: bekannte
  Spielberichte werden nie neu geladen, Mannschafts- und Vereinsseiten nur
  einmal am Tag, dazwischen 0,4 s Pause. Der Stand liegt als
  `liga-gesamt.json` neben der Datenbank und kommt über `GET /api/liga-gesamt`
  (nur angemeldet).
- **Schnappschuss:** `npm run liga-gesamt` (`tools/liga-gesamt.mjs`, Optionen
  `--voll`, `--cache ORDNER`) schreibt `js/liga-gesamt-daten.js` – Rückfall ohne
  Server und Startwert für den Server.
- Einzelbilanzen, Form und Highlights rechnet die Seite aus den
  Spielberichten (Punkte wie in der Einzelrangliste der Ligaleitung). Test:
  `npm run test:liga-seite` (Teil von `test:alle`).

## Anmelden und gemeinsam spielen

Wird die App von einem Server mit Kontoschicht ausgeliefert (siehe
[DEPLOY.md](DEPLOY.md), Variante B), erscheint oben rechts das **Zahnrad** (Konto und Profil). Dann hat jeder
seine eigene Karriere, egal auf wessen Gerät mitgeschrieben wurde – und **alle
Angemeldeten sehen alle Spiele der Mannschaft**: auch das Solo-Training eines
Kollegen zählt auf jedem Gerät in Statistik und Rangliste gleich (die Namen
fremder Gastspieler reisen mit; solche Gäste erscheinen nur im Verlauf, nicht
in Aufstellung oder Rangliste). Ältere Geräte holen beim nächsten Öffnen einmal
alles nach.

**Anmelden ist ein Angebot, keine Hürde.** Ohne Account läuft alles wie bisher, nur
eben nur auf diesem Gerät. Ohne Server – Datei per Doppelklick, Einzeldatei-Bündel,
GitHub Pages – ist der Reiter gar nicht erst da.

- **Härtetest 26.12. (v321):** Enter bzw. „Los“ sendet die Konto-Formulare ab, nach einer Fehlermeldung bleiben die
  Eingaben stehen. Das Profil schickt per `PATCH /api/me` nur Felder, die vom letzten Serverstand abweichen (ein PATCH
  zur Zeit), damit ein zweites Gerät keine fremde Änderung überschreibt. Wird ein Gerät von einem anderen abgemeldet,
  sagt das nächste Speichern „Nicht mehr angemeldet“. Initialen und Kürzel zerschneiden kein Emoji, im vollen Namen
  gehört ein Zusatz („von“, „van der“) zum Nachnamen, die Kasse bucht bei Doppeltipp nur einmal.
- **Registrieren** geht mit einem Einladungscode, den du in die Gruppe schickst –
  oder über einen **Einladungs-Link** aus dem Gast-Dialog (QR-Code oder Teilen),
  dann ist der Code schon eingetragen. Keine Bestätigungsmail, kein fremder
  Dienst. Wer sein Passwort vergisst, wendet sich an dich (siehe DEPLOY.md).
- **Beim ersten Anmelden** fragt die App einmalig, wer wer ist: die Spieler, die es
  auf dem Gerät schon gab, lassen sich den Accounts zuordnen. Ihre bisherigen Spiele
  zählen dann dort weiter. Wer keinen Account hat, bleibt **Gastspieler** – das geht
  unverändert, Gäste tauchen nur nirgendwo sonst auf.
- **Für andere mitschreiben** ist der Normalfall: du meldest dich an, wählst deine
  Kollegen aus der Liste und spielst das Turnier ab. Am Ende landet das Ergebnis in
  der Karriere jedes Beteiligten, auch wenn die an dem Abend gar nichts angefasst
  haben. In der Historie steht, wer es eingetragen hat.
- **Ohne Netz** ändert sich nichts. Das Turnier läuft lokal weiter, fertige Spiele
  stellen sich in eine Warteschlange, und sobald wieder Verbindung da ist, gehen sie
  raus. Eine schmale Zeile über der Navigation sagt, wie viele noch warten.

Was der Server **nicht** tut: rechnen. Er speichert fertige Spiele und gibt sie
wieder heraus – Averages, Doppelquote und Ranglisten entstehen weiterhin im Browser
aus den gespeicherten Würfen. Dadurch gibt es die Spielregeln nur an einer Stelle.

Zwei Dinge, die man wissen sollte:

- Wer ein Spiel einträgt, kann die Werte der anderen beeinflussen. Bei zehn Leuten,
  die sich kennen, ist das die pragmatische Lösung; wer sich vertippt hat, kann sein
  eigenes Spiel zurückziehen.
- Schreiben zwei Geräte **denselben** Abend mit, entstehen zwei Spiele und die Werte
  zählen doppelt. Die App weist im Konto-Bildschirm darauf hin, wenn sie so etwas
  sieht (gleiche Besetzung, keine halbe Stunde auseinander).

### Mehrere Teams (seit Dezember 2026)

Der Server kennt **Teams** (Tabelle `teams`, Migration `025_teams.sql`). Jedes Konto
gehört zu genau einem Team, und alles, was ein Team für sich hat, trägt das Team:
Spiele, geteilte Turniere, Zusagen (Spieltage und Training), Kasse samt Kassenjahr
und PayPal-Link, Online-Spiele und -Runden, Einladungs-Links, die gepflegte
Ligatabelle, die Spielbericht-Empfänger und der Game Day. Ein Konto sieht nur sein
eigenes Team: Kader, Spiele, Rangliste, Reiter Online und Kasse zeigen niemanden
aus einem anderen Team, und fremde Turniere oder Online-Spiele gibt es für es
schlicht nicht (404).

- **Blink 180** ist das erste Team (Kennung `blink180`): die Migration ordnet ihm
  alle bisherigen Daten zu, für Blink 180 ändert sich nichts. Der feste
  Einladungscode, die öffentliche Webseite, die Liga-Daten aus `js/liga-daten.js`
  und die Erinnerungs-Jobs gehören bis auf Weiteres ihm.
- **Weitere Teams** (Pilot) legt der Betreiber an:
  `node server/scripts/team-anlegen.mjs <kennung> "<Name>"`, das erste Konto mit
  `konto-anlegen.mjs <e-mail> <name> <passwort> <kennung>`. Danach lädt das Team
  selbst ein: ein Einladungs-Link bringt immer ins Team dessen, der ihn erzeugt hat.
- **Team-Einstellungen** (Phase 2, Migration `026_team_einstellungen.sql`): `teams`
  trägt Kurzname, Logo (data:-URL wie Avatare, höchstens ~200 KB, kein SVG), Farbe
  (#rrggbb), Lokal, Adresse, Training und Absendername. `GET /api/team` (jedes
  Mitglied, mit Logo), `PATCH /api/team` (nur Admin des Teams; leer = Voreinstellung).
  `/api/me` liefert das Team ohne Bild, dazu `stand`; die App holt das Logo einmal und
  merkt es sich (`localStorage` `darts.teamLogo`) bis zum nächsten Stand. Das Logo
  steht als CSS-Variable `--team-logo` hinter jedem `.blink-logo`; ohne Bild zeichnet
  die App ein Logo aus den Anfangsbuchstaben in der Teamfarbe, das Gründungsteam
  behält ohne eigenes Bild das Logo der App. Die Wortmarke in den Kopfzeilen ist der
  Kurzname (letztes Wort rot), Training, Lokal, Kalender, Einladungen, Sicherung und
  der Absender der Spielbericht-Mail („<Absendername> <Liga-Adresse>“) kommen aus dem
  Team. Ohne Server (Einzeldatei, abgemeldet) gilt das Gründungsteam.
- **Rollen** (ersetzt den Namensabgleich, DRT-102): `users.rolle` = `admin`,
  `captain` oder `mitglied`; Gast bleibt `users.gast_konto`, Kassenwart
  `users.kassenwart`. `users.admin` heißt jetzt **Betreiber** (darf in seinem Team
  alles, bleibt Admin). Liga-Daten holen dürfen Admins und Captains; die zwei
  Captains (nach Name) stehen als feste Empfänger im Spielbericht. `GET
  /api/team/mitglieder` (ohne E-Mails), `PUT /api/team/mitglieder/:id` mit
  `{ rolle, kassenwart }` (nur Admin). Beim ersten Start nach Migration 026 übernimmt
  der Server einmalig, wer laut Ligaleitung TC-1/TC-2 ist und ein Konto mit diesem
  Namen hat, als Captain (`teams.rollen_uebernommen`); danach zählt nur noch die Rolle.
  Das erste Konto eines neuen Teams (`konto-anlegen.mjs`) wird dessen Admin.
- **Neutraler App-Name:** außen (Titel, Home-Bildschirm, Push ohne Titel) heißt die
  App **Okki Liga** (Julius 04.12.2026: „Okki“ = gesprochenes „Oche“, dazu OK + KI; Schreibweise immer „Okki“, nie OKKI/Ocki; `APP_NAME` in `js/app.js`,
  `manifest.webmanifest`, `index.html`, `sw.js`, `build-single.mjs`); das Icon ist
  noch das von Blink 180.
- Noch fest auf Blink 180 und erst in den nächsten Schritten je Team (BACKLOG
  DRT-136/137): Spielplan und Liga-Daten (`js/liga-daten.js`), die öffentliche
  Webseite und der Live-Ticker, die Erinnerungs-Jobs, die teamübergreifende Liga mit
  Freigabe.
- **Sicherung vor jeder Migration:** findet der Server beim Start eine noch nicht
  angewandte Migration in einer schon benutzten Datenbank, schreibt er vorher per
  `VACUUM INTO` eine Kopie nach `backups/vor-<migration>-<zeit>.db` neben die
  Datenbank. Scheitert das, startet er nicht.

## Darts-WM 2026/27 (Reiter „WM“ mit Tippspiel)

Vom 1.12.2026 bis 17.1.2027 (zwei Wochen nach dem Finale) steht in der Hauptleiste
der Punkt **WM**. Danach verschwindet er von selbst; der Verlauf bleibt als
„WM-Rückblick“ unten in Statistik › Team erreichbar. Termine, Auslosung und Regeln
stehen in `js/wm-daten.js` (`menueAb`, `menueBis`, `tippStart`, `bonusSchluss`,
`sessions`, `punkte`, `bonus`, `einsatz`).

- **Aufbau:** eigenes Menü oben (Spielplan, Tippen, Übersicht, Tabelle, Regeln) und ein
  Zahnrad (Ton, Intro und Erklärung erneut, Einstellungen). Auf iPad/Web ersetzt ein
  Zurück-Pfeil das Logo; am Handy gibt es keinen Pfeil, die Leiste unten bleibt.
  Farben: Grün/Gelb (`css/wm.css`). Während der Sessions (TV-Zeit laut Spielplan)
  trägt der Menüpunkt ein gelbes „LIVE“.
- **Intro:** bei jedem Öffnen mit WM-Logo (`icons/wm-logo.webp`, nur hier)
  und Ton (abschaltbar), Tippen überspringt. „Weniger Bewegung“ des Systems wird beachtet. Beim allerersten
  Mal erklären drei Karten den Bereich.
- **Spielplan:** Tagesleiste, Sessions 13:45 und 20:15 Uhr (Abweichungen in
  `sessionZeiten`), Spiele stündlich. Detail mit Ergebnis und Statistik je Spieler
  (Average, First 9, 180er, 140+, 100+, Checkouts, höchstes Finish).
- **Erinnerungen (14.12.):** 3 Stunden vor jeder Session bekommt jeder Mittipper, dem dort noch Tipps fehlen,
  eine Mail im WM-Design (Grün/Gelb, offene Paarungen, Knopf „Jetzt tippen“ → `/#wm` öffnet direkt das Tippen)
  und eine Push-Mitteilung auf den Geräten, auf denen Push an ist. Je Konto und Session höchstens einmal
  (`wm_erinnerung`, Migration 038), abschaltbar unter WM › Zahnrad › Erinnerungen (`wm_teilnahme.erinnerung`,
  Bit 1 Mail, Bit 2 Push). Code: `server/lib/wm-mail.mjs`. WM-Gäste dürfen dafür Push einschalten.
- **Einmalige Info an alle (20.12.):** `server/scripts/wm-infomail.mjs` schickt die Info „Bonus-Tipps bis zum Anwurf von
  Runde 2, tippen bis ins Finale“ im WM-Design: ohne Parameter als Test nur an den Betreiber, mit `--alle` an alle
  Mittipper (Mail an jeden, Push dazu, wo eingeschaltet), je Konto einmal (`wm_erinnerung`, `INFO_SCHLUESSEL`).
- **Info an den Betreiber (14.12.):** Jede neue Teilnahme (WM-Link oder Beitritt aus der Mannschaft) schickt dem
  Betreiber (users.admin) eine Mail: Name, E-Mail, über wessen Link, Zahl der Mitspieler. Testmails (Erinnerung +
  Anmelde-Info) nur an die eigene Adresse: WM › Zahnrad › „Mails testen“ oder
  `docker compose exec darts node server/scripts/wm-testmail.mjs`.
- **Gäste:** Wer über den Tippspiel-Link kam, kann selbst weitere Mittipper einladen (nur WM-Links). Auf Handy und
  iPad zeigt der WM-Bereich (Spielplan/Tippen), solange die App nicht vom Home-Bildschirm läuft, eine Anleitung
  „Zum Home-Bildschirm“ passend zu iPhone/iPad bzw. Android; „Erledigt“ blendet sie aus, in den WM-Einstellungen
  steht sie weiter.
- **Tipp-Auswahl:** links untereinander die Siege des linken Spielers (3:0, 3:1, 3:2), rechts die des rechten.
- **Tippspiel:** Einsatz 5 €. Punkte: exakter Tipp 3, richtiger Sieger 2. Bonus: +3 je richtigem Halbfinalisten (einer je
  Viertel), +6 Weltmeister (Julius 13.12., vorher 5/10). Tipp-Schluss = Anwurf des jeweiligen Spiels (Julius 14.12.), Bonus-Schluss
  = Abschluss Runde 1 (Anwurf Runde 2, 20.12., 13:30 Uhr). Gewertet wird ab 14.12., 20:15 Uhr. Platz 1 bekommt den Topf
  minus 5 €, Platz 2 seinen Einsatz zurück. Die App bewegt kein Geld: wer gezahlt hat,
  tippt „Ich habe bezahlt“, der Kassenwart bestätigt (Admins haken sich selbst direkt ab).
- **Tippen bis ins Finale (Julius 19.12.):** Jedes Spiel ist tippbar, sobald es einen Tipp-Schluss hat, auch ohne
  feststehende Spieler. Getippt wird auf die Seite im Turnierbaum (a = Sieger des oberen Zubringers, b = des unteren);
  steht ein Spieler fest, ersetzt sein Name „tbd“, der Tipp bleibt. `kannA`/`kannB` (Server, `baueSpiele`) listen,
  wer auf der Seite noch landen kann; die Spielansicht zeigt sie unter „Wer hier spielen kann“. Bei genau zwei Möglichen
  steht „Name / Name“ statt „tbd“. Spiele ohne Termin (`startGrob`) schließen am Tag laut Bzzoiro-Plan, sonst zur ersten
  Session ihrer Runde; in „Tippen“ stehen sie auf einer eigenen Seite je Runde („Termin folgt“). Die Termine müssen vor
  Beginn der Runde in `termine` stehen, sonst bleibt die ganze Runde ab ihrer ersten Session zu.
- **Einmal zu bleibt zu (Migration `039`):** Schließt ein Spiel ab Runde 2 (mit oder ohne Termin), hält der Server den Zeitpunkt in
  `wm_spiel.zu_at` fest; ein später eingetragener Termin öffnet es nicht wieder. Ohne Termin gilt als Schluss der
  früheste Tag der Runde, an dem noch nichts angesetzt ist (Bzzoiro-Tag nur, wenn er so ein Tag ist). Erinnerungen
  gibt es nur für Spiele mit Termin.
- **Reihenfolge aus dem echten Plan (23.12.):** `termine` ist nur eine Schätzung. Hat Bzzoiro für jedes Spiel eines
  Tages eine eigene Anwurfzeit an diesem Tag, bestimmt sie Session und Platz (`ordneNachBzzoiro` in
  `server/lib/wm.mjs`); bei Platzhaltern (alle dieselbe Zeit) oder einem von Hand gesetzten Termin bleibt die Schätzung.
  Anlass: Am 23.12. standen zwei Abendspiele in `termine` am Nachmittag, sperrten mittags und deckten alle Tipps auf.
  Seit dem 26.12. ordnet der Server auch über Tage hinweg (in Runde 3 lagen sechs Spiele an einem anderen Tag als
  geschätzt): Tage, zwischen denen der Plan Spiele tauscht, werden zusammen geordnet; Spiele der nächsten Runde ohne
  feste Spieler behalten ihren Platz. Ein so geordnetes Spiel schließt zur Zeit im Plan, nicht mehr zur Schätzung.
- **Termine ab Runde 2 (19.12.):** Spiele späterer Runden bekommen Tag, Session und Platz aus `termine` in
  `js/wm-daten.js` (Quelle: Spielplan der PDC/Sky, ab dem 22.12. darts1.de). Seit dem 20.12. stehen alle Spiele bis
  zum Finale drin, ab Runde 3 in der Reihenfolge des Turnierbaums (ab dem 23.12. laut Quelle noch änderbar). Ein von Hand in der
  Spielansicht gesetzter Termin (Datenbank) geht vor.
- **Tipprunden-Stil:** „Tippen“ blättert pro Spieltag (Bonus als eigener Reiter, Quoten als
  Kästchen 1/2). „Übersicht“ zeigt die Tippübersicht je Spieltag (alle Tipps mit Punkten,
  P/B/G) und die Gesamtübersicht (Punkte je Spieltag, Tagessieger gelb). „Tabelle“ ist die
  Rangliste mit P (Spieltag), B, G und Platzpfeil seit dem letzten Spieltag. Die eigene Zeile
  ist überall gelb. Ergebnisse: Sieger fett, Sieger-Score gelb.
- **Externe:** „Freunde einladen“ erzeugt einen Einladungslink (`art: 'wm'`). Wer
  ihn öffnet, meldet sich mit Name und E-Mail an, bekommt ein reines WM-Konto
  (`users.nur_wm`, Team „wm-gast“) und sieht nur diesen Bereich.
- **Live-Punkte und Sperre am echten Start (14.12.):** Läuft ein Spiel, bekommen alle, die auf den nach Sätzen
  Führenden getippt haben, vorläufig die Sieger-Punkte (bei Gleichstand alle 0), in Übersicht (gelbe Zahl mit Punkt),
  Tipp-Ansicht und Tabelle („+2 live“). Mit dem Endergebnis gelten die echten Punkte. Tipp-Schluss ist die früheste
  von offizieller PDC-Zeit (sonst Bzzoiro-Plan `match_date` bzw. Schätzung) und erstem Live-Stand; rund um einen
  erwarteten Anwurf fragt der Server Bzzoiro alle 15 s statt 45 s.
- **Tippen und Sperre (13.12. abends):** Auswahl ist zuerst ein Entwurf („nicht gespeichert“), gespeichert
  wird erst mit „Tipps speichern“. Tipp-Schluss ist der Anwurf des einzelnen Spiels (offizielle PDC-Zeit, sonst Session-Beginn + 1 Std. je Spiel davor; seit 14.12., vorher Session-Beginn) nach Serverzeit; ab dann
  lehnt der Server Speichern und Löschen ab (409), die Oberfläche kippt zur Sekunde auf „gesperrt“ und
  verwirft nicht gespeicherte Entwürfe. Wird ein Spiel von Hand verlegt, bleibt die Sperre beim
  ursprünglichen Termin; eine begonnene Session lässt sich nicht auf später verlegen.
  Die Auswahl klappt als eigene Liste direkt unter dem Feld auf (nahe am Rand nach oben).
  Bonus-Tipps sind ebenso Entwürfe und laufen über dieselbe Speichern-Leiste. Gespeicherte
  Tipps stehen schlicht im Feld; markiert (gestrichelt, gelb) ist nur Ungespeichertes.
- **Ergebnisse nur automatisch (13.12. nachts):** PDC-Import und Bzzoiro (Spielplan-Abgleich alle 15 min,
  alle Seiten, holt auch nie live gesehene Endstände nach). Von Hand nur der Betreiber (`users.admin`) als
  Notweg unter WM › Zahnrad › „Notkorrektur“, nie in der Spielansicht; alles steht im Protokoll.
- **Sperre, auch wenn die Zeit nicht stimmt (28.12., v335):** Ein Spiel ist zu, sobald (a) seine Zeit erreicht
  ist, (b) es laut Live-Daten läuft, (c) das Spiel davor in derselben Session zu Ende ist
  (`sperreNachReihenfolge`), oder (d) der Betreiber es von Hand sperrt. Das erste Spiel einer Session schließt
  spätestens zum Session-Beginn. Die Live-Abfrage läuft die ganze Session, zwischen zwei Spielen alle 15 s.
  Notknopf: WM › Zahnrad › „Notkorrektur“ › Spiel wählen › „Tipps jetzt sperren“ bzw. „Sperre aufheben“
  (nur solange das Spiel nicht begonnen hat). Ein Wächter prüft jede Minute (`pruefeSpielplan`): läuft laut
  Bzzoiro, aber offen (wird sofort gesperrt); gesperrt, obwohl die Session erst später beginnt; zwei Spiele
  auf demselben Platz. Jeder Fund geht einmal als Mail an den Betreiber.
- **Spielerfotos (Migration `033`, `server/lib/wm-bilder.mjs`):** einmal pro Woche eine SPARQL-Abfrage an
  Wikidata (Darts-Spieler mit Bild), Abgleich mit dem WM-Feld, Urheber/Lizenz über die Commons-API, nur freie
  Lizenzen, Vorschau 240 px in `wm_bild`, ausgeliefert über `GET /api/wm/bild/:key` (Browser spricht nie mit
  Wikimedia). Ohne freies Foto: Spielerbild von Bzzoiro (`/img/darts/player/<id>/`, laut deren Lizenz nur zur Kennzeichnung), sonst Initialen und Flagge (Bzzoiro-Kürzel, SX = Schottland). Bildnachweis im Spiel-Detail.
  Karrierewerte (Average, Checkout-Quote, 180er/Spiel, Legs) je Spieler über `players/<id>/`. Abschalten: `DARTS_WM_BILDER_AUS=1`.
- **Fairness (13.12. spät, Migration `032`):** Hat ein Spiel einen Stand (live oder Ende), bevor
  seine Session gesperrt ist, sperrt die ganze Session ab diesem Zeitpunkt (`wm_spiel.begonnen_at`,
  nie zurückgesetzt, nur bis 6 Std. vor Plan gegen Fehlzuordnungen). Ob ein Spiel zählt, hängt
  weiter am geplanten Termin. `GET /api/wm/protokoll` zeigt allen Mitspielern jede Eintragung,
  Korrektur, Verlegung und jeden Ausfall mit Zeit und Person (Live-Zwischenstände nur von Hand).
  Admins sehen unter WM › Zahnrad, wer über wessen Einladung kam (`wm_teilnahme.eingeladen_von`).
  Austreten geht nur, solange man nichts gespeichert hat. Gleichstand nach allen Kriterien:
  mehrere Erste teilen den ganzen Topf (kein Zweiter), mehrere Zweite teilen den Einsatz.
- **Einsatz:** Jeder Mitspieler zählt als bezahlt (Topf = Mitspieler × Einsatz). Unten in „Tippen“
  steht einmal „Jetzt mit PayPal bezahlen“ / „Schon erledigt“; danach ist der Hinweis weg.
- **Ergebnisse:** Team-Admins tragen sie im Spiel-Detail ein (`PUT /api/wm/spiel/:id`).
  Nach jeder Session überträgt ein Lauf die Ergebnisse samt Statistik aus dem PDC
  Match Centre per `POST /api/wm/import` (Bearer-Token, auf dem Server nur als
  SHA-256 in `DARTS_WM_IMPORT_HASH`). Der Import überschreibt kein abweichendes
  Hand-Ergebnis, sondern meldet einen Konflikt. Live Wurf für Wurf gibt es nicht.
- **Live-Stände (Sätze und Legs):** `server/lib/wm-live.mjs` fragt während der
  Sessions alle 45 s Bzzoiro Sports Data ab (`/darts/api/v2/matches/live/`, Header
  `Authorization: Token …`). Aktiv nur, wenn der Betreiber (`users.admin`) unter
  WM › Zahnrad › „Live-Stände“ einen Schlüssel speichert (`PUT /api/wm/live`,
  Tabelle `wm_konfig`, Migration `030`). Der Schlüssel geht nie an einen Browser
  zurück. Live-Werte haben die Quelle `live`; der nächtliche PDC-Import
  überschreibt sie mit dem offiziellen Ergebnis. Abschalten: `DARTS_WM_LIVE_AUS=1`.
- **Zusatzdaten von Bzzoiro (13.12.):** Spielplan-Abgleich (Namen tolerant: „Fred“/„Frederick“),
  Satzverlauf, Anwurf, Live-Statistik (falls geliefert), Quoten je Buchmacher mit Trend (Ø ersetzt den
  OddsPortal-Nachtrag), Direktvergleich, ELO-Prognose, PDC-Rang. Tabellen `wm_bz`, `wm_bz_spieler`
  (Migration 031), Detail über `GET /api/wm/spiel/:id/mehr`. Abfragen nur im Spielfenster, je Art eigener
  Takt (Plan 3 h, Quoten/H2H 1 h, Prognose 3 h, Rang 24 h), ab 2500 Anfragen am Tag nur noch Live.
- **Server:** `server/lib/wm.mjs` (Wertung), `server/lib/wm-api.mjs` (Wege),
  `server/lib/wm-live.mjs` (Live-Stände), Migration `027_wm.sql`. Tests: `npm run test:wm`.

## Technik

Reines HTML/CSS/JavaScript, kein Build-Schritt, keine Abhängigkeiten zur Laufzeit.
Profile, laufendes Turnier und Archiv liegen in `localStorage` und überstehen Reload
und App-Neustart – auch eine angefangene Aufnahme in Einzel-Darts und eine
offene Checkout- oder Leg-Ende-Frage. Ältere Stände werden beim Laden
automatisch auf das aktuelle Datenmodell gehoben (Version 3; eine Migrationskette
hebt v1 und v2 schrittweise an). Ein beschädigter Stand wird
nicht überschrieben, sondern unter `dart-turnier-v1.kaputt` gesichert (mit
Hinweis oben); ein Stand einer neueren App-Version bleibt unangetastet. Ist der
Speicher des Browsers voll, entfernt die App zuerst die Einzeldart-Details alter
Spiele, dann die ältesten Archiv-Einträge, und sagt das oben im Balken.

**Kein Spiel bleibt hängen (still, ohne Hinweis):** Ein entschiedenes Spiel wird
gespeichert, sobald man seine Ergebnis-Seite verlässt (Startseite, Menü,
Statistik) – und spätestens beim nächsten Start der App, auch wenn der Browser
auf der Ergebnis-Seite geschlossen wurde. Ein nicht zu Ende gespieltes Spiel ist
höchstens **12 Stunden** aktiv; danach verschwindet es beim nächsten Öffnen samt
Ergebnissen. Ausnahme Session (allein): ihre fertigen Legs zählen, nur das
laufende Leg fällt weg. Ein Turnier wird nach 12 Stunden (echtes Ligaspiel
36 Stunden) wie mit „Turnier beenden" abgeschlossen: fertige Partien bleiben in
der Statistik, offene entfallen. Ein Hinweis-Fenster dazu gibt es nicht mehr.

**Session beenden** (Menü, Leg-Dialog oder in der Autodarts-Großanzeige oben
rechts): beendet und speichert sofort, ohne Rückfrage. Alle fertigen Legs zählen,
das angefangene nicht. Ohne fertiges Leg führt der Knopf einfach zurück zur
Startseite. Hinweis-Fenster schließt Enter, auch ohne vorher etwas zu markieren.
Ein geteiltes Turnier oder Ligaspiel, an dem zwei Tage lang niemand mehr etwas
getan hat, schließt auch der Server von selbst. Konnte ein Gerät das Ende nicht
melden (kein Netz), reicht es die Meldung nach, sobald es wieder online ist.

**„Ligaspiel läuft"** steht im Startbild und im Reiter Online nur, solange noch
mindestens ein Einzel offen ist. Sind alle gespielt und fehlt nur noch der
Spielbericht, gilt das Ligaspiel als beendet (Endstand im Live-Ticker). Im
Startbild führt die Zeile dazu mit Paarung und „Live zuschauen ›“ direkt in den
Live-Ticker; Runden, Online-Spiele und Turniere stehen darunter mit „Online ›“.

Gibt es eine **neue Version** der App, lädt sie sich von selbst: Die App startet
aus dem Offline-Cache und erfährt erst danach vom Update. Steht man dann im
Setup, in der Statistik oder bei den Spielern, ohne offenen Dialog und ohne
Eingabefeld im Fokus, speichert die App und lädt still neu. Mitten im Spiel (oder
in Liga, Online, Einstellungen) erscheint oben nur „Neue Version – sie lädt nach
dem Spiel von selbst“ mit „Jetzt neu laden“; zurück im Setup lädt sie dann von
selbst. Je Version lädt ein Fenster höchstens einmal automatisch neu.

Die **Zurück-Taste** (Android, Browser) schließt zuerst einen offenen Dialog und
führt aus Unterseiten zurück ins Setup; im laufenden Spiel bleibt sie ohne
Wirkung. Erst im Setup verlässt ein weiteres Zurück die App.

**Die ganze App geht mit Pfeiltasten, Enter und Zurück** – auch in den Menüs.
Außerhalb der Spielbilder (Setup, Rangliste, Spieler, Profil, Liga mit allen
Reitern, Konto, Auswertung) und in jedem Dialog und Menü springen die **Pfeile**
zum nächsten Knopf in Pfeilrichtung, wie am Fernseher; der markierte Knopf
leuchtet, sobald eine Taste gedrückt wurde. **Enter** drückt ihn, und die
Markierung bleibt nach dem Neuzeichnen auf demselben Knopf (Spieler nacheinander
anwählen geht also mit Enter, Enter, Enter). **Escape** geht eine Stufe zurück:
Menü zu, Dialog zu, Liga-Reiter zurück zum Spielplan, Profil zurück zur Liste,
sonst ins Setup – im Setup passiert nichts mehr. **Backspace** tut dasselbe,
außer in den Spielbildern (dort bleibt es das Löschen) und in Textfeldern (dort
löscht es ein Zeichen; Escape verlässt dort erst das Feld). Die Navigation
steht auf jeder Seite als Text-Reiter im Kopf und ist mit den Pfeilen erreichbar.
Auf dem **Ziffernblock** gelten dort **8/2/4/6** als Pfeile. Turnierplan,
Ausbullen und die Dialoge nach Leg und Spiel behalten ihre eigene Pfeil-Wahl.
Der Dialog am Spielende („Glückwunsch“, „Ausgemacht“) folgt außerhalb der
X01-Fernsteuerung dem gemeinsamen Muster (seit 22.12.2026, v314): „Weiter zur
Spielstatistik“ ist markiert, Enter drückt, Pfeil runter führt zu „Letzten Dart
zurück“ – in jeder Spielart, auch mit Autodarts. Die Pfeile bevorzugen Knöpfe in
derselben Reihe bzw. Spalte (im Spielmenü liegt links von „Weiterspielen“ „Spiel
verlassen“).

| Datei | Inhalt |
|---|---|
| `index.html` | Aufbau aller Screens |
| `css/styles.css` | Styling (Dark, Touch-Ziele ≥ 44 px) |
| `js/checkout.js` | Finish-Wege aus Tabellen (Rest 2–170 je Lieblingsdoppel, Stellwürfe), eigene Spieler-Tabellen, plus Rechenkern „ist ein Finish möglich“ |
| `js/checkout-engine.js`, `js/checkout-worker.js` | Checkout-Engine: rechnet aus einem Treffermodell je Spieler eine eigene Finish-Tabelle (im Web Worker); Referenz und Testdaten unter `docs/finishwege/referenz/` |
| `docs/finishwege/`, `tools/finishwege-bauen.mjs` | Quelle der Finish-Tabellen und der Generator, der sie in checkout.js schreibt |
| `js/liga-sdm.js`, `tools/liga-import.mjs` | Daten der Ligaleitung (Spielplan, Ergebnisse, Spielberichte, Teams), automatisch von steeldart-muenchen.de geholt |
| `js/liga-daten.js` | mischt Ligaleitung und Handpflege (`LIGA_HAND`), rechnet Tabelle, Einzelrangliste, Highlights (App und Webseite) |
| `js/app.js` | Turnier-, Cricket- und RTW-Logik, Statistik, Rendering, Persistenz |
| `js/auth.js` | *optional:* Anmelden, Roster, Zuordnung alter Profile, Einladungs-Link |
| `js/qr.js` | *optional:* QR-Code für den Einladungs-Link (qrcode-generator, MIT) |
| `js/sync.js` | *optional:* Warteschlange, Hoch- und Runterladen von Spielen |
| `server/lib/mail.mjs`, `server/lib/push.mjs`, `server/lib/mitteilungen.mjs`, `server/lib/liga.mjs` | Mails über Brevo (eigener SMTP-Client), Web Push (VAPID, aes128gcm), die Mitteilungszentrale (elf Themen, je Konto Push/Mail/aus) und die Liga-Daten im Server |
| `js/sound.js` | Töne (Pomp, Klopfen, Tasten) über die Web Audio API, ohne Dateien; `DartSound.mit(fn)` gibt den gemeinsamen Audio-Kontext weiter |
| `js/effekte.js`, `css/effekte.css` | Wurf-Effekte im Vollbild und der Bust-Stempel (Bilder `icons/effekt-*.webp`) |
| `js/feuer.js` | „On Fire“: brennender Kartenrand (WebGL) |
| `js/klang.js` | Aufnahmen der Wurf-Effekte als MP3 in Base64 |
| `js/ansager.js`, `ansager/*.mp3` | Score-Ansager für X01 mit Autodarts (Punkte, „No score“, „Game on“, „Game shot“) |
| `js/kamera.js` | *optional:* Kamera-Kopplung – iPhone als Linse, iPad bucht (SSE) |
| `js/linse-cv.js` | *optional:* die Erkennung selbst – Kalibrierung, Differenzbild, Wertung |
| `webseite.html`, `js/webseite.js`, `css/webseite.css` | die öffentliche Seite unter `/` – Tabelle, Spielplan, Live-Ticker, ohne Anmeldung |
| `live.html`, `js/live.js`, `css/live.css` | Zuschauerseite zu einem geteilten Turnier oder Ligaspiel (Link mit Zuschauer-Schlüssel) |
| `server/` | *optional:* Node + SQLite – Accounts, geteilte Historie, Live-Strom, Mail, Push, Kamera-Relay |
| `server/scripts/` | Verwaltungs-Skripte für den Server (Konten, Spiele, Sicherung, Schlüssel) – Liste unter „Testdaten“ |
| `sw.js`, `manifest.webmanifest` | Offline-Betrieb und Installation als App |
| `icons/` | App-Icons aus dem Mannschaftslogo (WebP, dazu ein PNG für iOS) |
| `assets/blink180.jpeg` | das Logo im Original – Quelle für die Icons |
| `tools/okki-icons.mjs` | erzeugt die Okki-Liga-App-Icons in `icons/` |
| `tools/make-icons.mjs` | rechnet das alte Blink-180-Logo (überschreibt die Okki-Icons) |
| `build-single.mjs` | baut `dart-turnier.html` – alles in einer Datei (`npm run build`) |
| `tests/e2e.mjs` | Browser-Tests des kompletten Turnierablaufs (auch gegen das Einzeldatei-Bündel mit `TARGET=dart-turnier.html`) |
| `tests/api.mjs`, `tests/konto.mjs` | Tests der Kontoschicht: Server allein bzw. zwei Browser gegen den echten Server |
| `tests/checkout-engine.mjs`, `tests/liga-daten.mjs`, `tests/mail.mjs`, `tests/mitteilungen.mjs` | Node-Suiten ohne Browser: Checkout-Engine gegen die Referenz, Liga-Rechnung, Mail-Aufbau und SMTP, Push-Verschlüsselung und Mitteilungszentrale |
| `tests/alle.mjs` | führt alle Suiten samt Build nacheinander aus (`npm run test:alle`, Deploy) |

Die `optional`-Zeilen heißen genau das: `js/auth.js`, `js/sync.js` und
`js/kamera.js` docken über `window.__dart` an und melden sich gar nicht erst an,
wenn kein Server antwortet. `js/app.js` ruft sie nur über `window.DartKonto` /
`window.DartSync` / `window.DartKamera` auf, falls vorhanden. Deshalb funktionieren `index.html` per Doppelklick und das
Einzeldatei-Bündel unverändert weiter – ohne Konto, ohne Netz, ohne Fehlermeldung.

Der Server bringt **keine** npm-Abhängigkeit mit: SQLite steckt in der Laufzeit
(`node:sqlite`; in Node 22.5–22.12 nur hinter einem Startflag, ohne Flag ab 22.13 –
deshalb `engines >=22.13` in beiden `package.json`), Passwörter macht `node:crypto`
(scrypt). Sessions sind
zufällige Tokens in einer Tabelle, das Cookie ist `HttpOnly`, `Secure` und
`SameSite=Lax`.

### Logo und Icons

Das App-Icon von **Okki Liga** ist eine schlichte Scheibe: dunkler Grund, dicke
Ringe weiß, rot, weiß und ein grünes Bull (Entwurf von Julius aus Canva) in der Mitte. Schrift steht bewusst
keine drin, iOS und Android schreiben den Namen ohnehin unter das Icon. Erzeugt
wird es mit

```bash
node tools/okki-icons.mjs      # danach CACHE in sw.js hochzählen!
```

Heraus kommen `icons/icon-192.webp`, `icon-512.webp`, eine `maskable`-Fassung
(auf 80 % verkleinert, weil Android das Icon in eine eigene Form schneidet) und
`apple-touch-icon.png` (180 px, iOS liest kein WebP). Gerechnet wird im Chromium,
den Playwright ohnehin mitbringt.

**Mannschaftslogo als App-Icon:** Lädt ein Team in Einstellungen › Team ein Logo
hoch (wird auf 512 px verkleinert), wird es für die Mitglieder dieses Teams zum
App-Icon. Die App setzt dann `apple-touch-icon` und `icon` auf
`/api/teams/<id>/logo?v=<stand>` (öffentlich, 5 Minuten Cache) und das Manifest auf
`manifest.webmanifest?team=<id>`, das der Server mit dem Logo als Icon ausliefert
(der Service Worker holt Manifeste mit Query immer erst aus dem Netz). Ohne Logo
bleibt das Okki-Icon. Wirksam wird das Icon erst, wenn man die App neu zum
Home-Bildschirm hinzufügt.

**Anmeldeseite:** Formular, Logo und Name stehen in einer Spalte von höchstens
440 px in der Mitte (am Tablet und im Browser auch senkrecht mittig, am Handy
bildschirmbreit). Oben steht das Logo des Teams, das sich auf diesem Gerät zuletzt
angemeldet hat (gemerkt in `localStorage` unter `darts.loginTeam`, das Bild unter
`darts.teamLogo`), darunter sein Kurzname. Ein Team ohne eigenes Logo bekommt das
Okki-Logo über seinem Namen; ein frisches Gerät (und eines, auf dem bisher nur
WM-Tipp-Gäste angemeldet waren) zeigt Okki-Logo und „Okki Liga“.

Das alte Blink-180-Logo liegt als `icons/blink180.webp` (Kopfzeile, Live-Seite,
Webseite) und `icons/blink180-touch.png`. `tools/make-icons.mjs` rechnet es aus
`assets/blink180.jpeg` und überschreibt dabei die Okki-Icons, also danach
`tools/okki-icons.mjs` wieder laufen lassen.

### Anstrich

Die Gestaltung folgt dem Handoff „Dart App Rebranding“ vom 24.08.2026 (liegt nur
noch lokal, nicht im Repo – er enthält ein Personenfoto; die Spezifikation ist in
die Kommentare oben in `css/styles.css` übernommen): warmes
Schwarz, ein Rot, viel Weiß, dazu ein blauer Lichtschein wie das Barlicht der
Location. Alle Farben hängen an wenigen Variablen ganz oben in
`css/styles.css`.

Zwei Regeln, an denen der Look hängt:

- **Rot ist sparsam.** Es gehört dem Finish-Chip, den Siegen, den Rekorden und
  der Punkteingabe – sonst nichts. Überall verteilt schreit es nur.
- **„Ausgewählt" ist weiß**, nicht rot: Karten und Zeilen bekommen eine weiße
  Kante auf leicht aufgehellter Fläche, Navigation und Filter eine weiße
  Füllung.

Drei Schriften: **Anton** für Überschriften und die Hauptaktion, **Barlow
Condensed** für alle großen Zahlen, **Barlow** für Fließtext. Sie liegen unter
`fonts/` und werden selbst ausgeliefert – ein Google-Fonts-Link würde den
Offline-Betrieb brechen und bei jedem Start die IP jedes Mitspielers an Google
schicken. Nur die Latin-Teilmenge, zusammen 128 KB. Neu holen mit
`node tools/fetch-fonts.mjs`, danach `CACHE` in `sw.js` hochzählen.

**Seit 15.12.2026 (Julius, nach vielen Beschwerden über unkonventionelle Wege) gilt für
alle die übliche Checkout-Tabelle.** Vorlage ist die Tabelle von Guido Wessendorf
(https://www.uni-muenster.de/IT.GuidoWessendorf/checkout.html, in Anlehnung an „How the
Pros Do It“ von Ken Berman): `docs/finishwege/standard.txt` trägt für 41 bis 170 die
„Variante 1“ als Weg mit drei Darts und die Spalte „mit 2 Darts“ als Weg mit zwei Darts
(wo sie leer ist: Variante 1, soweit sie mit zwei Darts auskommt, sonst ihre ersten beiden
Darts als Stellwurf); mit einem Dart in der Hand steht der erste Dart der Variante 1. Bei
„16/8“ oder „D16/D20“ gilt das erste Feld. Reste bis 40, die Reste ohne Finish (159,
162, 163, 165, 166, 168, 169) und die Stellwürfe mit zwei und einem Dart ab 159 (auch bei
161, 164, 167, 170) sind unverändert. Nach einem Treffer gilt überall der Plan vom Anfang
der Aufnahme weiter (134: nach der T20 weiter T16 D13), erst nach einem Fehlwurf der
Tabellenweg für den neuen Rest (`finishWegImPlan`). Die Lieblingsgruppe, „Meine besten
Finishes ermitteln“, die Spielweise und die Alternativen laut Modell sind aus der
Oberfläche genommen; ihre Daten (`p.dbl`, `p.finish.gruppen/tabelle/…`) bleiben am Profil
und am Server liegen, werden aber nicht mehr gelesen. Wer einen Rest anders spielt, trägt
seinen Weg in **Finish-Tabelle anpassen** ein (je Rest für 3, 2 und 1 Dart; geprüft werden
nur Summe, Doppel am Ende und beim Stellwurf alle Darts der Hand). Die Abschnitte unten zu
Lieblingsgruppe, Engine und Dialog beschreiben den Stand davor; Engine und Tabellen je
Lieblingsdoppel liegen noch im Code, die App ruft sie nicht mehr auf.

**Finish-Wege** kommen seit Oktober 2026 aus festen Tabellen (`docs/finishwege/`,
Beschreibung in `docs/finishwege.md`): je Lieblingsdoppel und ohne Favorit steht für
jeden Rest von 2 bis 170 der beste Weg. Tabellen gibt es für neun Doppel (D16, D20,
D18, D12, D8, D10, D14, D6, D4); in der App wählbar sind als Lieblingsgruppe nur
D20, D16, D18, D12, D14 und Bull (`DOPPEL_WAHL` in `js/app.js`) – D8, D10, D6 und D4
liegen nur intern in `js/checkout.js` (`WEGE_FAVORIT`) und werden über die App nicht
erreicht. Jeder Weg steht mit
3, 2 und 1 Dart in der Hand – gerechnet mit einem Treffermodell (Streuung um den
Zielpunkt, Profil „Fortgeschritten“): wenigste Darts zuerst (ohne Bull gerechnet, ein
kürzerer Bull-Weg ist nur Kandidat), keine Bogey-Reste, das
Lieblingsdoppel gewinnt, wenn sein Weg höchstens 0,02 Aufnahmen schlechter ist (so
wird 80 → T16 D16, 92 → T20 D16, 99 → T19 10 D16), Bull nur, wo es klar besser ist
(84 → Bull D17). Nach jedem Dart wird mit dem neuen Rest nachgeschlagen. Geht kein
Finish mehr, steht aus derselben Tabelle der **Stellwurf** mit der Zahl, auf die er
stellt (99 mit zwei Darts: T19 10 auf 32; 21 mit einem Dart: 5 auf 16). Der Weg zu
Beginn der Aufnahme ist ein Plan: solange die Darts wie angesagt fallen, bleibt der
Rest des Plans stehen (128: T20 T16 D10 auch nach der T20), erst ein Fehlwurf lässt
für den neuen Rest nachschlagen.
`node tools/finishwege-bauen.mjs` prüft die Tabellen (Summe, Doppel am Ende,
Stellwurf-Ziel) und schreibt sie in `js/checkout.js`; der alte Rechenkern dort
beantwortet nur noch, ob ein Rest mit n Darts überhaupt zu finishen ist. Gewählt
wird seit der Checkout-Engine keine einzelne Doppelzahl mehr, sondern eine
**Lieblingsgruppe** (Halbierungskette D20 · 10 · 5, D16 · 8 · 4 · 2 · 1, D18 · 9,
D12 · 6 · 3, D14 · 7 oder Bull), bis zu zwei je Spieler, die erste ist die
Hauptgruppe. Ohne eigene Tabelle gilt die feste Tabelle des Doppels der
Hauptgruppe (Bull: die Standardtabelle). Ein altes Lieblingsdoppel wird beim Laden
in die Gruppe seiner Kette übersetzt (8 → D16, 10 → D20, 6 → D12).

### Checkout-Engine (eigene Tabelle je Spieler)

`js/checkout-engine.js` ist die Portierung der Referenz
`docs/finishwege/referenz/checkout_referenz.py` (maßgeblich für Regeln und
Konstanten) nach JavaScript. Sie rechnet aus einem **Treffermodell** die komplette
Finish-Tabelle für einen Spieler: jeder Wurf streut normalverteilt um seinen Zielpunkt
(81 Zielpunkte: Triple, Doppel, Single außen und innen, Zentrum) auf einem Board mit
Originalmaßen; in jedem Zustand (Rest, Darts in der Hand) wird der Zielpunkt gewählt,
der die erwartete Zahl an Aufnahmen bis zum Finish minimiert (Variante „checkout“:
maximale Chance, in dieser Aufnahme auszuchecken). Das Profil besteht aus Streuung
waagrecht und senkrecht, Faktoren für Triple, Doppel und Bull, Lieblingsgruppen
(D20 → D10 → D5, D16 → D8 → D4 → D2 → D1, D18 → D9, D12 → D6 → D3, D14 → D7, Bull)
und der Spielweise. Aus Average und Wurftests (je zehn Darts auf T20, ein Doppel,
Bull, ein Triple) kalibriert die Engine das Profil. Das Trefferbild entsteht nicht
per Monte Carlo wie in der Referenz, sondern durch Integration der Normalverteilung
(je Spalte exakt entlang y), ist also deterministisch und auf jedem Gerät gleich.
Mit dem Referenzprofil „Fortgeschritten“ (12 mm Streuung) ergeben sich die festen
Tabellen oben; wo zwei Wege näher beieinander liegen als das Rauschen der Referenz
(etwa ein Prozent der Einträge), kann die Wahl anders ausfallen.

Gerechnet wird einmal auf Wunsch im Profil, im Web Worker (`js/checkout-worker.js`,
im Einzeldatei-Bündel als Blob-Worker aus dem eingebetteten Quelltext; rund eine
Sekunde). Das Ergebnis ist eine Tabelle im Format der festen Tabellen, die beim
Spieler gespeichert wird; `Checkout.suggest`/`stellwurf` nehmen statt der
Doppelzahl ein Objekt `{ dbl, tabelle }` und greifen zuerst auf die eigene Zeile zu,
Lücken füllen die festen Tabellen. Wer keine eigene Tabelle rechnet, spielt mit der
Standardtabelle seiner Hauptgruppe. `npm run test:engine` prüft die Engine
gegen `checkout_fixtures.json` (Tabellen aller Referenzprofile, Checkout-Variante,
Average-Tabelle, Kalibrierung, Wegbewertung, Alternativen).

**Im Profil** (Kachel „Finish-Weg · Lieblingsgruppe“, Phase 2): die Kette der
Gruppe(n) antippen öffnet die Gruppenwahl (bis zwei, die erste ist die Hauptgruppe;
eine andere Wahl verwirft eine schon gerechnete Tabelle, Average und Tests bleiben).
**„Meine besten Finishes ermitteln“** führt in vier Schritten durch den Dialog:
Lieblingsgruppen, Average (vorbelegt aus den gespielten Spielen, änderbar, 30 bis
120), vier freiwillige **Wurftests** mit je zehn Darts (T20 mit den Zählern T20 /
20 oder D20 / Feld 1 / Feld 5 / Sonst; das Doppel der Hauptgruppe mit Treffer /
innen / draußen / beide Nachbarfelder / Sonst; Bull mit Bull / 25 / Sonst; T16 mit
Treffer / einfach oder Doppel / Nachbarn / Sonst, jeweils mit Plus und Minus bis
genau zehn, „Überspringen“ lässt den Test weg) und die **Spielweise**: *Aufnahmen*
(wenigste Aufnahmen bis zum Finish), *Checkout* (höchste Chance, in dieser Aufnahme
zu finishen) oder *Automatisch* (Checkout, sobald ein Gegner im nächsten Besuch
finishen kann oder es das entscheidende Leg ist, im Kaiwen in der letzten Aufnahme
eines Versuchs, im Finisher immer). Dann rechnet die Engine beide Varianten und zeigt
**„Das ändert sich für dich“**: je Rest der Weg mit drei Darts bisher gegen neu (die
ersten zwölf, dazu die Zahl der weiteren). Erst „Übernehmen“ speichert alles am
Spieler (`p.finish = { gruppen, avg, tests, spielweise, profil, tabelle,
tabelleCheckout, stand }`, `p.dbl` bleibt das Doppel der Hauptgruppe); mit Konto geht
es per `PATCH /api/me` (`finish`, Spalte `users.finish` als JSON, Migration
`015_finish_profil.sql`, der Server prüft nur Form und Größe, höchstens 64 KB) zum
Server und kommt mit dem Kader auf jedes Gerät. Die Kachel nennt danach Datum,
Average und Spielweise der eigenen Tabelle.

**Finish-Tabelle anpassen** (Phase 3, Tafel „Meine Finish-Tabelle“ im Profil):
alle Reste von 170 bis 2 mit dem Weg für drei Darts (Lieblingsdoppel hell, Stellwürfe
mit „auf N“), Filter **Alle · Angepasst**. Ein Tipp auf den Rest öffnet den Editor:
Darts in der Hand (3, 2, 1), die Felder des Wegs, Tastenfeld mit Single/Double/Triple,
25 und Bull. Jede Eingabe wird hart geprüft (Summe, Doppel oder Bull am Ende, nicht
mehr Darts als in der Hand) und vom Modell mit dem besten Weg verglichen: Aufnahmen
mehr oder weniger, Checkout-Chance beider Wege, Warnung „Deutlich schlechter“ (mehr
als 0,05 Aufnahmen oder 3 Prozentpunkte Checkout schlechter) oder „kein Finish,
obwohl eins möglich ist“; übernehmen darf man trotzdem. Darunter die **Alternativen
laut Modell** (die besten Wege mit Aufnahmen und Chance, antippen übernimmt sie).
„Übernehmen“ legt den eigenen Eintrag nur für diese Dartzahl an
(`p.finish.eigene[rest] = '3 Darts|2 Darts|1 Dart'`, leere Teile heißen „wie
gerechnet“), „Eigenen Eintrag löschen“ nimmt ihn wieder weg. Eigene Einträge liegen
über der gerechneten wie der festen Tabelle und über beiden Spielweise-Varianten und
bleiben beim Neu-Ermitteln und beim Gruppenwechsel stehen (Schloss; der Dialog sagt,
wie viele). Die Fragen an das Modell beantwortet ein dauerhafter Worker
(`Checkout.fragen`, Lösung je Profil im Speicher: die erste Frage dauert eine Sekunde,
jede weitere ist sofort da; Spieler ohne eigene Tabelle bekommen das Referenzprofil
ihres Lieblingsdoppels). Im Spiel gilt der eigene Weg als Plan wie jeder andere:
solange die Darts fallen wie angesagt, bleibt er stehen.

**Dartvergleich** (Knopf in der Finish-Kachel, Tafel „Dartvergleich“, Julius 15.11.2026):
zwei Pfeil-Sets gegeneinander, zum Beispiel alte gegen neue Darts. Beide werfen dasselbe
**Zielprogramm** (DRT-051, statt 501): standardmäßig 10 Aufnahmen – 3 auf T20, 2 auf T19,
3 auf D20, 2 auf D16 – oder die lange Fassung mit 20 (5/5/5/5), je Aufnahme drei Darts. Das
**Ziel lässt sich beim Werfen umstellen** (DRT-052, Chips T20 … Bull unter dem Ziel): vor dem
ersten Dart gilt es ab der laufenden, sonst ab der nächsten Aufnahme bis zum Ende des ersten
Durchgangs; der zweite Durchgang wirft dasselbe Programm (`programm[]` in der Runde, Chips
dann aus). Erst wirft Set 1 das ganze Programm, dann Set 2; die Reihenfolge wechselt von
Runde zu Runde. Gespielt wird im **Vollbild**: oben das Set, „Aufnahme 7 von 10 · Durchgang
1 von 2“ und die zwei Knöpfe **Verwerfen** (mit Rückfrage) und **Pause** (Runde bleibt in
`S.vgl`), darunter die Scheibe so groß, wie das Bild erlaubt (hochkant volle Breite, quer
volle Höhe), daneben bzw. darunter „Aufnahme 3 / 10“, das Ziel mit Namen („T20 · Triple 20 ·
noch 2 Aufnahmen“), die Ziel-Chips, die drei Darts der Aufnahme, „Bisher 12 von 21 im Ziel ·
letzte Aufnahme …“, **Dart zurück**, **Daneben** und **Ganze Scheibe**. Kein Rest – das
Programm zählt Aufnahmen. **Mit Autodarts** (seit 29.11.) landet jeder Dart von selbst an
seiner echten Stelle (Position aus der Brücke ab 1.1.0, Achsen und Einheit wie in der
Autodarts-Statistik abgeglichen; ohne Position oder wenn sie nicht zum gemeldeten Feld
passt, in der Mitte des Felds); Ziehen vor dem dritten Dart füllt mit „Daneben“ auf, ein
zurückgenommener Dart verschwindet auch hier. Tippen geht weiterhin. Ohne Autodarts wirft man drei Darts und tippt sie danach nacheinander an: die
Scheibe in echten Millimetern (Bull 6,35/15,9, Triple 99–107, Doppel 162–170) ist als Fenster
von 190 mm aufs Zielsegment gezoomt – vom Doppel bis zum Bull, damit beide immer mit im Bild
sind – und bleibt dort stehen, bis der Block vorbei ist; beim Wechsel sagt ein Banner „Jetzt
5 Aufnahmen auf T19“. Gebucht wird beim **Aufsetzen des Fingers** (`pointerdown`, nicht
`click` – ein Tipp kam am iPad sonst oft nicht an, wie bei den Spieltasten). Die **ganze
Scheibe** reicht bis knapp hinter die Zahlen (±204 mm statt ±226) und hat eine **Lupe**: Finger
aufsetzen öffnet ein rundes 44-mm-Fenster mit Fadenkreuz über dem Finger, ziehen bewegt es,
loslassen setzt den Dart. Eine fertige Runde wird wie ein Spiel archiviert (`kind:
'vergleich'`, ein Spieler, kein Sieger, `prog: 'kurz' | 'lang'`, `programm[]`,
`legs[].darts[]` mit `x, y, n, m, z` = Stelle, Feld, Ziel) und zum Server geladen (der prüft
`prog`, `programm` und jeden Dart). Die Auswertung stellt Set 1 (rot) gegen Set 2 (blau), für
die letzte Runde oder alle Runden der Serie: Im Ziel, Ø Punkte je Aufnahme auf Triple-Ziele,
eine Quote je vorgekommenem Ziel (T20, D16, Bull …), richtiges Segment, Streuung (Radius um
den eigenen Schwerpunkt) und Ø Abstand zum Ziel in mm, Tendenz (links/rechts, hoch/tief ab
2 mm), das Trefferbild (jeder Dart um sein Ziel gedreht, Ring = Schwerpunkt), „Wohin die
Fehlwürfe gehen“ und die Liste der Runden (Treffer je Set, Stern für das bessere); darüber ein
Fazit in Worten (wer öfter trifft, Punkte je Aufnahme, Doppel, Streuung). Runden der ersten
Fassung (501/301-Legs mit Finish-Weg, Feld `start`) bleiben lesbar und bringen ihre eigenen
Zeilen (Average, Darts je Leg) mit; Zeilen ohne Zahl auf beiden Seiten fallen weg. Die
Set-Namen sind frei („Alte 22 g“), „Neuen Vergleich beginnen“ startet eine neue Serie, die
alten Runden bleiben im Archiv.

## Tests

```bash
npm install   # einmalig, lädt Playwright
npm test
```

Der Test startet einen echten Chromium, spielt ein komplettes Turnier sowie je eine
Partie Cricket und Round the World durch und prüft Spielplan, Anwurfwechsel, Bust- und
Double-Out-Regeln, Finish-Vorschläge, Undo, Checkout-Abfrage, Tabelle, Cricket-Marken
und -Punkte, die Sprungregeln von Round the World, Karrierewerte, Ranglisten,
Profilverwaltung, Archivierung und Persistenz nach Reload.

`TARGET=dart-turnier.html npm test` prüft dieselben Abläufe im Einzeldatei-Bündel.

Dazu kommen die Suiten ohne Browser und die der Kontoschicht:

```bash
npm run test:engine        # Checkout-Engine gegen die Referenzdaten (Node, ohne Browser)
npm run test:liga          # Liga-Daten: Tabelle, Einzelrangliste, Highlights aus js/liga-sdm.js + LIGA_HAND
npm run test:mail          # MIME-Aufbau, SMTP-Dialog gegen einen Mini-Server, Erinnerungs-Mails
npm run test:mitteilungen  # Web-Push-Verschlüsselung, VAPID, Themen-Einstellungen, Jobs
npm run test:api           # Server allein: Registrierung, Rechte, Rate-Limit, Grabsteine
npm run test:teams         # Migration 025 an einem alten Stand (mit Sicherung) und zwei Teams sauber getrennt
npm run test:konto         # zwei Browser, zwei Accounts, ein gemeinsames Spiel (fester Port 3198, `TEST_PORT` setzbar)
node tests/ligatag.mjs     # Game Day: zwei iPads bereiten vor, GAME ON mit Bestaetigung
node tests/ligaspiel-abschluss.mjs  # ganzer Ligaabend an zwei iPads: GAME DAY, 16 Einzel, Spielbericht, Ticker, Statistik
npm run test:alle          # alles nacheinander – auch Build und Einzeldatei, siehe unten
```

`npm run test:alle` ist `node tests/alle.mjs`: Engine, Liga, Mail, Mitteilungen,
Browser gegen `index.html`, dann `node build-single.mjs` und dieselben Browser-Tests
gegen `dart-turnier.html`, zuletzt API und Konto – Abbruch beim ersten Fehler. Genau
das lässt auch `deploy/deploy.sh` vor jedem Deploy laufen (bewusst mit `node …`
statt `npm run …`, damit es im WSL-Shim ohne npm funktioniert). **Schnellspur
(20.12.2026):** Hat sich seit dem letzten Deploy (Git-Marke `deployt`, setzt
`deploy/deploy.sh` nach jedem Erfolg) nur der WM-Bereich (`js/wm*.js`, `css/wm.css`,
`server/lib/wm*.mjs`, WM-Migrationen, `tests/wm.mjs`) oder nur Text geändert, laufen
nur Syntaxprüfung, Bündel und die WM-Suite (unter einer Minute). Jede andere
Änderung, eine fehlende Marke oder `DARTS_TESTS=alle` bedeutet die volle Runde. Die Browser-Suiten
nehmen den Playwright-Chromium; `PW_CHROMIUM=/pfad/zu/chrome` schaltet in
`tests/konto.mjs` auf einen anderen Browser um. Die Playwright-Version ist über
`package-lock.json` fixiert (`npm ci` statt `npm install`, wenn es genau die sein
soll).

`test:konto` startet den echten Server gegen eine Wegwerf-Datenbank, registriert zwei
Konten über die echten Formulare, spielt eine Partie Cricket durch und prüft, dass sie
auf dem zweiten Gerät in der Karriere landet – inklusive Zwischenstopp mit
abgeschaltetem Netz.

`npm test` läuft dabei bewusst **ohne** Server: dass die App dann sauber als lokale
App weiterläuft (kein Konto-Knopf, keine Fehlermeldung), wird dort mitgeprüft.

## Testdaten

Zum Ausprobieren des Layouts mit realistischem Inhalt – sechs Testspieler mit Bild
und einer gespielten Historie:

```bash
node server/scripts/demo.mjs        # sechs Konten anlegen (@demo.blink180)
node tools/demo.mjs                 # Bilder setzen und 20 Spiele durchspielen
node server/scripts/demo.mjs --weg  # alles wieder entfernen
```

Die Spiele werden **nicht als Datenstruktur erfunden**, sondern von der App selbst
gespielt: das Skript ruft dieselben Funktionen auf, die auch ein Fingertipp auslöst.
Nur so sind Averages, Doppelquote und Rekorde hinterher echte Zahlen.

Auf dem Server läuft das Anlegen über den Container:

```bash
docker compose -f compose.yml exec darts node server/scripts/demo.mjs
DEMO_URL=https://darts.wirtschaftln.de node tools/demo.mjs
```

Die Konten laufen alle auf `@demo.blink180` – daran erkennt `--weg` sie wieder,
und niemand verwechselt sie mit einem echten Kollegen.

Für Betrieb und Aufräumarbeiten am echten Server liegen in `server/scripts/`
Verwaltungs-Skripte (im Container per `docker compose exec darts node …` aufrufen;
jedes erklärt sich im Kopfkommentar, löschende Skripte zeigen ohne `--wirklich`
bzw. `--ja` nur, was passieren würde):

| Skript | Zweck |
|---|---|
| `aktivitaet.mjs [stunden]` | Wer spielt gerade oder zuletzt: offene Live-Spiele, offene geteilte Turniere, letzte Spiele, frische Anmeldungen (Vorgabe 24 h). |
| `backup.mjs` | Konsistente Kopie der Datenbank per `VACUUM INTO`, behält 14 Stände; läuft im Container, aufgerufen von `deploy/backup.sh`. |
| `beispiele.mjs <e-mail>` | Schickt alle Mitteilungs-Themen einmal als Beispiel an ein Konto (Mail und Push), um das Design anzusehen. |
| `demo.mjs [--weg]` | Legt sechs Testspieler auf `@demo.blink180` an bzw. entfernt sie samt Spielen wieder. |
| `einzel-umschreiben.mjs <spiel-id> <einzel-id> <alt> <neu> [--ja]` | Schreibt ein gespieltes Einzel nachträglich einem anderen Spieler zu (vergessener Wechsel am Spieltag). |
| `invite-hash.mjs [code]` | Würfelt einen Einladungscode oder hasht den eigenen für `DARTS_INVITE_HASH` (`npm run invite`). |
| `kassenwart.mjs [--aus] <e-mail>` | Macht ein Konto zum Kassenwart (bucht und löscht im Kassenbuch) oder nimmt die Rolle wieder. |
| `admin.mjs [--aus] <e-mail>` | Macht ein Konto zum Admin (holt wie die TCs die Liga-Daten auf Knopfdruck) oder nimmt die Rolle wieder. |
| `konto-anlegen.mjs <e-mail> <anzeigename> <passwort> [team]` | Legt ein Konto direkt an, ohne Einladungscode durch die App; ohne Team bei Blink 180. |
| `team-anlegen.mjs <kennung> "<Name>" ["<Name bei der Ligaleitung>"]` / `--liste` | Legt ein weiteres Team an (Pilot, Mehrere Teams) bzw. listet alle Teams mit ihrer Zahl an Konten. |
| `konto-loeschen.mjs <e-mail>` | Löscht ein Konto restlos; verweigert, solange aktive Spiele daran hängen. |
| `konto-weg.mjs --mail <e-mail> [--wirklich]` | Löscht ein Konto wie der Knopf in der App (`server/lib/konto-loeschen.mjs`): Stammdaten, Sitzungen, Zusagen und Benachrichtigungen weg, Spiele ohne andere Konten mit Grabstein, gemeinsame Spiele bleiben als „Ehemaliges Mitglied“; ohne Verweise verschwindet die Kontozeile ganz. |
| `neustart.mjs --behalte <e-mail> [--wirklich]` | Sauberer Start vor dem ersten echten Abend: alle Spiele bekommen Grabsteine, alle Konten außer dem genannten verschwinden. |
| `reset-password.mjs <e-mail> <neues-passwort>` | Setzt ein Passwort neu und meldet alle Geräte des Kontos ab (Notnagel, normal läuft „Passwort vergessen“ über den Mail-Link). |
| `spiel-zurueckziehen.mjs <spiel-id> [...]` | Soft-Delete wie `DELETE /api/games/:id`; die Geräte räumen das Spiel beim nächsten Abgleich selbst aus. |
| `testkonto.mjs [--aus] <e-mail>`, `testkonto.mjs --sieht <e-mail>` | Markiert ein Konto als Testkonto (zählt in keine Statistik) bzw. legt fest, wer Testkonten sieht. |
| `vapid.mjs` | Erzeugt das VAPID-Schlüsselpaar für Web Push (`DARTS_VAPID_PUBLIC`/`_PRIVATE`). |
