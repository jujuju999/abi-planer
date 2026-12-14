# Abi-Planer – Projektvorgaben

Diese Datei ist verbindlich. Jeder Arbeitsschritt an diesem Projekt hält sich daran.
Wenn eine Anfrage einer Vorgabe hier widerspricht: nachfragen, nicht stillschweigend abweichen.

## Ziel

PWA "Abi-Planer" für genau eine Person (Julius), um die Wochen bis zum Abitur (März 2027) zu planen.
Läuft als eigenständige App vom Home-Bildschirm auf iPhone und iPad und im Browser am Mac.
Veröffentlichung später über GitHub Pages im Account `jujuju999`
(Ziel-URL: `https://jujuju999.github.io/abi-planer/`).

## Harte Regeln

- **Nur HTML, CSS und JavaScript.** Kein Build-Schritt, kein npm, kein Bundler, kein Framework.
  ES-Module (`<script type="module">`, `import`/`export`) sind erlaubt.
- **Kein Login, keine Accounts, keine E-Mail, kein Server, kein Tracking.**
  Die App macht keine Netzwerkanfragen an fremde Hosts (auch keine Google Fonts, keine CDNs).
  **Einzige Ausnahme (von Julius freigegeben):** die Spracherkennung des Browsers
  (`webkitSpeechRecognition`, de-DE) im Mikrofon-Button der Schnelleingabe. Der Browser schickt die
  Aufnahme dabei an seinen Sprachdienst (Chrome: Google, Safari: je nach Gerät Apple). Sie startet nur
  nach einem Tipp aufs Mikrofon, nie von selbst. Die App selbst sendet weiterhin nichts.
- **Daten nur lokal:** IndexedDB, Fallback localStorage (wenn IndexedDB fehlt oder sich nicht öffnen lässt).
- **Komplett offline-fähig:** Service Worker cacht alle App-Dateien inklusive Schriften.
- **Touch-first:** Jedes Tap-Ziel mindestens 44 × 44 px (`--tap`).
- **Hoch- und Querformat** auf iPhone und iPad, Safe Areas (`env(safe-area-inset-*)`) beachten.
- **Dark Mode** über `prefers-color-scheme`.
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

Fachfarben sind bewusst gedeckt und **nie rot** – Rot ist für Wichtiges reserviert.

### Einstellungen (`settings`)

- `abiDate` – Datum der ersten Abiprüfung, `YYYY-MM-DD` oder `""` (noch offen → Button "Abi-Datum eintragen");
  Standard `2027-03-01`, bitte anpassen. Der Countdown rechnet mit Beginn 08:00.
- `dayStart` – erste Stunde der Tagesansicht (Standard `7`)
- `dayEnd` – letzte Stunde der Tagesansicht (Standard `22`)
- `subjects` – Liste der Fächer `{ id, name, color }`

## Design

- Wie ein guter Papierplaner: klar, ruhig, viel Weißraum, feine Linien statt Kästen und Schatten.
- Hell: weißer Grund, dunkle Schrift. Dunkel: tiefes Grau, helle Schrift, gleiche Ruhe.
- **Rot (`--accent`) nur für zwei Dinge:** Einträge mit `prio: true` und Prüfungen
  (`kind: klausur`) in weniger als 7 Tagen. Sonst nirgends, auch nicht für Buttons.
- Überschriften: **Source Serif 4**. Fließtext und Bedienelemente: **Inter**.
  Beide Schriften liegen lokal als `woff2` in `fonts/` (keine externen Quellen).
  Bis sie da sind, greifen die System-Ersatzschriften aus `styles.css`.
- Icons: Inline-SVG (Sprite in `index.html`, Nutzung über `<use href="#i-…">`), `stroke="currentColor"`.
  **Keine Emojis**, nirgends.
- Belohnungen (`kind: belohnung`) sind optisch abgesetzt: Stern-Icon, eigener ruhiger Hintergrund.
- Farben, Abstände, Schriftgrößen nur über CSS-Variablen in `:root` – keine Werte verstreut im Code.

## Dateistruktur

