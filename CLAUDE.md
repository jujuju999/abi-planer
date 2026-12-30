# Abi-Planer – Projektvorgaben

Diese Datei ist verbindlich. Jeder Arbeitsschritt an diesem Projekt hält sich daran.
Wenn eine Anfrage einer Vorgabe hier widerspricht: nachfragen, nicht stillschweigend abweichen.

## Ziel

PWA "Abi-Planer" für genau eine Person (Julius), um die Wochen bis zum Abitur
(Deutsch 13.01.2027, Englisch 15.01.2027, Erdkunde 01.02.2027) zu planen.
Läuft als eigenständige App vom Home-Bildschirm auf iPhone und iPad und im Browser am Mac.
Veröffentlichung später über GitHub Pages im Account `jujuju999`
(Ziel-URL: `https://jujuju999.github.io/abi-planer/`).

## Harte Regeln

- **Nur HTML, CSS und JavaScript.** Kein Build-Schritt, kein npm, kein Bundler, kein Framework.
  ES-Module (`<script type="module">`, `import`/`export`) sind erlaubt.
- **Kein Login, keine Accounts, keine E-Mail, kein Tracking.**
  Die App macht keine Netzwerkanfragen an fremde Hosts (auch keine Google Fonts, keine CDNs).
  **Drei Ausnahmen (von Julius freigegeben):** der verschlüsselte Abgleich mit seiner eigenen Datenbank bei Supabase
  (siehe "Abgleich", nur wenn er ihn einschaltet), Titel und Zeiten der nächsten zwei Wochen, die dort lesbar für das
  Widget liegen (siehe "Widget", nur mit eingeschaltetem Abgleich), und die Spracherkennung des Browsers
  (`webkitSpeechRecognition`, de-DE) im Mikrofon-Button der Schnelleingabe. Der Browser schickt die
  Aufnahme dabei an seinen Sprachdienst (Chrome: Google, Safari: je nach Gerät Apple). Sie startet nur
  nach einem Tipp aufs Mikrofon, nie von selbst.
  Durchgesetzt wird die Regel von der Content-Security-Policy in `index.html`: Der Browser lädt nur von der eigenen Adresse
  und sendet nur dorthin und an die eigene Datenbank. `'unsafe-inline'` steht dort nur bei Stilen (Seitenformat für den Druck), nie bei Skripten.
- **Daten liegen auf dem Gerät:** IndexedDB, Fallback localStorage (wenn IndexedDB fehlt oder sich nicht öffnen lässt).
  Der Abgleich ist nur eine verschlüsselte Kopie, lesbar ist dort allein die Liste für das Widget. Ohne Verbindung geht alles weiter.
- **Komplett offline-fähig:** Service Worker cacht alle App-Dateien inklusive Schriften.
- **Touch-first:** Jedes Tap-Ziel mindestens 44 × 44 px (`--tap`).
- **Hoch- und Querformat** auf iPhone und iPad, Safe Areas (`env(safe-area-inset-*)`) beachten.
- **Immer dunkel**, egal was am Gerät eingestellt ist. Der Druck bleibt schwarz auf weiß.
- **Niemals `alert`, `confirm` oder `prompt`.** Alle Dialoge sind eigene Fenster in der Seite
  (`<dialog>`-Element mit eigenem Styling).
- **Pfade immer relativ** (`./app.js`, nicht `/app.js`), damit es unter `/abi-planer/` auf GitHub Pages läuft.

## Datenmodell

### Eintrag (`entries`)

| Feld      | Typ                | Bedeutung                                                     |
|-----------|--------------------|---------------------------------------------------------------|
| `id`      | string             | eindeutig (`crypto.randomUUID()`, Fallback Zeit + Zufall)     |
| `date`    | string             | `YYYY-MM-DD`                                                  |
| `title`   | string             | Pflicht, nicht leer                                           |
| `subject` | string             | Fach-ID (siehe unten), Standard `sonstiges`                   |
| `kind`    | string             | `lernen` \| `klausur` \| `termin` \| `aufgabe` \| `belohnung` |
| `time`    | string             | `HH:MM` oder `""` (ganztägig / ohne Uhrzeit)                  |
| `dur`     | number             | Dauer in Minuten, ganzzahlig ≥ 0                              |
| `prio`    | boolean            | wichtig                                                       |
| `done`    | boolean            | erledigt                                                      |
| `note`    | string             | Notiz, darf leer sein                                         |
| `created` | number             | Zeitstempel (ms) beim Anlegen                                 |
| `updated` | number             | Zeitstempel (ms) bei jeder Änderung                           |

Einträge werden nie verändert, sondern als neue Objekte gespeichert (`{ ...alt, ...änderung, updated }`).
Jeder Eintrag läuft vor dem Speichern durch `validateEntry` in `db.js`.
Der Eintrag bekommt **keine weiteren Felder**, denn auf den Geräten und in Sicherungen liegen schon echte Daten.
Eine Wiederholung ist deshalb nur eine Reihe einzelner Einträge mit gleichem `created` und gleichem Titel.

