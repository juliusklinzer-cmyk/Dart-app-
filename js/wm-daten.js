/*
 * Darts-WM 2026/27 (PDC, Alexandra Palace) - die festen Daten fuer den
 * Reiter "WM" (js/wm.js) und den Server (server/lib/wm.mjs).
 *
 * Quellen (Stand 13.12.2026): Auslosung und Spielplan Runde 1 von
 * sportinglife.com, Ergebnisse und Averages von dartsnews.com, Satzverlaeufe
 * von dartsworld.com. Zeiten in Europe/Berlin (UK + 1 h).
 *
 * r1 steht in der Reihenfolge der Auslosung: Spiel 1+2 ergeben das erste
 * Spiel der Runde 2, 3+4 das zweite usw.; q ist das Turnierviertel (aus jedem
 * Viertel kommt genau ein Halbfinalist). Ab Runde 2 baut der Server die
 * Paarungen selbst aus dem Turnierbaum; Termine und alle neuen Ergebnisse
 * kommen aus der Datenbank (von Hand gepflegt oder spaeter aus einer
 * Datenquelle, siehe server/lib/wm.mjs).
 *
 * Fenster: der Reiter ist vom 1.12. bis 14 Tage nach dem Finale im Menue,
 * danach nur noch als Rueckblick in der Statistik (Julius 13.12.).
 */