```
abi-planer/
├── CLAUDE.md            Diese Vorgaben
├── index.html           App-Hülle: Kopf, Ansicht, Navigation, Dialog-Host, SVG-Sprite
├── styles.css           Design-Tokens (hell/dunkel), Layout, Ansichten
├── forms.css            Fenster, Formulare, Schnelleingabe, Meldung/Blinken (nach styles.css geladen)
├── side.css             Kopf mit Abi-Countdown, Bereich "Prüfungen", App-Raster ab 1240 px
├── phone.css            iPhone-Layout bis 599 px (Tab-Leiste, Monatspunkte, Woche als Liste), Hinweise, Bereich "Daten"
├── print.css            Drucklayouts (nur media="print"): A4, schwarz-weiß, Fachfarbe als Balken
├── app.js               Start, Zustand, Werkzeugleiste (Monat/Woche/Tag, vor/zurück, Heute), Aktionen,
│                        Meldung nach dem Speichern und Blinken des Tages
├── quick-entry.js       Eingabefeld oben: Live-Vorschau als bearbeitbare Karten, Mikrofon (de-DE)
├── pwa.js               Service Worker registrieren, Update-Hinweis, Anleitung "Teilen → Zum Home-Bildschirm"
├── transfer.js          Daten exportieren (Teilen-Menü/AirDrop, sonst Download) und importieren
├── backup.js            Reine Funktionen: Sicherung bauen, lesen, per id zusammenführen
├── print.js             Drucken: Auswahlfenster Monat/Woche/Tag, Seitenformat, window.print(), Blatt für Cmd+P
├── settings.js          Einstellungs-Fenster (Abi-Datum, Stunden, Fächer: Name und Farbe)
├── forms.js             Formular-Bausteine (field, toggle, select, subjectSelect, Fehlerhinweis)
├── db.js                Datenmodell, Validierung, Speicher (IndexedDB + localStorage-Fallback)
├── parser.js            Reine Funktionen: Datum/Uhrzeit und Schnelleingabe aus Freitext
├── calendar.js          Reine Funktionen: Kalenderwoche, Monatsraster, Zeitleisten-Layout, Wochenstatistik
├── ui.js                DOM-Helfer (el, icon), Formatierer, Eintragszeile, Checkbox, leerer Zustand
├── dialog.js            Ein <dialog>-Host für alle Fenster (openDialog, showMessage)
├── editor.js            Bearbeiten-Fenster mit allen Feldern, Löschen mit Bestätigung im Fenster
├── views/
│   ├── month.js         Monatsraster Mo–So, Chips (max. 3, sonst "+n"), Klausurtage
│   ├── week.js          7 Spalten mit KW, Abhaken, "+" pro Tag, Seitenleiste Lernblöcke
│   ├── day.js           Zeitleiste (Überschneidungen nebeneinander), ohne Uhrzeit, Schnell-Buttons
│   ├── print.js         Druckblätter Monat, Woche, Tag (je genau eine A4-Seite)
│   └── exams.js         Bereich "Prüfungen": Karten mit Fachfarbe und Live-Countdown, Vergangene ein-/ausblenden
├── tests.html           Browser-Test-Runner für alle reinen Funktionen
├── dev-server.py        Lokaler Testserver ohne Cache (127.0.0.1:8123)
├── manifest.json        PWA-Manifest (standalone, Icons 192/512, maskable)
├── sw.js                Service Worker: alle App-Dateien offline, VERSION bei jeder Änderung erhöhen
├── icons/               icon.svg (Quelle), icon-192.png, icon-512.png, apple-touch-icon.png (180)
└── fonts/               (geplant) Source Serif 4 und Inter als woff2
```

## Schnelleingabe (`parseEntries` in `parser.js`)

Wandelt deutschen Freitext in Eintragsfelder um (`date, title, subject, kind, time, dur, prio`);
`id`, `done`, `note`, Zeitstempel ergänzt `createEntry` in `db.js`.

- **Datum:** heute, morgen, übermorgen; Wochentag = nächster, nie heute; "nächste Woche" = Montag,
  "nächste Woche Mittwoch" / "Mittwoch nächste Woche"; "in 3 Tagen", "in 2 Wochen";
  "18.12.", "18.12.2026", "18. Dezember", "am 20."; "Wochenende" = Samstag.
  Ohne Jahr bzw. Monat in der Vergangenheit → nächstes Jahr bzw. nächster Monat.