### Fächer (Standard, in den Einstellungen änderbar: Name und Farbe)

| ID            | Name            | Farbe     |
|---------------|-----------------|-----------|
| `deutsch`     | Deutsch (LK)    | `#2F5D8C` |
| `englisch`    | Englisch (LK)   | `#3C7A5A` |
| `erdkunde`    | Erdkunde (LK)   | `#8A6A2F` |
| `mathe`       | Mathe           | `#4B4E9E` |
| `chemie`      | Chemie          | `#2E7F86` |
| `informatik`  | Informatik      | `#5A5F66` |
| `geschichte`  | Geschichte      | `#7A4E7A` |
| `sozialkunde` | Sozialkunde     | `#A0702A` |
| `biologie`    | Biologie        | `#5E8A3A` |
| `sonstiges`   | Sonstiges       | `#8C8C8C` |

Fachfarben sind bewusst gedeckt und **nie rot** – Rot ist für Wichtiges reserviert
(`isReddish` in `db.js` lehnt kräftige Rottöne beim Speichern ab).

### Einstellungen (`settings`)

- `abiDate` – Datum der ersten Abiprüfung, `YYYY-MM-DD` oder `""` (noch offen → Button "Abi-Datum eintragen");
  Standard `2027-01-13`. Der Countdown rechnet bis zum Beginn der Prüfung, die an diesem Tag eingetragen ist, sonst bis 08:00.
- `dayStart` – erste Stunde der Tagesansicht (Standard `7`)
- `dayEnd` – letzte Stunde der Tagesansicht (Standard `22`)
- `subjects` – Liste der Fächer `{ id, name, color }`

Neue Einstellungen nur mit Standardwert in `DEFAULT_SETTINGS`; `mergeSettings` ergänzt sie bei älteren Ständen.
Merker, die nur ein Gerät betreffen, liegen über `flags.js` in localStorage: `abi-planer.installHint`,
`abi-planer.lastBackup`, `abi-planer.backupSnoozedUntil`.

## Design

- Kräftig und übersichtlich wie eine Lern-App: dunkelblauer Grund, leuchtende Fachfarben, Flächen und Knöpfe mit fester
  Unterkante (sie sinken beim Drücken darauf), runde fette Schrift. Vorbild ist die Ansicht "Weg".
- Kein heller Modus.
- **Rot (`--accent`) nur für zwei Dinge:** Einträge mit `prio: true` und Prüfungen
  (`kind: klausur`) in weniger als 7 Tagen. Sonst nirgends, auch nicht für Buttons.
- Schrift: `ui-rounded`, "SF Pro Rounded", sonst die Systemschrift. Keine Schriftdateien, keine externen Quellen.
- Icons: Inline-SVG (Sprite in `index.html`, Nutzung über `<use href="#i-…">`), `stroke="currentColor"`.
  **Keine Emojis**, nirgends.
- Belohnungen (`kind: belohnung`) sind optisch abgesetzt: Stern-Icon, eigener ruhiger Hintergrund.
- Farben, Abstände, Schriftgrößen nur über CSS-Variablen in `:root` – keine Werte verstreut im Code.
- `--glow` ist die Fachfarbe leuchtend (für Flächen im Weg), `--glow-deep` ihre Unterkante; "Sonstiges" nimmt `--neutral`.
- Fachfarbe als Linie oder Punkt immer über `--subject-line`: Sie mischt etwas Schriftfarbe dazu, damit sie auf dem dunklen Grund zu sehen ist.
- `:hover` nur in `@media (hover: hover)`, sonst bleibt der Zustand auf dem iPhone nach dem Tippen hängen. Auf Touch zeigt `:active` den Druck.
- Gesperrte Knöpfe sind blass (`.btn:disabled`), damit man sieht, dass etwas läuft oder noch fehlt.
- Knöpfe, Checkboxen und Leisten sind nicht als Text markierbar (`user-select: none`), damit langes Drücken nichts auswählt.
- Breiten: iPhone hochkant bis 599 px, iPhone quer bis 480 px Höhe (und unter 1240 px Breite), ab 1000 px passen alle
  sieben Wochentage nebeneinander, ab 1240 px steht die Seitenleiste daneben. Geprüft ab 320 px.

## Dateistruktur