(function (w) {
  'use strict';
  w.WM_DATEN = {
    id: 'pdc-wm-2027',
    titel: 'Darts-WM 2026/27',
    ort: 'Alexandra Palace, London',
    von: '2026-12-11',
    bis: '2027-01-03',
    menueAb: '2026-12-01',
    menueBis: '2027-01-17',
    /* Tippspiel: zaehlt ab der ersten Session am 14.12.; Bonus-Tipps und
       Beitritt bis zum Beginn von Runde 2. */
    tippStart: '2026-12-14T20:15:00+01:00',
    /* Julius 13.12.: Bonus nur bis Abschluss Runde 1 = Anwurf Runde 2 (pdc.tv: 20.12., 12:30 UTC). */
    bonusSchluss: '2026-12-20T13:30:00+01:00',
    einsatz: 5,
    /* Beginn der Sessions in MEZ (erstes Spiel laut pdc.tv, 13.12.); die Spiele
       folgen stuendlich. Ausnahmen je Tag in sessionZeiten. Am 14.12. nur abends. */
    sessions: { N: '13:45', A: '20:15' },
    sessionZeiten: { '2026-12-20': { N: '13:30' }, '2027-01-02': { A: '20:45' }, '2027-01-03': { A: '21:00' } },
    /* Gewinnsaetze je Runde */
    runden: {
      R1: { name: 'Runde 1', saetze: 3 },
      R2: { name: 'Runde 2', saetze: 3 },
      R3: { name: 'Runde 3', saetze: 4 },
      R4: { name: 'Achtelfinale', saetze: 4 },
      VF: { name: 'Viertelfinale', saetze: 5 },
      HF: { name: 'Halbfinale', saetze: 6 },
      F: { name: 'Finale', saetze: 7 }
    },
    /* Punkte (Julius 13.12.: exakter Tipp 3, richtiger Sieger 2) */
    punkte: { exakt: 3, sieger: 2, halbfinalist: 3, weltmeister: 6 }, /* Bonus gesenkt, Julius 13.12.: max. 18 statt 30 */
    /* Turnierquoten vor Beginn (Paddy Power laut sportinglife.com) */
    favoriten: [
      { name: 'Luke Littler', quote: 2.25 },
      { name: 'Luke Humphries', quote: 7.0 },
      { name: 'Gerwyn Price', quote: 9.0 }
    ],
    /* Termine ab Runde 2 (Sky Sports/PDC, Stand 19.12. abends; darts1.de, Stand 20.12.): Tag, Session,
       Platz in der Session. Ohne Eintrag hat ein Spiel keinen Termin und ist
       nicht tippbar. Ein Termin in der Datenbank (von Hand verlegt) geht vor. */
    termine: {
      'r2-03': { tag: '2026-12-20', s: 'N', nr: 1 }, 'r2-14': { tag: '2026-12-20', s: 'N', nr: 2 },
      'r2-06': { tag: '2026-12-20', s: 'N', nr: 3 }, 'r2-02': { tag: '2026-12-20', s: 'N', nr: 4 },
      'r2-04': { tag: '2026-12-20', s: 'A', nr: 1 }, 'r2-05': { tag: '2026-12-20', s: 'A', nr: 2 },
      'r2-01': { tag: '2026-12-20', s: 'A', nr: 3 }, 'r2-12': { tag: '2026-12-20', s: 'A', nr: 4 },
      'r2-10': { tag: '2026-12-21', s: 'N', nr: 1 }, 'r2-16': { tag: '2026-12-21', s: 'N', nr: 2 },
      'r2-11': { tag: '2026-12-21', s: 'N', nr: 3 }, 'r2-08': { tag: '2026-12-21', s: 'N', nr: 4 },
      'r2-15': { tag: '2026-12-21', s: 'A', nr: 1 }, 'r2-13': { tag: '2026-12-21', s: 'A', nr: 2 },
      'r2-09': { tag: '2026-12-21', s: 'A', nr: 3 }, 'r2-07': { tag: '2026-12-21', s: 'A', nr: 4 },
      /* 22./23.12. und alles ab Runde 3: darts1.de (Startzeiten, Stand 20.12.). Ab Runde 3
         in der Reihenfolge des Turnierbaums; die Reihenfolge ab dem 23.12. kann sich noch aendern. */
      'r2-18': { tag: '2026-12-22', s: 'N', nr: 1 }, 'r2-22': { tag: '2026-12-22', s: 'N', nr: 2 }, 'r2-19': { tag: '2026-12-22', s: 'N', nr: 3 }, 'r2-23': { tag: '2026-12-22', s: 'N', nr: 4 },
      'r2-24': { tag: '2026-12-22', s: 'A', nr: 1 }, 'r2-20': { tag: '2026-12-22', s: 'A', nr: 2 }, 'r2-17': { tag: '2026-12-22', s: 'A', nr: 3 }, 'r2-21': { tag: '2026-12-22', s: 'A', nr: 4 },
      /* 23.12. nach dem echten Ablauf (Bzzoiro-Spielplan vom 23.12.): Springer, Joyce, Smith, Woodhouse; abends Nijman, Searle, van Gerwen, Heta. */
      'r2-26': { tag: '2026-12-23', s: 'N', nr: 1 }, 'r2-30': { tag: '2026-12-23', s: 'N', nr: 2 }, 'r2-25': { tag: '2026-12-23', s: 'N', nr: 3 }, 'r2-28': { tag: '2026-12-23', s: 'N', nr: 4 },
      'r2-31': { tag: '2026-12-23', s: 'A', nr: 1 }, 'r2-27': { tag: '2026-12-23', s: 'A', nr: 2 }, 'r2-29': { tag: '2026-12-23', s: 'A', nr: 3 }, 'r2-32': { tag: '2026-12-23', s: 'A', nr: 4 },
      /* Runde 3 und Achtelfinale nach dem echten Spielplan (PDC Europe, Stand 28.12. abends), nicht
         mehr geschaetzt. zeit = angesetzter Beginn in deutscher Zeit; spaetere Partien einer Session
         beginnen, sobald das Spiel davor zu Ende ist (dafuer die Sperre nach Reihenfolge). */
      'r3-06': { tag: '2026-12-27', s: 'N', nr: 1 }, 'r3-02': { tag: '2026-12-27', s: 'N', nr: 2 }, 'r3-04': { tag: '2026-12-27', s: 'N', nr: 3 },
      'r3-08': { tag: '2026-12-27', s: 'A', nr: 1 }, 'r3-03': { tag: '2026-12-27', s: 'A', nr: 2 }, 'r3-01': { tag: '2026-12-27', s: 'A', nr: 3 },
      'r3-13': { tag: '2026-12-28', s: 'N', nr: 1 }, 'r3-07': { tag: '2026-12-28', s: 'N', nr: 2 }, 'r3-10': { tag: '2026-12-28', s: 'N', nr: 3 },
      'r3-11': { tag: '2026-12-28', s: 'A', nr: 1 }, 'r3-05': { tag: '2026-12-28', s: 'A', nr: 2 }, 'r3-09': { tag: '2026-12-28', s: 'A', nr: 3 },
      'r3-14': { tag: '2026-12-29', s: 'N', nr: 1, zeit: '13:45' }, 'r3-16': { tag: '2026-12-29', s: 'N', nr: 2, zeit: '15:15' }, 'r3-12': { tag: '2026-12-29', s: 'N', nr: 3, zeit: '16:45' },
      'r3-15': { tag: '2026-12-29', s: 'A', nr: 1, zeit: '20:15' }, 'r4-02': { tag: '2026-12-29', s: 'A', nr: 2, zeit: '21:45' }, 'r4-01': { tag: '2026-12-29', s: 'A', nr: 3, zeit: '23:15' },
      'r4-03': { tag: '2026-12-30', s: 'N', nr: 1, zeit: '13:45' }, 'r4-04': { tag: '2026-12-30', s: 'N', nr: 2, zeit: '15:15' }, 'r4-05': { tag: '2026-12-30', s: 'N', nr: 3, zeit: '16:45' },
      'r4-06': { tag: '2026-12-30', s: 'A', nr: 1, zeit: '20:15' }, 'r4-07': { tag: '2026-12-30', s: 'A', nr: 2, zeit: '21:45' }, 'r4-08': { tag: '2026-12-30', s: 'A', nr: 3, zeit: '23:15' },
      'vf-01': { tag: '2027-01-01', s: 'N', nr: 1 }, 'vf-02': { tag: '2027-01-01', s: 'N', nr: 2 },
      'vf-03': { tag: '2027-01-01', s: 'A', nr: 1 }, 'vf-04': { tag: '2027-01-01', s: 'A', nr: 2 },
      /* Halbfinale und Finale */
      'hf-01': { tag: '2027-01-02', s: 'A', nr: 1 }, 'hf-02': { tag: '2027-01-02', s: 'A', nr: 2 },
      'f-01': { tag: '2027-01-03', s: 'A', nr: 1 }
    },
    tage: [
    {"tag": "2026-12-11", "runde": "R1"},
    {"tag": "2026-12-12", "runde": "R1"},
    {"tag": "2026-12-13", "runde": "R1"},
    {"tag": "2026-12-14", "runde": "R1"},
    {"tag": "2026-12-15", "runde": "R1"},
    {"tag": "2026-12-16", "runde": "R1"},
    {"tag": "2026-12-17", "runde": "R1"},
    {"tag": "2026-12-18", "runde": "R1"},
    {"tag": "2026-12-19", "runde": "R1"},
    {"tag": "2026-12-20", "runde": "R2"},
    {"tag": "2026-12-21", "runde": "R2"},
    {"tag": "2026-12-22", "runde": "R2"},
    {"tag": "2026-12-23", "runde": "R2"},
    {"tag": "2026-12-27", "runde": "R3"},
    {"tag": "2026-12-28", "runde": "R3"},
    {"tag": "2026-12-29", "runde": "R3"},
    {"tag": "2026-12-30", "runde": "R4"},
    {"tag": "2027-01-01", "runde": "VF"},
    {"tag": "2027-01-02", "runde": "HF"},
    {"tag": "2027-01-03", "runde": "F"}
    ],
    r1: [
    {"id": "r1-01", "q": 1, "a": "Luke Littler", "b": "Christian Kist", "sa": 1, "tag": "2026-12-11", "s": "A", "nr": 3, "erg": {"a": 3, "b": 0, "avgA": 102.1, "avgB": 91.75}},
    {"id": "r1-02", "q": 1, "a": "Maik Kuivenhoven", "b": "Adam Sevada", "tag": "2026-12-12", "s": "A", "nr": 1, "erg": {"a": 2, "b": 3, "avgA": 83.49, "avgB": 87.04}},
    {"id": "r1-03", "q": 1, "a": "Joe Cullen", "b": "Tommy Morris", "sa": 32, "tag": "2026-12-11", "s": "A", "nr": 1, "erg": {"a": 3, "b": 1, "avgA": 96.96, "avgB": 91.54}},
    {"id": "r1-04", "q": 1, "a": "Scott Williams", "b": "Jeffrey de Zwaan", "tag": "2026-12-12", "s": "N", "nr": 1, "erg": {"a": 3, "b": 0, "avgA": 93.59, "avgB": 85.27}},
    {"id": "r1-05", "q": 1, "a": "Chris Dobey", "b": "Cor Dekker", "sa": 16, "tag": "2026-12-13", "s": "N", "nr": 4, "erg": {"a": 2, "b": 3, "avgA": 94.39, "avgB": 89.91, "saetze": [[3, 0], [2, 3], [3, 1], [0, 3], [2, 4]]}},
    {"id": "r1-06", "q": 1, "a": "Ian White", "b": "Kam Weng Cheng", "tag": "2026-12-13", "s": "N", "nr": 1, "erg": {"a": 3, "b": 0, "avgA": 96.39, "avgB": 85.97, "saetze": [[3, 0], [3, 1], [3, 2]]}},
    {"id": "r1-07", "q": 1, "a": "Kevin Doets", "b": "Dawid Herberg", "sa": 17, "tag": "2026-12-16", "s": "N", "nr": 3},
    {"id": "r1-08", "q": 1, "a": "Connor Scutt", "b": "Carl Wilson", "tag": "2026-12-13", "s": "N", "nr": 2, "erg": {"a": 3, "b": 1, "avgA": 100.31, "avgB": 80.76, "saetze": [[0, 3], [3, 0], [3, 0], [3, 1]]}},
    {"id": "r1-09", "q": 1, "a": "James Wade", "b": "Beau Greaves", "sa": 8, "tag": "2026-12-12", "s": "A", "nr": 3, "erg": {"a": 0, "b": 3, "avgA": 83.34, "avgB": 94.81}},
    {"id": "r1-10", "q": 1, "a": "Gabriel Clemens", "b": "Mal Cuming", "tag": "2026-12-12", "s": "A", "nr": 4, "erg": {"a": 3, "b": 2, "avgA": 89.86, "avgB": 92.18}},
    {"id": "r1-11", "q": 1, "a": "Cameron Menzies", "b": "Jack Drayton", "sa": 25, "tag": "2026-12-12", "s": "N", "nr": 2, "erg": {"a": 0, "b": 3, "avgA": 88.57, "avgB": 89.84}},
    {"id": "r1-12", "q": 1, "a": "Jeffrey de Graaf", "b": "David Fidler", "tag": "2026-12-11", "s": "A", "nr": 4, "erg": {"a": 3, "b": 0, "avgA": 94.98, "avgB": 86.31}},
    {"id": "r1-13", "q": 1, "a": "Nathan Aspinall", "b": "Jimmy van Schie", "sa": 9, "tag": "2026-12-19", "s": "A", "nr": 3},
    {"id": "r1-14", "q": 1, "a": "Callan Rydz", "b": "Kaya Baysal", "tag": "2026-12-12", "s": "N", "nr": 3, "erg": {"a": 3, "b": 0, "avgA": 93.24, "avgB": 92.91}},
    {"id": "r1-15", "q": 1, "a": "Rob Cross", "b": "Derek Coulson", "sa": 24, "tag": "2026-12-14", "s": "A", "nr": 2},
    {"id": "r1-16", "q": 1, "a": "Ricardo Pietreczko", "b": "Daniel Klose", "tag": "2026-12-19", "s": "A", "nr": 2},
    {"id": "r1-17", "q": 2, "a": "Luke Humphries", "b": "Owen Bates", "sa": 4, "tag": "2026-12-16", "s": "A", "nr": 3},
    {"id": "r1-18", "q": 2, "a": "Bradley Brooks", "b": "Paul Krohne", "tag": "2026-12-17", "s": "A", "nr": 1},
    {"id": "r1-19", "q": 2, "a": "William O'Connor", "b": "Lihao Wen", "sa": 29, "tag": "2026-12-18", "s": "A", "nr": 4},
    {"id": "r1-20", "q": 2, "a": "Ritchie Edhouse", "b": "Darius Labanauskas", "tag": "2026-12-17", "s": "N", "nr": 2},
    {"id": "r1-21", "q": 2, "a": "Josh Rock", "b": "Adam Gawlas", "sa": 13, "tag": "2026-12-16", "s": "N", "nr": 4},
    {"id": "r1-22", "q": 2, "a": "James Hurrell", "b": "Charlie Manby", "tag": "2026-12-15", "s": "A", "nr": 2},
    {"id": "r1-23", "q": 2, "a": "Jermaine Wattimena", "b": "Jesus Salate", "sa": 20, "tag": "2026-12-17", "s": "A", "nr": 2},
    {"id": "r1-24", "q": 2, "a": "Ricky Evans", "b": "Darryl Pilgrim", "tag": "2026-12-17", "s": "A", "nr": 4},
    {"id": "r1-25", "q": 2, "a": "Jonny Clayton", "b": "Joe Hunt", "sa": 5, "tag": "2026-12-15", "s": "A", "nr": 3},
    {"id": "r1-26", "q": 2, "a": "Cristo Reyes", "b": "Archie Self", "tag": "2026-12-15", "s": "A", "nr": 1},
    {"id": "r1-27", "q": 2, "a": "Andrew Gilding", "b": "Lok Yin Lee", "sa": 28, "tag": "2026-12-13", "s": "N", "nr": 3, "erg": {"a": 3, "b": 0, "avgA": 96.58, "avgB": 84.91, "saetze": [[3, 1], [3, 2], [3, 1]]}},
    {"id": "r1-28", "q": 2, "a": "Kim Huybrechts", "b": "Haruki Muramatsu", "tag": "2026-12-14", "s": "A", "nr": 1},
    {"id": "r1-29", "q": 2, "a": "Martin Schindler", "b": "Mario Vandenbogaerde", "sa": 12, "tag": "2026-12-18", "s": "N", "nr": 4},
    {"id": "r1-30", "q": 2, "a": "Karel Sedlacek", "b": "David Munyua", "tag": "2026-12-16", "s": "A", "nr": 1},
    {"id": "r1-31", "q": 2, "a": "Krzysztof Ratajski", "b": "Jim Long", "sa": 21, "tag": "2026-12-19", "s": "N", "nr": 3},
    {"id": "r1-32", "q": 2, "a": "Sebastian Bialecki", "b": "Christian Perez", "tag": "2026-12-16", "s": "N", "nr": 1},
    {"id": "r1-33", "q": 3, "a": "Gian van Veen", "b": "Fred Krueger", "sa": 2, "tag": "2026-12-13", "s": "A", "nr": 3},
    {"id": "r1-34", "q": 3, "a": "Peter Wright", "b": "Henry Coates", "tag": "2026-12-18", "s": "N", "nr": 3},
    {"id": "r1-35", "q": 3, "a": "Daryl Gurney", "b": "Andras Borbely", "sa": 31, "tag": "2026-12-15", "s": "N", "nr": 2},
    {"id": "r1-36", "q": 3, "a": "Mensur Suljovic", "b": "Stef Kosters", "tag": "2026-12-17", "s": "N", "nr": 1},
    {"id": "r1-37", "q": 3, "a": "Danny Noppert", "b": "Brayden Hall", "sa": 15, "tag": "2026-12-19", "s": "N", "nr": 4},
    {"id": "r1-38", "q": 3, "a": "Justin Hood", "b": "Daniel Larsson", "tag": "2026-12-15", "s": "N", "nr": 1},
    {"id": "r1-39", "q": 3, "a": "Gary Anderson", "b": "Jurjen van der Velde", "sa": 18, "tag": "2026-12-13", "s": "A", "nr": 4},
    {"id": "r1-40", "q": 3, "a": "Michael Smith", "b": "Brody Klinge", "tag": "2026-12-14", "s": "A", "nr": 4},
    {"id": "r1-41", "q": 3, "a": "Ross Smith", "b": "Rusty-Jake Rodriguez", "sa": 7, "tag": "2026-12-14", "s": "A", "nr": 3},
    {"id": "r1-42", "q": 3, "a": "Rob Owen", "b": "David Cameron", "tag": "2026-12-16", "s": "N", "nr": 2},
    {"id": "r1-43", "q": 3, "a": "Niels Zonneveld", "b": "Gary Mawson", "sa": 26, "tag": "2026-12-12", "s": "A", "nr": 2, "erg": {"a": 3, "b": 0, "avgA": 97.73, "avgB": 86.42}},
    {"id": "r1-44", "q": 3, "a": "Madars Razma", "b": "Paolo Nebrida", "tag": "2026-12-13", "s": "A", "nr": 1},
    {"id": "r1-45", "q": 3, "a": "Stephen Bunting", "b": "Motomu Sakai", "sa": 10, "tag": "2026-12-17", "s": "N", "nr": 4},
    {"id": "r1-46", "q": 3, "a": "Lukas Wenig", "b": "Vicky Pruim", "tag": "2026-12-13", "s": "A", "nr": 2},
    {"id": "r1-47", "q": 3, "a": "Dirk van Duijvenbode", "b": "Rudie van Staden", "sa": 23, "tag": "2026-12-17", "s": "N", "nr": 3},
    {"id": "r1-48", "q": 3, "a": "Raymond van Barneveld", "b": "Gemma Hayter", "tag": "2026-12-16", "s": "A", "nr": 2},
    {"id": "r1-49", "q": 4, "a": "Gerwyn Price", "b": "Raymond Smith", "sa": 3, "tag": "2026-12-17", "s": "A", "nr": 3},
    {"id": "r1-50", "q": 4, "a": "Alan Soutar", "b": "Alexander Merkx", "tag": "2026-12-15", "s": "N", "nr": 3},
    {"id": "r1-51", "q": 4, "a": "Niko Springer", "b": "Tom Bissell", "sa": 30, "tag": "2026-12-16", "s": "A", "nr": 4},
    {"id": "r1-52", "q": 4, "a": "Brendan Dolan", "b": "Ryuta Arihara", "tag": "2026-12-18", "s": "N", "nr": 1},
    {"id": "r1-53", "q": 4, "a": "Ryan Searle", "b": "Tom Sykes", "sa": 14, "tag": "2026-12-15", "s": "N", "nr": 4},
    {"id": "r1-54", "q": 4, "a": "Mickey Mansell", "b": "Cam Crabtree", "tag": "2026-12-18", "s": "A", "nr": 1},
    {"id": "r1-55", "q": 4, "a": "Luke Woodhouse", "b": "Ben Robb", "sa": 19, "tag": "2026-12-19", "s": "A", "nr": 4},
    {"id": "r1-56", "q": 4, "a": "Richard Veenstra", "b": "Man Lok Leung", "tag": "2026-12-19", "s": "N", "nr": 1},
    {"id": "r1-57", "q": 4, "a": "Michael van Gerwen", "b": "Jose Marques", "sa": 6, "tag": "2026-12-18", "s": "A", "nr": 3},
    {"id": "r1-58", "q": 4, "a": "Keane Barry", "b": "Fallon Sherrock", "tag": "2026-12-18", "s": "A", "nr": 2},
    {"id": "r1-59", "q": 4, "a": "Ryan Joyce", "b": "Leon Weber", "sa": 27, "tag": "2026-12-18", "s": "N", "nr": 2},
    {"id": "r1-60", "q": 4, "a": "Mike De Decker", "b": "Nitin Kumar", "tag": "2026-12-19", "s": "A", "nr": 1},
    {"id": "r1-61", "q": 4, "a": "Wessel Nijman", "b": "Jamai van den Herik", "sa": 11, "tag": "2026-12-12", "s": "N", "nr": 4, "erg": {"a": 3, "b": 2, "avgA": 95.55, "avgB": 93.05}},
    {"id": "r1-62", "q": 4, "a": "Max Hopp", "b": "Greg Ritchie", "tag": "2026-12-11", "s": "A", "nr": 2, "erg": {"a": 3, "b": 2, "avgA": 97.73, "avgB": 93.94}},
    {"id": "r1-63", "q": 4, "a": "Damon Heta", "b": "Anton Ostlund", "sa": 22, "tag": "2026-12-15", "s": "A", "nr": 4},
    {"id": "r1-64", "q": 4, "a": "Dave Chisnall", "b": "Lisa Ashton", "tag": "2026-12-19", "s": "N", "nr": 2}
    ]
  };
})(typeof window !== 'undefined' ? window : globalThis);