- **Uhrzeit:** "um 15 Uhr", "15:30", "um 16"; "von 14 bis 16 Uhr" setzt auch die Dauer;
  morgens/früh 08:00, nachmittags 15:00, abends 19:00 ("um 8 abends" = 20:00).
- **Dauer:** "2 Stunden", "90 min", "eine halbe Stunde", "anderthalb Stunden" (mehrere werden addiert).
- **Wichtig:** "auf jeden Fall", "unbedingt", "wichtig", "dringend".
- **Fach** per Stichwort inkl. Kurzformen (Geo, Info, Mathe, Sozi, Bio); erstes genanntes Fach zählt.
- **Art** in dieser Reihenfolge: lernen/wiederholen/üben → lernen; Klausur/Kursarbeit/Prüfung/Abi → klausur;
  Kino/zocken/chillen/Belohnung → belohnung; Arzt/Schicht/Arbeit/Gym → termin; sonst aufgabe.
- **Mehrere Einträge:** Satzende (Punkt nach Wort, nicht nach Zahl), "außerdem", "und am/morgen/…".
  Ohne Datum gilt das zuletzt genannte Datum, sonst heute.
- **Titel:** erkannte Ausdrücke und Füllwörter (ich, muss, noch, bitte …) raus, erster Buchstabe groß.
- **Regex:** Wortgrenzen nie mit `\b` (kennt keine Umlaute), sondern mit `wordRe()` (Unicode-Lookarounds, `u`-Flag).
- Jede neue Regel bekommt zuerst einen Testfall in `CASES` in `tests.html`.

## Countdowns

- Format `formatCountdown` in `calendar.js`: "12 T · 4 Std · 30 Min"; führende Nullen fallen weg
  ("2 Std · 30 Min", "44 Min"), erreicht oder vorbei: "vorbei". Minuten werden abgerundet.
- Klausuren ohne Uhrzeit beginnen um 08:00 (`dateTimeOf`).
- Die App zeichnet sich jede Minute und bei `visibilitychange` neu (`refreshClock`); `replaceKeepingScroll`
  hält dabei die waagrechte Scrollposition (Wochenspalten, Prüfungsleiste), damit nichts springt.
- Rot nur für Prüfungen in weniger als 7 Tagen (`isUrgentExam`), vergangene sind grau und standardmäßig ausgeblendet.

## Drucken

- Button "Drucken" im Kopf → Fenster mit Monat, Woche oder Tag rund um die aktuelle Ansicht, dann `window.print()`.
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
- iPhone (bis 599 px): Tab-Leiste unten statt der Umschalter, Monat mit farbigen Punkten, Woche als Liste, Safe Areas über `--safe-*`.
- Anleitung "Teilen → Zum Home-Bildschirm": nur auf iPhone/iPad im Browser, nie in der installierten App, ausblendbar
  (Merker in localStorage `abi-planer.installHint`).

## Sicherung (Export / Import)

- Datei `abi-planer-JJJJ-MM-TT.json`: `{ format: "abi-planer-backup", version: 1, exported, settings, entries }`.
- Export über `navigator.share` mit Datei (Teilen-Menü, AirDrop, "Dateien"), sonst als Download.
- Import: nur Felder aus dem Datenmodell, jeder Eintrag läuft durch `validateEntry` (ungültige werden gezählt und übersprungen).
  Zusammenführen per `id`: neu kommt dazu, bei gleicher id gewinnt der größere `updated`, bei Gleichstand bleibt der lokale.
  Einstellungen werden nur übernommen, wenn auf dem Gerät noch die Standardwerte stehen (z. B. neues iPhone).

## Code-Konventionen

- Kleine, reine Funktionen; Logik ohne DOM gehört nach `parser.js`, `calendar.js` oder `db.js`, damit sie testbar ist.
- Keine Mutation von Daten: neue Objekte zurückgeben.
- Funktionen < 50 Zeilen, Dateien < 800 Zeilen; wird eine Datei zu groß, nach Thema aufteilen.
- Fehler nie verschlucken: im UI verständlich auf Deutsch melden (eigener Dialog/Hinweis).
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