```
abi-planer/
├── CLAUDE.md            Diese Vorgaben
├── index.html           App-Hülle: CSP, Kopf, Ansicht, Navigation, Dialog-Host, SVG-Sprite
├── styles.css           Design-Tokens, Layout, Ansichten
├── forms.css            Fenster, Formulare, Einstellungen, Schnelleingabe, Meldung/Blinken (nach styles.css geladen)
├── side.css             Kopf mit Abi-Countdown, Bereich "Prüfungen", App-Raster ab 1240 px
├── phone.css            iPhone hochkant und quer (Tab-Leiste, Monatspunkte, Woche als Liste), Hinweise
├── path.css             Ansicht "Weg": Straße, Banner, Stationen, Pokal, Bewegung und der schmale Kopf dazu
├── print.css            Drucklayouts (nur media="print"): A4, schwarz-weiß, Fachfarbe als Balken
│
├── app.js               Start, eingefrorener Zustand, Navigation, Tastenkürzel, Minutentakt
├── actions.js           Alles, was Einträge ändert: speichern, melden mit "Rückgängig", Stelle zeigen
├── planner.js           Datenschicht: Warteschlange, Rückgängig, Abgleich mit anderen Fenstern
├── header.js            Kopf mit Abi-Countdown, Werkzeugleiste (Weg/Tag/Woche/Monat, vor/zurück, Heute), Tab-Leiste
├── feedback.js          Meldung unten, Blinken, Scrollen an die richtige Stelle
├── flags.js             Merker nur für dieses Gerät (localStorage)
├── path-scroll.js       Weg: Ring um die Station in der Bildschirmmitte, Knopf "Jetzt"
├── swipe.js             Waagrecht wischen blättert
├── sync.js              Abgleich: hochladen, übernehmen, Zeitplan, verbinden und beenden; schickt die Liste fürs Widget
├── sync-server.js       Abgleich: Adresse, öffentlicher Schlüssel und Anfragen an die Datenbank
├── sync-ui.js           Abgleich: Bereich in den Einstellungen
│
├── db.js                Datenmodell, Validierung, Speicher (IndexedDB + localStorage-Fallback)
├── dates.js             Datums- und Uhrzeit-Helfer, Ostersonntag (rein)
├── calendar.js          Kalenderwoche, Monatsraster, Zeitleiste, freie Zeiten, Statistik, Countdowns (rein)
├── planning.js          Wiederholungen, Offengebliebenes, Lernplan, Suche (rein)
├── path.js              Weg: aktuelle Station, Zustand, Größe, Symbol, Lage und Kurve (rein)
├── parser.js            Freitext → Einträge (rein); die Muster stehen in parser-rules.js
├── parser-rules.js      Regeln für Datum, Feiertag, Uhrzeit, Dauer, Wiederholung, Fach und Art
├── cards.js             Entwurf der Vorschaukarten: Änderungen bleiben bei ihrem Textteil (rein)
├── backup.js            Sicherung bauen, lesen, per id zusammenführen, Erinnerung (rein)
├── sync-crypto.js       Abgleich: Code, Schlüssel, Ver- und Entschlüsseln (rein)
├── sync-rules.js        Abgleich: wer gewinnt, was doppelt ist, wann ein Hinweis nötig ist (rein)
├── widget-feed.js       Widget auf dem iPhone: welche Einträge es zu sehen bekommt (rein)
│
├── quick-entry.js       Eingabefeld oben: Live-Vorschau als bearbeitbare Karten
├── speech.js            Spracherkennung für den Mikrofon-Button (de-DE)
├── dialog.js            Ein <dialog>-Host für alle Fenster (openDialog, showMessage)
├── forms.js             Formular-Bausteine (field, toggle, select, subjectSelect, repeatFields, Fehlerhinweis)
├── editor.js            Bearbeiten-Fenster mit allen Feldern, Löschen mit Bestätigung im Fenster
├── study-plan.js        Fenster "Lernen planen" vor einer Prüfung
├── leftovers.js         Fenster "Offen geblieben"
├── search.js            Fenster "Suchen"
├── settings.js          Einstellungs-Fenster (Abi-Datum, Stunden, Fächer, Abgleich, Daten, Tastatur)
├── transfer.js          Daten exportieren (Teilen-Menü/AirDrop, sonst Download) und importieren
├── print.js             Drucken: Auswahlfenster Monat/Woche/Tag, Seitenformat, window.print(), Blatt für Cmd+P
├── pwa.js               Service Worker registrieren, Update-Hinweis, Anleitung "Teilen → Zum Home-Bildschirm"
├── ui.js                DOM-Helfer (el, icon, replaceContent), Formatierer, Eintragszeile, Checkbox, leerer Zustand
├── views/
│   ├── path.js          Weg: ab heute sieben Tage als Stationen an einer Straße, am Ende der Ring zur nächsten Prüfung
│   ├── month.js         Monatsraster Mo–So, Chips (max. 3, sonst "+n"), Klausurtage
│   ├── week.js          7 Spalten mit KW, Abhaken, "+" pro Tag, Seitenleiste Lernblöcke
│   ├── day.js           Zeitleiste (Überschneidungen nebeneinander), ohne Uhrzeit, Schnell-Buttons, Belohnungsvorschlag
│   ├── exams.js         Bereich "Prüfungen": Karten mit Fachfarbe, Live-Countdown und Lernfortschritt, Vergangene ein-/ausblenden
│   ├── notices.js       Hinweise über der Ansicht: Abgleich klappt nicht, offen geblieben, Sicherung fällig
│   └── print.js         Druckblätter Monat, Woche, Tag (je genau eine A4-Seite)
│
├── tests.html           Browser-Test-Runner für alle reinen Funktionen und den Speicher
├── tests/               Je Modul eine Datei (*.test.js), parser-cases.js (Sätze der Schnelleingabe), harness.js
├── dev-server.py        Lokaler Testserver ohne Cache (127.0.0.1:8123)
├── supabase/schema.sql  Tabellen und Funktionen für den Abgleich und das Widget (einmal in Supabase ausgeführt)
├── supabase/functions/widget-plan/index.js  Edge Function, über die das Widget liest (läuft bei Supabase, nicht in der App)
├── manifest.json        PWA-Manifest (standalone, Icons 192/512, maskable)
├── sw.js                Service Worker: alle App-Dateien offline, VERSION bei jeder Änderung erhöhen
└── icons/               icon.svg (Quelle), icon-192.png, icon-512.png, apple-touch-icon.png (180)
```

