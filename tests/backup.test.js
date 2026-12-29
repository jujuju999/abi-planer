// backup.js: Sicherung schreiben, lesen, zusammenführen.

import * as backup from '../backup.js';
import * as db from '../db.js';
import { assertEqual, entryAt, test } from './harness.js';

test('createBackup: Format, Version, Zeitpunkt, Einstellungen und Einträge', () => {
  const entry = entryAt({ id: 'a' }, 100);
  const data = backup.createBackup({ entries: [entry], settings: db.DEFAULT_SETTINGS, now: new Date(Date.UTC(2026, 11, 14, 16, 25)) });
  assertEqual([data.format, data.version, data.exported, data.entries.length, data.settings.abiDate],
    ['abi-planer-backup', 1, '2026-12-14T16:25:00.000Z', 1, '2027-01-13']);
  assertEqual(backup.backupFileName('2026-12-14'), 'abi-planer-2026-12-14.json');
});
test('parseBackup: Rundweg Export → Import ergibt dieselben Einträge', () => {
  const entries = [entryAt({ id: 'a', note: 'Notiz' }, 100), entryAt({ id: 'b', kind: 'klausur', time: '08:00' }, 200)];
  const text = JSON.stringify(backup.createBackup({ entries, settings: db.DEFAULT_SETTINGS, now: new Date() }));
  const parsed = backup.parseBackup(text);
  assertEqual([parsed.entries, parsed.invalid, parsed.settings.dayStart], [entries, 0, 7]);
});
test('parseBackup: verständliche Fehler bei kaputter oder fremder Datei', () => {
  const messageOf = (text) => { try { backup.parseBackup(text); return ''; } catch (error) { return error.message; } };
  assertEqual(messageOf('{kaputt'), 'Die Datei ist kein gültiges JSON.');
  assertEqual(messageOf('{"foo": 1}'), 'Das ist keine Sicherung vom Abi-Planer.');
  assertEqual(messageOf('{"format":"abi-planer-backup","version":2,"entries":[]}'), 'Diese Sicherung stammt aus einer neueren Version des Abi-Planers.');
});
test('parseBackup: ungültige Einträge werden gezählt und übersprungen, fremde Felder entfernt', () => {
  const good = { ...entryAt({ id: 'a' }, 100), hacker: '<img>' };
  const noUpdated = { ...entryAt({ id: 'b' }, 100) };
  delete noUpdated.updated;
  const text = JSON.stringify({ format: 'abi-planer-backup', version: 1, entries: [good, noUpdated, { id: 'c', title: '' }, 'quatsch'] });
  const parsed = backup.parseBackup(text);
  assertEqual(parsed.entries.map((e) => [e.id, 'hacker' in e, e.updated]), [['a', false, 100], ['b', false, 0]]);
  assertEqual([parsed.invalid, parsed.settings], [2, null]);
});
test('mergeEntries: neu dazu, neuerer Stand (updated) gewinnt, älterer und gleicher nicht', () => {
  const local = [entryAt({ id: 'a', title: 'lokal alt' }, 100), entryAt({ id: 'b', title: 'lokal neu' }, 300), entryAt({ id: 'c', title: 'gleich' }, 200)];
  const incoming = [entryAt({ id: 'a', title: 'import neu' }, 200), entryAt({ id: 'b', title: 'import alt' }, 100),
    entryAt({ id: 'c', title: 'gleich (Import)' }, 200), entryAt({ id: 'd', title: 'neu' }, 50)];
  const result = backup.mergeEntries(local, incoming);
  assertEqual(result.toWrite.map((e) => e.title), ['import neu', 'neu']);
  assertEqual([result.added, result.updated, result.unchanged], [1, 1, 2]);
  assertEqual(local[0].title, 'lokal alt');
});
test('mergeEntries: läuft der Abgleich, zählt Zurückgeholtes als gerade geändert, sonst nimmt eine frühere Löschung es wieder weg', () => {
  const local = [entryAt({ id: 'a' }, 100)];
  const incoming = [entryAt({ id: 'a', title: 'neuer Stand' }, 200), entryAt({ id: 'b' }, 50)];
  assertEqual(backup.mergeEntries(local, incoming, 999).toWrite.map((e) => [e.id, e.updated]), [['a', 200], ['b', 999]]);
  assertEqual(backup.mergeEntries(local, incoming).toWrite.map((e) => [e.id, e.updated]), [['a', 200], ['b', 50]]);
  assertEqual(backup.mergeEntries([], [entryAt({ id: 'z' }, 5000)], 999).toWrite[0].updated, 5002, 'Uhr des anderen Geräts geht vor: größer als dessen Löschung (5001)');
  assertEqual(incoming[1].updated, 50);
});
test('mergeEntries: doppelte ids in der Datei – der neueste Stand zählt', () => {
  const incoming = [entryAt({ id: 'a', title: 'alt' }, 100), entryAt({ id: 'a', title: 'neu' }, 300), entryAt({ id: 'a', title: 'mittel' }, 200)];
  const result = backup.mergeEntries([], incoming);
  assertEqual([result.toWrite.map((e) => e.title), result.added], [['neu'], 1]);
});
test('adoptSettings: Einstellungen nur übernehmen, wenn hier noch die Standardwerte stehen', () => {
  const custom = { ...db.DEFAULT_SETTINGS, abiDate: '2027-04-12' };
  assertEqual(backup.adoptSettings(db.DEFAULT_SETTINGS, custom), true);
  assertEqual(backup.adoptSettings(custom, { ...db.DEFAULT_SETTINGS, abiDate: '2027-05-03' }), false);
  assertEqual(backup.adoptSettings(db.DEFAULT_SETTINGS, db.DEFAULT_SETTINGS), false);
  assertEqual(backup.adoptSettings(db.DEFAULT_SETTINGS, null), false);
  assertEqual(backup.adoptSettings(db.DEFAULT_SETTINGS, { ...custom, dayStart: 99 }), false);
});
test('backupReminder: erst ab ein paar Einträgen, ohne Sicherung nach einer Woche, danach alle vier Wochen', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NOW = 100 * DAY;
  const entries = (count, age) => Array.from({ length: count }, (_, i) => entryAt({ id: `e${i}` }, NOW - age * DAY));
  const due = (list, lastBackup, snoozedUntil = 0) => backup.backupReminder({ entries: list, lastBackup, snoozedUntil, now: NOW });
  assertEqual(due(entries(9, 30), 0), null, 'zu wenig Einträge');
  assertEqual(due(entries(10, 6), 0), null, 'noch ganz neu');
  assertEqual(due(entries(10, 7), 0), 'Du hast deine Einträge noch nie gesichert.');
  assertEqual(due(entries(10, 60), NOW - 27 * DAY), null);
  assertEqual(due(entries(10, 60), NOW - 28 * DAY), 'Deine letzte Sicherung ist 4 Wochen her.');
  assertEqual(due(entries(10, 60), NOW - 40 * DAY), 'Deine letzte Sicherung ist 5 Wochen her.');
  assertEqual(due(entries(10, 60), 0, NOW + DAY), null, 'auf später verschoben');
});
test('importSummary: kurze Zeilen für das Ergebnis-Fenster', () => {
  assertEqual(backup.importSummary({ added: 3, updated: 1, unchanged: 40, invalid: 0, settingsAdopted: false }),
    ['Neu: 3 · Aktualisiert: 1 · Schon aktuell: 40']);
  assertEqual(backup.importSummary({ added: 0, updated: 0, unchanged: 5, invalid: 2, settingsAdopted: true }),
    ['Alles war schon auf dem neuesten Stand (5 Einträge).', 'Übersprungen, weil ungültig: 2', 'Einstellungen übernommen (Abi-Datum, Stunden, Fächer).']);
  assertEqual(backup.importSummary({ added: 0, updated: 0, unchanged: 0, invalid: 0, settingsAdopted: false }),
    ['Die Sicherung enthält keine Einträge.']);
});