## Zustand und Speichern

- `state` in `app.js` ist eingefroren und enthält alle Einträge. Nach jeder Änderung zeichnet `render()` alles neu;
  Ansichten bekommen einen fertigen Kontext (`contextFor`) und lesen selbst nichts aus dem Speicher.
- Beim Neuzeichnen bleiben Fokus und Scrollposition erhalten: Bereiche mit `data-live`, feste `data-key` an den Knöpfen,
  `data-keep-scroll` an waagrechten Leisten, Austausch nur über `replaceContent` in `ui.js`.
- Jede Änderung an Einträgen geht über `planner.js`: Aufträge laufen nacheinander, `store.apply({ put, remove })` schreibt
  alles oder nichts und liefert die Gegenänderung. Damit nimmt "Rückgängig" (Meldung oder Cmd+Z) die letzte Änderung zurück.
- `updateAll` ändert immer den gespeicherten Stand, nie die Kopie aus einem offenen Fenster.
- Mehrere Fenster gleichen sich über den `BroadcastChannel` `abi-planer` ab; beim Zurückkehren in die App wird neu gelesen.
- Fehlt IndexedDB, wird in localStorage gespeichert; `adoptFallback` holt diese Einträge beim nächsten Start zurück.
  iOS trennt die Verbindung im Hintergrund manchmal: `db.js` verbindet sich dann neu.

## Ansicht "Weg" (Startansicht)

- Zeigt heute und die nächsten sechs Tage, soweit etwas eingetragen ist. Er beginnt immer heute: `navigate` setzt `cursor`
  auf heute, Wischen, Pfeile und Pfeiltasten ändern nichts. Neue Einträge außerhalb der sieben Tage werden nur gemeldet.
- **Stationen** (`path.js`): `done` (volle Farbe, Haken), `now` (volle Farbe, weißer Ring, Schild "Jetzt, noch 20 min" oder
  "Als Nächstes"), `missed` (Zeit vorbei, nicht abgehakt: gestrichelt), `open`. Prüfungen sind groß, Pausen klein.
  Symbol nach dem Titel (`ICONS`), sonst das der Art. Neben dem Kreis Uhrzeit, Titel (höchstens zwei Zeilen), Fach und Dauer.
- **Bedienung:** Tipp auf den Kreis hakt ab, Tipp auf den Text öffnet den Eintrag.
- **Banner je Tag** in der Farbe des Fachs mit der meisten Lernzeit (Prüfung geht vor, nie zweimal hintereinander dieselbe),
  bleibt beim Scrollen unter dem Kopf stehen. Der Pokal am Tagesende wird golden, wenn alles abgehakt ist.
- **Beim Öffnen** und beim Tipp auf "Weg" steht die aktuelle Station auf 42 % der Bildschirmhöhe, bei wenig Höhe
  (iPhone quer) etwas tiefer, damit Kopf und Banner sie nicht verdecken (`stationLine` in `path.js`).
  Ist sie nicht zu sehen, erscheint unten links der Knopf "Jetzt".
- **Neuzeichnen:** Gehüpft wird nur direkt nach dem Abhaken (`justToggled`), das Pulsieren läuft über `--phase` weiter,
  die Scrollposition bleibt. Alle Bewegungen stehen in `@media (prefers-reduced-motion: no-preference)`.
- **Straße:** ein SVG je Tag, das nur in die Breite gezogen wird (`preserveAspectRatio="none"`, `vector-effect`), höchstens 560 px.

## Fenster und Bedienung

- Fenster: Enter drückt die Hauptaktion, Escape, X und ein Tipp daneben brechen ab. Bei ungespeicherten Eingaben fragt das
  Fenster nach ("Verwerfen" / "Weiter bearbeiten"). Beim Öffnen liegt der Fokus auf der Überschrift, damit auf dem iPhone
  nicht gleich die Tastatur aufgeht; das Fenster richtet sich nach dem sichtbaren Bereich (`--visible-height`).
- Tasten am Mac: ← → blättern (im Weg ohne Wirkung), T heute (im Weg: zur aktuellen Station), E Eingabefeld, N neuer Eintrag, S oder / Suche, Cmd+Z rückgängig. Sie gelten nur,
  wenn kein Feld und kein Fenster aktiv ist. Escape leert das Eingabefeld, noch einmal Escape verlässt es.
  Die Liste steht in den Einstellungen (nur auf Geräten mit Maus). Neue Kürzel dort eintragen.
- Waagrecht wischen blättert; am Bildschirmrand (24 px) gehört die Geste dem System.
- Blättern behält den Wochentag; kommt man in den Zeitraum mit heute, ist heute ausgewählt (`stepCursor`).
  Nach dem Drehen rückt die Woche heute in die Mitte.

## Planungshilfen

- **Wiederholungen** (`REPEAT_STEPS`): täglich, Montag bis Freitag, jeden zweiten Tag, wöchentlich, alle zwei Wochen.
  Ohne Ende laufen sie bis zum Tag vor dem Abi, sonst zwölf Wochen, höchstens 120 Einträge. Nur für neue Einträge.
  Bearbeiten und Löschen gelten auf Wunsch "auch für die folgenden"; "erledigt" gilt immer nur für einen.
- **Offen geblieben:** offene Lernblöcke und Aufgaben der letzten 14 Tage. Der Hinweis steht in Woche und Tag, solange heute
  zu sehen ist; im Fenster abhaken oder auf heute holen (nächste freie Zeit, sonst ohne Uhrzeit).
- **Lernen planen:** im Fenster einer Prüfung. Verteilt Lernblöcke gleichmäßig auf freie Zeiten bis zur Prüfung und zeigt sie
  vor dem Eintragen; Themen mit Komma getrennt.
- **Lernfortschritt** auf der Prüfungskarte: erledigte Lernblöcke im selben Fach seit der letzten Prüfung in diesem Fach.
- **Belohnung:** nach je 2 Lernblöcken am Tag ein Vorschlag, nur für heute und später.
- **Suche:** Titel, Notiz, Fach und Art; Umlaute und Großschreibung sind egal. Erst Kommendes, dann Vergangenes.

## Schnelleingabe (`parseEntries` in `parser.js`)

Wandelt deutschen Freitext in Eintragsfelder um (`date, title, subject, kind, time, dur, prio`), dazu `repeat` und `until`
für Wiederholungen; `id`, `done`, `note`, Zeitstempel ergänzt `createEntry` in `db.js`. Die Regeln stehen in `parser-rules.js`.

- **Datum:** heute, morgen, übermorgen; Wochentag = nächster, nie heute; "nächste Woche" = Montag,
  "nächste Woche Mittwoch" / "Mittwoch nächste Woche"; "in 3 Tagen", "in 2 Wochen";
  "18.12.", "18.12.2026", "18. Dezember", "am 20.", "Ende Januar"; "Wochenende" = Samstag, Kurzformen "Mo", "Fr.".
  Ohne Jahr bzw. Monat in der Vergangenheit → nächstes Jahr bzw. nächster Monat.
  Kleine Wörter davor ("bis spätestens", "für", "ab") gehören zum Datum. "Kapitel 3.4" ist keins.
- **Feiertage:** Heiligabend, Weihnachten (25.12.), Silvester, Neujahr, Rosenmontag, Karfreitag, Ostern … (`HOLIDAYS`, Ostern berechnet).
  "an Silvester" ist ein Datum; ohne "an" bleibt der Name im Titel ("Silvester bei Tom").
  "für/nach/vor Weihnachten" und Sätze mit planen, kaufen, buchen … liegen nicht am Feiertag selbst.
- **Uhrzeit:** "um 15 Uhr", "15:30", "um 16", "halb vier", "viertel nach 3"; "von 14 bis 16 Uhr" setzt auch die Dauer;
  Stunden 1–5 ohne Tageszeit sind nachmittags ("um 3" = 15:00, aber "03:00" bleibt);
  morgens/früh 08:00, vormittags 10:00, mittags 12:00, nachmittags 15:00, abends 19:00 ("um 8 abends" = 20:00).
  "in 30 Minuten" zählt ab jetzt, aufgerundet auf 5 Minuten.
- **Dauer:** "2 Stunden", "90 min", "1h30", "eine halbe Stunde", "anderthalb Stunden" (mehrere werden addiert), "2-3 Stunden" = 3.
- **Wiederholung:** "jeden Tag", "werktags", "jeden Montag und Donnerstag", "montags", "alle zwei Wochen"; Ende mit "bis zum 20.1.",
  "bis Ostern" oder "bis zum Abi". Zeitraum "Montag bis Mittwoch", "21.-23.12." = täglich mit Ende.
- **Wichtig:** "auf jeden Fall", "unbedingt", "wichtig", "dringend".
- **Fach** per Stichwort inkl. Kurzformen (Geo, Info, Mathe, Sozi, Bio) und zusammengesetzt mit Schulwörtern ("Bioklausur", nicht "Biotonne"),
  dazu die Namen aus den Einstellungen; erstes genanntes Fach zählt.
- **Art** in dieser Reihenfolge: lernen/wiederholen/üben und Vorbereiten auf eine Prüfung → lernen; Klausur/Kursarbeit/Prüfung/Abi → klausur;
  Kino/zocken/chillen/Belohnung → belohnung; Arzt/Schicht/Arbeit/Gym/Termin/Friseur/Training/Fahrstunde/Geburtstag → termin; sonst aufgabe.
- **Mehrere Einträge:** Satzende (Punkt nach Wort, nicht nach Zahl oder Abkürzung), "außerdem", "danach", "und am/morgen/…".
  Komma und "und" trennen nur, wenn beide Seiten einen Titel und einen eigenen Tag oder eine eigene Uhrzeit haben.
  Ein Teil ohne Titel ergänzt seinen Nachbarn oder wiederholt ihn am zweiten Tag ("Mathe am Dienstag und Donnerstag").
  Ohne Datum gilt das zuletzt genannte Datum, sonst heute.
- **Titel:** erkannte Ausdrücke und Füllwörter (ich, muss, noch, bitte …) raus, erster Buchstabe groß.
- **Karten:** Was man auf einer Karte ändert, bleibt bei ihrem Textteil, auch wenn man weitertippt (`cards.js`).
- **Eintragen:** erst speichern, dann die Vorschau leeren, dann die Stelle zeigen (`onSaved` in `actions.js`). Die Vorschau ist
  hoch; verschwindet sie erst nach dem Scrollen, steht der neue Eintrag außerhalb des Bildes.
- **Regex:** Wortgrenzen nie mit `\b` (kennt keine Umlaute), sondern mit `wordRe()` (Lookarounds). Buchstaben dort als Bereich
  `WORD_CHAR`, nicht `\p{L}`: Sonst dauert die erste Vorschau doppelt so lange.
- Jede neue Regel bekommt zuerst einen Testfall in `CASES` in `tests/parser-cases.js`.

## Countdowns

- Format `formatCountdown` in `calendar.js`: "12 T · 4 Std · 30 Min"; führende Nullen fallen weg
  ("2 Std · 30 Min", "44 Min"), erreicht oder vorbei: "vorbei". Minuten werden abgerundet.
- Klausuren ohne Uhrzeit beginnen um 08:00 (`dateTimeOf`). Für den Countdown im Kopf zählt die erste Prüfung, die am
  `abiDate` mit Uhrzeit eingetragen ist.
- Abi im Kopf (`abiStatus`): ohne Datum der Button "Abi-Datum eintragen", davor der Countdown, am Prüfungstag "Viel Erfolg",
  zwischen den Prüfungen der Countdown zur nächsten, danach "Abi geschafft".
- Die App zeichnet sich zum Wechsel jeder Minute und bei `visibilitychange` neu (`refreshClock`); stand die Ansicht auf heute,
  wandert sie über Mitternacht mit.
- Rot nur für Prüfungen in weniger als 7 Tagen (`isUrgentExam`), vergangene sind grau und standardmäßig ausgeblendet.

## Drucken

- Button "Drucken" im Kopf → Fenster mit Monat, Woche oder Tag rund um die aktuelle Ansicht, dann `window.print()`.
  Den Weg gibt es nicht auf Papier, dafür steht dort der Tag.
  Cmd+P ohne Auswahl druckt die sichtbare Ansicht (das Blatt in `#print-root` wird bei jedem Zeichnen mitgeführt).
- Monat und Woche A4 quer, Tag A4 hoch (`@page` in `#print-page`, gesetzt von `print.js`), Rand 10 mm.
- Im Druck nur das Blatt, keine Bedienelemente. Schwarz-weiß lesbar: Klausuren fett, wichtig mit Fahne,
  Belohnung mit Stern, Fachfarbe nur als kleiner Balken.
- Kopfzeile: Zeitraum, KW, "noch X Tage bis zum Abi".
- Woche: Kästchen vor jedem Eintrag, darunter Linien für Notizen, unten die nächsten 3 Prüfungen ("noch X Tage").
- Tag: Zeitleiste links; rechts Aufgaben ohne Uhrzeit mit Kästchen, Notizen-Linien, "Belohnung heute: ____".
- **Genau eine Seite:** Blatt hat feste mm-Größe mit `overflow: hidden`; zu viele Einträge werden über `limitList`
  gekürzt ("+n weitere"). Platzzahlen in `views/print.js` passen zu den mm-Werten in `print.css`.
- Prüfen: Druckvorschau oder headless Chrome `--print-to-pdf` und Seiten zählen.

## PWA und Offline

- `manifest.json`: `display: standalone`, Start und Bereich `./`, Icons aus `icons/` (PNG aus `icons/icon.svg`,
  gerendert mit headless Chrome). Meta-Tags für iOS stehen in `index.html`.
- `sw.js` legt alle App-Dateien (Liste `ASSETS`) in einen Cache mit `VERSION` im Namen und liefert sie zuerst aus dem Cache.
  **Bei jeder Änderung an einer App-Datei `VERSION` erhöhen**, neue Dateien in `ASSETS` eintragen
  (ein Test in `tests.html` prüft, dass jedes Modul, Stylesheet und Icon drinsteht).
- Neue Version: Sie wartet, bis man auf "Neue Version – neu laden" tippt (`SKIP_WAITING`), dann lädt die App neu.
- Auf 127.0.0.1/localhost ist der Service Worker aus (und wird entfernt), damit beim Entwickeln nie alte Dateien laufen.
  Zum Testen `?sw` an die Adresse hängen. Der Browser-Bereich der Claude-App lässt keine Service Worker zu;
  geprüft wird mit headless Chrome (Installation, Start ohne Netz, Update).
- iPhone hochkant (bis 599 px): Tab-Leiste unten statt der Umschalter, Monat mit farbigen Punkten, Woche als Liste
  (vergangene Tage der laufenden Woche eingeklappt), Safe Areas über `--safe-*`.
- iPhone quer (bis 480 px Höhe): flacher Kopf, Eingabefeld und Prüfungen nebeneinander, Umschalter oben statt Tab-Leiste, Woche in Spalten.
- Anleitung "Teilen → Zum Home-Bildschirm": nur auf iPhone/iPad im Browser, nie in der installierten App, ausblendbar
  (Merker in localStorage `abi-planer.installHint`).

## Sicherung (Export / Import)

- Datei `abi-planer-JJJJ-MM-TT.json`: `{ format: "abi-planer-backup", version: 1, exported, settings, entries }`.
- Export über `navigator.share` mit Datei (Teilen-Menü, AirDrop, "Dateien"), sonst als Download.
- Import: nur Felder aus dem Datenmodell, jeder Eintrag läuft durch `validateEntry` (ungültige werden gezählt und übersprungen).
  Zusammenführen per `id`: neu kommt dazu, bei gleicher id gewinnt der größere `updated`, bei Gleichstand bleibt der lokale.
  Läuft der Abgleich, bekommt Neues dabei den aktuellen Zeitpunkt.
  Einstellungen werden nur übernommen, wenn auf dem Gerät noch die Standardwerte stehen (z. B. neues iPhone).
- Erinnerung (`backupReminder`): ab 10 Einträgen, wenn nach einer Woche noch nie oder seit 4 Wochen nicht gesichert wurde.
  "Später" blendet sie für 7 Tage aus.

## Abgleich (Mac, iPhone, iPad)

- **Einschalten:** Einstellungen → Abgleich. Ein Gerät startet und zeigt einen Code (26 Zeichen), die anderen geben ihn ein.
  Aus dem Code entstehen per HKDF die Kennung des Bereichs und der Schlüssel (AES-256-GCM). Die Datenbank sieht nur
  Kennungen und Zeitpunkte. Der Code liegt nur auf den Geräten und kommt nie in die Sicherung, ins Repo oder in Meldungen.
- **Datenbank:** Supabase-Projekt "fokus3", eigene Tabellen `planner_spaces` und `planner_items` (und `planner_widget`, siehe "Widget").
  Niemand kommt direkt daran, nur über die Funktionen `planner_create`, `planner_sync`, `planner_delete` (`supabase/schema.sql`). Die Adresse steht in
  `sync-server.js` und in der CSP (ein Test vergleicht beide). Nie den geheimen Schlüssel verwenden.
- **Ablauf:** Jede Änderung wird zuerst lokal gespeichert und in derselben Transaktion im Speicher `pending` vorgemerkt, auch
  Löschungen. `sync.js` lädt nach 1,5 Sekunden hoch, holt alle 30 Sekunden Neues, dazu beim Öffnen, Verlassen und wenn die
  Verbindung zurückkommt.
- **Wer gewinnt:** je Eintrag der größere `updated`. `nextUpdated` macht ihn immer größer als den alten Stand, deshalb schaden
  falsch gehende Uhren nicht. Die Einstellungen laufen als Eintrag mit der id `settings` mit.
- **Löschen** wird als verschlüsseltes "nichts" hochgeladen, `deleted` bleibt in der Datenbank immer `false`. So kann nur
  löschen, wer den Code hat. Was die Datenbank selbst als gelöscht meldet, zählt nicht.
- **Erstes Verbinden:** Alles von beiden Geräten kommt zusammen, frühere Löschungen zählen nicht. Zusammengelegt wird nur,
  was bis auf "erledigt" ganz gleich ist und einmal von hier, einmal von dort kommt (`duplicateIds`); mit anderer Notiz oder
  zweimal auf demselben Gerät bleibt es doppelt. Die Einstellungen kommen vom ersten Gerät.
- **Klappt der erste Durchgang nicht,** ist das Gerät trotzdem verbunden und holt ihn nach. Dafür liegen im Speicher `sync`
  die möglichen Doppelten (`twins`) und beim Starten der Code (`newCode`), damit ein neuer Versuch keinen zweiten Platz belegt.
- **Import bei laufendem Abgleich:** Erst wird das Neueste geholt. Was dann noch fehlt, zählt als gerade geändert, sonst nimmt
  eine frühere Löschung es gleich wieder weg (`importFile` in `app.js`, `mergeEntries`). Bis dahin steht ein Wartefenster da.
- **Durchgänge:** nie zwei gleichzeitig. Kommt während eines Durchgangs etwas dazu oder die App zurück, folgt gleich noch einer (`now`).
- Ein Eintrag über rund 75.000 Zeichen passt nicht in die Datenbank. Er bleibt auf dem Gerät, der Hinweis nennt ihn, alles andere läuft weiter.
- Gezeigt werden nur eigene Meldungen (`syncError`), nie der meist englische Text vom Browser.
- Änderungen von anderen Geräten gehen über `planner.applyRemote` (nicht vorgemerkt, kein "Rückgängig").
- Im Ersatzspeicher (localStorage) gibt es keinen Abgleich.
- `DB_VERSION` nie senken: Eine ältere App könnte die Datenbank auf den Geräten nicht mehr öffnen.
- Der Hinweis über der Ansicht kommt nur bei echten Problemen (`syncProblem`), nicht bei jeder kurzen Funkstille.
  Ein Tipp darauf öffnet die Einstellungen gleich beim Abgleich.

## Widget auf dem iPhone

- Ein Widget der Claude-App ("Mein Fokus-Timer", liegt nicht in diesem Repo) zeigt die aktuelle Station. Es kann den Code des Abgleichs
  nicht kennen, darum liegt für das Widget eine zweite, **unverschlüsselte** Liste in der Datenbank (von Julius am 30.12.2026 freigegeben).
- **Was drinsteht** (`widgetEntries` in `widget-feed.js`): offene Einträge von heute bis in zwei Wochen, je Eintrag nur `date`, `time`,
  `dur` und `title`. Nie Notizen, Fach, Art oder Erledigtes. Neue Felder nur mit seiner Freigabe.
- **Schreiben:** `updateWidget` in `sync.js` am Ende jedes Durchgangs, nur wenn sich die Liste geändert hat, dazu einmal nach jedem Start.
  Nur mit eingeschaltetem Abgleich. Klappt nur das nicht, läuft der Abgleich weiter, und der Hinweis sagt es.
- **Datenbank:** eine Zeile in `planner_widget`. `planner_widget_put` nimmt nur einen bestehenden Abgleich an. "Überall beenden" leert die Liste.
- **Lesen:** `…/functions/v1/widget-plan/<Kennung>`. Die Kennung ist geheim, entsteht in der Datenbank und kommt nie ins Repo oder in Meldungen.
  Ändern lässt sich damit nichts.
- Welche Station gerade dran ist, rechnet das Widget wie `currentStation` in `path.js`. Ändert sich die Regel, muss das Widget mitziehen.

## Code-Konventionen

- Kleine, reine Funktionen; Logik ohne DOM gehört in die reinen Module (`calendar.js`, `planning.js`, `parser.js`, `cards.js`,
  `dates.js`, `backup.js`, `path.js`, `sync-rules.js`, `sync-crypto.js`, `widget-feed.js`) oder nach `db.js`, damit sie testbar ist.
- Keine Mutation von Daten: neue Objekte zurückgeben.
- Funktionen < 50 Zeilen, Dateien < 800 Zeilen; wird eine Datei zu groß, nach Thema aufteilen.
- Fehler nie verschlucken: im UI verständlich auf Deutsch melden (eigener Dialog/Hinweis). Unerwartete Fehler zeigt `reportError` als Meldung.
- Benutzertexte immer per `textContent` einsetzen, nie per `innerHTML` (kein XSS über Notizen).
- UI-Texte auf Deutsch. Code-Bezeichner auf Englisch, Feldnamen wie im Datenmodell.
- Keine `console.log`-Reste im fertigen Code.

## Tests

- `tests.html` im Browser öffnen (über lokalen Server, ES-Module laufen nicht über `file://`):
  `python3 dev-server.py` im Projektordner (schickt `Cache-Control: no-store`, damit nie alte Module laufen),
  dann `http://127.0.0.1:8123/tests.html`. Die App selbst: `http://127.0.0.1:8123/`.
- Neue reine Funktionen bekommen zuerst einen Test (rot), dann die Umsetzung (grün).
- Alle Tests müssen grün sein, bevor committet wird.

## Git

- Commit-Format: `<typ>: <beschreibung>` (feat, fix, refactor, docs, test, chore, perf).
- Gepusht wird erst, wenn das GitHub-Repo `jujuju999/abi-planer` angelegt ist und Julius es freigibt.
